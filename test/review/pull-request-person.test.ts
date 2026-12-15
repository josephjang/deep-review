import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { PullRequestFile } from '../../src/github/pull-request.ts';
import { findingMarker } from '../../src/review/markers.ts';
import type { PullRequestForm } from '../../src/review/pull-request-form.ts';
import { longFindingHistory, paddedAnswer, pullRequestRun as run, renderedOf, rewritten, stepsOf, writerAnswer, type WrittenFinding } from '../helpers/pull-request-review.ts';
import { answer, changeReading, decisions } from '../helpers/review-history.ts';

const includes = (text: string, part: string): void => assert.ok(text.includes(part), `${JSON.stringify(part)} in:\n${text}`);
const excludes = (text: string, part: string): void => assert.ok(!text.includes(part), `no ${JSON.stringify(part)} in:\n${text}`);

/** The state with the verdict of candidate `id` changed as `change` says. */
const withVerdict = (state: RunState, id: string, change: Record<string, unknown>): RunState => {
  const candidate = state.review!.candidates[id]!;
  return { ...state, review: { ...state.review!, candidates: { ...state.review!.candidates, [id]: { ...candidate, verdict: { ...candidate.verdict!, ...change } } } } };
};

// R4, R7 of the review that always posts: what waits on a person stays in view when a comment is posted with its facts alone.
describe('a comment posted with its facts alone', () => {
  /** The files of the pull request with lines 4 to 7 of `src/a.ts` changed, so the fix on line 4 has its comment. */
  const onLine: PullRequestFile[] = [{ path: 'src/a.ts', status: 'modified', previousPath: null, patch: '@@ -4,4 +4,4 @@\n-old 4\n+new 4\n line 5\n line 6\n-old 7\n+new 7' }];
  const choice = 'Whether parse should throw or return null on an empty file.';
  const rippleOf = (form: PullRequestForm): string => form.comments.find((comment) => comment.finding === 'RIPPLE-1')!.body;

  it('still shows each choice its verifiers left to the author that deep-review did not settle, labeled as the verifier\'s', () => {
    const state = withVerdict(longFindingHistory().fold(), 'RIPPLE-1', { authorChoice: choice });
    const form = renderedOf(state, paddedAnswer(60_000), onLine);
    assert.deepEqual(form.leftOut.comments, [{ finding: 'RIPPLE-1', piece: 'text' }]);
    const comment = rippleOf(form);
    assert.ok(comment.length <= 60_000, String(comment.length));
    includes(comment, `Command that prints it: \`deep-review report --run run-1 --finding 1\`.\n\n- Choice its verifier left to the author: ${choice} Settled as: not settled by deep-review`);
    excludes(comment, 'd'.repeat(100));
    assert.equal(comment.split('\n').at(-1), `<!-- ${findingMarker('run-1', 'RIPPLE-1')} -->`);
  });

  it('leaves the choices out too when they alone are over the limit, so the comment still fits', () => {
    const long = `Whether ${'c'.repeat(60_000)}`;
    const state = withVerdict(longFindingHistory().fold(), 'RIPPLE-1', { authorChoice: long });
    const form = renderedOf(state, paddedAnswer(1), onLine);
    assert.deepEqual(form.leftOut.comments, [{ finding: 'RIPPLE-1', piece: 'text' }]);
    const comment = rippleOf(form);
    assert.ok(comment.length <= 60_000, String(comment.length));
    excludes(comment, 'Choice its verifier left to the author');
    assert.equal(comment.split('\n').at(-1), `<!-- ${findingMarker('run-1', 'RIPPLE-1')} -->`);
  });
});

