import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, chmodSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { batchSshCommand, cleanDetail, failureDetail, RelatedGit, relatedGitEnvironment, sshVariantOf } from '../../src/related/git.ts';
import { temporaryDirectory } from '../helpers/repository.ts';

const noConfig = (): string | null => null;
const configOf = (values: Record<string, string>) => (key: string): string | null => values[key] ?? null;

describe('the git of the related repositories', () => {
  it('writes a bounded batch, closes input, and handles a child refusing it', async (t) => {
    const directory = temporaryDirectory(t, 'dr-related-input-');
    const git = new RelatedGit({ environment: process.env, operatorConfig: noConfig });
    const store = join(directory, 'store');
    assert.equal((await git.run(store, ['init', '--bare', '--quiet', '--template='])).ok, true);
    for (const input of [Buffer.alloc(0), Buffer.from('가\n'), Buffer.alloc(16 * 1024 * 1024, 65)]) {
      const chunks: Buffer[] = [];
      const outcome = await git.stream(store, ['hash-object', '--stdin'], (chunk) => {
        chunks.push(chunk);
        return false;
      }, undefined, input);
      assert.equal(outcome.ok, true);
      const hash = createHash('sha1').update(`blob ${String(input.length)}\0`).update(input).digest('hex');
      assert.equal(Buffer.concat(chunks).toString(), hash + '\n');
    }
    assert.throws(() => git.stream(store, ['hash-object', '--stdin'], () => false, undefined, Buffer.alloc(16 * 1024 * 1024 + 1)), /batch input exceeds/);
    const refused = await git.stream(store, ['not-a-git-command'], () => false, undefined, Buffer.alloc(1024 * 1024));
    assert.equal(refused.ok, false);
    assert.equal(refused.timedOut, false);
  });

  it('puts ssh in batch mode, gives a plink command -batch, and keeps any other command of the operator', () => {
    assert.equal(batchSshCommand({}, noConfig, 'linux'), 'ssh -o BatchMode=yes', 'no command: ssh never asks');
    assert.equal(batchSshCommand({ GIT_SSH_COMMAND: 'ssh -i key' }, noConfig, 'linux'), null, 'the operator\'s command stays');
    assert.equal(batchSshCommand({}, configOf({ 'core.sshCommand': 'ssh -F cfg' }), 'linux'), null);
    assert.equal(batchSshCommand({ GIT_SSH_COMMAND: '/opt/fake-ssh' }, configOf({ 'ssh.variant': 'plink' }), 'linux'), '/opt/fake-ssh -batch', 'the global ssh.variant names plink');
    assert.equal(batchSshCommand({ GIT_SSH: 'C:\\Program Files\\PuTTY\\plink.exe' }, noConfig, 'win32'), '"C:\\Program Files\\PuTTY\\plink.exe" -batch', 'the name of the program names plink');
    assert.equal(batchSshCommand({}, configOf({ 'core.sshCommand': 'TortoisePlink.exe -l git' }), 'win32'), 'TortoisePlink.exe -l git -batch');
    assert.equal(batchSshCommand({ GIT_SSH_COMMAND: 'plink', GIT_SSH_VARIANT: 'ssh' }, noConfig, 'linux'), null, 'GIT_SSH_VARIANT wins over the name, as in git');
    assert.equal(sshVariantOf('"/opt/a b/plink" -v'), 'plink');
    assert.equal(sshVariantOf('/usr/bin/ssh'), 'ssh');
  });

  it('runs git with no repository variable, no program that asks, and no prompt', () => {
    const environment = relatedGitEnvironment({
      PATH: '/usr/bin', GIT_DIR: '/elsewhere/.git', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.extraheader', GIT_CONFIG_VALUE_0: 'AUTHORIZATION: basic x',
      GIT_ASKPASS: '/bin/askpass', SSH_ASKPASS: '/bin/askpass', GIT_CONFIG_GLOBAL: '/home/me/.gitconfig',
    }, 'linux', noConfig);
    for (const name of ['GIT_DIR', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0', 'GIT_ASKPASS', 'SSH_ASKPASS']) assert.equal(environment[name], undefined, name);
    assert.equal(environment.GIT_CONFIG_GLOBAL, '/home/me/.gitconfig', 'the global configuration of the operator still applies');
    assert.deepEqual([environment.GIT_TERMINAL_PROMPT, environment.GCM_INTERACTIVE, environment.GIT_LFS_SKIP_SMUDGE, environment.GIT_NO_LAZY_FETCH, environment.GIT_SSH_COMMAND], ['0', 'never', '1', '1', 'ssh -o BatchMode=yes']);
  });

  it('removes a user and a password from a detail, and names the setting in place of the path of a local clone', () => {
    assert.equal(cleanDetail('fatal: unable to access \'https://bot:ghp_secret@git.example.com/shop/api/\': 403'), 'fatal: unable to access \'https://git.example.com/shop/api/\': 403');
    assert.equal(cleanDetail('fatal: \'/home/me/src/api/.git\' is not a repository', ['/home/me/src/api', '/home/me/src/api/.git']), 'fatal: \'a clone of related.clones\' is not a repository');
    assert.equal(cleanDetail('x'.repeat(400)).length, 300);
    assert.equal(failureDetail({ ok: false, status: null, stdout: '', stderr: '', timedOut: true, stdoutOverflow: false, spawnError: null }, 'git fetch', 300_000), 'git fetch ran past 300 seconds');
    assert.equal(failureDetail({ ok: false, status: 128, stdout: '', stderr: '\nfatal: no\nmore\n', timedOut: false, stdoutOverflow: false, spawnError: null }, 'git fetch', 300_000), 'fatal: no');
    assert.equal(failureDetail({ ok: false, status: 0, stdout: 'x', stderr: '', timedOut: false, stdoutOverflow: true, spawnError: null }, 'git config', 300_000), 'git config wrote more than 16 MiB on standard output');
  });

  it('hides Windows paths with either separator and case, longest first, without rewriting other text', () => {
    const root = String.raw`C:\Users\Reviewer\checkpoint`;
    const store = `${root}\\related\\store\\abc`;
    for (const spelling of [store, store.replaceAll('\\', '/'), String.raw`c:/users\REVIEWER/checkpoint\related/STORE\ABC`]) {
      assert.equal(cleanDetail(`fatal: '${spelling}/config' denied; D:/Public/README unchanged`, ['', root, store]), "fatal: 'a clone of related.clones/config' denied; D:/Public/README unchanged");
    }
    assert.equal(cleanDetail(String.raw`C:\USERS\reviewer\checkpoint/config`, [root.replaceAll('\\', '/')]), 'a clone of related.clones/config');
    assert.equal(cleanDetail('//SERVER/Share/Checkpoint/config', [String.raw`\\server\share\checkpoint`]), 'a clone of related.clones/config');
    assert.equal(cleanDetail('C:/Private/[review]+(1)/config C:/Private/review1/config', [String.raw`C:\Private\[review]+(1)`]), 'a clone of related.clones/config C:/Private/review1/config');
    const outcome = { ok: false, status: 128, stdout: '', stderr: 'fatal: c:/users/reviewer/checkpoint/related/store/abc/config denied', timedOut: false, stdoutOverflow: false, spawnError: null };
    assert.equal(failureDetail(outcome, 'git fetch', 300_000, [root, store]), 'fatal: a clone of related.clones/config denied');
  });

  it('keeps POSIX hidden paths literal and case-sensitive', () => {
    const hidden = String.raw`/home/Reviewer/with\backslash`;
    assert.equal(cleanDetail(`${hidden}/config /home/reviewer/with/backslash/config`, [hidden]), 'a clone of related.clones/config /home/reviewer/with/backslash/config');
    assert.equal(cleanDetail('/home/Reviewer/config /home/reviewer/config', ['/home/Reviewer']), 'a clone of related.clones/config /home/reviewer/config');
  });

  it('gives the command of the global ssh.variant plink the option -batch, and a local core.sshCommand of a repository does not reach the call', async (t) => {
    const directory = temporaryDirectory(t, 'dr-related-ssh-');
    const recorded = join(directory, 'args');
    const fake = join(directory, 'fake-ssh');
    writeFileSync(fake, `#!/bin/sh\nprintf '%s\\n' "$@" > '${recorded}'\nexit 1\n`);
    chmodSync(fake, 0o755);
    const global = join(directory, 'global.gitconfig');
    writeFileSync(global, '[ssh]\n\tvariant = plink\n');
    const store = join(directory, 'store');
    const git = new RelatedGit({ environment: { ...process.env, GIT_CONFIG_GLOBAL: global, GIT_CONFIG_NOSYSTEM: '1', GIT_SSH_COMMAND: fake } });
    assert.equal(git.environment.GIT_SSH_COMMAND, `${fake} -batch`);
    await git.run(store, ['init', '--bare', '--quiet', '--template=']);
    await git.run(store, ['config', 'core.sshCommand', '/bin/false-local']);
    const outcome = await git.run(store, ['ls-remote', '--', 'ssh://git@git.example.com/shop/api', 'HEAD']);
    assert.equal(outcome.ok, false);
    if (process.platform === 'win32') return;
    assert.ok(existsSync(recorded), 'the fake ssh ran, not the local core.sshCommand');
    assert.ok(readFileSync(recorded, 'utf8').split('\n').includes('-batch'), readFileSync(recorded, 'utf8'));
  });

  it('kills git and each process below it at the time limit', { skip: process.platform === 'win32' ? 'the tree kill of Windows is tested with the workers' : false }, async (t) => {
    const directory = temporaryDirectory(t, 'dr-related-timeout-');
    const pidFile = join(directory, 'pid');
    const fake = join(directory, 'slow-ssh');
    writeFileSync(fake, `#!/bin/sh\necho $$ > '${pidFile}'\nexec sleep 30\n`);
    chmodSync(fake, 0o755);
    const git = new RelatedGit({ environment: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(directory, 'none'), GIT_SSH_COMMAND: fake }, timeoutMs: 1000 });
    const store = join(directory, 'store');
    await git.run(store, ['init', '--bare', '--quiet', '--template=']);
    const outcome = await git.run(store, ['ls-remote', '--', 'ssh://git.example.com/shop/api', 'HEAD']);
    assert.equal(outcome.timedOut, true);
    assert.equal(failureDetail(outcome, 'git ls-remote', git.timeoutMs), 'git ls-remote ran past 1 seconds');
    const pid = Number(readFileSync(pidFile, 'utf8').trim());
    const alive = (): boolean => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    for (let wait = 0; wait < 50 && alive(); wait += 1) await new Promise((done) => setTimeout(done, 20));
    assert.equal(alive(), false, 'the ssh below git is gone too');
  });

  /** A git that writes `done`, leaves a process below it holding standard output and standard error, and exits 0; the process writes its pid in `pidFile`. */
  const gitLeavingAProcess = (directory: string, pidFile: string): string => {
    const fake = join(directory, 'fake-git');
    writeFileSync(fake, `#!/bin/sh\nsleep 30 &\necho $! > '${pidFile}'\necho done\nexit 0\n`);
    chmodSync(fake, 0o755);
    return fake;
  };
  const isAlive = (pid: number): boolean => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  const posixOnly = { skip: process.platform === 'win32' ? 'a fake git here is a shell script' : false };

  it('gives what git wrote once git has exited, though a process below it still holds the output', posixOnly, async (t) => {
    const directory = temporaryDirectory(t, 'dr-related-left-');
    const pidFile = join(directory, 'pid');
    const git = new RelatedGit({ environment: process.env, operatorConfig: noConfig, file: gitLeavingAProcess(directory, pidFile), timeoutMs: 20_000, exitGraceMs: 200 });
    t.after(() => {
      try {
        process.kill(Number(readFileSync(pidFile, 'utf8').trim()), 'SIGKILL');
      } catch {
        // Already gone.
      }
    });
    const started = Date.now();
    const outcome = await git.run(join(directory, 'store'), ['fetch']);
    assert.ok(Date.now() - started < 10_000, `the call ended ${String(Date.now() - started)} ms after it started`);
    assert.deepEqual([outcome.ok, outcome.status, outcome.stdout, outcome.timedOut], [true, 0, 'done\n', false]);
  });

  it('kills the processes git left at the time limit, though git itself has exited', posixOnly, async (t) => {
    const directory = temporaryDirectory(t, 'dr-related-left-timeout-');
    const pidFile = join(directory, 'pid');
    const git = new RelatedGit({ environment: process.env, operatorConfig: noConfig, file: gitLeavingAProcess(directory, pidFile), timeoutMs: 500, exitGraceMs: 20_000 });
    const started = Date.now();
    const outcome = await git.run(join(directory, 'store'), ['fetch']);
    assert.ok(Date.now() - started < 10_000, `the call ended ${String(Date.now() - started)} ms after it started`);
    assert.deepEqual([outcome.ok, outcome.timedOut], [false, true]);
    const pid = Number(readFileSync(pidFile, 'utf8').trim());
    for (let wait = 0; wait < 50 && isAlive(pid); wait += 1) await new Promise((done) => setTimeout(done, 20));
    assert.equal(isAlive(pid), false, 'the process git left is gone');
  });

  /** A git that writes `bytes` bytes of `character` (one or two bytes of UTF-8) on standard output and exits 0. */
  const gitWriting = (directory: string, character: string, bytes: number): string => {
    const fake = join(directory, 'fake-git');
    writeFileSync(fake, `#!/bin/sh\nyes '${character}' | tr -d '\\n' | head -c ${String(bytes)}\n`);
    chmodSync(fake, 0o755);
    return fake;
  };
  const limit = 16 * 1024 * 1024;

  it('fails a call whose standard output passes its limit in bytes, so no caller parses a cut output', posixOnly, async (t) => {
    const directory = temporaryDirectory(t, 'dr-related-overflow-');
    const runOf = (character: string, bytes: number) => new RelatedGit({ environment: process.env, operatorConfig: noConfig, file: gitWriting(directory, character, bytes) }).run(join(directory, 'store'), ['config']);
    const whole = await runOf('a', limit);
    assert.deepEqual([whole.ok, whole.stdoutOverflow, whole.stdout.length], [true, false, limit], 'exactly the limit is whole');
    const over = await runOf('a', limit + 1);
    assert.deepEqual([over.ok, over.status, over.stdoutOverflow], [false, 0, true]);
    assert.equal(failureDetail(over, 'git config', 300_000), 'git config wrote more than 16 MiB on standard output');
    const wide = await runOf('é', limit + 2);
    assert.deepEqual([wide.ok, wide.stdoutOverflow], [false, true], 'the limit counts bytes, not characters: half as many characters of two bytes pass it');
    assert.equal(wide.stdout, 'é'.repeat(limit / 2), 'the bytes kept are decoded whole');
  });

  it('gives a stream its bytes as git wrote them, and stops git with a success once the reader has read enough', posixOnly, async (t) => {
    const directory = temporaryDirectory(t, 'dr-related-stream-');
    const total = limit + 1024;
    const git = new RelatedGit({ environment: process.env, operatorConfig: noConfig, file: gitWriting(directory, '\r', total), timeoutMs: 60_000 });
    let read = 0;
    const whole = await git.stream(join(directory, 'store'), ['cat-file'], (chunk) => {
      assert.ok(chunk.every((byte) => byte === 0x0d), 'a carriage return comes through as a byte');
      read += chunk.length;
      return false;
    });
    assert.deepEqual([whole.ok, whole.status, whole.stdout, read], [true, 0, '', total], 'a reader that never has enough reads all, past the limit of a kept output');
    read = 0;
    const stopped = await git.stream(join(directory, 'store'), ['cat-file'], (chunk) => {
      read += chunk.length;
      return true;
    });
    assert.deepEqual([stopped.ok, stopped.timedOut, stopped.stdoutOverflow], [true, false, false]);
    assert.ok(read < limit, `the reader stopped git after ${String(read)} bytes`);
  });
});
