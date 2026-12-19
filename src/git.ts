import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { maskText } from './secrets.js';
import { DEFAULT_CONTEXT_DIR_NAME, type ContextPaths, type ContextRecord, type WorkspaceSnapshot } from './types.js';

export const slash = (file: string): string => file.split(path.sep).join('/');

export const samePath = (a: string, b: string): boolean =>
  process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;

export const realPath = (dir: string): string => {
  try {
    return realpathSync.native(dir);
  } catch {
    return path.resolve(dir);
  }
};

export const projectName = (root: string): string =>
  path.basename(path.resolve(root)).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-') || 'project';

export const relPath = (root: string, file: string): string => slash(path.relative(root, file));

export function resolveContextPaths(root: string, contextDir?: string): ContextPaths {
  const resolvedBase = contextDir ? path.resolve(root, contextDir) : undefined;
  const dir = resolvedBase
    ? path.join(resolvedBase, projectName(root))
    : path.join(root, DEFAULT_CONTEXT_DIR_NAME);
  return {
    dir,
    conversations: path.join(dir, 'conversations'),
    sessions: path.join(dir, 'sessions'),
    checks: path.join(dir, 'checks.jsonl'),
    index: path.join(dir, 'index.md'),
    brief: path.join(dir, 'BRIEF.md'),
    readme: path.join(dir, 'README.md'),
    script: path.join(dir, 'ctx.mjs'),
    errors: path.join(dir, 'hook-errors.log'),
    owner: path.join(dir, 'project-root.txt'),
  };
}

export function gitText(args: string[], cwd: string): string | null {
  try {
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

export function gitBuffer(args: string[], cwd: string): Buffer | null {
  try {
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
      cwd,
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

export function findProjectRoot(from: string, contextDir?: string): string {
  const start = realPath(path.resolve(from));
  const top = gitText(['rev-parse', '--show-toplevel'], start)?.trim();
  const boundary = top ? realPath(path.resolve(top)) : undefined;
  if (contextDir && boundary) return boundary;
  const home = realPath(path.resolve(homedir()));
  for (let dir = start; ; ) {
    if (samePath(dir, home) && !samePath(dir, start)) break;
    if (existsSync(resolveContextPaths(dir, contextDir).conversations)) return dir;
    if (boundary && samePath(dir, boundary)) break;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return boundary ?? start;
}

function outsidePathspec(root: string, contextDir?: string): string[] {
  const spec = ['--', '.', `:(exclude)${DEFAULT_CONTEXT_DIR_NAME}`];
  if (contextDir) {
    const base = path.resolve(root, contextDir);
    const inside = path.relative(root, base);
    if (inside && !inside.startsWith('..') && !path.isAbsolute(inside)) {
      spec.push(`:(exclude,literal)${slash(inside)}`);
    }
  }
  return spec;
}

export function computeFingerprint(root: string, head: string, contextDir?: string): string {
  const hash = createHash('sha256');
  const spec = outsidePathspec(root, contextDir);
  hash.update(head || 'no commits');
  if (head) {
    hash.update(gitBuffer(['diff', 'HEAD', '--binary', ...spec], root) ?? '');
  } else {
    hash.update(gitBuffer(['diff', '--cached', '--binary', ...spec], root) ?? '');
    hash.update(gitBuffer(['diff', '--binary', ...spec], root) ?? '');
  }
  const untracked = (
    gitText(['ls-files', '--others', '--exclude-standard', '-z', ...spec], root) ?? ''
  )
    .split('\0')
    .filter(Boolean)
    .sort();
  for (const file of untracked) {
    hash.update(`\0${file}\0`);
    try {
      const fullPath = path.join(root, file);
      const { size, mtimeMs } = statSync(fullPath);
      hash.update(size > 20 * 1024 * 1024 ? `${size}:${mtimeMs}` : readFileSync(fullPath));
    } catch {
      hash.update('gone');
    }
  }
  return hash.digest('hex').slice(0, 16);
}

export function getWorkspaceSnapshot(root: string, contextDir?: string): WorkspaceSnapshot {
  if (gitText(['rev-parse', '--is-inside-work-tree'], root)?.trim() !== 'true') {
    return { git: false };
  }
  const spec = outsidePathspec(root, contextDir);
  const head = gitText(['rev-parse', '--verify', '--quiet', 'HEAD'], root)?.trim() ?? '';
  const branch = gitText(['branch', '--show-current'], root)?.trim() || (head ? 'detached' : '');
  const subject = head ? (gitText(['log', '-1', '--format=%s', 'HEAD'], root)?.trim() ?? '') : '';
  const status = (
    gitText(['status', '--porcelain=v1', '--untracked-files=all', ...spec], root) ?? ''
  )
    .split('\n')
    .filter(Boolean);
  const stat = head ? (gitText(['diff', 'HEAD', '--shortstat', ...spec], root)?.trim() ?? '') : '';
  return {
    git: true,
    head,
    branch,
    subject,
    status,
    stat,
    fingerprint: computeFingerprint(root, head, contextDir),
  };
}

export function computeDriftLines(
  root: string,
  record: ContextRecord,
  ws: WorkspaceSnapshot,
): string[] {
  if (!ws.git) return ['- Not a git repository: what changed since cannot be told.'];
  const lines: string[] = [];
  const then = record.meta.head;
  if (!then || then === 'none') {
    lines.push(ws.head ? `- HEAD is now ${ws.head.slice(0, 7)}; the record has no commit.` : '- No commits yet.');
  } else if (then === ws.head) {
    lines.push('- HEAD: unchanged.');
  } else if (gitText(['merge-base', '--is-ancestor', then, 'HEAD'], root) !== null) {
    const log = (gitText(['log', '--format=%h %s', `${then}..HEAD`], root) ?? '')
      .trim()
      .split('\n')
      .filter(Boolean);
    lines.push(
      `- HEAD moved ${log.length} commit${log.length === 1 ? '' : 's'} ahead:`,
      ...log.slice(0, 8).map((line) => `  - ${maskText(line)}`),
    );
    if (log.length > 8) lines.push(`  - and ${log.length - 8} more`);
  } else {
    lines.push(
      `- HEAD is now ${(ws.head ?? '').slice(0, 7)}, not after the recorded ${then.slice(0, 7)}: another branch, or rewritten history.`,
    );
  }
  lines.push(
    record.meta.fingerprint === ws.fingerprint
      ? '- Code: exactly as saved.'
      : '- Code: changed since the save.',
  );
  return lines;
}
