/**
 * The one runner of git for the related repositories (the design's section
 * "The fetch and the store" of a review that reads related repositories).
 * Each call names its repository with `--git-dir`, so git never finds the
 * clone under review from the directory it runs in, and each call has the
 * same environment and the same limits: no repository variable of the
 * engine's environment, no program that asks for a password, ssh in batch
 * mode, only the transports https, ssh and a local path, a time limit after
 * which code kills git and each process below it, and closed standard
 * input unless a caller supplies a bounded batch. On POSIX git starts in
 * a session of its own with no terminal, so ssh cannot ask on one.
 */
import { spawn } from 'node:child_process';
import { basename } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { pinVariables, withoutVariables } from '../runtime/environment.ts';
import { installedGit, runGitSync, withoutRepositoryVariables } from '../runtime/git-sync.ts';
import { killTreeNow, superviseChild } from '../runtime/process.ts';
import { relatedGitTimeoutMs } from './limits.ts';

/** What one call of git gave. */
export interface GitOutcome {
  /** Whether git exited with 0, or a reader stopped it once it had read enough. */
  readonly ok: boolean;
  /** The exit code, or null for a git that a signal ended or that never started. */
  readonly status: number | null;
  /** What git wrote on standard output, or the empty text when a reader took it as it came. */
  readonly stdout: string;
  readonly stderr: string;
  /** Whether code killed git at its time limit. */
  readonly timedOut: boolean;
  /** Whether git wrote more than the limit on standard output, so `stdout` is cut short and `ok` is false. */
  readonly stdoutOverflow: boolean;
  /** Why git did not start, or null. */
  readonly spawnError: string | null;
}

/** What the runner reads of the machine: the engine's environment, and the configuration of git outside each repository. */
export interface RelatedGitOptions {
  readonly environment: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  /** The time limit of each call; 300 seconds unless a test gives a shorter one. */
  readonly timeoutMs?: number;
  /** How long a call waits, once git has exited, for a process below it to let go of the output; 2 seconds unless a test gives another. */
  readonly exitGraceMs?: number;
  /** The program to start: the git `installedGit` names unless a test gives another. */
  readonly file?: string;
  /** The value of a key of the system or the global configuration of git, or null; read once, by `git config --global` and then `--system` unless a test gives its own. */
  readonly operatorConfig?: (key: string) => string | null;
}

/** The settings of each call: no program that asks for a password, and only the transports https, ssh and a local path (`file` only when the user names it, which a local path and an address the operator's `insteadOf` gives are). */
export const relatedGitSettings: readonly string[] = [
  '-c', 'core.askPass=',
  '-c', 'credential.interactive=never',
  '-c', 'protocol.allow=never',
  '-c', 'protocol.https.allow=always',
  '-c', 'protocol.ssh.allow=always',
  '-c', 'protocol.file.allow=user',
];

/** The most bytes of standard error a call keeps, and of standard output when no reader takes it as it comes. */
const maxStderrBytes = 64 * 1024;
const maxStdoutBytes = 16 * 1024 * 1024;

/** How long a call waits, once git has exited, for each pipe to close before it gives what it read. */
const defaultExitGraceMs = 2000;

/** The bytes of one output of git, at most `limit` of them, decoded once at the end so no chunk cuts a character in two. */
class CappedOutput {
  readonly #limit: number;
  readonly #chunks: Buffer[] = [];
  #kept = 0;
  /** Whether git wrote more than the limit. */
  overflowed = false;

  constructor(limit: number) {
    this.#limit = limit;
  }

  add(chunk: Buffer): void {
    const room = this.#limit - this.#kept;
    if (chunk.length > room) this.overflowed = true;
    if (room <= 0) return;
    const kept = chunk.length > room ? chunk.subarray(0, room) : chunk;
    this.#chunks.push(kept);
    this.#kept += kept.length;
  }

