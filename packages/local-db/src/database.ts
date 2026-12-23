import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_local_first_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        theme TEXT NOT NULL DEFAULT 'dark',
        font_size INTEGER NOT NULL DEFAULT 13,
        tab_size INTEGER NOT NULL DEFAULT 2,
        word_wrap INTEGER NOT NULL DEFAULT 0,
        minimap INTEGER NOT NULL DEFAULT 1,
        auto_save INTEGER NOT NULL DEFAULT 0,
        auto_save_delay_ms INTEGER NOT NULL DEFAULT 1200,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        description TEXT,
        active_project_id TEXT,
        layout_state TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        name TEXT NOT NULL,
        slug TEXT NOT NULL,
        description TEXT,
        template TEXT NOT NULL DEFAULT 'blank',
        local_path TEXT,
        language TEXT NOT NULL DEFAULT 'typescript',
        framework TEXT,
        git_branch TEXT,
        pinned INTEGER NOT NULL DEFAULT 0,
        last_opened_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_projects_workspace ON projects(workspace_id);
      CREATE INDEX IF NOT EXISTS idx_projects_last_opened ON projects(last_opened_at DESC);

      CREATE TABLE IF NOT EXISTS project_settings (
        project_id TEXT PRIMARY KEY,
        editor_json TEXT NOT NULL DEFAULT '{}',
        terminal_json TEXT NOT NULL DEFAULT '{}',
        ai_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      -- NOTE: API keys are NEVER stored in SQLite. Only credential_ref points to CredentialStore (DPAPI).
      CREATE TABLE IF NOT EXISTS ai_providers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL,
        base_url TEXT,
        credential_ref TEXT,
        has_api_key INTEGER NOT NULL DEFAULT 0,
        enabled INTEGER NOT NULL DEFAULT 1,
        is_default INTEGER NOT NULL DEFAULT 0,
        default_model TEXT,
        models_json TEXT NOT NULL DEFAULT '[]',
        last_tested_at TEXT,
        last_test_status TEXT NOT NULL DEFAULT 'untested',
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        title TEXT NOT NULL DEFAULT 'New Conversation',
        provider_id TEXT,
        model_name TEXT,
        archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_conversations_updated ON conversations(updated_at DESC);

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        provider_id TEXT,
        model_name TEXT,
        attachments_json TEXT NOT NULL DEFAULT '[]',
        prompt_tokens INTEGER,
        completion_tokens INTEGER,
        created_at TEXT NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at ASC);

      CREATE TABLE IF NOT EXISTS agent_sessions (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        mode TEXT NOT NULL DEFAULT 'agent',
        goal TEXT NOT NULL,
        plan_text TEXT,
        status TEXT NOT NULL DEFAULT 'idle',
        summary TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_tasks (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        sort_order INTEGER NOT NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES agent_sessions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS tool_executions (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        args_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL,
        output TEXT,
        error TEXT,
        duration_ms INTEGER,
        created_at TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES agent_sessions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS checkpoints (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        session_id TEXT,
        label TEXT NOT NULL,
        files_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS usage_metrics (
        id TEXT PRIMARY KEY,
        provider_id TEXT,
        model_name TEXT NOT NULL,
        operation TEXT NOT NULL,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        latency_ms INTEGER NOT NULL DEFAULT 0,
        success INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_usage_created ON usage_metrics(created_at DESC);
    `,
  },
];

export interface LocalProviderRow {
  id: string;
  name: string;
  type: string;
  base_url: string | null;
  credential_ref: string | null;
  has_api_key: number;
  enabled: number;
  is_default: number;
  default_model: string | null;
  models_json: string;
  last_tested_at: string | null;
  last_test_status: 'connected' | 'error' | 'untested';
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export class LocalDatabase {
  readonly dbPath: string;
  readonly db: DatabaseSync;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.runMigrations();
    this.ensureDefaultProfileAndWorkspace();
  }

  private runMigrations(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);

    const applied = new Set<number>(
      (this.db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
        (r) => r.version,
      ),
    );

    for (const migration of MIGRATIONS) {
      if (applied.has(migration.version)) continue;
      this.db.exec('BEGIN IMMEDIATE;');
      try {
        this.db.exec(migration.sql);
        this.db
          .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
          .run(migration.version, migration.name, new Date().toISOString());
        this.db.exec('COMMIT;');
      } catch (err) {
        this.db.exec('ROLLBACK;');
        throw err;
      }
    }
  }

  private ensureDefaultProfileAndWorkspace(): void {
    const now = new Date().toISOString();
    const profile = this.db.prepare('SELECT id FROM profiles LIMIT 1').get();
    if (!profile) {
      this.db
        .prepare('INSERT INTO profiles (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
        .run('local-default', 'Local Developer', now, now);
    }

    const ws = this.db.prepare('SELECT id FROM workspaces LIMIT 1').get();
    if (!ws) {
      this.db
        .prepare(
          'INSERT INTO workspaces (id, name, slug, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(
          'ws-default',
          'Default Workspace',
          'default-workspace',
          'Local-first CodAryAI workspace',
          now,
          now,
        );
    }
  }

  integrityCheck(): boolean {
    const row = this.db.prepare('PRAGMA integrity_check;').get() as { integrity_check?: string } | undefined;
    return row?.integrity_check === 'ok';
  }

  backupTo(targetPath: string): void {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.copyFileSync(this.dbPath, targetPath);
  }

  getAppliedMigrations(): number[] {
    return (
      this.db.prepare('SELECT version FROM schema_migrations ORDER BY version ASC').all() as Array<{
        version: number;
      }>
    ).map((r) => r.version);
  }

  // ---- Provider CRUD (metadata only — API keys live in CredentialStore) ----
  listProviders(): LocalProviderRow[] {
    return this.db
      .prepare('SELECT * FROM ai_providers ORDER BY is_default DESC, created_at ASC')
      .all() as unknown as LocalProviderRow[];
  }

  upsertProvider(input: {
    id?: string;
    name: string;
    type: string;
    baseUrl?: string | null;
    credentialRef?: string | null;
    hasApiKey?: boolean;
    enabled?: boolean;
    isDefault?: boolean;
    defaultModel?: string | null;
    models?: string[];
  }): LocalProviderRow {
    const now = new Date().toISOString();
    const id = input.id ?? `prov-${crypto.randomUUID().slice(0, 8)}`;

    if (input.isDefault) {
      this.db.prepare('UPDATE ai_providers SET is_default = 0').run();
    }

    const existing = this.db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(id) as
      | LocalProviderRow
      | undefined;

    if (existing) {
      this.db
        .prepare(
          `UPDATE ai_providers SET
            name = ?, base_url = ?, credential_ref = ?, has_api_key = ?,
            enabled = ?, is_default = ?, default_model = ?, models_json = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          input.name,
          input.baseUrl ?? existing.base_url,
          input.credentialRef !== undefined ? input.credentialRef : existing.credential_ref,
          input.hasApiKey !== undefined ? (input.hasApiKey ? 1 : 0) : existing.has_api_key,
          input.enabled !== undefined ? (input.enabled ? 1 : 0) : existing.enabled,
          input.isDefault !== undefined ? (input.isDefault ? 1 : 0) : existing.is_default,
          input.defaultModel !== undefined ? input.defaultModel : existing.default_model,
          input.models ? JSON.stringify(input.models) : existing.models_json,
          now,
          id,
        );
    } else {
      this.db
        .prepare(
          `INSERT INTO ai_providers
            (id, name, type, base_url, credential_ref, has_api_key, enabled, is_default, default_model, models_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.name,
          input.type,
          input.baseUrl ?? null,
          input.credentialRef ?? null,
          input.hasApiKey ? 1 : 0,
          input.enabled === false ? 0 : 1,
          input.isDefault ? 1 : 0,
          input.defaultModel ?? null,
          JSON.stringify(input.models ?? []),
          now,
          now,
        );
    }

    return this.db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(id) as unknown as LocalProviderRow;
  }

  deleteProvider(id: string): void {
    this.db.prepare('DELETE FROM ai_providers WHERE id = ?').run(id);
  }

  setProviderTestResult(id: string, status: 'connected' | 'error' | 'untested', error: string | null): void {
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE ai_providers SET last_tested_at = ?, last_test_status = ?, last_error = ?, updated_at = ? WHERE id = ?')
      .run(now, status, error, now, id);
  }

  // ---- Conversations & Messages ----
  listConversations(projectId?: string) {
    if (projectId) {
      return this.db
        .prepare('SELECT * FROM conversations WHERE archived = 0 AND project_id = ? ORDER BY updated_at DESC')
        .all(projectId);
    }
    return this.db
      .prepare('SELECT * FROM conversations WHERE archived = 0 ORDER BY updated_at DESC LIMIT 100')
      .all();
  }

  getConversation(id: string) {
    return this.db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
  }

  createConversation(title: string, projectId?: string | null, providerId?: string | null, modelName?: string | null) {
    const id = `conv-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO conversations (id, project_id, title, provider_id, model_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, projectId ?? null, title, providerId ?? null, modelName ?? null, now, now);
    return this.db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
  }

  updateConversation(id: string, patch: { title?: string; providerId?: string | null; modelName?: string | null; archived?: boolean }) {
    const existing = this.db.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as
      | { title: string; provider_id: string | null; model_name: string | null; archived: number }
      | undefined;
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE conversations SET title = ?, provider_id = ?, model_name = ?, archived = ?, updated_at = ? WHERE id = ?')
      .run(
        patch.title ?? existing.title,
        patch.providerId !== undefined ? patch.providerId : existing.provider_id,
        patch.modelName !== undefined ? patch.modelName : existing.model_name,
        patch.archived !== undefined ? (patch.archived ? 1 : 0) : existing.archived,
        now,
        id,
      );
    return this.db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
  }

  deleteConversation(id: string): void {
    this.db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(id);
    this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
  }

  truncateMessagesFrom(conversationId: string, messageId: string): void {
    const target = this.db
      .prepare('SELECT created_at FROM messages WHERE id = ? AND conversation_id = ?')
      .get(messageId, conversationId) as { created_at?: string } | undefined;
    if (target?.created_at) {
      this.db
        .prepare('DELETE FROM messages WHERE conversation_id = ? AND created_at >= ?')
        .run(conversationId, target.created_at);
    }
  }

  deleteLastAssistantMessage(conversationId: string): void {
    const last = this.db
      .prepare('SELECT id, role FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(conversationId) as { id: string; role: string } | undefined;
    if (last && last.role === 'assistant') {
      this.db.prepare('DELETE FROM messages WHERE id = ?').run(last.id);
    }
  }

  appendMessage(input: {
    conversationId: string;
    role: string;
    content: string;
    providerId?: string | null;
    modelName?: string | null;
    promptTokens?: number | null;
    completionTokens?: number | null;
  }) {
    const id = `msg-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO messages
          (id, conversation_id, role, content, provider_id, model_name, prompt_tokens, completion_tokens, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.conversationId,
        input.role,
        input.content,
        input.providerId ?? null,
        input.modelName ?? null,
        input.promptTokens ?? null,
        input.completionTokens ?? null,
        now,
      );
    this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, input.conversationId);
    return this.db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
  }

  listMessages(conversationId: string) {
    return this.db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
      .all(conversationId);
  }

  // ---- Checkpoints ----
  saveCheckpoint(label: string, files: Array<{ path: string; existed: boolean; content: string }>, projectId?: string) {
    const id = `cp-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare('INSERT INTO checkpoints (id, project_id, label, files_json, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, projectId ?? null, label, JSON.stringify(files), now);
    return { id, label, files, createdAt: now };
  }

  listCheckpoints() {
    return this.db.prepare('SELECT * FROM checkpoints ORDER BY created_at DESC LIMIT 50').all();
  }

  close(): void {
    this.db.close();
  }
}
