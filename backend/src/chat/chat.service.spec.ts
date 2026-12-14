import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { Repository } from 'typeorm';
import { User } from '../auth/user.entity';
import type { InactiveDeviceDto } from '../device/dto/inactive-devices.dto';
import { InactiveDevicesService } from '../device/inactive-devices.service';
import { ActiveFaultsService } from '../faults/active-faults.service';
import type { ActiveFaultDto } from '../faults/dto/faults.dto';
import type { FuseFault } from '../faults/fault-grouping';
import type { SourceAlarmEpisode } from '../faults/source-alarms';
import type {
  TransformerHistoryIndicatorsResponseDto,
  TransformerIndicatorDto,
} from '../history/dto/transformer-indicators.dto';
import { HistoryService } from '../history/history.service';
import { Node } from '../nodes/node.entity';
import type { ScopeContext } from '../scope/scope.types';
import { notFoundText } from './chat-area';
import {
  AREA_HAS_RECORDS_SQL,
  CATALOG_SQL,
  DEVICES_BY_NODE_SQL,
  FUSE_SET_NODES_SQL,
} from './chat-devices.sql';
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
  /** hw_id of the SMAC of each transformer of the node (§13.1). */
  smacs?: string[];
}

const NORTE1: [number, string, string] = [1, 'S/E NORTE 1', 'SUB-N-001'];
const NORTE2: [number, string, string] = [2, 'S/E NORTE 2', 'SUB-N-002'];
const NORTH: [number, string] = [1, 'North Ring 01'];

