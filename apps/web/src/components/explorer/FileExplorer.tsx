import { useCallback, useEffect, useState, type FormEvent, type MouseEvent } from 'react';
import type { FileNodeDTO, FileSearchResultDTO } from '@nexus/shared';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  FilePlus,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Loader2,
  Pencil,
  PlugZap,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { bridgeApi, BridgeClientError } from '@/lib/bridgeClient';
import { getFileIconColor } from '@/lib/language';
import { getDesktopApi } from '@/lib/desktop';
import {
  subscribeToBridgeFileChanges,
  useBridgeStore,
} from '@/stores/bridgeStore';
import { useEditorStore } from '@/stores/editorStore';

type ActionDialog =
  | { kind: 'open-folder' }
  | { kind: 'create-file'; parentPath: string }
  | { kind: 'create-dir'; parentPath: string }
  | { kind: 'rename'; node: FileNodeDTO }
  | { kind: 'copy'; node: FileNodeDTO }
  | { kind: 'move'; node: FileNodeDTO }
  | { kind: 'delete'; node: FileNodeDTO };

interface ContextMenuState {
  x: number;
  y: number;
  node: FileNodeDTO;
}

function dirname(relPath: string): string {
  const idx = relPath.lastIndexOf('/');
  return idx === -1 ? '' : relPath.slice(0, idx);
}

function joinRel(parent: string, name: string): string {
  const cleanParent = parent.replace(/^\/+|\/+$/g, '');
  const cleanName = name.replace(/^\/+|\/+$/g, '');
  return cleanParent ? `${cleanParent}/${cleanName}` : cleanName;
}

