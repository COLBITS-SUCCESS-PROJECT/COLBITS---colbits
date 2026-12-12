import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  InactiveDevicesService,
  NodeDeviceSilences,
} from '../device/inactive-devices.service';
import { classifyFault } from '../faults/fault-classification';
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
 *   - device silences: InactiveDevicesService.deviceSilencesOf (F-38, F-39).
 * A fault or alarm is listed when it STARTS in [from, to), the rule of the history (US20); one
 * that opened before `from` is not listed even while still open. Silences are every one that
 * touches the range, unclipped. A restricted user with device-level assignments only sees the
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
  ) {}

  async alarmsOf(
    nodeName: string,
    window: NodeTelemetryWindow,
    scope: ScopeContext,
    now: Date = new Date(),
  ): Promise<NodeAlarmsResponseDto> {
    const { from, to } = window;
    const area = await this.areaOf(nodeName, scope);

    const [fuseFaults, episodes, devices] = await Promise.all([
      this.historyService.fuseFaultsStartedIn(
        { nodes: [nodeName], fuses: area.fuses },
        { from, to, asOf: now },
      ),
      this.sourceAlarmEpisodes(nodeName, from),
      this.inactiveDevicesService.deviceSilencesOf(nodeName, from, to),
    ]);

    const alarms = [
      ...fuseFaults.map((fault) => fuseFaultAlarm(fault, now)),
      ...episodes
        .filter((episode) => startsIn(episode.startedAt, window))
        .filter((episode) =>
          isAllowed(
            episode.fuse === null ? area.transformers : area.fuses,
            episode.sourceId,
          ),
        )
        .map((episode) => sourceAlarm(episode, now)),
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

const startsIn = (start: Date, { from, to }: NodeTelemetryWindow) =>
  start.getTime() >= from.getTime() && start.getTime() < to.getTime();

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
