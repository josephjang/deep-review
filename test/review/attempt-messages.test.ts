// The commit messages of unfinished attempts (docs/changes/2027-01-02-messages-of-unfinished-attempts.md).
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { TreeRevised } from '../../src/checkpoint/events.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { EvidenceStore } from '../../src/evidence/store.ts';
import { expectedTreeOf } from '../../src/review/drift.ts';
import { attemptEndOf, attemptRevisionEvents, type AttemptEnd } from '../../src/review/fix-events.ts';
import { contributionOf, type ContributionContext } from '../../src/review/phases.ts';
import { prepareSnapshots, snapshotsDirectoryName, takeSnapshot } from '../../src/review/snapshot.ts';
import { rawMatch } from '../../src/review/tree.ts';
import type { WorkerReceipt } from '../../src/runtime/launcher.ts';
import { fixerAnswer } from '../helpers/fake-runtime.ts';
import { commitAll, git, repositoryWith, write } from '../helpers/repository.ts';
import { baselined, fixPlan, launch, worker } from '../helpers/review-history.ts';

describe('the messages of an attempt that ended without a recorded answer', () => {
  let directory: string;
  let repo: string;
  beforeEach(() => {
    directory = realpathSync.native(mkdtempSync(join(tmpdir(), 'deep-review-attempt-messages-')));
    repo = repositoryWith(join(directory, 'repo'), { 'src/a.ts': 'a\n' });
  });
  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const commits = (...subjects: string[]): void => {
    for (const subject of subjects) commitAll(repo, subject);
  };
  /** The run with c1-1's fixer launched, which edited src/a.ts, took the snapshot of its one finding, and then wrote notes.md. */
  const edited = (): RunState => {
    const scratch = join(directory, 'scratch');
    const into = join(scratch, snapshotsDirectoryName);
    const state = baselined().start('fixes').add('fixes.planned', fixPlan).add('worker.launched', { ...launch(worker(60), 'fixer fixes:c1-1'), scratch }).fold();
    prepareSnapshots(into, repo, expectedTreeOf(state).keys());
    write(repo, 'src/a.ts', 'a, half fixed\n');
    takeSnapshot({ worktree: repo, finding: 0, into });
    write(repo, 'notes.md', 'n\n');
    return { ...state, scope: { ...state.scope!, head: git(repo, 'rev-parse', 'HEAD') } };
  };
  const contextOf = (state: RunState, claimsLost = false): ContributionContext => ({
    state, worktree: repo, evidence: new EvidenceStore(join(directory, 'evidence')), match: rawMatch,
    claims: { live: () => null, caseInsensitive: () => false }, log: () => {}, claimsLost,
    survey: () => { throw new Error('a fixer has no survey'); },
  });
  const messagesOf = (events: readonly { readonly kind: string; readonly payload: unknown }[]): TreeRevised['change']['message'][] =>
    events.filter((event) => event.kind === 'tree.revised').map((event) => (event.payload as TreeRevised).change.message);
  const receipt = (change: Partial<WorkerReceipt>): WorkerReceipt => ({ workerId: worker(60), outcome: 'failed', error: 'why', output: null, cause: null, detail: null, ...change }) as unknown as WorkerReceipt;
  const unit = { phase: 'fixes', key: 'c1-1', role: 'fixer' } as const;
  const subjects = (): string[] => messagesOf(attemptRevisionEvents(contextOf(edited()), 'fixes', 'c1-1', worker(60), 'timeout').revisions).map((message) => message.subject);

  it('name how the attempt ended and hold none of the output of a tool, which the failure records in full (R2, R3)', () => {
    const raw = 'taskkill could not end the process tree: it exited with code 128: 오류: 프로세스(PID 75892)를 종료할 수 없습니다.\n\uFFFD\uFFFD: PID 47308';
    const error = `The worker ran past its timeout of 1800000 ms and was killed, but only its root: ${raw}; descendants may still run`;
    const events = contributionOf(unit, receipt({ outcome: 'timeout', error }), contextOf(edited()));
    assert.equal((events.find((event) => event.kind === 'attempt.failed')!.payload as { reason: string }).reason, `timeout: ${error}`);
    assert.deepEqual(messagesOf(events), [
      {
        subject: 'chore: keep the edits an unfinished attempt made for RIPPLE-1',
        body: 'An attempt of batch c1-1 ended without a recorded answer after snapshotting RIPPLE-1: the worker ran past its timeout.\n\nThe files are recorded as its snapshot of RIPPLE-1 held them.',
      },
      {
        subject: 'chore: keep the partial edits of batch c1-1',
        body: 'An attempt of batch c1-1 ended without a recorded answer: the worker ran past its timeout.\n\nThe files are recorded as it left them after its last snapshot; no finding accounts for them.',
      },
    ]);
  });

  it('name each kind of end in its own fixed words (PD2)', () => {
    const state = edited();
    const words = (answer: WorkerReceipt, claimsLost = false): string => {
      const bodies = messagesOf(contributionOf(unit, answer, contextOf(state, claimsLost))).map((message) => /(?:answer|RIPPLE-1): (.*)\.\n/.exec(message.body)![1]!);
      assert.equal(new Set(bodies).size, 1, bodies.join(' | '));
      return bodies[0]!;
    };
    assert.equal(words(receipt({ outcome: 'budget' })), 'the worker stopped at its budget');
    assert.equal(words(receipt({ cause: 'limit' })), 'a limit of the provider stopped the worker');
    assert.equal(words(receipt({ cause: 'cut' })), 'the worker crashed or was killed', 'a signal does not say who sent it');
    assert.equal(words(receipt({ detail: 'no-shell' })), 'the runtime refused to run the worker\'s commands');
    assert.equal(words(receipt({ detail: 'schema' })), 'the worker\'s answer did not have the required form');
    assert.equal(words(receipt({ detail: 'unrecorded' })), 'the engine could not record the worker\'s result');
    assert.equal(words(receipt({})), 'the worker failed');
    const unfit = receipt({ outcome: 'completed', error: null, output: fixerAnswer([]) });
    assert.equal(words(unfit), 'the engine refused the worker\'s answer');
    assert.equal(words(receipt({ outcome: 'timeout' }), true), 'the directory in which the workers reserve files was removed while the worker ran', 'a lost claims directory comes first');
    const lost = messagesOf(attemptRevisionEvents(contextOf(state), 'fixes', 'c1-1', worker(60), 'lost').revisions);
    assert.match(lost[0]!.body, /: the engine exited while the worker ran\.\n/);
  });

  it('leave the fault that the failure records to follow from the same end', () => {
    const state = edited();
    const fault = (answer: WorkerReceipt, claimsLost = false): string =>
      (contributionOf(unit, answer, contextOf(state, claimsLost)).find((event) => event.kind === 'attempt.failed')!.payload as { fault: string }).fault;
    assert.equal(fault(receipt({ outcome: 'timeout' }), true), 'environment', 'a lost claims directory is no fault of the unit');
    assert.equal(fault(receipt({ cause: 'cut' })), 'cut');
    assert.equal(fault(receipt({ cause: 'limit' })), 'limit');
    const units = [receipt({ outcome: 'timeout' }), receipt({ outcome: 'budget' }), receipt({ detail: 'no-shell' }), receipt({ detail: 'schema' }), receipt({ detail: 'unrecorded' }), receipt({}), receipt({ outcome: 'completed', error: null, output: fixerAnswer([]) })];
    assert.deepEqual(units.map((answer) => fault(answer)), units.map(() => 'unit'));
  });

  it('take a capital letter where most recent subjects have one, with or without a type (R1)', () => {
    commits('feat(api): Add the parser', 'Fix the lexer', 'docs: say how', 'Name the token');
    assert.deepEqual(subjects(), ['chore: Keep the edits an unfinished attempt made for RIPPLE-1', 'chore: Keep the partial edits of batch c1-1']);
  });

  it('keep the lowercase letter where most recent subjects have one, or neither case leads (R1)', () => {
    // The repository's first commit, "initial", is one lowercase subject.
    commits('Fix the lexer', 'feat: 파서를 추가한다', 'fix: 2 parsers');
    assert.deepEqual(subjects(), ['chore: keep the edits an unfinished attempt made for RIPPLE-1', 'chore: keep the partial edits of batch c1-1'], 'a tie, with subjects that start with no case');
  });

  // Each history is two such subjects after the repository's first commit, "initial", so the letter that is read decides.
  for (const [subject, keep] of [
    ['feat(api, ui): Add x', 'Keep'],
    ['i18n: Add x', 'Keep'],
    ['build-deps: Add x', 'Keep'],
    ['drivers/net: Add x', 'Keep'],
    ['feat(api)!: Add x', 'Keep'],
    ['Fix: add x', 'keep'],
    ['ABC-123: fix x', 'Keep'],
  ] as const) {
    it(`read the letter after a type and scope in any common spelling, and that of a ticket's key: ${subject} (PD1, RK2)`, () => {
      commits(subject, subject);
      assert.deepEqual(subjects(), [`chore: ${keep} the edits an unfinished attempt made for RIPPLE-1`, `chore: ${keep} the partial edits of batch c1-1`]);
    });
  }

  it('read no more than the last 50 subjects, so an old style ends (PD1)', () => {
    commits(...Array.from({ length: 60 }, (_, index) => `fix: Old ${String(index)}`), ...Array.from({ length: 26 }, (_, index) => `fix: new ${String(index)}`));
    assert.match(subjects()[0]!, /^chore: keep /);
  });

  it('keep the lowercase letter when git cannot read the history (PD1)', () => {
    const state = edited();
    // A lost attempt keeps only its own files past its last snapshot, so notes.md gives no closing revision here and src/a.ts must.
    write(repo, 'src/a.ts', 'a, changed again\n');
    git(repo, 'update-ref', '-d', 'HEAD');
    const messages = messagesOf(attemptRevisionEvents(contextOf(state), 'fixes', 'c1-1', worker(60), 'lost').revisions);
    assert.deepEqual(messages.map((message) => message.subject), ['chore: keep the edits an unfinished attempt made for RIPPLE-1', 'chore: keep the partial edits of batch c1-1']);
  });
});

describe('attemptEndOf', () => {
  it('reads the outcome first, then the cause, then the detail', () => {
    const end = (outcome: WorkerReceipt['outcome'], cause: WorkerReceipt['cause'] = null, detail: WorkerReceipt['detail'] = null): AttemptEnd => attemptEndOf({ outcome, cause, detail });
    assert.deepEqual([end('timeout'), end('budget'), end('failed', 'cut'), end('failed', 'limit'), end('failed', null, 'schema'), end('failed')], ['timeout', 'budget', 'cut', 'limit', 'schema', 'failed']);
  });
});
