import 'dotenv/config';
import { z } from 'zod';

export const config = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().url().default('postgres://notifications:notifications@localhost:5432/notifications'),
  RABBITMQ_URL: z.string().default('amqp://notifications:notifications@localhost:5672'),
  LOG_LEVEL: z.string().default('info'),
  WORKER_PREFETCH: z.coerce.number().int().positive().default(10),
  SIMULATED_FAILURE_RATE: z.coerce.number().min(0).max(1).default(0)
}).parse(process.env);
