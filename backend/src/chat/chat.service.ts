import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../auth/user.entity';
import type { InactiveDeviceDto } from '../device/dto/inactive-devices.dto';
import {
  DEFAULT_WINDOW_HOURS,
  InactiveDevicesService,
} from '../device/inactive-devices.service';
import { ActiveFaultsService } from '../faults/active-faults.service';
import type { FuseFault } from '../faults/fault-grouping';
import type { ReportTable } from '../faults/report/report-columns';
import { xlsxWorkbook } from '../faults/report/report-xlsx';
import type { HistorySelection } from '../history/history-params';
import { type HistoryArea, HistoryService } from '../history/history.service';
import { Node } from '../nodes/node.entity';
import { applyNodeScope } from '../scope/scope-query.helper';
import type { ScopeContext } from '../scope/scope.types';
import {
  type CatalogRow,
  type Place,
  type PlaceCatalog,
  type PlaceType,
  buildCatalog,
  nodesOfArea,
  notFoundText,
  placeLabel,
  resolveArea,
} from './chat-area';
import {
  type DeviceKind,
  type DeviceSelection,
  kindsOf,
  resolveDevice,
} from './chat-device';
import {
  AREA_HAS_RECORDS_SQL,
  CATALOG_SQL,
  DEVICES_BY_NODE_SQL,
  FUSE_SET_NODES_SQL,
  type DeviceRow,
  type FuseSetNodeRow,
} from './chat-devices.sql';
import {
  type ChatAnswerBody,
  type ChatData,
  type PhaseAlarm,
  controlAnswer,
  devicesExcelFilename,
  handleDataIntent,
  isControlIntent,
  isPeriodIntent,
} from './chat-handlers';
import { detectIntent } from './chat-intents';
import {
  MESSAGES,
  STARTER_SUGGESTIONS,
  bogotaDateTime,
  bogotaIso,
  questionFor,
} from './chat-messages';
import { type ChatPeriod, resolvePeriod } from './chat-period';
import { normalize } from './chat-text';
import type { ChatAnswerDto } from './dto/chat-answer.dto';

/** DC-05: the place catalog of a user is reused for this long. */
export const CATALOG_CACHE_MS = 60_000;

/** One element of the Excel export query (§6.5); none = the whole scope. */
export interface DevicesExportFilter {
  type: PlaceType;
  id: number | string;
}

export interface DevicesExport {
  content: Uint8Array;
  filename: string;
}

/**
 * SPEC-CHAT §2 · Rule-based assistant: normalize → intent → place → period → handler → template.
 * No language model and no free queries (RF-IA): every figure comes from the existing services or
 * from the read-only statements of chat-devices.sql.ts, inside the user scope.
 */
@Injectable()
export class ChatService {
  private readonly catalogs = new Map<string, { expiresAt: number; catalog: PlaceCatalog }>();

  constructor(
    @InjectRepository(Node)
    private readonly nodesRepository: Repository<Node>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly inactiveDevicesService: InactiveDevicesService,
    private readonly historyService: HistoryService,
    private readonly activeFaultsService: ActiveFaultsService,
  ) {}

  async answer(
    userId: number,
    scope: ScopeContext,
    message: string,
    now: Date = new Date(),
  ): Promise<ChatAnswerDto> {
    const text = normalize(message);
    const intent = detectIntent(text);
    const reply = (body: ChatAnswerBody): ChatAnswerDto => ({
      generated_at: bogotaIso(now),
      intent,
      ...body,
    });

    // F-87: a write request (and help or not understood) never reaches a data service.
    if (isControlIntent(intent)) return reply(controlAnswer(intent));

    let period: ChatPeriod = todayOf(now);
    if (isPeriodIntent(intent)) {
      const resolved = resolvePeriod(text, now);
      if (resolved.kind === 'out_of_range') {
        const longest = resolvePeriod(
          resolved.unit === 'days' ? 'ultimos 90 dias' : 'ultimas 72 horas',
          now,
        );
        return reply(
          clarification(
            MESSAGES.periodLimit(resolved.unit),
            longest.kind === 'ok' ? [questionFor(intent, null, longest.period)] : [],
          ),
        );
      }
      period = resolved.period;
    }

    const catalog = await this.catalogFor(userId, scope, now);
    const area = resolveArea(text, catalog);
    if (area.kind === 'not_found') {
      // F-86: same answer for an unknown place and one outside the scope.
      return reply(
        clarification(notFoundText(area.type, area.value), [...STARTER_SUGGESTIONS]),
      );
    }
    if (area.kind === 'ambiguous') {
      return reply(
        clarification(
          MESSAGES.ambiguous,
          area.options.map((place) => questionFor(intent, place, period)),
        ),
      );
    }

    const place = area.kind === 'place' ? area.place : null;
    return reply(
      await handleDataIntent(
        intent,
        {
          place,
          nodes: nodesOfArea(place, catalog),
          period,
          now,
          catalog,
          device: resolveDevice(text),
        },
        this.dataFor(scope),
      ),
    );
  }

