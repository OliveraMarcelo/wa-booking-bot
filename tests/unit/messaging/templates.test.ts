import { describe, it, expect } from 'vitest';
import {
  buildConfirmationMessage,
  buildExpiryMessage,
  buildReminderMessage,
  buildPaymentLinkMessage,
  buildPaymentErrorMessage,
  buildLatePaymentMessage,
} from '../../../src/messaging/templates';
import type { Booking } from '../../../src/booking/types';
import type { BusinessConfig } from '../../../src/config/types';

const mockConfig: BusinessConfig = {
  business: { name: 'Club Pádel', whatsappNumber: '+5491100000000' },
  resources: [{ id: 'cancha-1', name: 'Cancha Norte', type: 'padel' }],
  schedule: {},
  pricing: { 'cancha-1': 1500 },
  ttlMinutes: 30,
  messages: {
    welcome: '',
    menu: '',
    confirmation: '',
    expiry: '',
    reminder: '',
  },
};

const mockBooking: Booking = {
  id: 'abc12345-0000-0000-0000-000000000000',
  resource_id: 'cancha-1',
  wa_id: '5491100000001',
  date: '2026-07-15',
  time_slot: '10:00-11:30',
  status: 'confirmed',
  payment_id: 'pay-123',
  preference_id: 'pref-456',
  expires_at: new Date('2026-07-15T11:00:00Z'),
  created_at: new Date(),
  updated_at: new Date(),
};

describe('templates: buildConfirmationMessage()', () => {
  it('incluye nombre del negocio y del recurso', () => {
    const msg = buildConfirmationMessage('5491100000001', mockBooking, mockConfig);
    expect(msg.text?.body).toContain('Club Pádel');
    expect(msg.text?.body).toContain('Cancha Norte');
  });

  it('incluye fecha en formato DD/MM/YYYY', () => {
    const msg = buildConfirmationMessage('5491100000001', mockBooking, mockConfig);
    expect(msg.text?.body).toContain('15/07/2026');
  });

  it('incluye horario e ID corto (8 chars mayúsculas)', () => {
    const msg = buildConfirmationMessage('5491100000001', mockBooking, mockConfig);
    expect(msg.text?.body).toContain('10:00-11:30');
    expect(msg.text?.body).toContain('ABC12345');
  });

  it('usa resource_id como fallback si no encuentra el recurso', () => {
    const booking = { ...mockBooking, resource_id: 'cancha-desconocida' };
    const msg = buildConfirmationMessage('5491100000001', booking, mockConfig);
    expect(msg.text?.body).toContain('cancha-desconocida');
  });
});

describe('templates: buildExpiryMessage()', () => {
  it('incluye nombre recurso, fecha y horario', () => {
    const msg = buildExpiryMessage('5491100000001', mockBooking, mockConfig);
    expect(msg.text?.body).toContain('Cancha Norte');
    expect(msg.text?.body).toContain('15/07/2026');
    expect(msg.text?.body).toContain('10:00-11:30');
  });

  it('usa config.messages.expiry si está definido', () => {
    const config = { ...mockConfig, messages: { ...mockConfig.messages, expiry: 'Mensaje personalizado de expiración' } };
    const msg = buildExpiryMessage('5491100000001', mockBooking, config);
    expect(msg.text?.body).toBe('Mensaje personalizado de expiración');
  });

  it('usa texto por defecto si config.messages.expiry está vacío', () => {
    const msg = buildExpiryMessage('5491100000001', mockBooking, mockConfig);
    expect(msg.text?.body.length).toBeGreaterThan(20);
  });
});

describe('templates: buildReminderMessage()', () => {
  it('reemplaza todos los placeholders cuando hay template en config', () => {
    const config = {
      ...mockConfig,
      messages: { ...mockConfig.messages, reminder: 'Tu turno en {recurso} el {fecha} a las {horario}. ID: {id}' },
    };
    const msg = buildReminderMessage('5491100000001', mockBooking, config);
    expect(msg.text?.body).toBe('Tu turno en Cancha Norte el 15/07/2026 a las 10:00-11:30. ID: ABC12345');
  });

  it('usa texto por defecto si config.messages.reminder está vacío', () => {
    const msg = buildReminderMessage('5491100000001', mockBooking, mockConfig);
    expect(msg.text?.body).toContain('Cancha Norte');
    expect(msg.text?.body).toContain('10:00-11:30');
    expect(msg.text?.body.length).toBeGreaterThan(20);
  });
});

describe('templates: buildPaymentLinkMessage()', () => {
  it('incluye el initPoint en el mensaje', () => {
    const msg = buildPaymentLinkMessage('5491100000001', 'https://mp.com/checkout/abc');
    expect(msg.text?.body).toContain('https://mp.com/checkout/abc');
  });
});

describe('templates: buildPaymentErrorMessage()', () => {
  it('retorna mensaje de error amigable', () => {
    const msg = buildPaymentErrorMessage('5491100000001');
    expect(msg.type).toBe('text');
    expect(msg.text?.body.length).toBeGreaterThan(10);
  });
});

describe('templates: buildLatePaymentMessage()', () => {
  it('retorna mensaje informativo sobre pago tardío', () => {
    const msg = buildLatePaymentMessage('5491100000001');
    expect(msg.type).toBe('text');
    expect(msg.text?.body.length).toBeGreaterThan(20);
  });
});
