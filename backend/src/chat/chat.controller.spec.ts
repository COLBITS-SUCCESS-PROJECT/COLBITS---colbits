import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AuthGuard } from '../auth/auth.guard';
import { ChatController, exportDeviceOf, exportFilterOf, messageOf } from './chat.controller';

describe('ChatController (SPEC-CHAT §7.1)', () => {
  it('[CA-CHAT-23] every route requires the bearer token (401 without it)', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, ChatController)).toEqual([AuthGuard]);
  });

  it('[CA-CHAT-23] an empty message or one longer than 300 characters is a 400', () => {
    expect(() => messageOf({ message: '   ' })).toThrow(BadRequestException);
    expect(() => messageOf({ message: 'x'.repeat(301) })).toThrow(BadRequestException);
    expect(() => messageOf({})).toThrow(BadRequestException);
    expect(() => messageOf(undefined)).toThrow(BadRequestException);
    expect(messageOf({ message: `  ${'x'.repeat(300)}  ` })).toHaveLength(300);
  });

  it('asks the service with the user scope', async () => {
    const chatService = { answer: jest.fn().mockResolvedValue({ intent: 'AYUDA' }) };
    const scopeService = { resolve: jest.fn().mockResolvedValue({ kind: 'unrestricted' }) };
    const controller = new ChatController(chatService as never, scopeService as never);

    await controller.ask({ user: { sub: 7 } } as never, { message: ' ayuda ' });

    expect(scopeService.resolve).toHaveBeenCalledWith(7);
    expect(chatService.answer).toHaveBeenCalledWith(7, { kind: 'unrestricted' }, 'ayuda');
  });
});

describe('exportFilterOf (SPEC-CHAT §6.5)', () => {
  it('reads at most one area parameter', () => {
    expect(exportFilterOf({})).toBeNull();
    expect(exportFilterOf({ circuit_id: '3' })).toEqual({ type: 'CIRCUIT', id: 3 });
    expect(exportFilterOf({ node: '0000100001' })).toEqual({ type: 'NODE', id: '0000100001' });
    expect(() => exportFilterOf({ circuit_id: '3', zone_id: '1' })).toThrow(BadRequestException);
    expect(() => exportFilterOf({ circuit_id: 'abc' })).toThrow(BadRequestException);
    expect(() => exportFilterOf({ zone_id: '0' })).toThrow(BadRequestException);
  });
});

describe('exportDeviceOf (SPEC-CHAT §13.1)', () => {
  it('reads falcon, smac or all, all by default', () => {
    expect(exportDeviceOf({})).toBe('ALL');
    expect(exportDeviceOf({ device: 'falcon' })).toBe('FALCON');
    expect(exportDeviceOf({ device: 'smac' })).toBe('SMAC');
    expect(exportDeviceOf({ device: 'all' })).toBe('ALL');
    expect(() => exportDeviceOf({ device: 'toString' })).toThrow(BadRequestException);
    expect(() => exportDeviceOf({ device: ['smac', 'falcon'] })).toThrow(BadRequestException);
  });
});
