import fs from 'fs';
import * as yaml from 'js-yaml';
import { z } from 'zod';
import logger from '../shared/logger';
import type { BusinessConfig } from './types';

const resourceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.string().min(1),
});

const dayScheduleSchema = z.object({
  open: z.string().regex(/^\d{2}:\d{2}$/),
  close: z.string().regex(/^\d{2}:\d{2}$/),
  slotDurationMinutes: z.number().int().positive(),
});

const messagesSchema = z.object({
  welcome: z.string().min(1),
  menu: z.string().min(1),
  confirmation: z.string().min(1),
  expiry: z.string().min(1),
  reminder: z.string().min(1),
});

const businessConfigSchema = z.object({
  business: z.object({
    name: z.string().min(1),
    whatsappNumber: z.string().min(10),
  }),
  resources: z.array(resourceSchema).min(1, 'Se requiere al menos un recurso'),
  schedule: z.record(z.string(), dayScheduleSchema),
  pricing: z.record(z.string(), z.number().positive()),
  ttlMinutes: z.number().int().positive().max(1440, 'TTL no puede superar 24 horas'),
  messages: messagesSchema,
});

let _config: BusinessConfig | null = null;

export function loadConfig(): BusinessConfig {
  const configPath = process.env.CONFIG_PATH ?? './config.yaml';
  const rawYaml = fs.readFileSync(configPath, 'utf-8');
  const parsed = yaml.load(rawYaml);
  const result = businessConfigSchema.safeParse(parsed);
  if (!result.success) {
    logger.fatal({ errors: result.error.format() }, 'Invalid config.yaml');
    process.exit(1);
  }
  _config = result.data as BusinessConfig;
  return _config;
}

export function getConfig(): BusinessConfig {
  if (!_config) {
    throw new Error('Config not loaded. Call loadConfig() during startup before using getConfig().');
  }
  return _config;
}

export type { BusinessConfig };
