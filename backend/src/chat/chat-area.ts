/**
 * SPEC-CHAT §5 · The place of a question (zone, substation, circuit or node) inside the user scope.
 * The catalog is built from the in-scope nodes with their ancestors (loaded by ChatService); the
 * matching and nodesOfArea are pure functions over it.
 */
import { normalize } from './chat-text';

export type PlaceType = 'ZONE' | 'SUBSTATION' | 'CIRCUIT' | 'NODE';

export interface PlaceAncestors {
  zoneId?: number;
  substationId?: number;
  circuitId?: number;
}

export interface Place {
  type: PlaceType;
  /** Numeric id for zones, substations and circuits; the node name for nodes. */
  id: number | string;
  /** Name as stored, to show it. */
  name: string;
  /** Substation name, only for circuits (their names repeat across substations, DC-11). */
  substationName?: string;
  /** Normalized names (and substation code) the text is compared with. */
  norms: string[];
  /** The number of the name alone ("CTO 1" → "1"), for "circuito 1". */
  number: string | null;
  ancestors: PlaceAncestors;
}

export interface CatalogNode {
  name: string;
  circuitId: number;
  substationId: number;
  zoneId: number;
}

export interface PlaceCatalog {
  places: Place[];
  nodes: CatalogNode[];
}

/** One in-scope node with its ancestors (CATALOG_SQL). */
export interface CatalogRow {
  node_name: string;
  circuit_id: number | string;
  circuit_name: string;
  substation_id: number | string;
  substation_code: string | null;
  substation_name: string;
  zone_id: number | string;
  zone_name: string;
}

export type AreaResult =
  | { kind: 'all' }
  | { kind: 'place'; place: Place }
  | { kind: 'ambiguous'; options: Place[] }
  | { kind: 'not_found'; type: PlaceType; value: string };

/** At most this many options in a clarification (the `suggestions` limit of the contract). */
export const MAX_CLARIFICATION_OPTIONS = 4;

/** §5.1: words that announce a type. "se" is not one of them (DC-10). */
const TYPE_WORDS: ReadonlyMap<string, PlaceType> = new Map([
  ['zona', 'ZONE'],
  ['anillo', 'ZONE'],
  ['ring', 'ZONE'],
  ['subestacion', 'SUBSTATION'],
  ['sub', 'SUBSTATION'],
  ['circuito', 'CIRCUIT'],
  ['alimentador', 'CIRCUIT'],
  ['nodo', 'NODE'],
]);

/** Code prefixes glued to a number by normalize(): "cir7", "cto1", "sub1". */
const PREFIX_TOKEN = /^(cir|cto|sub)(\d+)$/;
const PREFIX_TYPES: Record<string, PlaceType> = {
  cir: 'CIRCUIT',
  cto: 'CIRCUIT',
  sub: 'SUBSTATION',
};

const ARTICLES = new Set(['el', 'la', 'los', 'las', 'de', 'del', 'en', 'numero']);
const FILLERS = new Set([
  'con', 'por', 'y', 'o', 'hay', 'que', 'tiene', 'tienen', 'esta', 'estan', 'sin', 'a', 'al',
  'mi', 'mis', 'su', 'sus', 'este', 'todos', 'todas', 'cada', 'hoy', 'ayer',
]);

const MAX_VALUE_WORDS = 4;

export function placeKey(place: Pick<Place, 'type' | 'id'>): string {
  return `${place.type}:${place.id}`;
}

/** Name, name without the "S/E" prefix ("sur 3", as users write it, B7) and code. */
function substationNorms(name: string, code: string | null): string[] {
  const withoutPrefix = name.startsWith('se ') ? name.slice(3) : null;
  return [name, withoutPrefix, code].filter(
    (norm): norm is string => norm !== null && norm.length > 0,
  );
}

function lastNumber(normalized: string): string | null {
  const numbers = normalized.match(/\d+/g);
  return numbers ? numbers[numbers.length - 1] : null;
}

