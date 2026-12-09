// A run with a permitted list on the fakes (R4 to R10, R17, R18 of a review
// that reads related repositories): the namer's phase after the survey,
// the check of its answer, the fetch through the transport `file` that the
// global configuration of git maps the address of the remote to, the tree
// of each entry, its removal once the report is written, and a namer that
// fails 2 times. No test uses the network.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { storePath } from '../../src/related/store.ts';
import { finderAngles } from '../../src/review/vocabulary.ts';
import { treesDirectory } from '../../src/related/trees.ts';
import type { Script } from '../helpers/fake-runtime.ts';
import { commitAll, createRepository, git, write } from '../helpers/repository.ts';
import { ReviewSandbox, sandboxConcurrency } from '../helpers/review-sandbox.ts';

const identity = 'git.example.com/shop/billing-db';
const quote = 'Port close_month from shop/billing-db v2.3.0';

/**
 * A sandbox whose base records the permitted list in the file of the
 * repository, whose change has a commit message that names the related
 * repository, and whose remote is a local repository that the global
 * configuration of git, in the environment it gives, maps the address
 * `https://git.example.com/` to.
 */
function relatedSandbox(box: ReviewSandbox): { readonly environment: Record<string, string>; readonly commit: string; readonly change: string } {
  const change = git(box.repo, 'rev-parse', 'HEAD');
  git(box.repo, 'reset', '-q', '--hard', 'HEAD~1');
  write(box.repo, '.deep-review/config.toml', `schema = 1\n\n[related]\nrepositories = ["${identity}"]\n`);
  commitAll(box.repo, 'Read the billing database beside a change');
  git(box.repo, 'cherry-pick', '-n', change);
  const head = commitAll(box.repo, `Port the closing of a month\n\n${quote}.`);
  const remotes = join(box.directory, 'remotes');
  const remote = createRepository(join(remotes, ...identity.split('/')));
  write(remote, 'sql/close_month.sql', 'select close_month();\n');
  const commit = commitAll(remote, 'the procedure');
  git(remote, 'tag', 'v2.3.0');
  const global = join(box.directory, 'global.gitconfig');
  mkdirSync(remotes, { recursive: true });
  writeFileSync(global, `[url "file://${join(remotes, 'git.example.com').replaceAll('\\', '/').replace(/^(?!\/)/, '/')}/"]\n\tinsteadOf = https://git.example.com/\n`);
  return { environment: { GIT_CONFIG_GLOBAL: global, GIT_CONFIG_NOSYSTEM: '1' }, commit, change: head };
}

/** The namer's answer: billing-db at the tag of the commit message, and one repository outside the list. */
const namerScript = (change: string): Script => ({
  namer: {
    output: {
      entries: [
        { repository: identity, revision: { kind: 'tag', name: 'v2.3.0' }, reason: 'The change ports close_month from it.', source: { kind: 'commit', commit: change.slice(0, 12), path: null, quote } },
        { repository: 'gitlab.com/other/lib', revision: null, reason: 'A library it imports.', source: { kind: 'commit', commit: change.slice(0, 12), path: null, quote } },
      ],
      note: '',
    },
  },
});

