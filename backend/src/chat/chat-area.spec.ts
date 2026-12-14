import {
  type AreaResult,
  type CatalogRow,
  buildCatalog,
  nodesOfArea,
  notFoundText,
  placeLabel,
  placePhrase,
  resolveArea,
} from './chat-area';
import { normalize } from './chat-text';

const row = (
  node: string,
  circuit: [number, string],
  substation: [number, string, string | null],
  zone: [number, string],
): CatalogRow => ({
  node_name: node,
  circuit_id: circuit[0],
  circuit_name: circuit[1],
  substation_id: substation[0],
  substation_name: substation[1],
  substation_code: substation[2],
  zone_id: zone[0],
  zone_name: zone[1],
});

/** CA-CHAT-07 catalog: {CIR-07, CIR-02, SUB-01, Anillo 04}. */
const SPEC_CATALOG = buildCatalog([
  row('0000226153', [7, 'CIR-07'], [1, 'SUB-01', null], [4, 'Anillo 04']),
  row('0000226170', [7, 'CIR-07'], [1, 'SUB-01', null], [4, 'Anillo 04']),
  row('0000226200', [2, 'CIR-02'], [1, 'SUB-01', null], [4, 'Anillo 04']),
]);

/** Generator names (V1): CTO 1 and CTO 2 repeat in every substation. */
const NORTE1: [number, string, string] = [1, 'S/E NORTE 1', 'SUB-N-001'];
const NORTE2: [number, string, string] = [2, 'S/E NORTE 2', 'SUB-N-002'];
const SUR3: [number, string, string] = [3, 'S/E SUR 3', 'SUB-S-003'];
const NORTH: [number, string] = [1, 'North Ring 01'];
const SOUTH: [number, string] = [2, 'South Ring 01'];
const GENERATOR_CATALOG = buildCatalog([
  row('0000100001', [1, 'CTO 1'], NORTE1, NORTH),
  row('0000100011', [2, 'CTO 2'], NORTE1, NORTH),
  row('0000100021', [3, 'CTO 1'], NORTE2, NORTH),
  row('0000100031', [4, 'CTO 2'], NORTE2, NORTH),
  row('0000100041', [5, 'CTO 1'], SUR3, SOUTH),
]);

const areaOf = (text: string, catalog = SPEC_CATALOG): AreaResult =>
  resolveArea(normalize(text), catalog);

function placeOf(text: string, catalog = SPEC_CATALOG) {
  const area = areaOf(text, catalog);
  if (area.kind !== 'place') throw new Error(`"${text}" gave ${area.kind}`);
  return { type: area.place.type, id: area.place.id };
}

