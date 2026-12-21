import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { relatedNamedV1, type RelatedEntry } from '../../src/checkpoint/events.ts';
import { changeFileStates, checkNamerAnswer, maxSourceFileBytes, sourcePath, type FileStates, type NamerCheckInput } from '../../src/related/names.ts';
import { namerOutputSchema, type NamerOutput } from '../../src/review/schemas.ts';
import { commitAll, createRepository, git, link, remove, temporaryDirectory, write } from '../helpers/repository.ts';

type GivenEntry = NamerOutput['entries'][number];

const portCommit = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const otherCommit = 'a1b2ffffe5f60718293a4b5c6d7e8f9012345678';

/** What the check reads in these tests: 2 commits, a pull request and 4 files. */
const files: Record<string, FileStates> = {
  'AGENTS.md': { base: 'A proposal follows\nthe practice at  github.com/josephjang/change-proposal.', change: 'A proposal follows the practice at github.com/josephjang/change-proposal.' },
  'docs/added.md': { base: null, change: 'The mobile client in acme/mobile calls this API.' },
  'README.md': { base: 'The mobile client in acme/mobile calls this API.', change: 'The mobile client in acme/mobile calls this API.' },
  'NOTES.md': { base: 'We have rapid builds. Lib/ is a copy of files of CPython. The mobile-app and mobile.js folders.', change: null },
  '.gitmodules': { base: '[submodule "cpython"]\n\turl = https://github.com/acme/cpython.git\n[submodule "mobile"]\n\turl = git@github.com:acme/mobile.git\n[submodule "web"]\n\turl = https://github.com/acme/web.github.io', change: null },
};
const asked: string[] = [];
const input: NamerCheckInput = {
  permitted: ['git.example.com/shop/billing-db', 'git.example.com/shop/api-*', 'github.com/acme/**', 'github.com/josephjang/change-proposal'],
  owners: [],
  reviewed: null,
  commits: [
    { commit: portCommit, message: 'Port close_month\n\nPort close_month from shop/billing-db v2.3.0.' },
    { commit: otherCommit, message: 'Something else' },
  ],
  pullRequest: { title: 'Use the API of shop/api-v2', body: 'Depends-On: pull request 45 of shop/billing-db' },
  fileOf: (path) => {
    asked.push(path);
    return files[path] ?? { base: null, change: null };
  },
};

/** An entry that names billing-db at a tag, with the quote from the first commit. */
function entry(overrides: Partial<GivenEntry> = {}, source: Partial<GivenEntry['source']> = {}): GivenEntry {
  return {
    repository: 'git.example.com/shop/billing-db',
    revision: { kind: 'tag', name: 'v2.3.0' },
    reason: 'The change ports a procedure from it.',
    source: { kind: 'commit', commit: portCommit.slice(0, 7), path: null, quote: 'Port close_month from shop/billing-db v2.3.0', ...source },
    ...overrides,
  };
}

/** The state the check gives each entry of `entries`, alone in an answer after `before`. */
function stateOf(given: GivenEntry, before: readonly GivenEntry[] = [], check: NamerCheckInput = input): RelatedEntry['state'] {
  const answer = namerOutputSchema.parse({ entries: [...before, given], note: '' });
  return checkNamerAnswer(answer, check).entries.at(-1)!.state;
}

