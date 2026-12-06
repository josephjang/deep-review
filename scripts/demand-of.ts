// Print the demand of each finding of a recorded run, what the review
// asks of the change for it (the script of the acceptance runs in
// docs/changes/2026-12-06-what-a-review-asks.design.md). It reads a copy
// of the ledger, appends nothing and starts no worker, so it costs
// nothing:
//   npm run demand-of -- --checkpoint <dir> --run <id> [--decisions <dir>] [--responses <critical>,<major>,<minor>] [--compare]
// --checkpoint is the run's `deep-review-checkpoint` directory. --run
// takes a run id or the start of one. --decisions is the output directory
// of `npm run replay-decider` for that run: the script then uses the
// decisions of that replay in place of the recorded ones, on the run as it
// stood at its decisions, with the findings on a line the change added as
// the replay recorded them. Most runs with an origin are such replays.
// What the run recorded after its decisions, answers, the fix pass,
// publications and the origins of a person, does not apply to the
// decisions of a replay, so the script reads none of it then; the 4 parts
// of --compare are those of the run at its decisions. --responses gives
// the response to an `existing` finding of each severity, each act,
// follow-up or leave (critical takes act or follow-up), in place of the
// ones the run recorded; without it the run's own responses apply, and a
// run that recorded none reads as act for each. --compare also lists each
// finding for which one of the 4 rules from before this change and the
// engine give different results: its place in the review on a pull
// request, the approval, its route in the fix plan and its status. It
// prints one JSON object: the run, where its decisions come from, the
// responses, the findings with their demands, and the differences.
import { parseArgs } from 'node:util';
import { demandOfRecorded } from '../src/replay/demand-of.ts';

const { values } = parseArgs({
  options: {
    checkpoint: { type: 'string' },
    run: { type: 'string' },
    decisions: { type: 'string' },
    responses: { type: 'string' },
    compare: { type: 'boolean' },
  },
  strict: true,
});

/** A flag that must be given, by name. */
function required(name: 'checkpoint' | 'run'): string {
  const value = values[name];
  if (value === undefined || value.length === 0) throw new Error(`--${name} is required`);
  return value;
}

const result = demandOfRecorded({ checkpoint: required('checkpoint'), run: required('run'), responses: values.responses ?? null, compare: values.compare === true, decisions: values.decisions ?? null });
console.log(JSON.stringify(result, null, 2));
