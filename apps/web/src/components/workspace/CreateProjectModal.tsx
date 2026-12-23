import { useState, type FormEvent } from 'react';
import { PROJECT_TEMPLATE_CATALOG, type ProjectTemplate } from '@nexus/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FolderPlus, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { api, ApiClientError } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';
import { useUIStore } from '@/stores/uiStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';

export function CreateProjectModal() {
  const { createProjectModalOpen, setCreateProjectModalOpen } = useUIStore();
  const { activeWorkspaceId, setActiveProjectId } = useWorkspaceStore();
  const { user, setAuthModalOpen } = useAuthStore();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [template, setTemplate] = useState<ProjectTemplate>('react-vite-ts');
  const [localPath, setLocalPath] = useState('');
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => {
      if (!activeWorkspaceId) {
        throw new Error('Select or create a workspace first.');
      }
      return api.projects.create({
        workspaceId: activeWorkspaceId,
        name: name.trim(),
        description: description.trim() || undefined,
        template,
        localPath: localPath.trim() || undefined,
      });
    },
    onSuccess: ({ project }) => {
      setActiveProjectId(project.id);
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      setName('');
      setDescription('');
      setLocalPath('');
      setError(null);
      setCreateProjectModalOpen(false);
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : (err as Error).message);
    },
  });

  if (!createProjectModalOpen) return null;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!user) {
      setCreateProjectModalOpen(false);
      setAuthModalOpen(true);
      return;
    }
    setError(null);
    mutation.mutate();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-md rounded-md border border-nexus-border bg-nexus-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-nexus-border px-4 py-3">
          <div className="flex items-center gap-2">
            <FolderPlus className="h-4 w-4 text-nexus-accent" />
            <h2 className="text-sm font-semibold">New Project</h2>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setCreateProjectModalOpen(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 p-4">
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-nexus-muted">Project Name</span>
            <Input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="my-nexus-app"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-nexus-muted">Description</span>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional project summary"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-nexus-muted">Template</span>
            <div className="grid grid-cols-2 gap-1.5">
              {PROJECT_TEMPLATE_CATALOG.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTemplate(item.id)}
                  className={`rounded border px-2.5 py-2 text-left transition-colors ${
                    template === item.id
                      ? 'border-nexus-accent bg-nexus-accent/10 text-nexus-text'
                      : 'border-nexus-border bg-nexus-bg text-nexus-muted hover:border-nexus-dim'
                  }`}
                >
                  <div className="text-[11px] font-medium">{item.label}</div>
                  <div className="truncate text-[10px] text-nexus-dim">{item.framework}</div>
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-nexus-muted">
              Local Directory Path <span className="text-nexus-dim">(optional, Phase 2 Bridge)</span>
            </span>
            <Input
              value={localPath}
              onChange={(e) => setLocalPath(e.target.value)}
              placeholder="D:\Projects\my-app"
              className="font-mono text-[11px]"
            />
          </label>

          {error && (
            <div className="rounded border border-nexus-danger/30 bg-nexus-danger/10 px-2.5 py-2 text-[11px] text-red-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCreateProjectModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Creating...' : 'Create Project'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
