/**
 * Compare STT accuracy (WER) with and without context vocabulary prompt hints.
 * Uses user recordings in `%APPDATA%/zyp/voice-testset/` (or legacy `%APPDATA%/saathi/voice-testset/`)
 * when available; otherwise falls back to synthetic WAV fixtures in `.agent/e2e/audio/`
 * and explicitly labels output as SYNTHETIC.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeWer } from '../src/main/testing/wer';
import { buildSttVocabularyPrompt, repairTranscriptWithContext } from '../src/main/voice/contextCorrect';
import { VOICE_TEST_COMMANDS } from '../src/shared/voiceTestSet';
import { loadDotEnv } from '../src/main/config/env';

loadDotEnv();

function findLatestAudioDir(): string | null {
  const base = path.resolve('.agent/e2e/audio');
  if (!fs.existsSync(base)) return null;
  const dirs = fs
    .readdirSync(base)
    .map((d) => path.join(base, d))
    .filter((d) => fs.statSync(d).isDirectory())
    .sort()
    .reverse();
  return dirs[0] ?? null;
}

function findUserTestSetDir(): string | null {
  const appData = process.env['APPDATA'] ?? path.join(os.homedir(), 'AppData', 'Roaming');
  for (const name of ['zyp', 'saathi']) {
    const dir = path.join(appData, name, 'voice-testset');
    if (fs.existsSync(dir) && fs.readdirSync(dir).some((f) => /\.(wav|webm)$/i.test(f))) {
      return dir;
    }
  }
  return null;
}

async function transcribeWithGroq(filePath: string, prompt?: string): Promise<string> {
  const key = process.env['GROQ_API_KEY'];
  if (!key) throw new Error('GROQ_API_KEY missing');
  const buf = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const mime = ext === '.webm' ? 'audio/webm' : 'audio/wav';
  const form = new FormData();
  form.append('file', new Blob([buf], { type: mime }), path.basename(filePath));
  form.append('model', 'whisper-large-v3-turbo');
  form.append('response_format', 'verbose_json');
  if (prompt) form.append('prompt', prompt);
  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { text?: string };
  return data.text?.trim() ?? '';
}

async function main(): Promise<void> {
  const userDir = findUserTestSetDir();
  const live = Boolean(process.env['GROQ_API_KEY']) && !process.argv.includes('--dry-run');
  const prompt = buildSttVocabularyPrompt({
    brandName: 'Zyp',
    siteNames: ['YouTube', 'Gmail', 'GitHub', 'IRCTC', 'DigiLocker'],
    installedApps: ['Notepad', 'Calculator', 'Chrome', 'Edge', 'VS Code'],
  });

  if (userDir) {
    console.log(`=== eval:voice (USER RECORDINGS: ${userDir}) ===`);
    let count = 0;
    let werBaseSum = 0;
    let werHintSum = 0;
    for (const cmd of VOICE_TEST_COMMANDS) {
      const match = ['.wav', '.webm']
        .map((ext) => path.join(userDir, `${cmd.id}${ext}`))
        .find((p) => fs.existsSync(p));
      if (!match) continue;
      count += 1;
      if (!live) {
        console.log(`  [${cmd.id}] ${cmd.lang} recorded (${path.basename(match)})`);
        continue;
      }
      const rawText = await transcribeWithGroq(match);
      const hintText = await transcribeWithGroq(match, prompt);
      const repaired = repairTranscriptWithContext(hintText, { brandName: 'Zyp' }).text;
      const wb = computeWer(cmd.text, rawText);
      const wh = computeWer(cmd.text, repaired);
      werBaseSum += wb;
      werHintSum += wh;
      console.log(`  [${cmd.id}] baseWER=${wb.toFixed(2)} hint+repairWER=${wh.toFixed(2)} | "${repaired}"`);
    }
    if (live && count > 0) {
      console.log(
        `Summary (${count} clips): base avg WER=${(werBaseSum / count).toFixed(3)}, hint+repair avg WER=${(werHintSum / count).toFixed(3)}`,
      );
    } else {
      console.log(`Found ${count}/${VOICE_TEST_COMMANDS.length} user clips (dry-run or missing key).`);
    }
    return;
  }

  const synthDir = findLatestAudioDir();
  console.log('=== eval:voice (SYNTHETIC — user 30-command set not yet recorded) ===');
  if (!synthDir) {
    console.log('No synthetic WAV fixtures found in .agent/e2e/audio/. Record clips on the Voice page first.');
    return;
  }
  const cases = [
    { file: 'sample_hi_saathi-pro.wav', expected: 'नमस्ते, मैं साथी हूँ।' },
    { file: 'sample_hinglish_saathi-pro.wav', expected: 'Theek hai, notepad khol raha hoon.' },
    { file: 'sample_en_saathi-pro.wav', expected: 'Good evening, I am Saathi.' },
  ];
  for (const c of cases) {
    const p = path.join(synthDir, c.file);
    if (!fs.existsSync(p)) continue;
    if (!live) {
      console.log(`  [SYNTHETIC] ${c.file} present (${fs.statSync(p).size} bytes)`);
      continue;
    }
    const baseText = await transcribeWithGroq(p);
    const hintText = await transcribeWithGroq(p, prompt);
    const repaired = repairTranscriptWithContext(hintText, { brandName: 'Zyp' }).text;
    console.log(
      `  [SYNTHETIC] ${c.file} baseWER=${computeWer(c.expected, baseText).toFixed(2)} hintWER=${computeWer(c.expected, repaired).toFixed(2)} | base="${baseText}" | hint="${repaired}"`,
    );
  }
  console.log(`Prompt hint used (${prompt.length} chars): ${prompt}`);
}

main().catch((err) => {
  console.error('eval:voice error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
