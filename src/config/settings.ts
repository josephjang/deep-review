/**
 * The settings registry (R3, R12, TD1 of the configuration): every setting
 * a configuration file, `--set` or a dedicated flag can give is declared
 * here once, with its owner, the schema of its value, its default and the
 * flag that sets it, as `checkpoint/events.ts` declares every event kind.
 * The loader, the resolver, the record and `deep-review config` all read
 * these declarations, so no module reads a name of its own from a parsed
 * file, and the schema of each layer comes from the owners rather than
 * from a list written by hand.
 */
import { homedir } from 'node:os';
import { delimiter, resolve } from 'node:path';
import { z } from 'zod';
import { generalGave } from '../checkpoint/settings-state.ts';
import { comparableIdentity, identityProblem, normalIdentity, ownerProblem, patternProblem } from '../related/identity.ts';
import { maxConcurrency, type PolicyFile } from '../review/policy.ts';
import { approvalPolicySchema, checkKinds, criticalResponseSchema, defaultMinorValue, defaultPublishForm, existingResponseSchema, minorValueSchema, publishFormSchema, userRulesSettingSchema, type ApprovalPolicy, type CheckKind, type ExistingResponse, type Severity } from '../review/vocabulary.ts';
import { windowsSandboxes } from '../runtime/codex.ts';
import { maxTimeoutMs } from '../runtime/contract.ts';
import { hasParentSegment, isAbsolutePattern, isMagicPattern, maxExcludePatterns } from '../scope/capture.ts';

/**
 * Where a value can come from, lowest first in no particular owner's
 * order: the engine's default, the four configuration files, and the
 * flags of one invocation.
 */
export const layers = ['default', 'operator', 'repository', 'clone', 'invocation', 'flag'] as const;
export const layerSchema = z.enum(layers);
export type Layer = z.infer<typeof layerSchema>;

/** The layers a file gives: the repository's, the operator's, the clone's, and the one `--config` names. */
export const fileLayers = ['repository', 'operator', 'clone', 'invocation'] as const;
export type FileLayer = (typeof fileLayers)[number];

/**
 * Who decides a setting when the repository and the operator disagree
 * (R3): a rule or fact of the repository, the means or taste of the
 * operator, or a fact of the operator's machine that the repository has
 * no say in.
 */
export const owners = ['repository-first', 'operator-first', 'operator-only'] as const;
export type Owner = (typeof owners)[number];

/** The order of the layers for each owner, lowest first (the table of R3): the resolver takes the highest layer that sets a setting. */
export const layerOrder: Readonly<Record<Owner, readonly Layer[]>> = {
  'repository-first': ['default', 'operator', 'repository', 'clone', 'invocation', 'flag'],
  'operator-first': ['default', 'repository', 'operator', 'clone', 'invocation', 'flag'],
  'operator-only': ['default', 'operator', 'clone', 'invocation', 'flag'],
};

/** The layer as a person reads it, in a refusal, a line on stderr, the report and `config show`. */
export const layerWords: Readonly<Record<Layer, string>> = {
  default: 'the default',
  operator: "the operator's file",
  repository: "the repository's file",
  clone: "the clone's file",
  invocation: 'the --config file',
  flag: 'a flag',
};

/** A setting's value as a person reads it, in a line on stderr and the report: none for no value, else JSON, so a list, `false` and a string read apart. */
export const valueWords = (value: unknown): string => (value === null ? 'none' : JSON.stringify(value));

/** A configuration file as a person reads it, in a line on stderr, the report and `config show`: its layer, its path and, for the repository's, the commit it was read at. */
export const fileWords = (file: { readonly layer: Layer; readonly path: string; readonly commit: string | null }): string =>
  `${layerWords[file.layer]} ${file.path}${file.commit === null ? '' : ` at ${file.commit}`}`;

/** The runtimes the registry declares settings for; a test holds them equal to the runtimes the engine ships. */
export const configuredRuntimes = ['claude', 'codex'] as const;
export type ConfiguredRuntime = (typeof configuredRuntimes)[number];

/** The values of `scope.default` (R9): a scope a flag names, or `auto`, today's rule. */
export const scopeDefaults = ['worktree', 'last-commit', 'branch', 'auto'] as const;
export type ScopeDefault = (typeof scopeDefaults)[number];

/** The `scope.default` of a run that no layer sets it for: `auto`, today's rule. */
export const defaultScope: ScopeDefault = 'auto';

