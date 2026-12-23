import { useMemo, useState } from 'react';
import { Command, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { useAgentStore } from '@/stores/agentStore';
import { useAIStore } from '@/stores/aiStore';
import { useEditorStore } from '@/stores/editorStore';
import { useUIStore } from '@/stores/uiStore';

interface PaletteAction {
  id: string;
  label: string;
  shortcut?: string;
  run: () => void;
}

export function CommandPalette() {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    setLeftView,
    setPreviewOpen,
    toggleBottomPanel,
    toggleLeftSidebar,
    toggleRightSidebar,
    setCreateProjectModalOpen,
  } = useUIStore();
  const { setProviderManagerOpen } = useAIStore();
  const { setDiffModalOpen } = useAgentStore();
  const { toggleMinimap, toggleWordWrap } = useEditorStore();

  const [query, setQuery] = useState('');

  const actions = useMemo<PaletteAction[]>(
    () => [
      { id: 'explorer', label: 'View: File Explorer', run: () => setLeftView('explorer') },
      { id: 'git', label: 'View: Source Control (Git)', shortcut: 'Ctrl+Shift+G', run: () => setLeftView('git') },
      { id: 'projects', label: 'View: Projects & Workspaces', run: () => setLeftView('projects') },
      { id: 'settings', label: 'View: Settings', run: () => setLeftView('settings') },
      { id: 'preview', label: 'Preview: Open Live Preview', shortcut: 'Ctrl+Shift+V', run: () => setPreviewOpen(true) },
      { id: 'terminal', label: 'View: Toggle Bottom Panel / Terminal', shortcut: 'Ctrl+`', run: toggleBottomPanel },
      { id: 'left-sb', label: 'View: Toggle Left Sidebar', run: toggleLeftSidebar },
      { id: 'right-sb', label: 'View: Toggle Right Sidebar', run: toggleRightSidebar },
      { id: 'providers', label: 'AI: Open BYOK Provider Manager', run: () => setProviderManagerOpen(true) },
      { id: 'diffs', label: 'Agent: Open Diff Review & Checkpoints', run: () => setDiffModalOpen(true) },
      { id: 'new-project', label: 'Project: Create New Project', run: () => setCreateProjectModalOpen(true) },
      { id: 'minimap', label: 'Editor: Toggle Minimap', run: toggleMinimap },
      { id: 'wrap', label: 'Editor: Toggle Word Wrap', run: toggleWordWrap },
    ],
    [
      setCreateProjectModalOpen,
      setDiffModalOpen,
      setLeftView,
      setPreviewOpen,
      setProviderManagerOpen,
      toggleBottomPanel,
      toggleLeftSidebar,
      toggleMinimap,
      toggleRightSidebar,
      toggleWordWrap,
    ],
  );

  if (!commandPaletteOpen) return null;

  const filtered = actions.filter((a) =>
    a.label.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-20 p-4 backdrop-blur-[1px]"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-md border border-nexus-border bg-nexus-panel shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-nexus-border px-3 py-2">
          <Search className="h-3.5 w-3.5 text-nexus-dim" />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command..."
            className="h-7 border-0 bg-transparent px-0 focus-visible:ring-0"
          />
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(false)}
            className="text-nexus-dim hover:text-nexus-text"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto p-1">
          {filtered.length === 0 ? (
            <p className="py-6 text-center text-xs text-nexus-dim">No matching commands.</p>
          ) : (
            filtered.map((action) => (
              <button
                key={action.id}
                type="button"
                onClick={() => {
                  setCommandPaletteOpen(false);
                  setQuery('');
                  action.run();
                }}
                className="flex w-full items-center justify-between rounded px-2.5 py-2 text-left text-xs text-nexus-text hover:bg-nexus-elevated"
              >
                <span className="flex items-center gap-2">
                  <Command className="h-3 w-3 text-nexus-dim" />
                  {action.label}
                </span>
                {action.shortcut && (
                  <span className="rounded border border-nexus-border bg-nexus-bg px-1.5 py-0.5 font-mono text-[10px] text-nexus-dim">
                    {action.shortcut}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
