import fs from 'node:fs';
import path from 'node:path';

const SCAN_DIRS = ['src', 'config', 'scripts', 'test', 'docs'];
const IGNORE_EXT = new Set(['.png', '.jpg', '.jpeg', '.wav', '.mp3', '.ico', '.icns', '.zip']);

const PATTERNS = [
  { name: 'Groq key', regex: /gsk_[A-Za-z0-9_-]{20,}/g },
  { name: 'Google AI key', regex: /AIza[0-9A-Za-z_-]{30,}/g },
  { name: 'OpenAI/OpenRouter key', regex: /sk-(?:or-v1-|proj-)?[A-Za-z0-9_-]{24,}/g },
  { name: 'Private key block', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
];

const findings = [];

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (IGNORE_EXT.has(path.extname(entry.name).toLowerCase())) continue;
    // Allow explicit test fixtures verifying redaction
    if (full.includes(path.join('test', 'unit', 'logger.test.ts'))) continue;
    if (full.includes(path.join('test', 'unit', 'secrets.test.ts'))) continue;
    if (full.includes(path.join('test', 'unit', 'securityAndDiagnostics.test.ts'))) continue;
    const text = fs.readFileSync(full, 'utf8');
    for (const p of PATTERNS) {
      p.regex.lastIndex = 0;
      const matches = text.match(p.regex);
      if (matches) {
        findings.push({ file: full, pattern: p.name, count: matches.length });
      }
    }
  }
}

for (const dir of SCAN_DIRS) {
  walk(dir);
}

if (findings.length > 0) {
  console.error('Potential secrets detected:');
  for (const f of findings) {
    console.error(`  - ${f.file}: ${f.pattern} (${f.count})`);
  }
  process.exit(1);
}

console.log('Secrets audit passed: no hardcoded key patterns found.');
