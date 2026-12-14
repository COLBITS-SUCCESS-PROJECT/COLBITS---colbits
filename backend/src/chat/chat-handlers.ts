/**
 * SPEC-CHAT §6.4 · One handler per intent. A handler only decides what to read (through ChatData,
 * implemented by ChatService with the existing services) and fills the answer; the figures are those
 * of the views (F-85), always over the in-scope nodes of the area (RF-IA-06, F-86).
 */
import type { InactiveDeviceDto } from '../device/dto/inactive-devices.dto';
import { classifyFault, type FaultClassification } from '../faults/fault-classification';
import type { FuseFault } from '../faults/fault-grouping';
import {
  type Place,
  type PlaceCatalog,
  placeLabel,
} from './chat-area';
import type { FalconRow } from './chat-falcons.sql';
import type { ChatIntent } from './chat-intents';
import {
  MESSAGES,
  STARTER_SUGGESTIONS,
  bogotaDateTime,
  bogotaIso,
  classificationName,
  formatDuration,
  questionFor,
} from './chat-messages';
import type { ChatPeriod } from './chat-period';
import { normalize } from './chat-text';
import type { ChatAnswerDto, ChatDownloadDto, ChatTableDto } from './dto/chat-answer.dto';

/** DC-02: at most this many rows in a table of the chat; the rest goes to the Excel. */
export const MAX_TABLE_ROWS = 50;

/** What the handlers read. Every method receives in-scope nodes only. */
export interface ChatData {
  falconsOfNodes(nodes: readonly string[]): Promise<FalconRow[]>;
  /** Falcons inactive now (InactiveDevicesService), in its order, restricted to `nodes`. */
  inactiveFalcons(nodes: readonly string[], now: Date): Promise<InactiveDeviceDto[]>;
  /** Faults starting in the period (HistoryService) and whether the area has any record in it. */
  faultsOf(
    place: Place | null,
    period: ChatPeriod,
    now: Date,
  ): Promise<{ faults: FuseFault[]; hasRecords: boolean; setNodes: Map<number, string> }>;
}

export interface HandlerContext {
  place: Place | null;
  /** In-scope nodes of the area (nodesOfArea). */
  nodes: string[];
  period: ChatPeriod;
  now: Date;
  catalog: PlaceCatalog;
}

export type ChatAnswerBody = Omit<ChatAnswerDto, 'generated_at' | 'intent'>;

const EMPTY: Pick<ChatAnswerBody, 'range' | 'node_names' | 'download' | 'suggestions'> = {
  range: null,
  node_names: [],
  download: null,
  suggestions: [],
};

/** Answers without a query (§6.4: refused, help, not understood). */
export function controlAnswer(intent: ChatIntent): ChatAnswerBody {
  if (intent === 'SOLICITUD_ESCRITURA') {
    return { ...EMPTY, status: 'REFUSED', text: MESSAGES.refused, scope_label: null };
  }
  if (intent === 'AYUDA') {
    return {
      ...EMPTY,
      status: 'OK',
      text: MESSAGES.help,
      scope_label: null,
      suggestions: [...STARTER_SUGGESTIONS],
    };
  }
  return {
    ...EMPTY,
    status: 'NOT_UNDERSTOOD',
    text: MESSAGES.notUnderstood,
    scope_label: null,
    suggestions: [...STARTER_SUGGESTIONS],
  };
}

export function isControlIntent(intent: ChatIntent): boolean {
  return (
    intent === 'SOLICITUD_ESCRITURA' || intent === 'AYUDA' || intent === 'NO_ENTENDIDO'
  );
}

export function isPeriodIntent(intent: ChatIntent): boolean {
  return intent === 'FALLAS_PERIODO' || intent === 'APERTURAS_PERIODO';
}

function table(columns: string[], allRows: string[][]): ChatTableDto {
  const rows = allRows.slice(0, MAX_TABLE_ROWS);
  return { columns, rows, total: allRows.length, truncated: allRows.length > rows.length };
}

const unique = (values: Iterable<string>) =>
  [...new Set(values)].sort((a, b) => a.localeCompare(b));

