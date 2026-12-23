import crypto from 'node:crypto';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { z, ZodError, type ZodTypeAny } from 'zod';
import {
  fsCopySchema,
  fsCreateDirSchema,
  fsCreateFileSchema,
  fsDeleteSchema,
  fsListSchema,
  fsMoveSchema,
  fsReadSchema,
  fsRenameSchema,
  fsSearchSchema,
  fsWriteSchema,
  registerWorkspaceRootSchema,
  type BridgeHealthDTO,
} from '@nexus/shared';
import type { BridgeConfig } from './config.js';
import { BridgeError } from './errors.js';
import { FileSystemService } from './services/fsService.js';
import { GitService } from './services/gitService.js';
import { WorkspacePathRegistry } from './services/pathSecurity.js';
import { PreviewService } from './services/previewService.js';
import { TerminalService } from './services/terminalService.js';
import { FileWatcherService } from './services/watcherService.js';

const terminalRunSchema = z.object({
  rootId: z.string().min(1),
  command: z.string().min(1).max(2000),
  cwd: z.string().default(''),
  shell: z.enum(['powershell', 'cmd', 'bash', 'sh']).optional(),
  timeoutMs: z.number().int().min(1000).max(300_000).optional(),
  approved: z.boolean().default(false),
});

export interface BridgeContext {
  app: express.Express;
  config: BridgeConfig;
  registry: WorkspacePathRegistry;
  fsService: FileSystemService;
  watcherService: FileWatcherService;
  terminalService: TerminalService;
  gitService: GitService;
  previewService: PreviewService;
}

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractToken(req: Request): string | null {
  const headerToken = req.headers['x-bridge-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer) return bearer;
  }
  return null;
}

function parseInput<T>(schema: ZodTypeAny, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new BridgeError(
      400,
      'VALIDATION_ERROR',
      'Request validation failed.',
      result.error.flatten().fieldErrors,
    );
  }
  return result.data as T;
}

