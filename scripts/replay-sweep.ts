// Replay the sweep of a recorded run, the last search of a review. Its
// worker reads the change again after the first candidates were
// verified and proposes what the finders missed, at most 12 candidates.
// The run's ledger is read up to the answer of its sweep, and the task
// is built again by this engine. One worker is then launched on the
// runtime named, with the model, the effort and the role prompt to
// measure. An answer that gives no list of candidates gets one more
// worker. The new candidates are then set beside the recorded ones by
// file and line. So a person sees what the new sweep found and what it
// left out. It calls real models, costs money and needs the runtime's
// CLI signed in. So it is run by hand, never by `npm run check`:
//   npm run replay-sweep -- --checkpoint <dir> --run <id> --tree <dir> --output <dir> --runtime <claude|codex>
//     [--model <id>] [--effort <level>] [--roles <dir>] [--executable <path>] [--executable-arg <arg>]... [--verify] [--print-task]
// --checkpoint is the run's `deep-review-checkpoint` directory: a copy
// of its ledger is read, and its frozen blobs, and nothing is written
// there. --run takes a run id or a prefix of one. --tree is a checkout
// of the repository at the reviewed commit, with the files as the run
// reviewed them. For a run of committed changes, it holds no change.
// For a run of uncommitted changes, it holds exactly those that the run
// reviewed. A tree that differs is refused, and the refusal names each
// file. --output must be absent or empty, and outside the tree and the
// recorded checkpoint. --model and --effort are the recorded worker's
// by default on its own runtime, and the role policy's on another.
// --roles is this checkout's roles/ by default. --verify also runs the
// deduplication and the verifiers that follow a sweep on the new
// candidates, so each gets a verdict. These workers run with the
// settings of the recorded workers of their roles. On another runtime,
// or when the run launched no worker of the role, they run with the
// role policy's. For example, a run that never had 2 candidates to
// compare launched no deduplication. --model and --effort do not change
// these settings. --print-task writes the prompt of the first attempt
// and the facts of the recorded sweep, and launches nothing, also with
// --verify. The script exits 1 when no answer was accepted, and with
// --verify also when a new candidate got no verdict. The checks of
// --verify stop, as in a review, when the engine finds that a worker
// changed a file that the run reviewed. An error that is no failure of
// a worker also ends them. The script then writes what they gave until
// there and ends with that error.
// A run that read related repositories gets its related trees made
// again under <output>/related. They come from the run's store, which
// is only read, from a clone that related.clones of this machine names,
// or else from the remote. So the replay can use the network. A tree
// that cannot be made refuses the replay.
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { effortSchema } from '../src/checkpoint/events.ts';
import { engineVersion } from '../src/engine.ts';
import { comparisonFileName, replaySweep, sweepFactsFileName } from '../src/replay/sweep.ts';
import { resolveExecutable } from '../src/review/executable.ts';
import { repositoryRolesRoot } from '../src/roles/assemble.ts';

const { values } = parseArgs({
  options: {
    checkpoint: { type: 'string' },
    run: { type: 'string' },
    tree: { type: 'string' },
    output: { type: 'string' },
    runtime: { type: 'string' },
    model: { type: 'string' },
    effort: { type: 'string' },
    executable: { type: 'string' },
    'executable-arg': { type: 'string', multiple: true },
    roles: { type: 'string' },
    verify: { type: 'boolean', default: false },
    'print-task': { type: 'boolean', default: false },
  },
  strict: true,
});

/** A flag that must be given, by name. */
function required(name: 'checkpoint' | 'run' | 'tree' | 'output' | 'runtime'): string {
  const value = values[name];
  if (value === undefined || value.length === 0) throw new Error(`--${name} is required`);
  return value;
}

const runtime = required('runtime');
const output = resolve(required('output'));
const { facts, complete } = await replaySweep({
  checkpoint: required('checkpoint'),
  run: required('run'),
  tree: required('tree'),
  output,
  runtime,
  executable: resolveExecutable(values.executable ?? runtime),
  executableArgs: values['executable-arg'] ?? [],
  rolesRoot: values.roles === undefined ? repositoryRolesRoot() : resolve(values.roles),
  model: values.model,
  effort: values.effort === undefined ? undefined : effortSchema.parse(values.effort),
  verify: values.verify,
  printTask: values['print-task'],
  engine: engineVersion(),
  log: (line) => {
    console.log(line);
  },
});
if (!complete) process.exitCode = 1;
if (facts.comparison !== null) console.log(`comparison: ${join(output, comparisonFileName)}`);
console.log(`facts: ${join(output, sweepFactsFileName)}`);
