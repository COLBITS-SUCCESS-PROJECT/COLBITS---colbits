import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import {
  positiveInteger,
  RESET_FAILED_LOGINS_SQL,
} from '../auth/session-security';
import { User } from '../auth/user.entity';
import { MailNotConfiguredError, MailService } from '../mail/mail.service';
import {
  PasswordResetDoneDto,
  PasswordResetSentDto,
  PasswordResetTokenStatusDto,
  ResetLinkProblem,
} from './dto/password-reset.dto';
import { passwordResetEmail } from './password-reset-email';
import {
  CLOSE_USER_SESSIONS_SQL,
  CREATE_TOKEN_SQL,
  DELETE_TOKEN_SQL,
  DELETE_USER_TOKENS_SQL,
  FIND_TOKEN_FOR_UPDATE_SQL,
  FIND_TOKEN_SQL,
  MARK_TOKEN_USED_SQL,
  PASSWORD_RESET_TABLE_SQL,
  SET_PASSWORD_SQL,
} from './password-reset.sql';

/** How long a link works unless PASSWORD_RESET_LINK_MINUTES says otherwise. */
export const DEFAULT_RESET_LINK_MINUTES = 60;
/** Where the frontend runs unless FRONTEND_URL says otherwise (same default as CORS_ORIGIN). */
export const DEFAULT_FRONTEND_URL = 'http://localhost:47173';
/** Frontend page that reads the token (frontend ROUTES.resetPassword). */
export const RESET_PAGE_PATH = '/reset-password';

export const PASSWORD_MIN_LENGTH = 8;
/** bcrypt ignores everything after 72 bytes, so a longer password would be silently cut. */
export const PASSWORD_MAX_BYTES = 72;

const BCRYPT_ROUNDS = 10;
/** 32 random bytes in base64url: 43 characters. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const PROBLEM_MESSAGES: Record<ResetLinkProblem, string> = {
  invalid: 'This password reset link is not valid',
  expired: 'This password reset link has expired',
  used: 'This password reset link was already used',
};

interface TokenRow {
  id: number;
  user_id: number;
  expires_at: Date;
  used: boolean;
  expired: boolean;
  is_active: boolean;
}

export function hashResetToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function linkProblem(error: ResetLinkProblem): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    message: PROBLEM_MESSAGES[error],
    error: 'Bad Request',
    reason: error,
  });
}

/** The reason a found link cannot be used, or null when it can. */
function problemOf(row: TokenRow | undefined): ResetLinkProblem | null {
  if (!row || !row.is_active) return 'invalid';
  if (row.used) return 'used';
  if (row.expired) return 'expired';
  return null;
}

function frontendUrl(config: ConfigService): string {
  const raw =
    config.get<string>('FRONTEND_URL')?.trim() || DEFAULT_FRONTEND_URL;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`FRONTEND_URL must be an http(s) URL, got "${raw}"`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`FRONTEND_URL must be an http(s) URL, got "${raw}"`);
  }
  return raw.replace(/\/+$/, '');
}

/**
 * F-05: a Colbits administrator sends an active consultation user a link to choose a new password.
 * The link carries a random token; only its SHA-256 is stored. Opening the page checks the link,
 * and confirming stores the new password as a salted bcrypt hash (NF-04), uses the link up, ends
 * the user's open sessions and clears any login lock.
 */
