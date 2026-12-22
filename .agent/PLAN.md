# Saathi Phase 4 Plan (Stages 1 -> 8 -> FINAL)

Status marks: `[ ]` todo, `[x]` done, `[~]` partial (human/hardware QA or deferred).

## STAGE 1: Providers (Anthropic, DeepSeek, easy extras, cost guard)
- [x] 1.1 Anthropic adapter (Messages API, `x-api-key`, `anthropic-version`, tool use, vision base64, streaming, `/v1/models` pagination, `cache_control`, 429/529 `retry-after`, schema sanitizer, contract tests)
- [x] 1.2 DeepSeek adapter (OpenAI-compat preset `https://api.deepseek.com`, model discovery, probe tool-calling, text-only unless probed vision, two-stage & Coder escalation)
- [x] 1.3 Connections page: Anthropic & DeepSeek cards, dynamic "Add provider" (OpenAI-compat name/baseUrl/key/headers) + presets
- [x] 1.4 Cost guard for paid providers (daily/monthly spend caps, editable price table, per-task est. cost on card, hard stop friendly reply, Paid badge, free-first chains + paid escalation, wired into `ProviderRouter` + `SPEND_GET` IPC)
- [x] 1.5 Probe/Auto-configure include new providers + `docs/PROVIDERS.md` key links & billing caveat
- [x] 1.6 Tests (contract fixtures for Anthropic & DeepSeek, schema sanitizer, cost-cap in router, live tests skip without keys)

## STAGE 2: Memory & context continuity
- [x] 2.1 Four memory tiers (working, episodic last 50 persisted w/ compression, semantic user model, procedural A6 skill library w/ ranking & demotion)
- [x] 2.2 Token-capped context builder (~800 tokens / 3200 chars, keyword + recency, stable prompt prefix for caching)
- [x] 2.3 Task continuity detector (CONTINUE / RELATED / NEW + goal stack + interruption/resume)
- [x] 2.4 Voice commands for memory ("yaad rakho", "bhool jao", "pichla kaam kya tha?", "kal maine kya kiya?")
- [x] 2.5 Memory page (view/edit/delete tiers, export JSON, forget everything; Phase F opt-in separate)
- [x] 2.6 Tests (40 multi-turn conversation scripts, restart persistence, zero-planning-call skill reuse)

## STAGE 3: Speed
- [x] 3.1 Latency budget & breakdown per task (STT, understand, plan, tool, verify) + Logs p50/p95 card
- [x] 3.2 Instant canned acknowledgement phrases ("Theek hai", "Ek second", "Kar raha hoon")
- [x] 3.3 Do less per request (skip model on rules, parallel init, cache/debounce)
- [x] 3.4 Cascade routing + optional hedged interactive requests (off by default for paid)
- [x] 3.5 Pre-warm context & latency tracker wired into WorkspaceHub
- [x] 3.6 `npm run bench:latency` passing (`ack=0.03 ms`, `total p50=918 ms`, `p95=1086 ms`)

## STAGE 4: Intelligence upgrades
- [x] 4.1 Plan-Act-Reflect with Critic service (max 2 rounds/checkpoint, evidence check)
- [x] 4.2 Confidence scoring & escalation threshold
- [x] 4.3 Skill library reuse wired into WorkspaceHub orchestrator
- [x] 4.4 Two config-only specialist profiles: `writer` (draft-only, never auto-sends) & `office` (real `.xlsx` creator w/ formulas & read-back verify)
- [~] 4.5 User adaptation surfaced on Memory page (full automated habit learning ongoing)
- [x] 4.6 Evals: `eval:understand` (64/64 routing) + `eval:tasks` (30 mocked tasks across all 6 profiles), reported in `docs/EVAL_NOTES.md`

## STAGE 5: No raw errors (resilience & friendly replies)
- [x] 5.1 Zero stack traces / HTTP codes / JSON blobs / `Error:` / `undefined` / `[object Object]` on UI or TTS
- [x] 5.2 Failure taxonomy (17 classes) w/ ordered recovery steps
- [x] 5.3 Reply engine: rotated pre-written reply bank (6+ varied phrasings/class/lang: EN, HI, Hinglish) + offline fallback
- [x] 5.4 Calm quota/slowness status & live `QuotaPanel`
- [x] 5.5 Calm status banners w/ action buttons (`Report problem`, `Open Dashboard`)
- [x] 5.6 Self-healing startup checks (config recovery, Electron binary repair, preload guard)
- [x] 5.7 Chaos test suite covering 15 injected failure modes x 3 languages (EN/HI/Hinglish)

## STAGE 6: Natural Indian voice & microphone experience
- [x] 6.1 Language-aware voice selection policy (hi-IN, Hinglish via Gemini TTS/en-IN/hi-IN Devanagari, en-IN default, never silent British fallback)
- [x] 6.2 Gemini TTS adapter (`responseModalities: ['AUDIO']`, PCM16->WAV) + speech text normalizer + canned audio cache
- [x] 6.3 Voice Lab page (audition HI/Hinglish/EN, per-language voice/speed/pitch, "Make it sound natural" auto-pick, Windows Speech hint)
- [x] 6.4 Redesigned large 88px mic button (idle/listening/processing/speaking/muted/unavailable, live level ring, device picker, Stop)
- [x] 6.5 Tests (voice policy, normalizer, canned cache, Gemini TTS WAV)

## STAGE 7: New theme, floating toggle & widget (with design review loop)
- [x] 7.1 Three themes: Aurora (dark default), Paper (light), Midnight (AMOLED) + Auto; saffron->magenta->indigo accent gradient; Inter + Noto Sans Devanagari; reduced motion
- [x] 7.2 Upgraded ~56px floating orb widget (drag/snap/clamp/per-monitor memory, spring expand/collapse, motion states, right-click native menu, live config/expand sync)
- [x] 7.3 Dashboard rebuilt on new tokens (animated sidebar, Voice Lab, Memory Tiers, Spend Ledger, Latency Grid, Writer & Office tools, Command Palette, responsive)
- [x] 7.4 Design review loop (3 rounds capturing screenshots in `media/design-review/` & fixing findings)
- [x] 7.5 Quality gates (bundle ~168 KB gz << 400 KB budget, zero console errors, reduced-motion CSS)

## STAGE 8: Final Audit
- [ ] 8.1 Fresh `npm ci`, `npm run verify`, `eval:understand`, `eval:tasks`, `bench:latency`, chaos tests, `test:live`, `smoke:real` (where possible), secrets audit, `git ls-files .env` empty, README/docs/media refreshed

## FINAL: Live End-to-End Test (2 consecutive passes)
- [ ] F1 Run scenarios a-m visibly via Playwright `_electron.launch` + real driver; fix as you go; log `.agent/e2e/FIXES.md` & `.agent/e2e/REPORT.md`; 2 consecutive passes; recreate `.agent/DONE`
