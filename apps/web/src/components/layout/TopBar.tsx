import {
  ChevronDown,
  GitBranch,
  LogOut,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Play,
  Eye,
  Settings,
  Sparkles,
  User,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { isDesktopApp } from '@/lib/desktop';
import { useAIStore } from '@/stores/aiStore';
import { useAuthStore } from '@/stores/authStore';
import { useBridgeStore } from '@/stores/bridgeStore';
import { useUIStore } from '@/stores/uiStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';

export function TopBar({ dbStatus }: { dbStatus: 'connected' | 'connecting' | 'disconnected' | 'unreachable' }) {
  const { user, logout, setAuthModalOpen } = useAuthStore();
  const {
    toggleLeftSidebar,
    toggleRightSidebar,
    toggleBottomPanel,
    setLeftView,
    setPreviewOpen,
    leftSidebarOpen,
    rightSidebarOpen,
    bottomPanelOpen,
  } = useUIStore();
  const activeProject = useWorkspaceStore((s) => s.getActiveProject());
  const { connectionState, roots, activeRootId } = useBridgeStore();
  const { providers, selectedProviderId, selectedModel, setProviderManagerOpen } = useAIStore();
  const selectedProvider = providers.find((p) => p.id === selectedProviderId) ?? null;
  const activeRoot = roots.find((r) => r.id === activeRootId) ?? null;
  const desktop = isDesktopApp();

  return (
    <header className="flex h-11 shrink-0 items-center justify-between border-b border-nexus-border bg-nexus-surface px-3">
      {/* Left: Brand & Project */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded border border-nexus-accent/40 bg-nexus-accent/15 font-mono text-xs font-bold text-nexus-accent">
            N
          </div>
          <span className="text-xs font-semibold tracking-wide text-nexus-text">NEXUS</span>
        </div>

        <span className="text-nexus-border">/</span>

        <span className="max-w-[180px] truncate text-xs font-medium text-nexus-text">
          {activeRoot ? activeRoot.name : activeProject ? activeProject.name : 'No folder open'}
        </span>

        <div className="hidden items-center gap-1 rounded border border-nexus-border-subtle bg-nexus-bg px-2 py-0.5 text-[11px] text-nexus-muted sm:flex">
          <GitBranch className="h-3 w-3 text-nexus-dim" />
          <span className="font-mono">{activeProject?.gitBranch ?? 'detached'}</span>
        </div>
      </div>

      {/* Center: AI Provider status (disconnected by default - BYOK) */}
      <div className="hidden items-center gap-2 md:flex">
        <button
          type="button"
          onClick={() => setProviderManagerOpen(true)}
          className="flex items-center gap-2 rounded border border-nexus-border bg-nexus-bg px-2.5 py-1 text-[11px] text-nexus-muted transition-colors hover:border-nexus-dim hover:text-nexus-text"
          title="Configure BYOK AI Providers"
        >
          <Sparkles className={`h-3 w-3 ${selectedProvider ? 'text-nexus-accent' : 'text-nexus-dim'}`} />
          <span>{selectedProvider ? `${selectedProvider.name}${selectedModel ? ` / ${selectedModel}` : ''}` : 'No AI Provider'}</span>
          <Badge tone={selectedProvider ? 'accent' : 'neutral'}>
            {selectedProvider ? 'BYOK' : 'Manual Mode'}
          </Badge>
          <ChevronDown className="h-3 w-3 text-nexus-dim" />
        </button>

        {!desktop && (
          <Badge
            tone={
              connectionState === 'connected'
                ? 'success'
                : connectionState === 'reconnecting'
                  ? 'warn'
                  : 'danger'
            }
          >
            Bridge: {connectionState}
          </Badge>
        )}

        {!desktop && dbStatus !== 'connected' && (
          <Badge tone={dbStatus === 'unreachable' ? 'danger' : 'warn'}>
            DB: {dbStatus}
          </Badge>
        )}
      </div>

      {/* Right: Actions, Layout Toggles, Profile */}
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="sm" disabled title="Available once Local Bridge connects in Phase 2">
          <Play className="h-3 w-3" />
          <span className="hidden lg:inline">Run</span>
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setPreviewOpen(true)} title="Open Live Preview (Ctrl+Shift+V)">
          <Eye className="h-3 w-3" />
          <span className="hidden lg:inline">Preview</span>
        </Button>

        <div className="mx-1 h-4 w-px bg-nexus-border" />

        <Button
          variant="ghost"
          size="icon"
          onClick={toggleLeftSidebar}
          className={leftSidebarOpen ? 'text-nexus-text' : ''}
          title="Toggle Left Sidebar"
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={toggleBottomPanel}
          className={bottomPanelOpen ? 'text-nexus-text' : ''}
          title="Toggle Bottom Panel"
        >
          <PanelBottom className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={toggleRightSidebar}
          className={rightSidebarOpen ? 'text-nexus-text' : ''}
          title="Toggle Right Sidebar"
        >
          <PanelRight className="h-3.5 w-3.5" />
        </Button>

        <Button
          variant="ghost"
          size="icon"
          onClick={() => setLeftView('settings')}
          title="Settings"
        >
          <Settings className="h-3.5 w-3.5" />
        </Button>

        {!desktop && (
          <>
            <div className="mx-1 h-4 w-px bg-nexus-border" />
            {user ? (
              <div className="flex items-center gap-1.5">
                <span className="hidden max-w-[100px] truncate text-[11px] text-nexus-muted sm:inline">
                  {user.name}
                </span>
                <Button variant="ghost" size="icon" onClick={logout} title="Sign out">
                  <LogOut className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => setAuthModalOpen(true)}>
                <User className="h-3 w-3" />
                Sign in
              </Button>
            )}
          </>
        )}
      </div>
    </header>
  );
}