/** The most directories `tools.path` holds. */
export const maxToolDirectories = 64;

/** Text a setting holds that reaches git or a command line: not empty, no NUL. */
const textSchema = z.string().min(1).max(1000).refine((text) => !text.includes('\0'), 'must not hold a NUL');

/**
 * A directory of `tools.path`, for PATH joined with `pathDelimiter`: never
 * one that holds the delimiter, which PATH has no escape for, so it would
 * split into several entries that PATH searches instead.
 */
export const toolDirectorySchema = (pathDelimiter: string): z.ZodType<string> =>
  textSchema.refine((directory) => !directory.includes(pathDelimiter), `a tools.path entry cannot hold "${pathDelimiter}", which separates PATH entries`);

/** A revision, as `review.base` names it: never one that git could read as an option. */
const revisionSchema = textSchema.refine((revision) => !revision.startsWith('-'), 'a revision must not start with a dash');

/** A model name, as the role policy's runtime entries spell one. */
const modelSchema = textSchema.refine((model) => !model.startsWith('-'), 'a model name must not start with a dash');

/**
 * A pattern of `scope.exclude` (R10): a relative path pattern in git's
 * glob pathspec syntax, with no magic of its own, no `..` segment, and
 * nothing that names a place outside the repository, by the rules the
 * capture holds a pattern to.
 */
export const excludePatternSchema = textSchema
  .refine((pattern) => !isMagicPattern(pattern), 'a pattern must not start with ":", which git reads as pathspec magic')
  .refine((pattern) => !hasParentSegment(pattern), 'a pattern must not have a ".." segment')
  .refine((pattern) => !isAbsolutePattern(pattern), 'a pattern is relative to the repository root');

/** The most characters a check command holds: as long as a command line any shell takes, since `--check` took any length before the settings. */
export const maxCheckCommandLength = 32_000;

/** A check's command, or `false` for no check of the kind (R11). */
const checkCommandSchema = z.union([z.string().min(1).max(maxCheckCommandLength).refine((command) => !command.includes('\0'), 'must not hold a NUL').refine((command) => command.trim().length > 0, 'a command must not be blank'), z.literal(false)]);

/** `checks.timeout_minutes` as a run pins it: whole milliseconds. */
export function checkTimeoutMs(minutes: number): number {
  return Math.round(minutes * 60_000);
}

/** A check timeout of whole milliseconds as `checks.timeout_minutes` reads it. */
export function checkTimeoutMinutes(ms: number): number {
  return ms / 60_000;
}

/** The most minutes one check can run: a worker's longest timeout. */
const maxCheckMinutes = checkTimeoutMinutes(maxTimeoutMs);

/**
 * How one setting is declared. `defaultOf` gives the value with no layer
 * for a run of one runtime, from the role policy where the policy holds it
 * (TD5), or null when the engine decides it some other way, which
 * `defaultWords` says; `example`
 * is what `config init` writes for a setting with no default value. The
 * resolver reads the optional hooks, so a setting gets its own resolution
 * by being declared, not by a name the resolver checks.
 */
export interface SettingDeclaration<V extends z.ZodType = z.ZodType> {
  readonly owner: Owner;
  readonly value: V;
  readonly defaultOf: (policy: PolicyFile, runtime: string) => z.infer<V> | null;
  /** The default in words, for `config explain` and `config init`. */
  readonly defaultWords: string;
  /** The value `config init` writes, commented out, for a setting whose default is null. */
  readonly example: z.infer<V>;
  /** The dedicated flag that sets it, if any. */
  readonly flag: string | null;
  /** One sentence, which `config explain` and `config init` print. */
  readonly describe: string;
  /** The resolved value made whole against the root of the worktree, as a relative path is made absolute. */
  normalize?(value: z.infer<V>, worktree: string): z.infer<V>;
  /** For a setting that applies only on a runtime that reports its cost in USD, what a run of one that does not lacks, as the line naming a file's value ignored says it. */
  readonly withoutCostInUsd?: string;
  /**
   * The name of the general setting that can give this setting its value
   * (R16, TD11 of the minor findings in the posted review): the first
   * layer from the highest that sets either gives the value, and this
   * setting when one layer sets both. A string, since a field of the type
   * of the names would make the type of the registry circular; a test
   * holds it to a declared setting.
   */
  readonly general?: string;
}

const declare = <V extends z.ZodType>(declaration: SettingDeclaration<V>): SettingDeclaration<V> => declaration;