  /** §6.5 and §13.1: devices per node of the area as XLSX. A place outside the scope gives zero rows (F-80, F-86). */
  async devicesByNodeXlsx(
    userId: number,
    scope: ScopeContext,
    filter: DevicesExportFilter | null,
    device: DeviceSelection = 'ALL',
    now: Date = new Date(),
  ): Promise<DevicesExport> {
    const catalog = await this.catalogFor(userId, scope, now);
    const place =
      filter === null
        ? null
        : (catalog.places.find(
            (candidate) =>
              candidate.type === filter.type && String(candidate.id) === String(filter.id),
          ) ?? undefined);
    // undefined: the element does not exist or is outside the scope; never say which.
    const nodes = place === undefined ? [] : nodesOfArea(place, catalog);
    const kinds = kindsOf(device);
    const rows = await this.devicesOfNodes(nodes, kinds);
    const areaLabel =
      place === undefined ? unknownPlaceLabel(filter as DevicesExportFilter) : placeLabel(place);

    type NodeEntry = { row: DeviceRow; devices: Record<DeviceKind, Set<string>> };
    const perNode = new Map<string, NodeEntry>();
    for (const row of rows) {
      const entry =
        perNode.get(row.node_name) ??
        ({ row, devices: { FALCON: new Set(), SMAC: new Set() } } as NodeEntry);
      entry.devices[row.kind].add(row.hw_id);
      perNode.set(row.node_name, entry);
    }
    const installed = (kind: DeviceKind) =>
      new Set(rows.filter((row) => row.kind === kind).map((row) => row.hw_id)).size;
    const nodesWith = (kind: DeviceKind) =>
      [...perNode.values()].filter((entry) => entry.devices[kind].size > 0).length;

    const SHEET_NAMES: Record<DeviceSelection, string> = {
      FALCON: 'Falcons por nodo',
      SMAC: 'SMAC por nodo',
      ALL: 'Dispositivos por nodo',
    };
    const COUNT_HEADERS: Record<DeviceKind, string> = {
      FALCON: 'Cantidad de Falcons',
      SMAC: 'Cantidad de SMAC',
    };
    const NOUNS: Record<DeviceKind, string> = { FALCON: 'Falcon', SMAC: 'SMAC' };
    const ELEMENTS: Record<DeviceKind, string> = { FALCON: 'Fusible', SMAC: 'Transformador' };

    const sheets: ReportTable[] = [
      {
        name: 'Reporte',
        headers: ['Campo', 'Valor'],
        rows: [
          ['Solicitado por', await this.requestedBy(userId)],
          ['Generado', `${bogotaDateTime(now)} (hora de Colombia)`],
          ['Área consultada', areaLabel],
          ...kinds.flatMap((kind): [string, number][] => [
            [`Nodos con ${NOUNS[kind]}`, nodesWith(kind)],
            [kind === 'FALCON' ? 'Falcons instalados' : 'SMAC instalados', installed(kind)],
          ]),
        ],
      },
      {
        name: SHEET_NAMES[device],
        headers: ['Nodo', 'Circuito', 'Subestación', ...kinds.map((kind) => COUNT_HEADERS[kind])],
        rows: [...perNode.values()]
          .sort((a, b) => a.row.node_name.localeCompare(b.row.node_name))
          .map(({ row, devices }) => [
            row.node_name,
            row.circuit_name,
            row.substation_name,
            ...kinds.map((kind) => devices[kind].size),
          ]),
      },
      {
        name: 'Detalle',
        headers: ['Nodo', 'Tipo', 'Elemento', 'Dispositivo'],
        rows: rows.map((row) => [
          row.node_name,
          NOUNS[row.kind],
          `${ELEMENTS[row.kind]} ${row.source_id}`,
          row.hw_id,
        ]),
      },
    ];

    return {
      content: xlsxWorkbook(sheets),
      filename: devicesExcelFilename(device, areaLabel, now),
    };
  }

