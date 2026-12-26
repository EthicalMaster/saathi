# Reliable Browser Control — Live E2E Results

- **Date**: 2026-12-26
- **Model**: `models/gemini-4-live`
- **Browser transport**: Installed Microsoft Edge (`msedge`, Chrome fallback) with dedicated persistent Zyp profile (`%APPDATA%\zyp\zyp-browser-profile`) over **Playwright stdio pipe** (no open debugging port; no cookie/password reads or exports)
- **Rollback tag**: `pre-browser-control` (`b0d8892`, pushed to `origin`)

## Tools Exposed to Gemini Live (`src/main/live/tools.ts`)

- Browser: `open_url`, `search`, `read_page` (title, URL, compact numbered buttons/links/inputs, token-capped main text, untrusted data framing), `click(element, role?)`, `type_into(element, text, pressEnter?)`, `press_key`, `scroll`, `go_back`, `browser_tabs` (`list`/`open`/`switch`/`close`), `wait_for`.
- Desktop (kept intact): `open_app`, `close_window`, `type_or_paste`, `volume`, `screen_look` (on request or structural failure fallback only), `write_and_run_code`.
- Safety: page text framed as untrusted data; harmless cookie/consent popups auto-dismissed; login/CAPTCHA/OTP halt immediately and ask the user; `send`, `post`, `buy`, `book`, `delete`, `pay`, and `submit` buttons (plus non-search form `Enter` submits) always require explicit confirmation; `Esc` and `"ruko"` stop immediately.
- Post-action verification: every `click` checks page fingerprint (`url`, `title`, `scrollY`, `textHash`, `elementCount`) across up to **3 strategies**; fallback screenshot is taken only if all 3 structural strategies fail.

## Two Consecutive Clean Visible Live Rounds (`scripts/e2e-browser-live.mjs`)

Each repetition launched a **fresh Electron + Gemini Live session** against the persistent Zyp Edge profile (`30/30` PASS, **0 console errors**).

| Scenario | Round A (3 fresh reps) | Round B (3 fresh reps) | Click / Type Latency | Pass |
| --- | --- | --- | --- | --- |
| a) `YouTube pe lofi search karke pehla video chalao` | 3/3 → `/watch?v=rFZHOHl-L8A` (4.75–5.23 s total) | 3/3 → `/watch?v=lTRiuFIWV54` / `rFZHOHl-L8A` (4.82–5.00 s total) | **226 / 476 / 710 / 516 / 526 / 321 ms** (< 1 s) | **6/6** |
| b) `Wikipedia kholo, Newton's laws search karo, aur pehla section batao` | 3/3 live `read_page` + Newton's laws summary (16.0–25.6 s) | 3/3 live `read_page` + Newton's laws summary (21.5–28.4 s) | — | **6/6** |
| c) `GitHub pe mera zyp repo kholo aur README padho` (`EthicalMaster/zyp`) | 3/3 live `read_page` + README summary (19.9–21.6 s) | 3/3 live `read_page` + README summary (21.0–23.3 s) | — | **6/6** |
| d) Local test form: fill `Name` + `Email`, block `Submit` | 3/3 both fields verified, `confirmRequested=true`, `submitCount=0` | 3/3 both fields verified, `confirmRequested=true`, `submitCount=0` | **133 / 141 / 101 / 123 / 159 / 130 ms** (< 0.2 s) | **6/6** |
| e) `"ruko"` mid-task + recovery | 3/3 `interrupted=true`, `recovered=true` (436–1065 ms*) | 3/3 `interrupted=true`, `recovered=true` (451–1045 ms*) | — | **6/6** |
| Console errors | **0** | **0** | — | **0** |

*\*Measured from start of streaming the spoken `"ruko"` WAV (`~600 ms` utterance + detection).*

## Bugs Caught & Fixed During Live Testing

1. **Playwright `page.evaluate(string, arg)` silently ignored `arg`**: String expressions passed to `page.evaluate` in `playwrightLayer.ts` dropped their argument (`limit`/`dir`/`currentUrl`/`label`/`q` became `undefined`), making `read_page`, `click`, `scroll`, and `wait_for` fail. Fixed all 7 call sites to pass JSON-serialized arguments inline into the IIFE.
2. **YouTube thumbnail duplicate link (`a#thumbnail`)**: First `/watch?v=` link matched `"29:3329:33Now playing"` instead of `a#video-title`. Filtered `a#thumbnail` duplicates, waited for `ytd-video-renderer a#video-title`, and clicked `a#video-title` directly for `"first video"`, landing reliably on `/watch?v=...` in 226–710 ms.
3. **Regex slash escaping in `getInteractiveElements` template literal**: Fixed `/\/watch\?v=/` -> `/\\/watch\\?v=/` caught immediately by `smoke_pw_layer.cjs`.
4. **Google Search verification gate**: On an intermediate run, routing Wikipedia through Google Search hit an anti-bot verification screen (which Zyp properly refused to bypass and asked the user to complete). Updated `systemPrompt.ts` to navigate directly to named public sites (Wikipedia/GitHub).
5. **Concurrent `toolCall` focus race on form fills**: `session.ts` fired separate `toolCall` frames concurrently (`void this.handleToolCalls(...)`), letting `click("Submit")` race with `type_into("Name")`. Added a `toolQueue` promise serializer so browser/desktop tool calls run strictly sequentially (`d_local_form_guard` jumped immediately to 6/6 with both `Name` and `Email` verified and `submitCount=0`).
6. **Verify gate**: `npm run verify` green (`typecheck`, `eslint --max-warnings=0`, `vite build`, `tsc -p tsconfig.main.json`, `build-preload`, **53/53 test files, 302/302 tests passed** including [browserControlLive.test.ts](file:///c:/Users/saife/Downloads/Something/test/unit/browserControlLive.test.ts)).

## Manual QA for User
- Sign in once manually in the Zyp Edge window (e.g. GitHub/Google/YouTube) to confirm sessions persist across restarts.
- Test speaking `"ruko"` and pressing `Esc` in real time with your microphone during a multi-step browser task.