export function FileExplorer() {
  const {
    url,
    token,
    connectionState,
    lastError,
    roots,
    activeRootId,
    setUrl,
    setToken,
    setActiveRootId,
    connect,
    registerFolder,
    unregisterFolder,
  } = useBridgeStore();

  const { openDiskFile, updateTabPath, closeTabsByPathPrefix } = useEditorStore();

  const [rootEntries, setRootEntries] = useState<FileNodeDTO[]>([]);
  const [childrenByPath, setChildrenByPath] = useState<Record<string, FileNodeDTO[]>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<FileSearchResultDTO[]>([]);
  const [searching, setSearching] = useState(false);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [dialog, setDialog] = useState<ActionDialog | null>(null);
  const [dialogInput, setDialogInput] = useState('');
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const loadDirectory = useCallback(
    async (dirPath = '') => {
      if (!activeRootId || connectionState !== 'connected') return;
      if (!dirPath) setLoading(true);
      setError(null);
      try {
        const res = await bridgeApi.fs.list(url, token, activeRootId, dirPath, 1);
        if (!dirPath) {
          setRootEntries(res.entries);
        } else {
          setChildrenByPath((prev) => ({ ...prev, [dirPath]: res.entries }));
        }
      } catch (err) {
        setError(err instanceof BridgeClientError ? err.message : 'Failed to list directory.');
      } finally {
        if (!dirPath) setLoading(false);
      }
    },
    [activeRootId, connectionState, token, url],
  );

  // Load root entries when active root changes
  useEffect(() => {
    setRootEntries([]);
    setChildrenByPath({});
    setExpanded({});
    if (activeRootId && connectionState === 'connected') {
      void loadDirectory('');
    }
  }, [activeRootId, connectionState, loadDirectory]);

  // Subscribe to live chokidar watcher events (both Bridge & Electron IPC)
  useEffect(() => {
    const handleChange = (event: { rootId: string; path: string }) => {
      if (event.rootId !== activeRootId) return;
      const parent = dirname(event.path);
      if (!parent) {
        void loadDirectory('');
      } else if (expanded[parent]) {
        void loadDirectory(parent);
      }
    };
    const offBridge = subscribeToBridgeFileChanges(handleChange);
    const desktop = getDesktopApi();
    const offDesktop = desktop
      ? desktop.on('fs:change', (raw) => handleChange(raw as { rootId: string; path: string }))
      : () => {};
    return () => {
      offBridge();
      offDesktop();
    };
  }, [activeRootId, expanded, loadDirectory]);

  // Dismiss context menu on click or escape
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [contextMenu]);

  // Debounced filename search
  useEffect(() => {
    if (!searchOpen || !searchQuery.trim() || !activeRootId || connectionState !== 'connected') {
      setSearchResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await bridgeApi.fs.search(url, token, activeRootId, searchQuery.trim(), 50);
        setSearchResults(res.results);
      } catch (err) {
        setError(err instanceof BridgeClientError ? err.message : 'Search failed.');
      } finally {
        setSearching(false);
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [activeRootId, connectionState, searchOpen, searchQuery, token, url]);

  const toggleFolder = async (node: FileNodeDTO) => {
    const next = !expanded[node.path];
    setExpanded((prev) => ({ ...prev, [node.path]: next }));
    if (next && !childrenByPath[node.path]) {
      await loadDirectory(node.path);
    }
  };

  const handleOpenFile = async (relPath: string) => {
    if (!activeRootId) return;
    setError(null);
    try {
      await openDiskFile(activeRootId, relPath);
    } catch (err) {
      setError(err instanceof BridgeClientError ? err.message : 'Failed to open file.');
    }
  };

  const openActionDialog = (next: ActionDialog) => {
    setContextMenu(null);
    setDialogError(null);
    setDialog(next);
    if (next.kind === 'rename' || next.kind === 'copy' || next.kind === 'move') {
      setDialogInput(next.node.path);
    } else if (next.kind === 'open-folder') {
      setDialogInput('');
    } else if (next.kind === 'create-file' || next.kind === 'create-dir') {
      setDialogInput('');
    }
  };

  const submitDialog = async (event: FormEvent) => {
    event.preventDefault();
    if (!dialog) return;
    setDialogBusy(true);
    setDialogError(null);

    try {
      if (dialog.kind === 'open-folder') {
        await registerFolder(dialogInput.trim());
        setDialog(null);
        return;
      }

      if (!activeRootId) throw new Error('No folder is open.');

      if (dialog.kind === 'create-file') {
        const targetPath = joinRel(dialog.parentPath, dialogInput.trim());
        await bridgeApi.fs.createFile(url, token, activeRootId, targetPath, '');
        await loadDirectory(dialog.parentPath);
        if (dialog.parentPath) setExpanded((p) => ({ ...p, [dialog.parentPath]: true }));
        await openDiskFile(activeRootId, targetPath);
      } else if (dialog.kind === 'create-dir') {
        const targetPath = joinRel(dialog.parentPath, dialogInput.trim());
        await bridgeApi.fs.createDir(url, token, activeRootId, targetPath);
        await loadDirectory(dialog.parentPath);
        if (dialog.parentPath) setExpanded((p) => ({ ...p, [dialog.parentPath]: true }));
      } else if (dialog.kind === 'rename') {
        const targetPath = dialogInput.trim();
        await bridgeApi.fs.rename(url, token, activeRootId, dialog.node.path, targetPath);
        updateTabPath(activeRootId, dialog.node.path, targetPath);
        await loadDirectory(dirname(dialog.node.path));
        if (dirname(targetPath) !== dirname(dialog.node.path)) {
          await loadDirectory(dirname(targetPath));
        }
      } else if (dialog.kind === 'copy') {
        const targetPath = dialogInput.trim();
        await bridgeApi.fs.copy(url, token, activeRootId, dialog.node.path, targetPath);
        await loadDirectory(dirname(targetPath));
      } else if (dialog.kind === 'move') {
        const targetPath = dialogInput.trim();
        await bridgeApi.fs.move(url, token, activeRootId, dialog.node.path, targetPath);
        updateTabPath(activeRootId, dialog.node.path, targetPath);
        await loadDirectory(dirname(dialog.node.path));
        await loadDirectory(dirname(targetPath));
      } else if (dialog.kind === 'delete') {
        await bridgeApi.fs.delete(
          url,
          token,
          activeRootId,
          dialog.node.path,
          dialog.node.type === 'directory',
        );
        closeTabsByPathPrefix(activeRootId, dialog.node.path);
        await loadDirectory(dirname(dialog.node.path));
      }

      setDialog(null);
    } catch (err) {
      setDialogError(
        err instanceof BridgeClientError ? err.message : (err as Error).message,
      );
    } finally {
      setDialogBusy(false);
    }
  };

  const handleContextMenu = (e: MouseEvent, node: FileNodeDTO) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, node });
  };

  const renderTree = (nodes: FileNodeDTO[], depth = 0) => {
    return nodes.map((node) => {
      const isDir = node.type === 'directory';
      const isOpen = Boolean(expanded[node.path]);
      const children = childrenByPath[node.path] ?? [];

      return (
        <div key={node.path}>
          <button
            type="button"
            onClick={() => (isDir ? void toggleFolder(node) : void handleOpenFile(node.path))}
            onContextMenu={(e) => handleContextMenu(e, node)}
            style={{ paddingLeft: `${8 + depth * 12}px` }}
            className="flex w-full items-center gap-1.5 rounded-sm py-1 pr-2 text-left text-[12px] text-nexus-text transition-colors hover:bg-nexus-elevated/70"
          >
            {isDir ? (
              isOpen ? (
                <ChevronDown className="h-3 w-3 shrink-0 text-nexus-dim" />
              ) : (
                <ChevronRight className="h-3 w-3 shrink-0 text-nexus-dim" />
              )
            ) : (
              <span className="w-3 shrink-0" />
            )}

            {isDir ? (
              isOpen ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400/90" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400/75" />
              )
            ) : (
              <FileCode2 className={`h-3.5 w-3.5 shrink-0 ${getFileIconColor(node.extension)}`} />
            )}

            <span className="truncate">{node.name}</span>
          </button>

          {isDir && isOpen && (
            <div>{renderTree(children, depth + 1)}</div>
          )}
        </div>
      );
    });
  };

  // Disconnected state — Bridge pairing UI (browser mode only; desktop uses native IPC)
  if (connectionState !== 'connected' && !getDesktopApi()) {
    return (
      <div className="space-y-3">
        <div className="space-y-2 rounded border border-nexus-border bg-nexus-bg p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-nexus-text">
              <PlugZap className="h-3.5 w-3.5 text-amber-400" />
              Local Bridge
            </span>
            <Badge tone={connectionState === 'reconnecting' ? 'warn' : 'danger'}>
              {connectionState === 'reconnecting' ? 'Reconnecting' : 'Disconnected'}
            </Badge>
          </div>
          <p className="text-[11px] leading-relaxed text-nexus-muted">
            Start the bridge with <code className="font-mono text-nexus-text">npm run dev:bridge</code> and paste the pairing token printed in its terminal.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void connect();
            }}
            className="space-y-2 pt-1"
          >
            <Input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="http://127.0.0.1:4001"
              className="h-7 font-mono text-[11px]"
            />
            <Input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste BRIDGE_TOKEN"
              className="h-7 font-mono text-[11px]"
            />
            {lastError && (
              <div className="rounded border border-nexus-danger/30 bg-nexus-danger/10 p-2 text-[10px] text-red-300">
                {lastError}
              </div>
            )}
            <Button type="submit" size="sm" className="w-full" disabled={connectionState === 'reconnecting'}>
              {connectionState === 'reconnecting' ? 'Connecting...' : 'Connect Local Bridge'}
            </Button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-2">
      {/* Toolbar & Open Folder */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-1">
          <Button
            variant="secondary"
            size="sm"
            className="flex-1 justify-start"
            onClick={async () => {
              const desktop = getDesktopApi();
              if (desktop) {
                const picked = await desktop.dialog.openFolder();
                if (picked) {
                  try {
                    await registerFolder(picked);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Failed to open folder.');
                  }
                }
                return;
              }
              openActionDialog({ kind: 'open-folder' });
            }}
          >
            <FolderOpen className="h-3.5 w-3.5 text-nexus-accent" />
            Open Folder
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={!activeRootId}
            onClick={() => openActionDialog({ kind: 'create-file', parentPath: '' })}
            title="New File"
          >
            <FilePlus className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={!activeRootId}
            onClick={() => openActionDialog({ kind: 'create-dir', parentPath: '' })}
            title="New Folder"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={!activeRootId}
            onClick={() => setSearchOpen((s) => !s)}
            title="Search Files"
          >
            <Search className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={!activeRootId}
            onClick={() => void loadDirectory('')}
            title="Refresh Explorer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>

        {/* Registered root selector */}
        {roots.length > 0 && (
          <div className="flex items-center gap-1">
            <select
              value={activeRootId ?? ''}
              onChange={(e) => setActiveRootId(e.target.value || null)}
              className="h-7 flex-1 rounded border border-nexus-border bg-nexus-bg px-2 text-[11px] text-nexus-text focus:outline-none focus:ring-1 focus:ring-nexus-accent"
            >
              {roots.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            {activeRootId && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => void unregisterFolder(activeRootId)}
                title="Remove folder from bridge allowlist"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        )}

        {/* Filename search bar */}
        {searchOpen && activeRootId && (
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-nexus-dim" />
            <Input
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search files by name..."
              className="h-7 pl-7 text-[11px]"
            />
          </div>
        )}
      </div>

      {error && (
        <div className="rounded border border-nexus-danger/30 bg-nexus-danger/10 px-2 py-1.5 text-[11px] text-red-300">
          {error}
        </div>
      )}

      {/* Main tree or search results */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!activeRootId ? (
          <div className="rounded border border-dashed border-nexus-border p-4 text-center">
            <FolderOpen className="mx-auto mb-1.5 h-5 w-5 text-nexus-dim" />
            <p className="text-[11px] text-nexus-muted">
              {getDesktopApi()
                ? 'Open a local folder from your PC to browse and edit files.'
                : 'Bridge connected. Open a local folder from your PC to browse and edit files.'}
            </p>
          </div>
        ) : searchOpen && searchQuery.trim() ? (
          searching ? (
            <div className="flex items-center justify-center gap-2 py-4 text-[11px] text-nexus-dim">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching...
            </div>
          ) : searchResults.length === 0 ? (
            <p className="py-4 text-center text-[11px] text-nexus-dim">No matching files found.</p>
          ) : (
            <div className="space-y-0.5">
              {searchResults.map((res) => (
                <button
                  key={res.path}
                  type="button"
                  onClick={() => {
                    if (res.type === 'file') void handleOpenFile(res.path);
                  }}
                  className="flex w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-[11px] hover:bg-nexus-elevated/70"
                >
                  {res.type === 'directory' ? (
                    <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
                  ) : (
                    <FileCode2 className={`h-3.5 w-3.5 shrink-0 ${getFileIconColor(res.extension)}`} />
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-nexus-text">{res.name}</div>
                    <div className="truncate font-mono text-[10px] text-nexus-dim">{res.path}</div>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : loading ? (
          <div className="flex items-center justify-center gap-2 py-4 text-[11px] text-nexus-dim">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading files...
          </div>
        ) : rootEntries.length === 0 ? (
          <p className="py-4 text-center text-[11px] text-nexus-dim">Folder is empty.</p>
        ) : (
          <div className="space-y-0.5">{renderTree(rootEntries)}</div>
        )}
      </div>

      {/* Right-click context menu */}
      {contextMenu && (
        <div
          style={{ top: contextMenu.y, left: contextMenu.x }}
          className="fixed z-50 min-w-[168px] rounded border border-nexus-border bg-nexus-panel py-1 shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.node.type === 'file' && (
            <MenuItem
              icon={<FileCode2 className="h-3.5 w-3.5" />}
              label="Open"
              onClick={() => {
                setContextMenu(null);
                void handleOpenFile(contextMenu.node.path);
              }}
            />
          )}
          {contextMenu.node.type === 'directory' && (
            <>
              <MenuItem
                icon={<FilePlus className="h-3.5 w-3.5" />}
                label="New File"
                onClick={() => openActionDialog({ kind: 'create-file', parentPath: contextMenu.node.path })}
              />
              <MenuItem
                icon={<FolderPlus className="h-3.5 w-3.5" />}
                label="New Folder"
                onClick={() => openActionDialog({ kind: 'create-dir', parentPath: contextMenu.node.path })}
              />
            </>
          )}
          <MenuItem
            icon={<Pencil className="h-3.5 w-3.5" />}
            label="Rename"
            onClick={() => openActionDialog({ kind: 'rename', node: contextMenu.node })}
          />
          <MenuItem
            icon={<Copy className="h-3.5 w-3.5" />}
            label="Copy To..."
            onClick={() => openActionDialog({ kind: 'copy', node: contextMenu.node })}
          />
          <MenuItem
            icon={<FolderInput className="h-3.5 w-3.5" />}
            label="Move To..."
            onClick={() => openActionDialog({ kind: 'move', node: contextMenu.node })}
          />
          <div className="my-1 border-t border-nexus-border-subtle" />
          <MenuItem
            icon={<Trash2 className="h-3.5 w-3.5 text-red-400" />}
            label="Delete"
            danger
            onClick={() => openActionDialog({ kind: 'delete', node: contextMenu.node })}
          />
        </div>
      )}

      {/* Action Modal (Open Folder / Create / Rename / Copy / Move / Delete Confirm) */}
      {dialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-sm rounded-md border border-nexus-border bg-nexus-panel shadow-2xl">
            <div className="flex items-center justify-between border-b border-nexus-border px-4 py-2.5">
              <h3 className="text-xs font-semibold text-nexus-text">
                {dialog.kind === 'open-folder'
                  ? 'Open Local Folder'
                  : dialog.kind === 'create-file'
                    ? 'Create File'
                    : dialog.kind === 'create-dir'
                      ? 'Create Folder'
                      : dialog.kind === 'rename'
                        ? 'Rename Entry'
                        : dialog.kind === 'copy'
                          ? 'Copy Entry'
                          : dialog.kind === 'move'
                            ? 'Move Entry'
                            : 'Confirm Delete'}
              </h3>
              <button
                type="button"
                onClick={() => setDialog(null)}
                className="text-nexus-dim hover:text-nexus-text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <form onSubmit={submitDialog} className="space-y-3 p-4">
              {dialog.kind === 'delete' ? (
                <p className="text-xs text-nexus-muted">
                  Permanently delete{' '}
                  <span className="font-mono text-nexus-text">{dialog.node.path}</span>
                  {dialog.node.type === 'directory' ? ' and all its contents' : ''}? This cannot be undone.
                </p>
              ) : (
                <label className="block space-y-1">
                  <span className="text-[11px] text-nexus-muted">
                    {dialog.kind === 'open-folder'
                      ? 'Absolute folder path on your PC'
                      : dialog.kind === 'create-file'
                        ? 'File name (relative to selected folder)'
                        : dialog.kind === 'create-dir'
                          ? 'Folder name'
                          : 'Destination path (relative to workspace root)'}
                  </span>
                  <Input
                    autoFocus
                    required
                    value={dialogInput}
                    onChange={(e) => setDialogInput(e.target.value)}
                    placeholder={
                      dialog.kind === 'open-folder'
                        ? 'D:\\Projects\\my-app'
                        : dialog.kind === 'create-file'
                          ? 'src/index.ts'
                          : dialog.kind === 'create-dir'
                            ? 'src/components'
                            : 'path/to/target'
                    }
                    className="font-mono text-[11px]"
                  />
                </label>
              )}

              {dialogError && (
                <div className="rounded border border-nexus-danger/30 bg-nexus-danger/10 px-2.5 py-1.5 text-[11px] text-red-300">
                  {dialogError}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => setDialog(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  variant={dialog.kind === 'delete' ? 'danger' : 'default'}
                  disabled={dialogBusy}
                >
                  {dialogBusy
                    ? 'Working...'
                    : dialog.kind === 'delete'
                      ? 'Delete'
                      : dialog.kind === 'open-folder'
                        ? 'Open Folder'
                        : 'Confirm'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  danger = false,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] transition-colors hover:bg-nexus-elevated ${
        danger ? 'text-red-400' : 'text-nexus-text'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
