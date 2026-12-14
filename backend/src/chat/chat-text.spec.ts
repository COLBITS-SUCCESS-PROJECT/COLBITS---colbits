import { hasRoot, normalize } from './chat-text';

describe('normalize (SPEC-CHAT §3)', () => {
  it('[CA-CHAT-01] lowercases, strips accents and signs, and joins the circuit code', () => {
    expect(normalize('¿Cuántos FALCONS hay en el Circuito CIR-07?')).toBe(
      'cuantos falcons hay en el circuito cir7',
    );
  });

  it.each([
    ['cir-07', 'cir7'],
    ['cir 07', 'cir7'],
    ['CIR07', 'cir7'],
    ['CTO 1', 'cto1'],
    ['SUB-N-001', 'subn1'],
    ['S/E NORTE 1', 'se norte 1'],
    ['Anillo 04', 'anillo 4'],
    ['North Ring 01', 'north ring 1'],
  ])('codes and names: %s → %s', (input, expected) => {
    expect(normalize(input)).toBe(expected);
  });

  it('DC-06: node names keep their leading zeros', () => {
    expect(normalize('nodo 0000226153')).toBe('nodo 0000226153');
    expect(normalize('0000100001-R')).toBe('0000100001r');
  });

  it('keeps the numbers of a period untouched', () => {
    expect(normalize('últimas 24 horas')).toBe('ultimas 24 horas');
    expect(normalize('últimos 200 días')).toBe('ultimos 200 dias');
  });
});

describe('hasRoot', () => {
  it('matches a root at the start of a word only', () => {
    expect(hasRoot('cuantos falcons hay', 'falcon')).toBe(true);
    expect(hasRoot('xfalcon', 'falcon')).toBe(false);
    expect(hasRoot('falcons sin reportar', 'sin report')).toBe(true);
  });
});
