import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CredentialStore, LocalDatabase } from './index.js';

describe('@nexus/local-db', () => {
  let tempDir: string;
  let db: LocalDatabase;
  let creds: CredentialStore;

  beforeAll(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-local-db-'));
    db = new LocalDatabase(path.join(tempDir, 'codary.db'));
    creds = new CredentialStore(tempDir);
  });

  afterAll(async () => {
    db.close();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('runs migrations automatically and passes SQLite integrity check', () => {
    expect(db.getAppliedMigrations()).toContain(1);
    expect(db.integrityCheck()).toBe(true);
  });

  it('creates a backup copy of the SQLite database', async () => {
    const backupPath = path.join(tempDir, 'backups', 'codary-backup.db');
    db.backupTo(backupPath);
    const stat = await fs.stat(backupPath);
    expect(stat.size).toBeGreaterThan(0);
  });

  it('stores encrypted API keys in CredentialStore outside SQLite', async () => {
    const secret = 'sk-local-first-test-key-99999';
    creds.setSecret('prov-openai', secret);
    expect(creds.hasSecret('prov-openai')).toBe(true);
    expect(creds.getSecret('prov-openai')).toBe(secret);

    // Ensure vault file does NOT contain plaintext secret
    const vaultRaw = await fs.readFile(path.join(tempDir, 'credentials.vault'), 'utf8');
    expect(vaultRaw).not.toContain(secret);

    creds.deleteSecret('prov-openai');
    expect(creds.hasSecret('prov-openai')).toBe(false);
    expect(creds.getSecret('prov-openai')).toBeNull();
  });

  it('persists provider metadata, conversations, messages, and checkpoints', () => {
    const provider = db.upsertProvider({
      name: 'Local Ollama',
      type: 'ollama',
      baseUrl: 'http://127.0.0.1:11434',
      hasApiKey: false,
      isDefault: true,
      defaultModel: 'llama3.2',
      models: ['llama3.2'],
    });
    expect(provider.name).toBe('Local Ollama');
    expect(db.listProviders()).toHaveLength(1);

    const conv = db.createConversation('Offline Chat', null, provider.id, 'llama3.2') as { id: string };
    db.appendMessage({ conversationId: conv.id, role: 'user', content: 'Hello offline' });
    db.appendMessage({ conversationId: conv.id, role: 'assistant', content: 'Hi from SQLite!' });
    expect(db.listMessages(conv.id)).toHaveLength(2);

    db.saveCheckpoint('Before edit', [{ path: 'src/a.ts', existed: true, content: 'old' }]);
    expect(db.listCheckpoints()).toHaveLength(1);
  });

  it('renames conversations, sets provider test status, truncates for regenerate/edit, and deletes cleanly', () => {
    const prov = db.upsertProvider({ name: 'Test Prov', type: 'custom', baseUrl: 'http://127.0.0.1:9999/v1' });
    db.setProviderTestResult(prov.id, 'connected', null);
    expect(db.listProviders().find((p) => p.id === prov.id)?.last_test_status).toBe('connected');

    const conv = db.createConversation('Initial', null, prov.id, 'local-model') as { id: string };
    const renamed = db.updateConversation(conv.id, { title: 'Renamed Chat' }) as { title: string };
    expect(renamed.title).toBe('Renamed Chat');

    db.appendMessage({ conversationId: conv.id, role: 'user', content: 'Q1' });
    db.appendMessage({ conversationId: conv.id, role: 'assistant', content: 'A1' });
    db.deleteLastAssistantMessage(conv.id);
    expect(db.listMessages(conv.id)).toHaveLength(1);

    db.deleteConversation(conv.id);
    expect(db.getConversation(conv.id)).toBeUndefined();
    expect(db.listMessages(conv.id)).toHaveLength(0);
  });
});
