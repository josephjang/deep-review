/**
 * The pull request of the tests that post a review: pull request #42 of a
 * review sandbox as `gh` answers it, for `review --pr 42` and for
 * `publish`, whose post the fake keeps as GitHub would; a read-only run of
 * it to its report; and `publish` with what it logs.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { dedicatedFlagValues } from '../../src/config/flags.ts';
import { flagLayerOf, parseSetFlag } from '../../src/config/resolve.ts';
import { configurationSource } from '../../src/config/source.ts';
import type { Gh } from '../../src/github/gh.ts';
import { resolvePullRequestScope, type ScopeSource } from '../../src/review/controller.ts';
import { publishRun, type PublishOptions, type PublishOutcome } from '../../src/review/publish.ts';
import { fakeGhHeld, fakeGhWith, type FakeGhStep } from './fake-gh.ts';
import { deciderAnswer, type Script } from './fake-runtime.ts';
import { reviewScript } from './fix-pass-fixture.ts';
import { fakeClaude } from './launcher.ts';
import { git } from './repository.ts';
import { cliEntry, reportText, ReviewSandbox } from './review-sandbox.ts';

/** The commits of the sandbox's change: the head of the pull request, and the merge base. */
export const commitsOf = (box: ReviewSandbox): { head: string; base: string } => ({ head: git(box.repo, 'rev-parse', 'HEAD'), base: git(box.repo, 'rev-parse', 'HEAD~1') });

/** The head of the base branch that GitHub gives. */
export const baseHead = 'd'.repeat(40);

/** The files GitHub lists for the sandbox's change, with their patches: every line of src/a.ts but its third and of src/b.ts added, so SCAN-1 at src/a.ts:2 and SCAN-2 at src/b.ts:1 go on their lines. */
export const patchedFiles = [
  { filename: 'src/a.ts', status: 'modified', patch: '@@ -1,3 +1,7 @@\n-export function parse(text: string) {\n-  return text.length;\n+export function parse(text: string | null) {\n+  return text!.length;\n }\n+\n+export function other() {\n+  return parse(null);\n+}' },
  { filename: 'src/b.ts', status: 'added', patch: '@@ -0,0 +1 @@\n+export const b = parse("x");' },
  { filename: 'src/gone.ts', status: 'removed', patch: '@@ -1 +0,0 @@\n-export const gone = 1;' },
];

/** Pull request #42 as GitHub answers it, of the sandbox's change unless `overrides` says otherwise. */
export const pullRequestBody = (head: string, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  html_url: 'https://github.com/acme/widgets/pull/42',
  number: 42,
  state: 'open',
  merged: false,
  head: { sha: head },
  base: { ref: 'main' },
  changed_files: patchedFiles.length,
  title: 'Parse with a guard',
  body: 'Why the parser needs a guard.',
  user: { login: 'octo-author' },
  ...overrides,
});

/** What `gh` answers when `review --pr 42` reads the pull request, by its number. */
export function reviewSteps(box: ReviewSandbox): FakeGhStep[] {
  const { head, base } = commitsOf(box);
  return [
    { endpoint: 'repos/{owner}/{repo}/pulls/42', pages: [{ body: pullRequestBody(head) }] },
    { endpoint: 'repos/acme/widgets/git/ref/heads/main', pages: [{ body: { object: { sha: baseHead } } }] },
    { endpoint: `repos/acme/widgets/compare/${baseHead}...${head}`, pages: [{ body: { merge_base_commit: { sha: base } } }] },
    { endpoint: 'repos/acme/widgets/pulls/42/files?per_page=100', pages: [{ body: patchedFiles }] },
  ];
}

/** The scope of `review --pr 42`, with `paths`, read through `gh`. */
export const pullRequestSource = (box: ReviewSandbox, gh: Gh, paths: string[] = []): ScopeSource => ({
  named: true,
  pullRequest: true,
  choice: () => ({ mode: 'pull-request', request: { pullRequest: { number: 42, repository: null }, paths } }),
  request: () => resolvePullRequestScope(box.repo, { pullRequest: { number: 42, repository: null }, paths }, gh),
});

/** How `publish` meets the pull request: as it was reviewed, unless `change` says otherwise, and the post as `post` answers it. */
export interface PublishScript {
  /** The files that GitHub lists, `patchedFiles` by default. */
  readonly files?: readonly { readonly filename: string; readonly status: string; readonly patch: string }[];
  readonly pullRequest?: Record<string, unknown>;
  readonly mergeBase?: string;
  readonly post?: Partial<FakeGhStep>;
}

