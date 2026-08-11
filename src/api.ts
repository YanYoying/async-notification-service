import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { pinoHttp } from 'pino-http';
import { z } from 'zod';
import { connectBroker, DLQ, publish, QUEUE, RETRIES } from './broker.js';
import { config } from './config.js';
import { createNotification, db } from './db.js';
import { logger } from './logger.js';
import { channels, type NotificationMessage } from './types.js';

const bodySchema = z.object({
  eventType: z.string().min(1).max(100),
  channel: z.enum(channels),
  recipient: z.string().min(1).max(255),
  subject: z.string().max(255).optional(),
  body: z.string().min(1).max(10_000)
});

async function main() {
  const app = express();
  const { connection, channel } = await connectBroker();
  app.use(express.json({ limit: '100kb' }));
  app.use(pinoHttp({ logger }));
  const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
  app.use(express.static(publicDir));

  app.get('/health', async (_req, res) => {
    try { await db.query('SELECT 1'); res.json({ status: 'ok' }); }
    catch { res.status(503).json({ status: 'degraded' }); }
  });

  app.post('/api/notifications', async (req, res, next) => {
    try {
      const input = bodySchema.parse(req.body);
      const idempotencyKey = req.header('Idempotency-Key') ?? undefined;
      const message: NotificationMessage = {
        id: crypto.randomUUID(), ...input, attempt: 0, createdAt: new Date().toISOString()
      };
      const row = await createNotification(message, idempotencyKey);
      if (row.inserted) publish(channel, message);
      res.status(row.inserted ? 202 : 200).json({ id: row.id, status: row.status, duplicate: !row.inserted });
    } catch (err) { next(err); }
  });

  app.get('/api/notifications', async (req, res, next) => {
    try {
      const limit = Math.min(Number(req.query.limit) || 50, 200);
      const result = await db.query('SELECT * FROM notifications ORDER BY created_at DESC LIMIT $1', [limit]);
      res.json(result.rows);
    } catch (err) { next(err); }
  });

  app.get('/api/stats', async (_req, res, next) => {
    try {
      const [statuses, work, dead, ...retryQueues] = await Promise.all([
        db.query('SELECT status, COUNT(*)::int AS count FROM notifications GROUP BY status'),
        channel.checkQueue(QUEUE), channel.checkQueue(DLQ), ...RETRIES.map(r => channel.checkQueue(r.queue))
      ]);
      res.json({
        statuses: Object.fromEntries(statuses.rows.map(r => [r.status, r.count])),
        queues: { work: work.messageCount, retry: retryQueues.reduce((n, q) => n + q.messageCount, 0), dead: dead.messageCount },
        consumers: work.consumerCount
      });
    } catch (err) { next(err); }
  });

  app.post('/api/notifications/:id/retry', async (req, res, next) => {
    try {
      const result = await db.query("SELECT * FROM notifications WHERE id=$1 AND status='failed'", [req.params.id]);
      if (!result.rowCount) { res.status(404).json({ error: 'Falha não encontrada' }); return; }
      const row = result.rows[0];
      const message: NotificationMessage = {
        id: row.id, eventType: row.event_type, channel: row.channel, recipient: row.recipient,
        subject: row.subject, body: row.body, attempt: 0, createdAt: row.created_at
      };
      await db.query("UPDATE notifications SET status='queued', attempts=0, last_error=NULL, updated_at=NOW() WHERE id=$1", [row.id]);
      publish(channel, message);
      res.status(202).json({ id: row.id, status: 'queued' });
    } catch (err) { next(err); }
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Payload inválido', details: err.flatten() }); return; }
    logger.error({ err }, 'request_failed');
    res.status(500).json({ error: 'Erro interno' });
  });

  const server = app.listen(config.PORT, () => logger.info({ port: config.PORT }, 'api_started'));
  const shutdown = async () => {
    server.close(); await channel.close(); await connection.close(); await db.end(); process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

main().catch(err => { logger.fatal({ err }, 'api_start_failed'); process.exit(1); });
