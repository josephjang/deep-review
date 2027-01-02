/**
 * The `deep-review` command (R1, R13 of the read-only review): `review` runs
 * a review to its report in the foreground and is resumable, `status` prints
 * the fold of a run, `report` the brief of a finished one (R16 of the brief
 * of a run), `abandon` closes one, `commit` turns a completed fix
 * run's revisions into commits (R17 of the fix pass), `answer` records a
 * person's answer to a question or a departure and applies it (R1 of
 * answers), `snapshot` is what
 * a fix worker runs after each finding (R6), and `claim` what it runs
 * before its first edit of a file outside its cluster (R1, R2 of commit
 * series integrity), `publish` posts a finished run of a pull request
 * as one review of it (R7 of the review on the pull request), `config`
 * shows, explains, checks and starts the configuration without a run
 * (R14 of the configuration), and `hook
 * session-start` is what the Claude Code plugin runs when a session starts
 * (R12 of the skill surface corrections). `src/cli.ts` is the entry point
 * of the bundle and of `npm run review` during development, and runs
 * `main` here.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Checkpoint } from './checkpoint/checkpoint.ts';
import { sessionStartOutput, storePowerShellWarning } from './runtime/claude-powershell.ts';
import { checkpointScratchKey, defaultScratchRoot } from './runtime/scratch.ts';
import { UnknownRunError } from './checkpoint/errors.ts';
import { answerNoteLengthV1, type Answer } from './checkpoint/events.ts';
import type { RunState } from './checkpoint/fold.ts';
import { ledgerFileName } from './checkpoint/ledger.ts';
import { locateCheckpoint } from './checkpoint/locate.ts';
import { engineIdentity, engineRolesRoot } from './engine.ts';
import { explainLines, initText, showLines, validateBytes } from './config/command.ts';
import { checkFlagsOf, dedicatedFlagValues, policyFlagsOf } from './config/flags.ts';
import { SettingFlagError } from './config/errors.ts';
import { cloneConfigPath, operatorConfigPath, readConfigBytes, repositoryConfigFile } from './config/files.ts';
import { flagLayerOf, parseSetFlag, requireBase, resolvedValue, withChangedPaths, type FlagLayer, type ScopeSettings } from './config/resolve.ts';
import { checkSettingNames, fileLayers, type FileLayer } from './config/settings.ts';
import { configurationSource, type ConfigurationSource } from './config/source.ts';
import { EngineError } from './errors.ts';
import { answeredName, answerRun, gradeRun, judgeOrigin, judgeValue, recordedAnswerWords } from './review/answer.ts';
import { findActiveRun, resolvePullRequestScope, runReview, type RequestedScope, type ReviewOutcome, type ScopeSource } from './review/controller.ts';
import { gitContent } from './review/content.ts';
import { ReviewRefusedError } from './review/errors.ts';
import { githubExecutableAdvice, resolveExecutable } from './review/executable.ts';
import type { Gh } from './github/gh.ts';
import { pullRequestPathOf, type PullRequestName } from './github/pull-request.ts';
import { acquireRunLock, acquireStartLock, takeRunLockByRequest, waitForLock, type ReleaseLock } from './review/lock.ts';
import { assembleRoles } from './roles/assemble.ts';
import { codexWindowsSandboxFlagProblem, invocationFlagProblem, maxConcurrency, readPolicy, rolesDigest, type PolicyFlags } from './review/policy.ts';
import { findingIdOf, findingNumberPattern, findingNumbers, noFindingPastTheLast, reviewStatus } from './review/state.ts';
import { candidateIdSchema, checkKinds, checkKindSchema, origins, originSchema, reviewValues, reviewValueSchema, riskGrades, riskGradeSchema, type CheckKind } from './review/vocabulary.ts';
import { removeBaseTrees } from './review/checks/base.ts';
import { RelatedRun } from './related/run.ts';
import { flagCheckSettings, noCheckSettings, type CheckSettings } from './review/checks/discover.ts';
import { claimFile, readHeld } from './review/claims.ts';
import { commitRun } from './review/commit.ts';
import { publishRun } from './review/publish.ts';
import { readManifest, takeSnapshot } from './review/snapshot.ts';
import { briefMarkdown, briefOf, briefChatForm } from './review/brief.ts';
import { findingBlockOf } from './review/report.ts';
import { briefJson } from './review/brief-json.ts';
import { rolesPlaceholder } from './review/continue-command.ts';
import { existingReportCopy, refreshReportCopy, reportInputOf, stoppedContinueCommand, type CopyContext } from './review/report-copy.ts';
import { roleSpendOf } from './review/spend.ts';
import { renderStats } from './review/stats-report.ts';
import { readableRuns, runIdOf } from './review/runs.ts';
import { fixLines } from './review/fix-lines.ts';
import { chooseReportRun, noReportWords, notShownLines, readableNow, readableNowWords, type ReportChoice } from './review/report-choice.ts';
import { describeRun, listedRuns, runListLines, unreadableRunsLine, type StatusContinuation } from './review/status.ts';
import { canonicalPath, isInside, sameDirectory } from './paths.ts';
import { isWindowsSandbox, windowsSandboxes } from './runtime/codex.ts';
import { defaultRuntimes } from './runtime/runtimes.ts';
import { resolveScopeRequest, scopeEnds, type NamedScope } from './scope/capture.ts';
import { EmptyChangeError } from './scope/errors.ts';
import { changedAgainstHead, commitCount, status as gitStatus } from './scope/git.ts';
import { askedMode, baseNameOf, type ShownScope } from './scope/scope-line.ts';

export const usage = `usage:
  deep-review review  --runtime claude|codex [--executable <path>] [--executable-arg <arg>]...
                      [--strong-model <model>] [--fast-model <model>]
                      [--last-commit | --worktree | --branch [--base <rev>] | --ref <ref> | --from <rev> --to <rev> [--merge-base] | --pr <number|URL>]
                      [--path <path>]... [--concurrency 1..${String(maxConcurrency)}] [--budget-usd <usd>] [--repo <dir>] [--roles <dir>]
                      [--set <setting>=<value>]... [--config <file>] [--no-repository-config]
                      [--fix [--fresh] [--check <kind>=<command>]... [--no-check <kind>]...]   (kind: ${checkKinds.join(', ')})
                      [--codex-windows-sandbox ${windowsSandboxes.join('|')}]   (with --runtime codex; applies on Windows)
  deep-review config  show --runtime claude|codex [the scope and setting flags of review] [--json] [--repo <dir>] [--roles <dir>]
  deep-review config  explain [<setting>]
  deep-review config  validate [<file>] [--layer repository|operator|clone|invocation] [--repo <dir>]
  deep-review config  init (--repository | --operator | --clone) [--repo <dir>] [--roles <dir>]
  deep-review status  [--run <id>] [--json] [--repo <dir>]
  deep-review status  --all [--every] [--repo <dir>]   (the runs of the checkpoint, newest first: the ${String(listedRuns)} newest, or every run with --every)
  deep-review report  [--run <id>] [--json | --brief | --fixes | --stats | --finding <number>] [--repo <dir>]   (the brief of a finished run, its block of one finding, a line for each fix, or its statistics; writes its copy again)
  deep-review abandon --reason <text> [--run <id>] [--repo <dir>]
  deep-review commit  [--run <id>] [--change-message <text>] [--repo <dir>]
  deep-review publish [--run <id>] [--dry-run] [--repo <dir>]   (posts the review of a finished run of --pr, with or without --fix, as one review of its pull request, a comment or, when review.approval and the review permit it, an approval; --dry-run prints it and records nothing)
  deep-review answer  --finding <number> (--option <n> | --accept | --reject) [--note <text>]
                      [--record-only] [--run <id>] [--budget-usd <usd>] [--roles <dir>] [--repo <dir>]
  deep-review answer  --risk ${riskGrades.join('|')} [--note <text>] [--run <id>] [--repo <dir>]   (your own grade of the risk of the change, beside deep-review's)
  deep-review answer  --finding <number> --origin ${origins.join('|')} [--note <text>] [--run <id>] [--repo <dir>]   (your own origin of a finding, beside deep-review's)
  deep-review answer  --finding <number> --review-value ${reviewValues.join('|')} [--note <text>] [--run <id>] [--repo <dir>]   (your own review value of a finding, beside the one deep-review read from the facts)
  deep-review snapshot --finding <index> --into <dir> [--repo <dir>]   (run by a fix worker after each finding, by its index in its batch from 0)
  deep-review claim   --path <path> --unit <key> --in <dir>   (run by a fix worker from the repository root before its first edit of a file outside its cluster)
  deep-review hook    session-start   (run by the Claude Code plugin when a session starts; prints a warning for the user, or nothing, and exits 0)

exit codes: 0 a report (the short form of its brief, then the path of its copy, the last line of stdout), a status, a brief, the commits made, a review posted or posted before (its URL the last line of stdout) or what a dry run would post, an answer recorded, a snapshot taken, a file claimed, a configuration shown, explained, valid or written, a session-start hook run; 2 a blocked run or a refusal, a review GitHub refused to take included, a configuration file with a problem or one config init would write over, an answer refused or its pass refused with the answer recorded included, a claim another cluster holds included, with the blocker and the operator's action or the holder on stderr; 1 any other error, a post whose outcome is unknown included, which the next publish settles.`;

const options = {
  runtime: { type: 'string' },
  executable: { type: 'string' },
  'executable-arg': { type: 'string', multiple: true },
  'strong-model': { type: 'string' },
  'fast-model': { type: 'string' },
  'last-commit': { type: 'boolean' },
  worktree: { type: 'boolean' },
  ref: { type: 'string' },
  from: { type: 'string' },
  to: { type: 'string' },
  'merge-base': { type: 'boolean' },
  branch: { type: 'boolean' },
  base: { type: 'string' },
  pr: { type: 'string' },
  set: { type: 'string', multiple: true },
  config: { type: 'string' },
  'no-repository-config': { type: 'boolean' },
  path: { type: 'string', multiple: true },
  concurrency: { type: 'string' },
  'budget-usd': { type: 'string' },
  repo: { type: 'string' },
  roles: { type: 'string' },
  run: { type: 'string' },
  json: { type: 'boolean' },
  all: { type: 'boolean' },
  every: { type: 'boolean' },
  reason: { type: 'string' },
  fix: { type: 'boolean' },
  fresh: { type: 'boolean' },
  check: { type: 'string', multiple: true },
  'no-check': { type: 'string', multiple: true },
  'codex-windows-sandbox': { type: 'string' },
  'change-message': { type: 'string' },
  finding: { type: 'string' },
  option: { type: 'string' },
  accept: { type: 'boolean' },
  reject: { type: 'boolean' },
  risk: { type: 'string' },
  origin: { type: 'string' },
  'review-value': { type: 'string' },
  note: { type: 'string' },
  'record-only': { type: 'boolean' },
  'dry-run': { type: 'boolean' },
  fixes: { type: 'boolean' },
  stats: { type: 'boolean' },
  brief: { type: 'boolean' },
  into: { type: 'string' },
  unit: { type: 'string' },
  in: { type: 'string' },
  layer: { type: 'string' },
  repository: { type: 'boolean' },
  operator: { type: 'boolean' },
  clone: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const;

type Values = ReturnType<typeof parseArgs<{ options: typeof options; allowPositionals: true; strict: true }>>['values'];

/** What the command writes to. */
export interface CommandIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly environment: NodeJS.ProcessEnv;
  readonly cwd: string;
  /**
   * The script the engine's own commands run with `node`: a fixer's
   * snapshot and claim, and the answer command a report names. The entry
   * passes itself, the bundle or `src/cli.ts`; `src/cli.ts` from the
   * sources by default, for a caller that runs `main` in its own process.
   */
  readonly engineEntry?: string;
  /** How long `abandon` waits for a lock another engine holds, by default `defaultAbandonWaitMs`. */
  readonly abandonWaitMs?: number;
}

