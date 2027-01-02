import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { briefOf } from '../../src/review/brief.ts';
import type { RelatedEntry } from '../../src/checkpoint/events.ts';
import { emptyRelatedState, type RelatedState } from '../../src/checkpoint/related-state.ts';
import { relatedGapFacts } from '../../src/related/gaps.ts';
import { relatedReportSection } from '../../src/related/report.ts';
import { namedCauses, relatedPermissions, resolvedCauses, visibilities } from '../../src/review/vocabulary.ts';
import { briefJson, relatedJson, briefJsonV1, briefJsonV2, briefJsonV3, briefJsonV4, briefJsonV5, briefJsonV6, briefJsonV7, briefJsonV8, briefJsonV10, briefJsonV11, briefJsonV12, gapKinds, gapKindsV1, gapKindsV2, notReadCausesV11, relatedPermissionsV11, visibilitiesV11, type BriefJsonV4, type BriefJsonV5 } from '../../src/review/brief-json.ts';
import { asV11, jsonOf } from '../helpers/brief-json.ts';
import { answeredRun, checkedRun, onBranch } from '../helpers/base-checks-history.ts';
import { answer, answerableDecisions, assessedReported, assessment, assessorFails, changeReading, decidedFixRun, readOnlyReported } from '../helpers/review-history.ts';

const local = { copy: '/repo/.git/deep-review-checkpoint/reports/2026-09-27-run-1.md', record: '/repo/.git/deep-review-checkpoint/artifacts/abc', repository: '/repo', store: '/repo/.git/deep-review-checkpoint/artifacts', continueCommand: null };

/** A run that fixed, whose fixer reported a stale document, which no step of this older run brought in line. */
const leftStale = (): RunState => {
  const state = decidedFixRun().fold();
  const fix = state.review!.fix!;
  const answers = { ...fix.answers, fixes: { 'c1-1': { ...fix.answers.fixes['c1-1']!, drift: [{ file: 'docs/a.md', what: 'parse throws on a null' }] } } };
  return { ...state, review: { ...state.review!, fix: { ...fix, answers } } };
};

/** A run whose lint failed before and after the fixes and passes on the base, and whose test failed after an answer pass. */
const onTheBase = (): RunState => onBranch(answeredRun(checkedRun({ before: { lint: 'failed' }, after: { lint: 'failed' }, base: [['build', 'passed'], ['lint', 'passed']] }), { test: 'failed', lint: 'failed' }));

/** Runs of each shape the brief covers: read-only with a question and a departure, answered, fixed, deferred, with the triage's account, with a document left out of date, and with a check on the base. */
const runs = (): [string, RunState][] => {
  const readOnly = readOnlyReported(answerableDecisions()).fold();
  return [
    ['a run that only reviewed', readOnly],
    ['an answered run', readOnlyReported(answerableDecisions()).add('answer.recorded', answer('SWEEP-1', 1)).add('answer.recorded', answer('RIPPLE-1', 'accept')).fold()],
    ['a run that fixed', decidedFixRun().fold()],
    ['a fix it deferred', decidedFixRun(answerableDecisions(), 'deferred').fold()],
    ['a run with the triage\'s account', { ...readOnly, review: { ...readOnly.review!, change: { kind: 'given', reading: changeReading as never } } }],
    ['a run that left a document out of date', leftStale()],
    ['a run with a check on the base', onTheBase()],
  ];
};

/** Version 4 of the JSON form as the engine before version 5 wrote it, for a run that only reviewed, a run that fixed, and a run with a check on the base: the outputs the versions before it are held to. */
const v4Samples = JSON.parse(readFileSync(resolve(import.meta.dirname, '../fixtures/brief-json/v4.json'), 'utf8')) as Record<string, BriefJsonV4>;

