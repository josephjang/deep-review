// The citations of related trees (R13 of a review that reads related
// repositories): the form a text writes, which a mail address never takes,
// and the check of each citation against the store, which records a result
// and refuses nothing: found, no tree, no file, no line, and unchecked when
// the store lacks the commit. A pair a record holds is not checked again,
// and a citation an earlier record checked keeps its result at a new place.
// A citation without the host names the one related repository whose path
// it gives, and no tree when 0 or 2 or more repositories have that path.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { RelatedEntry } from '../../src/checkpoint/events.ts';
import { emptyRelatedState, type RelatedState } from '../../src/checkpoint/related-state.ts';
import { checkCitation, citedRepository, findCitations, LineCount, newCitations } from '../../src/related/citations.ts';
import { RelatedGit, type GitOutcome } from '../../src/related/git.ts';
import { fetchIntoStore, ensureStore, storePath } from '../../src/related/store.ts';
import { relatedMachine } from '../helpers/related.ts';
import { git } from '../helpers/repository.ts';

const identity = 'git.example.com/shop/billing-db';

const accepted = (repository: string): RelatedEntry => ({ repository, revision: { kind: 'tag', name: 'v2.3.0' }, reason: 'r', source: { kind: 'pull-request', quote: 'q' }, state: 'accepted', found: null });

/** A related part with one tree of `identity` at `commit`. */
const withTree = (commit: string, change: Partial<RelatedState> = {}): RelatedState => ({
  ...emptyRelatedState([identity]),
  named: { workerId: '00000000-0000-4000-8000-000000000031', entries: [accepted(identity), { ...accepted('github.com/acme/api'), state: 'outside-list' }], note: '' },
  resolved: { entries: [{ place: 1, commit, by: 'remote', cause: null, detail: null }], fetches: [] },
  ...change,
});

/** A related part with one tree of each identity at its commit, in order. */
const withTrees = (trees: readonly { identity: string; commit: string }[]): RelatedState => ({
  ...emptyRelatedState(trees.map((tree) => tree.identity)),
  named: { workerId: '00000000-0000-4000-8000-000000000031', entries: trees.map((tree) => accepted(tree.identity)), note: '' },
  resolved: { entries: trees.map((tree, index) => ({ place: index + 1, commit: tree.commit, by: 'remote' as const, cause: null, detail: null })), fetches: [] },
});

/** A runner that counts the checks of a store for a commit, and the bytes each stream reads. */
class CountingGit extends RelatedGit {
  storeChecks = 0;
  readonly streamed: number[] = [];
  constructor(environment: NodeJS.ProcessEnv) {
    super({ environment, timeoutMs: 60_000 });
  }
  override run(gitDir: string, args: readonly string[], onLine?: (line: string) => void, timeoutMs?: number): Promise<GitOutcome> {
    if (args[0] === 'cat-file' && args[1] === '-e') this.storeChecks += 1;
    return super.run(gitDir, args, onLine, timeoutMs);
  }
  override stream(gitDir: string, args: readonly string[], onChunk: (chunk: Buffer) => boolean, timeoutMs?: number): Promise<GitOutcome> {
    const call = this.streamed.push(0) - 1;
    return super.stream(gitDir, args, (chunk) => {
      this.streamed[call]! += chunk.length;
      return onChunk(chunk);
    }, timeoutMs);
  }
}

