import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { explanationRecordedV6 } from '../../src/checkpoint/events.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { explanationVersionOf, versionHasShort } from '../../src/checkpoint/review-fold.ts';
import { EvidenceStore } from '../../src/evidence/store.ts';
import { StructuralCheckError } from '../../src/review/errors.ts';
import { checkWrittenAnswer, maxShortLook } from '../../src/review/explanation-checks.ts';
import { checkedWrittenAnswers, droppedExplanation, findingsAccepted, findingsToExplain, frozenWrittenAnswerOf, recordedAnswerOf, shortCheckInputOf, writerContribution } from '../../src/review/explanation.ts';
import { englishModals, englishNames, koreanNames, shortLimits } from '../../src/review/language-rules.ts';
import type { MachineContext } from '../../src/review/public-text.ts';
import { writerOutputSchemaFor, writerOutputSchemaV6, type WriterOutputV5, type WriterOutputV6 } from '../../src/review/schemas.ts';
import { requestsWords } from '../../src/review/requests-words.ts';
import { acceptedByTheChange, rankedFindings } from '../../src/review/state.ts';
import { shortFields } from '../../src/review/vocabulary.ts';
import { hasCore, writerTask } from '../../src/review/writer-task.ts';
import { compileOutputSchema } from '../../src/runtime/contract.ts';
import { assessorFails, formPullRequest, originDecisions, originOfValue, withSeverity, worker, History } from '../helpers/review-history.ts';
import { commitAll, createRepository, write } from '../helpers/repository.ts';
import { intended, partOf, requestsOf, requestsRun, threeDecisions, type RequestsRun } from '../helpers/requests-form.ts';

// The writer's sixth form: the short texts of the form `requests` (R13, R14, TD3 to TD6 of the review that gives requests).

type Short = WriterOutputV6['short'];

/** A history up to the start of its explanation. */
function untilExplanation(history: History): History {
  const result = new History();
  for (const event of history.events) {
    result.add(event.kind, event.payload, event.version);
    if (event.kind === 'phase.started' && (event.payload as { readonly phase: string }).phase === 'explanation') return result;
  }
  throw new Error('the history explains no review');
}

/** The run while its explanation runs (`requestsRun`). */
const explaining = (change: RequestsRun = {}): History => untilExplanation(requestsRun(change));