  /** §5.1: in-scope nodes with their ancestors, cached per user for CATALOG_CACHE_MS (DC-05). */
  private async catalogFor(
    userId: number,
    scope: ScopeContext,
    now: Date,
  ): Promise<PlaceCatalog> {
    const key = `${userId}:${scope.kind}`;
    const cached = this.catalogs.get(key);
    if (cached && cached.expiresAt > now.getTime()) return cached.catalog;

    const nodesQuery = this.nodesRepository.createQueryBuilder('node').select(['node.name']);
    applyNodeScope(nodesQuery, 'node.name', scope);
    const names = (await nodesQuery.getMany()).map((node) => node.name);
    const rows: CatalogRow[] =
      names.length === 0 ? [] : await this.nodesRepository.query(CATALOG_SQL, [names]);

    const catalog = buildCatalog(rows);
    this.catalogs.set(key, { expiresAt: now.getTime() + CATALOG_CACHE_MS, catalog });
    return catalog;
  }

  private async devicesOfNodes(
    nodes: readonly string[],
    kinds: readonly DeviceKind[],
  ): Promise<DeviceRow[]> {
    if (nodes.length === 0 || kinds.length === 0) return [];
    return this.nodesRepository.query(DEVICES_BY_NODE_SQL, [[...nodes], [...kinds]]);
  }

  /** What the handlers read, bound to the user scope of this request. */
  private dataFor(scope: ScopeContext): ChatData {
    return {
      devicesOfNodes: (nodes, kinds) => this.devicesOfNodes(nodes, kinds),

      inactiveDevices: async (nodes, now, kinds): Promise<InactiveDeviceDto[]> => {
        const inArea = new Set(nodes);
        const wanted = new Set<string>(kinds);
        const { devices } = await this.inactiveDevicesService.inactiveDevices(
          scope,
          DEFAULT_WINDOW_HOURS,
          now,
        );
        // Same order as the monitoring list (RN-I05): the service already sorted them.
        return devices.filter(
          (device) => wanted.has(device.kind) && device.inactive_now && inArea.has(device.node),
        );
      },

      transformersOf: async (place, period, now) => {
        const selection = selectionOf(place);
        try {
          return await this.historyService.transformerIndicators(
            scope,
            { from: period.from, to: widenedTo(period), interval: 'day', selection },
            now,
          );
        } catch {
          // The area has no SMAC in the scope (404 of the transformer area): nothing to read.
          return null;
        }
      },

      phaseAlarmsOf: async (nodes, period, now) => this.phaseAlarmsOf(scope, nodes, period, now),

      faultsOf: async (place, period, now) => {
        const area = await this.historyArea(scope, place);
        if (area.nodes.length === 0) {
          return { faults: [], hasRecords: false, setNodes: new Map() };
        }
        const to = widenedTo(period);
        const [faults, [records]] = await Promise.all([
          this.historyService.fuseFaultsStartedIn(area, { from: period.from, to, asOf: now }),
          this.nodesRepository.query(AREA_HAS_RECORDS_SQL, [
            [...area.nodes],
            period.from.toISOString(),
            to.toISOString(),
            area.fuses === null ? null : [...area.fuses],
          ]) as Promise<{ has_records: boolean }[]>,
        ]);
        return {
          faults,
          hasRecords: records?.has_records === true,
          setNodes: await this.fuseSetNodes(faults, area.nodes),
        };
      },
    };
  }

  /** §5.3: the history area of the place (device-level scope included), as the history view. */
  private async historyArea(scope: ScopeContext, place: Place | null): Promise<HistoryArea> {
    try {
      return await this.historyService.resolveArea(scope, selectionOf(place));
    } catch {
      // The place came from the in-scope catalog; a 404 here only means it left the scope since.
      return { nodes: [], fuses: [] };
    }
  }

