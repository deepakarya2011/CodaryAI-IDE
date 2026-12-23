# Contributing to Project Nexus

Thank you for contributing to Project Nexus (CodAryAI IDE).

## Local Development

```powershell
npm install
npm run build
npm test
```

## Monorepo Layout

- `packages/shared` — Shared TypeScript DTOs and Zod schemas.
- `packages/ai-core` — Provider-independent AI adapters (OpenAI, Anthropic, Gemini, OpenRouter, Groq, DeepSeek, Ollama, LM Studio, Custom).
- `packages/agent-engine` — Ask/Plan/Agent engine, 16-tool registry, approval workflow, checkpoints, and rollback.
- `apps/server` — Express + MongoDB + Socket.IO backend.
- `apps/bridge` — Local Bridge service (`127.0.0.1:4001`) for filesystem, terminal, Git, and preview.
- `apps/web` — React + Vite + Tailwind + Monaco frontend.

## Pull Request Guidelines

1. Preserve existing manual-first functionality (AI remains optional).
2. Add Zod validation for any new API or tool inputs.
3. Never commit API keys, `.env` files, or secrets.
4. Keep `npm run build` and `npm test` green before submitting changes.
