# Saathi Phase 5 Live E2E Report

Two consecutive clean full passes executed visibly on Windows x64 (`Electron 35.0.0`, real display scale `1.25x`) via `node scripts/e2e-phase5.mjs`:

- **Pass 1 (`p5-run1`)**: `.agent/e2e/2026-12-23T15-48-27-187Z-p5-run1/` — **10/10 PASS** (27s)
  - Saved spoken WAVs: `.agent/e2e/audio/2026-12-23T15-48-27-187Z-p5-run1/`
- **Pass 2 (`p5-run2`)**: `.agent/e2e/2026-12-23T15-49-59-011Z-p5-run2/` — **10/10 PASS** (42s, disk WAV cache hit!)

## Scale Matrix (`npm run rig:human`, 50 drags each = 250 total drags)
| Scale Label | Actual `scaleFactor` | Initial DIP Size | Max DIP Drift | Escaped Work Area | Result |
| --- | --- | --- | --- | --- | --- |
| `real` | `1.25` | `48×48` | **`0`** | `false` | PASS |
| `1.0` | `1.0` | `48×48` | **`0`** | `false` | PASS |
| `1.25` | `1.25` | `48×48` | **`0`** | `false` | PASS |
| `1.5` | `1.5` | `48×48` | **`0`** | `false` | PASS |
| `2.0` | `2.0` | `48×48` | **`0`** | `false` | PASS |

## Density Lint (`npm run lint:density`)
- `1.0x`, `1.25x`, `1.5x`: **PASS 3/3** — `simpleNavCount=5`, `unlabeled=0`, `homeAboveFoldCards=2`, `baseFontPx=14`, `minFontPx=12`, `smallTargets=[]`, `horizontalOverflow=false`, `homeVerticalOverflow=false`.

## Live Scenario Results (`p5-run1` & `p5-run2`)
| Scenario | Pass 1 | Pass 2 | Measurements & Evidence |
| --- | --- | --- | --- |
| a) Startup | PASS | PASS | `ping.ok=true`, `navCount=5`, `homeFits=true`, `cspWarnings=0` |
| b) Widget drag (50x) | PASS | PASS | `scale=1.25`, `maxDrift=0`, `outOfBounds=false` |
| c) Widget controls | PASS | PASS | `bar=380×56`, `minTarget=32px`, `minCollapsed=true`, `closedHidden=true`, `restored=true` |
| d) Orb voice pipeline | PASS | PASS | `audioStarted=true` inside hidden `#audio-host` w/ media permissions granted |
| e) Why didn't it respond | PASS | PASS | `segments=2`, `latestReason="Low volume — mic bahut dheema hai"` |
| f) Voice output & WER | PASS | PASS | **Pass 1** (live Gemini 3.8 Flash Lite TTS `Charon`): `hi` `rms=0.4958` `3047ms`, `hinglish` `rms=0.2858` `3240ms`, `en` `rms=0.2382` `2269ms`. **Pass 2** (disk cache): `hi` `3ms`, `hinglish` `3ms`, `en` `2ms`. Verbatim Groq Whisper transcripts: HI `"नमस्ते, मैं साथी हूँ."` (**WER 0.00**), Hinglish `"ठीक है, नोटपैड खोल रहा हूँ."` (clean Hindi speech; numeric WER `1.67` only because ref was Roman while Whisper transcribed Devanagari), EN `"Good evening. I am Sally."` (**WER 0.20**). |
| g) Dashboard minimalism | PASS | PASS | `5` nav items, `>=14px`, zero overflow |
| h) Themes & reduced motion | PASS | PASS | Aurora, Paper (reduced motion), Midnight captured cleanly |
| i) Phase 4 regression | PASS | PASS | `cont=true`, `nav=official`, `leak=false`, `killMs=4ms/5ms`, `pptx=true` |
| Console & CSP cleanliness | PASS | PASS | `consoleErrors=0`, `cspWarnings=0` across Dashboard, Orb, and AudioHost |

Subjective sound quality, motion feel, and real-room mic behavior are listed honestly in `.agent/NEEDS_USER.md`.
