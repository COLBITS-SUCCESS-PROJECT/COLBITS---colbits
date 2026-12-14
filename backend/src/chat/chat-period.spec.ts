import { resolvePeriod } from './chat-period';
import { normalize } from './chat-text';

// 2026-12-14 09:00 in Bogotá (UTC-05:00), a Monday.
const NOW = new Date('2026-12-14T14:00:00Z');
const periodOf = (text: string) => resolvePeriod(normalize(text), NOW);

function range(text: string) {
  const result = periodOf(text);
  if (result.kind !== 'ok') throw new Error(`no period for "${text}"`);
  return {
    from: result.period.from.toISOString(),
    to: result.period.to.toISOString(),
    label: result.period.label,
  };
}

describe('resolvePeriod (SPEC-CHAT §6.1)', () => {
  it('[CA-CHAT-12] without a period word: today from 00:00 Bogotá to now', () => {
    expect(range('¿qué fallas hubo?')).toEqual({
      from: '2026-12-14T05:00:00.000Z',
      to: '2026-12-14T14:00:00.000Z',
      label: 'Hoy',
    });
  });

  it('[CA-CHAT-12] ayer: the whole previous Bogotá day', () => {
    expect(range('fallas de ayer')).toEqual({
      from: '2026-12-13T05:00:00.000Z',
      to: '2026-12-14T05:00:00.000Z',
      label: 'Ayer',
    });
  });

  it('[CA-CHAT-12] últimos 3 días: now minus 3 days', () => {
    expect(range('fallas en los últimos 3 días')).toEqual({
      from: '2026-12-11T14:00:00.000Z',
      to: '2026-12-14T14:00:00.000Z',
      label: 'Últimos 3 días',
    });
  });

  it('[CA-CHAT-12] últimos 200 días is out of range and queries nothing', () => {
    expect(periodOf('fallas de los últimos 200 días')).toEqual({
      kind: 'out_of_range',
      unit: 'days',
      requested: 200,
    });
    expect(periodOf('aperturas de las ultimas 100 horas')).toEqual({
      kind: 'out_of_range',
      unit: 'hours',
      requested: 100,
    });
  });

  it('esta semana starts on Monday and este mes on the 1st, in Bogotá', () => {
    expect(range('esta semana').from).toBe('2026-12-14T05:00:00.000Z');
    const sunday = resolvePeriod('esta semana', new Date('2026-12-14T03:00:00Z'));
    expect(sunday.kind === 'ok' && sunday.period.from.toISOString()).toBe(
      '2026-12-07T05:00:00.000Z',
    );
    expect(range('este mes').from).toBe('2026-12-01T05:00:00.000Z');
    // B7: "del mes" and "de la semana" are the same periods.
    expect(range('aperturas del mes').label).toBe('Este mes');
    expect(range('fallas de la semana').label).toBe('Esta semana');
  });

  it('última semana, último mes and últimas N horas', () => {
    expect(range('la última semana').from).toBe('2026-12-07T14:00:00.000Z');
    expect(range('el último mes').from).toBe('2026-11-14T14:00:00.000Z');
    expect(range('últimas 24 horas')).toMatchObject({
      from: '2026-12-13T14:00:00.000Z',
      label: 'Últimas 24 horas',
    });
  });
});
