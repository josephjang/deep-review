// Print the place of each finding of a posted review with given values of
// the settings of the minor findings (R13, TD6 of the minor findings in
// the posted review). It reads a copy of the ledger, appends nothing and
// calls no GitHub, so it costs nothing and works for a pull request that
// is closed:
//   npm run place-of -- --checkpoint <dir> --run <id> [--fix <individual|listed|counted>] [--ask <individual|listed|counted>]
// --checkpoint is the run's `deep-review-checkpoint` directory. --run
// takes a run id or the start of one. --fix and --ask give the value of
// publish.minor.fix and of publish.minor.ask; without one, the value the
// run recorded applies, or individual for a run that recorded none. The
// run must have a posted review, whose recorded places the script reads.
// It prints one JSON object: the run, the recorded values, the given
// values, the recorded place and the given place of each finding, and the
// line comments, the findings in the list in full and the findings not in
// the review with the given values.
import { parseArgs } from 'node:util';
import { placeOfRecorded } from '../src/replay/place-of.ts';

const { values } = parseArgs({
  options: {
    checkpoint: { type: 'string' },
    run: { type: 'string' },
    fix: { type: 'string' },
    ask: { type: 'string' },
  },
  strict: true,
});

/** A flag that must be given, by name. */
function required(name: 'checkpoint' | 'run'): string {
  const value = values[name];
  if (value === undefined || value.length === 0) throw new Error(`--${name} is required`);
  return value;
}

const result = placeOfRecorded({ checkpoint: required('checkpoint'), run: required('run'), fix: values.fix ?? null, ask: values.ask ?? null });
console.log(JSON.stringify(result, null, 2));
