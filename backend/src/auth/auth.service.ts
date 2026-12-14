import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import { User, USERS_FULL_NAME_COLUMN_SQL } from './user.entity';
import { TokenBlacklist } from './token-blacklist.entity';
import * as bcrypt from 'bcrypt';
import {
  CURRENT_PASSWORD_WRONG,
  INVALID_CREDENTIALS,
  PASSWORD_UNCHANGED,
  SESSION_NOT_VALID,
  TOO_MANY_PASSWORD_ATTEMPTS,
} from './auth.constants';
import { BCRYPT_ROUNDS, validateNewPassword } from './password-policy';
import {
  ACTIVE_LOCK_SQL,
  CLOSE_SESSION_SQL,
  CLOSE_USER_SESSIONS_SQL,
  DELETE_IDLE_SESSIONS_SQL,
  OPEN_SESSION_SQL,
  RECORD_FAILED_LOGIN_SQL,
  RESET_FAILED_LOGINS_SQL,
  SESSION_SECURITY_TABLES_SQL,
  SessionSecuritySettings,
  sessionSecuritySettings,
} from './session-security';

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly settings: SessionSecuritySettings;

  constructor(
    @InjectRepository(User)
    private usersRepository: Repository<User>,
    @InjectRepository(TokenBlacklist)
    private tokenBlacklistRepository: Repository<TokenBlacklist>,
    private jwtService: JwtService,
    private dataSource: DataSource,
    config: ConfigService,
  ) {
    this.settings = sessionSecuritySettings(config);
  }

  /**
   * Brings a database loaded before these changes up to date: the users.full_name column
   * (SCRUM-340) and the session and lockout tables. Both statements are idempotent.
   */
  async onModuleInit(): Promise<void> {
    await this.dataSource.query(USERS_FULL_NAME_COLUMN_SQL);
    await this.dataSource.query(SESSION_SECURITY_TABLES_SQL);
  }

  // F-01: only an active account with the right username and password gets an access token.
  // NF-05: 5 wrong passwords in a row lock the account for 15 minutes, with the same 401 as any failure.
  async validateAndLogin(username: unknown, pass: unknown) {
    // A missing username would become `where: { username: undefined }`, which matches any row.
    if (!isNonEmptyString(username) || !isNonEmptyString(pass)) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    const user = await this.usersRepository.findOne({ where: { username } });
    if (!user || !user.is_active) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    const lock: unknown[] = await this.dataSource.query(ACTIVE_LOCK_SQL, [user.id]);
    if (lock.length > 0) {
      // While locked, even the right password is refused, and the attempt does not extend the lock.
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    const isMatch = await bcrypt.compare(pass, user.password_hash);
    if (!isMatch) {
      await this.dataSource.query(RECORD_FAILED_LOGIN_SQL, [
        user.id,
        this.settings.maxFailedAttempts,
        this.settings.lockoutMinutes,
      ]);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    await this.dataSource.query(RESET_FAILED_LOGINS_SQL, [user.id]);

    // NF-06: every login opens a server-side session; the token carries its id.
    const sid = randomUUID();
    await this.dataSource.query(DELETE_IDLE_SESSIONS_SQL, [this.settings.idleMinutes]);
    await this.dataSource.query(OPEN_SESSION_SQL, [sid, user.id]);

    const payload = { sub: user.id, username: user.username, role: user.role, sid };
    return {
      access_token: await this.jwtService.signAsync(payload),
    };
  }

  /**
   * F-05: the signed-in user replaces their own password. The new one is stored as a salted bcrypt
   * hash (NF-04) and every session of the account ends, this one included, so the user logs in
   * again with it. A wrong current password counts as a failed login (NF-05).
   */
  async changePassword(
    userId: unknown,
    currentPassword: unknown,
    newPassword: unknown,
  ): Promise<{ message: string }> {
    if (!isNonEmptyString(currentPassword)) {
      throw new BadRequestException('current_password is required');
    }
    const next = validateNewPassword(newPassword, 'new_password');

    const id = Number(userId);
    const user = Number.isSafeInteger(id)
      ? await this.usersRepository.findOne({ where: { id } })
      : null;
    if (!user || !user.is_active) {
      throw new UnauthorizedException(SESSION_NOT_VALID);
    }

    const lock: unknown[] = await this.dataSource.query(ACTIVE_LOCK_SQL, [user.id]);
    if (lock.length > 0) {
      throw new HttpException(TOO_MANY_PASSWORD_ATTEMPTS, HttpStatus.TOO_MANY_REQUESTS);
    }
    if (!(await bcrypt.compare(currentPassword, user.password_hash))) {
      await this.dataSource.query(RECORD_FAILED_LOGIN_SQL, [
        user.id,
        this.settings.maxFailedAttempts,
        this.settings.lockoutMinutes,
      ]);
      throw new BadRequestException(CURRENT_PASSWORD_WRONG);
    }
    if (next === currentPassword) {
      throw new BadRequestException(PASSWORD_UNCHANGED);
    }

    const passwordHash = await bcrypt.hash(next, BCRYPT_ROUNDS);
    await this.dataSource.transaction(async (manager) => {
      await manager.update(User, { id: user.id }, { password_hash: passwordHash });
      await manager.query(CLOSE_USER_SESSIONS_SQL, [user.id]);
      await manager.query(RESET_FAILED_LOGINS_SQL, [user.id]);
    });
    return { message: 'Password changed' };
  }

  // SCRUM-147 / F-11: Invalidate token on logout, and close its session.
  async logout(token: string, sid?: unknown) {
    const blacklisted = this.tokenBlacklistRepository.create({ token });
    await this.tokenBlacklistRepository.save(blacklisted);
    if (isNonEmptyString(sid)) {
      await this.dataSource.query(CLOSE_SESSION_SQL, [sid]);
    }
    return { message: 'Successfully logged out' };
  }
}
