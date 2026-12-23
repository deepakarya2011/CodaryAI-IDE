import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron';
import { z } from 'zod';
import { getProviderAdapter, resolveModelInfo, scrubSecrets, type AIChatMessage } from '@nexus/ai-core';
import { parseToolCallBlocks, evaluateCommandSafety } from '@nexus/agent-engine';
import type { AIProviderSummary, AIProviderType, ChatMessageDTO, ConversationDTO } from '@nexus/shared';
import {
  FileSystemService,
  FileWatcherService,
  GitService,
  PreviewService,
  TerminalService,
  WorkspacePathRegistry,
} from '@nexus/bridge';
import { CredentialStore, LocalDatabase } from '@nexus/local-db';
import { BRIDGE_DEFAULT_MAX_FILE_SIZE_BYTES } from '@nexus/shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let mainWindow: BrowserWindow | null = null;
let localDb: LocalDatabase;
let credentials: CredentialStore;

const registry = new WorkspacePathRegistry();
const fsService = new FileSystemService(registry, BRIDGE_DEFAULT_MAX_FILE_SIZE_BYTES);
const watcherService = new FileWatcherService(registry);
const gitService = new GitService(registry);
const terminalService = new TerminalService(registry);
const previewService = new PreviewService(registry);

const activeAIStreams = new Map<string, AbortController>();

