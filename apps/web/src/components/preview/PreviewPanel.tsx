import { useCallback, useEffect, useState } from 'react';
import {
  ExternalLink,
  Monitor,
  Play,
  RefreshCw,
  RotateCw,
  Smartphone,
  Square,
  Tablet,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { bridgeApi, BridgeClientError } from '@/lib/bridgeClient';
import { useBridgeStore } from '@/stores/bridgeStore';
import { useUIStore } from '@/stores/uiStore';

type Viewport = 'desktop' | 'tablet' | 'mobile';

export function PreviewPanel() {
  const { previewOpen, setPreviewOpen } = useUIStore();
  const { url, token, connectionState, activeRootId } = useBridgeStore();

  const [viewport, setViewport] = useState<Viewport>('desktop');
  const [command, setCommand] = useState('');
  const [projectType, setProjectType] = useState<string>('unknown');
  const [serverStatus, setServerStatus] = useState<'starting' | 'running' | 'stopped' | 'error'>('stopped');
  const [detectedUrl, setDetectedUrl] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [iframeKey, setIframeKey] = useState(0);

  const pollStatus = useCallback(async () => {
    if (!previewOpen || connectionState !== 'connected' || !activeRootId) return;
    try {
      const { server } = await bridgeApi.preview.status(url, token, activeRootId);
      if (server) {
        setServerStatus(server.status);
        setDetectedUrl(server.detectedUrl);
        setLogs(server.logs);
        if (server.error) setError(server.error);
      }
    } catch {
      // ignore transient poll failures
    }
  }, [activeRootId, connectionState, previewOpen, token, url]);

  useEffect(() => {
    if (!previewOpen || connectionState !== 'connected' || !activeRootId) return;
    void bridgeApi.preview
      .detect(url, token, activeRootId)
      .then((info) => {
        setProjectType(info.projectType);
        if (!command && info.suggestedCommand) setCommand(info.suggestedCommand);
      })
      .catch(() => {});

    void pollStatus();
    const interval = window.setInterval(() => void pollStatus(), 2000);
    return () => window.clearInterval(interval);
  }, [activeRootId, command, connectionState, pollStatus, previewOpen, token, url]);

  if (!previewOpen) return null;

  const widthClass =
    viewport === 'mobile' ? 'w-[390px]' : viewport === 'tablet' ? 'w-[768px]' : 'w-full';

  const handleStart = async () => {
    if (!activeRootId) return;
    setError(null);
    try {
      const { server } = await bridgeApi.preview.start(url, token, activeRootId, command || undefined);
      setServerStatus(server.status);
      setDetectedUrl(server.detectedUrl);
      setLogs(server.logs);
    } catch (err) {
      setError(err instanceof BridgeClientError ? err.message : 'Failed to start dev server.');
    }
  };

  const handleStop = async () => {
    if (!activeRootId) return;
    await bridgeApi.preview.stop(url, token, activeRootId);
    setServerStatus('stopped');
  };

  const handleRestart = async () => {
    if (!activeRootId) return;
    setError(null);
    try {
      const { server } = await bridgeApi.preview.restart(url, token, activeRootId, command || undefined);
      setServerStatus(server.status);
      setDetectedUrl(server.detectedUrl);
      setLogs(server.logs);
    } catch (err) {
      setError(err instanceof BridgeClientError ? err.message : 'Failed to restart dev server.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]">
      <div className="flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-md border border-nexus-border bg-nexus-panel shadow-2xl">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-nexus-border px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-nexus-text">Live Preview</span>
            <Badge tone="neutral">{projectType}</Badge>
            <Badge
              tone={
                serverStatus === 'running'
                  ? 'success'
                  : serverStatus === 'starting'
                    ? 'warn'
                    : serverStatus === 'error'
                      ? 'danger'
                      : 'neutral'
              }
            >
              {serverStatus}
            </Badge>
          </div>

          <div className="flex flex-1 items-center gap-1.5 max-w-md">
            <Input
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="npm run dev"
              className="h-7 font-mono text-[11px]"
            />
            {serverStatus === 'running' || serverStatus === 'starting' ? (
              <>
                <Button size="sm" variant="secondary" onClick={() => void handleRestart()} title="Restart server">
                  <RotateCw className="h-3 w-3" />
                </Button>
                <Button size="sm" variant="danger" onClick={() => void handleStop()} title="Stop server">
                  <Square className="h-3 w-3" />
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                disabled={connectionState !== 'connected' || !activeRootId}
                onClick={() => void handleStart()}
              >
                <Play className="h-3 w-3" /> Start
              </Button>
            )}
          </div>

          <div className="flex items-center gap-1">
            <Button
              variant={viewport === 'desktop' ? 'secondary' : 'ghost'}
              size="icon"
              onClick={() => setViewport('desktop')}
              title="Desktop viewport"
            >
              <Monitor className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant={viewport === 'tablet' ? 'secondary' : 'ghost'}
              size="icon"
              onClick={() => setViewport('tablet')}
              title="Tablet viewport"
            >
              <Tablet className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant={viewport === 'mobile' ? 'secondary' : 'ghost'}
              size="icon"
              onClick={() => setViewport('mobile')}
              title="Mobile viewport"
            >
              <Smartphone className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              disabled={!detectedUrl}
              onClick={() => setIframeKey((k) => k + 1)}
              title="Reload preview"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
            {detectedUrl && (
              <a
                href={detectedUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-nexus-muted hover:bg-nexus-elevated hover:text-nexus-text"
                title="Open in external browser"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            <Button variant="ghost" size="icon" onClick={() => setPreviewOpen(false)}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Address bar */}
        <div className="flex items-center justify-between border-b border-nexus-border-subtle bg-nexus-bg px-3 py-1 font-mono text-[10px] text-nexus-muted">
          <span>{detectedUrl || 'No active local URL detected yet'}</span>
          <span className="text-nexus-dim">Cross-origin console inspection restricted by browser policy</span>
        </div>

        {error && (
          <div className="border-b border-nexus-danger/30 bg-nexus-danger/10 px-3 py-1.5 text-[11px] text-red-300">
            {error}
          </div>
        )}

        {/* Preview viewport */}
        <div className="flex min-h-0 flex-1 justify-center overflow-auto bg-[#0b0d10] p-2">
          {connectionState !== 'connected' || !activeRootId ? (
            <div className="flex items-center justify-center text-xs text-nexus-muted">
              Connect the Local Bridge and open a local project folder to run live preview.
            </div>
          ) : detectedUrl ? (
            <iframe
              key={iframeKey}
              src={detectedUrl}
              title="Project Nexus Live Preview"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
              className={`h-full ${widthClass} rounded border border-nexus-border bg-white transition-all`}
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 text-center text-xs text-nexus-muted">
              <p>
                {serverStatus === 'starting'
                  ? 'Waiting for dev server to print its local URL & port...'
                  : 'Click Start to launch the development server and preview it here.'}
              </p>
            </div>
          )}
        </div>

        {/* Live server output */}
        <div className="h-28 shrink-0 overflow-y-auto border-t border-nexus-border bg-[#0b0d10] p-2 font-mono text-[10px] text-nexus-muted">
          {logs.length === 0 ? (
            <span className="text-nexus-dim">[preview] No server logs yet.</span>
          ) : (
            logs.map((line, i) => <div key={i}>{line}</div>)
          )}
        </div>
      </div>
    </div>
  );
}