/** §5.1: the places of the scope (one per zone, substation, circuit and node that has an in-scope node). */
export function buildCatalog(rows: readonly CatalogRow[]): PlaceCatalog {
  const places = new Map<string, Place>();
  const nodes: CatalogNode[] = [];
  const add = (place: Place) => {
    if (!places.has(placeKey(place))) places.set(placeKey(place), place);
  };

  for (const row of rows) {
    const zoneId = Number(row.zone_id);
    const substationId = Number(row.substation_id);
    const circuitId = Number(row.circuit_id);
    nodes.push({ name: row.node_name, circuitId, substationId, zoneId });

    const zoneNorm = normalize(row.zone_name);
    add({
      type: 'ZONE',
      id: zoneId,
      name: row.zone_name,
      norms: [zoneNorm],
      number: lastNumber(zoneNorm),
      ancestors: {},
    });

    const substationNorm = normalize(row.substation_name);
    const codeNorm = row.substation_code ? normalize(row.substation_code) : null;
    add({
      type: 'SUBSTATION',
      id: substationId,
      name: row.substation_name,
      norms: substationNorms(substationNorm, codeNorm),
      number:
        lastNumber(substationNorm) ?? (codeNorm ? lastNumber(codeNorm) : null),
      ancestors: { zoneId },
    });

    const circuitNorm = normalize(row.circuit_name);
    add({
      type: 'CIRCUIT',
      id: circuitId,
      name: row.circuit_name,
      substationName: row.substation_name,
      norms: [circuitNorm],
      number: lastNumber(circuitNorm),
      ancestors: { zoneId, substationId },
    });

    add({
      type: 'NODE',
      id: row.node_name,
      name: row.node_name,
      norms: [row.node_name.toLowerCase()],
      number: null,
      ancestors: { zoneId, substationId, circuitId },
    });
  }

  return { places: [...places.values()], nodes };
}

interface NameEntry {
  place: Place;
  tokens: string[];
}

/** Every name and code of the catalog, longest first (§5.2 step 2). */
function nameEntries(catalog: PlaceCatalog): NameEntry[] {
  return catalog.places
    .flatMap((place) =>
      place.norms.map((norm) => ({ place, tokens: norm.split(' ') })),
    )
    .filter((entry) => entry.tokens.join('').length > 0)
    .sort(
      (a, b) =>
        b.tokens.length - a.tokens.length ||
        b.tokens.join(' ').length - a.tokens.join(' ').length,
    );
}

function sequenceAt(tokens: readonly string[], at: number, sequence: readonly string[]): boolean {
  return sequence.every((token, offset) => tokens[at + offset] === token);
}

/** Candidates of one type for the words after a type word (§5.2 step 1). */
function candidatesFor(
  catalog: PlaceCatalog,
  type: PlaceType,
  following: readonly string[],
): Place[] {
  const first = following[0];
  return catalog.places.filter(
    (place) =>
      place.type === type &&
      (place.number === first ||
        place.norms.some((norm) => sequenceAt(following, 0, norm.split(' ')))),
  );
}

/**
 * §5.2: the place named in `text` (normalized). Names are matched first and their words are
 * consumed, so a type word inside a name ("north ring 1") is not read again as a mention.
 */
export function resolveArea(text: string, catalog: PlaceCatalog): AreaResult {
  const tokens = text.split(' ').filter((token) => token.length > 0);
  const consumed = new Set<number>();
  const mentions: Place[][] = [];

  // Step 2 first: whole names and codes, longest first.
  for (const entry of nameEntries(catalog)) {
    for (let at = 0; at + entry.tokens.length <= tokens.length; at++) {
      const span = entry.tokens.map((_, offset) => at + offset);
      if (span.some((index) => consumed.has(index))) continue;
      if (!sequenceAt(tokens, at, entry.tokens)) continue;
      // Every place sharing this exact name in the same span is one mention ("cto1" = three circuits).
      const same = catalog.places.filter(
        (place) =>
          place.type === entry.place.type &&
          place.norms.includes(entry.tokens.join(' ')),
      );
      mentions.push(same);
      span.forEach((index) => consumed.add(index));
    }
  }

  // Step 1: type words and prefixed codes that are not part of a name.
  for (let index = 0; index < tokens.length; index++) {
    if (consumed.has(index)) continue;
    const token = tokens[index];

    const prefixed = PREFIX_TOKEN.exec(token);
    if (prefixed) {
      const type = PREFIX_TYPES[prefixed[1]];
      const found = catalog.places.filter(
        (place) => place.type === type && place.number === prefixed[2],
      );
      if (found.length === 0) return { kind: 'not_found', type, value: token };
      mentions.push(found);
      consumed.add(index);
      continue;
    }

    const type = TYPE_WORDS.get(token);
    if (type === undefined) continue;

    let next = index + 1;
    while (next < tokens.length && ARTICLES.has(tokens[next])) next++;
    const first = tokens[next];
    if (
      first === undefined ||
      consumed.has(next) ||
      TYPE_WORDS.has(first) ||
      FILLERS.has(first) ||
      (type === 'NODE' && !/^\d+$/.test(first))
    ) {
      continue;
    }

    const following = tokens.slice(next, next + MAX_VALUE_WORDS);
    const found = candidatesFor(catalog, type, following);
    if (found.length === 0) {
      return { kind: 'not_found', type, value: valueWords(following).join(' ') };
    }
    mentions.push(found);
    consumed.add(index);
    consumed.add(next);
  }

  if (mentions.length === 0) return { kind: 'all' };
  return decide(mentions);
}

