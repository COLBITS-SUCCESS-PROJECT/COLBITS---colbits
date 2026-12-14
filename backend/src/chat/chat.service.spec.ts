import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { Repository } from 'typeorm';
import { User } from '../auth/user.entity';
import type { InactiveDeviceDto } from '../device/dto/inactive-devices.dto';
import { InactiveDevicesService } from '../device/inactive-devices.service';
import type { FuseFault } from '../faults/fault-grouping';
import { HistoryService } from '../history/history.service';
import { Node } from '../nodes/node.entity';
import type { ScopeContext } from '../scope/scope.types';
import { notFoundText } from './chat-area';
import {
  AREA_HAS_RECORDS_SQL,
  CATALOG_SQL,
  FALCONS_BY_NODE_SQL,
  FUSE_SET_NODES_SQL,
} from './chat-falcons.sql';
import { ChatService } from './chat.service';

// 2026-12-14 09:00 Bogotá.
const NOW = new Date('2026-12-14T14:00:00Z');

interface NodeFixture {
  name: string;
  circuit: [number, string];
  substation: [number, string, string];
  zone: [number, string];
  /** hw_id per fuse; null = fuse without an assigned Falcon. */
  fuses: (string | null)[];
}

const NORTE1: [number, string, string] = [1, 'S/E NORTE 1', 'SUB-N-001'];
const NORTE2: [number, string, string] = [2, 'S/E NORTE 2', 'SUB-N-002'];
const NORTH: [number, string] = [1, 'North Ring 01'];

/** Circuit X = CTO 1 of S/E NORTE 1: 3 nodes, 7 fuses, one without current_hw_id (CA-CHAT-13). */
const CIRCUIT_X: NodeFixture[] = [
  { name: '0000100001', circuit: [1, 'CTO 1'], substation: NORTE1, zone: NORTH, fuses: ['F1', 'F2', 'F3'] },
  { name: '0000100002', circuit: [1, 'CTO 1'], substation: NORTE1, zone: NORTH, fuses: ['F4', 'F5'] },
  { name: '0000100003', circuit: [1, 'CTO 1'], substation: NORTE1, zone: NORTH, fuses: ['F6', null] },
];
/** Circuit B = CTO 2 of S/E NORTE 1, and CTO 1 of S/E NORTE 2. */
const OTHERS: NodeFixture[] = [
  { name: '0000100011', circuit: [2, 'CTO 2'], substation: NORTE1, zone: NORTH, fuses: ['F7', 'F8'] },
  { name: '0000100021', circuit: [3, 'CTO 1'], substation: NORTE2, zone: NORTH, fuses: ['F9'] },
];
const NETWORK = [...CIRCUIT_X, ...OTHERS];

const CIRCUIT_X_PHRASE = 'el circuito CTO 1 de la subestación S/E NORTE 1';

