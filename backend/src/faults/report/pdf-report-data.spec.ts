import { BadRequestException } from '@nestjs/common';
import type { HistoryResponseDto } from '../../history/dto/history.dto';
import {
  DAY_MS,
  type HistorySelection,
  MAX_RANGE_DAYS,
  parseHistoryQuery,
} from '../../history/history-params';
import type {
  FaultIndicatorsResponseDto,
  LongestFaultDto,
  NodeFaultRankingDto,
} from '../dto/fault-indicators.dto';
import type { HistoryReport } from './history-report.service';
import {
  CHARTS_RULE,
  chartQuery,
  INDICATORS_RULE,
  PDF_RANKING_ROWS,
  pdfReportData,
} from './pdf-report-data';

const SELECTION: HistorySelection = {
  zoneIds: [],
  substationIds: [],
  circuitIds: [7],
  nodes: [],
};
const FIRST_DAY = new Date('2026-11-01T00:00:00.000-05:00');

/** The frontend's request for `days` whole Bogotá days: the last one ends at 23:59:59.999. */
function dayRange(days: number): { from: Date; to: Date } {
  return {
    from: FIRST_DAY,
    to: new Date(FIRST_DAY.getTime() + days * DAY_MS - 1),
  };
}

/** What GET /history decides for the same half-open range (its own parser, 366-day rule included). */
function parsedByHistory(from: Date, to: Date) {
  return parseHistoryQuery({
    from: from.toISOString(),
    to: to.toISOString(),
    circuit_id: '7',
  });
}

describe('chartQuery (SCRUM-329 · inclusive report range → GET /history half-open range)', () => {
  it('turns whole days into [first midnight, next midnight), the screen’s own /history request', () => {
    const query = chartQuery(dayRange(30), SELECTION);

    expect(query.from.toISOString()).toBe('2026-11-01T05:00:00.000Z');
    expect(query.to.toISOString()).toBe('2026-12-01T05:00:00.000Z');
    expect(query.interval).toBe('day');
    expect(query.selection).toBe(SELECTION);
  });

  it('keeps an instant at the inclusive end, and only it, inside the half-open range', () => {
    const range = dayRange(1);
    const query = chartQuery(range, SELECTION);

    expect(query.to.getTime() - 1).toBe(range.to.getTime());
    expect(range.to.getTime() < query.to.getTime()).toBe(true);
    expect(
      new Date(range.to.getTime() + 1).getTime() < query.to.getTime(),
    ).toBe(false);
  });

  it('carries the minimum-duration filter and its threshold override to GET /history (F-54)', () => {
    const on = chartQuery(
      { ...dayRange(30), minDurationFilter: true, minDurationMinutes: 5 },
      SELECTION,
    );
    expect(on).toMatchObject({
      minDurationFilter: true,
      minDurationMinutes: 5,
    });

    const off = chartQuery(
      { ...dayRange(30), minDurationFilter: false },
      SELECTION,
    );
    expect(off.minDurationFilter).toBe(false);
    expect(off.minDurationMinutes).toBeUndefined();
  });

  it('gives a single-instant report (from = to) a 1 ms chart range', () => {
    const query = chartQuery({ from: FIRST_DAY, to: FIRST_DAY }, SELECTION);
    expect(query.to.getTime() - query.from.getTime()).toBe(1);
    expect(query.interval).toBe('day');
  });

  it.each([
    [62, 'day'],
    [63, 'week'],
  ] as const)(
    'chooses the interval GET /history chooses for %i whole days (%s)',
    (days, interval) => {
      const query = chartQuery(dayRange(days), SELECTION);
      expect(query.interval).toBe(interval);
      expect(parsedByHistory(query.from, query.to).interval).toBe(interval);
    },
  );

  it('turns the longest frontend range (366 whole days) into exactly the 366 days GET /history accepts', () => {
    const query = chartQuery(dayRange(MAX_RANGE_DAYS), SELECTION);

    expect(query.to.getTime() - query.from.getTime()).toBe(
      MAX_RANGE_DAYS * DAY_MS,
    );
    expect(query.interval).toBe('week');
    expect(parsedByHistory(query.from, query.to)).toMatchObject({
      from: query.from,
      to: query.to,
      interval: 'week',
    });
  });

  it('reads 1 ms beyond the GET /history limit for an inclusive range of exactly 366 days (API clients only)', () => {
    // The export limit (to − from ≤ 366 days, inclusive end) lets an API client ask for 366 days
    // and 1 ms of instants; the frontend never does (its 366 days end at 23:59:59.999).
    const from = FIRST_DAY;
    const query = chartQuery(
      { from, to: new Date(from.getTime() + MAX_RANGE_DAYS * DAY_MS) },
      SELECTION,
    );

    expect(query.to.getTime() - query.from.getTime()).toBe(
      MAX_RANGE_DAYS * DAY_MS + 1,
    );
    expect(() => parsedByHistory(query.from, query.to)).toThrow(
      BadRequestException,
    );
  });
});

