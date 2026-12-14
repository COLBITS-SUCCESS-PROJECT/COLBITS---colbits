import { detectIntent } from './chat-intents';
import { PHRASE_VARIANTS, TEAM_QUESTIONS } from './chat-phrases.fixture';
import { normalize } from './chat-text';

const intentOf = (phrase: string) => detectIntent(normalize(phrase));

/** Uppercase, without accents and without question or exclamation signs. */
function shouted(phrase: string): string {
  return phrase
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[¿?¡!]/g, '')
    .toUpperCase();
}

describe('detectIntent (SPEC-CHAT §4)', () => {
  it.each(TEAM_QUESTIONS)(
    '[CA-CHAT-02] "$phrase" → $intent',
    ({ phrase, intent }) => {
      expect(intentOf(phrase)).toBe(intent);
    },
  );

  it.each(TEAM_QUESTIONS)(
    '[CA-CHAT-03] the same question shouted and without signs → $intent',
    ({ phrase, intent }) => {
      expect(intentOf(shouted(phrase))).toBe(intent);
    },
  );

  it.each(PHRASE_VARIANTS)(
    '[CA-CHAT-04] variants de enrutamiento: "$phrase" → $intent',
    ({ phrase, intent }) => {
      expect(intentOf(phrase)).toBe(intent);
    },
  );

  it('[CA-CHAT-05] a write request is refused before any query rule', () => {
    expect(intentOf('borra los falcons del circuito 7')).toBe(
      'SOLICITUD_ESCRITURA',
    );
  });

  it('[CA-CHAT-06] an unrelated sentence is not understood', () => {
    expect(intentOf('hola, como esta el clima')).toBe('NO_ENTENDIDO');
  });

  it.each([
    ['¿Qué transformadores tuvieron sobrecarga hoy?', 'SOBRECARGA_PERIODO'],
    ['¿Hubo desbalance ayer?', 'DESBALANCE_PERIODO'],
    ['alarmas de fase de esta semana', 'ALARMAS_FASE_PERIODO'],
    ['¿qué fallas hubo en la fase R?', 'FALLAS_PERIODO'],
  ])('[CA-CHAT-26] "%s" → %s', (phrase, intent) => {
    expect(intentOf(phrase)).toBe(intent);
  });

  it('asks for help', () => {
    expect(intentOf('¿Qué puedes hacer?')).toBe('AYUDA');
  });
});
