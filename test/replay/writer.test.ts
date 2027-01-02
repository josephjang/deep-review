import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { ledgerFileName } from '../../src/checkpoint/ledger.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { replayCheckpointDirectoryName } from '../../src/replay/run.ts';
import { replayWriter, textCharacters, writerAnswerFileName, writerFactsFileName, writerKeptAnswerFileName, writerPromptFileName, type WriterFacts, type WriterReplayOptions, type WriterReplayOutcome } from '../../src/replay/writer.ts';
import { recordedAnswerSchemaV6 } from '../../src/review/explanation.ts';
import type { WriterOutputV5, WriterOutputV6 } from '../../src/review/schemas.ts';
import { reviewScript } from '../helpers/fix-pass-fixture.ts';
import { assertWriterReads, assessorAnswer } from '../helpers/fake-runtime.ts';
import { baseEnvironment, fakeClaude, fakeCodex, type Recorded } from '../helpers/launcher.ts';
import { firstOnPath, withToolsPath, writeRecordedCheckpoint } from '../helpers/recorded-checkpoint.ts';
import { pullRequestGh, pullRequestSource } from '../helpers/replay-pull-request.ts';
import { reportText, ReviewSandbox } from '../helpers/review-sandbox.ts';

// The replay of the writer (PD9, OQ1 of the review in the writer's words).

/** A writer's answer of version 5 for the recorded run: the condition its assessor judged to hold; what is at stake, with the one fact not confirmed; SCAN-1 and SCAN-2, minor fixes whose PLAUSIBLE verdicts record why, explained; SWEEP-1 left as is; and no text of what the review did not examine, which the checks drop. */
function answerV5(): WriterOutputV5 {
  const fixed = (id: string): WriterOutputV5['findings'][number] => ({
    id,
    explanation: { title: `${id} breaks on a null`, problem: 'A caller that passes null meets a crash.', cases: [], diagram: null, checked: 'Its verifier read the lines.', kind: 'code', action: 'deep-review would guard the null.', unconfirmed: 'No test reaches the null, so the verifier could not see the crash.', fix: { text: 'The fix returns early on a null.', departure: null }, ask: null },
    unexplained: null,
  });
  return {
    core: { title: 'Parse with a guard', what: 'The change adds a guard to the parser.', why: null, whyFrom: [], diagram: null },
    conditions: [{ condition: 'public-interface', explanation: 'The parser is called by every user of the package.', unexplained: null }],
    summary: 'The review found two small fixes and left one finding as is.',
    areas: [],
    findings: [fixed('SCAN-1'), fixed('SCAN-2')],
    left: [{ id: 'SWEEP-1', title: 'A helper sits apart from its caller', why: 'It is outside the change.' }],
    refuted: [],
    notExamined: '',
    risk: { text: 'A caller of the parser can meet another result.', unconfirmed: ['Nobody could see who calls it from outside.'] },
  };
}

/** The answer above with the short texts of version 6: one problem with a semicolon, and a short text of SCAN-2 for a question, which the run decided to fix. */
function answerV6(): WriterOutputV6 {
  return {
    ...answerV5(),
    short: {
      change: 'The change adds a guard to the parser.',
      look: [{ path: 'src/a.ts', name: 'parse', condition: 'public-interface', text: 'Each user of the package calls this function.' }],
      risk: ['A caller can get another result.'],
      findings: [
        { id: 'SCAN-1', title: 'The parser reads a null value.', problem: 'A caller gives null; the parser stops.', unconfirmed: 'No test gives null to the parser.', fix: { request: 'Add a guard before the read.', departure: null, choice: null, done: 'A null value gives no error.' }, ask: null },
        { id: 'SCAN-2', title: 'The parser reads a null value.', problem: 'A caller gives null. The parser stops.', unconfirmed: 'No test gives null to the parser.', fix: null, ask: null },
      ],
      accepted: [],
    },
  };
}