/** Version 5 as the engine before version 6 wrote it, for a run that only reviewed and whose triage judged the two conditions, a run that fixed, and a run with a check on the base. */
const v5Samples = JSON.parse(readFileSync(resolve(import.meta.dirname, '../fixtures/brief-json/v5.json'), 'utf8')) as Record<string, BriefJsonV5>;

/** Version 3 of the JSON form as an engine before version 4 wrote it, from a version 4 output: the headline less its checks, each check with `after` in place of what version 4 says of it, and no validation. */
const asV3 = (json: BriefJsonV4): Record<string, unknown> => {
  const without = (record: object, key: string): Record<string, unknown> => Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));
  const checks = json.changed.checks.map((check) => ({ kind: check.kind, before: check.before, after: check.last?.outcome ?? null }));
  return { ...json, version: 3, headline: without(json.headline, 'checks'), changed: { ...without(json.changed, 'validation'), checks } };
};

/** Version 2 of the JSON form as an engine before version 3 wrote it, from a version 3 output: the same fields less `notShown`, and the change less its `beforeEdits`. */
const asV2 = (json: Record<string, unknown>): Record<string, unknown> => {
  const change = json.change === null ? null : Object.fromEntries(Object.entries(json.change as Record<string, unknown>).filter(([key]) => key !== 'beforeEdits'));
  return { ...Object.fromEntries(Object.entries(json).filter(([key]) => key !== 'notShown')), change, version: 2 };
};

