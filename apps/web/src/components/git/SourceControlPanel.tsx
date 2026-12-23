import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  GitBranch,
  History,
  Minus,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { bridgeApi, BridgeClientError } from '@/lib/bridgeClient';
import { useBridgeStore } from '@/stores/bridgeStore';

export function SourceControlPanel() {
  const { url, token, connectionState, activeRootId } = useBridgeStore();
  const [isRepo, setIsRepo] = useState(false);
  const [branch, setBranch] = useState('');
  const [ahead, setAhead] = useState(0);
  const [behind, setBehind] = useState(0);
  const [files, setFiles] = useState<
    Array<{ path: string; indexStatus: string; worktreeStatus: string; category: string }>
  >([]);
  const [branches, setBranches] = useState<Array<{ name: string; current: boolean }>>([]);
  const [commits, setCommits] = useState<Array<{ hash: string; shortHash: string; author: string; date: string; message: string }>>([]);
  const [commitMsg, setCommitMsg] = useState('');
  const [diffText, setDiffText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (connectionState !== 'connected' || !activeRootId) return;
    setError(null);
    try {
      const st = await bridgeApi.git.status(url, token, activeRootId);
      setIsRepo(st.isRepo);
      setBranch(st.branch);
      setAhead(st.ahead);
      setBehind(st.behind);
      setFiles(st.files);
      if (st.isRepo) {
        const [br, lg] = await Promise.all([
          bridgeApi.git.branches(url, token, activeRootId),
          bridgeApi.git.log(url, token, activeRootId, 10),
        ]);
        setBranches(br.branches);
        setCommits(lg.commits);
      }
    } catch (err) {
      setError(err instanceof BridgeClientError ? err.message : 'Failed to load Git status.');
    }
  }, [activeRootId, connectionState, token, url]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (connectionState !== 'connected' || !activeRootId) {
    return (
      <div className="rounded border border-nexus-border bg-nexus-bg p-3 text-[11px] text-nexus-muted">
        Connect the Local Bridge and open a local folder to manage Git repositories.
      </div>
    );
  }

  if (!isRepo) {
    return (
      <div className="space-y-2.5 rounded border border-nexus-border bg-nexus-bg p-3">
        <p className="text-[11px] text-nexus-muted">This folder is not a Git repository yet.</p>
        <Button
          size="sm"
          className="w-full"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await bridgeApi.git.init(url, token, activeRootId);
              await refresh();
            } finally {
              setBusy(false);
            }
          }}
        >
          Initialize Repository
        </Button>
      </div>
    );
  }

  const staged = files.filter((f) => f.indexStatus !== ' ' && f.indexStatus !== '?');
  const unstaged = files.filter((f) => f.worktreeStatus !== ' ' || f.category === 'untracked');

  const runAction = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (err) {
      setError(err instanceof BridgeClientError ? err.message : 'Git action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 text-xs">
      {/* Branch bar */}
      <div className="flex items-center gap-1">
        <GitBranch className="h-3.5 w-3.5 shrink-0 text-nexus-accent" />
        <select
          value={branch}
          onChange={(e) => void runAction(() => bridgeApi.git.switchBranch(url, token, activeRootId, e.target.value))}
          className="h-7 min-w-0 flex-1 rounded border border-nexus-border bg-nexus-bg px-1.5 text-[11px] text-nexus-text"
        >
          {branches.map((b) => (
            <option key={b.name} value={b.name}>
              {b.name}
            </option>
          ))}
        </select>
        <Button
          variant="ghost"
          size="icon"
          title="New Branch"
          onClick={() => {
            const name = window.prompt('New branch name:');
            if (name?.trim()) void runAction(() => bridgeApi.git.createBranch(url, token, activeRootId, name.trim()));
          }}
        >
          <Plus className="h-3.5 w-3.5" />
        </Button>
        <Button variant="ghost" size="icon" onClick={() => void refresh()} title="Refresh Git">
          <RefreshCw className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Sync buttons */}
      <div className="flex items-center gap-1">
        <Button
          variant="secondary"
          size="sm"
          className="h-6 flex-1 text-[10px]"
          disabled={busy}
          onClick={() => void runAction(() => bridgeApi.git.pull(url, token, activeRootId))}
        >
          <ArrowDownToLine className="h-3 w-3" /> Pull {behind > 0 ? `(${behind})` : ''}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className="h-6 flex-1 text-[10px]"
          disabled={busy}
          onClick={() => void runAction(() => bridgeApi.git.push(url, token, activeRootId))}
        >
          <ArrowUpFromLine className="h-3 w-3" /> Push {ahead > 0 ? `(${ahead})` : ''}
        </Button>
      </div>

      {/* Commit box */}
      <div className="space-y-1.5">
        <Input
          value={commitMsg}
          onChange={(e) => setCommitMsg(e.target.value)}
          placeholder="Commit message..."
          className="h-7 text-[11px]"
        />
        <Button
          size="sm"
          className="w-full"
          disabled={busy || !commitMsg.trim() || staged.length === 0}
          onClick={() =>
            void runAction(async () => {
              await bridgeApi.git.commit(url, token, activeRootId, commitMsg.trim());
              setCommitMsg('');
            })
          }
        >
          Commit ({staged.length})
        </Button>
      </div>

      {error && (
        <div className="rounded border border-nexus-danger/30 bg-nexus-danger/10 p-2 text-[10px] text-red-300">
          {error}
        </div>
      )}

      {/* Staged */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-nexus-dim">
          <span>Staged ({staged.length})</span>
          {staged.length > 0 && (
            <button
              type="button"
              onClick={() => void runAction(() => bridgeApi.git.unstage(url, token, activeRootId, [], true))}
              className="text-nexus-accent hover:underline"
            >
              Unstage All
            </button>
          )}
        </div>
        {staged.map((f) => (
          <div key={`s-${f.path}`} className="flex items-center justify-between gap-1 rounded px-1.5 py-1 hover:bg-nexus-elevated">
            <button
              type="button"
              onClick={async () => {
                const res = await bridgeApi.git.diff(url, token, activeRootId, f.path, true);
                setDiffText(res.diff || 'No diff output.');
              }}
              className="min-w-0 flex-1 truncate text-left font-mono text-[10px] text-emerald-300"
            >
              {f.path}
            </button>
            <button
              type="button"
              onClick={() => void runAction(() => bridgeApi.git.unstage(url, token, activeRootId, [f.path]))}
              title="Unstage"
            >
              <Minus className="h-3 w-3 text-nexus-dim hover:text-nexus-text" />
            </button>
          </div>
        ))}
      </div>

      {/* Unstaged / Untracked */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-nexus-dim">
          <span>Changes ({unstaged.length})</span>
          {unstaged.length > 0 && (
            <button
              type="button"
              onClick={() => void runAction(() => bridgeApi.git.stage(url, token, activeRootId, [], true))}
              className="text-nexus-accent hover:underline"
            >
              Stage All
            </button>
          )}
        </div>
        {unstaged.map((f) => (
          <div key={`u-${f.path}`} className="flex items-center justify-between gap-1 rounded px-1.5 py-1 hover:bg-nexus-elevated">
            <button
              type="button"
              onClick={async () => {
                const res = await bridgeApi.git.diff(url, token, activeRootId, f.path, false);
                setDiffText(res.diff || 'Untracked or no diff output.');
              }}
              className="min-w-0 flex-1 truncate text-left font-mono text-[10px] text-nexus-text"
            >
              {f.path}
            </button>
            <Badge tone={f.category === 'conflicted' ? 'danger' : 'neutral'}>{f.category[0].toUpperCase()}</Badge>
            <button
              type="button"
              onClick={() => void runAction(() => bridgeApi.git.stage(url, token, activeRootId, [f.path]))}
              title="Stage"
            >
              <Plus className="h-3 w-3 text-nexus-dim hover:text-nexus-text" />
            </button>
          </div>
        ))}
      </div>

      {diffText && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px] text-nexus-dim">
            <span>Diff Preview</span>
            <button type="button" onClick={() => setDiffText(null)} className="hover:text-nexus-text">
              Close
            </button>
          </div>
          <pre className="max-h-40 overflow-auto rounded border border-nexus-border bg-[#0b0d10] p-2 font-mono text-[10px] text-nexus-muted">
            {diffText}
          </pre>
        </div>
      )}

      {/* Commit History */}
      <div className="space-y-1 pt-1">
        <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-nexus-dim">
          <History className="h-3 w-3" /> Recent Commits
        </div>
        {commits.length === 0 ? (
          <p className="text-[10px] text-nexus-dim">No commits yet.</p>
        ) : (
          commits.map((c) => (
            <div key={c.hash} className="rounded border border-nexus-border-subtle bg-nexus-bg px-2 py-1">
              <div className="truncate text-[10px] font-medium text-nexus-text">{c.message}</div>
              <div className="font-mono text-[9px] text-nexus-dim">
                {c.shortHash} • {c.author}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
