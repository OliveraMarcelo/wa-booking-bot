import { describe, it, expect, vi, beforeEach } from 'vitest';
import { next } from '../../../src/conversation/state-machine';
import { ConversationStep } from '../../../src/conversation/types';
import type { UserInput } from '../../../src/conversation/types';

vi.mock('../../../src/shared/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));
vi.mock('../../../src/middleware/correlation-id', () => ({
  getCorrelationId: () => 'test-cid',
  correlationIdMiddleware: (_r: unknown, _s: unknown, n: () => void) => n(),
  asyncLocalStorage: { run: (_: unknown, fn: () => void) => fn(), getStore: () => undefined },
}));
vi.mock('../../../src/shared/context', () => ({
  hashWaId: (id: string) => `hash(${id})`,
  getCorrelationId: () => 'test-cid',
}));
vi.mock('../../../src/booking/booking.service', () => ({
  getAvailability: vi.fn(),
  createBooking: vi.fn(),
  getActiveBookingsForUser: vi.fn(),
}));
vi.mock('../../../src/payment/payment.service', () => ({
  generatePaymentLink: vi.fn(),
}));

const text = (t: string): UserInput => ({ type: 'text', text: t });
const reply = (id: string): UserInput => ({ type: 'interactive_reply', interactiveReplyId: id });

describe('state-machine: next()', () => {
  it('primer mensaje en WELCOME → MAIN_MENU, no fallback', () => {
    const r = next(ConversationStep.WELCOME, text('hola'));
    expect(r.nextStep).toBe(ConversationStep.MAIN_MENU);
    expect(r.isFallback).toBe(false);
  });

  it('SELECT_DATE con fecha válida (DD/MM) → SELECT_TIME', () => {
    const r = next(ConversationStep.SELECT_DATE, text('15/06'));
    expect(r.nextStep).toBe(ConversationStep.SELECT_TIME);
    expect(r.isFallback).toBe(false);
  });

  it('SELECT_DATE con texto libre → mismo step, isFallback=true', () => {
    const r = next(ConversationStep.SELECT_DATE, text('hola'));
    expect(r.nextStep).toBe(ConversationStep.SELECT_DATE);
    expect(r.isFallback).toBe(true);
  });

  it('texto "cancelar" en SELECT_DATE → WELCOME', () => {
    const r = next(ConversationStep.SELECT_DATE, text('cancelar'));
    expect(r.nextStep).toBe(ConversationStep.WELCOME);
    expect(r.isFallback).toBe(false);
  });

  it('texto "CANCELAR" (mayúsculas) en AWAITING_PAYMENT → WELCOME', () => {
    const r = next(ConversationStep.AWAITING_PAYMENT, text('CANCELAR'));
    expect(r.nextStep).toBe(ConversationStep.WELCOME);
    expect(r.isFallback).toBe(false);
  });

  it('texto "reiniciar" en BOOKING_CONFIRMED → WELCOME', () => {
    const r = next(ConversationStep.BOOKING_CONFIRMED, text('reiniciar'));
    expect(r.nextStep).toBe(ConversationStep.WELCOME);
    expect(r.isFallback).toBe(false);
  });

  it('reply "book" en MAIN_MENU → SELECT_RESOURCE', () => {
    const r = next(ConversationStep.MAIN_MENU, reply('book'));
    expect(r.nextStep).toBe(ConversationStep.SELECT_RESOURCE);
    expect(r.isFallback).toBe(false);
  });

  it('reply "my_bookings" en MAIN_MENU → MY_BOOKINGS, no fallback', () => {
    const r = next(ConversationStep.MAIN_MENU, reply('my_bookings'));
    expect(r.nextStep).toBe(ConversationStep.MY_BOOKINGS);
    expect(r.isFallback).toBe(false);
  });

  it('texto aleatorio en MAIN_MENU → mismo step, isFallback=true', () => {
    const r = next(ConversationStep.MAIN_MENU, text('qué tal'));
    expect(r.nextStep).toBe(ConversationStep.MAIN_MENU);
    expect(r.isFallback).toBe(true);
  });

  it('cubre todas las transiciones del enum sin lanzar error', () => {
    const steps = Object.values(ConversationStep);
    for (const step of steps) {
      expect(() => next(step as ConversationStep, text('algo'))).not.toThrow();
    }
  });
});

describe('state-machine: transition() — integración con mocks', () => {
  it('estado cargado desde DB con updatedAt de 2h → respeta el step almacenado', async () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);

    const fakeSaveState = vi.fn();
    const fakeLoadState = vi.fn().mockResolvedValue({
      waId: '5491100000001',
      step: ConversationStep.SELECT_DATE,
      context: {},
      updatedAt: twoHoursAgo,
    });

    vi.doMock('../../../src/conversation/state.repository', () => ({
      loadState: fakeLoadState,
      saveState: fakeSaveState,
    }));

    vi.resetModules();
    const { transition } = await import('../../../src/conversation/state-machine');

    const mockServices = {
      messagingService: {
        sendMenu: vi.fn(),
        sendResourceList: vi.fn(),
        sendTimeSlotList: vi.fn(),
        sendTextMessage: vi.fn(),
        sendFallbackMessage: vi.fn(),
        sendInvalidDateMessage: vi.fn(),
        sendNoAvailabilityMessage: vi.fn(),
        sendPendingBookingReminder: vi.fn(),
        sendSlotUnavailableMessage: vi.fn(),
        sendBookingsList: vi.fn(),
      },
      pool: {} as never,
      config: {} as never,
    };

    await transition('5491100000001', text('hola'), mockServices);

    // SELECT_DATE + "hola" → fallback, no debe cambiar el step
    expect(fakeSaveState).not.toHaveBeenCalled();
    expect(mockServices.messagingService.sendFallbackMessage).toHaveBeenCalledWith(
      '5491100000001',
      ConversationStep.SELECT_DATE
    );
  });

  beforeEach(() => {
    vi.resetModules();
  });
});
