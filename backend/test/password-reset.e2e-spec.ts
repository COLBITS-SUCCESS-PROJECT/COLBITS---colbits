import * as bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  IsolatedApp,
  startIsolatedApp,
  stopIsolatedApp,
} from './support/isolated-e2e';
import { clearMailbox, ReceivedEmail, waitForEmail } from './support/mailbox';

// F-05 / NF-04 password recovery, end to end through HTTP, a real database and a real SMTP
// delivery to the Mailpit test mailbox of docker-compose.e2e.yml:
// - a Colbits administrator emails a reset link to an active consultation user; a consultation
//   user cannot; an administrator account and an inactive account get no link;
// - the recipient opens the link from the received email, sets a new password and logs in with
//   it; the old password and the sessions opened with it stop working; the hash is salted bcrypt;
// - an invalid, expired, already used or replaced link changes nothing and says why.
// Expiry is simulated by moving expires_at back in the database. Every user is a throwaway one,
// removed at the end with its tokens (ON DELETE CASCADE).

const LABEL = 'F-05 password reset';
const OLD_PASSWORD = randomBytes(18).toString('base64url');
const NEW_PASSWORD = `New-${randomBytes(12).toString('base64url')}`;
const PREFIX = 'reset-e2e-';
const DOMAIN = '@test.local';
const NAMES = [
  'admin',
  'happy',
  'expired',
  'replaced',
  'inactive',
  'viewer',
] as const;
type Name = (typeof NAMES)[number];
const userOf = (name: Name): string => `${PREFIX}${name}${DOMAIN}`;
const LINK_PATTERN =
  /http:\/\/localhost:47173\/reset-password\?token=([A-Za-z0-9_-]{43})/;

async function remove(dataSource: DataSource): Promise<void> {
  await dataSource.query('DELETE FROM users WHERE username LIKE $1', [
    `${PREFIX}%${DOMAIN}`,
  ]);
}

