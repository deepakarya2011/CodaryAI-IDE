import { Database, PlugZap, Radio } from 'lucide-react';
import { isDesktopApp } from '@/lib/desktop';
import { useBridgeStore } from '@/stores/bridgeStore';
import { useEditorStore } from '@/stores/editorStore';

export function StatusBar({
  dbStatus,
  apiReachable,
}: {
  dbStatus: 'connected' | 'connecting' | 'disconnected' | 'unreachable';
  apiReachable: boolean;
}) {
  const activeTab = useEditorStore((s) =>
    s.tabs.find((t) => t.id === s.activeTabId) ?? null,
  );
  const { connectionState, autoSave } = useBridgeStore();
  const desktop = isDesktopApp();

  return (
    <footer className="flex h-6 shrink-0 items-center justify-between border-t border-nexus-border bg-[#0f1216] px-3 text-[11px] text-nexus-muted">
      <div className="flex items-center gap-3">
        {desktop ? (
          <span className="flex items-center gap-1.5 text-emerald-400">
            <Database className="h-3 w-3" />
            Local-First Desktop (SQLite)
          </span>
        ) : (
          <>
            <span className="flex items-center gap-1.5">
              <Radio
                className={`h-3 w-3 ${apiReachable ? 'text-emerald-400' : 'text-red-400'}`}
              />
              API: {apiReachable ? 'connected' : 'offline'}
            </span>

            <span className="flex items-center gap-1.5">
              <Database
                className={`h-3 w-3 ${
                  dbStatus === 'connected'
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }`}
              />
              MongoDB: {dbStatus}
            </span>

            <span className="flex items-center gap-1.5">
              <PlugZap
                className={`h-3 w-3 ${
                  connectionState === 'connected'
                    ? 'text-emerald-400'
                    : connectionState === 'reconnecting'
                      ? 'text-amber-400'
                      : 'text-red-400'
                }`}
              />
              Bridge: {connectionState}
            </span>
          </>
        )}
      </div>

      <div className="flex items-center gap-3 font-mono text-[10px] text-nexus-dim">
        {activeTab && (
          <>
            <span>{activeTab.language}</span>
            <span>UTF-8</span>
            <span>{autoSave ? 'Auto-Save' : 'Manual Save'}</span>
            <span>
              {activeTab.externalChange
                ? 'Conflict'
                : activeTab.saveStatus === 'saving'
                  ? 'Saving'
                  : activeTab.isDirty
                    ? 'Modified'
                    : 'Saved'}
            </span>
          </>
        )}
        <span>v0.2.0</span>
      </div>
    </footer>
  );
}
