import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { decryptSecret, encryptSecret } from './utils/crypto.js';
import { signAccessToken, verifyAccessToken } from './utils/jwt.js';

describe('@nexus/server core', () => {
  const app = createApp();

  it('GET /api/health returns service status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.version).toBe('0.1.0');
    expect(res.body.services.database.driver).toBe('mongodb');
    expect(['connected', 'connecting', 'disconnected']).toContain(
      res.body.services.database.status,
    );
  });

  it('GET /api/projects/templates returns catalog', async () => {
    const res = await request(app).get('/api/projects/templates');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.templates)).toBe(true);
    expect(res.body.templates.length).toBeGreaterThanOrEqual(5);
  });

  it('GET /api/workspaces requires auth token', async () => {
    const res = await request(app).get('/api/workspaces');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('GET /api/unknown returns 404 JSON error', async () => {
    const res = await request(app).get('/api/unknown-endpoint');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('encrypts and decrypts BYOK API keys with AES-256-GCM', () => {
    const secret = 'sk-nexus-test-key-1234567890';
    const encrypted = encryptSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(encrypted.split(':').length).toBe(3);
    expect(decryptSecret(encrypted)).toBe(secret);
  });

  it('GET /api/ai/providers/catalog returns all 9 providers', async () => {
    const res = await request(app).get('/api/ai/providers/catalog');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.catalog)).toBe(true);
    expect(res.body.catalog.length).toBe(9);
  });

  it('GET /api/ai/providers requires auth token', async () => {
    const res = await request(app).get('/api/ai/providers');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('POST /api/ai/chat/stream requires auth token', async () => {
    const res = await request(app).post('/api/ai/chat/stream').send({});
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('signs and verifies JWT access tokens', () => {
    const token = signAccessToken({
      sub: '507f1f77bcf86cd799439011',
      email: 'dev@nexus.local',
      role: 'user',
    });
    const decoded = verifyAccessToken(token);
    expect(decoded.email).toBe('dev@nexus.local');
    expect(decoded.role).toBe('user');
  });
});
