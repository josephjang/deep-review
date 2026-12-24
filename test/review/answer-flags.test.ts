// The flags of the modes of `deep-review answer` that record a judgment of
// a person: `--risk`, `--origin` and `--review-value` each take some flags
// of `answer` and refuse every other one by name, so none is ignored.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { allowed, main } from '../../src/command.ts';
import { repositoryWith, temporaryDirectory } from '../helpers/repository.ts';

/** Each mode with the arguments that select it and the other flags it takes. */
const modes = {
  risk: { given: ['--risk', 'low'], takes: ['note', 'run', 'repo', 'help'] },
  origin: { given: ['--origin', 'existing', '--finding', '1'], takes: ['finding', 'note', 'run', 'repo', 'help'] },
  'review-value': { given: ['--review-value', 'low', '--finding', '1'], takes: ['finding', 'note', 'run', 'repo', 'help'] },
} as const satisfies Record<string, { given: readonly string[]; takes: readonly string[] }>;

describe('the flags of the modes of deep-review answer', () => {
  for (const [mode, { given, takes }] of Object.entries(modes)) {
    it(`--${mode} takes or refuses by name each flag of answer`, async (t) => {
      const repo = repositoryWith(temporaryDirectory(t, 'answer-flags-'), { 'a.txt': 'a\n' });
      /** A value for each flag that takes one; a flag that is not here is given alone. */
      const values: Readonly<Record<string, string>> = { finding: '1', option: '1', risk: 'low', origin: 'existing', 'review-value': 'low', note: 'a note', run: 'ffffffff', 'budget-usd': '5', roles: repo, repo };
      for (const flag of allowed.answer!.filter((other) => other !== mode)) {
        const out: string[] = [];
        const err: string[] = [];
        const value = values[flag];
        const code = await main(['answer', ...given, `--${flag}`, ...(value === undefined ? [] : [value])], { stdout: (text) => out.push(text), stderr: (text) => err.push(text), environment: {}, cwd: repo });
        // The message alone: the usage that follows it names every flag.
        const message = err.join('').split('\n')[0]!;
        if (flag === 'help') {
          assert.deepEqual([code, message], [0, ''], '--help prints the usage');
          assert.match(out.join(''), /deep-review answer/);
          continue;
        }
        assert.equal(code, 1, `--${mode} with --${flag}`);
        if ((takes as readonly string[]).includes(flag)) {
          // The repository has no checkpoint, which the mode finds only after it took its flags.
          assert.match(message, /^this repository has no checkpoint/, `--${mode} takes --${flag}`);
          continue;
        }
        // Of two modes given together, either one may refuse the other.
        const [, refusing, refused] = /^--(\S+) .* so it does not go with (.+)$/.exec(message) ?? [];
        const named = refused?.split(', ') ?? [];
        assert.ok(refusing === mode ? named.includes(`--${flag}`) : refusing === flag && named.includes(`--${mode}`), `--${mode} refuses --${flag}: ${message}`);
      }
    });
  }
});