  text(): string {
    return Buffer.concat(this.#chunks).toString('utf8');
  }
}

/**
 * Kill the process group of a git that has already exited, on POSIX, where
 * git leads a group of its own. A process below git that still holds a pipe
 * keeps the group, and so its number, from being reused; a group that has
 * emptied gives ESRCH, which is what this wants anyway.
 */
function killLeftGroup(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // The group is gone.
  }
}

/** The value of `key` in the global and then the system configuration of git, or null; it reads no repository. */
function configOutsideRepositories(environment: NodeJS.ProcessEnv): (key: string) => string | null {
  return (key) => {
    for (const scope of ['--global', '--system']) {
      try {
        const value = runGitSync(['config', scope, '--get', key], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: environment }).trim();
        if (value !== '') return value;
      } catch {
        // No such key in this scope, or no such file: the next scope.
      }
    }
    return null;
  };
}

/** The variant of ssh a command names by its program, as git finds it: plink and tortoiseplink by their names, with or without `.exe`, and ssh for each other program. */
export function sshVariantOf(command: string): string {
  const program = /^\s*(?:"([^"]+)"|'([^']+)'|(\S+))/.exec(command);
  const name = basename((program?.[1] ?? program?.[2] ?? program?.[3] ?? '').replaceAll('\\', '/')).toLowerCase().replace(/\.exe$/, '');
  return name === 'plink' || name === 'tortoiseplink' ? name : 'ssh';
}

/** A path quoted for the shell that git runs `GIT_SSH_COMMAND` in. */
const quotedProgram = (path: string, platform: NodeJS.Platform): string => (platform === 'win32' ? `"${path}"` : `'${path.replaceAll("'", "'\\''")}'`);

/**
 * The value of `GIT_SSH_COMMAND` that keeps ssh from asking anything, or
 * null to keep the command of the operator as it is. A command for SSH is
 * `GIT_SSH_COMMAND`, `GIT_SSH` or `core.sshCommand`, in the order in which
 * git takes them. A command of the variant plink or tortoiseplink gets
 * `-batch`; with no command, ssh gets `-o BatchMode=yes`. The variant
 * comes from `GIT_SSH_VARIANT` or `ssh.variant`, or from the name of the
 * program. `core.sshCommand` and `ssh.variant` are read outside each
 * repository, so the clone under review cannot set them for a fetch.
 */
export function batchSshCommand(environment: NodeJS.ProcessEnv, operatorConfig: (key: string) => string | null, platform: NodeJS.Platform): string | null {
  const gitSsh = environment.GIT_SSH;
  const command = environment.GIT_SSH_COMMAND || (gitSsh ? quotedProgram(gitSsh, platform) : null) || operatorConfig('core.sshCommand');
  const variant = (environment.GIT_SSH_VARIANT || operatorConfig('ssh.variant') || sshVariantOf(command ?? 'ssh')).toLowerCase();
  if (variant === 'plink' || variant === 'tortoiseplink') return `${command ?? 'ssh'} -batch`;
  return command === null ? 'ssh -o BatchMode=yes' : null;
}

/**
 * The environment of each call: the engine's without its repository
 * variables (including `GIT_CONFIG_COUNT` and its pairs) and without a
 * program that asks for a password, with no prompt on a terminal, no
 * download of a large file of Git LFS, no object fetched on demand into a
 * partial clone, and ssh in batch mode.
 */
export function relatedGitEnvironment(environment: NodeJS.ProcessEnv, platform: NodeJS.Platform, operatorConfig?: (key: string) => string | null): NodeJS.ProcessEnv {
  const clean = withoutVariables(withoutRepositoryVariables(environment, platform), ['GIT_ASKPASS', 'SSH_ASKPASS'], platform);
  const ssh = batchSshCommand(clean, operatorConfig ?? configOutsideRepositories(clean), platform);
  return pinVariables(clean, {
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    GIT_LFS_SKIP_SMUDGE: '1',
    GIT_NO_LAZY_FETCH: '1',
    ...(ssh === null ? {} : { GIT_SSH_COMMAND: ssh }),
  }, platform);
}