@Injectable()
export class PasswordResetService implements OnModuleInit {
  private readonly logger = new Logger(PasswordResetService.name);
  private readonly linkMinutes: number;
  private readonly resetPageUrl: string;

  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly mail: MailService,
    config: ConfigService,
  ) {
    this.linkMinutes = positiveInteger(
      config,
      'PASSWORD_RESET_LINK_MINUTES',
      DEFAULT_RESET_LINK_MINUTES,
    );
    this.resetPageUrl = `${frontendUrl(config)}${RESET_PAGE_PATH}`;
  }

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(PASSWORD_RESET_TABLE_SQL);
  }

  /** Emails a new link to the user; every earlier link of the user stops working. */
  async sendLink(userId: number): Promise<PasswordResetSentDto> {
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      throw new BadRequestException('Invalid user id');
    }
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (user.role !== 'consultation user') {
      throw new BadRequestException(
        'Password reset links are only sent to consultation users',
      );
    }
    if (!user.is_active) {
      throw new ConflictException(
        'The account is inactive: reactivate it before sending a password reset link',
      );
    }

    const token = randomBytes(32).toString('base64url');
    await this.dataSource.query(DELETE_USER_TOKENS_SQL, [user.id]);
    const [created]: Array<{ id: number; expires_at: Date }> =
      await this.dataSource.query(CREATE_TOKEN_SQL, [
        user.id,
        hashResetToken(token),
        this.linkMinutes,
      ]);

    const link = `${this.resetPageUrl}?token=${encodeURIComponent(token)}`;
    try {
      await this.mail.send(
        passwordResetEmail({
          to: user.username,
          name: user.full_name,
          link,
          validMinutes: this.linkMinutes,
        }),
      );
    } catch (error) {
      // A link that never reached the user must not stay valid.
      await this.dataSource.query(DELETE_TOKEN_SQL, [created.id]);
      if (error instanceof MailNotConfiguredError) {
        this.logger.error(error.message);
        throw new ServiceUnavailableException(
          'Email is not configured on the server',
        );
      }
      // Never log the link: it is a credential until it expires.
      this.logger.error(
        `Could not send the password reset email of user ${user.id}: ${(error as Error)?.message}`,
      );
      throw new ServiceUnavailableException(
        'The password reset email could not be sent',
      );
    }

    return {
      email: user.username,
      expires_at: new Date(created.expires_at).toISOString(),
    };
  }

  /** Whether the link can still be used, so the page can say so before asking for a password. */
  async verify(token: unknown): Promise<PasswordResetTokenStatusDto> {
    const row = await this.findToken(token, FIND_TOKEN_SQL, this.dataSource);
    const problem = problemOf(row);
    if (problem || !row) throw linkProblem(problem ?? 'invalid');
    return { valid: true, expires_at: new Date(row.expires_at).toISOString() };
  }

  /** Sets the new password and uses the link up, in one transaction. */
  async reset(
    token: unknown,
    password: unknown,
  ): Promise<PasswordResetDoneDto> {
    // Checked first: a password that is refused does not use the link up.
    const newPassword = this.validatePassword(password);
    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

    await this.dataSource.transaction(async (manager) => {
      const row = await this.findToken(
        token,
        FIND_TOKEN_FOR_UPDATE_SQL,
        manager,
      );
      const problem = problemOf(row);
      if (problem || !row) throw linkProblem(problem ?? 'invalid');

      await manager.query(SET_PASSWORD_SQL, [row.user_id, passwordHash]);
      await manager.query(MARK_TOKEN_USED_SQL, [row.id]);
      await manager.query(CLOSE_USER_SESSIONS_SQL, [row.user_id]);
      await manager.query(RESET_FAILED_LOGINS_SQL, [row.user_id]);
    });

    return { message: 'Password updated' };
  }

  private async findToken(
    token: unknown,
    sql: string,
    runner: { query: (sql: string, params: unknown[]) => Promise<unknown> },
  ): Promise<TokenRow | undefined> {
    // A value that cannot be a token is not looked up.
    if (typeof token !== 'string' || !TOKEN_PATTERN.test(token))
      return undefined;
    const rows = (await runner.query(sql, [
      hashResetToken(token),
    ])) as TokenRow[];
    return rows[0];
  }

  private validatePassword(value: unknown): string {
    if (
      typeof value !== 'string' ||
      value.length < PASSWORD_MIN_LENGTH ||
      Buffer.byteLength(value, 'utf8') > PASSWORD_MAX_BYTES
    ) {
      throw new BadRequestException(
        `password must be a string of at least ${PASSWORD_MIN_LENGTH} characters and at most ${PASSWORD_MAX_BYTES} bytes`,
      );
    }
    return value;
  }
}
