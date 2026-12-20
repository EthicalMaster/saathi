# Security Notes & Audit Summary

## Controls Implemented
- **Strict Content-Security-Policy (CSP)**: Enforced in both `index.html` `<meta http-equiv="Content-Security-Policy">` and Electron `session.defaultSession.webRequest.onHeadersReceived`. Blocks `unsafe-eval`, remote scripts, plugins (`object-src 'none'`), and restricts `connect-src` to `'self'` plus configured provider API hosts (`api.groq.com`, `generativelanguage.googleapis.com`, `openrouter.ai`, `api.openai.com`, local Ollama). Tested by `test/unit/securityAndDiagnostics.test.ts`.
- **Sandboxed Renderer & Preload**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. Preload is bundled via `esbuild` (`scripts/build-preload.mjs`) with zero relative `require()` calls.
- **No Silent Mock Fallback**: When any real provider key is configured and `allowMockProvider` is `false`, `mock` is stripped from runtime chains so failures surface real errors rather than fake completions.
- **Secrets Handling**: API keys come from `.env` (dev, gitignored) or Electron `safeStorage` (runtime encrypted store). Logs and diagnostics bundles recursively redact `gsk_`, `AIza`, `sk-`, `Bearer`, `apiKey`, `password`, and `rawAudio`.
- **Safety Rails**: Default mode is `ask-for-risky`. Destructive/sensitive action classes (`delete_files`, `send_message`, `payment`, `close_unsaved`, `shell_command`, `system_setting`) require explicit confirmation. Focused password inputs detected via Windows UI Automation are always hard-blocked. Global `Esc` kill switch aborts within 500 ms.
- **Prompt-Injection Defense**: On-screen text is explicitly treated as untrusted data; suspicious instruction patterns inject a runtime security warning.
- **Secrets Audit**: `npm run audit:secrets` + `git grep` verified clean (zero real keys in tree or history).

## `npm audit` Triage
- Run `npm audit` to inspect transitive dev/packaging dependency advisories (`electron-builder` / `tar` / `glob`).
- Production runtime dependencies (`react`, `react-dom`, `zod`, `pino`) carry no secrets or eval surfaces. Avoid blind `npm audit fix --force` because it introduces breaking major bumps in `electron-builder`/`eslint`/`vitest`.
