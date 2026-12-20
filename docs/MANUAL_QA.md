# Manual QA Checklist

- [ ] Launch with zero API keys (`npm start`). Confirm Dashboard opens with Mock provider active and no errors.
- [ ] Run `"YouTube kholo aur lofi music search karo"` from Home tab. Confirm status updates and task appears in Recent Tasks.
- [ ] Press `Ctrl+Space` to toggle the Floating Bar; submit a Hinglish command; press `Esc` to confirm instant stop.
- [ ] Open **Connections**, save a valid `GROQ_API_KEY`, click **Test** (confirm OK + latency), click **Refresh Models**, and verify Whisper + Llama models appear.
- [ ] Filter models by `vision` and `stt`; add a custom model and confirm it persists across restart.
- [ ] Open **Fallback Chains** and reorder entries using ↑ / ↓ buttons.
- [ ] Open **Safety**, switch between *Hands-free*, *Ask-for-risky*, and *Ask-always*, and verify confirmation banner appears for risky actions.
- [ ] Open **Logs** and confirm attempt logs show latency/outcome with zero API keys or raw audio leaked.
- [ ] Toggle Dark / Light theme in **Settings**.
- [ ] Optional Windows real-driver check: run `npm run smoke:notepad` and verify Notepad opens and receives the harmless test string.
