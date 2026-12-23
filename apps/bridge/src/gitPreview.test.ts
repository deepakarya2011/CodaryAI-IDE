import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createBridgeApp, type BridgeContext } from './app.js';
import { extractDetectedUrlAndPort } from './services/previewService.js';

const TEST_TOKEN = 'test-git-preview-token-123456';

describe('@nexus/bridge Phase 5 — Git & Live Preview', () => {
  let repoDir: string;
  let ctx: BridgeContext;
  let rootId: string;

  beforeAll(async () => {
    repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-git-preview-'));
    await fs.writeFile(
      path.join(repoDir, 'package.json'),
      JSON.stringify({
        name: 'demo-vite-app',
        scripts: { dev: 'vite' },
        devDependencies: { vite: '^6.0.0' },
      }),
      'utf8',
    );
    await fs.writeFile(path.join(repoDir, 'index.ts'), 'export const v = 1;\n', 'utf8');

    ctx = createBridgeApp({
      host: '127.0.0.1',
      port: 0,
      allowedOrigins: ['http://localhost:5173'],
      token: TEST_TOKEN,
      ephemeralToken: false,
      maxFileSizeBytes: 1024 * 1024,
    });

    const reg = await request(ctx.app)
      .post('/api/workspaces/register')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ path: repoDir, name: 'Git Test Repo' });
    rootId = reg.body.root.id;
  });

  afterAll(async () => {
    ctx.previewService.stopAll();
    ctx.terminalService.killAll();
    await ctx.watcherService.closeAll();
    await fs.rm(repoDir, { recursive: true, force: true });
  });

  it('detects project type, package manager, and suggested dev command', async () => {
    const res = await request(ctx.app)
      .get('/api/preview/detect')
      .set('x-bridge-token', TEST_TOKEN)
      .query({ rootId });

    expect(res.status).toBe(200);
    expect(res.body.projectType).toBe('vite');
    expect(res.body.packageManager).toBe('npm');
    expect(res.body.suggestedCommand).toBe('npm run dev');
  });

  it('extracts actual running port dynamically (not hardcoded 5173)', () => {
    const found = extractDetectedUrlAndPort('\x1b[32m  ➜  Local:   http://localhost:4321/\x1b[0m');
    expect(found).toEqual({ url: 'http://127.0.0.1:4321', port: 4321 });
  });

  it('initializes git repo, stages, commits, diffs, and handles branch operations safely', async () => {
    const beforeInit = await request(ctx.app)
      .get('/api/git/status')
      .set('x-bridge-token', TEST_TOKEN)
      .query({ rootId });
    expect(beforeInit.body.isRepo).toBe(false);

    const init = await request(ctx.app)
      .post('/api/git/init')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId });
    expect(init.status).toBe(200);

    // Configure local git identity inside temp repo only
    execFileSync('git', ['config', 'user.email', 'test@nexus.local'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.name', 'Nexus Test'], { cwd: repoDir });

    const stage = await request(ctx.app)
      .post('/api/git/stage')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, all: true });
    expect(stage.status).toBe(200);

    const commit = await request(ctx.app)
      .post('/api/git/commit')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, message: 'Initial commit' });
    expect(commit.status).toBe(201);
    expect(typeof commit.body.hash).toBe('string');

    // Modify file and inspect diff
    await fs.writeFile(path.join(repoDir, 'index.ts'), 'export const v = 2;\n', 'utf8');
    const diffRes = await request(ctx.app)
      .get('/api/git/diff')
      .set('x-bridge-token', TEST_TOKEN)
      .query({ rootId, path: 'index.ts', staged: 'false' });
    expect(diffRes.status).toBe(200);
    expect(diffRes.body.diff).toContain('-export const v = 1;');
    expect(diffRes.body.diff).toContain('+export const v = 2;');

    // Protect uncommitted changes during branch switch
    const blockedSwitch = await request(ctx.app)
      .post('/api/git/branch/switch')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, name: 'feature/test' });
    expect(blockedSwitch.status).toBe(409);
    expect(blockedSwitch.body.error.code).toBe('UNCOMMITTED_CHANGES');

    // Block force push without strong confirmation
    const blockedForcePush = await request(ctx.app)
      .post('/api/git/push')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, force: true, confirmedForce: false });
    expect(blockedForcePush.status).toBe(403);
    expect(blockedForcePush.body.error.code).toBe('FORCE_PUSH_BLOCKED');

    // Check log returns commit
    const logRes = await request(ctx.app)
      .get('/api/git/log')
      .set('x-bridge-token', TEST_TOKEN)
      .query({ rootId, limit: 10 });
    expect(logRes.status).toBe(200);
    expect(logRes.body.commits[0].message).toBe('Initial commit');
  });
});
