import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { explanationRecordedV5 } from '../../src/checkpoint/events.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { versionHasRisk } from '../../src/checkpoint/review-fold.ts';
import { EvidenceStore } from '../../src/evidence/store.ts';
import { StructuralCheckError } from '../../src/review/errors.ts';
import { checkConditions, checkRisk, heldIn } from '../../src/review/explanation-checks.ts';
import { droppedExplanation, frozenWrittenAnswerOf, recordedAnswerOf, riskFactsOf, writerContribution, type ExplanationEvent } from '../../src/review/explanation.ts';
import type { MachineContext } from '../../src/review/public-text.ts';
import { writerOutputSchemaFor, writerOutputSchemaV5, type WriterOutputV5 } from '../../src/review/schemas.ts';
import { hasCore, writerTask } from '../../src/review/writer-task.ts';
import { assessorAnswers, assessorFails, pullRequestDecided, withAssessment, withMergedConfirmed, withWrittenForm, worker, type History } from '../helpers/review-history.ts';
import { commitAll, createRepository, write } from '../helpers/repository.ts';

// The writer's fifth form: what is at stake in the change (R11, TD9 of the risk of a change).

describe('checkRisk (R11)', () => {
  const risk = { text: 'A caller can meet an empty result.', unconfirmed: ['Nobody could see who calls it from outside.'] };

  it('takes a text with one sentence for each fact not confirmed, and an empty list where there is none', () => {
    assert.deepEqual(checkRisk(risk, 1, ['RIPPLE-1']), []);
    assert.deepEqual(checkRisk({ ...risk, unconfirmed: [] }, 0, []), []);
  });

  it('refuses a missing part, a wrong count of sentences, an empty text, a verdict, the id of a finding or a candidate and an escaped line break', () => {
    const refuses = (given: typeof risk | null, message: RegExp, facts = 1): void => {
      const failures = checkRisk(given, facts, ['RIPPLE-1', 'SCAN-1']);
      assert.ok(failures.some((failure) => message.test(failure)), `${message.source}: ${failures.join('; ')}`);
    };
    refuses(null, /^`risk` is null, and the run has a recorded assessment to explain$/);
    refuses(risk, /restates 1 facts in `unconfirmed`, and the assessor did not confirm 2/, 2);
    refuses(risk, /the assessor did not confirm 0/, 0);
    refuses({ ...risk, text: ' ' }, /says nothing of what is at stake/);
    refuses({ ...risk, unconfirmed: [''] }, /sentence 1 of `risk\.unconfirmed` is empty/);
    refuses({ ...risk, text: 'The crash is CONFIRMED.' }, /holds the verdict CONFIRMED/);
    refuses({ ...risk, unconfirmed: ['As SCAN-1 says.'] }, /names SCAN-1, an id of this review/);
    refuses({ ...risk, text: 'one\\ntwo' }, /the two characters \\n/);
  });
});

describe('the judge of the conditions in the checks (R7)', () => {
  it('is the assessor for a run with the step, and the triage otherwise', () => {
    const held = [{ condition: 'wide-effect' as const, what: null, files: [] }];
    assert.deepEqual(checkConditions([], held, 'assessor'), ['the conditions give no entry for wide-effect, which the assessor judged to hold']);
    assert.deepEqual(checkConditions([{ condition: 'wide-effect', explanation: 'e', unexplained: null }], [], 'assessor'), ['the conditions give wide-effect, which the assessor did not judge to hold']);
    assert.deepEqual(checkConditions([], held, 'triage'), ['the conditions give no entry for wide-effect, which the triage judged to hold']);
  });
});

describe('heldIn (R7)', () => {
  const publicInterface = { holds: true, what: 'parse() is exported.', files: ['src/a.ts'] };
  const wideEffect = { holds: true, what: 'Every caller reads it.', files: ['src/b.ts'] };
  const not = { holds: false, what: null, files: [] };

  it('gives each condition that holds with its own judgment, in the order public interface, wide effect, whoever judged', () => {
    assert.deepEqual(heldIn({ judge: 'assessor', wideEffect, publicInterface }), [
      { condition: 'public-interface', what: 'parse() is exported.', files: ['src/a.ts'] },
      { condition: 'wide-effect', what: 'Every caller reads it.', files: ['src/b.ts'] },
    ]);
    assert.deepEqual(heldIn({ judge: 'triage', publicInterface: not, wideEffect }), [{ condition: 'wide-effect', what: 'Every caller reads it.', files: ['src/b.ts'] }]);
  });

  it('gives none where none holds and where nobody judged them', () => {
    assert.deepEqual(heldIn({ judge: 'assessor', publicInterface: not, wideEffect: not }), []);
    assert.deepEqual(heldIn(null), []);
  });
});