  /**
   * §13.2 and DC-15: SMAC phase alarms of the nodes that overlap the period: active ones that started
   * before its end, and resolved ones that ended after its start and started before its end.
   */
  private async phaseAlarmsOf(
    scope: ScopeContext,
    nodes: readonly string[],
    period: ChatPeriod,
    now: Date,
  ): Promise<PhaseAlarm[]> {
    if (nodes.length === 0) return [];
    const inArea = new Set(nodes);
    const [{ faults }, resolved] = await Promise.all([
      this.activeFaultsService.activeFaults(scope, now),
      this.activeFaultsService.resolvedSourceAlarms(scope, period.from),
    ]);
    const isPhase = (type: string): type is PhaseAlarm['alertType'] =>
      type === 'PHASE_LOSS' || type === 'PHASE_OUT_OF_RANGE';
    const periodEnd = widenedTo(period).getTime();

    const active: PhaseAlarm[] = faults.flatMap((fault) =>
      isPhase(fault.alert_type) && fault.state === 'OPEN' && fault.source_id !== null
        ? [
            {
              alertType: fault.alert_type,
              sourceId: fault.source_id,
              node: fault.node,
              channel: fault.channel,
              startedAt: new Date(fault.started_at),
              endedAt: null,
            },
          ]
        : [],
    );
    const ended: PhaseAlarm[] = resolved.flatMap((episode) =>
      isPhase(episode.alertType) && episode.endedAt !== null
        ? [
            {
              alertType: episode.alertType,
              sourceId: episode.sourceId,
              node: episode.node,
              channel: episode.channel,
              startedAt: episode.startedAt,
              endedAt: episode.endedAt,
            },
          ]
        : [],
    );
    return [...active, ...ended].filter(
      (alarm) =>
        inArea.has(alarm.node) &&
        alarm.startedAt.getTime() < periodEnd &&
        (alarm.endedAt === null || alarm.endedAt.getTime() > period.from.getTime()),
    );
  }

  private async fuseSetNodes(
    faults: readonly FuseFault[],
    nodes: readonly string[],
  ): Promise<Map<number, string>> {
    if (faults.length === 0) return new Map();
    const rows: FuseSetNodeRow[] = await this.nodesRepository.query(FUSE_SET_NODES_SQL, [
      [...nodes],
    ]);
    return new Map(rows.map((row) => [Number(row.fuses_set_id), row.node_id]));
  }

  /** F-78: full name of the user, or the username (as the other exports). */
  private async requestedBy(userId: number): Promise<string> {
    const user = await this.usersRepository.findOne({
      where: { id: userId },
      select: { id: true, username: true, full_name: true },
    });
    const fullName = user?.full_name?.trim();
    return fullName || user?.username || String(userId);
  }
}

/** §5.3: the history selection of a place (none = the whole scope). */
function selectionOf(place: Place | null): HistorySelection {
  const selection: HistorySelection = { zoneIds: [], substationIds: [], circuitIds: [], nodes: [] };
  if (place?.type === 'ZONE') selection.zoneIds.push(Number(place.id));
  if (place?.type === 'SUBSTATION') selection.substationIds.push(Number(place.id));
  if (place?.type === 'CIRCUIT') selection.circuitIds.push(Number(place.id));
  if (place?.type === 'NODE') selection.nodes.push(String(place.id));
  return selection;
}

/** An empty period (exactly 00:00) is widened to one millisecond: the services need from < to. */
function widenedTo(period: ChatPeriod): Date {
  return new Date(Math.max(period.to.getTime(), period.from.getTime() + 1));
}

function todayOf(now: Date): ChatPeriod {
  const today = resolvePeriod('', now);
  if (today.kind !== 'ok') throw new Error('today is always a valid period');
  return today.period;
}

function clarification(text: string, suggestions: string[]): ChatAnswerBody {
  return {
    status: 'NEEDS_CLARIFICATION',
    text,
    scope_label: placeLabel(null),
    range: null,
    node_names: [],
    download: null,
    suggestions: suggestions.slice(0, 4),
  };
}

const TYPE_LABELS: Record<PlaceType, string> = {
  ZONE: 'Zona',
  SUBSTATION: 'Subestación',
  CIRCUIT: 'Circuito',
  NODE: 'Nodo',
};

/** The element as requested, without saying whether it exists. */
function unknownPlaceLabel(filter: DevicesExportFilter): string {
  return `${TYPE_LABELS[filter.type]} ${filter.id}`;
}
