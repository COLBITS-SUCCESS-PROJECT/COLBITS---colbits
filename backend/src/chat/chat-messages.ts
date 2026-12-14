/**
 * SPEC-CHAT §6.4 · Spanish text templates and formatting (America/Bogota). Pure functions: the
 * handlers pass numbers and places, these build the sentences, the suggestions and the table cells.
 */
import type { FaultClassification } from '../faults/fault-classification';
import { type Place, placePhrase } from './chat-area';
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

/** The canonical question of an intent for a place and period; it routes back to the same intent. */
export function questionFor(
  intent: ChatIntent,
  place: Place | null,
  period?: ChatPeriod,
): string {
  const where = askPlace(place);
  const when = period?.phrase ?? 'hoy';
  switch (intent) {
    case 'CONTAR_NODOS_CON_FALCON':
      return `¿Cuántos nodos con Falcon hay en ${where}?`;
    case 'LISTAR_FALCONS':
      return `Muéstrame el listado de Falcons en ${where}`;
    case 'EXCEL_FALCONS_POR_NODO':
      return `Dame el Excel con la cantidad de Falcons por nodo en ${where}`;
    case 'FALCONS_INACTIVOS':
      return `¿Qué Falcons están inactivos en ${where}?`;
    case 'FALLAS_PERIODO':
      return `¿Qué fallas hubo ${when} en ${where}?`;
    case 'APERTURAS_PERIODO':
      return `¿Cuántas aperturas hubo ${when} en ${where}?`;
    default:
      return `¿Cuántos Falcons hay en ${where}?`;
  }
}

/** FE-C07: the starting suggestions, also used for help and for questions not understood. */
export const STARTER_SUGGESTIONS: readonly string[] = [
  '¿Cuántos Falcons hay en mi red?',
  '¿Qué Falcons están inactivos?',
  '¿Qué fallas hubo hoy?',
  '¿Cuántas aperturas hubo hoy?',
];

export const MESSAGES = {
  refused:
    'Solo puedo consultar información; no puedo borrar, cambiar ni agregar datos.',
  help:
    'Puedo responder preguntas sobre tu red asignada: cuántos Falcons hay y dónde, el listado o el Excel de Falcons por nodo, ' +
    'qué Falcons están inactivos, y qué fallas o aperturas de fusible hubo en un periodo (hoy, ayer, esta semana, ' +
    'los últimos N días…). Puedes nombrar una zona, subestación, circuito o nodo. Prueba con alguna de estas:',
  notUnderstood: 'No entendí la pregunta. Puedes probar con alguna de estas:',
  ambiguous:
    'Encontré varios lugares que coinciden con tu pregunta. ¿A cuál te refieres?',
  periodLimit: (unit: 'days' | 'hours') =>
    unit === 'days'
      ? `Solo puedo consultar hasta ${MAX_PERIOD_DAYS} días hacia atrás. Para periodos más largos usa el análisis histórico.`
      : `Solo puedo consultar hasta ${MAX_PERIOD_HOURS} horas hacia atrás. Para periodos más largos usa el análisis histórico.`,

  falconCount: (count: number, place: Place | null) =>
    count === 0
      ? `No hay Falcons instalados ${inPlace(place)}.`
      : `Hay **${count}** ${count === 1 ? 'Falcon instalado' : 'Falcons instalados'} ${inPlace(place)}.`,

  nodesWithFalcon: (withFalcon: number, total: number, place: Place | null) =>
    `Hay **${withFalcon}** ${withFalcon === 1 ? 'nodo' : 'nodos'} con al menos un Falcon ${inPlace(place)} ` +
    `(de ${plural(total, 'nodo', 'nodos')} en total).`,

  falconList: (count: number, place: Place | null) =>
    count === 0
      ? `No hay Falcons instalados ${inPlace(place)}.`
      : `${count === 1 ? 'Este es el' : 'Estos son los'} **${count}** ${count === 1 ? 'Falcon instalado' : 'Falcons instalados'} ${inPlace(place)}.`,

  truncated: (shown: number, total: number) =>
    ` Se muestran ${shown} de ${total}. Descarga el Excel para ver todos.`,

  truncatedInactive: (shown: number, total: number) =>
    ` Se muestran ${shown} de ${total}. La lista completa está en el monitoreo de dispositivos inactivos.`,

  truncatedFaults: (shown: number, total: number) =>
    ` Se muestran las ${shown} más recientes de ${total}. Consulta el análisis histórico para ver todas.`,

  excel: (nodes: number, falcons: number, place: Place | null) =>
    `Aquí está el Excel con la cantidad de Falcons por nodo ${inPlace(place)} ` +
    `(${plural(nodes, 'nodo', 'nodos')}, ${plural(falcons, 'Falcon', 'Falcons')}).`,

  inactive: (count: number, place: Place | null) =>
    count === 0
      ? `No hay Falcons inactivos ${inPlace(place)}.`
      : `Hay **${count}** ${count === 1 ? 'Falcon inactivo' : 'Falcons inactivos'} ${inPlace(place)}.`,

  noData: (place: Place | null, period: ChatPeriod) =>
    `No hay datos registrados para ${placePhrase(place)} ${period.phrase}.`,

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
};
