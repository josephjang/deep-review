// The contract of resumable runs (R1, R2 of resumable runs): a fix run on
// the fakes is stopped at each point of a fixed set, in each way that
// applies there, and the same command run again must keep the five parts
// of the contract against the same run with no stop, or fail the part a
// mark of a known failure names (test/helpers/resume-marks.ts). The fixed
// set of the fix pass holds the first and the last append of a phase, the
// launch and the end of a worker and of a check, a worker and a check
// while they run, the end of a verifier whose answer cites a run with a
// probe, the assessor while it runs and at its end, the decider while it
// runs and at its end, the record of a revision, the documentation step while
// its worker runs and at its end, the step before the report is written,
// and `commit` before and after it moves the branch. The fixed set of the
// base holds the checks on the base of the change: the worktree of the
// base before and after git makes it and removes it, a check there at its
// end and while it runs, the step before the phase ends, and the repair
// that compares the failures while it runs and at its end (R11 of the
// facts before a merge). The fixed set of a pull request holds the
// writer of a read-only run of `review --pr` while it runs, after it
// answered and before its answer is recorded, and after the record (R18,
// "A stop" of the design of the review on the pull request), the valuer
// that runs beside it at the same three points (R9 of the review value of
// a finding), and `publish` after it records the publication and before
// the post, and after the post and before its record (R13). The fixed set of
// a fix run of a pull request holds the step between the read-only report of
// `review --pr --fix` and the continuation of its run into the fix pass (R4
// of the review of a fix run). The fixed set of a run whose review approves
// holds the two points of its `publish` (R8 of the review that approves). The
// fixed set of a later run of a pull request holds the point after it records
// the earlier judgments of the pull request and before its decider starts, in
// a run that carries a person's origin and in one that carries none while a
// person records one at the stop (R22, R23 of what a review asks). The fixed
// set of a run with a permitted list holds the point after the namer's answer
// is recorded and the point after the related commits are recorded with their
// trees made; a run whose namer fails 2 times is stopped after it records the
// failure, and a fix run of a pull request with a permitted list between its
// two passes. A run that loses its related tree is stopped twice by name
// (R10, R17 of a review that reads related repositories). The fixed set of a
// run of a pull request with an owner list holds the point after the namer's
// answer is recorded and before code asks GitHub, and the point after the
// record of what GitHub answered and before code finds a commit (R9 of the
// related repositories of a listed owner).
// `npm run resume-test` runs every point of the first three.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { approvingScenario, baseScenario, contextScenario, brokenParts, carryingScenario, fixScenario, hasPoint, judgedAtStopScenario, loseRelatedTree, pointOf, postingAccount, pullRequestFixScenario, pullRequestScenario, reference, relatedFailingScenario, relatedOwnersScenario, relatedPullRequestFixScenario, relatedScenario, stopAndResume, waysAt, type Reference, type Scenario } from '../helpers/resume-contract.ts';
import { marksOf, unexpected } from '../helpers/resume-marks.ts';
import { sandboxConcurrency } from '../helpers/review-sandbox.ts';

/** The points the suite stops the engine at in the fix pass, by name (`pointOf`). */
const fixPoints = [
  // The first append of the first phase, and the last of a phase of workers.
  'phase.started survey',
  'phase.finished finders',
  // A worker's launch and its end, before its answer is recorded (W5).
  'worker.launched triage triage:SCAN',
  'worker.finished triage triage:SCAN',
  // A worker while it runs at its last attempt, the first having failed (W1).
  'child finder-RIPPLE finders:RIPPLE#2',
  // The assessor while it runs beside the finders, and its end, before its answer is recorded (R13 of the risk of a change).
  'child assessor finders:assessment#1',
  'worker.finished assessor finders:assessment',
  // A verifier's end, after its cited probe is frozen and before its answer is recorded with it (R11 of runs on the record).
  'worker.finished verifier verification:g1',
  // The decider while it runs, and its end, before its decisions are recorded with the origin of each finding (R13 of the origin of a finding).
  'child decider decision:decision#1',
  'worker.finished decider decision:decision',
  // The end of a check, and the last check before the fixes while it runs, the order of #25.
  'check.ran baseline-checks build',
  'child check test#1',
  // The check after the fixes that rewrites a file, while it runs after its write (W4).
  'child check lint#2',
  // A fixer while it runs, where a person then edits a file of the change (W8), and the record of its end with its answer and revision, one append since R6.
  'child fixer fixes:c1-1#1',
  'worker.finished fixer fixes:c1-1',
  // The documentation step while its worker runs, and the record of its end with its answer and revision (R12 of the documentation step).
  'child documentation documentation:documentation#1',
  'worker.finished documentation documentation:documentation',
  // The last step before the report is written.
  'worktree.checked report start',
  // `commit` before and after it moves the branch (W6).
  'update-ref before',
  'update-ref after',
] as const;

