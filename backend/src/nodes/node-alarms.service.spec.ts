import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { InactiveDevicesService } from '../device/inactive-devices.service';
import { LowEnergyAlertsService } from '../device/low-energy-alerts.service';
import {
  FREE_FALL_ALERTS_SQL,
  RESOLVED_FREE_FALL_ALERTS_SQL,
  RESOLVED_OVERLOAD_ALERTS_SQL,
} from '../faults/device-alert-queries';
import { FaultsService } from '../faults/faults.service';
import type { FuseFault } from '../faults/fault-grouping';
import {
  ACTIVE_SOURCE_ALARMS_SQL,
  RESOLVED_SOURCE_ALARMS_SQL,
  SOURCE_ALARM_PATTERNS,
} from '../faults/source-alarms';
import { HistoryService } from '../history/history.service';
import { ScopeContext } from '../scope/scope.types';
import { Node } from './node.entity';
import { NodeAlarmsService, durationMinutes } from './node-alarms.service';

const NODE = '0000100002';
const FROM = new Date('2026-09-01T00:00:00.000Z');
const TO = new Date('2026-10-01T00:00:00.000Z');
const NOW = TO;
const SCOPE: ScopeContext = { kind: 'unrestricted' };
const d = (iso: string) => new Date(iso);

const resolvedFuseFault: FuseFault = {
  fusesSetId: 12,
  openings: [
    {
      fuseId: `${NODE}-A-R`,
      phase: 'R',
      openedAt: d('2026-09-27T20:41:00Z'),
      closedAt: d('2026-09-27T21:00:00Z'),
    },
    {
      fuseId: `${NODE}-A-S`,
      phase: 'S',
      openedAt: d('2026-09-27T20:42:00Z'),
      closedAt: d('2026-09-27T21:04:00Z'),
    },
  ],
  startedAt: d('2026-09-27T20:41:00Z'),
  endedAt: d('2026-09-27T21:04:00Z'),
  state: 'RESOLVED',
};

const openFuseFault: FuseFault = {
  fusesSetId: 13,
  openings: [
    {
      fuseId: `${NODE}-B-T`,
      phase: 'T',
      openedAt: d('2026-09-30T23:00:00Z'),
      closedAt: null,
    },
  ],
  startedAt: d('2026-09-30T23:00:00Z'),
  endedAt: null,
  state: 'OPEN',
};

const sourceRow = (overrides: Record<string, unknown> = {}) => ({
  event_code: '131421',
  started_at: '2026-09-29T10:00:00Z',
  source_id: `${NODE}-A-R`,
  node_id: NODE,
  circuit_id: 1,
  circuit_name: 'CTO 1',
  fuses_set_id: 12,
  branch: 'A',
  phase: 'R',
  ...overrides,
});

const smacEpisode = sourceRow({
  event_code: '051421A',
  started_at: '2026-09-19T17:55:00Z',
  ended_at: '2026-09-19T19:21:00Z',
  source_id: `${NODE}-T1`,
  fuses_set_id: null,
  branch: null,
  phase: null,
});

/** Case C: it starts before the range and ends inside it, so it is active in it. */
const episodeStartedBefore = sourceRow({
  started_at: '2026-08-30T00:00:00Z',
  ended_at: '2026-09-02T00:00:00Z',
});

const silences = [
  {
    kind: 'FALCON' as const,
    hwId: '1301000004',
    sourceId: `${NODE}-A-R`,
    periods: [
      { start: d('2026-09-10T09:00:00Z'), end: d('2026-09-10T12:00:00Z') },
    ],
  },
  {
    kind: 'SMAC' as const,
    hwId: '2201000001',
    sourceId: `${NODE}-T1`,
    periods: [{ start: d('2026-09-30T20:00:00Z'), end: null }],
  },
];

const falconAlertRow = (overrides: Record<string, unknown> = {}) => ({
  source_id: `${NODE}-A-S`,
  node_id: NODE,
  circuit_id: 1,
  circuit_name: 'CTO 1',
  fuses_set_id: 12,
  branch: 'A',
  phase: 'S',
  started_at: '2026-09-25T08:00:00Z',
  ...overrides,
});