/**
 * How long `abandon` waits for an engine to end (R4 of an abandon that ends
 * the engine). An engine sees the request between two steps of its own, and
 * a step can be a git command over the whole repository; on Windows it then
 * ends each worker's tree in turn with `taskkill`.
 */
const defaultAbandonWaitMs = 30_000;

/** The entry of the sources, which `main` names when its caller gives none. */
const sourceEntry = fileURLToPath(new URL('./cli.ts', import.meta.url));

/** The flags each command takes; any other given flag is refused by name. */
export const allowed: Record<string, readonly (keyof Values)[]> = {
  review: ['runtime', 'executable', 'executable-arg', 'strong-model', 'fast-model', 'last-commit', 'worktree', 'branch', 'base', 'pr', 'ref', 'from', 'to', 'merge-base', 'path', 'concurrency', 'budget-usd', 'repo', 'roles', 'fix', 'fresh', 'check', 'no-check', 'codex-windows-sandbox', 'set', 'config', 'no-repository-config', 'help'],
  status: ['run', 'json', 'all', 'every', 'repo', 'help'],
  // The flags of each subcommand of config are in `configAllowed`, which `configCommand` checks.
  config: [],
  abandon: ['reason', 'run', 'repo', 'help'],
  commit: ['run', 'change-message', 'repo', 'help'],
  publish: ['run', 'dry-run', 'repo', 'help'],
  answer: ['finding', 'option', 'accept', 'reject', 'risk', 'origin', 'review-value', 'note', 'record-only', 'run', 'budget-usd', 'roles', 'repo', 'help'],
  report: ['run', 'json', 'brief', 'fixes', 'stats', 'finding', 'repo', 'help'],
  snapshot: ['finding', 'into', 'repo', 'help'],
  claim: ['path', 'unit', 'in', 'help'],
  hook: ['help'],
};

/** A command-line mistake: the usage is printed with it. */
export class UsageError extends EngineError {
  override readonly name = 'UsageError';
}

function number(flag: string, text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  const value = Number(text);
  if (text.trim() === '' || !Number.isFinite(value)) throw new UsageError(`${flag} must be a number, not ${JSON.stringify(text)}`);
  return value;
}

/** Whether any scope flag is given, `--branch`, `--base` and `--pr` among them. */
export function hasScopeFlags(values: Values): boolean {
  return values['last-commit'] === true || values.worktree === true || values.branch === true || values.base !== undefined || values.pr !== undefined || values.ref !== undefined || values.from !== undefined || values.to !== undefined || values['merge-base'] === true || (values.path?.length ?? 0) > 0;
}

/**
 * The scope request the flags name, or, with no scope mode among them,
 * the one `scope.default` names (pass 1, R8, R9 of the configuration):
 * `worktree` and `last-commit` as their flags, `branch` as `--branch`,
 * and `auto` the request with no mode, which the capture resolves by
 * `git status`, today's rule. `--branch` is the range from `review.base`
 * to HEAD from their merge base; `--base` applies only to it. More than
 * one mode is refused.
 */
export function scopeRequestOf(values: Values, worktree: string, scope: ScopeSettings): NamedScope {
  const named = namedScopeOf(values, scope);
  // Which of the flags or the default named the mode, as its refusal says it.
  const by = (flag: string): string => (scopeModeFlagCount(values) === 1 ? flag : `scope.default = "${flag.slice(2)}"`);
  if (named.mode === 'last-commit' && gitStatus(worktree).length > 0) throw new UsageError(`${by('--last-commit')} reviews the last commit of a clean tree, and this tree has uncommitted changes; use --worktree to review them`);
  if (named.mode === 'worktree' && gitStatus(worktree).length === 0) throw new UsageError(`${by('--worktree')} reviews uncommitted changes, and this tree has none; use --last-commit to review the last commit`);
  return named;
}

/** How many scope modes the flags name. */
const scopeModeFlagCount = (values: Values): number => [values['last-commit'] === true, values.worktree === true, values.branch === true, values.pr !== undefined, values.ref !== undefined, values.from !== undefined || values.to !== undefined].filter(Boolean).length;

/** An owner or a repository in the URL of a pull request, as GitHub spells one. */
const githubName = /^[A-Za-z0-9_.-]+$/;

/**
 * The pull request `--pr` names, read without GitHub (R1 of the review on
 * the pull request): a whole number from 1, whose repository `gh` takes as
 * the clone's, or the URL of a pull request,
 * `https://<host>/<owner>/<repo>/pull/<number>`, with any path, query or
 * fragment after the number left out, whose repository is
 * `<host>/<owner>/<repo>`. Anything else is refused with the usage, and a
 * host with a port by name, since `gh api --hostname` takes no port.
 */
export function pullRequestNameOf(text: string): PullRequestName {
  const refused = (): UsageError => new UsageError(`--pr takes the number of a pull request, such as 42, or its URL, such as https://github.com/<owner>/<repo>/pull/42, not ${JSON.stringify(text)}`);
  const number = (digits: string | undefined): number => {
    const value = Number(digits);
    if (digits === undefined || !/^[1-9][0-9]*$/.test(digits) || !Number.isSafeInteger(value)) throw refused();
    return value;
  };
  if (/^[0-9]+$/.test(text)) return { number: number(text), repository: null };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw refused();
  }
  const path = pullRequestPathOf(url);
  if (url.protocol !== 'https:' || url.host === '' || path === null || !githubName.test(path.owner) || !githubName.test(path.repository)) throw refused();
  if (url.port !== '') throw new UsageError(`--pr cannot take ${JSON.stringify(text)}: its host names the port ${url.port}, and gh names a host without a port, so it cannot reach this pull request`);
  return { number: number(path.number), repository: `${url.host}/${path.owner}/${path.repository}` };
}

/** Whether the scope is `--branch`, given or named by `scope.default` with no mode among the flags: the range from `review.base` to HEAD from their merge base. */
const branchNamed = (values: Values, scope: ScopeSettings): boolean => values.branch === true || (scopeModeFlagCount(values) === 0 && scope.scopeDefault.value === 'branch');

/**
 * The scope the flags name, or `scope.default` with no mode among them,
 * as `scopeRequestOf` gives it but before its check of the tree: what a
 * `review --fix` compares with a fix run the run budget stopped, whose
 * fixes or commits changed the tree since (TD9 of resumable runs). Every
 * refusal of the flags themselves is made here.
 */
export function namedScopeOf(values: Values, scope: ScopeSettings): NamedScope {
  const paths = values.path ?? [];
  const modes = scopeModeFlagCount(values);
  if (modes > 1) throw new UsageError('choose one scope: --last-commit, --worktree, --branch, --ref <ref>, --from <rev> --to <rev>, or --pr <number|URL>');
  if (values['merge-base'] === true && values.from === undefined) throw new UsageError('--merge-base applies to --from and --to only');
  const chosen = modes === 1 ? null : scope.scopeDefault.value;
  const branch = branchNamed(values, scope);
  if (values.base !== undefined && !branch) throw new UsageError('--base applies to --branch only, or to a scope.default of branch');
  if (values.pr !== undefined) return { mode: 'pull-request', request: { pullRequest: pullRequestNameOf(values.pr), paths } };
  if (values['last-commit'] === true || chosen === 'last-commit') return { mode: 'last-commit', request: { paths } };
  if (values.worktree === true || chosen === 'worktree') return { mode: 'worktree', request: { paths } };
  if (branch) return { mode: 'range', request: { range: { from: requireBase(scope.reviewBase), to: 'HEAD', mergeBase: true }, paths } };
  if (values.ref !== undefined) return { mode: 'ref', request: { ref: values.ref, paths } };
  if (values.from !== undefined || values.to !== undefined) {
    if (values.from === undefined || values.to === undefined) throw new UsageError('--from and --to go together');
    return { mode: 'range', request: { range: { from: values.from, to: values.to, mergeBase: values['merge-base'] === true }, paths } };
  }
  return { mode: 'auto', request: { paths } };
}

