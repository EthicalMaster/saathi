# Manual QA Checklist (Requires Human Eyes / Hands)

Run `npm start` first and confirm main-process logs print `[SELF-TEST][dashboard] PASS — preload bridge active (Electron 35.0.0)`.

1. **Zero-key / Preload sanity**: Confirm there is NO red `Electron Preload Bridge Missing` error and NO `BROWSER PREVIEW - NOT CONNECTED` banner inside Electron. Also confirm zero Electron insecure-CSP warnings appear.
2. **Real Connections & Refresh**: Open **Connections**, verify Groq/Gemini/OpenRouter show `Configured`, click **Test** (expect `OK (<latency>ms)`), click **Refresh Models** (expect per-provider `Found X, shown Y (Np) · live` rows and `untagged` models visible under **Show all**).
3. **Capability Probe & Auto-configure chains**: Click **Probe Top Models** (expect ≤20 calls, 429 handled cleanly if hit), then click **Auto-configure chains**. Open **Fallback Chains** and confirm working real models appear in order (Groq → Gemini → OpenRouter → Ollama) with no `mock`.
4. **Mock | Real Desktop Switch**: On **Home**, click **Real**. Expect a one-time confirmation dialog. Confirm the **Floating Bar (`Ctrl+Space`)** pill shows `Real`.
5. **Real End-to-End Task 1 (Notepad)**: Press `Ctrl+Space`, type `"open notepad and type hello from saathi"`.
   - *Expected*: Real vision+tools model opens Notepad, types `hello from saathi`, verifies on screen, task card shows provider/model, `Driver: Real`, steps, and `Done (Real)`.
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
