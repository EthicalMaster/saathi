/**
 * Manual-only smoke script for the real Windows desktop driver.
 * WARNING: Moves real cursor / opens Notepad and types a harmless test message.
 * NEVER invoked by automated tests or `npm run verify`.
 *
 * Usage:
 *   npm run smoke:notepad
 */
import { RealDesktopDriver } from '../src/main/desktop/realDriver';

async function main(): Promise<void> {
  if (process.platform !== 'win32') {
    console.log('smoke-notepad.ts is intended for Windows only. Exiting safely.');
    return;
  }
  const driver = new RealDesktopDriver();
  console.log('1. Listing open windows...');
  const before = await driver.listWindows();
  console.log(`   Found ${before.length} windows.`);

  console.log('2. Opening Notepad...');
  const openRes = await driver.openApp('notepad');
  console.log(`   ${openRes.message}`);

  console.log('3. Waiting 1.2s for Notepad window...');
  await driver.wait(1200);

  console.log('4. Typing harmless verification message...');
  const typeRes = await driver.type('Saathi smoke test OK - नमस्ते!');
  console.log(`   ${typeRes.message}`);

  console.log('5. Done! Close Notepad manually without saving.');
}

void main();