/**
 * How the engine runs `gh` for a command (R15 of the review on the pull
 * request): the executable `github.executable` names, resolved once on
 * PATH so a shim that a spawn without a shell cannot start is refused by
 * name, with the arguments of `github.args`, both from pass 1, in the
 * worktree, whose clone `gh` takes a pull request's number in, and with
 * the command's own environment, its token for `gh` included.
 */
function githubOf(scope: ScopeSettings, io: CommandIo, worktree: string): Gh {
  const executable = resolveExecutable(scope.githubExecutable.value, io.environment, process.platform, io.cwd, githubExecutableAdvice);
  return { executable, args: scope.githubArgs.value, cwd: worktree, environment: io.environment };
}

/**
 * The request the flags name, as a run captures it (`scopeRequestOf`): for
 * a pull request, read from GitHub and checked against the worktree
 * (`resolvePullRequestScope`), in the order of the design of the review
 * on the pull request: pass 1, which gives `gh`, then GitHub; pass 2 then
 * reads the repository's file at the merge base GitHub gave.
 */
export function requestedScopeOf(values: Values, worktree: string, scope: ScopeSettings, io: CommandIo): RequestedScope {
  const named = scopeRequestOf(values, worktree, scope);
  if (named.mode !== 'pull-request') return { request: named.request, pullRequest: null };
  return resolvePullRequestScope(worktree, named.request, githubOf(scope, io, worktree));
}

/**
 * The flag layer of a `review` (R13, TD9 of the configuration): the
 * dedicated flags as settings, then each `--set`, two for one setting
 * refused with the usage.
 */
export function flagLayerOfValues(values: Values, runtime: string, policy: PolicyFlags, checks: CheckSettings | null): FlagLayer {
  try {
    return flagLayerOf([
      ...dedicatedFlagValues({
        runtime,
        policy,
        checks,
        ...(values.executable === undefined ? {} : { executable: values.executable }),
        ...(values['executable-arg'] === undefined ? {} : { executableArgs: values['executable-arg'] }),
        ...(values.base === undefined ? {} : { base: values.base }),
      }),
      ...(values.set ?? []).map(parseSetFlag),
    ]);
  } catch (error) {
    if (error instanceof SettingFlagError) throw new UsageError(error.message);
    throw error;
  }
}

/**
 * The fix pass the flags ask for (R1, R8 of the fix pass): null without
 * `--fix`, else the command each `--check <kind>=<command>` names and the
 * kinds each `--no-check <kind>` drops. A kind named twice, an unknown
 * kind, an empty command, or a check flag without `--fix` is refused.
 */
export function fixRequestOf(values: Values): CheckSettings | null {
  const checks = values.check ?? [];
  const dropped = values['no-check'] ?? [];
  if (values.fix !== true) {
    if (checks.length > 0 || dropped.length > 0) throw new UsageError('--check and --no-check apply only with --fix');
    return null;
  }
  const named = new Set<CheckKind>();
  const kindOf = (flag: string, text: string): CheckKind => {
    const kind = checkKindSchema.safeParse(text);
    if (!kind.success) throw new UsageError(`${flag} names a check kind, one of ${checkKinds.join(', ')}, not ${JSON.stringify(text)}`);
    if (named.has(kind.data)) throw new UsageError(`${flag} names the ${kind.data} check, which another --check or --no-check already names`);
    named.add(kind.data);
    return kind.data;
  };
  const commands: Partial<Record<CheckKind, string>> = {};
  for (const flag of checks) {
    const equals = flag.indexOf('=');
    if (equals === -1) throw new UsageError(`--check takes <kind>=<command>, not ${JSON.stringify(flag)}`);
    const kind = kindOf('--check', flag.slice(0, equals));
    const command = flag.slice(equals + 1);
    if (command.trim() === '' || command.includes('\0')) throw new UsageError(`--check ${kind}= needs a command`);
    commands[kind] = command;
  }
  return flagCheckSettings(commands, dropped.map((text) => kindOf('--no-check', text)));
}

/** Whether `--fresh` declines a continuation (R2 of fix pass continuation); it is refused without `--fix`, which alone continues a run. */
export function freshRequestOf(values: Values): boolean {
  if (values.fresh !== true) return false;
  if (values.fix !== true) throw new UsageError('--fresh applies only with --fix');
  return true;
}

/** Run the command line and return the exit code. */
export async function main(argv: readonly string[], io: CommandIo): Promise<number> {
  try {
    return await run(argv, io);
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`${error.message}\n\n${usage}\n`);
      return 1;
    }
    // Every refusal exits 2, as the usage promises; one with a blocker code names it.
    if (error instanceof ReviewRefusedError) {
      io.stderr(error.code === null ? `refused: ${error.message}\n` : `blocked (${error.code}): ${error.message}\n`);
      return 2;
    }
    if (error instanceof EngineError) {
      io.stderr(`${error.name}: ${error.message}\n`);
      return 1;
    }
    io.stderr(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    return 1;
  }
}