/** The points the suite stops the engine at in the checks on the base, by name (R11 of the facts before a merge). */
const basePoints = [
  // git makes the worktree of the base: a directory with no entry before it, a locked entry after it.
  'worktree add before',
  'worktree add after',
  // build passed on the base, before typecheck ran there, which the next attempt runs again in a new worktree (TD16).
  'check.ran base-checks build',
  // typecheck while it runs on the base, its third start, and at its end there.
  'child check typecheck#3',
  'check.ran base-checks typecheck',
  // git removes the worktree of the base before the phase ends, and the step just before its end.
  'worktree remove before',
  'worktree remove after',
  'before phase.finished base-checks',
  // The repair while it compares the failures with the base, and the record of its answer with the comparison.
  'child fixer repair:repair#1',
  'worker.finished fixer repair:repair',
] as const;

/** The points the suite stops the engine at in the explanation of a read-only run of a pull request and in its `publish`, by name (R13, R18 of the review on the pull request). */
const pullRequestPoints = [
  // The writer while it runs, before it answers.
  'child writer explanation:explanation#1',
  // The writer's end, after it answered and before its finish and its explanation are recorded, in one append, and after that append.
  'before worker.finished writer explanation:explanation',
  'worker.finished writer explanation:explanation',
  // The valuer while it runs beside the writer, its end before its finish and its facts are recorded, in one append, and after that append (R9 of the review value of a finding).
  'child valuer explanation:value#1',
  'before worker.finished valuer explanation:value',
  'worker.finished valuer explanation:value',
  // `publish` after it records the publication and before the post, and after the post and before its record (R13).
  'post before',
  'post after',
] as const;

/** The points the suite stops the engine at in `publish` of a run whose review approves: after the record of the approval decision and before the post, and after the post and before its record (R8 of the review that approves). */
const approvingPoints = ['post before', 'post after'] as const;

/** The point the suite stops the engine at in a fix run of a pull request: after the read-only report and before the continuation is pinned, after which the same command continues the run (R4 of the review of a fix run). */
const pullRequestFixPoints = ['before fix.pinned'] as const;

/** The point the suite stops the engine at in a later run of a pull request: after it records the earlier judgments of the pull request and before its decider starts (R22 of what a review asks). */
const carryPoints = ['origins.carried'] as const;

/** The points the suite stops the engine at in a run with a permitted list: after the namer's answer is recorded, before code talks to a remote, and after the related commits are recorded with the tree made (R17 of a review that reads related repositories). */
const relatedPoints = ['worker.finished namer related:related', 'related.resolved'] as const;

/** The points the suite stops the engine at in a run of a pull request with an owner list: between the records `related.named` and `related.readers`, before code asks GitHub, and between `related.readers` and `related.resolved` (R9 of the related repositories of a listed owner). */
const relatedOwnersPoints = ['worker.finished namer related:related', 'related.readers'] as const;

/** The point the suite stops the engine at in a run whose namer fails 2 times: after it records the failure (R10 of a review that reads related repositories). */
const relatedFailingPoints = ['related.failed'] as const;