describe('resolveArea (SPEC-CHAT §5.2)', () => {
  it.each(['circuito 7', 'cir-07', 'CIR07', 'circuito cir 07'])(
    '[CA-CHAT-07] "%s" resolves to CIR-07',
    (text) => {
      expect(placeOf(`falcons en ${text}`)).toEqual({ type: 'CIRCUIT', id: 7 });
    },
  );

  it('[CA-CHAT-08] zone and substation, with or without zeros', () => {
    expect(placeOf('nodos con falcon en la zona anillo 4')).toEqual({
      type: 'ZONE',
      id: 4,
    });
    expect(placeOf('falcons en la subestacion sub-01')).toEqual({
      type: 'SUBSTATION',
      id: 1,
    });
  });

  it('[CA-CHAT-09] without a place the area is the whole scope', () => {
    expect(areaOf('¿cuántos falcons hay?')).toEqual({ kind: 'all' });
    expect(placeLabel(null)).toBe('Toda tu red asignada');
  });

  it('[CA-CHAT-10] two places → clarification with one option each', () => {
    const area = areaOf('falcons en cir-07 y cir-02');
    expect(area.kind).toBe('ambiguous');
    expect(area.kind === 'ambiguous' && area.options.map((p) => p.name)).toEqual([
      'CIR-07',
      'CIR-02',
    ]);
  });

  it('[CA-CHAT-11] an unknown circuit is not found', () => {
    expect(areaOf('falcons en el circuito 99')).toEqual({
      kind: 'not_found',
      type: 'CIRCUIT',
      value: '99',
    });
    expect(notFoundText('CIRCUIT', '99')).toBe(
      'No encontré el circuito «99» en tu red asignada.',
    );
  });

  it('nodes are matched by their full name, and "por nodo" names no node', () => {
    expect(placeOf('falcons del nodo 0000226153')).toEqual({
      type: 'NODE',
      id: '0000226153',
    });
    expect(placeOf('0000226170')).toEqual({ type: 'NODE', id: '0000226170' });
    expect(areaOf('excel de falcons por nodo')).toEqual({ kind: 'all' });
    expect(areaOf('falcons por nodo en la zona')).toEqual({ kind: 'all' });
  });

  describe('[CA-CHAT-08b] generator names', () => {
    it('"circuito 1" is ambiguous between the three CTO 1', () => {
      const area = areaOf('falcons en el circuito 1', GENERATOR_CATALOG);
      expect(area.kind === 'ambiguous' && area.options.map(placeLabel)).toEqual([
        'Circuito CTO 1 (S/E NORTE 1)',
        'Circuito CTO 1 (S/E NORTE 2)',
        'Circuito CTO 1 (S/E SUR 3)',
      ]);
    });

    it('a circuit with its substation is one place, and its phrase resolves back to it', () => {
      expect(
        placeOf(
          'falcons en el circuito CTO 1 de la subestación S/E NORTE 2',
          GENERATOR_CATALOG,
        ),
      ).toEqual({ type: 'CIRCUIT', id: 3 });

      for (const place of GENERATOR_CATALOG.places) {
        expect(placeOf(`falcons en ${placePhrase(place)}`, GENERATOR_CATALOG)).toEqual(
          { type: place.type, id: place.id },
        );
      }
    });

    it('substations by name or code, zones by name', () => {
      expect(placeOf('falcons en s/e norte 2', GENERATOR_CATALOG)).toEqual({
        type: 'SUBSTATION',
        id: 2,
      });
      expect(placeOf('falcons en sub-n-002', GENERATOR_CATALOG)).toEqual({
        type: 'SUBSTATION',
        id: 2,
      });
      expect(placeOf('nodos en la zona north ring 01', GENERATOR_CATALOG)).toEqual({
        type: 'ZONE',
        id: 1,
      });
    });

    it('B7: a substation without its "S/E" prefix', () => {
      expect(
        placeOf('cuales son los falcons de la subestacion sur 3', GENERATOR_CATALOG),
      ).toEqual({ type: 'SUBSTATION', id: 3 });
    });

    it('DC-10: "se" in a sentence is not a substation', () => {
      expect(
        areaOf('cuantos fusibles se abrieron ayer', GENERATOR_CATALOG),
      ).toEqual({ kind: 'all' });
    });
  });
});

describe('nodesOfArea (SPEC-CHAT §5.3)', () => {
  it('filters the in-scope nodes of the place', () => {
    const circuit = GENERATOR_CATALOG.places.find(
      (p) => p.type === 'CIRCUIT' && p.id === 3,
    )!;
    const zone = GENERATOR_CATALOG.places.find(
      (p) => p.type === 'ZONE' && p.id === 1,
    )!;
    expect(nodesOfArea(circuit, GENERATOR_CATALOG)).toEqual(['0000100021']);
    expect(nodesOfArea(zone, GENERATOR_CATALOG)).toHaveLength(4);
    expect(nodesOfArea(null, GENERATOR_CATALOG)).toHaveLength(5);
  });
});

describe('not found values', () => {
  it('quotes the words of the name, up to the next article or filler', () => {
    expect(
      resolveArea(normalize('falcons en la subestación S/E NORTE 9 hoy'), GENERATOR_CATALOG),
    ).toEqual({ kind: 'not_found', type: 'SUBSTATION', value: 'se norte 9' });
  });
});
