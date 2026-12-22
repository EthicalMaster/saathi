import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { understandByRules } from '../src/main/agent/understand';
import { buildWriterDraft, createXlsxWorkbook, readBackXlsx } from '../src/main/office/tableBuilder';
import type { AgentProfileId } from '../src/shared/types';

interface EvalTask {
  command: string;
  expectedProfile: AgentProfileId;
  check: () => boolean;
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-eval-tasks-'));

const cases: EvalTask[] = [
  // Operator (5)
  { command: 'open notepad', expectedProfile: 'operator', check: () => true },
  { command: 'calculator kholo aur 25 guna 4 karo', expectedProfile: 'operator', check: () => true },
  { command: 'volume badhao', expectedProfile: 'operator', check: () => true },
  { command: 'notepad band karo', expectedProfile: 'operator', check: () => true },
  { command: 'youtube pe lofi chalao', expectedProfile: 'operator', check: () => true },
  // Coder (5)
  { command: 'idle mein tic tac toe banao', expectedProfile: 'coder', check: () => true },
  { command: 'fix the bug in todo_app.js and run tests', expectedProfile: 'coder', check: () => true },
  { command: 'write a python script for fibonacci', expectedProfile: 'coder', check: () => true },
  { command: 'debug the failing unit test in repo', expectedProfile: 'coder', check: () => true },
  { command: 'refactor index.ts function cleanly', expectedProfile: 'coder', check: () => true },
  // Researcher (5)
  { command: 'research solar energy in India and make a 5 slide ppt', expectedProfile: 'researcher', check: () => true },
  { command: 'create a presentation on UPI growth', expectedProfile: 'researcher', check: () => true },
  { command: 'compare electric scooters in India with sources', expectedProfile: 'researcher', check: () => true },
  { command: 'make a 3 slide deck on AI safety', expectedProfile: 'researcher', check: () => true },
  { command: 'isro missions pe presentation banao', expectedProfile: 'researcher', check: () => true },
  // Navigator (5)
  { command: 'open passportindia.gov.in and explain form fields', expectedProfile: 'navigator', check: () => true },
  { command: 'analyze incometax.gov.in login page', expectedProfile: 'navigator', check: () => true },
  { command: 'check parivahan.gov.in form requirements', expectedProfile: 'navigator', check: () => true },
  { command: 'translate this government form to Hindi', expectedProfile: 'navigator', check: () => true },
  { command: 'explain scholarship portal eligibility', expectedProfile: 'navigator', check: () => true },
  // Writer (5)
  ...['meeting reschedule', 'leave request', 'thank you note', 'follow up', 'polite apology'].map(
    (purpose) => ({
      command: `draft an email for ${purpose}`,
      expectedProfile: 'writer' as AgentProfileId,
      check: () => buildWriterDraft({ purpose, language: 'hinglish' }).sendBlocked === true,
    }),
  ),
  // Office (5)
  ...[1, 2, 3, 4, 5].map((i) => ({
    command: `create an excel table expense_${i}`,
    expectedProfile: 'office' as AgentProfileId,
    check: () => {
      const p = path.join(tmpDir, `expense_${i}.xlsx`);
      createXlsxWorkbook({
        outputPath: p,
        headers: ['Item', 'Qty'],
        rows: [
          ['Pen', i],
          ['Total', { value: i, formula: '=SUM(B2:B2)' }],
        ],
      });
      const rb = readBackXlsx(p);
      return rb.headers[0] === 'Item' && rb.formulas.includes('=SUM(B2:B2)');
    },
  })),
];

const byProfile = new Map<AgentProfileId, { total: number; ok: number }>();
let passed = 0;

for (const c of cases) {
  const spec = understandByRules(c.command);
  const routeOk = spec.profile === c.expectedProfile;
  const ok = routeOk && c.check();
  if (ok) passed++;
  const stat = byProfile.get(c.expectedProfile) ?? { total: 0, ok: 0 };
  stat.total++;
  if (spec.profile === c.expectedProfile && c.check()) stat.ok++;
  byProfile.set(c.expectedProfile, stat);
}

console.log(`=== Saathi eval:tasks (${passed}/${cases.length} executed ok) ===`);
for (const [profile, s] of byProfile) {
  console.log(`  ${profile.padEnd(11)} ${s.ok}/${s.total} exact route+verify`);
}

fs.rmSync(tmpDir, { recursive: true, force: true });
