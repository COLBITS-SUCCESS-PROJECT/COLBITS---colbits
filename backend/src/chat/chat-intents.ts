/**
 * SPEC-CHAT §4 · Intent detection by ordered rules: the first rule that matches wins (DC-01).
 * A rule matches when the text has at least one root of every `requires` group and none of
 * `excludes`. Roots must start a word ("falcon" matches "falcons", not "xfalcon"). Pure function.
 */
import { DEVICE_ROOTS } from './chat-device';
import { hasRoot } from './chat-text';

export const CHAT_INTENTS = [
  'SOLICITUD_ESCRITURA',
  'AYUDA',
  'SOBRECARGA_PERIODO',
  'DESBALANCE_PERIODO',
  'ALARMAS_FASE_PERIODO',
  'EXCEL_DISPOSITIVOS_POR_NODO',
  'DISPOSITIVOS_INACTIVOS',
  'CONTAR_NODOS_CON_DISPOSITIVO',
  'LISTAR_DISPOSITIVOS',
  'CONTAR_DISPOSITIVOS',
  'APERTURAS_PERIODO',
  'FALLAS_PERIODO',
  'NO_ENTENDIDO',
] as const;

export type ChatIntent = (typeof CHAT_INTENTS)[number];

export interface IntentRule {
  intent: ChatIntent;
  requires: readonly (readonly string[])[];
  excludes?: readonly string[];
}

const COUNT_WORDS = ['cuant', 'cantidad', 'numero', 'total'];
/** Any device word: Falcon, SMAC or generic (§13.1). */
const DEVICE_WORDS = DEVICE_ROOTS;

/** Table 4.2, in order. NO_ENTENDIDO is the fallback when no rule matches. */
export const INTENT_RULES: readonly IntentRule[] = [
  {
    intent: 'SOLICITUD_ESCRITURA',
    requires: [
      [
        'borr',
        'elimin',
        'modific',
        'cambi',
        'actualiz',
        'agreg',
        'crea',
        'insert',
        'reinici',
        'apag',
        'cierr',
        'cerr',
      ],
    ],
  },
  {
    intent: 'AYUDA',
    requires: [
      [
        'ayuda',
        'que puedes',
        'que sabes',
        'opciones',
        'que preguntas',
        'como funciona',
      ],
    ],
  },
  // 2b · RF-IA-03 rankings are not supported yet: "not understood" beats a wrong figure (B7).
  {
    intent: 'NO_ENTENDIDO',
    requires: [
      [
        'ranking',
        'con mas',
        'con menos',
        'mas fallas',
        'menos fallas',
        'peor',
        'mayor',
        'menor',
      ],
    ],
  },
  // 3-5 · transformer questions (§13.2), before the device rules: they usually say "transformadores".
  {
    intent: 'SOBRECARGA_PERIODO',
    requires: [['sobrecarg', 'sobre carga', 'carga alta', 'exceso de carga']],
  },
  {
    intent: 'DESBALANCE_PERIODO',
    requires: [['desbalanc', 'desequilibr', 'vuf', 'cuf']],
  },
  {
    intent: 'ALARMAS_FASE_PERIODO',
    requires: [['fase']],
    excludes: ['falla', 'fallo', 'apertur', 'fusible'],
  },
  {
    intent: 'EXCEL_DISPOSITIVOS_POR_NODO',
    requires: [
      ['excel', 'xlsx', 'hoja de calculo', 'descarg', 'export'],
      DEVICE_WORDS,
    ],
  },
  {
    intent: 'DISPOSITIVOS_INACTIVOS',
    requires: [
      [
        'inactiv',
        'sin report',
        'no report',
        'sin dato',
        'desconect',
        'caid',
        'sin comunic',
      ],
    ],
  },
  {
    intent: 'CONTAR_NODOS_CON_DISPOSITIVO',
    // Plural: the singular "nodo" names a place ("falcons del nodo 0000100001").
    requires: [['nodos'], DEVICE_WORDS, COUNT_WORDS],
  },
  {
    intent: 'LISTAR_DISPOSITIVOS',
    requires: [
      DEVICE_WORDS,
      [
        'list',
        'cuales',
        'compart',
        'muestr',
        'mostr',
        'dame',
        'ver',
        'instalad',
        'detalle',
      ],
    ],
    excludes: COUNT_WORDS,
  },
  { intent: 'CONTAR_DISPOSITIVOS', requires: [DEVICE_WORDS] },
  {
    intent: 'APERTURAS_PERIODO',
    requires: [['apertur', 'abri', 'abiert', 'fusible']],
  },
  {
    intent: 'FALLAS_PERIODO',
    requires: [['falla', 'fallo', 'evento', 'incidente', 'averia']],
  },
];

export function matchesRule(text: string, rule: IntentRule): boolean {
  return (
    rule.requires.every((group) => group.some((root) => hasRoot(text, root))) &&
    !(rule.excludes ?? []).some((root) => hasRoot(text, root))
  );
}

/** `text` must already be normalized (normalize()). */
export function detectIntent(text: string): ChatIntent {
  return (
    INTENT_RULES.find((rule) => matchesRule(text, rule))?.intent ??
    'NO_ENTENDIDO'
  );
}