/** Device alarms: an open free fall, a resolved overload, and a free fall that started before `from` and ended inside. */
const DEVICE_ROWS = new Map<string, unknown[]>([
  [FREE_FALL_ALERTS_SQL, [falconAlertRow()]],
  [
    RESOLVED_FREE_FALL_ALERTS_SQL,
    [
      falconAlertRow({
        started_at: '2026-08-31T23:00:00Z',
        ended_at: '2026-09-01T01:00:00Z',
      }),
    ],
  ],
  [
    RESOLVED_OVERLOAD_ALERTS_SQL,
    [
      {
        source_id: `${NODE}-T1`,
        node_id: NODE,
        circuit_id: 1,
        circuit_name: 'CTO 1',
        started_at: '2026-09-15T12:00:00Z',
        ended_at: '2026-09-15T14:30:00Z',
      },
    ],
  ],
]);

const LOW_ENERGY_EPISODES = [
  {
    kind: 'SMAC' as const,
    sourceId: `${NODE}-T1`,
    startedAt: d('2026-09-05T00:00:00Z'),
    endedAt: d('2026-09-06T00:00:00Z'),
  },
];

const THRESHOLDS = {
  overloadPercent: 80,
  voltageUnbalancePercent: 3,
  currentUnbalancePercent: null,
};

function serviceWith(
  options: {
    fuses?: string[] | null;
    transformers?: string[] | null;
    resolveError?: Error;
    withDeviceAlarms?: boolean;
  } = {},
) {
  const repository = {
    query: jest.fn((sql: string) =>
      Promise.resolve(
        sql === ACTIVE_SOURCE_ALARMS_SQL
          ? [sourceRow()]
          : sql === RESOLVED_SOURCE_ALARMS_SQL
            ? [smacEpisode, episodeStartedBefore]
            : options.withDeviceAlarms
              ? (DEVICE_ROWS.get(sql) ?? [])
              : [],
      ),
    ),
  };
  const resolve = <T>(value: T) =>
    options.resolveError
      ? jest.fn().mockRejectedValue(options.resolveError)
      : jest.fn().mockResolvedValue(value);
  const historyService = {
    resolveArea: resolve({ nodes: [NODE], fuses: options.fuses ?? null }),
    resolveTransformerArea: resolve({
      nodes: [NODE],
      transformers: options.transformers ?? null,
    }),
    fuseFaultsStartedIn: jest
      .fn()
      .mockResolvedValue([resolvedFuseFault, openFuseFault]),
  };
  const inactiveDevicesService = {
    deviceSilencesOf: jest.fn().mockResolvedValue(silences),
  };
  const lowEnergyAlertsService = {
    episodesOf: jest
      .fn()
      .mockResolvedValue(options.withDeviceAlarms ? LOW_ENERGY_EPISODES : []),
  };
  const faultsService = {
    getDeviceAlertThresholds: jest
      .fn()
      .mockReturnValue({ thresholds: THRESHOLDS, warnings: [] }),
  };
  const service = new NodeAlarmsService(
    repository as unknown as Repository<Node>,
    historyService as unknown as HistoryService,
    inactiveDevicesService as unknown as InactiveDevicesService,
    lowEnergyAlertsService as unknown as LowEnergyAlertsService,
    faultsService as unknown as FaultsService,
  );
  return {
    service,
    repository,
    historyService,
    inactiveDevicesService,
    lowEnergyAlertsService,
  };
}

const WINDOW = { from: FROM, to: TO };

