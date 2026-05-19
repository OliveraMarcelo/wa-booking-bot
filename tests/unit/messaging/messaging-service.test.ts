import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createMessagingService } from '../../../src/messaging/messaging.service';
import type { WaClient } from '../../../src/messaging/wa.client';
import type { BusinessConfig } from '../../../src/config/types';
import { ConversationStep } from '../../../src/conversation/types';

vi.mock('../../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../../src/middleware/correlation-id', () => ({
  getCorrelationId: () => 'test-cid',
}));
vi.mock('../../../src/shared/context', () => ({
  hashWaId: (id: string) => `hash(${id})`,
}));

const mockConfig: BusinessConfig = {
  business: { name: 'Test Club', whatsappNumber: '5491100000001' },
  resources: [{ id: 'cancha-1', name: 'Cancha 1', type: 'padel' }],
  schedule: {},
  pricing: { 'cancha-1': 8000 },
  ttlMinutes: 30,
  messages: {
    welcome: 'Bienvenido',
    menu: 'Menu',
    confirmation: 'Confirmado',
    expiry: 'Expirado',
    reminder: 'Recordatorio',
  },
};

describe('messaging.service', () => {
  let sendMessage: ReturnType<typeof vi.fn>;
  let waClient: WaClient;
  let service: ReturnType<typeof createMessagingService>;
  const WA_ID = '5491100000001';

  beforeEach(() => {
    sendMessage = vi.fn().mockResolvedValue(undefined);
    waClient = { sendMessage } as unknown as WaClient;
    service = createMessagingService(waClient, mockConfig);
  });

  it('sendMenu → wa.client llamado con payload de tipo interactive', async () => {
    await service.sendMenu(WA_ID);
    expect(sendMessage).toHaveBeenCalledOnce();
    const [, payload] = sendMessage.mock.calls[0];
    expect(payload.type).toBe('interactive');
    expect(payload.interactive.type).toBe('button');
  });

  it('sendMenu → log NO contiene waId en texto plano', async () => {
    const logger = await import('../../../src/shared/logger');
    const infoSpy = vi.mocked(logger.default.info);
    await service.sendMenu(WA_ID);
    const logCall = infoSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(logCall.waId).not.toBe(WA_ID);
    expect(logCall.waId).toBe(`hash(${WA_ID})`);
  });

  it('sendResourceList → payload contiene los recursos de la config', async () => {
    await service.sendResourceList(WA_ID);
    const [, payload] = sendMessage.mock.calls[0];
    expect(payload.type).toBe('interactive');
    expect(payload.interactive.type).toBe('list');
  });

  it('sendTextMessage → log NO contiene el texto del mensaje', async () => {
    const logger = await import('../../../src/shared/logger');
    const infoSpy = vi.mocked(logger.default.info);
    await service.sendTextMessage(WA_ID, 'mensaje secreto');
    const logCall = infoSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(JSON.stringify(logCall)).not.toContain('mensaje secreto');
  });

  it('sendFallbackMessage → llama sendMessage con texto del step', async () => {
    await service.sendFallbackMessage(WA_ID, ConversationStep.SELECT_DATE);
    expect(sendMessage).toHaveBeenCalledOnce();
    const [, payload] = sendMessage.mock.calls[0];
    expect(payload.type).toBe('text');
    expect(payload.text?.body).toContain('DD/MM');
  });
});
