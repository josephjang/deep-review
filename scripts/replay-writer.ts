// Replay the writer of a recorded run with this engine and the current
// roles, at the version of its answer given, by default the run's own for
// a run configured for 4 or a later one and 4 for any other, to measure the
// answer before the engine builds on it (PD9, OQ1 of
// docs/changes/2026-11-12-review-in-the-writers-words.requirements.md and
// its design). The run's ledger is read up to the start of its
// explanation phase, one writer is launched on the runtime named, and its
// answer is checked as the explanation phase checks it. The answer, its
// size, its time, its cost and each part that failed are written to the
// output directory. It calls a real model, costs money and needs the
// runtime's CLI signed in, so it is run by hand, never by `npm run check`:
//   npm run replay-writer -- --checkpoint <dir> --run <id> --tree <dir> --output <dir> --runtime <claude|codex>
//     [--version <1|2|3|4|5|6>] [--language <tag>] [--roles <dir>] [--executable <path>] [--executable-arg <arg>]... [--print-task]
// --checkpoint is the run's `deep-review-checkpoint` directory: a copy of
// its ledger is read, and its frozen blobs, and nothing is written there.
// --run takes a run id or a prefix of one. --tree is a checkout of the
// repository at the reviewed head with no change and with the run's
// commits; a tree that differs is refused. --output must be absent or
// empty. --version takes 4, the run's own version, or 6 for a run
// configured for 5, which gives the short texts of the form `requests`: the
// answer the checks keep is then in <output>/kept-answer.json, which
// `npm run form-of` takes as --answer (R20 of
// docs/changes/2026-12-22-review-that-gives-requests.requirements.md).
// --language asks the writer to write in the language
// tagged, such as ko, rather than the run's own. --roles is this
// checkout's roles/ by default.
// --print-task writes the prompt and launches nothing.
// A run that read related repositories gets its related trees made again
// under <output>/related, from the run's store, which is only read, from a
// clone that related.clones of this machine names, or else from the
// remote, so the replay can use the network; a tree that cannot be made
// refuses the replay.
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { languageTagSchemaV1 } from '../src/checkpoint/events.ts';
import type { ExplanationVersion } from '../src/checkpoint/review-fold.ts';
import { engineVersion } from '../src/engine.ts';
import { replayWriter, writerFactsFileName } from '../src/replay/writer.ts';
import { resolveExecutable } from '../src/review/executable.ts';
import { repositoryRolesRoot } from '../src/roles/assemble.ts';

const { values } = parseArgs({
  options: {
    checkpoint: { type: 'string' },
    run: { type: 'string' },
    tree: { type: 'string' },
    output: { type: 'string' },
    runtime: { type: 'string' },
    version: { type: 'string' },
    language: { type: 'string' },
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

/** The version `--version` names, or undefined when it is not given, which leaves the choice to the replay. */
function versionOf(given: string | undefined): ExplanationVersion | undefined {
  if (given === undefined) return undefined;
  if (given === '1' || given === '2' || given === '3' || given === '4' || given === '5' || given === '6') return Number(given) as ExplanationVersion;
  throw new Error(`--version takes 1, 2, 3, 4, 5 or 6, not ${given}`);
}

/** The language `--language` tags, checked as the settings check one, or the run's own when it is not given. */
function languageOf(given: string | undefined): string | undefined {
  if (given === undefined) return undefined;
  if (!languageTagSchemaV1.safeParse(given).success) throw new Error(`--language takes a language tag, such as en, ko or pt-BR, not ${given}`);
  return given;
}

const runtime = required('runtime');
const language = languageOf(values.language);
const version = versionOf(values.version);
const output = resolve(required('output'));
const outcome = await replayWriter({
  checkpoint: required('checkpoint'),
  run: required('run'),
  tree: required('tree'),
  output,
  runtime,
  ...(version === undefined ? {} : { version }),
  ...(language === undefined ? {} : { language }),
  executable: resolveExecutable(values.executable ?? runtime),
  executableArgs: values['executable-arg'] ?? [],
  rolesRoot: values.roles === undefined ? repositoryRolesRoot() : resolve(values.roles),
  printTask: values['print-task'],
  engine: engineVersion(),
  log: (line) => {
    console.log(line);
  },
});
if (outcome.facts !== null) {
  if (outcome.facts.outcome !== 'completed') process.exitCode = 1;
  console.log(`facts: ${join(output, writerFactsFileName)}`);
}