/** The most patterns `related.repositories` holds, the most owners `related.owners` holds (R1 of the related repositories of a listed owner), and the most paths `related.clones` holds (R1, R9 of a review that reads related repositories). */
export const maxRelatedEntries = 50;

/** A pattern of `related.repositories` (R1 of a review that reads related repositories): an identity, such as git.example.com/shop/billing-db, whose path can hold `*` and `**`. */
export const relatedPatternSchema = z.string().superRefine((pattern, context) => {
  const problem = patternProblem(pattern);
  if (problem !== null) context.addIssue({ code: 'custom', message: `${JSON.stringify(pattern)} is not a pattern of a repository: ${problem}` });
});

/**
 * A path of `related.clones` made whole (R9 of a review that reads related
 * repositories): a `~` alone, or followed by `/` (or `\` on Windows), starts
 * in the home directory of the operator, and each other relative path is
 * relative to the root of the worktree, as for `tools.path`.
 */
export function clonePath(path: string, worktree: string, home: string = homedir(), platform: NodeJS.Platform = process.platform): string {
  if (path === '~') return home;
  if (path.startsWith('~/') || (platform === 'win32' && path.startsWith('~\\'))) return resolve(home, path.slice(2));
  return resolve(worktree, path);
}

/** The check of one kind (R11). */
const checkSetting = (kind: CheckKind): SettingDeclaration<typeof checkCommandSchema> =>
  declare({
    owner: 'repository-first',
    value: checkCommandSchema,
    defaultOf: () => null,
    defaultWords: 'none: the survey decides',
    example: kind === 'build' ? 'npm run build' : kind === 'typecheck' ? 'npm run typecheck' : kind === 'lint' ? 'npm run lint' : 'npm test',
    flag: '--check, --no-check',
    describe: `The command of the ${kind} check of a fix run, or false for no ${kind} check; either one settles the kind, so the survey is not asked about it.`,
  });

/** The model of one tier of one runtime. */
const modelSetting = (runtime: ConfiguredRuntime, tier: 'strong' | 'fast'): SettingDeclaration<typeof modelSchema> =>
  declare({
    owner: 'operator-first',
    value: modelSchema,
    defaultOf: (policy) => policy.runtimes[runtime]?.[tier] ?? null,
    defaultWords: `the role policy's ${tier} model of ${runtime}`,
    example: tier === 'strong' ? 'opus' : 'sonnet',
    flag: `--${tier}-model`,
    describe: `The model of the ${tier} tier when a run uses runtime ${runtime}.`,
  });

/** The executable of one runtime. */
const executableSetting = (runtime: ConfiguredRuntime): SettingDeclaration<typeof textSchema> =>
  declare({
    owner: 'operator-only',
    value: textSchema,
    defaultOf: () => null,
    defaultWords: `${runtime} as found on PATH`,
    example: runtime,
    flag: '--executable',
    describe: `The executable that runs the workers of runtime ${runtime}: a path, or a name looked up on PATH.`,
  });

/** One argument of a runtime's executable: empty is one, as --executable-arg took one before the settings. */
const argumentSchema = z.string().max(1000).refine((argument) => !argument.includes('\0'), 'must not hold a NUL');

/**
 * A language tag, as `review.language` takes one (R20 of the review on the
 * pull request): a language, then any subtags, such as `en`, `ko` or
 * `pt-BR`.
 */
export const languageTagSchema = z.string().max(35).regex(/^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/, 'must be a language tag, such as en, ko or pt-BR');

/** The language of a review that no layer sets a language for. */
export const defaultLanguage = 'en';

/** The policy of a run that no layer sets one for: `never`, so the review is a comment as before the review that approves (R2 of it). */
export const defaultApprovalPolicy: ApprovalPolicy = 'never';

/** The executable that runs GitHub's command line when no layer names one: `gh`, looked up on PATH. */
export const defaultGithubExecutable = 'gh';

/** The arguments of one runtime's executable. */
const argsSetting = (runtime: ConfiguredRuntime): SettingDeclaration<z.ZodArray<typeof argumentSchema>> =>
  declare({
    owner: 'operator-only',
    value: z.array(argumentSchema).max(64),
    defaultOf: () => [],
    defaultWords: 'no arguments',
    example: [],
    flag: '--executable-arg',
    describe: `The arguments that go before each worker's own when the executable of runtime ${runtime} runs.`,
  });

