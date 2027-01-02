import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Checkpoint, evidenceDirectoryName } from '../../src/checkpoint/checkpoint.ts';
import type { WorkerLaunch } from '../../src/checkpoint/events.ts';
import type { EventRow } from '../../src/checkpoint/ledger.ts';
import { answerFileName, promptFileName } from '../../src/replay/attempts.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { replayCheckpointDirectoryName } from '../../src/replay/run.ts';
import { checkFileNames } from '../../src/replay/sweep-checks.ts';
import { comparisonFileName, replaySweep, sweepFactsFileName, type SweepReplayFacts, type SweepReplayOptions, type SweepReplayOutcome } from '../../src/replay/sweep.ts';
import { RuntimeRegistry } from '../../src/runtime/registry.ts';
import { defaultRuntimes } from '../../src/runtime/runtimes.ts';
import { directoryContents } from '../helpers/directory-contents.ts';
import { deciderAnswer, type Script } from '../helpers/fake-runtime.ts';
import { found, reviewScript } from '../helpers/fix-pass-fixture.ts';
import { baseEnvironment, fakeClaude, fakeCodex } from '../helpers/launcher.ts';
import { writeRecordedCheckpoint } from '../helpers/recorded-checkpoint.ts';
import { ReviewSandbox, reportText } from '../helpers/review-sandbox.ts';

const replayScript = resolve(import.meta.dirname, '../../scripts/replay-sweep.ts');

/** A candidate as a sweep returns it. */
const swept = (file: string, line: number, summary: string, angle = 'DESIGN'): Record<string, unknown> => ({ ...found(file, line, summary), angle });

const verdict = (index: number, given: 'CONFIRMED' | 'REFUTED', evidence: string) => ({ index, verdict: given, evidence });

const finding = (primary: number, severity: string, members: number[] = []) => ({ primary, members, severity, summary: `finding [${String(primary)}]`, reason: 'Effect `wrong`: a. Reach `common`: b. Recovery `needs-fix`: c.' });

const [sweepLabel, deduplicationLabel, firstGroupLabel, secondGroupLabel] = ['sweep sweep:sweep', 'deduplication sweep-deduplication:sweep-deduplication', 'verifier sweep-verification:g1', 'verifier sweep-verification:g2'] as const;

/** The answers of the recorded sweep and of its checks: SWEEP-2 is folded into SWEEP-1, which is CONFIRMED, and SWEEP-3 is REFUTED. */
const sweepScript: Script = {
  sweep: { output: { candidates: [swept('src/a.ts', 5, 'other() passes null'), swept('src/a.ts', 6, 'parse(null) is called'), swept('src/b.ts', 1, 'b is unused')] }, costUsd: 0.5 },
  'deduplication:sweep-deduplication': { output: { groups: [{ members: [0, 1], keep: 0, reason: 'both name the call with null' }] }, costUsd: 0.125 },
  'verifier:sweep-verification:g1': { output: { verdicts: [verdict(0, 'CONFIRMED', 'other() throws')] }, costUsd: 0.25 },
  'verifier:sweep-verification:g2': { output: { verdicts: [verdict(0, 'REFUTED', 'the module exports b')] }, costUsd: 0.25 },
};

/** The recorded run, whose ranking puts SWEEP-1 into the critical finding of SCAN-1. */
const recordedScript: Script = {
  ...reviewScript,
  ...sweepScript,
  'merge-rank': { output: { findings: [finding(0, 'critical', [2]), finding(1, 'minor')] } },
  decider: { output: deciderAnswer([{}, { decision: 'leave' }]) },
};

