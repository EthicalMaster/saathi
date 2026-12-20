import fs from 'node:fs';
import path from 'node:path';

/**
 * Load simple KEY=VALUE pairs from a local .env file into process.env
 * without overwriting already-defined environment variables and without logging values.
 */
export function loadDotEnv(
  envPath: string = path.resolve(process.cwd(), '.env'),
  targetEnv: NodeJS.ProcessEnv = process.env,
): string[] {
  if (!fs.existsSync(envPath)) return [];
  const loadedKeys: string[] = [];
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (targetEnv[key] !== undefined && targetEnv[key] !== '') continue;
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    targetEnv[key] = value;
    loadedKeys.push(key);
  }
  return loadedKeys;
}
