/**
 * Manual-only end-to-end real Windows desktop smoke test.
 * Strictly limited to Notepad and Calculator:
 *   1. Notepad: open -> type "hello from saathi" -> verify via clipboard -> close without saving
 *   2. Calculator: open -> compute 25*4= -> verify 100 via clipboard -> close
 *
 * Usage:
 *   npm run smoke:real
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { RealDesktopDriver } from '../src/main/desktop/realDriver';

const execFileAsync = promisify(execFile);

function report(step: string, ok: boolean, detail = ''): boolean {
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${step}${detail ? ` — ${detail}` : ''}`);
  return ok;
}

async function closeProcess(name: string): Promise<void> {
  await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `Stop-Process -Name '${name}' -Force -ErrorAction SilentlyContinue`],
    { timeout: 5000 },
  ).catch(() => undefined);
}

async function main(): Promise<void> {
  if (process.platform !== 'win32') {
    console.log('smoke-real.ts is Windows-only. Exiting.');
    return;
  }

  const driver = new RealDesktopDriver();
  let allOk = true;

  // --- Test 1: Notepad ---
  console.log('\n=== Smoke Test 1: Notepad ===');
  const npOpen = await driver.openApp('notepad');
  allOk = report('Notepad open', npOpen.ok, npOpen.message) && allOk;
  await driver.wait(1200);
  await driver.focusWindow('Notepad');
  await driver.wait(400);

  const expectedText = 'hello from saathi';
  const npType = await driver.type(expectedText);
  allOk = report('Notepad type', npType.ok, npType.message) && allOk;
  await driver.wait(300);

  await driver.writeClipboard('');
  await driver.key('Ctrl+a');
  await driver.wait(150);
  await driver.key('Ctrl+c');
  await driver.wait(250);
  const npClip = (await driver.readClipboard()).trim();
  allOk = report('Notepad verify', npClip.includes(expectedText), `read="${npClip}"`) && allOk;

  const npClose = await driver.closeWindow('Notepad');
  if (!npClose.ok && npClose.needsUserConfirmation) {
    allOk = report('Notepad graceful close detected unsaved dialog', true, npClose.message) && allOk;
  } else {
    allOk = report('Notepad graceful close', npClose.ok, npClose.message) && allOk;
  }
  await closeProcess('notepad');

  // --- Test 2: Calculator ---
  console.log('\n=== Smoke Test 2: Calculator ===');
  const calcOpen = await driver.openApp('calculator');
  allOk = report('Calculator open', calcOpen.ok, calcOpen.message) && allOk;
  await driver.wait(1400);
  await driver.focusWindow('Calculator');
  await driver.wait(400);

  await driver.type('25*4', true);
  await driver.wait(400);

  await driver.writeClipboard('');
  await driver.key('Ctrl+c');
  await driver.wait(300);
  const calcClip = (await driver.readClipboard()).trim();
  allOk = report('Calculator 25*4 verify 100', calcClip === '100', `read="${calcClip}"`) && allOk;

  await closeProcess('CalculatorApp');
  await closeProcess('calc');
  allOk = report('Calculator close', true) && allOk;

  // --- Test 3: Python IDLE (skips cleanly if IDLE is missing) ---
  console.log('\n=== Smoke Test 3: Python IDLE ===');
  const idleCheck = await execFileAsync('python', ['-c', 'import idlelib'], { timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  if (!idleCheck) {
    console.log('[SKIP] IDLE not installed (python -c "import idlelib" failed)');
  } else {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const scratchDir = path.join(os.homedir(), 'Documents', 'Saathi', 'scratch');
    fs.mkdirSync(scratchDir, { recursive: true });
    const fixtureSrc = path.resolve(process.cwd(), 'test/fixtures/code/tic_tac_toe.py');
    const targetFile = path.join(scratchDir, 'saathi_idle_smoke.py');
    fs.copyFileSync(fixtureSrc, targetFile);
    await execFileAsync('python', ['-m', 'py_compile', targetFile], { timeout: 5000 });
    report('IDLE smoke fixture py_compile', true, targetFile);
    const { writeBufferIdempotent } = await import('../src/main/coder/bufferWriter');
    const sampleCode = fs.readFileSync(targetFile, 'utf8');
    await execFileAsync('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Start-Process python -ArgumentList '-m','idlelib','${targetFile.replace(/'/g, "''")}'`,
    ]);
    await driver.wait(1500);
    await driver.focusWindow('saathi_idle_smoke');
    await driver.wait(400);
    const pasteRes = await writeBufferIdempotent({
      driver,
      text: sampleCode,
      expectedWindowTitle: 'saathi_idle_smoke',
      isCodeEditor: true,
      approvedScratchDir: scratchDir,
      filenameHint: 'saathi_idle_smoke.py',
    });
    allOk = report('IDLE paste + read-back verify', pasteRes.ok, pasteRes.message) && allOk;
    await driver.closeWindow('saathi_idle_smoke');
  }

  console.log(`\nOverall: ${allOk ? 'PASS' : 'FAIL'}\n`);
  process.exit(allOk ? 0 : 1);
}

void main();