/** Stop the run of `scenario` at each of `points` in each way that applies there, against its run with no stop, which it gives. */
function contractOf(scenario: Scenario, points: readonly string[]): () => Reference {
  let expected: Reference | null = null;
  before(async () => {
    expected = await reference(scenario);
  });

  it('stops only at points the run with no stop has', () => {
    for (const name of points) assert.ok(hasPoint(expected!, name), `${name} is a point of the run with no stop`);
  });

  for (const name of points) {
    const point = pointOf(name);
    for (const way of waysAt(point)) {
      const marked = marksOf(name, way, process.platform).map((mark) => `${mark.part}, until ${mark.closedBy}`);
      it(`keeps the contract after a stop at ${name} (${way})${marked.length === 0 ? '' : `, but for the known failure of ${marked.join('; ')}`}`, async () => {
        const stopped = await stopAndResume(point, way, scenario);
        assert.ok(stopped.reached, `the run reached ${name}`);
        assert.deepEqual(unexpected(name, way, process.platform, brokenParts(stopped, expected!)), []);
      });
    }
  }
  return () => expected!;
}

describe('the contract of resumable runs', { timeout: 1_800_000, concurrency: sandboxConcurrency }, () => {
  const expected = contractOf(fixScenario, fixPoints);

  it('records one assessment in the run with no stop, which every stop is held to (R13 of the risk of a change)', () => {
    assert.deepEqual(expected().outcome.assessments, ['low low']);
  });

  it('records the decisions of the run with no stop at version 3, each with the origin the decider gave, which every stop is held to (R13 of the origin of a finding)', () => {
    const { outcome } = expected();
    assert.deepEqual(outcome.state.review!.decisions!.map((decision) => [decision.id, decision.decision, decision.origin?.value]), [['SCAN-1', 'fix', 'introduced'], ['SCAN-2', 'fix', 'introduced'], ['SWEEP-1', 'leave', 'existing']]);
  });

  it('records each verdict of the run with no stop with the run it rests on and its probe frozen, and each validation with a run its record holds and one it does not, so every stop is crossed by cited runs (R11 of runs on the record)', () => {
    const { outcome } = expected();
    const verdicts = Object.values(outcome.state.review!.candidates).flatMap((candidate) => (candidate.verdict === null ? [] : [candidate.verdict]));
    assert.ok(verdicts.length > 0, 'the run has verdicts');
    assert.ok(verdicts.every((verdict) => verdict.basis === 'ran' && verdict.runs.length === 1 && verdict.runs[0]!.probe !== null), JSON.stringify(verdicts));
    const entries = Object.values(outcome.state.review!.fix!.answers).flatMap((answers) => Object.values(answers).flatMap((answer) => answer.findings.flatMap((finding) => finding.validation)));
    assert.ok(entries.length > 0 && entries.every((entry) => entry.runs.length === 2 && entry.runs[0]!.found !== null && entry.runs[1]!.found === null), JSON.stringify(entries));
    assert.equal(outcome.cited.length, verdicts.length + entries.length * 2);
  });
});

describe('the contract of resumable runs, with the checks on the base', { timeout: 1_800_000, concurrency: sandboxConcurrency }, () => {
  const expected = contractOf(baseScenario, basePoints);

  it('runs build and typecheck on the base and the repair\'s comparison in the run with no stop, and leaves no worktree of the base', () => {
    const { outcome } = expected();
    assert.deepEqual(outcome.checks.filter((check) => check.startsWith('base-checks ')), ['base-checks build passed', 'base-checks typecheck failed']);
    assert.deepEqual(outcome.comparisons, ['typecheck same']);
    assert.deepEqual(outcome.baseTrees, []);
  });
});

describe('the contract of resumable runs, in the explanation of a pull request', { timeout: 1_800_000, concurrency: sandboxConcurrency }, () => {
  const expected = contractOf(pullRequestScenario, pullRequestPoints);

  it('records the writer\'s explanation of the two findings decided fix in the run with no stop, from its answer, with nothing dropped', () => {
    const { outcome } = expected();
    assert.equal(outcome.state.review!.explanationStep, true, 'the run explains its review');
    assert.deepEqual(outcome.explanation, ['recorded from the writer', 'unexplained SCAN-1', 'unexplained SCAN-2']);
  });

  it('records the facts of the same two findings once in the run with no stop, from its valuer (R9 of the review value of a finding)', () => {
    assert.deepEqual(expected().outcome.values, ['SCAN-1 high, SCAN-2 high']);
  });

  it('posts the run with no stop as one review, whose URL publish prints last', () => {
    assert.equal(expected().published, 'https://github.com/acme/widgets/pull/42#pullrequestreview-1');
  });
});

