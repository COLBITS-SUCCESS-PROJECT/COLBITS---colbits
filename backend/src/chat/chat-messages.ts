/**
 * SPEC-CHAT §6.4 and §13 · Spanish text templates and formatting (America/Bogota). Pure functions: the
 * handlers pass numbers and places, these build the sentences, the suggestions and the table cells.
 */
import type { FaultClassification } from '../faults/fault-classification';
import { type Place, placePhrase } from './chat-area';
import type { DeviceKind, DeviceSelection } from './chat-device';
import type { ChatIntent } from './chat-intents';
import type { ChatPeriod } from './chat-period';
import { MAX_PERIOD_DAYS, MAX_PERIOD_HOURS } from './chat-period';

const HOUR_MS = 3_600_000;
const BOGOTA_OFFSET_MS = -5 * HOUR_MS;

/** "14/12/2026 09:12" in Bogotá. */
export function bogotaDateTime(date: Date): string {
  const local = new Date(date.getTime() + BOGOTA_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${pad(local.getUTCDate())}/${pad(local.getUTCMonth() + 1)}/${local.getUTCFullYear()} ` +
    `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`
  );
}

/** ISO 8601 with the Bogotá offset: "2026-12-14T09:12:00-05:00". */
export function bogotaIso(date: Date): string {
  const local = new Date(date.getTime() + BOGOTA_OFFSET_MS);
  return `${local.toISOString().slice(0, 19)}-05:00`;
}

/** "45 s", "12 min", "3 h 05 min", "2 d 4 h". */
export function formatDuration(milliseconds: number): string {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} h ${String(minutes % 60).padStart(2, '0')} min`;
  }
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

const CLASSIFICATION_NAMES: Record<FaultClassification, string> = {
  MONOPHASIC: 'Monofásica',
  BIPHASIC: 'Bifásica',
  TRIPHASIC: 'Trifásica',
};

export function classificationName(value: FaultClassification | null): string {
  return value === null ? 'Sin clasificar' : CLASSIFICATION_NAMES[value];
}

/** "1 Falcon", "3 Falcons"; "1 falla", "2 fallas". */
export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** How a place reads in an answer: "en el circuito CTO 1 de la subestación S/E NORTE 1". */
export function inPlace(place: Place | null): string {
  return `en ${placePhrase(place)}`;
}

/** How a place reads in a question the user can send (suggestions): the whole scope is "mi red". */
function askPlace(place: Place | null): string {
  return place === null ? 'mi red' : placePhrase(place);
}

/** "Falcon" / "Falcons"; SMAC does not change in the plural. */
export function deviceNoun(kind: DeviceKind, count: number): string {
  if (kind === 'SMAC') return 'SMAC';
  return count === 1 ? 'Falcon' : 'Falcons';
}

/** How a device selection reads in a question: "Falcons", "SMAC", "dispositivos". */
function askDevice(device: DeviceSelection): string {
  if (device === 'ALL') return 'dispositivos';
  return device === 'SMAC' ? 'SMAC' : 'Falcons';
}

/** "165 Falcons y 15 SMAC". */
function bothCounts(counts: Record<DeviceKind, number>): string {
  return `${counts.FALCON} ${deviceNoun('FALCON', counts.FALCON)} y ${counts.SMAC} SMAC`;
}

/** "125,3 %" (Colombian decimal comma). */
export function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toLocaleString('es-CO', { maximumFractionDigits: 1 })} %`;
}

/** The canonical question of an intent for a place and period; it routes back to the same intent. */
export function questionFor(
  intent: ChatIntent,
  place: Place | null,
  period?: ChatPeriod,
  device: DeviceSelection = 'FALCON',
): string {
  const where = askPlace(place);
  const when = period?.phrase ?? 'hoy';
  const devices = askDevice(device);
  switch (intent) {
    case 'CONTAR_NODOS_CON_DISPOSITIVO': {
      const one = device === 'ALL' ? 'Falcon o SMAC' : device === 'SMAC' ? 'SMAC' : 'Falcon';
      return `¿Cuántos nodos con ${one} hay en ${where}?`;
    }
    case 'LISTAR_DISPOSITIVOS':
      return `Muéstrame el listado de ${devices} en ${where}`;
    case 'EXCEL_DISPOSITIVOS_POR_NODO':
      return `Dame el Excel con la cantidad de ${devices} por nodo en ${where}`;
    case 'DISPOSITIVOS_INACTIVOS':
      return `¿Qué ${devices} están inactivos en ${where}?`;
    case 'FALLAS_PERIODO':
      return `¿Qué fallas hubo ${when} en ${where}?`;
    case 'APERTURAS_PERIODO':
      return `¿Cuántas aperturas hubo ${when} en ${where}?`;
    case 'SOBRECARGA_PERIODO':
      return `¿Qué transformadores tuvieron sobrecarga ${when} en ${where}?`;
    case 'DESBALANCE_PERIODO':
      return `¿Qué transformadores tuvieron desbalance ${when} en ${where}?`;
    case 'ALARMAS_FASE_PERIODO':
      return `¿Qué alarmas de fase hubo ${when} en ${where}?`;
    default:
      return `¿Cuántos ${devices} hay en ${where}?`;
  }
}

/** §13.4: suggestions for a question not understood (half Falcon, half SMAC; at most 4). */
export const STARTER_SUGGESTIONS: readonly string[] = [
  '¿Cuántos Falcons hay en mi red?',
  '¿Cuántos SMAC hay en mi red?',
  '¿Qué fallas hubo hoy?',
  '¿Qué transformadores tuvieron sobrecarga hoy?',
];

/** Help shows the SMAC side too (§13). */
export const HELP_SUGGESTIONS: readonly string[] = [
  '¿Cuántos SMAC hay en mi red?',
  '¿Qué transformadores tuvieron sobrecarga hoy?',
  '¿Qué transformadores tuvieron desbalance hoy?',
  '¿Qué alarmas de fase hubo esta semana?',
];

const installed = (count: number) => (count === 1 ? 'instalado' : 'instalados');
const tuvo = (count: number) => (count === 1 ? 'tuvo' : 'tuvieron');

export const MESSAGES = {
  refused:
    'Solo puedo consultar información; no puedo borrar, cambiar ni agregar datos.',
  help:
    'Puedo responder preguntas sobre tu red asignada: cuántos Falcons y SMAC hay y dónde, su listado o su Excel por nodo, ' +
    'cuáles están inactivos, qué fallas o aperturas de fusible hubo, y qué transformadores tuvieron sobrecarga, ' +
    'desbalance o alarmas de fase en un periodo (hoy, ayer, esta semana, los últimos N días…). Puedes nombrar una ' +
    'zona, subestación, circuito o nodo. Prueba con alguna de estas:',
  notUnderstood: 'No entendí la pregunta. Puedes probar con alguna de estas:',
  ambiguous:
    'Encontré varios lugares que coinciden con tu pregunta. ¿A cuál te refieres?',
  periodLimit: (unit: 'days' | 'hours') =>
    unit === 'days'
      ? `Solo puedo consultar hasta ${MAX_PERIOD_DAYS} días hacia atrás. Para periodos más largos usa el análisis histórico.`
      : `Solo puedo consultar hasta ${MAX_PERIOD_HOURS} horas hacia atrás. Para periodos más largos usa el análisis histórico.`,

  deviceCount: (device: DeviceSelection, counts: Record<DeviceKind, number>, place: Place | null) => {
    if (device === 'ALL') {
      return counts.FALCON + counts.SMAC === 0
        ? `No hay Falcons ni SMAC instalados ${inPlace(place)}.`
        : `Hay **${counts.FALCON}** ${deviceNoun('FALCON', counts.FALCON)} y **${counts.SMAC}** SMAC instalados ${inPlace(place)}.`;
    }
    const count = counts[device];
    return count === 0
      ? `No hay ${deviceNoun(device, 0)} instalados ${inPlace(place)}.`
      : `Hay **${count}** ${deviceNoun(device, count)} ${installed(count)} ${inPlace(place)}.`;
  },

  nodesWithDevice: (
    device: DeviceSelection,
    withDevice: Record<DeviceKind, number>,
    total: number,
    place: Place | null,
  ) => {
    const ofTotal = `(de ${plural(total, 'nodo', 'nodos')} en total)`;
    if (device === 'ALL') {
      return (
        `Hay **${withDevice.FALCON}** ${withDevice.FALCON === 1 ? 'nodo' : 'nodos'} con al menos un Falcon y ` +
        `**${withDevice.SMAC}** con al menos un SMAC ${inPlace(place)} ${ofTotal}.`
      );
    }
    const count = withDevice[device];
    return (
      `Hay **${count}** ${count === 1 ? 'nodo' : 'nodos'} con al menos un ${deviceNoun(device, 1)} ` +
      `${inPlace(place)} ${ofTotal}.`
    );
  },

  deviceList: (device: DeviceSelection, counts: Record<DeviceKind, number>, place: Place | null) => {
    if (device === 'ALL') {
      const total = counts.FALCON + counts.SMAC;
      return total === 0
        ? `No hay Falcons ni SMAC instalados ${inPlace(place)}.`
        : `Estos son los **${total}** dispositivos instalados ${inPlace(place)} (${bothCounts(counts)}).`;
    }
    const count = counts[device];
    if (count === 0) return `No hay ${deviceNoun(device, 0)} instalados ${inPlace(place)}.`;
    return `${count === 1 ? 'Este es el' : 'Estos son los'} **${count}** ${deviceNoun(device, count)} ${installed(count)} ${inPlace(place)}.`;
  },

  truncated: (shown: number, total: number) =>
    ` Se muestran ${shown} de ${total}. Descarga el Excel para ver todos.`,

  truncatedInactive: (shown: number, total: number) =>
    ` Se muestran ${shown} de ${total}. La lista completa está en el monitoreo de dispositivos inactivos.`,

  truncatedFaults: (shown: number, total: number) =>
    ` Se muestran las ${shown} más recientes de ${total}. Consulta el análisis histórico para ver todas.`,

  excel: (
    device: DeviceSelection,
    nodes: number,
    counts: Record<DeviceKind, number>,
    place: Place | null,
  ) => {
    const what =
      device === 'ALL' ? bothCounts(counts) : `${counts[device]} ${deviceNoun(device, counts[device])}`;
    return (
      `Aquí está el Excel con la cantidad de ${askDevice(device)} por nodo ${inPlace(place)} ` +
      `(${plural(nodes, 'nodo', 'nodos')}, ${what}).`
    );
  },

  inactive: (device: DeviceSelection, counts: Record<DeviceKind, number>, place: Place | null) => {
    if (device === 'ALL') {
      const total = counts.FALCON + counts.SMAC;
      return total === 0
        ? `No hay dispositivos inactivos ${inPlace(place)}.`
        : `Hay **${total}** ${total === 1 ? 'dispositivo inactivo' : 'dispositivos inactivos'} ${inPlace(place)} (${bothCounts(counts)}).`;
    }
    const count = counts[device];
    return count === 0
      ? `No hay ${deviceNoun(device, 0)} inactivos ${inPlace(place)}.`
      : `Hay **${count}** ${deviceNoun(device, count)} ${count === 1 ? 'inactivo' : 'inactivos'} ${inPlace(place)}.`;
  },

  noData: (place: Place | null, period: ChatPeriod) =>
    `No hay datos registrados para ${placePhrase(place)} ${period.phrase}.`,

  noSmacData: (place: Place | null, period: ChatPeriod) =>
    `No hay lecturas de SMAC registradas para ${placePhrase(place)} ${period.phrase}.`,

  faults: (
    count: number,
    byClass: Record<FaultClassification | 'NONE', number>,
    place: Place | null,
    period: ChatPeriod,
  ) => {
    if (count === 0) return `${capitalize(period.phrase)} no hubo fallas ${inPlace(place)}.`;
    const parts = [
      byClass.MONOPHASIC && plural(byClass.MONOPHASIC, 'monofásica', 'monofásicas'),
      byClass.BIPHASIC && plural(byClass.BIPHASIC, 'bifásica', 'bifásicas'),
      byClass.TRIPHASIC && plural(byClass.TRIPHASIC, 'trifásica', 'trifásicas'),
      byClass.NONE && plural(byClass.NONE, 'sin clasificar', 'sin clasificar'),
    ].filter(Boolean);
    return (
      `${capitalize(period.phrase)} hubo **${count}** ${count === 1 ? 'falla' : 'fallas'} ${inPlace(place)}: ` +
      `${parts.join(', ')}.`
    );
  },

  openings: (
    openings: number,
    faults: number,
    place: Place | null,
    period: ChatPeriod,
  ) =>
    openings === 0
      ? `${capitalize(period.phrase)} no hubo aperturas de fusible ${inPlace(place)}.`
      : `${capitalize(period.phrase)} hubo **${openings}** ${openings === 1 ? 'apertura' : 'aperturas'} de fusible ` +
        `${inPlace(place)} (${faults === 1 ? 'agrupada en 1 falla' : `agrupadas en ${faults} fallas`}).`,

  overload: (
    count: number,
    total: number,
    thresholdPercent: number,
    place: Place | null,
    period: ChatPeriod,
  ) => {
    const rule = `(carga mayor que ${formatPercent(thresholdPercent)})`;
    return count === 0
      ? `${capitalize(period.phrase)} ningún transformador tuvo sobrecarga ${rule} ${inPlace(place)}.`
      : `${capitalize(period.phrase)} **${count}** de ${plural(total, 'transformador', 'transformadores')} ` +
          `${tuvo(count)} sobrecarga ${rule} ${inPlace(place)}.`;
  },

  unbalance: (
    count: number,
    total: number,
    voltagePercent: number,
    currentPercent: number | null,
    place: Place | null,
    period: ChatPeriod,
  ) => {
    const current =
      currentPercent === null ? '' : ` o corriente mayor que ${formatPercent(currentPercent)}`;
    const rule = `(tensión mayor que ${formatPercent(voltagePercent)}${current})`;
    return count === 0
      ? `${capitalize(period.phrase)} ningún transformador tuvo desbalance ${rule} ${inPlace(place)}.`
      : `${capitalize(period.phrase)} **${count}** de ${plural(total, 'transformador', 'transformadores')} ` +
          `${tuvo(count)} desbalance ${rule} ${inPlace(place)}.`;
  },

  phaseAlarms: (
    total: number,
    loss: number,
    outOfRange: number,
    active: number,
    place: Place | null,
    period: ChatPeriod,
  ) => {
    if (total === 0) return `${capitalize(period.phrase)} no hubo alarmas de fase ${inPlace(place)}.`;
    const parts = [
      loss > 0 && `${loss} de pérdida de fase`,
      outOfRange > 0 && `${outOfRange} fuera de rango`,
    ].filter(Boolean);
    const activeText = active === 0 ? '' : ` (${plural(active, 'activa', 'activas')})`;
    return (
      `${capitalize(period.phrase)} hubo **${total}** ${total === 1 ? 'alarma' : 'alarmas'} de fase ` +
      `${inPlace(place)}: ${parts.join(' y ')}${activeText}.`
    );
  },
};
