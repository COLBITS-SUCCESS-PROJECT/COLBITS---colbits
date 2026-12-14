import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { DataSource, Repository } from 'typeorm';
import {
  CLOSE_USER_SESSIONS_SQL,
  RESET_FAILED_LOGINS_SQL,
} from '../auth/session-security';
import { User } from '../auth/user.entity';
import {
  MailMessage,
  MailNotConfiguredError,
  MailService,
} from '../mail/mail.service';
import {
  CREATE_TOKEN_SQL,
  DELETE_TOKEN_SQL,
  DELETE_USER_TOKENS_SQL,
  FIND_TOKEN_FOR_UPDATE_SQL,
  FIND_TOKEN_SQL,
  MARK_TOKEN_USED_SQL,
  PASSWORD_RESET_TABLE_SQL,
  SET_PASSWORD_SQL,
} from './password-reset.sql';
import { hashResetToken, PasswordResetService } from './password-reset.service';

const EXPIRES_AT = new Date('2026-12-13T21:00:00.000Z');
const VALID_TOKEN = 'a'.repeat(43);

function consultationUser(overrides: Partial<User> = {}): User {
  return {
    id: 7,
    username: 'paula@client.co',
    full_name: 'Paula Ríos',
    password_hash: 'old-hash',
    role: 'consultation user',
    is_active: true,
    ...overrides,
  };
}

interface TokenState {
  used?: boolean;
  expired?: boolean;
  is_active?: boolean;
}

