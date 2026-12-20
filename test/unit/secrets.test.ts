import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { maskSecret, SecretStore, type SafeStorageBackend } from '../../src/main/config/secrets';

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

function createFakeBackend(): SafeStorageBackend {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plain) => Buffer.from(`ENC:${plain}`, 'utf8'),
    decryptString: (buf) => buf.toString('utf8').replace(/^ENC:/, ''),
  };
}

describe('SecretStore', () => {
  it('masks secrets safely', () => {
    expect(maskSecret('gsk_1234567890abcd')).toBe('gsk_...abcd');
    expect(maskSecret('short')).toBe('****');
    expect(maskSecret(undefined)).toBe('');
  });

  it('encrypts secrets with backend and never writes plaintext to disk', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-sec-'));
    dirs.push(dir);
    const store = new SecretStore(dir, createFakeBackend(), {});
    store.set('groq', 'gsk_fake_test_key_value_999');

    const rawDisk = fs.readFileSync(path.join(dir, 'secrets.enc.json'), 'utf8');
    expect(rawDisk).not.toContain('gsk_fake_test_key_value_999');

    const reloaded = new SecretStore(dir, createFakeBackend(), {});
    expect(reloaded.get('groq')).toBe('gsk_fake_test_key_value_999');
    expect(reloaded.getStatus().groq.configured).toBe(true);
    expect(reloaded.getStatus().groq.masked).toBe('gsk_..._999');
  });

  it('falls back to environment variables in dev', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-sec-'));
    dirs.push(dir);
    const store = new SecretStore(dir, createFakeBackend(), {
      GEMINI_API_KEY: 'env-gemini-test-key',
    });
    expect(store.get('gemini')).toBe('env-gemini-test-key');
  });
});
