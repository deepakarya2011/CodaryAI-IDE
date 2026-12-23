import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Bug,
  FlaskConical,
  Play,
  ScrollText,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { bridgeApi, BridgeClientError } from '@/lib/bridgeClient';
import { useAgentStore } from '@/stores/agentStore';
import {
  subscribeToTerminalExit,
  subscribeToTerminalOutput,
  useBridgeStore,
} from '@/stores/bridgeStore';
import { useUIStore, type BottomTab } from '@/stores/uiStore';

const TABS: Array<{ id: BottomTab; label: string; icon: typeof Terminal }> = [
  { id: 'terminal', label: 'Terminal', icon: Terminal },
  { id: 'problems', label: 'Problems', icon: AlertCircle },
  { id: 'output', label: 'Output', icon: ScrollText },
  { id: 'debug', label: 'Debug Console', icon: Bug },
  { id: 'logs', label: 'Build Logs', icon: ScrollText },
  { id: 'tests', label: 'Test Results', icon: FlaskConical },
];

export function BottomPanel() {
  const { bottomPanelHeight, activeBottomTab, setBottomTab, toggleBottomPanel } = useUIStore();
  const { url, token, connectionState, activeRootId } = useBridgeStore();
  const {
    terminalOutput,
    activeTerminalSessionId,
    terminalRunning,
    appendTerminalOutput,
    clearTerminalOutput,
    setActiveTerminalSession,
  } = useAgentStore();

  const [command, setCommand] = useState('');
  const [termError, setTermError] = useState<string | null>(null);
  const outputRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const offOut = subscribeToTerminalOutput((event) => {
      if (event.rootId === activeRootId) {
        appendTerminalOutput(event.chunk);
      }
    });
    const offExit = subscribeToTerminalExit((event) => {
      if (event.sessionId === useAgentStore.getState().activeTerminalSessionId) {
        appendTerminalOutput(
          `\n[nexus-terminal] Process ${event.status} (exit code: ${event.exitCode ?? 'n/a'}).\n`,
        );
        setActiveTerminalSession(null, false);
      }
    });
    return () => {
      offOut();
      offExit();
    };
  }, [activeRootId, appendTerminalOutput, setActiveTerminalSession]);

  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [terminalOutput]);

  const handleRunCommand = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = command.trim();
    if (!trimmed || !activeRootId || connectionState !== 'connected') return;

    const approved = window.confirm(
      `Execute command inside approved workspace?\n\n> ${trimmed}`,
    );
    if (!approved) return;

    setTermError(null);
    appendTerminalOutput(`\n> ${trimmed}\n`);
    try {
      const { session } = await bridgeApi.terminal.run(url, token, {
        rootId: activeRootId,
        command: trimmed,
        approved: true,
      });
      setActiveTerminalSession(session.sessionId, true);
      setCommand('');
    } catch (err) {
      const msg = err instanceof BridgeClientError ? err.message : 'Failed to run command.';
      setTermError(msg);
      appendTerminalOutput(`[error] ${msg}\n`);
    }
  };

  const handleStop = async () => {
    if (!activeTerminalSessionId) return;
    try {
      await bridgeApi.terminal.stop(url, token, activeTerminalSessionId);
      setActiveTerminalSession(null, false);
    } catch {
      setActiveTerminalSession(null, false);
    }
  };

  return (
    <section
      style={{ height: bottomPanelHeight }}
      className="flex shrink-0 flex-col border-t border-nexus-border-subtle bg-nexus-surface"
    >
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-nexus-border-subtle px-2">
        <div className="flex items-center gap-0.5 overflow-x-auto">
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = activeBottomTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setBottomTab(id)}
                className={`flex items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                  active
                    ? 'border-nexus-accent text-nexus-text'
                    : 'border-transparent text-nexus-muted hover:text-nexus-text'
                }`}
              >
                <Icon className="h-3 w-3" />
                {label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-1">
          {activeBottomTab === 'terminal' && (
            <button
              type="button"
              onClick={clearTerminalOutput}
              className="rounded p-1 text-nexus-dim hover:bg-nexus-elevated hover:text-nexus-text"
              title="Clear terminal"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={toggleBottomPanel}
            className="rounded p-1 text-nexus-dim hover:bg-nexus-elevated hover:text-nexus-text"
            title="Close panel"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {activeBottomTab === 'terminal' ? (
        <div className="flex min-h-0 flex-1 flex-col bg-[#0b0d10]">
          <div
            ref={outputRef}
            className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap p-3 font-mono text-[11px] leading-relaxed text-[#cfd4de]"
          >
            {connectionState !== 'connected' || !activeRootId ? (
              <span className="text-nexus-dim">
                [nexus-terminal] Connect the Local Bridge and open a local folder to run approved workspace commands.
              </span>
            ) : terminalOutput ? (
              terminalOutput
            ) : (
              <span className="text-nexus-dim">
                [nexus-terminal] Ready. Enter a command below — explicit approval is required before execution.
              </span>
            )}
          </div>

          {termError && (
            <div className="border-t border-nexus-danger/30 bg-nexus-danger/10 px-3 py-1 text-[10px] text-red-300">
              {termError}
            </div>
          )}

          <form
            onSubmit={handleRunCommand}
            className="flex shrink-0 items-center gap-1.5 border-t border-nexus-border-subtle bg-nexus-surface px-2 py-1.5"
          >
            <span className="font-mono text-[11px] text-nexus-accent">$</span>
            <input
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              disabled={connectionState !== 'connected' || !activeRootId || terminalRunning}
              placeholder="Enter command (e.g. npm test, git status)..."
              className="flex-1 bg-transparent font-mono text-[11px] text-nexus-text placeholder:text-nexus-dim focus:outline-none disabled:opacity-50"
            />
            {terminalRunning ? (
              <Button type="button" variant="danger" size="sm" className="h-6 px-2 text-[10px]" onClick={() => void handleStop()}>
                <Square className="h-3 w-3" /> Stop
              </Button>
            ) : (
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                className="h-6 px-2 text-[10px]"
                disabled={!command.trim() || connectionState !== 'connected' || !activeRootId}
              >
                <Play className="h-3 w-3" /> Run
              </Button>
            )}
          </form>
        </div>
      ) : activeBottomTab === 'problems' ? (
        <div className="min-h-0 flex-1 overflow-auto bg-[#0b0d10] p-3 font-mono text-[11px] text-nexus-dim">
          No workspace diagnostics reported.
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto bg-[#0b0d10] p-3 font-mono text-[11px] text-nexus-dim">
          [{activeBottomTab}] No active stream output.
        </div>
      )}
    </section>
  );
}
