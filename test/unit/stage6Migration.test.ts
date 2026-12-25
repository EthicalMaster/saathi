import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createSafeStorageVerifier,
  migrateLegacyUserData,
} from '../../src/main/config/migrateLegacy';

describe('Stage 6.2 legacy profile migration', () => {
  it('copies fake old profile to zyp, verifies encrypted keys decrypt, normalizes config, and keeps backup intact', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zyp-mig-'));
    const legacyDir = path.join(root, 'saathi');
    const targetDir = path.join(root, 'zyp');
    fs.mkdirSync(path.join(legacyDir, 'journals'), { recursive: true });
    fs.mkdirSync(path.join(legacyDir, 'Cache'), { recursive: true });

    const fakeEnc = Buffer.from('ENC:fake-test-value-not-a-key').toString('base64');
    fs.writeFileSync(
      path.join(legacyDir, 'secrets.enc.json'),
      JSON.stringify({ groq: { enc: true, value: fakeEnc } }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(legacyDir, 'config.json'),
      JSON.stringify({
        useMockDesktop: false,
        voice: {
          wakePhrases: ['hey saathi', 'ok saathi'],
          persona: 'saathi-warm',
        },
      }),
      'utf8',
    );
    fs.writeFileSync(path.join(legacyDir, 'memory.json'), '{"facts":["tea"]}', 'utf8');
    fs.writeFileSync(path.join(legacyDir, 'journals', 'j1.json'), '{"id":"j1"}', 'utf8');
    fs.writeFileSync(path.join(legacyDir, 'Cache', 'skip.bin'), 'junk', 'utf8');

    const verifier = createSafeStorageVerifier({
      isEncryptionAvailable: () => true,
      decryptString: (buf) => buf.toString('utf8').replace(/^ENC:/, ''),
    });

    const first = migrateLegacyUserData({
      appDataDir: root,
      targetDir,
      verifySecretsFile: verifier,
    });
    expect(first.migrated).toBe(true);
    expect(first.keysDecryptOk).toBe(true);
    expect(first.configNormalized).toBe(true);
    expect(fs.existsSync(path.join(targetDir, 'memory.json'))).toBe(true);
    expect(fs.existsSync(path.join(targetDir, 'journals', 'j1.json'))).toBe(true);
    expect(fs.existsSync(path.join(targetDir, 'Cache'))).toBe(false);
    // Old backup kept intact
    expect(fs.existsSync(path.join(legacyDir, 'config.json'))).toBe(true);

    const cfg = JSON.parse(fs.readFileSync(path.join(targetDir, 'config.json'), 'utf8')) as {
      useMockDesktop: boolean;
      voice: { wakePhrases: string[]; persona: string };
    };
    expect(cfg.useMockDesktop).toBe(false);
    expect(cfg.voice.persona).toBe('zyp-warm');
    expect(cfg.voice.wakePhrases).toContain('hey zyp');

    // Second run is idempotent and does not overwrite newer files
    fs.writeFileSync(path.join(targetDir, 'memory.json'), '{"facts":["coffee"]}', 'utf8');
    const second = migrateLegacyUserData({ appDataDir: root, targetDir, verifySecretsFile: verifier });
    expect(second.alreadyMigrated).toBe(true);
    expect(second.migrated).toBe(false);
    expect(fs.readFileSync(path.join(targetDir, 'memory.json'), 'utf8')).toContain('coffee');

    fs.rmSync(root, { recursive: true, force: true });
  });

  it('reports keysDecryptOk=false when keychain decryption fails', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zyp-mig-fail-'));
    const legacyDir = path.join(root, 'saathi');
    const targetDir = path.join(root, 'zyp');
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.writeFileSync(
      path.join(legacyDir, 'secrets.enc.json'),
      JSON.stringify({ groq: { enc: true, value: Buffer.from('bad').toString('base64') } }),
      'utf8',
    );
    const verifier = createSafeStorageVerifier({
      isEncryptionAvailable: () => false,
      decryptString: () => '',
    });
    const res = migrateLegacyUserData({ appDataDir: root, targetDir, verifySecretsFile: verifier });
    expect(res.migrated).toBe(true);
    expect(res.keysDecryptOk).toBe(false);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('repairs Local State from legacy profile when a prior marker recorded keysDecryptOk=false', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zyp-mig-repair-'));
    const legacyDir = path.join(root, 'saathi');
    const targetDir = path.join(root, 'zyp');
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(legacyDir, 'Local State'), '{"os_crypt":{"encrypted_key":"LEGACY"}}', 'utf8');
    fs.writeFileSync(path.join(targetDir, 'Local State'), '{"os_crypt":{"encrypted_key":"WRONG"}}', 'utf8');
    fs.writeFileSync(path.join(targetDir, 'secrets.enc.json'), '{"groq":{"enc":true,"value":"abc"}}', 'utf8');
    fs.writeFileSync(
      path.join(targetDir, '.migrated-from-legacy.json'),
      JSON.stringify({ from: 'saathi', to: 'zyp', keysDecryptOk: false }),
      'utf8',
    );
    const repaired = migrateLegacyUserData({
      appDataDir: root,
      targetDir,
      verifySecretsFile: () =>
        fs.readFileSync(path.join(targetDir, 'Local State'), 'utf8').includes('LEGACY'),
    });
    expect(repaired.copiedFiles).toContain('Local State');
    expect(repaired.keysDecryptOk).toBe(true);
    const marker = JSON.parse(fs.readFileSync(path.join(targetDir, '.migrated-from-legacy.json'), 'utf8')) as {
      keysDecryptOk: boolean;
    };
    expect(marker.keysDecryptOk).toBe(true);
    fs.rmSync(root, { recursive: true, force: true });
  });
});