describe('the check of the namer\'s answer', () => {
  const cases: readonly { readonly name: string; readonly entry: GivenEntry; readonly state: RelatedEntry['state']; readonly input?: NamerCheckInput }[] = [
    { name: 'accepts an entry whose quote its commit message holds, the case of the host and of the commit aside', entry: entry({ repository: 'GIT.example.com/shop/billing-db' }, { commit: portCommit.slice(0, 7).toUpperCase() }), state: 'accepted' },
    { name: 'gives malformed to an identity out of its form', entry: entry({ repository: 'billing-db' }), state: 'malformed' },
    { name: 'gives malformed to an identity that ends with .git', entry: entry({ repository: 'git.example.com/shop/billing-db.git' }), state: 'malformed' },
    { name: 'gives malformed to the name of a commit with 41 characters', entry: entry({ revision: { kind: 'commit', name: `${portCommit}a` } }), state: 'malformed' },
    { name: 'gives malformed to a tag that git refuses', entry: entry({ revision: { kind: 'tag', name: 'v2..3' } }), state: 'malformed' },
    { name: 'gives malformed to a pull request that is no number', entry: entry({ revision: { kind: 'pull-request', name: '#45' } }), state: 'malformed' },
    { name: 'gives malformed to a quote of more than 300 characters, before it looks for the quote', entry: entry({}, { quote: 'x'.repeat(301) }), state: 'malformed' },
    { name: 'gives no-source to a commit that the change does not hold', entry: entry({}, { commit: 'deadbee' }), state: 'no-source' },
    { name: 'gives no-source to a prefix of 2 commits', entry: entry({}, { commit: 'a1b2' }), state: 'no-source' },
    { name: 'gives no-source to a commit source with no name', entry: entry({}, { commit: null }), state: 'no-source' },
    { name: 'gives no-source to a quote that the message does not hold', entry: entry({}, { quote: 'Port close_month from shop/billing-db v2.4.0' }), state: 'no-source' },
    { name: 'gives no-source to a quote of 2 characters', entry: entry({}, { quote: ' P o ' }), state: 'no-source' },
    { name: 'accepts a quote that differs in white space alone', entry: entry({}, { quote: '  Port   close_month\nfrom shop/billing-db\tv2.3.0 ' }), state: 'accepted' },
    { name: 'accepts a quote from the description of the pull request', entry: entry({ revision: { kind: 'pull-request', name: '45' } }, { kind: 'pull-request', commit: null, quote: 'Depends-On: pull request 45 of shop/billing-db' }), state: 'accepted' },
    { name: 'accepts a quote from the title of the pull request', entry: entry({ repository: 'git.example.com/shop/billing-db', revision: null }, { kind: 'pull-request', commit: null, quote: 'Use the API of shop/api-v2' }), state: 'accepted' },
    { name: 'gives no-source to a pull-request source in a run of no pull request', entry: entry({}, { kind: 'pull-request', commit: null, quote: 'Depends-On: pull request 45 of shop/billing-db' }), state: 'no-source', input: { ...input, pullRequest: null } },
    { name: 'gives no-source to a path with ..', entry: entry({}, { kind: 'file', commit: null, path: '../AGENTS.md', quote: 'the practice at' }), state: 'no-source' },
    { name: 'gives no-source to a path below .git', entry: entry({}, { kind: 'file', commit: null, path: '.git/config', quote: 'the practice at' }), state: 'no-source' },
    { name: 'gives no-source to a path that neither state holds', entry: entry({}, { kind: 'file', commit: null, path: 'missing.md', quote: 'the practice at' }), state: 'no-source' },
    { name: 'gives outside-list to an identity that no pattern matches', entry: entry({ repository: 'git.example.com/shop/storefront' }), state: 'outside-list' },
    { name: 'gives needs-exact to a wildcard match from a commit message', entry: entry({ repository: 'git.example.com/shop/api-v2', revision: null }, { quote: 'Port close_month from shop/billing-db' }), state: 'needs-exact' },
    { name: 'gives needs-exact to a wildcard match from the pull request', entry: entry({ repository: 'git.example.com/shop/api-v2', revision: null }, { kind: 'pull-request', commit: null, quote: 'Use the API of shop/api-v2' }), state: 'needs-exact' },
    { name: 'accepts a wildcard match from a file at the base whose quote names the last segment', entry: entry({ repository: 'github.com/acme/Mobile', revision: null }, { kind: 'file', commit: null, path: 'README.md', quote: 'The mobile client in acme/mobile calls this API.' }), state: 'accepted' },
    { name: 'gives needs-exact to a wildcard match from a file the change adds', entry: entry({ repository: 'github.com/acme/mobile', revision: null }, { kind: 'file', commit: null, path: 'docs/added.md', quote: 'The mobile client in acme/mobile calls this API.' }), state: 'needs-exact' },
    { name: 'gives needs-exact to a wildcard match whose quote does not name the repository', entry: entry({ repository: 'github.com/acme/web', revision: null }, { kind: 'file', commit: null, path: 'README.md', quote: 'The mobile client in acme/mobile calls this API.' }), state: 'needs-exact' },
    { name: 'gives needs-exact to a wildcard match whose quote holds the last segment only inside a longer word', entry: entry({ repository: 'github.com/acme/api', revision: null }, { kind: 'file', commit: null, path: 'NOTES.md', quote: 'We have rapid builds.' }), state: 'needs-exact' },
    { name: 'gives needs-exact to a wildcard match whose quote holds the last segment only before - or a . and a letter', entry: entry({ repository: 'github.com/acme/mobile', revision: null }, { kind: 'file', commit: null, path: 'NOTES.md', quote: 'The mobile-app and mobile.js folders.' }), state: 'needs-exact' },
    { name: 'accepts a wildcard match whose quote names the last segment as a word at the end of a sentence', entry: entry({ repository: 'github.com/acme/cpython', revision: null }, { kind: 'file', commit: null, path: 'NOTES.md', quote: 'Lib/ is a copy of files of CPython.' }), state: 'accepted' },
    { name: 'accepts a wildcard match whose quote names the repository in an https clone address that ends in .git', entry: entry({ repository: 'github.com/acme/cpython', revision: null }, { kind: 'file', commit: null, path: '.gitmodules', quote: 'url = https://github.com/acme/cpython.git' }), state: 'accepted' },
    { name: 'accepts a wildcard match whose quote names the repository in an scp-like clone address that ends in .git', entry: entry({ repository: 'github.com/acme/mobile', revision: null }, { kind: 'file', commit: null, path: '.gitmodules', quote: 'url = git@github.com:acme/mobile.git' }), state: 'accepted' },
    { name: 'gives needs-exact to a wildcard match whose quote holds the last segment only before .git and more letters', entry: entry({ repository: 'github.com/acme/web', revision: null }, { kind: 'file', commit: null, path: '.gitmodules', quote: 'url = https://github.com/acme/web.github.io' }), state: 'needs-exact' },
    { name: 'accepts an exact pattern from a file whose base holds the quote with other white space', entry: entry({ repository: 'github.com/josephjang/change-proposal', revision: null }, { kind: 'file', commit: null, path: 'AGENTS.md', quote: 'the practice at github.com/josephjang/change-proposal' }), state: 'accepted' },
  ];
  for (const { name, entry: given, state, input: check } of cases) {
    it(name, () => {
      assert.equal(stateOf(given, [], check), state);
    });
  }

  it('records what each state of a file holds, and nothing for a source of another kind', () => {
    const answer = namerOutputSchema.parse({
      entries: [
        entry({ repository: 'github.com/acme/mobile', revision: null }, { kind: 'file', commit: null, path: 'docs/added.md', quote: 'The mobile client in acme/mobile' }),
        entry(),
        entry({}, { kind: 'file', commit: null, path: '/etc/passwd', quote: 'the practice at' }),
      ],
      note: 'One text names a project by a name with no identity.',
    });
    const checked = checkNamerAnswer(answer, input);
    assert.deepEqual(checked.entries.map((recorded) => recorded.found), [{ base: false, change: true }, null, null]);
    assert.equal(checked.note, 'One text names a project by a name with no identity.');
    assert.doesNotThrow(() => relatedNamedV1.parse({ workerId: '00000000-0000-4000-8000-000000000000', ...checked }));
  });

  it('records the identity with its host in lower case, the commit in lower case, and the source of its kind alone', () => {
    const answer = namerOutputSchema.parse({ entries: [entry({ repository: 'Git.Example.com/Shop/billing-db', revision: { kind: 'commit', name: portCommit.toUpperCase() } }, { commit: portCommit.slice(0, 9).toUpperCase(), path: 'ignored.md' })], note: '' });
    const [recorded] = checkNamerAnswer(answer, input).entries;
    assert.equal(recorded!.repository, 'git.example.com/Shop/billing-db');
    assert.deepEqual(recorded!.revision, { kind: 'commit', name: portCommit });
    assert.deepEqual(recorded!.source, { kind: 'commit', commit: portCommit.slice(0, 9), quote: 'Port close_month from shop/billing-db v2.3.0' });
    assert.equal(recorded!.state, 'accepted');
  });

  it('gives duplicate to an entry with the identity and the revision of an accepted one, and not to one of a different revision', () => {
    assert.equal(stateOf(entry({ repository: 'GIT.EXAMPLE.COM/SHOP/BILLING-DB' }), [entry()]), 'duplicate');
    assert.equal(stateOf(entry({ revision: null }), [entry()]), 'accepted');
    assert.equal(stateOf(entry({ revision: { kind: 'branch', name: 'v2.3.0' } }), [entry()]), 'accepted');
    // An earlier entry the run does not read leaves the same one free.
    assert.equal(stateOf(entry(), [entry({}, { commit: 'deadbee' })]), 'accepted');
  });

  it('gives limit to each entry after 5 accepted ones, and gives a failed entry its own cause first', () => {
    const five = ['v1', 'v2', 'v3', 'v4', 'v5'].map((name) => entry({ revision: { kind: 'tag', name } }));
    const answer = namerOutputSchema.parse({ entries: [...five, entry({ revision: { kind: 'tag', name: 'v6' } }), entry({ repository: 'git.example.com/shop/storefront' }), entry({ revision: { kind: 'tag', name: 'v7' } })], note: '' });
    const states = checkNamerAnswer(answer, input).entries.map((recorded) => recorded.state);
    assert.deepEqual(states, ['accepted', 'accepted', 'accepted', 'accepted', 'accepted', 'limit', 'outside-list', 'limit']);
  });

  it('asks for a file only for a path it accepts', () => {
    asked.length = 0;
    checkNamerAnswer(namerOutputSchema.parse({ entries: [entry({}, { kind: 'file', commit: null, path: '.GIT/HEAD', quote: 'ref: refs' }), entry({}, { kind: 'file', commit: null, path: 'a\\b', quote: 'ref: refs' }), entry({}, { kind: 'file', commit: null, path: 'AGENTS.md', quote: 'the practice at' })], note: '' }), input);
    assert.deepEqual(asked, ['AGENTS.md']);
    assert.equal(sourcePath('C:/x'), false);
    assert.equal(sourcePath('a/./b'), false);
    assert.equal(sourcePath('a/b.git/c'), true);
  });
});

