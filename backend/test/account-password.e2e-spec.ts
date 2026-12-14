import * as bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  IsolatedApp,
  startIsolatedApp,
  stopIsolatedApp,
} from './support/isolated-e2e';
import { clearMailbox, waitForEmail } from './support/mailbox';

// F-07 + F-05 end to end, through HTTP, a real database and the Mailpit test mailbox:
// - an administrator creates a consultation user, who gets their username and temporary password
//   by email and logs in with it;
// - the signed-in user changes their password: the old one and every open session stop working,
//   and the new one is a salted bcrypt hash (NF-04);
// - a wrong current password counts as a failed login, so guessing it locks the account (NF-05).
// Every user is a throwaway one, removed at the end.

const LABEL = 'F-05/F-07 account password';
const PREFIX = 'account-e2e-';
const DOMAIN = '@test.local';
const userOf = (name: string): string => `${PREFIX}${name}${DOMAIN}`;
const ADMIN = userOf('admin');
const LOCKED = userOf('locked');
const NEWCOMER = userOf('newcomer');
const ADMIN_PASSWORD = randomBytes(18).toString('base64url');
const TEMPORARY_PASSWORD = `Tmp-${randomBytes(9).toString('base64url')}`;
const NEW_PASSWORD = `New-${randomBytes(12).toString('base64url')}`;

async function remove(dataSource: DataSource): Promise<void> {
  await dataSource.query('DELETE FROM users WHERE username LIKE $1', [
    `${PREFIX}%${DOMAIN}`,
  ]);
}

async function create(dataSource: DataSource): Promise<void> {
  const hash = await bcrypt.hash(ADMIN_PASSWORD, 4);
  await dataSource.query(
    `INSERT INTO users (username, full_name, password_hash, role, is_active) VALUES
       ($1, 'Account admin', $3, 'Colbits administrator', TRUE),
       ($2, 'Account locked', $3, 'consultation user', TRUE)`,
    [ADMIN, LOCKED, hash],
  );
  await clearMailbox(NEWCOMER);
}

describe('Welcome email and change password (e2e)', () => {
  let started: IsolatedApp | undefined;

  beforeAll(async () => {
    started = await startIsolatedApp(LABEL, { remove, create });
  });

  afterAll(() => stopIsolatedApp(started, LABEL, remove));

  const http = () => {
    if (!started) throw new Error(`${LABEL} app did not start`);
    return request(started.app.getHttpServer());
  };
  const login = (username: string, password: string) =>
    http().post('/auth/login').send({ username, password });
  const tokenOf = async (username: string, password: string) =>
    (await login(username, password).expect(200)).body.access_token as string;
  const changePassword = (token: string, current: unknown, next: unknown) =>
    http()
      .post('/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ current_password: current, new_password: next });

  it('emails the temporary password to a new user, who logs in with it', async () => {
    const admin = await tokenOf(ADMIN, ADMIN_PASSWORD);
    const created = await http()
      .post('/users')
      .set('Authorization', `Bearer ${admin}`)
      .send({
        username: NEWCOMER,
        full_name: 'Nora Newcomer',
        password: TEMPORARY_PASSWORD,
      })
      .expect(201);
    expect(created.body).toMatchObject({
      username: NEWCOMER,
      welcome_email_sent: true,
    });

    const email = await waitForEmail(NEWCOMER);
    expect(email.to).toEqual([NEWCOMER]);
    expect(email.subject).toBe(
      'COLBITS: tu cuenta fue creada / Your account was created',
    );
    expect(email.text).toContain(`Usuario: ${NEWCOMER}`);
    expect(email.text).toContain(`Contraseña temporal: ${TEMPORARY_PASSWORD}`);
    expect(email.text).toContain(`Temporary password: ${TEMPORARY_PASSWORD}`);
    expect(email.text).toContain('http://localhost:47173/login');

    await login(NEWCOMER, TEMPORARY_PASSWORD).expect(200);
  });

  it('changes the password: the old one and every open session stop working', async () => {
    const session = await tokenOf(NEWCOMER, TEMPORARY_PASSWORD);
    const otherSession = await tokenOf(NEWCOMER, TEMPORARY_PASSWORD);

    await changePassword(session, 'not-the-password', NEW_PASSWORD)
      .expect(400)
      .expect(({ body }) =>
        expect(body.message).toBe('Current password is incorrect'),
      );
    await changePassword(session, TEMPORARY_PASSWORD, 'short').expect(400);
    await changePassword(
      session,
      TEMPORARY_PASSWORD,
      TEMPORARY_PASSWORD,
    ).expect(400);

    await changePassword(session, TEMPORARY_PASSWORD, NEW_PASSWORD).expect(
      200,
      {
        message: 'Password changed',
      },
    );

    for (const token of [session, otherSession]) {
      await http()
        .get('/auth/profile')
        .set('Authorization', `Bearer ${token}`)
        .expect(401);
    }
    await login(NEWCOMER, TEMPORARY_PASSWORD).expect(401);
    await login(NEWCOMER, NEW_PASSWORD).expect(200);

    const [{ password_hash }] = (await started!.dataSource.query(
      'SELECT password_hash FROM users WHERE username = $1',
      [NEWCOMER],
    )) as Array<{ password_hash: string }>;
    expect(password_hash).toMatch(/^\$2[aby]\$\d{2}\$.{53}$/);
    expect(password_hash).not.toContain(NEW_PASSWORD);
  });

  it('needs a session', async () => {
    await http()
      .post('/auth/change-password')
      .send({ current_password: 'x', new_password: NEW_PASSWORD })
      .expect(401);
  });

  it('locks the account after 5 wrong current passwords (NF-05)', async () => {
    const session = await tokenOf(LOCKED, ADMIN_PASSWORD);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await changePassword(session, `wrong-${attempt}`, NEW_PASSWORD).expect(
        400,
      );
    }

    await changePassword(session, ADMIN_PASSWORD, NEW_PASSWORD).expect(429);
    // The lock is the login lock: the right password cannot log in either.
    await login(LOCKED, ADMIN_PASSWORD).expect(401);
  });
});
