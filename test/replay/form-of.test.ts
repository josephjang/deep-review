import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { ledgerFileName } from '../../src/checkpoint/ledger.ts';
import type { ExplanationVersion } from '../../src/checkpoint/review-fold.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { formOfLines, formOfRecorded, textInView, type FormOfOptions, type FormOfResult } from '../../src/replay/form-of.ts';
import { replayVersionsOf, replayWriter, writerAnswerFileName, writerFactsFileName, writerKeptAnswerFileName } from '../../src/replay/writer.ts';
import type { PublishOptions } from '../../src/review/publish.ts';
import type { Script } from '../helpers/fake-runtime.ts';
import { fakeGhHeld } from '../helpers/fake-gh.ts';
import { found } from '../helpers/fix-pass-fixture.ts';
import { baseEnvironment, fakeClaude } from '../helpers/launcher.ts';
import { minorRun, minorScript, patchedFiles, publishGh, publishSteps, publishWith } from '../helpers/publish-sandbox.ts';
import { git, temporaryDirectory } from '../helpers/repository.ts';
import { sandboxConcurrency, type ReviewSandbox } from '../helpers/review-sandbox.ts';

// R20, TD11 of the review that gives requests: the script that gives the posted review of a recorded run in each form.

const script = resolve(import.meta.dirname, '../../scripts/form-of.ts');

/** The review of `minorRun` with SCAN-1 on line 7 of src/a.ts, which git gives as a line in the diff that the change does not edit. */
const contextScript: Script = {
  ...minorScript,
  triage: { output: { ...(minorScript.triage as { readonly output: Record<string, unknown> }).output, candidates: [found('src/a.ts', 7, 'other ends with no guard'), found('src/b.ts', 1, 'b calls parse without importing it')] } },
};

/** A run of pull request #42 whose review is posted in the form `form`, by a `publish` with `options`, with what GitHub got. */
async function postedRun(t: TestContext, form: 'report' | 'requests', change: Script | ((box: ReviewSandbox) => Script) = minorScript, options: Partial<PublishOptions> = {}): Promise<{ box: ReviewSandbox; runId: string; body: string; comments: readonly { readonly path: string; readonly line: number; readonly body: string }[] }> {
  const { box, runId } = await minorRun(t, { 'publish.form': form }, change);
  // GitHub gives the patch of each file as git makes it, which is what the run froze.
  const files = patchedFiles.map((file) => ({ ...file, patch: git(box.repo, 'diff', 'HEAD~1', 'HEAD', '--', file.filename).replace(/^[\s\S]*?(?=^@@ )/m, '').trimEnd() }));
  const { gh, script: held } = publishGh(t, publishSteps(box, { files }));
  assert.equal(publishWith(box, gh, { runId, ...options }).outcome.kind, 'posted');
  const { body, comments } = fakeGhHeld(held)[0] as unknown as { body: string; comments: { path: string; line: number; body: string }[] };
  return { box, runId, body, comments };
}

/** The review of the run of `box` in `form`. */
const formOf = (box: ReviewSandbox, form: string, change: Partial<FormOfOptions> = {}): FormOfResult => formOfRecorded({ checkpoint: box.checkpoint.root, run: change.run ?? box.run().id, form, tree: box.repo, answer: null, output: null, environment: {}, ...change });

/** The review of `minorRun` whose SCAN-1 has the detail `detail`, which the review posts as the recorded words, since the writer gives no answer. */
function detailScript(detail: string): Script {
  const { output } = minorScript.triage as { readonly output: { readonly candidates: readonly Record<string, unknown>[] } };
  const [first, ...rest] = output.candidates;
  return { ...failedWriterScript, triage: { output: { ...output, candidates: [{ ...first, detail }, ...rest] } } };
}

/** The review of `minorRun` whose writer fails each attempt, so its explanation has no answer and drops each part. */
const failedWriterScript: Script = { ...minorScript, writer: { exit: 1, stderr: 'boom' } };