/** The response of a run that no layer sets one for: `act`, so the review asks for an `existing` finding as before the settings existed (R5, PD1 of what a review asks). */
export const defaultExistingResponse: ExistingResponse = 'act';

/** The response of a review to an `existing` finding of one severity (R5 of what a review asks): `act`, `follow-up` or `leave`, and for a critical finding never `leave` (PD4). */
const existingSetting = (severity: Severity) =>
  declare({
    owner: 'repository-first',
    value: severity === 'critical' ? criticalResponseSchema : existingResponseSchema,
    defaultOf: () => defaultExistingResponse,
    defaultWords: defaultExistingResponse,
    example: defaultExistingResponse,
    flag: null,
    describe: `What a review does with a ${severity} finding whose defect was in the code before the change, which the change did not change (the origin existing): act asks for it as deep-review decided it; follow-up asks nothing of this change and lists it for a later change${severity === 'critical' ? '' : '; leave asks nothing of this change and shows it with the findings left as is'}. A finding whose defect the change made or made worse is asked for in each case.`,
  });

/** The value of the minor findings of one decision (R1, R11 of the minor findings in the posted review): a fix, or a question. */
const minorSetting = (decision: 'fix' | 'ask') =>
  declare({
    owner: 'repository-first',
    value: minorValueSchema,
    defaultOf: () => defaultMinorValue,
    defaultWords: defaultMinorValue,
    example: 'listed',
    flag: null,
    describe:
      decision === 'fix'
        ? 'How the review that deep-review publish posts gives a minor finding that deep-review decided to fix. individual gives it a place of its own: on a pull request, a comment on its line when the line is on the diff. listed gives it no place of its own: on a pull request, no comment on its line, and its text in a folded list of the body. counted gives no text of such a finding when its verdict is CONFIRMED, it needs nothing from a person and its fix departs from no written rule, and one line of the review gives the count; each other such finding is as with listed. With each value, the record keeps the finding, the fix pass fixes it, and the conditions of an approval read it. publish.minor.all gives one value to this setting and to publish.minor.ask.'
        : 'How the review that deep-review publish posts gives a minor finding that deep-review asks about. individual gives it a place of its own: on a pull request, a comment on its line when the line is on the diff. listed gives it no place of its own: on a pull request, no comment on its line, and its text in a folded list of the body. counted is an experiment: the review gives no text of such a finding, one line of the review gives the count, and only the report of the run shows the question. With each value, the record keeps the finding. publish.minor.all gives one value to this setting and to publish.minor.fix.',
    general: 'publish.minor.all',
  });

