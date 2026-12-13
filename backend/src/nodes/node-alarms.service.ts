import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  InactiveDevicesService,
  NodeDeviceSilences,
} from '../device/inactive-devices.service';
import {
  type LowEnergyEpisode,
  LowEnergyAlertsService,
} from '../device/low-energy-alerts.service';
import {
  FREE_FALL_ALERTS_SQL,
  FREE_FALL_ALERT_PARAMETERS,
  type FalconAlertRow,
  OVERLOAD_ALERTS_SQL,
  type OverloadAlertRow,
  RESOLVED_FREE_FALL_ALERTS_SQL,
  RESOLVED_OVERLOAD_ALERTS_SQL,
  RESOLVED_SOLAR_PANEL_ALERTS_SQL,
  type ResolvedFalconAlertRow,
  type ResolvedOverloadAlertRow,
  SOLAR_PANEL_ALERTS_SQL,
  toFalconAlertDto,
  toOverloadAlertDto,
  toResolvedFalconAlertDto,
  toResolvedOverloadAlertDto,
} from '../faults/device-alert-queries';
import type { ActiveFaultDto } from '../faults/dto/faults.dto';
import { classifyFault } from '../faults/fault-classification';
import { FaultsService } from '../faults/faults.service';
import type { FuseFault } from '../faults/fault-grouping';
import {
  ACTIVE_SOURCE_ALARMS_SQL,
  RESOLVED_SOURCE_ALARMS_SQL,
  SOURCE_ALARM_PATTERNS,
  type SourceAlarmEpisode,
  type SourceAlarmEpisodeRow,
  type SourceAlarmRow,
  toSourceAlarmEpisode,
} from '../faults/source-alarms';
import type { HistorySelection } from '../history/history-params';
import { HistoryService } from '../history/history.service';
import { ScopeContext } from '../scope/scope.types';
import {
  NodeAlarmDto,
  NodeAlarmsResponseDto,
  NodeDeviceInactivityDto,
} from './dto/node-alarms.dto';
import { Node } from './node.entity';
import { NodeTelemetryWindow } from './node-telemetry-params';

const MINUTE_MS = 60_000;
const BEGINNING = new Date(0);

/** A source or device alarm with the kind of element it belongs to (fuse or transformer). */
interface SourcedAlarm {
  device: 'FALCON' | 'SMAC';
  alarm: NodeAlarmDto;
}

/** What a user may read of one node: null = every fuse / transformer of it. */
interface NodeArea {
  fuses: readonly string[] | null;
  transformers: readonly string[] | null;
}

/**
 * F-43, F-74 (SCRUM-326): the Alarm history tab of the node view. Built only from the engines that
 * already exist, so this view never disagrees with the live list or the history:
 *   - fuse faults: HistoryService.fuseFaultsStartedIn (F-48 grouping and classification);
 *   - source alarms (NO_VOLTAGE, PHASE_LOSS, PHASE_OUT_OF_RANGE): the source-alarm queries;
 *   - device alarms (FREE_FALL, SOLAR_PANEL_FAILURE, OVERLOAD_UNBALANCE, LOW_ENERGY): the queries
 *     and mappers of the live / resolved lists and LowEnergyAlertsService.episodesOf. They are what
 *     tells a device problem from a network one, the purpose of the view;
 *   - device silences: InactiveDevicesService.deviceSilencesOf (F-38, F-39). They are the summary
 *     of the tab, so DEVICE_INACTIVITY is not repeated in the list.
 * A fault or alarm is listed when it was ACTIVE at some moment of [from, to): it started before
 * `to` and is still open or ended after `from`, so one that began before the range is listed too,
 * with its real start and full duration. Silences follow the same rule, unclipped. A restricted
 * user with device-level assignments only sees the
 * fuses and transformers assigned (fails closed, as the history).
 */
@Injectable()
export class NodeAlarmsService {
  private readonly logger = new Logger(NodeAlarmsService.name);

