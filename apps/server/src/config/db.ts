import mongoose from 'mongoose';
import { env } from './env.js';

export type DbConnectionState = 'connected' | 'connecting' | 'disconnected';

export async function connectDatabase(): Promise<DbConnectionState> {
  if (mongoose.connection.readyState === 1) {
    return 'connected';
  }

  try {
    await mongoose.connect(env.MONGODB_URI, {
      serverSelectionTimeoutMS: 4000,
    });
    console.log(`[nexus-server] Connected to MongoDB`);
    return 'connected';
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(
      `[nexus-server] MongoDB unavailable (${message}). Running in disconnected state; persistence endpoints will return 503 until MongoDB is reachable.`,
    );
    return 'disconnected';
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export function getDatabaseState(): DbConnectionState {
  switch (mongoose.connection.readyState) {
    case 1:
      return 'connected';
    case 2:
      return 'connecting';
    default:
      return 'disconnected';
  }
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}
