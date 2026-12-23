const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  jsonc: 'json',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'scss',
  sass: 'scss',
  less: 'less',
  md: 'markdown',
  mdx: 'markdown',
  py: 'python',
  rs: 'rust',
  go: 'go',
  java: 'java',
  kt: 'kotlin',
  cs: 'csharp',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  c: 'c',
  h: 'c',
  hpp: 'cpp',
  rb: 'ruby',
  php: 'php',
  sql: 'sql',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ps1: 'powershell',
  psm1: 'powershell',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'ini',
  ini: 'ini',
  env: 'ini',
  xml: 'xml',
  svg: 'xml',
  dockerfile: 'dockerfile',
  graphql: 'graphql',
  gql: 'graphql',
  vue: 'html',
  svelte: 'html',
  txt: 'plaintext',
  log: 'plaintext',
  gitignore: 'ini',
};

export function detectLanguageFromPath(filePath: string): string {
  const fileName = filePath.split(/[\\/]/).pop()?.toLowerCase() ?? '';
  if (fileName === 'dockerfile') return 'dockerfile';
  if (fileName === 'makefile') return 'makefile';
  if (fileName.startsWith('.env')) return 'ini';

  const lastDot = fileName.lastIndexOf('.');
  if (lastDot === -1) return 'plaintext';
  const ext = fileName.slice(lastDot + 1);
  return EXTENSION_LANGUAGE_MAP[ext] ?? 'plaintext';
}

export function getFileIconColor(extension?: string): string {
  switch (extension?.toLowerCase()) {
    case 'ts':
    case 'tsx':
    case 'mts':
      return 'text-blue-400';
    case 'js':
    case 'jsx':
    case 'mjs':
      return 'text-yellow-400';
    case 'json':
    case 'jsonc':
      return 'text-amber-300';
    case 'css':
    case 'scss':
    case 'less':
      return 'text-sky-300';
    case 'html':
    case 'htm':
    case 'svg':
      return 'text-orange-400';
    case 'md':
    case 'mdx':
      return 'text-slate-300';
    case 'py':
      return 'text-emerald-400';
    case 'rs':
      return 'text-orange-300';
    case 'go':
      return 'text-cyan-400';
    case 'yml':
    case 'yaml':
    case 'toml':
    case 'env':
      return 'text-purple-300';
    default:
      return 'text-nexus-muted';
  }
}
