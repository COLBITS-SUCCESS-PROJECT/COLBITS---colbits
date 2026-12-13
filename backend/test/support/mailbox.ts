/**
 * Reads the Mailpit test mailbox of docker-compose.e2e.yml through its HTTP API
 * (MAILPIT_API_URL, set by scripts/test-e2e.mjs). Only used by the e2e tests.
 */

export interface ReceivedEmail {
  id: string;
  subject: string;
  to: string[];
  text: string;
  html: string;
}

interface SearchResult {
  messages: Array<{ ID: string }>;
}

interface MessageDetail {
  ID: string;
  Subject: string;
  To: Array<{ Address: string }>;
  Text: string;
  HTML: string;
}

const POLL_INTERVAL_MS = 200;
const DEFAULT_WAIT_MS = 10_000;

function apiUrl(path: string): string {
  const base = process.env.MAILPIT_API_URL;
  if (!base) {
    throw new Error(
      'MAILPIT_API_URL is not set: run the e2e tests with npm run test:e2e',
    );
  }
  return `${base.replace(/\/+$/, '')}${path}`;
}

async function call<T>(path: string, method = 'GET'): Promise<T> {
  const response = await fetch(apiUrl(path), { method });
  if (!response.ok) {
    throw new Error(`Mailpit ${method} ${path} answered ${response.status}`);
  }
  return (method === 'GET' ? response.json() : undefined) as Promise<T>;
}

const toQuery = (address: string) =>
  `?query=${encodeURIComponent(`to:"${address}"`)}`;

/** Deletes every email sent to this address. */
export async function clearMailbox(address: string): Promise<void> {
  await call(`/api/v1/search${toQuery(address)}`, 'DELETE');
}

/** Emails sent to this address, newest first. */
export async function emailsTo(address: string): Promise<ReceivedEmail[]> {
  const { messages } = await call<SearchResult>(
    `/api/v1/search${toQuery(address)}`,
  );
  const details = await Promise.all(
    messages.map(({ ID }) =>
      call<MessageDetail>(`/api/v1/message/${encodeURIComponent(ID)}`),
    ),
  );
  return details.map((detail) => ({
    id: detail.ID,
    subject: detail.Subject,
    to: detail.To.map((recipient) => recipient.Address),
    text: detail.Text,
    html: detail.HTML,
  }));
}

/** Waits until this address has `count` emails, and returns the newest one. */
export async function waitForEmail(
  address: string,
  count = 1,
  timeoutMs = DEFAULT_WAIT_MS,
): Promise<ReceivedEmail> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const emails = await emailsTo(address);
    if (emails.length >= count) return emails[0];
    if (Date.now() > deadline) {
      throw new Error(
        `Expected ${count} email(s) to ${address}, found ${emails.length}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}
