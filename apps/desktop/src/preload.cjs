'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const ALLOWED_EVENTS = new Set(['fs:change', 'terminal:output', 'terminal:exit', 'ai:stream']);

const api = {
  isDesktop: true,
  platform: process.platform,
  dialog: {
    openFolder: () => ipcRenderer.invoke('dialog:openFolder'),
  },
  workspace: {
    register: (folderPath, name) => ipcRenderer.invoke('workspace:register', { path: folderPath, name }),
    list: () => ipcRenderer.invoke('workspace:list'),
    unregister: (rootId) => ipcRenderer.invoke('workspace:unregister', { rootId }),
  },
  fs: {
    list: (rootId, relPath = '', depth = 1) => ipcRenderer.invoke('fs:list', { rootId, path: relPath, depth }),
    read: (rootId, relPath) => ipcRenderer.invoke('fs:read', { rootId, path: relPath }),
    write: (rootId, relPath, content, expectedMtimeMs) =>
      ipcRenderer.invoke('fs:write', { rootId, path: relPath, content, expectedMtimeMs }),
    createFile: (rootId, relPath, content = '') =>
      ipcRenderer.invoke('fs:createFile', { rootId, path: relPath, content }),
    createDir: (rootId, relPath) => ipcRenderer.invoke('fs:createDir', { rootId, path: relPath }),
    rename: (rootId, oldPath, newPath) => ipcRenderer.invoke('fs:rename', { rootId, oldPath, newPath }),
    delete: (rootId, relPath, recursive = false) =>
      ipcRenderer.invoke('fs:delete', { rootId, path: relPath, recursive }),
    copy: (rootId, sourcePath, destPath) => ipcRenderer.invoke('fs:copy', { rootId, sourcePath, destPath }),
    move: (rootId, sourcePath, destPath) => ipcRenderer.invoke('fs:move', { rootId, sourcePath, destPath }),
    search: (rootId, query, limit = 50) => ipcRenderer.invoke('fs:search', { rootId, query, limit }),
  },
  git: {
    status: (rootId) => ipcRenderer.invoke('git:status', { rootId }),
    init: (rootId) => ipcRenderer.invoke('git:init', { rootId }),
    branches: (rootId) => ipcRenderer.invoke('git:branches', { rootId }),
    createBranch: (rootId, name, checkout = true) => ipcRenderer.invoke('git:createBranch', { rootId, name, checkout }),
    switchBranch: (rootId, name) => ipcRenderer.invoke('git:switchBranch', { rootId, name }),
    stage: (rootId, paths, all) => ipcRenderer.invoke('git:stage', { rootId, paths, all }),
    unstage: (rootId, paths, all) => ipcRenderer.invoke('git:unstage', { rootId, paths, all }),
    commit: (rootId, message) => ipcRenderer.invoke('git:commit', { rootId, message }),
    log: (rootId, limit = 20) => ipcRenderer.invoke('git:log', { rootId, limit }),
    diff: (rootId, filePath, staged = false) => ipcRenderer.invoke('git:diff', { rootId, path: filePath, staged }),
    pull: (rootId) => ipcRenderer.invoke('git:pull', { rootId }),
    push: (rootId, force = false, confirmedForce = false) =>
      ipcRenderer.invoke('git:push', { rootId, force, confirmedForce }),
    stash: (rootId, message) => ipcRenderer.invoke('git:stash', { rootId, message }),
    applyStash: (rootId) => ipcRenderer.invoke('git:applyStash', { rootId }),
  },
  terminal: {
    run: (input) => ipcRenderer.invoke('terminal:run', input),
    stop: (sessionId) => ipcRenderer.invoke('terminal:stop', { sessionId }),
    output: (sessionId) => ipcRenderer.invoke('terminal:output', { sessionId }),
    sessions: (rootId) => ipcRenderer.invoke('terminal:sessions', { rootId }),
  },
  preview: {
    detect: (rootId) => ipcRenderer.invoke('preview:detect', { rootId }),
    start: (rootId, command) => ipcRenderer.invoke('preview:start', { rootId, command }),
    restart: (rootId, command) => ipcRenderer.invoke('preview:restart', { rootId, command }),
    stop: (rootId) => ipcRenderer.invoke('preview:stop', { rootId }),
    status: (rootId) => ipcRenderer.invoke('preview:status', { rootId }),
  },
  db: {
    health: () => ipcRenderer.invoke('db:health'),
    listProviders: () => ipcRenderer.invoke('db:listProviders'),
    saveProvider: (input) => ipcRenderer.invoke('db:saveProvider', input),
    deleteProvider: (id) => ipcRenderer.invoke('db:deleteProvider', { id }),
    listConversations: (projectId) => ipcRenderer.invoke('db:listConversations', { projectId }),
    createConversation: (title, projectId, providerId, modelName) =>
      ipcRenderer.invoke('db:createConversation', { title, projectId, providerId, modelName }),
    updateConversation: (id, patch) => ipcRenderer.invoke('db:updateConversation', { id, patch }),
    deleteConversation: (id) => ipcRenderer.invoke('db:deleteConversation', { id }),
    listMessages: (conversationId) => ipcRenderer.invoke('db:listMessages', { conversationId }),
    listCheckpoints: () => ipcRenderer.invoke('db:listCheckpoints'),
    saveCheckpoint: (label, files, projectId) =>
      ipcRenderer.invoke('db:saveCheckpoint', { label, files, projectId }),
  },
  ai: {
    testProvider: (id) => ipcRenderer.invoke('ai:testProvider', { id }),
    refreshModels: (id) => ipcRenderer.invoke('ai:refreshModels', { id }),
    streamChat: (input) => ipcRenderer.invoke('ai:streamChat', input),
    abortStream: (requestId) => ipcRenderer.invoke('ai:abortStream', { requestId }),
  },
  on: (channel, listener) => {
    if (!ALLOWED_EVENTS.has(channel)) {
      throw new Error(`Disallowed IPC event channel: ${channel}`);
    }
    const wrapped = (_event, payload) => listener(payload);
    ipcRenderer.on(channel, wrapped);
    return () => {
      ipcRenderer.removeListener(channel, wrapped);
    };
  },
};

contextBridge.exposeInMainWorld('nexusDesktop', api);
