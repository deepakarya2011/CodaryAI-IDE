import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ProviderManagerModal } from '@/components/ai/ProviderManagerModal';
import { AuthModal } from '@/components/auth/AuthModal';
import { CodeEditor } from '@/components/editor/CodeEditor';
import { DiffReviewPanel } from '@/components/editor/DiffReviewPanel';
import { PreviewPanel } from '@/components/preview/PreviewPanel';
import { CommandPalette } from '@/components/ui/CommandPalette';
import { ActivityBar } from '@/components/layout/ActivityBar';
import { BottomPanel } from '@/components/layout/BottomPanel';
import { LeftSidebar } from '@/components/layout/LeftSidebar';
import { RightSidebar } from '@/components/layout/RightSidebar';
import { StatusBar } from '@/components/layout/StatusBar';
import { TopBar } from '@/components/layout/TopBar';
import { ResizeHandle } from '@/components/ui/ResizeHandle';
import { CreateProjectModal } from '@/components/workspace/CreateProjectModal';
import { api } from '@/lib/api';
import { getDesktopApi } from '@/lib/desktop';
import { useAuthStore } from '@/stores/authStore';
import { useAgentStore } from '@/stores/agentStore';
import { subscribeToBridgeFileChanges, useBridgeStore } from '@/stores/bridgeStore';
import { useEditorStore } from '@/stores/editorStore';
import { useUIStore } from '@/stores/uiStore';

export function App() {
  const hydrate = useAuthStore((s) => s.hydrate);
  const {
    leftSidebarOpen,
    leftSidebarWidth,
    rightSidebarOpen,
    rightSidebarWidth,
    bottomPanelOpen,
    bottomPanelHeight,
    setLeftSidebarWidth,
    setRightSidebarWidth,
    setBottomPanelHeight,
    setCommandPaletteOpen,
    setLeftView,
    setPreviewOpen,
    toggleBottomPanel,
  } = useUIStore();

  useEffect(() => {
    hydrate();
    const desktop = getDesktopApi();
    if (desktop) {
      try {
        const lastPath = localStorage.getItem('nexus.desktop.lastRootPath');
        if (lastPath) {
          void desktop.workspace.register(lastPath).then((root) => {
            useBridgeStore.getState().setActiveRootId(root.id);
            void useBridgeStore.getState().refreshRoots();
          }).catch(() => {});
        }
      } catch {
        // ignore storage errors
      }
    }
  }, [hydrate]);

  // Global IDE keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      if (e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setCommandPaletteOpen(true);
      } else if (e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setLeftView('git');
      } else if (e.shiftKey && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        setPreviewOpen(true);
      } else if (e.key === '`') {
        e.preventDefault();
        toggleBottomPanel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandPaletteOpen, setLeftView, setPreviewOpen, toggleBottomPanel]);

  // Forward live Local Bridge / Electron IPC file watcher & terminal events
  useEffect(() => {
    const offBridge = subscribeToBridgeFileChanges((event) => {
      void useEditorStore
        .getState()
        .handleExternalFileEvent(event.rootId, event.path, event.type);
    });

    const desktop = getDesktopApi();
    if (!desktop) return offBridge;

    const offFs = desktop.on('fs:change', (payload) => {
      const event = payload as { rootId: string; path: string; type: string };
      void useEditorStore
        .getState()
        .handleExternalFileEvent(event.rootId, event.path, event.type);
    });
    const offOut = desktop.on('terminal:output', (payload) => {
      const event = payload as { chunk: string };
      useAgentStore.getState().appendTerminalOutput(event.chunk);
    });
    const offExit = desktop.on('terminal:exit', (payload) => {
      const event = payload as { status: string; exitCode: number | null };
      useAgentStore
        .getState()
        .appendTerminalOutput(`\n[nexus-terminal] Process ${event.status} (exit code: ${event.exitCode ?? 'n/a'}).\n`);
      useAgentStore.getState().setActiveTerminalSession(null, false);
    });

    return () => {
      offBridge();
      offFs();
      offOut();
      offExit();
    };
  }, []);

  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: () => api.health(),
    refetchInterval: 15_000,
    retry: 1,
  });

  const apiReachable = healthQuery.isSuccess;
  const dbStatus = healthQuery.data
    ? healthQuery.data.services.database.status
    : 'unreachable';

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-nexus-bg text-nexus-text">
      <TopBar dbStatus={dbStatus} />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <ActivityBar />

        {leftSidebarOpen && (
          <>
            <LeftSidebar />
            <ResizeHandle
              orientation="vertical"
              onResize={(delta) => setLeftSidebarWidth(leftSidebarWidth + delta)}
            />
          </>
        )}

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-hidden">
            <CodeEditor />
          </div>

          {bottomPanelOpen && (
            <>
              <ResizeHandle
                orientation="horizontal"
                onResize={(delta) => setBottomPanelHeight(bottomPanelHeight - delta)}
              />
              <BottomPanel />
            </>
          )}
        </main>

        {rightSidebarOpen && (
          <>
            <ResizeHandle
              orientation="vertical"
              onResize={(delta) => setRightSidebarWidth(rightSidebarWidth - delta)}
            />
            <RightSidebar />
          </>
        )}
      </div>

      <StatusBar dbStatus={dbStatus} apiReachable={apiReachable} />

      {!getDesktopApi() && <AuthModal />}
      <CreateProjectModal />
      <ProviderManagerModal />
      <DiffReviewPanel />
      <PreviewPanel />
      <CommandPalette />
    </div>
  );
}
