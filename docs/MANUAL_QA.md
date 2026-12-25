# Manual QA Checklist (Requires Human Eyes / Hands)

Run `npm start` first and confirm main-process logs print `[SELF-TEST][dashboard] PASS — preload bridge active (Electron 35.0.0)`.

1. **Zero-key / Preload sanity**: Confirm there is NO red `Electron Preload Bridge Missing` error and NO `BROWSER PREVIEW - NOT CONNECTED` banner inside Electron. Also confirm zero Electron insecure-CSP warnings appear.
2. **Real Connections & Refresh**: Open **Connections**, verify Groq/Gemini/OpenRouter show `Configured`, click **Test** (expect `OK (<latency>ms)`), click **Refresh Models** (expect per-provider `Found X, shown Y (Np) · live` rows and `untagged` models visible under **Show all**).
3. **Capability Probe & Auto-configure chains**: Click **Probe Top Models** (expect ≤20 calls, 429 handled cleanly if hit), then click **Auto-configure chains**. Open **Fallback Chains** and confirm working real models appear in order (Groq → Gemini → OpenRouter → Ollama) with no `mock`.
4. **Mock | Real Desktop Switch**: On **Home**, click **Real**. Expect a one-time confirmation dialog. Confirm the **Floating Bar (`Ctrl+Space`)** pill shows `Real`.
5. **Real End-to-End Task 1 (Notepad)**: Press `Ctrl+Space`, type `"open notepad and type hello from zyp"`.
   - *Expected*: Real vision+tools model opens Notepad, types `hello from zyp`, verifies on screen, task card shows provider/model, `Driver: Real`, steps, and `Done (Real)`.
6. **Real End-to-End Task 2 (Chrome + YouTube)**: Press `Ctrl+Space`, type `"open chrome and search lofi music on youtube"`.
   - *Expected*: Chrome/YouTube opens to `lofi music` search results; task card shows `Done (Real)`.
7. **Real End-to-End Task 3 (Hinglish Calculator)**: Press `Ctrl+Space`, type `"calculator kholo aur 25 guna 4 karo"`.
   - *Expected*: Calculator opens and computes `100`, task replies in Hinglish Roman script, card shows `Done (Real)`.
8. **Automated Real Smoke Script**: Run `npm run smoke:real`.
   - *Expected*: Notepad open/type/verify/close + Calculator 25*4 verify 100/close all print `[PASS]`.
9. **Kill Switch**: Start a multi-step command and press `Esc`.
   - *Expected*: Task aborts immediately (<500 ms) with verdict `Stopped`.
10. **Safety Mode (Ask-for-risky)**: Confirm **Safety** defaults to `Ask-for-risky`. Trigger a risky action (e.g. closing unsaved window with `Alt+F4`) and confirm the Approve/Deny banner appears.
11. **Voice PTT (`Ctrl+Alt+Space`) & Mic Test**: Open **Voice**, click **Test microphone (3s)** and speak a Hinglish phrase. Expect transcript, language, and latency. Press `Ctrl+Alt+Space` to test end-to-end push-to-talk.
12. **Diagnostics Export**: Open **Logs**, click **Copy diagnostics**, paste into a notepad/editor, and confirm app version, OS/DPI/monitors, driver mode, provider attempts, and last 20 steps appear with **zero** API keys or screenshots.
13. **Notepad Open & Graceful Close**: Press `Ctrl+Space`, run `"open notepad"`, then `"notepad band karo"` (fast path).
    - *Expected*: Notepad opens and closes cleanly via `WM_CLOSE` with zero screenshots; if unsaved text is present, Zyp stops and asks you instead of clicking "Don't Save".
14. **Volume Control (Hinglish)**: Press `Ctrl+Space`, run `"volume badhao"`.
    - *Expected*: System volume increases one step via fast path; task card shows `executionPath: fast`.
15. **YouTube Lofi (Hinglish)**: Press `Ctrl+Space`, run `"youtube pe lofi chalao"`.
    - *Expected*: Opens YouTube lofi search results in Edge/Chrome without vision clicking.
16. **Hindi Government Form Fixture (Navigator Safety)**: Inspect `test/fixtures/gov-form-mixed.html` with Navigator safety helpers (`checkOfficialDomainTrust`, `buildFormPreviewTable`).
    - *Expected*: Official `.gov.in` passes; look-alike domains trigger loud `danger` warning; CAPTCHA, OTP, password, Aadhaar/PAN fields are flagged `[USER ENTERS MANUALLY]`; zero personal numbers retained in logs/memory.
17. **Research Run (5-Slide Deck)**: Run Researcher workflow on a chosen topic for 5 slides (`buildResearchArtifacts`).
    - *Expected*: Creates `assets/`, `notes.md`, `sources.md`, and opens cleanly in PowerPoint/LibreOffice as a real `.pptx` with speaker notes and cited sources (uncited stats flagged low confidence).
18. **Coder Fix on Sample Project**: Point `CoderService` at a disposable sample repo inside an approved folder with a failing test.
    - *Expected*: Creates git checkpoint, runs allowlisted tests, patches bug (≤8 iterations), displays diff, and one-click revert restores the original state.
