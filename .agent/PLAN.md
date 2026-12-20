# Saathi Real-Path Pass Plan (Tasks 1–9 + Final Audit)

Status marks: `[ ]` todo, `[x]` done, `[~]` partial.

- [x] T1 Trace & fix silent Mock mode; task cards show provider/model/driver/steps/verdict; test forbids silent mock with real keys
- [x] T2 Mock | Real desktop switch (Settings, Home, Floating Bar) with one-time Real confirmation; Safety default = `ask-for-risky`
- [~] T3 Real Windows driver end-to-end (downscaled screenshot, DPI/multi-monitor, aliases + Start-menu search, UIA elements, PowerShell/user32) + `scripts/smoke-real.ts` (`npm run smoke:real`) — human visual check required on real desktop
- [x] T4 Agent loop quality (re-screenshot verify, UIA element list, optional Set-of-Marks overlay, retry strategy, 3x loop break, budgets 25 steps / 120s / token cap, Esc <500ms test)
- [x] T5 Capability probing (top 3/provider/capability, global cap 20, 429 stop-provider) + Auto-configure fallback chains + two-stage vision+tools
- [x] T6 Observability: Logs details + redacted "Copy diagnostics" button
- [~] T7 Voice: PTT (`Ctrl+Alt+Space`), Voice page "Test microphone" (3s), wake chain (Vosk + download guidance -> PTT -> typed), 32 Hinglish fixtures — human mic/audio check required
- [x] T8 Security & hardening: strict CSP (session header + meta tag + test; verified zero Electron CSP warning!), risk/password/kill-switch/injection tests, `docs/SECURITY_NOTES.md`, secrets audit clean
- [x] T9 Packaging & release: unsigned Windows NSIS + portable + zip config, `.github/workflows/release.yml` on `v*`, CI badge in README, updated docs
- [~] FA Final Audit: `npm run verify` PASS (18/18 files, 95/95 tests), live Electron self-test PASS + zero CSP warnings, `audit:secrets` PASS; human items listed in `docs/MANUAL_QA.md` and `.agent/NEEDS_USER.md`
