import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../auth/user.entity';
import type { InactiveDeviceDto } from '../device/dto/inactive-devices.dto';
import {
  DEFAULT_WINDOW_HOURS,
  InactiveDevicesService,
} from '../device/inactive-devices.service';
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
  AREA_HAS_RECORDS_SQL,
  CATALOG_SQL,
  FALCONS_BY_NODE_SQL,
  FUSE_SET_NODES_SQL,
  type FalconRow,
  type FuseSetNodeRow,
} from './chat-falcons.sql';
import {
  type ChatAnswerBody,
  type ChatData,
  controlAnswer,
  falconsExcelFilename,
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
export interface FalconsExportFilter {
  type: PlaceType;
  id: number | string;
}

export interface FalconsExport {
  content: Uint8Array;
  filename: string;
}

/**
 * SPEC-CHAT §2 · Rule-based assistant: normalize → intent → place → period → handler → template.
 * No language model and no free queries (RF-IA): every figure comes from the existing services or
 * from the read-only statements of chat-falcons.sql.ts, inside the user scope.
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
        { place, nodes: nodesOfArea(place, catalog), period, now, catalog },
        this.dataFor(scope),
      ),
    );
  }

  /** §6.5: Falcons per node of the area as XLSX. A place outside the scope gives zero rows (F-80, F-86). */
  async falconsByNodeXlsx(
    userId: number,
    scope: ScopeContext,
    filter: FalconsExportFilter | null,
    now: Date = new Date(),
  ): Promise<FalconsExport> {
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
    const rows = await this.falconsOfNodes(nodes);
    const areaLabel =
      place === undefined ? unknownPlaceLabel(filter as FalconsExportFilter) : placeLabel(place);

    const perNode = new Map<string, { row: FalconRow; falcons: Set<string> }>();
    for (const row of rows) {
      const entry = perNode.get(row.node_name) ?? { row, falcons: new Set<string>() };
      entry.falcons.add(row.hw_id);
      perNode.set(row.node_name, entry);
    }
    const totalFalcons = new Set(rows.map((row) => row.hw_id)).size;

    const sheets: ReportTable[] = [
      {
        name: 'Reporte',
        headers: ['Campo', 'Valor'],
        rows: [
          ['Solicitado por', await this.requestedBy(userId)],
          ['Generado', `${bogotaDateTime(now)} (hora de Colombia)`],
          ['Área consultada', areaLabel],
          ['Nodos con Falcon', perNode.size],
          ['Falcons instalados', totalFalcons],
        ],
      },
      {
        name: 'Falcons por nodo',
        headers: ['Nodo', 'Circuito', 'Subestación', 'Cantidad de Falcons'],
        rows: [...perNode.values()]
          .sort((a, b) => a.row.node_name.localeCompare(b.row.node_name))
          .map(({ row, falcons }) => [
            row.node_name,
            row.circuit_name,
            row.substation_name,
            falcons.size,
          ]),
      },
      {
        name: 'Detalle',
        headers: ['Nodo', 'Fusible', 'Falcon'],
        rows: rows.map((row) => [row.node_name, row.fuse_custom_id, row.hw_id]),
      },
    ];

    return {
      content: xlsxWorkbook(sheets),
      filename: falconsExcelFilename(areaLabel, now),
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

  private async falconsOfNodes(nodes: readonly string[]): Promise<FalconRow[]> {
    if (nodes.length === 0) return [];
    return this.nodesRepository.query(FALCONS_BY_NODE_SQL, [[...nodes]]);
  }

  /** What the handlers read, bound to the user scope of this request. */
  private dataFor(scope: ScopeContext): ChatData {
    return {
      falconsOfNodes: (nodes) => this.falconsOfNodes(nodes),

      inactiveFalcons: async (nodes, now): Promise<InactiveDeviceDto[]> => {
        const inArea = new Set(nodes);
        const { devices } = await this.inactiveDevicesService.inactiveDevices(
          scope,
          DEFAULT_WINDOW_HOURS,
          now,
        );
        // Same order as the monitoring list (RN-I05): the service already sorted them.
        return devices.filter(
          (device) => device.kind === 'FALCON' && device.inactive_now && inArea.has(device.node),
        );
      },

      faultsOf: async (place, period, now) => {
        const area = await this.historyArea(scope, place);
        if (area.nodes.length === 0) {
          return { faults: [], hasRecords: false, setNodes: new Map() };
        }
        // An empty period (exactly 00:00) is widened to one millisecond: from < to is required.
        const to = new Date(Math.max(period.to.getTime(), period.from.getTime() + 1));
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
    const selection: HistorySelection = { zoneIds: [], substationIds: [], circuitIds: [], nodes: [] };
    if (place?.type === 'ZONE') selection.zoneIds.push(Number(place.id));
    if (place?.type === 'SUBSTATION') selection.substationIds.push(Number(place.id));
    if (place?.type === 'CIRCUIT') selection.circuitIds.push(Number(place.id));
    if (place?.type === 'NODE') selection.nodes.push(String(place.id));
    try {
      return await this.historyService.resolveArea(scope, selection);
    } catch {
      // The place came from the in-scope catalog; a 404 here only means it left the scope since.
      return { nodes: [], fuses: [] };
    }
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
function unknownPlaceLabel(filter: FalconsExportFilter): string {
  return `${TYPE_LABELS[filter.type]} ${filter.id}`;
}
