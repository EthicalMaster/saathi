# Phase 6 Item Verification Evidence (Items 5–10)

Checked against live code, git commits, automated suites, and `%APPDATA%\saathi\journals\` prior to Stage 1 edits.

| Item | Claim / Issue | Status Before Phase 6 | Evidence |
| --- | --- | --- | --- |
| 1 | Spoke `"Gemini request aborted"` and stopped | **STILL BROKEN (fix in Stage 1)** | Journals `12-24 19:40:29`, `19:41:27`, `20:05:15` all ended `Failed (Real) | path:vision | gemini request aborted` and `session.ts` spoke `evt.message` verbatim via `tts.speak(evt.message)`! |
| 2 | Misunderstands/mishears (`"youtueb"`, `"youtube fr..."`, `"anyone id"`, `"Chrome! Op..."`) | **PARTIAL (fix in Stage 2)** | Journals `12-24 20:01:50–20:07:55` show typo/STT near-misses hitting `open_app` directly without fuzzy repair or vocabulary prompt! |
| 3 | Repeats same phrases / basic chatbot | **STILL BROKEN (fix in Stage 4)** | `replyEngine.ts` uses fixed rotating banks; `chat` rules return hardcoded strings with no anti-repeat memory or `config/persona.md`. |
| 4 | Mic does not reopen automatically after reply | **MISSING (fix in Stage 3)** | `FloatingBar.tsx` / `main/index.ts` do not reopen capture after TTS playback completes; no chime, sleep words, or auto-sleep timer. |
| 5 | Auto-typed & sent commands from keyboard noise | **PARTIALLY FIXED (strengthen in Stage 2.4)** | Commit `db2c96b` added `verbose_json`, script/punctuation/filler filter, active-capture gate, and dashboard-minimize cancel. Still needs proper VAD (ZCR + attack/hang frames rejecting sharp keyboard transients) + live 3-minute clatter/silence test in Final E2E. |
| 6 | Did not remember previous task / went off track | **PARTIAL (verify & deepen in Stage 4.4)** | `SessionContextStore` holds 8 turns and only checks `isko save` / `usme` / `wapas pehle wala`. Does not resolve 10+ turns, `"wahi wala"`, `"phir se"`, corrections, or interruptions cleanly. |
| 7 | Voices sounded bad / wrong accent | **LIKELY FIXED (re-verify in Stage 4.5 + human ears `[~]`)** | Phase 5 switched primary TTS to `gemini-3.8-flash-lite-tts` (`Charon`/`Kore`/`Puck`, `hi-IN`/`en-IN` OS fallback). Saved WAVs verified with Groq Whisper (`WER=0.00` HI, `0.20` EN). Final judgement requires human ears. |
| 8 | Floating widget grew on drag, broken close/min/voice, oversized | **FIXED (re-verify in Final E2E)** | Commit `3698a1c` locked fixed DIP `48×48` / `380×56` / `380×220` (`maxDrift=0` across 250 drags at 5 scales) + `#audio-host` + live listening animation (`bbd9447`). |
| 9 | Dashboard showed too much at once | **FIXED (re-verify in Final E2E)** | Phase 5 rebuilt 5-item sidebar (`Home`, `Activity`, `Voice`, `Connections`, `Settings`), Indigo `#5b6cf9` single accent, density lint PASS 3/3. |
| 10 | Could not close things reliably; staircase code paste | **FIXED (re-verify in Final E2E)** | Graceful `WM_CLOSE` + unsaved-changes stop, Devanagari close homophones (`ff82c6b`), and idempotent clipboard paste + read-back (`bufferWriter.ts`, `stage2CodeWriting.test.ts`). |
