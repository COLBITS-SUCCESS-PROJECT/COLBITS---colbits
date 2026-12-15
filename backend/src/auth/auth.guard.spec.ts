import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { DataSource, Repository } from 'typeorm';
import { AuthGuard } from './auth.guard';
import { TokenBlacklist } from './token-blacklist.entity';
import { TOUCH_SESSION_SQL } from './session-security';

const SECRET = 'test-secret';

function contextWith(request: Record<string, unknown>): ExecutionContext {
  return { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
}

describe('AuthGuard (F-02)', () => {
  let guard: AuthGuard;
  let jwt: jest.Mocked<Pick<JwtService, 'verifyAsync'>>;
  let blacklist: jest.Mocked<Pick<Repository<TokenBlacklist>, 'findOne'>>;
  let query: jest.Mock;
  const claims = { sub: 1, username: 'admin@colbits.com', role: 'Colbits administrator', sid: 'session-1' };

  const buildGuard = (settings: Record<string, string> = {}) =>
    new AuthGuard(
      jwt as unknown as JwtService,
      blacklist as unknown as Repository<TokenBlacklist>,
      {
        getOrThrow: jest.fn().mockReturnValue(SECRET),
        get: jest.fn((key: string) => settings[key]),
      } as unknown as ConfigService,
      { query } as unknown as DataSource,
    );

  beforeEach(() => {
    jwt = { verifyAsync: jest.fn() };
    blacklist = { findOne: jest.fn().mockResolvedValue(null) };
    query = jest.fn().mockResolvedValue([{ session_id: 'session-1' }]);
    guard = buildGuard();
  });

  it('lets a valid token through and attaches its claims to the request', async () => {
    jwt.verifyAsync.mockResolvedValue(claims);
    const request: Record<string, unknown> = { headers: { authorization: 'Bearer good.token' } };

    await expect(guard.canActivate(contextWith(request))).resolves.toBe(true);
    expect(jwt.verifyAsync).toHaveBeenCalledWith('good.token', { secret: SECRET });
    expect(request.user).toEqual(claims);
  });

  describe('session (NF-06, SCRUM-303)', () => {
    const withToken = (extra: Record<string, string> = {}) =>
      contextWith({ headers: { authorization: 'Bearer good.token', ...extra } });

    it('counts a request as activity and checks the 15-minute idle limit', async () => {
      jwt.verifyAsync.mockResolvedValue(claims);

      await guard.canActivate(withToken());
      expect(query).toHaveBeenCalledWith(TOUCH_SESSION_SQL, ['session-1', 1, 15, true]);
    });

    it('checks a background refresh without counting it as activity', async () => {
      jwt.verifyAsync.mockResolvedValue(claims);

      await guard.canActivate(withToken({ 'x-background-request': 'true' }));
      expect(query).toHaveBeenCalledWith(TOUCH_SESSION_SQL, ['session-1', 1, 15, false]);
    });

    it('uses SESSION_IDLE_MINUTES when it is set', async () => {
      jwt.verifyAsync.mockResolvedValue(claims);
      guard = buildGuard({ SESSION_IDLE_MINUTES: '30' });

      await guard.canActivate(withToken());
      expect(query).toHaveBeenCalledWith(TOUCH_SESSION_SQL, ['session-1', 1, 30, true]);
    });

    it('rejects a session that was idle too long, closed, or whose account was deactivated', async () => {
      jwt.verifyAsync.mockResolvedValue(claims);
      query.mockResolvedValue([]);
      const request: Record<string, unknown> = { headers: { authorization: 'Bearer good.token' } };

      await expect(guard.canActivate(contextWith(request))).rejects.toThrow(
        'Session expired or no longer valid',
      );
      expect(request.user).toBeUndefined();
    });

    it.each([
      ['no session id', { sub: 1, username: 'a', role: 'r' }],
      ['a non-numeric user id', { sub: '1', username: 'a', role: 'r', sid: 'session-1' }],
    ])('rejects a token with %s without querying the sessions', async (_case, payload) => {
      jwt.verifyAsync.mockResolvedValue(payload);

      await expect(guard.canActivate(withToken())).rejects.toThrow(UnauthorizedException);
      expect(query).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['no Authorization header', {}],
    ['a non-Bearer scheme', { authorization: 'Basic abc' }],
  ])('rejects a request with %s', async (_case, headers) => {
    await expect(guard.canActivate(contextWith({ headers }))).rejects.toThrow(UnauthorizedException);
    expect(jwt.verifyAsync).not.toHaveBeenCalled();
  });

  it('rejects an expired or altered token', async () => {
    jwt.verifyAsync.mockRejectedValue(new Error('invalid signature'));

    await expect(
      guard.canActivate(contextWith({ headers: { authorization: 'Bearer altered.token' } })),
    ).rejects.toThrow('Invalid or expired token');
  });

  it('rejects a token that was invalidated by logout (F-11)', async () => {
    blacklist.findOne.mockResolvedValue({ id: 1, token: 'old.token' } as TokenBlacklist);

    await expect(
      guard.canActivate(contextWith({ headers: { authorization: 'Bearer old.token' } })),
    ).rejects.toThrow('Token has been invalidated (Logged out)');
    expect(jwt.verifyAsync).not.toHaveBeenCalled();
  });
});
