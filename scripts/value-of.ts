// Print what a recorded review asks with the review value of its findings
// and without it (R13, TD11 of
// docs/changes/2026-12-24-review-value-of-a-finding.requirements.md and its
// design). It reads a copy of the ledger, appends nothing and starts no
// model, so it costs nothing:
//   npm run value-of -- --checkpoint <dir> --run <id> [--values <file>] [--table <file>]
// --checkpoint is the run's `deep-review-checkpoint` directory. --run
// takes a run id or the start of one. --values is a file values-<n>.json
// of the output directory of `npm run replay-valuer` for that run, whose
// answer takes the place of the recorded one; with it, the script also
// reads a run that has no valuer, and without it a run with no recorded
// answer of its valuer is refused. A run that asks about none of its
// findings is refused with and without it, since no finding of it has a
// review value. --table is a JSON file with a value, high or low, for each
// cell of the table of the review value, by the severity (major, minor),
// the actionability (removes, limits) and the check (cited-lines,
// other-code, outside-fact); the 2 rules before the table are code, and
// stay. A run that the engine continued into its fix
// pass is read as it was before that, as `npm run approval-of` reads it.
// It prints one JSON object: each finding that the valuer got, with its
// facts, its values and its demand; each finding that the fix of one of
// them removes; and 2 sets of counts, the critical and major requests and
// the seven conditions of an approval that use the ledger for each
// approving policy. `asItIs` is the run as it is. In `lowAsMinor`, each
// finding whose facts give `low`, and each finding that its fix removes,
// counts as a minor finding.
import { parseArgs } from 'node:util';
import { valueOfRecorded } from '../src/replay/value-of.ts';

const { values } = parseArgs({
  options: {
    checkpoint: { type: 'string' },
    run: { type: 'string' },
    values: { type: 'string' },
    table: { type: 'string' },
  },
  strict: true,
});

/** A flag that must be given, by name. */
function required(name: 'checkpoint' | 'run'): string {
  const value = values[name];
  if (value === undefined || value.length === 0) throw new Error(`--${name} is required`);
  return value;
}

const result = valueOfRecorded({ checkpoint: required('checkpoint'), run: required('run'), values: values.values ?? null, table: values.table ?? null });
console.log(JSON.stringify(result, null, 2));