  constructor(
    @InjectRepository(Node)
    private readonly nodesRepository: Repository<Node>,
    private readonly historyService: HistoryService,
    private readonly inactiveDevicesService: InactiveDevicesService,
    private readonly lowEnergyAlertsService: LowEnergyAlertsService,
    private readonly faultsService: FaultsService,
  ) {}

  async alarmsOf(
    nodeName: string,
    window: NodeTelemetryWindow,
    scope: ScopeContext,
    now: Date = new Date(),
  ): Promise<NodeAlarmsResponseDto> {
    const { from, to } = window;
    const area = await this.areaOf(nodeName, scope);

    const [fuseFaults, episodes, deviceAlarms, devices] = await Promise.all([
      this.historyService.fuseFaultsStartedIn(
        { nodes: [nodeName], fuses: area.fuses },
        // From the beginning: a fault opened before the range may still be active in it. The
        // engine only returns faults by start, and the events of one node are few.
        { from: BEGINNING, to, asOf: now },
      ),
      this.sourceAlarmEpisodes(nodeName, from),
      this.deviceAlarms(nodeName, from, now),
      this.inactiveDevicesService.deviceSilencesOf(nodeName, from, to),
    ]);

    // Source and device alarms: one per fuse (Falcon) or transformer (SMAC), checked against both.
    const sourced: SourcedAlarm[] = [
      ...episodes.map((episode) => ({
        device: episode.fuse === null ? ('SMAC' as const) : ('FALCON' as const),
        alarm: sourceAlarm(episode, now),
      })),
      ...deviceAlarms,
    ];

    const alarms = [
      ...fuseFaults
        .map((fault) => fuseFaultAlarm(fault, now))
        .filter((alarm) => activeIn(alarm, window)),
      ...sourced
        .filter(({ alarm }) => activeIn(alarm, window))
        .filter(({ device, alarm }) =>
          isAllowed(
            device === 'FALCON' ? area.fuses : area.transformers,
            alarm.source_id,
          ),
        )
        .map(({ alarm }) => alarm),
    ].sort(newestFirst);

    return {
      node: nodeName,
      from: from.toISOString(),
      to: to.toISOString(),
      alarms,
      devices: devices
        .filter((device) =>
          isAllowed(
            device.kind === 'FALCON' ? area.fuses : area.transformers,
            device.sourceId,
          ),
        )
        .map(toDeviceDto),
    };
  }

