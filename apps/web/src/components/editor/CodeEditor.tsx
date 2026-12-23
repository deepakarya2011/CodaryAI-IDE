import { useEffect } from 'react';
import Editor from '@monaco-editor/react';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  FileCode2,
  Loader2,
  RefreshCw,
  Save,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useBridgeStore } from '@/stores/bridgeStore';
import { useEditorStore } from '@/stores/editorStore';

export function CodeEditor() {
  const {
    tabs,
    activeTabId,
    minimap,
    wordWrap,
    fontSize,
    setActiveTab,
    closeTab,
    updateContent,
    saveTab,
    reloadTabFromDisk,
    dismissExternalChange,
  } = useEditorStore();

  const { autoSave, autoSaveDelayMs } = useBridgeStore();
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;

  // Configurable auto-save for dirty disk-backed tabs (skips tabs in conflict)
  useEffect(() => {
    if (!autoSave || !activeTab || !activeTab.isDirty || activeTab.isBinary) return;
    if (activeTab.externalChange || activeTab.saveStatus === 'conflict') return;

    const timer = window.setTimeout(() => {
      void saveTab(activeTab.id);
    }, autoSaveDelayMs);

    return () => window.clearTimeout(timer);
  }, [
    activeTab?.id,
    activeTab?.content,
    activeTab?.isDirty,
    activeTab?.externalChange,
    activeTab?.saveStatus,
    activeTab?.isBinary,
    autoSave,
    autoSaveDelayMs,
    saveTab,
  ]);

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col bg-nexus-bg">
      {/* Editor Tab Bar */}
      <div className="flex h-9 shrink-0 items-center overflow-x-auto border-b border-nexus-border-subtle bg-nexus-surface">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`group flex h-full cursor-pointer items-center gap-2 border-r border-nexus-border-subtle px-3 text-xs transition-colors ${
                isActive
                  ? 'border-t-2 border-t-nexus-accent bg-nexus-bg text-nexus-text'
                  : 'text-nexus-muted hover:bg-nexus-elevated/50 hover:text-nexus-text'
              }`}
            >
              <FileCode2 className="h-3.5 w-3.5 shrink-0 text-nexus-accent/80" />
              <span className="max-w-[160px] truncate font-mono text-[11px]">{tab.name}</span>
              {tab.externalChange ? (
                <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
              ) : tab.isDirty ? (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-amber-400"
                  title="Unsaved changes"
                />
              ) : null}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.id);
                }}
                className="rounded p-0.5 text-nexus-dim opacity-0 transition-opacity hover:bg-nexus-elevated hover:text-nexus-text group-hover:opacity-100"
                aria-label={`Close ${tab.name}`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}

        {activeTab && (
          <div className="ml-auto flex shrink-0 items-center gap-1.5 pr-2">
            {activeTab.saveStatus === 'saving' && (
              <span className="flex items-center gap-1 text-[10px] text-nexus-muted">
                <Loader2 className="h-3 w-3 animate-spin" /> Saving...
              </span>
            )}
            {activeTab.saveStatus === 'saved' && !activeTab.isDirty && (
              <span className="flex items-center gap-1 text-[10px] text-emerald-400">
                <Check className="h-3 w-3" /> Saved
              </span>
            )}
            {activeTab.isDirty && !activeTab.isBinary && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void saveTab(activeTab.id)}
                title="Save to disk (Ctrl+S)"
              >
                <Save className="h-3 w-3" />
                Save
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Breadcrumbs */}
      {activeTab && (
        <div className="flex h-6 shrink-0 items-center gap-1 border-b border-nexus-border-subtle bg-nexus-bg px-3 font-mono text-[11px] text-nexus-dim">
          <span>{activeTab.rootId ? 'local' : 'scratch'}</span>
          <ChevronRight className="h-3 w-3" />
          <span className="truncate text-nexus-muted">{activeTab.path}</span>
          <span className="ml-auto shrink-0 text-[10px] uppercase tracking-wider text-nexus-dim">
            {activeTab.language}
          </span>
        </div>
      )}

      {/* External change conflict banner */}
      {activeTab?.externalChange && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              {activeTab.errorMessage ||
                'This file was modified externally on disk.'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              className="h-6 px-2 text-[10px]"
              onClick={() => void reloadTabFromDisk(activeTab.id)}
            >
              <RefreshCw className="h-3 w-3" />
              Reload from Disk
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-[10px]"
              onClick={() => dismissExternalChange(activeTab.id)}
            >
              Keep My Changes
            </Button>
            {activeTab.isDirty && (
              <Button
                variant="danger"
                size="sm"
                className="h-6 px-2 text-[10px]"
                onClick={() => void saveTab(activeTab.id, { force: true })}
              >
                Overwrite Disk
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Non-conflict save/read error banner */}
      {activeTab?.errorMessage && !activeTab.externalChange && !activeTab.isBinary && (
        <div className="flex items-center justify-between gap-2 border-b border-nexus-danger/30 bg-nexus-danger/10 px-3 py-1.5 text-[11px] text-red-300">
          <span>{activeTab.errorMessage}</span>
          <button
            type="button"
            onClick={() => dismissExternalChange(activeTab.id)}
            className="text-red-200 hover:text-white"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Monaco Editor Surface */}
      <div className="relative min-h-0 flex-1">
        {activeTab ? (
          activeTab.isBinary ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
              <FileCode2 className="h-8 w-8 text-nexus-dim" />
              <p className="text-xs font-medium text-nexus-text">{activeTab.name}</p>
              <p className="text-[11px] text-nexus-muted">
                Binary file detected. Cannot display or edit as UTF-8 text.
              </p>
            </div>
          ) : (
            <Editor
              height="100%"
              language={activeTab.language}
              value={activeTab.content}
              theme="vs-dark"
              onChange={(value) => updateContent(activeTab.id, value ?? '')}
              onMount={(editor, monaco) => {
                editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
                  const currentId = useEditorStore.getState().activeTabId;
                  if (currentId) {
                    void useEditorStore.getState().saveTab(currentId);
                  }
                });
              }}
              options={{
                fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
                fontSize,
                fontLigatures: true,
                minimap: { enabled: minimap },
                wordWrap: wordWrap ? 'on' : 'off',
                smoothScrolling: true,
                scrollBeyondLastLine: false,
                automaticLayout: true,
                padding: { top: 10 },
                lineNumbersMinChars: 4,
                renderLineHighlight: 'line',
              }}
            />
          )
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-md border border-nexus-border bg-nexus-surface font-mono text-sm font-bold text-nexus-accent">
              N
            </div>
            <div>
              <p className="text-sm font-medium text-nexus-text">Project Nexus</p>
              <p className="mt-1 text-xs text-nexus-muted">
                No editor tabs open. Open a file from the Explorer or create a new file.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