function setup(
  options: {
    network?: NodeFixture[];
    scopedNodes?: string[];
    inactive?: InactiveDeviceDto[];
    faults?: FuseFault[];
    hasRecords?: boolean;
  } = {},
) {
  const network = options.network ?? NETWORK;
  const byName = new Map(network.map((node) => [node.name, node]));
  const scopedNodes = options.scopedNodes ?? network.map((node) => node.name);

  const builder = {
    select: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    setParameter: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(scopedNodes.map((name) => ({ name }))),
  };
  const query = jest.fn(async (sql: string, parameters: unknown[]) => {
    const nodes = (parameters[0] as string[]).map((name) => byName.get(name)!);
    if (sql === CATALOG_SQL) {
      return nodes.map((node) => ({
        node_name: node.name,
        circuit_id: node.circuit[0],
        circuit_name: node.circuit[1],
        substation_id: node.substation[0],
        substation_name: node.substation[1],
        substation_code: node.substation[2],
        zone_id: node.zone[0],
        zone_name: node.zone[1],
      }));
    }
    if (sql === FALCONS_BY_NODE_SQL) {
      // As the SQL: only fuses with current_hw_id.
      return nodes.flatMap((node) =>
        node.fuses.flatMap((hwId, index) =>
          hwId === null
            ? []
            : [
                {
                  node_name: node.name,
                  circuit_name: node.circuit[1],
                  substation_name: node.substation[1],
                  fuse_custom_id: `${node.name}-${'RST'[index % 3]}${index}`,
                  hw_id: hwId,
                },
              ],
        ),
      );
    }
    if (sql === AREA_HAS_RECORDS_SQL) return [{ has_records: options.hasRecords ?? true }];
    if (sql === FUSE_SET_NODES_SQL) {
      return nodes.map((node, index) => ({ fuses_set_id: index + 1, node_id: node.name }));
    }
    throw new Error(`unexpected SQL ${sql}`);
  });
  const nodesRepository = { createQueryBuilder: jest.fn().mockReturnValue(builder), query };
  const usersRepository = {
    findOne: jest.fn().mockResolvedValue({ id: 7, username: 'mcastellanos', full_name: 'Mónica Prueba' }),
  };
  const inactiveDevicesService = {
    inactiveDevices: jest.fn().mockResolvedValue({
      devices: options.inactive ?? [],
      count: options.inactive?.length ?? 0,
    }),
  };
  const historyService = {
    resolveArea: jest.fn(async (_scope: ScopeContext, selection: { circuitIds: number[] }) => ({
      nodes: scopedNodes.filter(
        (name) =>
          selection.circuitIds.length === 0 ||
          selection.circuitIds.includes(byName.get(name)!.circuit[0]),
      ),
      fuses: null,
    })),
    fuseFaultsStartedIn: jest.fn().mockResolvedValue(options.faults ?? []),
  };

  const service = new ChatService(
    nodesRepository as unknown as Repository<Node>,
    usersRepository as unknown as Repository<User>,
    inactiveDevicesService as unknown as InactiveDevicesService,
    historyService as unknown as HistoryService,
  );
  return { service, query, inactiveDevicesService, historyService };
}

const ADMIN: ScopeContext = { kind: 'unrestricted' };
const CONSULTANT: ScopeContext = { kind: 'restricted', userId: 7 };
const CIRCUIT_X_NODES = CIRCUIT_X.map((node) => node.name);

const ask = (service: ChatService, message: string, scope: ScopeContext = ADMIN) =>
  service.answer(7, scope, message, NOW);

const inactiveFalcon = (hwId: string, node: string, kind: 'FALCON' | 'SMAC' = 'FALCON', inactiveNow = true) =>
  ({
    hw_id: hwId,
    source_id: `${node}-R`,
    kind,
    node,
    zone: { id: 1, name: 'North Ring 01' },
    substation: { id: 1, code: 'SUB-N-001', name: 'S/E NORTE 1' },
    circuit: { id: 1, name: 'CTO 1' },
    threshold_hours: 9,
    last_record_at: '2026-12-14T04:00:00.000Z',
    inactive_now: inactiveNow,
    energy_percent: 80,
    low_energy: false,
    periods: [],
  }) as InactiveDeviceDto;

const fault = (fusesSetId: number, phases: string[], startIso: string): FuseFault => ({
  fusesSetId,
  openings: phases.map((phase, index) => ({
    fuseId: `F${fusesSetId}${phase}`,
    phase,
    openedAt: new Date(new Date(startIso).getTime() + index * 120_000),
    closedAt: null,
  })),
  startedAt: new Date(startIso),
  endedAt: null,
  state: 'OPEN',
});

