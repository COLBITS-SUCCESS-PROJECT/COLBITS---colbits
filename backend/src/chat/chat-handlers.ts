/**
 * SPEC-CHAT §6.4 and §13 · One handler per intent. A handler only decides what to read (through ChatData,
 * implemented by ChatService with the existing services) and fills the answer; the figures are those
 * of the views (F-85), always over the in-scope nodes of the area (RF-IA-06, F-86).
 */
import type { InactiveDeviceDto } from '../device/dto/inactive-devices.dto';
import type {
  TransformerHistoryIndicatorsResponseDto,
  TransformerIndicatorDto,
} from '../history/dto/transformer-indicators.dto';
import { classifyFault, type FaultClassification } from '../faults/fault-classification';
import type { FuseFault } from '../faults/fault-grouping';
import {
  type Place,
  type PlaceCatalog,
  placeLabel,
} from './chat-area';
import { type DeviceKind, type DeviceSelection, kindsOf } from './chat-device';
import type { DeviceRow } from './chat-devices.sql';
import type { ChatIntent } from './chat-intents';
import {
  HELP_SUGGESTIONS,
  MESSAGES,
  STARTER_SUGGESTIONS,
  bogotaDateTime,
  bogotaIso,
  classificationName,
  formatDuration,
  formatPercent,
  questionFor,
} from './chat-messages';
import type { ChatPeriod } from './chat-period';
import { normalize } from './chat-text';
import type { ChatAnswerDto, ChatDownloadDto, ChatTableDto } from './dto/chat-answer.dto';

/** DC-02: at most this many rows in a table of the chat; the rest goes to the Excel. */
export const MAX_TABLE_ROWS = 50;

/** A SMAC phase alarm (PHASE_LOSS / PHASE_OUT_OF_RANGE), active or resolved (§13.2). */
export interface PhaseAlarm {
  alertType: 'PHASE_LOSS' | 'PHASE_OUT_OF_RANGE';
  /** trafos.custom_id */
  sourceId: string;
  node: string;
  channel: string | null;
  startedAt: Date;
  /** null while active. */
  endedAt: Date | null;
}

/** What the handlers read. Every method receives in-scope nodes only. */
export interface ChatData {
  /** Installed devices of the kinds asked for (DEVICES_BY_NODE_SQL). */
  devicesOfNodes(nodes: readonly string[], kinds: readonly DeviceKind[]): Promise<DeviceRow[]>;
  /** Devices inactive now (InactiveDevicesService), in its order, restricted to `nodes` and `kinds`. */
  inactiveDevices(
    nodes: readonly string[],
    now: Date,
    kinds: readonly DeviceKind[],
  ): Promise<InactiveDeviceDto[]>;
  /** Faults starting in the period (HistoryService) and whether the area has any record in it. */
  faultsOf(
    place: Place | null,
    period: ChatPeriod,
    now: Date,
  ): Promise<{ faults: FuseFault[]; hasRecords: boolean; setNodes: Map<number, string> }>;
  /** §13.2: transformer indicators of the area in the period (HistoryService); null = no SMAC area. */
  transformersOf(
    place: Place | null,
    period: ChatPeriod,
    now: Date,
  ): Promise<TransformerHistoryIndicatorsResponseDto | null>;
  /** §13.2 and DC-15: phase alarms of `nodes` that overlap the period, active ones included. */
  phaseAlarmsOf(nodes: readonly string[], period: ChatPeriod, now: Date): Promise<PhaseAlarm[]>;
}

export interface HandlerContext {
  place: Place | null;
  /** In-scope nodes of the area (nodesOfArea). */
  nodes: string[];
  period: ChatPeriod;
  now: Date;
  catalog: PlaceCatalog;
  /** §13.1: the device type named in the question. */
  device: DeviceSelection;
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
      suggestions: [...HELP_SUGGESTIONS],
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
  return (
    intent === 'FALLAS_PERIODO' ||
    intent === 'APERTURAS_PERIODO' ||
    isTransformerPeriodIntent(intent)
  );
}

