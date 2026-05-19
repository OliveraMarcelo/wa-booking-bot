import { Router } from 'express';
import { correlationIdMiddleware } from '../../middleware/correlation-id';
import { mpHmacMiddleware } from './hmac.middleware';
import { mpWebhookHandler } from './handler';

export const mpRouter = Router();

mpRouter.use(correlationIdMiddleware);
mpRouter.post('/', mpHmacMiddleware, mpWebhookHandler);