/** A kept answer of version 6, as `npm run replay-writer` writes it, that explains SCAN-1 and says why it cannot explain SCAN-2, with no short text, but for `change`. */
const keptAnswer = (change: Record<string, unknown> = {}): Record<string, unknown> => ({
  core: null,
  conditions: null,
  summary: null,
  areas: null,
  findings: [
    { id: 'SCAN-1', unexplained: false, title: 'The title of the file', problem: 'The problem of the file.', cases: [], diagram: null, checked: 'The check of the file.', kind: null, action: 'The action of the file.', unconfirmed: null, fix: null, ask: null },
    { id: 'SCAN-2', unexplained: true, reason: 'the reason of the file.' },
  ],
  left: null,
  refuted: null,
  notExamined: null,
  risk: null,
  short: { change: null, look: null, risk: null, findings: [], accepted: [] },
  ...change,
});

/** `answer` in a file of the directory `name` of `box`, by its path. */
function answerFile(box: ReviewSandbox, name: string, answer: Record<string, unknown>): string {
  const directory = join(box.directory, name);
  mkdirSync(directory);
  const path = join(directory, writerKeptAnswerFileName);
  writeFileSync(path, JSON.stringify(answer));
  return path;
}

/** The refusal of `act`, which must say `message`. */
const refuses = (act: () => unknown, message: RegExp): void => {
  assert.throws(act, (error: unknown) => error instanceof ReplayRefusedError && message.test(error.message), message.source);
};

