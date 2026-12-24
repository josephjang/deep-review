import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { RelatedContext } from '../../src/checkpoint/events.ts';
import { emptyRelatedState, type RelatedState } from '../../src/checkpoint/related-state.ts';
import { identityProblem } from '../../src/related/identity.ts';
import { sourceWords } from '../../src/related/scope.ts';
import { approvalOf } from '../../src/review/approval.ts';
import { briefJsonV9, briefJsonV12 } from '../../src/review/brief-json.ts';
import { briefChatForm, briefLineLimit, briefMarkdown, briefOf, chatLineLimit } from '../../src/review/brief.ts';
import { pullRequestWordTables } from '../../src/review/pull-request-words.ts';
import { renderReport } from '../../src/review/report.ts';
import { writerTask } from '../../src/review/writer-task.ts';
import { asV11, jsonOf } from '../helpers/brief-json.ts';
import { formOf, machine, paddedAnswer, pullRequestRun, withSettings } from '../helpers/pull-request-review.ts';
import { ReviewSandbox } from '../helpers/review-sandbox.ts';
import { guidelines, identity, policyQuote } from '../helpers/related-sandbox.ts';
import { approvingPullRequest, leftAlone, lowRisk, reference, reportInput, worker } from '../helpers/review-history.ts';

const success: RelatedContext = {
  position: 1, repository: guidelines, commit: 'a'.repeat(40), by: 'local', from: 'store',
  startedAt: '2026-12-12T00:00:00Z', endedAt: '2026-12-12T00:00:01Z',
  documents: [{ path: 'rules/db|v2.md', blob: reference('a', 200) }], cause: null, detail: null,
};
const failed = (position: number): RelatedContext => ({
  ...success, position, repository: 'docs/team' + String(position), documents: [],
  commit: null, by: null, from: null, cause: 'unresolved', detail: 'The remote gave no default HEAD',
});
const named = {
  workerId: worker(31), note: '', entries: [{
    repository: identity, revision: null, reason: 'Check the\noriginal.', found: null, state: 'accepted' as const,
    source: { kind: 'context' as const, document: 'C1D1', quote: policyQuote },
  }],
};
const selected: RelatedState = {
  ...emptyRelatedState([identity], [guidelines]), context: [success], named,
  resolved: { entries: [{ place: 1, commit: 'b'.repeat(40), by: 'remote', cause: null, detail: null }], fetches: [] },
};
const allFailed = { ...selected, context: [1, 2, 3, 4, 5].map(failed), named: null, failure: 'No valid answer', resolved: null };
const local = { copy: null, record: 'record', repository: 'repository', store: 'store', continueCommand: null };

function run(related: RelatedState, language = 'en') {
  const state = withSettings(pullRequestRun(), { 'review.language': language }, { 'review.language': 'repository' }).fold();
  return { ...state, review: { ...state.review!, related } };
}