describe('replayWriter', { timeout: 600_000 }, () => {
  let box: ReviewSandbox;
  let runId: string;
  let directories = 0;

  before(async () => {
    box = new ReviewSandbox();
    box.script({ ...reviewScript, assessor: { output: assessorAnswer(['src/a.ts'], { worstCase: 'high', unconfirmed: [{ fact: 'Who calls it from outside.', looked: 'the repository', effect: 'It would be high.' }], publicInterface: { holds: true, what: 'parse() is exported.', files: ['src/a.ts'] } }) } });
    reportText(await box.review('claude', { scope: pullRequestSource(box, pullRequestGh(box)) }));
    runId = box.run().id;
  });

  after(() => {
    box.close();
  });

  /** A fresh directory under the sandbox, outside its repository. */
  const newDirectory = (name: string): string => join(box.directory, `${name}-${String((directories += 1))}`);
  const read = (output: string, name: string): string => readFileSync(join(output, name), 'utf8');

  /** Replay the recorded run's writer through the fake Claude, with the options given over the usual ones. */
  const replay = (change: Partial<WriterReplayOptions> & Pick<WriterReplayOptions, 'output'>): Promise<WriterReplayOutcome> =>
    replayWriter({
      checkpoint: box.checkpoint.root,
      run: runId,
      tree: box.repo,
      runtime: 'claude',
      executable: process.execPath,
      executableArgs: [fakeClaude],
      rolesRoot: box.rolesRoot,
      engine: '0.0.0-test',
      log: () => {},
      environment: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile },
      scratchRoot: box.scratchRoot,
      ...change,
    });

  it('builds the task of version 5, the run\'s own and the default, from the run as its explanation phase started, and prints it without launching', async () => {
    const ledgerBefore = readFileSync(join(box.checkpoint.root, ledgerFileName));
    const output = newDirectory('print');

    const outcome = await replay({ run: runId.slice(0, 8), output, printTask: true });

    assert.deepEqual(outcome, { runId, facts: null });
    const prompt = read(output, writerPromptFileName);
    assert.match(prompt, /^Role: writer\nUnit: explanation\nPhase: explanation$/m);
    assert.match(prompt, /^Explain these 2 findings, each by its id, with an entry of `findings`: SCAN-1, SCAN-2\.$/m);
    assert.match(prompt, /^Give one entry of `left` for each of these 1 finding left as is, by its id, and for no other: SWEEP-1\.$/m);
    assert.match(prompt, /^Say in `unconfirmed` why each of these 2 findings is not CONFIRMED, as its verifier recorded, and give it null for every other: SCAN-1, SCAN-2\. /m);
    assert.match(prompt, /Return `core`, `risk`, `conditions`, `summary`, `areas`, `findings`, `left`, `refuted` and `notExamined` as your role prompt defines them\./);
    assert.match(prompt, /^- the worst case, the grade if each fact below turned out badly: high$/m);
    const older = newDirectory('print-4');
    await replay({ output: older, version: 4, printTask: true });
    assert.match(read(older, writerPromptFileName), /Return `core`, `conditions`, `summary`, `areas`, `findings`, `left`, `refuted` and `notExamined` as your role prompt defines them\./, 'version 4 is the other one it takes');
    assert.ok(!existsSync(join(output, replayCheckpointDirectoryName)), 'nothing was launched');
    assert.deepEqual(readFileSync(join(box.checkpoint.root, ledgerFileName)), ledgerBefore, 'the recorded ledger is only read');
  });

  for (const runtime of ['claude', 'codex'] as const) {
    it(`replays the file reading instructions with the read-only tools of ${runtime}`, async () => {
      box.script({ writer: { output: answerV5() } });
      const output = newDirectory(runtime);
      const record = join(output, 'writer-launch.json');
      const outcome = await replay({
        output, runtime, executableArgs: [runtime === 'claude' ? fakeClaude : fakeCodex],
        environment: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile, FAKE_RECORD: record, FAKE_RECORD_ROLE: 'writer' },
      });
      assert.equal(outcome.facts?.outcome, 'completed');
      const seen = JSON.parse(readFileSync(record, 'utf8')) as Recorded;
      assertWriterReads(seen.stdin);
      if (runtime === 'claude') assert.equal(seen.argv[seen.argv.indexOf('--tools') + 1], 'Read,Glob,Grep');
      else assert.ok(seen.argv.includes('sandbox_mode="read-only"'));
    });
  }

  it('puts the directories of tools.path that the run recorded first on the PATH of the writer', async () => {
    box.script({ writer: { output: answerV5() } });
    const tools = [join(box.directory, 'tools', 'bin')];
    const checkpoint = newDirectory('tools-checkpoint');
    writeRecordedCheckpoint(checkpoint, withToolsPath(box.checkpoint.ledger.events(runId), tools), box.checkpoint.root);
    const record = join(box.directory, 'tools-launch.json');
    await replay({ checkpoint, output: newDirectory('tools'), environment: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile, FAKE_RECORD: record } });
    assert.deepEqual(firstOnPath(JSON.parse(readFileSync(record, 'utf8')) as Recorded, 1), tools);
  });

  it('launches one writer at version 5, checks its answer as the explanation phase would, and writes its size, time, cost and each part that fails', async () => {
    const answer = answerV5();
    box.script({ writer: { output: answer } });
    const output = newDirectory('answered');

    const outcome = await replay({ output });

    const facts = JSON.parse(read(output, writerFactsFileName)) as WriterFacts;
    assert.deepEqual(outcome.facts, facts);
    assert.deepEqual([facts.version, facts.language, facts.outcome, facts.error, facts.findings], [5, 'en', 'completed', null, { explained: 2, left: 1, ranked: 3 }]);
    assert.equal(facts.answerBytes, Buffer.byteLength(JSON.stringify(answer), 'utf8'));
    assert.equal(facts.answerCharacters, textCharacters(answer));
    assert.deepEqual(facts.failed, [{ part: 'not-examined', failures: ['what the review did not examine is empty'] }]);
    assert.equal(typeof facts.seconds, 'number');
    assert.deepEqual(JSON.parse(read(output, writerAnswerFileName)), answer);
  });

  // R20 of the review that gives requests.
  it('asks a run configured for version 5 for version 6, and writes the answer that the checks keep in the shape that a ledger freezes, with the failures of the language', async () => {
    const answer = answerV6();
    box.script({ writer: { output: answer } });
    const output = newDirectory('six');
    const ledgerBefore = readFileSync(join(box.checkpoint.root, ledgerFileName));

    await replay({ output, version: 6 });

    const prompt = read(output, writerPromptFileName);
    assert.match(prompt, /and `short` as/, 'the task asks for the short texts');
    const facts = JSON.parse(read(output, writerFactsFileName)) as WriterFacts;
    assert.deepEqual([facts.version, facts.outcome], [6, 'completed']);
    assert.deepEqual(facts.failed.map(({ part }) => part), ['not-examined', 'short-finding SCAN-2'], 'a piece that fails a check leaves the kept answer');
    assert.deepEqual(facts.languageFailures, [{ part: 'short-finding', finding: 'SCAN-1', field: 'problem', rule: 'semicolon' }], 'a failure of the language removes no text');
    assert.deepEqual(JSON.parse(read(output, writerAnswerFileName)), answer, 'the answer of the writer stays as it gave it');
    const kept = recordedAnswerSchemaV6.parse(JSON.parse(read(output, writerKeptAnswerFileName)));
    assert.equal(kept.notExamined, null);
    assert.deepEqual(kept.short, { ...answer.short, findings: answer.short.findings.slice(0, 1) });
    assert.deepEqual(readFileSync(join(box.checkpoint.root, ledgerFileName)), ledgerBefore, 'the recorded ledger is only read');

    box.script({ writer: { output: answerV5() } });
    const five = newDirectory('five');
    await replay({ output: five });
    assert.ok(!existsSync(join(five, writerKeptAnswerFileName)));
    assert.equal((JSON.parse(read(five, writerFactsFileName)) as WriterFacts).languageFailures, null);
  });

  it('refuses a version that the run was neither configured for nor is version 4 nor the version 6 of a run configured for version 5', async () => {
    for (const version of [1, 2, 3] as const) {
      await assert.rejects(replay({ output: newDirectory('older'), version }), (error: unknown) => error instanceof ReplayRefusedError && /configured for the writer's answer of version 5, so the replay asks it for version 4, 5 or 6, not for version/.test(error.message), String(version));
    }
  });

  it('refuses a tree that differs, and an output directory inside the tree or that holds anything, before it writes anything', async () => {
    const refuses = async (change: Partial<WriterReplayOptions> & Pick<WriterReplayOptions, 'output'>, message: RegExp): Promise<void> => {
      await assert.rejects(replay({ printTask: true, ...change }), (error: unknown) => error instanceof ReplayRefusedError && message.test(error.message), message.source);
    };
    const inside = join(box.repo, 'out');
    await refuses({ output: inside }, /^The output directory .* is inside the tree .*, where the writer would read the replay's files and they would read as changes to the tree; give it an output directory outside the tree$/);
    assert.ok(!existsSync(inside));
    await refuses({ output: box.directory }, /^The output directory .* is not empty; give each replay a directory of its own$/);
    const output = newDirectory('tree');
    await refuses({ output, tree: import.meta.dirname }, /^.* is not the tree run .* reviewed: HEAD is /);
    assert.ok(!existsSync(output));
  });

  it('asks the writer for the language given rather than the run\'s', async () => {
    const output = newDirectory('language');
    await replay({ output, language: 'ko', printTask: true });
    const prompt = read(output, writerPromptFileName);
    assert.match(prompt, /^Write every text of your answer in the language `ko` \(Korean\)\.$/m);
    assert.doesNotMatch(prompt, /in the language `en`/);
  });

  it('counts the characters of every text of an answer, and no key', () => {
    assert.equal(textCharacters({ a: 'xy', b: [{ c: 'z' }, null, 3], d: null }), 3);
  });

  it('counts an emoji or a math symbol as one character, as a Korean syllable is', () => {
    assert.equal(textCharacters({ a: ['ok 🚀 𝑥'] }), 6);
    assert.equal(textCharacters('리뷰를 작성합니다'), 9);
    assert.equal(textCharacters(''), 0);
  });
});
