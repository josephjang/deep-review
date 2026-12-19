// Print the seven conditions of the approval decision that use the
// ledger, for a recorded run and a policy (the script of the acceptance
// runs in docs/changes/2026-12-04-review-that-approves.design.md). It
// reads a copy of the ledger, appends nothing and calls no GitHub, so it
// costs nothing and works for a run that records no policy too:
//   npm run approval-of -- --checkpoint <dir> --run <id> --policy <clean|minor-ok|minor-ok-any-worst-case> [--decisions <dir>] [--grades <grade>,<worst case> | --person-grade] [--responses <critical>,<major>,<minor>]
// --checkpoint is the run's `deep-review-checkpoint` directory. --run
// takes a run id or the start of one. --policy is the policy to evaluate,
// not the record's. The grades are the assessor's that the ledger holds,
// which M2 and M5 measure. --grades gives the grade and the worst case of
// a replay of the assessor in their place. --person-grade uses a person's
// grade over the assessor's, as publish does. --responses gives the
// response to an `existing` finding of each severity in place of the ones
// the run recorded, as scripts/demand-of.ts takes them. --decisions is
// the output directory of `npm run replay-decider` for that run, whose
// decisions replace the recorded ones, as scripts/demand-of.ts takes it:
// the run as it stood at its decisions, so what it recorded after them, a
// person's grade, the continuation into the fix pass and publications,
// does not apply, and --person-grade is refused with it. It prints one
// JSON object: the run, where its decisions come from, the policy, the
// grades used, the conditions and the reasons.
import { parseArgs } from 'node:util';
import { approvalOfRecorded } from '../src/replay/approval-of.ts';

const { values } = parseArgs({
  options: {
    checkpoint: { type: 'string' },
    run: { type: 'string' },
    decisions: { type: 'string' },
    policy: { type: 'string' },
    grades: { type: 'string' },
    'person-grade': { type: 'boolean' },
    responses: { type: 'string' },
  },
  strict: true,
});

/** A flag that must be given, by name. */
function required(name: 'checkpoint' | 'run' | 'policy'): string {
  const value = values[name];
  if (value === undefined || value.length === 0) throw new Error(`--${name} is required`);
  return value;
}

const result = approvalOfRecorded({ checkpoint: required('checkpoint'), run: required('run'), policy: required('policy'), grades: values.grades ?? null, personGrade: values['person-grade'] === true, responses: values.responses ?? null, decisions: values.decisions ?? null });
console.log(JSON.stringify(result, null, 2));
