// Replay the assessor of a recorded run, in samples, and count how many
// gave each grade and each worst case, which is how the stability of a
// grade is measured (R16, M2, TD11 of
// docs/changes/2026-12-03-risk-of-a-change.requirements.md and its
// design). Each sample is a fresh worker that is sent the prompt that the
// run's assessor was sent, and its answer is checked as the run checks it.
// It calls a real model, costs money and needs the runtime's CLI signed
// in, so it is run by hand, never by `npm run check`:
//   npm run replay-assessor -- --checkpoint <dir> --run <id> --tree <dir> --output <dir> --runtime <claude|codex> --samples <n>
//     [--roles <dir>] [--executable <path>] [--executable-arg <arg>]...
// --checkpoint is the run's `deep-review-checkpoint` directory: a copy of
// its ledger is read, and its frozen blobs, and nothing is written there.
// --run takes a run id or the start of one. --tree is a checkout of the
// repository at the reviewed head with no change; a tree that differs is
// refused. --output must be absent or empty. --roles, this checkout's
// roles/ by default, gives the policy on another runtime than the run's;
// the role prompt is the recorded one. The exit code is 1 when a sample
// gave no answer that the checks passed.
// A run that read related repositories gets its related trees made again
// under <output>/related, from the run's store, which is only read, from a
// clone that related.clones of this machine names, or else from the
// remote, so the replay can use the network; a tree that cannot be made
// refuses the replay.
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { engineVersion } from '../src/engine.ts';
import { assessorSamplesFileName, assessorSummaryFileName, replayAssessor } from '../src/replay/assessor.ts';
import { resolveExecutable } from '../src/review/executable.ts';
import { repositoryRolesRoot } from '../src/roles/assemble.ts';

const { values } = parseArgs({
  options: {
    checkpoint: { type: 'string' },
    run: { type: 'string' },
    tree: { type: 'string' },
    output: { type: 'string' },
    runtime: { type: 'string' },
    samples: { type: 'string' },
    roles: { type: 'string' },
    executable: { type: 'string' },
    'executable-arg': { type: 'string', multiple: true },
  },
  strict: true,
});

/** A flag that must be given, by name. */
function required(name: 'checkpoint' | 'run' | 'tree' | 'output' | 'runtime' | 'samples'): string {
  const value = values[name];
  if (value === undefined || value.length === 0) throw new Error(`--${name} is required`);
  return value;
}

const samples = Number(required('samples'));
if (!Number.isInteger(samples) || samples < 1) throw new Error(`--samples must be a whole number of at least 1, not ${JSON.stringify(values.samples)}`);
const runtime = required('runtime');
const output = resolve(required('output'));
const results = await replayAssessor({
  checkpoint: required('checkpoint'),
  run: required('run'),
  tree: required('tree'),
  output,
  runtime,
  samples,
  executable: resolveExecutable(values.executable ?? runtime),
  executableArgs: values['executable-arg'] ?? [],
  rolesRoot: values.roles === undefined ? repositoryRolesRoot() : resolve(values.roles),
  engine: engineVersion(),
  log: (line) => {
    console.log(line);
  },
});
if (results.samples.some((sample) => sample.answer === null)) process.exitCode = 1;
console.log(`samples: ${join(output, assessorSamplesFileName)}`);
console.log(`summary: ${join(output, assessorSummaryFileName)}`);
