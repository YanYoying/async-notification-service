import { config } from './config.js';
import type { NotificationMessage } from './types.js';
import { logger } from './logger.js';

export async function sendNotification(message: NotificationMessage): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 150));
  if (message.recipient.includes('fail') || Math.random() < config.SIMULATED_FAILURE_RATE) {
    throw new Error(`Falha simulada no provedor de ${message.channel}`);
  }
  logger.info({ notificationId: message.id, channel: message.channel, recipient: message.recipient }, 'notification_sent');
}