describe('the states of a file of the change', () => {
  it('reads the base and the head with git for a change of commits, and a regular file alone', (t) => {
    const repo = createRepository(join(temporaryDirectory(t, 'dr-names-'), 'repo'));
    write(repo, 'README.md', 'base words\n');
    write(repo, 'kept.md', 'kept\n');
    const base = commitAll(repo, 'base');
    write(repo, 'README.md', 'head words\n');
    write(repo, 'docs/added.md', 'added\n');
    remove(repo, 'kept.md');
    const linked = link(repo, 'link.md', 'README.md');
    const head = commitAll(repo, 'head');
    write(repo, 'README.md', 'worktree words\n');
    const states = changeFileStates(repo, { base, head }, false);
    assert.deepEqual(states('README.md'), { base: 'base words\n', change: 'head words\n' });
    assert.deepEqual(states('docs/added.md'), { base: null, change: 'added\n' });
    assert.deepEqual(states('kept.md'), { base: 'kept\n', change: null });
    assert.deepEqual(states('docs'), { base: null, change: null });
    if (linked) assert.deepEqual(states('link.md'), { base: null, change: null });
    assert.deepEqual(changeFileStates(repo, { base, head }, true)('README.md'), { base: 'base words\n', change: 'worktree words\n' });
    const emptyTree = git(repo, 'hash-object', '-t', 'tree', '/dev/null');
    assert.deepEqual(changeFileStates(repo, { base: emptyTree, head }, false)('README.md'), { base: null, change: 'head words\n' });
  });

  it('reads no file of the worktree through a link, and at most 1 MiB of a file', (t) => {
    const repo = createRepository(join(temporaryDirectory(t, 'dr-names-'), 'repo'));
    write(repo, 'big.txt', `${'a'.repeat(maxSourceFileBytes)}tail`);
    write(repo, 'real/inner.md', 'inner\n');
    const base = commitAll(repo, 'base');
    const linked = link(repo, 'through', 'real');
    const states = changeFileStates(repo, { base, head: base }, true);
    assert.equal(states('big.txt').base!.length, maxSourceFileBytes);
    assert.equal(states('big.txt').change!.length, maxSourceFileBytes);
    assert.equal(states('real/inner.md').change, 'inner\n');
    if (linked) assert.equal(states('through/inner.md').change, null);
  });
});