describe('pdfReportData (SCRUM-329 · F-77, F-79)', () => {
  const node = (index: number) =>
    ({ node: `N${index}`, fault_count: 10 - index }) as NodeFaultRankingDto;
  const fault = (index: number) =>
    ({ id: `F${index}`, duration_seconds: 900 - index }) as LongestFaultDto;

  const indicatorFields = {
    generated_at: '2026-12-09T15:00:00.000Z',
    total_faults: 7,
    duration: { average_seconds: 450, max_seconds: 900 },
    by_substation: [{ substation_id: 1, fault_count: 7 }],
    by_circuit: [{ circuit_id: 7, fault_count: 7 }],
    node_ranking: [1, 2, 3, 4, 5, 6, 7].map(node),
    longest_faults: [1, 2, 3].map(fault),
    minimum_duration_filter: {
      active: true,
      threshold_minutes: 2.5,
      threshold_seconds: 150,
    },
  };
  const indicators = indicatorFields as unknown as FaultIndicatorsResponseDto;

  const report = {
    metadata: {
      requested_by: 'Ana María Pérez',
      period: {
        from: '2026-11-01T00:00:00.000-05:00',
        to: '2026-11-01T23:59:59.999-05:00',
      },
      minimum_duration_filter: { active: true, threshold_minutes: 2.5 },
    },
    indicators,
  } as unknown as HistoryReport;

  const history = {
    interval: 'day',
    minimum_duration_filter: {
      active: true,
      threshold_minutes: 2.5,
      threshold_seconds: 150,
    },
    totals: { fuse_faults: 2, voltage_alarms: 1 },
    series: [
      {
        start: '2026-11-01T05:00:00.000Z',
        end: '2026-11-02T05:00:00.000Z',
        is_partial: false,
        fuse_faults: 2,
        voltage_alarms: 1,
      },
    ],
    phase_distribution: {
      single_phase: 1,
      two_phase: 1,
      three_phase: 0,
      unclassified: 0,
    },
  } as unknown as HistoryResponseDto;

  const chartPeriod = {
    from: '2026-11-01T00:00:00.000-05:00',
    to: '2026-11-02T00:00:00.000-05:00',
  };

  it('copies the report metadata and every indicator and chart figure as calculated', () => {
    const data = pdfReportData(report, history, chartPeriod);

    expect(data.metadata).toBe(report.metadata);
    expect(data.indicators).toMatchObject({
      total_faults: 7,
      duration: indicators.duration,
      by_substation: indicators.by_substation,
      by_circuit: indicators.by_circuit,
    });
    expect(data.charts).toEqual({
      rules: expect.any(Object),
      interval: 'day',
      totals: history.totals,
      series: history.series,
      phase_distribution: history.phase_distribution,
    });
  });

  it(`keeps the first ${PDF_RANKING_ROWS} rows of each ranking, in order, with the full count`, () => {
    const data = pdfReportData(report, history, chartPeriod);

    expect(data.indicators.node_ranking).toEqual({
      rows: indicators.node_ranking.slice(0, PDF_RANKING_ROWS),
      total: 7,
    });
    expect(data.indicators.longest_faults).toEqual({
      rows: indicators.longest_faults,
      total: 3,
    });
  });

  it('states the rules of each section: overlap with an inclusive end vs start in a half-open period, both with the filter', () => {
    const data = pdfReportData(report, history, chartPeriod);

    expect(data.indicators.rules).toEqual({
      counting: 'overlapping',
      period: { ...report.metadata.period, to_inclusive: true },
      minimum_duration_filter_applied: true,
      text: INDICATORS_RULE,
    });
    expect(data.charts.rules).toEqual({
      counting: 'started',
      period: { ...chartPeriod, to_inclusive: false },
      minimum_duration_filter_applied: true,
      text: CHARTS_RULE,
    });
  });

  it('declares the minimum-duration filter off for the indicators when it is off', () => {
    const off = {
      ...report,
      metadata: {
        ...report.metadata,
        minimum_duration_filter: { active: false, threshold_minutes: 2.5 },
      },
    } as HistoryReport;

    expect(
      pdfReportData(off, history, chartPeriod).indicators.rules
        .minimum_duration_filter_applied,
    ).toBe(false);
  });

  it('declares the filter on the charts only as GET /history applied it', () => {
    const unfiltered = {
      ...history,
      minimum_duration_filter: {
        active: false,
        threshold_minutes: 2.5,
        threshold_seconds: 150,
      },
    } as HistoryResponseDto;

    expect(
      pdfReportData(report, unfiltered, chartPeriod).charts.rules
        .minimum_duration_filter_applied,
    ).toBe(false);
  });

  it('keeps empty rankings empty, with a zero count', () => {
    const empty = {
      ...report,
      indicators: { ...indicatorFields, node_ranking: [], longest_faults: [] },
    } as unknown as HistoryReport;

    const data = pdfReportData(empty, history, chartPeriod);
    expect(data.indicators.node_ranking).toEqual({ rows: [], total: 0 });
    expect(data.indicators.longest_faults).toEqual({ rows: [], total: 0 });
  });
});