19. **Sikhao Record & Replay**: Speak/enter `"Zyp, seekho"`, open Notepad and type text (plus attempt a password field), then say `"ho gaya"`.
    - *Expected*: Compiles an A6 plan using intent/control names (no pixel positions), skips password/OTP fields, and replays cleanly.
20. **Hinglish Dictation Mode**: Trigger dictation (`runDictation`) with `"professional English mein"` rewrite.
    - *Expected*: Transcribes audio via Groq Whisper first, rewrites cleanly, and pastes via clipboard into the focused editor.
21. **Local Memory Toggle, Exclusions & Delete**: Enable Memory explicitly (default is `false`), visit a normal doc and a banking/gov login URL, search for a phrase from the doc, then click delete-all.
    - *Expected*: Normal snippet is searchable with source; banking/incognito/gov login pages are excluded; PII/secrets are redacted; delete-all empties storage completely.
22. **IDLE Tic-Tac-Toe (No Staircase, Idempotent Paste, F5, Output)**: Open Python IDLE, run `"Open IDLE, open a new file, write a tic tac toe game"`.
    - *Expected*: Opens an Editor file (`Ctrl+N`, not Shell), dismisses popup (`Escape`), pastes via `Ctrl+A`+`Ctrl+V` with exact indentation (zero staircase, zero duplication, zero cutoff), verifies by read-back, saves inside `Documents\Zyp\scratch\`, and runs via `F5` without errors.
23. **IDLE Calculator Program (Hinglish)**: Run `"idle mein calculator program likho aur chalao"`.
    - *Expected*: Routes to **Coder** profile (UI mode), compiles cleanly with `py_compile`, pastes accurately, runs cleanly.
24. **Auto Voice Conversation (Hindi / Hinglish)**: Switch Voice mode to **Auto** on the Voice page or floating orb. Speak a Hindi/Hinglish request and let Zyp speak back.
    - *Expected*: Echo gate prevents self-triggering, hallucination filter drops silence artefacts, reply stays <=2 sentences, returns to standby after ~20s idle.
25. **Stop Button & Voice `"ruko"`**: While Zyp is acting or speaking, click **Stop** (Dashboard/Widget), press `Esc`, or say `"ruko"` / `"stop"` / `"chup"`.
    - *Expected*: Stops TTS, listening, and active task within <500 ms.
26. **Floating Orb Drag, Edge Snap & Multi-Monitor Memory**: Launch `npm start`, verify the collapsed widget is a compact ~56px transparent orb (does not steal focus), drag it across the screen (and second monitor if available), release to snap to nearest edge, restart, and verify remembered position clamps inside visible work area.
27. **Themes, Reduced Motion & Command Palette (`Ctrl+K`)**: Switch **Settings → Theme** across `Dark`, `Light`, and `Auto`; toggle **Reduce motion** and verify animations stop; press `Ctrl+K` to jump across Dashboard tabs; inspect visual layout and keyboard navigation.
28. **Phase 3 Dashboard Tabs Check**: Click through `Tasks`, `Agents`, `Capabilities`, `Quota`, `Routines`, `Workspaces`, `Memory`, `Research`, `Navigator`, and `Coder`. Verify zero console errors and that `Capabilities` toggles persist and `Memory` defaults to `Disabled`.
29. **Phase 4 — 10-Command Continuous Hinglish Session**: Open Notepad via `"notepad kholo"`, type `"kal meeting 10 baje hai"`, save via `"isko save kar do"`, close via `"ise band karo"`, reopen via `"wahi file dobara kholo"`, switch to `"volume badhao"`, then `"pehle wali file mein aur ek line add karo"`. Confirm follow-ups resolve pronouns smoothly without re-asking.
30. **Phase 4 — Voice Lab Indian Voice Check**: Open **Voice**, click **Make it sound natural**, then **Audition** Hindi, Hinglish, and English samples. Confirm the chosen voice sounds natural and Indian (not British). Test your real microphone in a quiet and noisy room.
31. **Phase 4 — Anthropic & DeepSeek Keys + Spend Cap**: On **Connections**, add your real Anthropic / DeepSeek key, verify the `Paid` badge and **Test** result, set a tiny daily cap (e.g. `0.01`), and verify the Spend Ledger on **Quota** stops further paid calls cleanly with a friendly message.
32. **Phase 4 — Mic Button States & Live Ring**: Tap the 88px Mic orb on **Voice** and speak; confirm state changes cleanly (`idle` → `listening` w/ live level ring → `processing` → `idle`), test Mute/Unmute and Stop, and test switching input devices.
33. **Phase 4 — Floating Orb Drag/Snap & Multi-Monitor**: Drag the compact saffron→magenta→indigo orb across one or two monitors, right-click for the native menu (Voice mode, Mute, Real/Mock, Dashboard, Quit), and verify expand/collapse stays unclipped and never steals focus when collapsed.
34. **Phase 4 — Aurora / Paper / Midnight Themes**: Switch **Settings → Theme** across `Aurora`, `Paper`, `Midnight`, and `Auto`. Confirm contrast, scrollbars, and Devanagari rendering look clean with `Reduce motion` both off and on.
35. **Phase 4 — Offline / Network-Unplugged Replies**: Disconnect internet briefly and run a command. Confirm Zyp stays calm, never shows raw HTTP/stack-trace errors, and answers with a friendly language-matched offline reply while keeping local rules working.
36. **Phase 5 — Listen to Saved Voice Samples & Choose Persona**: Open `.agent/e2e/audio/` (or click **Hear** in **Voice** for Hindi, Hinglish, and English across *Zyp Pro*, *Zyp Warm*, and *Zyp Crisp*). Judge naturalness, accent, and pacing, and save your preferred persona.
37. **Phase 5 — Hands-Free Orb Voice (Dashboard Closed)**: Close the Dashboard window so only the `48×48` floating orb remains. Tap the orb (and test hold-to-talk >340 ms) in both a quiet and noisy room; confirm the concentric ring follows your mic level and replies play aloud.
38. **Phase 5 — Widget Controls & Multi-Monitor Drag**: Double-click the orb to expand to the `380×56` single-row bar; test **Send**, **Stop**, **Mute**, **Minimize** (back to `48×48` orb), **Close** (hides to tray), `Ctrl+Space` restore, right-click menu, and dragging across one or two monitors with zero size growth.
39. **Phase 5 — Minimal 5-Item Dashboard & Themes**: Switch `Auto`, `Aurora`, `Paper`, and `Midnight` themes in **Settings**; confirm the 5 labeled nav items (`Home`, `Activity`, `Voice`, `Connections`, `Settings`) feel calm, legible, and properly proportioned at your Windows DPI scale.
40. **Phase 5 — Motion Feel & Reduced Motion**: Judge orb breathing/listening/thinking/speaking rings and **Settings → Reduce motion** (static glow, zero looping animation).
41. **Phase 5 — "Why didn't it respond?" Diagnostics**: Speak very quietly, stay silent, or tap quickly (<350 ms), then open **Voice → Show details** and verify each segment reports duration, RMS level, and a calm reason.
42. **Phase 6 — No Technical Error Speech/Text**: Disconnect internet or use an invalid key and trigger a command. Confirm Zyp speaks and displays only friendly plain language (never `AbortError`, `"Gemini request aborted"`, HTTP codes, or stack traces).
43. **Phase 6 — 30-Command Voice Test Set (`eval:voice`)**: Open **Voice**, record the 30 Hindi/English/Hinglish phrases (saved locally in gitignored `voice-testset/`), then run `npm run eval:voice` to benchmark your real STT accuracy.
44. **Phase 6 — Continuous Conversation & Sleep/Wake**: Reply after Zyp finishes speaking (confirm mic reopens *after* playback finishes with a soft chime and no speaker feedback), say `"bas"` / `"Zyp so jao"` to sleep, `"Hey Zyp"` (or click orb) to wake, and adjust the auto-sleep timer (default 2 min).
45. **Phase 6 — 3-Minute Typing Noise Test**: Type normally for 3 minutes without addressing Zyp; verify zero unsolicited tasks appear and background chatter/TV does not trigger actions.
46. **Phase 6 — Persona & Banter Feel**: Run casual chat, a joke request, a failure, and an urgent/serious request (e.g., tax deadline); confirm Zyp matches your language/script, avoids repeated openings, and never jokes during failures, confirmations, or serious moments.
47. **Phase 6 — Task Feedback & Learned Items**: Open any task card on **Home**, test **Thumbs up / Thumbs down** + `"What I meant"`, then open **Settings → Show details → Learned items** to inspect, edit, delete, or reset learned habits and site cards.
48. **Phase 6 — Zyp Branding & Legacy Migration**: Confirm window title, tray menu, dashboard, and widget all show **Zyp**, migrated keys/settings work under `%APPDATA%\zyp`, and `%APPDATA%\saathi` remains untouched as backup.
49. **Phase 7 — Awareness Default Off & Indicator**: Confirm **Settings → Show details → Awareness** starts `Off` with zero eye dot on the orb. Toggle ON and verify the emerald dot appears on the collapsed orb and active eye icon on the expanded bar; say `"Zyp, mat dekho"` to pause instantly.
50. **Phase 7 — `"Ye kya hai?"` & Watchers**: With observation ON, open a test error dialog or Hindi page and ask `"ye kya hai?"` / `"summarize this page"`. Add `"jab download ho jaye to batana"` or `"build fail ho to dekhna"`, confirm it appears under **Awareness** watchers, survives restart, and fires once.
51. **Phase 7 — Privacy Exclusions & Sent Log**: Open a fake bank/password/Incognito window and ask `"ye kya hai?"`. Confirm Zyp refuses politely and **What did you see/send?** shows zero entries for that window.
52. **Phase 7 — Proactive Rate Limit & `"abhi nahi"`**: Trigger a test build error in an enabled app, confirm one calm remark offers help (never acts automatically), say `"abhi nahi"` to snooze 30 min, and verify you never get spammed.