describe('the contract of resumable runs, in a fix run of a pull request', { timeout: 1_800_000, concurrency: sandboxConcurrency }, () => {
  const expected = contractOf(pullRequestFixScenario, pullRequestFixPoints);

  it('reviews the pull request with its writer, writes the read-only report and continues the same run into the fix pass in one command in the run with no stop (R1 of the review of a fix run)', () => {
    const { outcome } = expected();
    const review = outcome.state.review!;
    assert.equal(review.explanationStep, true, 'the run explains its review');
    assert.notEqual(review.continuedFrom, null, 'the run was continued');
    assert.equal(outcome.events.filter(([kind]) => kind === 'report.written').length, 2, 'the read-only report, then the fix report');
    assert.equal(outcome.ran.status, 0);
  });
});

describe('the contract of resumable runs, in a pull request whose review approves', { timeout: 1_800_000, concurrency: sandboxConcurrency }, () => {
  const expected = contractOf(approvingScenario, approvingPoints);

  it('posts the run with no stop as one approval, recorded with its state and account, and prints the line of the approval before the URL (R8, R15 of the review that approves)', () => {
    const reference = expected();
    assert.equal(reference.published, 'https://github.com/acme/widgets/pull/42#pullrequestreview-1');
    assert.equal(reference.approvalLine, `The review is an approval. Policy: review.approval = clean, set by a flag. Account: ${postingAccount}.`);
  });
});

describe('the contract of resumable runs, in a later run of a pull request that carries an earlier judgment', { timeout: 1_800_000, concurrency: sandboxConcurrency }, () => {
  const expected = contractOf(carryingScenario, carryPoints);

  it('records the origin a person recorded in the earlier run before its decider starts, and the decision that matches it, in the run with no stop (R22, R23 of what a review asks)', () => {
    const { outcome } = expected();
    assert.deepEqual(outcome.carried, ['SCAN-1 existing']);
    assert.deepEqual(outcome.decisions, ['4 SCAN-1=SCAN-1, SCAN-2, SWEEP-1']);
    assert.match(outcome.report ?? '', /^- Origin: `existing`, recorded by a person on <time> for finding 1 of run <run>\. Note: the base reads the length too\. deep-review matched that finding to this one: the same read of a null text\./m);
  });
});

describe('the contract of resumable runs, in a later run of a pull request whose earlier run a person judges at the stop', { timeout: 1_800_000, concurrency: sandboxConcurrency }, () => {
  const expected = contractOf(judgedAtStopScenario, carryPoints);

  it('records the earlier judgments with no entry and the decisions at version 3 in the run with no stop, which the run resumed after the person judged is held to (R22, R29 of what a review asks)', () => {
    const { outcome } = expected();
    assert.deepEqual([outcome.carried, outcome.decisions], [[''], ['3 SCAN-1, SCAN-2, SWEEP-1']]);
  });
});

describe('the contract of resumable runs, with a permitted list', { timeout: 1_800_000, concurrency: sandboxConcurrency }, () => {
  const expected = contractOf(relatedScenario, relatedPoints);

  it('names the related repository once, reads it at the tag and removes its tree once the report is written in the run with no stop (R17, R18 of a review that reads related repositories)', () => {
    const { outcome, children } = expected();
    assert.deepEqual(outcome.related, ['named accepted', 'resolved 1 read']);
    assert.deepEqual(children.filter((child) => child.startsWith('child namer ')), ['child namer related:related#1']);
    assert.deepEqual(outcome.relatedTrees, []);
    assert.equal(outcome.ran.status, 0);
  });

  it('records the lost tree of a resumed run that finds no tree, no store and no remote, reaches its report, and does not make the tree again when the remote is back (R10, R17 of a review that reads related repositories)', async () => {
    const lost = await loseRelatedTree(relatedScenario);
    assert.deepEqual(lost.related, [['named accepted', 'resolved 1 read', 'lost triage 1'], ['named accepted', 'resolved 1 read', 'lost triage 1']]);
    assert.equal(lost.ran.at(-1)!.status, 0, lost.ran.at(-1)!.stderr);
    assert.notEqual(lost.outcome.state.review!.report, null, 'the run wrote its report');
    assert.equal(lost.storeHasCommit, false, 'no invocation after the loss fetched the commit again');
    assert.deepEqual(lost.outcome.relatedTrees, []);
  });
});

