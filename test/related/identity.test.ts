import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { addressOf, gitHubRepositoryOf, hasWildcard, identityProblem, isFullCommitName, matchesPattern, normalIdentity, normalRevision, ownerOf, ownerProblem, parseAddress, patternProblem, refNameProblem, revisionProblem, sameIdentity } from '../../src/related/identity.ts';
import { git } from '../helpers/git.ts';

describe('identityProblem', () => {
  it('accepts a host, a slash and a path of 1 to 10 segments', () => {
    for (const identity of ['git.example.com/shop/billing-db', 'github.com/python/cpython', 'localhost/a', 'git.example.com:8443/team/sub/repo', 'h.io/a.b_c-d~e', `h.io/${Array.from({ length: 10 }, () => 'a').join('/')}`]) {
      assert.equal(identityProblem(identity), null, identity);
    }
  });

  it('refuses a scheme, a user, a wildcard, a .git end, a . or .. segment, an empty path and a path too long', () => {
    for (const identity of [
      'https://github.com/python/cpython',
      'git@github.com:python/cpython',
      'github.com',
      'github.com/',
      'github.com/python/cpython.git',
      'github.com/python/../cpython',
      'github.com/./cpython',
      'github.com/python//cpython',
      'github.com/py*',
      '*.example.com/a',
      '-x/a',
      'github.com/a b',
      `h.io/${Array.from({ length: 11 }, () => 'a').join('/')}`,
      `h.io/${'a'.repeat(300)}`,
      'host:99999/a',
    ]) {
      assert.notEqual(identityProblem(identity), null, identity);
    }
  });

  it('keeps the path as given and puts the host in lower case', () => {
    assert.equal(normalIdentity('GitHub.com/Python/CPython'), 'github.com/Python/CPython');
    assert.ok(sameIdentity('GitHub.com/Python/CPython', 'github.com/python/cpython'));
  });
});

describe('patternProblem and matchesPattern', () => {
  it('accepts * and ** in the path, and no wildcard in the host', () => {
    assert.equal(patternProblem('git.example.com/shop/api-*'), null);
    assert.equal(patternProblem('git.example.com/shop/**'), null);
    assert.equal(patternProblem('git.example.com/**/db'), null);
    assert.notEqual(patternProblem('*.example.com/shop/a'), null);
    assert.notEqual(patternProblem('git.example.com/shop/a?'), null);
    assert.ok(hasWildcard('git.example.com/shop/*'));
    assert.ok(!hasWildcard('git.example.com/shop/a'));
  });

  it('matches * within one segment and ** across zero or more segments, with no difference of case', () => {
    const rows: [string, string, boolean][] = [
      ['git.example.com/shop/billing-db', 'git.example.com/shop/billing-db', true],
      ['git.example.com/shop/billing-db', 'Git.Example.com/Shop/Billing-DB', true],
      ['git.example.com/shop/api-*', 'git.example.com/shop/api-gateway', true],
      ['git.example.com/shop/api-*', 'git.example.com/shop/api-', true],
      ['git.example.com/shop/api-*', 'git.example.com/shop/api-a/b', false],
      ['git.example.com/shop/*', 'git.example.com/shop/a', true],
      ['git.example.com/shop/*', 'git.example.com/shop/a/b', false],
      ['git.example.com/shop/**', 'git.example.com/shop/a/b', true],
      ['git.example.com/shop/**', 'git.example.com/shop', false],
      ['git.example.com/**/db', 'git.example.com/db', true],
      ['git.example.com/**/db', 'git.example.com/a/b/db', true],
      ['git.example.com/**', 'git.example.com/a', true],
      ['git.example.com/shop/*', 'other.example.com/shop/a', false],
      ['git.example.com/shop/a**b', 'git.example.com/shop/axyb', true],
      ['git.example.com/shop/a.b', 'git.example.com/shop/axb', false],
    ];
    for (const [pattern, identity, expected] of rows) assert.equal(matchesPattern(pattern, identity), expected, `${pattern} ~ ${identity}`);
  });

  it('matches nothing when the identity is not in its form', () => {
    assert.equal(matchesPattern('git.example.com/**', 'git.example.com/a.git'), false);
    assert.equal(matchesPattern('git.example.com/**', 'https://git.example.com/a'), false);
  });
});