/** The runner of git for the related repositories of one invocation. */
export class RelatedGit {
  readonly #environment: NodeJS.ProcessEnv;
  readonly #platform: NodeJS.Platform;
  readonly #file: string;
  readonly timeoutMs: number;
  readonly #exitGraceMs: number;

  constructor(options: RelatedGitOptions) {
    this.#platform = options.platform ?? process.platform;
    this.#environment = relatedGitEnvironment(options.environment, this.#platform, options.operatorConfig);
    this.#file = options.file ?? installedGit(this.#platform);
    this.timeoutMs = options.timeoutMs ?? relatedGitTimeoutMs;
    this.#exitGraceMs = options.exitGraceMs ?? defaultExitGraceMs;
  }

  /** The environment each call has, for a test to read. */
  get environment(): NodeJS.ProcessEnv {
    return this.#environment;
  }

  /**
   * Run git on the repository `gitDir` with `args`, and wait for it. With
   * `onLine`, code reads standard output as a stream, line by line, as for
   * the many refs of a large repository. A timeout kills git and each
   * process below it, such as ssh and a helper for credentials. A process
   * below git that outlives it and keeps its output open, such as an ssh
   * master, does not hold the call: once git has exited the call waits the
   * grace and then gives what it read, and a time limit that comes before
   * kills the group git led even though git itself is gone.
   */
  run(gitDir: string, args: readonly string[], onLine?: (line: string) => void, timeoutMs = this.timeoutMs): Promise<GitOutcome> {
    if (onLine === undefined) return this.#call(gitDir, args, null, timeoutMs);
    return this.#call(gitDir, args, (output) => {
      createInterface({ input: output, crlfDelay: Infinity }).on('line', onLine);
    }, timeoutMs);
  }

  /**
   * Run git as `run` does, and give each chunk of standard output to
   * `onChunk` as bytes, keeping none of it, for a reader that counts what
   * git wrote by bytes (a newline, where readline also ends a line at a
   * lone carriage return). Once `onChunk` gives true, it has read enough:
   * code stops reading, kills git and each process below it, and the call
   * succeeds, so a large output is never read to its end for nothing.
   * Optional input is one finite batch, at most 16 MiB, closed after writing.
   */
  stream(gitDir: string, args: readonly string[], onChunk: (chunk: Buffer) => boolean, timeoutMs = this.timeoutMs, input?: Buffer): Promise<GitOutcome> {
    if (input !== undefined && input.length > maxStdoutBytes) throw new RangeError('Git batch input exceeds 16 MiB');
    return this.#call(gitDir, args, (output, stop) => {
      output.on('data', (chunk: Buffer) => {
        if (onChunk(chunk)) stop();
      });
    }, timeoutMs, input);
  }

  /** One call of git; `read` takes standard output and may stop git once it has read enough, or is null to keep the output, capped, in `stdout`. */
  #call(gitDir: string, args: readonly string[], read: ((output: Readable, stop: () => void) => void) | null, timeoutMs: number, input?: Buffer): Promise<GitOutcome> {
    const ownGroup = this.#platform !== 'win32';
    return new Promise((resolve) => {
      let child;
      try {
        child = spawn(this.#file, ['--git-dir', gitDir, ...relatedGitSettings, ...args], {
          env: this.#environment,
          stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
          windowsHide: true,
          detached: ownGroup,
        });
      } catch (error) {
        resolve({ ok: false, status: null, stdout: '', stderr: '', timedOut: false, stdoutOverflow: false, spawnError: (error as Error).message });
        return;
      }
      superviseChild(child);
      const stdout = new CappedOutput(maxStdoutBytes);
      // Only the first line of the error is used, so a cut standard error stays silent.
      const stderr = new CappedOutput(maxStderrBytes);
      let timedOut = false;
      let stopped = false;
      let settled = false;
      let spawnError: string | null = null;
      if (child.stdin !== null) {
        child.stdin.on('error', (error: Error) => {
          if (!stopped && !timedOut) spawnError = error.message;
        });
        child.stdin.end(input);
      }
      child.stderr!.on('data', (chunk: Buffer) => {
        stderr.add(chunk);
      });
      if (read === null) {
        child.stdout!.on('data', (chunk: Buffer) => {
          stdout.add(chunk);
        });
      } else {
        read(child.stdout!, () => {
          if (stopped || settled) return;
          stopped = true;
          child.stdout!.destroy();
          killTreeNow(child);
        });
      }
      let grace: NodeJS.Timeout | undefined;
      const finish = (status: number | null): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(grace);
        // A process below git may still hold the pipes: let go of them, which also lets the child close.
        child.stdin?.destroy();
        child.stdout!.destroy();
        child.stderr!.destroy();
        // A cut standard output fails the call, so no caller parses half of a record; a reader that stopped git had read what it needed.
        const stdoutOverflow = stdout.overflowed;
        resolve({ ok: (status === 0 || stopped) && !timedOut && !stdoutOverflow && spawnError === null, status, stdout: stdout.text(), stderr: stderr.text(), timedOut, stdoutOverflow, spawnError });
      };
      const timer = setTimeout(() => {
        timedOut = true;
        if (killTreeNow(child).status !== 'not-running') return;
        // Git has exited, yet a process below it holds a pipe, or the call would have ended.
        if (ownGroup) killLeftGroup(child.pid);
        finish(child.exitCode);
      }, timeoutMs);
      child.once('error', (error) => {
        spawnError = error.message;
      });
      child.once('exit', (status) => {
        grace = setTimeout(() => {
          // One more turn of the event loop reads what is left in the pipes, in case the loop was busy for the grace.
          setImmediate(() => {
            finish(status);
          });
        }, this.#exitGraceMs);
      });
      child.once('close', (status) => {
        finish(status);
      });
    });
  }
}

