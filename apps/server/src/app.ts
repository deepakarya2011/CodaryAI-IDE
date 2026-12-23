import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { getCorsOrigins } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { aiRouter } from './routes/ai.js';
import { authRouter } from './routes/auth.js';
import { healthRouter } from './routes/health.js';
import { projectsRouter } from './routes/projects.js';
import { workspacesRouter } from './routes/workspaces.js';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: getCorsOrigins(),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', apiRateLimiter);

  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/workspaces', workspacesRouter);
  app.use('/api/projects', projectsRouter);
  app.use('/api/ai', aiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