/** What `gh` answers when `publish` posts the review of pull request #42: the pull request by its URL, the head of its base branch, the merge base, its files, the post, and what GitHub holds after it. */
export function publishSteps(box: ReviewSandbox, change: PublishScript = {}): FakeGhStep[] {
  const { head, base } = commitsOf(box);
  return [
    { endpoint: 'repos/acme/widgets/pulls/42', pages: [{ body: pullRequestBody(head, change.pullRequest) }] },
    { endpoint: 'repos/acme/widgets/git/ref/heads/main', pages: [{ body: { object: { sha: baseHead } } }] },
    { endpoint: `repos/acme/widgets/compare/${baseHead}...${head}`, pages: [{ body: { merge_base_commit: { sha: change.mergeBase ?? base } } }] },
    { endpoint: 'repos/acme/widgets/pulls/42/files?per_page=100', pages: [{ body: change.files ?? patchedFiles }] },
    { method: 'POST', endpoint: 'repos/acme/widgets/pulls/42/reviews', held: true, ...change.post },
    { endpoint: 'repos/acme/widgets/pulls/42/reviews?per_page=100', held: true },
    { endpoint: 'repos/acme/widgets/pulls/42/reviews/1/comments?per_page=100', held: true },
  ];
}

/** A sandbox whose read-only run of pull request #42 reviewed `reviewScript` to its report, with `paths` when given. */
export async function reviewed(t: TestContext, paths: string[] = [], script: Script = reviewScript): Promise<ReviewSandbox> {
  const box = ReviewSandbox.forTest(t, script);
  const { gh } = fakeGhWith(t, [...reviewSteps(box), ...reviewSteps(box)]);
  reportText(await box.review('claude', { scope: pullRequestSource(box, gh, paths) }));
  return box;
}

/** A `gh` for `publish` whose script `steps` gives, sharing the script of `held`, the one that holds what was posted, when given. */
export function publishGh(t: TestContext, steps: readonly FakeGhStep[], held?: { readonly script: string }, timeoutMs?: number): { gh: Gh; script: string } {
  const made = fakeGhWith(t, steps, timeoutMs);
  if (held === undefined) return made;
  // The reviews GitHub holds stay across the commands of one test, as GitHub keeps them.
  writeFileSync(`${made.script}.held`, JSON.stringify(fakeGhHeld(held.script)));
  return made;
}

/** Publish the run of `box` with `gh`, the lines it logs gathered. */
export function publishWith(box: ReviewSandbox, gh: Gh | (() => Gh), change: Partial<PublishOptions> = {}): { outcome: PublishOutcome; logs: string[] } {
  const logs: string[] = [];
  const outcome = publishRun({ checkpoint: box.checkpoint, worktree: box.repo, gitCommon: join(box.repo, '.git'), gh: typeof gh === 'function' ? gh : () => gh, engineEntry: cliEntry, environment: {}, log: (line) => logs.push(line), ...change });
  return { outcome, logs };
}

/** The review of `minorRun`: SCAN-1, CONFIRMED, to fix; SCAN-2, PLAUSIBLE, asked; SWEEP-1 left as is; each ranked minor by the fake ranker. */
export const minorScript: Script = {
  ...reviewScript,
  'verifier:verification:g1': { output: { verdicts: [{ index: 0, verdict: 'CONFIRMED', evidence: 'line 2 dereferences text with !' }] } },
  decider: { output: deciderAnswer([{}, { decision: 'ask' }, { decision: 'leave' }]) },
};

/** A sandbox whose read-only run of pull request #42 reviewed `script`, by default `minorScript`, or what `script` gives for the sandbox, whose paths it can name, with `settings` given as flags, and the id of its run. */
export async function minorRun(t: TestContext, settings: Readonly<Record<string, string>>, script: Script | ((box: ReviewSandbox) => Script) = minorScript): Promise<{ box: ReviewSandbox; runId: string }> {
  const box = ReviewSandbox.forTest(t);
  box.script(typeof script === 'function' ? script(box) : script);
  const flags = flagLayerOf([...dedicatedFlagValues({ runtime: 'claude', policy: {}, checks: null, executableArgs: [fakeClaude] }), ...Object.entries(settings).map(([name, value]) => parseSetFlag(`${name}=${JSON.stringify(value)}`))]);
  const configuration = configurationSource({ worktree: box.repo, locations: null, repositoryConfig: true, flags });
  const { gh } = fakeGhWith(t, [...reviewSteps(box), ...reviewSteps(box)]);
  reportText(await box.review('claude', { scope: pullRequestSource(box, gh), configuration }));
  return { box, runId: box.run().id };
}
