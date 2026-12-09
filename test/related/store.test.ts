import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { GitOutcome } from '../../src/related/git.ts';
import { RelatedGit } from '../../src/related/git.ts';
import { ensureStore, storeDirectory, storeName, storePath } from '../../src/related/store.ts';
import { relatedMachine } from '../helpers/related.ts';
import { git } from '../helpers/repository.ts';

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
    if (this.fails(args)) return Promise.resolve({ ok: false, status: 1, stdout: '', stderr: 'error: a test failure', timedOut: false, spawnError: null });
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
