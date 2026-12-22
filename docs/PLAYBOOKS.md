# App Playbooks

App playbooks live in `config/playbooks/*.md` (each under ~60 lines).
Saathi loads a playbook into the prompt **only when the active window title matches**, keeping prompts token-frugal while teaching app-specific shortcuts and quirks (auto-indent, autocomplete popups, Save As dialogs, autosave).

## Included Playbooks
- `idle.md` — Python IDLE (`Ctrl+N`, `F5`, "Source Must Be Saved", auto-indent warning)
- `notepad.md` — Windows Notepad
- `vscode.md` — Visual Studio Code
- `notepadpp.md` — Notepad++
- `word.md` — Microsoft Word
- `TEMPLATE.md` — Starting template for adding a new app

## Adding a Playbook
1. Copy `config/playbooks/TEMPLATE.md` to `config/playbooks/<app>.md` (keep under 60 lines).
2. Add a matching window-title regex rule in `WINDOW_RULES` inside `src/main/coder/playbooks.ts`.
3. Run `npm run verify`.
