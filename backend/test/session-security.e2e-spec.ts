import * as bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  IsolatedApp,
  startIsolatedApp,
  stopIsolatedApp,
} from './support/isolated-e2e';

// SCRUM-281 (NF-06), SCRUM-282 (NF-05) and SCRUM-303 through HTTP on the isolated database:
// - a session with no request for 15 minutes is closed, and a background refresh does not keep it open;
// - 5 wrong passwords in a row lock the account for 15 minutes, even for the right password;
// - a deactivated account loses its open sessions at once.
// Time passing is simulated by moving last_activity_at and locked_until back in the database.
// Each test uses its own throwaway user, removed at the end, so no other spec is ever locked out.

const LABEL = 'SCRUM-281/282/303 session security';
const PASSWORD = randomBytes(18).toString('base64url');
const PREFIX = 'session-e2e-';
const DOMAIN = '@test.local';
const NAMES = [
  'idle',
  'background',
  'logout',
  'lock',
  'unlock',
  'reset',
  'deactivated',
] as const;
type Name = (typeof NAMES)[number];
const userOf = (name: Name): string => `${PREFIX}${name}${DOMAIN}`;
const SESSION_NOT_VALID = 'Session expired or no longer valid';

async function remove(dataSource: DataSource): Promise<void> {
  // Sessions and lockouts go with their user (ON DELETE CASCADE).
  await dataSource.query('DELETE FROM users WHERE username LIKE $1', [
    `${PREFIX}%${DOMAIN}`,
  ]);
}

async function create(dataSource: DataSource): Promise<void> {
  const hash = await bcrypt.hash(PASSWORD, 4);
  for (const name of NAMES) {
    await dataSource.query(
      `INSERT INTO users (username, password_hash, role, is_active)
       VALUES ($1, $2, 'consultation user', TRUE)`,
      [userOf(name), hash],
    );
  }
}

describe('Session security: idle timeout, lockout, deactivated accounts (e2e)', () => {
  let started: IsolatedApp | undefined;

  beforeAll(async () => {
    started = await startIsolatedApp(LABEL, { remove, create });
  });

  afterAll(() => stopIsolatedApp(started, LABEL, remove));

  const http = () => {
    if (!started) throw new Error(`${LABEL} app did not start`);
    return request(started.app.getHttpServer());
  };
  const sql = <T>(text: string, params: unknown[]): Promise<T[]> => {
    if (!started) throw new Error(`${LABEL} app did not start`);
    return started.dataSource.query(text, params);
  };

  const login = (name: Name, password = PASSWORD) =>
    http()
      .post('/auth/login')
      .send({ username: userOf(name), password });
  const tokenOf = async (name: Name): Promise<string> =>
    (await login(name).expect(200)).body.access_token as string;
  const profile = (token: string, background = false) => {
    const call = http()
      .get('/auth/profile')
      .set('Authorization', `Bearer ${token}`);
    return background ? call.set('X-Background-Request', 'true') : call;
  };

  /** Moves the last request of the user's sessions this many minutes into the past. */
  const idleFor = (name: Name, minutes: number) =>
    sql(
      `UPDATE user_sessions SET last_activity_at = NOW() - make_interval(mins => $2::int)
        WHERE user_id = (SELECT id FROM users WHERE username = $1)`,
      [userOf(name), minutes],
    );
  const lastActivityOf = async (name: Name): Promise<Date> =>
    (
      await sql<{ last_activity_at: Date }>(
        `SELECT s.last_activity_at FROM user_sessions s JOIN users u ON u.id = s.user_id
          WHERE u.username = $1`,
        [userOf(name)],
      )
    )[0].last_activity_at;
  const failLogins = async (name: Name, times: number) => {
    for (let i = 0; i < times; i++) {
      await login(name, 'wrong-password').expect(401);
    }
  };

  describe('NF-06: 15 minutes without requests close the session', () => {
    it('keeps a session open while it is used, and closes it after 15 idle minutes', async () => {
      const token = await tokenOf('idle');
      await idleFor('idle', 14);
      await profile(token).expect(200);

      await idleFor('idle', 15);
      const res = await profile(token).expect(401);
      expect(res.body.message).toBe(SESSION_NOT_VALID);
      // A new login starts a new session.
      await profile(await tokenOf('idle')).expect(200);
    });

    it('accepts a background refresh without counting it as activity', async () => {
      const token = await tokenOf('background');
      await idleFor('background', 10);
      const before = await lastActivityOf('background');

      await profile(token, true).expect(200);
      expect(await lastActivityOf('background')).toEqual(before);

      await idleFor('background', 15);
      await profile(token, true).expect(401);
    });

    it('closes the session on logout', async () => {
      const token = await tokenOf('logout');
      await http()
        .post('/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      const sessions = await sql(
        `SELECT 1 FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE u.username = $1`,
        [userOf('logout')],
      );
      expect(sessions).toHaveLength(0);
    });
  });

  describe('NF-05: 5 wrong passwords in a row lock the account for 15 minutes', () => {
    it('refuses the right password while locked, with the same 401 as a wrong one', async () => {
      await failLogins('lock', 5);

      const res = await login('lock').expect(401);
      expect(res.body.message).toBe('Invalid credentials');
    });

    it('accepts the right password once the 15 minutes are over', async () => {
      await failLogins('unlock', 5);
      await login('unlock').expect(401);

      await sql(
        `UPDATE login_lockouts SET locked_until = NOW() - INTERVAL '1 second'
          WHERE user_id = (SELECT id FROM users WHERE username = $1)`,
        [userOf('unlock')],
      );
      await login('unlock').expect(200);
    });

    it('only counts failures in a row: a correct login starts the count again', async () => {
      await failLogins('reset', 4);
      await login('reset').expect(200);
      await failLogins('reset', 4);

      await login('reset').expect(200);
    });
  });

  describe('SCRUM-303: a deactivated account loses its sessions at once', () => {
    it('rejects the token of a user deactivated after logging in', async () => {
      const token = await tokenOf('deactivated');
      await profile(token).expect(200);

      await sql('UPDATE users SET is_active = FALSE WHERE username = $1', [
        userOf('deactivated'),
      ]);
      const res = await profile(token).expect(401);
      expect(res.body.message).toBe(SESSION_NOT_VALID);
    });
  });
});