describe('replaySweep', { timeout: 600_000 }, () => {
  let box: ReviewSandbox;
  let rows: EventRow[];
  let runId: string;
  /** The recorded checkpoint of the run with no connection open to it, as a finished run leaves it. */
  let recordedRoot: string;
  let directories = 0;

  before(async () => {
    box = new ReviewSandbox();
    box.script(recordedScript);
    reportText(await box.review('claude'));
    runId = box.run().id;
    rows = box.checkpoint.ledger.events(runId);
    recordedRoot = checkpointOf(rows);
  });

  after(() => {
    box.close();
  });

  const newDirectory = (name: string): string => join(box.directory, `${name}-${String((directories += 1))}`);

  function checkpointOf(of: readonly EventRow[]): string {
    const root = newDirectory('checkpoint');
    writeRecordedCheckpoint(root, of, box.checkpoint.root);
    return root;
  }

  /** The recorded run with the payload of some events changed. */
  const changed = (change: (row: EventRow, payload: Record<string, unknown>) => Record<string, unknown>): EventRow[] => rows.map((row) => ({ ...row, payload: JSON.stringify(change(row, JSON.parse(row.payload) as Record<string, unknown>)) }));

  /** A checkpoint that holds the recorded run with other settings in the launches with one of the labels. */
  const launchedWith = (labels: readonly string[], settings: Partial<WorkerLaunch>): string => checkpointOf(changed((row, payload) => (row.kind === 'worker.launched' && labels.includes(payload.label as string) ? { ...payload, ...settings } : payload)));

  /** The place in `rows` of the answer of the sweep. */
  const answeredAt = (): number => rows.findIndex((row) => row.kind === 'candidates.recorded' && (JSON.parse(row.payload) as { phase: string }).phase === 'sweep');

  const replay = (script: Script, change: Partial<SweepReplayOptions> & Pick<SweepReplayOptions, 'output'>): Promise<SweepReplayOutcome> => {
    box.script(script);
    return replaySweep({
      checkpoint: recordedRoot,
      run: runId.slice(0, 8),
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
  };

  const text = (output: string, name: string): string => readFileSync(join(output, name), 'utf8');
  const factsIn = (output: string): SweepReplayFacts => JSON.parse(text(output, sweepFactsFileName)) as SweepReplayFacts;

  /** The launch of each worker that a replay recorded in its own checkpoint, by its label. */
  const launchesOf = (output: string): Map<string, WorkerLaunch> => {
    const own = Checkpoint.open(join(output, replayCheckpointDirectoryName), { engine: '0.0.0-test' });
    try {
      return new Map(own.foldRuns().flatMap((run) => Object.values(run.workers).map((worker) => [worker.launch.label!, worker.launch])));
    } finally {
      own.close();
    }
  };

  /** The prompt that the recorded run sent to the worker with this label. It has the paths of the copied checkpoint, and not the scratch note that the launcher adds. */
  const recordedPrompt = (label: string): string => box.promptOf(box.run(), label).replaceAll(box.checkpoint.root, recordedRoot).replace(/\n+Your scratch directory is [\s\S]*$/, '').trimEnd();

  it('prints the prompt that the sweep was sent, with what became of each recorded candidate, and launches nothing', async () => {
    const output = newDirectory('print');
    const outcome = await replay({}, { output, printTask: true });

    assert.equal(text(output, promptFileName(1)).trimEnd(), recordedPrompt(sweepLabel));
    assert.deepEqual(readdirSync(output).sort(), [promptFileName(1), sweepFactsFileName].sort(), 'no answer, no comparison and no checkpoint of a worker');
    const facts = factsIn(output);
    assert.deepEqual(outcome, { facts, complete: true });
    assert.deepEqual(Object.keys(facts), ['run', 'runtime', 'model', 'effort', 'settingsFrom', 'named', 'roles', 'sameAsRecorded', 'limit', 'recorded', 'attempts', 'spend', 'replayed', 'checks', 'comparison'], 'the order of the fields in facts.json');
    assert.deepEqual([facts.run, facts.sameAsRecorded, facts.limit, facts.attempts, facts.spend, facts.replayed, facts.checks, facts.comparison], [runId, { rolePrompt: true, task: true, scopeBlock: true }, 12, [], null, null, null, null]);

    const { spend, checksSpend, missing, sweep: { list, ...counts } } = facts.recorded;
    assert.deepEqual([spend.workers, spend.costUsd, checksSpend!.workers, checksSpend!.costUsd, missing], [1, 0.5, 3, 0.63, null], 'the sweep and its checks apart');
    assert.deepEqual(counts, { candidates: 3, limitReached: false, folded: 1, verdicts: { CONFIRMED: 1, PLAUSIBLE: 0, REFUTED: 1 }, unverified: 0, notJudged: 0 });
    const ofScan = { id: 'SCAN-1', severity: 'critical', decision: 'fix', candidates: ['SCAN-1', 'SWEEP-1', 'SWEEP-2'] };
    assert.deepEqual(list.map(({ id, file, line, duplicateOf, verdict: given, evidence, finding: holder }) => [id, `${file}:${String(line)}`, duplicateOf, given, evidence, holder]), [
      ['SWEEP-1', 'src/a.ts:5', null, 'CONFIRMED', 'other() throws', ofScan],
      ['SWEEP-2', 'src/a.ts:6', 'SWEEP-1', 'CONFIRMED', 'other() throws', ofScan],
      ['SWEEP-3', 'src/b.ts:1', null, 'REFUTED', 'the module exports b', null],
    ]);
  });

  it('launches one sweep, sets its candidates beside the recorded ones by place, and leaves the recorded checkpoint as it was', async () => {
    const before = directoryContents(recordedRoot);
    const output = newDirectory('sweep');
    const answer = { candidates: [swept('src/a.ts', 4, 'null reaches parse'), swept('src/c.ts', 9, 'no such module')] };
    const { facts, complete } = await replay({ sweep: { output: answer, costUsd: 0.75 } }, { output });

    assert.ok(complete);
    assert.deepEqual(facts, factsIn(output));
    assert.deepEqual(JSON.parse(text(output, answerFileName(1))), answer);
    assert.deepEqual([...launchesOf(output).keys()], [sweepLabel], 'nothing checks the candidates');
    assert.deepEqual(facts.attempts.map(({ seconds: _seconds, workerId: _workerId, ...rest }) => rest), [{ attempt: 1, outcome: 'accepted', reason: null, costUsd: 0.75, inputTokens: 7, cachedInputTokens: 0, outputTokens: 2 }]);
    assert.deepEqual([facts.replayed!.candidates, facts.replayed!.limitReached, facts.replayed!.notJudged, facts.checks], [2, false, 2, null]);
    const { rule, ...comparison } = facts.comparison!;
    assert.match(rule, /^Two candidates are at the same place when they name the same file and lines at most 5 apart\.$/);
    assert.deepEqual(comparison, {
      recorded: [{ id: 'SWEEP-1', samePlace: ['SWEEP-1'] }, { id: 'SWEEP-2', samePlace: ['SWEEP-1'] }, { id: 'SWEEP-3', samePlace: [] }],
      replayed: [{ id: 'SWEEP-1', samePlace: ['SWEEP-1', 'SWEEP-2'] }, { id: 'SWEEP-2', samePlace: [] }],
      recordedWithoutMatch: ['SWEEP-3'],
      replayedWithoutMatch: ['SWEEP-2'],
    });
    const markdown = text(output, comparisonFileName);
    for (const line of [
      '| CONFIRMED | 1 | not checked |',
      '### Recorded candidates with no replayed one at their place: 1\n\n- Recorded SWEEP-3 at `src/b.ts:1` (REFUTED): b is unused',
      '### Replayed candidates with no recorded one at their place: 1\n\n- Replayed SWEEP-2 at `src/c.ts:9`: no such module',
      '- Recorded SWEEP-1 at `src/a.ts:5` (CONFIRMED, critical, decision fix, in one finding with 2 other candidates): other() passes null\n  - Replayed SWEEP-1 at `src/a.ts:4`: null reaches parse',
      '- Recorded SWEEP-2 at `src/a.ts:6` (folded into SWEEP-1, CONFIRMED, critical, decision fix, in one finding with 2 other candidates): parse(null) is called\n  - Replayed SWEEP-1 at `src/a.ts:4`: null reaches parse',
      '- Replayed SWEEP-1: recorded SWEEP-1, SWEEP-2.',
      '| USD | 0.63 | no worker ran |',
    ]) assert.ok(markdown.includes(line), `${line}\n\nin\n\n${markdown}`);
    assert.deepEqual(directoryContents(recordedRoot), before, 'no file of the recorded checkpoint was made, written or removed');
  });

  it('matches a candidate in a deleted file or past the end of a file by its repository path, however each worker spells it', async () => {
    const unlocated = (file: string, line: number) => ({ file: null, line: null, located: false, inScope: false, rawFile: file, rawLine: line });
    const places = [unlocated('/home/u/repo/src/gone.ts', 7), unlocated('C:\\repo\\src\\a.ts', 90), unlocated('/home/u/repo/docs/none.md', 3)];
    const checkpoint = checkpointOf(changed((row, payload) => (row.kind === 'candidates.recorded' && payload.phase === 'sweep' ? { ...payload, candidates: (payload.candidates as object[]).map((candidate, index) => ({ ...candidate, ...places[index] })) } : payload)));
    const output = newDirectory('spelled');
    const { facts } = await replay({ sweep: { output: { candidates: [swept('src/gone.ts', 7, 'gone is used'), swept('./src/a.ts', 92, 'past the end'), swept('docs/none.md', 3, 'no such file')] } } }, { output, checkpoint });

    const placesOf = (side: SweepReplayFacts['replayed']) => side!.list.map(({ file, line }) => [file, line]);
    assert.deepEqual(placesOf(facts.recorded.sweep), [['src/gone.ts', 7], ['src/a.ts', 90], ['/home/u/repo/docs/none.md', 3]], 'a file that the repository does not hold keeps its spelling');
    assert.deepEqual(placesOf(facts.replayed), [['src/gone.ts', 7], ['src/a.ts', 92], ['docs/none.md', 3]], 'each line is the one that the worker gave');
    assert.deepEqual([facts.comparison!.recordedWithoutMatch, facts.comparison!.replayedWithoutMatch], [['SWEEP-3'], ['SWEEP-3']]);
    assert.ok(text(output, comparisonFileName).includes('`src/gone.ts:7`'));
  });

  it('sends the checkers of the same candidates the prompts that the review sent them, and counts both sides alike', async () => {
    const before = directoryContents(recordedRoot);
    const output = newDirectory('verify');
    const { facts, complete } = await replay(sweepScript, { output, verify: true });

    assert.ok(complete);
    for (const [label, unit] of [[deduplicationLabel, { phase: 'sweep-deduplication', key: 'sweep-deduplication' }], [firstGroupLabel, { phase: 'sweep-verification', key: 'g1' }], [secondGroupLabel, { phase: 'sweep-verification', key: 'g2' }]] as const) {
      assert.equal(text(output, checkFileNames(unit, 1).prompt).trimEnd(), recordedPrompt(label), label);
      assert.ok(existsSync(join(output, checkFileNames(unit, 1).answer)), label);
    }
    const { list, ...counts } = facts.replayed!;
    const { list: recordedList, ...recordedCounts } = facts.recorded.sweep;
    assert.deepEqual(counts, recordedCounts);
    assert.deepEqual(list, recordedList.map((candidate) => ({ ...candidate, finding: null })), 'the same candidates, which nothing ranks or decides');
    assert.deepEqual([facts.spend!.workers, facts.spend!.costUsd, facts.checks!.spend!.workers, facts.checks!.spend!.costUsd, facts.checks!.stopped], [1, 0.5, 3, 0.63, null], 'the sweep and its checks apart');
    assert.deepEqual(facts.checks!.attempts.map(({ unit, attempt, outcome }) => [unit, attempt, outcome]).sort(), [['sweep-deduplication:sweep-deduplication', 1, 'accepted'], ['sweep-verification:g1', 1, 'accepted'], ['sweep-verification:g2', 1, 'accepted']]);
    const markdown = text(output, comparisonFileName);
    for (const line of ['| Folded into another one by the deduplication | 1 | 1 |', '| REFUTED | 1 | 1 |', '(folded into SWEEP-1, CONFIRMED)', ' and each verifier on claude ', 'Of the role prompts of these workers, that of the deduplication is the recorded one, and that of the verifier is the recorded one.']) assert.ok(markdown.includes(line), `${line}\n\nin\n\n${markdown}`);
    assert.deepEqual(directoryContents(recordedRoot), before, 'no file of the recorded checkpoint was made, written or removed');
  });

  it('gives a checker that failed a second attempt as a review does, and leaves the candidates of a group unverified when both failed', async () => {
    const output = newDirectory('unverified');
    const { facts, complete } = await replay({ ...sweepScript, 'verifier:sweep-verification:g1': [{ output: { verdicts: [] } }, { output: { verdicts: [verdict(0, 'CONFIRMED', 'other() throws')] } }], 'verifier:sweep-verification:g2': { exit: 1 } }, { output, verify: true });

    assert.ok(!complete, 'a candidate has no verdict');
    assert.deepEqual([facts.replayed!.verdicts.CONFIRMED, facts.replayed!.unverified, facts.replayed!.notJudged, facts.checks!.stopped], [1, 1, 0, null]);
    assert.deepEqual([facts.checks!.withoutVerdict, facts.checks!.partial], [['SWEEP-3'], null], 'the checks ended, so the counts are whole');
    const ofGroup = (key: string) => facts.checks!.attempts.filter(({ unit }) => unit === `sweep-verification:${key}`).map(({ attempt, outcome }) => [attempt, outcome]);
    assert.deepEqual([ofGroup('g1'), ofGroup('g2')], [[[1, 'refused'], [2, 'accepted']], [[1, 'failed'], [2, 'failed']]]);
    assert.match(text(output, checkFileNames({ phase: 'sweep-verification', key: 'g1' }, 2).prompt), /### What failed in the earlier answer\n\nThe engine refused an earlier answer to this task for these faults\./, 'the second verifier is told what the first answer was refused for');
    assert.ok(text(output, comparisonFileName).includes('| Unverified, since each of their verifiers failed | 0 | 1 |'));
  });

  it('stops the checks when the deduplication failed twice, as the review blocks there, and keeps the candidates', async () => {
    const output = newDirectory('stopped');
    const { facts, complete } = await replay({ ...sweepScript, 'deduplication:sweep-deduplication': { exit: 1 } }, { output, verify: true });

    assert.ok(!complete);
    assert.match(facts.checks!.stopped!, /^the deduplication worker for sweep-deduplication:sweep-deduplication failed twice: /);
    assert.deepEqual([facts.replayed!.candidates, facts.replayed!.notJudged, facts.checks!.attempts.length], [3, 3, 2]);
    const markdown = text(output, comparisonFileName);
    assert.match(markdown, /^The checks stopped before their end, so some replayed candidates have no verdict: the deduplication worker /m);
    assert.match(markdown, /^- sweep-deduplication:sweep-deduplication, attempt 2: failed: \S.*$/m);
    assert.deepEqual(facts.checks!.withoutVerdict, ['SWEEP-1', 'SWEEP-2', 'SWEEP-3']);
    assert.ok(markdown.includes(`\n\n${facts.checks!.partial!}\n`) && facts.checks!.partial!.endsWith(' 3 got no verdict: SWEEP-1, SWEEP-2, SWEEP-3.'), markdown);
    assert.match(markdown, /^The deduplication runs on claude \S+ at effort \S+ \([^)]+\); --model /m);
    assert.doesNotMatch(markdown, /each verifier|that of the verifier/, 'no verifier was launched');
  });

  it('keeps the reason why the checks stopped on one line of the comparison, and as the engine gave it in the facts', async () => {
    const output = newDirectory('stopped-lines');
    const { facts } = await replay({ ...sweepScript, 'deduplication:sweep-deduplication': { output: { groups: 'none' } } }, { output, verify: true });

    const stopped = facts.checks!.stopped!;
    assert.match(stopped, /does not match the output schema: [^\n]+\n\s+\S/, 'the error of the schema spans lines');
    const sentence = text(output, comparisonFileName).split('\n').find((line) => line.startsWith('The checks stopped before their end'));
    assert.equal(sentence, `The checks stopped before their end, so some replayed candidates have no verdict: ${stopped.split(/\s*\n\s*/).join(' ')}`);
  });

  it('ends the checks with an error that is no failure of a worker once the workers in flight have ended, and writes what they all gave', async () => {
    const output = newDirectory('error');
    let pending = '';
    const log = (line: string): void => {
      if (line.startsWith('sweep-deduplication:')) pending = text(output, comparisonFileName);
      if (line.startsWith('sweep-verification:g1, ')) throw new Error('the log is closed');
    };
    await assert.rejects(replay(sweepScript, { output, verify: true, log }), /^Error: the log is closed$/);
    assert.match(pending, /^The replayed candidates had no verdict when this file was written, /m);
    assert.ok(pending.includes('| USD | 0.63 | not known |') && !pending.includes('With `--verify`'), pending);

    const { replayed, checks } = factsIn(output);
    assert.deepEqual([replayed!.folded, replayed!.verdicts, replayed!.notJudged], [1, { CONFIRMED: 1, PLAUSIBLE: 0, REFUTED: 1 }, 0]);
    assert.deepEqual(checks!.attempts.map(({ unit, outcome }) => [unit, outcome]).sort(), [['sweep-deduplication:sweep-deduplication', 'accepted'], ['sweep-verification:g1', 'accepted'], ['sweep-verification:g2', 'accepted']]);
    assert.deepEqual([checks!.stopped, checks!.withoutVerdict, checks!.partial, checks!.spend!.costUsd], ['the log is closed', [], null, 0.63]);
    const markdown = text(output, comparisonFileName);
    for (const line of ['| CONFIRMED | 1 | 1 |', '| USD | 0.63 | 0.63 |', 'The checks stopped before their end, and no replayed candidate lacks a verdict: the log is closed\n']) assert.ok(markdown.includes(line), `${line}\n\nin\n\n${markdown}`);
  });

  it('writes the verdict of the other verifier, the cost and the reason when a verifier cannot be launched, and names the candidate without a verdict', async () => {
    const output = newDirectory('not-launched');
    const claude = defaultRuntimes().get('claude');
    const refused = new Error('the version check\n  did not finish');
    const runtimes = new RuntimeRegistry([{
      ...claude,
      command: (invocation, plan) => {
        if (invocation.label === firstGroupLabel) throw refused;
        return claude.command(invocation, plan);
      },
    }]);
    await assert.rejects(replay(sweepScript, { output, verify: true, runtimes }), (error: unknown) => error === refused);

    const { replayed, checks } = factsIn(output);
    assert.deepEqual([replayed!.folded, replayed!.verdicts, replayed!.notJudged], [1, { CONFIRMED: 0, PLAUSIBLE: 0, REFUTED: 1 }, 1]);
    assert.deepEqual(checks!.attempts.map(({ unit }) => unit).sort(), ['sweep-deduplication:sweep-deduplication', 'sweep-verification:g2']);
    const partial = 'The counts of the verdicts cover only a part of the replayed candidates. Of the 2 that were not folded into another one, 1 got no verdict: SWEEP-1.';
    assert.deepEqual([checks!.stopped, checks!.withoutVerdict, checks!.partial, checks!.spend!.workers, checks!.spend!.costUsd], [refused.message, ['SWEEP-1'], partial, 2, 0.38]);
    const markdown = text(output, comparisonFileName);
    for (const line of ['| REFUTED | 1 | 1 |', '| With no verdict | 0 | 1 |', '| USD | 0.63 | 0.38 |', `so some replayed candidates have no verdict: the version check did not finish\n\n${partial}\n\nThe attempts of the checkers until then:\n\n- sweep-deduplication:sweep-deduplication, attempt 1: accepted\n- sweep-verification:g2, attempt 1: accepted\n\n## `]) assert.ok(markdown.includes(line), `${line}\n\nin\n\n${markdown}`);
  });

  it('counts the cost of a verifier whose answer could not be written, and throws the first error when the facts cannot be written either', async () => {
    const answer = checkFileNames({ phase: 'sweep-verification', key: 'g1' }, 1).answer;
    /** Replay with a directory in the place of each file named, made once the deduplication ended, so that no file can be renamed to it. */
    const blocking = async (names: readonly string[]) => {
      const output = newDirectory('blocked-file');
      const lines: string[] = [];
      const log = (line: string): void => {
        lines.push(line);
        if (!line.startsWith('sweep-deduplication:')) return;
        for (const name of names) {
          rmSync(join(output, name), { force: true });
          mkdirSync(join(output, name));
        }
      };
      await assert.rejects(replay(sweepScript, { output, verify: true, log }), (error: unknown) => error instanceof Error && error.message.includes(answer));
      return { output, lines };
    };
    const { checks, replayed } = factsIn((await blocking([answer])).output);
    assert.deepEqual([checks!.attempts.length, checks!.spend!.workers, checks!.spend!.costUsd, checks!.withoutVerdict, replayed!.verdicts.REFUTED], [3, 3, 0.63, ['SWEEP-1'], 1]);
    const lost = checks!.attempts.find(({ unit }) => unit === 'sweep-verification:g1')!;
    assert.equal(lost.outcome, 'failed');
    assert.ok(lost.reason!.startsWith('its answer could not be taken: ') && lost.reason!.includes(answer), lost.reason!);

    const { lines } = await blocking([answer, sweepFactsFileName]);
    assert.ok(lines.at(-1)!.startsWith('what the checks gave could not be written in full: ') && lines.at(-1)!.includes(sweepFactsFileName), lines.join('\n'));
  });

  it('says how many candidates without a verdict are unverified, as the table counts them apart, when an error ends the checks after that', async () => {
    const output = newDirectory('unverified-and-stopped');
    const [answer, go] = [checkFileNames({ phase: 'sweep-verification', key: 'g2' }, 1).answer, join(output, 'go.txt')];
    // The second verifier answers once the group of the first is unverified, and its answer cannot be written, since a directory has the name of the file.
    const log = (line: string): void => {
      if (!line.startsWith('group g1 of the verification is unverified: ')) return;
      mkdirSync(join(output, answer));
      appendFileSync(go, 'go');
    };
    await assert.rejects(replay({ ...sweepScript, 'verifier:sweep-verification:g1': { exit: 1 }, 'verifier:sweep-verification:g2': { ...sweepScript['verifier:sweep-verification:g2'], waitFor: go } }, { output, verify: true, log }));

    const { replayed, checks } = factsIn(output);
    assert.deepEqual([replayed!.unverified, replayed!.notJudged, checks!.withoutVerdict], [1, 1, ['SWEEP-1', 'SWEEP-3']]);
    assert.ok(checks!.partial!.endsWith(' 2 got no verdict (1 of them unverified, since each of their verifiers failed): SWEEP-1, SWEEP-3.'), checks!.partial!);
    assert.ok(text(output, comparisonFileName).includes(checks!.partial!));
  });

  it('accepts as many candidates as one answer may hold and says that the limit was reached, and launches one more worker after an answer with one more', async () => {
    const output = newDirectory('limit');
    const many = (count: number) => ({ candidates: Array.from({ length: count }, (_, index) => swept('src/a.ts', 100 * (index + 1), `gap ${String(index)}`)) });
    const { facts } = await replay({ sweep: [{ output: many(13), costUsd: 0.5 }, { output: many(12), costUsd: 0.25 }] }, { output });

    assert.deepEqual(facts.attempts.map(({ outcome, reason }) => [outcome, reason === null]), [['failed', false], ['accepted', true]]);
    assert.equal(text(output, promptFileName(2)), text(output, promptFileName(1)), 'the phase tells its next worker nothing of the first');
    assert.deepEqual([facts.replayed!.candidates, facts.replayed!.limitReached, facts.spend!.workers, facts.spend!.costUsd], [12, true, 2, 0.75]);
    assert.deepEqual([facts.comparison!.recordedWithoutMatch, facts.comparison!.replayedWithoutMatch.length], [['SWEEP-1', 'SWEEP-2', 'SWEEP-3'], 12]);
    assert.ok(text(output, comparisonFileName).includes('| Candidates | 3 | 12, the limit |'));
  });

  it('gives no comparison when both answers failed, and no number for the tokens and the cost that they did not report', async () => {
    const output = newDirectory('failed');
    const { facts, complete } = await replay({ sweep: { hang: true } }, { output, verify: true, checkpoint: launchedWith([sweepLabel], { timeoutMs: 1000 }) });

    assert.ok(!complete);
    assert.deepEqual(facts.attempts.map(({ outcome, costUsd, inputTokens }) => [outcome, costUsd, inputTokens]), [['failed', null, null], ['failed', null, null]]);
    assert.deepEqual([facts.spend!.costUsd, facts.replayed, facts.checks, facts.comparison], [null, null, null, null]);
    assert.ok(!existsSync(join(output, comparisonFileName)));
  });

  it('replays a run whose sweep found nothing, and checks nothing when the new sweep finds nothing either', async () => {
    const at = answeredAt();
    const empty = { ...rows[at]!, payload: JSON.stringify({ ...JSON.parse(rows[at]!.payload) as object, candidates: [] }) };
    const checkpoint = checkpointOf([...rows.slice(0, at), empty]);
    const one = newDirectory('none-recorded');
    const found = await replay({ sweep: { output: { candidates: [swept('src/a.ts', 5, 'other() passes null')] } } }, { output: one, checkpoint, verify: true });
    assert.deepEqual([found.facts.recorded.sweep.candidates, found.facts.recorded.checksSpend, found.facts.recorded.missing], [0, null, null]);
    assert.deepEqual([found.facts.comparison!.replayedWithoutMatch, found.facts.replayed!.verdicts.PLAUSIBLE], [['SWEEP-1'], 1]);
    assert.deepEqual(found.facts.checks!.attempts.map(({ unit }) => unit), ['sweep-verification:g1'], 'one candidate has nothing to be folded with');
    const ofOne = text(one, comparisonFileName);
    assert.match(ofOne, /^Each verifier runs on claude \S+ at effort \S+ \([^)]+\); --model and --effort set the worker of the sweep only, and not these\.\n\nOf the role prompts of these workers, that of the verifier [^,]+\. A role prompt that differs /m);
    assert.doesNotMatch(ofOne, /the deduplication runs on|that of the deduplication/i, 'no deduplication was launched');

    const output = newDirectory('none');
    const none = await replay({ sweep: { output: { candidates: [] } } }, { output, checkpoint, verify: true });
    assert.ok(none.complete);
    assert.deepEqual([none.facts.replayed!.candidates, none.facts.checks!.attempts, none.facts.checks!.spend], [0, [], null]);
    const ofNone = text(output, comparisonFileName);
    assert.ok(ofNone.includes('### Recorded candidates with replayed ones at their place: 0\n\nNone.'));
    assert.match(ofNone, /^The new sweep gave no candidate, so no worker checked any\.$/m);
    assert.doesNotMatch(ofNone, /runs on|role prompts of these workers/, 'no checker was launched');
  });

  it('says why a recorded candidate has no verdict, severity or decision, for a run that ended early and for one with an event that this engine cannot read', async () => {
    const printed = async (of: readonly EventRow[]): Promise<SweepReplayFacts> => (await replay({}, { output: newDirectory('missing'), printTask: true, checkpoint: checkpointOf(of) })).facts;
    const ended = await printed(rows.slice(0, answeredAt() + 1));
    assert.deepEqual([ended.recorded.sweep.notJudged, ended.recorded.missing], [3, `run ${runId} recorded no ranking`]);
    const decided = rows.findIndex((row) => row.kind === 'decisions.recorded');
    const unread = await printed(rows.map((row, index) => (index === decided ? { ...row, version: 99 } : row)));
    assert.deepEqual([unread.recorded.sweep.list[0]!.finding!.severity, unread.recorded.sweep.list[0]!.finding!.decision], ['critical', null]);
    assert.match(unread.recorded.missing!, /^this engine cannot read decisions\.recorded@99 at sequence \d+, written by engine \S+$/);
  });

  it('says that the cost of the recorded checks is not known, and never a part of it, when this engine cannot read an event before they ended', async () => {
    const unreadAt = async (kind: string) => {
      const at = rows.findIndex((row, index) => index > answeredAt() && row.kind === kind);
      const output = newDirectory('unread');
      const { facts: { recorded } } = await replay({ sweep: sweepScript.sweep! }, { output, checkpoint: checkpointOf(rows.map((row, index) => (index === at ? { ...row, version: 99 } : row))) });
      return { spend: recorded.checksSpend, reason: recorded.checksSpendNotKnown, missing: recorded.missing, markdown: text(output, comparisonFileName) };
    };
    // The first event after the answer comes before every check, and the first verdict between the two verifiers.
    for (const kind of ['phase.finished', 'verdicts.recorded']) {
      const { spend, reason, markdown } = await unreadAt(kind);
      assert.equal(spend, null, kind);
      assert.match(reason!, new RegExp(`^this engine cannot read ${kind.replace('.', '\\.')}@99 at sequence \\d+, written by engine \\S+$`));
      assert.ok(markdown.includes('| USD | not known | no worker ran |'), markdown);
      assert.ok(markdown.endsWith(`\n\nWhat the checks of the recorded candidates spent is not known: ${reason!}.\n`), markdown);
    }
    const ranked = await unreadAt('ranking.recorded');
    assert.match(ranked.missing!, /^this engine cannot read ranking\.recorded@99 /);
    assert.deepEqual([ranked.spend!.costUsd, ranked.reason], [0.63, null], 'the checks ended before this event');
    assert.ok(!ranked.markdown.includes('not known: '), ranked.markdown);
  });

  it('says that the cost of the recorded checks is not known, and never a part of it, for a run that was killed while a checker ran', async () => {
    const finished = (label: string): number => {
      const { workerId } = Object.values(box.run().workers).find((worker) => worker.launch.label === label)!.launch;
      return rows.findIndex((row) => row.kind === 'worker.finished' && (JSON.parse(row.payload) as { workerId: string }).workerId === workerId);
    };
    for (const end of [finished(deduplicationLabel), Math.max(finished(firstGroupLabel), finished(secondGroupLabel))]) {
      const output = newDirectory('killed');
      const { facts: { recorded } } = await replay({ sweep: sweepScript.sweep! }, { output, checkpoint: checkpointOf(rows.slice(0, end)) });
      assert.deepEqual([recorded.checksSpend, recorded.checksSpendNotKnown], [null, `run ${runId} recorded no end of 1 worker of these checks`]);
      assert.ok(text(output, comparisonFileName).includes('| Workers | not known | no worker ran |'));
    }
  });

  it('runs the sweep and the checkers each with the settings of the recorded worker of the role, or with the policy on another runtime, and gives the flags to the sweep alone', async () => {
    const checkerLabels = Object.values(box.run().workers).map((worker) => worker.launch.label!).filter((label) => /^(deduplication|verifier) /.test(label));
    const root = launchedWith(checkerLabels, { model: 'recorded-checker', effort: 'low' });
    const settings = async (change: Partial<SweepReplayOptions>) => {
      const output = newDirectory('settings');
      const lines: string[] = [];
      const { facts } = await replay(sweepScript, { output, checkpoint: root, verify: true, log: (line) => lines.push(line), ...change });
      const launches = launchesOf(output);
      const of = (label: string) => [launches.get(label)!.runtime, launches.get(label)!.model, launches.get(label)!.effort];
      assert.deepEqual([facts.checks!.roles.verifier.model, facts.checks!.roles.verifier.effort], of(firstGroupLabel).slice(1), 'the facts say what was launched');
      assert.ok(lines.some((line) => line.endsWith('; --model and --effort set the worker of the sweep only, and not these')), lines.join('\n'));
      return { sweep: of(sweepLabel), deduplication: of(deduplicationLabel), verifier: of(firstGroupLabel), from: facts.checks!.roles.verifier.settingsFrom, line: lines.find((line) => line.startsWith('the worker runs on ')) };
    };
    const named = { model: 'named-model', effort: 'max' } as const;
    assert.deepEqual(await settings(named), { sweep: ['claude', 'named-model', 'max'], deduplication: ['claude', 'recorded-checker', 'low'], verifier: ['claude', 'recorded-checker', 'low'], from: 'recorded', line: 'the worker runs on claude named-model at effort max (the model and effort as the flags give them), with the other settings of the recorded launch' });
    const onCodex = await settings({ runtime: 'codex', executableArgs: [fakeCodex], model: 'named-model' });
    assert.deepEqual([onCodex.sweep.slice(0, 2), onCodex.verifier[0], onCodex.from], [['codex', 'named-model'], 'codex', 'policy']);
    assert.equal(onCodex.line, `the worker runs on codex named-model at effort ${onCodex.sweep[2]!} (the model as the flags give it), with the other settings of the policy of the roles, since the recorded worker ran on claude`);
    assert.ok(!['recorded-checker', 'named-model'].includes(onCodex.verifier[1]!), onCodex.verifier.join(' '));
  });

  it('says that the role prompt of another roles directory is not the recorded one, and that a recorded prompt which cannot be read was not compared', async () => {
    const roles = newDirectory('roles');
    cpSync(box.rolesRoot, roles, { recursive: true });
    appendFileSync(join(roles, 'fragments', 'phase3-sweep.md'), '\nOne more sentence of the sweep.\n');
    const output = newDirectory('other-roles');
    const other = await replay(sweepScript, { output, rolesRoot: roles, verify: true });
    assert.deepEqual(other.facts.sameAsRecorded, { rolePrompt: false, task: true, scopeBlock: true });
    assert.deepEqual(Object.values(other.facts.checks!.roles).map(({ rolePromptAsRecorded }) => rolePromptAsRecorded), [true, true], 'only the sweep reads the fragment');
    assert.match(text(output, promptFileName(1)), /^One more sentence of the sweep\.$/m);

    const lost = { sha256: 'f'.repeat(64), bytes: 1 };
    const unread = await replay(sweepScript, { output: newDirectory('lost-prompt'), checkpoint: launchedWith([sweepLabel, deduplicationLabel, firstGroupLabel, secondGroupLabel], { prompt: lost }), verify: true });
    assert.ok(unread.complete, 'the replay goes on without the recorded prompts');
    assert.deepEqual(Object.keys(unread.facts.sameAsRecorded), ['notCompared']);
    assert.deepEqual(Object.values(unread.facts.checks!.roles).map(({ rolePromptAsRecorded }) => rolePromptAsRecorded), [null, null]);
  });

  it('refuses a run it cannot replay, settings that the sweep or a checker cannot run with, a tree that differs and an output directory inside the tree or the recorded checkpoint, before it writes anything', async () => {
    const refuses = async (change: Partial<SweepReplayOptions>, message: RegExp): Promise<void> => {
      const output = change.output ?? newDirectory('refusal');
      await assert.rejects(replay({}, { ...change, output }), (error: unknown) => error instanceof ReplayRefusedError && message.test(error.message), message.source);
      assert.ok(!existsSync(output));
    };
    await refuses({ checkpoint: checkpointOf(rows.slice(0, answeredAt())) }, /^Run .* recorded no answer of a sweep, so it has no sweep to replay$/);
    const ledgerAlone = checkpointOf(rows);
    rmSync(join(ledgerAlone, evidenceDirectoryName), { recursive: true });
    await refuses({ checkpoint: ledgerAlone }, /^.* holds no directory artifacts, so the files that run .* froze cannot be read; /);
    await refuses({ runtime: 'codex', effort: 'max', executableArgs: [fakeCodex] }, /^Runtime codex has no effort max; it has /);
    await refuses({ model: '' }, /^The model named is empty; /);
    await refuses({ tree: resolve(import.meta.dirname) }, /is not the tree run/);
    await refuses({ output: join(box.repo, 'out') }, /^The output directory .* is inside the tree /);
    await refuses({ output: join(recordedRoot, 'replays', 'out') }, /^The output directory .* is inside the recorded checkpoint /);
    assert.ok(!existsSync(join(recordedRoot, 'replays')));
  });

  it('is what scripts/replay-sweep.ts runs, which exits 1 when no answer was accepted or a candidate to check got no verdict', () => {
    const scratch = newDirectory('script-scratch');
    mkdirSync(scratch);
    const run = (script: Script, output: string, ...more: string[]) => {
      box.script(script);
      const flags = ['--checkpoint', recordedRoot, '--run', runId, '--tree', box.repo, '--output', output, '--runtime', 'claude', '--executable', process.execPath, '--executable-arg', fakeClaude, '--roles', box.rolesRoot, ...more];
      return spawnSync(process.execPath, [replayScript, ...flags], { encoding: 'utf8', env: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile, TEMP: scratch, TMP: scratch, TMPDIR: scratch } });
    };
    const output = newDirectory('script');
    const answered = run(sweepScript, output, '--model', 'named-model', '--effort', 'low', '--verify');
    assert.equal(answered.status, 0, `${answered.stdout}\n${answered.stderr}`);
    for (const [name, file] of [['comparison', comparisonFileName], ['facts', sweepFactsFileName]] as const) assert.ok(answered.stdout.includes(`${name}: ${join(output, file)}`), answered.stdout);
    assert.deepEqual([factsIn(output).model, factsIn(output).effort, factsIn(output).checks!.attempts.length], ['named-model', 'low', 3]);
    assert.equal(run({ sweep: { exit: 1 } }, newDirectory('script')).status, 1);
    assert.equal(run({ ...sweepScript, verifier: { exit: 1 }, 'verifier:sweep-verification:g2': { exit: 1 } }, newDirectory('script'), '--verify').status, 1);
    const printed = run({}, newDirectory('script'), '--print-task', '--verify');
    assert.equal(printed.status, 0);
    assert.match(printed.stdout, /nothing was launched, so there are no candidates to check$/m);
  });
});
