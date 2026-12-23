import { DiffEditor } from '@monaco-editor/react';
import { Check, CheckCheck, GitCompareArrows, History, RotateCcw, X, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { detectLanguageFromPath } from '@/lib/language';
import { useAgentStore } from '@/stores/agentStore';

export function DiffReviewPanel() {
  const {
    diffModalOpen,
    setDiffModalOpen,
    stagedDiffs,
    activeDiffId,
    setActiveDiffId,
    checkpoints,
    acceptDiff,
    rejectDiff,
    acceptAllDiffs,
    rejectAllDiffs,
    restoreCheckpoint,
  } = useAgentStore();

  if (!diffModalOpen) return null;

  const activeDiff = stagedDiffs.find((d) => d.id === activeDiffId) ?? stagedDiffs[0] ?? null;
  const pendingCount = stagedDiffs.filter((d) => d.status === 'pending').length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]">
      <div className="flex h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-md border border-nexus-border bg-nexus-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-nexus-border px-4 py-2.5">
          <div className="flex items-center gap-2">
            <GitCompareArrows className="h-4 w-4 text-nexus-accent" />
            <h2 className="text-sm font-semibold text-nexus-text">Diff Review & Checkpoints</h2>
            <Badge tone={pendingCount > 0 ? 'warn' : 'neutral'}>{pendingCount} pending</Badge>
          </div>
          <div className="flex items-center gap-1.5">
            {pendingCount > 0 && (
              <>
                <Button size="sm" variant="secondary" onClick={() => void acceptAllDiffs()}>
                  <CheckCheck className="h-3.5 w-3.5 text-emerald-400" />
                  Accept All
                </Button>
                <Button size="sm" variant="ghost" onClick={rejectAllDiffs}>
                  <XCircle className="h-3.5 w-3.5 text-red-400" />
                  Reject All
                </Button>
              </>
            )}
            <Button variant="ghost" size="icon" onClick={() => setDiffModalOpen(false)}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left sidebar: Staged files & Checkpoints */}
          <aside className="flex w-64 shrink-0 flex-col border-r border-nexus-border-subtle bg-nexus-surface">
            <div className="min-h-0 flex-1 overflow-y-auto p-2 space-y-1">
              <div className="px-1.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-nexus-dim">
                Staged Changes
              </div>
              {stagedDiffs.length === 0 ? (
                <p className="px-2 py-3 text-[11px] text-nexus-dim">No staged file changes yet.</p>
              ) : (
                stagedDiffs.map((diff) => (
                  <button
                    key={diff.id}
                    type="button"
                    onClick={() => setActiveDiffId(diff.id)}
                    className={`w-full rounded border px-2 py-1.5 text-left transition-colors ${
                      activeDiff?.id === diff.id
                        ? 'border-nexus-accent/40 bg-nexus-accent/10'
                        : 'border-transparent hover:bg-nexus-elevated'
                    }`}
                  >
                    <div className="truncate font-mono text-[11px] text-nexus-text">{diff.path}</div>
                    <div className="mt-0.5 flex items-center justify-between text-[10px]">
                      <span className="uppercase text-nexus-dim">{diff.action}</span>
                      <Badge
                        tone={
                          diff.status === 'accepted'
                            ? 'success'
                            : diff.status === 'conflict'
                              ? 'danger'
                              : diff.status === 'rejected'
                                ? 'neutral'
                                : 'warn'
                        }
                      >
                        {diff.status}
                      </Badge>
                    </div>
                  </button>
                ))
              )}

              <div className="mt-4 px-1.5 py-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-nexus-dim">
                <History className="h-3 w-3" /> Checkpoints
              </div>
              {checkpoints.length === 0 ? (
                <p className="px-2 py-2 text-[11px] text-nexus-dim">No checkpoints recorded yet.</p>
              ) : (
                checkpoints.map((cp) => (
                  <div
                    key={cp.id}
                    className="flex items-center justify-between gap-2 rounded border border-nexus-border-subtle bg-nexus-bg px-2 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[11px] text-nexus-text">{cp.label}</div>
                      <div className="text-[9px] text-nexus-dim">
                        {new Date(cp.createdAt).toLocaleTimeString()}
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-1.5 text-[10px]"
                      onClick={() => void restoreCheckpoint(cp.id)}
                      title="Restore checkpoint"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </Button>
                  </div>
                ))
              )}
            </div>
          </aside>

          {/* Right: Monaco Diff Editor */}
          <div className="flex min-w-0 flex-1 flex-col bg-nexus-bg">
            {activeDiff ? (
              <>
                <div className="flex items-center justify-between border-b border-nexus-border-subtle bg-nexus-surface px-3 py-1.5">
                  <span className="font-mono text-[11px] text-nexus-text">{activeDiff.path}</span>
                  {activeDiff.status === 'pending' && (
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        className="h-6 px-2 text-[10px]"
                        onClick={() => void acceptDiff(activeDiff.id)}
                      >
                        <Check className="h-3 w-3" /> Accept
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        className="h-6 px-2 text-[10px]"
                        onClick={() => rejectDiff(activeDiff.id)}
                      >
                        <X className="h-3 w-3" /> Reject
                      </Button>
                    </div>
                  )}
                </div>
                {activeDiff.error && (
                  <div className="border-b border-nexus-danger/30 bg-nexus-danger/10 px-3 py-1.5 text-[11px] text-red-300">
                    {activeDiff.error}
                  </div>
                )}
                <div className="min-h-0 flex-1">
                  <DiffEditor
                    height="100%"
                    theme="vs-dark"
                    language={detectLanguageFromPath(activeDiff.path)}
                    original={activeDiff.originalContent}
                    modified={activeDiff.proposedContent}
                    options={{
                      readOnly: true,
                      renderSideBySide: true,
                      automaticLayout: true,
                      fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
                      fontSize: 12,
                      minimap: { enabled: false },
                    }}
                  />
                </div>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center text-xs text-nexus-dim">
                Select a staged file change to inspect its diff.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