describe('NodeAlarmsService (SCRUM-326 · F-43, F-74)', () => {
  it('lists the fuse faults and source alarms active in the range, newest first', async () => {
    const { service } = serviceWith();

    const result = await service.alarmsOf(NODE, WINDOW, SCOPE, NOW);

    expect(result.node).toBe(NODE);
    expect(result.from).toBe(FROM.toISOString());
    expect(result.to).toBe(TO.toISOString());
    expect(result.alarms).toEqual([
      {
        id: `13:2026-09-30T23:00:00.000Z`,
        type: 'FUSE_OPENING',
        classification: 'MONOPHASIC',
        source_id: `${NODE}-B-T`,
        channel: null,
        start: '2026-09-30T23:00:00.000Z',
        end: null,
        duration_minutes: 60,
      },
      {
        id: `NO_VOLTAGE:${NODE}-A-R:2026-09-29T10:00:00.000Z`,
        type: 'NO_VOLTAGE',
        classification: null,
        source_id: `${NODE}-A-R`,
        channel: null,
        start: '2026-09-29T10:00:00.000Z',
        end: null,
        duration_minutes: 38 * 60,
      },
      {
        id: `12:2026-09-27T20:41:00.000Z`,
        type: 'FUSE_OPENING',
        classification: 'BIPHASIC',
        source_id: `${NODE}-A-R, ${NODE}-A-S`,
        channel: null,
        start: '2026-09-27T20:41:00.000Z',
        end: '2026-09-27T21:04:00.000Z',
        duration_minutes: 23,
      },
      {
        id: `PHASE_LOSS:${NODE}-T1:A:2026-09-19T17:55:00.000Z`,
        type: 'PHASE_LOSS',
        classification: null,
        source_id: `${NODE}-T1`,
        channel: 'A',
        start: '2026-09-19T17:55:00.000Z',
        end: '2026-09-19T19:21:00.000Z',
        duration_minutes: 86,
      },
      {
        id: `NO_VOLTAGE:${NODE}-A-R:2026-08-30T00:00:00.000Z`,
        type: 'NO_VOLTAGE',
        classification: null,
        source_id: `${NODE}-A-R`,
        channel: null,
        start: '2026-08-30T00:00:00.000Z',
        end: '2026-09-02T00:00:00.000Z',
        duration_minutes: 3 * 24 * 60,
      },
    ]);
  });

  it('reads only this node: the history engine with its area and the source alarms ending from `from`', async () => {
    const { service, repository, historyService, inactiveDevicesService } =
      serviceWith();

    await service.alarmsOf(NODE, WINDOW, SCOPE, NOW);

    expect(historyService.resolveArea).toHaveBeenCalledWith(SCOPE, {
      zoneIds: [],
      substationIds: [],
      circuitIds: [],
      nodes: [NODE],
    });
    expect(historyService.fuseFaultsStartedIn).toHaveBeenCalledWith(
      { nodes: [NODE], fuses: null },
      { from: new Date(0), to: TO, asOf: NOW },
    );
    expect(repository.query).toHaveBeenCalledWith(ACTIVE_SOURCE_ALARMS_SQL, [
      [NODE],
      ...SOURCE_ALARM_PATTERNS,
    ]);
    expect(repository.query).toHaveBeenCalledWith(RESOLVED_SOURCE_ALARMS_SQL, [
      [NODE],
      ...SOURCE_ALARM_PATTERNS,
      FROM.toISOString(),
    ]);
    expect(inactiveDevicesService.deviceSilencesOf).toHaveBeenCalledWith(
      NODE,
      FROM,
      TO,
    );
  });

  it('lists the device alarms active in the range with the live-list ids (F-74: device problems)', async () => {
    const { service } = serviceWith({ withDeviceAlarms: true });

    const result = await service.alarmsOf(NODE, WINDOW, SCOPE, NOW);
    const deviceAlarms = result.alarms.filter((alarm) =>
      ['FREE_FALL', 'OVERLOAD_UNBALANCE', 'LOW_ENERGY'].includes(alarm.type),
    );

    expect(deviceAlarms).toEqual([
      {
        id: `FREE_FALL:${NODE}-A-S:2026-09-25T08:00:00.000Z`,
        type: 'FREE_FALL',
        classification: null,
        source_id: `${NODE}-A-S`,
        channel: null,
        start: '2026-09-25T08:00:00.000Z',
        end: null,
        duration_minutes: 136 * 60,
      },
      {
        id: `OVERLOAD_UNBALANCE:${NODE}-T1:2026-09-15T12:00:00.000Z`,
        type: 'OVERLOAD_UNBALANCE',
        classification: null,
        source_id: `${NODE}-T1`,
        channel: null,
        start: '2026-09-15T12:00:00.000Z',
        end: '2026-09-15T14:30:00.000Z',
        duration_minutes: 150,
      },
      {
        id: `LOW_ENERGY:${NODE}-T1:2026-09-05T00:00:00.000Z`,
        type: 'LOW_ENERGY',
        classification: null,
        source_id: `${NODE}-T1`,
        channel: null,
        start: '2026-09-05T00:00:00.000Z',
        end: '2026-09-06T00:00:00.000Z',
        duration_minutes: 24 * 60,
      },
      {
        id: `FREE_FALL:${NODE}-A-S:2026-08-31T23:00:00.000Z`,
        type: 'FREE_FALL',
        classification: null,
        source_id: `${NODE}-A-S`,
        channel: null,
        start: '2026-08-31T23:00:00.000Z',
        end: '2026-09-01T01:00:00.000Z',
        duration_minutes: 120,
      },
    ]);
    expect(result.alarms.map((alarm) => alarm.type)).not.toContain(
      'DEVICE_INACTIVITY',
    );
  });

  it('reads the device alarms of this node only, resolved ones ending in [from, now]', async () => {
    const { service, repository, lowEnergyAlertsService } = serviceWith();

    await service.alarmsOf(NODE, WINDOW, SCOPE, NOW);

    expect(repository.query).toHaveBeenCalledWith(
      RESOLVED_OVERLOAD_ALERTS_SQL,
      [[NODE], 80, 3, null, FROM.toISOString(), NOW.toISOString()],
    );
    expect(lowEnergyAlertsService.episodesOf).toHaveBeenCalledWith(
      NODE,
      FROM,
      NOW,
    );
  });

  it('lists fuse faults opened before the range while still active in it, and drops the ones over before it', async () => {
    const { service, historyService } = serviceWith();
    const opened = (
      set: number,
      start: string,
      end: string | null,
    ): FuseFault => ({
      ...openFuseFault,
      fusesSetId: set,
      startedAt: d(start),
      endedAt: end === null ? null : d(end),
      state: end === null ? 'OPEN' : 'RESOLVED',
    });
    historyService.fuseFaultsStartedIn.mockResolvedValue([
      // Case D: open since before the range.
      opened(20, '2026-07-01T00:00:00Z', null),
      // Case C: ends inside the range.
      opened(21, '2026-08-28T00:00:00Z', '2026-09-03T00:00:00Z'),
      // Over before the range, and ending exactly at `from` (half-open): not listed.
      opened(22, '2026-08-01T00:00:00Z', '2026-08-02T00:00:00Z'),
      opened(23, '2026-08-31T00:00:00Z', FROM.toISOString()),
    ]);

    const result = await service.alarmsOf(NODE, WINDOW, SCOPE, NOW);

    expect(
      result.alarms
        .filter((alarm) => alarm.type === 'FUSE_OPENING')
        .map((alarm) => alarm.id.split(':')[0]),
    ).toEqual(['21', '20']);
  });

  it('returns every device with its silences, unclipped (the client merges them, F-74)', async () => {
    const { service } = serviceWith();

    const result = await service.alarmsOf(NODE, WINDOW, SCOPE, NOW);

    expect(result.devices).toEqual([
      {
        hw_id: '1301000004',
        source_id: `${NODE}-A-R`,
        kind: 'FALCON',
        periods: [
          {
            start: '2026-09-10T09:00:00.000Z',
            end: '2026-09-10T12:00:00.000Z',
          },
        ],
      },
      {
        hw_id: '2201000001',
        source_id: `${NODE}-T1`,
        kind: 'SMAC',
        periods: [{ start: '2026-09-30T20:00:00.000Z', end: null }],
      },
    ]);
  });

  it('with device-level assignments, only gives the assigned fuses and transformers', async () => {
    const { service, historyService } = serviceWith({
      fuses: [`${NODE}-B-T`],
      transformers: [],
      withDeviceAlarms: true,
    });

    const result = await service.alarmsOf(NODE, WINDOW, SCOPE, NOW);

    expect(historyService.fuseFaultsStartedIn).toHaveBeenCalledWith(
      { nodes: [NODE], fuses: [`${NODE}-B-T`] },
      expect.anything(),
    );
    // Fuse A-S, fuse A-R and the transformer are not assigned, whatever the alarm; fuse faults are filtered upstream.
    expect(result.alarms.map((alarm) => alarm.type)).toEqual([
      'FUSE_OPENING',
      'FUSE_OPENING',
    ]);
    expect(result.devices).toEqual([]);
  });

  it('answers the same 404 for a node that does not exist or is outside the scope (F-10)', async () => {
    const { service, historyService, inactiveDevicesService } = serviceWith({
      resolveError: new NotFoundException('Selection not found'),
    });

    await expect(service.alarmsOf(NODE, WINDOW, SCOPE, NOW)).rejects.toThrow(
      new NotFoundException('Node not found'),
    );
    expect(historyService.fuseFaultsStartedIn).not.toHaveBeenCalled();
    expect(inactiveDevicesService.deviceSilencesOf).not.toHaveBeenCalled();
  });

  it('lets other errors through unchanged', async () => {
    const error = new Error('connection lost');
    const { service } = serviceWith({ resolveError: error });

    await expect(service.alarmsOf(NODE, WINDOW, SCOPE, NOW)).rejects.toBe(
      error,
    );
  });
});

describe('durationMinutes', () => {
  it('counts whole minutes to the end, or to now while open, never negative', () => {
    const start = d('2026-09-01T10:00:00Z');

    expect(durationMinutes(start, d('2026-09-01T10:23:59Z'), NOW)).toBe(23);
    expect(durationMinutes(start, null, d('2026-09-01T11:00:00Z'))).toBe(60);
    expect(durationMinutes(start, d('2026-09-01T09:00:00Z'), NOW)).toBe(0);
  });
});
