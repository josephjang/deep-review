// Print the posted review of a recorded run in the form given, with its
// characters and its characters in view (R20, TD11 of the review that
// gives requests). It reads a copy of the ledger, appends nothing, starts
// no worker and calls no GitHub, so it costs nothing and works for a pull
// request that is closed:
//   npm run form-of -- --checkpoint <dir> --run <id> --form <report|requests> [--tree <dir>] [--answer <file>] [--output <dir>]
// --checkpoint is the run's `deep-review-checkpoint` directory. --run
// takes a run id or the start of one. The run must have a posted review.
// --form is the form to give. For the recorded form, the script compares
// the places and the text with those of the post, and prints that they are
// the same or the first difference. The record does not hold the paths of
// the machine that posted, so when the texts differ only in the marks of
// local paths, such as `<git>`, the script says so. --tree is a clone
// with the commits of the change, which the body of the form `report`
// links; without it, a commit in the reason of the core is code with no
// link in that form. The form `requests` does not show that reason. It
// needs an answer of the writer of version 6: a run with `requests` has
// it in its record, or, when its writer gave no usable answer, gives the
// review as it was posted, or with --answer the review with the texts of
// that file, which the script does not compare with the post. For a run
// with `report`, --answer names the kept answer that
// `npm run replay-writer` wrote with --version 6, which it can do only for
// a run configured for version 5 of the answer. --output takes a directory
// that is absent or empty, and the script writes the body and each line
// comment to a file there and does not print them.
import { parseArgs } from 'node:util';
import { formOfLines, formOfRecorded } from '../src/replay/form-of.ts';

const { values } = parseArgs({
  options: {
    checkpoint: { type: 'string' },
    run: { type: 'string' },
    form: { type: 'string' },
    tree: { type: 'string' },
    answer: { type: 'string' },
    output: { type: 'string' },
  },
  strict: true,
});

/** A flag that must be given, by name. */
function required(name: 'checkpoint' | 'run' | 'form'): string {
  const value = values[name];
  if (value === undefined || value.length === 0) throw new Error(`--${name} is required`);
  return value;
}

const output = values.output ?? null;
const result = formOfRecorded({ checkpoint: required('checkpoint'), run: required('run'), form: required('form'), tree: values.tree ?? null, answer: values.answer ?? null, output });
for (const line of formOfLines(result, output)) console.log(line);
