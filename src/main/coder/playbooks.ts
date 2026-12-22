import fs from 'node:fs';
import path from 'node:path';

export interface PlaybookMatch {
  id: string;
  filePath: string;
  content: string;
}

const WINDOW_RULES: Array<{ id: string; pattern: RegExp }> = [
  { id: 'idle', pattern: /\b(idle|python\s+\d|untitled\s*-\s*idle|\*untitled\*)\b/i },
  { id: 'notepadpp', pattern: /notepad\+\+/i },
  { id: 'vscode', pattern: /visual studio code|\bcode\b/i },
  { id: 'notepad', pattern: /\bnotepad\b/i },
  { id: 'word', pattern: /\b(microsoft word|winword|\.docx?\b)\b/i },
];

/**
 * Loads the matching app playbook (`config/playbooks/*.md`) ONLY when the active
 * window title matches, keeping prompts small and token-frugal.
 */
export function loadPlaybookForWindow(
  activeWindowTitle: string | undefined,
  playbooksDir: string = path.resolve(process.cwd(), 'config', 'playbooks'),
): PlaybookMatch | null {
  if (!activeWindowTitle || !fs.existsSync(playbooksDir)) return null;
  for (const rule of WINDOW_RULES) {
    if (!rule.pattern.test(activeWindowTitle)) continue;
    const filePath = path.join(playbooksDir, `${rule.id}.md`);
    if (!fs.existsSync(filePath)) continue;
    return {
      id: rule.id,
      filePath,
      content: fs.readFileSync(filePath, 'utf8'),
    };
  }
  return null;
}

export function isCodeEditorWindow(activeWindowTitle: string | undefined): boolean {
  if (!activeWindowTitle) return false;
  return /\b(idle|visual studio code|notepad\+\+|sublime|pycharm|cursor|untitled)\b/i.test(
    activeWindowTitle,
  );
}
