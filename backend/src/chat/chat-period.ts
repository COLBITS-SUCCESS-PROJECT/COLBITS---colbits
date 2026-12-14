/**
 * SPEC-CHAT §6.1 · Period of a fault or opening question, always in Colombian time
 * (America/Bogota, UTC-05:00 all year: Colombia has no daylight saving time). Pure function.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const BOGOTA_OFFSET_MS = -5 * HOUR_MS;

export const MAX_PERIOD_DAYS = 90;
export const MAX_PERIOD_HOURS = 72;

export interface ChatPeriod {
  from: Date;
  to: Date;
  /** Short label for the scope note: "Hoy", "Últimos 3 días". */
  label: string;
  /** How the period reads inside a sentence: "hoy", "en los últimos 3 días". */
  phrase: string;
}

export type PeriodResult =
  | { kind: 'ok'; period: ChatPeriod }
  | { kind: 'out_of_range'; unit: 'days' | 'hours'; requested: number };

/** 00:00 Bogotá of the day `days` before the day of `now`. */
export function startOfBogotaDay(now: Date, days = 0): Date {
  const local = now.getTime() + BOGOTA_OFFSET_MS;
  const midnightLocal = Math.floor(local / DAY_MS) * DAY_MS;
  return new Date(midnightLocal - BOGOTA_OFFSET_MS - days * DAY_MS);
}

function startOfBogotaWeek(now: Date): Date {
  const today = startOfBogotaDay(now);
  // Day of week of the local date: getUTCDay on the shifted instant. Monday = 0 days back.
  const weekday = new Date(today.getTime() + BOGOTA_OFFSET_MS).getUTCDay();
  return startOfBogotaDay(now, (weekday + 6) % 7);
}

function startOfBogotaMonth(now: Date): Date {
  const local = new Date(now.getTime() + BOGOTA_OFFSET_MS);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) -
      BOGOTA_OFFSET_MS,
  );
}

function ok(from: Date, to: Date, label: string, phrase: string): PeriodResult {
  return { kind: 'ok', period: { from, to, label, phrase } };
}

function lastDays(now: Date, days: number): PeriodResult {
  if (days < 1 || days > MAX_PERIOD_DAYS) {
    return { kind: 'out_of_range', unit: 'days', requested: days };
  }
  const label = days === 1 ? 'Último día' : `Últimos ${days} días`;
  const phrase = days === 1 ? 'en el último día' : `en los últimos ${days} días`;
  return ok(new Date(now.getTime() - days * DAY_MS), now, label, phrase);
}

function lastHours(now: Date, hours: number): PeriodResult {
  if (hours < 1 || hours > MAX_PERIOD_HOURS) {
    return { kind: 'out_of_range', unit: 'hours', requested: hours };
  }
  const label = hours === 1 ? 'Última hora' : `Últimas ${hours} horas`;
  const phrase =
    hours === 1 ? 'en la última hora' : `en las últimas ${hours} horas`;
  return ok(new Date(now.getTime() - hours * HOUR_MS), now, label, phrase);
}

/** `text` must already be normalized (normalize()). Without a period word the period is today. */
export function resolvePeriod(text: string, now: Date): PeriodResult {
  const lastN = /\bultim[oa]s (\d+) (dias?|horas?)\b/.exec(text);
  if (lastN) {
    const amount = Number(lastN[1]);
    return lastN[2].startsWith('hora')
      ? lastHours(now, amount)
      : lastDays(now, amount);
  }
  if (/\bultima hora\b/.test(text)) return lastHours(now, 1);
  if (/\bultima semana\b/.test(text)) return lastDays(now, 7);
  if (/\bultimo mes\b/.test(text)) return lastDays(now, 30);
  if (/\b(esta|de la) semana\b/.test(text)) {
    return ok(startOfBogotaWeek(now), now, 'Esta semana', 'esta semana');
  }
  if (/\b(este|del) mes\b/.test(text)) {
    return ok(startOfBogotaMonth(now), now, 'Este mes', 'este mes');
  }
  if (/\bayer\b/.test(text)) {
    return ok(startOfBogotaDay(now, 1), startOfBogotaDay(now), 'Ayer', 'ayer');
  }
  return ok(startOfBogotaDay(now), now, 'Hoy', 'hoy');
}
