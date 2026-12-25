import fs from 'node:fs';
import path from 'node:path';
import { BRAND } from '../../shared/brand';

const LEGACY_PROFILE_NAME = 'saathi';
const MIGRATION_MARKER = '.migrated-from-legacy.json';

const SKIP_DIR_NAMES = new Set([
  'Cache',
  'Code Cache',
  'GPUCache',
  'DawnCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'Crashpad',
  'Service Worker',
  'ShaderCache',
  'GrShaderCache',
]);

const SKIP_FILE_PREFIXES = ['Singleton', 'lockfile'];

export interface MigrationResult {
  migrated: boolean;
  alreadyMigrated: boolean;
  legacyDirFound: boolean;
  copiedFiles: string[];
  keysDecryptOk: boolean;
  configNormalized: boolean;
  backupKeptAt?: string;
  error?: string;
}

export interface MigrateLegacyOptions {
  appDataDir: string;
  targetDir: string;
  /**
   * Optional verifier invoked on the copied `secrets.enc.json` to confirm keys still decrypt.
   * Must return true if decryption succeeds (never log decrypted key values).
   */
  verifySecretsFile?: (secretsFilePath: string) => boolean;
}

function shouldSkipEntry(name: string, isDir: boolean): boolean {
  if (isDir) return SKIP_DIR_NAMES.has(name);
  return SKIP_FILE_PREFIXES.some((prefix) => name.startsWith(prefix));
}

function copyTree(srcRoot: string, dstRoot: string, relBase = '', copied: string[] = []): string[] {
  fs.mkdirSync(dstRoot, { recursive: true });
  for (const entry of fs.readdirSync(srcRoot, { withFileTypes: true })) {
    if (shouldSkipEntry(entry.name, entry.isDirectory())) continue;
    const srcPath = path.join(srcRoot, entry.name);
    const dstPath = path.join(dstRoot, entry.name);
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      copyTree(srcPath, dstPath, rel, copied);
    } else if (entry.isFile()) {
      if (!fs.existsSync(dstPath)) {
        fs.mkdirSync(path.dirname(dstPath), { recursive: true });
        fs.copyFileSync(srcPath, dstPath);
        copied.push(rel);
      }
    }
  }
  return copied;
}

const LEGACY_PERSONA_MAP: Record<string, string> = {
  'saathi-pro': 'zyp-pro',
  'saathi-warm': 'zyp-warm',
  'saathi-crisp': 'zyp-crisp',
};

function normalizeLegacyConfigFile(configPath: string): boolean {
  if (!fs.existsSync(configPath)) return false;
  try {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Record<string, unknown>;
    let changed = false;
    const voice = raw['voice'];
    if (voice && typeof voice === 'object' && !Array.isArray(voice)) {
      const v = voice as Record<string, unknown>;
      if (Array.isArray(v['wakePhrases'])) {
        const phrases = v['wakePhrases'] as string[];
        if (phrases.some((p) => typeof p === 'string' && /saathi/i.test(p))) {
          v['wakePhrases'] = [...BRAND.wakePhrases];
          changed = true;
        }
      }
      if (typeof v['persona'] === 'string' && v['persona'] in LEGACY_PERSONA_MAP) {
        v['persona'] = LEGACY_PERSONA_MAP[v['persona']];
        changed = true;
      }
    }
    if (changed) {
      fs.writeFileSync(configPath, JSON.stringify(raw, null, 2), 'utf8');
    }
    return changed;
  } catch {
    return false;
  }
}

/**
 * Idempotently copies user data (keys, settings, memory, skills, routines,
 * feedback, habits, site cards, journals, voice test set) from the legacy
 * `%APPDATA%\saathi` folder into `%APPDATA%\zyp`, verifies keys still decrypt,
 * and leaves the legacy folder untouched as a backup.
 */