/** "CTO 1 (S/E NORTE 1)": circuit names repeat, so the substation always goes with them (DC-11). */
function circuitOfNode(catalog: PlaceCatalog, nodeName: string): string {
  const node = catalog.nodes.find((candidate) => candidate.name === nodeName);
  const circuit = catalog.places.find(
    (place) => place.type === 'CIRCUIT' && place.id === node?.circuitId,
  );
  return circuit ? `${circuit.name} (${circuit.substationName})` : '—';
}

/** §6.5: query of the Excel export for the area. */
export function downloadFor(place: Place | null, now: Date): ChatDownloadDto {
  const parameters: Record<string, string> = {};
  if (place?.type === 'ZONE') parameters.zone_id = String(place.id);
  if (place?.type === 'SUBSTATION') parameters.substation_id = String(place.id);
  if (place?.type === 'CIRCUIT') parameters.circuit_id = String(place.id);
  if (place?.type === 'NODE') parameters.node = String(place.id);
  const query = new URLSearchParams(parameters).toString();
  const suffix = query ? '?' + query : '';
  return {
    path: '/chat/export/falcons-by-node' + suffix,
    filename: falconsExcelFilename(placeLabel(place), now),
  };
}

/** "falcons-por-nodo-<area>-<AAAAMMDD-HHmm>.xlsx" from the area label, Bogotá time. */
export function falconsExcelFilename(areaLabel: string, now: Date): string {
  const area = normalize(areaLabel)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const stamp = bogotaIso(now).slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  return `falcons-por-nodo-${area}-${stamp}.xlsx`;
}

/** §6.4 handlers of the data intents. */
export async function handleDataIntent(
  intent: ChatIntent,
  context: HandlerContext,
  data: ChatData,
): Promise<ChatAnswerBody> {
  const { place, nodes, now } = context;
  const base = { ...EMPTY, status: 'OK' as const, scope_label: placeLabel(place) };

  switch (intent) {
    case 'CONTAR_FALCONS': {
      const rows = await data.falconsOfNodes(nodes);
      const count = new Set(rows.map((row) => row.hw_id)).size;
      return {
        ...base,
        text: MESSAGES.falconCount(count, place),
        suggestions: [
          ...(count > 0 ? [questionFor('LISTAR_FALCONS', place)] : []),
          questionFor('FALCONS_INACTIVOS', place),
        ],
      };
    }

    case 'CONTAR_NODOS_CON_FALCON': {
      const rows = await data.falconsOfNodes(nodes);
      const withFalcon = new Set(rows.map((row) => row.node_name)).size;
      return {
        ...base,
        text: MESSAGES.nodesWithFalcon(withFalcon, nodes.length, place),
        suggestions: [
          questionFor('EXCEL_FALCONS_POR_NODO', place),
          questionFor('CONTAR_FALCONS', place),
        ],
      };
    }

    case 'LISTAR_FALCONS': {
      const rows = await data.falconsOfNodes(nodes);
      const list = table(
        ['Falcon', 'Fusible', 'Nodo', 'Circuito'],
        rows.map((row) => [
          row.hw_id,
          row.fuse_custom_id,
          row.node_name,
          `${row.circuit_name} (${row.substation_name})`,
        ]),
      );
      const count = new Set(rows.map((row) => row.hw_id)).size;
      return {
        ...base,
        text:
          MESSAGES.falconList(count, place) +
          (list.truncated ? MESSAGES.truncated(list.rows.length, list.total) : ''),
        ...(rows.length > 0 ? { table: list } : {}),
        node_names: unique(rows.map((row) => row.node_name)),
        download: list.truncated ? downloadFor(place, now) : null,
        suggestions: [
          questionFor('FALCONS_INACTIVOS', place),
          questionFor('EXCEL_FALCONS_POR_NODO', place),
        ],
      };
    }

    case 'EXCEL_FALCONS_POR_NODO': {
      const rows = await data.falconsOfNodes(nodes);
      return {
        ...base,
        text: MESSAGES.excel(
          new Set(rows.map((row) => row.node_name)).size,
          new Set(rows.map((row) => row.hw_id)).size,
          place,
        ),
        download: downloadFor(place, now),
      };
    }

    case 'FALCONS_INACTIVOS': {
      const devices = await data.inactiveFalcons(nodes, now);
      const list = table(
        ['Falcon', 'Nodo', 'Circuito', 'Último dato', 'Sin datos hace'],
        devices.map((device) => {
          const last = device.last_record_at === null ? null : new Date(device.last_record_at);
          return [
            device.hw_id,
            device.node,
            `${device.circuit.name} (${device.substation.name})`,
            last === null ? 'Nunca' : bogotaDateTime(last),
            last === null ? '—' : formatDuration(now.getTime() - last.getTime()),
          ];
        }),
      );
      return {
        ...base,
        text:
          MESSAGES.inactive(devices.length, place) +
          (list.truncated ? MESSAGES.truncatedInactive(list.rows.length, list.total) : ''),
        ...(devices.length > 0 ? { table: list } : {}),
        node_names: unique(devices.map((device) => device.node)),
        suggestions: [questionFor('CONTAR_FALCONS', place)],
      };
    }

    case 'FALLAS_PERIODO':
    case 'APERTURAS_PERIODO':
      return periodAnswer(intent, context, data, base);

    default:
      return controlAnswer(intent);
  }
}