/**
 * One line of detail of a failed call, for the record: the first line of
 * the error of git, the time limit, or the limit of standard output, with
 * no user or password of an
 * address and with each path in `hidden` (the path of a local clone)
 * replaced by the name of the setting, at most 300 characters.
 */
export function failureDetail(outcome: GitOutcome, what: string, timeoutMs: number, hidden: readonly string[] = []): string {
  if (outcome.timedOut) return `${what} ran past ${String(Math.round(timeoutMs / 1000))} seconds`;
  if (outcome.stdoutOverflow) return `${what} wrote more than ${String(maxStdoutBytes / (1024 * 1024))} MiB on standard output`;
  const line = (outcome.spawnError ?? outcome.stderr.split(/\r?\n/).map((text) => text.trim()).find((text) => text !== '') ?? `${what} exited with ${String(outcome.status)}`);
  return cleanDetail(line, hidden);
}

/** A line with no user or password of an address and no hidden path, at most 300 characters. */
export function cleanDetail(line: string, hidden: readonly string[] = []): string {
  let text = line.replace(/([a-z][a-z0-9+.-]*:\/\/)[^@/\s]*@/gi, '$1');
  for (const path of [...hidden].sort((a, b) => b.length - a.length)) {
    if (path === '') continue;
    // Git can print a native Windows path with different separators or case.
    // POSIX paths stay literal, including any backslashes in their names.
    if (/^(?:[A-Za-z]:[/\\]|\\\\)/.test(path)) {
      const pattern = path.split(/[/\\]/).map((part) => RegExp.escape(part)).join(String.raw`[/\\]`);
      text = text.replace(new RegExp(pattern, 'gi'), 'a clone of related.clones');
    } else text = text.split(path).join('a clone of related.clones');
  }
  text = text.trim();
  return (text === '' ? 'git gave no detail' : text).slice(0, 300);
}
