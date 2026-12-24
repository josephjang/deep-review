// Replay the valuer of a recorded run of a pull request with this engine,
// in samples, and count how many findings get another review value or
// another fact in another answer (R14, M3, TD12 of
// docs/changes/2026-12-24-review-value-of-a-finding.requirements.md and its
// design). The run's ledger is read up to its decisions, so the run needs
// no valuer of its own: a run that an older engine recorded gets its facts
// here. Each sample is a fresh worker, and its answer is checked as a
// review checks the answer of a last attempt. It calls a real model, costs
// money and needs the runtime's CLI signed in, so it is run by hand, never
// by `npm run check`:
//   npm run replay-valuer -- --checkpoint <dir> --run <id> --tree <dir> --output <dir> --runtime <claude|codex>
//     [--samples <n>] [--roles <dir>] [--executable <path>] [--executable-arg <arg>]...
// --checkpoint is the run's `deep-review-checkpoint` directory: a copy of
// its ledger is read, and its frozen blobs, the description of the pull
// request among them, and nothing is written there. --run takes a run id
// or the start of one. --tree is a checkout of the repository at the
// reviewed head with no change and with the run's commits; a tree that
// differs is refused. --output must be absent or empty. --samples is 1 by
// default. --roles, this checkout's roles/ by default, gives the prompt
// and the policy of the valuer.
// The output directory gets the prompt, and for each sample n the answer
// as the valuer gave it, answer-<n>.json, and after its checks,
// values-<n>.json, which `npm run value-of` takes as --values; samples.json
// holds the time and the cost of each sample and, for each severity, the
// count of the findings whose review value differs between the answers and
// the count for each fact. The exit code is 1 when a sample gave no answer.
// A run that read related repositories gets its related trees made again
// under <output>/related, from the run's store, which is only read, from a
// clone that related.clones of this machine names, or else from the
// remote, so the replay can use the network; a tree that cannot be made
// refuses the replay.
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { engineVersion } from '../src/engine.ts';
import { replayValuer, valuerSamplesFileName } from '../src/replay/valuer.ts';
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
function required(name: 'checkpoint' | 'run' | 'tree' | 'output' | 'runtime'): string {
  const value = values[name];
  if (value === undefined || value.length === 0) throw new Error(`--${name} is required`);
  return value;
}

const samples = Number(values.samples ?? '1');
if (!Number.isInteger(samples) || samples < 1) throw new Error(`--samples must be a whole number of at least 1, not ${JSON.stringify(values.samples)}`);
const runtime = required('runtime');
const output = resolve(required('output'));
const results = await replayValuer({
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
console.log(`samples: ${join(output, valuerSamplesFileName)}`);
