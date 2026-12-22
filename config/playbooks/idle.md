# Python IDLE Playbook

- **Window match:** `IDLE`, `Python`, `Untitled`
- **Shortcuts:**
  - New editor file: `Ctrl+N`
  - Open file: `Ctrl+O`
  - Save file: `Ctrl+S`
  - Run module: `F5`
  - Dismiss popup/autocomplete: `Escape`
  - Select all / replace / read-back: `Ctrl+A`, `Ctrl+V`, `Ctrl+C`
- **Quirks & Rules:**
  - IDLE auto-indents every newline after `:` blocks — **never** type multi-line code with keystrokes. Always replace via `Ctrl+A` then clipboard `Ctrl+V`.
  - Never write multi-line programs directly into the `>>>` interactive Shell window; open an Editor window with `Ctrl+N` first.
  - Press `Escape` before pasting to dismiss autocomplete/calltip popups.
  - Pressing `F5` on an unsaved file opens **"Source Must Be Saved"**. Accept OK, then handle **Save As** with a path inside `Documents\Saathi\scratch\`.
  - Confirm overwrite **only** for files Saathi created in `scratch\`.
  - After `F5`, read output from the **IDLE Shell** window via clipboard/UIA/OCR. For interactive games (`input()`), run a scripted smoke test in the allowlisted runner first instead of typing moves into the Shell UI.
  - Fallback if paste mangles indentation: write `.py` to `Documents\Saathi\scratch\` and launch `python -m idlelib <file.py>`.
