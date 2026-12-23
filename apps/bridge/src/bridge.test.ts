import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FileChangeEventDTO } from '@nexus/shared';
import { createBridgeApp, type BridgeContext } from './app.js';

const TEST_TOKEN = 'test-bridge-secret-token-123456';
const MAX_SIZE_BYTES = 1024; // 1 KB for deterministic large-file rejection tests

describe('@nexus/bridge Phase 2', () => {
  let tempRoot: string;
  let outsideDir: string;
  let ctx: BridgeContext;
  let rootId: string;

  beforeAll(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-bridge-root-'));
    outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-bridge-outside-'));
    await fs.writeFile(path.join(outsideDir, 'secret.txt'), 'TOP_SECRET', 'utf8');
    await fs.writeFile(path.join(tempRoot, 'hello.ts'), 'export const x = 1;\n', 'utf8');
    await fs.mkdir(path.join(tempRoot, 'src'), { recursive: true });
    await fs.writeFile(path.join(tempRoot, 'src', 'app.ts'), 'console.log("hi");\n', 'utf8');

    ctx = createBridgeApp({
      host: '127.0.0.1',
      port: 0,
      allowedOrigins: ['http://localhost:5173', 'http://127.0.0.1:5173'],
      token: TEST_TOKEN,
      ephemeralToken: false,
      maxFileSizeBytes: MAX_SIZE_BYTES,
    });
  });

  afterAll(async () => {
    ctx.terminalService.killAll();
    await ctx.watcherService.closeAll();
    await fs.rm(tempRoot, { recursive: true, force: true });
    await fs.rm(outsideDir, { recursive: true, force: true });
  });

  it('GET /api/health returns Phase 2 status without requiring token', async () => {
    const res = await request(ctx.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.phase).toBe(2);
    expect(res.body.authRequired).toBe(true);
  });

  it('rejects unauthenticated workspace and fs requests', async () => {
    const res = await request(ctx.app).get('/api/workspaces');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects disallowed CORS origins', async () => {
    const res = await request(ctx.app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ORIGIN_DENIED');
  });

  it('registers an approved workspace folder', async () => {
    const res = await request(ctx.app)
      .post('/api/workspaces/register')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ path: tempRoot, name: 'Test Workspace' });

    expect(res.status).toBe(201);
    expect(res.body.root.name).toBe('Test Workspace');
    rootId = res.body.root.id;
  });

  it('lists directory entries sorted directories-first', async () => {
    const res = await request(ctx.app)
      .get('/api/fs/list')
      .set('x-bridge-token', TEST_TOKEN)
      .query({ rootId, path: '', depth: 1 });

    expect(res.status).toBe(200);
    expect(res.body.entries[0].type).toBe('directory');
    expect(res.body.entries[0].name).toBe('src');
    expect(res.body.entries[1].type).toBe('file');
    expect(res.body.entries[1].name).toBe('hello.ts');
  });

  it('blocks path traversal attempts (../, absolute outside root, null byte)', async () => {
    const traversal = await request(ctx.app)
      .get('/api/fs/read')
      .set('x-bridge-token', TEST_TOKEN)
      .query({ rootId, path: '../../secret.txt' });
    expect(traversal.status).toBe(403);
    expect(traversal.body.error.code).toBe('PATH_TRAVERSAL_BLOCKED');

    const absoluteOutside = await request(ctx.app)
      .get('/api/fs/read')
      .set('x-bridge-token', TEST_TOKEN)
      .query({ rootId, path: path.join(outsideDir, 'secret.txt') });
    expect(absoluteOutside.status).toBe(403);
    expect(absoluteOutside.body.error.code).toBe('PATH_TRAVERSAL_BLOCKED');

    const nullByte = await request(ctx.app)
      .get('/api/fs/read')
      .set('x-bridge-token', TEST_TOKEN)
      .query({ rootId, path: 'hello.ts\0.png' });
    expect(nullByte.status).toBe(400);
  });

  it('reads, writes, and detects external modification conflicts', async () => {
    const readRes = await request(ctx.app)
      .get('/api/fs/read')
      .set('x-bridge-token', TEST_TOKEN)
      .query({ rootId, path: 'hello.ts' });

    expect(readRes.status).toBe(200);
    expect(readRes.body.content).toContain('export const x = 1;');
    const initialMtime = readRes.body.mtimeMs as number;

    // Valid write with matching mtime
    const writeOk = await request(ctx.app)
      .post('/api/fs/write')
      .set('x-bridge-token', TEST_TOKEN)
      .send({
        rootId,
        path: 'hello.ts',
        content: 'export const x = 2;\n',
        expectedMtimeMs: initialMtime,
      });
    expect(writeOk.status).toBe(200);

    // Simulate external edit with stale expectedMtimeMs
    const staleWrite = await request(ctx.app)
      .post('/api/fs/write')
      .set('x-bridge-token', TEST_TOKEN)
      .send({
        rootId,
        path: 'hello.ts',
        content: 'export const x = 999;\n',
        expectedMtimeMs: initialMtime - 5000,
      });
    expect(staleWrite.status).toBe(409);
    expect(staleWrite.body.error.code).toBe('FILE_MODIFIED_EXTERNALLY');
  });

  it('creates, renames, copies, moves, searches, and deletes files', async () => {
    const createDir = await request(ctx.app)
      .post('/api/fs/create-dir')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, path: 'nested/dir' });
    expect(createDir.status).toBe(201);

    const createFile = await request(ctx.app)
      .post('/api/fs/create-file')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, path: 'nested/dir/note.md', content: '# Note' });
    expect(createFile.status).toBe(201);

    const rename = await request(ctx.app)
      .post('/api/fs/rename')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, oldPath: 'nested/dir/note.md', newPath: 'nested/dir/readme.md' });
    expect(rename.status).toBe(200);

    const copy = await request(ctx.app)
      .post('/api/fs/copy')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, sourcePath: 'nested/dir/readme.md', destPath: 'copied.md' });
    expect(copy.status).toBe(200);

    const move = await request(ctx.app)
      .post('/api/fs/move')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, sourcePath: 'copied.md', destPath: 'src/moved.md' });
    expect(move.status).toBe(200);

    const search = await request(ctx.app)
      .get('/api/fs/search')
      .set('x-bridge-token', TEST_TOKEN)
      .query({ rootId, query: 'moved' });
    expect(search.status).toBe(200);
    expect(search.body.results.some((r: { path: string }) => r.path === 'src/moved.md')).toBe(true);

    // Block deleting the workspace root itself
    const deleteRoot = await request(ctx.app)
      .post('/api/fs/delete')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, path: '', recursive: true });
    expect(deleteRoot.status).toBe(400);

    const deleteFile = await request(ctx.app)
      .post('/api/fs/delete')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, path: 'src/moved.md', recursive: false });
    expect(deleteFile.status).toBe(200);
  });

  it('rejects reading and writing files larger than maxFileSizeBytes', async () => {
    const bigContent = 'A'.repeat(MAX_SIZE_BYTES + 256);
    await fs.writeFile(path.join(tempRoot, 'big.txt'), bigContent, 'utf8');

    const readBig = await request(ctx.app)
      .get('/api/fs/read')
      .set('x-bridge-token', TEST_TOKEN)
      .query({ rootId, path: 'big.txt' });
    expect(readBig.status).toBe(413);
    expect(readBig.body.error.code).toBe('FILE_TOO_LARGE');

    const writeBig = await request(ctx.app)
      .post('/api/fs/write')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, path: 'new-big.txt', content: bigContent });
    expect(writeBig.status).toBe(413);
    expect(writeBig.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('emits live filesystem watcher events on external file creation', async () => {
    const eventPromise = new Promise<FileChangeEventDTO>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error('Timed out waiting for watcher event')),
        5000,
      );
      const off = ctx.watcherService.onChange((event) => {
        if (event.path === 'watched-test.txt' && event.type === 'add') {
          clearTimeout(timeout);
          off();
          resolve(event);
        }
      });
    });

    await new Promise((r) => setTimeout(r, 200));
    await fs.writeFile(path.join(tempRoot, 'watched-test.txt'), 'live', 'utf8');

    const event = await eventPromise;
    expect(event.rootId).toBe(rootId);
    expect(event.type).toBe('add');
  });

  it('requires explicit approval and blocks dangerous terminal commands', async () => {
    const unapproved = await request(ctx.app)
      .post('/api/terminal/run')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, command: 'node -v', approved: false });
    expect(unapproved.status).toBe(403);
    expect(unapproved.body.error.code).toBe('APPROVAL_REQUIRED');

    const dangerous = await request(ctx.app)
      .post('/api/terminal/run')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, command: 'rm -rf /', approved: true });
    expect(dangerous.status).toBe(403);
    expect(dangerous.body.error.code).toBe('DANGEROUS_COMMAND_BLOCKED');

    const traversalCwd = await request(ctx.app)
      .post('/api/terminal/run')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, command: 'node -v', cwd: '../../', approved: true });
    expect(traversalCwd.status).toBe(403);
    expect(traversalCwd.body.error.code).toBe('PATH_TRAVERSAL_BLOCKED');
  });

  it('executes an approved command inside the workspace and captures output', async () => {
    const runRes = await request(ctx.app)
      .post('/api/terminal/run')
      .set('x-bridge-token', TEST_TOKEN)
      .send({ rootId, command: 'node -e "console.log(\'nexus-term-ok\')"', approved: true });
    expect(runRes.status).toBe(201);
    const sessionId = runRes.body.session.sessionId as string;

    await new Promise((r) => setTimeout(r, 800));
    const outRes = await request(ctx.app)
      .get(`/api/terminal/${sessionId}/output`)
      .set('x-bridge-token', TEST_TOKEN);
    expect(outRes.status).toBe(200);
    expect(outRes.body.output).toContain('nexus-term-ok');
  });
});
