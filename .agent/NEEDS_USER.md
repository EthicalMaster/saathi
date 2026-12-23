# Needs User Judgement (`[~]`) — Phase 5

Every automated test, scale-matrix drag check (`maxDrift=0`), density lint (`100%/125%/150%`), and live E2E pass (`10/10` × 2) succeeded. Only your own ears, eyes, and physical room can judge the items below:

1. **Listen to the saved Gemini 3.8 Flash Lite TTS WAVs** in `.agent/e2e/audio/2026-12-23T15-48-27-187Z-p5-run1/`:
   - `sample_hi_saathi-pro.wav` (Hindi)
   - `sample_hinglish_saathi-pro.wav` (Hinglish)
   - `sample_en_saathi-pro.wav` (English)
   Judge whether *Saathi Pro* (`Charon`) sounds calm, polished, and natural for you, or audition *Saathi Warm* (`Kore`) / *Saathi Crisp* (`Puck`) in **Voice**.
2. **Real-room microphone test (Dashboard closed)**: Close the Dashboard window so only the `48×48` orb remains. Tap it (and hold >340 ms) in a quiet room and a noisy room; check whether **Voice → Show details — Why didn't it respond?** explains any missed utterance clearly.
3. **Hands-free conversation**: Optionally install a Vosk offline wake model into `%APPDATA%\saathi\models\vosk` and switch **Voice** to **Hands-free**.
4. **Two-monitor drag & feel**: If using two monitors, drag the `48×48` orb across displays and judge snap/spring feel and animation smoothness (plus **Settings → Reduce motion**).
5. **Minimal dashboard & themes**: Review **Home, Activity, Voice, Connections, Settings** across `Auto`, `Aurora`, `Paper`, and `Midnight` at your real `1.25x` Windows scale.
6. **Optional Windows voices**: Only used offline when Gemini TTS is unreachable — Windows Settings → Time & language → Speech → Add voices (`Hindi`, `English (India)`).