/** Circuit X = CTO 1 of S/E NORTE 1: 3 nodes, 7 fuses, one without current_hw_id (CA-CHAT-13). */
const CIRCUIT_X: NodeFixture[] = [
  { name: '0000100001', circuit: [1, 'CTO 1'], substation: NORTE1, zone: NORTH, fuses: ['F1', 'F2', 'F3'], smacs: ['S1'] },
  { name: '0000100002', circuit: [1, 'CTO 1'], substation: NORTE1, zone: NORTH, fuses: ['F4', 'F5'], smacs: ['S2'] },
  { name: '0000100003', circuit: [1, 'CTO 1'], substation: NORTE1, zone: NORTH, fuses: ['F6', null] },
];
/** Circuit B = CTO 2 of S/E NORTE 1, and CTO 1 of S/E NORTE 2. */
const OTHERS: NodeFixture[] = [
  { name: '0000100011', circuit: [2, 'CTO 2'], substation: NORTE1, zone: NORTH, fuses: ['F7', 'F8'], smacs: ['S3'] },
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
    transformers?: TransformerHistoryIndicatorsResponseDto | Error;
    activeFaults?: ActiveFaultDto[];
    resolvedAlarms?: SourceAlarmEpisode[];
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
    if (sql === DEVICES_BY_NODE_SQL) {
      // As the SQL: only fuses and transformers with current_hw_id, of the kinds in $2.
      const kinds = parameters[1] as string[];
      const place = (node: NodeFixture) => ({
        node_name: node.name,
        circuit_name: node.circuit[1],
        substation_name: node.substation[1],
      });
      return nodes.flatMap((node) => [
        ...(kinds.includes('FALCON')
          ? node.fuses.flatMap((hwId, index) =>
              hwId === null
                ? []
                : [
                    {
                      kind: 'FALCON',
                      ...place(node),
                      source_id: `${node.name}-${'RST'[index % 3]}${index}`,
                      hw_id: hwId,
                    },
                  ],
            )
          : []),
        ...(kinds.includes('SMAC')
          ? (node.smacs ?? []).map((hwId) => ({
              kind: 'SMAC',
              ...place(node),
              source_id: `${node.name}-T1`,
              hw_id: hwId,
            }))
          : []),
      ]);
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
    transformerIndicators: jest.fn(async () => {
      const transformers = options.transformers ?? indicators([]);
      if (transformers instanceof Error) throw transformers;
      return transformers;
    }),
  };
  const activeFaultsService = {
    activeFaults: jest.fn().mockResolvedValue({ faults: options.activeFaults ?? [] }),
    resolvedSourceAlarms: jest.fn().mockResolvedValue(options.resolvedAlarms ?? []),
  };

  const service = new ChatService(
    nodesRepository as unknown as Repository<Node>,
    usersRepository as unknown as Repository<User>,
    inactiveDevicesService as unknown as InactiveDevicesService,
    historyService as unknown as HistoryService,
    activeFaultsService as unknown as ActiveFaultsService,
  );
  return { service, query, inactiveDevicesService, historyService, activeFaultsService };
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

const stats = (max: number | null) => ({ avg: max, max, min: max, count: max === null ? 0 : 1 });

/** A transformer of the history indicators (only what the chat reads). */
const trafo = (
  id: string,
  node: string,
  values: { load?: number; vuf?: number; cuf?: number; overload?: number; vu?: number; cu?: number | null },
): TransformerIndicatorDto =>
  ({
    id,
    node,
    circuit_id: 1,
    circuit_name: 'CTO 1',
    substation_id: 1,
    substation_name: 'S/E NORTE 1',
    has_data: true,
    reading_count: 10,
    load_percent: stats(values.load ?? 40),
    vuf_percent: stats(values.vuf ?? 1),
    cuf_percent: stats(values.cuf ?? 5),
    exceedances: {
      overload: values.overload ?? 0,
      voltage_unbalance: values.vu ?? 0,
      current_unbalance: values.cu === undefined ? 0 : values.cu,
    },
  }) as TransformerIndicatorDto;

function indicators(
  transformers: TransformerIndicatorDto[],
  options: { readings?: number; currentThreshold?: number | null } = {},
): TransformerHistoryIndicatorsResponseDto {
  return {
    thresholds: {
      overload_percent: 80,
      voltage_unbalance_percent: 3,
      current_unbalance_percent:
        options.currentThreshold === undefined ? 20 : options.currentThreshold,
    },
    summary: {
      reading_count: options.readings ?? transformers.length * 10,
      transformer_count: transformers.length,
      transformers_with_data: transformers.length,
    },
    series: [],
    transformers,
  } as unknown as TransformerHistoryIndicatorsResponseDto;
}

const activePhase = (node: string, startIso: string, type = 'PHASE_LOSS') =>
  ({
    alert_type: type,
    device: 'SMAC',
    node,
    circuit: { id: 1, name: 'CTO 1' },
    source_id: `${node}-T1`,
    channel: 'A',
    state: 'OPEN',
    started_at: startIso,
    ended_at: null,
  }) as unknown as ActiveFaultDto;

const resolvedAlarm = (
  node: string,
  startIso: string,
  endIso: string,
  alertType: SourceAlarmEpisode['alertType'] = 'PHASE_OUT_OF_RANGE',
): SourceAlarmEpisode => ({
  id: `${alertType}:${node}:${startIso}`,
  alertType,
  sourceId: `${node}-T1`,
  channel: alertType === 'NO_VOLTAGE' ? null : 'B',
  node,
  circuit: { id: 1, name: 'CTO 1' },
  fuse: null,
  state: 'RESOLVED',
  startedAt: new Date(startIso),
  endedAt: new Date(endIso),
});

describe('ChatService (SPEC-CHAT §6, §7)', () => {
  it('[CA-CHAT-13] counts the distinct assigned Falcons of the circuit', async () => {
    const { service } = setup();
    const answer = await ask(service, `¿Cuántos falcons hay en ${CIRCUIT_X_PHRASE}?`);
    expect(answer).toMatchObject({
      intent: 'CONTAR_DISPOSITIVOS',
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
    expect(list.intent).toBe('LISTAR_DISPOSITIVOS');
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
    expect(query.mock.calls.some(([sql]) => sql === DEVICES_BY_NODE_SQL)).toBe(false);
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
      path: '/chat/export/devices-by-node?device=falcon&circuit_id=1',
      filename: 'falcons-por-nodo-circuito-cto1-se-norte-1-20261214-0900.xlsx',
    });
  });

  it('[CA-CHAT-21] the Excel adds up to the same total and carries the report header', async () => {
    const { service } = setup();
    const file = await service.devicesByNodeXlsx(7, ADMIN, { type: 'CIRCUIT', id: 1 }, 'FALCON', NOW);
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
    const file = await service.devicesByNodeXlsx(7, CONSULTANT, { type: 'CIRCUIT', id: 2 }, 'FALCON', NOW);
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

describe('ChatService · SMAC and transformer alarms (SPEC-CHAT §13)', () => {
  it('[CA-CHAT-27] counts and lists the SMAC of the circuit; "dispositivos" gives each type apart', async () => {
    const { service } = setup();
    const smac = await ask(service, `¿Cuántos SMAC hay en ${CIRCUIT_X_PHRASE}?`);
    expect(smac.text).toBe(`Hay **2** SMAC instalados en ${CIRCUIT_X_PHRASE}.`);
    expect(smac.suggestions[0]).toBe(`Muéstrame el listado de SMAC en ${CIRCUIT_X_PHRASE}`);

    const all = await ask(service, `¿Cuántos dispositivos hay en ${CIRCUIT_X_PHRASE}?`);
    expect(all.text).toBe(`Hay **6** Falcons y **2** SMAC instalados en ${CIRCUIT_X_PHRASE}.`);

    const list = await ask(service, `Muéstrame el listado de SMAC en ${CIRCUIT_X_PHRASE}`);
    expect(list.table).toMatchObject({
      columns: ['SMAC', 'Transformador', 'Nodo', 'Circuito'],
      total: 2,
    });
    expect(list.table?.rows[0]).toEqual(['S1', '0000100001-T1', '0000100001', 'CTO 1 (S/E NORTE 1)']);

    const nodes = await ask(service, `¿Cuántos nodos con smac hay en ${CIRCUIT_X_PHRASE}?`);
    expect(nodes.text).toContain('**2** nodos con al menos un SMAC');
  });

  it('[CA-CHAT-28] inactive SMAC only, in the order of the monitoring list', async () => {
    const { service } = setup({
      inactive: [
        inactiveFalcon('F3', '0000100001'),
        inactiveFalcon('S2', '0000100002', 'SMAC'),
        inactiveFalcon('S1', '0000100001', 'SMAC'),
        inactiveFalcon('S9', '0000100001', 'SMAC', false),
      ],
    });
    const smac = await ask(service, `¿Qué SMAC están inactivos en ${CIRCUIT_X_PHRASE}?`);
    expect(smac.text).toBe(`Hay **2** SMAC inactivos en ${CIRCUIT_X_PHRASE}.`);
    expect(smac.table?.rows.map((row) => row[0])).toEqual(['S2', 'S1']);

    const all = await ask(service, `¿Qué dispositivos están inactivos en ${CIRCUIT_X_PHRASE}?`);
    expect(all.text).toBe(
      `Hay **3** dispositivos inactivos en ${CIRCUIT_X_PHRASE} (1 Falcon y 2 SMAC).`,
    );
    expect(all.table?.columns.slice(0, 2)).toEqual(['Tipo', 'Dispositivo']);
  });

  it('[CA-CHAT-29] overload: 1 of 2 transformers, highest load, with the period and the place', async () => {
    const { service, historyService } = setup({
      transformers: indicators([
        trafo('0000100001-T1', '0000100001', { load: 92.46, overload: 3 }),
        trafo('0000100002-T1', '0000100002', { load: 60 }),
      ]),
    });
    const answer = await ask(
      service,
      `¿Qué transformadores tuvieron sobrecarga hoy en ${CIRCUIT_X_PHRASE}?`,
    );
    expect(answer).toMatchObject({ intent: 'SOBRECARGA_PERIODO', status: 'OK' });
    expect(answer.text).toBe(
      `Hoy **1** de 2 transformadores tuvo sobrecarga (carga mayor que 80 %) en ${CIRCUIT_X_PHRASE}.`,
    );
    expect(answer.table?.rows).toEqual([
      ['0000100001-T1', '0000100001', 'CTO 1 (S/E NORTE 1)', '92,5 %', '3'],
    ]);
    expect(historyService.transformerIndicators).toHaveBeenCalledWith(
      ADMIN,
      {
        from: new Date('2026-12-14T05:00:00Z'),
        to: NOW,
        interval: 'day',
        selection: { zoneIds: [], substationIds: [], circuitIds: [1], nodes: [] },
      },
      NOW,
    );
  });

  it('[CA-CHAT-30] imbalance counts voltage or current; without a current threshold it is not named', async () => {
    const transformers = [
      trafo('0000100001-T1', '0000100001', { vuf: 4.2, vu: 2 }),
      trafo('0000100002-T1', '0000100002', { cuf: 35, cu: 5 }),
      trafo('0000100011-T1', '0000100011', {}),
    ];
    const answer = await ask(
      setup({ transformers: indicators(transformers) }).service,
      '¿Hubo desbalance ayer?',
    );
    expect(answer.intent).toBe('DESBALANCE_PERIODO');
    expect(answer.text).toBe(
      'Ayer **2** de 3 transformadores tuvieron desbalance (tensión mayor que 3 % o corriente mayor ' +
        'que 20 %) en toda tu red asignada.',
    );
    expect(answer.table?.rows[0]).toEqual([
      '0000100001-T1',
      '0000100001',
      'CTO 1 (S/E NORTE 1)',
      '4,2 %',
      '5 %',
      '2',
    ]);

    const noCurrent = await ask(
      setup({
        transformers: indicators(
          [trafo('0000100001-T1', '0000100001', { vu: 1, cu: null })],
          { currentThreshold: null },
        ),
      }).service,
      '¿Hubo desbalance ayer?',
    );
    expect(noCurrent.text).toBe(
      'Ayer **1** de 1 transformador tuvo desbalance (tensión mayor que 3 %) en toda tu red asignada.',
    );
  });

  it('[CA-CHAT-31] phase alarms overlapping the period; never resolved before it, never Falcon ones', async () => {
    const { service, activeFaultsService } = setup({
      transformers: indicators([trafo('0000100001-T1', '0000100001', {})]),
      activeFaults: [
        // Active, started before the period: it counts.
        activePhase('0000100001', '2026-12-01T10:00:00Z'),
        // Another circuit: out of the area.
        activePhase('0000100011', '2026-12-13T10:00:00Z'),
      ],
      resolvedAlarms: [
        // Resolved inside the period: it counts.
        resolvedAlarm('0000100002', '2026-12-09T10:00:00Z', '2026-12-09T11:30:00Z'),
        // Resolved before the period (the last 7 days start on 2026-12-07 09:00 Bogotá): it does not.
        resolvedAlarm('0000100002', '2026-12-05T10:00:00Z', '2026-12-05T11:00:00Z'),
        // A Falcon alarm: never.
        resolvedAlarm('0000100001', '2026-12-14T06:00:00Z', '2026-12-14T07:00:00Z', 'NO_VOLTAGE'),
      ],
    });
    const answer = await ask(
      service,
      `¿Qué alarmas de fase hubo en los últimos 7 días en ${CIRCUIT_X_PHRASE}?`,
    );
    expect(answer.intent).toBe('ALARMAS_FASE_PERIODO');
    expect(activeFaultsService.resolvedSourceAlarms).toHaveBeenCalledWith(
      ADMIN,
      new Date('2026-12-07T14:00:00Z'),
    );
    expect(answer.text).toBe(
      `En los últimos 7 días hubo **2** alarmas de fase en ${CIRCUIT_X_PHRASE}: 1 de pérdida de fase ` +
        'y 1 fuera de rango (1 activa).',
    );
    expect(answer.table?.rows).toEqual([
      ['09/12/2026 05:00', '0000100002-T1', '0000100002', 'CTO 1 (S/E NORTE 1)', 'Fase fuera de rango', 'B', '1 h 30 min'],
      ['01/12/2026 05:00', '0000100001-T1', '0000100001', 'CTO 1 (S/E NORTE 1)', 'Pérdida de fase', 'A', 'Activa'],
    ]);
  });

  it('[CA-CHAT-32] without any SMAC reading in the period the answer is NO_DATA', async () => {
    for (const question of [
      '¿Qué transformadores tuvieron sobrecarga hoy?',
      '¿Hubo desbalance hoy?',
      '¿Qué alarmas de fase hubo hoy?',
    ]) {
      const answer = await ask(
        setup({ transformers: indicators([trafo('0000100001-T1', '0000100001', {})], { readings: 0 }) })
          .service,
        question,
      );
      expect({ question, status: answer.status, text: answer.text }).toEqual({
        question,
        status: 'NO_DATA',
        text: 'No hay lecturas de SMAC registradas para toda tu red asignada hoy.',
      });
    }
    // An area without SMAC in the scope (404 of the transformer area) reads nothing either.
    const none = await ask(
      setup({ transformers: new Error('not found') }).service,
      '¿Hubo sobrecarga hoy?',
    );
    expect(none.status).toBe('NO_DATA');
  });

  it('[CA-CHAT-33] the SMAC Excel has the "SMAC por nodo" sheet with the same total', async () => {
    const { service } = setup();
    const file = await service.devicesByNodeXlsx(7, ADMIN, { type: 'CIRCUIT', id: 1 }, 'SMAC', NOW);
    const sheets = unzipSync(file.content);
    const perNode = strFromU8(sheets['xl/worksheets/sheet2.xml']);
    const counts = [...perNode.matchAll(/<c r="D\d+"><v>(\d+)<\/v><\/c>/g)].map((m) => Number(m[1]));
    expect(counts.reduce((a, b) => a + b, 0)).toBe(2);
    expect(strFromU8(sheets['xl/workbook.xml'])).toContain('name="SMAC por nodo"');
    expect(file.filename).toBe('smac-por-nodo-circuito-cto1-se-norte-1-20261214-0900.xlsx');

    const all = await service.devicesByNodeXlsx(7, ADMIN, { type: 'CIRCUIT', id: 1 }, 'ALL', NOW);
    const allSheets = unzipSync(all.content);
    expect(strFromU8(allSheets['xl/workbook.xml'])).toContain('name="Dispositivos por nodo"');
    const totals = (column: string) =>
      [...strFromU8(allSheets['xl/worksheets/sheet2.xml']).matchAll(
        new RegExp(`<c r="${column}\\d+"><v>(\\d+)</v></c>`, 'g'),
      )].reduce((sum, match) => sum + Number(match[1]), 0);
    expect([totals('D'), totals('E')]).toEqual([6, 2]);
  });
});

describe('[CA-CHAT-34] SMAC suggestions (SPEC-CHAT §13.4)', () => {
  it('fault, device and not-understood answers point to the SMAC questions', async () => {
    const { service } = setup({ faults: [fault(1, ['R'], '2026-12-14T12:00:00Z')] });
    expect((await ask(service, '¿Qué fallas hubo hoy?')).suggestions).toEqual([
      '¿Cuántas aperturas hubo hoy en mi red?',
      '¿Qué alarmas de fase hubo hoy en mi red?',
    ]);
    expect((await ask(service, '¿Cuántos falcons hay?')).suggestions).toContain(
      '¿Cuántos SMAC hay en mi red?',
    );
    expect((await ask(service, '¿Qué smac están inactivos?')).suggestions).toContain(
      '¿Qué transformadores tuvieron sobrecarga hoy en mi red?',
    );
    expect((await ask(service, 'hola, como esta el clima')).suggestions).toContain(
      '¿Cuántos SMAC hay en mi red?',
    );
    const noData = await ask(setup({ hasRecords: false }).service, '¿Cuántas aperturas hubo hoy?');
    expect(noData.suggestions).toContain('¿Qué alarmas de fase hubo hoy en mi red?');
  });

  it('never more than 4 chips', async () => {
    const { service } = setup({
      transformers: indicators([trafo('0000100001-T1', '0000100001', { overload: 1, load: 95 })]),
    });
    for (const message of [
      '¿Cuántos falcons hay?',
      '¿Cuántos dispositivos hay?',
      'listado de smac',
      '¿cuántos nodos con falcon hay?',
      'excel de falcons por nodo',
      '¿Qué falcons están inactivos?',
      '¿Hubo sobrecarga hoy?',
      '¿Hubo desbalance hoy?',
      '¿Qué alarmas de fase hubo hoy?',
      'ayuda',
    ]) {
      const answer = await ask(service, message);
      expect({ message, many: answer.suggestions.length > 4 }).toEqual({ message, many: false });
    }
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
      '¿Cuántos dispositivos hay?',
      '¿Qué fallas hubo hoy?',
      '¿Hubo sobrecarga hoy?',
      '¿Qué alarmas de fase hubo esta semana?',
    ]) {
      await ask(service, message);
    }
    await service.devicesByNodeXlsx(7, ADMIN, null, 'ALL', NOW);
    expect(query.mock.calls.length).toBeGreaterThan(0);
    for (const [sql] of query.mock.calls) expect(sql.trim()).toMatch(/^(SELECT|WITH)\b/);
  });
});
