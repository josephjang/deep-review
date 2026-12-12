/**
 * A review sandbox with a permitted list and a related repository (a
 * review that reads related repositories): the remote is a local
 * repository that the global configuration of git maps an address of
 * `https://git.example.com/` to, so no test uses the network.
 */
import { join } from 'node:path';
import { dedicatedFlagValues } from '../../src/config/flags.ts';
import { flagLayerOf, parseSetFlag } from '../../src/config/resolve.ts';
import { configurationSource } from '../../src/config/source.ts';
import { fakeClaude, fakeCodex } from './launcher.ts';
import type { Script } from './fake-runtime.ts';
import { writeRemotesConfig } from './related.ts';
import { commitAll, createRepository, git, write } from './repository.ts';
import type { ReviewSandbox } from './review-sandbox.ts';

export const identity = 'git.example.com/shop/billing-db';
export const quote = 'Port close_month from shop/billing-db v2.3.0';

/**
 * A sandbox whose base records the permitted list in the file of the
 * repository, whose change has a commit message that names the related
 * repository, and whose remote is a local repository that the global
 * configuration of git, in the environment it gives, maps the address
 * `https://git.example.com/` to.
 */
export function relatedSandbox(box: ReviewSandbox): { readonly environment: Record<string, string>; readonly commit: string; readonly change: string } {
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
  const global = writeRemotesConfig(box.directory, remotes, ['git.example.com']);
  return { environment: { GIT_CONFIG_GLOBAL: global, GIT_CONFIG_NOSYSTEM: '1' }, commit, change: head };
}

/** The namer's answer: billing-db at the tag of the commit message, and one repository outside the list. */
export const namerScript = (change: string): Script => ({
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

export const guidelines = 'git.example.com/shop/guidelines';
export const policyQuote = 'Originals are in git.example.com/shop/billing-db.';
export const policyEntry = {
  repository: identity, revision: null, reason: 'Compare the original procedure.',
  source: { kind: 'context' as const, document: 'C1D2', commit: null, path: null, quote: policyQuote },
};

export function policyRemote(box: ReviewSandbox, repository = guidelines, text = policyQuote): string {
  const root = createRepository(join(box.directory, 'remotes', repository));
  write(root, 'AGENTS.md', 'Consult the policy headers.');
  write(root, 'policies/001.md', '---\nsubject: database\n---\n' + text);
  return commitAll(root, 'guidelines');
}

export function contextConfig(box: ReviewSandbox, runtime: 'claude' | 'codex', context = [guidelines], sets: string[] = []) {
  const flags = dedicatedFlagValues({ runtime, policy: {}, checks: null, executableArgs: [runtime === 'claude' ? fakeClaude : fakeCodex] });
  return configurationSource({
    worktree: box.repo, locations: null, repositoryConfig: true,
    flags: flagLayerOf([...flags, parseSetFlag('related.context=' + JSON.stringify(context)), ...sets.map(parseSetFlag)]),
  });
}
