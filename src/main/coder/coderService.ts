import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { isPathInsideApprovedFolders } from '../services/executor';

const execFileAsync = promisify(execFile);

const ALLOWED_COMMAND_BINARIES = new Set(['npm', 'npm.cmd', 'node', 'npx', 'npx.cmd', 'python', 'python3', 'pytest', 'tsc', 'vitest']);
const NETWORK_INSTALL_PATTERN = /\b(install|add|update|upgrade)\b/i;

export function validateCoderCommand(
  binary: string,
  args: string[],
  allowNetworkInstall = false,
): { ok: boolean; reason?: string } {
  const base = path.basename(binary).toLowerCase();
  if (!ALLOWED_COMMAND_BINARIES.has(base)) {
    return { ok: false, reason: `Command "${binary}" is not in Coder allowlist.` };
  }
  if (
    !allowNetworkInstall &&
    (base.startsWith('npm') || base.startsWith('pip') || base.startsWith('python')) &&
    args.some((a) => NETWORK_INSTALL_PATTERN.test(a))
  ) {
    return {
      ok: false,
      reason: `Network package install ("${binary} ${args.join(' ')}") requires explicit user confirmation.`,
    };
  }
  return { ok: true };
}

export interface CoderLoopResult {
  fixed: boolean;
  iterations: number;
  checkpointRef?: string;
  diff: string;
  lastError?: string;
  report: string;
}

export class CoderService {
  constructor(private readonly approvedWorkspaces: string[]) {}

  private assertWorkspace(workspaceDir: string): string {
    const abs = path.resolve(workspaceDir);
    if (!isPathInsideApprovedFolders(abs, this.approvedWorkspaces)) {
      throw new Error(`Workspace "${abs}" is outside approved folders.`);
    }
    return abs;
  }

  async createGitCheckpoint(workspaceDir: string, message = 'saathi: checkpoint before edit'): Promise<string> {
    const abs = this.assertWorkspace(workspaceDir);
    if (!fs.existsSync(path.join(abs, '.git'))) {
      await execFileAsync('git', ['init', '-b', 'main'], { cwd: abs });
      await execFileAsync('git', ['config', 'user.email', 'saathi@local'], { cwd: abs });
      await execFileAsync('git', ['config', 'user.name', 'Saathi'], { cwd: abs });
    }
    await execFileAsync('git', ['add', '-A'], { cwd: abs });
    const status = await execFileAsync('git', ['status', '--porcelain'], { cwd: abs });
    if (status.stdout.trim()) {
      await execFileAsync('git', ['commit', '-m', message], { cwd: abs });
    }
    const rev = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: abs });
    return rev.stdout.trim();
  }

  async getDiff(workspaceDir: string): Promise<string> {
    const abs = this.assertWorkspace(workspaceDir);
    const { stdout } = await execFileAsync('git', ['diff'], { cwd: abs });
    return stdout;
  }

  async revertToCheckpoint(workspaceDir: string, ref: string): Promise<void> {
    const abs = this.assertWorkspace(workspaceDir);
    await execFileAsync('git', ['reset', '--hard', ref], { cwd: abs });
  }

  writeFile(workspaceDir: string, relativePath: string, content: string): string {
    const absWs = this.assertWorkspace(workspaceDir);
    const target = path.resolve(absWs, relativePath);
    if (!isPathInsideApprovedFolders(target, [absWs])) {
      throw new Error(`Edit path escapes workspace: "${relativePath}"`);
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
    return target;
  }

  async runCommand(
    workspaceDir: string,
    binary: string,
    args: string[],
    opts: { allowNetworkInstall?: boolean; timeoutMs?: number } = {},
  ): Promise<{ ok: boolean; stdout: string; stderr: string }> {
    const absWs = this.assertWorkspace(workspaceDir);
    const check = validateCoderCommand(binary, args, opts.allowNetworkInstall);
    if (!check.ok) {
      return { ok: false, stdout: '', stderr: check.reason ?? 'Disallowed command' };
    }
    try {
      const res = await execFileAsync(binary, args, {
        cwd: absWs,
        timeout: opts.timeoutMs ?? 30000,
      });
      return { ok: true, stdout: res.stdout, stderr: res.stderr };
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; message?: string };
      return {
        ok: false,
        stdout: e.stdout ?? '',
        stderr: e.stderr || e.message || String(err),
      };
    }
  }

  /**
   * Bounded Coder loop (max 8 iterations): checkpoint -> test -> read error -> patch -> repeat.
   */
  async runFixLoop(params: {
    workspaceDir: string;
    testBinary: string;
    testArgs: string[];
    proposePatch: (iteration: number, errorOutput: string) => Promise<{ relativePath: string; content: string } | null>;
    maxIterations?: number;
  }): Promise<CoderLoopResult> {
    const absWs = this.assertWorkspace(params.workspaceDir);
    const maxIters = Math.min(params.maxIterations ?? 8, 8);
    const checkpointRef = await this.createGitCheckpoint(absWs);
    let lastError = '';

    for (let iter = 1; iter <= maxIters; iter++) {
      const run = await this.runCommand(absWs, params.testBinary, params.testArgs);
      if (run.ok) {
        const diff = await this.getDiff(absWs);
        return {
          fixed: true,
          iterations: iter,
          checkpointRef,
          diff,
          report: `Tests passed on iteration ${iter} (checkpoint ${checkpointRef.slice(0, 7)}).`,
        };
      }
      lastError = `${run.stderr}\n${run.stdout}`.trim().slice(0, 4000);
      const patch = await params.proposePatch(iter, lastError);
      if (!patch) {
        break;
      }
      this.writeFile(absWs, patch.relativePath, patch.content);
    }

    const diff = await this.getDiff(absWs);
    return {
      fixed: false,
      iterations: maxIters,
      checkpointRef,
      diff,
      lastError,
      report: `Could not fix within ${maxIters} iterations. Checkpoint ${checkpointRef.slice(0, 7)} available for revert.`,
    };
  }
}
