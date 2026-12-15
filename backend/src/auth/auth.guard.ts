import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { TokenBlacklist } from './token-blacklist.entity';
import { Request } from 'express';
import { SESSION_NOT_VALID } from './auth.constants';
import {
  BACKGROUND_REQUEST_HEADER,
  sessionSecuritySettings,
  TOUCH_SESSION_SQL,
} from './session-security';

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly idleMinutes: number;

  constructor(
    private jwtService: JwtService,
    @InjectRepository(TokenBlacklist)
    private blacklistRepo: Repository<TokenBlacklist>,
    private configService: ConfigService,
    private dataSource: DataSource,
  ) {
    this.idleMinutes = sessionSecuritySettings(configService).idleMinutes;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const token = this.extractTokenFromHeader(request);

    if (!token) {
      throw new UnauthorizedException('Token not found - Access Denied');
    }

    // SCRUM-147 / F-11: Check if token has been invalidated on the server
    const isBlacklisted = await this.blacklistRepo.findOne({ where: { token } });
    if (isBlacklisted) {
      throw new UnauthorizedException('Token has been invalidated (Logged out)');
    }

    let payload: Record<string, unknown>;
    try {
      // The secret is passed explicitly: this guard is also instantiated in modules whose JwtModule has no secret.
      payload = await this.jwtService.verifyAsync(token, {
        secret: this.configService.getOrThrow<string>('JWT_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }

    // NF-06 and SCRUM-303: the session must still be open and the account still active.
    // A token issued before sessions existed has no `sid`, so its user logs in again.
    const { sid, sub } = payload;
    if (typeof sid !== 'string' || typeof sub !== 'number') {
      throw new UnauthorizedException(SESSION_NOT_VALID);
    }
    const countsAsActivity = request.headers?.[BACKGROUND_REQUEST_HEADER] !== 'true';
    const open: unknown[] = await this.dataSource.query(TOUCH_SESSION_SQL, [
      sid,
      sub,
      this.idleMinutes,
      countsAsActivity,
    ]);
    if (!Array.isArray(open) || open.length === 0) {
      throw new UnauthorizedException(SESSION_NOT_VALID);
    }

    request['user'] = payload;
    return true;
  }

  private extractTokenFromHeader(request: Request): string | undefined {
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    return type === 'Bearer' ? token : undefined;
  }
}