describe('finding a citation of a related tree', () => {
  it('finds each citation in the form, with its parts and its place in the text', () => {
    const text = 'See git.example.com/shop/billing-db@4f2a9c1:procs/close_month.sql:120, and `GitHub.com/acme/api@abcdef0123:src/a.ts:7`.';
    const found = findCitations(text);
    assert.deepEqual(found.map(({ text: written, repository, commit, path, line }) => [written, repository, commit, path, line]), [
      ['git.example.com/shop/billing-db@4f2a9c1:procs/close_month.sql:120', identity, '4f2a9c1', 'procs/close_month.sql', 120],
      ['GitHub.com/acme/api@abcdef0123:src/a.ts:7', 'github.com/acme/api', 'abcdef0123', 'src/a.ts', 7],
    ]);
    assert.equal(text.slice(found[0]!.start, found[0]!.end), found[0]!.text);
  });

  it('finds none in a mail address, a short or upper-case commit name, a line 0, or an identity not in its form', () => {
    for (const text of ['mail person@example.com:a:1', 'git.example.com/shop/db@4f2a9c:a.sql:1', 'git.example.com/shop/db@4F2A9C1D:a.sql:1', 'git.example.com/shop/db@4f2a9c1:a.sql:0', 'git.example.com/shop/db.git@4f2a9c1:a.sql:1', 'x.y/a/b/c/d/e/f/g/h/i/j/k@4f2a9c1:a:1']) {
      assert.deepEqual(findCitations(text), [], text);
    }
  });
});