async function create(dataSource: DataSource): Promise<void> {
  const hash = await bcrypt.hash(OLD_PASSWORD, 4);
  for (const name of NAMES) {
    await dataSource.query(
      `INSERT INTO users (username, full_name, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        userOf(name),
        `Reset ${name}`,
        hash,
        name === 'admin' ? 'Colbits administrator' : 'consultation user',
        name !== 'inactive',
      ],
    );
  }
  for (const name of NAMES) await clearMailbox(userOf(name));
}

function tokenFrom(email: ReceivedEmail): string {
  const match = LINK_PATTERN.exec(email.text);
  if (!match) throw new Error(`No reset link in the email:\n${email.text}`);
  return match[1];
}

describe('Password reset by email (e2e)', () => {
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

  const login = (name: Name, password: string) =>
    http()
      .post('/auth/login')
      .send({ username: userOf(name), password });
  const tokenOf = async (name: Name, password = OLD_PASSWORD) =>
    (await login(name, password).expect(200)).body.access_token as string;
  const idOf = async (name: Name): Promise<number> =>
    (
      await sql<{ id: number }>('SELECT id FROM users WHERE username = $1', [
        userOf(name),
      ])
    )[0].id;
  /**
   * Sends the request and resolves to its response (a supertest request runs when awaited). The
   * id and the session come first: another request made while this one is being built would close
   * the server it was bound to.
   */
  const sendLink = async (name: Name, as: Name = 'admin') => {
    const id = await idOf(name);
    const session = await tokenOf(as);
    return http()
      .post(`/users/${id}/password-reset`)
      .set('Authorization', `Bearer ${session}`);
  };
  const sendLinkStatus = async (name: Name, as: Name = 'admin') =>
    (await sendLink(name, as)).status;
  const verify = (token: unknown) =>
    http().post('/auth/password-reset/verify').send({ token });
  const confirm = (token: unknown, password = NEW_PASSWORD) =>
    http().post('/auth/password-reset/confirm').send({ token, password });

  describe('who can send a link', () => {
    it('refuses a request without a session', async () => {
      await http()
        .post(`/users/${await idOf('happy')}/password-reset`)
        .expect(401);
    });

    it('refuses a consultation user, for another account and for their own', async () => {
      expect(await sendLinkStatus('happy', 'viewer')).toBe(403);
      expect(await sendLinkStatus('viewer', 'viewer')).toBe(403);
    });

    it('sends nothing for an inactive account or an administrator account', async () => {
      expect(await sendLinkStatus('inactive')).toBe(409);
      expect(await sendLinkStatus('admin')).toBe(400);
      const session = await tokenOf('admin');
      await http()
        .post('/users/999999/password-reset')
        .set('Authorization', `Bearer ${session}`)
        .expect(404);
    });
  });

  describe('a valid link', () => {
    let token: string;
    let email: ReceivedEmail;
    let sessionBefore: string;

    beforeAll(async () => {
      sessionBefore = await tokenOf('happy');
      const sent = await sendLink('happy');
      expect(sent.status).toBe(200);
      expect(sent.body).toEqual({
        email: userOf('happy'),
        expires_at: expect.any(String),
      });
      email = await waitForEmail(userOf('happy'));
      token = tokenFrom(email);
    });

    it('arrives at the address of the account, in Spanish and English', () => {
      expect(email.to).toEqual([userOf('happy')]);
      expect(email.subject).toBe(
        'COLBITS: restablece tu contraseña / Reset your password',
      );
      expect(email.text).toContain('Hola, Reset happy:');
      expect(email.text).toContain('Hello Reset happy,');
      expect(email.html).toContain(`reset-password?token=${token}`);
    });

    it('is only stored as a hash', async () => {
      const rows = await sql<{ token_hash: string }>(
        'SELECT token_hash FROM password_reset_tokens WHERE user_id = $1',
        [await idOf('happy')],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(rows[0].token_hash).not.toContain(token);
    });

    it('opens, sets a new password, and the old one stops working', async () => {
      await verify(token).expect(200);

      await confirm(token, 'short').expect(400);
      // A refused password does not use the link up.
      await verify(token).expect(200);

      await confirm(token).expect(200, { message: 'Password updated' });

      await login('happy', OLD_PASSWORD).expect(401);
      await login('happy', NEW_PASSWORD).expect(200);
      // The session opened with the old password ended.
      await http()
        .get('/auth/profile')
        .set('Authorization', `Bearer ${sessionBefore}`)
        .expect(401);
    });

    it('stores the new password as a salted bcrypt hash (NF-04)', async () => {
      const [{ password_hash }] = await sql<{ password_hash: string }>(
        'SELECT password_hash FROM users WHERE username = $1',
        [userOf('happy')],
      );
      expect(password_hash).toMatch(/^\$2[aby]\$\d{2}\$.{53}$/);
      expect(password_hash).not.toContain(NEW_PASSWORD);
      await expect(bcrypt.compare(NEW_PASSWORD, password_hash)).resolves.toBe(
        true,
      );
    });

    it('cannot be used a second time', async () => {
      await verify(token)
        .expect(400)
        .expect(({ body }) => expect(body).toMatchObject({ reason: 'used' }));
      await confirm(token, 'Another-Password-1')
        .expect(400)
        .expect(({ body }) => expect(body).toMatchObject({ reason: 'used' }));
      await login('happy', NEW_PASSWORD).expect(200);
    });
  });

  describe('links that cannot be used', () => {
    it.each([
      ['a made-up token', randomBytes(32).toString('base64url')],
      ['a malformed token', 'not-a-token'],
      ['no token', undefined],
    ])('rejects %s as invalid', async (_label, token) => {
      await verify(token)
        .expect(400)
        .expect(({ body }) =>
          expect(body).toMatchObject({ reason: 'invalid' }),
        );
      await confirm(token)
        .expect(400)
        .expect(({ body }) =>
          expect(body).toMatchObject({ reason: 'invalid' }),
        );
    });

    it('rejects an expired link and keeps the old password', async () => {
      expect(await sendLinkStatus('expired')).toBe(200);
      const token = tokenFrom(await waitForEmail(userOf('expired')));
      await sql(
        `UPDATE password_reset_tokens SET expires_at = NOW() - interval '1 minute'
         WHERE user_id = $1`,
        [await idOf('expired')],
      );

      await verify(token)
        .expect(400)
        .expect(({ body }) =>
          expect(body).toMatchObject({ reason: 'expired' }),
        );
      await confirm(token)
        .expect(400)
        .expect(({ body }) =>
          expect(body).toMatchObject({ reason: 'expired' }),
        );
      await login('expired', OLD_PASSWORD).expect(200);
    });

    it('a new link makes the previous one invalid', async () => {
      expect(await sendLinkStatus('replaced')).toBe(200);
      const first = tokenFrom(await waitForEmail(userOf('replaced'), 1));
      expect(await sendLinkStatus('replaced')).toBe(200);
      const second = tokenFrom(await waitForEmail(userOf('replaced'), 2));
      expect(second).not.toBe(first);

      await verify(first)
        .expect(400)
        .expect(({ body }) =>
          expect(body).toMatchObject({ reason: 'invalid' }),
        );
      await verify(second).expect(200);
    });

    it('stops working when the account is deactivated', async () => {
      expect(await sendLinkStatus('viewer')).toBe(200);
      const token = tokenFrom(await waitForEmail(userOf('viewer')));
      await sql('UPDATE users SET is_active = FALSE WHERE username = $1', [
        userOf('viewer'),
      ]);
      await confirm(token)
        .expect(400)
        .expect(({ body }) =>
          expect(body).toMatchObject({ reason: 'invalid' }),
        );
    });
  });
});
