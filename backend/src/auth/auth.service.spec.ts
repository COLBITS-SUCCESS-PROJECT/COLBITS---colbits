import {
  BadRequestException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { DataSource, Repository } from 'typeorm';
import { AuthService } from './auth.service';
import {
  ACTIVE_LOCK_SQL,
  CLOSE_SESSION_SQL,
  CLOSE_USER_SESSIONS_SQL,
  DELETE_IDLE_SESSIONS_SQL,
  OPEN_SESSION_SQL,
  RECORD_FAILED_LOGIN_SQL,
  RESET_FAILED_LOGINS_SQL,
  SESSION_SECURITY_TABLES_SQL,
} from './session-security';
import { TokenBlacklist } from './token-blacklist.entity';
import { User, USERS_FULL_NAME_COLUMN_SQL } from './user.entity';

const PASSWORD = 'adminpassword';
const TEST_HASH_ROUNDS = 4;

describe('AuthService', () => {
  let service: AuthService;
  let users: jest.Mocked<Pick<Repository<User>, 'findOne'>>;
  // Plain mocks: Repository.create/save are overloaded, so jest.Mocked<Pick<...>> does not type-check.
  let blacklist: {
    create: jest.Mock<TokenBlacklist, [Partial<TokenBlacklist>]>;
    save: jest.Mock<Promise<TokenBlacklist>, [Partial<TokenBlacklist>]>;
  };
  let jwt: jest.Mocked<Pick<JwtService, 'signAsync'>>;
  let query: jest.Mock;
  let txQuery: jest.Mock;
  let txUpdate: jest.Mock;
  let locked: boolean;
  let activeAdmin: User;

  beforeAll(async () => {
    activeAdmin = {
      id: 1,
      username: 'admin@colbits.com',
      password_hash: await bcrypt.hash(PASSWORD, TEST_HASH_ROUNDS),
      role: 'Colbits administrator',
      is_active: true,
      full_name: 'Admin Colbits',
    };
  });

  beforeEach(() => {
    users = { findOne: jest.fn() };
    blacklist = {
      create: jest.fn((entity) => entity as TokenBlacklist),
      save: jest.fn(async (entity) => entity as TokenBlacklist),
    };
    jwt = { signAsync: jest.fn().mockResolvedValue('signed.jwt.token') };
    locked = false;
    query = jest.fn(async (sql: string) =>
      sql === ACTIVE_LOCK_SQL && locked ? [{ locked_until: new Date() }] : [],
    );
    txQuery = jest.fn().mockResolvedValue([]);
    txUpdate = jest.fn().mockResolvedValue({ affected: 1 });
    service = buildService();
  });

  function buildService(settings: Record<string, string> = {}): AuthService {
    return new AuthService(
      users as unknown as Repository<User>,
      blacklist as unknown as Repository<TokenBlacklist>,
      jwt as unknown as JwtService,
      {
        query,
        transaction: jest.fn(async (work: (manager: unknown) => Promise<unknown>) =>
          work({ query: txQuery, update: txUpdate }),
        ),
      } as unknown as DataSource,
      { get: jest.fn((key: string) => settings[key]) } as unknown as ConfigService,
    );
  }

  const callsOf = (sql: string) => query.mock.calls.filter(([text]) => text === sql);

  it('creates the session and lockout tables on start', async () => {
    await service.onModuleInit();
    expect(query).toHaveBeenCalledWith(SESSION_SECURITY_TABLES_SQL);
  });

  it('adds users.full_name on start, before the tables that reference users (SCRUM-340)', async () => {
    await service.onModuleInit();
    const statements = query.mock.calls.map(([text]) => text);
    expect(statements).toEqual([
      USERS_FULL_NAME_COLUMN_SQL,
      SESSION_SECURITY_TABLES_SQL,
    ]);
    // Idempotent and non-destructive: it only adds the column when it is missing.
    expect(USERS_FULL_NAME_COLUMN_SQL).toBe(
      'ALTER TABLE public.users ADD COLUMN IF NOT EXISTS full_name TEXT',
    );
  });

  it('refuses a setting that is not a positive whole number', () => {
    expect(() => buildService({ LOGIN_MAX_FAILED_ATTEMPTS: '0' })).toThrow(
      'LOGIN_MAX_FAILED_ATTEMPTS must be a positive whole number',
    );
    expect(() => buildService({ SESSION_IDLE_MINUTES: 'abc' })).toThrow('SESSION_IDLE_MINUTES');
  });

  describe('validateAndLogin (F-01)', () => {
    it('issues an access token with id, username and role for an active account', async () => {
      users.findOne.mockResolvedValue(activeAdmin);

      await expect(service.validateAndLogin('admin@colbits.com', PASSWORD)).resolves.toEqual({
        access_token: 'signed.jwt.token',
      });
      expect(jwt.signAsync).toHaveBeenCalledWith({
        sub: 1,
        username: 'admin@colbits.com',
        role: 'Colbits administrator',
        sid: expect.any(String),
      });
    });

    it('opens a server-side session whose id goes into the token (NF-06)', async () => {
      users.findOne.mockResolvedValue(activeAdmin);

      await service.validateAndLogin('admin@colbits.com', PASSWORD);
      const sid = (jwt.signAsync.mock.calls[0][0] as { sid: string }).sid;
      expect(callsOf(OPEN_SESSION_SQL)).toEqual([[OPEN_SESSION_SQL, [sid, 1]]]);
      expect(callsOf(DELETE_IDLE_SESSIONS_SQL)).toEqual([[DELETE_IDLE_SESSIONS_SQL, [15]]]);
    });

    it('gives each login its own session', async () => {
      users.findOne.mockResolvedValue(activeAdmin);

      await service.validateAndLogin('admin@colbits.com', PASSWORD);
      await service.validateAndLogin('admin@colbits.com', PASSWORD);
      const [first, second] = jwt.signAsync.mock.calls.map(([payload]) => (payload as { sid: string }).sid);
      expect(first).not.toBe(second);
    });
  });

  describe('account lockout (NF-05)', () => {
    it('counts a wrong password with the limit of 5 and a 15-minute lock', async () => {
      users.findOne.mockResolvedValue(activeAdmin);

      await expect(service.validateAndLogin('admin@colbits.com', 'wrong')).rejects.toThrow(
        'Invalid credentials',
      );
      expect(callsOf(RECORD_FAILED_LOGIN_SQL)).toEqual([[RECORD_FAILED_LOGIN_SQL, [1, 5, 15]]]);
      expect(callsOf(OPEN_SESSION_SQL)).toHaveLength(0);
    });

    it('uses LOGIN_MAX_FAILED_ATTEMPTS and LOGIN_LOCKOUT_MINUTES when they are set', async () => {
      users.findOne.mockResolvedValue(activeAdmin);
      service = buildService({ LOGIN_MAX_FAILED_ATTEMPTS: '3', LOGIN_LOCKOUT_MINUTES: '30' });

      await expect(service.validateAndLogin('admin@colbits.com', 'wrong')).rejects.toThrow();
      expect(callsOf(RECORD_FAILED_LOGIN_SQL)).toEqual([[RECORD_FAILED_LOGIN_SQL, [1, 3, 30]]]);
    });

    it('refuses even the right password while the account is locked, with the same message', async () => {
      users.findOne.mockResolvedValue(activeAdmin);
      locked = true;

      await expect(service.validateAndLogin('admin@colbits.com', PASSWORD)).rejects.toThrow(
        new UnauthorizedException('Invalid credentials'),
      );
      expect(jwt.signAsync).not.toHaveBeenCalled();
      expect(callsOf(RECORD_FAILED_LOGIN_SQL)).toHaveLength(0);
      expect(callsOf(RESET_FAILED_LOGINS_SQL)).toHaveLength(0);
    });

    it('clears the failure count after a correct password', async () => {
      users.findOne.mockResolvedValue(activeAdmin);

      await service.validateAndLogin('admin@colbits.com', PASSWORD);
      expect(callsOf(RESET_FAILED_LOGINS_SQL)).toEqual([[RESET_FAILED_LOGINS_SQL, [1]]]);
    });

    it('does not track unknown or inactive accounts', async () => {
      users.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...activeAdmin, is_active: false });

      await expect(service.validateAndLogin('nobody', 'wrong')).rejects.toThrow('Invalid credentials');
      await expect(service.validateAndLogin('admin@colbits.com', 'wrong')).rejects.toThrow(
        'Invalid credentials',
      );
      expect(query).not.toHaveBeenCalled();
    });

    it('rejects a wrong password', async () => {
      users.findOne.mockResolvedValue(activeAdmin);

      await expect(service.validateAndLogin('admin@colbits.com', 'wrong')).rejects.toThrow(
        new UnauthorizedException('Invalid credentials'),
      );
      expect(jwt.signAsync).not.toHaveBeenCalled();
    });

    it('rejects an unknown username with the same message', async () => {
      users.findOne.mockResolvedValue(null);

      await expect(service.validateAndLogin('nobody', PASSWORD)).rejects.toThrow('Invalid credentials');
    });

    it('rejects an inactive account even with the right password', async () => {
      users.findOne.mockResolvedValue({ ...activeAdmin, is_active: false });

      await expect(service.validateAndLogin('admin@colbits.com', PASSWORD)).rejects.toThrow(
        'Invalid credentials',
      );
      expect(jwt.signAsync).not.toHaveBeenCalled();
    });

    it.each([
      ['missing username', undefined, PASSWORD],
      ['missing password', 'admin@colbits.com', undefined],
      ['empty username', '', PASSWORD],
      ['non-string username', { $ne: '' }, PASSWORD],
    ])('rejects a %s without querying the database', async (_case, username, password) => {
      await expect(service.validateAndLogin(username, password)).rejects.toThrow('Invalid credentials');
      expect(users.findOne).not.toHaveBeenCalled();
    });
  });

  describe('logout (F-11)', () => {
    it('stores the token in the blacklist', async () => {
      await expect(service.logout('abc.def.ghi')).resolves.toEqual({ message: 'Successfully logged out' });
      expect(blacklist.save).toHaveBeenCalledWith({ token: 'abc.def.ghi' });
      expect(callsOf(CLOSE_SESSION_SQL)).toHaveLength(0);
    });

    it('also closes the session of the token', async () => {
      await service.logout('abc.def.ghi', 'session-1');
      expect(callsOf(CLOSE_SESSION_SQL)).toEqual([[CLOSE_SESSION_SQL, ['session-1']]]);
    });
  });
  describe('changePassword (F-05, NF-04, NF-05)', () => {
    const NEW_PASSWORD = 'brand-new-pass';

    it('stores a salted bcrypt hash and closes every session of the account', async () => {
      users.findOne.mockResolvedValue(activeAdmin);

      await expect(
        service.changePassword(1, PASSWORD, NEW_PASSWORD),
      ).resolves.toEqual({ message: 'Password changed' });

      const [, criteria, changes] = txUpdate.mock.calls[0];
      expect(criteria).toEqual({ id: 1 });
      expect(changes.password_hash).toMatch(/^\$2[aby]\$10\$/);
      await expect(bcrypt.compare(NEW_PASSWORD, changes.password_hash)).resolves.toBe(true);
      expect(txQuery.mock.calls.map(([sql]) => sql)).toEqual([
        CLOSE_USER_SESSIONS_SQL,
        RESET_FAILED_LOGINS_SQL,
      ]);
    });

    it('answers 400 for a wrong current password and counts it as a failed login', async () => {
      users.findOne.mockResolvedValue(activeAdmin);

      await expect(
        service.changePassword(1, 'wrong-password', NEW_PASSWORD),
      ).rejects.toThrow(new BadRequestException('Current password is incorrect'));
      expect(callsOf(RECORD_FAILED_LOGIN_SQL)).toEqual([[RECORD_FAILED_LOGIN_SQL, [1, 5, 15]]]);
      expect(txUpdate).not.toHaveBeenCalled();
    });

    it('answers 429 while the account is locked, even with the right password', async () => {
      users.findOne.mockResolvedValue(activeAdmin);
      locked = true;

      const error = await service
        .changePassword(1, PASSWORD, NEW_PASSWORD)
        .catch((caught: { getStatus: () => number }) => caught);
      expect((error as { getStatus: () => number }).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
      expect(txUpdate).not.toHaveBeenCalled();
    });

    it.each([
      ['a missing current password', undefined, NEW_PASSWORD],
      ['a new password under 8 characters', PASSWORD, 'short'],
      ['a new password over 72 bytes', PASSWORD, 'ñ'.repeat(37)],
      ['the same password again', PASSWORD, PASSWORD],
    ])('refuses %s with 400 and changes nothing', async (_label, current, next) => {
      users.findOne.mockResolvedValue(activeAdmin);

      await expect(
        service.changePassword(1, current, next),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(txUpdate).not.toHaveBeenCalled();
    });

    it('answers 401 when the account no longer exists or is inactive', async () => {
      users.findOne.mockResolvedValueOnce(null);
      await expect(
        service.changePassword(1, PASSWORD, NEW_PASSWORD),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      users.findOne.mockResolvedValueOnce({ ...activeAdmin, is_active: false });
      await expect(
        service.changePassword(1, PASSWORD, NEW_PASSWORD),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });
});