describe('form-of', { timeout: 900_000, concurrency: sandboxConcurrency }, () => {
  it('gives each form of a run with requests, with the 2 counts of each text, and the text of the post in the recorded form', async (t) => {
    const { box, runId, body, comments } = await postedRun(t, 'requests');
    const ledger = readFileSync(join(box.checkpoint.root, ledgerFileName));

    const requests = formOf(box, 'requests');
    assert.deepEqual([requests.runId, requests.recorded, requests.given, requests.notes], [runId, 'requests', 'requests', []]);
    assert.deepEqual(requests.compared, { places: [], difference: null, onlyPlaceMarks: false });
    assert.deepEqual(requests.texts.map(({ name, text }) => [name, text]), [
      ['the body', body],
      ['the comment of finding 1 (SCAN-1) on src/a.ts:2', comments[0]!.body],
      ['the comment of finding 2 (SCAN-2) on src/b.ts:1', comments[1]!.body],
    ]);
    for (const { text, characters, inView } of requests.texts) assert.deepEqual([characters, inView], [text.length, textInView(text).length]);

    const report = formOf(box, 'report');
    assert.deepEqual([report.recorded, report.given, report.compared], ['requests', 'report', null], 'the other form has no text of the post to compare');
    assert.match(report.texts[0]!.text, /^## deep-review's review of this pull request\n/);
    assert.ok(report.texts[0]!.inView < report.texts[0]!.characters, 'the form report has parts in folds');

    assert.deepEqual(readFileSync(join(box.checkpoint.root, ledgerFileName)), ledger, 'the script appends nothing');
  });

  for (const form of ['report', 'requests'] as const) {
    it(`gives the text of the post in the form ${form} for a finding on a line that the change does not edit`, async (t) => {
      const { box, body, comments } = await postedRun(t, form, contextScript);
      const result = formOf(box, form);
      assert.equal(comments[0]!.line, 7);
      assert.match(comments[0]!.body, /does not change this line|not changed by this pull request/, 'the comment says that the pull request does not change its line');
      assert.deepEqual(result.compared, { places: [], difference: null, onlyPlaceMarks: false });
      assert.deepEqual(result.texts.map(({ text }) => text), [body, ...comments.map((comment) => comment.body)]);
    });
  }

  it('prints the forms, the counts, the comparison and the texts, or writes the texts to files, as scripts/form-of.ts runs it', async (t) => {
    const { box, runId, body } = await postedRun(t, 'requests');
    const run = (...args: string[]) => spawnSync(process.execPath, [script, '--checkpoint', box.checkpoint.root, '--run', runId.slice(0, 8), ...args], { encoding: 'utf8' });
    const printed = run('--form', 'requests');
    assert.equal(printed.status, 0, printed.stderr);
    const lines = printed.stdout.split('\n');
    assert.deepEqual(lines.slice(0, 2), [
      `Run ${runId}. The recorded form: requests. The given form: requests.`,
      `The body: ${body.length.toLocaleString('en').replace(',', '')} characters, ${String(textInView(body).length)} in view.`,
    ]);
    assert.ok(lines.includes('Each finding has the recorded place.') && lines.includes('The text is the same as the text of the post.'), printed.stdout);
    assert.ok(printed.stdout.includes(`--- The body ---\n${body}\n--- The end of the body ---`));

    const output = join(box.directory, 'text');
    const written = run('--form', 'requests', '--tree', box.repo, '--output', output);
    assert.equal(written.status, 0, written.stderr);
    assert.ok(!written.stdout.includes('--- The body ---'), written.stdout);
    assert.deepEqual(readdirSync(output).sort(), ['body.md', 'comment-1-SCAN-1.md', 'comment-2-SCAN-2.md']);
    assert.equal(readFileSync(join(output, 'body.md'), 'utf8'), body);
    const again = run('--form', 'requests', '--output', output);
    assert.equal(again.status, 1);
    assert.match(again.stderr, /is not empty/);
  });

  it('says that a commit in the reason of the core has no link only in the form report, which shows that reason', async (t) => {
    const { box } = await postedRun(t, 'requests');
    const absent = join(box.directory, 'absent');
    assert.deepEqual(formOf(box, 'report', { tree: null }).notes, ['With no --tree, a commit in the reason of the core is code with no link.']);
    const [unread, ...rest] = formOf(box, 'report', { tree: absent }).notes;
    assert.ok(unread!.startsWith(`Git could not read the commits of the change in ${absent}, so a commit in the reason of the core is code with no link: `), String(unread));
    assert.deepEqual(rest, []);
    assert.deepEqual(formOf(box, 'report').notes, []);
    // The form `requests` has the same texts with and without the clone, so it warns of nothing.
    const { texts } = formOf(box, 'requests');
    for (const tree of [null, absent]) {
      const requests = formOf(box, 'requests', { tree });
      assert.deepEqual([requests.notes, requests.texts], [[], texts]);
    }
  });

  it('prints the first difference from the post, and each place that differs', async (t) => {
    const { box, runId } = await postedRun(t, 'requests');
    // The same run as another engine would have posted it: one line of its body and one place are others.
    const created = box.checkpoint.createRun({ worktree: box.repo });
    const events = box.checkpoint.ledger.events(runId).slice(1).map((row) => {
      const payload = JSON.parse(row.payload.replaceAll(runId, created.id)) as Record<string, unknown>;
      if (row.kind === 'publish.posted') return { kind: row.kind, version: row.version, payload: { ...payload, comments: (payload.comments as { finding: string }[]).filter((comment) => comment.finding !== 'SCAN-2') } };
      if (row.kind !== 'publish.prepared') return { kind: row.kind, version: row.version, payload };
      const input = JSON.parse(box.checkpoint.evidence.read(payload.payload as Parameters<typeof box.checkpoint.evidence.read>[0]).toString('utf8').replaceAll(runId, created.id)) as { body: string; comments: unknown[] };
      const [first, second, ...rest] = input.body.split('\n');
      const changed = { ...input, body: [first, second, 'Another line.', ...rest].join('\n') };
      return { kind: row.kind, version: row.version, payload: { ...payload, payload: box.checkpoint.evidence.put(JSON.stringify(changed)), places: (payload.places as { finding: string }[]).map((place) => (place.finding === 'SCAN-2' ? { ...place, place: 'body', reason: 'outside-the-diff' } : place)) } };
    });
    const copied = box.checkpoint.append(created.id, created.lastSequence, events).id;
    const result = formOf(box, 'requests', { run: copied });
    assert.deepEqual(result.compared!.places, ['The place of SCAN-2 is line (on-the-diff), and the record has body (outside-the-diff).']);
    const lines = formOfLines(result, null);
    const at = lines.indexOf('The first difference from the text of the post is in line 3 of the body.');
    assert.ok(at > 0, lines.slice(0, 10).join('\n'));
    assert.equal(lines[at + 1], '- The post: "Another line."');
    assert.match(lines[at + 2]!, /^- This text: "/);
  });

  for (const place of ['in the worktree', 'outside the worktree'] as const) {
    it(`finds no difference from the post when only the marks of local paths differ, from a copy of the ledger, for a git directory ${place}`, async (t) => {
      const elsewhere = temporaryDirectory(t, 'deep-review-form-of-');
      const engine = join(elsewhere, 'engine');
      const { box, runId, comments } = await postedRun(t, 'requests', (made) => {
        const common = join(place === 'in the worktree' ? made.repo : elsewhere, '.git');
        return detailScript(`reads ${join(common, 'config')} and ${join(common, 'deep-review-checkpoint', 'ledger.sqlite')} and ${join(engine, 'cli.js')} for ${join(made.repo, 'src', 'a.ts')}.`);
      }, { engineEntry: join(engine, 'cli.js'), ...(place === 'in the worktree' ? {} : { gitCommon: join(elsewhere, '.git') }) });
      assert.match(comments[0]!.body, /<git>.*<engine>.* for src/, comments[0]!.body);

      // A copy next to the worktree, whose directory is no git directory though it holds the worktree.
      const copy = join(box.directory, 'deep-review-checkpoint');
      cpSync(box.checkpoint.root, copy, { recursive: true });
      const result = formOf(box, 'requests', { checkpoint: copy, run: runId });
      assert.deepEqual(result.compared, { places: [], difference: null, onlyPlaceMarks: true });
      const { text } = result.texts[1]!;
      assert.match(text, /<local path>.* for src/, 'the printed text is the rendered one, and a path of the worktree stays a path from its root');
      assert.ok(!text.includes(box.directory) && !text.includes(elsewhere), text);
      const lines = formOfLines(result, null);
      assert.ok(lines.some((line) => line.startsWith('The text differs from the text of the post only in the marks of local paths, because ')), lines.slice(0, 8).join('\n'));
      assert.ok(!lines.includes('The text is the same as the text of the post.'));
    });
  }

  it('reads each text of the writer from the file of --answer, also for a finding whose text the recorded explanation dropped', async (t) => {
    const { box } = await postedRun(t, 'report', failedWriterScript);
    const { explanation } = box.run();
    assert.ok(explanation!.dropped.some((part) => part.part === 'finding' && part.finding === 'SCAN-1'), 'the record drops the text of SCAN-1');
    const [, first, second] = formOf(box, 'requests', { answer: answerFile(box, 'kept', keptAnswer()) }).texts.map(({ text }) => text) as [string, string, string];
    assert.ok(first.includes('The problem of the file.'), first);
    assert.ok(!first.includes('Recorded during the review:'), first);
    assert.match(second, /deep-review cannot explain this from the code: the reason of the file\.\n\nRecorded during the review:/);

    // A finding that the file does not hold has only the recorded words.
    const [, , absent] = formOf(box, 'requests', { answer: answerFile(box, 'part', keptAnswer({ findings: [] })) }).texts.map(({ text }) => text) as [string, string, string];
    assert.ok(absent.includes('Recorded during the review:') && !absent.includes('cannot explain this'), absent);
  });

  it('gives the review as it was posted for a run with requests whose writer gave no answer, and compares no text of --answer with the post', async (t) => {
    const { box, body, comments } = await postedRun(t, 'requests', failedWriterScript);
    assert.equal(box.run().explanation!.answer, null, 'the record has no answer of the writer');
    const result = formOf(box, 'requests');
    assert.deepEqual([result.recorded, result.given, result.compared], ['requests', 'requests', { places: [], difference: null, onlyPlaceMarks: false }]);
    assert.deepEqual(result.texts.map(({ text }) => text), [body, ...comments.map((comment) => comment.body)]);
    assert.ok(comments[0]!.body.includes('Recorded during the review:'), comments[0]!.body);

    const answered = formOf(box, 'requests', { answer: answerFile(box, 'kept', keptAnswer()) });
    assert.equal(answered.compared, null, 'the post did not use the answer of the file');
    assert.ok(answered.texts[1]!.text.includes('The problem of the file.'), answered.texts[1]!.text);
  });

  it('refuses --answer for a run whose record has an answer of version 6', async (t) => {
    const { box } = await postedRun(t, 'requests');
    refuses(() => formOf(box, 'requests', { answer: answerFile(box, 'kept', keptAnswer()) }), /has an answer of version 6 in its record.*--answer has no use/);
  });

  it('refuses a kept answer whose facts name another run, also when each id is common, and one that names a finding that the run did not rank in any part', async (t) => {
    const { box, runId } = await postedRun(t, 'report');
    const withFacts = (name: string, facts: string): string => {
      const path = answerFile(box, name, keptAnswer());
      writeFileSync(join(box.directory, name, writerFactsFileName), facts);
      return path;
    };
    const other = '00000000-0000-4000-8000-000000000000';
    refuses(() => formOf(box, 'requests', { answer: withFacts('other', JSON.stringify({ run: other })) }), new RegExp(`holds a replay of run ${other}, not of run ${runId}`));
    refuses(() => formOf(box, 'requests', { answer: withFacts('no-json', '{') }), /facts\.json is not JSON/);
    refuses(() => formOf(box, 'requests', { answer: withFacts('no-facts', '[]') }), /facts\.json is not the facts of a replay of the writer/);
    // The facts of this run, facts that name no run, and no facts, as for a file that a person copied alone.
    for (const answer of [withFacts('same', JSON.stringify({ run: runId })), withFacts('no-run', '{}'), answerFile(box, 'alone', keptAnswer())]) assert.equal(formOf(box, 'requests', { answer }).texts.length, 3);

    const short = keptAnswer().short as Record<string, unknown>;
    const parts = {
      findings: keptAnswer({ findings: [{ id: 'SCAN-9', unexplained: true, reason: 'the reason.' }] }),
      'short-findings': keptAnswer({ short: { ...short, findings: [{ id: 'SCAN-9', title: 'A title', problem: 'A problem.', unconfirmed: null, fix: null, ask: null }] } }),
      'short-accepted': keptAnswer({ short: { ...short, accepted: [{ id: 'SCAN-9', text: 'A text.' }] } }),
    };
    for (const [name, answer] of Object.entries(parts)) refuses(() => formOf(box, 'requests', { answer: answerFile(box, name, answer) }), /explains SCAN-9, which run .* did not rank/);
  });

  it('refuses the form requests for a run that no replay of the writer can ask for the short texts, with no advice to replay it', async (t) => {
    // The posted run of the golden fixtures that was configured for version 1 of the writer's answer.
    const checkpoint = join(temporaryDirectory(t, 'deep-review-form-of-'), 'checkpoint');
    cpSync(resolve(import.meta.dirname, '../fixtures/checkpoints/schema-1-34'), checkpoint, { recursive: true });
    const run = '00000000-0000-4000-8000-000000000017';
    for (const answer of [null, join(checkpoint, 'absent.json')]) {
      assert.throws(() => formOfRecorded({ checkpoint, run, form: 'requests', tree: null, answer, output: null, environment: {} }), (error: unknown) => {
        assert.ok(error instanceof ReplayRefusedError);
        assert.match(error.message, /configured for the writer's answer of version 1, .*cannot give it an answer of version 6.*only the form report/);
        assert.doesNotMatch(error.message, /--version 6/);
        return true;
      });
    }
    // The replay of the writer refuses that version for the same run, before it reads its tree.
    await assert.rejects(replayWriter({ checkpoint, run, tree: checkpoint, output: join(checkpoint, 'replayed'), version: 6, runtime: 'claude', executable: process.execPath, rolesRoot: resolve(import.meta.dirname, '../../roles'), engine: '0.0.0-test', log: () => {} }), /asks it for version 1 or 4, not for version 6/);
    assert.deepEqual([1, 2, 3, 4, 5, 6].map((version) => replayVersionsOf(version as ExplanationVersion).includes(6)), [false, false, false, false, true, true]);
  });

  it('refuses a form that is no value of the setting, and a run with no posted review', async (t) => {
    const { box } = await minorRun(t, {});
    refuses(() => formOf(box, 'all'), /--form takes report or requests; not "all"/);
    refuses(() => formOf(box, 'report'), /has no posted review to read/);
  });

  it('counts as in view what no fold holds, a fold in a fold included, and reads no tag that a line names in code', () => {
    assert.equal(textInView('one\n<details><summary>two</summary>\n\n<details><summary>three</summary>\n\nfour\n\n</details>\n\nfive\n\n</details>\nsix'), 'one\n\nsix');
    assert.equal(textInView('a line with `<details>` in code\nand another'), 'a line with `<details>` in code\nand another');
    assert.equal(textInView('  <details><summary>in a list</summary>\n\n  text\n\n  </details>\nafter'), '\nafter');
  });
});

// Alone and after the tests above, as the other replays of a worker: its worker starts as a real process, whose version check has a time limit that a busy machine can pass.
describe('form-of with the kept answer of a replay of the writer', { timeout: 900_000 }, () => {
  it('gives the text of the post for a run with report, and refuses the form requests until a replay of the writer gave the short texts', async (t) => {
    const { box, runId, body, comments } = await postedRun(t, 'report');
    const report = formOf(box, 'report');
    assert.deepEqual(report.compared, { places: [], difference: null, onlyPlaceMarks: false });
    assert.deepEqual(report.texts.map(({ text }) => text), [body, ...comments.map((comment) => comment.body)]);
    refuses(() => formOf(box, 'requests'), /has no answer of version 6 in its record.*--version 6.*--answer/);

    const output = join(box.directory, 'replayed');
    await replayWriter({ checkpoint: box.checkpoint.root, run: runId, tree: box.repo, output, version: 6, runtime: 'claude', executable: process.execPath, executableArgs: [fakeClaude], rolesRoot: box.rolesRoot, engine: '0.0.0-test', log: () => {}, environment: { ...baseEnvironment, FAKE_SCRIPT: box.scriptFile }, scratchRoot: box.scratchRoot });
    const requests = formOf(box, 'requests', { answer: join(output, writerKeptAnswerFileName) });
    assert.deepEqual([requests.recorded, requests.given, requests.compared], ['report', 'requests', null]);
    assert.ok(requests.texts[0]!.text.startsWith('## deep-review: 1 minor fix, 1 open question\n'), requests.texts[0]!.text);
    assert.ok(requests.texts[0]!.text.includes('This is the short text of the change.'), requests.texts[0]!.text);
    assert.equal(requests.texts.length, 3);

    // A file that is not the kept answer of this run is no answer for it, and a file that no form reads is refused.
    refuses(() => formOf(box, 'requests', { answer: join(output, writerAnswerFileName) }), /is not a kept answer of version 6/);
    refuses(() => formOf(box, 'requests', { answer: join(output, 'absent.json') }), /--answer names no file/);
    refuses(() => formOf(box, 'report', { answer: join(output, writerKeptAnswerFileName) }), /--answer is for the form requests/);
    const other = JSON.parse(readFileSync(join(output, writerKeptAnswerFileName), 'utf8')) as { findings: Record<string, unknown>[] };
    writeFileSync(join(box.directory, 'other.json'), JSON.stringify({ ...other, findings: other.findings.map((finding) => ({ ...finding, id: 'SCAN-9' })) }));
    refuses(() => formOf(box, 'requests', { answer: join(box.directory, 'other.json') }), /explains SCAN-9, which run .* did not rank/);
  });
});