describe('the explanation of a run that assesses the risk of its change', () => {
  let directory = '';
  let repo = '';
  let base = '';
  let head = '';
  let evidence: EvidenceStore;
  before(() => {
    directory = realpathSync.native(mkdtempSync(join(tmpdir(), 'deep-review-risk-form-')));
    repo = createRepository(join(directory, 'repo'));
    write(repo, 'src/a.ts', 'one\n');
    base = commitAll(repo, 'base');
    write(repo, 'src/a.ts', Array.from({ length: 12 }, (_, index) => `line ${String(index + 1)}\n`).join(''));
    head = commitAll(repo, 'head');
    evidence = new EvidenceStore(join(directory, 'evidence'));
  });
  after(() => rmSync(directory, { recursive: true, force: true }));

  /** The run at version 15 while its explanation runs: RIPPLE-1 a fix, SWEEP-1 left as is, its assessment as `assess` records it. */
  const explaining = (assess: (history: History) => History = assessorAnswers()): History => withAssessment(withWrittenForm(withMergedConfirmed(pullRequestDecided())), assess).start('explanation');
  /** Its state with the commits of the repository here. */
  const stateOf = (history: History): RunState => {
    const state = history.fold();
    return { ...state, scope: { ...state.scope!, base, head } };
  };
  const context = () => ({ worktree: repo, evidence, log: () => {} });
  const machine = (): MachineContext => ({ worktree: repo, checkpoint: join(repo, '.git', 'deep-review-checkpoint'), gitCommon: join(repo, '.git'), engine: '/opt/deep-review', scratch: [], environment: {}, home: '/home/me', rootEntries: [], platform: 'linux' } as unknown as MachineContext);
  const taskOf = (history: History): string => writerTask(stateOf(history), { worktree: repo, evidence, machine: machine(), commitMessages: { kind: 'read', messages: [{ commit: 'f'.repeat(40), message: 'Accept an empty file' }], withTree: false } });

  const answer = (change: Partial<WriterOutputV5> = {}): WriterOutputV5 => ({
    core: { title: 'Parse an empty input', what: 'The change lets parse() take an empty input.', why: null, whyFrom: [], diagram: null },
    conditions: [{ condition: 'public-interface', explanation: 'parse() is exported.', unexplained: null }],
    summary: 'The review found a crash, which deep-review would fix.',
    areas: [{ title: 'Empty inputs crash parse()', intro: 'An empty input crashes it.', diagram: null, findings: ['RIPPLE-1'] }],
    findings: [{ id: 'RIPPLE-1', explanation: { title: 'An empty input crashes parse()', problem: 'A caller meets a crash.', cases: [], diagram: null, checked: 'Its verifier traced the lines.', kind: null, action: 'deep-review would return early.', unconfirmed: null, fix: { text: 'It returns early.', departure: null }, ask: null }, unexplained: null }],
    left: [{ id: 'SWEEP-1', title: 'A helper sits apart', why: 'It is outside the change.' }],
    refuted: [],
    notExamined: 'One review pass did not run.',
    risk: { text: 'A caller can meet an empty result.', unconfirmed: ['Nobody could see who calls it from outside.'] },
    ...change,
  });
  /** The case of RIPPLE-1 that a major finding needs. */
  const cited = (given: WriterOutputV5): WriterOutputV5 => ({ ...given, findings: given.findings.map((entry) => ({ ...entry, explanation: { ...entry.explanation!, cases: [{ sentence: 'It reaches the read.', lines: { side: 'head' as const, path: 'src/a.ts', from: 4, to: 5 } }] } })) });
  const recorded = (history: History, output: WriterOutputV5): ExplanationEvent => writerContribution(stateOf(history), { workerId: worker(60), output: cited(output) }, context());

  it('asks for the fifth form, whose schema is version 4\'s and the part, and gives the writer the assessment to explain', () => {
    assert.equal(writerOutputSchemaFor(explaining().review()), writerOutputSchemaV5);
    assert.equal(hasCore(5), true);
    const task = taskOf(explaining());
    assert.match(task, /Return `core`, `risk`, `conditions`, `summary`, `areas`, `findings`, `left`, `refuted` and `notExamined` as your role prompt defines them\.$/);
    const section = task.slice(task.indexOf('### The risk of the change'), task.indexOf('### The counts of the run'));
    for (const line of ['- the grade: medium', '- the worst case, the grade if each fact below turned out badly: high']) assert.ok(section.includes(`${line}\n`), line);
    assert.match(section, /^- a reason: .*import of a file calls parse.* \(files: src\/a\.ts, src\/import\.ts\)$/m);
    assert.match(section, /^- fact 1 not confirmed: Whether code outside the repository calls/m);
    assert.match(section, /^Restate in `risk\.unconfirmed` the one fact not confirmed/m);
    assert.match(task, /^The assessor judged this condition to hold\. Give one entry of `conditions`/m, 'the task names the assessor as the judge');
    assert.ok(task.includes('### The commit messages of the change') && task.includes('### The counts of the run'), 'and keeps what version 4 gives');
  });

  it('is a part of version 5 and later, whose facts an answer of an earlier version of the same run does not restate', () => {
    const review = explaining().review();
    assert.deepEqual(versionHasRisk, { 1: false, 2: false, 3: false, 4: false, 5: true, 6: true });
    assert.deepEqual(([1, 2, 3, 4, 5, 6] as const).map((version) => riskFactsOf(review, version)), [null, null, null, null, 1, 1]);
    assert.equal(riskFactsOf(explaining(assessorFails).review(), 5), null, 'a failed assessment has no fact to restate');
  });

  it('tells the writer of a run whose assessment failed to give the part as null, and that nobody judged a condition', () => {
    const task = taskOf(explaining(assessorFails));
    assert.match(task, /^The risk of this change was not assessed, so give `risk` as null\.$/m);
    assert.match(task, /^The assessment did not run, so nobody judged a condition: give `conditions` empty\.$/m);
    assert.match(task, /^- the assessment did not run: the risk of the change was not assessed/m, 'and the gap among what the review did not examine');
  });

  it('records an answer that passes at version 5, frozen with the part, which the fold takes and the form reads', () => {
    const event = recorded(explaining(), answer());
    assert.ok(event.version === 5);
    const payload = explanationRecordedV5.parse(event.payload);
    assert.deepEqual(payload.dropped, []);
    const frozen = frozenWrittenAnswerOf({ answer: payload.answer, version: 5 }, evidence);
    assert.deepEqual(frozen?.risk, answer().risk);
    assert.deepEqual(recordedAnswerOf({ answer: payload.answer, version: 5 }, evidence, explaining().review()), frozen);
    assert.equal(explaining().worker(60, 'writer explanation:explanation').add(event.kind, event.payload, event.version).fold().explanation?.version, 5);
  });

  it('refuses a part that fails while an attempt is left, and drops it alone on the last (TD9)', () => {
    const bad = answer({ risk: { text: 'It is CONFIRMED.', unconfirmed: [] } });
    assert.throws(() => recorded(explaining(), bad), (error: unknown) => error instanceof StructuralCheckError && /checks: risk: `risk` restates 0 facts.*CONFIRMED/.test(error.message));
    const retried = explaining().worker(61, 'writer explanation:explanation', { output: evidence.put(JSON.stringify(cited(bad))) })
      .add('attempt.failed', { phase: 'explanation', key: 'explanation', workerId: worker(61), reason: 'structural check: the answer fails the engine\'s checks', fault: 'unit' }, 9);
    assert.match(taskOf(retried), /^- risk: `risk` restates 0 facts/m, 'the next writer is told what failed');
    const event = recorded(retried, bad);
    assert.ok(event.version === 5);
    assert.deepEqual(event.payload.dropped.map((part) => part.part), ['risk']);
    const frozen = frozenWrittenAnswerOf({ answer: event.payload.answer, version: 5 }, evidence);
    assert.deepEqual([frozen?.risk, frozen?.summary], [null, bad.summary], 'every other part is kept');
  });

  it('asks no second writer for the part of a run whose assessment failed, and drops nothing for it', () => {
    const event = recorded(explaining(assessorFails), answer({ conditions: [], risk: null }));
    assert.ok(event.version === 5);
    assert.deepEqual(event.payload.dropped, []);
    const history = explaining(assessorFails);
    const dropped = droppedExplanation(stateOf(history), context(), 'the budget');
    assert.deepEqual((dropped.payload as { dropped: { part: string }[] }).dropped.map((part) => part.part), ['conclusion', 'areas', 'core', 'conditions', 'finding', 'left', 'refuted', 'not-examined']);
    assert.equal(history.add(dropped.kind, dropped.payload, dropped.version).fold().explanation?.answer, null, 'the fold takes it with no part for the risk');
  });

  it('names the assessor as the judge of a condition the answer gives in a run whose assessment failed (R7)', () => {
    assert.throws(() => recorded(explaining(assessorFails), answer({ risk: null })), (error: unknown) => error instanceof StructuralCheckError && /the conditions give public-interface, which the assessor did not judge to hold/.test(error.message));
  });

  it('drops the part with every other when a run with a recorded assessment degrades with no answer', () => {
    const history = explaining();
    const dropped = droppedExplanation(stateOf(history), context(), 'the budget');
    assert.equal((dropped.payload as { dropped: { part: string }[] }).dropped.at(-1)?.part, 'risk');
    assert.equal(history.add(dropped.kind, dropped.payload, dropped.version).fold().explanation?.answer, null);
  });
});