export function migrateLegacyUserData(opts: MigrateLegacyOptions): MigrationResult {
  const legacyDir = path.join(opts.appDataDir, LEGACY_PROFILE_NAME);
  const markerPath = path.join(opts.targetDir, MIGRATION_MARKER);

  if (fs.existsSync(markerPath)) {
    let prevKeysOk = true;
    try {
      const prev = JSON.parse(fs.readFileSync(markerPath, 'utf8')) as { keysDecryptOk?: boolean };
      prevKeysOk = prev.keysDecryptOk !== false;
    } catch {
      prevKeysOk = false;
    }
    const legacyLocalState = path.join(legacyDir, 'Local State');
    const targetLocalState = path.join(opts.targetDir, 'Local State');
    if (!prevKeysOk && fs.existsSync(legacyLocalState)) {
      try {
        fs.copyFileSync(legacyLocalState, targetLocalState);
      } catch {
        // Best-effort sync before Chromium opens Local State
      }
      const repairedOk = opts.verifySecretsFile
        ? opts.verifySecretsFile(path.join(opts.targetDir, 'secrets.enc.json'))
        : prevKeysOk;
      if (opts.verifySecretsFile) {
        updateMigrationKeyCheck(opts.targetDir, opts.verifySecretsFile);
      }
      return {
        migrated: false,
        alreadyMigrated: true,
        legacyDirFound: true,
        copiedFiles: prevKeysOk ? [] : ['Local State'],
        keysDecryptOk: repairedOk,
        configNormalized: false,
        backupKeptAt: legacyDir,
      };
    }
    return {
      migrated: false,
      alreadyMigrated: true,
      legacyDirFound: fs.existsSync(legacyDir),
      copiedFiles: [],
      keysDecryptOk: prevKeysOk,
      configNormalized: false,
      backupKeptAt: fs.existsSync(legacyDir) ? legacyDir : undefined,
    };
  }

  if (path.resolve(legacyDir) === path.resolve(opts.targetDir) || !fs.existsSync(legacyDir)) {
    return {
      migrated: false,
      alreadyMigrated: false,
      legacyDirFound: false,
      copiedFiles: [],
      keysDecryptOk: true,
      configNormalized: false,
    };
  }

  try {
    const copiedFiles = copyTree(legacyDir, opts.targetDir);
    // Ensure Chromium's os_crypt key (Local State) matches the copied secrets.enc.json
    const legacyLocalState = path.join(legacyDir, 'Local State');
    const targetLocalState = path.join(opts.targetDir, 'Local State');
    if (fs.existsSync(legacyLocalState) && fs.existsSync(path.join(opts.targetDir, 'secrets.enc.json'))) {
      fs.copyFileSync(legacyLocalState, targetLocalState);
      if (!copiedFiles.includes('Local State')) copiedFiles.push('Local State');
    }
    const configNormalized = normalizeLegacyConfigFile(path.join(opts.targetDir, 'config.json'));

    let keysDecryptOk = true;
    const copiedSecretsPath = path.join(opts.targetDir, 'secrets.enc.json');
    if (fs.existsSync(copiedSecretsPath) && opts.verifySecretsFile) {
      keysDecryptOk = opts.verifySecretsFile(copiedSecretsPath);
    }

    fs.mkdirSync(opts.targetDir, { recursive: true });
    fs.writeFileSync(
      markerPath,
      JSON.stringify(
        {
          from: LEGACY_PROFILE_NAME,
          to: BRAND.slug,
          migratedAt: new Date().toISOString(),
          copiedCount: copiedFiles.length,
          keysDecryptOk,
          configNormalized,
        },
        null,
        2,
      ),
      'utf8',
    );

    return {
      migrated: true,
      alreadyMigrated: false,
      legacyDirFound: true,
      copiedFiles,
      keysDecryptOk,
      configNormalized,
      backupKeptAt: legacyDir,
    };
  } catch (err) {
    return {
      migrated: false,
      alreadyMigrated: false,
      legacyDirFound: true,
      copiedFiles: [],
      keysDecryptOk: false,
      configNormalized: false,
      backupKeptAt: legacyDir,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function updateMigrationKeyCheck(
  targetDir: string,
  verifySecretsFile: (secretsFilePath: string) => boolean,
): boolean {
  const markerPath = path.join(targetDir, MIGRATION_MARKER);
  const secretsPath = path.join(targetDir, 'secrets.enc.json');
  const keysDecryptOk = fs.existsSync(secretsPath) ? verifySecretsFile(secretsPath) : true;
  if (fs.existsSync(markerPath)) {
    try {
      const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8')) as Record<string, unknown>;
      marker['keysDecryptOk'] = keysDecryptOk;
      marker['verifiedAt'] = new Date().toISOString();
      fs.writeFileSync(markerPath, JSON.stringify(marker, null, 2), 'utf8');
    } catch {
      // Ignore unreadable marker
    }
  }
  return keysDecryptOk;
}

export function createSafeStorageVerifier(safeStorage: {
  isEncryptionAvailable: () => boolean;
  decryptString: (encrypted: Buffer) => string;
}): (secretsFilePath: string) => boolean {
  return (secretsFilePath: string): boolean => {
    try {
      const parsed = JSON.parse(fs.readFileSync(secretsFilePath, 'utf8')) as Record<
        string,
        { enc?: boolean; value?: string }
      >;
      const entries = Object.values(parsed).filter((e) => e && typeof e.value === 'string');
      if (entries.length === 0) return true;
      const encryptedEntries = entries.filter((e) => e.enc);
      if (encryptedEntries.length > 0 && !safeStorage.isEncryptionAvailable()) return false;
      for (const entry of encryptedEntries) {
        const dec = safeStorage.decryptString(Buffer.from(entry.value!, 'base64'));
        if (!dec) return false;
      }
      return true;
    } catch {
      return false;
    }
  };
}
