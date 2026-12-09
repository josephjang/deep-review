/**
 * A machine for the tests of the related repositories, with no network:
 * each remote is a local repository under `remotes/<host>/<path>`, and the
 * global configuration of git, which `GIT_CONFIG_GLOBAL` names, maps the
 * address `https://<host>/` to it with `url.<base>.insteadOf`, so the
 * engine's own address reaches it through the transport `file`, as an
 * operator's mirror would.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { RelatedGit } from '../../src/related/git.ts';
import type { RelatedFetchContext, ReviewedRemotes } from '../../src/related/fetch.ts';
import type { LocalSource } from '../../src/related/clones.ts';
import { commitAll, createRepository, git, temporaryDirectory, write } from './repository.ts';

/** The hosts the global configuration maps to the local remotes. */
export const relatedHosts = ['git.example.com', 'github.com'] as const;

export interface RelatedMachine {
  readonly directory: string;
  readonly remotes: string;
  readonly checkpointRoot: string;
  readonly global: string;
  readonly environment: NodeJS.ProcessEnv;
  readonly git: RelatedGit;
  /** A remote of `identity` with one commit of `files`, on the branch main; its path. */
  remote(identity: string, files?: Record<string, string>): string;
  /** A context for `findCommit`, `getCommit` and `resolveEntries`. */
  context(reviewed?: ReviewedRemotes, sources?: readonly LocalSource[]): RelatedFetchContext;
}

/**
 * Writes `global.gitconfig` in `directory`, which maps the address
 * `https://<host>/` of each of `hosts` to `remotes/<host>` through the
 * transport `file`, followed by `extra`; its path.
 */
export function writeRemotesConfig(directory: string, remotes: string, hosts: readonly string[], extra = ''): string {
  const global = join(directory, 'global.gitconfig');
  mkdirSync(remotes, { recursive: true });
  writeFileSync(global, `${hosts.map((host) => `[url "${pathToFileURL(join(remotes, host)).href}/"]\n\tinsteadOf = https://${host}/\n`).join('')}${extra}`);
  return global;
}

/** A new machine of the related repositories for the test `t`. */
export function relatedMachine(t: TestContext, extraGlobal = ''): RelatedMachine {
  const directory = temporaryDirectory(t, 'dr-related-');
  const remotes = join(directory, 'remotes');
  const checkpointRoot = join(directory, 'checkpoint');
  mkdirSync(remotes, { recursive: true });
  mkdirSync(checkpointRoot, { recursive: true });
  const global = writeRemotesConfig(directory, remotes, relatedHosts, extraGlobal);
  const environment: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: global, GIT_CONFIG_NOSYSTEM: '1' };
  const relatedGit = new RelatedGit({ environment, timeoutMs: 60_000 });
  let tick = 0;
  return {
    directory,
    remotes,
    checkpointRoot,
    global,
    environment,
    git: relatedGit,
    remote(identity, files = { 'README.md': `# ${identity}\n` }) {
      const path = join(remotes, ...identity.split('/'));
      createRepository(path);
      for (const [name, content] of Object.entries(files)) write(path, name, content);
      commitAll(path, `the first commit of ${identity}`);
      return path;
    },
    context(reviewed = { remotes: [], origin: null }, sources = []) {
      return {
        git: relatedGit,
        checkpointRoot,
        reviewed,
        sources,
        now: () => `2026-12-09T00:00:${String((tick += 1) % 60).padStart(2, '0')}.000Z`,
      };
    },
  };
}

/** Every ref and the count of the objects of the repository at `path`, to prove that code wrote nothing there. */
export function repositoryState(path: string): string {
  return [git(path, 'for-each-ref', '--format=%(refname) %(objectname)'), git(path, 'count-objects', '-v'), git(path, 'worktree', 'list', '--porcelain')].join('\n');
}