type TransformerPeriodIntent = 'SOBRECARGA_PERIODO' | 'DESBALANCE_PERIODO' | 'ALARMAS_FASE_PERIODO';

function isTransformerPeriodIntent(intent: ChatIntent): intent is TransformerPeriodIntent {
  return (
    intent === 'SOBRECARGA_PERIODO' ||
    intent === 'DESBALANCE_PERIODO' ||
    intent === 'ALARMAS_FASE_PERIODO'
  );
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

const EXPORT_DEVICE: Record<DeviceSelection, string> = { FALCON: 'falcon', SMAC: 'smac', ALL: 'all' };
const FILE_PREFIX: Record<DeviceSelection, string> = {
  FALCON: 'falcons',
  SMAC: 'smac',
  ALL: 'dispositivos',
};

/** §6.5 and §13.1: query of the Excel export for the area and the device type. */
export function downloadFor(
  place: Place | null,
  now: Date,
  device: DeviceSelection = 'ALL',
): ChatDownloadDto {
  const parameters: Record<string, string> = { device: EXPORT_DEVICE[device] };
  if (place?.type === 'ZONE') parameters.zone_id = String(place.id);
  if (place?.type === 'SUBSTATION') parameters.substation_id = String(place.id);
  if (place?.type === 'CIRCUIT') parameters.circuit_id = String(place.id);
  if (place?.type === 'NODE') parameters.node = String(place.id);
  return {
    path: '/chat/export/devices-by-node?' + new URLSearchParams(parameters).toString(),
    filename: devicesExcelFilename(device, placeLabel(place), now),
  };
}

/** "<falcons|smac|dispositivos>-por-nodo-<area>-<AAAAMMDD-HHmm>.xlsx", Bogotá time. */
export function devicesExcelFilename(
  device: DeviceSelection,
  areaLabel: string,
  now: Date,
): string {
  const area = normalize(areaLabel)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const stamp = bogotaIso(now).slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  return `${FILE_PREFIX[device]}-por-nodo-${area}-${stamp}.xlsx`;
}

/** Installed devices of each kind (distinct hw_id), and nodes with at least one of each kind. */
function countsOf(rows: readonly DeviceRow[]): {
  devices: Record<DeviceKind, number>;
  nodes: Record<DeviceKind, number>;
} {
  const distinct = (kind: DeviceKind, key: 'hw_id' | 'node_name') =>
    new Set(rows.filter((row) => row.kind === kind).map((row) => row[key])).size;
  return {
    devices: { FALCON: distinct('FALCON', 'hw_id'), SMAC: distinct('SMAC', 'hw_id') },
    nodes: { FALCON: distinct('FALCON', 'node_name'), SMAC: distinct('SMAC', 'node_name') },
  };
}

const KIND_NAMES: Record<DeviceKind, string> = { FALCON: 'Falcon', SMAC: 'SMAC' };

/** Listing columns: the single-type tables keep the element in its own words. */
function listTable(device: DeviceSelection, rows: readonly DeviceRow[]): ChatTableDto {
  const circuit = (row: DeviceRow) => `${row.circuit_name} (${row.substation_name})`;
  if (device === 'ALL') {
    return table(
      ['Tipo', 'Dispositivo', 'Fusible o transformador', 'Nodo', 'Circuito'],
      rows.map((row) => [KIND_NAMES[row.kind], row.hw_id, row.source_id, row.node_name, circuit(row)]),
    );
  }
  return table(
    [KIND_NAMES[device], device === 'SMAC' ? 'Transformador' : 'Fusible', 'Nodo', 'Circuito'],
    rows.map((row) => [row.hw_id, row.source_id, row.node_name, circuit(row)]),
  );
}

/** §6.4 and §13 handlers of the data intents. */
export async function handleDataIntent(
  intent: ChatIntent,
  context: HandlerContext,
  data: ChatData,
): Promise<ChatAnswerBody> {
  const { place, nodes, now, device } = context;
  const kinds = kindsOf(device);
  const base = { ...EMPTY, status: 'OK' as const, scope_label: placeLabel(place) };
  const ask = (other: ChatIntent) => questionFor(other, place, undefined, device);
  // §13.4: every device answer also points to the SMAC side.
  const smacFollowUp =
    device === 'FALCON'
      ? questionFor(intent, place, undefined, 'SMAC')
      : questionFor('SOBRECARGA_PERIODO', place);

  switch (intent) {
    case 'CONTAR_DISPOSITIVOS': {
      const counts = countsOf(await data.devicesOfNodes(nodes, kinds));
      const total = counts.devices.FALCON + counts.devices.SMAC;
      return {
        ...base,
        text: MESSAGES.deviceCount(device, counts.devices, place),
        suggestions: [
          ...(total > 0 ? [ask('LISTAR_DISPOSITIVOS')] : []),
          ask('DISPOSITIVOS_INACTIVOS'),
          smacFollowUp,
        ],
      };
    }

    case 'CONTAR_NODOS_CON_DISPOSITIVO': {
      const counts = countsOf(await data.devicesOfNodes(nodes, kinds));
      return {
        ...base,
        text: MESSAGES.nodesWithDevice(device, counts.nodes, nodes.length, place),
        suggestions: [
          ask('EXCEL_DISPOSITIVOS_POR_NODO'),
          ask('CONTAR_DISPOSITIVOS'),
          smacFollowUp,
        ],
      };
    }

    case 'LISTAR_DISPOSITIVOS': {
      const rows = await data.devicesOfNodes(nodes, kinds);
      const list = listTable(device, rows);
      return {
        ...base,
        text:
          MESSAGES.deviceList(device, countsOf(rows).devices, place) +
          (list.truncated ? MESSAGES.truncated(list.rows.length, list.total) : ''),
        ...(rows.length > 0 ? { table: list } : {}),
        node_names: unique(rows.map((row) => row.node_name)),
        download: list.truncated ? downloadFor(place, now, device) : null,
        suggestions: [
          ask('DISPOSITIVOS_INACTIVOS'),
          ask('EXCEL_DISPOSITIVOS_POR_NODO'),
          smacFollowUp,
        ],
      };
    }

    case 'EXCEL_DISPOSITIVOS_POR_NODO': {
      const rows = await data.devicesOfNodes(nodes, kinds);
      return {
        ...base,
        text: MESSAGES.excel(
          device,
          new Set(rows.map((row) => row.node_name)).size,
          countsOf(rows).devices,
          place,
        ),
        download: downloadFor(place, now, device),
        suggestions: [smacFollowUp],
      };
    }

    case 'DISPOSITIVOS_INACTIVOS': {
      const devices = await data.inactiveDevices(nodes, now, kinds);
      const single = device === 'ALL' ? null : KIND_NAMES[device];
      const list = table(
        [
          ...(single === null ? ['Tipo', 'Dispositivo'] : [single]),
          'Nodo',
          'Circuito',
          'Último dato',
          'Sin datos hace',
        ],
        devices.map((inactive) => {
          const last =
            inactive.last_record_at === null ? null : new Date(inactive.last_record_at);
          return [
            ...(single === null ? [KIND_NAMES[inactive.kind]] : []),
            inactive.hw_id,
            inactive.node,
            `${inactive.circuit.name} (${inactive.substation.name})`,
            last === null ? 'Nunca' : bogotaDateTime(last),
            last === null ? '—' : formatDuration(now.getTime() - last.getTime()),
          ];
        }),
      );
      const counts: Record<DeviceKind, number> = {
        FALCON: devices.filter((inactive) => inactive.kind === 'FALCON').length,
        SMAC: devices.filter((inactive) => inactive.kind === 'SMAC').length,
      };
      return {
        ...base,
        text:
          MESSAGES.inactive(device, counts, place) +
          (list.truncated ? MESSAGES.truncatedInactive(list.rows.length, list.total) : ''),
        ...(devices.length > 0 ? { table: list } : {}),
        node_names: unique(devices.map((inactive) => inactive.node)),
        suggestions: [ask('CONTAR_DISPOSITIVOS'), smacFollowUp],
      };
    }

    case 'FALLAS_PERIODO':
    case 'APERTURAS_PERIODO':
      return periodAnswer(intent, context, data, base);

    case 'SOBRECARGA_PERIODO':
    case 'DESBALANCE_PERIODO':
    case 'ALARMAS_FASE_PERIODO':
      return transformerAnswer(intent, context, data, base);

    default:
      return controlAnswer(intent);
  }
}

function rangeOf(period: ChatPeriod): ChatAnswerBody['range'] {
  return { from: bogotaIso(period.from), to: bogotaIso(period.to), label: period.label };
}

const PHASE_ALARM_NAMES: Record<PhaseAlarm['alertType'], string> = {
  PHASE_LOSS: 'Pérdida de fase',
  PHASE_OUT_OF_RANGE: 'Fase fuera de rango',
};

/** §13.2: overload, imbalance and phase alarms of the SMAC of the area in the period. */
async function transformerAnswer(
  intent: TransformerPeriodIntent,
  { place, nodes, period, now, catalog }: HandlerContext,
  data: ChatData,
  base: Omit<ChatAnswerBody, 'text'>,
): Promise<ChatAnswerBody> {
  const [indicators, alarms] = await Promise.all([
    data.transformersOf(place, period, now),
    intent === 'ALARMAS_FASE_PERIODO'
      ? data.phaseAlarmsOf(nodes, period, now)
      : Promise.resolve([] as PhaseAlarm[]),
  ]);
  const range = rangeOf(period);
  const suggestions = (
    ['SOBRECARGA_PERIODO', 'DESBALANCE_PERIODO', 'ALARMAS_FASE_PERIODO'] as const
  )
    .filter((other) => other !== intent)
    .map((other) => questionFor(other, place, period))
    .concat(questionFor('DISPOSITIVOS_INACTIVOS', place, undefined, 'SMAC'));

  // F-88: no SMAC reading in the period (and no alarm) is "no data", never "0 transformers".
  if ((indicators === null || indicators.summary.reading_count === 0) && alarms.length === 0) {
    return {
      ...base,
      status: 'NO_DATA',
      text: MESSAGES.noSmacData(place, period),
      range,
      suggestions,
    };
  }

  if (intent === 'ALARMAS_FASE_PERIODO') {
    const newestFirst = [...alarms].sort(
      (a, b) => b.startedAt.getTime() - a.startedAt.getTime(),
    );
    const list = table(
      ['Inicio', 'Transformador', 'Nodo', 'Circuito', 'Alarma', 'Canal', 'Duración'],
      newestFirst.map((alarm) => [
        bogotaDateTime(alarm.startedAt),
        alarm.sourceId,
        alarm.node,
        circuitOfNode(catalog, alarm.node),
        PHASE_ALARM_NAMES[alarm.alertType],
        alarm.channel ?? '—',
        alarm.endedAt === null
          ? 'Activa'
          : formatDuration(alarm.endedAt.getTime() - alarm.startedAt.getTime()),
      ]),
    );
    const count = (type: PhaseAlarm['alertType']) =>
      alarms.filter((alarm) => alarm.alertType === type).length;
    return {
      ...base,
      text:
        MESSAGES.phaseAlarms(
          alarms.length,
          count('PHASE_LOSS'),
          count('PHASE_OUT_OF_RANGE'),
          alarms.filter((alarm) => alarm.endedAt === null).length,
          place,
          period,
        ) + (list.truncated ? MESSAGES.truncatedFaults(list.rows.length, list.total) : ''),
      range,
      ...(alarms.length > 0 ? { table: list } : {}),
      node_names: unique(alarms.map((alarm) => alarm.node)),
      suggestions,
    };
  }

  // Not null: the NO_DATA return above covers it when there are no alarms to report.
  const { thresholds, transformers } = indicators as TransformerHistoryIndicatorsResponseDto;
  const circuit = (transformer: TransformerIndicatorDto) =>
    `${transformer.circuit_name} (${transformer.substation_name})`;

  if (intent === 'SOBRECARGA_PERIODO') {
    const overloaded = transformers
      .filter((transformer) => transformer.exceedances.overload > 0)
      .sort(
        (a, b) =>
          (b.load_percent.max ?? 0) - (a.load_percent.max ?? 0) || a.id.localeCompare(b.id),
      );
    const list = table(
      ['Transformador', 'Nodo', 'Circuito', 'Carga máx.', 'Lecturas sobre el umbral'],
      overloaded.map((transformer) => [
        transformer.id,
        transformer.node,
        circuit(transformer),
        formatPercent(transformer.load_percent.max),
        String(transformer.exceedances.overload),
      ]),
    );
    return {
      ...base,
      text:
        MESSAGES.overload(
          overloaded.length,
          transformers.length,
          thresholds.overload_percent,
          place,
          period,
        ) + (list.truncated ? MESSAGES.truncatedFaults(list.rows.length, list.total) : ''),
      range,
      ...(overloaded.length > 0 ? { table: list } : {}),
      node_names: unique(overloaded.map((transformer) => transformer.node)),
      suggestions,
    };
  }

  const unbalanceReadings = (transformer: TransformerIndicatorDto) =>
    transformer.exceedances.voltage_unbalance + (transformer.exceedances.current_unbalance ?? 0);
  const unbalanced = transformers
    .filter((transformer) => unbalanceReadings(transformer) > 0)
    .sort(
      (a, b) =>
        (b.vuf_percent.max ?? 0) - (a.vuf_percent.max ?? 0) || a.id.localeCompare(b.id),
    );
  const list = table(
    ['Transformador', 'Nodo', 'Circuito', 'VUF máx.', 'CUF máx.', 'Lecturas sobre el umbral'],
    unbalanced.map((transformer) => [
      transformer.id,
      transformer.node,
      circuit(transformer),
      formatPercent(transformer.vuf_percent.max),
      formatPercent(transformer.cuf_percent.max),
      String(unbalanceReadings(transformer)),
    ]),
  );
  return {
    ...base,
    text:
      MESSAGES.unbalance(
        unbalanced.length,
        transformers.length,
        thresholds.voltage_unbalance_percent,
        thresholds.current_unbalance_percent,
        place,
        period,
      ) + (list.truncated ? MESSAGES.truncatedFaults(list.rows.length, list.total) : ''),
    range,
    ...(unbalanced.length > 0 ? { table: list } : {}),
    node_names: unique(unbalanced.map((transformer) => transformer.node)),
    suggestions,
  };
}

async function periodAnswer(
  intent: 'FALLAS_PERIODO' | 'APERTURAS_PERIODO',
  { place, period, now, catalog }: HandlerContext,
  data: ChatData,
  base: Omit<ChatAnswerBody, 'text'>,
): Promise<ChatAnswerBody> {
  const { faults, hasRecords, setNodes } = await data.faultsOf(place, period, now);
  const range = rangeOf(period);
  const other: ChatIntent =
    intent === 'FALLAS_PERIODO' ? 'APERTURAS_PERIODO' : 'FALLAS_PERIODO';

  // §13.4: the other fuse question and the SMAC phase alarms of the same period and place.
  const suggestions = [
    questionFor(other, place, period),
    questionFor('ALARMAS_FASE_PERIODO', place, period),
  ];

  // DC-08 (F-88): no record at all is "no data", never "0 faults".
  if (!hasRecords && faults.length === 0) {
    return {
      ...base,
      status: 'NO_DATA',
      text: MESSAGES.noData(place, period),
      range,
      suggestions,
    };
  }

  const nodeOf = (fault: FuseFault) => setNodes.get(fault.fusesSetId) ?? '—';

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
