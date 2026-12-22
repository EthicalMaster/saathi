import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ConfigStore, migrateConfig } from '../../src/main/config/store';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-cfg-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!;
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('ConfigStore', () => {
  it('creates default config when missing', () => {
    const dir = makeTempDir();
    const store = new ConfigStore(dir);
    const res = store.load();
    expect(res.recoveredFromCorruption).toBe(false);
    expect(fs.existsSync(store.filePath)).toBe(true);
    expect(res.config.providers.groq?.enabled).toBe(true);
    expect(res.config.providers.mock?.enabled).toBe(true);
  });

  it('recovers from corrupt JSON and writes backup', () => {
    const dir = makeTempDir();
    const store = new ConfigStore(dir);
    fs.writeFileSync(store.filePath, '{ not valid json !!!', 'utf8');
    const res = store.load();
    expect(res.recoveredFromCorruption).toBe(true);
    expect(res.backupPath).toBeDefined();
    expect(fs.existsSync(res.backupPath!)).toBe(true);
    expect(res.config.schemaVersion).toBe(1);
  });

  it('recovers from schema-invalid config', () => {
    const dir = makeTempDir();
    const store = new ConfigStore(dir);
    fs.writeFileSync(store.filePath, JSON.stringify({ theme: 'neon-invalid' }), 'utf8');
    const res = store.load();
    expect(res.recoveredFromCorruption).toBe(true);
    expect(res.config.theme).toBe('aurora');
  });

  it('updates atomically and round-trips export/import', () => {
    const dir = makeTempDir();
    const store = new ConfigStore(dir);
    store.load();
    store.update({ theme: 'light' });
    const exported = store.exportSanitized();
    expect(JSON.parse(exported).theme).toBe('light');

    const store2 = new ConfigStore(makeTempDir());
    store2.importSanitized(exported);
    expect(store2.get().theme).toBe('light');
  });

  it('migrates legacy version 0 config to schemaVersion 1', () => {
    const migrated = migrateConfig({ theme: 'dark' });
    expect(migrated['schemaVersion']).toBe(1);
  });
});
