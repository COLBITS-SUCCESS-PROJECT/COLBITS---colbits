/**
 * SPEC-CHAT §10 · Safety net of the intent rules: every phrase someone found misunderstood is added
 * here with the intent it must give, and the rules are fixed until the whole list is green.
 */
import type { ChatIntent } from './chat-intents';

export interface PhraseCase {
  phrase: string;
  intent: ChatIntent;
}

/** §1: the 8 questions of the team, written as given. */
export const TEAM_QUESTIONS: readonly PhraseCase[] = [
  { phrase: '¿Cuántos Falcons hay en X subestación?', intent: 'CONTAR_DISPOSITIVOS' },
  { phrase: '¿cuántos falcons hay en X circuito?', intent: 'CONTAR_DISPOSITIVOS' },
  {
    phrase: '¿Cuántos nodos con Falcon hay en X zona?',
    intent: 'CONTAR_NODOS_CON_DISPOSITIVO',
  },
  {
    phrase: 'Me puedes compartir un listado de los Falcon instalados en X',
    intent: 'LISTAR_DISPOSITIVOS',
  },
  {
    phrase: 'Dame el Excel con la cantidad de Falcons por nodo.',
    intent: 'EXCEL_DISPOSITIVOS_POR_NODO',
  },
  { phrase: '¿Qué fallas hubo hoy?', intent: 'FALLAS_PERIODO' },
  { phrase: '¿Qué Falcons están inactivos?', intent: 'DISPOSITIVOS_INACTIVOS' },
  { phrase: '¿Cuántas aperturas hubo hoy?', intent: 'APERTURAS_PERIODO' },
];

/** CA-CHAT-04 variants plus every phrase found in manual testing (B7). */
export const PHRASE_VARIANTS: readonly PhraseCase[] = [
  { phrase: 'falcons en el circuito 7', intent: 'CONTAR_DISPOSITIVOS' },
  { phrase: 'cuales falcons hay en sub-01', intent: 'LISTAR_DISPOSITIVOS' },
  { phrase: 'cuantos falcons estan inactivos', intent: 'DISPOSITIVOS_INACTIVOS' },
  { phrase: 'falcons sin reportar', intent: 'DISPOSITIVOS_INACTIVOS' },
  { phrase: 'exportar falcons por nodo', intent: 'EXCEL_DISPOSITIVOS_POR_NODO' },
  { phrase: 'cuantos fusibles se abrieron ayer', intent: 'APERTURAS_PERIODO' },
  { phrase: 'hubo eventos esta semana', intent: 'FALLAS_PERIODO' },
  { phrase: 'cuantos nodos tienen falcon', intent: 'CONTAR_NODOS_CON_DISPOSITIVO' },
  // B7 · manual test with colleague-style phrases (2026-12-14).
  { phrase: 'cuantos falcon tiene la S/E NORTE 2', intent: 'CONTAR_DISPOSITIVOS' },
  { phrase: 'numero de falcons en el circuito cto 2 de la sub-n-001', intent: 'CONTAR_DISPOSITIVOS' },
  { phrase: 'cuántos equipos hay instalados en el anillo north ring 01', intent: 'CONTAR_DISPOSITIVOS' },
  { phrase: 'listame los falcon del nodo 0000100001', intent: 'LISTAR_DISPOSITIVOS' },
  { phrase: 'cuales son los falcons de la subestacion sur 3', intent: 'LISTAR_DISPOSITIVOS' },
  {
    phrase: 'necesito el excel de falcons por nodo de la zona South Ring 01',
    intent: 'EXCEL_DISPOSITIVOS_POR_NODO',
  },
  { phrase: 'descargar listado de dispositivos', intent: 'EXCEL_DISPOSITIVOS_POR_NODO' },
  { phrase: 'que falcons no reportan', intent: 'DISPOSITIVOS_INACTIVOS' },
  { phrase: 'hay falcons desconectados en S/E NORTE 1?', intent: 'DISPOSITIVOS_INACTIVOS' },
  { phrase: 'cuantos nodos tienen falcon en la S/E SUR 3', intent: 'CONTAR_NODOS_CON_DISPOSITIVO' },
  { phrase: 'cuantos falcons hay en el nodo 123', intent: 'CONTAR_DISPOSITIVOS' },
  { phrase: 'fallas de ayer', intent: 'FALLAS_PERIODO' },
  { phrase: 'que fallas hubo esta semana en el circuito 1', intent: 'FALLAS_PERIODO' },
  { phrase: 'hubo algún incidente el último mes?', intent: 'FALLAS_PERIODO' },
  {
    phrase: 'cuantas veces se abrieron fusibles en las ultimas 72 horas',
    intent: 'APERTURAS_PERIODO',
  },
  { phrase: 'aperturas del mes', intent: 'APERTURAS_PERIODO' },
  { phrase: 'muéstrame los falcons', intent: 'LISTAR_DISPOSITIVOS' },
  { phrase: 'falcons', intent: 'CONTAR_DISPOSITIVOS' },
  { phrase: 'actualiza el nodo 0000100001', intent: 'SOLICITUD_ESCRITURA' },
  { phrase: 'Dame un resumen del estado de la red', intent: 'NO_ENTENDIDO' },
  { phrase: 'cuál es el falcon con más fallas', intent: 'NO_ENTENDIDO' },
  { phrase: 'ranking de nodos', intent: 'NO_ENTENDIDO' },
  // §13 (v1.3): SMAC and transformer alarms.
  { phrase: '¿cuántos smac hay?', intent: 'CONTAR_DISPOSITIVOS' },
  { phrase: 'cuantos transformadores tienen smac en el circuito 1', intent: 'CONTAR_DISPOSITIVOS' },
  { phrase: 'listado de smac del circuito 2', intent: 'LISTAR_DISPOSITIVOS' },
  { phrase: 'qué equipos están desconectados', intent: 'DISPOSITIVOS_INACTIVOS' },
  { phrase: 'excel de smac por nodo', intent: 'EXCEL_DISPOSITIVOS_POR_NODO' },
  { phrase: 'cuantos nodos tienen smac', intent: 'CONTAR_NODOS_CON_DISPOSITIVO' },
  { phrase: 'hubo sobrecargas ayer?', intent: 'SOBRECARGA_PERIODO' },
  { phrase: 'trafos con carga alta esta semana', intent: 'SOBRECARGA_PERIODO' },
  { phrase: 'desequilibrio de tension en la S/E NORTE 1', intent: 'DESBALANCE_PERIODO' },
  { phrase: 'transformadores desbalanceados del mes', intent: 'DESBALANCE_PERIODO' },
  { phrase: 'perdidas de fase en los ultimos 3 dias', intent: 'ALARMAS_FASE_PERIODO' },
  { phrase: 'fases fuera de rango hoy', intent: 'ALARMAS_FASE_PERIODO' },
  { phrase: '¿qué fallas hubo en la fase R?', intent: 'FALLAS_PERIODO' },
  { phrase: 'aperturas de fusible de la fase S', intent: 'APERTURAS_PERIODO' },
];
