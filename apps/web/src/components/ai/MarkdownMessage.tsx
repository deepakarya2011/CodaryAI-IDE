import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface Block {
  kind: 'text' | 'code';
  content: string;
  language?: string;
}

function parseBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  const regex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(markdown)) !== null) {
    if (match.index > lastIndex) {
      blocks.push({ kind: 'text', content: markdown.slice(lastIndex, match.index) });
    }
    blocks.push({
      kind: 'code',
      language: match[1] || 'text',
      content: match[2].replace(/\n$/, ''),
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < markdown.length) {
    blocks.push({ kind: 'text', content: markdown.slice(lastIndex) });
  }

  return blocks;
}

export function MarkdownMessage({ content }: { content: string }) {
  const blocks = parseBlocks(content);

  return (
    <div className="space-y-2 text-[12px] leading-relaxed text-nexus-text">
      {blocks.map((block, idx) =>
        block.kind === 'code' ? (
          <CodeBlock key={idx} language={block.language ?? 'text'} code={block.content} />
        ) : (
          <div key={idx} className="whitespace-pre-wrap break-words">
            {block.content}
          </div>
        ),
      )}
    </div>
  );
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="overflow-hidden rounded border border-nexus-border bg-[#0b0d10]">
      <div className="flex items-center justify-between border-b border-nexus-border-subtle bg-nexus-surface px-2.5 py-1 text-[10px] text-nexus-dim">
        <span className="font-mono uppercase tracking-wider">{language}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-nexus-muted transition-colors hover:bg-nexus-elevated hover:text-nexus-text"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-2.5 font-mono text-[11px] leading-relaxed text-[#d4d8e2]">
        <code>{code}</code>
      </pre>
    </div>
  );
}