// R1, R3 and TD8 of the related repositories of a listed owner.
describe('ownerOf and ownerProblem', () => {
  it('gives the host and the path without its last segment, in lower case, and null where there is no owner', () => {
    assert.equal(ownerOf('GitHub.com/Acme/API'), 'github.com/acme');
    assert.equal(ownerOf('git.example.com/shop/team/billing-db'), 'git.example.com/shop/team', 'a path of 3 segments has an owner of 2');
    assert.equal(ownerOf('ghe.example.com:8443/team/core'), 'ghe.example.com:8443/team', 'the port is a part of the host');
    assert.equal(ownerOf('git.example.com/billing-db'), null, 'a path of one segment');
    assert.equal(ownerOf('billing-db'), null, 'no identity');
    assert.equal(ownerOf('https://github.com/acme/api'), null, 'an address');
  });

  it('takes the owner of each identity as an owner, and refuses a wildcard character and a path that leaves no segment for a repository', () => {
    const ten = `git.example.com/${Array.from({ length: 10 }, (_, index) => `s${String(index)}`).join('/')}`;
    assert.equal(identityProblem(ten), null, 'the longest path of an identity');
    for (const identity of ['github.com/acme/api', 'git.example.com/shop/team/billing-db', ten]) assert.equal(ownerProblem(ownerOf(identity)!), null, identity);
    assert.match(ownerProblem(ten)!, /1 to 9 segments/, 'no identity has this owner');
    assert.match(ownerProblem('github.com/*')!, /no wildcard character/);
    assert.notEqual(ownerProblem('github.com'), null);
    assert.notEqual(ownerProblem('github.com/acme/'), null);
  });
});

describe('gitHubRepositoryOf', () => {
  it('gives the host in lower case, the owner and the name of a path of 2 segments, as given', () => {
    assert.deepEqual(gitHubRepositoryOf('GitHub.com/Acme/API'), { host: 'github.com', owner: 'Acme', repository: 'API' });
    assert.deepEqual(gitHubRepositoryOf('ghe.example.com:8443/team/core'), { host: 'ghe.example.com:8443', owner: 'team', repository: 'core' }, 'the port is a part of the host');
  });

  it('gives null for a path of 1 segment or of 3, and for a text that is not an identity', () => {
    assert.equal(gitHubRepositoryOf('github.com/api'), null, 'a path of one segment');
    assert.equal(gitHubRepositoryOf('git.example.com/shop/team/billing-db'), null, 'a path of 3 segments');
    assert.equal(gitHubRepositoryOf('github.com/acme/api.git'), null, 'not an identity');
    assert.equal(gitHubRepositoryOf('https://github.com/acme/api'), null, 'an address');
  });
});

