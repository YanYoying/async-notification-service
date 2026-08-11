import { connectBroker, deadLetter, QUEUE, retry, RETRIES } from './broker.js';
import { config } from './config.js';
import { db, setStatus } from './db.js';
import { logger } from './logger.js';
import { sendNotification } from './providers.js';
import type { NotificationMessage } from './types.js';

async function main() {
  const { connection, channel } = await connectBroker();
  channel.prefetch(config.WORKER_PREFETCH);
  connection.on('error', err => logger.error({ err }, 'rabbitmq_connection_error'));
  logger.info({ queue: QUEUE, prefetch: config.WORKER_PREFETCH }, 'worker_started');

  await channel.consume(QUEUE, async raw => {
    if (!raw) return;
    let message: NotificationMessage;
    try { message = JSON.parse(raw.content.toString()); }
    catch (err) { logger.error({ err }, 'invalid_message'); channel.nack(raw, false, false); return; }

    const attempt = message.attempt + 1;
    try {
      await setStatus(message.id, 'processing', attempt);
      await sendNotification(message);
      await setStatus(message.id, 'sent', attempt);
      channel.ack(raw);
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      const next = { ...message, attempt };
      if (attempt <= RETRIES.length) {
        retry(channel, next);
        await setStatus(message.id, 'retrying', attempt, error);
        logger.warn({ notificationId: message.id, attempt, error }, 'notification_retry_scheduled');
      } else {
        deadLetter(channel, next, error);
        await setStatus(message.id, 'failed', attempt, error);
        logger.error({ notificationId: message.id, attempt, error }, 'notification_dead_lettered');
      }
      channel.ack(raw);
    }
  });
}

async function shutdown(signal: string) {
  logger.info({ signal }, 'worker_shutting_down');
  await db.end();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
main().catch(err => { logger.fatal({ err }, 'worker_start_failed'); process.exit(1); });
