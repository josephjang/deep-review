import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { GitOutcome } from '../../src/related/git.ts';
import { RelatedGit } from '../../src/related/git.ts';
import { ensureStore, fetchIntoStore, storeDirectory, storeName, storePath } from '../../src/related/store.ts';
import { relatedMachine } from '../helpers/related.ts';
import { commitAll, git, write } from '../helpers/repository.ts';

const identity = 'git.example.com/shop/api';

/** A runner that records, at each call, whether the store's directory exists, and fails the call that `fails` matches. */
class WatchingGit extends RelatedGit {
  readonly seen: { readonly args: readonly string[]; readonly storeExists: boolean }[] = [];
  readonly store: string;
  readonly fails: (args: readonly string[]) => boolean;
  constructor(environment: NodeJS.ProcessEnv, store: string, fails: (args: readonly string[]) => boolean = () => false) {
    super({ environment, timeoutMs: 60_000 });
    this.store = store;
    this.fails = fails;
  }
  override run(gitDir: string, args: readonly string[], onLine?: (line: string) => void, timeoutMs?: number): Promise<GitOutcome> {
    this.seen.push({ args, storeExists: existsSync(this.store) });
    if (this.fails(args)) return Promise.resolve({ ok: false, status: 1, stdout: '', stderr: 'error: a test failure', timedOut: false, stdoutOverflow: false, spawnError: null });
    return super.run(gitDir, args, onLine, timeoutMs);
  }
}

/** The settings each store has once it is made. */
const settingsOf = (path: string): { hooksPath: string; symlinks: string } => ({ hooksPath: git(path, 'config', 'core.hooksPath'), symlinks: git(path, 'config', 'core.symlinks') });

describe('the making of a store', () => {
  it('makes the store whole before its directory exists, so a second process never sees a store in the making', async (t) => {
    const machine = relatedMachine(t);
    const path = storePath(machine.checkpointRoot, identity);
    const watching = new WatchingGit(machine.environment, path);
    assert.deepEqual(await ensureStore(watching, machine.checkpointRoot, identity, 'linux'), { kind: 'made', path });
    assert.deepEqual(watching.seen.map((call) => call.args[0]), ['init', 'config', 'config']);
    assert.deepEqual(watching.seen.map((call) => call.storeExists), [false, false, false], 'no call runs while the store directory exists');
    assert.deepEqual(settingsOf(path), { hooksPath: join(path, 'no-hooks'), symlinks: 'false' });
    assert.deepEqual(readdirSync(storeDirectory(machine.checkpointRoot)), [storeName(identity)], 'no directory in the making is left');
  });

  it('leaves neither the store nor its making when a step fails, and the next make makes it', async (t) => {
    const machine = relatedMachine(t);
    const path = storePath(machine.checkpointRoot, identity);
    const failing = new WatchingGit(machine.environment, path, (args) => args.includes('core.symlinks'));
    const failed = await ensureStore(failing, machine.checkpointRoot, identity, 'linux');
    assert.equal(failed.kind, 'failed');
    assert.equal(failed.kind === 'failed' ? failed.what : null, 'git config');
    assert.deepEqual(readdirSync(storeDirectory(machine.checkpointRoot)), []);
    assert.deepEqual(await ensureStore(machine.git, machine.checkpointRoot, identity, 'linux'), { kind: 'made', path });
    assert.deepEqual(settingsOf(path), { hooksPath: join(path, 'no-hooks'), symlinks: 'false' });
  });

  it('tries a rename that a second process refuses as busy again, and fails with the code and no path once the time is out', async (t) => {
    const machine = relatedMachine(t);
    const path = storePath(machine.checkpointRoot, identity);
    const busy = (): never => {
      throw Object.assign(new Error(`EPERM: operation not permitted, rename '${path}'`), { code: 'EPERM' });
    };
    let refusals = 2;
    const busyTwice = (from: string, to: string): void => {
      if (refusals-- > 0) busy();
      renameSync(from, to);
    };
    assert.deepEqual(await ensureStore(machine.git, machine.checkpointRoot, identity, 'win32', busyTwice), { kind: 'made', path });
    rmSync(path, { recursive: true, force: true });
    const failed = await ensureStore(machine.git, machine.checkpointRoot, identity, 'win32', busy);
    assert.equal(failed.kind, 'failed');
    assert.equal(failed.kind === 'failed' ? failed.outcome.spawnError : null, 'the new store could not be renamed into place (EPERM)');
    assert.deepEqual(readdirSync(storeDirectory(machine.checkpointRoot)), [], 'neither the store nor its making is left');
  });

  it('removes the directories in the making that killed makes left, and makes the store with every setting', async (t) => {
    const machine = relatedMachine(t);
    const path = storePath(machine.checkpointRoot, identity);
    const directory = storeDirectory(machine.checkpointRoot);
    // A make killed after `git init`, before its settings, and one killed after its `mkdir`.
    const initialized = join(directory, `${storeName(identity)}.making-1`);
    mkdirSync(initialized, { recursive: true });
    git(directory, '--git-dir', initialized, 'init', '--bare', '--quiet', '--template=');
    mkdirSync(join(directory, `${storeName(identity)}.making-2`));
    const other = join(directory, `${storeName('git.example.com/shop/other')}.making-3`);
    mkdirSync(other);
    assert.deepEqual(await ensureStore(machine.git, machine.checkpointRoot, identity, 'linux'), { kind: 'made', path });
    assert.deepEqual(settingsOf(path), { hooksPath: join(path, 'no-hooks'), symlinks: 'false' });
    assert.deepEqual(readdirSync(directory).sort(), [storeName(identity), `${storeName('git.example.com/shop/other')}.making-3`].sort(), 'the making of another store, under its own lock, stays');
  });
});

describe('the fetch into a store', () => {
  it('starts no automatic maintenance with a fetch, so nothing of the fetch outlives the lock of the store', async (t) => {
    const machine = relatedMachine(t);
    const remote = machine.remote(identity);
    const path = storePath(machine.checkpointRoot, identity);
    assert.equal((await ensureStore(machine.git, machine.checkpointRoot, identity, 'linux')).kind, 'made');
    // Each fetch keeps its pack, and a second pack would start the collection of garbage, which the fetch does not start.
    git(path, 'config', 'transfer.unpackLimit', '1');
    git(path, 'config', 'gc.autoPackLimit', '1');
    const pack = join(path, 'objects', 'pack');
    const packs = (): number => readdirSync(pack).filter((name) => name.endsWith('.pack')).length;
    const locks = (): string[] => readdirSync(path).filter((name) => name.endsWith('.lock'));
    for (const n of [1, 2, 3]) {
      if (n > 1) {
        write(remote, `f${String(n)}.txt`, `${String(n)}\n`);
        commitAll(remote, `commit ${String(n)}`);
      }
      const commit = git(remote, 'rev-parse', 'HEAD');
      assert.equal(await fetchIntoStore(machine.git, machine.checkpointRoot, identity, join(remote, '.git'), commit), null);
      assert.deepEqual({ packs: packs(), locks: locks() }, { packs: n, locks: [] }, `fetch ${String(n)} kept its pack and started no collection of garbage`);
      assert.equal(git(path, 'rev-parse', `refs/related/${commit}`), commit);
    }
  });
});
