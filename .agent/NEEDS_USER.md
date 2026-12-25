# Needs User Judgement (`[~]`) — Zyp Phase 7

Automated checks (`49/49` files, `278/278` tests), `audit:secrets`, visual bar check, and **two consecutive clean live E2E passes (`p7-run1` & `p7-run2`, `10/10` each)** passed. Only your real machine, ears, eyes, and daily workflows can judge the items below:

1. **Real 10-minute background awareness CPU check**: Toggle **Awareness** ON (`Eye` icon on the Floating Bar or **Settings → Show details → Awareness**) during 10 minutes of normal switching between Notepad, browser, and Explorer. Confirm idle CPU stays low (<3%) and zero unexpected remarks or model calls occur.
2. **Real `"ye kya hai?"` & Windows Hindi/English OCR**: Open a real build error dialog or Hindi webpage (non-sensitive), confirm the active window isn't excluded, and ask `"ye kya hai?"` / `"summarize this page"`.
3. **Real browser download watcher**: Say `"jab download ho jaye to batana"`, download a harmless test file, and confirm Zyp notifies once and offers to open Downloads (never acting silently on risky actions).
4. **Proactive calm tone**: Set **Speak up** to `Helpful`, hit a real build error in VS Code/terminal, confirm the remark feels calm and non-intrusive, and test saying `"abhi nahi"` to snooze 30 minutes.
5. **Free-tier provider privacy notice**: Read [docs/AWARENESS.md](../../docs/AWARENESS.md) — free cloud provider tiers may log submitted text/images; keep Awareness OFF or use local Ollama on sensitive content.
6. **Carry-over Phase 6 human items**: Record the 30-command local voice test set (`npm run eval:voice`), test real room microphone & clatter, judge voice timbre (*Zyp Pro/Warm/Crisp*), and check behind-login sites (LinkedIn reCAPTCHA not bypassed; IRCTC automation blocked). Keep `%APPDATA%\saathi` backup until satisfied with `%APPDATA%\zyp`.
