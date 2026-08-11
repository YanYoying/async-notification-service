import pg from 'pg';
import { config } from './config.js';
import type { NotificationMessage } from './types.js';

const { Pool } = pg;
export const db = new Pool({ connectionString: config.DATABASE_URL, max: 10 });

export async function createNotification(message: NotificationMessage, idempotencyKey?: string) {
  const result = await db.query(
    `INSERT INTO notifications (id, event_type, channel, recipient, subject, body, idempotency_key)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (idempotency_key) DO UPDATE SET idempotency_key = EXCLUDED.idempotency_key
     RETURNING *, (xmax = 0) AS inserted`,
    [message.id, message.eventType, message.channel, message.recipient, message.subject ?? null, message.body, idempotencyKey ?? null]
  );
  return result.rows[0];
}

export async function setStatus(id: string, status: string, attempt: number, error?: string) {
  await db.query(
    `UPDATE notifications SET status=$2, attempts=$3, last_error=$4, updated_at=NOW(),
     sent_at=CASE WHEN $2='sent' THEN NOW() ELSE sent_at END WHERE id=$1`,
    [id, status, attempt, error ?? null]
  );
}