// R7 of the review in the writer's words: the notice that a model wrote the sentences stands while an item under "What needs a person" posts the writer's text.
describe('the notice that a model wrote the sentences, beside what needs a person', () => {
  // Both findings minor, the question answered and the departure accepted, so neither waits on a person and the order takes their lines.
  const state = rewritten(run(), (kind, payload) => {
    if (kind === 'ranking.recorded') return { ...payload, findings: (payload.findings as Record<string, unknown>[]).map((finding) => ({ ...finding, severity: 'minor' })) };
    return undefined;
  }).add('answer.recorded', answer('SWEEP-1', 1)).add('answer.recorded', answer('RIPPLE-1', 'accept')).fold();
  const noLine: PullRequestFile[] = [{ path: 'src/a.ts', status: 'modified', previousPath: null, patch: '@@ -1,1 +1,1 @@\n-old 1\n+new 1' }];
  /** The writer's answer with its core, summary and text of what was not examined dropped, and finding 1's title padded with `pad` characters. */
  const answerOf = (pad: number) => {
    const said = writerAnswer();
    const fix = said.findings[0] as WrittenFinding;
    return { ...said, summary: null, notExamined: null, core: null, findings: [{ ...fix, title: `${fix.title} ${'t'.repeat(pad)}` }, said.findings[1]!] };
  };
  const departure = 'The rule says each caller guards its own input';

  it('stays while a departure\'s text of the writer is posted, after the order took the line of each finding', () => {
    const form = renderedOf(state, answerOf(65_000), noLine);
    assert.ok(stepsOf(form).includes('line:RIPPLE-1') && stepsOf(form).includes('line:SWEEP-1'), stepsOf(form).join());
    assert.ok(!stepsOf(form).includes('floor'), stepsOf(form).join());
    includes(form.body, departure);
    includes(form.body, 'A model wrote the sentences');
  });

  it('stays with nothing left out, where the findings in full post the writer\'s text too', () => {
    const form = renderedOf(state, answerOf(0), noLine);
    assert.deepEqual(stepsOf(form), []);
    includes(form.body, departure);
    includes(form.body, 'A model wrote the sentences');
  });
});

