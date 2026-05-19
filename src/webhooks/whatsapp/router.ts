import express from 'express';
import { correlationIdMiddleware } from '../../middleware/correlation-id';
import { hmacMiddleware } from './hmac.middleware';
import { verifyWebhook, whatsappWebhookHandler } from './handler';

export const whatsappRouter = express.Router();

whatsappRouter.use(correlationIdMiddleware);
whatsappRouter.get('/', verifyWebhook);
whatsappRouter.post('/', hmacMiddleware, whatsappWebhookHandler);
