# Architecture & Engineering Decisions

## D001: Build tooling — `electron-vite` vs manual Vite + tsc
- **Decision**: Use `vite` for the React renderer and `tsc` / `esbuild` (or `electron-vite`) — specifically **`electron-vite`** or pure **`vite` + `tsc`**. Let's use **pure `vite` (renderer) + `tsc` (main & preload)** or **`esbuild`** so we avoid extra version coupling between Electron, Vite 6+, and Node 24. Actually `electron-vite` is very nice and standard, or `vite` + `esbuild` is ultra-fast and never breaks on Vite major bumps. We'll use `vite` (renderer) + `tsup`/`tsc` (or `esbuild` via simple build script `scripts/build.mjs` / `tsc -p tsconfig.main.json`) to produce reliable CommonJS for Electron main/preload and ESM bundle for renderer.
- **Alternatives**: `electron-vite`, `electron-forge`.
- **Why**: Direct `tsc` + `vite` gives zero hidden magic, clean strict typechecking, reliable Windows packaging with `electron-builder`, and works cleanly with Vitest and Node 24.

## D002: Native desktop input — PowerShell/Win32 helper & macOS AppleScript behind `DesktopDriver`
- **Decision**: Implement `RealDriver` using a clean platform abstraction (`Win32Driver` using Electron `desktopCapturer` for screenshots and a lightweight PowerShell/.NET `user32.dll` + UIAutomation helper for mouse/keyboard/window listing, `MacDriver` using `osascript`/CoreGraphics, and `StubDriver` for Linux/fallback). No flaky native C++ addons required at install time.
- **Alternatives**: `@nut-tree-fork/nut-js`, `robotjs`.
- **Why**: `robotjs` and native addons frequently fail to rebuild under Node 24 / Electron ABI on Windows without MSVC build tools. The PowerShell/Win32 `user32.dll` helper works out of the box on Windows 10/11 with zero native compilation, supports DPI awareness, smooth curved mouse moves, key combos, window enumeration, and password-field inspection via UI Automation. We still design the driver interface so a native addon can be plugged in optionally later.

## D003: Structured logging — lightweight custom Pino-compatible logger or `pino`
- **Decision**: Use `pino` for structured logging with a redaction transform and ring-buffer stream for the UI Logs page, avoiding complex worker transports (`pino-pretty`) in the packaged Electron binary.
- **Alternatives**: `winston`, custom `console` wrapper.
- **Why**: `pino` is fast, widely used, supports built-in `redact` paths, and integrates cleanly with a custom writable destination stream.

## D004: Wake word — interface with offline Vosk hook, energy-VAD/PTT, and typed fallback
- **Decision**: Define `WakeEngine` interface with ordered chain: `vosk` (dynamically loads `vosk` if installed and model directory exists), `ptt` (Electron globalShortcut `Ctrl+Alt+Space`), and `typed` (floating bar `Ctrl+Space`).
- **Alternatives**: Hard-depending on native `vosk` or Porcupine SDK.
- **Why**: Porcupine requires an API key; native `vosk` binaries often fail to install on Windows/Node 24 without prebuilts. The graceful chain guarantees zero crashes while supporting full offline Vosk wake spotting when the user installs the model.

## D005: Reference repo `jiwa`
- **Decision**: Pure clean-room implementation inspired by the product description. No code copied from `AryaBandhu/jiwa`.
- **Alternatives**: Cloning into `/reference`.
- **Why**: Cleaner architecture tailored specifically for multi-provider router + fallback chains + safety rails.

## D006: Never silently fall back to Mock provider when real keys exist
- **Decision**: Add `hasRealProviderKey` / `allowMockProvider` check to `ProviderRouter.getChain()`. Whenever at least one real provider is configured (and `allowMockProvider` is not explicitly enabled), `mock` entries are stripped from runtime chains so failures surface real errors rather than fake `"Done (Mock mode)"`.
- **Alternatives**: Leaving `mock` at the tail of default chains.
- **Why**: Silent mock fallback hid real provider errors from the user and broke trust in task completion status.

## D007: Dynamic desktop driver switching with one-time confirmation
- **Decision**: Pass `getDriver: () => DesktopDriver` into `AgentSessionManager`/`AgentLoop` so switching Mock ↔ Real takes effect immediately without restarting Electron. Track `realDesktopConfirmed: boolean` in config (default `false`); `useMockDesktop` defaults to `true` and `safety.mode` defaults to `ask-for-risky`.
- **Alternatives**: Requiring app restart to switch drivers.
- **Why**: Better UX and guarantees the floating bar/Home/Settings always agree on the active driver.

## D008: Strict CSP via both Electron session headers and `index.html` meta tag
- **Decision**: Set CSP both in `session.defaultSession.webRequest.onHeadersReceived` and via `<meta http-equiv="Content-Security-Policy">` in `index.html` (no `unsafe-eval`, no remote scripts, `connect-src 'self'` + configured provider API origins).
- **Alternatives**: Header only or meta tag only.
- **Why**: Eliminates Electron's insecure-CSP warning in both dev and packaged builds and provides defense-in-depth.

