# Saathi Phase 5 Plan (Stages 0 -> 5 -> FINAL)

Status marks: `[x]` done (verified), `[~]` partial (human ears/eyes/hardware sign-off).

## STAGE 0: Test like a human
- [x] 0.1 Real-input rig (`scripts/human-rig.mjs` + env-gated `SAATHI_DEBUG_RIG=1` telemetry)
- [x] 0.2 Scale matrix (`real` 1.25x, `1.0x`, `1.25x`, `1.5x`, `2.0x`): 50 drags each, `maxDrift=0`, zero work-area escapes, CSV saved
- [x] 0.3 Voice rig (`#audio-host` Web Audio playback + `AnalyserNode` RMS + saved WAVs in `.agent/e2e/audio/` + `src/main/testing/wer.ts`)
- [x] 0.4 Density & size lint (`scripts/density-lint.mjs`): PASS 3/3 at 100%, 125%, 150%

## STAGE 1: Floating widget — rebuilt from scratch
- [x] 1.1 Fixed DIP geometry (`48×48` orb, `380×56` bar, `380×220` drawer max), locked min/max, explicit `setBounds`, `display-metrics-changed` handler
- [x] 1.2 Drag from orb/handle via rAF-throttled `widget:moveTo(x,y)`, explicit `no-drag` + `stopPropagation` on buttons, snap & clamp
- [x] 1.3 Working controls: Minimize, Close to tray, `Ctrl+Space` restore, right-click menu, Stop, Mute
- [x] 1.4 Orb owns voice trigger (works with Dashboard closed via `#audio-host`), tap/hold/double-click gestures
- [x] 1.5 SVG concentric audio-reactive orb rings + reduced-motion static glow
- [x] 1.6 Verified across 5-scale drag matrix (`maxDrift=0`)

## STAGE 2: Voice input that actually works
- [x] 2.1 Single hidden `#audio-host` window + explicit `setPermissionRequestHandler` & `setPermissionCheckHandler` for `'media'`
- [x] 2.2 Three plain modes: **Tap**, **Hold** (`Ctrl+Alt+Space`), **Hands-free** (default Tap when offline wake model absent w/ plain hint)
- [x] 2.3 "Why didn't it respond?" diagnostic panel (last 10 segments)
- [x] 2.4 3 s noise-floor calibration & low-mic calm warning (`"Low volume — mic bahut dheema hai"`)
- [x] 2.5 Whisper round-trip transcripts verified across HI/Hinglish/EN (`WER=0` HI, `0.2` EN, Hinglish spoken cleanly in Hindi script)
- [x] 2.6 Verified by `e2e-phase5.mjs` & `phase5VoiceAndWidget.test.ts`

## STAGE 3: Voice output that sounds professional
- [x] 3.1 Personas: *Saathi Pro* (`Charon`), *Saathi Warm* (`Kore`), *Saathi Crisp* (`Puck`)
- [x] 3.2 Live-probed **Gemini 3.8 Flash Lite TTS** (native `audio/wav`) -> disk cache (`2–3 ms` hit) -> Windows Indian voice last resort (`hi-IN`/`en-IN`, never `en-GB`/`en-US`); Kokoro vs Piper documented in **D013**
- [x] 3.3 Language-aware style prompts + per-language saved overrides + `"Spoken by:"` label + `voiceUsed` logging
- [x] 3.4 Speech shaping (<=2 sentences, strips paths/URLs/markdown/symbols)
- [x] 3.5 Simplified Voice Lab (persona, side-by-side HI/Hinglish/EN samples, "Make it sound natural")
- [~] 3.6 Subjective naturalness/timbre judgement (requires human ears — WAVs saved in `.agent/e2e/audio/`)

## STAGE 4: Minimal, calm dashboard
- [x] 4.1 Two static HTML mockups (`docs/design/mockup-a.html`, `mockup-b.html`), Mockup A picked in `DECISIONS.md`
- [x] 4.2 Simple mode: 5 labeled nav items (`Home`, `Activity`, `Voice`, `Connections`, `Settings`)
- [x] 4.3 Home: calm ~780px centered layout, greeting, command bar + mic, single status chip, last 3 tasks + timeline side sheet
- [x] 4.4 Connections: compact provider rows + single **Auto-configure** button + `Show details`
- [x] 4.5 Voice: single calm card + `Show details — Why didn't it respond?`
- [x] 4.6 One Indigo `#5b6cf9` visual system, flat 1px surfaces, gradient only on orb, `14px` base / `12px` min, `>=32px` targets, Aurora/Paper/Midnight skins (default `auto`)
- [x] 4.7 Subtle transitions + reduced motion
- [x] 4.8 3-round design review (`media/design-review/phase5/round1..3/`) at 100% & 150%
- [x] 4.9 `npm run lint:density` passing 3/3

## STAGE 5: Regression & audit
- [x] 5.1 `verify` (`41/41` files, `227/227` tests), `bench:latency`, `eval:understand`, `eval:tasks`, `audit:secrets`, `docs/VOICE.md`, `README.md`, `docs/MANUAL_QA.md`

## FINAL: Live End-to-End Test (2 consecutive passes)
- [x] F1 Two consecutive `10/10` passes (`p5-run1`, `p5-run2`) with real Gemini 3.8 TTS WAVs saved, real Web Audio RMS, zero DIP drift, zero console/CSP errors; `.agent/DONE` recreated
