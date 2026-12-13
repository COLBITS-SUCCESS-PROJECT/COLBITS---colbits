import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { DataSource, Repository } from 'typeorm';
import { AuthService } from './auth.service';
import {
  ACTIVE_LOCK_SQL,
  CLOSE_SESSION_SQL,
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
    service = buildService();
  });

  function buildService(settings: Record<string, string> = {}): AuthService {
    return new AuthService(
      users as unknown as Repository<User>,
      blacklist as unknown as Repository<TokenBlacklist>,
      jwt as unknown as JwtService,
      { query } as unknown as DataSource,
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
});
