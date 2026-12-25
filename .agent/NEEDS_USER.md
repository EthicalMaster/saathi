# Needs User Judgement (`[~]`) — Zyp Phase 6

Automated checks, `npm run verify` (`48/48` files, `269/269` tests), `lint:density` (`1x`/`1.25x`/`1.5x`), `audit:secrets`, and **two consecutive clean live E2E passes (`p6-run2` & `p6-run3`, `10/10` each)** passed. Only your own ears, eyes, room, and logins can verify the items below:

1. **Real voice & 30-command test set**: Open **Voice**, record the 30 HI/EN/Hinglish phrases (stored locally in gitignored `voice-testset/`), then run `npm run eval:voice` to replace the current `SYNTHETIC` baseline with real STT comparisons on your own voice.
2. **Real 3-minute room clatter & silence test**: Keep Zyp open while typing normally on your mechanical/laptop keyboard and talking casually in the room (not addressing Zyp) for 3 minutes. Confirm zero unsolicited tasks are created and `"Hey Zyp"` / orb tap still wakes cleanly.
3. **Continuous conversation feel**: Test back-and-forth voice replies (mic auto-reopening strictly after playback finishes, soft chime, `"bas"` / `"Zyp so jao"` sleep, auto-sleep after 2 min, headphone plug/unplug).
4. **Persona, banter & humor feel**: Judge whether replies from `config/persona.md` feel warm, natural, non-repetitive, and appropriately serious during failures, confirmations, or urgent prompts.
5. **Audio / voice quality**: Judge the accent, clarity, and pacing of *Zyp Pro* (`Charon`), *Zyp Warm* (`Kore`), and *Zyp Crisp* (`Puck`) in Hindi, Hinglish, and English (plus optional Windows `hi-IN`/`en-IN` offline voices).
6. **Behind-login starter site tasks**: Verify read-only/confirmed interactions on sites behind login (`Gmail`, `Google Drive & Docs`, `WhatsApp Web`, `LinkedIn` — note LinkedIn public landing is gated by reCAPTCHA and was NOT bypassed; `IRCTC` keeps `allowAutomation: false`).
7. **Live GitHub/packaging spot check**: Confirm `https://github.com/EthicalMaster/zyp` loads cleanly (renamed from `saathi`, remote `origin` updated; local folder name kept unchanged) and test `npm run package:win:unsigned` when you want a fresh installer.
8. **Optional Vosk offline wake model**: If you want offline wake-word detection without Push-to-Talk, install a small Vosk model into `%APPDATA%\zyp\models\vosk`.
9. **Backup notice**: Your original `%APPDATA%\saathi` folder was kept intact as a backup after migration to `%APPDATA%\zyp` (`keysDecryptOk: true`). You may delete the old backup once you confirm everything looks right in Zyp.
