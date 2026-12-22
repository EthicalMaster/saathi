import fs from 'node:fs';
import path from 'node:path';
import { loadDotEnv } from '../src/main/config/env';
import { understandByRules, SessionContextStore } from '../src/main/agent/understand';

interface EvalCase {
  utterance: string;
  expectedProfile: string;
  expectedApp: string | null;
  expectedLanguage: string;
}

async function main(): Promise<void> {
  loadDotEnv();
  const raw = fs.readFileSync(path.resolve(process.cwd(), 'test/fixtures/understand.json'), 'utf8');
  const cases = JSON.parse(raw) as EvalCase[];

  let profileOk = 0;
  let appOk = 0;
  let langOk = 0;
  const misses: string[] = [];

  for (const c of cases) {
    const ctx = new SessionContextStore();
    if (/ab usme score add karo/i.test(c.utterance)) {
      ctx.record({ command: 'open idle and write tic tac toe', targetApp: 'idle', profile: 'coder' });
    }
    const spec = understandByRules(c.utterance, ctx);
    const pMatch = spec.profile === c.expectedProfile;
    const aMatch = spec.target_app === c.expectedApp;
    const lMatch = spec.language === c.expectedLanguage;
    if (pMatch) profileOk++;
    if (aMatch) appOk++;
    if (lMatch) langOk++;
    if (!pMatch || !aMatch) {
      misses.push(
        `MISS "${c.utterance}" -> profile=${spec.profile}(exp ${c.expectedProfile}) app=${String(spec.target_app)}(exp ${String(c.expectedApp)}) lang=${spec.language}(exp ${c.expectedLanguage})`,
      );
    }
  }

  const total = cases.length;
  console.log(`Understand eval (${total} utterances, rules pre-pass):`);
  console.log(`  Profile routing : ${profileOk}/${total} (${((profileOk / total) * 100).toFixed(1)}%)`);
  console.log(`  Target app      : ${appOk}/${total} (${((appOk / total) * 100).toFixed(1)}%)`);
  console.log(`  Language        : ${langOk}/${total} (${((langOk / total) * 100).toFixed(1)}%)`);
  if (misses.length > 0) {
    console.log('\nMisses:');
    for (const m of misses) console.log('  ' + m);
  }
}

void main();
