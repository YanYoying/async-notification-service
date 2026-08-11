import amqp, { type Channel, type ChannelModel } from 'amqplib';
import { config } from './config.js';
import type { NotificationMessage } from './types.js';

export const QUEUE = 'notifications.work';
export const DLQ = 'notifications.dead';
const EXCHANGE = 'notifications';
const DLX = 'notifications.dlx';
export const RETRIES = [
  { queue: 'notifications.retry.1', delay: 5_000 },
  { queue: 'notifications.retry.2', delay: 30_000 },
  { queue: 'notifications.retry.3', delay: 120_000 }
] as const;

export async function connectBroker(): Promise<{ connection: ChannelModel; channel: Channel }> {
  const connection = await amqp.connect(config.RABBITMQ_URL);
  const channel = await connection.createChannel();
  await channel.assertExchange(EXCHANGE, 'direct', { durable: true });
  await channel.assertExchange(DLX, 'direct', { durable: true });
  await channel.assertQueue(QUEUE, { durable: true });
  await channel.bindQueue(QUEUE, EXCHANGE, 'work');
  await channel.assertQueue(DLQ, { durable: true });
  await channel.bindQueue(DLQ, DLX, 'dead');
  for (const retry of RETRIES) {
    await channel.assertQueue(retry.queue, {
      durable: true,
      arguments: {
        'x-message-ttl': retry.delay,
        'x-dead-letter-exchange': EXCHANGE,
        'x-dead-letter-routing-key': 'work'
      }
    });
  }
  return { connection, channel };
}

export function publish(channel: Channel, message: NotificationMessage) {
  return channel.publish(EXCHANGE, 'work', Buffer.from(JSON.stringify(message)), {
    persistent: true,
    contentType: 'application/json',
    messageId: message.id
  });
}

export function retry(channel: Channel, message: NotificationMessage) {
  const target = RETRIES[message.attempt - 1];
  if (!target) return false;
  return channel.sendToQueue(target.queue, Buffer.from(JSON.stringify(message)), {
    persistent: true, contentType: 'application/json', messageId: message.id
  });
}

export function deadLetter(channel: Channel, message: NotificationMessage, error: string) {
  return channel.publish(DLX, 'dead', Buffer.from(JSON.stringify({ ...message, error })), {
    persistent: true, contentType: 'application/json', messageId: message.id
  });
}
