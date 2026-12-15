import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { PullRequestFile } from '../../src/github/pull-request.ts';
import { formOf, longFindingHistory, paddedAnswer, pullRequestRun as run, renderedOf, statesOf, stepsOf, writerAnswer, type WrittenFinding } from '../helpers/pull-request-review.ts';
import { assessedPullRequest, decisions, originDecisions, originOfValue, respondingPullRequest } from '../helpers/review-history.ts';

const head = '2'.repeat(40);

describe('a permalink in a Markdown link', () => {
  /** The comment of RIPPLE-1 with its writer's one case on `path`, at lines 3 to 4 of the head. */
  const commentOf = (path: string): string => {
    const said = writerAnswer();
    const fix = said.findings[0] as WrittenFinding;
    return formOf(run().fold(), { ...said, findings: [{ ...fix, cases: [{ sentence: 'It is read here', lines: { side: 'head', path, from: 3, to: 4 } }] }, said.findings[1]!] }).comments[0]!.body;
  };
  /** Each link destination of a text as Markdown reads it, up to the first `)`. */
  const destinations = (text: string): string[] => [...text.matchAll(/\]\((https?:[^)\s]*)\)/g)].map((match) => match[1]!);

  it('percent-encodes the parentheses of a path, so an unbalanced one does not close the link', () => {
    for (const [path, encoded] of [['src/a).ts', 'src/a%29.ts'], ['src/utils (old)).ts', 'src/utils%20%28old%29%29.ts'], ['src/(x/y.ts', 'src/%28x/y.ts']] as const) {
      const comment = commentOf(path);
      assert.ok(destinations(comment).includes(`https://github.com/octo/parse/blob/${head}/${encoded}#L3-L4`), `${encoded} in:\n${comment}`);
      assert.ok(comment.includes(`](https://github.com/octo/parse/blob/${head}/${encoded}#L3-L4) It is read here.`), comment);
    }
  });
});

// T5 of the review body that gives the status first: a link to an anchor
// of the body leads somewhere in each state the order leaves the body in.
describe('the links to an anchor of the body', () => {
  /** Each anchor a link of the body names that no `a` element of the body gives. */
  const dangling = (body: string): string[] => [...new Set([...body.matchAll(/\]\(#([^)\s]+)\)/g)].map((match) => match[1]!))].filter((anchor) => !body.includes(`<a id="${anchor}"></a>`));
  /** The files of the pull request with only line 1 of `src/a.ts` changed, so each finding at a later line is in the body. */
  const noLine: PullRequestFile[] = [{ path: 'src/a.ts', status: 'modified', previousPath: null, patch: '@@ -1,1 +1,1 @@\n-old 1\n+new 1' }];
  /** The state with the verdict of candidate `id` changed as `change` says. */
  const withVerdict = (state: RunState, id: string, change: Record<string, unknown>): RunState => {
    const candidate = state.review!.candidates[id]!;
    return { ...state, review: { ...state.review!, candidates: { ...state.review!.candidates, [id]: { ...candidate, verdict: { ...candidate.verdict!, ...change } } } } };
  };

  it('gives each link its anchor in the full body of each fixture: the findings in the body, the lists, the place to look and a run with a grade', () => {
    const left = { ...writerAnswer(), findings: [writerAnswer().findings[0]!], left: [{ id: 'SWEEP-1', title: 'A helper repeats a parse', why: 'It sits outside the change.' }] };
    const bodies = [
      formOf(run().fold()).body,
      renderedOf(run().fold(), writerAnswer(), noLine).body,
      formOf(run(decisions).fold(), left).body,
      renderedOf(respondingPullRequest({ major: 'follow-up' }, [{ ...originDecisions[0]!, origin: originOfValue('existing') }, originDecisions[1]!]).fold(), null).body,
      formOf(assessedPullRequest().fold()).body,
    ];
    for (const body of bodies) assert.deepEqual(dangling(body), [], body);
    const linked = bodies.flatMap((body) => [...body.matchAll(/\]\(#([^)\s]+)\)/g)].map((match) => match[1]!));
    for (const anchor of ['finding-1', 'finding-2', 'where-to-look']) assert.ok(linked.includes(anchor), `a link to #${anchor}`);
  });

  it('gives each link its anchor after each prefix of the order, up to the text of a finding in full', () => {
    const files: PullRequestFile[] = [{ path: 'src/a.ts', status: 'modified', previousPath: null, patch: '@@ -7,1 +7,1 @@\n-old 7\n+new 7' }];
    const forms = statesOf((pad) => renderedOf(longFindingHistory().fold(), paddedAnswer(pad), files), 60_000);
    assert.deepEqual(forms.map((form) => stepsOf(form).at(-1) ?? 'none'), ['none', 'static-explanation', 'record:RIPPLE-1', 'refuted', 'left:SWEEP-1', 'diagrams', 'minor-index', 'text:RIPPLE-1']);
    for (const form of forms) assert.deepEqual(dangling(form.body), [], stepsOf(form).join(', '));
  });

  it('gives each link its anchor after each prefix of the order, up to the line of a minor finding and the finding left as is that waits on a person', () => {
    const state = withVerdict(longFindingHistory().fold(), 'SWEEP-1', { authorChoice: 'c' });
    const forms = statesOf((pad) => renderedOf(withVerdict(state, 'SWEEP-1', { authorChoice: `Whether ${'c'.repeat(pad)}` }), { ...paddedAnswer(1), conditions: [] }, noLine), 60_000);
    assert.ok(forms.some((form) => stepsOf(form).at(-1) === 'line:SWEEP-2'), forms.map((form) => stepsOf(form).join(', ')).join('\n'));
    assert.equal(stepsOf(forms.at(-1)!).at(-1), 'left:SWEEP-1');
    for (const form of forms) assert.deepEqual(dangling(form.body), [], stepsOf(form).join(', '));
  });
});
