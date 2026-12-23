# Security Policy

## Architecture Safeguards

Project Nexus (CodAryAI IDE) is built with defense-in-depth defaults:

- **Workspace Isolation**: Every Local Bridge filesystem, terminal, Git, and preview operation validates canonical paths (`realpathSync`) against explicitly registered workspace roots.
- **No Unrestricted Shell**: Terminal commands require explicit user approval (`approved: true`), run only inside approved workspace roots, sanitize environment variables (stripping `*KEY*`, `*SECRET*`, `*TOKEN*`, `*PASSWORD*`), enforce output caps (512 KB) and timeouts, and block destructive patterns.
- **BYOK Secret Protection**: API keys are encrypted at rest with AES-256-GCM using `ENCRYPTION_KEY`, excluded from default Mongoose projections (`select: false`), never stored in browser `localStorage`, and scrubbed from error messages.
- **Authentication**: REST endpoints and Socket.IO handshakes verify JWT tokens (`@nexus/server`) and timing-safe pairing tokens (`@nexus/bridge`).
- **CORS & Headers**: Explicit origin allowlists and `helmet` security headers are enforced on both services.

## Reporting a Vulnerability

Please do not open public GitHub issues for security vulnerabilities. Report issues privately to the repository maintainers with reproduction steps and affected package versions.
