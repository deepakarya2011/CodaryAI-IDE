export interface DesktopBridgeAPI {
  readonly isDesktop: true;
  readonly platform: string;
  dialog: {
    openFolder(): Promise<string | null>;
  };
  workspace: {
    register(folderPath: string, name?: string): Promise<{ id: string; name: string; path: string; addedAt: string }>;
    list(): Promise<Array<{ id: string; name: string; path: string; addedAt: string }>>;
    unregister(rootId: string): Promise<void>;
  };
  fs: {
    list(rootId: string, relPath?: string, depth?: number): Promise<unknown>;
    read(rootId: string, relPath: string): Promise<unknown>;
    write(rootId: string, relPath: string, content: string, expectedMtimeMs?: number): Promise<unknown>;
    createFile(rootId: string, relPath: string, content?: string): Promise<unknown>;
    createDir(rootId: string, relPath: string): Promise<unknown>;
    rename(rootId: string, oldPath: string, newPath: string): Promise<unknown>;
    delete(rootId: string, relPath: string, recursive?: boolean): Promise<unknown>;
    copy(rootId: string, sourcePath: string, destPath: string): Promise<unknown>;
    move(rootId: string, sourcePath: string, destPath: string): Promise<unknown>;
    search(rootId: string, query: string, limit?: number): Promise<unknown>;
  };
  git: {
    status(rootId: string): Promise<unknown>;
    init(rootId: string): Promise<unknown>;
    branches(rootId: string): Promise<unknown>;
    createBranch(rootId: string, name: string, checkout?: boolean): Promise<unknown>;
    switchBranch(rootId: string, name: string): Promise<unknown>;
    stage(rootId: string, paths?: string[], all?: boolean): Promise<unknown>;
    unstage(rootId: string, paths?: string[], all?: boolean): Promise<unknown>;
    commit(rootId: string, message: string): Promise<unknown>;
    log(rootId: string, limit?: number): Promise<unknown>;
    diff(rootId: string, filePath?: string, staged?: boolean): Promise<unknown>;
    pull(rootId: string): Promise<unknown>;
    push(rootId: string, force?: boolean, confirmedForce?: boolean): Promise<unknown>;
    stash(rootId: string, message?: string): Promise<unknown>;
    applyStash(rootId: string): Promise<unknown>;
  };
  terminal: {
    run(input: { rootId: string; command: string; cwd?: string; shell?: string; timeoutMs?: number; approved: boolean }): Promise<unknown>;
    stop(sessionId: string): Promise<unknown>;
    output(sessionId: string): Promise<unknown>;
    sessions(rootId?: string): Promise<unknown>;
  };
  preview: {
    detect(rootId: string): Promise<unknown>;
    start(rootId: string, command?: string): Promise<unknown>;
    restart(rootId: string, command?: string): Promise<unknown>;
    stop(rootId: string): Promise<unknown>;
    status(rootId: string): Promise<unknown>;
  };
  db: {
    health(): Promise<{ ok: boolean; dbPath: string; migrations: number[] }>;
    listProviders(): Promise<unknown>;
    saveProvider(input: unknown): Promise<unknown>;
    deleteProvider(id: string): Promise<void>;
    listConversations(projectId?: string): Promise<unknown>;
    createConversation(title: string, projectId?: string | null, providerId?: string | null, modelName?: string | null): Promise<unknown>;
    updateConversation(id: string, patch: { title?: string; providerId?: string | null; modelName?: string | null; archived?: boolean }): Promise<unknown>;
    deleteConversation(id: string): Promise<void>;
    listMessages(conversationId: string): Promise<unknown>;
    listCheckpoints(): Promise<unknown>;
    saveCheckpoint(label: string, files: Array<{ path: string; existed: boolean; content: string }>, projectId?: string): Promise<unknown>;
  };
  ai: {
    testProvider(id: string): Promise<unknown>;
    refreshModels(id: string): Promise<unknown>;
    streamChat(input: {
      requestId: string;
      conversationId: string;
      providerId: string;
      model: string;
      message: string;
      mode?: 'ask' | 'plan' | 'agent';
      rootId?: string | null;
      maxIterations?: number;
      editMessageId?: string;
      regenerate?: boolean;
      attachments?: Array<{ path: string; label?: string; content?: string; language?: string }>;
    }): Promise<void>;
    abortStream(requestId: string): Promise<void>;
  };
  on(channel: 'fs:change' | 'terminal:output' | 'terminal:exit' | 'ai:stream', listener: (payload: unknown) => void): () => void;
}

declare global {
  interface Window {
    nexusDesktop?: DesktopBridgeAPI;
  }
}

export function isDesktopApp(): boolean {
  return Boolean(typeof window !== 'undefined' && window.nexusDesktop?.isDesktop);
}

export function getDesktopApi(): DesktopBridgeAPI | null {
  return isDesktopApp() ? (window.nexusDesktop ?? null) : null;
}