async function run(argv: readonly string[], io: CommandIo): Promise<number> {
  let parsed: ReturnType<typeof parseArgs<{ options: typeof options; allowPositionals: true; strict: true }>>;
  try {
    parsed = parseArgs({ args: [...argv], options, allowPositionals: true, strict: true });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
  const { values, positionals } = parsed;
  const [command, ...rest] = positionals;
  if (values.help === true || command === undefined) {
    io.stdout(`${usage}\n`);
    return command === undefined && values.help !== true ? 1 : 0;
  }
  if (!Object.hasOwn(allowed, command)) throw new UsageError(`unknown command ${JSON.stringify(command)}`);
  // config takes its subcommand and, for explain and validate, one argument; every other command takes none.
  if (command === 'config') return configCommand(values, rest, io);
  if (command === 'hook') return hookCommand(values, rest, io);
  if (rest.length > 0) throw new UsageError(`unexpected argument ${JSON.stringify(rest[0])}`);
  for (const flag of Object.keys(values) as (keyof Values)[]) {
    if (values[flag] !== undefined && !allowed[command]!.includes(flag)) throw new UsageError(`--${flag} does not apply to ${command}`);
  }
  // A fixer's snapshot runs inside its sandbox, where a Node process may not start one whose output it captures, so it asks git nothing when the engine's manifest names the worktree (R23).
  if (command === 'snapshot') return snapshot(values, io);
  // A claim runs in the same sandbox and reads only the directory the engine prepared, which names the worktree.
  if (command === 'claim') return claim(values, io);
  const location = locateCheckpoint(values.repo === undefined ? io.cwd : resolve(io.cwd, values.repo));
  switch (command) {
    case 'review':
      return review(values, io, location.root, location.worktree, location.commonDir);
    case 'status':
      return status(values, io, location.root, location.worktree);
    case 'commit':
      return commit(values, io, location.root, location.worktree);
    case 'publish':
      return publish(values, io, location.root, location.worktree, location.commonDir);
    case 'answer':
      return answer(values, io, location.root, location.worktree);
    case 'report':
      return report(values, io, location.root, location.worktree);
    default:
      return abandon(values, io, location.root, location.worktree);
  }
}

/**
 * `deep-review hook session-start` (R12 of the skill surface corrections):
 * what the Claude Code plugin runs when a new session starts. It reads no
 * repository and nothing on stdin, prints the warning for a machine whose
 * PowerShell 7 is the Microsoft Store build, or nothing, and exits 0 even
 * when the check fails, so that a fault of its own never shows at the
 * start of a session.
 */
function hookCommand(values: Values, rest: readonly string[], io: CommandIo): number {
  if (rest.length !== 1 || rest[0] !== 'session-start') throw new UsageError(`hook takes session-start${rest.length === 0 ? '' : `, not ${JSON.stringify(rest.join(' '))}`}`);
  for (const flag of Object.keys(values) as (keyof Values)[]) {
    if (values[flag] !== undefined && flag !== 'help') throw new UsageError(`--${flag} does not apply to hook`);
  }
  try {
    io.stdout(sessionStartOutput(storePowerShellWarning(process.platform, io.environment)));
  } catch {
    // The warning is advice; a check that cannot run says nothing.
  }
  return 0;
}

/**
 * Commit a completed fix run's revisions, one commit per revision built
 * from the frozen bytes (R17 of the fix pass): print each commit's short
 * hash and subject, and say on stderr that no hook ran and which staged
 * paths the index reset left unstaged.
 */
function commit(values: Values, io: CommandIo, root: string, worktree: string): number {
  const checkpoint = openCheckpoint(root, false);
  if (checkpoint === null) throw new UsageError('this repository has no checkpoint, so there is no run to commit');
  try {
    const outcome = commitRun({
      checkpoint,
      worktree,
      log: (line) => io.stderr(`${line}\n`),
      ...(values.run === undefined ? {} : { runId: values.run }),
      ...(values['change-message'] === undefined ? {} : { changeMessage: values['change-message'] }),
      // The copy of the report names the commits now, which the record of its moment does not (R14 of the brief of a run).
      refreshCopy: (run) => {
        refreshReportCopy(checkpoint, run, copyContextOf(io, run), (line) => io.stderr(`${line}\n`));
      },
    });
    for (const made of outcome.commits) io.stdout(`${made.sha.slice(0, 12)} ${made.subject}\n`);
    io.stderr(`run ${outcome.runId}: ${String(outcome.commits.length)} commit${outcome.commits.length === 1 ? '' : 's'} created; no commit hook ran, since they were built from the run's frozen bytes, not by git commit\n`);
    if (outcome.unstaged.length > 0) io.stderr(`staged paths no commit holds were unstaged and are unchanged in the tree: ${outcome.unstaged.join(', ')}\n`);
    return 0;
  } catch (error) {
    if (error instanceof UnknownRunError) throw new UsageError(error.message);
    throw error;
  } finally {
    checkpoint.close();
  }
}

/**
 * How `publish` runs `gh` (R15 of the review on the pull request): as
 * pass 1 gives `github.executable` and `github.args` from the operator's
 * and the clone's file now, as every command that calls `gh` resolves
 * them anew, so a `gh` moved or set again since the review is the one
 * that posts it; what the run recorded of them is not used.
 */
function publishGhOf(io: CommandIo, worktree: string, commonDir: string): Gh {
  const scope = configurationSource({ worktree, locations: { operator: operatorConfigPath(io.environment, process.platform), clone: cloneConfigPath(commonDir), invocation: null }, repositoryConfig: false, flags: flagLayerOf([]) }).scopeSettings();
  return githubOf(scope, io, worktree);
}

/**
 * Post a finished read-only run of a pull request as one review of it
 * (R7, R8, R13, R14 of the review on the pull request): print the URL of
 * the review as the last line of stdout, also for a run posted before,
 * or with `--dry-run` what would be posted, recording nothing.
 */
function publish(values: Values, io: CommandIo, root: string, worktree: string, commonDir: string): number {
  const checkpoint = openCheckpoint(root, false);
  if (checkpoint === null) throw new ReviewRefusedError('this repository has no checkpoint, so no run has a review to post');
  try {
    const log = (line: string): void => io.stderr(`${line}\n`);
    const outcome = publishRun({
      checkpoint,
      worktree,
      gitCommon: commonDir,
      ...(values.run === undefined ? {} : { runId: values.run }),
      dryRun: values['dry-run'] === true,
      gh: () => publishGhOf(io, worktree, commonDir),
      engineEntry: io.engineEntry ?? sourceEntry,
      environment: io.environment,
      log,
      // "About this run" names the review once it is posted (R6 of the review on the pull request).
      refreshCopy: (run) => {
        refreshReportCopy(checkpoint, run, copyContextOf(io, run), log);
      },
    });
    if (outcome.kind === 'dry-run') {
      io.stdout(`${outcome.lines.join('\n')}\n`);
      return 0;
    }
    const comments = `with ${String(outcome.comments)} comment${outcome.comments === 1 ? '' : 's'} on lines`;
    if (outcome.how === 'posted') log(`run ${outcome.runId}: posted its review, ${comments}`);
    if (outcome.how === 'earlier') log(`run ${outcome.runId} is posted already, so nothing was posted again`);
    // The line of the approval decision comes before the URL, which stays the last line (R15 of the review that approves).
    io.stdout(`${outcome.approvalLine === null ? '' : `${outcome.approvalLine}\n`}${outcome.url}\n`);
    return 0;
  } catch (error) {
    if (error instanceof UnknownRunError) throw new UsageError(error.message);
    throw error;
  } finally {
    checkpoint.close();
  }
}

/**
 * The answer the flags give (TD9 of answers): `--option <n>`, the
 * option's number as the report numbers it from 1, recorded from 0, or
 * `--accept` or `--reject`; exactly one of them.
 */
export function answerOf(values: Values): Answer {
  const given = [values.option !== undefined, values.accept === true, values.reject === true].filter(Boolean).length;
  if (given !== 1) throw new UsageError('give exactly one of --option <n>, --accept and --reject');
  if (values.option !== undefined) {
    if (!/^[1-9][0-9]{0,2}$/.test(values.option)) throw new UsageError(`--option takes an option's number as the report numbers it, from 1, not ${JSON.stringify(values.option)}`);
    return { kind: 'option', option: Number(values.option) - 1 };
  }
  return values.accept === true ? { kind: 'accept' } : { kind: 'reject' };
}

/**
 * The note an answer records, or null without `--note`; an empty one, or one past the ledger's cap, is refused.
 * The cap counts UTF-16 code units, as the ledger's schema does, so the refusal names that unit rather than characters.
 */
export function noteOf(values: Values): string | null {
  const note = values.note;
  if (note === undefined) return null;
  if (note.trim() === '') throw new UsageError('--note needs text; leave it out for no note');
  if (note.length > answerNoteLengthV1) {
    throw new UsageError(`--note holds at most ${String(answerNoteLengthV1)} UTF-16 code units (an emoji or other character outside the Basic Multilingual Plane counts as two), not ${String(note.length)}`);
  }
  return note;
}

/**
 * What a command renders the copy of a run's report with (R14 of the
 * brief of a run): the engine that writes it, the adapter of the run's
 * runtime, and the digest of the engine's own roles, read once, when the
 * copy or `status` names the command that continues a stopped fix pass,
 * which names the run's roles by a placeholder when they are not those.
 */
function copyContextOf(io: CommandIo, run: RunState): CopyContext & StatusContinuation {
  let own: string | undefined;
  const ownRolesDigest = (): string => (own ??= rolesDigest(assembleRoles(engineRolesRoot())));
  return {
    engineEntry: io.engineEntry ?? sourceEntry,
    adapter: defaultRuntimes().get(run.review?.configuration.runtime ?? 'claude'),
    ownRolesDigest,
    continueRoles: () => (run.review?.configuration.rolesDigest === ownRolesDigest() ? null : rolesPlaceholder),
  };
}

/**
 * Print how a run the command ran ended: the short form of the brief and
 * the path of the report's copy last on stdout, exit 0, or the blocker and
 * its action on stderr, exit 2. What can be read of the run now, its
 * earlier report or the findings on its record, follows the action on its
 * line (R1, R4, PD1 of the decisions of a stopped run), since each skill
 * tells its host to show the blocker and the action, which end stderr, and
 * nothing more.
 */
function reviewEnded(outcome: ReviewOutcome, io: CommandIo): number {
  if (outcome.kind === 'report') {
    // The short form of the brief, then the path of the copy, or of the record when no copy could be written, whose reason is on stderr (R13 of the brief of a run).
    io.stdout(`${[...outcome.shortForm, outcome.copyPath ?? outcome.reportPath].join('\n')}\n`);
    return 0;
  }
  io.stderr(`blocked in ${outcome.blocker.phase} (${outcome.blocker.code}): ${outcome.blocker.detail}\naction: ${outcome.blocker.action}${readableNowWords(outcome.readable)}\n`);
  return 2;
}

/** The flags of `answer` that are not in `accepted`, those one of its modes takes, so that the mode refuses each other flag by name, a later one among them. */
const answerFlagsBeside = (accepted: readonly (keyof Values)[]): readonly (keyof Values)[] => allowed.answer!.filter((flag) => !accepted.includes(flag));

/** The flags of `answer` that a grade does not take, since it is about the run and owes no edit: all but its own, the note and those that name the run. */
const answerOnlyFlags = answerFlagsBeside(['risk', 'note', 'run', 'repo', 'help']);

/**
 * Record a person's own grade of the risk of the change on a complete run
 * (R12, TD7 of the risk of a change): print the run and the grade it
 * recorded, then the short form of the brief and the path of the copy,
 * which is written again with the grade.
 */
function gradeRisk(values: Values, io: CommandIo, root: string, worktree: string): number {
  const stray = answerOnlyFlags.filter((flag) => values[flag] !== undefined).map((flag) => `--${flag}`);
  if (stray.length > 0) throw new UsageError(`--risk gives a grade of the change, which is about no finding and owes no edit, so it does not go with ${stray.join(', ')}`);
  const grade = riskGradeSchema.safeParse(values.risk);
  if (!grade.success) throw new UsageError(`--risk takes one of ${riskGrades.join(', ')}, not ${JSON.stringify(values.risk)}`);
  const note = noteOf(values);
  const checkpoint = openCheckpoint(root, false);
  if (checkpoint === null) throw new UsageError('this repository has no checkpoint, so there is no run to grade');
  try {
    const log = (line: string): void => io.stderr(`${line}\n`);
    let copy: string | null = null;
    const state = gradeRun({
      checkpoint,
      worktree,
      ...(values.run === undefined ? {} : { runId: values.run }),
      grade: grade.data,
      note,
      log,
      refreshCopy: (graded) => {
        copy = refreshReportCopy(checkpoint, graded, copyContextOf(io, graded), log);
      },
    });
    io.stdout(`${[`grade recorded: run ${state.id}, risk ${grade.data}`, ...briefChatForm(briefOf(state)), copy ?? checkpoint.evidence.pathOf(state.review!.report!.report)].join('\n')}\n`);
    return 0;
  } catch (error) {
    if (error instanceof UnknownRunError) throw new UsageError(error.message);
    throw error;
  } finally {
    checkpoint.close();
  }
}

/** The flags of `answer` that an origin of a person does not take: all but its own, the finding, the note and those that name the run. */
const notWithOrigin = answerFlagsBeside(['origin', 'finding', 'note', 'run', 'repo', 'help']);

/**
 * Record a person's own origin of a finding on a complete run (R8 of the
 * origin of a finding): print the run, the finding by its number and the
 * value it recorded, then the block of the finding and the path of the
 * copy, which is written again with the origin. It starts no worker and
 * edits no file of the worktree.
 */
function recordOrigin(values: Values, io: CommandIo, root: string, worktree: string): number {
  const stray = notWithOrigin.filter((flag) => values[flag] !== undefined).map((flag) => `--${flag}`);
  if (stray.length > 0) throw new UsageError(`--origin records your origin of a finding, which is no answer and owes no edit, so it does not go with ${stray.join(', ')}`);
  const finding = values.finding;
  if (finding === undefined || !findingGiven(finding)) throw new UsageError(`--origin needs --finding with a finding's number as the report prints it, such as 2, or its id, such as RIPPLE-2, not ${JSON.stringify(finding ?? '')}`);
  const value = originSchema.safeParse(values.origin);
  if (!value.success) throw new UsageError(`--origin takes one of ${origins.join(', ')}, not ${JSON.stringify(values.origin)}`);
  const note = noteOf(values);
  const checkpoint = openCheckpoint(root, false);
  if (checkpoint === null) throw new UsageError('this repository has no checkpoint, so there is no run to record an origin on');
  try {
    const log = (line: string): void => io.stderr(`${line}\n`);
    let copy: string | null = null;
    const judged = judgeOrigin({
      checkpoint,
      worktree,
      ...(values.run === undefined ? {} : { runId: values.run }),
      finding,
      value: value.data,
      note,
      log,
      refreshCopy: (state) => {
        copy = refreshReportCopy(checkpoint, state, copyContextOf(io, state), log);
      },
    });
    const { state, id } = judged;
    const number = findingNumbers(state.review!).get(id)!;
    io.stdout(`${[`origin recorded: run ${state.id}, finding ${String(number)}, ${value.data}`, ...findingBlockOf(state, id)!, copy ?? checkpoint.evidence.pathOf(state.review!.report!.report)].join('\n')}\n`);
    return 0;
  } catch (error) {
    if (error instanceof UnknownRunError) throw new UsageError(error.message);
    throw error;
  } finally {
    checkpoint.close();
  }
}

/** The flags of `answer` that a review value of a person does not take: all but its own, the finding, the note and those that name the run. */
const notWithReviewValue = answerFlagsBeside(['review-value', 'finding', 'note', 'run', 'repo', 'help']);

/**
 * Record a person's own review value of a finding on a complete run (R10
 * of the review value of a finding): print a `Not shown:` line for each
 * later run of the worktree that is not complete, as `report` does, the
 * run, the finding by its number and the value it recorded, then the
 * block of the finding and the path of the copy, which is written again
 * with the value. It starts no worker and edits no file of the worktree.
 */
function recordReviewValue(values: Values, io: CommandIo, root: string, worktree: string): number {
  const stray = notWithReviewValue.filter((flag) => values[flag] !== undefined).map((flag) => `--${flag}`);
  if (stray.length > 0) throw new UsageError(`--review-value records your review value of a finding, which is no answer and owes no edit, so it does not go with ${stray.join(', ')}`);
  const finding = values.finding;
  if (finding === undefined || !findingGiven(finding)) throw new UsageError(`--review-value needs --finding with a finding's number as the report prints it, such as 2, or its id, such as RIPPLE-2, not ${JSON.stringify(finding ?? '')}`);
  const value = reviewValueSchema.safeParse(values['review-value']);
  if (!value.success) throw new UsageError(`--review-value takes one of ${reviewValues.join(', ')}, not ${JSON.stringify(values['review-value'])}`);
  const note = noteOf(values);
  const checkpoint = openCheckpoint(root, false);
  if (checkpoint === null) throw new UsageError('this repository has no checkpoint, so there is no run to record a review value on');
  try {
    const log = (line: string): void => io.stderr(`${line}\n`);
    let copy: string | null = null;
    const { state, id, passedOver } = judgeValue({
      checkpoint,
      worktree,
      ...(values.run === undefined ? {} : { runId: values.run }),
      finding,
      value: value.data,
      note,
      log,
      refreshCopy: (judged) => {
        copy = refreshReportCopy(checkpoint, judged, copyContextOf(io, judged), log);
      },
    });
    const number = findingNumbers(state.review!).get(id)!;
    io.stdout(`${[...notShownLines(passedOver), `review value recorded: run ${state.id}, finding ${String(number)}, ${value.data}`, ...findingBlockOf(state, id)!, copy ?? checkpoint.evidence.pathOf(state.review!.report!.report)].join('\n')}\n`);
    return 0;
  } catch (error) {
    if (error instanceof UnknownRunError) throw new UsageError(error.message);
    throw error;
  } finally {
    checkpoint.close();
  }
}

/**
 * Record a person's answer on a complete run (R1 to R6 of answers), and
 * on a run that fixed, unless `--record-only`, run the answer pass that
 * applies every answer owing an edit to its report, on the runtime and
 * executable the run pinned, as `review` resumes a run: the report's path
 * is the last line of stdout. On a run that only reviewed it says that
 * `review --fix` applies the answer; with nothing owed, that the tree
 * holds it already.
 */
async function answer(values: Values, io: CommandIo, root: string, worktree: string): Promise<number> {
  if (values.origin !== undefined) return recordOrigin(values, io, root, worktree);
  if (values.risk !== undefined) return gradeRisk(values, io, root, worktree);
  if (values['review-value'] !== undefined) return recordReviewValue(values, io, root, worktree);
  const finding = values.finding;
  if (finding === undefined || !findingGiven(finding)) throw new UsageError(`--finding takes a finding's number as the report prints it, such as 2, or its id, such as RIPPLE-2, not ${JSON.stringify(finding ?? '')}`);
  const given = answerOf(values);
  const note = noteOf(values);
  const budgetUsd = number('--budget-usd', values['budget-usd']);
  const flags: PolicyFlags = budgetUsd === undefined ? {} : { budgetUsd };
  const problem = invocationFlagProblem(flags);
  if (problem !== null) throw new UsageError(problem);
  const checkpoint = openCheckpoint(root, false);
  if (checkpoint === null) throw new UsageError('this repository has no checkpoint, so there is no run to answer');
  try {
    const runtimes = defaultRuntimes();
    const rolesRoot = values.roles ?? engineRolesRoot();
    const outcome = await answerRun({
      checkpoint,
      worktree,
      ...(values.run === undefined ? {} : { runId: values.run }),
      finding,
      answer: given,
      note,
      recordOnly: values['record-only'] === true,
      flags,
      rolesRoot,
      environment: io.environment,
      adapter: (runtime) => runtimes.get(runtime),
      match: gitContent(worktree, (reference) => checkpoint.evidence.read(reference)).match,
      log: (line) => io.stderr(`${line}\n`),
      refreshCopy: (state) => {
        refreshReportCopy(checkpoint, state, copyContextOf(io, state), (line) => io.stderr(`${line}\n`));
      },
    });
    // A number names its finding by both, so the line says which finding the ledger recorded it on.
    const named = answeredName(finding, outcome.standing.id);
    io.stdout(`answer ${outcome.recorded ? 'recorded' : 'already recorded'}: run ${outcome.runId}, ${named} ${recordedAnswerWords(outcome.state, outcome.standing)}\n`);
    switch (outcome.next) {
      case 'read-only':
        io.stdout('the run only reviewed; run review --fix to apply the answer with the fixes\n');
        return 0;
      case 'record-only':
        // The next pass applies every recorded answer that owes an edit, not this one alone (R10 of the skill surface corrections).
        io.stdout('recorded only; the next deep-review answer on this run without --record-only applies it, with every other recorded answer that owes an edit\n');
        return 0;
      case 'nothing-owed':
        io.stdout('the tree already holds this answer; nothing to apply\n');
        return 0;
      case 'pass':
        break;
    }
    const configuration = outcome.state.review!.configuration;
    io.stderr(`run ${outcome.runId}: answer pass over ${outcome.state.review!.answerPasses.at(-1)!.ids.join(', ')}\n`);
    // The pass resumes the run it opened, which keeps the runtime, executable, scope and checks it pinned.
    const ran = await runReview({
      checkpoint,
      worktree,
      runtimes,
      runtime: configuration.runtime,
      executable: configuration.executable,
      executableArgs: configuration.executableArgs,
      rolesRoot,
      flags,
      scope: { named: false, pullRequest: false, choice: () => { throw new Error(`Run ${outcome.runId} has its scope`); }, request: () => { throw new Error(`Run ${outcome.runId} has its scope`); } },
      fix: noCheckSettings,
      engineEntry: io.engineEntry ?? sourceEntry,
      environment: io.environment,
      log: (line) => io.stderr(`${line}\n`),
    });
    return reviewEnded(ran, io);
  } catch (error) {
    if (error instanceof UnknownRunError) throw new UsageError(error.message);
    throw error;
  } finally {
    checkpoint.close();
  }
}

/**
 * Copy what changed since the fixer's launch, and the expected paths, into
 * its snapshot directory after one finding (R6, R23 of the fix pass). It
 * reads no ledger, so a sandbox that keeps the git directory read-only runs
 * it, and starts no process when the engine's manifest is there, which
 * names the worktree; only without one does it ask git where the
 * worktree is, from `--repo` or the current directory.
 */
function snapshot(values: Values, io: CommandIo): number {
  const finding = values.finding;
  if (finding === undefined || !/^(0|[1-9][0-9]{0,5})$/.test(finding)) throw new UsageError(`--finding must be a finding's index, a whole number from 0, not ${JSON.stringify(finding ?? '')}`);
  if (values.into === undefined || values.into.trim() === '') throw new UsageError('--into <dir> is required');
  const into = resolve(io.cwd, values.into);
  const worktree = readManifest(into)?.worktree ?? locateCheckpoint(values.repo === undefined ? io.cwd : resolve(io.cwd, values.repo)).worktree;
  const listing = takeSnapshot({ worktree, finding: Number(finding), into });
  io.stdout(`snapshot ${finding}: ${String(Object.keys(listing.paths).length)} paths into ${into}\n`);
  return 0;
}

/**
 * Claim a file for the fixer's cluster before its first edit (R1, R2 of
 * commit series integrity): exit 0 for a file its cluster owns or now
 * holds, 2 naming the cluster that holds it otherwise, 1 for anything
 * else, a claims directory that is gone included, which says to stop
 * editing. It reads the directory the engine prepared and nothing else,
 * and starts no process. The path is the repository's, so the command is
 * refused from a directory inside the worktree other than its root, where
 * a relative path would seem to mean another file.
 */
function claim(values: Values, io: CommandIo): number {
  const paths = values.path ?? [];
  if (paths.length !== 1 || paths[0]!.trim() === '') throw new UsageError('--path <path> is required, once');
  if (values.unit === undefined || values.unit.trim() === '') throw new UsageError('--unit <key> is required');
  if (values.in === undefined || values.in.trim() === '') throw new UsageError('--in <dir> is required');
  const dir = resolve(io.cwd, values.in);
  const { worktree } = readHeld(dir);
  if (isInside(worktree, io.cwd) && canonicalPath(io.cwd) !== canonicalPath(worktree)) {
    throw new UsageError(`run the claim command from the repository root ${worktree}, not from ${relative(worktree, io.cwd)}, so the path names the file the repository does`);
  }
  const outcome = claimFile(dir, paths[0]!, values.unit);
  switch (outcome.kind) {
    case 'owned':
      io.stdout(`claim ${outcome.path}: owned by your cluster ${outcome.cluster}\n`);
      return 0;
    case 'claimed':
      io.stdout(`claim ${outcome.path}: ${outcome.created ? 'claimed for' : 'already held by'} your cluster ${outcome.cluster}\n`);
      return 0;
    case 'refused':
      io.stderr(`claim refused: ${outcome.path} is ${outcome.by === 'plan' ? 'owned' : 'held'} by cluster ${outcome.holder}\n`);
      return 2;
    case 'held-by-unknown':
      io.stderr(`claim refused: ${outcome.path} is being claimed by another worker\n`);
      return 2;
  }
}

/** The flags each subcommand of `config` takes beside --help; `show` takes the scope and setting flags of `review`, less `--fresh`. */
const configAllowed: Readonly<Record<string, readonly (keyof Values)[]>> = {
  show: [...allowed.review!.filter((flag) => flag !== 'fresh'), 'json'],
  explain: ['help'],
  validate: ['layer', 'repo', 'help'],
  init: ['repository', 'operator', 'clone', 'repo', 'roles', 'help'],
};

/**
 * `deep-review config` (R14 of the configuration): `show` the
 * configuration a run would use, without a run; `explain` the settings,
 * or one; `validate` one file as its layer reads it, the repository's of
 * the working tree by default; `init` a new file for a layer. A mistaken
 * subcommand, argument or flag is refused with the usage; a file with a
 * problem, and a file `init` would write over, exit 2.
 */
async function configCommand(values: Values, rest: readonly string[], io: CommandIo): Promise<number> {
  const [subcommand, argument, ...more] = rest;
  if (subcommand === undefined || !Object.hasOwn(configAllowed, subcommand)) throw new UsageError(`config takes show, explain, validate or init${subcommand === undefined ? '' : `, not ${JSON.stringify(subcommand)}`}`);
  if (more.length > 0 || (argument !== undefined && subcommand !== 'explain' && subcommand !== 'validate')) throw new UsageError(`unexpected argument ${JSON.stringify(more[0] ?? argument)}`);
  for (const flag of Object.keys(values) as (keyof Values)[]) {
    if (values[flag] !== undefined && !configAllowed[subcommand]!.includes(flag)) throw new UsageError(`--${flag} does not apply to config ${subcommand}`);
  }
  if (subcommand === 'explain') {
    const lines = explainLines(argument);
    if (lines === null) throw new UsageError(`config explain names no setting ${JSON.stringify(argument)}; deep-review config explain lists them all`);
    io.stdout(`${lines.join('\n')}\n`);
    return 0;
  }
  const location = locateCheckpoint(values.repo === undefined ? io.cwd : resolve(io.cwd, values.repo));
  if (subcommand === 'validate') {
    const layer = values.layer ?? 'repository';
    if (!(fileLayers as readonly string[]).includes(layer)) throw new UsageError(`--layer must be one of ${fileLayers.join(', ')}, not ${JSON.stringify(layer)}`);
    const path = argument === undefined ? repositoryConfigFile(location.worktree) : resolve(io.cwd, argument);
    const read = readConfigBytes(layer as FileLayer, path);
    if (read === null) throw new ReviewRefusedError(`${path} is not a file to validate`);
    if ('problem' in read) throw new ReviewRefusedError(read.problem);
    const validated = validateBytes(layer as FileLayer, path, read.bytes);
    (validated.valid ? io.stdout : io.stderr)(`${validated.lines.join('\n')}\n`);
    return validated.valid ? 0 : 2;
  }
  if (subcommand === 'init') {
    const chosen = (['repository', 'operator', 'clone'] as const).filter((layer) => values[layer] === true);
    if (chosen.length !== 1) throw new UsageError('config init takes one of --repository, --operator and --clone');
    const layer = chosen[0]!;
    const path = layer === 'repository' ? repositoryConfigFile(location.worktree) : layer === 'clone' ? cloneConfigPath(location.commonDir) : operatorConfigPath(io.environment, process.platform);
    if (path === null) throw new ReviewRefusedError('the operator\'s file is under APPDATA, which has no value here; set it, or write the file by hand');
    if (existsSync(path)) throw new ReviewRefusedError(`${path} exists, and config init writes only a new file; edit it, or remove it first`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, initText(layer, readPolicy(values.roles ?? engineRolesRoot())), { flag: 'wx' });
    io.stdout(`${path}\n`);
    return 0;
  }
  // show: the two passes as review runs them, without the start lock and without a run (R14).
  const { runtime, source } = invocationOf(values, io, location.worktree, location.commonDir);
  const adapter = defaultRuntimes().get(runtime);
  // Pass 1, then for a pull request GitHub, then pass 2 at the base of the change, as review takes them (R1 of the review on the pull request).
  const chosen = requestedScopeOf(values, location.worktree, source.scopeSettings(), io);
  const { mode: captured, base, target } = scopeEnds(location.worktree, chosen.request);
  let resolved = source.resolve({ base, policy: readPolicy(values.roles ?? engineRolesRoot()), runtime, costInUsd: adapter.capabilities.costInUsd });
  // The mode as the person asked for it (R12 of the questions in the chat), by the rule status applies to the run, with the review.base the run would record.
  const facts = chosen.pullRequest?.facts ?? null;
  const mode = askedMode(captured, { ...chosen.request, ...(chosen.pullRequest === null ? {} : { pullRequest: chosen.pullRequest.name }) }, resolvedValue(resolved, 'review.base'));
  const pullRequest = facts === null ? null : { number: facts.number, owner: facts.owner, repository: facts.repository };
  const ends = { mode, pullRequest, base, baseName: baseNameOf(mode, chosen.request, facts), target };
  let shown: ShownScope & { readonly files: readonly string[]; readonly excluded: readonly string[] };
  try {
    const listed = resolveScopeRequest(location.worktree, chosen.request, resolvedValue(resolved, 'scope.exclude') ?? []);
    const files = listed.changes.map((change) => change.path);
    resolved = withChangedPaths(resolved, [...files, ...listed.excluded]);
    // A change that ends at the working tree counts the reviewed files that hold uncommitted changes; a file outside --path or left out by scope.exclude is no reviewed file.
    const uncommitted = target === null ? new Set(changedAgainstHead(location.worktree)) : null;
    shown = {
      ...ends,
      commits: commitCount(location.worktree, base, target ?? listed.guard.head, listed.request.paths, listed.request.exclude),
      fileCount: files.length,
      excludedCount: listed.excluded.length,
      uncommitted: uncommitted === null ? null : files.filter((path) => uncommitted.has(path)).length,
      empty: null,
      files,
      excluded: listed.excluded,
    };
  } catch (error) {
    if (!(error instanceof EmptyChangeError)) throw error;
    shown = { ...ends, commits: null, fileCount: 0, excludedCount: 0, uncommitted: null, empty: error.message, files: [], excluded: [] };
  }
  io.stdout(values.json === true ? `${JSON.stringify({ ...resolved, scope: shown }, null, 2)}\n` : `${showLines(resolved, shown).join('\n')}\n`);
  return 0;
}

/** Open the checkpoint with this engine's identity, or null when the repository has none and `create` is false. */
function openCheckpoint(root: string, create: boolean): Checkpoint | null {
  if (!create && !existsSync(join(root, ledgerFileName))) return null;
  return Checkpoint.open(root, { engine: engineIdentity() });
}

/** What `review` and `config show` take of their flags alike: the runtime, the policy flags and check flags they apply, the flag layer, and the configuration it reads with them. */
interface Invocation {
  readonly runtime: string;
  readonly flags: PolicyFlags;
  /** The check flags of a `--fix`, or null without one. */
  readonly fix: CheckSettings | null;
  readonly source: ConfigurationSource;
}

/**
 * The invocation the flags of a `review` or a `config show` name, each
 * mistake refused with the usage before any file is read: the runtime,
 * each dedicated flag checked as before, the check flags of a `--fix`,
 * the flag layer of those and each `--set` (TD9 of the configuration), and
 * the configuration of the operator's, the clone's and the `--config` file.
 */
function invocationOf(values: Values, io: CommandIo, worktree: string, commonDir: string): Invocation {
  if (values.runtime === undefined) throw new UsageError('--runtime claude|codex is required');
  const runtimes = defaultRuntimes();
  if (!runtimes.names().includes(values.runtime)) throw new UsageError(`--runtime must be one of ${runtimes.names().join(', ')}, not ${JSON.stringify(values.runtime)}`);
  const concurrency = number('--concurrency', values.concurrency);
  const budgetUsd = number('--budget-usd', values['budget-usd']);
  // A sandbox Codex lacks, or the flag on another runtime, is a command-line mistake refused with the usage, as a malformed number is below.
  const sandboxFlag = values['codex-windows-sandbox'];
  const sandboxProblem = codexWindowsSandboxFlagProblem(values.runtime, sandboxFlag);
  if (sandboxProblem !== null) throw new UsageError(sandboxProblem);
  // Past the check a given value names a sandbox; the guard only tells the type so.
  const codexWindowsSandbox = isWindowsSandbox(sandboxFlag) ? sandboxFlag : undefined;
  const dedicated: PolicyFlags = {
    ...(values['strong-model'] === undefined ? {} : { strongModel: values['strong-model'] }),
    ...(values['fast-model'] === undefined ? {} : { fastModel: values['fast-model'] }),
    ...(concurrency === undefined ? {} : { concurrency }),
    ...(budgetUsd === undefined ? {} : { budgetUsd }),
    ...(codexWindowsSandbox === undefined ? {} : { codexWindowsSandbox }),
  };
  // A malformed value is a command-line mistake, refused with the usage before the checkpoint is opened; the policy refuses it with the same message for a caller that does not come through here.
  const problem = invocationFlagProblem(dedicated);
  if (problem !== null) throw new UsageError(problem);
  const checkFlags = fixRequestOf(values);
  const runtime = values.runtime;
  // The flag layer holds each dedicated flag and each --set; what the policy and the checks read of this invocation's flags comes from it, so a --set acts as the flag it stands for (TD9 of the configuration).
  const layer = flagLayerOfValues(values, runtime, dedicated, checkFlags);
  const flags = policyFlagsOf(layer, runtime);
  const setProblem = invocationFlagProblem(flags);
  if (setProblem !== null) throw new UsageError(setProblem);
  // A check setting given by flag acts only in a fix run, so it is refused without --fix as --check is.
  const setCheck = checkFlags === null ? [...layer.values()].find((entry) => checkSettingNames.includes(entry.name)) : undefined;
  if (setCheck !== undefined) throw new UsageError(`${setCheck.flag} applies only with --fix, as --check does`);
  // Another runtime's setting given by flag acts on no run of this one, so it is refused as --codex-windows-sandbox is; a file's stays as it is.
  const setOther = [...layer.values()].find((entry) => entry.name.startsWith('runtimes.') && !entry.name.startsWith(`runtimes.${runtime}.`));
  if (setOther !== undefined) throw new UsageError(`${setOther.flag} applies only to runtime ${setOther.name.split('.')[1]!}, not ${runtime}`);
  const source = configurationSource({
    worktree,
    locations: { operator: operatorConfigPath(io.environment, process.platform), clone: cloneConfigPath(commonDir), invocation: values.config === undefined ? null : resolve(io.cwd, values.config) },
    repositoryConfig: values['no-repository-config'] !== true,
    flags: layer,
  });
  return { runtime, flags, fix: checkFlags === null ? null : checkFlagsOf(layer), source };
}

async function review(values: Values, io: CommandIo, root: string, worktree: string, commonDir: string): Promise<number> {
  const { runtime, flags, fix, source } = invocationOf(values, io, worktree, commonDir);
  const fresh = freshRequestOf(values);
  const runtimes = defaultRuntimes();
  const checkpoint = openCheckpoint(root, true)!;
  try {
    // The controller resolves the scope for a run that has none yet, and to compare it with a finished run's before continuing that run: a resumed run keeps the scope it captured, so its flags are not even checked against the tree, which may have moved on. Pass 1 reads the operator's files then, and only then (R3 of the configuration).
    const scope: ScopeSource = {
      named: hasScopeFlags(values),
      pullRequest: values.pr !== undefined,
      choice: () => namedScopeOf(values, source.scopeSettings()),
      request: () => requestedScopeOf(values, worktree, source.scopeSettings(), io),
    };
    const outcome = await runReview({
      checkpoint,
      worktree,
      runtimes,
      runtime,
      // Pinned, and a shim refused, only for a run not yet configured: a configured run preflights and launches the executable it pinned, and resolves the setting only to name a changed path. The name is the runtime's executable setting, --executable among its layers, else the runtime's own.
      executable: (configured) => resolveExecutable(configured ?? runtime, io.environment, process.platform, io.cwd),
      rolesRoot: values.roles ?? engineRolesRoot(),
      flags,
      configuration: source,
      scope,
      fix,
      fresh,
      // A fixer's snapshot command runs this same entry: the bundle, or this file from the sources.
      engineEntry: io.engineEntry ?? sourceEntry,
      environment: io.environment,
      // Made only when the run asks GitHub about a related repository, from pass 1 as it reads the files then, with the token of the command, which no worker gets (R12 of the related repositories of a listed owner).
      github: () => githubOf(source.scopeSettings(), io, worktree),
      log: (line) => io.stderr(`${line}\n`),
      endsOnRequest: true,
    });
    return reviewEnded(outcome, io);
  } finally {
    checkpoint.close();
  }
}

/**
 * The run a command names with --run, by its id or the start of it (R11 of
 * the questions in the chat), or else the active run, null when there is
 * none; an id the checkpoint does not hold is a usage error, and a start
 * that names two runs a refusal. A run this engine cannot read is passed
 * over with a line on stderr when the active run is looked for, and
 * refused when it is named.
 */
function resolveRun(checkpoint: Checkpoint, run: string | undefined, io: CommandIo): RunState | null {
  if (run === undefined) return findActiveRun(checkpoint, (line) => io.stderr(`${line}\n`));
  try {
    return checkpoint.fold(runIdOf(checkpoint, run));
  } catch (error) {
    if (error instanceof UnknownRunError) throw new UsageError(error.message);
    throw error;
  }
}

/**
 * `deep-review status`: the run `--run` names, or the active run, as text
 * or as JSON; or with `--all` the list of the runs of the checkpoint (R10
 * of the questions in the chat), which goes with neither `--run` nor
 * `--json`: the newest `listedRuns` runs, or every run with `--every`.
 */
function status(values: Values, io: CommandIo, root: string, worktree: string): number {
  if (values.all === true && values.run !== undefined) throw new UsageError('--all lists every run; leave out --run, or leave out --all to show one run');
  if (values.all === true && values.json === true) throw new UsageError('--all prints a list for a person and has no JSON form; deep-review report --run <id> --json gives one run');
  if (values.every === true && values.all !== true) throw new UsageError('--every applies to --all only, which it makes list every run past the newest');
  const checkpoint = openCheckpoint(root, false);
  if (checkpoint === null) {
    io.stdout(values.json === true ? 'null\n' : 'No run: this repository has no checkpoint yet.\n');
    return 0;
  }
  try {
    if (values.all === true) {
      // readableRuns logs one line for each run it passes over, so the lines count the runs this engine cannot read.
      let unreadable = 0;
      const runs = readableRuns(checkpoint, (line) => {
        unreadable += 1;
        io.stderr(`${line}\n`);
      });
      const lines = [...runListLines(runs, worktree, (state) => existingReportCopy(checkpoint.root, state), values.every === true), ...(unreadable === 0 ? [] : [unreadableRunsLine(unreadable)])];
      io.stdout(lines.length === 0 ? 'No active run.\n' : `${lines.join('\n')}\n`);
      return 0;
    }
    const state = resolveRun(checkpoint, values.run, io);
    if (state === null) {
      io.stdout(values.json === true ? 'null\n' : 'No active run.\n');
      return 0;
    }
    // A fix pass the run budget stopped is continued with this engine, which the line names (R15 of resumable runs).
    const context = copyContextOf(io, state);
    // The commits of the run's change as git counts them now, in this worktree, which shares the run's objects, less those that change only paths scope.exclude left out (R12 of the questions in the chat).
    const commits = state.scope === null ? null : commitCount(worktree, state.scope.base, state.scope.head, state.scope.request.paths, state.scope.request.exclude);
    const described = describeRun(state, context.adapter, (reference) => checkpoint.evidence.pathOf(reference), { continuation: context, reportCopy: existingReportCopy(checkpoint.root, state), commits });
    io.stdout(values.json === true ? `${JSON.stringify(described.json, null, 2)}\n` : `${described.lines.join('\n')}\n`);
    return 0;
  } finally {
    checkpoint.close();
  }
}

/** The run's lock for writing its copy, or null, said in `log`, while another engine holds it. */
function runLockForCopy(checkpointRoot: string, runId: string, log: (line: string) => void): ReleaseLock | null {
  try {
    return acquireRunLock(checkpointRoot, runId);
  } catch (error) {
    if (!(error instanceof ReviewRefusedError) || error.code !== 'lock-held') throw error;
    log(`run ${runId}: the copy of the report is not written again, since ${error.message}`);
    return null;
  }
}

/** Whether `--finding` names a finding as the report prints it: by its number, or by its id, which an earlier copy, a pull request or a commit may give (R7 of the report for the person). */
const findingGiven = (given: string): boolean => findingNumberPattern.test(given) || candidateIdSchema.safeParse(given).success;

/** What `report` prints of its run: the short form of the brief, the JSON form, the whole brief, a line for each fix, the statistics (R9 of the report for the person), or the block of one finding (R6, R7 of the questions in the chat). */
type ReportForm = 'short' | 'json' | 'brief' | 'fixes' | 'stats' | 'finding';

/** The form the flags of `report` ask for, at most one of them; `--finding` takes a finding's id. */
function reportFormOf(values: Values): ReportForm {
  const given = ([['json', values.json === true], ['brief', values.brief === true], ['fixes', values.fixes === true], ['stats', values.stats === true], ['finding', values.finding !== undefined]] as const).filter(([, on]) => on).map(([form]) => form);
  if (given.length > 1) throw new UsageError(`--${given[0]!} and --${given[1]!} do not go together; give one`);
  if (values.finding !== undefined && !findingGiven(values.finding)) throw new UsageError(`--finding takes a finding's number as the brief prints it, such as 2, or its id, such as RIPPLE-2, not ${JSON.stringify(values.finding)}`);
  return given[0] ?? 'short';
}

/**
 * `deep-review report` (R16, PD11 of the brief of a run): the brief of a
 * run, the one `--run` names or else the run of this worktree with a
 * current report whose last event is the latest (R8 of the questions in
 * the chat). It writes the copy of the report again under the run's lock,
 * or not while another engine holds it, then prints a `Not shown:` line
 * for each later run of the worktree it passed over, the short form, and
 * the path of the copy, or else of the record, last; with `--fixes`, a
 * line for each fix (R6) in place of the short form, with `--stats` the
 * statistics, the angles, the digest of the roles and the clusters of the
 * fix pass (R9 of the report for the person), with `--brief` the
 * brief as a chat shows it, and with `--finding <number>` the block of
 * any finding (R7 of the report for the person); or with `--json`
 * the newest version of the JSON form, which names those runs in
 * `notShown`. A
 * worktree with no run is refused with exit 2, naming `status`; one whose
 * runs have no report with the state of the newest, naming `status --all`;
 * and a run `--run` names with no current report with its state (R9),
 * naming `status --run`. Both refusals also name what can be read of the
 * run now: its earlier report, or the findings on its record with the
 * command that gives them (R2, R4 of the decisions of a stopped run).
 */
function report(values: Values, io: CommandIo, root: string, worktree: string): number {
  const form = reportFormOf(values);
  const checkpoint = openCheckpoint(root, false);
  if (checkpoint === null) throw new ReviewRefusedError('this repository has no checkpoint, so no run has a report; deep-review status says so too');
  try {
    const log = (line: string): void => io.stderr(`${line}\n`);
    const choice: ReportChoice = values.run !== undefined ? { run: resolveRun(checkpoint, values.run, io)!, passedOver: [], newest: null } : chooseReportRun(checkpoint, worktree, log);
    const found = choice.run;
    if (found === null) {
      if (choice.newest === null) throw new ReviewRefusedError(`no run of worktree ${worktree} has a report; deep-review status shows the run that is active`);
      throw new ReviewRefusedError(`no run of worktree ${worktree} has a report; the newest, run ${choice.newest.run}, ${choice.newest.state}; deep-review status --all lists the runs${readableNowWords(choice.newest.readable)}`);
    }
    // Under the run's lock, as every other writer of the copy, so this fold cannot write over the copy of a command that appended since (R14 of the brief of a run).
    // An engine that holds it writes the copy itself; this command then writes none and names the record, since a copy never fails a command (TD6).
    const release = runLockForCopy(checkpoint.root, found.id, log);
    try {
      const state = checkpoint.fold(found.id);
      const review = state.review;
      if (review === null || review.report === null) {
        throw new ReviewRefusedError(`run ${state.id} has no current report, since it ${noReportWords(state)}; deep-review status --run ${state.id} shows where it is${readableNowWords(readableNow(checkpoint, state))}`);
      }
      // One context for the copy and the JSON form, so the engine's own roles are read at most once.
      const context = copyContextOf(io, state);
      const copy = release === null ? null : refreshReportCopy(checkpoint, state, context, log);
      const record = checkpoint.evidence.pathOf(review.report.report);
      const brief = briefOf(state);
      if (form === 'json') {
        // The command that continues a fix pass the run budget stopped, by the rule the copy's facts name it with; only it reads the engine's own roles.
        const local = { copy, record, repository: state.worktree, store: checkpoint.evidence.root, continueCommand: stoppedContinueCommand(state, context) };
        io.stdout(`${JSON.stringify(briefJson(brief, local, choice.passedOver, review), null, 2)}\n`);
        return 0;
      }
      let body: readonly string[];
      if (form === 'fixes') body = fixLines(state);
      else if (form === 'stats') body = renderStats(state, reportInputOf(checkpoint, state, context).statistics, { assessor: roleSpendOf(state, 'assessor', context.adapter), valuer: roleSpendOf(state, 'valuer', context.adapter) });
      else if (form === 'brief') body = briefMarkdown(brief, 'chat');
      else if (form === 'finding') {
        const id = findingIdOf(review, values.finding!);
        if (id === null) throw new UsageError(noFindingPastTheLast(state.id, review, values.finding!));
        const block = findingBlockOf(state, id, true);
        if (block === null) throw new UsageError(`run ${state.id} has no finding ${values.finding!}; deep-review report --run ${state.id} names each finding by its number`);
        body = block;
      } else body = briefChatForm(brief);
      // Each text form is told of the later runs it passed over and ends with the path, so no form can drop the warning (R8 of the questions in the chat).
      io.stdout(`${[...notShownLines(choice.passedOver), ...body, copy ?? record].join('\n')}\n`);
      return 0;
    } finally {
      release?.();
    }
  } finally {
    checkpoint.close();
  }
}

/** Refuse to abandon a run that is over: a complete run keeps its report and its status, though the ledger could still take the event, since a review run is never closed. */
function requireOpen(state: RunState): void {
  const status = reviewStatus(state);
  if (status === 'complete' || status === 'abandoned') throw new UsageError(`run ${state.id} is ${status}; only an active or blocked run can be abandoned`);
}

/**
 * `deep-review abandon`: close the run `--run` names, or the active run of
 * this worktree, ending the engine that runs it first (R1 of an abandon that
 * ends the engine). An active run of another worktree is closed only by its
 * id, since the checkpoint is shared by every worktree of the repository
 * and the person may not know of that review (R6).
 */
async function abandon(values: Values, io: CommandIo, root: string, worktree: string): Promise<number> {
  if (values.reason === undefined || values.reason.trim() === '') throw new UsageError('--reason <text> is required');
  const checkpoint = openCheckpoint(root, false);
  if (checkpoint === null) throw new UsageError('this repository has no checkpoint, so there is no run to abandon');
  try {
    const waitMs = io.abandonWaitMs ?? defaultAbandonWaitMs;
    // Under the start lock, as a review finds or creates its run: an engine resuming the run cannot slip between the find and the append. A review holds it only until its run is open, so this waits for that run rather than refuse.
    const releaseStart = await waitForLock(() => acquireStartLock(checkpoint.root), waitMs);
    try {
      const found = resolveRun(checkpoint, values.run, io);
      if (found === null) throw new UsageError('no active run to abandon');
      if (values.run === undefined && !sameDirectory(found.worktree, worktree)) {
        throw new ReviewRefusedError(`run ${found.id} is active in worktree ${found.worktree}, not ${worktree}; to close it from here, run \`deep-review abandon --run ${found.id} --reason <text>\``);
      }
      // Before an engine is asked to end: one that holds a run no abandon can close, such as `publish` of a complete run, is left alone.
      requireOpen(found);
      const release = await takeRunLockByRequest(checkpoint.root, found.id, waitMs, () => {
        io.stderr(`run ${found.id}: an engine is running it; asked it to end, waiting up to ${String(Math.ceil(waitMs / 1000))} s\n`);
      });
      let editing: boolean;
      try {
        // Folded again under the run's lock: an engine that held it until a moment ago may have written the report since.
        const state = checkpoint.fold(found.id);
        requireOpen(state);
        // An attempt survives the reopening of a phase, so a pass over earlier edits counts too.
        editing = state.review !== null && (state.review.phases.fixes.attempt > 0 || (state.review.fix?.revisions.length ?? 0) > 0);
        checkpoint.append(state.id, state.lastSequence, [{ kind: 'run.abandoned', version: 1, payload: { reason: values.reason } }]);
        // The run never resumes, so no later command of it removes the worktrees of the base a stop or a crash left (R1, R11 of the facts before a merge).
        removeBaseTrees({ runId: state.id, worktree, scratch: join(defaultScratchRoot(), checkpointScratchKey(checkpoint)), checkpointRoot: checkpoint.root, environment: io.environment, log: (line) => io.stderr(`run ${state.id}: ${line}\n`) });
        // Nor its related trees, under the lock of each store (R18 of a review that reads related repositories).
        const related = state.review?.related ?? null;
        if (related !== null) await new RelatedRun({ runId: state.id, checkpointRoot: checkpoint.root, worktree, environment: io.environment, platform: process.platform, clones: [], log: (line) => io.stderr(`run ${state.id}: ${line}\n`) }).remove(related);
      } finally {
        release();
      }
      io.stdout(`run ${found.id} abandoned: ${values.reason}\n`);
      if (editing) io.stdout(`any edits its workers made stay in the working tree of ${found.worktree}, uncommitted and perhaps unfinished\n`);
      return 0;
    } finally {
      releaseStart();
    }
  } finally {
    checkpoint.close();
  }
}