function sendEvent(channel: 'fs:change' | 'terminal:output' | 'terminal:exit' | 'ai:stream', payload: unknown) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function mapProviderRow(row: ReturnType<LocalDatabase['listProviders']>[number]): AIProviderSummary {
  let models: string[] = [];
  try {
    models = JSON.parse(row.models_json) as string[];
  } catch {
    models = [];
  }
  return {
    id: row.id,
    name: row.name,
    type: row.type as AIProviderType,
    baseUrl: row.base_url ?? undefined,
    enabled: Boolean(row.enabled),
    isDefault: Boolean(row.is_default),
    hasApiKey: Boolean(row.has_api_key),
    defaultModel: row.default_model ?? undefined,
    models,
    modelCatalog: models.map((m) => resolveModelInfo(row.type as AIProviderType, m)),
    lastTestedAt: row.last_tested_at ?? undefined,
    lastTestStatus: row.last_test_status,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapConversationRow(row: Record<string, unknown>): ConversationDTO {
  return {
    id: String(row.id),
    projectId: String(row.project_id ?? ''),
    title: String(row.title ?? 'New Conversation'),
    providerId: row.provider_id ? String(row.provider_id) : null,
    modelName: row.model_name ? String(row.model_name) : null,
    archived: Boolean(row.archived),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapMessageRow(row: Record<string, unknown>): ChatMessageDTO {
  return {
    id: String(row.id),
    conversationId: String(row.conversation_id),
    role: row.role as ChatMessageDTO['role'],
    content: String(row.content ?? ''),
    providerId: row.provider_id ? String(row.provider_id) : null,
    model: row.model_name ? String(row.model_name) : null,
    createdAt: String(row.created_at),
  };
}

watcherService.onChange((event) => sendEvent('fs:change', event));
terminalService.onOutput((event) => sendEvent('terminal:output', event));
terminalService.onExit((event) => sendEvent('terminal:exit', event));

function registerIpcHandlers() {
  ipcMain.handle('dialog:openFolder', async () => {
    const win = BrowserWindow.getFocusedWindow() ?? mainWindow;
    const result = win
      ? await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
      : await dialog.showOpenDialog({ properties: ['openDirectory'] });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  // Workspace allowlist
  ipcMain.handle('workspace:register', (_e, raw) => {
    const input = z.object({ path: z.string().min(1), name: z.string().optional() }).parse(raw);
    const root = registry.registerRoot(input.path, input.name);
    watcherService.watchRoot(root.id);
    return root;
  });
  ipcMain.handle('workspace:list', () => registry.listRoots());
  ipcMain.handle('workspace:unregister', async (_e, raw) => {
    const { rootId } = z.object({ rootId: z.string().min(1) }).parse(raw);
    registry.unregisterRoot(rootId);
    await watcherService.unwatchRoot(rootId);
  });

  // Safe filesystem
  ipcMain.handle('fs:list', (_e, raw) => {
    const input = z.object({ rootId: z.string(), path: z.string().default(''), depth: z.number().default(1) }).parse(raw);
    return fsService.listDirectory(input.rootId, input.path, input.depth);
  });
  ipcMain.handle('fs:read', (_e, raw) => {
    const input = z.object({ rootId: z.string(), path: z.string() }).parse(raw);
    return fsService.readFile(input.rootId, input.path);
  });
  ipcMain.handle('fs:write', (_e, raw) => {
    const input = z
      .object({ rootId: z.string(), path: z.string(), content: z.string(), expectedMtimeMs: z.number().optional() })
      .parse(raw);
    return fsService.writeFile(input.rootId, input.path, input.content, input.expectedMtimeMs);
  });
  ipcMain.handle('fs:createFile', (_e, raw) => {
    const input = z.object({ rootId: z.string(), path: z.string(), content: z.string().default('') }).parse(raw);
    return fsService.createFile(input.rootId, input.path, input.content);
  });
  ipcMain.handle('fs:createDir', (_e, raw) => {
    const input = z.object({ rootId: z.string(), path: z.string() }).parse(raw);
    return fsService.createDirectory(input.rootId, input.path);
  });
  ipcMain.handle('fs:rename', (_e, raw) => {
    const input = z.object({ rootId: z.string(), oldPath: z.string(), newPath: z.string() }).parse(raw);
    return fsService.rename(input.rootId, input.oldPath, input.newPath);
  });
  ipcMain.handle('fs:delete', (_e, raw) => {
    const input = z.object({ rootId: z.string(), path: z.string(), recursive: z.boolean().default(false) }).parse(raw);
    return fsService.delete(input.rootId, input.path, input.recursive);
  });
  ipcMain.handle('fs:copy', (_e, raw) => {
    const input = z.object({ rootId: z.string(), sourcePath: z.string(), destPath: z.string() }).parse(raw);
    return fsService.copy(input.rootId, input.sourcePath, input.destPath);
  });
  ipcMain.handle('fs:move', (_e, raw) => {
    const input = z.object({ rootId: z.string(), sourcePath: z.string(), destPath: z.string() }).parse(raw);
    return fsService.move(input.rootId, input.sourcePath, input.destPath);
  });
  ipcMain.handle('fs:search', (_e, raw) => {
    const input = z.object({ rootId: z.string(), query: z.string(), limit: z.number().default(50) }).parse(raw);
    return fsService.searchFiles(input.rootId, input.query, input.limit);
  });

  // Git
  ipcMain.handle('git:status', (_e, raw) => gitService.status(z.object({ rootId: z.string() }).parse(raw).rootId));
  ipcMain.handle('git:init', (_e, raw) => gitService.init(z.object({ rootId: z.string() }).parse(raw).rootId));
  ipcMain.handle('git:branches', (_e, raw) => gitService.listBranches(z.object({ rootId: z.string() }).parse(raw).rootId));
  ipcMain.handle('git:createBranch', (_e, raw) => {
    const input = z.object({ rootId: z.string(), name: z.string().min(1), checkout: z.boolean().default(true) }).parse(raw);
    return gitService.createBranch(input.rootId, input.name, input.checkout);
  });
  ipcMain.handle('git:switchBranch', (_e, raw) => {
    const input = z.object({ rootId: z.string(), name: z.string().min(1) }).parse(raw);
    return gitService.switchBranch(input.rootId, input.name);
  });
  ipcMain.handle('git:pull', (_e, raw) => gitService.pull(z.object({ rootId: z.string() }).parse(raw).rootId));
  ipcMain.handle('git:push', (_e, raw) => {
    const input = z.object({ rootId: z.string(), force: z.boolean().default(false), confirmedForce: z.boolean().default(false) }).parse(raw);
    return gitService.push(input.rootId, input.force, input.confirmedForce);
  });
  ipcMain.handle('git:stash', (_e, raw) => {
    const input = z.object({ rootId: z.string(), message: z.string().optional() }).parse(raw);
    return gitService.stash(input.rootId, input.message);
  });
  ipcMain.handle('git:applyStash', (_e, raw) => gitService.applyStash(z.object({ rootId: z.string() }).parse(raw).rootId));
  ipcMain.handle('git:stage', async (_e, raw) => {
    const input = z.object({ rootId: z.string(), paths: z.array(z.string()).optional(), all: z.boolean().optional() }).parse(raw);
    if (input.all) await gitService.stageAll(input.rootId);
    else await gitService.stage(input.rootId, input.paths ?? []);
  });
  ipcMain.handle('git:unstage', async (_e, raw) => {
    const input = z.object({ rootId: z.string(), paths: z.array(z.string()).optional(), all: z.boolean().optional() }).parse(raw);
    if (input.all) await gitService.unstageAll(input.rootId);
    else await gitService.unstage(input.rootId, input.paths ?? []);
  });
  ipcMain.handle('git:commit', (_e, raw) => {
    const input = z.object({ rootId: z.string(), message: z.string().min(1) }).parse(raw);
    return gitService.commit(input.rootId, input.message);
  });
  ipcMain.handle('git:log', (_e, raw) => {
    const input = z.object({ rootId: z.string(), limit: z.number().default(20) }).parse(raw);
    return gitService.log(input.rootId, input.limit);
  });
  ipcMain.handle('git:diff', (_e, raw) => {
    const input = z.object({ rootId: z.string(), path: z.string().optional(), staged: z.boolean().default(false) }).parse(raw);
    return gitService.diff(input.rootId, input.path, input.staged);
  });

  // Approved terminal execution
  ipcMain.handle('terminal:run', (_e, raw) => {
    const input = z
      .object({
        rootId: z.string(),
        command: z.string().min(1),
        cwd: z.string().optional(),
        approved: z.boolean(),
      })
      .parse(raw);
    return terminalService.runCommand(input);
  });
  ipcMain.handle('terminal:stop', (_e, raw) => terminalService.stopSession(z.object({ sessionId: z.string() }).parse(raw).sessionId));
  ipcMain.handle('terminal:output', (_e, raw) => terminalService.getOutput(z.object({ sessionId: z.string() }).parse(raw).sessionId));
  ipcMain.handle('terminal:sessions', (_e, raw) => terminalService.listSessions(z.object({ rootId: z.string().optional() }).parse(raw ?? {}).rootId));

  // Live Preview
  ipcMain.handle('preview:detect', (_e, raw) => previewService.detectProject(z.object({ rootId: z.string() }).parse(raw).rootId));
  ipcMain.handle('preview:start', (_e, raw) => {
    const input = z.object({ rootId: z.string(), command: z.string().optional() }).parse(raw);
    return previewService.startServer(input.rootId, input.command);
  });
  ipcMain.handle('preview:restart', (_e, raw) => {
    const input = z.object({ rootId: z.string(), command: z.string().optional() }).parse(raw);
    return previewService.restartServer(input.rootId, input.command);
  });
  ipcMain.handle('preview:stop', (_e, raw) => previewService.stopServer(z.object({ rootId: z.string() }).parse(raw).rootId));
  ipcMain.handle('preview:status', (_e, raw) => previewService.getStatus(z.object({ rootId: z.string() }).parse(raw).rootId));

  // Local SQLite DB & DPAPI Credential Store (never returns decrypted keys to renderer)
  ipcMain.handle('db:health', () => ({
    ok: localDb.integrityCheck(),
    dbPath: localDb.dbPath,
    migrations: localDb.getAppliedMigrations(),
  }));
  ipcMain.handle('db:listProviders', () => localDb.listProviders().map(mapProviderRow));
  ipcMain.handle('db:saveProvider', (_e, raw) => {
    const input = z
      .object({
        id: z.string().optional(),
        name: z.string().min(1),
        type: z.string().min(1),
        baseUrl: z.string().optional().nullable(),
        apiKey: z.string().optional(),
        enabled: z.boolean().optional(),
        isDefault: z.boolean().optional(),
        defaultModel: z.string().optional().nullable(),
        models: z.array(z.string()).optional(),
      })
      .parse(raw);

    let credentialRef: string | undefined;
    let hasApiKey: boolean | undefined;
    if (input.apiKey && input.apiKey.trim()) {
      credentialRef = `provider:${input.name.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`;
      credentials.setSecret(credentialRef, input.apiKey.trim());
      hasApiKey = true;
    }

    const row = localDb.upsertProvider({
      id: input.id,
      name: input.name,
      type: input.type,
      baseUrl: input.baseUrl,
      credentialRef,
      hasApiKey,
      enabled: input.enabled,
      isDefault: input.isDefault,
      defaultModel: input.defaultModel,
      models: input.models,
    });
    return mapProviderRow(row);
  });
  ipcMain.handle('db:deleteProvider', (_e, raw) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(raw);
    const existing = localDb.listProviders().find((p) => p.id === id);
    if (existing?.credential_ref) {
      credentials.deleteSecret(existing.credential_ref);
    }
    localDb.deleteProvider(id);
  });
  ipcMain.handle('db:listConversations', (_e, raw) => {
    const { projectId } = z.object({ projectId: z.string().optional() }).parse(raw ?? {});
    return (localDb.listConversations(projectId) as Array<Record<string, unknown>>).map(mapConversationRow);
  });
  ipcMain.handle('db:createConversation', (_e, raw) => {
    const input = z
      .object({
        title: z.string().min(1),
        projectId: z.string().nullable().optional(),
        providerId: z.string().nullable().optional(),
        modelName: z.string().nullable().optional(),
      })
      .parse(raw);
    const row = localDb.createConversation(
      input.title,
      input.projectId ?? null,
      input.providerId ?? null,
      input.modelName ?? null,
    ) as Record<string, unknown>;
    return mapConversationRow(row);
  });
  ipcMain.handle('db:updateConversation', (_e, raw) => {
    const input = z
      .object({
        id: z.string().min(1),
        patch: z.object({
          title: z.string().min(1).optional(),
          providerId: z.string().nullable().optional(),
          modelName: z.string().nullable().optional(),
          archived: z.boolean().optional(),
        }),
      })
      .parse(raw);
    const row = localDb.updateConversation(input.id, input.patch) as Record<string, unknown> | null;
    return row ? mapConversationRow(row) : null;
  });
  ipcMain.handle('db:deleteConversation', (_e, raw) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(raw);
    localDb.deleteConversation(id);
  });
  ipcMain.handle('db:listMessages', (_e, raw) => {
    const { conversationId } = z.object({ conversationId: z.string().min(1) }).parse(raw);
    return (localDb.listMessages(conversationId) as Array<Record<string, unknown>>).map(mapMessageRow);
  });
  ipcMain.handle('db:listCheckpoints', () => localDb.listCheckpoints());
  ipcMain.handle('db:saveCheckpoint', (_e, raw) => {
    const input = z
      .object({
        label: z.string().min(1),
        files: z.array(z.object({ path: z.string(), existed: z.boolean(), content: z.string() })),
        projectId: z.string().optional(),
      })
      .parse(raw);
    return localDb.saveCheckpoint(input.label, input.files, input.projectId);
  });

  // AI provider operations using DPAPI-encrypted keys inside main process only
  ipcMain.handle('ai:testProvider', async (_e, raw) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(raw);
    const provider = localDb.listProviders().find((p) => p.id === id);
    if (!provider) throw new Error('Provider not found.');
    const apiKey = provider.credential_ref ? (credentials.getSecret(provider.credential_ref) ?? undefined) : undefined;
    const adapter = getProviderAdapter(provider.type as AIProviderType);
    try {
      const result = await adapter.testConnection({
        type: provider.type as AIProviderType,
        name: provider.name,
        baseUrl: provider.base_url ?? undefined,
        apiKey,
      });
      localDb.setProviderTestResult(provider.id, 'connected', null);
      const updated = localDb.listProviders().find((p) => p.id === provider.id)!;
      return { result, provider: mapProviderRow(updated) };
    } catch (err) {
      const msg = scrubSecrets(err instanceof Error ? err.message : 'Connection failed.');
      localDb.setProviderTestResult(provider.id, 'error', msg);
      throw new Error(msg);
    }
  });

  ipcMain.handle('ai:refreshModels', async (_e, raw) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(raw);
    const provider = localDb.listProviders().find((p) => p.id === id);
    if (!provider) throw new Error('Provider not found.');
    const apiKey = provider.credential_ref ? (credentials.getSecret(provider.credential_ref) ?? undefined) : undefined;
    const adapter = getProviderAdapter(provider.type as AIProviderType);
    const models = await adapter.listModels({
      type: provider.type as AIProviderType,
      name: provider.name,
      baseUrl: provider.base_url ?? undefined,
      apiKey,
    });
    const updated = localDb.upsertProvider({
      id: provider.id,
      name: provider.name,
      type: provider.type,
      models: models.map((m) => m.id),
      defaultModel: provider.default_model ?? models[0]?.id ?? null,
    });
    localDb.setProviderTestResult(provider.id, 'connected', null);
    return { models, provider: mapProviderRow(updated) };
  });

  ipcMain.handle('ai:abortStream', (_e, raw) => {
    const { requestId } = z.object({ requestId: z.string().min(1) }).parse(raw);
    const controller = activeAIStreams.get(requestId);
    if (controller) {
      controller.abort();
      activeAIStreams.delete(requestId);
    }
  });

  ipcMain.handle('ai:streamChat', async (_e, raw) => {
    const input = z
      .object({
        requestId: z.string().min(1),
        conversationId: z.string().min(1),
        providerId: z.string().min(1),
        model: z.string().min(1),
        message: z.string().min(1),
        mode: z.enum(['ask', 'plan', 'agent']).default('ask'),
        rootId: z.string().optional().nullable(),
        maxIterations: z.number().int().min(1).max(12).default(8),
        editMessageId: z.string().optional(),
        regenerate: z.boolean().optional(),
        attachments: z
          .array(
            z.object({
              path: z.string(),
              label: z.string().optional(),
              content: z.string().optional(),
              language: z.string().optional(),
            }),
          )
          .optional(),
      })
      .parse(raw);

    const provider = localDb.listProviders().find((p) => p.id === input.providerId);
    if (!provider || !provider.enabled) {
      sendEvent('ai:stream', {
        requestId: input.requestId,
        conversationId: input.conversationId,
        event: 'error',
        code: 'PROVIDER_UNAVAILABLE',
        message: 'AI provider not found or disabled.',
      });
      return;
    }

    const apiKey = provider.credential_ref ? (credentials.getSecret(provider.credential_ref) ?? undefined) : undefined;
    const conv = localDb.getConversation(input.conversationId) as Record<string, unknown> | undefined;
    if (!conv) {
      sendEvent('ai:stream', {
        requestId: input.requestId,
        conversationId: input.conversationId,
        event: 'error',
        code: 'CONVERSATION_NOT_FOUND',
        message: 'Conversation not found.',
      });
      return;
    }

    if (input.editMessageId) {
      localDb.truncateMessagesFrom(input.conversationId, input.editMessageId);
    } else if (input.regenerate) {
      localDb.deleteLastAssistantMessage(input.conversationId);
    }

    if (!input.regenerate) {
      const userRow = localDb.appendMessage({
        conversationId: input.conversationId,
        role: 'user',
        content: input.message,
        providerId: provider.id,
        modelName: input.model,
      }) as Record<string, unknown>;
      sendEvent('ai:stream', {
        requestId: input.requestId,
        conversationId: input.conversationId,
        event: 'user_message',
        message: mapMessageRow(userRow),
      });
    }

    const nextTitle =
      conv.title === 'New Conversation' && !input.regenerate
        ? input.message.slice(0, 60).trim() || 'New Conversation'
        : undefined;
    localDb.updateConversation(input.conversationId, {
      ...(nextTitle ? { title: nextTitle } : {}),
      providerId: provider.id,
      modelName: input.model,
    });

    // Resolve active workspace context (REAL folder on disk, never imaginary scratch.ts)
    const activeRoot =
      input.rootId
        ? registry.listRoots().find((r) => r.id === input.rootId)
        : registry.listRoots()[0];
    const effectiveRootId = activeRoot?.id ?? null;

    let workspaceListing = '';
    if (effectiveRootId) {
      try {
        const entries = await fsService.listDirectory(effectiveRootId, '', 2, false);
        const flatten = (nodes: typeof entries, prefix = ''): string[] => {
          const out: string[] = [];
          for (const n of nodes) {
            out.push(`${prefix}${n.type === 'directory' ? '[dir] ' : ''}${n.path}`);
            if (n.children) out.push(...flatten(n.children, prefix));
          }
          return out;
        };
        workspaceListing = flatten(entries).slice(0, 120).join('\n');
      } catch {
        workspaceListing = '';
      }
    }

    const modeInstructions =
      input.mode === 'agent'
        ? [
            'You are CodAryAI Autonomous Coding Agent operating on a REAL local project on disk.',
            'NEVER pretend to create files or only print hypothetical snippets when a workspace is open.',
            'To invoke a real workspace tool, emit one or more fenced tool_call JSON blocks like:',
            '```tool_call',
            '{"tool":"list_files","args":{"path":"","depth":2}}',
            '```',
            'Available tools:',
            '- list_files { path?: string, depth?: number }',
            '- read_file { path: string }',
            '- search_files { query: string, limit?: number }',
            '- create_directory { path: string }',
            '- create_file { path: string, content: string }',
            '- edit_file { path: string, content: string }',
            '- apply_patch { path: string, search: string, replace: string }',
            '- rename_file { oldPath: string, newPath: string }',
            '- delete_file { path: string, recursive?: boolean }',
            '- git_status {}',
            '- git_diff { path?: string, staged?: boolean }',
            '- git_log { limit?: number }',
            'Always inspect package.json and existing structure first, create real files/folders with tools, and ONLY when all work is done provide a concise final summary with NO tool_call blocks.',
          ].join('\n')
        : input.mode === 'plan'
          ? [
              'You are CodAryAI in PLAN mode (read-only).',
              'You may emit read-only tool_call blocks (list_files, read_file, search_files, git_status, git_diff, git_log) to inspect the REAL workspace before writing your plan.',
              'NEVER emit file-mutating tool calls in Plan mode.',
              'Finish with a clear, project-specific implementation plan listing exact files to create or modify.',
            ].join('\n')
          : [
              'You are CodAryAI in ASK mode (read-only).',
              'You may emit read-only tool_call blocks (list_files, read_file, search_files, git_status) to inspect the real workspace before answering.',
              'Never modify files in Ask mode.',
            ].join('\n');

    const workspaceContext = activeRoot
      ? `Active Workspace Folder: ${activeRoot.name} (${activeRoot.path})\nTop-level Project Structure:\n${workspaceListing || '(empty or unreadable)'}`
      : 'No workspace folder is currently open. Do NOT invent files; tell the user to click "Open Folder" in the Explorer first if file operations are needed.';

    const history = (localDb.listMessages(input.conversationId) as Array<Record<string, unknown>>).slice(-24);
    const contextBlocks = (input.attachments ?? [])
      .filter((a) => Boolean(a.content))
      .map((a) => `### Attached File: ${a.path}\n\`\`\`${a.language ?? ''}\n${a.content}\n\`\`\``)
      .join('\n\n');

    const chatMessages: AIChatMessage[] = [
      {
        role: 'system',
        content: `${modeInstructions}\n\n${workspaceContext}`,
      },
      ...history.map((m) => ({
        role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
        content: String(m.content ?? ''),
      })),
    ];
    if (contextBlocks && chatMessages.length > 1) {
      const lastIdx = chatMessages.length - 1;
      if (chatMessages[lastIdx].role === 'user') {
        chatMessages[lastIdx] = {
          ...chatMessages[lastIdx],
          content: `${contextBlocks}\n\n---\n\n${chatMessages[lastIdx].content}`,
        };
      }
    }

    const executeTool = async (
      toolName: string,
      args: Record<string, unknown>,
    ): Promise<{ ok: boolean; output: string }> => {
      const mutatingTools = new Set([
        'create_directory',
        'create_file',
        'write_file',
        'edit_file',
        'apply_patch',
        'rename_file',
        'move_file',
        'delete_file',
        'run_command',
      ]);

      if (input.mode !== 'agent' && mutatingTools.has(toolName)) {
        return {
          ok: false,
          output: `Blocked: "${toolName}" is not allowed in ${input.mode.toUpperCase()} mode (read-only).`,
        };
      }
      if (!effectiveRootId) {
        return {
          ok: false,
          output: 'No workspace folder is currently open. Ask the user to click Open Folder first.',
        };
      }

      const extractPath = (a: Record<string, unknown>, keys = ['path', 'file_path', 'filePath', 'filepath', 'dir_path', 'dirPath', 'directory', 'dir', 'target', 'name']): string => {
        for (const k of keys) {
          if (typeof a[k] === 'string' && a[k].trim()) {
            return a[k].trim();
          }
        }
        return '';
      };

      const extractContent = (a: Record<string, unknown>): string => {
        for (const k of ['content', 'code', 'text', 'data', 'body']) {
          if (typeof a[k] === 'string') {
            return a[k];
          }
        }
        return '';
      };

      const missingPathError = (expected = 'path') => ({
        ok: false,
        output: `Missing required "${expected}" argument for "${toolName}". Received keys: [${Object.keys(args).join(', ')}].`,
      });

      try {
        switch (toolName) {
          case 'list_files':
          case 'get_project_structure': {
            const p = extractPath(args);
            const depth = Math.min(4, Math.max(1, Number(args.depth ?? args.maxDepth ?? 2)));
            const entries = await fsService.listDirectory(effectiveRootId, p, depth, false);
            return { ok: true, output: JSON.stringify(entries, null, 2).slice(0, 12_000) };
          }
          case 'read_file': {
            const p = extractPath(args);
            if (!p) return missingPathError('path');
            const file = await fsService.readFile(effectiveRootId, p);
            return {
              ok: true,
              output: file.isBinary ? '(binary file)' : file.content.slice(0, 24_000),
            };
          }
          case 'search_files': {
            const q = String(args.query ?? args.pattern ?? args.search ?? '').trim();
            if (!q) return missingPathError('query');
            const limit = Math.min(100, Math.max(1, Number(args.limit ?? 30)));
            const res = await fsService.searchFiles(effectiveRootId, q, limit);
            return { ok: true, output: JSON.stringify(res, null, 2) };
          }
          case 'create_directory': {
            const p = extractPath(args);
            if (!p) return missingPathError('path');
            const res = await fsService.createDirectory(effectiveRootId, p);
            sendEvent('fs:change', { rootId: effectiveRootId, path: res.path, type: 'addDir', timestamp: new Date().toISOString() });
            return { ok: true, output: `Created directory: ${res.path}` };
          }
          case 'create_file':
          case 'write_file': {
            const p = extractPath(args);
            if (!p) return missingPathError('path');
            const content = extractContent(args);
            let existed = false;
            let originalContent = '';
            let baseMtimeMs: number | undefined;
            try {
              const prev = await fsService.readFile(effectiveRootId, p);
              existed = true;
              originalContent = prev.content;
              baseMtimeMs = prev.mtimeMs;
            } catch {
              existed = false;
            }
            const written = await fsService.writeFile(effectiveRootId, p, content);
            sendEvent('ai:stream', {
              requestId: input.requestId,
              conversationId: input.conversationId,
              event: 'staged_change',
              change: {
                rootId: effectiveRootId,
                path: written.path,
                action: existed ? 'edit' : 'create',
                originalContent,
                proposedContent: content,
                baseMtimeMs,
              },
            });
            sendEvent('fs:change', { rootId: effectiveRootId, path: written.path, type: existed ? 'change' : 'add', timestamp: new Date().toISOString(), mtimeMs: written.mtimeMs });
            return { ok: true, output: `${existed ? 'Updated' : 'Created'} file: ${written.path} (${written.size} bytes)` };
          }
          case 'edit_file': {
            const p = extractPath(args);
            if (!p) return missingPathError('path');
            const content = extractContent(args);
            const prev = await fsService.readFile(effectiveRootId, p);
            const written = await fsService.writeFile(effectiveRootId, p, content, prev.mtimeMs);
            sendEvent('ai:stream', {
              requestId: input.requestId,
              conversationId: input.conversationId,
              event: 'staged_change',
              change: {
                rootId: effectiveRootId,
                path: written.path,
                action: 'edit',
                originalContent: prev.content,
                proposedContent: content,
                baseMtimeMs: prev.mtimeMs,
              },
            });
            sendEvent('fs:change', { rootId: effectiveRootId, path: written.path, type: 'change', timestamp: new Date().toISOString(), mtimeMs: written.mtimeMs });
            return { ok: true, output: `Edited file: ${written.path} (${written.size} bytes)` };
          }
          case 'apply_patch': {
            const p = extractPath(args);
            if (!p) return missingPathError('path');
            const search = String(args.search ?? '');
            const replace = String(args.replace ?? '');
            const prev = await fsService.readFile(effectiveRootId, p);
            if (!prev.content.includes(search)) {
              return { ok: false, output: `Patch target snippet not found in ${p}` };
            }
            const nextContent = prev.content.replace(search, replace);
            const written = await fsService.writeFile(effectiveRootId, p, nextContent, prev.mtimeMs);
            sendEvent('ai:stream', {
              requestId: input.requestId,
              conversationId: input.conversationId,
              event: 'staged_change',
              change: {
                rootId: effectiveRootId,
                path: written.path,
                action: 'edit',
                originalContent: prev.content,
                proposedContent: nextContent,
                baseMtimeMs: prev.mtimeMs,
              },
            });
            return { ok: true, output: `Patched file: ${written.path}` };
          }
          case 'rename_file':
          case 'move_file': {
            const oldPath = String(args.oldPath ?? args.sourcePath ?? '');
            const newPath = String(args.newPath ?? args.destPath ?? '');
            const res = await fsService.rename(effectiveRootId, oldPath, newPath);
            return { ok: true, output: `Moved ${res.oldPath} -> ${res.newPath}` };
          }
          case 'delete_file': {
            return {
              ok: false,
              output: 'Automatic deletion blocked for safety. Ask the user to confirm deletion in the File Explorer.',
            };
          }
          case 'run_command': {
            const cmd = String(args.command ?? '');
            const safety = evaluateCommandSafety(cmd);
            if (!safety.allowed) {
              return { ok: false, output: `Blocked dangerous command: ${safety.reason}` };
            }
            return {
              ok: false,
              output: `Terminal execution requires explicit user approval. Suggest the user run: ${cmd}`,
            };
          }
          case 'git_status': {
            const st = await gitService.status(effectiveRootId);
            return { ok: true, output: JSON.stringify(st, null, 2) };
          }
          case 'git_diff': {
            const diff = await gitService.diff(
              effectiveRootId,
              typeof args.path === 'string' ? args.path : undefined,
              Boolean(args.staged),
            );
            return { ok: true, output: diff.slice(0, 12_000) || '(no diff)' };
          }
          case 'git_log': {
            const log = await gitService.log(effectiveRootId, Number(args.limit ?? 15));
            return { ok: true, output: JSON.stringify(log, null, 2) };
          }
          default:
            return { ok: false, output: `Unknown tool: ${toolName}` };
        }
      } catch (err) {
        return {
          ok: false,
          output: scrubSecrets(err instanceof Error ? err.message : String(err)),
        };
      }
    };

    const controller = new AbortController();
    activeAIStreams.set(input.requestId, controller);
    let finalAssistantText = '';
    const executedToolSummaries: string[] = [];
    let promptTokens: number | null = null;
    let completionTokens: number | null = null;
    const reqStartMs = Date.now();

    const logLine = (msg: string) => {
      try {
        const logFile = path.join(app.getPath('userData'), 'codary-ai.log');
        const safe = scrubSecrets(msg);
        fs.appendFileSync(logFile, `${new Date().toISOString()} ${safe}\n`);
      } catch {
        // ignore log write errors
      }
    };

    logLine(
      `[codary-ai] start requestId=${input.requestId} provider=${provider.type} model=${input.model} mode=${input.mode} rootId=${effectiveRootId ?? 'none'}`,
    );
    console.info(
      `[codary-ai] start requestId=${input.requestId} provider=${provider.type} model=${input.model} mode=${input.mode} rootId=${effectiveRootId ?? 'none'}`,
    );

    try {
      const adapter = getProviderAdapter(provider.type as AIProviderType);
      const maxRounds = input.mode === 'agent' ? input.maxIterations : input.mode === 'plan' ? 3 : 2;

      for (let round = 1; round <= maxRounds; round += 1) {
        if (controller.signal.aborted) break;
        logLine(`[codary-ai] round=${round}/${maxRounds} requestId=${input.requestId}`);
        console.info(`[codary-ai] round=${round}/${maxRounds} requestId=${input.requestId}`);

        sendEvent('ai:stream', {
          requestId: input.requestId,
          conversationId: input.conversationId,
          event: 'phase',
          phase: round === 1 ? 'inspecting_project' : input.mode === 'plan' ? 'planning_changes' : 'analyzing',
        });

        let roundText = '';
        for await (const chunk of adapter.streamMessage(
          {
            type: provider.type as AIProviderType,
            name: provider.name,
            baseUrl: provider.base_url ?? undefined,
            apiKey,
          },
          {
            model: input.model,
            messages: chatMessages,
            signal: controller.signal,
          },
        )) {
          if (controller.signal.aborted) break;
          if (chunk.type === 'delta' && chunk.text) {
            roundText += chunk.text;
            sendEvent('ai:stream', {
              requestId: input.requestId,
              conversationId: input.conversationId,
              event: 'delta',
              text: chunk.text,
            });
          } else if (chunk.type === 'usage' && chunk.usage) {
            promptTokens = (promptTokens ?? 0) + (chunk.usage.promptTokens ?? 0);
            completionTokens = (completionTokens ?? 0) + (chunk.usage.completionTokens ?? 0);
          }
        }

        finalAssistantText = roundText;
        if (controller.signal.aborted) break;

        const toolCalls = parseToolCallBlocks(roundText);
        if (toolCalls.length === 0) {
          break;
        }

        chatMessages.push({ role: 'assistant', content: roundText });
        const resultLines: string[] = [];

        for (const call of toolCalls) {
          if (controller.signal.aborted) break;
          const summary = typeof call.args.path === 'string'
            ? `${call.toolName} ${call.args.path}`
            : typeof call.args.query === 'string'
              ? `${call.toolName} "${call.args.query}"`
              : call.toolName;

          sendEvent('ai:stream', {
            requestId: input.requestId,
            conversationId: input.conversationId,
            event: 'tool_call',
            record: { id: call.id, toolName: call.toolName, status: 'running', summary },
          });

          const res = await executeTool(call.toolName, call.args);
          executedToolSummaries.push(`${summary}: ${res.ok ? 'ok' : 'error'}`);
          logLine(`[codary-ai] tool requestId=${input.requestId} name=${call.toolName} keys=[${Object.keys(call.args).join(',')}] ok=${res.ok} msg=${res.ok ? 'ok' : res.output.slice(0, 160)}`);
          console.info(
            `[codary-ai] tool requestId=${input.requestId} name=${call.toolName} ok=${res.ok}`,
          );

          sendEvent('ai:stream', {
            requestId: input.requestId,
            conversationId: input.conversationId,
            event: 'tool_result',
            record: {
              id: call.id,
              toolName: call.toolName,
              status: res.ok ? 'succeeded' : 'failed',
              summary: `${summary} (${res.ok ? 'ok' : 'error'})`,
            },
          });

          resultLines.push(
            `Tool "${call.toolName}" (${res.ok ? 'SUCCESS' : 'ERROR'}):\n${res.output}`,
          );
        }

        chatMessages.push({
          role: 'user',
          content: `Tool execution results:\n\n${resultLines.join('\n\n')}\n\nContinue with the next step, or if complete, provide a concise final summary with NO tool_call blocks.`,
        });
      }

      const textToPersist =
        finalAssistantText.trim() ||
        (executedToolSummaries.length > 0
          ? `Executed tools:\n${executedToolSummaries.map((s) => `- ${s}`).join('\n')}`
          : '');

      logLine(
        `[codary-ai] complete requestId=${input.requestId} durationMs=${Date.now() - reqStartMs} tools=${executedToolSummaries.length} aborted=${controller.signal.aborted}`,
      );
      console.info(
        `[codary-ai] complete requestId=${input.requestId} durationMs=${Date.now() - reqStartMs} tools=${executedToolSummaries.length} aborted=${controller.signal.aborted}`,
      );

      if (textToPersist) {
        const saved = localDb.appendMessage({
          conversationId: input.conversationId,
          role: 'assistant',
          content: textToPersist,
          providerId: provider.id,
          modelName: input.model,
          promptTokens,
          completionTokens,
        }) as Record<string, unknown>;
        sendEvent('ai:stream', {
          requestId: input.requestId,
          conversationId: input.conversationId,
          event: 'done',
          message: mapMessageRow(saved),
          aborted: controller.signal.aborted,
        });
      } else {
        sendEvent('ai:stream', {
          requestId: input.requestId,
          conversationId: input.conversationId,
          event: 'done',
          message: null,
          aborted: controller.signal.aborted,
        });
      }
    } catch (err) {
      const safeMsg = scrubSecrets(err instanceof Error ? err.message : 'Streaming failed.');
      logLine(`[codary-ai] error requestId=${input.requestId} durationMs=${Date.now() - reqStartMs} msg=${safeMsg}`);
      console.error(
        `[codary-ai] error requestId=${input.requestId} durationMs=${Date.now() - reqStartMs} msg=${safeMsg}`,
      );
      sendEvent('ai:stream', {
        requestId: input.requestId,
        conversationId: input.conversationId,
        event: 'error',
        code: 'STREAM_ERROR',
        message: safeMsg,
      });
    } finally {
      activeAIStreams.delete(input.requestId);
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#0d0f12',
    title: 'CodAryAI IDE',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const devUrl = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    const webIndex = app.isPackaged
      ? path.join(process.resourcesPath, 'web', 'index.html')
      : path.resolve(__dirname, '../../web/dist/index.html');
    void mainWindow.loadFile(webIndex);
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (devUrl && targetUrl.startsWith(devUrl)) return;
    if (targetUrl.startsWith('file://')) return;
    event.preventDefault();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData');
  localDb = new LocalDatabase(path.join(userDataDir, 'codary.db'));

  // In packaged production builds, strictly require OS-backed encryption (Windows DPAPI).
  // Fail closed rather than falling back to a local key file.
  const osCipher = safeStorage.isEncryptionAvailable()
    ? {
        isEncryptionAvailable: () => safeStorage.isEncryptionAvailable(),
        encryptString: (text: string) => safeStorage.encryptString(text),
        decryptString: (buf: Buffer) => safeStorage.decryptString(buf),
      }
    : app.isPackaged
      ? {
          isEncryptionAvailable: () => false,
          encryptString: () => {
            throw new Error('OS-backed credential encryption (Windows DPAPI) is unavailable.');
          },
          decryptString: () => {
            throw new Error('OS-backed credential encryption (Windows DPAPI) is unavailable.');
          },
        }
      : undefined;

  credentials = new CredentialStore(userDataDir, osCipher);

  registerIpcHandlers();
  createWindow();
});

app.on('before-quit', async () => {
  for (const controller of activeAIStreams.values()) {
    controller.abort();
  }
  activeAIStreams.clear();
  previewService.stopAll();
  terminalService.killAll();
  await watcherService.closeAll();
  localDb?.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