async function periodAnswer(
  intent: 'FALLAS_PERIODO' | 'APERTURAS_PERIODO',
  { place, period, now, catalog }: HandlerContext,
  data: ChatData,
  base: Omit<ChatAnswerBody, 'text'>,
): Promise<ChatAnswerBody> {
  const { faults, hasRecords, setNodes } = await data.faultsOf(place, period, now);
  const range = {
    from: bogotaIso(period.from),
    to: bogotaIso(period.to),
    label: period.label,
  };
  const other: ChatIntent =
    intent === 'FALLAS_PERIODO' ? 'APERTURAS_PERIODO' : 'FALLAS_PERIODO';

  // DC-08 (F-88): no record at all is "no data", never "0 faults".
  if (!hasRecords && faults.length === 0) {
    return {
      ...base,
      status: 'NO_DATA',
      text: MESSAGES.noData(place, period),
      range,
    };
  }

  const nodeOf = (fault: FuseFault) => setNodes.get(fault.fusesSetId) ?? '—';
  const suggestions = [questionFor(other, place, period)];

  if (intent === 'APERTURAS_PERIODO') {
    const openings = faults.reduce((total, fault) => total + fault.openings.length, 0);
    return {
      ...base,
      text: MESSAGES.openings(openings, faults.length, place, period),
      range,
      node_names: unique(faults.map(nodeOf)),
      suggestions,
    };
  }

  const classified = faults.map((fault) => ({
    fault,
    classification: classifyFault(fault.openings.map((opening) => opening.phase)),
  }));
  const byClass: Record<FaultClassification | 'NONE', number> = {
    MONOPHASIC: 0,
    BIPHASIC: 0,
    TRIPHASIC: 0,
    NONE: 0,
  };
  for (const { classification } of classified) byClass[classification ?? 'NONE'] += 1;

  const newestFirst = [...classified].sort(
    (a, b) => b.fault.startedAt.getTime() - a.fault.startedAt.getTime(),
  );
  const list = table(
    ['Inicio', 'Nodo', 'Circuito', 'Clasificación', 'Duración'],
    newestFirst.map(({ fault, classification }) => [
      bogotaDateTime(fault.startedAt),
      nodeOf(fault),
      circuitOfNode(catalog, nodeOf(fault)),
      classificationName(classification),
      fault.state === 'OPEN' || fault.endedAt === null
        ? 'Activa'
        : formatDuration(fault.endedAt.getTime() - fault.startedAt.getTime()),
    ]),
  );

  return {
    ...base,
    text:
      MESSAGES.faults(faults.length, byClass, place, period) +
      (list.truncated ? MESSAGES.truncatedFaults(list.rows.length, list.total) : ''),
    range,
    ...(faults.length > 0 ? { table: list } : {}),
    node_names: unique(faults.map(nodeOf)),
    suggestions,
  };
}
