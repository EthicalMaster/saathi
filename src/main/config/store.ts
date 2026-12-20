import fs from 'node:fs';
import path from 'node:path';
import { AppConfigSchema, type AppConfig } from '../../shared/schemas';
import defaultConfigJson from '../../../config/providers.default.json';

export function getDefaultConfig(): AppConfig {
  return AppConfigSchema.parse(defaultConfigJson);
}

export function deepMerge<T extends Record<string, unknown>>(
  base: T,
  override: Record<string, unknown>,
): T {
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const baseVal = result[key];
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      baseVal &&
      typeof baseVal === 'object' &&
      !Array.isArray(baseVal)
    ) {
      result[key] = deepMerge(baseVal as Record<string, unknown>, value as Record<string, unknown>);
    } else if (value !== undefined) {
      result[key] = value;
    }
  }
  return result as T;
}

export function migrateConfig(raw: Record<string, unknown>): Record<string, unknown> {
  const version = typeof raw['schemaVersion'] === 'number' ? raw['schemaVersion'] : 0;
  const migrated: Record<string, unknown> = { ...raw };
  if (version < 1) {
    migrated['schemaVersion'] = 1;
  }
  return migrated;
}

export interface ConfigLoadResult {
  config: AppConfig;
  recoveredFromCorruption: boolean;
  backupPath?: string;
}

export class ConfigStore {
  private config: AppConfig;
  readonly filePath: string;
  readonly userModelsPath: string;

  constructor(private readonly dataDir: string, private readonly defaults: AppConfig = getDefaultConfig()) {
    this.filePath = path.join(dataDir, 'config.json');
    this.userModelsPath = path.join(dataDir, 'models.user.json');
    this.config = this.defaults;
  }

  load(): ConfigLoadResult {
    fs.mkdirSync(this.dataDir, { recursive: true });
    if (!fs.existsSync(this.filePath)) {
      this.config = this.defaults;
      this.saveAtomic(this.config);
      return { config: this.config, recoveredFromCorruption: false };
    }

    try {
      const rawText = fs.readFileSync(this.filePath, 'utf8');
      const parsedJson: unknown = JSON.parse(rawText);
      if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
        throw new Error('Config root must be an object');
      }
      const migrated = migrateConfig(parsedJson as Record<string, unknown>);
      const merged = deepMerge(this.defaults as unknown as Record<string, unknown>, migrated);
      this.config = AppConfigSchema.parse(merged);
      return { config: this.config, recoveredFromCorruption: false };
    } catch {
      const backupPath = `${this.filePath}.corrupt.${Date.now()}.bak`;
      try {
        fs.copyFileSync(this.filePath, backupPath);
      } catch {
        // Best-effort backup
      }
      this.config = this.defaults;
      this.saveAtomic(this.config);
      return {
        config: this.config,
        recoveredFromCorruption: true,
        backupPath,
      };
    }
  }

  get(): AppConfig {
    return this.config;
  }

  update(patch: Partial<AppConfig>): AppConfig {
    const merged = deepMerge(
      this.config as unknown as Record<string, unknown>,
      patch as unknown as Record<string, unknown>,
    );
    this.config = AppConfigSchema.parse(merged);
    this.saveAtomic(this.config);
    return this.config;
  }

  exportSanitized(): string {
    return JSON.stringify(this.config, null, 2);
  }

  importSanitized(jsonText: string): AppConfig {
    const parsed: unknown = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Imported config must be a JSON object');
    }
    const migrated = migrateConfig(parsed as Record<string, unknown>);
    const merged = deepMerge(this.defaults as unknown as Record<string, unknown>, migrated);
    this.config = AppConfigSchema.parse(merged);
    this.saveAtomic(this.config);
    return this.config;
  }

  private saveAtomic(cfg: AppConfig): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmpPath = `${this.filePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(cfg, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }
}
