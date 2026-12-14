import { ConfigService } from '@nestjs/config';

/** Where the frontend runs unless FRONTEND_URL says otherwise (same default as CORS_ORIGIN). */
export const DEFAULT_FRONTEND_URL = 'http://localhost:47173';

/** FRONTEND_URL without a trailing slash, for the links in the emails. Refuses anything but http(s). */
export function frontendUrl(config: ConfigService): string {
  const raw =
    config.get<string>('FRONTEND_URL')?.trim() || DEFAULT_FRONTEND_URL;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`FRONTEND_URL must be an http(s) URL, got "${raw}"`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`FRONTEND_URL must be an http(s) URL, got "${raw}"`);
  }
  return raw.replace(/\/+$/, '');
}
