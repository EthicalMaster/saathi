import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { isPathInsideApprovedFolders } from './executor';

const execFileAsync = promisify(execFile);

export function getDefaultApprovedFolders(homeDir: string = os.homedir()): string[] {
  return [
    path.join(homeDir, 'Desktop'),
    path.join(homeDir, 'Documents'),
    path.join(homeDir, 'Downloads'),
  ];
}

export interface FileSandboxOptions {
  approvedFolders: string[];
  recycleFn?: (absPath: string) => Promise<void>;
}

async function defaultSendToRecycleBin(absPath: string): Promise<void> {
  if (process.platform === 'win32') {
    const escaped = absPath.replace(/'/g, "''");
    await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile('${escaped}', 'OnlyErrorDialogs', 'SendToRecycleBin')`,
      ],
      { timeout: 10000 },
    );
    return;
  }
  throw new Error('Recycle Bin delete helper is Windows-only; confirm manual deletion on this OS.');
}

export class SandboxedFileService {
  private readonly recycleFn: (absPath: string) => Promise<void>;

  constructor(private readonly options: FileSandboxOptions) {
    this.recycleFn = options.recycleFn ?? defaultSendToRecycleBin;
  }

  private assertAllowed(targetPath: string): string {
    const resolved = path.resolve(targetPath);
    if (!isPathInsideApprovedFolders(resolved, this.options.approvedFolders)) {
      throw new Error(`Access denied: "${resolved}" is outside approved folders.`);
    }
    return resolved;
  }

  list(dirPath: string): Array<{ name: string; isDirectory: boolean; size: number }> {
    const abs = this.assertAllowed(dirPath);
    return fs.readdirSync(abs, { withFileTypes: true }).map((entry) => {
      const full = path.join(abs, entry.name);
      const size = entry.isFile() ? fs.statSync(full).size : 0;
      return { name: entry.name, isDirectory: entry.isDirectory(), size };
    });
  }

  readText(filePath: string, maxChars = 50000): string {
    const abs = this.assertAllowed(filePath);
    const content = fs.readFileSync(abs, 'utf8');
    return content.slice(0, maxChars);
  }

  writeText(filePath: string, content: string): { path: string; bytes: number } {
    const abs = this.assertAllowed(filePath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
    return { path: abs, bytes: Buffer.byteLength(content, 'utf8') };
  }

  move(fromPath: string, toPath: string): { from: string; to: string } {
    const src = this.assertAllowed(fromPath);
    const dst = this.assertAllowed(toPath);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.renameSync(src, dst);
    return { from: src, to: dst };
  }

  async deleteToRecycleBin(filePath: string): Promise<{ path: string; recycled: boolean }> {
    const abs = this.assertAllowed(filePath);
    await this.recycleFn(abs);
    return { path: abs, recycled: true };
  }
}