describe('ChatService (SPEC-CHAT §6, §7)', () => {
  it('[CA-CHAT-13] counts the distinct assigned Falcons of the circuit', async () => {
    const { service } = setup();
    const answer = await ask(service, `¿Cuántos falcons hay en ${CIRCUIT_X_PHRASE}?`);
    expect(answer).toMatchObject({
      intent: 'CONTAR_FALCONS',
      status: 'OK',
      scope_label: 'Circuito CTO 1 (S/E NORTE 1)',
      range: null,
      generated_at: '2026-12-14T09:00:00-05:00',
    });
    expect(answer.text).toContain('**6** Falcons instalados');
    expect(answer.suggestions[0]).toBe(`Muéstrame el listado de Falcons en ${CIRCUIT_X_PHRASE}`);
  });

  it('[CA-CHAT-14] nodes with Falcon and the list agree with the count', async () => {
    const { service } = setup();
    const nodes = await ask(service, `¿cuántos nodos con falcon hay en ${CIRCUIT_X_PHRASE}?`);
    expect(nodes.text).toContain('**3** nodos con al menos un Falcon');
    expect(nodes.text).toContain('(de 3 nodos en total)');

    const list = await ask(service, `Muéstrame el listado de Falcons en ${CIRCUIT_X_PHRASE}`);
    expect(list.intent).toBe('LISTAR_FALCONS');
    expect(list.table?.rows.map((row) => row[0])).toEqual(['F1', 'F2', 'F3', 'F4', 'F5', 'F6']);
    expect(list.table).toMatchObject({ total: 6, truncated: false });
    expect(list.node_names).toEqual(CIRCUIT_X_NODES);
    expect(list.download).toBeNull();
  });

  it('[CA-CHAT-15] a circuit outside the scope answers as an unknown one', async () => {
    const { service, query } = setup({ scopedNodes: CIRCUIT_X_NODES });
    const answer = await ask(service, '¿cuántos falcons hay en el circuito 2?', CONSULTANT);
    expect(answer.status).toBe('NEEDS_CLARIFICATION');
    expect(answer.text).toBe(notFoundText('CIRCUIT', '2'));
    expect(query.mock.calls.some(([sql]) => sql === FALCONS_BY_NODE_SQL)).toBe(false);
  });

  it('[CA-CHAT-16] without a place, only the scope is counted', async () => {
    const { service } = setup({ scopedNodes: CIRCUIT_X_NODES });
    const answer = await ask(service, '¿cuántos falcons hay?', CONSULTANT);
    expect(answer.scope_label).toBe('Toda tu red asignada');
    expect(answer.text).toContain('**6**');
  });

  it('[CA-CHAT-17] inactive Falcons of the circuit, in the order of the monitoring list', async () => {
    const { service, inactiveDevicesService } = setup({
      inactive: [
        inactiveFalcon('F3', '0000100001'),
        inactiveFalcon('S1', '0000100001', 'SMAC'),
        inactiveFalcon('F7', '0000100011'),
        inactiveFalcon('F1', '0000100001', 'FALCON', false),
        inactiveFalcon('F5', '0000100002'),
      ],
    });
    const answer = await ask(service, `¿qué falcons están inactivos en ${CIRCUIT_X_PHRASE}?`);
    expect(inactiveDevicesService.inactiveDevices).toHaveBeenCalledWith(ADMIN, 24, NOW);
    expect(answer.text).toContain('**2** Falcons inactivos');
    expect(answer.table?.rows).toEqual([
      ['F3', '0000100001', 'CTO 1 (S/E NORTE 1)', '13/12/2026 23:00', '10 h 00 min'],
      ['F5', '0000100002', 'CTO 1 (S/E NORTE 1)', '13/12/2026 23:00', '10 h 00 min'],
    ]);
  });

  it('[CA-CHAT-18] openings are counted per fuse and grouped as the history view', async () => {
    const faults = [
      fault(1, ['R', 'S'], '2026-12-14T12:00:00Z'),
      fault(2, ['T'], '2026-12-14T13:00:00Z'),
    ];
    const { service, historyService } = setup({ faults });
    const answer = await ask(service, '¿Cuántas aperturas hubo hoy?');
    expect(answer.intent).toBe('APERTURAS_PERIODO');
    expect(answer.text).toBe(
      'Hoy hubo **3** aperturas de fusible en toda tu red asignada (agrupadas en 2 fallas).',
    );
    expect(answer.range).toEqual({
      from: '2026-12-14T00:00:00-05:00',
      to: '2026-12-14T09:00:00-05:00',
      label: 'Hoy',
    });
    expect(historyService.fuseFaultsStartedIn).toHaveBeenCalledWith(
      expect.objectContaining({ fuses: null }),
      { from: new Date('2026-12-14T05:00:00Z'), to: NOW, asOf: NOW },
    );

    const list = await ask(service, '¿Qué fallas hubo hoy?');
    expect(list.text).toBe(
      'Hoy hubo **2** fallas en toda tu red asignada: 1 monofásica, 1 bifásica.',
    );
    expect(list.table?.rows[0]).toEqual([
      '14/12/2026 08:00',
      '0000100002',
      'CTO 1 (S/E NORTE 1)',
      'Monofásica',
      'Activa',
    ]);
  });

  it('[CA-CHAT-19] a period without any record is NO_DATA, never zero faults', async () => {
    const { service } = setup({ hasRecords: false });
    const answer = await ask(service, '¿Qué fallas hubo hoy?');
    expect(answer.status).toBe('NO_DATA');
    expect(answer.text).toBe('No hay datos registrados para toda tu red asignada hoy.');
    expect(answer.text).not.toMatch(/\d/);

    const withData = await ask(setup({ hasRecords: true }).service, '¿Qué fallas hubo ayer?');
    expect(withData).toMatchObject({ status: 'OK', text: 'Ayer no hubo fallas en toda tu red asignada.' });
  });

  it('[CA-CHAT-20] a list longer than 50 rows is cut and offers the Excel', async () => {
    const big: NodeFixture[] = [
      {
        name: '0000100001',
        circuit: [1, 'CTO 1'],
        substation: NORTE1,
        zone: NORTH,
        fuses: Array.from({ length: 80 }, (_, index) => `H${String(index).padStart(3, '0')}`),
      },
    ];
    const { service } = setup({ network: big });
    const answer = await ask(service, `Muéstrame el listado de Falcons en ${CIRCUIT_X_PHRASE}`);
    expect(answer.table).toMatchObject({ total: 80, truncated: true });
    expect(answer.table?.rows).toHaveLength(50);
    expect(answer.text).toContain('Se muestran 50 de 80.');
    expect(answer.download).toEqual({
      path: '/chat/export/falcons-by-node?circuit_id=1',
      filename: 'falcons-por-nodo-circuito-cto1-se-norte-1-20261214-0900.xlsx',
    });
  });

  it('[CA-CHAT-21] the Excel adds up to the same total and carries the report header', async () => {
    const { service } = setup();
    const file = await service.falconsByNodeXlsx(7, ADMIN, { type: 'CIRCUIT', id: 1 }, NOW);
    const sheets = unzipSync(file.content);
    const header = strFromU8(sheets['xl/worksheets/sheet1.xml']);
    const perNode = strFromU8(sheets['xl/worksheets/sheet2.xml']);
    const counts = [...perNode.matchAll(/<c r="D\d+"><v>(\d+)<\/v><\/c>/g)].map((m) => Number(m[1]));

    expect(counts.reduce((a, b) => a + b, 0)).toBe(6);
    expect(header).toContain('Mónica Prueba');
    expect(header).toContain('14/12/2026 09:00');
    expect(header).toContain('Circuito CTO 1 (S/E NORTE 1)');
    expect(strFromU8(sheets['xl/workbook.xml'])).toContain('name="Falcons por nodo"');
  });

  it('[CA-CHAT-22] an out-of-scope circuit gives a valid Excel with zero rows', async () => {
    const { service } = setup({ scopedNodes: CIRCUIT_X_NODES });
    const file = await service.falconsByNodeXlsx(7, CONSULTANT, { type: 'CIRCUIT', id: 2 }, NOW);
    const perNode = strFromU8(unzipSync(file.content)['xl/worksheets/sheet2.xml']);
    expect(perNode.match(/<row /g)).toHaveLength(1);
    expect(file.filename).toBe('falcons-por-nodo-circuito-2-20261214-0900.xlsx');
  });

  it('[CA-CHAT-05] a write request reaches no data service', async () => {
    const { service, query, inactiveDevicesService, historyService } = setup();
    const answer = await ask(service, 'borra los falcons del circuito 7');
    expect(answer).toMatchObject({ intent: 'SOLICITUD_ESCRITURA', status: 'REFUSED', scope_label: null });
    expect(query).not.toHaveBeenCalled();
    expect(inactiveDevicesService.inactiveDevices).not.toHaveBeenCalled();
    expect(historyService.fuseFaultsStartedIn).not.toHaveBeenCalled();
  });

  it('[CA-CHAT-06] a question not understood offers the 4 starters', async () => {
    const answer = await ask(setup().service, 'hola, como esta el clima');
    expect(answer).toMatchObject({ intent: 'NO_ENTENDIDO', status: 'NOT_UNDERSTOOD' });
    expect(answer.suggestions).toHaveLength(4);
  });

  it('[CA-CHAT-10] two places ask which one, with a question per option', async () => {
    const answer = await ask(setup().service, '¿cuántos falcons hay en el circuito 1?');
    expect(answer.status).toBe('NEEDS_CLARIFICATION');
    expect(answer.suggestions).toEqual([
      `¿Cuántos Falcons hay en ${CIRCUIT_X_PHRASE}?`,
      '¿Cuántos Falcons hay en el circuito CTO 1 de la subestación S/E NORTE 2?',
    ]);
  });

  it('[CA-CHAT-12] a period beyond the limit queries nothing and explains it', async () => {
    const { service, historyService } = setup();
    const answer = await ask(service, '¿qué fallas hubo en los últimos 200 días?');
    expect(answer.status).toBe('NEEDS_CLARIFICATION');
    expect(answer.text).toContain('hasta 90 días');
    expect(historyService.fuseFaultsStartedIn).not.toHaveBeenCalled();
  });

  it('DC-05: the catalog of a user is cached for 60 s', async () => {
    const { service, query } = setup();
    await service.answer(7, ADMIN, '¿cuántos falcons hay?', NOW);
    await service.answer(7, ADMIN, '¿cuántos falcons hay?', new Date(NOW.getTime() + 30_000));
    await service.answer(7, ADMIN, '¿cuántos falcons hay?', new Date(NOW.getTime() + 61_000));
    expect(query.mock.calls.filter(([sql]) => sql === CATALOG_SQL)).toHaveLength(2);
  });
});

