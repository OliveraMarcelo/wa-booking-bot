import crypto from 'crypto';
export { asyncLocalStorage as correlationStore, getCorrelationId } from '../middleware/correlation-id';

export function hashWaId(waId: string): string {
  return crypto.createHash('sha256').update(waId).digest('hex');
}
