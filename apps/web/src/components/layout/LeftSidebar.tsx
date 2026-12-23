import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  Database,
  FolderOpen,
  FolderPlus,
  GitBranch,
  KeyRound,
  PlugZap,
  Plus,
  Puzzle,
  Search,
  Trash2,
} from 'lucide-react';
import { FileExplorer } from '@/components/explorer/FileExplorer';
import { SourceControlPanel } from '@/components/git/SourceControlPanel';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { api } from '@/lib/api';
import { getDesktopApi, isDesktopApp } from '@/lib/desktop';
import { useAIStore } from '@/stores/aiStore';
import { useAuthStore } from '@/stores/authStore';
import { useBridgeStore } from '@/stores/bridgeStore';
import { useEditorStore } from '@/stores/editorStore';
import { useUIStore } from '@/stores/uiStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';

export function LeftSidebar() {
  const {
    leftSidebarWidth,
    activeLeftView,
    setCreateProjectModalOpen,
  } = useUIStore();
  const { user, setAuthModalOpen } = useAuthStore();
  const {
    workspaces,
    activeWorkspaceId,
    setActiveWorkspaceId,
    activeProjectId,
    setActiveProjectId,
    setWorkspaces,
    setProjects,
  } = useWorkspaceStore();
  const { minimap, wordWrap, toggleMinimap, toggleWordWrap } = useEditorStore();
  const {
    connectionState,
    roots,
    activeRootId,
    setActiveRootId,
    registerFolder,
    unregisterFolder,
    autoSave,
    autoSaveDelayMs,
    setAutoSave,
    setAutoSaveDelayMs,
    disconnect,
  } = useBridgeStore();
  const { providers: aiProviders, setProviderManagerOpen } = useAIStore();
  const desktop = isDesktopApp();
  const queryClient = useQueryClient();

  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [projectSearch, setProjectSearch] = useState('');

  const workspacesQuery = useQuery({
    queryKey: ['workspaces'],
    queryFn: async () => {
      const data = await api.workspaces.list();
      setWorkspaces(data.workspaces);
      return data.workspaces;
    },
    enabled: Boolean(user),
  });

  const projectsQuery = useQuery({
    queryKey: ['projects', activeWorkspaceId, projectSearch],
    queryFn: async () => {
      const data = await api.projects.list({
        workspaceId: activeWorkspaceId ?? undefined,
        search: projectSearch || undefined,
      });
      setProjects(data.projects);
      return data.projects;
    },
    enabled: Boolean(user && activeWorkspaceId),
  });

  const createWorkspaceMutation = useMutation({
    mutationFn: (name: string) => api.workspaces.create({ name }),
    onSuccess: ({ workspace }) => {
      setNewWorkspaceName('');
      setActiveWorkspaceId(workspace.id);
      queryClient.invalidateQueries({ queryKey: ['workspaces'] });
    },
  });

  const deleteProjectMutation = useMutation({
    mutationFn: (id: string) => api.projects.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['workspaces'] });
    },
  });

  return (
    <aside
      style={{ width: leftSidebarWidth }}
      className="flex h-full shrink-0 flex-col border-r border-nexus-border-subtle bg-nexus-surface"
    >
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-nexus-border-subtle px-3">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-nexus-muted">
          {activeLeftView}
        </span>
        {activeLeftView === 'projects' && user && (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setCreateProjectModalOpen(true)}
            title="Create project"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {activeLeftView === 'projects' && (
          <div className="space-y-4">
            {desktop ? (
              <div className="space-y-3">
                <Button
                  size="sm"
                  className="w-full"
                  onClick={async () => {
                    const apiDesktop = getDesktopApi();
                    const picked = await apiDesktop?.dialog.openFolder();
                    if (picked) {
                      await registerFolder(picked);
                      useUIStore.getState().setLeftView('explorer');
                    }
                  }}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Open Folder
                </Button>

                {roots.length === 0 ? (
                  <div className="rounded border border-dashed border-nexus-border p-3 text-center">
                    <p className="text-[11px] text-nexus-muted">
                      No local folder open yet. Pick any project directory on your PC to start coding.
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-1">
                    {roots.map((r) => (
                      <li
                        key={r.id}
                        onClick={() => {
                          setActiveRootId(r.id);
                          useUIStore.getState().setLeftView('explorer');
                        }}
                        className={`group flex cursor-pointer items-center justify-between rounded border px-2.5 py-2 transition-colors ${
                          r.id === activeRootId
                            ? 'border-nexus-accent/40 bg-nexus-accent/10'
                            : 'border-transparent hover:border-nexus-border hover:bg-nexus-elevated/60'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-nexus-text">{r.name}</div>
                          <div className="truncate font-mono text-[10px] text-nexus-dim">{r.path}</div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void unregisterFolder(r.id);
                          }}
                          className="rounded p-1 text-nexus-dim opacity-0 transition-opacity hover:bg-nexus-danger/20 hover:text-nexus-danger group-hover:opacity-100"
                          title="Remove workspace"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : !user ? (
              <div className="space-y-3 rounded border border-nexus-border bg-nexus-bg p-3">
                <div className="flex items-center gap-2 text-xs font-medium text-nexus-text">
                  <Database className="h-3.5 w-3.5 text-nexus-accent" />
                  Persistence Optional
                </div>
                <p className="text-[11px] leading-relaxed text-nexus-muted">
                  Manual editing in the Monaco scratch buffer works immediately. Sign in to create and persist workspaces and projects in MongoDB.
                </p>
                <Button size="sm" className="w-full" onClick={() => setAuthModalOpen(true)}>
                  Sign in / Register
                </Button>
              </div>
            ) : (
              <>
                {/* Workspace selector */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-semibold uppercase tracking-wider text-nexus-dim">
                    Workspace
                  </label>
                  <select
                    value={activeWorkspaceId ?? ''}
                    onChange={(e) => setActiveWorkspaceId(e.target.value || null)}
                    className="h-8 w-full rounded border border-nexus-border bg-nexus-bg px-2 text-xs text-nexus-text focus:outline-none focus:ring-1 focus:ring-nexus-accent"
                  >
                    {workspaces.map((ws) => (
                      <option key={ws.id} value={ws.id}>
                        {ws.name} ({ws.projectCount ?? 0})
                      </option>
                    ))}
                  </select>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (newWorkspaceName.trim()) {
                        createWorkspaceMutation.mutate(newWorkspaceName.trim());
                      }
                    }}
                    className="flex gap-1.5 pt-1"
                  >
                    <Input
                      value={newWorkspaceName}
                      onChange={(e) => setNewWorkspaceName(e.target.value)}
                      placeholder="New workspace..."
                      className="h-7 text-[11px]"
                    />
                    <Button
                      type="submit"
                      variant="secondary"
                      size="icon"
                      disabled={!newWorkspaceName.trim() || createWorkspaceMutation.isPending}
                      title="Create workspace"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </form>
                </div>

                {/* Project search & list */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-nexus-dim">
                      Projects
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-1.5 text-[10px]"
                      onClick={() => setCreateProjectModalOpen(true)}
                    >
                      <Plus className="h-3 w-3" />
                      New
                    </Button>
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-nexus-dim" />
                    <Input
                      value={projectSearch}
                      onChange={(e) => setProjectSearch(e.target.value)}
                      placeholder="Filter projects..."
                      className="h-7 pl-7 text-[11px]"
                    />
                  </div>

                  {workspacesQuery.isError || projectsQuery.isError ? (
                    <div className="rounded border border-nexus-danger/30 bg-nexus-danger/10 p-2.5 text-[11px] text-red-300">
                      Unable to load projects from MongoDB. Check server status.
                    </div>
                  ) : projectsQuery.isLoading ? (
                    <div className="py-4 text-center text-[11px] text-nexus-dim">
                      Loading projects...
                    </div>
                  ) : (projectsQuery.data?.length ?? 0) === 0 ? (
                    <div className="rounded border border-dashed border-nexus-border p-3 text-center">
                      <FolderOpen className="mx-auto mb-1.5 h-4 w-4 text-nexus-dim" />
                      <p className="text-[11px] text-nexus-muted">No projects yet</p>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="mt-2"
                        onClick={() => setCreateProjectModalOpen(true)}
                      >
                        Create first project
                      </Button>
                    </div>
                  ) : (
                    <ul className="space-y-1">
                      {projectsQuery.data!.map((project) => {
                        const isActive = project.id === activeProjectId;
                        return (
                          <li
                            key={project.id}
                            onClick={() => setActiveProjectId(project.id)}
                            className={`group flex cursor-pointer items-start justify-between rounded border px-2.5 py-2 transition-colors ${
                              isActive
                                ? 'border-nexus-accent/40 bg-nexus-accent/10'
                                : 'border-transparent hover:border-nexus-border hover:bg-nexus-elevated/60'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="truncate text-xs font-medium text-nexus-text">
                                {project.name}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-nexus-dim">
                                <span>{project.framework ?? project.language}</span>
                                <span>•</span>
                                <span>{project.bridgeConnected ? 'Bridge' : 'Unlinked'}</span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteProjectMutation.mutate(project.id);
                              }}
                              className="rounded p-1 text-nexus-dim opacity-0 transition-opacity hover:bg-nexus-danger/20 hover:text-nexus-danger group-hover:opacity-100"
                              title="Delete project"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {activeLeftView === 'explorer' && <FileExplorer />}

        {activeLeftView === 'search' && (
          <DisconnectedPanel
            icon={<Search className="h-4 w-4 text-nexus-muted" />}
            title="Workspace Search"
            badge="Phase 2"
            description="Cross-file search requires an active Local Bridge workspace connection."
          />
        )}

        {activeLeftView === 'git' && <SourceControlPanel />}

        {activeLeftView === 'extensions' && (
          <DisconnectedPanel
            icon={<Puzzle className="h-4 w-4 text-nexus-muted" />}
            title="Extensions"
            badge="Planned"
            description="Sandboxed IDE extensions and tool packs will be configurable here."
          />
        )}

        {activeLeftView === 'agents' && (
          <DisconnectedPanel
            icon={<Bot className="h-4 w-4 text-nexus-muted" />}
            title="AI Coding Agents"
            badge="Phase 4"
            description="Autonomous agent sessions, tool execution approvals, and checkpoints activate once an AI provider and Local Bridge are connected."
          />
        )}

        {activeLeftView === 'settings' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-nexus-dim">
                Editor
              </h3>
              <label className="flex cursor-pointer items-center justify-between rounded border border-nexus-border bg-nexus-bg px-2.5 py-2 text-xs">
                <span>Minimap</span>
                <input
                  type="checkbox"
                  checked={minimap}
                  onChange={toggleMinimap}
                  className="accent-nexus-accent"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between rounded border border-nexus-border bg-nexus-bg px-2.5 py-2 text-xs">
                <span>Word Wrap</span>
                <input
                  type="checkbox"
                  checked={wordWrap}
                  onChange={toggleWordWrap}
                  className="accent-nexus-accent"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between rounded border border-nexus-border bg-nexus-bg px-2.5 py-2 text-xs">
                <span>Auto-Save</span>
                <input
                  type="checkbox"
                  checked={autoSave}
                  onChange={(e) => setAutoSave(e.target.checked)}
                  className="accent-nexus-accent"
                />
              </label>
              {autoSave && (
                <label className="block space-y-1 rounded border border-nexus-border bg-nexus-bg px-2.5 py-2 text-[11px]">
                  <span className="text-nexus-muted">Auto-Save Delay (ms)</span>
                  <Input
                    type="number"
                    min={300}
                    max={10000}
                    step={100}
                    value={autoSaveDelayMs}
                    onChange={(e) => setAutoSaveDelayMs(Number(e.target.value))}
                    className="h-7 font-mono text-[11px]"
                  />
                </label>
              )}
            </div>

            {!desktop && (
              <div className="space-y-2">
                <h3 className="text-[10px] font-semibold uppercase tracking-wider text-nexus-dim">
                  Local Bridge
                </h3>
                <div className="flex items-center justify-between rounded border border-nexus-border bg-nexus-bg px-2.5 py-2 text-xs">
                  <span className="flex items-center gap-1.5">
                    <PlugZap className="h-3.5 w-3.5 text-nexus-accent" />
                    Status
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Badge
                      tone={
                        connectionState === 'connected'
                          ? 'success'
                          : connectionState === 'reconnecting'
                            ? 'warn'
                            : 'danger'
                      }
                    >
                      {connectionState}
                    </Badge>
                    {connectionState === 'connected' && (
                      <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[10px]" onClick={disconnect}>
                        Disconnect
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-nexus-dim">
                AI Providers (BYOK)
              </h3>
              <div className="space-y-2 rounded border border-nexus-border bg-nexus-bg p-2.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-medium">
                    <KeyRound className="h-3.5 w-3.5 text-nexus-accent" />
                    {aiProviders.length > 0 ? `${aiProviders.length} configured` : 'No keys configured'}
                  </span>
                  <Badge tone={aiProviders.length > 0 ? 'success' : 'neutral'}>BYOK</Badge>
                </div>
                <p className="text-[11px] text-nexus-muted">
                  OpenAI, Anthropic, Gemini, OpenRouter, Groq, DeepSeek, Ollama, LM Studio, and custom endpoints encrypted with AES-256-GCM.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={() => setProviderManagerOpen(true)}
                >
                  Open Provider Manager
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

function DisconnectedPanel({
  icon,
  title,
  badge,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  badge: string;
  description: string;
}) {
  return (
    <div className="space-y-2 rounded border border-nexus-border bg-nexus-bg p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium text-nexus-text">
          {icon}
          <span>{title}</span>
        </div>
        <Badge tone="warn">{badge}</Badge>
      </div>
      <p className="text-[11px] leading-relaxed text-nexus-muted">{description}</p>
    </div>
  );
}
