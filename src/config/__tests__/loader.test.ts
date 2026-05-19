import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';

vi.mock('../../shared/logger', () => ({
  default: {
    fatal: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

const validConfig = `
business:
  name: "Test Club"
  whatsappNumber: "5491112345678"
resources:
  - id: "cancha-1"
    name: "Cancha 1"
    type: "padel"
schedule:
  monday:
    open: "08:00"
    close: "22:00"
    slotDurationMinutes: 90
pricing:
  cancha-1: 8000
ttlMinutes: 30
messages:
  welcome: "Bienvenido"
  menu: "Menu"
  confirmation: "Confirmado"
  expiry: "Expirado"
  reminder: "Recordatorio"
`;

describe('loadConfig', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit called');
    }) as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('carga y retorna config válida correctamente', async () => {
    vi.spyOn(fs, 'readFileSync').mockReturnValue(validConfig as never);
    const { loadConfig } = await import('../loader');
    const config = loadConfig();
    expect(config.business.name).toBe('Test Club');
    expect(config.resources).toHaveLength(1);
    expect(config.ttlMinutes).toBe(30);
  });

  it('llama process.exit(1) cuando falta campo requerido (ttlMinutes)', async () => {
    const missingTtl = validConfig.replace('ttlMinutes: 30', '');
    vi.spyOn(fs, 'readFileSync').mockReturnValue(missingTtl as never);
    const { loadConfig } = await import('../loader');
    expect(() => loadConfig()).toThrow('process.exit called');
  });

  it('llama process.exit(1) con formato de horario incorrecto ("8:00" en lugar de "08:00")', async () => {
    const badSchedule = validConfig.replace('open: "08:00"', 'open: "8:00"');
    vi.spyOn(fs, 'readFileSync').mockReturnValue(badSchedule as never);
    const { loadConfig } = await import('../loader');
    expect(() => loadConfig()).toThrow('process.exit called');
  });

  it('llama process.exit(1) cuando ttlMinutes supera 1440', async () => {
    const bigTtl = validConfig.replace('ttlMinutes: 30', 'ttlMinutes: 2000');
    vi.spyOn(fs, 'readFileSync').mockReturnValue(bigTtl as never);
    const { loadConfig } = await import('../loader');
    expect(() => loadConfig()).toThrow('process.exit called');
  });
});
