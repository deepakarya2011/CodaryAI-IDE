import { Bot, GitCompareArrows, ListTodo, MessageSquare, ShieldAlert } from 'lucide-react';
import { AIChatPanel } from '@/components/ai/AIChatPanel';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useAgentStore } from '@/stores/agentStore';
import { useAIStore } from '@/stores/aiStore';
import { useBridgeStore } from '@/stores/bridgeStore';
import { useEditorStore } from '@/stores/editorStore';
import { useUIStore, type RightTab } from '@/stores/uiStore';

const TABS: Array<{ id: RightTab; label: string; icon: typeof MessageSquare }> = [
  { id: 'agent', label: 'Agent', icon: Bot },
  { id: 'chat', label: 'Ask', icon: MessageSquare },
  { id: 'plan', label: 'Plan', icon: ListTodo },
];

export function RightSidebar() {
  const { rightSidebarWidth, activeRightTab, setRightTab } = useUIStore();
  const { providers, selectedProviderId } = useAIStore();
  const { setMode, stagedDiffs, checkpoints, timeline, setDiffModalOpen } = useAgentStore();
  const { roots, activeRootId } = useBridgeStore();
  const activeRoot = roots.find((r) => r.id === activeRootId) ?? null;

  const connected = providers.some((p) => p.enabled && p.id === selectedProviderId);
  const pendingDiffs = stagedDiffs.filter((d) => d.status === 'pending').length;

  const handleSelectTab = (tab: RightTab) => {
    setRightTab(tab);
    setMode(tab === 'chat' ? 'ask' : tab === 'plan' ? 'plan' : 'agent');
  };

  return (
    <aside
      style={{ width: rightSidebarWidth }}
      className="flex h-full shrink-0 flex-col border-l border-nexus-border-subtle bg-nexus-surface"
    >
      {/* Mode selector header */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-nexus-border-subtle px-2">
        <div className="flex items-center gap-1">
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = activeRightTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleSelectTab(id)}
                className={`flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-nexus-elevated text-nexus-text'
                    : 'text-nexus-muted hover:text-nexus-text'
                }`}
              >
                <Icon className="h-3 w-3" />
                {label}
              </button>
            );
          })}
        </div>
        <Badge tone={connected ? 'success' : 'neutral'}>
          {connected ? 'Ready' : 'No Provider'}
        </Badge>
      </div>

      {/* Mode safety bar + Diff Review shortcut */}
      <div className="flex items-center justify-between gap-1 border-b border-nexus-border-subtle bg-nexus-bg px-2.5 py-1.5 text-[10px]">
        <span className="flex min-w-0 items-center gap-1 truncate text-nexus-muted">
          <ShieldAlert className="h-3 w-3 shrink-0 text-nexus-accent" />
          <span className="truncate">
            {activeRightTab === 'agent'
              ? activeRoot
                ? `Agent • ${activeRoot.name}`
                : 'Agent • Open a folder first'
              : activeRightTab === 'plan'
                ? 'Plan • Read-only planning'
                : 'Ask • Read-only Q&A'}
          </span>
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="h-5 shrink-0 px-1.5 text-[10px]"
          onClick={() => setDiffModalOpen(true)}
          title="Open Diff Review & Checkpoints"
        >
          <GitCompareArrows className="h-3 w-3" />
          Diffs ({pendingDiffs})
        </Button>
      </div>

      {/* Main chat / agent view */}
      <AIChatPanel />

      {/* Tool execution timeline footer (shown only when real events exist) */}
      {(timeline.length > 0 || checkpoints.length > 0) && (
        <div className="max-h-28 shrink-0 overflow-y-auto border-t border-nexus-border-subtle bg-[#0b0d10] px-2.5 py-1.5 text-[10px]">
          <div className="mb-1 flex items-center justify-between text-nexus-dim">
            <span className="font-semibold uppercase tracking-wider">Execution Log</span>
            <span>{checkpoints.length} checkpoints</span>
          </div>
          {timeline.slice(-8).map((item) => {
            const pathMatch = item.summary.match(/^[a-z_]+\s+([^\s(]+)$/i);
            const maybePath = pathMatch?.[1];
            const clickable = Boolean(maybePath && activeRootId && item.status === 'succeeded' && item.toolName.includes('file'));
            return (
              <div key={item.id} className="flex items-center justify-between gap-2 py-0.5 font-mono">
                {clickable ? (
                  <button
                    type="button"
                    onClick={() => void useEditorStore.getState().openDiskFile(activeRootId!, maybePath!)}
                    className="truncate text-left text-nexus-accent hover:underline"
                    title={`Open ${maybePath}`}
                  >
                    {item.summary}
                  </button>
                ) : (
                  <span className="truncate text-nexus-muted">{item.summary || item.toolName}</span>
                )}
                <Badge
                  tone={
                    item.status === 'succeeded'
                      ? 'success'
                      : item.status === 'failed' || item.status === 'blocked'
                        ? 'danger'
                        : 'warn'
                  }
                >
                  {item.status}
                </Badge>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}
