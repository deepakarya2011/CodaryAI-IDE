# CodAryAI IDE

**Open-source, local-first AI-powered desktop coding IDE built with Electron, React, TypeScript, Monaco Editor, SQLite, and BYOK AI providers.**

CodAryAI runs directly on your machine with **no mandatory cloud account, no MongoDB, no Redis, and no `.env` file required**. Your project files stay on your local disk, and API keys are encrypted using Windows DPAPI (`electron.safeStorage`).

---

## Features

- **Local-First Electron Desktop App**: Native Windows folder picker, zero cloud login, zero external backend required.
- **Monaco Code Editor**: Multi-tab editing, syntax highlighting, `Ctrl+S` save, configurable auto-save, and side-by-side **Diff Review** (`DiffEditor`).
- **Real Autonomous AI Agent**: Multi-round tool-calling loop in **Agent**, **Ask**, and **Plan** modes — inspects `package.json` & project files, creates directories/files, edits code, runs Git checks, and stages real before/after diffs.
- **Live File Explorer & Watcher**: Expandable directory tree, create/rename/copy/move/delete with confirmation, filename search, and live `chokidar` auto-refresh.
- **Integrated Terminal**: Workspace-scoped PowerShell/CMD/Bash execution with explicit approval confirmation, dangerous command blocking, sanitized environment variables, and live output streaming.
- **Source Control (Git)**: Repository status, branch creation/switching (protects uncommitted changes), stage/unstage, commit, diff viewer, pull/push (blocks force push without explicit confirmation), and commit history.
- **Live Preview**: Detects project type (`vite`, `nextjs`, `react`, `node`) and package manager, starts dev servers, **dynamically detects the actual running port**, and offers Desktop/Tablet/Mobile viewports.
- **Command Palette & Shortcuts**: `Ctrl+Shift+P` (Command Palette), `Ctrl+Shift+G` (Source Control), `Ctrl+Shift+V` (Live Preview), `` Ctrl+` `` (Terminal), `Ctrl+S` (Save).
- **SQLite Persistence**: Built-in `node:sqlite` (`DatabaseSync`) stores conversations, messages, provider metadata, checkpoints, and workspace settings locally with automatic schema migrations.
- **Optional AI (Manual-First)**: Fully usable for manual coding even with no AI provider configured.

---

## Supported AI Providers (BYOK & Local)

| Provider | Type | Notes |
| --- | --- | --- |
| **OpenAI** | Cloud (BYOK) | OpenAI Chat Completions API |
| **Anthropic Claude** | Cloud (BYOK) | Native Anthropic Messages API |
| **Google Gemini** | Cloud (BYOK) | Native Gemini API with turn-merging & `functionCall` support |
| **OpenRouter** | Cloud (BYOK) | OpenAI-compatible unified router |
| **Groq** | Cloud (BYOK) | OpenAI-compatible inference |
| **DeepSeek** | Cloud (BYOK) | OpenAI-compatible API |
| **Ollama** | Local (No key) | Runs open-source models locally |
| **LM Studio** | Local (No key) | Local OpenAI-compatible server |
| **Custom** | OpenAI-Compatible | Any custom OpenAI-compatible endpoint |

---

## Architecture Overview

| Workspace | Purpose |
| --- | --- |
| `apps/desktop` | Electron 35 main process, CommonJS `preload.cjs`, Zod-validated IPC, DPAPI credentials, `electron-builder` packaging |
| `apps/web` | React 19, TypeScript, Vite, Tailwind CSS v4, Monaco Editor, Zustand, TanStack Query |
| `apps/bridge` | Reusable local services (`WorkspacePathRegistry`, `FileSystemService`, `FileWatcherService`, `GitService`, `TerminalService`, `PreviewService`) |
| `packages/local-db` | Built-in `node:sqlite` database, auto-migrations, backup/integrity check, OS-backed `CredentialStore` |
| `packages/ai-core` | Modular provider adapters, SSE/NDJSON parsers, model capability catalog, secret scrubbing |
| `packages/agent-engine` | Agent state machine, 16-tool registry, approval manager, planner, checkpoints & rollback |
| `packages/shared` | Shared TypeScript DTOs and Zod validation schemas |
| `apps/server` | Legacy Express/MongoDB backend retained for optional browser-dev compatibility |

---

## Installation & Development (Windows)

### Prerequisites

- Node.js 22+ (tested on Node 24)
- npm 10+
- Git

### Setup

```powershell
git clone https://github.com/deepakarya2011/CodaryAI-IDE.git
cd CodaryAI-IDE
npm install
npm run build
```

### Run Desktop App

```powershell
npm run dev:desktop
```

### Run Automated Tests

```powershell
npm test
```

### Build Windows Installer & Portable Executable

```powershell
npm run dist:win
```

Outputs are created in `apps/desktop/release/`:
- `CodAryAI-IDE-1.0.0-x64-Setup.exe` (NSIS installer with uninstaller)
- `CodAryAI-IDE-1.0.0-x64-Portable.exe` (standalone portable executable)

---

## Screenshots

*Screenshots will be added soon.*

---

## Security

See [SECURITY.md](SECURITY.md) for full details.

- Electron runs with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.
- API keys are encrypted via OS-backed storage (**Windows DPAPI** in packaged builds, failing closed if unavailable) and are never stored in SQLite, `localStorage`, or returned to the renderer.
- Every filesystem, Git, terminal, and preview operation validates canonical paths inside explicitly approved workspace roots.
- Terminal execution requires explicit user approval and blocks dangerous commands.

---

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

MIT License — see [LICENSE](LICENSE).