// R5 of the review that always posts; principle 8: the floor says what the review did not judge or run, as fixed labels.
describe('the coverage the floor states', () => {
  /** The floor of `state`, whose finding 1's text is padded so that nothing less fits, with every finding in the body. */
  const floorOf = (state: RunState, fixPass: 'to-come' | 'continued' = 'to-come'): string => {
    const said = writerAnswer();
    const fix = said.findings[0] as WrittenFinding;
    const noLine: PullRequestFile[] = [{ path: 'src/a.ts', status: 'modified', previousPath: null, patch: '@@ -1,1 +1,1 @@\n-old 1\n+new 1' }];
    const form = renderedOf(state, { ...said, findings: [{ ...fix, problem: `${fix.problem} ${'q'.repeat(70_000)}` }, said.findings[1]!] }, noLine, { fixPass });
    assert.equal(stepsOf(form).at(-1), 'floor');
    return form.body;
  };
  /** The part of a floor from `from` up to the next heading. */
  const sectionOf = (body: string, from: string): string => {
    const start = body.indexOf(from);
    assert.ok(start !== -1, `${from} in:\n${body}`);
    const end = body.indexOf('\n### ', start + from.length);
    return body.slice(start, end === -1 ? undefined : end);
  };
  /** The state with the triage's account of the change, its conditions as `holds` says. */
  const withConditions = (state: RunState, holds: boolean): RunState => ({ ...state, review: { ...state.review!, change: { kind: 'given', reading: { ...changeReading, publicInterface: { ...changeReading.publicInterface, holds } } as never } } });

  const looks = '### Where a person should look';
  const notice = 'Nothing waits on the items of this section, and no command answers them.';

  it('says that no condition was judged for a run whose triage gave no account, so it does not read as one where none holds', () => {
    const where = sectionOf(floorOf(run().fold()), looks);
    includes(where, `\n\n${notice}\n\n- Reasons to look: not judged for this run.`);
    excludes(where, '**It changes a public interface.**');
  });

  it('says that no condition holds for a run whose triage judged none to, and gives the label of one that holds in its place', () => {
    const none = sectionOf(floorOf(withConditions(run().fold(), false)), looks);
    includes(none, '\n\n- Reasons to look: none.');
    const held = sectionOf(floorOf(withConditions(run().fold(), true)), looks);
    excludes(held, 'Reasons to look:');
    includes(held, '- **It changes a public interface.**');
  });

  it('gives where a person should look, with its fixed notice that nothing waits on its items, after what needs a person and its answer command, whether a condition holds or not (R16 of the status first)', () => {
    const floor = floorOf(withConditions(run().fold(), true));
    includes(floor, `\`--reject\`.\n\n${looks}\n\n${notice}\n\n- **It changes a public interface.**`);
    includes(sectionOf(floorOf(withConditions(run().fold(), false)), looks), notice);
    excludes(sectionOf(floor, '### What needs a person'), notice);
  });

  it('gives the count of the fixes on a PLAUSIBLE verdict after the conditions, or after the label that none was judged (R16 of the status first)', () => {
    // SWEEP-1, whose verdict is PLAUSIBLE, decided as a fix; the summary only the floor leaves out, so the run reaches it.
    const plausible = [decisions[0], { ...decisions[1], decision: 'fix', fix: { approach: 'extract the helper', rejected: [] }, leave: null }];
    const looksOf = (state: RunState): string => {
      const form = renderedOf(state, { ...writerAnswer(), summary: 's'.repeat(70_000) });
      assert.equal(stepsOf(form).at(-1), 'floor');
      return sectionOf(form.body, looks);
    };
    includes(looksOf(withConditions(run(plausible).fold(), true)), `\n\n${notice}\n\n- **It changes a public interface.**\n- Fixes on a PLAUSIBLE verdict: 1.\n`);
    includes(looksOf(run(plausible).fold()), `\n\n${notice}\n\n- Reasons to look: not judged for this run.\n- Fixes on a PLAUSIBLE verdict: 1.\n`);
    excludes(looksOf(run().fold()), 'PLAUSIBLE');
  });

  it('says first in what the review did not examine that no check ran, or that the fix pass runs the checks, before the kinds of gap', () => {
    const readOnly = sectionOf(floorOf(run().fold()), '### What this review did not examine');
    includes(readOnly, '### What this review did not examine\n\n- Checks run in this review: none.\n- A review pass that did not run\n- Findings no verifier examined');
    const continued = sectionOf(floorOf(run().fold(), 'continued'), '### What this review did not examine');
    includes(continued, '### What this review did not examine\n\n- No check ran in this review. The fix pass that followed runs the repository\'s checks');
    excludes(continued, 'Checks run in this review: none.');
  });

  it('counts in its notice a comment posted with its facts alone, under the label the notice under the heading gives it (R6, R7)', () => {
    // Finding 1 on its line, its text padded so its comment keeps its facts alone; finding 2's question, in the body, padded so that only the floor fits.
    const state = run().fold();
    const padded: RunState = { ...state, review: { ...state.review!, decisions: state.review!.decisions!.map((decision) => (decision.id === 'SWEEP-1' && decision.decision === 'ask' ? { ...decision, ask: { ...decision.ask, question: `Should parse accept an empty input? ${'w'.repeat(70_000)}` } } : decision)) } };
    const said = writerAnswer();
    const fix = said.findings[0] as WrittenFinding;
    const form = renderedOf(padded, { ...said, findings: [{ ...fix, problem: `${fix.problem} ${'q'.repeat(70_000)}` }, said.findings[1]!] });
    assert.equal(stepsOf(form).at(-1), 'floor');
    assert.deepEqual(form.leftOut.comments, [{ finding: 'RIPPLE-1', piece: 'text' }]);
    includes(form.body, 'Comments with their facts alone: 1. Command that prints a finding: `deep-review report --run run-1 --finding <n>`.');
    excludes(form.body, 'Comments without their recorded decision');
  });
});