  /**
   * The node inside the scope, with the history's rules (device-level assignments included), or
   * 404 "Node not found" whatever the cause, so the endpoint never reveals which nodes exist (F-10).
   */
  private async areaOf(
    nodeName: string,
    scope: ScopeContext,
  ): Promise<NodeArea> {
    const selection: HistorySelection = {
      zoneIds: [],
      substationIds: [],
      circuitIds: [],
      nodes: [nodeName],
    };
    try {
      const [fuseArea, transformerArea] = await Promise.all([
        this.historyService.resolveArea(scope, selection),
        this.historyService.resolveTransformerArea(scope, selection),
      ]);
      if (!fuseArea.nodes.includes(nodeName)) throw new NotFoundException();
      return {
        fuses: fuseArea.fuses,
        transformers: transformerArea.transformers,
      };
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new NotFoundException('Node not found');
      }
      throw error;
    }
  }

  /**
   * Device alarms of the node, open and resolved (resolved ones ending in [from, now]), with the
   * queries and mappers of the live and resolved fault lists (FREE_FALL, SOLAR_PANEL_FAILURE,
   * OVERLOAD_UNBALANCE) and of the low-energy panel (LOW_ENERGY, F-44, F-45). DEVICE_INACTIVITY is
   * not listed: the silences are the `devices` of the response.
   */
  private async deviceAlarms(
    nodeName: string,
    from: Date,
    now: Date,
  ): Promise<SourcedAlarm[]> {
    const nodes = [nodeName];
    const window = [from.toISOString(), now.toISOString()];
    const { thresholds, warnings } =
      this.faultsService.getDeviceAlertThresholds();
    warnings.forEach((warning) => this.logger.debug(warning));
    const limits = [
      thresholds.overloadPercent,
      thresholds.voltageUnbalancePercent,
      thresholds.currentUnbalancePercent,
    ];

    const [
      freeFall,
      solar,
      overload,
      resolvedFreeFall,
      resolvedSolar,
      resolvedOverload,
      lowEnergy,
    ]: [
      FalconAlertRow[],
      FalconAlertRow[],
      OverloadAlertRow[],
      ResolvedFalconAlertRow[],
      ResolvedFalconAlertRow[],
      ResolvedOverloadAlertRow[],
      LowEnergyEpisode[],
    ] = await Promise.all([
      this.nodesRepository.query(FREE_FALL_ALERTS_SQL, [
        nodes,
        ...FREE_FALL_ALERT_PARAMETERS,
      ]),
      this.nodesRepository.query(SOLAR_PANEL_ALERTS_SQL, [nodes]),
      this.nodesRepository.query(OVERLOAD_ALERTS_SQL, [nodes, ...limits]),
      this.nodesRepository.query(RESOLVED_FREE_FALL_ALERTS_SQL, [
        nodes,
        ...FREE_FALL_ALERT_PARAMETERS,
        ...window,
      ]),
      this.nodesRepository.query(RESOLVED_SOLAR_PANEL_ALERTS_SQL, [
        nodes,
        ...window,
      ]),
      this.nodesRepository.query(RESOLVED_OVERLOAD_ALERTS_SQL, [
        nodes,
        ...limits,
        ...window,
      ]),
      this.lowEnergyAlertsService.episodesOf(nodeName, from, now),
    ]);

    const faults: ActiveFaultDto[] = [
      ...freeFall.map((row) => toFalconAlertDto('FREE_FALL', row, now)),
      ...solar.map((row) => toFalconAlertDto('SOLAR_PANEL_FAILURE', row, now)),
      ...overload
        .map((row) => toOverloadAlertDto(row, thresholds, now))
        .filter((dto): dto is ActiveFaultDto => dto !== null),
      ...resolvedFreeFall.map((row) =>
        toResolvedFalconAlertDto('FREE_FALL', row),
      ),
      ...resolvedSolar.map((row) =>
        toResolvedFalconAlertDto('SOLAR_PANEL_FAILURE', row),
      ),
      ...resolvedOverload.map((row) => toResolvedOverloadAlertDto(row)),
    ];

    return [
      ...faults.map((dto) => ({
        device: dto.device,
        alarm: faultAlarm(dto, now),
      })),
      ...lowEnergy.map((episode) => ({
        device: episode.kind,
        alarm: lowEnergyAlarm(episode, now),
      })),
    ];
  }

  /** Open and resolved source-alarm episodes of the node; resolved ones only if they end at or after `from`. */
  private async sourceAlarmEpisodes(
    nodeName: string,
    from: Date,
  ): Promise<SourceAlarmEpisode[]> {
    const [activeRows, resolvedRows]: [
      SourceAlarmRow[],
      SourceAlarmEpisodeRow[],
    ] = await Promise.all([
      this.nodesRepository.query(ACTIVE_SOURCE_ALARMS_SQL, [
        [nodeName],
        ...SOURCE_ALARM_PATTERNS,
      ]),
      this.nodesRepository.query(RESOLVED_SOURCE_ALARMS_SQL, [
        [nodeName],
        ...SOURCE_ALARM_PATTERNS,
        from.toISOString(),
      ]),
    ]);

    const rows: SourceAlarmEpisodeRow[] = [
      ...activeRows.map((row) => ({ ...row, ended_at: null })),
      ...resolvedRows,
    ];
    const episodes: SourceAlarmEpisode[] = [];
    for (const row of rows) {
      const mapped = toSourceAlarmEpisode(row);
      if ('episode' in mapped) episodes.push(mapped.episode);
      else {
        this.logger.warn(
          `Source alarm ${row.event_code} of ${row.source_id} skipped: ${mapped.skipped}`,
        );
      }
    }
    return episodes;
  }
}

