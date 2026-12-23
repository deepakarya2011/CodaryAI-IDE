import { Router } from 'express';
import type { ServiceHealth } from '@nexus/shared';
import { getDatabaseState } from '../config/db.js';
import { env } from '../config/env.js';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  const dbState = getDatabaseState();
  const payload: ServiceHealth = {
    status: dbState === 'connected' ? 'ok' : 'degraded',
    version: '0.1.0',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    services: {
      database: {
        status: dbState,
        driver: 'mongodb',
      },
      redis: {
        status: env.REDIS_URL ? 'configured' : 'disconnected',
      },
      bridge: {
        status: 'pending_phase_2',
      },
    },
  };
  res.json(payload);
});
