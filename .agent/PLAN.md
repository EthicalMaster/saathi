# Zyp (formerly Saathi) Phase 6 Plan (Stages 1 -> 6 -> FINAL)

Status marks: `[x]` done (verified), `[~]` partial (human ears/eyes/hardware or behind-login sign-off), `[ ]` pending.

## STAGE 1: No technical failures ever reach me
- [x] 1.1 Single human-only presentation function (`presentUserMessage` / `presentFailure`) routing every error, abort, timeout, HTTP error, and provider message across TTS, widget, dashboard, and task cards; regression test feeding every error type including `AbortError` and `"Gemini request aborted"`
- [x] 1.2 Internal cancels (preview timeout, race loser, superseded request) are silent and never count as task failure
- [x] 1.3 Every model call has a hard deadline; slow/failed call switches provider/model automatically and continues the SAME task from its last checkpoint without repeating already-done actions
- [x] 1.4 After ~4 s of waiting, emit one short natural line (`"thoda time lag raha hai, ruko"` / EN/HI), keep widget visibly working with cancel; honest final summary of what was/wasn't done + next step
- [x] 1.5 Reproduce journal item 1 (`"gemini request aborted"`) as a regression test

## STAGE 2: Hear me correctly
- [x] 2.1 Live partial text is preview only; final command comes from one clean full-utterance transcription of original audio
- [x] 2.2 Context-aware STT vocabulary hint (installed apps, open windows, site names, recent commands, `"Zyp"`) + general Understand-stage near-miss repair (Damerau-Levenshtein fuzzy against known apps/windows/sites)
- [x] 2.3 Low-confidence + impactful action asks one short `"Matlab X?"` confirmation instead of acting
- [x] 2.4 Proper speech VAD (energy + zero-crossing rate + 120ms attack frames rejecting short transient keyboard clacks & pure silence) + active-capture gate
- [x] 2.5 Voice page 30-command recorder (HI/EN/Hinglish, local-only gitignored) + `npm run eval:voice` comparing STT providers/settings (synthetic fallback clearly labeled)

## STAGE 3: Continuous conversation
- [x] 3.1 Auto-reopen mic strictly AFTER speech playback fully finishes (speaker echo protection; headphone barge-in allowed), with clear listening animation + soft Web Audio chime
- [x] 3.2 Sleep words (`"bas"`, `"Zyp so jao"`, `"stop listening"`), wake (`"Hey Zyp"` accepting `"zip"`/`"jip"` mishearings or orb click), editable auto-sleep idle timer (default 2 min)
- [x] 3.3 Background/TV/low-confidence non-addressed speech never triggers actions while listening
- [x] 3.4 User mouse/keyboard input pauses running desktop action; `"ruko"` and `Esc` stop everything (<500 ms)
- [x] 3.5 Prefer headphones/external mic when connected, fallback to laptop mic/speakers, handle live `devicechange` plug/unplug

## STAGE 4: A real assistant, not a chatbot
- [x] 4.1 One character spec in `config/persona.md` (warm, sharp, friendly colleague; mood/language-aware banter; zero jokes on failures/confirmations/serious/upset moments)
- [x] 4.2 Grounded replies from actual task outcome + planner summary (no extra LLM call when summary exists); 1–2 sentences for actions, free-flowing for chat; anti-repeat ring buffer for openings/jokes; canned bank offline-only
- [x] 4.3 Ordinary conversation answered directly with zero screen capture and zero desktop action
- [x] 4.4 Multi-turn context resolution (`"isme"`, `"wahi wala"`, `"phir se"`, corrections, interruptions) across >= 10 turns
- [~] 4.5 Confirm engine & language-appropriate voice in real playback (HI/EN/Hinglish), samples saved in `.agent/e2e/audio/` (re-verify in Final Live E2E; timbre judgement needs human ears)

## STAGE 5: Learning (from experience, without fine-tuning)
- [~] 5.1 Starter site cards in `config/sites/*.json` (13 sites, NO college site, `irctc.json` `allowAutomation: false`): public pages checked read-only (`linkedin` reCAPTCHA marked `verifiedPublic: false`, `gmail`/`incometax`/`passport-seva` marked unreachable/503; behind-login internals marked unverified)
- [x] 5.2 First-visit read-only exploration builds draft card; trusted only after task succeeds; failures repair/demote; structure only (never personal content)
- [x] 5.3 Task feedback (thumbs up/down + "what I meant") + voice corrections (`"nahi, maine ye kaha tha"`)
- [x] 5.4 Benchmarked local intent classifier (`npm run eval:classifier`): rule router `15/15 (100.0%)` vs Naive Bayes `10/15 (66.7%)` on held-out set -> KEPT rule router
- [x] 5.5 Habit promotion (`minEvidence=3`), unused decay (`halfLifeDays=30`), held-out regression gate, visible/editable/resettable `LearningPanel` under Settings -> Show details

## STAGE 6: Rename to Zyp
- [x] 6.1 Single `BRAND` constant; renamed app, windows, tray, installer, dashboard, widget, docs, prompts, tests, user-facing strings, wake word (kept `AryaBandhu/jiwa` acknowledgement in `README.md`)
- [x] 6.2 Migrate `%APPDATA%\saathi` -> `%APPDATA%\zyp` (`src/main/config/migrateLegacy.ts`: copy, verify `safeStorage` decrypt round-trip, normalize legacy config, keep old folder as backup) + fake-profile test (`stage6Migration.test.ts`)
- [x] 6.3 Renamed GitHub repo (`gh repo rename zyp --yes`) & updated `origin` to `https://github.com/EthicalMaster/zyp.git`
- [x] 6.4 Automated test (`test/unit/stage6BrandZyp.test.ts`) fails if `"Saathi"` / `"साथी"` remains outside migration code and guard tests

## FINAL: Live End-to-End Test (2 consecutive clean passes)
- [x] F1 Scenarios (a)–(i) x 2 consecutive clean passes (`p6-run2` 10/10, `p6-run3` 10/10), `.agent/e2e/REPORT.md`, `.agent/NEEDS_USER.md`, updated `README.md` & `docs/MANUAL_QA.md`, recreated `.agent/DONE`
