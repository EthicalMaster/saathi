import fs from 'node:fs';
import path from 'node:path';
import type { ProviderId } from '../../shared/types';
import type { SecretStatusMap } from '../../shared/ipc';

export interface SafeStorageBackend {
  isEncryptionAvailable: () => boolean;
  encryptString: (plainText: string) => Buffer;
  decryptString: (encrypted: Buffer) => string;
}

const ENV_VAR_BY_PROVIDER: Partial<Record<ProviderId, string>> = {
  groq: 'GROQ_API_KEY',
  gemini: 'GEMINI_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  'openai-compat': 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
};

export function maskSecret(value: string | undefined): string {
  if (!value) return '';
  if (value.length <= 8) return '****';
  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}

export class SecretStore {
  private readonly filePath: string;
  private cache: Partial<Record<ProviderId, string>> = {};
  private loaded = false;

  constructor(
    private readonly dataDir: string,
    private readonly backend?: SafeStorageBackend,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {
    this.filePath = path.join(dataDir, 'secrets.enc.json');
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    if (!fs.existsSync(this.filePath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Record<
        string,
        { enc: boolean; value: string }
      >;
      for (const [provider, entry] of Object.entries(raw)) {
        if (!entry || typeof entry.value !== 'string') continue;
        if (entry.enc && this.backend?.isEncryptionAvailable()) {
          this.cache[provider as ProviderId] = this.backend.decryptString(
            Buffer.from(entry.value, 'base64'),
          );
        } else if (!entry.enc) {
          this.cache[provider as ProviderId] = entry.value;
        }
      }
    } catch {
      this.cache = {};
    }
  }

  get(providerId: ProviderId): string | undefined {
    this.ensureLoaded();
    const stored = this.cache[providerId];
    if (stored) return stored;
    const envName = ENV_VAR_BY_PROVIDER[providerId];
    if (envName) {
      const envVal = this.env[envName];
      if (envVal && envVal.trim().length > 0) return envVal.trim();
    }
    return undefined;
  }

  set(providerId: ProviderId, secret: string): void {
    this.ensureLoaded();
    const trimmed = secret.trim();
    if (!trimmed) {
      this.clear(providerId);
      return;
    }
    this.cache[providerId] = trimmed;
    this.persist();
  }

  clear(providerId: ProviderId): void {
    this.ensureLoaded();
    delete this.cache[providerId];
    this.persist();
  }

  getStatus(): SecretStatusMap {
    const ids: ProviderId[] = [
      'groq',
      'gemini',
      'openrouter',
      'openai-compat',
      'anthropic',
      'deepseek',
      'ollama',
      'mock',
    ];
    const result = {} as SecretStatusMap;
    for (const id of ids) {
      const val = this.get(id);
      const configured =
        id === 'mock' || id === 'ollama' ? true : Boolean(val && val.trim().length > 0);
      result[id] = {
        configured,
        masked: val ? maskSecret(val) : id === 'ollama' ? 'local' : id === 'mock' ? 'built-in' : '',
      };
    }
    return result;
  }

  private persist(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const serialized: Record<string, { enc: boolean; value: string }> = {};
    const canEncrypt = Boolean(this.backend?.isEncryptionAvailable());
    for (const [provider, plain] of Object.entries(this.cache)) {
      if (!plain) continue;
      if (canEncrypt && this.backend) {
        serialized[provider] = {
          enc: true,
          value: this.backend.encryptString(plain).toString('base64'),
        };
      } else {
        // Fallback only if OS keychain is unavailable (e.g., unit tests or headless Linux)
        serialized[provider] = {
          enc: false,
          value: plain,
        };
      }
    }
    const tmpPath = `${this.filePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(serialized, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }
}