/** The words of a named value, up to the next article, filler or type word: "se norte 9 hoy" → "se norte 9". */
function valueWords(following: readonly string[]): string[] {
  const end = following.findIndex(
    (word, index) =>
      index > 0 && (ARTICLES.has(word) || FILLERS.has(word) || TYPE_WORDS.has(word)),
  );
  return end === -1 ? [...following] : following.slice(0, end);
}

/** §5.2 step 3 and result: refine by hierarchy, then one place, or ask. */
function decide(mentions: readonly Place[][]): AreaResult {
  const candidates = new Map<string, Place>();
  for (const place of mentions.flat()) candidates.set(placeKey(place), place);
  const all = [...candidates.values()];

  const idsOf = (type: PlaceType) =>
    new Set(all.filter((place) => place.type === type).map((place) => place.id));
  const zones = idsOf('ZONE');
  const substations = idsOf('SUBSTATION');
  const circuits = idsOf('CIRCUIT');

  const consistent = all.filter((place) => {
    const { zoneId, substationId, circuitId } = place.ancestors;
    return (
      (zoneId === undefined || zones.size === 0 || zones.has(zoneId)) &&
      (substationId === undefined ||
        substations.size === 0 ||
        substations.has(substationId)) &&
      (circuitId === undefined || circuits.size === 0 || circuits.has(circuitId))
    );
  });
  const pool = consistent.length > 0 ? consistent : all;

  const mostSpecific = pool.filter(
    (place) => !pool.some((other) => isAncestor(place, other)),
  );

  if (mostSpecific.length === 1) {
    return { kind: 'place', place: mostSpecific[0] };
  }
  return {
    kind: 'ambiguous',
    options: mostSpecific.slice(0, MAX_CLARIFICATION_OPTIONS),
  };
}

/** Whether `place` is an ancestor of `other`. */
function isAncestor(place: Place, other: Place): boolean {
  const { zoneId, substationId, circuitId } = other.ancestors;
  switch (place.type) {
    case 'ZONE':
      return zoneId === place.id;
    case 'SUBSTATION':
      return substationId === place.id;
    case 'CIRCUIT':
      return circuitId === place.id;
    case 'NODE':
      return false;
  }
}

/** §5.3: in-scope node names of the area (null = the whole scope), sorted. */
export function nodesOfArea(place: Place | null, catalog: PlaceCatalog): string[] {
  const inArea = (node: CatalogNode): boolean => {
    if (place === null) return true;
    switch (place.type) {
      case 'ZONE':
        return node.zoneId === place.id;
      case 'SUBSTATION':
        return node.substationId === place.id;
      case 'CIRCUIT':
        return node.circuitId === place.id;
      case 'NODE':
        return node.name === place.id;
    }
  };
  return catalog.nodes
    .filter(inArea)
    .map((node) => node.name)
    .sort((a, b) => a.localeCompare(b));
}

export const WHOLE_SCOPE_LABEL = 'Toda tu red asignada';

/** `scope_label` (§7.2): "Zona North Ring 01", "Circuito CTO 1 (S/E NORTE 1)". */
export function placeLabel(place: Place | null): string {
  if (place === null) return WHOLE_SCOPE_LABEL;
  switch (place.type) {
    case 'ZONE':
      return `Zona ${place.name}`;
    case 'SUBSTATION':
      return `Subestación ${place.name}`;
    case 'CIRCUIT':
      return `Circuito ${place.name} (${place.substationName})`;
    case 'NODE':
      return `Nodo ${place.name}`;
  }
}

/**
 * How the place reads after "en": "la zona North Ring 01", "el circuito CTO 1 de la subestación
 * S/E NORTE 1". Normalized again, this phrase resolves to this one place (DC-11).
 */
export function placePhrase(place: Place | null): string {
  if (place === null) return 'toda tu red asignada';
  switch (place.type) {
    case 'ZONE':
      return `la zona ${place.name}`;
    case 'SUBSTATION':
      return `la subestación ${place.name}`;
    case 'CIRCUIT':
      return `el circuito ${place.name} de la subestación ${place.substationName}`;
    case 'NODE':
      return `el nodo ${place.name}`;
  }
}

const TYPE_NAMES: Record<PlaceType, string> = {
  ZONE: 'la zona',
  SUBSTATION: 'la subestación',
  CIRCUIT: 'el circuito',
  NODE: 'el nodo',
};

/** §5.2: same text for an unknown place and one outside the scope (F-86). */
export function notFoundText(type: PlaceType, value: string): string {
  return `No encontré ${TYPE_NAMES[type]} «${value}» en tu red asignada.`;
}
