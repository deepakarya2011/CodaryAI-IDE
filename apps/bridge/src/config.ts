import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import {
  BRIDGE_DEFAULT_HOST,
  BRIDGE_DEFAULT_MAX_FILE_SIZE_BYTES,
  BRIDGE_DEFAULT_PORT,
} from '@nexus/shared';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

export interface BridgeConfig {
  host: string;
  port: number;
  allowedOrigins: string[];
  token: string;
  ephemeralToken: boolean;
  maxFileSizeBytes: number;
}

export function loadBridgeConfig(): BridgeConfig {
  const host = process.env.BRIDGE_HOST || BRIDGE_DEFAULT_HOST;
  const port = Number(process.env.BRIDGE_PORT || BRIDGE_DEFAULT_PORT);
  const rawOrigins =
    process.env.BRIDGE_ALLOWED_ORIGINS ||
    process.env.CORS_ORIGIN ||
    'http://localhost:5173,http://127.0.0.1:5173';

  const allowedOrigins = rawOrigins
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const envToken = process.env.BRIDGE_TOKEN?.trim();
  const isValidConfiguredToken =
    Boolean(envToken) && envToken !== 'replace-with-local-bridge-shared-secret';

  const token = isValidConfiguredToken
    ? envToken!
    : crypto.randomBytes(24).toString('hex');

  const maxFileSizeBytes = Number(
    process.env.BRIDGE_MAX_FILE_SIZE_BYTES || BRIDGE_DEFAULT_MAX_FILE_SIZE_BYTES,
  );

  return {
    host,
    port,
    allowedOrigins,
    token,
    ephemeralToken: !isValidConfiguredToken,
    maxFileSizeBytes: Number.isFinite(maxFileSizeBytes) && maxFileSizeBytes > 0
      ? maxFileSizeBytes
      : BRIDGE_DEFAULT_MAX_FILE_SIZE_BYTES,
  };
}
