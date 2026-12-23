import {
  Bot,
  Files,
  FolderKanban,
  GitBranch,
  Puzzle,
  Search,
  Settings,
} from 'lucide-react';
import { useUIStore, type LeftView } from '@/stores/uiStore';

const ITEMS: Array<{ id: LeftView; label: string; icon: typeof Files }> = [
  { id: 'projects', label: 'Projects & Workspaces', icon: FolderKanban },
  { id: 'explorer', label: 'File Explorer', icon: Files },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'git', label: 'Source Control (Git)', icon: GitBranch },
  { id: 'extensions', label: 'Extensions', icon: Puzzle },
  { id: 'agents', label: 'AI Agents', icon: Bot },
];

export function ActivityBar() {
  const { activeLeftView, leftSidebarOpen, setLeftView } = useUIStore();

  return (
    <nav className="flex w-11 shrink-0 flex-col items-center justify-between border-r border-nexus-border-subtle bg-[#0f1216] py-2">
      <div className="flex flex-col items-center gap-1">
        {ITEMS.map(({ id, label, icon: Icon }) => {
          const active = leftSidebarOpen && activeLeftView === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setLeftView(id)}
              title={label}
              className={`relative flex h-9 w-9 items-center justify-center rounded transition-colors ${
                active
                  ? 'bg-nexus-elevated text-nexus-text'
                  : 'text-nexus-dim hover:bg-nexus-elevated/50 hover:text-nexus-muted'
              }`}
            >
              {active && (
                <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-nexus-accent" />
              )}
              <Icon className="h-4 w-4" />
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => setLeftView('settings')}
        title="Settings"
        className={`flex h-9 w-9 items-center justify-center rounded transition-colors ${
          leftSidebarOpen && activeLeftView === 'settings'
            ? 'bg-nexus-elevated text-nexus-text'
            : 'text-nexus-dim hover:bg-nexus-elevated/50 hover:text-nexus-muted'
        }`}
      >
        <Settings className="h-4 w-4" />
      </button>
    </nav>
  );
}