const isAllowed = (allowed: readonly string[] | null, sourceId: string) =>
  allowed === null || allowed.includes(sourceId);

/** Active at some moment of [from, to): started before `to`, and open or ended after `from`. */
const activeIn = (
  { start, end }: NodeAlarmDto,
  { from, to }: NodeTelemetryWindow,
) =>
  Date.parse(start) < to.getTime() &&
  (end === null || Date.parse(end) > from.getTime());

/** Whole minutes from start to end, or to `now` while open; never negative. */
export function durationMinutes(
  start: Date,
  end: Date | null,
  now: Date,
): number {
  return Math.max(
    0,
    Math.floor(((end ?? now).getTime() - start.getTime()) / MINUTE_MS),
  );
}

/** A grouped fuse fault, with the id the live fault list gives it (`<fuses_set_id>:<start>`). */
export function fuseFaultAlarm(fault: FuseFault, now: Date): NodeAlarmDto {
  const fuses = [...new Set(fault.openings.map((opening) => opening.fuseId))];
  return {
    id: `${fault.fusesSetId}:${fault.startedAt.toISOString()}`,
    type: 'FUSE_OPENING',
    classification: classifyFault(
      fault.openings.map((opening) => opening.phase),
    ),
    source_id: fuses.join(', '),
    channel: null,
    start: fault.startedAt.toISOString(),
    end: fault.endedAt?.toISOString() ?? null,
    duration_minutes: durationMinutes(fault.startedAt, fault.endedAt, now),
  };
}

export function sourceAlarm(
  episode: SourceAlarmEpisode,
  now: Date,
): NodeAlarmDto {
  return {
    id: episode.id,
    type: episode.alertType,
    classification: null,
    source_id: episode.sourceId,
    channel: episode.channel,
    start: episode.startedAt.toISOString(),
    end: episode.endedAt?.toISOString() ?? null,
    duration_minutes: durationMinutes(episode.startedAt, episode.endedAt, now),
  };
}

/**
 * A device alert as the live and resolved fault lists build it (same id, start and end), as a row
 * of the node history. The duration is recomputed against `now` like every other row.
 */
export function faultAlarm(dto: ActiveFaultDto, now: Date): NodeAlarmDto {
  const start = new Date(dto.started_at);
  const end = dto.ended_at === null ? null : new Date(dto.ended_at);
  return {
    id: dto.id,
    type: dto.alert_type,
    classification: null,
    source_id: dto.source_id ?? '',
    channel: dto.channel,
    start: start.toISOString(),
    end: end?.toISOString() ?? null,
    duration_minutes: durationMinutes(start, end, now),
  };
}

/** A low-energy episode (F-44 supercapacitors, F-45 battery), with the device-alert id pattern. */
export function lowEnergyAlarm(
  episode: LowEnergyEpisode,
  now: Date,
): NodeAlarmDto {
  return {
    id: `LOW_ENERGY:${episode.sourceId}:${episode.startedAt.toISOString()}`,
    type: 'LOW_ENERGY',
    classification: null,
    source_id: episode.sourceId,
    channel: null,
    start: episode.startedAt.toISOString(),
    end: episode.endedAt?.toISOString() ?? null,
    duration_minutes: durationMinutes(episode.startedAt, episode.endedAt, now),
  };
}

/** Newest start first; ties by id, so the order is stable. */
function newestFirst(a: NodeAlarmDto, b: NodeAlarmDto): number {
  return (
    Date.parse(b.start) - Date.parse(a.start) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

function toDeviceDto(device: NodeDeviceSilences): NodeDeviceInactivityDto {
  return {
    hw_id: device.hwId,
    source_id: device.sourceId,
    kind: device.kind,
    periods: device.periods.map((period) => ({
      start: period.start.toISOString(),
      end: period.end?.toISOString() ?? null,
    })),
  };
}
