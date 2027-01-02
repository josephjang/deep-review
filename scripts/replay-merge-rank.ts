// Replay the merge-rank of a recorded run: the worker that merges the
// findings with one cause and gives each a severity. The run's ledger is
// read up to its ranking, the task is built again by this engine, and one
// worker is launched on the runtime named, with the model, the effort and
// the role prompt to measure. Its answer is checked as the phase checks
// it, and an answer that gives no ranking gets one more worker. The
// ranking is compared with the recorded one over the same findings, so a
// difference comes from the worker and not from another review. It calls
// real models, costs money and needs the runtime's CLI signed in, so it is
// run by hand, never by `npm run check`:
//   npm run replay-merge-rank -- --checkpoint <dir> --run <id> --tree <dir> --output <dir> --runtime <claude|codex>
//     [--model <id>] [--effort <level>] [--roles <dir>] [--executable <path>] [--executable-arg <arg>]... [--print-task]
// --checkpoint is the run's `deep-review-checkpoint` directory: a copy of
// its ledger is read, and its frozen blobs, and nothing is written there.
// --run takes a run id or a prefix of one. --tree is a checkout of the
// repository at the reviewed commit, with the files as the run reviewed
// them: no change for a run of committed changes, and exactly the
// uncommitted changes that the run reviewed for a run of those. A tree
// that differs is refused, and the refusal names each file. --output must
// be absent or empty, and outside the tree and the recorded checkpoint.
// --model and --effort are the recorded worker's by default on its own
// runtime, and the role policy's on another. --roles is this checkout's
// roles/ by default. --print-task writes the prompt of the first attempt
// and the facts of the recorded ranking, and launches nothing.
// A run that read related repositories gets its related trees made again
// under <output>/related, from the run's store, which is only read, from a
// clone that related.clones of this machine names, or else from the
// remote, so the replay can use the network; a tree that cannot be made
// refuses the replay.
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { effortSchema } from '../src/checkpoint/events.ts';
import { engineVersion } from '../src/engine.ts';
import { comparisonFileName, mergeRankFactsFileName, rankingFileName, replayMergeRank } from '../src/replay/merge-rank.ts';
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
const outcome = await replayMergeRank({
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
  printTask: values['print-task'],
  engine: engineVersion(),
  log: (line) => {
    console.log(line);
  },
});
if (!values['print-task']) {
  if (outcome.ranking === null) process.exitCode = 1;
  else {
    console.log(`ranking: ${join(output, rankingFileName)}`);
    console.log(`comparison: ${join(output, comparisonFileName)}`);
  }
}
console.log(`facts: ${join(output, mergeRankFactsFileName)}`);