describe('selection evidence and coverage', () => {
  it('renders context identities literally in successful and failed coverage rows', () => {
    for (const repository of ['docs/__guidelines__', 'docs/_guidelines_', 'git.example.com/team/~~guidelines~~']) {
      assert.equal(identityProblem(repository), null);
      for (const context of [success, failed(1)]) {
        const related = { ...selected, context: [{ ...context, repository }] };
        const report = renderReport(run(related), reportInput);
        assert.ok(report.includes('| `' + repository + '` |'), report);
      }
    }
  });

  it('keeps the exact failed identity and the repair action in coverage, with Markdown delimiters only for display', () => {
    const repository = 'docs/__guidelines__';
    const related = {
      ...emptyRelatedState([identity], [repository]), context: [{ ...failed(1), repository }],
      named: { ...named, entries: [] }, resolved: { entries: [], fetches: [] },
    };
    const state = run(related);
    const brief = briefOf(state);
    const text = 'The namer could not use guidelines from `docs/__guidelines__`. The remote gave no default HEAD. Check the default branch and git access to its HEAD. Start a new review after repair. Resuming keeps this failure.';
    for (const output of [briefMarkdown(brief).join('\n'), briefChatForm(brief).join('\n'), renderReport(state, reportInput)]) {
      assert.ok(output.includes(text), output);
    }
    const json = jsonOf(state, local, [], related);
    assert.equal(json.related!.context[0]!.repository, repository);
    assert.ok(json.notExamined.includes(text));
    for (const language of ['en', 'ko'] as const) {
      const body = formOf(run(related, language), null).body;
      assert.ok(body.includes('`docs/__guidelines__`'), body);
      assert.ok(body.includes(pullRequestWordTables[language].contextRepair));
    }
  });

  it('renders context identities literally in policy attribution', () => {
    const repository = 'docs/__guidelines__';
    assert.equal(identityProblem(repository), null);
    const related = { ...selected, context: [{ ...success, repository }] };
    assert.equal(sourceWords(named.entries[0]!.source, related), 'Policy `rules/db|v2.md` in `docs/__guidelines__` at ' + 'a'.repeat(40));
    assert.ok(renderReport(run(related), reportInput).includes('Policy `rules/db\\|v2.md` in `docs/__guidelines__` at '));
  });

  it('matches the coverage snapshots of the report, brief, public record and both pull request languages', () => {
    const snapshots = [];
    for (const related of [selected, { ...selected, named: { ...named, entries: [] }, resolved: { entries: [], fetches: [] } }, { ...selected, context: [success, failed(2)] }, allFailed]) {
      const state = run(related);
      const brief = briefOf(state);
      const json = jsonOf(state, local, [], related);
      briefJsonV12.parse(json);
      assert.doesNotMatch(JSON.stringify(json.related), /sha256|evidence|\.jsonl/);
      const report = renderReport(state, reportInput);
      assert.ok(briefMarkdown(brief).length <= briefLineLimit && briefChatForm(brief).length <= chatLineLimit);
      const reviews = ['en', 'ko'].map((language) => {
        const body = formOf(run(related, language), null).body;
        assert.ok(!body.includes(guidelines));
        return body.split('\n').filter((line) => /shop\/billing-db|docs\/team|related repository|관련 저장소/.test(line));
      });
      snapshots.push({
        report: report.split('### Related repositories\n')[1]!.split('\n##')[0]!.trim(),
        gaps: brief.notExamined.filter((gap) => gap.facts.kind === 'related').map((gap) => gap.text),
        json: json.related, reviews,
      });
    }
    const path = join(import.meta.dirname, '../fixtures/reports/context.json');
    assert.equal(JSON.stringify(snapshots, null, 2) + '\n', readFileSync(path, 'utf8'));
  });

  it('keeps both failures in the writer input and reader forms without requesting a permission already granted by the base', (t) => {
    const box = ReviewSandbox.forTest(t);
    const entry = named.entries[0]!;
    const related: RelatedState = {
      ...selected, permitted: ['git.example.com/shop/*'], context: [success, failed(2)],
      named: { ...named, entries: [
        { ...entry, state: 'needs-exact' },
        { ...entry, source: { kind: 'file', path: 'README.md', quote: policyQuote }, found: { base: true, change: false } },
      ] },
      resolved: { entries: [{ place: 2, commit: null, by: null, cause: 'timeout', detail: 'git timed out' }], fetches: [] },
    };
    const current = approvingPullRequest('clean', lowRisk, leftAlone).fold();
    const state = { ...current, review: { ...current.review!, related } };
    const task = writerTask(state, {
      worktree: box.repo, evidence: box.checkpoint.evidence, machine,
      commitMessages: { kind: 'read', messages: [], withTree: false },
    });
    assert.match(task, /guidelines \(unresolved\).*`docs\/team2`.*default branch/);
    assert.match(task, /shop\/billing-db.*cause timeout/);
    const brief = briefOf(state);
    const report = renderReport(state, reportInput);
    assert.doesNotMatch([task, report, ...briefMarkdown(brief), ...briefChatForm(brief)].join('\n'), /needs-exact|add the exact identity|wildcard/i);
    assert.deepEqual(jsonOf(state, local, [], related).related!.notRead.map((row) => row.cause), ['timeout']);
    for (const language of ['en', 'ko'] as const) {
      const words = pullRequestWordTables[language];
      const body = formOf(run(related, language), null).body;
      assert.ok(body.includes(words.contextCauses.unresolved) && body.includes(words.relatedCauses.timeout));
      assert.ok(!body.includes(words.relatedCauses['needs-exact']));
    }
  });

  it('gives the writer the words of an entry whose readers code did not confirm and tells it to give no reason, and gives a commit that GitHub did not confirm its words (R11 of the related repositories of a listed owner)', (t) => {
    const box = ReviewSandbox.forTest(t);
    const entry = named.entries[0]!;
    const related: RelatedState = {
      ...emptyRelatedState([], [], ['git.example.com/shop']),
      named: { ...named, entries: [{ ...entry, repository: 'git.example.com/shop/secret', source: { kind: 'pull-request', quote: 'shop/secret' }, state: 'not-confirmed' }, { ...entry, repository: 'git.example.com/other/lib', source: { kind: 'pull-request', quote: 'other/lib' }, state: 'outside-list' }, { ...entry, source: { kind: 'pull-request', quote: 'billing-db' } }] },
      readers: { repositories: [{ repository: 'git.example.com/shop/secret', visibility: 'private', detail: null }], entries: [{ place: 1, state: 'not-confirmed' }, { place: 3, state: 'accepted' }] },
      resolved: { entries: [{ place: 3, commit: null, by: null, cause: 'commit-not-confirmed', detail: 'GitHub answered with status 404' }], fetches: [] },
    };
    const current = approvingPullRequest('clean', lowRisk, leftAlone).fold();
    const task = writerTask({ ...current, review: { ...current.review!, related } }, { worktree: box.repo, evidence: box.checkpoint.evidence, machine, commitMessages: { kind: 'read', messages: [], withTree: false } });
    assert.match(task, /^- related repositories the permitted list does not name: `git\.example\.com\/shop\/secret` \(its owner is in the owner list, and code did not confirm that each reader of the review can read it\. The engine gives no reason, so give none\.\), `git\.example\.com\/other\/lib` \(outside-list\)$/m);
    assert.match(task, /`git\.example\.com\/shop\/billing-db`, cause commit-not-confirmed \(GitHub did not confirm that the repository contains this commit\), GitHub answered with status 404$/m);
    assert.doesNotMatch(task, /\bprivate\b/);
  });

  it('keeps the three sources of version 9 frozen', () => {
    const json = jsonOf(run(selected), local, [], selected);
    const { trees, notRead, citations, failure } = json.related!;
    const previous = (kind: string) => ({ ...asV11(json), version: 9, related: {
      trees: trees.map(({ permittedBy: _permittedBy, ...tree }) => ({ ...tree, source: { kind, name: 'file', quote: 'text' } })), notRead, citations, failure,
    } });
    assert.ok(briefJsonV9.safeParse(previous('file')).success);
    assert.ok(!briefJsonV9.safeParse(previous('context')).success);
    assert.ok(!briefJsonV9.safeParse(json).success);
  });

  it('keeps missing policy and code labels separate in approval, compact and shortest forms', () => {
    const approved = approvingPullRequest('clean', lowRisk, leftAlone).fold();
    const state = { ...approved, review: { ...approved.review!, related: allFailed } };
    const approval = approvalOf({ reviewed: state, run: state, policy: { policy: 'clean', layer: 'repository' }, author: 'author', readAccount: () => 'bot' });
    const approvalBody = formOf(state, null, undefined, { approval }).body;
    const words = pullRequestWordTables.en;
    assert.ok(approvalBody.includes(words.contextLabel) && approvalBody.includes(words.gapLabels.related));
    for (const language of ['en', 'ko'] as const) {
      const words = pullRequestWordTables[language];
      const compact = formOf(run(allFailed, language), paddedAnswer(70000), []);
      const floor = formOf(run(allFailed, language), { ...paddedAnswer(70000), summary: 's'.repeat(70000) });
      assert.ok(compact.leftOut.body.length > 0);
      assert.equal(floor.leftOut.body.at(-1)?.piece, 'floor');
      for (const form of [compact, floor]) {
        assert.ok(form.body.includes(words.contextLabel) && form.body.includes(words.gapLabels.related));
      }
    }
  });
});