describe('PasswordResetService', () => {
  let users: { findOne: jest.Mock };
  let query: jest.Mock;
  let txQuery: jest.Mock;
  let send: jest.Mock<Promise<void>, [MailMessage]>;
  let token: TokenState | null;

  beforeEach(() => {
    users = { findOne: jest.fn().mockResolvedValue(consultationUser()) };
    token = {};
    const rowsFor = (sql: string) => {
      if (sql === CREATE_TOKEN_SQL) return [{ id: 11, expires_at: EXPIRES_AT }];
      if (sql === FIND_TOKEN_SQL || sql === FIND_TOKEN_FOR_UPDATE_SQL) {
        return token
          ? [
              {
                id: 11,
                user_id: 7,
                expires_at: EXPIRES_AT,
                used: token.used ?? false,
                expired: token.expired ?? false,
                is_active: token.is_active ?? true,
              },
            ]
          : [];
      }
      return [];
    };
    query = jest.fn(async (sql: string) => rowsFor(sql));
    txQuery = jest.fn(async (sql: string) => rowsFor(sql));
    send = jest.fn().mockResolvedValue(undefined);
  });

  function build(settings: Record<string, string> = {}): PasswordResetService {
    const dataSource = {
      query,
      transaction: jest.fn(
        async (work: (manager: unknown) => Promise<unknown>) =>
          work({ query: txQuery }),
      ),
    };
    return new PasswordResetService(
      users as unknown as Repository<User>,
      dataSource as unknown as DataSource,
      { send } as unknown as MailService,
      {
        get: jest.fn((key: string) => settings[key]),
      } as unknown as ConfigService,
    );
  }

  const statements = (mock: jest.Mock) => mock.mock.calls.map(([sql]) => sql);

  it('creates the token table on start', async () => {
    await build().onModuleInit();
    expect(query).toHaveBeenCalledWith(PASSWORD_RESET_TABLE_SQL);
  });

  it('refuses a FRONTEND_URL that is not http(s), and a bad link lifetime', () => {
    expect(() => build({ FRONTEND_URL: 'javascript:alert(1)' })).toThrow(
      /FRONTEND_URL/,
    );
    expect(() => build({ FRONTEND_URL: 'not a url' })).toThrow(/FRONTEND_URL/);
    expect(() => build({ PASSWORD_RESET_LINK_MINUTES: '0' })).toThrow(
      /PASSWORD_RESET_LINK_MINUTES/,
    );
  });

  describe('sendLink', () => {
    it('replaces earlier links, stores only the token hash and emails the link', async () => {
      const result = await build({
        FRONTEND_URL: 'https://app.colbits.co/',
        PASSWORD_RESET_LINK_MINUTES: '30',
      }).sendLink(7);

      expect(result).toEqual({
        email: 'paula@client.co',
        expires_at: EXPIRES_AT.toISOString(),
      });
      expect(statements(query)).toEqual([
        DELETE_USER_TOKENS_SQL,
        CREATE_TOKEN_SQL,
      ]);

      const message = send.mock.calls[0][0];
      expect(message.to).toBe('paula@client.co');
      const link =
        /https:\/\/app\.colbits\.co\/reset-password\?token=([A-Za-z0-9_-]{43})/.exec(
          message.text,
        );
      expect(link).not.toBeNull();
      const sentToken = link![1];
      const [, [, [userId, storedHash, minutes]]] = query.mock.calls;
      expect([userId, minutes]).toEqual([7, 30]);
      // The database never sees the token itself.
      expect(storedHash).toBe(hashResetToken(sentToken));
      expect(storedHash).not.toContain(sentToken);
      expect(message.text).toContain('30 minutos');
      expect(message.text).toContain('30 minutes');
    });

    it('gives every link a different token', async () => {
      const service = build();
      await service.sendLink(7);
      await service.sendLink(7);
      const [first, second] = send.mock.calls.map(([message]) => message.text);
      expect(first).not.toBe(second);
    });

    it('rejects an unknown user, an administrator and an inactive account without sending', async () => {
      users.findOne.mockResolvedValueOnce(null);
      await expect(build().sendLink(99)).rejects.toBeInstanceOf(
        NotFoundException,
      );

      users.findOne.mockResolvedValueOnce(
        consultationUser({ role: 'Colbits administrator' }),
      );
      await expect(build().sendLink(1)).rejects.toBeInstanceOf(
        BadRequestException,
      );

      users.findOne.mockResolvedValueOnce(
        consultationUser({ is_active: false }),
      );
      await expect(build().sendLink(7)).rejects.toBeInstanceOf(
        ConflictException,
      );

      await expect(build().sendLink(0)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(send).not.toHaveBeenCalled();
      expect(query).not.toHaveBeenCalled();
    });

    it('removes the new link when the email fails, and answers 503', async () => {
      send.mockRejectedValueOnce(new Error('SMTP 550'));
      await expect(build().sendLink(7)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(query).toHaveBeenLastCalledWith(DELETE_TOKEN_SQL, [11]);

      send.mockRejectedValueOnce(new MailNotConfiguredError());
      await expect(build().sendLink(7)).rejects.toThrow(
        'Email is not configured on the server',
      );
      expect(query).toHaveBeenLastCalledWith(DELETE_TOKEN_SQL, [11]);
    });
  });

  describe('verify', () => {
    it('accepts a valid link', async () => {
      await expect(build().verify(VALID_TOKEN)).resolves.toEqual({
        valid: true,
        expires_at: EXPIRES_AT.toISOString(),
      });
      expect(query).toHaveBeenCalledWith(FIND_TOKEN_SQL, [
        hashResetToken(VALID_TOKEN),
      ]);
    });

    it.each([
      ['unknown', null, 'invalid'],
      ['for an inactive account', { is_active: false }, 'invalid'],
      ['already used', { used: true }, 'used'],
      ['expired', { expired: true }, 'expired'],
      ['used and expired', { used: true, expired: true }, 'used'],
    ])(
      'rejects a link that is %s with reason %s',
      async (_label, state, reason) => {
        token = state as TokenState | null;
        const error = await build()
          .verify(VALID_TOKEN)
          .catch((caught: BadRequestException) => caught);
        expect(error).toBeInstanceOf(BadRequestException);
        expect((error as BadRequestException).getResponse()).toMatchObject({
          statusCode: 400,
          reason,
        });
      },
    );

    it.each([undefined, 42, '', 'short', `${'a'.repeat(42)}!`])(
      'rejects %p without querying the database',
      async (value) => {
        await expect(build().verify(value)).rejects.toBeInstanceOf(
          BadRequestException,
        );
        expect(query).not.toHaveBeenCalled();
      },
    );
  });

  describe('reset', () => {
    it('stores a salted bcrypt hash, uses the link up, ends sessions and clears the lock', async () => {
      await expect(
        build().reset(VALID_TOKEN, 'brand-new-pass'),
      ).resolves.toEqual({
        message: 'Password updated',
      });

      expect(statements(txQuery)).toEqual([
        FIND_TOKEN_FOR_UPDATE_SQL,
        SET_PASSWORD_SQL,
        MARK_TOKEN_USED_SQL,
        CLOSE_USER_SESSIONS_SQL,
        RESET_FAILED_LOGINS_SQL,
      ]);
      const [, [, [userId, hash]]] = txQuery.mock.calls;
      expect(userId).toBe(7);
      // NF-04: bcrypt, with its own salt, never the plain password.
      expect(hash).toMatch(/^\$2[aby]\$10\$/);
      expect(hash).not.toContain('brand-new-pass');
      await expect(
        bcrypt.compare('brand-new-pass', hash as string),
      ).resolves.toBe(true);
    });

    it('two resets to the same password store different hashes (salted)', async () => {
      await build().reset(VALID_TOKEN, 'same-password');
      await build().reset(VALID_TOKEN, 'same-password');
      const hashes = txQuery.mock.calls
        .filter(([sql]) => sql === SET_PASSWORD_SQL)
        .map(([, params]) => (params as unknown[])[1]);
      expect(hashes).toHaveLength(2);
      expect(hashes[0]).not.toBe(hashes[1]);
    });

    it.each([
      ['expired', { expired: true }],
      ['used', { used: true }],
      ['invalid', null],
    ])(
      'does not change the password with an %s link',
      async (reason, state) => {
        token = state as TokenState | null;
        const error = await build()
          .reset(VALID_TOKEN, 'brand-new-pass')
          .catch((caught: BadRequestException) => caught);
        expect((error as BadRequestException).getResponse()).toMatchObject({
          reason,
        });
        expect(statements(txQuery)).toEqual([FIND_TOKEN_FOR_UPDATE_SQL]);
      },
    );

    it.each([
      ['too short', 'short'],
      ['longer than 72 bytes', 'ñ'.repeat(37)],
      ['not a string', 12345678],
    ])(
      'rejects a password that is %s without using the link up',
      async (_label, password) => {
        await expect(
          build().reset(VALID_TOKEN, password),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(txQuery).not.toHaveBeenCalled();
      },
    );
  });
});
