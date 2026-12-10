import { BadRequestException } from '@nestjs/common';
import { SINGLE_FILTER_MESSAGE, reportSelection } from './report-selection';

const EMPTY = { zoneIds: [], substationIds: [], circuitIds: [], nodes: [] };

describe('reportSelection (SCRUM-327 · F-78)', () => {
  it('selects the whole scope without a filter', () => {
    expect(reportSelection({})).toEqual({ filter: null, selection: EMPTY });
  });

  it.each([
    [{ zoneId: 2 }, { type: 'zone', id: '2' }, { zoneIds: [2] }],
    [{ substationId: 3 }, { type: 'substation', id: '3' }, { substationIds: [3] }],
    [{ circuitId: 4 }, { type: 'circuit', id: '4' }, { circuitIds: [4] }],
    [{ nodeId: '0000100001' }, { type: 'node', id: '0000100001' }, { nodes: ['0000100001'] }],
  ])('maps %p to one history selection element', (query, filter, selection) => {
    expect(reportSelection(query)).toEqual({
      filter,
      selection: { ...EMPTY, ...selection },
    });
  });

  it.each([
    [{ zoneId: 1, substationId: 1 }],
    [{ circuitId: 1, nodeId: '0000100001' }],
    [{ zoneId: 1, substationId: 1, circuitId: 1, nodeId: '0000100001' }],
  ])('rejects more than one filter (%p) with 400', (query) => {
    expect(() => reportSelection(query)).toThrow(BadRequestException);
    expect(() => reportSelection(query)).toThrow(SINGLE_FILTER_MESSAGE);
  });
});
