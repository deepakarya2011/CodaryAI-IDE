import type { NextFunction, Request, Response } from 'express';
import { isDatabaseConnected } from '../config/db.js';

export function requireDatabase(_req: Request, res: Response, next: NextFunction): void {
  if (!isDatabaseConnected()) {
    res.status(503).json({
      error: {
        code: 'DATABASE_DISCONNECTED',
        message:
          'MongoDB is not connected. Start MongoDB or update MONGODB_URI in .env to enable persistence.',
      },
    });
    return;
  }
  next();
}