/** Every setting the engine knows (R12), by its dotted name. */
export const settings = {
  'review.base': declare({
    owner: 'operator-only',
    value: revisionSchema,
    // The resolver supplies this default, the branch origin/HEAD names, which no policy holds.
    defaultOf: () => null,
    defaultWords: 'the branch that origin/HEAD names',
    example: 'origin/main',
    flag: '--base',
    describe: 'The branch that a change starts from: --branch reviews the change from its merge base with HEAD.',
  }),
  'review.language': declare({
    owner: 'repository-first',
    value: languageTagSchema,
    defaultOf: () => defaultLanguage,
    defaultWords: defaultLanguage,
    example: 'ko',
    flag: null,
    describe: 'The language of the review that deep-review publish posts on a pull request, as a language tag such as en or ko; the words deep-review writes itself stay in English for a language it has no table of.',
  }),
  'review.approval': declare({
    owner: 'repository-first',
    value: approvalPolicySchema,
    defaultOf: () => defaultApprovalPolicy,
    defaultWords: defaultApprovalPolicy,
    example: 'clean',
    flag: null,
    describe: 'When the review that deep-review publish posts on a pull request is an approval and not a comment. never makes the review a comment in each case. clean approves when deep-review decides to fix nothing and to ask nothing, and the grade of the risk and its worst case are low. minor-ok approves when deep-review decides no fix and no question for a critical or major finding, and the grade and the worst case are low or medium. minor-ok-any-worst-case approves when deep-review decides no fix and no question for a critical or major finding, and the grade of the risk is low or medium. With this value, the worst case prevents no approval. The conditions use each answer and each grade that a person records with deep-review answer.',
  }),
  'findings.existing.critical': existingSetting('critical'),
  'findings.existing.major': existingSetting('major'),
  'findings.existing.minor': existingSetting('minor'),
  'scope.default': declare({
    owner: 'operator-only',
    value: z.enum(scopeDefaults),
    defaultOf: () => defaultScope,
    defaultWords: defaultScope,
    example: 'auto',
    flag: null,
    describe: 'The scope of a run that names none: worktree, last-commit, branch, or auto, which reviews the uncommitted change when the tree has one and the last commit when it has none.',
  }),
  'scope.exclude': declare({
    owner: 'repository-first',
    value: z.array(excludePatternSchema).max(maxExcludePatterns),
    defaultOf: () => [],
    defaultWords: 'none',
    example: ['dist/**'],
    flag: null,
    describe: "Glob patterns, in git's pathspec syntax, of the changed paths that are never part of a reviewed change; the report names each path they leave out.",
  }),
  'checks.build': checkSetting('build'),
  'checks.typecheck': checkSetting('typecheck'),
  'checks.lint': checkSetting('lint'),
  'checks.test': checkSetting('test'),
  'checks.timeout_minutes': declare({
    owner: 'repository-first',
    value: z.number().positive().max(maxCheckMinutes).refine((minutes) => minutes * 60_000 >= 1000, 'a check can run for at least one second'),
    defaultOf: (policy) => checkTimeoutMinutes(policy.checks.timeoutMs),
    defaultWords: "the role policy's checks.timeoutMs, in minutes",
    example: 20,
    flag: null,
    describe: 'How many minutes one check of a fix run can run before the engine stops it.',
  }),
  'tools.path': declare({
    owner: 'operator-only',
    value: z.array(toolDirectorySchema(delimiter)).max(maxToolDirectories),
    defaultOf: () => [],
    defaultWords: 'none',
    example: ['.venv/bin'],
    flag: null,
    describe: 'Directories that go first on PATH for each check and each worker; a relative one is relative to the root of the worktree.',
    normalize: (directories, worktree) => directories.map((directory) => resolve(worktree, directory)),
  }),
  'conventions.user_rules': declare({
    owner: 'repository-first',
    value: userRulesSettingSchema,
    defaultOf: (policy) => policy.survey.userRules,
    defaultWords: "the role policy's survey.userRules",
    example: 'judge',
    flag: null,
    describe: "Whether the reviewer's own rules files count: ignore, apply, or judge, which leaves it to the surveyor.",
  }),
  'related.repositories': declare({
    owner: 'repository-first',
    value: z.array(relatedPatternSchema).max(maxRelatedEntries),
    defaultOf: () => [],
    defaultWords: 'none: when related.owners is empty too, a run reads no related repository and starts no namer',
    example: ['git.example.com/shop/billing-db'],
    flag: null,
    describe: 'The repositories a review can read beside the one under review, as identities such as git.example.com/shop/billing-db, where * matches a part of one segment of the path and ** zero or more segments. A worker names each related repository from the words of the change and the documents of the repository, and the run reads only one that this list or related.owners permits; a pattern with a wildcard character permits only a repository that a file at the base names. List a private repository only by its exact identity, and only when its code can go to each reader of the review.',
  }),
  'related.owners': declare({
    owner: 'repository-first',
    value: z.array(z.string()).max(maxRelatedEntries).superRefine((values, context) => {
      const seen = new Set<string>();
      for (const value of values) {
        const problem = ownerProblem(value);
        const key = comparableIdentity(value);
        if (problem !== null) context.addIssue({ code: 'custom', message: `${JSON.stringify(value)} is not an owner: ${problem}. Give a host and a path, such as git.example.com/shop` });
        else if (seen.has(key)) context.addIssue({ code: 'custom', message: `remove the duplicate owner ${JSON.stringify(value)} (case is ignored)` });
        seen.add(key);
      }
    }),
    normalize: (values) => values.map(normalIdentity),
    defaultOf: () => [],
    defaultWords: 'none: when related.repositories is empty too, a run reads no related repository and starts no namer',
    example: ['git.example.com/shop'],
    flag: null,
    describe: 'The owners whose repositories a review can read beside the one under review, each a host and a path with no wildcard character, such as git.example.com/shop; on GitHub an owner is an organization or a personal account. A run reads a repository of a listed owner that a text of the change or a document names, when code confirms that each reader of the review can read it. In a run of a pull request, code asks GitHub for the visibility of the repository; in each other run, the operator is the reader. Give a private repository by its exact identity in related.repositories. List only an owner whose files you accept as the input of a review.',
  }),
  'related.clones': declare({
    owner: 'operator-only',
    value: z.array(textSchema).max(maxRelatedEntries),
    defaultOf: () => [],
    defaultWords: 'none',
    example: ['~/src'],
    flag: null,
    describe: 'Clones on this machine of repositories in related.context or permitted by related.repositories or related.owners, or directories that contain such clones, down to 3 levels; a run takes a commit from such a clone and fetches nothing for it. A path that starts with ~ starts in the home directory, and each other relative path is relative to the root of the worktree.',
    normalize: (paths, worktree) => paths.map((path) => clonePath(path, worktree)),
  }),
  'related.context': declare({
    owner: 'operator-only',
    value: z.array(z.string()).max(5, 'choose at most 5 context repositories').superRefine((values, context) => {
      const seen = new Set<string>();
      for (const value of values) {
        const problem = identityProblem(value);
        const key = comparableIdentity(value);
        if (problem !== null) context.addIssue({ code: 'custom', message: `${JSON.stringify(value)}: ${problem}. Give an exact host/path such as git.example.com/shop/guidelines` });
        else if (seen.has(key)) context.addIssue({ code: 'custom', message: `remove the duplicate context repository ${JSON.stringify(value)} (case is ignored)` });
        seen.add(key);
      }
    }),
    normalize: (values) => values.map(normalIdentity),
    defaultOf: () => [],
    defaultWords: 'none',
    example: ['git.example.com/shop/guidelines'],
    flag: null,
    describe: 'Up to 5 exact host/path identities whose default branches supply Markdown documents to the namer when related.repositories or related.owners is nonempty. Only these 2 settings permit reading code. Quotes can reach everyone who reads a review.',
  }),
  'budget.usd': declare({
    owner: 'operator-first',
    value: z.number().positive().refine(Number.isFinite, 'must be a finite number'),
    defaultOf: (policy, runtime) => policy.runtimes[runtime]?.runBudgetUsd ?? null,
    defaultWords: "the role policy's run budget of the runtime: 60 on claude, none on codex",
    example: 60,
    flag: '--budget-usd',
    describe: 'The run budget in US dollars, on a runtime that reports its cost.',
    withoutCostInUsd: 'its run has no budget',
  }),
  'run.concurrency': declare({
    owner: 'operator-only',
    value: z.number().int().min(1).max(maxConcurrency),
    defaultOf: (policy) => policy.concurrency,
    defaultWords: "the role policy's concurrency",
    example: 4,
    flag: '--concurrency',
    describe: 'The most workers a run keeps in flight at once.',
  }),
  'runtimes.claude.strong': modelSetting('claude', 'strong'),
  'runtimes.claude.fast': modelSetting('claude', 'fast'),
  'runtimes.claude.executable': executableSetting('claude'),
  'runtimes.claude.args': argsSetting('claude'),
  'runtimes.codex.strong': modelSetting('codex', 'strong'),
  'runtimes.codex.fast': modelSetting('codex', 'fast'),
  'runtimes.codex.executable': executableSetting('codex'),
  'runtimes.codex.args': argsSetting('codex'),
  'runtimes.codex.windows_sandbox': declare({
    owner: 'operator-only',
    value: z.enum(windowsSandboxes),
    defaultOf: (policy) => policy.runtimes.codex?.windowsSandbox ?? null,
    defaultWords: "the role policy's windowsSandbox of codex",
    example: 'none',
    flag: '--codex-windows-sandbox',
    describe: 'How the workers of a Codex run on Windows are confined: unelevated, elevated, or none.',
  }),
  'github.executable': declare({
    owner: 'operator-only',
    value: textSchema,
    defaultOf: () => defaultGithubExecutable,
    defaultWords: `${defaultGithubExecutable} as found on PATH`,
    example: defaultGithubExecutable,
    flag: null,
    describe: "The executable of GitHub's command line, which reads a pull request and posts its review: a path, or a name looked up on PATH.",
  }),
  'github.args': declare({
    owner: 'operator-only',
    value: z.array(argumentSchema).max(64),
    defaultOf: () => [],
    defaultWords: 'no arguments',
    example: [],
    flag: null,
    describe: "The arguments that go before each call's own when the executable of GitHub's command line runs.",
  }),
  'publish.minor.all': declare({
    owner: 'repository-first',
    value: minorValueSchema,
    // No default: a layer that sets no value of it leaves the 2 settings to their own (R16 of the minor findings in the posted review).
    defaultOf: () => null,
    defaultWords: 'no value',
    example: 'listed',
    flag: null,
    describe: 'One value for publish.minor.fix and for publish.minor.ask. A layer that sets it gives that value to each of the 2 settings that the same layer does not set. A higher layer can give one of the 2 settings a different value. counted also leaves each minor question out of the review, which is an experiment. No layer has to set it, and it has no default.',
  }),
  'publish.minor.fix': minorSetting('fix'),
  'publish.minor.ask': minorSetting('ask'),
  'publish.form': declare({
    owner: 'repository-first',
    // Only `report` until the engine has the form `requests`, so no run records a form that no code gives.
    value: publishFormSchema.extract(['report']),
    defaultOf: () => defaultPublishForm,
    defaultWords: defaultPublishForm,
    example: 'report',
    flag: null,
    describe: 'The form of the review that deep-review publish posts on a pull request. report gives the report of the run: each finding in full, the findings left as is, the refuted candidates and the reasons for the grade of the risk. requests gives only what a reader of the pull request must do or decide, in short texts, and the count of each other finding. With each value, the record keeps each finding and the report of the run shows it. The setting is an experiment, and a later version keeps one of the 2 forms.',
  }),
} as const;

