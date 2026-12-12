/**
 * SCRUM-339 · NF-02: authentication fixtures of the load test (prepared here because the SCRUM-338
 * scenario was not available). Creates 50 load-test accounts with a mix of scopes on a disposable
 * performance database and writes, for each one, the node whose history it requests.
 *
 * It refuses any database other than the disposable perf30 and perf366, and replaces only its own
 * `nf02-load-*@test.local` accounts, so it can run again. Every account gets the same password, read
 * from a file; nothing secret is printed or written.
 *
 * Usage, from backend/ (the DB_* variables as for the API):
 *   node test/load/nf02-load-users.mjs <passwordFile> <usersJsonOut>
 */
import bcrypt from 'bcrypt';
import { readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';

const ALLOWED_DATABASES = ['perf30', 'perf366'];
const USERNAME = (index) =>
  `nf02-load-${String(index).padStart(2, '0')}@test.local`;
// 50 accounts: 10 administrators, 20 circuit, 15 node and 5 single-fuse consultation users.
const MIX = [
  ['admin', 10],
  ['circuit', 20],
  ['node', 15],
  ['device', 5],
];

const [passwordFile, usersOut] = process.argv.slice(2);
if (!passwordFile || !usersOut) {
  console.error(
    'Usage: node test/load/nf02-load-users.mjs <passwordFile> <usersJsonOut>',
  );
  process.exit(2);
}
if (!ALLOWED_DATABASES.includes(process.env.DB_NAME ?? '')) {
  console.error(
    `Refused: DB_NAME must be one of ${ALLOWED_DATABASES.join(', ')}.`,
  );
  process.exit(2);
}

const password = readFileSync(passwordFile, 'utf8').trim();
const client = new pg.Client({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

await client.connect();
try {
  const nodes = (
    await client.query(
      `SELECT n.name AS node, n.circuit_id AS circuit,
              (SELECT f.custom_id FROM fuses_sets fs JOIN fuses f ON f.fuses_set_id = fs.id
                WHERE fs.node_id = n.name ORDER BY f.custom_id LIMIT 1) AS fuse
         FROM nodes n ORDER BY n.circuit_id, n.name`,
    )
  ).rows.filter((row) => row.fuse !== null);
  if (nodes.length === 0)
    throw new Error('The database has no nodes with fuses.');

  const hash = await bcrypt.hash(password, 10);
  const users = [];
  await client.query('BEGIN');
  await client.query(
    `DELETE FROM users WHERE username LIKE 'nf02-load-%@test.local'`,
  );

  let index = 0;
  for (const [kind, count] of MIX) {
    for (let k = 0; k < count; k += 1) {
      index += 1;
      // Spread the accounts over the network: a different node (and circuit) for each one.
      const target = nodes[(index * 7) % nodes.length];
      const role =
        kind === 'admin' ? 'Colbits administrator' : 'consultation user';
      const { rows } = await client.query(
        `INSERT INTO users (username, full_name, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, TRUE) RETURNING id`,
        [USERNAME(index), `NF-02 load user ${index}`, hash, role],
      );
      const scope =
        kind === 'circuit'
          ? ['circuit', String(target.circuit)]
          : kind === 'node'
            ? ['node', target.node]
            : kind === 'device'
              ? ['device', target.fuse]
              : null;
      if (scope) {
        await client.query(
          'INSERT INTO user_scopes (user_id, entity_type, entity_id) VALUES ($1, $2, $3)',
          [rows[0].id, scope[0], scope[1]],
        );
      }
      users.push({ username: USERNAME(index), kind, node: target.node });
    }
  }
  await client.query('COMMIT');
  writeFileSync(usersOut, `${JSON.stringify(users, null, 2)}\n`);
  console.log(
    `${users.length} load-test accounts on ${process.env.DB_NAME}: ` +
      MIX.map(([kind, count]) => `${count} ${kind}`).join(', '),
  );
} catch (error) {
  await client.query('ROLLBACK').catch(() => undefined);
  throw error;
} finally {
  await client.end();
}
