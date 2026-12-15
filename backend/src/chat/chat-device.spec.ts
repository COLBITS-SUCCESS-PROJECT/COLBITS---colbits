import { kindsOf, resolveDevice } from './chat-device';
import { normalize } from './chat-text';

const deviceOf = (phrase: string) => resolveDevice(normalize(phrase));

describe('resolveDevice (SPEC-CHAT §13.1)', () => {
  it.each([
    ['¿Cuántos SMAC hay?', 'SMAC'],
    ['¿cuántos transformadores hay en el circuito 1?', 'SMAC'],
    ['trafos inactivos', 'SMAC'],
    ['¿cuántos falcons hay?', 'FALCON'],
    ['¿cuántos dispositivos hay?', 'ALL'],
    ['falcons y smac del circuito 2', 'ALL'],
    ['equipos inactivos', 'ALL'],
    ['inactivos', 'ALL'],
  ])('[CA-CHAT-25] "%s" → %s', (phrase, device) => {
    expect(deviceOf(phrase)).toBe(device);
  });

  it('roots match at the start of a word only', () => {
    expect(deviceOf('el trafico del circuito')).toBe('ALL');
    expect(deviceOf('transformadores del nodo')).toBe('SMAC');
  });

  it('ALL reads both kinds, in a stable order', () => {
    expect(kindsOf('ALL')).toEqual(['FALCON', 'SMAC']);
    expect(kindsOf('SMAC')).toEqual(['SMAC']);
  });
});