describe('checking a citation of a related tree', () => {
  it('gives found, no-tree, no-file, no-line and unchecked by the store', async (t) => {
    const machine = relatedMachine(t);
    const remote = machine.remote(identity, { 'sql/close.sql': 'one\ntwo\nthree' });
    const commit = git(remote, 'rev-parse', 'HEAD');
    const made = await ensureStore(machine.git, machine.checkpointRoot, identity);
    assert.equal(made.kind, 'made');
    assert.equal(await fetchIntoStore(machine.git, machine.checkpointRoot, identity, remote, commit), null);
    const context = { git: machine.git, checkpointRoot: machine.checkpointRoot };
    const related = withTree(commit);
    const check = (citation: { repository: string; commit: string; path: string; line: number }) => checkCitation(context, related, citation);
    assert.equal(await check({ repository: identity, commit: commit.slice(0, 7), path: 'sql/close.sql', line: 3 }), 'found');
    assert.equal(await check({ repository: 'GIT.example.com/shop/billing-db', commit, path: 'sql/close.sql', line: 1 }), 'found');
    assert.equal(await check({ repository: identity, commit: commit.slice(0, 7), path: 'sql/close.sql', line: 4 }), 'no-line');
    assert.equal(await check({ repository: identity, commit: commit.slice(0, 7), path: 'sql', line: 1 }), 'no-file');
    assert.equal(await check({ repository: identity, commit: commit.slice(0, 7), path: 'sql/gone.sql', line: 1 }), 'no-file');
    assert.equal(await check({ repository: identity, commit: '0000000', path: 'sql/close.sql', line: 1 }), 'no-tree');
    assert.equal(await check({ repository: 'github.com/acme/api', commit: commit.slice(0, 7), path: 'sql/close.sql', line: 1 }), 'no-tree');
    // A tree lost later is still a tree the earlier workers read.
    const lost = withTree(commit, { lost: [{ place: 1, phase: 'fixes', detail: 'd', sequence: 50 }] });
    assert.equal(await checkCitation(context, lost, { repository: identity, commit, path: 'sql/close.sql', line: 1 }), 'found');
    rmSync(storePath(machine.checkpointRoot, identity), { recursive: true, force: true });
    assert.equal(await check({ repository: identity, commit, path: 'sql/close.sql', line: 1 }), 'unchecked');
  });

  it('checks a citation without the host against the one tree of its path, and records the identity of the tree', async (t) => {
    const machine = relatedMachine(t);
    const remote = machine.remote(identity, { 'sql/close.sql': 'one\ntwo\nthree' });
    const commit = git(remote, 'rev-parse', 'HEAD');
    await ensureStore(machine.git, machine.checkpointRoot, identity);
    assert.equal(await fetchIntoStore(machine.git, machine.checkpointRoot, identity, remote, commit), null);
    const context = { git: machine.git, checkpointRoot: machine.checkpointRoot };
    const short = commit.slice(0, 7);
    const written = [`shop/billing-db@${short}:sql/close.sql:3`, `Shop/Billing-DB@${short}:sql/close.sql:1`, `shop/billing-db@${short}:sql/gone.sql:1`, `shop/billing-db@${short}:sql/close.sql:4`, `shop/billing-db@0000000:sql/close.sql:1`, `${identity}@${short}:sql/close.sql:2`, `github.com/acme/api@${short}:sql/close.sql:1`];
    const texts = [{ kind: 'writer' as const, id: 'w', text: written.join(' and ') }];
    const cited = await newCitations(context, withTree(commit), texts);
    assert.deepEqual(cited.map((entry) => [entry.text, entry.repository, entry.result]), [
      [written[0], identity, 'found'],
      [written[1], identity, 'found'],
      [written[2], identity, 'no-file'],
      [written[3], identity, 'no-line'],
      [written[4], identity, 'no-tree'],
      [written[5], identity, 'found'],
      [written[6], 'github.com/acme/api', 'no-tree'],
    ]);
    // 2 related repositories with the path on 2 hosts: the citation names neither, and keeps its identity.
    const two = withTrees([{ identity, commit }, { identity: 'github.com/shop/billing-db', commit }]);
    const ambiguous = await newCitations(context, two, [{ kind: 'writer', id: 'w', text: written[0]! }]);
    assert.deepEqual(ambiguous.map((entry) => [entry.repository, entry.result]), [['shop/billing-db', 'no-tree']]);
  });

  it('gives a citation the identity of a tree only when it has no host and exactly one repository of the run has its path', () => {
    const commit = 'a'.repeat(40);
    const one = withTree(commit);
    assert.equal(citedRepository(one, 'shop/billing-db'), identity);
    assert.equal(citedRepository(one, 'SHOP/billing-DB'), identity);
    assert.equal(citedRepository(one, 'GIT.example.com/shop/billing-db'), 'GIT.example.com/shop/billing-db', 'a citation with its host is the same');
    assert.equal(citedRepository(one, 'shop.example/billing-db'), 'shop.example/billing-db', 'a first segment with a dot is a host');
    assert.equal(citedRepository(one, 'shop:8080/billing-db'), 'shop:8080/billing-db', 'a first segment with a port is a host');
    assert.equal(citedRepository(one, 'example.com/shop/billing-db'), 'example.com/shop/billing-db');
    assert.equal(citedRepository(one, 'billing-db/x'), 'billing-db/x', 'no tree has the path');
    // 2 trees of one identity at 2 commits are one repository; the commit of the citation then selects the tree.
    assert.equal(citedRepository(withTrees([{ identity, commit }, { identity, commit: 'b'.repeat(40) }]), 'shop/billing-db'), identity);
    // A one-label host that is the identity of a tree stays that identity.
    const local = withTrees([{ identity: 'gitserver/shop/billing-db', commit }, { identity: 'git.example.com/gitserver/shop/billing-db', commit }]);
    assert.equal(citedRepository(local, 'gitserver/shop/billing-db'), 'gitserver/shop/billing-db');
    assert.equal(citedRepository(withTrees([{ identity, commit }, { identity: 'github.com/shop/billing-db', commit }]), 'shop/billing-db'), 'shop/billing-db');
    assert.equal(citedRepository(emptyRelatedState([]), 'shop/billing-db'), 'shop/billing-db', 'a run with no tree');
  });

  it('counts the lines of a file by its newlines only, as git and the link of a line number them', async (t) => {
    const machine = relatedMachine(t);
    const remote = machine.remote(identity, { 'old-mac.txt': 'a\rb\rc\rd\n', 'windows.txt': 'a\r\nb\r\n', 'empty.txt': '' });
    const commit = git(remote, 'rev-parse', 'HEAD');
    await ensureStore(machine.git, machine.checkpointRoot, identity);
    assert.equal(await fetchIntoStore(machine.git, machine.checkpointRoot, identity, remote, commit), null);
    const context = { git: machine.git, checkpointRoot: machine.checkpointRoot };
    const check = (path: string, line: number) => checkCitation(context, withTree(commit), { repository: identity, commit, path, line });
    assert.equal(await check('old-mac.txt', 1), 'found');
    assert.equal(await check('old-mac.txt', 2), 'no-line', 'a lone carriage return ends no line');
    assert.equal(await check('old-mac.txt', 4), 'no-line');
    assert.equal(await check('windows.txt', 2), 'found');
    assert.equal(await check('windows.txt', 3), 'no-line');
    assert.equal(await check('empty.txt', 1), 'no-line');
  });

  it('asks once whether the store holds a commit, and reads a file only up to the cited line', async (t) => {
    const machine = relatedMachine(t);
    const big = 'a line of a generated file\n'.repeat(200_000);
    const remote = machine.remote(identity, { 'big.txt': big });
    const commit = git(remote, 'rev-parse', 'HEAD');
    await ensureStore(machine.git, machine.checkpointRoot, identity);
    assert.equal(await fetchIntoStore(machine.git, machine.checkpointRoot, identity, remote, commit), null);
    const counting = new CountingGit(machine.environment);
    const context = { git: counting, checkpointRoot: machine.checkpointRoot };
    const texts = [{ kind: 'finding' as const, id: '1', text: `${identity}@${commit.slice(0, 7)}:big.txt:1 ${identity}@${commit.slice(0, 9)}:big.txt:2 ${identity}@${commit}:big.txt:200000 ${identity}@${commit.slice(0, 8)}:big.txt:200001` }];
    const cited = await newCitations(context, withTree(commit), texts);
    assert.deepEqual(cited.map((entry) => entry.result), ['found', 'found', 'found', 'no-line']);
    assert.equal(counting.storeChecks, 1, 'one check of the store for the 4 citations of one commit');
    assert.ok(counting.streamed.slice(0, 2).every((bytes) => bytes < big.length / 2), `a low line reads little of the file: ${counting.streamed.join(', ')}`);
    assert.equal(counting.streamed[3], big.length, 'a line past the end reads the whole file');
  });

  it('counts a last line with no newline, and a newline at the end of a chunk once, across chunks', () => {
    const count = (...chunks: string[]): number => {
      const lines = new LineCount();
      for (const chunk of chunks) lines.add(Buffer.from(chunk));
      return lines.lines;
    };
    assert.equal(count(), 0);
    assert.equal(count('a'), 1);
    assert.equal(count('a\n'), 1);
    assert.equal(count('a\n', ''), 1, 'an empty chunk changes nothing');
    assert.equal(count('a\nb', 'c\n', 'd'), 3);
    assert.equal(count('a\n', '\n'), 2, 'an empty line counts');
    assert.equal(count('a\rb\r\n'), 1);
  });

  it('checks each new pair of a citation and its place once, and gives a citation an earlier record checked its result again', async (t) => {
    const machine = relatedMachine(t);
    const commit = 'a'.repeat(40);
    const citation = `${identity}@aaaaaaa:x.sql:1`;
    const related = withTree(commit, { citations: [{ text: citation, repository: identity, commit: 'aaaaaaa', path: 'x.sql', line: 1, place: { kind: 'finding', id: '1' }, result: 'found' }] });
    const context = { git: machine.git, checkpointRoot: machine.checkpointRoot };
    const texts = [
      { kind: 'finding' as const, id: '1', text: `cites ${citation}` },
      { kind: 'decision' as const, id: 'RIPPLE-1', text: `again ${citation} and ${identity}@bbbbbbb:y.sql:2 twice ${identity}@bbbbbbb:y.sql:2` },
    ];
    const cited = await newCitations(context, related, texts);
    // The store holds no commit, so the new citation is unchecked; the one the record checked keeps found.
    assert.deepEqual(cited.map((entry) => [entry.text, entry.place.kind, entry.place.id, entry.result]), [
      [citation, 'decision', 'RIPPLE-1', 'found'],
      [`${identity}@bbbbbbb:y.sql:2`, 'decision', 'RIPPLE-1', 'no-tree'],
    ]);
    assert.equal((await newCitations(context, related, texts, 1)).length, 1);
  });
});