describe('revisionProblem', () => {
  it('reads the name of a commit as 7 to 40 hexadecimal characters, in lower case', () => {
    assert.equal(revisionProblem({ kind: 'commit', name: 'ABCDEF1' }), null);
    assert.deepEqual(normalRevision({ kind: 'commit', name: 'ABCDEF1' }), { kind: 'commit', name: 'abcdef1' });
    assert.equal(revisionProblem({ kind: 'commit', name: 'a'.repeat(40) }), null);
    assert.ok(isFullCommitName('a'.repeat(40)));
    assert.ok(!isFullCommitName('a'.repeat(39)));
    for (const name of ['abcdef', 'a'.repeat(41), 'a'.repeat(64), 'xyz1234', 'HEAD']) assert.notEqual(revisionProblem({ kind: 'commit', name }), null, name);
  });

  it('reads the number of a pull request as digits only', () => {
    assert.equal(revisionProblem({ kind: 'pull-request', name: '45' }), null);
    for (const name of ['0', '-1', '45a', '#45', '']) assert.notEqual(revisionProblem({ kind: 'pull-request', name }), null, name);
  });

  it('refuses a branch @{-1}, a leading dash and a glob character', () => {
    for (const name of ['@{-1}', '-x', 'a*', 'a?', 'a[b', 'a b', 'a..b', 'a.lock', '.a', 'a/', '@']) assert.notEqual(revisionProblem({ kind: 'branch', name }), null, name);
    for (const name of ['main', 'release/2.3', 'v2.3.0', 'feat/x-y_z']) assert.equal(revisionProblem({ kind: 'tag', name }), null, name);
  });

  it('agrees with git check-ref-format refs/heads/<name> on every name it accepts', () => {
    const directory = mkdtempSync(join(tmpdir(), 'dr-ref-format-'));
    try {
      const names = ['main', 'release/2.3', 'v2.3.0', 'a..b', 'a.lock', 'a/.b', '@', 'a@{b', 'a b', 'a~1', 'a^', 'a:b', 'a\\b', 'a//b', 'a/', 'a.', 'x/y.lock/z', 'ünïcode', 'a@b'];
      for (const name of names) {
        let accepted = true;
        try {
          git(directory, 'check-ref-format', `refs/heads/${name}`);
        } catch {
          accepted = false;
        }
        if (refNameProblem(name) === null) assert.ok(accepted, `git accepts ${name}, which the module accepts`);
        else if (accepted) assert.ok(/[*?[]/.test(name) || name.startsWith('-') || name === '@', `only the stricter rules refuse what git accepts: ${name}`);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('parseAddress and addressOf', () => {
  it('reads the 3 forms, removes .git and ignores a user and a password of HTTPS', () => {
    assert.deepEqual(parseAddress('https://github.com/python/cpython.git'), { identity: 'github.com/python/cpython', form: 'https', user: null, port: null });
    assert.deepEqual(parseAddress('https://x-access-token:ghs_secret@github.com/python/cpython'), { identity: 'github.com/python/cpython', form: 'https', user: null, port: null });
    assert.deepEqual(parseAddress('https://git.example.com:8443/shop/db/'), { identity: 'git.example.com:8443/shop/db', form: 'https', user: null, port: null });
    assert.deepEqual(parseAddress('ssh://git@git.example.com:2222/shop/db.git'), { identity: 'git.example.com/shop/db', form: 'ssh', user: 'git', port: 2222 });
    assert.deepEqual(parseAddress('git@github.com:python/cpython.git'), { identity: 'github.com/python/cpython', form: 'scp', user: 'git', port: null });
  });

  it('gives no identity for another scheme or a local path', () => {
    for (const address of ['http://github.com/a/b', 'file:///srv/repo', '/srv/repo', 'C:/repo', 'git://github.com/a/b', 'https://github.com/']) assert.equal(parseAddress(address), null, address);
  });

  it('builds the address in the form of the template, with no user or password of HTTPS', () => {
    assert.equal(addressOf('github.com/python/cpython', null), 'https://github.com/python/cpython');
    assert.equal(addressOf('github.com/python/cpython', parseAddress('https://tok:x@github.com/shop/a')), 'https://github.com/python/cpython');
    assert.equal(addressOf('git.example.com/shop/db', parseAddress('ssh://git@git.example.com:2222/shop/a')), 'ssh://git@git.example.com:2222/shop/db');
    assert.equal(addressOf('github.com/python/cpython', parseAddress('git@github.com:shop/a.git')), 'git@github.com:python/cpython');
  });

  it('drops the password of an ssh:// address, so it never reaches the address it builds', () => {
    const template = parseAddress('ssh://deploy:s3cret@git.example.com/o/r.git');
    assert.deepEqual(template, { identity: 'git.example.com/o/r', form: 'ssh', user: 'deploy', port: null });
    assert.equal(addressOf('git.example.com/o/r', template), 'ssh://deploy@git.example.com/o/r');
    assert.deepEqual(parseAddress('ssh://:s3cret@git.example.com/o/r'), { identity: 'git.example.com/o/r', form: 'ssh', user: null, port: null });
    assert.equal(addressOf('git.example.com/o/r', parseAddress('ssh://:s3cret@git.example.com/o/r')), 'ssh://git.example.com/o/r');
  });
});