export type Settings = typeof settings;
export type SettingName = keyof Settings;
/** A setting's value, or null when it has none: a default the engine decides some other way. */
export type SettingValue<N extends SettingName> = z.infer<Settings[N]['value']> | null;

/** Every setting's name, in the order the registry declares them. */
export const settingNames = Object.keys(settings) as SettingName[];

/** Whether a dotted name is a setting the registry declares. */
export const isSettingName = (name: string): name is SettingName => Object.hasOwn(settings, name);

/** The setting of one check kind. */
export const checkSettingName = (kind: CheckKind): SettingName => `checks.${kind}`;

/** The check settings, in the order the kinds run. */
export const checkSettingNames: readonly SettingName[] = checkKinds.map(checkSettingName);

/** The names of the settings of one runtime: its two models, its executable and its arguments. */
export function runtimeSettingNames(runtime: ConfiguredRuntime): { strong: SettingName; fast: SettingName; executable: SettingName; args: SettingName } {
  return { strong: `runtimes.${runtime}.strong`, fast: `runtimes.${runtime}.fast`, executable: `runtimes.${runtime}.executable`, args: `runtimes.${runtime}.args` };
}

/** Whether `runtime` is one the registry declares settings for. */
export const isConfiguredRuntime = (runtime: string): runtime is ConfiguredRuntime => (configuredRuntimes as readonly string[]).includes(runtime);

