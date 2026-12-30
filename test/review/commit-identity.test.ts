import assert from 'node:assert/strict';
import { chmodSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fixerAnswer, type Script } from '../helpers/fake-runtime.ts';
import { baseEnvironment, node } from '../helpers/launcher.ts';
import { git, write } from '../helpers/repository.ts';
import { ReviewSandbox } from '../helpers/review-sandbox.ts';

const cli = resolve(import.meta.dirname, '../../src/cli.ts');
const noLeads = ['REMOVALS', 'RIPPLE', 'FOOTGUNS', 'WRAPPERS', 'EFFICIENCY', 'DESIGN', 'DUPLICATION', 'ALTITUDE', 'CONVENTIONS'].map((angle) => ({ angle, lead: null }));

/** One finding in src/a.ts, fixed by its cluster's fixer. */
const oneFix: Script = {
  triage: { output: { candidates: [{ file: 'src/a.ts', line: 2, summary: 'text is dereferenced when null', detail: 'text is dereferenced when null: the failure' }], leads: noLeads, change: null } },
  'fixer:fixes:c1-1': { edits: [{ writes: { 'src/a.ts': 'export function parse(text: string | null) {\n  return text?.length ?? 0;\n}\n' } }], output: fixerAnswer([{ files: ['src/a.ts'], subject: 'fix(a): Return 0 for a null text' }]) },
};

/** A git that ends `git var` as VAR_END says, by a status or by SIGKILL, and passes every other call to the git behind it on PATH. */
const failingVar = `#!/usr/bin/env node
const { spawnSync } = require('node:child_process');
const { delimiter } = require('node:path');
const args = process.argv.slice(2);
if (args.includes('var')) {
  process.stderr.write('fatal: the reason of this git\\n');
  if (process.env.VAR_END === 'SIGKILL') process.kill(process.pid, 'SIGKILL');
  process.exit(Number(process.env.VAR_END));
}
const PATH = process.env.PATH.split(delimiter).slice(1).join(delimiter);
process.exit(spawnSync('git', args, { stdio: 'inherit', env: { ...process.env, PATH } }).status ?? 1);
`;

describe('the identity check of deep-review commit', { timeout: 300_000 }, () => {
  it('takes only exit status 128 of git var as a missing identity, and leaves any other end an error with exit 1', { skip: process.platform === 'win32' && 'the engine starts the git of the exec path on Windows, not the first on PATH' }, async (t) => {
    const box = ReviewSandbox.forTest(t, oneFix);
    const outcome = await box.fix('claude', { flags: { concurrency: 1 } });
    assert.equal(outcome.kind, 'report', JSON.stringify(outcome));
    write(box.home, 'bin/git', failingVar);
    chmodSync(join(box.home, 'bin/git'), 0o755);
    const environment = { ...baseEnvironment, HOME: box.home, PATH: [join(box.home, 'bin'), process.env.PATH ?? ''].join(delimiter) };
    const run = (end: string) => node([cli, 'commit'], { cwd: box.repo, env: { ...environment, VAR_END: end } });
    const state = (): unknown => [git(box.repo, 'rev-parse', 'HEAD'), git(box.repo, 'count-objects'), box.checkpoint.ledger.lastSequence(box.run().id)];
    const before = state();

    const refused = await run('128');
    assert.equal(refused.status, 2, refused.stderr);
    assert.match(refused.stderr, /^refused: git has no author identity for the commits \(the reason of this git\); /);

    for (const end of ['1', '129', 'SIGKILL']) {
      const failed = await run(end);
      assert.equal(failed.status, 1, `git var ended by ${end}: ${failed.stderr}`);
      assert.match(failed.stderr, /git var GIT_AUTHOR_IDENT failed: fatal: the reason of this git/);
      assert.doesNotMatch(failed.stderr, /refused:|set user\.name/);
    }
    assert.deepEqual(state(), before, 'no object, no moved HEAD and no event');
  });
});
