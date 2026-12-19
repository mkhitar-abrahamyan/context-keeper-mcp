import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  addContextNote,
  ContextError,
  initContext,
  listContextRecords,
  resumeContext,
  runCheckRecord,
  saveContext,
  startContext,
} from '../store.js';

function initTempGitRepo(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir, stdio: 'ignore' });
  fs.writeFileSync(path.join(dir, 'index.ts'), 'export const x = 1;\n', 'utf8');
  execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'initial commit'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

describe('context-keeper store lifecycle & V5 compatibility', () => {
  let repoDir: string;

  before(() => {
    repoDir = initTempGitRepo('ctx-keeper-store-');
  });

  after(() => {
    fs.rmSync(repoDir, { recursive: true, force: true });
  });

  it('AC1: creates .context/ V5 structure, carries sections across starts, and stays compatible with ctx.mjs', () => {
    const initRes = initContext({ projectDir: repoDir });
    assert.equal(initRes.created, true);
    assert.equal(initRes.gitignored, true);
    assert.ok(fs.existsSync(path.join(repoDir, '.context', '.gitignore')));
    assert.ok(fs.existsSync(path.join(repoDir, '.context', 'README.md')));

    const s1 = startContext({
      projectDir: repoDir,
      task: 'auth-refactor',
      agent: 'antigravity',
      session: 'sess-1',
      goal: 'Migrate session cookies to signed JWTs.',
    });
    assert.equal(s1.reused, false);
    assert.equal(s1.task, 'auth-refactor');

    // Reusing the same session returns the existing record
    const s1Again = startContext({
      projectDir: repoDir,
      task: 'auth-refactor',
      agent: 'antigravity',
      session: 'sess-1',
    });
    assert.equal(s1Again.reused, true);
    assert.equal(s1Again.file, s1.file);

    addContextNote({
      projectDir: repoDir,
      session: 'sess-1',
      kind: 'decision',
      text: 'Use RS256 keys rotated monthly.',
    });
    addContextNote({
      projectDir: repoDir,
      session: 'sess-1',
      kind: 'next',
      text: 'Wire middleware into NestJS AppModule.',
    });

    const checkRes = runCheckRecord({
      projectDir: repoDir,
      session: 'sess-1',
      executable: process.execPath,
      args: ['-e', 'console.log("ok")'],
    });
    assert.equal(checkRes.passed, true);
    assert.equal(checkRes.freshness, 'fresh');

    const saved = saveContext({ projectDir: repoDir, session: 'sess-1', status: 'in progress' });
    assert.equal(saved.saved, true);
    assert.ok(fs.existsSync(path.join(repoDir, '.context', 'index.md')));
    assert.ok(fs.existsSync(path.join(repoDir, '.context', 'BRIEF.md')));

    // Start a second session on the same task and confirm carry-over
    const s2 = startContext({
      projectDir: repoDir,
      task: 'auth-refactor',
      agent: 'claude-code',
      session: 'sess-2',
    });
    assert.equal(s2.reused, false);
    assert.equal(s2.previousFile, s1.file);

    const resumed = resumeContext({ projectDir: repoDir, session: 'sess-2' });
    assert.equal(resumed.found, true);
    assert.match(resumed.sections?.['Decisions'] ?? '', /RS256/);
    assert.match(resumed.sections?.['Next actions'] ?? '', /NestJS AppModule/);

    // Verify SkillMaster ctx.mjs can parse MCP-written records cleanly (when present on host)
    const ctxMjs = 'C:\\Users\\mxosa\\projects\\NPM\\SkillMaster\\skills\\context-keeper\\scripts\\ctx.mjs';
    if (fs.existsSync(ctxMjs)) {
      const listOut = execFileSync(process.execPath, [ctxMjs, 'list'], {
        cwd: repoDir,
        encoding: 'utf8',
      });
      assert.match(listOut, /auth-refactor/);
      const resumeOut = execFileSync(process.execPath, [ctxMjs, 'resume'], {
        cwd: repoDir,
        encoding: 'utf8',
      });
      assert.match(resumeOut, /# Context: auth-refactor/);
      assert.match(resumeOut, /RS256/);
    }
  });

  it('AC2: refuses secrets on save/note unless mask=true', () => {
    const secret = 'sk-proj-1234567890abcdefghijklmnop';
    assert.throws(
      () =>
        addContextNote({
          projectDir: repoDir,
          session: 'sess-2',
          kind: 'note',
          text: `Leaked key ${secret}`,
        }),
      (err: unknown) => err instanceof ContextError && err.code === 'SECRET_DETECTED',
    );

    // Explicitly masking replaces secret
    const maskedNote = addContextNote({
      projectDir: repoDir,
      session: 'sess-2',
      kind: 'note',
      text: `Key ${secret}`,
      mask: true,
    });
    assert.equal(maskedNote.maskedCount, 1);

    // Manually inject a secret into the markdown file to test ctx_save refusal & masking
    const recordAbs = path.join(repoDir, maskedNote.file);
    const raw = fs.readFileSync(recordAbs, 'utf8');
    fs.writeFileSync(recordAbs, raw.replace('## Notes\n', `## Notes\n\n- raw token: ${secret}\n`), 'utf8');

    assert.throws(
      () => saveContext({ projectDir: repoDir, session: 'sess-2' }),
      (err: unknown) => err instanceof ContextError && err.code === 'SECRET_DETECTED',
    );

    const maskedSave = saveContext({ projectDir: repoDir, session: 'sess-2', mask: true });
    assert.equal(maskedSave.maskedCount, 1);
    assert.ok(!fs.readFileSync(recordAbs, 'utf8').includes(secret));
  });

  it('AC3: refuses ambiguous updates when multiple records exist and no selector is provided', () => {
    const listed = listContextRecords({ projectDir: repoDir });
    assert.ok(listed.count >= 2);

    assert.throws(
      () => addContextNote({ projectDir: repoDir, kind: 'note', text: 'ambiguous' }),
      (err: unknown) => err instanceof ContextError && err.code === 'AMBIGUOUS_RECORD',
    );
    assert.throws(
      () => saveContext({ projectDir: repoDir }),
      (err: unknown) => err instanceof ContextError && err.code === 'AMBIGUOUS_RECORD',
    );
  });

  it('marks checks stale when code changes after check run', () => {
    fs.writeFileSync(path.join(repoDir, 'index.ts'), 'export const x = 2;\n', 'utf8');
    const resumed = resumeContext({ projectDir: repoDir, session: 'sess-2' });
    assert.equal(resumed.found, true);
    assert.equal(resumed.codeChangedSinceSave, true);
    assert.ok((resumed.checks ?? []).some((c) => c.freshness === 'stale-changed-since'));
  });
});