/**
 * Whether a table name is a prefix of some setting, so a file can hold
 * it as a table, as `[runtimes.claude]` holds `strong`.
 */
export const isSettingPrefix = (name: string): boolean => settingNames.some((setting) => setting.startsWith(`${name}.`));

/** The general setting that can give `name` its value (R16 of the minor findings in the posted review), or null for a setting with none. */
export const generalOf = (name: SettingName): SettingName | null => {
  const general: SettingDeclaration['general'] = settings[name].general;
  return general === undefined ? null : (general as SettingName);
};

/** Whether a declaration names `name` as its general setting, which gives a value only to other settings. */
export const isGeneralSetting = (name: SettingName): boolean => settingNames.some((other) => generalOf(other) === name);

/**
 * The general setting that gave `name` the value it has (R16 of the minor
 * findings in the posted review), or null: the declared general setting
 * of `name`, when `generalGave` says it gave the value, the test the fold
 * reads too. `valueOf` gives a setting's value with its layer, resolved
 * or recorded.
 */
export function generalThatGave(name: SettingName, valueOf: (name: SettingName) => { readonly value: unknown; readonly layer: Layer } | undefined): SettingName | null {
  const general = generalOf(name);
  if (general === null) return null;
  return generalGave(valueOf(general), valueOf(name)) ? general : null;
}

/** Whether a file of `layer` can set the setting: every layer can, but the repository's file cannot set an operator-only setting (R3). */
export const settableBy = (name: SettingName, layer: Layer): boolean => layer !== 'repository' || settings[name].owner !== 'operator-only';

/** The settings a file of `layer` can set, in the registry's order: the schema of the layer. */
export const layerSettings = (layer: Layer): SettingName[] => settingNames.filter((name) => settableBy(name, layer));