describe('[CA-CHAT-24] the chat module is read-only (F-87)', () => {
  const sources = readdirSync(__dirname, { recursive: true })
    .map(String)
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
    .map((file) => ({ file, text: readFileSync(join(__dirname, file), 'utf8') }));

  it('has no INSERT, UPDATE or DELETE and no repository write call', () => {
    // SQL keywords are uppercase in this codebase; lowercase "insert" is a refusal root (chat-intents.ts).
    for (const { file, text } of sources) {
      expect({ file, write: /\b(INSERT|UPDATE|DELETE|TRUNCATE|DROP|ALTER)\b/.test(text) }).toEqual({
        file,
        write: false,
      });
      expect({ file, call: /\.(save|insert|update|delete|remove|softDelete)\(/.test(text) }).toEqual({
        file,
        call: false,
      });
    }
  });

  it('only sends SELECT statements to the database', async () => {
    const { service, query } = setup({ faults: [fault(1, ['R'], '2026-12-14T12:00:00Z')] });
    for (const message of [
      '¿Cuántos falcons hay?',
      'Muéstrame el listado de Falcons',
      '¿Qué fallas hubo hoy?',
    ]) {
      await ask(service, message);
    }
    await service.falconsByNodeXlsx(7, ADMIN, null, NOW);
    expect(query.mock.calls.length).toBeGreaterThan(0);
    for (const [sql] of query.mock.calls) expect(sql.trim()).toMatch(/^(SELECT|WITH)\b/);
  });
});
