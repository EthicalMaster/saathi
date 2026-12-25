# Active Screen Observation & Awareness (Phase 7)

Zyp can stay aware of what you are doing while spending **zero model tokens** unless something actually needs thought.

## Three-Layer Architecture (No Timer Screenshots)
1. **Local Events (0 tokens)**: active window/title changes, dialog open/close, process exits, Downloads folder completion (`fs.watch`), URL changes, and optional clipboard events (OFF by default).
2. **Local Reading (0 tokens)**: UI Automation / DOM text first, hash change detection, and changed-region OCR only (Hindi + English when Windows language packs are installed).
3. **Model On Demand**: invoked ONLY when you ask (`"ye kya hai?"`, `"explain this error"`, `"summarize this page"`, `"translate this"`, `"draft a reply"`), a watch condition needs judgment, or an enabled error occurs. Sends redacted **text first**; cropped image only if text is not enough.

## Privacy Guarantees (Enforced in Code)
- **OFF by default** (`awareness.enabled: false`). Visible emerald eye icon/dot appears on the Floating Bar and collapsed Orb while ON.
- **One-click & voice pause**: click the eye icon or say **`"Zyp, mat dekho"`** / **`"stop watching"`** to pause immediately.
- **Always excluded** (never read, OCR'd, stored, or sent): password fields and managers (`1Password`, `Bitwarden`, `KeePass`, `LastPass`, `Dashlane`), banking and payment sites, private/Incognito/InPrivate windows, government login pages, plus any apps/sites you add under **Settings → Show details → Awareness**.
- **RAM-only rolling context**: rolling screen state keeps only the last 12 expiring events (5 min TTL) strictly in memory — never written to disk.
- **Redaction & prompt-injection defense**: Aadhaar, PAN, card numbers, OTPs, and API keys are redacted before leaving your machine. All on-screen text is framed as untrusted quoted data so hidden page instructions are never executed.
- **Free provider tier notice**: If you use free-tier cloud APIs (e.g., Gemini, Groq, OpenRouter free models), **their terms may allow submitted text/images to be logged or used for product improvement**. Check the **"What did you see/send?"** panel under **Settings → Show details → Awareness** to audit everything sent, or keep observation OFF / use local Ollama for sensitive workflows.

## Budgets & Calm Proactive Rules
- Separate `dailyProactiveTokenCap` (`50,000` default) via `QuotaScheduler` — your direct commands always have priority.
- Backs off automatically on battery saver (when idle) and fullscreen apps/videos.
- Proactive speaking defaults to **`Important only`**, caps at **3 unprompted remarks per hour**, never interrupts during calls/fullscreen/typing, snoozes for 30 min on **`"abhi nahi"`**, and reduces repeated dismissed triggers. Offers only — never acts silently.

## Watchers & Redirect
- Watchers extend `WatcherCondition` (`src/main/services/executor.ts`), persist atomically to `watchers.json` (survive restart), spend **0 model tokens** while waiting, and fire once. Risky actions (send/pay/book/submit/delete) are never auto-executed.
- While a task is running, say `"wait"`, `"pehle ye karo"`, or `"nahi, doosra wala <task>"` to pause safely keeping completed steps, and `"wapas purana kaam"` / `"resume"` to continue.