describe('briefJson (R13, TD8 of the report for the person; R16, TD8 of the brief of a run)', () => {
  for (const [name, state] of runs()) {
    it(`matches version 12 of its schema for ${name}`, () => {
      const json = jsonOf(state, local);
      const parsed = briefJsonV12.safeParse(json);
      assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
      assert.deepEqual(JSON.parse(JSON.stringify(json)), json, 'it is plain JSON, with nothing lost in a round trip');
    });
  }

  it('keeps the names of its fields, which a program reads, and those that version 4 kept', () => {
    const json = jsonOf(runs()[4]![1], local);
    assert.deepEqual(Object.keys(json), ['version', 'run', 'title', 'changeState', 'change', 'risk', 'conditions', 'status', 'findings', 'valuer', 'needs', 'needsLine', 'checks', 'baseChecks', 'base', 'fixes', 'notExamined', 'leftAs', 'questions', 'departures', 'documents', 'local', 'notShown', 'unmatchedJudgments', 'related']);
    assert.equal(json.related, null, 'a run that skips the phase related has none');
    assert.equal(json.version, 12);
    assert.deepEqual(Object.keys(json.change!), ['what', 'why', 'whyFrom', 'restsOn', 'beforeEdits'], 'the change holds no condition');
    assert.deepEqual(Object.keys(json.questions[0]!), ['id', 'finding', 'question', 'default', 'defaultApplied', 'choice', 'options', 'lookedIn', 'grounds', 'answer', 'command']);
    assert.deepEqual(Object.keys(json.departures[0]!), ['id', 'rule', 'source', 'fact', 'fix', 'fate', 'review', 'accept', 'reject', 'finding']);
    assert.deepEqual(Object.keys(json.findings[0]!), ['number', 'id', 'merged', 'severity', 'verdict', 'status', 'summary', 'origin', 'demand', 'reviewValue']);
    assert.deepEqual(json.findings.map((finding) => [finding.number, finding.id, finding.merged]), [[1, 'RIPPLE-1', ['SWEEP-2']], [2, 'SWEEP-1', []]]);
    assert.deepEqual(json.local, local);
  });

  it('gives the related repositories of a run in their 6 parts: the context, the trees, the entries not read, the visibilities, the failure of the namer and the citations (R14 of a review that reads related repositories)', () => {
    const named = { workerId: '00000000-0000-4000-8000-000000000031', note: '', entries: [
      { repository: 'git.example.com/shop/billing-db', revision: { kind: 'tag' as const, name: 'v2.3.0' }, reason: 'ported', source: { kind: 'commit' as const, commit: 'c'.repeat(12), quote: 'Port close_month' }, state: 'accepted' as const, found: null },
      { repository: 'github.com/acme/api', revision: { kind: 'commit' as const, name: 'd'.repeat(40) }, reason: 'same fix', source: { kind: 'pull-request' as const, quote: 'acme/api' }, state: 'accepted' as const, found: null },
      { repository: 'gitlab.com/other/lib', revision: null, reason: 'a library', source: { kind: 'file' as const, path: 'docs/a.md', quote: 'other/lib' }, state: 'outside-list' as const, found: { base: true, change: true } },
      { repository: 'github.com/acme/web', revision: null, reason: 'r', source: { kind: 'file' as const, path: null, quote: 'q' }, state: 'no-source' as const, found: null },
      { repository: 'github.com/acme/gone', revision: { kind: 'branch' as const, name: 'main' }, reason: 'r', source: { kind: 'pull-request' as const, quote: 'acme/gone' }, state: 'accepted' as const, found: null },
    ] };
    const resolved = { fetches: [], entries: [
      { place: 1, commit: '1'.repeat(40), by: 'remote' as const, cause: null, detail: null },
      { place: 2, commit: 'd'.repeat(40), by: 'text' as const, cause: null, detail: null },
      { place: 5, commit: null, by: null, cause: 'unreachable' as const, detail: 'could not read from remote' },
    ] };
    const citation = { text: 'git.example.com/shop/billing-db@1111111:a.sql:3', repository: 'git.example.com/shop/billing-db', commit: '1111111', path: 'a.sql', line: 3, place: { kind: 'finding' as const, id: '1' }, result: 'no-line' as const };
    const related = relatedJson({ ...emptyRelatedState(['git.example.com/shop/billing-db', 'github.com/acme/**']), named, resolved, lost: [{ place: 2, phase: 'fixes', detail: 'the store has no commit', sequence: 90 }], citations: [citation] })!;
    assert.deepEqual(related.trees.map((tree) => [tree.place, tree.by, tree.unconfirmed, tree.source.kind === 'context' ? tree.source.path : tree.source.name, tree.lost?.phase ?? null]), [[1, 'remote', false, 'c'.repeat(12), null], [2, 'text', true, null, 'fixes']]);
    assert.deepEqual(related.notRead.map((entry) => [entry.place, entry.cause, entry.detail, entry.gap]), [[3, 'outside-list', null, true], [4, 'no-source', null, false], [5, 'unreachable', 'could not read from remote', true]]);
    assert.deepEqual([related.failure, related.citations], [null, [citation]]);
    assert.equal(relatedJson(null), null);
    const json = jsonOf(runs()[0]![1], local, [], { ...emptyRelatedState(['github.com/acme/**']), failure: 'the namer gave no JSON 2 times' });
    assert.deepEqual(json.related, { context: [], trees: [], notRead: [], repositories: [], failure: 'the namer gave no JSON 2 times', citations: [] });
    assert.equal(briefJsonV12.safeParse(json).success, true);
    assert.equal(briefJsonV12.safeParse({ ...json, related: { ...json.related, note: '' } }).success, false, 'the related part holds its 6 parts alone');
    const notRead = { place: 2, repository: 'github.com/acme/gone', revision: null, detail: 'the store has no commit', gap: true };
    assert.equal(briefJsonV12.safeParse({ ...json, related: { ...json.related, notRead: [{ ...notRead, cause: 'unreachable' }] } }).success, true);
    assert.equal(briefJsonV12.safeParse({ ...json, related: { ...json.related, notRead: [{ ...notRead, cause: 'lost' }] } }).success, false, 'a lost tree is a tree with its field lost, never an entry not read');
  });

  it('gives what permitted each tree, the 2 causes of a listed owner and each visibility as recorded, one of a refused repository included (R10, R11 of the related repositories of a listed owner)', () => {
    const source = { kind: 'pull-request' as const, quote: 'acme/api' };
    const entryOf = (repository: string, state: RelatedEntry['state'], tag = 'v1'): RelatedEntry => ({ repository, revision: { kind: 'tag', name: tag }, reason: 'r', source, state, found: null });
    const repositories = [
      { repository: 'github.com/shop/api', visibility: 'public' as const, detail: null },
      { repository: 'github.com/shop/secret', visibility: 'private' as const, detail: null },
      { repository: 'github.com/shop/gone', visibility: null, detail: 'GitHub answered with status 404' },
    ];
    const state: RelatedState = {
      ...emptyRelatedState(['github.com/acme/lib'], [], ['github.com/shop']),
      named: { workerId: '00000000-0000-4000-8000-000000000031', note: '', entries: [entryOf('github.com/acme/lib', 'accepted'), entryOf('github.com/shop/api', 'accepted'), entryOf('github.com/shop/secret', 'not-confirmed'), entryOf('github.com/shop/gone', 'not-confirmed'), entryOf('github.com/shop/api', 'accepted', 'v2')] },
      readers: { repositories, entries: [{ place: 2, state: 'accepted' }, { place: 3, state: 'not-confirmed' }, { place: 4, state: 'not-confirmed' }, { place: 5, state: 'accepted' }] },
      resolved: { fetches: [], entries: [{ place: 1, commit: '1'.repeat(40), by: 'remote', cause: null, detail: null }, { place: 2, commit: '2'.repeat(40), by: 'remote', cause: null, detail: null }, { place: 5, commit: null, by: null, cause: 'commit-not-confirmed', detail: 'GitHub answered with status 404' }] },
    };
    const json = jsonOf(runs()[0]![1], local, [], state);
    assert.deepEqual(json.related!.trees.map((tree) => [tree.place, tree.permittedBy]), [[1, 'exact'], [2, 'owner']]);
    assert.deepEqual(json.related!.notRead.map((entry) => [entry.place, entry.cause, entry.detail, entry.gap]), [[3, 'not-confirmed', null, true], [4, 'not-confirmed', null, true], [5, 'commit-not-confirmed', 'GitHub answered with status 404', true]]);
    assert.deepEqual(json.related!.repositories, repositories);
    assert.equal(briefJsonV12.safeParse(json).success, true);
    // Version 10 keeps its 11 causes, so an older program meets no cause that it does not know.
    const { context, trees, notRead, failure, citations } = json.related!;
    const older = (causes: readonly string[]) => ({ ...asV11(json), version: 10, related: { context, trees: trees.map(({ permittedBy: _permittedBy, ...tree }) => tree), notRead: causes.map((cause) => ({ ...notRead[0]!, cause })), failure, citations } });
    assert.equal(briefJsonV10.safeParse(older(['outside-list', 'timeout'])).success, true);
    for (const cause of ['not-confirmed', 'commit-not-confirmed']) assert.equal(briefJsonV10.safeParse(older([cause])).success, false, cause);
    assert.equal(briefJsonV10.safeParse(json).success, false, 'version 10 refuses version 12');
  });

  it('keeps the words of version 11 written out and equal to today\'s, so a new cause, permission or visibility is a new version', () => {
    assert.deepEqual([...notReadCausesV11], [...namedCauses, ...resolvedCauses]);
    assert.deepEqual([...relatedPermissionsV11], [...relatedPermissions]);
    assert.deepEqual([...visibilitiesV11], [...visibilities]);
    const related = briefJsonV11.shape.related.unwrap().shape;
    assert.deepEqual(related.notRead.element.shape.cause.options, notReadCausesV11);
    assert.deepEqual(related.trees.element.shape.permittedBy.options, relatedPermissionsV11);
    assert.deepEqual(related.repositories.element.shape.visibility.unwrap().options, visibilitiesV11);
  });

  it('agrees with the gaps and the report on whether each cause of an entry not read is a gap', () => {
    const repositoryOf = (cause: string): string => `github.com/acme/${cause}`;
    const entryOf = (state: RelatedEntry['state'], repository: string): RelatedEntry => ({ repository, revision: null, reason: 'r', source: { kind: 'pull-request', quote: 'q' }, state, found: null });
    const named = { workerId: '00000000-0000-4000-8000-000000000031', note: '', entries: [...namedCauses.map((cause) => entryOf(cause, repositoryOf(cause))), ...resolvedCauses.map((cause) => entryOf('accepted', repositoryOf(cause)))] };
    const resolved = { fetches: [], entries: resolvedCauses.map((cause, index) => ({ place: namedCauses.length + index + 1, commit: null, by: null, cause, detail: 'd' })) };
    const related: RelatedState = { ...emptyRelatedState(['github.com/acme/**']), named, resolved };
    const gapRepositories = new Set(relatedGapFacts(related).flatMap((gap) => (gap.form === 'entry' ? [gap.repository] : gap.form === 'list' ? gap.additions.map((addition) => addition.identity) : [])));
    const report = relatedReportSection(related, null)!.join('\n');
    const notRead = relatedJson(related)!.notRead;
    assert.deepEqual(notRead.map((entry) => entry.cause), [...namedCauses, ...resolvedCauses]);
    for (const entry of notRead) {
      assert.equal(gapRepositories.has(entry.repository), entry.gap, `the gaps and the flag agree on ${entry.cause}`);
      assert.equal(report.includes(`- ${entry.repository} at`), !entry.gap, `the report lists ${entry.cause} only when it is no gap`);
    }
    assert.deepEqual(notRead.filter((entry) => !entry.gap).map((entry) => entry.cause), ['malformed', 'no-source', 'duplicate', 'limit']);
  });

  it('gives each item of what needs you its rank, its condition, its finding or check and its lines, and the count line', () => {
    const json = jsonOf(runs()[0]![1], local);
    assert.deepEqual(json.needs.map((need) => [need.rank, need.condition, need.finding, need.check]), [[5, 'departure', 1, null], [6, 'question-other', 2, null], [8, 'uncommitted', null, null]]);
    assert.equal(json.needsLine, briefOf(runs()[0]![1]).needsLine);
    assert.deepEqual(Object.keys(json.status), ['kind', 'findings', 'fixed', 'againstRule', 'alreadyInTree', 'notFixed', 'questions', 'answered', 'left', 'toFix', 'committed', 'text']);
  });

  it('gives each check its results, what its base says, its fault, its meaning and who compared it', () => {
    const json = jsonOf(onTheBase(), local);
    for (const check of json.checks) assert.deepEqual(Object.keys(check), ['kind', 'before', 'last', 'base', 'fault', 'meaning', 'comparedBy'], check.kind);
    assert.deepEqual(json.checks.find((check) => check.kind === 'lint'), {
      kind: 'lint', before: 'failed', last: { outcome: 'failed', when: 'answers' },
      base: { commit: `2247b35e${'0'.repeat(32)}`, name: 'the merge base with origin/main', outcome: 'passed', reading: null, reason: null },
      fault: 'change-breaks', meaning: 'fails because of the change', comparedBy: 'engine',
    });
    assert.deepEqual(json.checks.find((check) => check.kind === 'test'), { kind: 'test', before: 'passed', last: { outcome: 'failed', when: 'answers' }, base: null, fault: 'edits', meaning: 'the edits of this run made it fail', comparedBy: null });
    assert.deepEqual(json.needs.filter((need) => need.check !== null).map((need) => [need.rank, need.check]), [[1, 'test'], [2, 'lint']]);
  });

  it('gives each fix the kinds of its validations and its patches, and a run that only reviewed what it would fix', () => {
    assert.deepEqual(jsonOf(decidedFixRun().fold(), local).fixes, [{ finding: 1, severity: 'major', plausible: false, againstRule: true, subject: 'fix: Guard the null', kinds: [], patches: [1] }]);
    assert.deepEqual(jsonOf(runs()[0]![1], local).fixes.map((fix) => [fix.finding, fix.patches]), [[1, []]]);
  });

  it('gives no field of a finding or of a fix that the version does not name, so a field the brief gains for a display does not reach it', () => {
    for (const state of [runs()[0]![1], decidedFixRun().fold()]) {
      const brief = briefOf(state);
      const wider = { ...brief, findings: brief.findings.map((finding) => ({ ...finding, shown: 'a mark' })), fixes: brief.fixes.map((fix) => ({ ...fix, shown: 'a mark' })) };
      const json = briefJson(wider, local, [], { ...state.review!, related: null });
      assert.deepEqual(Object.keys(json.findings[0]!), ['number', 'id', 'merged', 'severity', 'verdict', 'status', 'summary', 'origin', 'demand', 'reviewValue']);
      assert.deepEqual(Object.keys(json.fixes[0]!), ['finding', 'severity', 'plausible', 'againstRule', 'subject', 'kinds', 'patches']);
      assert.deepEqual(json, jsonOf(state, local));
    }
  });

  it('holds each document the run left out of date, with its facts and who reported each, and its reasons, and an item for it', () => {
    const json = jsonOf(leftStale(), local);
    assert.deepEqual(json.documents, [{ file: 'docs/a.md', facts: [{ what: 'parse throws on a null', by: 'a fixer' }], reasons: [{ kind: 'not-run', text: 'The documentation step did not run: an engine before the documentation step configured this run.' }] }]);
    assert.deepEqual(json.needs.filter((need) => need.condition === 'document').map((need) => need.document), ['docs/a.md']);
    assert.deepEqual(jsonOf(runs()[0]![1], local).documents, [], 'a run that only reviewed left none');
  });

  it('marks the account written before the fixes and the answers of the run, as the text forms do (R5 of the questions in the chat)', () => {
    const fixed = decidedFixRun().fold();
    const account = { kind: 'given', reading: changeReading as never } as const;
    const marked = jsonOf({ ...fixed, review: { ...fixed.review!, change: account } }, local);
    assert.equal(marked.change?.beforeEdits, true, 'a fix run with an applied fix');
    assert.equal(jsonOf(runs()[4]![1], local).change?.beforeEdits, false, 'a run that only reviewed');
    assert.equal(briefJsonV12.safeParse({ ...marked, change: { ...marked.change, beforeEdits: undefined } }).success, false, 'version 12 holds the mark');
  });

  it('gives no change, and says why, for a run whose triage recorded none', () => {
    const json = jsonOf(runs()[0]![1], local);
    assert.equal(json.change, null);
    assert.equal(json.changeState, 'unrecorded');
  });

  it('names each later run that report passed over, with its id and why it has no report', () => {
    const notShown = [{ run: '171fd810-0000-4000-8000-000000000000', state: 'was abandoned: wrong scope' }, { run: '9f8e7d6c-0000-4000-8000-000000000000', state: 'is in progress' }];
    const json = jsonOf(runs()[0]![1], local, notShown);
    assert.deepEqual(json.notShown, notShown);
    assert.notEqual(json.notShown[0], notShown[0], 'a copy, not the caller\'s object');
    assert.deepEqual(jsonOf(runs()[0]![1], local).notShown, [], 'none when report passed over no run');
    assert.equal(briefJsonV12.safeParse({ ...json, notShown: [{ run: 'r' }] }).success, false, 'each run has its state');
  });

  it('refuses a field the version does not hold, so a change of the shape is a new version', () => {
    const json = jsonOf(runs()[0]![1], local);
    assert.equal(briefJsonV12.safeParse({ ...json, extra: true }).success, false);
    assert.equal(briefJsonV12.safeParse({ ...json, headline: v4Samples['read-only']!.headline }).success, false, 'version 12 holds no headline');
    assert.equal(briefJsonV12.safeParse({ ...json, version: 8 }).success, false);
    assert.equal(briefJsonV12.safeParse({ ...json, risk: { ...json.risk, extra: true } }).success, false, 'nor a field the risk does not hold');
    const v11 = asV11(json);
    assert.equal(briefJsonV11.safeParse(json).success, false, 'version 11 refuses version 12');
    assert.equal(briefJsonV12.safeParse(v11).success, false, 'version 12 refuses version 11, which is version 12 less the review values');
    assert.equal(briefJsonV8.safeParse(v11).success, false, 'version 8 refuses version 11');
    const v8 = { ...(Object.fromEntries(Object.entries(v11).filter(([name]) => name !== 'related')) as Omit<typeof v11, 'related'>), version: 8 };
    assert.equal(briefJsonV8.safeParse(v8).success, true, 'version 8 is version 11 less the related repositories');
    assert.equal(briefJsonV12.safeParse(v8).success, false, 'version 12 refuses version 8');
    assert.equal(briefJsonV7.safeParse(v8).success, false, 'version 7 refuses version 8');
    const v7 = { ...Object.fromEntries(Object.entries(v8).filter(([name]) => name !== 'unmatchedJudgments')), version: 7, findings: v8.findings.map(({ demand: _demand, origin, ...finding }) => ({ ...finding, origin: origin === null ? null : Object.fromEntries(Object.entries(origin).filter(([name]) => name !== 'carried')) })) };
    assert.equal(briefJsonV7.safeParse(v7).success, true, 'version 7 is version 8 less the demand, the carried origin and the judgments not matched');
    assert.equal(briefJsonV8.safeParse(v7).success, false, 'version 8 refuses version 7');
    assert.equal(briefJsonV6.safeParse(v8).success, false, 'version 6 refuses version 8');
    const v6 = { ...v7, version: 6, findings: v7.findings.map(({ origin: _origin, ...finding }) => finding) };
    assert.equal(briefJsonV6.safeParse(v6).success, true, 'version 6 is version 7 less the origin of each finding');
    assert.equal(briefJsonV7.safeParse(v6).success, false, 'version 7 refuses version 6');
  });

  it('keeps version 5 as it was, for the outputs an engine before version 6 wrote, its change with the two conditions', () => {
    for (const [name, json] of Object.entries(v5Samples)) {
      assert.equal(briefJsonV5.safeParse(json).success, true, name);
      assert.equal(briefJsonV6.safeParse(json).success, false, `${name}: version 6 refuses version 5`);
      assert.equal(briefJsonV5.safeParse({ ...json, risk: { state: 'older' } }).success, false, `${name}: version 5 holds no risk`);
    }
    assert.equal(v5Samples['read-only']!.change?.publicInterface.holds, true);
    assert.equal(briefJsonV4.safeParse(v5Samples['read-only']).success, false, 'version 4 refuses version 5');
  });

  it('gives the risk and the conditions of each state apart from the change, with deep-review\'s grades and the person\'s grade apart (R12, TD8 of the risk of a change)', () => {
    const graded = assessedReported().add('risk.graded', { grade: 'high', note: 'readers elsewhere' });
    const json = jsonOf(graded.fold(), local);
    assert.deepEqual(json.risk, {
      state: 'assessed', grade: 'medium', worstCase: 'high', summary: assessment('').summary, reasons: assessment('').reasons, unconfirmed: assessment('').unconfirmed,
      person: { grade: 'high', note: 'readers elsewhere', at: graded.events.at(-1)!.recordedAt },
    });
    assert.deepEqual(json.conditions, { state: 'judged', judge: 'assessor', publicInterface: assessment('').publicInterface, wideEffect: assessment('').wideEffect });
    const failed = jsonOf(assessedReported(assessorFails).add('risk.graded', { grade: 'low', note: null }).fold(), local);
    assert.deepEqual([failed.risk.state, failed.risk.state === 'failed' ? failed.risk.person?.grade : null, failed.conditions], ['failed', 'low', { state: 'unjudged', why: 'assessment-failed' }]);
    const older = jsonOf(runs()[4]![1], local);
    assert.deepEqual([older.risk, older.conditions.state === 'judged' ? older.conditions.judge : null], [{ state: 'older' }, 'triage']);
    assert.deepEqual(jsonOf(runs()[0]![1], local).conditions, { state: 'unjudged', why: 'unrecorded' });
    for (const one of [json, failed, older]) assert.equal(briefJsonV12.safeParse(one).success, true);
  });

  it('keeps version 4 as it was, for the outputs an engine before version 5 wrote', () => {
    for (const [name, json] of Object.entries(v4Samples)) assert.equal(briefJsonV4.safeParse(json).success, true, name);
    const sample = v4Samples['on-the-base']!;
    assert.equal(briefJsonV4.safeParse({ ...sample, changed: { ...sample.changed, checks: sample.changed.checks.map((check) => ({ ...check, after: check.last?.outcome ?? null })) } }).success, false, 'version 4 holds no after');
    assert.equal(briefJsonV4.safeParse({ ...sample, documents: [{ file: 'a.md', facts: [], reasons: [{ kind: 'guessed', text: 't' }] }] }).success, false, 'a reason of no kind it knows');
    assert.equal(briefJsonV3.safeParse(sample).success, false, 'version 3 refuses version 4');
  });

  it('keeps version 3 as it was: version 4 less the count of the checks and the validation, each check with after', () => {
    for (const [name, sample] of Object.entries(v4Samples)) {
      const json = asV3(sample);
      assert.equal(briefJsonV3.safeParse(json).success, true, name);
      assert.equal(briefJsonV3.safeParse({ ...json, changed: { ...(json.changed as object), validation: { test: [], existing: [], static: [], limited: [], none: [] } } }).success, false, `${name}: version 3 holds no validation`);
    }
  });

  it('keeps version 2 as it was: version 3 less the runs report passed over', () => {
    for (const [name, sample] of Object.entries(v4Samples)) {
      const json = asV3(sample);
      assert.equal(briefJsonV2.safeParse(asV2(json)).success, true, name);
      assert.equal(briefJsonV2.safeParse({ ...asV2(json), notShown: [] }).success, false, `${name}: version 2 holds no notShown`);
    }
  });

  it('keeps version 1 as it was: its headline, no documents, and its frozen kinds of gaps, which leave out the documentation step\'s', () => {
    assert.deepEqual([...gapKindsV1], gapKinds.filter((kind) => kind !== 'documentation' && kind !== 'assessment' && kind !== 'related' && kind !== 'candidate-limit'));
    assert.deepEqual([...gapKindsV2], gapKinds.filter((kind) => kind !== 'assessment' && kind !== 'related' && kind !== 'candidate-limit'), 'versions 2 to 4 know no assessment that failed, no related repository and no search at its limit');
    const json = asV2(asV3(v4Samples['read-only']!)) as { headline: { questions: number; departures: number; text: string } };
    const withoutDocuments = Object.fromEntries(Object.entries(json).filter(([key]) => key !== 'documents'));
    const v1 = { ...withoutDocuments, version: 1, headline: { questions: json.headline.questions, departures: json.headline.departures, text: json.headline.text } };
    assert.equal(briefJsonV1.safeParse(v1).success, true);
    assert.equal(briefJsonV1.safeParse({ ...v1, notCovered: [{ kind: 'documentation', text: 'The documentation step did not run: its worker failed twice.' }] }).success, false, 'version 1 refuses the kind of gap version 2 added');
    assert.equal(briefJsonV1.safeParse(json).success, false, 'version 1 refuses version 2');
  });
});