describe('the contract of resumable runs, in a pull request with an owner list', { timeout: 1_800_000, concurrency: sandboxConcurrency }, () => {
  const expected = contractOf(relatedOwnersScenario, relatedOwnersPoints);

  it('asks GitHub one time for each visibility and for the commit in the run with no stop, which every stop is held to (R4, R7, R9 of the related repositories of a listed owner)', () => {
    const { outcome, children } = expected();
    assert.deepEqual(outcome.related, ['named waits', 'readers github.com/shop/billing-db internal, github.com/acme/widgets internal; 1 accepted', 'resolved 1 read']);
    assert.deepEqual(outcome.hostCalls.map((endpoint) => endpoint.replace(/[0-9a-f]{40}$/, '<commit>')), ['repos/shop/billing-db', 'repos/acme/widgets', 'repos/shop/billing-db/git/commits/<commit>']);
    assert.deepEqual(children.filter((child) => child.startsWith('child namer ')), ['child namer related:related#1']);
    assert.deepEqual(outcome.relatedTrees, []);
    assert.equal(outcome.ran.status, 0);
  });
});

describe('the contract of resumable runs, with a permitted list whose namer fails', { timeout: 1_800_000, concurrency: sandboxConcurrency }, () => {
  const expected = contractOf(relatedFailingScenario, relatedFailingPoints);

  it('records the failure of the namer after its second attempt and reaches its report with no related tree in the run with no stop (R10 of a review that reads related repositories)', () => {
    const { outcome, children } = expected();
    assert.deepEqual(outcome.related, ['failed']);
    assert.deepEqual(children.filter((child) => child.startsWith('child namer ')), ['child namer related:related#1', 'child namer related:related#2']);
    assert.notEqual(outcome.state.review!.report, null);
    assert.equal(outcome.ran.status, 0);
  });
});

describe('the contract of resumable runs, in a fix run of a pull request with a permitted list', { timeout: 1_800_000, concurrency: sandboxConcurrency }, () => {
  const expected = contractOf(relatedPullRequestFixScenario, pullRequestFixPoints);

  it('reads the related tree at the same commit in its read-only pass and in its fix pass, with one namer and one record of the commits, in the run with no stop (R17 of a review that reads related repositories)', () => {
    const { outcome, children } = expected();
    assert.notEqual(outcome.state.review!.continuedFrom, null, 'the run was continued');
    assert.deepEqual(outcome.related, ['named accepted', 'resolved 1 read']);
    assert.deepEqual(children.filter((child) => child.startsWith('child namer ')), ['child namer related:related#1']);
    assert.deepEqual(outcome.relatedTrees, []);
    assert.equal(outcome.ran.status, 0);
  });
});

describe('the contract of a pull request continued into fixes with recorded guidelines', { timeout: 1_800_000, concurrency: sandboxConcurrency }, () => {
  const expected = contractOf(contextScenario, ['related.context 1', 'related.context 2', 'child namer related:related#1', 'worker.finished namer related:related']);
  it('retains one answer, its policy and the unavailable repository', () => {
    const { outcome, children } = expected();
    assert.deepEqual(outcome.related.slice(1), ['context 2 unreachable', 'named accepted', 'resolved 1 read']);
    assert.deepEqual(children.filter((child) => child.startsWith('child namer ')), ['child namer related:related#1']);
    assert.ok(outcome.state.review!.fix);
  });
});
