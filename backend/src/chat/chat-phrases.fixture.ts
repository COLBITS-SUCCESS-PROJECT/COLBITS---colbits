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
  { phrase: '¿Cuántos Falcons hay en X subestación?', intent: 'CONTAR_FALCONS' },
  { phrase: '¿cuántos falcons hay en X circuito?', intent: 'CONTAR_FALCONS' },
  {
    phrase: '¿Cuántos nodos con Falcon hay en X zona?',
    intent: 'CONTAR_NODOS_CON_FALCON',
  },
  {
    phrase: 'Me puedes compartir un listado de los Falcon instalados en X',
    intent: 'LISTAR_FALCONS',
  },
  {
    phrase: 'Dame el Excel con la cantidad de Falcons por nodo.',
    intent: 'EXCEL_FALCONS_POR_NODO',
  },
  { phrase: '¿Qué fallas hubo hoy?', intent: 'FALLAS_PERIODO' },
  { phrase: '¿Qué Falcons están inactivos?', intent: 'FALCONS_INACTIVOS' },
  { phrase: '¿Cuántas aperturas hubo hoy?', intent: 'APERTURAS_PERIODO' },
];

/** CA-CHAT-04 variants plus every phrase found in manual testing (B7). */
export const PHRASE_VARIANTS: readonly PhraseCase[] = [
  { phrase: 'falcons en el circuito 7', intent: 'CONTAR_FALCONS' },
  { phrase: 'cuales falcons hay en sub-01', intent: 'LISTAR_FALCONS' },
  { phrase: 'cuantos falcons estan inactivos', intent: 'FALCONS_INACTIVOS' },
  { phrase: 'falcons sin reportar', intent: 'FALCONS_INACTIVOS' },
  { phrase: 'exportar falcons por nodo', intent: 'EXCEL_FALCONS_POR_NODO' },
  { phrase: 'cuantos fusibles se abrieron ayer', intent: 'APERTURAS_PERIODO' },
  { phrase: 'hubo eventos esta semana', intent: 'FALLAS_PERIODO' },
  { phrase: 'cuantos nodos tienen falcon', intent: 'CONTAR_NODOS_CON_FALCON' },
];