describe('a run with a permitted list', { concurrency: sandboxConcurrency }, () => {
  it('names the related repository after the survey, fetches its commit, makes its tree, and removes it once the report is written', async (t) => {
    const box = ReviewSandbox.forTest(t);
    const { environment, commit, change } = relatedSandbox(box);
    // The triage's account cites the tree twice: a line the file holds, and one it does not.
    const cited = `${identity}@${commit.slice(0, 7)}:sql/close_month.sql`;
    box.script({ ...namerScript(change), triage: { output: { candidates: [], leads: finderAngles.map((angle) => ({ angle, lead: null })), change: { title: 'Port close_month', what: `It ports ${cited}:1, not ${cited}:9.`, why: null, whyFrom: [], restsOn: [] } } } });
    const outcome = await box.review('claude', {}, environment);
    assert.equal(outcome.kind, 'report', box.logs.join('\n'));
    const state = box.run();
    const review = state.review!;
    assert.equal(review.phases.related.status, 'completed');
    assert.deepEqual(review.related!.named!.entries.map((entry) => entry.state), ['accepted', 'outside-list']);
    assert.deepEqual(review.related!.resolved!.entries.map((entry) => [entry.place, entry.commit, entry.by, entry.cause]), [[1, commit, 'remote', null]]);
    // The namer is the one worker of its phase, launched without a shell on Claude Code, with the permitted list in its task.
    const namer = Object.values(state.workers).filter((worker) => worker.launch.label === 'namer related:related');
    assert.equal(namer.length, 1);
    const prompt = box.promptOf(state, 'namer related:related');
    assert.match(prompt, /### The permitted list\n\nThe run reads only/);
    assert.ok(prompt.includes(`- \`${identity}\``));
    assert.ok(prompt.includes(quote));
    // The triage, in the same invocation as the namer, gets the section of the related repositories with the tree and the entry not read; the surveyor and the namer get none (R11).
    assert.doesNotMatch(prompt, /^### Related repositories$/m);
    const labelOf = (role: string): string => Object.values(state.workers).flatMap((launched) => (launched.launch.label?.startsWith(`${role} `) === true ? [launched.launch.label] : []))[0]!;
    assert.doesNotMatch(box.promptOf(state, labelOf('surveyor')), /^### Related repositories$/m);
    const triage = box.promptOf(state, labelOf('triage'));
    assert.match(triage, /^### Related repositories$/m);
    assert.match(triage, new RegExp(`^1\\. ${identity.replaceAll('.', '\\.')} at ${commit.slice(0, 12)} \\(the text gives the tag v2\\.3\\.0\\)$`, 'm'));
    assert.ok(triage.includes(`   Directory: ${join(treesDirectory(box.checkpoint.root, state.id), '1')}`), triage);
    assert.match(triage, /^- gitlab\.com\/other\/lib at the default branch: No pattern of the permitted list matches the identity\.$/m);
    assert.match(triage, /^Rules for the related trees:$/m);
    // The survey comes before the namer, and the namer before the triage.
    const events = box.events(state.id);
    const started = (phase: string): number => events.findIndex(([kind, payload]) => kind === 'phase.started' && payload.phase === phase);
    assert.ok(started('survey') < started('related') && started('related') < started('triage'));
    const resolvedAt = events.findIndex(([kind]) => kind === 'related.resolved');
    assert.ok(resolvedAt > 0 && resolvedAt < started('triage'), 'the commits are recorded before the triage starts');
    // Each citation is checked before the report, which gives the tree and the citation not found (R13, R14).
    assert.deepEqual(review.related!.citations.map((citation) => [citation.text, citation.place.kind, citation.result]), [[`${cited}:1`, 'triage', 'found'], [`${cited}:9`, 'triage', 'no-line']]);
    const citedAt = events.findIndex(([kind]) => kind === 'related.cited');
    assert.ok(citedAt > 0 && citedAt < events.findIndex(([kind]) => kind === 'report.written'), 'the citations are recorded before the report');
    const report = box.checkpoint.evidence.read(review.report!.report).toString('utf8');
    assert.match(report, /^### Related repositories$/m);
    assert.ok(report.includes(`| ${identity} | ${commit.slice(0, 12)} | the remote | the tag v2.3.0 |`), report);
    assert.ok(report.includes(`- \`${cited}:9\` in the account of the triage: the file has fewer lines.`), report);
    // The store keeps the commit; the trees are gone with the report.
    assert.equal(git(storePath(box.checkpoint.root, identity), 'rev-parse', `refs/related/${commit}`), commit);
    assert.equal(existsSync(treesDirectory(box.checkpoint.root, state.id)), false);
    const versions = box.checkpoint.ledger.events(state.id).filter((event) => event.kind === 'phase.started' || event.kind === 'review.configured').map((event) => `${event.kind}@${String(event.version)}`);
    assert.ok(versions.includes('review.configured@19') && versions.includes('phase.started@9'), versions.join(', '));
  });

  it('goes on with no related tree after the namer fails 2 times, and says so (R10)', async (t) => {
    const box = ReviewSandbox.forTest(t);
    const { environment } = relatedSandbox(box);
    box.script({ namer: { exit: 2 } });
    const outcome = await box.review('claude', {}, environment);
    assert.equal(outcome.kind, 'report', box.logs.join('\n'));
    const review = box.run().review!;
    assert.equal(review.phases.related.status, 'degraded');
    assert.notEqual(review.related!.failure, null);
    assert.equal(review.related!.named, null);
    assert.ok(box.logs.some((line) => line.startsWith('phase related: no related repository is read: ')), box.logs.join('\n'));
  });

  it('records the commits with no entry when the answer names none, and fetches nothing', async (t) => {
    const box = ReviewSandbox.forTest(t);
    const { environment } = relatedSandbox(box);
    const outcome = await box.review('claude', {}, environment);
    assert.equal(outcome.kind, 'report', box.logs.join('\n'));
    const review = box.run().review!;
    assert.equal(review.phases.related.status, 'completed');
    assert.deepEqual(review.related!.resolved, { entries: [], fetches: [] });
    assert.equal(existsSync(storePath(box.checkpoint.root, identity)), false);
  });
});
