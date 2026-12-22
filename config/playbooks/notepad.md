# Notepad Playbook

- **Window match:** `Notepad`
- **Shortcuts:**
  - New tab/file: `Ctrl+N`
  - Open file: `Ctrl+O`
  - Save file: `Ctrl+S`
  - Close tab: `Ctrl+W`, Close window: `Alt+F4` / `WM_CLOSE`
  - Replace buffer / read-back: `Ctrl+A`, `Ctrl+V`, `Ctrl+C`
- **Quirks & Rules:**
  - Windows 11 Notepad supports multiple tabs and restores unsaved tabs across restarts.
  - Always use clipboard paste (`Ctrl+A`, `Ctrl+V`) for multi-line text, non-ASCII/Hindi, or strings >80 chars.
  - Graceful close triggers an unsaved-changes dialog when modified — **stop and ask the user**, never auto-click "Don't Save".
  - Read back via `Ctrl+A` + `Ctrl+C` to verify exact content with normalized `\n` line endings.