describe('the short texts of the writer', () => {
  let directory = '';
  let repo = '';
  let base = '';
  let head = '';
  let evidence: EvidenceStore;
  before(() => {
    directory = realpathSync.native(mkdtempSync(join(tmpdir(), 'deep-review-short-')));
    repo = createRepository(join(directory, 'repo'));
    write(repo, 'src/a.ts', 'one\n');
    base = commitAll(repo, 'base');
    write(repo, 'src/a.ts', Array.from({ length: 12 }, (_, index) => `line ${String(index + 1)}\n`).join(''));
    head = commitAll(repo, 'head');
    evidence = new EvidenceStore(join(directory, 'evidence'));
  });
  after(() => rmSync(directory, { recursive: true, force: true }));

  /** The state with the commits of the repository here, and a file that the change removed. */
  const stateOf = (history: History): RunState => {
    const state = history.fold();
    const file = state.scope!.files[0]!;
    return { ...state, scope: { ...state.scope!, base, head, files: [file, { ...file, path: 'src/gone.ts', status: 'deleted', after: null }] } };
  };
  const context = () => ({ worktree: repo, evidence, log: () => {} });
  const machine = (): MachineContext => ({ worktree: repo, checkpoint: join(repo, '.git', 'deep-review-checkpoint'), gitCommon: join(repo, '.git'), engine: '/opt/deep-review', scratch: [], environment: {}, home: '/home/me', rootEntries: [], platform: 'linux' } as unknown as MachineContext);
  const taskOf = (history: History, change: { readonly language?: string } = {}): string => writerTask(stateOf(history), { worktree: repo, evidence, machine: machine(), commitMessages: { kind: 'read', messages: [{ commit: 'f'.repeat(40), message: 'Accept an empty file' }], withTree: false }, ...change });

  const answerV5 = (): WriterOutputV5 => ({
    core: { title: 'Parse an empty input', what: 'The change lets parse() take an empty input.', why: null, whyFrom: [], diagram: null },
    conditions: [{ condition: 'public-interface', explanation: 'parse() is exported.', unexplained: null }],
    summary: 'The review found a crash, which deep-review would fix.',
    areas: [{ title: 'Empty inputs crash parse()', intro: 'An empty input crashes it.', diagram: null, findings: ['RIPPLE-1'] }],
    findings: [
      { id: 'RIPPLE-1', explanation: { title: 'An empty input crashes parse()', problem: 'A caller meets a crash.', cases: [{ sentence: 'It reaches the read.', lines: { side: 'head', path: 'src/a.ts', from: 4, to: 5 } }], diagram: null, checked: 'Its verifier traced the lines.', kind: null, action: 'deep-review would return early.', unconfirmed: 'No caller passes an empty file here.', fix: { text: 'It returns early.', departure: 'The rule says to throw, and the fix returns.' }, ask: null }, unexplained: null },
      { id: 'SWEEP-1', explanation: { title: 'An empty input passes', problem: 'A caller cannot see it.', cases: [], diagram: null, checked: 'No verifier examined it.', kind: 'user', action: 'deep-review asks which one is meant.', unconfirmed: null, fix: null, ask: { question: 'Should parse accept an empty input?', options: [1, 2].map((number) => ({ number, means: 'm', cost: 'c', rule: 'r' })), recommendation: 'It is what the callers do.' } }, unexplained: null },
    ],
    left: [{ id: 'SWEEP-2', title: 'An empty input gives null', why: 'The change says so.' }],
    refuted: [],
    notExamined: 'One review pass did not run.',
    risk: { text: 'A caller can meet an empty result.', unconfirmed: ['Nobody could see who calls it from outside.'] },
  });

  const short = (): Short => ({
    change: 'The change makes `parse()` accept an empty input.',
    look: [{ path: 'src/a.ts', name: 'parse', text: 'A caller of `parse()` gets null for an empty file.', condition: 'public-interface' }, { path: 'src/gone.ts', name: null, text: 'The change removes the check of the input.', condition: null }],
    risk: ['deep-review did not find if code outside this repository calls `parse()`.'],
    findings: [
      { id: 'RIPPLE-1', title: 'An empty file stops the import', problem: 'The import reads an empty file, and then it stops with an error.', unconfirmed: 'Does an import job give an empty file to `parse()`?', fix: { request: 'Return null before the function reads the input.', done: 'a test with an empty file passes.', departure: 'The rule says that `parse()` throws. The callers do not catch it. The fix returns null.', choice: 'Select null or an error for an empty input.' }, ask: null },
      { id: 'SWEEP-1', title: 'An empty input gives no message', problem: 'The user does not see that the file was empty.', unconfirmed: null, fix: null, ask: { question: 'Does `parse()` accept an empty input?', options: [{ number: 1, means: 'It accepts the input.', cost: 'The user sees no error.', rule: 'An empty input is correct.' }, { number: 2, means: 'It gives an empty result.', cost: 'The caller tests the result.', rule: 'An empty input gives an empty result.' }], recommendation: 'Each caller passes an empty input now.' } },
    ],
    accepted: [{ id: 'SWEEP-2', text: 'A caller gets null. The commit message states this result.' }],
  });
  const answer = (change: (given: Short) => Short = (given) => given, others: Partial<WriterOutputV5> = {}): WriterOutputV6 => ({ ...answerV5(), ...others, short: change(short()) });

  /** What a writer's answer records in `history`. */
  const recorded = (history: History, output: WriterOutputV6) => {
    const event = writerContribution(stateOf(history), { workerId: worker(60), output }, context());
    assert.ok(event.version === 6, 'recorded at version 6');
    return event;
  };
  /** The run after a first writer whose answer `output` failed the checks, by a fault of `fault`. */
  const retried = (output: WriterOutputV6 | null, history: History = explaining(), fault = 'unit'): History =>
    history.worker(61, 'writer explanation:explanation', output === null ? { outcome: 'failed', output: null, error: 'the worker was stopped' } : { output: evidence.put(JSON.stringify(output)) })
      .add('attempt.failed', { phase: 'explanation', key: 'explanation', workerId: worker(61), reason: 'structural check: the answer fails the engine\'s checks', fault }, 9);
  const inFinding = (id: string, change: Partial<Short['findings'][number]>) => (given: Short): Short => ({ ...given, findings: given.findings.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)) });
  const rippleFix = (change: Partial<NonNullable<Short['findings'][number]['fix']>>) => (given: Short): Short => inFinding('RIPPLE-1', { fix: { ...given.findings[0]!.fix!, ...change } })(given);
  const sweepAsk = (change: Partial<NonNullable<Short['findings'][number]['ask']>>) => (given: Short): Short => inFinding('SWEEP-1', { ask: { ...given.findings[1]!.ask!, ...change } })(given);

  it('are asked for only in a run whose recorded form is requests (TD3)', () => {
    assert.deepEqual((['requests', 'report', null] as const).map((form) => explanationVersionOf(explaining({ form }).review())), [6, 5, 5]);
    assert.equal(writerOutputSchemaFor(explaining().review()), writerOutputSchemaV6);
    assert.equal(hasCore(6), true);
    assert.deepEqual(versionHasShort, { 1: false, 2: false, 3: false, 4: false, 5: false, 6: true });
  });

  it('are one more part of the schema of version 5, with no limit of a length or a count that a runtime would enforce (TD12)', () => {
    assert.deepEqual(Object.keys(writerOutputSchemaV6.shape).filter((key) => key !== 'short').sort(), Object.keys(answerV5()).sort());
    assert.equal(writerOutputSchemaV6.safeParse(answer()).success, true);
    assert.equal(writerOutputSchemaV6.safeParse(answerV5()).success, false, 'the part is required');
    assert.equal(writerOutputSchemaV6.safeParse(answer((given) => ({ ...given, change: 'x'.repeat(100_000) }))).success, true);
    assert.equal(writerOutputSchemaV6.safeParse(answer((given) => ({ ...given, note: 'x' }) as unknown as Short)).success, false);
    assert.equal(writerOutputSchemaV6.safeParse(answer((given) => ({ ...given, look: [{ ...given.look[0]!, condition: 'behavior' as never }] }))).success, false);
    assert.doesNotMatch(JSON.stringify(compileOutputSchema(writerOutputSchemaV6).json), /maxLength|maxItems/);
  });

  describe('in the task', () => {
    const heading = '### The short form of the review';
    const section = (task: string): string => {
      const rest = task.slice(task.indexOf(heading));
      return rest.slice(0, rest.search(/\n### The refuted candidates|\nReturn `/));
    };

    it('are one section after the findings and one phrase in the last line, and no other line differs from the task of version 5 (TD4)', () => {
      const task = taskOf(explaining());
      const older = taskOf(explaining({ form: null }));
      const lastLine = 'Return `core`, `risk`, `conditions`, `summary`, `areas`, `findings`, `left`, `refuted` and `notExamined` as your role prompt defines them';
      assert.ok(task.endsWith(`${lastLine}, and \`short\` as the section "The short form of the review" of this task defines it.`));
      assert.ok(older.endsWith(`${lastLine}.`));
      const without = task.replace(section(task), '').replace(', and `short` as the section "The short form of the review" of this task defines it.', '.');
      assert.equal(without.replaceAll(/\n{3,}/g, '\n\n'), older.replaceAll(/\n{3,}/g, '\n\n'));
      assert.ok(task.indexOf(heading) > task.indexOf('### The findings'), 'after the findings');
    });

    it('are not in the task of a run with report, which has the bytes of the task of a run at version 26 (R2, TD3)', () => {
      const report = taskOf(explaining({ form: 'report' }));
      assert.equal(report, taskOf(explaining({ form: null })));
      assert.ok(!report.includes('`short`'));
    });

    it('say who reads them, and which 4 statements of the role prompt do not apply to them', () => {
      const text = section(taskOf(explaining()));
      for (const sentence of [
        'The review on the pull request of this run shows only the texts of the part `short`. Its reader is an engineer who did not run the review and does not know deep-review.',
        'Your role prompt makes four statements that are correct for the nine other parts and that do not apply to `short`:',
        '- It says that being understood comes before being short. In `short`, the limits come first: select what to say, so that a reader understands it within the limit.',
        '- It says that the size of a text is a guide and that no check holds a text to a length. In `short`, each size is a limit, and the engine counts it.',
        '- It says that the engine does not judge how a text is written. In `short`, the engine counts the rules of the language below.',
        '- It says that the review on the pull request posts the nine parts in their order. The review of this run posts the texts of `short`, and it shows a text of a different part only when `short` does not have the text.',
        'The engine counts these rules in each text of `short`, and the record of the run keeps each failure.',
      ]) assert.ok(text.includes(sentence), sentence);
    });

    it('name the ids that get an entry, the ones a field is due for, and the condition that needs an item', () => {
      const text = section(taskOf(explaining()));
      assert.match(text, /^- `findings`: one entry for each of these 2 findings, by its `id`, and for no other: RIPPLE-1, SWEEP-1\./m);
      assert.match(text, /^- `accepted`: one entry for each of these 1 finding, by its `id`, and for no other: SWEEP-2\./m);
      assert.match(text, /This condition is true for this change: `public-interface`\. Give one item for each of them/);
      assert.match(text, /^- `risk`: one sentence for the one fact not confirmed of the risk/m);
      assert.match(text, /^- `unconfirmed`: .*Give it for RIPPLE-1, and give null for each other finding\.$/m);
      assert.match(text, /^- `fix`, for a finding decided `fix` \(RIPPLE-1\), with `ask` null/m);
      assert.match(text, /^ {2}- `departure`: .*Give it for RIPPLE-1,/m);
      assert.match(text, /^ {2}- `choice`: .*Give it for RIPPLE-1,/m);
      assert.match(text, /^- `ask`, for a finding decided `ask` \(SWEEP-1\), with `fix` null/m);
    });

    it('say that a list is empty where the run has nothing for it', () => {
      const plain = section(taskOf(explaining({ assess: assessorFails, verdict: {} })));
      assert.match(plain, /No condition is true for this change, so give each `condition` null\. Take the other items from the code of the change\./);
      assert.match(plain, /^- `risk`: this run has no fact not confirmed of the risk, so give it empty\.$/m);
      assert.match(plain, /^- `unconfirmed`: .*No finding needs it, so give null\.$/m);
      assert.match(plain, /^ {2}- `choice`: .*No fix has such a choice, so give null\.$/m);
    });

    it('give each limit and each list that the engine counts with', () => {
      const text = section(taskOf(explaining()));
      for (const field of shortFields) assert.ok(text.includes(`${String(shortLimits[field].characters)} characters at most`), field);
      assert.match(text, /^- `change`: .*2 sentences and 400 characters at most\./m);
      assert.match(text, /^- `title`: .*1 sentence and 120 characters at most\.$/m);
      assert.match(text, /`request`: .*300 characters at most, with 20 words at most in a sentence\./);
      assert.match(text, /`done`: .*1 sentence and 200 characters at most, with 16 words at most in a sentence\./);
      assert.ok(text.includes(`${String(maxShortLook)} items at most`));
      for (const word of [...englishModals, ...englishNames]) assert.ok(text.includes(`"${word}"`), word);
      assert.match(text, /^- A sentence has 25 words at most\./m);
    });

    it('give the rules of the language of the review: Korean its own, and another one only those that do not depend on English', () => {
      const korean = section(taskOf(explaining({ language: 'ko-KR' })));
      assert.match(korean, /^- A sentence has 20 word units \(어절\) at most and says one thing\.$/m);
      for (const name of koreanNames) assert.ok(korean.includes(`"${name}"`), name);
      assert.ok(korean.includes('"이 스레드를 닫는 조건:"') && korean.includes('"적힌 규칙과 다른 수정"'));
      assert.ok(!korean.includes('"may"') && !korean.includes('words at most in a sentence'), 'no rule of English');
      const french = section(taskOf(explaining(), { language: 'fr' }));
      assert.match(french, /^- No text has a semicolon\.$/m);
      assert.ok(!french.includes('"may"') && !french.includes('어절') && !french.includes('words at most'));
    });

    it('quote the fixed words that the review shows, in the language of the review', () => {
      const korean = section(taskOf(explaining({ language: 'ko-KR' })));
      assert.match(korean, /^- `risk`: .* The review shows it after the words "미확인:"\.$/m);
      assert.ok(!korean.includes('Not confirmed:'), 'no label of the English form');
      const english = section(taskOf(explaining()));
      assert.match(english, /^- `risk`: .* The review shows it after the words "Not confirmed:"\.$/m);
      assert.match(english, /^- A verdict: "reproduced", "confirmed in the code", "confirmed", "not confirmed" or "not examined"\.$/m);
      for (const [text, language] of [[english, 'en'], [korean, 'ko']] as const) {
        const { unconfirmedRisk, complete, checked } = requestsWords(language);
        assert.ok(text.includes(`The review shows it after the words "${unconfirmedRisk}".`), unconfirmedRisk);
        assert.match(text, new RegExp(`^ {2}- \`done\`: .* The review shows it after the words "${complete.thread}"`, 'm'));
        const verdicts = /^- A verdict: (.*)\.$/m.exec(text)![1]!;
        assert.deepEqual([...verdicts.matchAll(/"([^"]*)"/g)].map(([, word]) => word).sort(), Object.values(checked).sort());
      }
    });

    it('name a dropped piece by its field, with what failed', () => {
      const task = taskOf(retried(answer((given) => rippleFix({ choice: null })({ ...given, change: ' ', look: [] }))));
      assert.match(task, /^- short\.change: `short\.change` is empty$/m);
      assert.match(task, /^- short\.look: `short\.look` has no item for public-interface/m);
      assert.match(task, /^- short\.findings RIPPLE-1: RIPPLE-1 has a choice that no decision settled/m);
    });
  });

  it('are recorded at version 6 when each piece passes, and the frozen answer gives them back', () => {
    const event = recorded(explaining(), answer());
    const payload = explanationRecordedV6.parse(event.payload);
    assert.deepEqual([payload.dropped, payload.unexplained, payload.language], [[], [], []]);
    const frozen = frozenWrittenAnswerOf({ answer: payload.answer, version: 6 }, evidence);
    assert.deepEqual(frozen?.short, short());
    assert.deepEqual(frozen?.risk, answerV5().risk, 'with each text of the form report (PD14)');
    assert.deepEqual(recordedAnswerOf({ answer: payload.answer, version: 6 }, evidence, explaining().review()), frozen);
    const explained = explaining().worker(60, 'writer explanation:explanation').add(event.kind, event.payload, 6).fold().explanation;
    assert.deepEqual([explained?.version, explained?.language], [6, []]);
  });

  /** One failure of a fact: what it changes in the answer, the piece it fails, and the words of the failure. */
  const facts: readonly (readonly [name: string, change: (given: Short) => Short, part: string, words: RegExp])[] = [
    ['an empty text', (given) => ({ ...given, change: '' }), 'short-change', /`short\.change` is empty/],
    ['an escaped line break', (given) => ({ ...given, change: 'one\\ntwo' }), 'short-change', /the two characters \\n/],
    ['a verdict in the change', (given) => ({ ...given, change: 'The crash is CONFIRMED.' }), 'short-change', /holds the verdict CONFIRMED/],
    ['an id of a candidate in the change', (given) => ({ ...given, change: 'It is SCAN-1.' }), 'short-change', /names SCAN-1, an id of this review/],
    ['more than 3 places', (given) => ({ ...given, look: [given.look[0]!, ...Array.from({ length: 3 }, () => given.look[1]!)] }), 'short-look', /has 4 items, and it has 3 at most/],
    ['a path that is in neither commit', (given) => ({ ...given, look: [given.look[0]!, { ...given.look[1]!, path: 'src/none.ts' }] }), 'short-look', /item 2 of `short\.look` names src\/none\.ts, which is no file at the head and no file that the change removes/],
    ['a path outside the repository', (given) => ({ ...given, look: [given.look[0]!, { ...given.look[1]!, path: '../a.ts' }] }), 'short-look', /not a path from the root of the repository/],
    ['an empty name', (given) => ({ ...given, look: [{ ...given.look[0]!, name: ' ' }] }), 'short-look', /the name of item 1 of `short\.look` is empty/],
    ['a condition that is not true', (given) => ({ ...given, look: [given.look[0]!, { ...given.look[1]!, condition: 'wide-effect' }] }), 'short-look', /gives wide-effect, which the assessor did not judge to hold/],
    ['a true condition with no item', (given) => ({ ...given, look: [given.look[1]!] }), 'short-look', /has no item for public-interface/],
    ['one condition in 2 items', (given) => ({ ...given, look: [given.look[0]!, { ...given.look[1]!, condition: 'public-interface' }] }), 'short-look', /gives public-interface in 2 items/],
    ['an empty text of a place', (given) => ({ ...given, look: [{ ...given.look[0]!, text: '' }] }), 'short-look', /the text of item 1 of `short\.look` is empty/],
    ['a wrong number of facts of the risk', (given) => ({ ...given, risk: [] }), 'short-risk', /has 0 sentences, and the assessor did not confirm 1 fact/],
    ['a verdict in a fact of the risk', (given) => ({ ...given, risk: ['It is PLAUSIBLE.'] }), 'short-risk', /holds the verdict PLAUSIBLE/],
    ['a finding with no entry', (given) => ({ ...given, findings: given.findings.slice(1) }), 'short-finding RIPPLE-1', /has no entry for RIPPLE-1/],
    ['a finding with 2 entries', (given) => ({ ...given, findings: [given.findings[0]!, ...given.findings] }), 'short-finding RIPPLE-1', /has 2 entries for RIPPLE-1/],
    ['a fix with no fix', inFinding('RIPPLE-1', { fix: null }), 'short-finding RIPPLE-1', /is decided fix and its entry of `short\.findings` gives no `fix`/],
    ['a fix with a question', (given) => inFinding('RIPPLE-1', { ask: given.findings[1]!.ask })(given), 'short-finding RIPPLE-1', /gives `ask`, which only a finding decided ask has/],
    ['a question with no question', inFinding('SWEEP-1', { ask: null }), 'short-finding SWEEP-1', /is decided ask and its entry of `short\.findings` gives no `ask`/],
    ['a question with a fix', (given) => inFinding('SWEEP-1', { fix: { ...given.findings[0]!.fix!, departure: null, choice: null } })(given), 'short-finding SWEEP-1', /gives `fix`, which only a finding decided fix has/],
    ['no fact not confirmed where one is due', inFinding('RIPPLE-1', { unconfirmed: null }), 'short-finding RIPPLE-1', /does not say why its PLAUSIBLE verdict is not confirmed/],
    ['a fact not confirmed where none is due', inFinding('SWEEP-1', { unconfirmed: 'Is it?' }), 'short-finding SWEEP-1', /gives `unconfirmed`, which only a finding whose PLAUSIBLE verdict records why has/],
    ['no departure of a fix against a rule', rippleFix({ departure: null }), 'short-finding RIPPLE-1', /departs from a written rule, and its entry/],
    ['no choice where one is open', rippleFix({ choice: null }), 'short-finding RIPPLE-1', /has a choice that no decision settled/],
    ['an empty condition', rippleFix({ done: ' ' }), 'short-finding RIPPLE-1', /the condition `done` of RIPPLE-1 is empty/],
    ['a verdict in the fact not confirmed', inFinding('RIPPLE-1', { unconfirmed: 'Is it CONFIRMED?' }), 'short-finding RIPPLE-1', /holds the verdict CONFIRMED/],
    ['an option that is missing', (given) => sweepAsk({ options: given.findings[1]!.ask!.options.slice(0, 1) })(given), 'short-finding SWEEP-1', /gives no option 2; the decision records options 1 to 2/],
    ['an option that the record does not have', (given) => sweepAsk({ options: [...given.findings[1]!.ask!.options, { ...given.findings[1]!.ask!.options[0]!, number: 3 }] })(given), 'short-finding SWEEP-1', /gives option 3, which the decision does not record/],
    ['one option 2 times', (given) => sweepAsk({ options: [...given.findings[1]!.ask!.options, given.findings[1]!.ask!.options[0]!] })(given), 'short-finding SWEEP-1', /gives option 1 2 times/],
    ['an empty text of an option', (given) => sweepAsk({ options: given.findings[1]!.ask!.options.map((option) => ({ ...option, cost: '' })) })(given), 'short-finding SWEEP-1', /the cost of the short option 1 of SWEEP-1 is empty/],
    ['an accepted finding with no entry', (given) => ({ ...given, accepted: [] }), 'short-accepted SWEEP-2', /has no entry for SWEEP-2/],
    ['an accepted finding with 2 entries', (given) => ({ ...given, accepted: [...given.accepted, ...given.accepted] }), 'short-accepted SWEEP-2', /has 2 entries for SWEEP-2/],
    ['an entry for a finding that the change does not accept', (given) => ({ ...given, accepted: [...given.accepted, { id: 'RIPPLE-1', text: 'x' }] }), 'short-accepted SWEEP-2', /names "RIPPLE-1", which is no finding that the stated intent of the change settled/],
    ['an empty text of an accepted finding', (given) => ({ ...given, accepted: [{ id: 'SWEEP-2', text: '' }] }), 'short-accepted SWEEP-2', /what the change accepts for SWEEP-2 is empty/],
  ];
  for (const [name, change, part, words] of facts) {
    it(`refuse ${name} on the first attempt, and drop only its piece on the last (Table 3)`, () => {
      const bad = answer(change);
      assert.throws(() => recorded(explaining(), bad), (error: unknown) => error instanceof StructuralCheckError && error.message.includes(`${part}: `) && words.test(error.message));
      const { payload } = recorded(retried(bad), bad);
      const dropped = payload.dropped.map((entry) => ('finding' in entry ? `${entry.part} ${entry.finding}` : entry.part));
      assert.deepEqual(dropped, [part], 'no part of the form report and no other piece is dropped');
      assert.match(payload.dropped[0]!.failures.join('; '), words);
      const frozen = frozenWrittenAnswerOf({ answer: payload.answer, version: 6 }, evidence);
      const kept = short();
      const [piece, id] = part.split(' ');
      assert.deepEqual(frozen?.short, {
        change: piece === 'short-change' ? null : kept.change,
        look: piece === 'short-look' ? null : kept.look,
        risk: piece === 'short-risk' ? null : kept.risk,
        findings: kept.findings.filter((entry) => piece !== 'short-finding' || entry.id !== id),
        accepted: piece === 'short-accepted' ? [] : kept.accepted,
      });
      assert.deepEqual(recorded(retried(bad), answer()).payload.dropped, [], 'and a second writer that passes it drops nothing');
    });
  }

  it('take a verdict word inside a code span', () => {
    assert.deepEqual(recorded(explaining(), answer((given) => ({ ...given, change: 'The change writes `CONFIRMED` in the record.' }))).payload.dropped, []);
  });

  it('refuse a departure and a choice that the decision does not have', () => {
    const { short: checked } = checkWrittenAnswer(answer(), {
      ...{ ids: ['RIPPLE-1', 'SWEEP-1'], lineCount: () => 12, left: ['SWEEP-2'], unconfirmed: 1 },
      report: { major: ['RIPPLE-1'], asks: ['SWEEP-1'], refuted: [] },
      core: { commits: null, files: ['src/a.ts'], candidates: [], held: [{ condition: 'public-interface', what: null, files: [] }], judge: 'assessor' },
      decided: new Map([['RIPPLE-1', { decision: 'fix', departs: false, options: 0, unconfirmed: 'plausible' }], ['SWEEP-1', { decision: 'ask', departs: false, options: 2, unconfirmed: null }]]),
      short: { accepted: ['SWEEP-2'], openChoices: new Set(), unconfirmed: 1, removed: new Set() },
    });
    const failures = checked!.findings.get('RIPPLE-1')!.failures.join('; ');
    assert.match(failures, /RIPPLE-1 departs from no written rule, and its entry of `short\.findings` gives a `departure`/);
    assert.match(failures, /RIPPLE-1 has no choice that the decision left open, and its entry of `short\.findings` gives a `choice`/);
  });

  it('ask a finding that is confirmed in part which part of it is not confirmed (R7 of the unconfirmed part of a merged finding)', () => {
    const failuresOf = (unconfirmed: string | null, id = 'RIPPLE-1'): readonly string[] => checkWrittenAnswer(answer(inFinding(id, { unconfirmed })), {
      ...{ ids: ['RIPPLE-1', 'SWEEP-1'], lineCount: () => 12, left: ['SWEEP-2'], unconfirmed: 1 },
      report: { major: ['RIPPLE-1'], asks: ['SWEEP-1'], refuted: [] },
      core: { commits: null, files: ['src/a.ts'], candidates: [], held: [{ condition: 'public-interface', what: null, files: [] }], judge: 'assessor' },
      decided: new Map([['RIPPLE-1', { decision: 'fix', departs: true, options: 0, unconfirmed: 'in-part' }], ['SWEEP-1', { decision: 'ask', departs: false, options: 2, unconfirmed: null }]]),
      short: { accepted: ['SWEEP-2'], openChoices: new Set(['RIPPLE-1']), unconfirmed: 1, removed: new Set() },
    }).short!.findings.get(id)!.failures;
    assert.deepEqual(failuresOf(null), ['the entry of RIPPLE-1 in `short.findings` does not say in `unconfirmed` which part of it is not confirmed']);
    assert.deepEqual(failuresOf('Does an import job give an empty file to `parse()`?'), []);
    assert.deepEqual(failuresOf('Is it?', 'SWEEP-1'), ['the entry of SWEEP-1 in `short.findings` gives `unconfirmed`, which only a finding whose PLAUSIBLE verdict records why, or a finding that is CONFIRMED in part, has']);
  });

  it('need no entry for a finding, and no item for a condition, that the same answer cannot explain from the code', () => {
    const unexplained = answer((given) => ({ ...given, look: [], findings: given.findings.slice(1) }), {
      conditions: [{ condition: 'public-interface', explanation: null, unexplained: 'The code exports nothing.' }],
      findings: answerV5().findings.map((entry) => (entry.id === 'RIPPLE-1' ? { ...entry, explanation: null, unexplained: 'Its evidence names no line.' } : entry)),
    });
    const { payload } = recorded(explaining(), unexplained);
    assert.deepEqual([payload.dropped, payload.unexplained], [[], ['RIPPLE-1']]);
    const kept = frozenWrittenAnswerOf({ answer: payload.answer, version: 6 }, evidence)!.short!;
    assert.deepEqual(kept.findings.map((entry) => entry.id), ['SWEEP-1']);
    assert.deepEqual(kept.look, []);
  });

  it('leave no true condition out of the review when the places to look come from an answer whose text of the condition failed (R8)', () => {
    // The first answer cannot explain the condition, so its places need no item for it, and a verdict word fails its text.
    const elsewhere = answer((given) => ({ ...given, look: given.look.slice(1) }), { conditions: [{ condition: 'public-interface', explanation: null, unexplained: 'It is CONFIRMED that the code exports nothing.' }] });
    for (const [last, dropped] of [[answer(), []], [elsewhere, ['conditions']]] as const) {
      const { payload } = recorded(retried(elsewhere), last);
      assert.deepEqual(payload.dropped.map((entry) => entry.part), dropped);
      const merged = frozenWrittenAnswerOf({ answer: payload.answer, version: 6 }, evidence)!;
      assert.deepEqual(merged.short!.look!.map((entry) => entry.condition), [null]);
      const part = partOf(requestsOf(requestsRun().fold(), merged).body, 'Where an engineer must look');
      assert.ok(part.split('\n').includes('- The change alters a public interface.'), part);
    }
  });

  it('keep a finding that is unexplained in the answer that the merge takes with no short texts, and drop none for it', () => {
    const first = answer(undefined, { findings: answerV5().findings.map((entry) => (entry.id === 'RIPPLE-1' ? { ...entry, explanation: { ...entry.explanation!, title: '' } } : entry)) });
    const second = answer((given) => ({ ...given, findings: given.findings.slice(1) }), { findings: answerV5().findings.map((entry) => (entry.id === 'RIPPLE-1' ? { ...entry, explanation: null, unexplained: 'Its evidence names no line.' } : entry)) });
    const { payload } = recorded(retried(first), second);
    assert.deepEqual([payload.dropped, payload.unexplained], [[], ['RIPPLE-1']]);
    assert.deepEqual(frozenWrittenAnswerOf({ answer: payload.answer, version: 6 }, evidence)!.short!.findings.map((entry) => entry.id), ['SWEEP-1']);
  });

  it('keep each piece from the first answer that passed it, and never cost a part of the form report (TD5)', () => {
    const first = answer((given) => ({ ...given, change: 'The first text.', look: [] }));
    const second = answer((given) => ({ ...given, change: 'The second text.', risk: [] }), { summary: 'The second summary.' });
    const { payload } = recorded(retried(first), second);
    assert.deepEqual(payload.dropped, []);
    const frozen = frozenWrittenAnswerOf({ answer: payload.answer, version: 6 }, evidence)!;
    assert.deepEqual([frozen.short!.change, frozen.short!.look, frozen.short!.risk], ['The first text.', short().look, short().risk]);
    assert.equal(frozen.summary, answerV5().summary, 'the summary of the first answer, which passed');
    const badSummary = answer(undefined, { summary: '' });
    const lone = recorded(retried(badSummary), badSummary).payload;
    assert.deepEqual(lone.dropped.map((entry) => entry.part), ['conclusion']);
    assert.deepEqual(frozenWrittenAnswerOf({ answer: lone.answer, version: 6 }, evidence)!.short, short(), 'and a failure there costs no short text');
  });

  it('do not keep an entry for a finding that the review does not ask about, and log it', () => {
    const lines: string[] = [];
    const stray = answer((given) => ({ ...given, findings: [...given.findings, { ...given.findings[0]!, id: 'SCAN-1' }] }));
    const event = writerContribution(stateOf(explaining()), { workerId: worker(60), output: stray }, { ...context(), log: (line) => lines.push(line) });
    assert.deepEqual((event.payload as { dropped: unknown[] }).dropped, []);
    assert.deepEqual(frozenWrittenAnswerOf({ answer: event.payload.answer, version: 6 }, evidence)!.short, short());
    assert.deepEqual(lines, ['the answer explains SCAN-1, which is no finding of the run that asks a person to act; not kept']);
  });

  describe('with a failure of the language', () => {
    const long = (words: number): string => `${Array.from({ length: words }, () => 'word').join(' ')}.`;
    /** An answer with one failure of the language in each piece. */
    const unclear = (): WriterOutputV6 => answer((given) => rippleFix({ request: long(21), done: 'the test should pass; it does.' })({
      ...given,
      change: `${long(26)} One. Two.`,
      look: given.look.map((item) => ({ ...item, text: 'The verifier read it.' })),
      risk: ['It isn\'t clear.'],
      accepted: [{ id: 'SWEEP-2', text: 'x'.repeat(301) }],
    }));
    const failures = [
      { part: 'short-change', field: 'change', rule: 'sentences' },
      { part: 'short-change', field: 'change', rule: 'sentence-length' },
      { part: 'short-look', field: 'text', rule: 'name' },
      { part: 'short-look', field: 'text', rule: 'name' },
      { part: 'short-risk', field: 'risk', rule: 'contraction' },
      { part: 'short-finding', finding: 'RIPPLE-1', field: 'request', rule: 'sentence-length' },
      { part: 'short-finding', finding: 'RIPPLE-1', field: 'done', rule: 'word' },
      { part: 'short-finding', finding: 'RIPPLE-1', field: 'done', rule: 'semicolon' },
      { part: 'short-accepted', finding: 'SWEEP-2', field: 'text', rule: 'length' },
    ];

    it('stay in the review: the first answer is taken, no piece is dropped, and the record names each rule by its piece and its field (PD16, TD6)', () => {
      const { payload } = recorded(explaining(), unclear());
      assert.deepEqual(payload.dropped, [], 'no second writer');
      assert.deepEqual(payload.language, failures);
      assert.deepEqual(frozenWrittenAnswerOf({ answer: payload.answer, version: 6 }, evidence)!.short, unclear().short, 'each text is kept as the writer wrote it');
      const state = explaining().worker(60, 'writer explanation:explanation').add('explanation.recorded', payload, 6).fold();
      assert.deepEqual(state.explanation?.language, failures);
      assert.equal(state.review?.explanationDegraded, false, 'a failure of the language degrades nothing');
    });

    it('are recorded in the same way after an interruption, and when no writer completed the unit', () => {
      const interrupted = retried(null, explaining(), 'cut');
      assert.deepEqual(recorded(interrupted, unclear()).payload.language, failures);
      const event = droppedExplanation(stateOf(retried(unclear())), context(), 'the run budget stopped it');
      assert.equal(event.version, 6);
      const payload = explanationRecordedV6.parse(event.payload);
      assert.deepEqual([payload.workerId, payload.dropped, payload.language], [null, [], failures]);
    });

    it('are counted only in the pieces that the merge kept, by the language of the review', () => {
      const bad = unclear();
      const { payload } = recorded(retried({ ...bad, short: { ...bad.short, change: `${bad.short.change} CONFIRMED` } }), { ...bad, short: { ...bad.short, change: 'It is CONFIRMED; it should be.' } });
      assert.deepEqual(payload.dropped.map((entry) => entry.part), ['short-change']);
      assert.deepEqual(payload.language, failures.filter((entry) => entry.part !== 'short-change'));
      const korean = recorded(explaining({ language: 'ko' }), answer((given) => ({ ...given, change: '변경이 병합을 막습니다; it should.' }))).payload;
      assert.deepEqual(korean.language, [{ part: 'short-change', field: 'change', rule: 'semicolon' }, { part: 'short-change', field: 'change', rule: 'name' }]);
    });
  });

  it('drop with every other part when a run degrades with no answer, and the fold takes the record', () => {
    const event = droppedExplanation(stateOf(explaining()), context(), 'the budget');
    const payload = explanationRecordedV6.parse(event.payload);
    assert.deepEqual(payload.dropped.slice(-6).map((entry) => ('finding' in entry ? `${entry.part} ${entry.finding}` : entry.part)), ['short-change', 'short-look', 'short-risk', 'short-finding RIPPLE-1', 'short-finding SWEEP-1', 'short-accepted SWEEP-2']);
    assert.deepEqual([payload.answer, payload.language], [null, []]);
    assert.equal(explaining().add(event.kind, event.payload, event.version).fold().explanation?.answer, null);
  });

  it('hold the facts of the risk to none in a run whose assessment failed', () => {
    const failed = explaining({ assess: assessorFails });
    const given = answer((texts) => ({ ...texts, look: [texts.look[1]!], risk: [] }), { conditions: [], risk: null });
    assert.deepEqual(recorded(failed, given).payload.dropped, []);
    assert.throws(() => recorded(explaining({ assess: assessorFails }), answer((texts) => ({ ...texts, look: [texts.look[1]!] }), { conditions: [], risk: null })), /the assessor did not confirm 0 facts/);
  });

  it('cannot be checked without the facts of the run', () => {
    assert.throws(() => checkWrittenAnswer(answer(), { ids: [], lineCount: () => 1, report: { major: [], asks: [], refuted: [] }, core: { commits: null, files: [], candidates: [], held: [], judge: 'assessor' }, decided: new Map(), left: [], unconfirmed: null }), /is checked against the findings the change accepts/);
    const state = stateOf(explaining());
    const [older] = checkedWrittenAnswers(state, state.review!, context(), findingsToExplain(state.review!), [answerV5()], 5);
    assert.equal(older?.short, null, 'an answer of version 5 has none');
  });

  // R9, TD9 of the review that gives requests.
  describe('of the findings that the change accepts', () => {
    const accepts = (change: Record<string, unknown>, severity = 'major'): readonly string[] => {
      const history = withSeverity(formPullRequest('requests', {}, [{ ...originDecisions[0]! }, { ...threeDecisions[2]!, id: 'SWEEP-1', ...change }]), 'SWEEP-1', severity);
      return findingsAccepted(history.review());
    };
    const leave = (reason: string): Record<string, unknown> => ({ leave: { reason, supersededBy: null } });

    it('are for a critical or major finding that is left as intended with a choice that the intent settled', () => {
      assert.deepEqual(accepts({}), ['SWEEP-1']);
      assert.deepEqual(accepts({}, 'critical'), ['SWEEP-1']);
      assert.deepEqual(accepts({ settled: [{ ...intended, by: 'contract' }, intended] }), ['SWEEP-1'], 'one such choice is sufficient');
      assert.deepEqual(accepts({}, 'minor'), []);
      assert.deepEqual(accepts({ settled: [{ ...intended, by: 'contract' }] }), [], 'a different step');
      assert.deepEqual(accepts({ settled: [] }), [], 'no settled choice');
      assert.deepEqual(accepts({ ...leave('outside-change-not-regression'), settled: [], origin: originOfValue('existing') }), []);
      assert.deepEqual(accepts({ ...leave('settled'), settled: [{ ...intended, by: 'shape' }] }), []);
    });

    it('do not include a finding that deep-review fixes', () => {
      const review = explaining().review();
      assert.deepEqual(rankedFindings(review).map((entry) => acceptedByTheChange(review, entry)), [false, true, false]);
      const input = shortCheckInputOf(review, { files: [] });
      assert.deepEqual([input.accepted, [...input.openChoices], input.unconfirmed], [['SWEEP-2'], ['RIPPLE-1'], 1]);
    });
  });
});

