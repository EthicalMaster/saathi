# Needs User Verification (`[~]`)

Everything automated passed locally and across 2 consecutive live E2E runs (`14/14` each). The items below require human eyes, ears, hardware, or optional extra API keys:

1. **Real microphone in quiet & noisy rooms** — Click the 88px Mic orb on **Voice**, test **PTT (`Ctrl+Alt+Space`)**, **Wake**, and **Auto** modes, and confirm `"ruko"` / `"stop"` interrupts speech cleanly.
2. **Voice Lab naturalness** — Audition **Hindi**, **Hinglish**, and **English** samples on **Voice** (and optionally click **Make it sound natural**). On this Windows host `Microsoft Hemant (hi-IN)` and `Microsoft Heera (en-IN)` are installed; optionally install Microsoft natural/neural Indian voices in Windows Settings if you prefer softer timbre.
3. **Anthropic & DeepSeek real keys + spend cap** — If you want to enable paid escalation tiers, enter your real keys in **Connections**, verify **Test**, set a low daily cap (e.g. `0.01`), and check the **Spend Ledger** on **Quota**.
4. **10-command continuous Hinglish desktop session** — Walk through item 29 in `docs/MANUAL_QA.md` (`notepad kholo` -> `likho` -> `save` -> `band` -> `dobara kholo` -> `volume badhao` -> `pehle wali file mein aur ek line`).
5. **Multi-monitor floating orb drag/snap** — If you use two monitors, drag the orb across screens, restart, and confirm edge snapping & position clamping.
6. **Network-unplugged offline test** — Temporarily disconnect Wi-Fi and verify Saathi returns calm language-matched offline replies with zero raw errors.
7. **Three themes visual sign-off** — Review `Aurora`, `Paper`, and `Midnight` themes in **Settings** (`media/design-review/round3/` captures are saved in-repo).