export function createBridgeApp(config: BridgeConfig): BridgeContext {
  const app = express();
  const registry = new WorkspacePathRegistry();
  const fsService = new FileSystemService(registry, config.maxFileSizeBytes);
  const watcherService = new FileWatcherService(registry);
  const terminalService = new TerminalService(registry);
  const gitService = new GitService(registry);
  const previewService = new PreviewService(registry);

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        // Allow non-browser local requests (curl, tests) with no Origin header
        if (!origin) {
          callback(null, true);
          return;
        }
        if (config.allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new BridgeError(403, 'ORIGIN_DENIED', `Origin not allowed: ${origin}`));
      },
      credentials: true,
    }),
  );

  // Allow payloads slightly above maxFileSizeBytes so fsService returns a clean 413
  const jsonLimit = `${Math.max(1, Math.ceil(config.maxFileSizeBytes / (1024 * 1024)) + 2)}mb`;
  app.use(express.json({ limit: jsonLimit }));

  const healthHandler = (_req: Request, res: Response) => {
    const payload: BridgeHealthDTO = {
      status: 'ok',
      phase: 2,
      version: '0.2.0',
      platform: process.platform,
      uptimeSeconds: Math.floor(process.uptime()),
      authRequired: true,
      maxFileSizeBytes: config.maxFileSizeBytes,
      registeredRootsCount: registry.listRoots().length,
      timestamp: new Date().toISOString(),
    };
    res.json(payload);
  };

  app.get('/health', healthHandler);
  app.get('/api/health', healthHandler);

  // Require valid bridge token on all workspace and filesystem routes
  const requireBridgeAuth = (req: Request, res: Response, next: NextFunction) => {
    const provided = extractToken(req);
    if (!provided || !timingSafeEquals(provided, config.token)) {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Valid Local Bridge token is required.',
        },
      });
      return;
    }
    next();
  };

  app.use('/api/workspaces', requireBridgeAuth);
  app.use('/api/fs', requireBridgeAuth);
  app.use('/api/terminal', requireBridgeAuth);
  app.use('/api/git', requireBridgeAuth);
  app.use('/api/preview', requireBridgeAuth);

  // ---- Workspace Root Management ----
  app.get('/api/workspaces', (_req, res) => {
    res.json({ roots: registry.listRoots() });
  });

  app.post('/api/workspaces/register', (req, res, next) => {
    try {
      const input = parseInput<{ path: string; name?: string }>(registerWorkspaceRootSchema, req.body);
      const root = registry.registerRoot(input.path, input.name);
      watcherService.watchRoot(root.id);
      res.status(201).json({ root });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/workspaces/:rootId', async (req, res, next) => {
    try {
      const { rootId } = req.params;
      const removed = registry.unregisterRoot(rootId);
      if (!removed) {
        throw new BridgeError(404, 'ROOT_NOT_REGISTERED', 'Workspace root not found.');
      }
      await watcherService.unwatchRoot(rootId);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  // ---- Safe Filesystem Endpoints ----
  app.get('/api/fs/list', async (req, res, next) => {
    try {
      const input = parseInput<{
        rootId: string;
        path: string;
        depth: number;
        includeIgnored: boolean;
      }>(fsListSchema, req.query);
      const entries = await fsService.listDirectory(
        input.rootId,
        input.path,
        input.depth,
        input.includeIgnored,
      );
      res.json({ rootId: input.rootId, path: input.path, entries });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/fs/read', async (req, res, next) => {
    try {
      const input = parseInput<{ rootId: string; path: string }>(fsReadSchema, req.query);
      const file = await fsService.readFile(input.rootId, input.path);
      res.json(file);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/fs/write', async (req, res, next) => {
    try {
      const input = parseInput<{
        rootId: string;
        path: string;
        content: string;
        expectedMtimeMs?: number;
      }>(fsWriteSchema, req.body);
      const result = await fsService.writeFile(
        input.rootId,
        input.path,
        input.content,
        input.expectedMtimeMs,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/fs/create-file', async (req, res, next) => {
    try {
      const input = parseInput<{ rootId: string; path: string; content: string }>(
        fsCreateFileSchema,
        req.body,
      );
      const result = await fsService.createFile(input.rootId, input.path, input.content);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/fs/create-dir', async (req, res, next) => {
    try {
      const input = parseInput<{ rootId: string; path: string }>(fsCreateDirSchema, req.body);
      const result = await fsService.createDirectory(input.rootId, input.path);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/fs/rename', async (req, res, next) => {
    try {
      const input = parseInput<{ rootId: string; oldPath: string; newPath: string }>(
        fsRenameSchema,
        req.body,
      );
      const result = await fsService.rename(input.rootId, input.oldPath, input.newPath);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/fs/delete', async (req, res, next) => {
    try {
      const input = parseInput<{ rootId: string; path: string; recursive: boolean }>(
        fsDeleteSchema,
        req.body,
      );
      const result = await fsService.delete(input.rootId, input.path, input.recursive);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/fs/copy', async (req, res, next) => {
    try {
      const input = parseInput<{ rootId: string; sourcePath: string; destPath: string }>(
        fsCopySchema,
        req.body,
      );
      const result = await fsService.copy(input.rootId, input.sourcePath, input.destPath);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/fs/move', async (req, res, next) => {
    try {
      const input = parseInput<{ rootId: string; sourcePath: string; destPath: string }>(
        fsMoveSchema,
        req.body,
      );
      const result = await fsService.move(input.rootId, input.sourcePath, input.destPath);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/fs/search', async (req, res, next) => {
    try {
      const input = parseInput<{ rootId: string; query: string; limit: number }>(
        fsSearchSchema,
        req.query,
      );
      const results = await fsService.searchFiles(input.rootId, input.query, input.limit);
      res.json({ rootId: input.rootId, query: input.query, results });
    } catch (err) {
      next(err);
    }
  });

  // ---- Approved Terminal Execution Endpoints ----
  app.get('/api/terminal/sessions', (req, res) => {
    const rootId = typeof req.query.rootId === 'string' ? req.query.rootId : undefined;
    res.json({ sessions: terminalService.listSessions(rootId) });
  });

  app.post('/api/terminal/run', (req, res, next) => {
    try {
      const input = parseInput<z.infer<typeof terminalRunSchema>>(terminalRunSchema, req.body);
      const session = terminalService.runCommand(input);
      res.status(201).json({ session });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/terminal/:sessionId/output', (req, res, next) => {
    try {
      res.json(terminalService.getOutput(req.params.sessionId));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/terminal/:sessionId/stop', (req, res, next) => {
    try {
      res.json({ session: terminalService.stopSession(req.params.sessionId) });
    } catch (err) {
      next(err);
    }
  });

  // ---- Git Integration Endpoints ----
  app.get('/api/git/status', async (req, res, next) => {
    try {
      const rootId = String(req.query.rootId ?? '');
      res.json(await gitService.status(rootId));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/git/init', async (req, res, next) => {
    try {
      res.json(await gitService.init(String(req.body?.rootId ?? '')));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/git/branches', async (req, res, next) => {
    try {
      res.json({ branches: await gitService.listBranches(String(req.query.rootId ?? '')) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/git/branch/create', async (req, res, next) => {
    try {
      await gitService.createBranch(String(req.body?.rootId ?? ''), String(req.body?.name ?? ''), req.body?.checkout !== false);
      res.status(201).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/git/branch/switch', async (req, res, next) => {
    try {
      await gitService.switchBranch(String(req.body?.rootId ?? ''), String(req.body?.name ?? ''));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/git/branch/rename', async (req, res, next) => {
    try {
      await gitService.renameBranch(String(req.body?.rootId ?? ''), String(req.body?.newName ?? ''));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/git/branch/delete', async (req, res, next) => {
    try {
      await gitService.deleteBranch(String(req.body?.rootId ?? ''), String(req.body?.name ?? ''), Boolean(req.body?.force));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/git/stage', async (req, res, next) => {
    try {
      const rootId = String(req.body?.rootId ?? '');
      if (req.body?.all) await gitService.stageAll(rootId);
      else await gitService.stage(rootId, Array.isArray(req.body?.paths) ? req.body.paths : []);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/git/unstage', async (req, res, next) => {
    try {
      const rootId = String(req.body?.rootId ?? '');
      if (req.body?.all) await gitService.unstageAll(rootId);
      else await gitService.unstage(rootId, Array.isArray(req.body?.paths) ? req.body.paths : []);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/git/commit', async (req, res, next) => {
    try {
      res.status(201).json(await gitService.commit(String(req.body?.rootId ?? ''), String(req.body?.message ?? '')));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/git/log', async (req, res, next) => {
    try {
      res.json({ commits: await gitService.log(String(req.query.rootId ?? ''), Number(req.query.limit ?? 25)) });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/git/diff', async (req, res, next) => {
    try {
      const diff = await gitService.diff(
        String(req.query.rootId ?? ''),
        typeof req.query.path === 'string' ? req.query.path : undefined,
        req.query.staged === 'true',
      );
      res.json({ diff });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/git/remotes', async (req, res, next) => {
    try {
      res.json({ remotes: await gitService.remotes(String(req.query.rootId ?? '')) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/git/fetch', async (req, res, next) => {
    try {
      res.json({ output: await gitService.fetch(String(req.body?.rootId ?? '')) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/git/pull', async (req, res, next) => {
    try {
      res.json({ output: await gitService.pull(String(req.body?.rootId ?? '')) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/git/push', async (req, res, next) => {
    try {
      res.json({
        output: await gitService.push(
          String(req.body?.rootId ?? ''),
          Boolean(req.body?.force),
          Boolean(req.body?.confirmedForce),
        ),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/git/stash', async (req, res, next) => {
    try {
      res.json({ output: await gitService.stash(String(req.body?.rootId ?? ''), req.body?.message) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/git/stash/apply', async (req, res, next) => {
    try {
      res.json({ output: await gitService.applyStash(String(req.body?.rootId ?? '')) });
    } catch (err) {
      next(err);
    }
  });

  // ---- Live Preview Server Endpoints ----
  app.get('/api/preview/detect', (req, res, next) => {
    try {
      res.json(previewService.detectProject(String(req.query.rootId ?? '')));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/preview/status', (req, res) => {
    const server = previewService.getStatus(String(req.query.rootId ?? ''));
    res.json({ server });
  });

  app.post('/api/preview/start', (req, res, next) => {
    try {
      const server = previewService.startServer(String(req.body?.rootId ?? ''), req.body?.command);
      res.status(201).json({ server });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/preview/stop', (req, res) => {
    res.json({ server: previewService.stopServer(String(req.body?.rootId ?? '')) });
  });

  app.post('/api/preview/restart', (req, res, next) => {
    try {
      const server = previewService.restartServer(String(req.body?.rootId ?? ''), req.body?.command);
      res.json({ server });
    } catch (err) {
      next(err);
    }
  });

  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'Local Bridge endpoint does not exist.',
      },
    });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof BridgeError) {
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      });
      return;
    }

    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed.',
          details: err.flatten().fieldErrors,
        },
      });
      return;
    }

    const errno = err as NodeJS.ErrnoException;
    if (errno?.code === 'ENOENT') {
      res.status(404).json({ error: { code: 'PATH_NOT_FOUND', message: 'File or folder not found.' } });
      return;
    }
    if (errno?.code === 'EACCES' || errno?.code === 'EPERM') {
      res.status(403).json({ error: { code: 'PERMISSION_DENIED', message: 'Permission denied on local filesystem.' } });
      return;
    }

    console.error('[nexus-bridge] Unhandled error:', err);
    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Unexpected Local Bridge error.',
      },
    });
  });

  return { app, config, registry, fsService, watcherService, terminalService, gitService, previewService };
}
