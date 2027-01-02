# deep-review

Deep review of a change, driven by a Node engine, delivered as a Claude Code
plugin and as a Codex plugin.

This repository is being built one element at a time from what the
`deep-review-node` proof of concept in `agent-skills` showed. Each element
arrives with a change proposal under `docs/changes/` that records why it is
here, what it leaves out and what was rejected. So far: the repository
skeleton (toolchain, build, install path, continuous integration), the
checkpoint ledger the engine records every run in, scope capture, the
runtime adapter that runs one model worker on Claude Code or Codex, the
role prompts those workers are given, the read-only review: one
command that runs a change through the triage, nine more finder
angles, deduplication, verification, a gap sweep and a merge-and-rank
pass and writes a Markdown report, editing nothing; the decision step,
which decides of every finding whether to fix it, leave it or ask the
author, applying a default while the question waits; the fix pass,
which on request carries that review on to apply the fixes through
its own workers and run the project's checks, committing nothing until
a person asks; and the repository survey, which begins every run by
naming the files that state the repository's conventions and, for a
fix run, choosing its checks; and the configuration, which lets a
repository state its review policy and an operator their preferences
in files the engine reads and records; and the review on the pull
request, which reviews a pull request on GitHub, explains the review
for the people who read the pull request and, when asked, posts it
there; and the risk of a change, a grade that one worker gives every
change for how much is at stake in it. The engine ships as one bundle
inside both artifacts, and the
installed skill runs it.

## Layout

```
skill/claude/            sources of the Claude Code plugin
skill/codex/             sources of the Codex plugin: its manifest, and the skill in skills/deep-review/
roles/                   the role prompts: one manifest, the fragments it joins them from, and the role policy
dist/claude/             the plugin, built from skill/claude with the engine bundled under engine/, committed
dist/codex/              the Codex plugin, built from skill/codex with the same engine under skills/deep-review/engine/
                         and a computed version in plugin.json, committed
.claude-plugin/          marketplace.json: this repository as a marketplace for Claude Code
.agents/plugins/         marketplace.json: this repository as a marketplace for Codex
src/build/               assembling and verifying dist/, and bundling the engine into it
src/checkpoint/          the run ledger: location, SQLite, event registry, fold
src/evidence/            content-addressed evidence store
src/scope/               capturing the reviewed change from git and comparing the worktree to it
src/github/              reading a pull request and posting its review through gh api
src/config/              the configuration: the settings registry, the four files, the two passes of resolution,
                         the record, and the config command
src/runtime/             running one model worker: the neutral contract, one adapter per runtime, the launcher,
                         and the guard each worker and check runs under
src/roles/               assembling each role's prompt from roles/
src/review/              the review: policy, schemas, prompts, planner, controller, report, the survey's check of
                         its answer, the decision step's report, and the fix pass's routing, expected tree, snapshots,
                         patches and commit command
src/review/checks/       the fix pass's checks: the manifest rules that hint the surveyor, running one
src/replay/              replaying a recorded run's verifiers: the recorded prompt, the samples, their summary,
                         and their score against labels; replaying its sweep, its merge-rank, its decider, its
                         writer, its assessor and its valuer; and reading it again with other settings, decisions
                         or values
src/command.ts           the deep-review command: review, config, status, abandon, commit, answer, snapshot, claim
src/cli.ts               the command's entry point, which the bundle is built from, and of the guard
scripts/                 build, fixture, smoke, replay and replay score entry points, and the replays of the sweep, merge-rank,
                         the decider, the writer, the assessor and the valuer
test/                    node:test suites, mirroring src/
test/fixtures/checkpoints/  golden checkpoints, one per ledger schema
test/fixtures/reports/   the report renderer's snapshots
docs/changes/            change proposals, one per behavior change, in one file or a requirements and design pair
docs/reports/            measurements of real runs and the levers they suggest, kept for later decisions
docs/YYYY-MM-DD-vision.md  vision and design principles, dated; a later note supersedes an earlier one; .ko.md is the Korean copy
AGENTS.md                conventions every agent follows here
```

## The checkpoint

A run's record lives in the repository being reviewed, at
`<git-common-dir>/deep-review-checkpoint/`: one per repository, shared by
every worktree, so it survives the removal of the worktree a run started
in. Inside are `ledger.sqlite`, an append-only event ledger, and
`artifacts/`, a content-addressed evidence store whose blobs are verified on
every read. Run state is never stored; it is folded from the run's events,
each of which has a kind, a schema version and the engine version that
wrote it. A newer engine always reads an older ledger. An older engine
refuses a newer ledger schema by name, and passes over a run holding an
event it does not know, naming the engine that wrote it. See
`docs/changes/2026-09-26-checkpoint-ledger.md` and
`docs/changes/2026-10-10-unreadable-runs.md` for the reasoning.

The change a run reviews is captured once, as a `scope.captured` event: the
mode it was named in (the last commit of a clean tree, the dirty worktree,
everything since a ref, or a range ending at HEAD), every changed path, and
the bytes of each file before and after the change, frozen into the
evidence store. Before bytes are read through git's checkout filters, so a
CRLF checkout compares like for like. The after state is always the
worktree at capture, so a later comparison of the worktree against the
scope is a per-file question, answered by `compareWorktree`. See
`docs/changes/2026-09-27-scope-capture.md`.

## The runtime adapter

The engine runs a model worker through one function, `runWorker`, given a
runtime-neutral invocation: the runtime, the absolute path of its CLI, the
model and effort, the access (`read-only` or `edit`), whether it has a
shell, the prompt, the output schema, the timeout, and optionally a budget
and a session to continue. Each runtime is an adapter that builds a
command line and decodes the answer; Claude Code and Codex ship, and a
third is one module and one registration. What a runtime cannot do is
declared once and refused by name before anything runs.

A worker is on the ledger as `worker.launched` before its process exists,
with its session id whenever the runtime lets the engine choose it, and is
closed by `worker.finished` whatever the process did. The prompt, the
schema, stdout, stderr and the answer are evidence. The outcome is
`completed`, `budget`, `timeout` or `failed`, and refused tool calls are
listed beside it without changing it. A Claude Code worker prints the
stream of its turns (`--output-format stream-json --verbose`), whose last
`result` event is the envelope the adapter reads its answer from, and a
Codex worker prints its event stream, so on both runtimes the frozen
stdout holds each shell command the worker ran with the output it saw;
the adapter reads these shell runs, the worker's record, from it, and no
event holds them a second time. A worker writes temporary files to
its own scratch directory under the system's temporary directory, never
into the reviewed tree or the git directory, and at a timeout its whole
process tree is killed. On Windows, the Codex adapter confines its
workers by the `windowsSandbox` it is built with: `unelevated`, Codex's
unelevated sandbox; `elevated`, which needs Codex's one-time elevated
setup on the machine and runs every worker with PowerShell's execution
policy at `RemoteSigned` unless `PSExecutionPolicyPreference` is already
set; or `none`, which runs a worker with edit access in no sandbox and
every other worker read-only under the unelevated one. An adapter built
with none named uses `unelevated`, but a review launches every Codex
worker under the value its run pinned, whatever the adapter was built
with; that value is `none` unless the flag or the policy names another
(see the fix pass below).

Workers never read the user's own Claude Code settings or Codex config,
so credentials and providers kept only there are given to the adapters
explicitly: `defaultRuntimes({ claude: { settings }, codex: { provider } })`.
Claude `settings` take the credential helpers (`apiKeyHelper`,
`awsAuthRefresh`, `awsCredentialExport`, `gcpAuthRefresh`,
`proxyAuthHelper`) and an `env` block, such as `CLAUDE_CODE_USE_BEDROCK`;
a Codex `provider` is `{ id, baseUrl, envKey?, queryParams? }`, with the
API key in the inherited variable `envKey` names. Anything else is
refused by name, and neither can change the pinned effort. The ledger
does not record them, so a continuation runs with whatever options its
caller builds the runtimes with. See
`docs/changes/2026-09-27-runtime-adapter.requirements.md` and its design.

## The role prompts

A worker runs in a role: the surveyor, the namer, the `SCAN` triage,
the assessor, one of the ten finder angles, the verifier, the sweep, the
decider, the writer, the valuer, the fixer and the rest, twenty-four in all. Each role's prompt
is assembled from the fragments
under `roles/fragments/` in the order `roles/manifest.json` lists for
it, joined with one blank line. The manifest is the only place
composition is declared, and every fragment is held to a few invariants
when it is read (UTF-8 text, LF endings, no control character but tab
and LF, one final newline, no blank line at either edge, no front
matter, no include marker), so what a worker receives is what the files
say. The text came from the
prompt-only `deep-review` skill in `agent-skills`, which the proof of
concept assembled its roles from; the move kept it as it was, a second
commit replaced the wording that named Claude Code's subagents and
tools with wording true on every runtime, which a test now holds every
prompt to, and review corrected the few replacements that were wrong or
missed and added the one fragment written here, which tells a worker
that the engine's narration of a review is not its task. The read-only
review then rewrote the four fragments that narrate the phases for the
engine's workers, in a commit of its own, and the `angle-decision` role
left the manifest. Which model tier, effort, budget and timeout a role
runs with is declared in `roles/policy.json` for the twenty-two roles a
review runs, the surveyor, the assessor, the decider, the writer, the
valuer, the fixer and the
documentation step's worker among them; what each must
return is the output schema of the phase that runs it. `npm run roles -- --output <dir>`
writes every assembled prompt for reading to a new directory outside
`roles/`. See `docs/changes/2026-09-27-role-prompts.md`.

## The read-only review

`deep-review review` reviews one change and writes a report, in the
foreground, and is resumable. It creates a run, captures the scope, and
runs the phases in a fixed order: the survey, which names the
convention sources every later worker is given (see The repository
survey); in a run whose permitted list or owner list is not empty, the
related repositories, whose namer names the other repositories the change
depends on (see Related repositories); the `SCAN` triage, which also returns
one lead per other angle; the assessor, which grades the risk of the
change (see The risk of a change), and the nine other finder angles in
parallel, each angle given its lead; deduplication; one verifier per
group of candidates in
one file; a gap sweep told which angles did not run; the sweep's own
deduplication and verification; merge and rank; the decision (see The
decision step); in a read-only run of a pull request, the explanation
(see Reviewing a pull request) with, beside it, the review value of each
finding that the review asks about (see The review value of a finding);
the report. Every angle runs on every review. Before each phase, and before each answer is
recorded, the worktree is compared with the captured scope, and a
difference blocks the run until the tree is restored; an answer that
arrives after the difference is set aside, neither recorded nor counted
as a failure, and its unit runs again once the tree is restored.
Everything a phase decides is an event, so the same command run again
after an interruption records the workers it lost, re-enters the phase,
and launches only the units whose answer is not on the ledger.

Every worker runs read-only with a shell under the policy in
`roles/policy.json`, pinned on the run's ledger before the first launch:
a tier (`strong` or `fast`, the models coming from `--strong-model` and
`--fast-model` or the runtime's defaults), an effort, a per-worker
budget and a timeout. A worker that does not complete, or whose answer
fails its schema or a structural check, is run once more as a fresh
worker; a second failure degrades by role: a finder's angle is recorded
as not run, the assessment as failed, with no grade and no judged
condition, the answer of the valuer as failed, with no review value, a
verifier's group as unverified with its candidates
`PLAUSIBLE` and marked, and the triage, deduplication, sweep,
merge-rank and decider block the run; the survey degrades a read-only review and
blocks a fix run, unless that run's flags settle every check. A worker
lost when the engine stops uses an attempt too, but a unit whose
attempts run out with a lost worker among them blocks the run whatever
its role, so an interruption never costs coverage: running again gives the unit fresh attempts. At most
`--concurrency` workers run at once (4 by default), and on a runtime
that reports cost the run has a budget (`--budget-usd`, 60 USD by
default on Claude Code) checked before every launch; the check counts a
worker that ran but reported no cost, such as one that timed out, at its
per-worker budget, and names but does not charge a worker lost with an
earlier engine. Every way a run stops short of a report names the
operator's action: run again, raise the budget, restore the tree,
settle a check the machine cannot run, or abandon.

Each verdict gives its basis: `ran` when a run of code showed the
result, `traced` when the verifier followed the code line by line, and
`read` when the lines alone settle the claim. A verdict that rests on a
run cites it, at most three: the command, one to five lines it printed,
copied exactly, and the probe file in the verifier's scratch directory
when it wrote one. The engine looks for each cited run in the verifier's
record, as the last shell run whose output holds the cited lines in
order, ignoring line endings, terminal colors and trailing spaces, and
whose command names the probe's file, and freezes the probe in the
evidence store when its real path is inside the scratch directory and
it holds at most 64 KiB. An answer that cites a run the record does not
hold, or a probe that cannot be frozen, fails as an answer that fails a
structural check does: the group runs again, and a second failure
leaves it unverified. The engine runs no probe itself. A run that an
earlier engine configured keeps the answers it was configured with, also
when this engine resumes it, and its verdicts have no basis. See
`docs/changes/2026-10-31-runs-on-the-record.requirements.md` and its
design.

The report is Markdown rendered by the engine into the evidence store,
and a copy of it beside the ledger, under `reports/` in the checkpoint,
named by the day the run started and the run, is what a person opens.
`review`, `answer`, `commit` and `report` write the copy again, so it
shows each answer and commit; the record in the store stays the report
of its moment. The report starts with the brief of the run: what the
change does and why, as deep-review read it from the change's own words;
the risk of the change, with its two grades, the reasons and the two
judged conditions (see The risk of a change); a status line that counts
the findings
by what became of them; What needs you, a numbered list computed from a
closed table of conditions in the order of what doing nothing costs,
from a check the edits of the run made fail, a check the change breaks
and a check not compared with the base, through work the run did not
finish and documents left out of date, the fixes that go against a
written rule and the questions only a person can answer, each with its
options, to the patches to commit, each item with what happens if the
person does nothing and its command; Before you merge, one row per check
with its result on the base, as submitted and in its last run, and one
meaning that says who compared the failures; and What deep-review fixed,
one row per fix with how its fixer reports checking it and its patch.
Each finding is named by its number, its rank in the run. One block per
finding follows, from where it is, what the verdict of each candidate is
when they differ, and why to its origin, its decision, its review value, its fix, its
patch and each validation its fixers report, with the basis of its
verdict and each run the verdict cites after its evidence, and after
each validation which of its cited runs its worker's record shows, a
worker's scratch directory, and every directory under the run's scratch
base, reading `<scratch>` in every worker's text it quotes; then the
evidence:
Documentation updates, Checks, Patches, What the review covered, Refuted
at verification, and About this run, with the repository, the commits,
the engine, the runtime, the models and the settings, the one part that
names a local path. The command prints the top of the brief, the title,
the line of the change, the line of the risk, the status line, What
needs you and Before you merge, with every list held to a cap so it has
at most 53 lines, then
the copy's path as the last line of stdout, and exits 0. The line of the
change gives the first sentence of the account whole, and in a run whose
fixes or answers changed the code it reads `The change before the
fixes:`, since the account was written before them. `deep-review report`
shows the top of the brief of the run of this worktree with a report
whose last event is the latest, after a `Not shown:` line for each later
run it passed over that says why that run has no report; `--run` names
another run by its id or its first eight characters. With `--json` it
prints the JSON form, version 12, which names those runs in `notShown`,
gives each finding its `origin`, its `demand` and its `reviewValue`, says
in `valuer` whether the run has the facts of a valuer, lists in
`unmatchedJudgments` each earlier judgment that no finding matched,
and gives in `related` the related trees with what permitted each one,
the entries the run did not read, what GitHub answered about the
repositories of a listed owner, the failure of the namer and the result
of each citation;
with `--brief`, the whole brief as a chat shows it; with `--finding
<number>`, the block of any finding, by its number or its id; with
`--fixes`, a line for each fix with the subject of its commit message;
and with `--stats`, the statistics per phase, the angles, whether the
assessor and the valuer ran, each with its time and cost, the digest of the roles and the
clusters of the fix pass, which the report leaves out,
and in a run whose verdicts cite runs, the verdicts of each grade by
basis and the cited runs of each editing phase, found or not.
See `docs/changes/2026-10-20-run-brief.requirements.md` and its design,
`docs/changes/2026-10-24-questions-in-the-chat.md`,
`docs/changes/2026-10-28-facts-before-a-merge.requirements.md` and
`docs/changes/2026-10-29-report-for-the-person.requirements.md`.
A finding's location is matched to a file of the
repository: one the change touches, or an unchanged file such as a
caller, marked outside the change; a location that names no such file
and line is kept and marked unlocated, never dropped. A blocked
run exits 2 with the blocker and its action on stderr, and so does a
refusal, such as another engine holding the run, a runtime that does not
qualify, or an active run that belongs to another worktree or runtime.
A run can stop with its findings on the record and no report yet. The
line of the action, and the refusal of `report`, then also say how many
findings the record holds, whether each has its decision, and that
`status --run <id> --json` gives them, in `review.ranking` and, once
they are recorded, their decisions in `review.decisions`. When the run
wrote a report before the step it stopped in, as `review --pr <n> --fix`
does before it fixes, they give the path of that report instead. See
`docs/changes/2027-01-02-decisions-of-a-stopped-run.md`.
While it runs, stderr has a line per phase and per worker: each phase
line ends with the time since the run was created and the spend so far
against the run budget, as the budget check counts it (or `no cost
reported`), and each fixer's start line says `batch <k> of <n>` of its
round.
A resumed run keeps the scope, policy, executable and Codex Windows
sandbox it pinned, and refuses a `--codex-windows-sandbox` naming
another; only
`--concurrency` and `--budget-usd` apply to each invocation, and
`--check` and `--no-check` until the checks are planned. Until then
they are not recorded, so every invocation must give them again: a
resume that leaves one out drops it. The log names the kinds it can
tell were dropped, those a flag settled when the survey answered, and
the survey is asked again for them. `deep-review
status` prints the fold of the active run, as text or `--json`, with
the `Scope:` line of the scope it captured, and with `--json` the paths
it reviews and at most the first 2000 paths it left out, as the run
recorded them, with `excludedCount` counting them all; `status --run
<id>` prints another run, and `status --all` lists the 20 newest runs
of the checkpoint, newest first, each with the first eight characters
of its id, its state, its scope and the copy of its current report,
and counts the others; `status --all --every` lists every run. Both
count the runs this engine cannot read, which a newer one lists.
`deep-review abandon --reason <text>` closes an active or blocked run
of this worktree, and with `--run <id>` a run of any worktree of the
repository. While a `review` runs it, `abandon` first asks that engine
to end, waits up to 30 seconds for it, and then closes the run; the
review ends its workers and exits with code 143. A `commit`, an
`answer` or a `publish` is not ended in the middle: `abandon` waits for
it too, and past the limit refuses with `lock-held`. Edits that the
fixes made stay in the working tree, which `abandon` says.
Each command that takes `--run` takes the whole id or its first eight
or more characters.
The engine ships as one esbuild bundle, `engine/main.mjs`, in both
artifacts, with a sidecar holding its version and hash and a copy of
`roles/`; every event the installed engine writes carries
`<version>+<hash prefix>` as its engine.
See `docs/changes/2026-09-27-read-only-review.requirements.md` and its
design.

One finding can hold candidates with different verdicts, because
deep-review merges the candidates that have one cause. The block of such
a finding gives the verdict of each candidate, and why a candidate is
not confirmed. A finding is confirmed in part when one of its candidates
is `CONFIRMED` and another one leaves a fact that nobody confirmed. Its
status then says `CONFIRMED in part`, and the table of the fixes, the
patches to read first, the trailer of its commit and the posted review
mark it too. A candidate whose problem is there, with a choice that
remains, gives no mark. A review with no pull request does not record
which of the two a `PLAUSIBLE` verdict leaves: there, deep-review reads
a choice for the angles `DESIGN`, `DUPLICATION` and `ALTITUDE`, and a
fact for each other angle. See
`docs/changes/2027-01-02-mixed-verdicts-of-a-merged-finding.md`.

## The risk of a change

Every run, of any scope and with or without `--fix`, has one worker in the role of the assessor grade the risk of the change: how much is at stake when it ships, whether or not it holds a defect. The assessor starts first in the phase of the finders and works beside them, read-only with a shell, from the code as submitted. The grade does not steer the review: no finder, verifier or decider reads it, so a change of high risk can have no finding, and one of low risk can have several. `publish` reads it to decide whether the review approves, only for a run whose policy permits an approval (see [When the review approves](#when-the-review-approves)).

The grade is one of three, and the assessor chooses it whole, from how far the effect goes, what the changed code does, what it takes to undo, whether old data and outside code still work, and whether tests exercise the changed behavior. No sum and no table makes it.

- `low`: the effect of the change is limited, and undoing it is easy.
- `medium`: the change can alter how the software behaves for those who use it, or what code outside the change relies on.
- `high`: the change can cause an outage, a loss of data, or an effect that is hard to undo.

An assessment has two grades. The first is the grade that what the assessor confirmed from the repository supports. The second is the worst case: the grade if what it could not confirm turned out badly. The two differ only when the assessor lists at least one such fact, with where it looked and what the fact would change, for example whether code outside the repository reads a field that the change removes. The assessment also gives a sentence that says why, one to six reasons, each with the files that show it, and a judgment of two conditions, a change to a public interface and an effect on many files beyond the change. The engine checks the order of the two grades and that each file a reason names exists in the change or at the head commit. It checks neither the files of the two conditions nor the judgment.

The grade is a model's reading of the code, which no verifier examined. deep-review requests no change, sets no label and posts no check run because of it, and an approval that uses it is posted only when the repository's policy says so. The people and the rules of the repository decide the merge.

The grades show in four places: in the brief at the top of the report, after the account of the change; as one line, such as `Risk: medium; worst case: high; facts not confirmed: 1`, with a person's grade at its end when one is recorded, in what `review`, `answer` and `report` print; in the JSON form, as `risk`, with the conditions as `conditions`; and in the review on a pull request, after the core of the change. An assessor that fails twice leaves the run with no grade and no judged condition, the brief says that the risk was not assessed, and the run goes on. A run that an earlier engine configured has no assessor, also when this engine resumes it, and its brief says so.

A person records their own grade with `deep-review answer --risk low|medium|high`, with an optional `--note <text>`, on a run that has written its report. `--run <id>` names the run, and without it the command takes the newest complete run of the worktree that assesses the risk. The grade stands beside deep-review's and replaces nothing, and a later one takes the place of an earlier one. It owes no edit, so no worker runs and no pass opens. The command writes the copy of the report again and prints the grade it recorded, the top of the brief and the path. It refuses a run configured before deep-review assessed risk. A review posted afterward shows the person's grade, unless a fix pass had already continued the run when the grade was recorded, since that review shows the run as it stood before the pass. A review already posted is not posted again.

See `docs/changes/2026-12-03-risk-of-a-change.requirements.md` and its design.

## The decision step

Every run configured since the decision step, `--fix` or not, runs a `decision` phase after merge and rank: one `decider` worker, read-only with a shell, is given every ranked finding with each candidate merged into it and that candidate's own verdict and evidence, and decides each finding whole. It grades nothing again. A finding is decided `fix`, with the approach a fixer applies and the options rejected; `leave`, for one of four reasons and no other (acting on it would edit only code outside the change, which neither caused nor worsened it; another finding's fix removes it; the repository states the behavior on purpose and the rule's reason reaches the case, or the change's stated intent or the repository's stated contract settles a choice in favor of the code as it is; or, the reason `settled`, acting needs a choice between two shapes only a maintainer would see, which the `shape` step settles in favor of the code as it is); or `ask`, one question the repository cannot answer, with its options, what each costs, the rule a convention source would state for it, the option recommended and the default applied, which is the option easiest to take back. An ask never stops the run. A choice is settled by the change's stated intent (`intent`), then the repository's stated contract (`contract`), then for a regression the behavior before the change (`before`), then keeping what was there (`kept`), then for two shapes only a maintainer would see the one the surrounding code uses, else the one that adds less (`shape`); the order is a presumption the decider may rebut, with the rule's own reason found first and a fact, not a preference, against it, and a departure is named on the decision. Two steps stand outside the order: `scope`, a fix that keeps to the part inside the change, and `none`, when no choice remains. Each decision records the choices it settles, each with the candidates whose verifiers named it, the step that settles it and the source that step rests on. One table of rules says, for each kind of decision, whether it must, may or must not settle a choice and by which steps: an ask and a leave of code outside the change settle none, and a leave as `settled` settles each choice by `shape`. The engine refuses a decider answer that breaks a rule, naming every fault, and the ledger refuses an event that breaks one when it folds. A run with no finding launches no decider; a decider that fails twice blocks the run with `worker-failed`, since no fixer may act on a finding nobody decided. The brief at the top of the report asks the questions and names the fixes that depart from a rule; its Decisions section lists how each question stands, the findings to fix with their approach and any rule departed from, and the findings left with their reason. A run configured before the decision step records the phase as skipped and reads as it did. The decider also records the origin of each finding, which the next section describes. See `docs/changes/2026-10-08-decision-step.requirements.md` and `docs/changes/2026-11-06-choice-settled-on-the-record.requirements.md`, each with its design.

### The origin of a finding

For each finding, the decider also records an origin: did the change make the defect, or was the defect there before the change? The decider answers one question: without the change, does the same failure occur? The origin has one of 3 values. The examples use a change that edits one branch of a function, `applyDiscount`.

| Answer | Value | Example |
|---|---|---|
| Yes, on the path of use that the finding names, with the same result | `existing` | Before the change, the function divided by zero for a quantity of 0. The change did not edit that line. |
| Yes, but only on a different path, or with a smaller result. The change adds a path to the failure or makes its result worse. | `worsened` | The function never refused a negative amount, and one caller already passed a negative amount. The change adds a second call that passes a negative amount. |
| No. No path of the code without the change reaches the failure. | `introduced` | The branch that the change adds applies the discount 2 times. |

A failure that only a path of the change reaches is `introduced`, also when the defect is in old code. For a finding that names no failure, such as a break of a convention or a cost, the question asks if what the finding names is there, to the same degree, without the change. When two values fit, the decider gives the one that asks more of the change, in the order `introduced`, `worsened`, `existing`, and names the other in the basis.

Each origin has a basis: one sentence that says what the decider compared and cites the code. For `existing`, the basis cites the place in the base where the same defect is: `file:line` for a file the change does not change, and `<base>:file:line` for a file that the change changes. The engine refuses an answer whose basis is blank, and an answer that leaves a finding as outside the change with an origin other than `existing`. It does not check the citation itself.

The block of each finding in the report shows the origin before the decision, such as ``Origin: `existing`, recorded by deep-review.`` and the basis. When the value is `existing` and the change added the line of the finding, the block adds `Check this origin: the change added the line of this finding.` The JSON form gives the origin of each finding as `origin`, with the value, who recorded it, the origin of the decider, the origin of a person, the earlier judgment of a carried origin and the note of the added line. A person records their own origin with `deep-review answer --finding <number> --origin introduced|worsened|existing` (see [Answers](#answers)).

The demand of a finding reads the origin through the 3 settings of the next section. With their default, `act`, the decision, the fix pass, the places of the findings in a review on a pull request, the approval and the status of each finding do not change with the origin, with one exception: a person's origin `introduced` or `worsened` on a finding that the decider left as outside the change contradicts that decision, whatever the settings. The finding then asks for a decision, prevents an approval and gets no fixer (see [What a review asks](#what-a-review-asks) and [Answers](#answers)). A run whose decisions were recorded before the origin has none, and its report and JSON form show none. See `docs/changes/2026-12-06-origin-of-a-finding.requirements.md` and its design.

### What a review asks

For each finding, a review asks one of 3 things of the change: an edit of the code, an answer of a person, or nothing. This is the demand of the finding. One function computes it from the record of the run: the decision, the last answer of a person, the origin that applies, the severity and the 3 settings below. The place of a finding in the review on a pull request, the findings that the writer explains, the approval, the fix plan and the status of each finding all read it. A finding with no decision, and a finding whose decision an origin of a person contradicts, asks for a decision: it prevents an approval, and no fixer gets it.

Three repository-first settings state what a review does with an `existing` finding of each severity, a defect that was in the code before the change:

| Setting | Values | Default |
|---|---|---|
| `findings.existing.critical` | `act`, `follow-up` | `act` |
| `findings.existing.major` | `act`, `follow-up`, `leave` | `act` |
| `findings.existing.minor` | `act`, `follow-up`, `leave` | `act` |

`act` asks for the finding as the decider decided it, as before the settings existed. `follow-up` asks nothing of this change for the finding and puts it in the list for a later change. `leave` asks nothing of this change for the finding and shows it with the findings left as is. With `act` for each severity, the default, a review asks the same things of a change as before, except for a finding whose decision a person's origin contradicts, which asks for a decision whatever the settings. A repository selects other values in its file:

```toml
[findings.existing]
critical = "act"
major = "follow-up"
minor = "leave"
```

With these values, a review asks the change to correct a critical defect that was in the code before, lists a major one for a later change, and leaves a minor one. A defect that the change made or made worse gets no setting, and the review asks for it as before.

A setting leaves a finding only when the origin that applies is `existing`, the decision asks for an edit or an answer, and no person answered the finding. The origin that applies is the origin of a person when one is recorded, else the origin of the decider, and an answer of a person applies before a setting. A setting does not leave a finding whose fix removes a different finding that the review still asks for, and it does not leave the finding that such a fix removes: it leaves both, or neither. The decision stays on the record with its grounds, its approach or its question, and the block of the finding says above it what the setting did, such as ``Not asked of this change: `findings.existing.major` is `follow-up` (the repository's file), and the origin is `existing`. Listed for a later change.`` A question on a finding that a setting leaves is not asked, and it does not prevent an approval. The task of no worker contains the settings, except the task of the writer, which gives the setting and the origin of each finding that a setting leaves as data.

The list for a later change contains each finding that a setting leaves with `follow-up`, and each finding that the decider left as outside the change when the response for its severity is `follow-up`. Each entry gives the number, the severity, the place, the summary, and the origin with its basis. The report gives the list in the section `For a later change`, after the top of the report and before the findings. The review on a pull request gives it in a fold of its own, under Other parts of this review, which a review too long for GitHub shortens as it shortens the findings left as is. The report and `status` give each of the 3 settings that is not `act`, with its layer and the count of the findings that it leaves, such as `Response: findings.existing.major is follow-up, set by the repository's file; it leaves 1 finding, listed for a later change.` `report --json` prints version 9 of the JSON form: each finding has `demand`, with the kind, the reason, the setting with its value and its layer, the findings that kept the setting from applying, and `later`, the mark of the list; `origin` gives a carried origin; and `unmatchedJudgments` lists each earlier judgment that no finding matched.

A response other than `act` can change a comment into an approval, since a finding that a setting leaves asks nothing of the change. For a run with a policy, the approval decision records each finding that a setting leaves, for each severity that the policy names. The approval block gives their count, the settings with their layers, and the count of those whose origin a person recorded in the run or in an earlier run.

One measurement shows what the settings leave. The decider ran again on 36 recorded reviews of one team's pull requests of one week, with 624 findings. A model had judged 135 of them, each critical or major, for whether the change made the defect; no person checked those judgments. With `follow-up` for critical and `leave` for major and minor, the settings left 1 major and 7 minor findings, and none that the judgment gave as made by the change. The minor findings have no judgment, so the measurement says nothing about a wrong `existing` among them. The settings also left little of what they are for: of the 30 critical and major findings that the review asked for and that the judgment gave as not made by the change, they left 1. The decider gives `existing` only when it can cite the place of the base that has the same defect, and it gave it to 4 of the 39 findings judged as not made by the change. A second judgment by a model, with the decider's question, gave `existing` to 31 findings that the decider gave a different value. Of these, 22 come from changes that move behavior into the repository from outside it, such as a stored procedure: the base of such a change is not in the repository to cite. For such a finding, a person can record the origin with `deep-review answer --finding <number> --origin existing`, and the setting then leaves it. The counts are in [the verification of the design](docs/changes/2026-12-06-what-a-review-asks.design.md#the-counts-of-the-judged-week). The data is not in the repository, because that team's repositories are private.

A run records the 3 settings with its other settings before its first worker, and it uses the values that it recorded, also when `--fix` continues it into its fix pass. A run that an engine before the settings configured reads as `act` for each severity. An engine before the settings refuses a repository whose file states one of them, as it refuses each name that it does not know.

`deep-review answer --finding <number> --origin <value>` can change what the review asks. `existing` lets a setting leave a finding that the review asked for. `introduced` or `worsened` takes a finding back from a setting; for a finding that the decider left as outside the change, it contradicts the decision, which then no longer applies, and the block of the finding names the action, a new review of the pull request. An origin that a person records after the fix plan changes no plan: a finding that the plan left by a setting and that now asks for an edit is `not-fixed`. An origin that a person records after the writer wrote the review on a pull request moves no finding there; fixed words below the finding say what the origin changed.

#### The carry to a later run

A later run of the same pull request, with the same host, owner, repository and number, reads the origins that people recorded in the earlier runs of the checkpoint before its decider starts. It records them as one event, `origins.carried`, with no entry when there is none, so a resumed run does not read the checkpoint again, and it logs a line such as `phase decision: 1 earlier judgment of this pull request, from 1 run`. It keeps the newest 50. The task of the decider gives them as data, and for each finding the decider can name the earlier judgment that names the same defect, with a reason. The engine refuses a match that names no entry, 2 matches of one judgment `existing`, and a decision that leaves a finding as outside the change when its carried origin is `introduced` or `worsened`. The origin of the person of a matched entry then applies, as a carried origin, and the origin of the decider stays on the record. The field Origin gives it, as in ``Origin: `existing`, recorded by a person on <time> for finding 1 of run <id>. Note: <note>. deep-review matched that finding to this one: <reason>. deep-review recorded `introduced`: <basis>``, and the report lists in the section `Earlier judgments not matched` each judgment that no finding matched. A run with no pull request carries nothing. The carry needs the earlier run in the checkpoint of the clone: a workflow that removes its clone after each job carries nothing, and in such a workflow no person records an origin either. See `docs/changes/2026-12-06-what-a-review-asks.requirements.md` and its design.

## The review value of a finding

In a run of a pull request, one more worker, the valuer, records facts about each finding that the review asks about: a finding to fix, or a question. From these facts and the severity, code reads the review value of the finding: `high` when what the review asks is worth the time of its reader, and `low` when it is not. No part of a review uses the value. The demand, the fix pass, the approval, the status of each finding and the review on the pull request are the same with it and without it. The value is a record, and the scripts below measure what a later change could do with it.

The valuer starts in the phase `explanation`, after the decisions, beside the writer. With `--fix`, it thus runs before the fix pass. It gets the findings with their verdicts, evidence and decisions, the title and the description of the pull request, and the commit messages, and it reads the repository. It edits nothing, and on Claude Code it has no shell. It records 3 facts, each with a basis, one sentence that says what it read and what it found:

| Fact | Question | Values |
|---|---|---|
| Added information | Does a text of the change already state the result that the finding names? | `not-stated`: no text does. `already-stated`: the title or the description of the pull request, a commit message, or a document, a test or a comment of the change does. |
| Actionability | What does the edit or the answer that the review asks for do to the defect? | `removes`: it removes the defect, and the change still does what it is for. `limits`: it only limits the defect, because a different repository, a service, the data or a later change must change too. |
| Action cost | Where is the evidence that a reader must open to see the trigger and the wrong result? | `cited-lines`: in the lines that the finding cites. `other-code`: in other code of the repository, or of a related one. `outside-fact`: in a fact that the repository does not hold. |

The action cost has a second part, `response`: `edit` for a finding to fix, and `answer` for a question. Code reads it from the decision, and an answer that a person records later does not change it. The value comes from the first of these rules that applies:

1. A `critical` finding is `high`.
2. A finding whose result the change already states is `low`.
3. Each other finding has the value of this table:

| Severity, actionability | `cited-lines` | `other-code` | `outside-fact` |
|---|---|---|---|
| `major`, `removes` | `high` | `high` | `high` |
| `major`, `limits` | `high` | `high` | `low` |
| `minor`, `removes` | `high` | `high` | `low` |
| `minor`, `limits` | `high` | `low` | `low` |

For example, a finding of `major` says that the cancel of a free reservation gives no refund, and the description of the pull request says `A free reservation gets no refund when the user cancels it.` The review then tells the author nothing new, so the finding is `low`. The value does not say that the finding is wrong or that the result is acceptable: its severity and its verdict stay.

The facts are a model's reading, which no verifier examined, and the report says so. For `already-stated`, the valuer gives the words of the statement and their source, and code searches the source for them. In a file, the change must have added the words, unless the file is a Markdown document that a text of the change names. Code permits `outside-fact` only for a finding with a `PLAUSIBLE` verdict whose verifier left a fact open. An answer that fails a check runs once more. After the second failure, each valid entry is recorded, and a finding whose entry is refused has no review value, with the reason. A valuer that gives no answer, or that the run budget does not permit, leaves the run with no review value: the report says so, with the reason, in its part What the review covered, and the run goes on.

The report shows the value in the block of the finding, as in ``Review value: `low`. A model gave these facts, and no verifier examined them.`` and one sentence for each fact, and explains it once. The review on the pull request does not show it. The JSON form gives it as `reviewValue`, null for a finding that the valuer did not get, and gives in `valuer` whether the run has the facts of a valuer, with the reason of a failure. A person records their own value with `deep-review answer --finding <number> --review-value high|low` (see [Answers](#answers)). A run that an earlier engine configured has no valuer, also when this engine resumes it, and neither has a run with no pull request.

Two scripts read recorded runs for a measurement (see [Developing](#developing)): `npm run value-of` counts what a review asks as it is and with each `low` finding as a minor one, and `npm run replay-valuer` runs the valuer again. The shipped role policy runs the valuer on the strong tier with a budget of 8 USD, and each run of a pull request that asks about a finding pays for it. See `docs/changes/2026-12-24-review-value-of-a-finding.requirements.md` and its design.

## The fix pass

`deep-review review --fix` runs seven more phases between the decision
and the report: baseline checks, fixes, documentation, checks, checks on
the base, repair and repair checks. A run without `--fix` records them as
skipped and is the
read-only review exactly. Whether a run fixes is pinned when it is
configured, and which checks it runs when its survey completes; a
resumed run keeps both and says when the command asks otherwise.

A finished read-only run is continued rather than reviewed again. With
no run active, `review --fix` given the scope flags of a change that a
read-only run of this worktree reviewed to its report continues the
newest such run, when it was configured with the decision step and the
change is unchanged since: the same mode, base and paths, every file
holding what the run froze, compared as git would store it, and `HEAD`
at its head. The run
pins the fix pass, asks its surveyor only for the checks the flags leave
unsettled, the convention sources its review recorded standing, runs the
seven phases on the findings and decisions it holds, and writes a second
report whose header names the first. No finder, verifier or decider
runs again, and the run budget is the run's over both passes. A run
whose decisions send no finding to a fixer is refused, and so is one
that went on without its survey unless the flags settle every check.
When no finished run qualifies, the log names the newest finished
read-only run of the worktree and why, and a new run is created;
`--fresh` creates one without looking. An active read-only run still
ignores `--fix`, and, when it was configured with the decision step,
says how to continue it once its report is written; one of a pull
request is continued by that same command once its report is written
when its `--pr` names that pull request (see Posting the review). A run whose spend
already reaches the run budget is refused before anything is pinned,
naming `--budget-usd`, and stays continuable. See
`docs/changes/2026-10-10-fix-pass-continuation.requirements.md`
and its design.

Every ranked finding is routed by its decision: a finding decided `fix`,
and one decided `ask` whose default edits the code, goes to a fixer,
which is told the decision and each merged candidate's verdict and
evidence and applies it; a finding left, and an ask whose default keeps
the code as it is, goes to no fixer. A fix run configured before the
decision step, which routed by verdict and angle, is refused before it
plans its fixes and must be abandoned. The
fixer-routed findings are clustered one per file, a merged finding kept
whole, so no file is owned by two clusters. Each cluster's findings go
in batches of the policy's `fixes.batchSize`, four by default, to
`fixer` workers with edit access, one batch after another, and the
batches of the whole run launch best-ranked first. A fixer owns its
cluster's files while its batch runs. Before its first edit of a file
no cluster owns it runs `deep-review claim`, which claims the file for
its cluster until the cluster's last batch has settled, and a fixer
never touches a file another cluster owns or has claimed: a fix that
needs one is reported blocked. The command creates one marker file
exclusively in a directory the engine prepares per run and round beside
the workers' scratch, so two fixers claiming one file at once get one
claim and one refusal, and it starts no process. A fixer returns a
schema the engine validates: per finding a status (`applied`,
`already-applied`, `deferred`, `blocked`), a note, and for a finding
it edited, the files and their commit message, which for a blocked or
deferred finding says the change is partial, and per finding how it
validated the fix, each entry citing the shell runs it rests on in the
form of a verifier's cited run. The engine looks for each in the
fixer's record as it looks for a verifier's and records whether it
found it, but never refuses an answer for a run it did not find, so the
edits stand and the report names that run. A fixer's task gives each
candidate's cited runs and frozen probe, and asks it to run the probe
on the code before its fix and after it, when it can, and cite both.
The documentation worker, the repair worker and an answer pass cite
their runs in the same way.
Before each snapshot it runs the quick checks it was given, since each
finding becomes a commit the repository must accept alone. After
each finding it runs `deep-review snapshot`, which copies what it
changed into its scratch directory, so the engine records one revision
of the tree per finding. The command finds what changed against a
manifest of the worktree the engine wrote at launch and starts no
process, so it works in a sandbox, such as Codex's unelevated one on
Windows, where a Node process cannot start a child whose output it
captures. Once every batch of this first round has
settled, a finding a fixer reported blocked only on files another
cluster owned or claimed gets one second round, owning those files too.
Every claim reaches the ledger when the next unit settles, so the fold
judges an answer against a running sibling's claims too, and a resumed
run seeds the claims directory again from the ledger. A claims
directory removed while fixers run stops the run with `claims-lost`:
the units then running are recorded as failed attempts with their edits
kept, and the next run retries them.

A fixer brings in line a document its own edit made stale in the same
finding, claiming the file first, so a fix and its documentation are
one commit. When the claim is refused the finding is not blocked: the
fixer reports the stale fact as `drift`, a file and what is stale. Once
every unit of the fixes has settled, the second round too, the
documentation step runs one `documentation` worker, when the fixes
changed a file and the run budget stopped none of them. The engine first
records its plan: one item per document the `drift` lines name, its path
read as the engine reads any path a worker reports, and one more for the
worker's own search of the repository for documentation the edits of
the run made stale. The worker gets the lines, the patch of each
revision of the fixes, the decisions and the answers. It owns the files
the fixes revised and each named document, may edit any other file an
item needs, and answers each item once: brought in line, already
correct, or left with a reason, such as a choice nothing settled, a
convention source, a historical record or a path `scope.exclude` keeps
out. Each item it edited becomes one revision and one commit. A path the
engine refuses, such as one outside the repository, stays an item the
worker can only leave. The step never blocks the run: when its worker
fails twice or the budget is reached first it is not attempted, and the
run goes on to the checks, which run after it and so check its edits;
the repair owns its files as it owns those of the fixes. The repair and
the fixer of an answer pass are alone in the tree, so they update a
document their own edits make stale with no claim, and the task of an
answer pass lists the documents the run left out of date. A run
configured by an engine before the step never gets it, also when a newer
engine continues it.

Each document the run knows its edits made stale and did not bring in
line is an item of What needs you in the brief, counted in the line
above the items: one the step left or found out of date at its end,
every `drift` line of the fixes when the step did not run, and one the repair or an answer pass reported after it. A part of
the brief lists each with its file, what is stale and why it was left,
and the count of one ends when a later answer pass edits its file and
reports it stale no more. See
`docs/changes/2026-10-23-documentation-step.requirements.md` and its
design.

The engine never writes the reviewed tree during a run. It records the
bytes every worker or check left in the files it changed as a revision,
and compares the worktree with the scope overlaid by the revisions: an
edit an answer accounted for is not drift, and one nobody accounted for
still blocks, the blocker naming where the expected bytes are. A fixer
that fails, or is lost with its engine, has what it left recorded when
it fails, a revision per finding its snapshots tell apart, so its
retry's revisions are its own. Files are compared as git would store
them, so a formatter turning a CRLF checkout to LF changes nothing. A file
another cluster owns or has claimed that a fixer reports editing is
recorded as a violation, a file nobody held that a fixer edited without
claiming it as a late claim, a file no answer names as a stray, and none
of them stops the run. A tracked file outside the change that a fixer's
own tool rewrote and nobody claimed, such as `dist/` after a fixer ran
the build, is a stray too, in no fixer's commit. A check that rewrites tracked files, a build that
regenerates `dist/`, is recorded as the check's revision, judged against
a list of every tracked file taken just before it, so the rebuilt
tracked files are the series' last commit rather than a change left in
the worktree. A file the check creates, such as a new file a build
writes under `dist/`, is not tracked, so it stays a stray, named in
the notes of the run and in no commit.

The checks are the repository's own `build`, `typecheck`, `lint` and
`test` commands, as the survey chose them or a `--check <kind>=<command>`
names one; `--no-check <kind>` drops one. They run one at a time through
the platform shell, `build` first and the other three only when it
passed, with the build-server and non-interactive pins, stdin at end of
input and a timeout from `roles/policy.json`; a check passes by its
exit code, and its output is frozen. A check that fails after the fixes
goes to one repair worker: one the baseline passed to make it pass
again, and one that failed before any fix too with both outputs, to fix
only the failures the baseline's does not show. Every fixer is told
which checks failed before any fix and where their output is. Which
failures are new is the worker's reading; the engine parses no output.
A check that failed before any fix and fails after the fixes too first
runs once more on the commit the change starts from, `build` before it,
in a temporary git worktree that git keeps locked with the run's id and
the engine removes. Nothing is installed there and the hooks of the
repository are off. The check's environment there loses git's
repository variables, a `VIRTUAL_ENV` inside the reviewed tree, and the
entries inside the reviewed tree of `PATH`, `PYTHONPATH`, `NODE_PATH`,
`PERL5LIB`, `PERLLIB`, `RUBYLIB`, `GEM_PATH` and `CLASSPATH`; every
other variable, such as `PWD`, `HOME` or `CLAUDE_PROJECT_DIR`, is
inherited as it is, and may still name the reviewed tree. The repair
worker also gets that output and says whether the change as submitted
has a failure the base does not have; the brief
gives that as the repair's reading. See
`docs/changes/2026-10-28-facts-before-a-merge.requirements.md` and its
design. In the fixes and repair
phases the run budget stops new launches instead of blocking the run:
what was not launched is reported not attempted, and the run still
reaches its report.

On Windows a Codex run chooses how its workers are confined with
`--codex-windows-sandbox`, else the policy's
`runtimes.codex.windowsSandbox`, shipped as `none`, the one value under
which a gate on zod reached its report untouched with editors that ran
the build and the tests. The value is pinned on the run and named in
the facts of the run at the end of the report; on another platform the flag is ignored with a
warning. Each value needs and gives up something:

- `unelevated` needs no setup, but a Node process there cannot start a
  child whose output it captures, so a fixer or the repair worker cannot
  run most build and test commands. A fix run under it warns at every
  start, and its fixers and repair worker are told what cannot run and
  to validate a fix by what does, recording it as `limited` otherwise;
  the engine's own checks still run after them.
- `elevated` runs every worker's commands as Codex's separate sandbox
  user. It needs Codex's one-time elevated setup, which an administrator
  approves, and package stores and tools under the operator's profile
  that the sandbox user can read; the engine sets PowerShell's execution
  policy for the worker's processes to `RemoteSigned`, so the `npm` and
  `pnpm` shims start, unless `PSExecutionPolicyPreference` is set
  already or a group policy overrides it, and its surveyor looks tools
  up with PowerShell's `Get-Command`, since `where.exe` finds nothing as
  that user, and then as `.\<tool>` for a script in the repository root
  such as `gradlew.bat`, which `Get-Command` does not look in by itself
  but `cmd.exe` runs. Two limits come from Codex and have no fix on this side:
  Codex logs the sandbox user on without a profile, so `os.userInfo()`
  throws and every tool that calls it, `tsx` among them, fails
  ([openai/codex#42753](https://github.com/openai/codex/issues/42753));
  and by design it gives that user no access to the operator's profile
  directory itself, so a tool that walks up through it from a repository
  inside the profile fails, as esbuild and vitest's default config
  loader do
  ([openai/codex#41237](https://github.com/openai/codex/issues/41237)).
  Which tools break depends on the repository, so under `elevated` an
  editor may not be able to run the build or the tests at all.
- `none`, the default, runs the workers that edit in no sandbox and
  leaves those that only read under `unelevated`, since Codex has no
  tool list to hold a reader. An editor then has an unconfined shell and
  the network, as a Claude Code editor does, for the whole of its
  session, so `none` suits a change the operator trusts, or a machine
  that is itself the boundary, such as a container or a virtual machine;
  for any other change, pass `--codex-windows-sandbox unelevated` or
  `elevated`.

The engine sets up neither the machine nor its package stores. See
`docs/changes/2026-10-04-codex-sandbox.requirements.md`.

The report gains Documentation updates, Checks and Patches, and beside it the
engine writes a patch series, one patch per revision, rendered from the
frozen bytes, as git would store them, so it holds none of the user's
own uncommitted change;
`git am --keep-cr` applies it in order to a tree at the scope. Nothing
is committed by the run. Afterwards, on request, `deep-review commit`
builds one commit per revision from the same bytes with git's plumbing,
the captured change first in `--worktree` mode with
`--change-message`, moves the branch once and resets the index, writing
no file and running no hook. When git has no author or committer
identity, the command refuses before it builds anything; set `user.name`
and `user.email` and run it again. See
`docs/changes/2026-10-01-fix-pass.requirements.md` and its design.

## Answers

A person answers a question the decision step asked, or accepts or
rejects a fix's departure from a rule, with `deep-review answer
--finding <number>` and one of `--option <n>`, `--accept` or
`--reject`, after the run has written its report; an id of the engine
names its finding too. The brief at the top of the report gives each
question and each departure with the command that answers it, and
About this run at its end says once how a person
at a terminal types it: no `deep-review` executable is installed, so
they name `node "<entry>" answer ...` with the path of the engine that
wrote the report. The answer is recorded on the run's ledger first, with an optional
`--note`. On a run that only reviewed, `review --fix` then continues
the run and gives the answered finding to a fixer, which is told the
answer. On a run that fixed, the command opens an answer pass: one
fixer, told every answer that still owes an edit and what the run did
with each finding, makes the tree hold what the person decided, the
checks run again, and a second report is written; `deep-review commit`
commits the pass's edits on top of the commits it already made for the
run. An answer that confirms the applied default, the option an earlier
answer applied, or a departure as the fix made it owes nothing and runs
no fixer; any other option owes an edit, even one that keeps the code
as it is. The pass is refused, the answer staying recorded, when
`HEAD` or a file the run expects moved, or when the spend has reached
the run budget; `--record-only` records without a pass, and when the
answer owes an edit the next answer given without it applies that
answer with every other recorded answer that owes one; of an answer
that owes nothing, it says so, as an answer without it does.

`deep-review answer --risk <grade>` is about no finding: it records the person's own grade of the risk of the change, and runs no pass. See The risk of a change.

`deep-review answer --finding <number> --origin introduced|worsened|existing` records the person's own origin of one finding, with an optional `--note <text>`. `--run <id>` names the run, and without it the command takes the newest complete run of the worktree whose decisions record an origin. The origin of the person applies, and the origin of the decider stays on the record; a later origin of the same finding applies over an earlier one. It owes no edit, so no worker runs, no file changes and no pass opens. The command prints `origin recorded: run <id>, finding <number>, <value>`, then the block of the finding and the path of the copy of the report, which it writes again. It refuses a run that is not complete, a run that ranked no finding and a run whose decisions have no origin, each with its reason. An origin can change what the review asks of the finding, and a later run of the same pull request gets it. See The origin of a finding and What a review asks.

`deep-review answer --finding <number> --review-value high|low` records the person's own review value of one finding, with an optional `--note <text>`. `--run <id>` names the run, and without it the command takes the newest complete run of the worktree. The value of the person applies, and the facts of the valuer stay on the record; a later value of the same finding applies over an earlier one. It changes nothing else of the review: no worker runs, no file changes and no pass opens. The command prints `review value recorded: run <id>, finding <number>, <value>`, then the block of the finding and the path of the copy of the report, which it writes again. It refuses a run that is not complete, a run with no answer of the valuer and a finding that the valuer did not get, each with its reason. A person can record a value for a finding whose entry the engine refused, and `low` for a `critical` finding. See [The review value of a finding](#the-review-value-of-a-finding).

An answer is applied to its run and recorded there. Nothing yet carries
an answer to a question to the next review, which may ask the same
question again; only an origin of a person is carried. See
`docs/changes/2026-10-11-answers.requirements.md` and its design.

## Reviewing a pull request

`deep-review review --pr <number>` reviews a pull request on GitHub: the change from the merge base that GitHub gives for its base branch to its head, which must be the `HEAD` of a clean tree. A number names a pull request of the repository that `gh` takes as the clone's. A URL, such as `--pr https://github.com/<owner>/<repo>/pull/42`, names the host and the repository as well, and is the way to name the pull request when `gh` cannot tell the repository of the clone. A URL whose host names a port is refused, since `gh` names a host without a port. `--pr` is a scope as `--branch` is: it goes with `--path`, `scope.exclude` and `--fix`, and is refused with another scope flag or with `--base`. `config show --pr` prints the scope that the review would capture, and refuses what the review would refuse.

The engine reads GitHub and posts to it through the GitHub CLI, `gh`, with `gh api`, as the account and on the host that `gh` uses: the one that `gh auth login` stored, or the one that `GH_TOKEN` gives (`GH_ENTERPRISE_TOKEN` on a GitHub Enterprise Server). It never asks for, keeps or sends a token, and no token reaches its ledger or its logs. `github.executable`, `gh` as found on `PATH` by default, and `github.args` are operator-only settings, so a file of the repository never chooses a program that runs on the operator's machine. A read-only run of a pull request records both with its settings, but every command that calls `gh` resolves them again, `publish` included, which takes no `--set` and runs `gh` as the operator's and the clone's file name it when it starts. A missing `gh` is refused with what to do, install it or name it with `github.executable`, and so is a `gh` with no account for the host: run `gh auth login`, or set `GH_TOKEN`.

Before a run exists, the engine reads the pull request and holds the worktree to it. It refuses, in this order, each refusal naming its action and leaving no run behind: a URL of a repository that GitHub now gives under another name, as after a rename or a move, naming the URL to give `--pr`; a pull request that is closed or merged; a `HEAD` that is not its head, to be checked out, for example with `gh pr checkout <n>`; a tree with uncommitted changes or untracked files; a merge base that the clone does not hold, to be fetched, such as with `git fetch --unshallow` in a shallow clone; and a change from that merge base whose paths are not the ones GitHub lists for the pull request, naming up to ten paths of each side. A pull request of more than 3000 files is refused before its files are listed, since GitHub lists no more. A path that `scope.exclude` leaves out is no difference: the run records it, and the posted review names the pattern that left it out. deep-review runs no `git fetch` of its own.

The capture records the pull request beside the change: its host, owner, repository, number and URL, its base branch and its title, with its body frozen in the evidence store as it stood. Two workers get the title and the body, as texts that the author of the change wrote and that prove nothing: the namer of the [related repositories](#related-repositories) and the valuer (see [The review value of a finding](#the-review-value-of-a-finding)). No other worker gets them. The run reads GitHub to capture its change, and a later `review --pr` resumes the active run of the worktree, as a review of any scope does, with no call to GitHub. The `Scope:` line of `config show` and of `status` names the pull request, as in `Scope: pull-request #42 of acme/widgets, 1 commit and 3 files, from the merge base with main (3f2a9c1e) to the working tree, which has no uncommitted change`, and About this run gives its URL.

A read-only run of a pull request ends its review with one more phase, `explanation`, after the decision and before the report. One worker of the role `writer` writes every sentence of the review on the pull request that says something of the run or of the change, for a reader who knows neither the code nor deep-review, and the engine shows each fact beside its text as data. Being understood comes first: the writer explains each name where the reader meets it and gives an example where a plain statement is abstract, even where that makes a text longer, and the size the prompt gives each text is a guide, not a limit. It writes these parts:

- The core of the change: a title, what the change does, written from the patch and the code for a reader who knows the craft and neither the repository nor the change, with each name of the code explained where it first appears, why it does it in the change's own words, with the commits and the files that state the reason, and a diagram where it helps. It names no finding and says nothing of what the review found.
- The risk of the change, for a run that assessed it: a text of what is at stake and why the change has its grade, from the assessor's record and the code, and one sentence for each fact the assessor could not confirm. The writer is given the two grades and chooses none.
- For each condition under which a person should look that deep-review's assessor judged to hold, or its triage in a run configured before the assessor, a change to a public interface or an effect on many files beyond the change: a sentence or two from the code of what the public interface is and who reads it, or which files the effect reaches, or, when the code does not show it, what the writer found instead.
- A summary of what the review found and what deep-review decided, and in which areas.
- Areas, for the major findings that ask a person to act: each with a title, a sentence or two on what it is, a diagram where it helps, and its findings.
- For each finding that deep-review would fix or asks about: a title that says what goes wrong for whom, the problem as who meets what, the cases in which it breaks, each citing the lines that show it, one line of how the verifier checked it, for a minor finding whether it reaches what a user sees or the code, and one sentence of what deep-review would do or what it asks. For a fix, the fix in full, with each choice its decision settles, and, for a fix against a written rule, the rule, the fact against it and what the fix does instead. For a question, the question, each option the decision records by its number with what it means, what it costs and the rule the repository would hold to from then on, and why deep-review recommends its option. For a `PLAUSIBLE` verdict whose verifier said why, why it is not confirmed. For a finding that is confirmed in part, which part is not confirmed, and why.
- For each finding left as is: a title and why deep-review leaves it. For a finding that a setting leaves, the writer is given the setting and the origin as data, and writes why this review does not ask the change to correct it.
- What the review did not examine: what its gaps mean for a reader, what the review could have missed and where to look.
- For each candidate that the verifiers refuted: one sentence of its claim and one of why it was refuted.

A finding and an area take a Mermaid diagram where the flow takes long to say. A run reviewed before this form is posted in the new form: the engine reads its writer's answer into the parts of the new one, its summary from its conclusion and the sentence of each fix from its actions, and gives each part its answer lacks as a part the checks dropped, with the facts and the other workers' words in its place, and the triage's account as its core. The writer reads the code at the head, the brief, whose top is the triage's account of the change, which it reads as an unverified start and never copies, the commit messages of the change, which the triage reads too, the counts of the run, the gaps of the review as facts, and the findings with their decisions and evidence, and never the title or the body of the pull request: the core is a reading of the code and the commits, apart from what the description says. It is told nothing that can change after it writes, such as an answer, the fix pass or where a finding is shown, and states each decision as deep-review decided it, never as what will happen. On Claude Code it has no shell. On Codex, which gives every worker a shell, it has the read-only shell of a verifier. The shipped role policy runs it on the strong tier with a budget of 8 USD, and each run of a pull request pays for it, with or without `--fix`, whether or not its review is posted.

The writer decides nothing. The numbers, verdicts, severities, statuses, decisions, evidence, links, commands and places stay as the ledger records them, and the engine shows them beside the writer's text as data: a value such as `minor` beside the finding number, a mark on an option, a labeled value such as `Verdict: CONFIRMED`, a line of such facts, or a table whose header row is labels. The engine writes no sentence of the run itself: its table of words holds only headings, labels, the names of values, and a few fixed notices that are the same in every review, such as what a verdict means and how a question is answered. It checks what it can count in the writer's answer: that each finding the answer names is one the writer was asked to explain, and each finding left as is has one title and reason; that a fix comes with its fix and no question and a question with its question and one option for each the decision records, numbered from 1; that a departure from a written rule is restated exactly when the decision departs from one; that the text on what is not confirmed is given exactly for a `PLAUSIBLE` verdict whose verifier recorded why, where it says why, and for a finding that is confirmed in part, where it says which part is not confirmed, and why; that each line that a major finding cites exists at the head, or at the merge base for code that the change removed; that each source of the core's reason is a commit of the change, named by at least 7 characters of its id that begin no other of its commits, or a file that the change adds, edits or removes; that the core names no finding or candidate of the run; that the risk has one text for each fact the assessor could not confirm, in a run that assessed it, while a run that did not assess its risk has no such part, and the engine keeps none whatever the answer gives; that the writer gives a sentence for each condition that was judged to hold and for no other, so it neither adds a condition nor removes one; that no text is empty and none but why a verdict is not confirmed writes a verdict; that no text but a diagram writes an escaped line break, the two characters `\n` outside a code span, which GitHub would show as they are; and that each diagram it posts is a flowchart, a sequence diagram or a state diagram written so that GitHub draws it. It does not judge how a text is written, and holds no text to a length. The checks find a source that is not part of the change, not one that does not say what the core says it does: the core is a model's reading of the change, and the review says so under it. Each part is checked on its own: an answer that fails runs once more, and the parts that passed are kept, the summary only with the areas it names. A second failure, or the run budget, leaves each part that still fails to the facts and the other workers' recorded words, each under a label that names the worker, and the run writes its report all the same. A finding that the writer cannot explain from its evidence and the code is marked unexplained, and the review gives it in the other workers' words with a notice that tells the reader to look at it. A core that fails twice gives way to the triage's account, so the review opens with the core of the change whatever the writer does. The checks find a cited line that does not exist, not a wrong reading of one that does, and a restated option that carries the decider's number, not one that changes its meaning: each is a model's account that no verifier examined. So the fold About this review says, when the review posts any text of the writer, that a model wrote the sentences from the verifiers' evidence and deep-review's decisions, that only that evidence was verified, and that the tables and the labeled values are deep-review's own record, which stands where a sentence differs from it; the decider's own words for each decision are folded beside the writer's, and for a fix or a question, as the words an answer and the fix pass apply. The writer's text appears only on the pull request and in `publish --dry-run`. The report of the run does not change.

The role policy of every review names the assessor, the writer and the valuer, whatever its scope, so a directory of roles that `--roles` names must declare `assessor`, `writer` and `valuer` in its `manifest.json` and give each a tier, an effort, a budget and a timeout in its `policy.json`. Until it does, the engine refuses every run with that directory, since the policy must name exactly the roles that the review runs.

`review.language`, `en` by default, is the language of the review on the pull request, as a language tag such as `en`, `ko` or `pt-BR`. The writer writes every sentence of the review in it. The labels, the names of values and the fixed notices that the engine shows come from a table of that language. The engine has tables for `en` and `ko`, and for another language its labels and fixed notices stay in English. The words of the other workers, which the review shows under a label where the writer's text is missing, stay as the workers wrote them, in English, and verdicts, severities, identifiers, paths and commands are never translated. The setting is repository-first: the repository's file sets it over the operator's, since the people who read a pull request share its repository, and the clone's file and the command set it over both. When a repository reviews in another language than the one the operator's file names, and its own file sets none, set it in the clone's file, `review.language = "ko"` in the `deep-review.toml` that `config init --clone` writes, or for one run on the command, `--set review.language=ko`. A read-only run of a pull request records the language with its other settings before its first worker, so a resume and `publish` use it whatever the files say later.

## Posting the review

`deep-review publish` posts the review of a finished run of a pull request as one review of that pull request, on the head that the run reviewed, and prints the URL of the review as the last line of stdout. The run is a read-only run, or one that `--fix` continued into its fix pass, whose review `publish` posts as the run stood when its read-only report was written. It chooses the newest run of the worktree whose review is finished: one with a current report, as `report` chooses, or one continued into its fix pass, whatever that pass has done since. `--run <id>` names another. The review is a comment, unless the policy of the repository, `review.approval`, and the review permit an approval (see [When the review approves](#when-the-review-approves)). It never requests changes, and the merge stays with the people and the rules of the repository. GitHub shows it as the account that `gh` uses, which is often the person who ran the review, and its body says that deep-review wrote it. `review --pr` posts nothing: posting is a separate command, which a person or a workflow chooses to run. A run is posted once, so a second `publish` posts nothing, prints the URL of the review and exits 0.

`publish` refuses, with exit 2 and the action, and posts nothing: a run whose review has no current report; a run of another scope than `--pr`; a fix run that reviewed and fixed in one pass, as an engine before this one ran `review --pr --fix`, which holds no review written for a reader of the pull request; a run that `--path` narrowed to part of the pull request; and a run abandoned in its fix pass, which takes no more events on its ledger. It then reads the pull request again through `gh`, and refuses a missing `gh` or one with no account for the host, a pull request that is no longer open, a head that is not the run's head, a base branch or a commit that GitHub no longer has, and a merge base that is not the run's base, since a run is posted only on the change that it reviewed. A read that times out, gets a server error, or gets an answer it cannot read exits 1 and posts nothing, so `publish` can run again. When the pull request has moved since the review, a new run of `review --pr` reviews its new head in full.

`review --pr <number> --fix` reviews the pull request first and fixes second, in one command. It configures the run as a read-only run of the pull request, with its writer, and once the run has written its read-only report it continues the same run into the fix pass, as `--fix` continues a finished read-only run, reading nothing from GitHub. A run whose decisions send no finding to a fixer ends with its read-only report, exit 0, and the log says why. A continuation refused there, such as for a run budget that the review spent, exits 2 with the action and the path of the read-only report, and leaves the run complete: once an action that keeps the run is taken, rather than one that starts a new run, `review --pr <number> --fix` continues it while the pull request is still at the head the run reviewed, and reviews a head that moved in a new run. A command with `--fix` and a `--pr` that names the pull request, which resumes a read-only run of that pull request, continues it the same way once its report is written; one of another scope, or with `--pr` naming another pull request, ignores its `--fix`. A read-only run records no `--check` or `--no-check` at configuration, so such a command gives again every one that the command that started the run gave, and the log of the resume says so. With no run active, `review --pr <number> --fix` continues a finished read-only run of the pull request, as `--fix` continues a read-only run of the same change. Only a `--pr` that names the pull request continues its run: `--fix` with another scope flag, or with `--pr` naming another pull request, creates a new run, and the log says why it did not continue the run of the pull request.

Once that command has ended, `publish` posts the review of the run, whether its fix pass finished, blocked or was stopped, or its continuation was refused; while the command runs, it holds the run's lock, which refuses `publish`. A person who wants the review on the pull request before any fixer edits a file runs `review --pr <number>`, posts its review, and then continues the run with `review --pr <number> --fix`. The review of a run that `--fix` continued is the run as it stood when its read-only report was written, folded from the events of its ledger before the continuation, so it holds the same findings, verdicts, decisions and explanation as the read-only report. It says that deep-review then went on to fix the findings it decided to fix, in its own run on the machine of the person who ran the review, that those edits are not part of the review, that the report on that machine says what each fix did once the fix pass has ended, and that the edits reach the branch only when that person pushes them. It names no command that fixes, and holds no suggestion, no commit and no count of the fixes: the edits of a fix pass never reach the pull request through `publish`. An answer recorded after the continuation is on the ledger and in the report, but not in the posted review, which shows that question open with the option that stands. Post before the fixes are pushed to the branch of the pull request: a push moves its head, and `publish` refuses a head that is not the run's.

The setting `publish.form` gives the form of the review: `report`, the default, or `requests`. The rest of this section describes the form `report`. What it says about the commands, the cleaning, the post and the record is also true for the form `requests`. The parts of that form, and what it loses when it is too long, are in [The form of the review](#the-form-of-the-review).

The body of the review holds, in this order:

1. A heading and the status table, one row of 5 cells that says what the review asks: the findings that wait on a person, with how many need each thing, an answer, accept or reject, a choice to settle or a new review; the findings to fix, by severity; the questions to the author, with how many are answered; the findings left as is, with how many the list for a later change holds; and the risk of the change, with the worst case when it differs and a person's grade, or that the risk was not assessed. When an answer or an origin that a person recorded after the writer wrote changed what the review asks of a finding, a line under the table gives what it asks now: how many findings to fix now, how many questions are open and how many findings need a new review, with links to the findings that a recorded origin changed. A run that went on into its fix pass has a notice that its edits are not part of the review. For a run whose policy is not `never`, the approval block of an approving review, or the line of no approval of a comment, follows, and a body that left out pieces to fit then gives the notice of what it left out.
2. The core of the change, under the heading "What this change does": the writer's title, the first paragraph of what the change does, why, and a notice that it is deep-review's reading of the change, written from its code and commit messages, which no verifier examined; then one fold, whose title counts what it holds, with the commits and files that state the reason as links at the reviewed commit, or the fact that the change states none, the other paragraphs and the diagram. When the writer gave no core that passed its checks, or the run is older than the core, it is the account of deep-review's triage, under its label, written before the review, which the notice says, with its sources in the fold, and in English until the triage is told the language of the review; a run with no account has the notice that deep-review has none. The text of the core leaves only with the floor of a review that does not fit, and its diagram with the other diagrams.
3. What needs a person, in one list: each question, with the writer's sentence of what it asks, the option recommended, the one that stands until someone answers and whether it edits the code, or the answer and when it was given; and each fix against a written rule, with the writer's text of the departure and whether a person accepted or rejected it, or it stands, not reviewed. Each item says where the text of its finding is, such as the comment on its line. While a question or a departure is still open, the notice of how to answer follows: the person who ran the review answers with the command below in the clone that ran it, since deep-review does not read a reply on the pull request yet, and the command gives the flags of the kinds that are still open. Then one line names each other finding that waits on a person, such as one whose verifier left a choice to the author that deep-review did not settle, with what it needs, its line and where its text is. With nothing listed, the facts say so: no question, no fix against a written rule, and how many reasons to look there are, linked to where a person should look, or none, or none judged for the run.
4. Summary and findings: the writer's summary, left out when the checks dropped it, which the review names; the notice of what happens next, by what the review asks now, with the command, `review --pr <n> --fix`, or, for a run continued into its fix pass, that what its fix pass changed reaches the branch only when the person who ran the review pushes it, or that nothing on the branch needs to change; and when a recorded origin contradicts a decision, a notice that the fix pass does not fix that finding and that the pull request needs a new review. Then the critical and major findings that ask a person to act, by area: each area with the writer's title, a sentence or two and a diagram where it helps, and one short line for each of its findings, with its number, linked when its text is in this body, its severity, its decision, its verdict when it is `PLAUSIBLE` or `CONFIRMED in part`, what it needs from a person, its current status when an answer or a recorded origin changed it, its title, its line, and where its text is: the comment on its line, a block of this body, a fold of a list, or the command that prints it. A run whose writer gave no areas has one area, under a label of the engine's. A critical or major finding that asked for nothing when the writer wrote, and that asks for a fix, a question or a new review after a person recorded an answer or its origin, stays where it was placed and is linked after the areas; when no major finding asked a person to act when the writer wrote, a notice says so before those links. Last, the minor findings that ask a person to act, in one fold whose title counts those to fix and those to ask: the same short lines, grouped by what they reach, what a user sees, the code alone, or not given.
5. Findings outside the diff. GitHub takes a line comment only on a line of the diff. A finding appears here in full if it called for its own fix or an answer when the review placed it and GitHub had no line for it. Its heading gives its number, severity, decision, any verdict marks and the writer's title when available. The next line says what it needs from a person. A link to the code and a note about its location follow where applicable. The rest reads like a line comment.
6. Where a person should look, under a notice that nothing waits on its items and no command answers them: the grade of the risk, and the worst case when it differs, a person's grade when one is recorded, the writer's text of what is at stake, then one list: a sentence for each fact not confirmed; the reasons to look, a change to a public interface and an effect on many files beyond the change, each when deep-review's assessor judged it to hold, or its triage in a run configured before the assessor, with the writer's sentence on it, or the recorded words of the one who judged it when the writer gave none or could not explain it from the code, and the files that show it; the fixes whose verdict is only `PLAUSIBLE`; and the fixes of a finding that is confirmed in part. The assessor's reasons follow, folded, each with its files as links. Where the writer's part is missing, the assessor's own words stand under its label. A run whose assessment failed says that the risk was not assessed, with a person's grade when one is recorded, and a run configured before deep-review assessed risk has one line that says so.
7. What the review did not examine: the writer's text of what its gaps mean; that no check ran in the review, or, for a run continued into its fix pass, the notice that the fix pass runs the repository's checks; each gap as facts under the label of its kind, such as a review pass that did not run, the risk that was not assessed, the findings no verifier examined, or the patterns of `scope.exclude` that left paths out, with their count and the layer of the settings that set them; and the candidates that verification refuted, in a fold whose title counts them, each with its line, the writer's claim and why it was refuted, or the finder's summary.
8. Other parts of this review, a heading over 3 folds. The findings for a later change and the findings left as is each have a fold. Its title counts the findings, and a notice inside says that none has a line comment. Each finding starts with the same two lines as a comment, giving the decision and what the finding needs now. The second line also gives the reason for leaving it and names any finding whose fix removes it. The location, the reason in the writer's or decider's words and any notices about settings or later corrections follow. If a correction brings a question or a departure back, the same block gives the options or the rule, source, fact and proposed fix, with the commands for an open item or the answer already given. Those details stay even when the separate record does not fit. The steps that settled choices, the verdict and the recorded decision follow, with each choice the verifier left to the author and how it was settled or that it remains open. If a correction brings back a fix of a finding that is confirmed in part, the block also says after the verdict what is not confirmed, and why. The last fold, About this review, has a title that names what it holds. It gives a notice of what the assessor, the finders, the verifiers, the decider and the writer do; the counts of the run as a table (the candidates, how many remained after merging duplicates, how many the verifiers refuted and kept, how many joined another finding, and how many findings remain) and the count of the findings by severity; a fixed diagram of the steps and of what follows the review, which for a run continued into its fix pass shows that pass started on the machine that ran the review; what each verdict, each severity and each grade of the risk means, and, when a finding waits on a person, what each need means and what a person does for it. Then how far to trust the review: tables of the verdicts, with how many are critical or major, how many of the critical or major `CONFIRMED` ones were reproduced by running, and how many are unverified, and of how the findings were checked; the candidates and how many the verifiers refuted; the notice that a model chose the grade of the risk and no verifier examined it, when the review shows one, and, for an approving review, that the approval uses a model's grade and decisions, which no person checked; the notice that a model wrote the sentences and the data is deep-review's own record, which stands where a sentence differs, when the review posts any text of the writer, or that the run has no explanation; the parts of the writer's answer the review lacks; and the findings answered after the writer wrote. The three values a severity is read from, which each finding's reason names, are defined in the run report before its first finding, since the review on the pull request shows no reason.
9. The last lines: the facts of the engine, the runtime and its models, the run, the commits it reviewed, how many files changed between them, and what followed the review, no file changed or the run went on into its fix pass; the related repositories, when the workers read any; then the marker of the publication, an HTML comment that GitHub does not show.

A finding gets a line comment when it called for its own fix or an answer at the time of the decision and its line is on the new side of the diff. The first line gives the finding number, severity, decision, the marks `PLAUSIBLE`, `CONFIRMED in part` and `unverified` when they apply, and the writer's title. The second line says what the finding needs from a person now and why. It gives the time of an answer, the result of a departure review even if another choice remains open, and any change in status. A note follows if the pull request did not change the line. Without a writer's title, the ranking's summary comes here. Then come the problem and any diagram. A fix gives the writer's sentence about the action, the steps that settled its choices and any departure from a written rule. A question gives one card per option with its meaning, cost and rule. Marks show which option deep-review recommends, which stands until an answer or which a person chose, and whether each edits the code. The reason for the recommendation follows. Where the writer gave no explanation, the review marks that gap and uses the other workers' recorded words. A fold holds the fix in full when available and the recorded decision, including the grounds, options or rejected alternatives, and choices. Next come the verdict and how the verifier checked it. The reason for a `PLAUSIBLE` verdict is folded under a title that names the kind of uncertainty when known. For a verdict `CONFIRMED in part`, a fold says what is not confirmed, and why, with a link to the line of each candidate. A notice stays in view if no verifier examined the finding or an older run gave no reason. Critical and major findings can also have a folded account of the check and links to the cases the writer cites. Minor findings have no diagram, cases or folded check. A comment omits a link back to its own line and ends with the finding and run IDs and a hidden marker. The body links to the line of a comment or to the anchor of a finding in the body. Links to code use the reviewed head or, for removed lines, the merge base, so a later push does not move them.

An open question gives the command to answer it. An open departure gives the commands to accept and reject it. Both say that deep-review does not yet read replies and point to "What needs a person" in the review body for instructions. The person who ran the review uses `deep-review answer` in the clone that holds the run. It prints the answer with the recorded option text. If the run continued into its fix pass, the command runs after that pass ends and applies the answer itself. An answer recorded after the writer and before the post shows in the facts of its finding, adds a notice with its time below the setting notice when it lifts a setting that left the finding as decided, and the body names each finding answered after the writer wrote. A posted review is never posted again or edited, so an answer recorded after the post does not reach the pull request.

The rest stays on the machine: the report, with its About this run, which names local paths, and the evidence store, which a reader of the pull request cannot open. The evidence of each verdict and the runs it cites stay there too: the review gives one line of how the verifier checked each finding, and a reader who wants more asks the person who ran the review for the report. deep-review posts no check run and no request of changes, and an approval only as [When the review approves](#when-the-review-approves) says.

GitHub makes each comment on a line a conversation that a person resolves, and a repository can require each conversation to be resolved before a merge, with the rule "Require conversation resolution before merging". In such a repository each comment of the review holds the merge until the author of the pull request or someone who can write to the repository resolves its conversation, in their own name, once they have read it. A finding left as is gets no comment, so it holds nothing. A request of changes would hold the merge in the name of the account that posted it, until that account or an administrator dismissed it, which is why deep-review never requests changes.

Before it posts, the engine cleans each text that it did not write: the words of the workers and of the writer, the version and the models of the runtime on the last line, and the patterns of `scope.exclude`:

- A token of a known form, from GitHub, Anthropic, OpenAI, AWS, Slack or a private key block, becomes `[redacted <kind>]`, and so does the value, 8 characters or longer, of each variable of the command's environment whose name holds `TOKEN`, `SECRET`, `PASSWORD`, `PASSWD`, `API_KEY`, `PRIVATE_KEY` or `CREDENTIAL`, where it stands whole, not inside a longer word or path. The publication records how many it replaced, never a value.
- A path under the worktree becomes the path from the root of the repository. A scratch directory becomes `<scratch>`, the checkpoint `<checkpoint>`, the git common directory `<git>` and the directory of the engine `<engine>`. Any other path that starts at the root of the machine, at a drive letter, at a UNC share or at `~` becomes `<local path>`.
- Outside code, a mention such as `@name`, a reference such as `#12`, `GH-12` or `owner/repo#12`, and the URL of an issue, a pull request or a discussion are written as code, so they notify no one and leave no trace in another issue. The writer's text holds no link or image of its own: each link of the review is one that the engine builds.

A diagram of the writer is checked again once cleaned, and one that its cleaning broke is left out, with a line that says so in its place.

The workers name findings by their internal ids, such as `RIPPLE-2`, which a reader of the pull request cannot look up. Once the cleaning has replaced the secrets, and before it cleans the rest, the engine puts the finding's name in place of each id of the run in the text of a worker, in the review's language: "finding 3" or "지적 사항 3", by the number the headings and tables show, and "a refuted candidate" for a candidate that the verifiers refuted. It does so outside code and in a code span that holds only the id, says a finding once when the text already says "finding", and in Korean makes the particle after the id agree with the number. In a diagram it names the ids in the texts the diagram shows, and leaves out, with a line that says so, a diagram that still uses an id as the identifier of a node, a participant or a state. An id joined to a word by a hyphen, as in "a RIPPLE-2-style fix", or to another id by a slash, as in "RIPPLE-2/SCAN-1", is named too; an id in a URL or a file path, and a word shaped like an id that the run does not hold, such as `UTF-8`, stay. The small line at the end of each comment keeps the id, for tracing the finding in the run.

The cleaning finds only these forms. A secret of another form, or one that only the environment of a worker held, is posted, and so are words that name the machine without a path, such as a user name or a host name in a sentence. The cleaning does not judge what a text says: the change under review can hold text aimed at a model, and a sentence that such text puts in the words of a worker or of the writer is posted as written. A finding whose evidence does not bear out its verdict is posted as the run recorded it. Read the dry run before you post, and do not post on a repository that cannot take these risks in public.

`publish --dry-run` reads the pull request, makes every check, and prints where each finding goes and why, what was left out of the body and of each comment to fit, in the order it left, with the number of each finding it took a piece from, how many secrets the cleaning replaced, then the body and each comment with its path and line. It posts nothing and records nothing. A publication that a stop left open is not settled either: the dry run looks for its review, and says what the next `publish` would record. When a review carries its marker, the dry run prints its URL as the last line and ends, since the next `publish` records it as posted and posts nothing. When none does, the dry run goes on as if the publication were dropped, and prints the review that the next `publish` would post. For a run whose policy is not `never`, the dry run prints the approval decision after its first line: an approval or a comment, the policy and its layer, the posting account when it read one, and each condition it evaluated, with whether it is true and the data it used. It reads the posting account as `publish` does.

The engine records the publication on the ledger before it posts: the pull request, the head, the text frozen in the evidence store, where each finding goes and why, and, for a run that records a policy, the event of the review and the approval decision. After the post it records the review and the comment of each finding, which it matches to its finding by a marker on the comment's last line, and, for such a run, the state that GitHub gave the review and the account that posted it. A stop between the record and the post is settled by the next `publish`: it looks among the reviews of the pull request for the marker on the last line of the body, records the review that carries it as posted, and records the publication as not posted when none does, before it posts again. A review that GitHub made but does not list yet is the one case in which a stop can still post twice. A refusal of GitHub is recorded with its status and message, and `publish` exits 2 with the action: GitHub's message for a 422; the wait for a 403 or a 429 that names one, or the time of the reset when no request of the hour is left; `gh auth` for a 401 or a 404; and for another 403, that the account or the token cannot write to the pull request. A timeout, a server error, or an answer it cannot read leaves the publication open and exits 1, and the next `publish` looks for the review before it posts; so does a review whose comments cannot be read after the post. A settle whose read of GitHub fails records nothing and exits 1 too, and the next `publish` settles again. Once the run is posted, `status` and About this run name the review on a line of its own, `Review: <url>`, which ends with `, an approval` when GitHub recorded the state `APPROVED`, and `status --json` gives it as `postedReview`, with the state as `postedReviewState`.

A body or a comment stays under 60,000 characters, a margin under what GitHub takes, and every review is posted, whatever its length. A body that is longer leaves out its pieces one at a time, in an order that follows what each is worth to a reader of the pull request, and stops at the first piece after which it fits: first the explanation that is the same in each review, the notice of what each worker does, the fixed diagram and the meanings of the verdicts, the severities, the grades and the needs, after which the fold About this review keeps the counts and the tables of trust; then the fold of the assessor's reasons, whole, with the command that prints the brief in its place; then the decision of each finding as deep-review recorded it, those of the findings left as is first, then those of the findings in full, the writer's text of each staying; then the refuted candidates; then each finding left as is; then the diagrams of the areas, of the core of the change and of each finding in full; then the list of the minor findings, the index a reader scans, which leaves their counts and a notice; then the text of each finding in full, which leaves its line, in its area for a major finding and in a list of its own for a minor one; then the line of each such minor finding. Within each of these the finding last in rank goes first, and a finding that waits on a person, for an answer to its question, a review of its departure from a written rule, or a choice its verifier left to the author that deep-review did not settle, keeps everything but its diagram until every other finding has lost all it can: then its recorded decision goes, and last each such finding left as is. A critical or major finding that asked for nothing when the writer wrote and that asks for a fix, a question or a new review after a person recorded an answer or its origin is kept as long, since the major findings link it, and the summary links it too when a recorded origin changed it. An open question or departure keeps its item in "What needs a person" until the floor. If its original list loses its block, that item gives the command to print the finding instead of a link. A question once answered and a departure once reviewed wait on no one, so they lose their recorded decision, their text and, for a minor one, their line, like any other finding. When nothing less fits, the body is the floor, in the same order as the full body: the heading and the status table, with the line of what the review asks now when it applies; the approval block with its fold, without the name of the base branch, or the line of no approval; the notice of the floor with the command that prints a finding, and the notice of what happens next; under What needs a person, the notice of how to answer with the command when a question or a departure is open, and how many other findings wait on a person; under Where a person should look, the reasons to look as labels after the notice that nothing waits on them, or, with none listed, that no condition holds or that none was judged for the run, how many fixes are only `PLAUSIBLE`, and how many are of a finding that is confirmed in part; under What the review did not examine, the line that no check ran in the review, or that the fix pass runs the repository's checks, and the kinds of gap as labels, or that the run has none; the heading of the other parts and the fold About this review with the count of the findings by severity, the meanings that the first step took from the full body, the tables of the verdicts and the notices about models; the last line without the version of the runtime and the models, the related repositories, and the marker of the publication; and no text of a worker. A comment that is too long first loses its recorded decision. If it still does not fit, it keeps the first line without the title, the second line, any note about its line, and the verdict with how it was checked. A notice gives the command that prints the finding. The comment still shows each choice its verifiers left to the author that deep-review did not settle, labeled as the verifier's, unless those choices alone are over the limit. A review that left anything out says so in a notice at its top, below the status table and the approval block, with the pieces left out whole, the count of each other kind of piece and the command that prints a finding, then a fold that says where to read each kind; and it says so in the place of each piece: a recorded decision, and a finding that is not listed, are printed by `deep-review report --run <id> --finding <n>` on the machine of the person who ran the review, and a text of the writer that was left out stays in the writer's answer on that machine, which no command prints, nor the explanation that is the same in each review. A reader of the pull request who is not that person can read neither. A review that fits is posted as it is.

### The form of the review

A repository-first setting says what the review that `publish` posts gives to its reader:

| Setting | Values | Default |
|---|---|---|
| `publish.form` | `report`, `requests` | `report` |

`report` gives the report of the run, as [Posting the review](#posting-the-review) describes it. `requests` gives the requests of the run: what the author of the change and an engineer must do, and where an engineer must look. The setting is an experiment, which compares the 2 forms on real pull requests. A later change then keeps one form, or keeps the 2 forms and gives the reason. See [The review that gives requests](docs/changes/2026-12-22-review-that-gives-requests.requirements.md) and its design, and [Plainer words of the form `requests`](docs/changes/2026-12-23-plainer-words-of-the-requests-form.md).

```toml
[publish]
form = "requests"
```

The form `requests` does not show the record of the run. It gives no status table, no decision, no verdict, no refuted candidate, and no text of a finding that deep-review left, but for the lines of part 5 below. The report of the run shows the record, and that report is on the machine of the person who ran the review. The body has these parts, in this order. A part with no content is absent, with its heading:

| Number | Part | Who writes it |
|---|---|---|
| 1 | The heading with the conclusion, such as `## deep-review: 1 major fix, 2 minor fixes, 1 open question`, and the count lines: how many findings the run has, how many the review asks about, and how many it asks nothing about | Code, from the record |
| 2 | The lines of an approval, or the line of no approval, for a policy other than `never` | Code, from the record |
| 3 | "What this review understands of the change.": the change in 1 or 2 sentences | The writer, below a label of code |
| 4 | "To do": one line for each kind of request, with its findings in a list below it: the questions, the fixes against a written rule, the choices, the findings that need a new review, and the critical and major fixes. One line for the minor fixes follows | Code, with the short titles of the writer |
| 5 | "Where an engineer must look": the grade of the risk, 3 places at most, and one line for each critical or major finding whose result the change states that it accepts | Code for the grade, the writer for the places |
| 6 | "What this review did not examine": one line for each kind of gap, and one for each fact of the risk that deep-review did not confirm | Code, with one sentence of the writer for each fact not confirmed |
| 7 | "Findings with no line comment", each in the form of a line comment | The same as a line comment |
| 8 | The list of the minor findings, in a fold | The same as a line comment |
| 9 | The run, the commits that the review read and the version of deep-review, the line of the related repositories, and the marker | Code |

A line comment gives the number and the short title of the finding, its severity, and how deep-review checked it: "reproduced", "confirmed in the code", "confirmed", "not confirmed" or "not examined". The problem follows, then the request, or the question with its options and the recommendation. A paragraph gives the fact that deep-review did not confirm, when the record has one. The last text is the condition that closes the thread, such as "**Close this thread when** the 2 tests are on the branch and pass." For an open question, the condition is that the answer is in the thread.

For a finding that is confirmed in part, the first line of its comment also says `one part not confirmed`, and the paragraph `Not confirmed.` gives that part. When more than one part is not confirmed, the line says `some parts not confirmed`, and the paragraph gives those parts. The line of a critical or major finding whose result the change accepts, in "Where an engineer must look", says the same words beside the severity, with no reason.

The form tells its reader to run no command, because only the person who ran the review has the run. deep-review does not read the answers on the pull request. The person who ran the review records each one with `deep-review answer`. The severity and the grade of the risk are in English in each language.

The form reads what the review asks of each finding at the post. A question with an answer that edits the code is thus a request for a fix. A finding that asks for nothing after an answer has no comment. A finding that deep-review left, and that a person brought back with an answer or an origin, is in "To do" and in "Findings with no line comment".

In a run with `requests`, the writer writes a short text for each part of the form, and also each text of the form `report`, so that `npm run form-of` can give the 2 forms of one run. The fixed words of the form and the short texts follow rules of the language:

- In English, a sentence has 25 words at most, and one that tells the reader to do something has 20 at most. A paragraph has one topic and 6 sentences at most. A sentence is in the active voice and in a simple tense. The text does not use "may", "might", "should", "shall", "would" and "could", and it has no semicolon, no contraction and no figurative word. One word names one thing in the full review.
- In Korean, a sentence has 20 word units (어절) at most, says one thing and ends with a predicate. The text keeps each particle and each ending, and it uses the plain word. The rules for English that do not depend on English apply too.
- In each language, the text does not use the internal names of deep-review, such as the names of its workers and of its verdicts. For a language other than English and Korean, the fixed words are in English, and the writer gets the rules that do not depend on English.

Code counts what a program can count: the length of each text and of each sentence, the 6 words, the semicolon, the contraction and some of the names. The record of the run keeps each failure. A failure removes no text and starts no second writer. No verifier examines the short texts. This is true for each text of the writer.

A body that is longer than the limit of GitHub loses the texts of the minor findings of the list first. It then loses the texts of the findings with no line comment that wait for no person, the places to look, and the texts of the findings that wait for a person. If it is still too long, its shortest form gives only fixed words, numbers and values of closed lists. A notice below the count lines says what the review left out.

`publish --dry-run` and the log of `publish` name the value of the setting and the layer that set it, such as `The form of the review: publish.form = requests, set by the repository's file.` A run records the value before its first worker, so a later edit of a file does not change the review of that run. A run that recorded no value has the form `report`. An engine before this setting refuses a repository's file that sets it.

### The minor findings in the review

Two repository-first settings say how the review that `publish` posts gives a minor finding: `publish.minor.fix` for a minor finding that deep-review decided to fix, and `publish.minor.ask` for a minor finding that it asks about, which stays a minor question after a person answered it. A third, `publish.minor.all`, gives one value to both.

| Setting | Values | Default |
|---|---|---|
| `publish.minor.fix` | `individual`, `listed`, `counted` | `individual` |
| `publish.minor.ask` | `individual`, `listed`, `counted` | `individual` |
| `publish.minor.all` | `individual`, `listed`, `counted` | none |

`individual` gives a minor finding a place of its own, as before the settings existed: a line comment when its line is on the diff, and "Findings outside the diff" otherwise. `listed` gives it no line comment: its text is in full in the list of the minor findings, the fold at the end of "Summary and findings", below a notice that names the setting and the layer that set it. `counted` leaves the finding out of the review: no line comment, no text and no line in the list. One line below the status table gives the count of such fixes, and one more the count of such questions, each with its setting and its layer. A name of such a finding in another text of the review has no link, because the review has no text of the finding.

`counted` leaves out a minor fix only when its verdict is `CONFIRMED` and not `CONFIRMED in part`, its fix departs from no written rule, and it needs nothing from a person. Each other minor fix, such as a fix on a `PLAUSIBLE` verdict, a fix of a finding that is confirmed in part, a fix that no verifier examined or a fix against a written rule, is in the list in full, as with `listed`, so that a person can look at it. `counted` for the questions leaves out each minor question, with an answer or with none. The settings apply to no other finding: a critical or major finding keeps its place, and a finding left as is stays in its fold. "As before" in this table is the place of `individual`:

| The finding | `individual` | `listed` | `counted` |
|---|---|---|---|
| A minor fix with the 3 conditions of `counted` | As before | The list of the minor findings, in full | Not in the review, and counted |
| Each other minor fix | As before | The list of the minor findings, in full | The list of the minor findings, in full |
| A minor question | As before | The list of the minor findings, in full | Not in the review, and counted |

The 3 settings have the same values and the same conditions with the form `requests` (see [The form of the review](#the-form-of-the-review)). In that form, `individual` puts a minor finding with no line on the diff in "Findings with no line comment", the list is a fold at the end of the body, and one of the count lines names the setting of the findings that `counted` leaves out.

The settings change only what the review on the pull request shows. With each value, the record keeps each finding, the fix pass fixes each minor fix, and the conditions of an approval read each finding, so a setting never changes whether a review approves. The status table counts each finding, also one that the review does not show, and "What needs a person" counts the questions that the review does not show in one fact, "Questions not in this review". A minor finding in the list that waits for a person keeps its item there, which links its text in the list. A body that is too long leaves out the texts of the list before the list, the last-ranked first; the text of a minor finding that waits for a person stays, in a fold of its own after the list leaves, until the shortest form.

`counted` is for an operator who runs the fix pass, `review --pr <n> --fix`, which fixes each finding that the review leaves out. With `counted` and no fix pass, no reader of the pull request can read the text of such a fix: only the report of the run holds it, and that report is on the machine that ran the review. With `listed` for the questions, a minor question has no line comment, so it has no conversation on GitHub, and the operator answers it with `deep-review answer`. `counted` for the questions is an experiment: only the operator, who reads the report of the run, then reads a minor question.

`publish.minor.all` gives its value to each of the 2 settings. For each of them, the engine reads the layers from the highest to the lowest, and the first layer that sets the setting or the general setting gives the value; when one layer sets both, the setting gives it, and when no layer sets either, the default of the setting applies. So one file can set the general setting and, with another value, one of the 2 settings, and the general setting of a higher layer replaces the value that a lower layer gives one of them. `publish.minor.all = "counted"` also leaves each minor question out of the review; a person who wants `counted` only for the fixes sets `publish.minor.fix`. In this table, `all`, `fix` and `ask` are the keys of the table `[publish.minor]` of a file of settings:

| What the layers set | `publish.minor.fix` | `publish.minor.ask` |
|---|---|---|
| The repository's file: `all = "listed"` | `listed`, from the repository's file | `listed`, from the repository's file |
| The repository's file: `all = "listed"` and `ask = "individual"` | `listed`, from the repository's file | `individual`, from the repository's file |
| The repository's file: `all = "listed"`. A flag: `--set publish.minor.ask=individual` | `listed`, from the repository's file | `individual`, from the flag |
| The operator's file: `ask = "individual"`. The repository's file: `all = "listed"` | `listed`, from the repository's file | `listed`, from the repository's file |
| The repository's file: `ask = "individual"`. The invocation file: `all = "counted"` | `counted`, from the invocation file | `counted`, from the invocation file |
| The repository's file: `fix = "listed"` | `listed`, from the repository's file | `individual`, the default |

When the general setting gave a value, `config show`, the dry run, the notices of the list and the lines below the status table name it, such as "set by `publish.minor.all` in the repository's file". For example, a repository whose minor fixes the fix pass applies, and whose minor questions stay in view:

```toml
[publish.minor]
fix = "counted"
ask = "listed"
```

`publish --dry-run` names, for each finding that a setting moved, the setting of its decision, the value and the layer, such as `in the list of the minor findings, because publish.minor.fix is listed (the repository's file)`. When one value is not `individual`, the log of `publish` gives the 2 values, their layers and how many findings each new place holds. A run records the 3 settings with their layers before its first worker, so a later edit of a file does not change the review of that run. An engine before these settings refuses a repository's file that sets one of them.

### When the review approves

`review.approval` is a repository-first setting that says when the review that `publish` posts is an approval. Its default, `never`, keeps every review a comment, with the same body, comments, calls of GitHub and output as before the setting existed. `clean` approves when no finding has the decision to fix or to ask, and the grade of the risk and its worst case are `low`. `minor-ok` approves when no critical or major finding has the decision to fix or to ask, and the grade and its worst case are `low` or `medium`. `minor-ok-any-worst-case` approves on the same findings as `minor-ok` when the grade of the risk is `low` or `medium`, whatever its worst case: the worst case prevents no approval. With each value, the review keeps the worst case and each fact that deep-review did not confirm, under Where a person should look. A finding that a setting of [What a review asks](#what-a-review-asks) leaves does not count, since the review asks nothing of the change for it: a minor finding to fix or to ask does not prevent it, and a critical or major finding left as is because the fix of another finding removes it counts as that fix. A finding left as is for any other reason, and a candidate that verification refuted, never prevent an approval. A run of a pull request records the value and its layer when it is configured, before its first worker, and `publish` reads it only from that record, so a file edited after the run started has no effect. A run that an earlier engine configured has no policy on its record, and its review is a comment as before.

Code decides at `publish`, from the record of the run, and no model takes part. With each policy, an approval needs the 3 minimum conditions: the run has a grade, the grade is not `high`, and the change does not edit the repository's file, `.deep-review/config.toml`, among the paths it reviewed and the paths `scope.exclude` left out, whatever the edit changes there. Each policy also sets a limit of the grade and a limit of the worst case: `low` and `low` for `clean`, `medium` and `medium` for `minor-ok`, and `medium` and no limit for `minor-ok-any-worst-case`. The ledger checks the minimum conditions and the limits of the policy again, with code of its own, before it records an approval. A question with no answer, or with an answer whose option edits the code, prevents an approval as a fix does; a question answered with an option that keeps the code does not. A grade that a person records with `deep-review answer --risk` replaces deep-review's grade and its worst case. `deep-review answer` does not record who ran it, so an approval that used such an answer or grade says so. The reasons to look, a change to a public interface, an effect on many files beyond the change, a fix whose verdict is only `PLAUSIBLE` and a fix of a finding that is confirmed in part, do not prevent an approval, and the approval block names each that applies. A run that `--fix` continued into its fix pass never approves: its fixers edited the code after the head that it reviewed, and a new run of the head with the fixes is the one to approve.

GitHub refuses an approval from the account that opened the pull request. So `publish` reads two accounts: the one that opened the pull request, from the pull request, and the posting account, the login that GitHub gives for the token of `gh` through the GraphQL query `viewer`. It reads the posting account only when every other condition is true, so a review that does not approve for another reason makes no more calls than before. When the two are the same account, ignoring the case of the letters, or when GitHub names no posting account, the review is a comment. A rate limit of that read exits 2 with the time to wait, and no answer, a timeout or a server error exits 1; neither posts or records anything, and the next `publish` reads the account again.

An approving review has the approval block right after the status table, and before the core of the change. It gives, as data and fixed notices of the review's language, 3 lines in view: that the review approves, the policy, the layer of the settings that set it and the posting account; what the policy approves; and that code of deep-review gave the approval from the record of the review, that no person read the diff to give it, or, when it used an answer or a grade of a person, that `deep-review answer` recorded data it used and deep-review does not know who ran that command, and that on GitHub it is the approval of the posting account. When `minor-ok-any-worst-case` approves a change whose worst case is above its grade, a fourth line follows the notice: the count of the facts that deep-review did not confirm, which links to Where a person should look, the worst case, and 2 fixed sentences that say these facts did not prevent the approval, because the policy sets no limit for the worst case. The floor gives the count with no link, since it lists no fact. One fold below them, whose title names what it holds, gives a table of the findings that prevent an approval, the grade, the worst case and the edit of the repository's file, each with what the policy requires and what the run has, the worst case of `minor-ok-any-worst-case` with "no limit", then the answers it used; what the policy did not use; a list of the reasons to look, the checks, the kinds of gap and, when the settings left paths out, those paths; and the path of the repository's file, `.deep-review/config.toml`, with the commit and branch at which the engine read it. The writer writes nothing about the approval. The fold About this review adds that the approval uses a model's grade and decisions, which no person checked. A comment of a run whose policy is not `never` has, in the same place, the line of no approval: that the review gives no approval, the policy, and each condition that the decision evaluated and found not true, as a fixed label, with what the run has and what the policy requires for the findings, the grade and the worst case. It gives no advice about the merge. The approval block, and the line of no approval, stay in the floor of a review that does not fit.

When GitHub refuses an approval with 422, `publish` records the publication as not posted, decides again from the record, which now holds the refusal, and posts the review as a comment whose line of no approval says that GitHub refused the approval. When GitHub refuses that comment with 422 too, the approval was not the cause: the command exits 2 with GitHub's message, and a later `publish` tries the approval again. Another refusal of an approval exits 2 with its action, as for a comment. Before the URL, `publish` prints one line that says what the review is, read from the record of the post, so a second `publish` prints the same:

```text
The review is an approval. Policy: review.approval = clean, set by the repository's file. Account: review-bot[bot].
https://github.com/acme/widgets/pull/42#pullrequestreview-1
```

A comment prints `The review is a comment. Reasons:` and the reasons in words, and a post that asked for an approval and got another state from GitHub says so. The log gives the decision with each condition and its data, as the dry run does. deep-review dismisses no review and does not read the earlier reviews of a pull request: an approval of an earlier run stays after a later run that does not approve, and the rules of the branch decide whether it still counts.

### The settings on GitHub before an approval counts

GitHub decides whether an approval of deep-review counts toward the rules of a branch, and deep-review reads none of those rules. Before a repository lets an approval of deep-review count, look at these, each stated in a document of GitHub:

- An approval counts toward the required approvals only when it comes from an account with write permission, and the author of a pull request cannot approve it ("Approving a pull request with required reviews", <https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/approving-a-pull-request-with-required-reviews>).
- An approval stays after new commits are pushed, unless the branch dismisses stale approvals, in which case an approving review is dismissed when the diff changes ("About protected branches", <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches>). deep-review recommends this rule, since it never dismisses its own approval.
- A branch can require that the most recent reviewable push be approved by someone other than the person who pushed it. Then GitHub does not dismiss the earlier approval, the pull request needs an approval of that push from another account than the one that pushed, and an account that approved before can approve again (the same document).
- With either of these two rules, GitHub dismisses an approval when the merge base introduces new changes after the review (the same document).
- Only the approval of a code owner satisfies a rule that requires the review of code owners, and a code owner is a user or a team with write permission ("About code owners", <https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners>).
- The token of a workflow, `GITHUB_TOKEN`, is an installation access token of a GitHub App ("GITHUB_TOKEN", <https://docs.github.com/en/actions/concepts/security/github_token>). It can approve a pull request only when the setting "Allow GitHub Actions to create and approve pull requests" permits it, which a new repository of a personal account does not by default, and anyone with write access can change the permissions a workflow gives it ("Managing GitHub Actions settings for a repository", <https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository>).

The documents of GitHub do not state whether an approval of the token of a workflow counts toward the required approvals, nor whether the account of a GitHub App can be a code owner.

The documents of GitHub also do not state whether the approval of a GitHub App counts. The acceptance runs of deep-review tried it on 2026-12-05 with an app that posts with an installation access token:

- With write access for "Pull requests" only, which a post of a review needs, GitHub showed the approval of the app and still required one approval.
- After the app also got write access for "Contents", GitHub counted the approval. It also counted the approvals that the app had posted before that change, with no new post. A smaller permission was not tried.
- A push can come after `publish` reads the head and before it posts. With the rule that dismisses stale approvals, GitHub then refuses the approval of the older commit with the status 422, and `publish` posts the review as a comment. Without that rule, GitHub accepts the approval of the older commit.

So a repository that requires one approval and counts the approval of deep-review needs no person for that rule, and a repository whose rules do not count it can show an approval of deep-review on a pull request that still cannot merge. Neither is a defect of deep-review.

### In a workflow

deep-review ships no workflow, but both commands run in one, such as a GitHub Actions job on `pull_request`, with what they need on any machine: Node 26, the engine, and a runtime that can run its workers. A job also needs the head of the pull request checked out with its history. By default `actions/checkout` checks out a merge commit of the pull request, which is not its head, and only that one commit, so the clone holds no merge base. Give it `ref: ${{ github.event.pull_request.head.sha }}` and `fetch-depth: 0`.

Both commands need a token that `gh` reads: `review --pr` to read the pull request, and `publish` to post its review. Set `GH_TOKEN: ${{ github.token }}` in the environment of each step, and give the job `permissions` with `contents: read` and `pull-requests: write`. A workflow that a pull request from a fork starts gets a token that cannot write, so GitHub refuses the post, and `publish` says that the token cannot write to the pull request.

A run of a pull request launches its workers without `GH_TOKEN`, `GITHUB_TOKEN`, `GH_ENTERPRISE_TOKEN` and `GITHUB_ENTERPRISE_TOKEN`, which only the engine's own calls of `gh` need. That keeps the token out of the workers' environment, not out of their reach: a worker runs as the same user as the engine, a verifier runs the code of the change, and that code can read the environment of the engine's process, or, on a person's machine, use the account that `gh auth login` stored. So review with a token that can write only code that the workflow would run with that token anyway, such as a pull request from a branch of the same repository. Never check out the head of a pull request from a fork in a workflow that `pull_request_target` starts: that event gives the job a token that can write, and the review would run the fork's code with it.

A token that can approve adds to this. On the `pull_request` event, the workflow file that runs is the one that the pull request contains, since that event runs in the context of the merge commit of the pull request ("Events that trigger workflows", <https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows>). So the pull request can change the command line, its `--set` among it, and what the job does with the token: with a token that can approve, it can approve itself, whatever its review finds. `pull_request_target` and `workflow_run` run a workflow file that the pull request cannot edit, but the same document says that `pull_request_target` runs in the context of the default branch and to avoid it when the job builds or runs the code of the pull request, which a review does. A job of `workflow_run` cannot post the review of a job of `pull_request` either: `publish` reads its run from the checkpoint of its own clone, and a record copied from the other job would come from the job that the pull request controls. A repository that cannot keep a token that can approve away from the pull request keeps `review.approval` at `never` in that workflow. An approval is no more reliable than the rule above: review with a token that can write, or approve, only code that the workflow would run with that token anyway.

The settings of the minor findings meet the same edit: the engine reads them from the repository's file at the base of the change, but a pull request can change the command line of a workflow on `pull_request`, with a `--set publish.minor.fix=counted` among it. A repository that must not let a change choose these settings does not let such a workflow take its command line from the change.

The record of the run is the checkpoint, under the git directory of the clone, which goes away with the job. A review that a workflow posts still says who answers each question and how, but no one can answer it once the job has ended, until a later change keeps the checkpoint across jobs. For the same reason, a later run of the pull request in such a workflow carries no origin of a person (see [The carry to a later run](#the-carry-to-a-later-run)), and no person can read or answer a minor finding that `counted` leaves out of its review (see [The minor findings in the review](#the-minor-findings-in-the-review)).

See `docs/changes/2026-11-01-review-on-the-pull-request.requirements.md`, `docs/changes/2026-11-08-review-of-a-fix-run.requirements.md`, `docs/changes/2026-11-14-review-that-always-posts.requirements.md`, `docs/changes/2026-12-04-review-that-approves.requirements.md`, `docs/changes/2026-12-19-approval-with-any-worst-case.requirements.md` and `docs/changes/2026-12-20-minor-findings-in-the-posted-review.requirements.md`, and their designs.

## Resuming after a stop

A run can be stopped at any point: a Ctrl-C, a kill of the engine
alone or with its process tree, or a kill of the worker or check it is
waiting on. The same command then resumes it, and needs nothing else
from a person. It does again only the work the stop cut short, pays for
no worker that settled before the stop, records nothing false, and
reaches the report the run with no stop would have written; only the
lines that say what the stop did, the statistics and the spend differ.
A check a kill ended (a signal, or an exit code a shell or Windows
gives a killed process) is cut, not failed: what it wrote is written
back, and it runs again. A fixer lost with its engine keeps only its own
files, so a person's edit made while no engine ran is found as a drift.
Each worker and check runs under a small guard process, the engine's own
`guard` command, which ends the child's tree when the engine is gone, so
no child outlives a killed engine. A `deep-review commit` cut short
records its series before the branch moves, and the next command
completes it or drops it by where `HEAD` is. A `deep-review publish`
cut short records its review before the post, and the next `publish`
records it as posted or not by whether a review of the pull request
carries its marker. The notes of the run in
the report and `status` name what each stop did. `npm run resume-test` stops a run
on the fakes at every point, in each way, and checks this contract; the
suite runs a fixed set of those points.

On a runtime that reports cost, a fix pass the run budget stopped is a
complete run with work left. The same `review --fix` with a
`--budget-usd` above the spend reopens it, launches only what the budget
left, and reviews nothing again; the end of the run, its report and
`status` name that command. A worker that meets a limit of the provider
blocks the phase at once. On Claude Code, this is a usage or session
limit, and on Codex the usage limit of the plan or the HTTP status 429.
The block names the reset when the provider gives one, and the same
command after the reset resumes the run with no unit degraded. See
`docs/changes/2026-10-18-resumable-runs.requirements.md` and its design,
and `docs/changes/2026-12-20-codex-limits.md`.

## The repository survey

Every run, read-only or fixing, begins with a `survey` phase before the
triage. One read-only `surveyor` worker reads the repository the way a
new contributor would, its rules files, contributing guide, CI
workflows and manifests, and answers two questions: which files state
the conventions a change here must follow, and, in a fix run, which
command is each of the four checks. The answer is checked against the
tree (every path a regular file of the repository, every kind asked for
answered once, a hinted command exactly the hint) and recorded once as
`survey.recorded`; an answer the check refuses is a failed attempt and
gets the one fresh retry every role does.

The convention sources replace the three rules-file names the engine
used to look for. The scope block of every later worker lists them,
each with what it governs and the paths it applies to; `CONVENTIONS`
holds the change to them alone, and a fixer keeps its edits within
them. A repository that states no conventions is reviewed without
invented ones. The reviewer's own `~/.claude/CLAUDE.md` and
`~/.codex/AGENTS.md` are decided by `survey.userRules` in
`roles/policy.json`, pinned on the run: `ignore` never applies them,
`apply` always does, and `judge`, the shipped value, offers each that
exists to the surveyor, which applies one only on stated grounds that
the repository is the reviewer's own work or adopts those rules. The
engine tells it how many of the repository's recent commits were
authored with the reviewer's git email, which its isolated shell cannot
see, or with an address the repository's `.mailmap` gives as the
reviewer's; no address itself ever reaches a prompt. On Codex the
setting cannot keep `~/.codex/AGENTS.md` out of a worker's prompt:
Codex puts the file there whatever the value, and no setting of Codex
removes it, so the engine tells each worker not to obey that copy and
to use a file of that name only as its task says
(`docs/changes/2026-12-16-codex-worker-isolation.md`).

In a fix run the checks are planned when the survey completes, before
the triage, from the check settings over the survey: a `checks.<kind>`
setting (see Configuration below), a `--check <kind>=<command>` or a
`--no-check <kind>` settles its kind, and the surveyor chooses the
rest from what the repository's CI and
contributor documentation run, in the form that verifies, with the file
each command came from. The manifest rules the fix pass decided by (a
Taskfile task, a Makefile target, a justfile recipe, a `package.json`
script, a language default) decide nothing now: their result is a hint
in the surveyor's task for a kind the repository states nothing about,
and a hinted command runs only when the surveyor returns it. The
surveyor looks each tool up as the check's shell resolves it and runs
no check. When it reports a tool missing, the survey blocks with
`check-unavailable` before any other worker is paid for, naming the
kind, the command, its source and the tool: the operator installs the
tool and runs the command again, which surveys afresh, or runs it again
with `--no-check <kind>` or `--check <kind>=<command>`, which settles
the block with no new survey. The action also names `checks.<kind>` in
the clone's file, which `config init --clone` writes, for a new run in
place of the blocked one: a resumed run keeps the settings it recorded,
so only a new run reads that file, and no resume of it needs the flag.
A run that `review --fix` continued from a read-only review blocks in
its survey after that whole review, and an abandoned run cannot be
continued, so its action leaves the clone's file out and names the
three ways alone. A survey that fails twice degrades a
read-only review, `CONVENTIONS` not run when no source is left, and
blocks a fix run until the command runs again or flags settle all four
kinds; a fix run whose flags already settle all four goes on without
it. Once the checks are planned a resumed run never surveys again
and names its check flags as ignored.

The report gains a Conventions section and a Source column in its
Checks table, and a kind the operator dropped says what the project
defines. A command the survey chose runs with the operator's
privileges, unsandboxed, and no person approves it first: text in the
repository can steer the surveyor to any command line. Each chosen
command is printed with its source before the baseline runs and is on
the ledger with the file it came from, but anyone reviewing an
untrusted repository with `--fix` should settle every check with
`--check` or `--no-check`, and on Codex for Windows confine the editors
with `--codex-windows-sandbox unelevated` or `elevated`, or not fix. See
`docs/changes/2026-10-03-repository-survey.requirements.md` and its
design.

## Related repositories

A run reads one repository, but many changes depend on code in a second one: a change ports a procedure from the repository of a database, or edits an interface that a client in another repository calls. The setting `related.repositories`, the permitted list, names the repositories a run can read beside the one under review. The setting `related.owners`, the owner list, names owners whose repositories a run can read (see The owner list). The default of each is the empty list, and with 2 empty lists a run is the same as before: it starts no namer and reads no second repository. A repository selects the method in its file, `.deep-review/config.toml`, which the engine reads at the base of the change, so a change cannot extend a list:

```toml
[related]
repositories = ["git.example.com/shop/billing-db", "git.example.com/shop/api-*"]
```

Each entry is an identity, the host and the path of a repository with no scheme, where `*` matches a part of one segment of the path and `**` zero or more segments. With this permitted list, a review of a change in `git.example.com/shop/storefront` whose commit message says "Port close_month from shop/billing-db v2.3.0" goes as follows. After the survey and before the triage, the phase `related` runs one read-only `namer` worker. It reads the commit messages of the change, the title and the description of the pull request in a run of one, the change itself and the documents of the repository, and it names `git.example.com/shop/billing-db` at the tag `v2.3.0`, with a reason and the words it quotes. Code checks each entry before it uses one: the quoted words must be in the text the entry names, a pattern of the permitted list must match the identity or its owner must be in the owner list, a pattern with a wildcard character permits only a repository that a file at the base names, and the run reads at most 5 related repositories. The namer's answer is on the ledger before code asks GitHub about a repository of a listed owner and before it calls a remote for target code, and a namer that fails twice degrades the phase: the run goes on with no related tree and says so.

Code then finds one commit for each permitted entry, from its full commit name, its tag, its branch, its pull request or the default branch, and records the commit and what gave it before a later worker starts. It fetches that one commit with the depth 1 into a bare repository of its own for each identity, the store, at `related/store/` in the checkpoint directory, and writes its files as a detached, locked worktree at `related/trees/<run>/<place>`. Code builds the address from the identity, in the form of the address of a remote of the clone under review on the same host, else `https://`; no text of a change chooses a scheme, a user or an option of git. Each call runs with the global and the system configuration of git and their credential helpers, with no prompt on a terminal and ssh in batch mode, so a mirror, a proxy or a credential is set there: a workflow gives the fetch a credential in the global configuration of git or with a credential helper, as for any `git fetch` of that machine. A related repository never stops a run: an entry whose commit no source gives, or whose files git cannot write, is recorded with its cause, and the run goes on without it.

`related.clones` belongs to the operator alone. It names clones on this machine, or directories that contain clones down to 3 levels, such as `["~/src"]`. The clone under review and each such clone whose remote gives the identity of an entry is a local source: when one contains the commit, code takes it from there and fetches nothing. Only the local configuration of a clone gives it an identity. Each invocation reads `related.clones` again, since a path is a fact of the machine, but a later value can only give a commit the run recorded.

Each worker after the namer gets the section "Related repositories" in its scope block: each related tree with its commit, its directory, the namer's reason and the words that name it, then each entry the run did not read with its cause, and the rules for the trees. A related tree is context: a finding names a place in the repository under review, never in a related tree, and no worker writes to one. A worker cites a line of a related tree as `<identity>@<commit>:<path>:<line>`, such as `git.example.com/shop/billing-db@4f2a9c1d03aa:procs/close_month.sql:120`, with 7 or more characters of the commit, and the identity with its host. A citation without the host, such as `shop/billing-db@4f2a9c1d03aa:procs/close_month.sql:120`, names the one related tree whose identity has that path; with no such tree or with 2 or more, it names none. Before each report, code checks each citation the report shows in the store, and records whether the commit, the file and the line are there.

The report gets the part "Related repositories" in What the review covered: the namer's note, one row per related tree with the identity, the commit, what gave it, the revision, the words that named it, what permitted it and the reason, each entry that is not a gap with its cause, and each citation that code did not find. A related repository the run did not read is a gap, at the top of the report, in the brief and in the review on a pull request, with the action:

| Cause | The action the report gives |
|---|---|
| The permitted list does not contain the identity, and the owner list does not contain its owner | Add a pattern to `related.repositories` if a review must read this repository; the report gives the line to add. |
| Only a pattern with a wildcard character matches, and a text of the change names the repository, or the quoted words at the base do not | Add the exact identity to `related.repositories` if each change can name this repository; the report gives the line to add. |
| The owner is in the owner list, but code did not confirm that each reader of the review can read the repository | Add the exact identity to `related.repositories` only if the code of the repository can go to each reader of the review; the report gives the line to add. |
| Code did not find the quoted words, the identity or the revision is not in its form, the run already reads 5, or the entry repeats an earlier one | None: the part lists the entry, and it is no gap. |
| The remote does not give the revision | Give the full name of the commit in the text that names the repository. |
| The remote answered, but did not give the commit of a full commit name | Examine the name of the commit, or name a clone that contains it in `related.clones`. |
| Only the owner list permits the repository, and GitHub did not confirm that the repository contains the commit | Add the exact identity to `related.repositories` if the code of the repository can go to each reader of the review; also examine the access of `gh` on this machine to the repository. |
| The remote did not answer, or refused the credentials of this machine, and no local clone gave the commit | Examine the access of git on this machine to the repository, or name a clone of it in `related.clones`; the report gives the command. |
| The fetch passed its time limit | Run the review again, or name a clone of the repository in `related.clones`. |
| Code got the commit, but git could not write its files | Examine the free space and the limit of the length of a path on this machine; the report gives the line of git. |
| A later invocation cannot make the tree again | Examine the access of git and the free space, or name a clone in `related.clones`, then run the review again. |
| The namer failed twice | Run the review again. |

The review on a pull request names the related trees in a line of the facts of its top, with the commits a local clone gave because the remote did not answer and the commits code did not confirm a branch or a tag contains. A tree that only the owner list permitted also has a short note that gives the visibility that GitHub gave. A tree or a citation on the host of the pull request is a link to its commit or its line there, and a citation code did not find is code with a short note. `report --json` gives the same in `related`, in version 12 of the JSON form.

A resumed run, and a run that `--fix` continues, keeps the commits it recorded and never names again: before its first worker after the namer, each invocation resets and cleans each tree, or makes it again from the store, a local clone or the remote, and records a tree it cannot make as lost, a gap until the run ends. The trees are removed once the report is written, and by `deep-review abandon`; the store stays, so a later run fetches only what it lacks, and an operator can delete it when no run is active. The replays of the decider, the writer, the assessor and the verifier make the trees of the run under their own output directory, from the recorded store, which they only read, from a clone `related.clones` names on their machine, or from the remote, so a replay can use the network.

A review can show code of a related repository to each reader of the review: its workers quote it, and the review on a pull request links to it. List a private repository only by its exact identity, and only when its code can go to each reader of the review. An operator who wants related repositories for a clone that the repository does not configure gives the list in the clone's file, which no commit contains, and not in the operator's file, which every repository reads. An operator who reviews a repository of other persons, whose file can name repositories and owners the operator's credentials can read, runs with `--set related.repositories=[]` and `--set related.owners=[]`. One of the 2 switches alone does not stop the reads that the other list permits. See `docs/changes/2026-12-09-related-repositories.requirements.md` and its design.

### The owner list

`related.owners` lists owners whose repositories a run can read with no entry in the permitted list. An owner is an identity without its last segment, such as `github.com/shop`. On GitHub, it is an organization or a personal account. An owner has no wildcard character, and the list has at most 50 owners. The files give this list as they give the permitted list, and one list does not change the other:

```toml
[related]
owners = ["github.com/shop", "github.com/golang"]
```

A listed owner permits a repository only when each reader of the review can read it. In a run of a pull request, code asks GitHub for the visibility of the repository, and this table decides:

| The related repository | The repository under review | Does the run read the related repository? |
|---|---|---|
| `public` | each case | yes |
| `internal` | `internal` | yes |
| `internal` | `private`, and it has the same owner | yes |
| `internal` | each other case | no |
| `private` | each case | no |

For example, a pull request in `github.com/shop/storefront` has the commit message "The readers of the blocked accounts moved to shop/ticket-ready". Code asks GitHub for the visibility of the 2 repositories, and both are `internal`. Each member who can read the pull request can also read `shop/ticket-ready`, so the run reads it. A commit message that names `golang/go` gives that repository too, because it is `public`. A `private` repository still needs its exact identity in the permitted list. An entry can also name the repository under review, for a commit that the change does not contain. Each reader of the pull request can read that repository, so code does not ask for its visibility.

An entry that does not pass is a gap. The report, the review and the log of the run give no reason. They say only that code did not confirm that each reader can read the repository. They do not give its visibility, and they do not say if such a repository exists. `report --json` gives each visibility as GitHub gave it, for the operator. Do not print the JSON form in a workflow whose log other persons can read.

**The calls to GitHub.** Code makes 2 kinds of calls with `gh`, and only in a run of a pull request. `GET /repos/{owner}/{repo}` gives the visibility of each repository that needs the table, and for an `internal` one also that of the repository under review. `GET /repos/{owner}/{repo}/git/commits/{sha}` confirms the commit of each repository that only the owner list permits. A clone on this machine can have a commit that GitHub does not have. The token of `gh` needs read access to the metadata and to the contents of each of these repositories. The token of a workflow can lack that access for a second repository, and the entry is then a gap. A call that fails never stops the run. Each call has a time limit of 30 seconds, and after a call that passes it, code makes no more calls of that kind.

**A run with no pull request.** The operator is the reader of such a run, so code asks GitHub nothing. The list then gives each repository of a listed owner that this machine can fetch, a `private` one included, on each host. The report can quote its code, so think of its readers before you give the report to other persons. With `--fix`, a commit of the run or its message can contain words or code of such a repository. Read the commits of such a run before you push them.

**The operator's file.** An owner list there applies to each repository that the operator reviews and that gives no owner list of its own. In a run of a pull request, the table applies to each of them. Thus a review of an `internal` repository gets the `internal` repositories of each listed owner that the account of the run can read.

**Before you list an owner.** A text of the change can select each repository of a listed owner that passes. Each worker after the namer can then read its files. The table also has limits:

- List only an owner whose files you accept as the input of a review.
- An owner is a name. When an owner changes its name or deletes its account, a different person can take the name. The list then permits the `public` repositories of that person.
- Code does not examine outside collaborators. An outside collaborator of the repository under review can read its pull requests, and thus the code of an `internal` repository that a review shows. Do not list an owner with outside collaborators who must not read its other repositories.
- Code does not examine if 2 owners are in one enterprise, and the report and the review say so for such a repository. Do not list owners of 2 enterprises in one file when the account of the run reads `internal` repositories of both. Give each repository its own owner list, in the file of that repository.
- A guest collaborator of an enterprise reads the `internal` repositories of an organization only when that organization added the guest. If your team has guests, do not list a second owner whose code the guests must not read.

An engine from before this setting refuses the file of a repository that has it. Each person who reviews that repository with an older engine must update the engine first. See [Related repositories of a listed owner](docs/changes/2026-12-21-related-owners.requirements.md) and its design.

### Guidelines for the namer

A team can keep the location of the original code in one guidelines repository. For example, pass this file with `--config` to review a change that ports a billing procedure.

```toml
schema = 1

[related]
context = ["git.example.com/shop/guidelines"]
repositories = ["git.example.com/shop/billing-db"]
```

After the survey, the engine resolves the default branch of `shop/guidelines` and gives the namer an index of its Markdown files. A nested policy might say "The originals of the billing procedures are in git.example.com/shop/billing-db." The namer can quote that sentence and explain why a change needs the original. The engine checks the words in that document and requires the exact target in `related.repositories`, or its owner in `related.owners` with the conditions of that list. A wildcard still requires a separate quote naming the target in a file at the reviewed base. With no revision in the policy, the engine looks up the default branch of the target independently. Only the namer receives the index. Later workers get the checked quote, policy path, repository and commit with the reason for reading the code. They must check the code themselves. The survey still determines the rules of the change.

`related.context` grants document access on its own. To read that same repository as code too, permit it separately in `related.repositories` or `related.owners`. The two uses may select different commits. To turn off the documents for a new run, use `--set 'related.context=[]'`. To disable all related reads and the namer, use `--set 'related.repositories=[]'` and `--set 'related.owners=[]'`. The 3 lists are empty by default.

Only the operator can set `related.context`. Each layer replaces the whole list, in increasing priority from the operator's file through the clone's file and the invocation file to `--set`. The repository's file cannot set it. Give up to 5 distinct identities in order, ignoring case for duplicates. Use exact `host/path` names without URLs, wildcards, revisions or local paths. Even `docs/guidelines` names a host and repository. Scope the setting to one job or clone when teams differ. An operator-wide file applies everywhere the related phase runs.

For each repository the engine asks the remote for HEAD. When it does not answer, a matching clone in `related.clones` can give the HEAD it last recorded. The store, a matching clone or the remote can supply committed objects. Uncommitted edits are invisible. A depth-one fetch can transfer the whole commit, including other file types. The engine reads regular tracked `.md` and `.markdown` files at any depth, ignoring extension case, without checkout filters, symlinks, submodules or LFS downloads. A repository supplies at most 128 files and 1 MiB of text, with a tree listing of at most 16 MiB. Empty sets, overflow, invalid UTF-8, unsafe paths, NUL bytes, LFS pointers and read failures leave the entire set out. The run continues and reports a coverage gap with an action, even when naming also fails.

The checkpoint retains private Git objects, document bytes and quotes. The index is temporary. Selection limits what the engine offers and gives no filesystem isolation. Quotes appear in the full report under What the review covered, alongside the reason for selection. A worker can repeat them on a pull request. Choose only sources suitable for all those readers. The list of reviewed code on a pull request includes only trees given to reviewers.

A retry, resume or fix continuation keeps the recorded results, including failures. Start a new review to pick up changes or repairs. Older runs have no context, and resuming across a role digest change requires the matching earlier `--roles`. Engines predating this setting refuse it in an invocation file and warn and ignore it in an operator or clone file.

**JSON compatibility.** `report --json` now emits version 12 even for an old run. Consumers requiring version 11 must update their version check and schema. Version 12 adds `reviewValue` to each finding and `valuer` to the run (see [The review value of a finding](#the-review-value-of-a-finding)), and the kind of place `valuer` to the citations of `related`. Version 11 added `permittedBy` to each related tree, which is `exact`, `wildcard` or `owner`. It added the causes `not-confirmed` and `commit-not-confirmed` to `notRead`, and the list `repositories` with the `visibility` or the `detail` of each call for a visibility. A skipped phase still gives `related: null`. Otherwise `related.context` is an ordered array, empty for a run without context. Each row gives `repository`, `commit`, `by` (remote or local HEAD), `from` (store, local or remote objects), `documents` and `bytes` available, `cause` and `detail`. Unknown sources and inapplicable fields are null. A tree selected through a policy has a `source` with `kind` equal to `context` and the policy's `repository`, full `commit`, `path` and `quote`. The three other source shapes stay the same. A separate accepted entry for the same target and revision removes a redundant permission request from `notRead`. See [Context repositories for the namer](docs/changes/2026-12-12-context-repositories.requirements.md).

## Configuration

A run can take its values from up to four TOML files, each optional and
each starting with `schema = 1`. The repository's file,
`.deep-review/config.toml`, states the review policy of the repository
and is committed with it. The operator's file states one person's
preferences for every repository: `%APPDATA%\deep-review\config.toml` on
Windows, else `$XDG_CONFIG_HOME/deep-review/config.toml` or
`~/.config/deep-review/config.toml`. The clone's file,
`deep-review.toml` in the git common directory, holds what is true of
one clone, outside every commit and shared by its worktrees. The file
`--config <file>` names applies to one run, and so does each
`--set <setting>=<value>`, whose value is TOML or else plain text, so
`--set checks.test=npm test` and `--set 'scope.exclude=["dist/**"]'`
both work. The dedicated flags such as `--budget-usd` are the same
settings, and a flag and a `--set` for one setting are refused together.

Each setting has one owner, and the owner decides whose value wins when
the repository and the operator disagree, from the lowest layer to the
highest:

| Owner | Order, lowest first |
|---|---|
| repository-first | default, operator's file, repository's file, clone's file, `--config` file, flag |
| operator-first | default, repository's file, operator's file, clone's file, `--config` file, flag |
| operator-only | default, operator's file, clone's file, `--config` file, flag |

A rule or fact of the repository, such as `scope.exclude`, a check
command, `checks.timeout_minutes`, `review.language`, the policy of
the review that `publish` posts, `review.approval`, the form of that
review, `publish.form`, the place of a minor
finding in that review, `publish.minor.fix`, `publish.minor.ask` and
`publish.minor.all`, or the response to
an `existing` finding, `findings.existing.<severity>`, or the
permitted list and the owner list of related repositories,
`related.repositories` and `related.owners`, is
repository-first: an operator's
general preference only fills a gap. The money and taste of the
operator, `budget.usd` and the models, are operator-first: the
repository's value is a suggestion. A fact of the operator's machine,
such as `tools.path`, a runtime's executable, `github.executable` or `related.clones`, is operator-only, and
so are `related.context`, which permits reading guidelines, and `scope.default` and `review.base`, which choose the change. The
defaults are the role policy's, so with no file and no new flag a run
pins what it pinned before. `deep-review config explain` lists every
setting with its owner, default and flag.

The engine reads the repository's file as the base of the change holds
it, through git, never from the working tree or the change itself:
agents write most changes, and a change that could edit the file could
leave its own paths out of the review, drop a check, or replace one
with a command that always passes. An edit to the file applies from the
next change; the run says so on stderr and in its report. A file the
engine cannot read refuses the run before it exists, naming every
problem; when the repository's file at the base is the broken one,
`--no-repository-config` reviews the change that repairs it, and the
report says the policy was not applied.

With no scope flag, `scope.default` chooses the scope: `auto`, the
default, reviews the uncommitted change when the tree has one and the
last commit otherwise. `--branch` reviews the change from where the
branch left `review.base`, by default the branch `origin/HEAD` names,
and `--base <rev>` names another for one run. `scope.exclude` lists
glob patterns, in git's pathspec syntax, of changed paths that are
never part of the review: git leaves them out of every list of the
change and of the patch, and the report names each path they left out.
A change with no path left to review, or none at all, is refused before
a run exists. `checks.<kind>` settles a check as `--check` or
`--no-check` does, so the survey is not asked about it and a resumed
run needs no flag again; `tools.path` puts directories first on `PATH`
for every worker and every check, relative ones to the root of the
worktree. Since the fixers run the engine's own commands with the first
`node` on that `PATH`, a fix run refuses a `tools.path` whose `node` is
older than Node 26.

A run records each value with the layer it came from, and every file
it read with its hash, in `review.configured`, before its first worker.
A resumed run keeps those values, and says on stderr which file or
setting changed since and is not applied; the concurrency and the run
budget still change per invocation by flag. The facts of the run in the
report name the files a run read and, beside its `Settings:` line, each
path left out, each repository value a higher layer replaced and each
setting ignored; its brief names the paths left out as a gap.
`deep-review config show` prints what a run would use, without starting
one: the change, as `Scope: <mode>, <commits> and <files>, from <base>
to <end>`, with the mode as the person asked for it (`branch` for
`--branch` and for the same range from `--from <base> --to HEAD
--merge-base`, as `status` names it), the commits on the first parent
and the files the run
reviews, the paths `scope.exclude` leaves out counted apart, the base
by its name and short commit, and the end a commit or the working
tree, with how many reviewed files hold uncommitted changes; with
`--json`, also the path of each reviewed file and each path left out;
and each value with its origin; `config validate` checks a file as
its layer reads it, the repository's of the working tree by default;
and `config init --repository`, `--operator` or `--clone` writes a new
file with every setting commented at its default.

This repository's own file leaves out the build output and the golden
fixtures, names its four checks, and suggests the budget its fix runs
need:

```toml
schema = 1
scope.exclude = ["dist/**", "test/fixtures/checkpoints/**"]
budget.usd = 120

[checks]
build = "npm run build"
typecheck = "npm run typecheck"
lint = "npm run lint"
test = "npm test"
```

See `docs/changes/2026-10-16-configuration.requirements.md` and its
design.

## Developing

Node 26 or newer, npm and git. `.tool-versions` pins the Node major for
mise and asdf.

On Windows, Defender scans every file the suite writes, most of them the
checkpoint artifacts of the reviews it sandboxes under `TEMP`. Two
per-machine steps shorten a local run, and the repository needs
neither. A Dev Drive that holds the checkout and `TEMP` took 7 to 13%
off a run when measured. Instead, a Defender exclusion of
`C:\Users\<user>\AppData\Local\Temp\deep-review-*`, written in full
because Defender expands `%TEMP%` as the system account, gives at most
the same by estimate, and gives up scanning there.
`docs/reports/2026-10-14-test-and-ci-time.md` (lever D) has the
measurement.

```sh
npm ci
npm run check     # lint, typecheck, test
npm run test:contract   # the contract test of resumable runs, left out of check
npm run build     # refresh dist/ from skill/
npm run verify    # prove dist/ matches skill/ byte for byte
npm run golden -- --output test/fixtures/checkpoints/schema-<schema>-<serial>   # after a ledger schema or registry change
npm run smoke -- --claude <path> --codex <path> --codex-model <model> [--codex-windows-sandbox unelevated|elevated|none]   # real runtimes, by hand
npm run smoke:codex-plugin [-- --codex <path>]   # install the Codex plugin with the codex of the machine and check it; no account, no network, no model
npm run roles -- --output <dir>   # write every assembled role prompt to <dir> for reading
npm run resume-test   # stop a fix run on the fakes at every point, in each way, and check that the same command resumes it
npm run review -- review --runtime claude --last-commit [--fix]   # run the engine from the sources; also status, abandon and commit
npm run replay -- --checkpoint <dir> --run <id> --tree <dir> --output <dir> --runtime <claude|codex>   # a recorded run's verifiers again, real runtimes, by hand
npm run replay-score -- --results <results.json> --labels <labels.json>   # the replay's samples against labels; calls no model
npm run replay-sweep -- --checkpoint <dir> --run <id> --tree <dir> --output <dir> --runtime <claude|codex> [--model <id>] [--effort <level>] [--verify]   # a recorded run's sweep again, its candidates beside the recorded ones, with the current roles, by hand
npm run replay-merge-rank -- --checkpoint <dir> --run <id> --tree <dir> --output <dir> --runtime <claude|codex> [--model <id>] [--effort <level>]   # a recorded run's merge-rank again, compared with the recorded severities, with the current roles, by hand
npm run replay-decider -- --checkpoint <dir> --run <id> --tree <dir> --output <dir> --runtime <claude|codex> [--model <id>] [--effort <level>]   # a recorded run's decider again, with the current roles, by hand
npm run replay-writer -- --checkpoint <dir> --run <id> --tree <dir> --output <dir> --runtime <claude|codex>   # a recorded run's writer again, at the version of its answer that fits the run, by hand
npm run replay-assessor -- --checkpoint <dir> --run <id> --tree <dir> --output <dir> --runtime <claude|codex> --samples <n>   # a recorded run's assessor again, in samples of its recorded prompt, by hand
npm run replay-valuer -- --checkpoint <dir> --run <id> --tree <dir> --output <dir> --runtime <claude|codex> [--samples <n>]   # the valuer on a recorded run of a pull request, with the current roles, also for a run with no valuer of its own, by hand
npm run approval-of -- --checkpoint <dir> --run <id> --policy <clean|minor-ok|minor-ok-any-worst-case> [--decisions <dir>] [--grades <grade>,<worst case> | --person-grade] [--responses <critical>,<major>,<minor>]   # the conditions of the approval decision for a recorded run, on the assessor's grades, a replay's when given, or a person's with --person-grade, with the given responses to an existing finding in place of the recorded ones, and with --decisions the decisions of that output directory of replay-decider in place of the recorded ones, on the run as it stood at its decisions, so nothing the run recorded after them applies; calls no model and no GitHub
npm run value-of -- --checkpoint <dir> --run <id> [--values <file>] [--table <file>]   # the facts and the review value of each finding of a recorded run, with the critical and major requests and the conditions of an approval as the run is and with each low finding as a minor one, from the answer of a replay with --values, and with another table with --table; calls no model and no GitHub
npm run demand-of -- --checkpoint <dir> --run <id> [--decisions <dir>] [--responses <critical>,<major>,<minor>] [--compare]   # the demand of each finding of a recorded run, with the given responses in place of the recorded ones, with --decisions the decisions of that output directory of replay-decider in place of the recorded ones, on the run as it stood at its decisions, so no answer, fix pass, publication or origin of a person applies, and with --compare each result that differs from the rules before the demand, with its cause; calls no model
npm run place-of -- --checkpoint <dir> --run <id> [--fix <individual|listed|counted>] [--ask <individual|listed|counted>]   # the place of each finding of a posted review with the given values of the settings of the minor findings, the recorded ones when not given, from the places the run recorded, with the line comments, the findings in the list in full and the findings not in the review; calls no model and no GitHub
npm run form-of -- --checkpoint <dir> --run <id> --form <report|requests> [--tree <dir>] [--answer <file>] [--output <dir>]   # the posted review of a recorded run in the form given, with the characters and the characters in view of the body and of each line comment, and in the recorded form what differs from the post; calls no model and no GitHub
```

`npm run check` runs ESLint with type-aware rules, the no-output TypeScript check, and the `node:test` suites against the TypeScript sources directly; nothing is transpiled. `npm run typecheck` reuses TypeScript's incremental state in the ignored `.cache/typecheck.tsbuildinfo` file. Delete that file to force a cold check; it contains no runtime output, and a fresh CI runner starts without it. Keep the cache local to one worktree and avoid concurrent typechecks writing it. Typed ESLint remains uncached. See the [incremental-typecheck proposal](docs/changes/2026-11-08-incremental-typecheck.md) for invalidation verification and measurement limits.

`npm run build` copies the skill sources of each artifact, bundles `src/cli.ts` with esbuild into its `engine/main.mjs`, writes the sidecar and copies `roles/` beside it. The engine of `dist/claude` is at its root, and the engine of `dist/codex` is in its skill directory, `skills/deep-review/`. The build fails when the engines of the 2 artifacts differ by one byte. It then gives the Codex plugin a version that it computes from the files of the plugin: the version of `package.json`, a `+`, and 12 hexadecimal characters of a SHA-256 of their digest, such as `0.0.0+6c687aadf50c`. It writes the version into `dist/codex/plugin.json`; the source manifest has none, and the build fails if it has one. It replaces each `dist/<runtime>` tree wholesale, so a renamed or removed source never leaves a stale file behind. `npm run verify` assembles both artifacts into a temporary tree and compares them with the committed `dist/`, bundle included, so a commit that claims to change only where text lives can be checked rather than trusted. Continuous integration runs both on Windows, macOS and Linux.

`npm run test:contract` stops a fix run on the fakes at a fixed set of points and runs the same command again (the contract of resumable runs). It starts the engine as a real process for each case, which makes it the costliest file of the tests, so `npm run check` leaves it out. CI runs it on all three systems for main pushes and for pull requests except changes containing only regular, non-executable Markdown under `docs/` or the exact root `README.md` and `AGENTS.md` paths. The classifier inspects the complete PR change, including renames, deletions and the tested merge; unknown paths or incomplete history run the full tier. Every PR still gets the ordinary checks and verify, and each existing contract job reports either its execution or a validated exemption. The `contract-status` job summarizes the matrix and rejects failed, canceled or invalid prerequisites. An exemption is not a passing contract result.

The full workflow also runs every Monday at 03:23 UTC and through GitHub Actions' Run workflow action, which can force the contract on a selected revision. Schedules use the default branch and can be delayed or dropped; all main pushes retain their own full validation. If a scheduled run fails, inspect its revision and OS, reproduce or manually rerun that revision, and resolve the failure before treating it as validated. See the [conditional-contract proposal](docs/changes/2026-11-08-conditional-contract-ci.md) for the policy and its accepted detection risk. The aggregate status does not become a required branch-protection check automatically; existing contract matrix names and their validation gates are retained.

The suite never calls a model: fake Claude and Codex CLIs stand in for the
real ones, and for the review they answer from a script per role and
unit, so a whole review runs through the controller in a test, with
failures, hangs, a killed engine and a drifted tree where a case needs
them. A scripted fixer edits the tree and runs the claim and snapshot
commands its prompt quotes, and a stand-in check passes, fails, hangs or
writes as a control file says, so a whole fix run runs there too, no
toolchain needed. In a review sandbox the engine is given a process
runner that runs those fakes and the stand-in check inside the test's
own process (`test/helpers/in-process-runner.ts`), so a whole review
starts no process for them; a fake that must hang with a grandchild, the
runtime tests and the contract test start them as real processes, as a
real run does. So does a check the survey finds in the sandbox's
`package.json`: it runs as `npm run <kind>` through the real runner, which
starts npm, a shell and the stand-in check. `npm run smoke` is the real-runtime check, for each CLI named
on its command line, installed and signed in. Per runtime it runs three
workers: a read-only worker asked to create a file with its shell, that
worker's session continued and asked the same again, and an editor with
edit access asked to write one file in the repository and one in its
scratch directory. Whether read-only mode stops the first two writes
differs by runtime and is reported, not judged. The smoke fails unless,
for every runtime, all three workers run and complete and the editor
writes both files. A worker the launcher refuses, such as one asking for
an effort level the runtime lacks, fails its runtime without stopping
the other. It calls real models and costs real money (each Claude worker
is capped at $0.50), and it keeps its temporary repository and checkpoint
so every receipt can be read afterwards.

`npm run smoke:codex-plugin` repeats the measurements of the install of the Codex plugin with the `codex` program of the machine, or the one that `--codex` names. It makes a local Git repository of 2 commits from `.agents/plugins/marketplace.json` and `dist/codex` of the checkout, and gives Codex an HTTPS address that its own Git configuration replaces with that repository, so that Codex treats it as a Git marketplace. It checks that Codex installs the plugin with the version of `dist/codex/plugin.json` and its files, that the model does not see the skill, that `codex plugin marketplace upgrade` installs the second commit and removes the first copy, and, as a control, that the model sees `deep-review:deep-review` once the second commit permits it. Each process runs with a new Codex home, its own home directory and Git configuration, in an empty directory, so it needs no account, no network and no model, and no setting of the user or `AGENTS.md` of the checkout changes its result. It refuses a temporary directory that is in a checkout or a marketplace, and then asks for another `TMPDIR` (`TEMP` or `TMP` on Windows). It prints the version of Codex and one line for each check, removes its temporary directory, and exits 1 when a check fails. The commands that it runs are commands of Codex CLI 0.174.0, and a later version can change them. The job `codex-plugin` of CI runs it on Linux with Codex 0.174.0 from npm. Before the section "Installing" names a new version of Codex, a person runs the command with that version and raises the version of the job.

A session of Codex in a checkout of deep-review can replace the installed Codex plugin with the plugin of the checkout. Each checkout is also a marketplace named `deep-review`, and its plugin has the same plugin ID, `deep-review@deep-review`. With Codex CLI 0.174.0, when Codex lists the plugins for a session whose current directory is in a checkout, it reads the catalog of that checkout too. If the path of the checkout sorts before the snapshot of the marketplace, `~/.codex/.tmp/marketplaces/deep-review`, and the `dist/codex` of the checkout differs from the installed copy, Codex installs the plugin of the checkout. A checkout such as `/code/deep-review` or `C:\Projects\deep-review` sorts before it. A checkout under the home directory, such as `~/projects/deep-review`, sorts after `~/.codex`, because `.` sorts before letters. The interactive `codex` lists the plugins for `/plugins`, after it adds, upgrades or removes a marketplace, after it installs or removes a plugin, and after it imports a configuration; `codex exec` does not list them. The plugin views of the IDE extension and of the app can list them too. A review then runs the engine of the checkout, and `codex plugin list` shows the version of the checkout. Only the version shows the replacement: the column SOURCE of `codex plugin list` still names the snapshot. `codex plugin marketplace upgrade deep-review` does not install the plugin of the main branch again, because the snapshot has not changed: it says that the marketplace is already up to date. To install the plugin of the main branch again, open `/plugins` in a session of `codex` outside each checkout of deep-review, or run `codex plugin add deep-review@deep-review` there.

`npm run replay` measures the verifier on what a real run recorded. It
reads one run from a checkpoint, takes every verification group the run
planned, and sends each the prompt its verifier was sent then to a fresh
verifier on the runtime named, in a clean checkout of the commit the run
reviewed. That verifier is the one whose answer the run recorded, or the
last one when none answered. When its prompt says why the engine refused
an earlier answer, the replay sends the nearest earlier prompt that names
no refusal. The prompt differs from the recorded bytes only in the
repository's path, the directory its frozen blobs are read from and the
launcher's scratch note. Each pass over the groups is a sample, kept in
`results.json` beside the verdicts the run recorded; `summary.md` counts
how every pair of samples agrees, by verdict and by what the verdict does
to the candidate taken alone (to a fixer, held, dropped), and lists the
candidates they disagree on with each sample's evidence. A later replay
into the same output directory adds its samples, so the recorded runtime
again says how stable a verdict is, and another runtime says how it
judges the same candidates. `--role-text current` puts this checkout's
verifier prompt in place of the recorded one, which measures an edit to
the rubric without a whole run. A tree that is not the reviewed commit,
unchanged, is refused, and so is an output directory inside the tree,
where the workers would read the samples, or one whose results lack a
candidate the run can now replay, as the replay of a copy taken before
the run planned that group leaves them. The checkpoint is only read,
but give the replay a copy, placed at `<tree>/.git/deep-review-checkpoint`
where the run recorded it, so the frozen blobs stay inside the worker's
working directory as they were then; the replay records its own workers in a
checkpoint under the output directory. It calls real models and costs
real money: `--budget-usd` stops new launches at a spend, and
`--dry-run` writes every prompt and launches nothing. A group whose
verifier gives no verdicts in either attempt, or in the first when the
budget is reached before the retry, is recorded unverified, as
a review records it, and the command then names every such group pass
and exits 1: a sample that holds one, because a verifier timed out twice
or the runtime reached a usage limit partway through, is not a pass over
every candidate and must not be scored as one. A group pass `--budget-usd`
kept from launching leaves its sample short the same way, so the command
names it too and exits 1.

Agreement says how alike two samples are, not which is right.
`npm run replay-score` scores the samples against labels: a file, written
by whoever adjudicated the candidates and never by the engine, that says
of each labeled candidate whether its claim is real (`yes`, `no` or
`unsure`) and, for a real one, whether acting on it needs no decision
(`apply`) or one the author owns (`ask`), with the basis. A label asks
for an outcome, dropped, to a fixer or held, and the score counts where a
sample's verdict alone leads elsewhere, as the fix pass routed a finding
by its verdict and angle before the decision step (a verifier replay
makes no decision): kept though not real, dropped though
real, sent to a fixer though the author should be asked, held though it
should be applied, over all labeled candidates and per class of angle. A
candidate labeled `unsure` scores no sample. The PLAUSIBLE an unverified
candidate carries is no verifier's judgment, so it scores nothing for
its sample, and `summary.md` compares it with no other sample. It reads the two files,
calls no model and writes only what `--output` names.

`npm run replay-sweep` runs a recorded run's sweep again. The sweep is the last search of a review. After the first candidates are verified, one worker reads the change again and proposes what the finders missed, at most 12 candidates. So a change of its role prompt, its model or its effort can be measured over the same change, without another review. The replay shows two effects together: what the new sweep finds, and which candidates of the recorded sweep it leaves out. A full list of 12 can leave out such a candidate. It reads a copy of the run's ledger up to the answer of its sweep, and builds the task as the sweep phase does. The role prompt is that of `--roles`, this checkout's `roles/` by default. It refuses a run that recorded no answer of a sweep and a run from before the survey of the repository. `--tree`, `--output`, `--model`, `--effort` and the settings of the worker are as for `npm run replay-merge-rank` below. An answer that gives no list of candidates, as one with 13 of them, gets one more worker with the same prompt.

Into `--output` it writes the prompt and the answer of each attempt, `comparison.md` for a person and `facts.json`. For each recorded candidate, both say what became of it. They give its verdict, whether the deduplication folded it into another one, and the severity and the decision of its finding. So a person sees whether a candidate that the new sweep left out mattered. When the run ended before its decisions, or holds an event that this engine cannot read there, the facts say so. When such an event comes before the end of the recorded checks, what these checks spent is not known, and both files give the reason. The same holds when the run was killed while one of their workers ran. The candidates of the two sweeps are matched by place: the same file, and lines at most 5 apart. A match is a hint and no proof that two candidates describe one defect, so the comparison gives both summaries. It names the candidates of each side with no match on the other one.

With `--verify`, the new candidates then go through the deduplication and the verification that follow a sweep in a review. The steps are those of the engine, so each candidate gets a verdict with its evidence. Their workers run with the settings of the recorded workers of these roles. On another runtime, or when the run launched no worker of the role, they run with those of the policy of `--roles`. For example, a run that never had 2 candidates to compare launched no deduplication. `--model` and `--effort` do not change these settings. The tokens, the time and the cost of the sweep and of these checks are given apart. A value that the runtime did not report is `null` in `facts.json` and "not reported" in `comparison.md`. `facts.json` also says whether the role prompt, the task and the scope block are the ones that the recorded worker was sent. As in a review, the checks stop when the engine finds that a worker changed a file that the run reviewed. Both files then give the reason and name each candidate that got no verdict. An error that is no failure of a worker also ends the checks, as when the version check of the runtime does not finish. Both files then still hold the verdicts, the attempts and the cost up to there, with the reason. They say that the counts of the verdicts are not complete, and they name each candidate that got no verdict. The command then ends with that error, and such a replay cannot be continued. The command exits 1 when no answer was accepted, and with `--verify` also when a new candidate got no verdict. The recorded checkpoint is only read. It calls real models and costs real money; `--print-task` writes the prompt and the facts of the recorded sweep, and launches nothing.

`npm run replay-merge-rank` runs a recorded run's merge-rank again, the worker that merges the findings with one cause and gives each a severity. So a difference in the severities of two runtimes, two models, two efforts or two role prompts can be measured over the same findings, without another review. It reads a copy of the run's ledger up to its ranking, and builds the task as the merge-rank phase does, with the role prompt of `--roles`, this checkout's `roles/` by default. It refuses a run that recorded no ranking and a run from before the survey of the repository. `--tree` must be a checkout of the repository at the reviewed commit, with the files as the run reviewed them: no change for a run of committed changes, and exactly the uncommitted changes that the run reviewed for a run of those. A tree that differs is refused, and the refusal names each file. The worker runs with the model, effort, timeout, budget and Codex sandbox of the recorded launch on the same runtime, and with those of the policy of `--roles` on another; `--model` and `--effort` replace those two. On each runtime it finds the directories of `tools.path` that the run recorded first on its `PATH`, and the log names them. An answer that the phase would refuse, or a worker that gives none, gets one more worker with the same prompt.

Into `--output`, which must be absent or empty, and outside the tree and the recorded checkpoint, it writes the prompt and the answer of each attempt, `ranking.json`, `comparison.md` for a person and `facts.json`. The facts of each ranking are its severities, the effect, the reach and the recovery that its reasons name, where its `critical` findings come from, how many findings have the severity that the rubric gives for their values, and its merged findings. The three values are read from the words of each `reason`, because no field holds them. A reason that gives no value of an axis, or gives the axis more than one, as in `none to costly` or in two statements that differ, counts as not read and never as one of the values. A value that the reason only names beside the one it takes, as the rubric asks when two fit, does not count. To compare the severities, each recorded finding is matched with the replayed finding that holds its primary candidate, so a replay that merged other findings still gives one match for each. `facts.json` also says whether the role prompt, the task and the scope block (the conventions, the account of the change and the patch) are the ones that the recorded worker was sent, where the paths of the scope block do not count, and gives the time, the tokens and the cost of each attempt, each `null` when the runtime did not report it. The recorded checkpoint is only read. It calls a real model and costs real money; `--print-task` writes the prompt and the facts of the recorded ranking, and launches nothing.

`npm run replay-decider` runs a recorded run's decider again with this engine and the current roles, which is how the second gate of [the settled choice](docs/changes/2026-11-06-choice-settled-on-the-record.requirements.md) (R8) measures the decider on the findings and verdicts a real run recorded, for the cost of one or two deciders. It reads a copy of the run's ledger up to the moment its decision phase records anything, so a run whose recorded decisions this engine cannot read still replays, and it refuses a run that never reached the decision phase. It builds the decider's prompt as the decision phase does, but with the decider prompt of `--roles`, this checkout's `roles/` by default, and not the roles the run pinned; launches one decider on the runtime named, in a clean checkout of the reviewed commit, with the model, effort, timeout, budget and Codex sandbox of the run's recorded decider launch when that launch ran on the same runtime, and with those of the policy of `--roles` on another runtime or for a run that recorded no decider launch, where `--model` and `--effort` replace those two; and checks its answer as the decision phase does. On each runtime the decider finds the directories of `tools.path` that the run recorded first on its `PATH`, and the log names them. A refused answer gets one more decider whose task names what the check refused (R9), and a second refusal is recorded as such. Into `--output`, which must be absent or empty, and outside the tree and the recorded checkpoint, it writes each attempt's prompt and answer, the accepted decisions, and the review as `publish --dry-run` prints it for a run that records no value of the settings of the minor findings, rendered in the form `report` from the run and the new decisions with no writer, each finding placed with `individual` against the patch the run captured rather than the files GitHub lists, so for a run that recorded `listed`, `counted` or the form `requests` it differs from the review the run posted and from what `publish --dry-run` prints for it. For a run that recorded the form `requests`, its lines name that form and say that the run would post it. `facts.json` holds what the gate's metrics read: the decider's model and effort, with `settingsFrom` saying whether the settings that no flag named are the recorded launch's or the policy's, and `named` giving the ones that a flag named; each attempt with its outcome, what the check refused, its wall time, its tokens and its cost; what needs a person, split into questions and departures; each fix with its approach; and each finding whose verifiers named a choice, with its decision, its settled choices and each choice no settled choice answers. The recorded checkpoint is only read, and the replay records its deciders in a checkpoint of its own under the output directory. It calls real models and costs real money; `--print-task` writes the first attempt's prompt and the facts of the recorded decisions, and launches nothing.

The replay also counts the recorded decisions and the new ones, and compares them, so the effect of a model, an effort or a role prompt on the decisions can be measured over the same findings. In `facts.json`, `recorded` names the worker that gave the recorded decisions and what the deciders of the run spent, and `spend` is what the replay spent; a number that the runtime did not report is `null`, and "not reported" in the comparison. `recorded.decisions` and `replayed` give the same counts for both: how many findings have each decision, the reasons of the findings left as they are, the decisions of each severity and of each effect, and, for the findings with the effect `none`, which ask for a cleanup that changes no behavior, how many got a fix, and which of these fixes record no rejected alternative. The effect is read from the words of the reason that merge-rank gave, as `npm run replay-merge-rank` reads it. A finding whose reason gives no effect, or more than one, counts as `notRead`, and `effectsNotRead` names it. `comparison` lists each finding with another decision, with both decisions, its severity and its effect, and apart from these each finding that both left for a different reason. `comparison.md` gives the same for a person. `sameAsRecorded` says whether the role prompt, the task and the scope block are the ones that the recorded decider was sent, where the paths of the scope block do not count, so a changed prompt is not taken for an effect of the model. When the check had refused an earlier answer of the run, the task is compared with that of the decider before the refusal, and `recorded.toldOfRefusal` says that the one that gave the decisions was told of it. When the frozen prompt of the recorded decider, or another frozen file that only this comparison reads, is missing or damaged, the replay goes on and still compares the decisions: `sameAsRecorded` and `recorded.toldOfRefusal` are `null`, `recorded.promptNotCompared` gives the reason, and `comparison.md` says that it is not known whether the prompt is the recorded one. A run that recorded no decisions, or decisions that this engine cannot read, still replays: `recorded.noDecisions` gives the reason, `recorded` names the last decider that the run launched, and nothing is compared. For a run that launched no decider, the fields of `recorded` for the worker and its spend are `null`. When this engine also cannot read the events after the first end of the decision phase, `recorded` counts only the deciders before it, and the reason says so.

`npm run replay-writer` runs a recorded run's writer again with this engine and the current roles, which is how [the review in the writer's words](docs/changes/2026-11-12-review-in-the-writers-words.design.md) measured the size, time and cost of the writer's answer on a real run (OQ1), and how a later change of the writer's prompt is measured against recorded runs. It reads a copy of the run's ledger up to the start of its explanation phase, builds the writer's task at the version `--version` names, 4, the run's own, or 6 for a run configured for 5 (by default the run's own for a run configured for 4 or a later one, and 4 for any other), in the language `--language` names, the run's by default, and launches one writer on the runtime named, in a clean checkout of the reviewed commit, with the settings of the run's recorded writer launch on the same runtime, or the policy of `--roles` otherwise. On each runtime the writer finds the directories of `tools.path` that the run recorded first on its `PATH`, and the log names them. It checks the answer as the explanation phase does, and writes into `--output`, which must be absent or empty, the prompt, the answer, and `facts.json` with the answer's size in bytes and in characters of text, the wall time, the cost and each part the checks would drop. At version 6, whose answer has the short texts of the form `requests`, it also writes `kept-answer.json`, the answer that the checks keep, in the shape that the evidence store of a run freezes, and `facts.json` has the failures of the language. The recorded checkpoint is only read. It calls a real model and costs real money; `--print-task` writes the prompt and launches nothing.

`npm run form-of` gives the posted review of a recorded run in the form that `--form` names, which is how [the review that gives requests](docs/changes/2026-12-22-review-that-gives-requests.requirements.md) (R20) compares its 2 forms on one run. It reads a copy of the ledger, as `publish` read the run for that post, and the files of the change from the patch that the run froze. It prints the recorded form and the given form, and for the body and each line comment its characters and its characters in view, which are those outside each fold. In the recorded form, it compares the places and the text with those of the post, and prints that they are the same, that the texts differ only in the marks of local paths, because the record does not hold the paths of the machine that posted, or the first difference. It then prints the texts, or with `--output` writes each one to a file. `--tree` names a clone with the commits of the change, which the form `report` links; without it, a commit in the reason of the core is code with no link in that form. The form `requests` does not show that reason. It needs an answer of the writer of version 6. A run with `requests` has it in its record, unless its writer gave no usable answer: the script then gives the review as it was posted and compares it with the post, or with `--answer` reads the file and compares nothing. For a run with `report`, `--answer` names the `kept-answer.json` of `npm run replay-writer`, and with none the script refuses that form. A run configured for version 4 or earlier of the writer's answer gets only the form `report`, because the replay cannot give it version 6. The script also refuses a kept answer whose `facts.json`, in the same directory, names another run, and one that names a finding the run did not rank, in its short texts too. It appends nothing, calls no model and reads no GitHub.

`npm run replay-assessor` asks a recorded run's assessor again in samples, which is how the gate of [the risk of a change](docs/changes/2026-12-03-risk-of-a-change.requirements.md) (R16) measures whether one change gets one grade. Each of the `--samples` workers is sent the prompt that the run's assessor was sent, as the evidence store froze it, rewritten only for the tree and the store of the replay, and its answer is held to the same checks. `--tree` must be a checkout of the reviewed commit that holds no change. The workers run with the model, effort, timeout and budget of the recorded launch on the same runtime, and with those of the policy of `--roles` on another. On each runtime they find the directories of `tools.path` that the run recorded first on their `PATH`, and the log names them. A sample that fails is recorded as failed and not asked again. Into `--output`, which must be absent or empty, it writes `samples.json` with every answer, its time and its cost, `summary.md` with how many answers gave each grade and each worst case, and `prompt.md`. The recorded checkpoint is only read. It calls real models and costs real money.

`npm run replay-valuer` runs the valuer on the record of a run of a pull request, which is how [the review value of a finding](docs/changes/2026-12-24-review-value-of-a-finding.requirements.md) (R14) measures how much 2 answers differ (M3) and gets the facts of runs that an earlier engine recorded. It reads a copy of the run's ledger up to its decisions, so the run needs no valuer of its own. It refuses a run with no decisions, a run of no pull request and a run that asks about none of its findings. It builds the task of the valuer as the explanation phase does, with the title and the description that the run froze, and with the prompt and the policy of `--roles`, this checkout's `roles/` by default. `--tree` must be a checkout of the reviewed commit that holds no change and has the commits of the run. Each of the `--samples` workers, 1 by default, gets the same task, and its answer is checked as the phase checks the answer of a last attempt. Into `--output`, which must be absent or empty, it writes `prompt.md`, for each sample `answer-<n>.json` as the valuer gave it and `values-<n>.json` after the checks, with each refused entry and its reason, and `samples.json` with the time and the cost of each sample. For each severity, `samples.json` also counts the findings whose review value differs between the answers, and the findings for which each fact differs. The recorded checkpoint is only read. It calls real models and costs real money.

`npm run value-of` prints one JSON object for a recorded run, from a copy of its ledger (R13 of the same change). `findings` gives each finding that the valuer got, with its severity, its decision, the verdict of each member, its facts or the reason of a refused entry, its response, the value from the facts, the value of a person and its demand. `removed` gives each finding that the fix of one of them removes. `asItIs` and `lowAsMinor` are 2 sets of counts: the critical and major requests, and for each approving policy the 7 conditions that `npm run approval-of` prints, with the number of the findings that prevent the approval. Each count is also given for each response. `asItIs` is the run as it is. In `lowAsMinor`, each finding whose facts give `low`, and each finding that its fix removes, counts as a minor finding, by the same code. `demandDiffers` marks a finding that the second set asks something else of, which the setting `findings.existing.minor` can cause. A value of a person changes no count. `--values` takes a `values-<n>.json` of `npm run replay-valuer` in place of the recorded answer, and is necessary for a run with no recorded answer. A run that asks about none of its findings is refused with and without `--values`, since no finding of it has a review value; `npm run approval-of` gives the conditions of an approval for it. `--table` takes a JSON file with `high` or `low` for each of the 12 cells of the table in [The review value of a finding](#the-review-value-of-a-finding), with the severity, the actionability and the action cost as the keys, as in `.major.removes["cited-lines"]`; the first 2 rules stay. A run that was continued into its fix pass is read as it was before that. It appends nothing and calls no model.

Never edit `dist/` by hand. See `AGENTS.md`.

## Installing

### Claude Code

The repository is its own plugin marketplace. In a Claude Code session:

```
/plugin marketplace add josephjang/deep-review
/plugin install deep-review@deep-review
```

The skill is then `/deep-review:deep-review`, and the autocomplete hints
what can follow it: a scope in words, `fix`, and paths. It runs the
bundled engine with `--runtime claude` on the scope the user named, or
with none named on the one `scope.default` names (the dirty worktree,
else the last commit), waits for it, and shows the report's path.
Before the run it runs `status`, and with no active run `config show`
with the same flags. It then starts the run as a background command,
without waiting for a reply, and only then writes its message, as the
last text of the turn: the `Scope:` line, the `budget.usd` line and
whether the run fixes, or for an active run, which the review resumes
with the scope and settings it recorded whatever the scope flags say,
that run's `Run`, `Scope:` and `Settings:` lines. A message in the
middle of a turn can land in the model's thinking, which a host may
hide. A user who sees a wrong scope stops the run; the skill stops the
background command, then abandons the stopped run before the corrected
request, so that request starts a new run. Asked to fix the findings,
it passes `--fix`, says in that message that the engine's workers will
edit the working tree, that it runs the check commands it chose from
the repository and that the run commits nothing, also when `--fix`
continues a finished read-only run, which starts its checks and fixes
at once, so the user can read it after they begin, and afterwards,
when the run went on into its fix pass, offers to commit the edits with
`deep-review commit`, after which it shows the top of the brief again
with `deep-review report`. When a run of `--pr` had no finding to fix
and ended with its read-only report, it says so and offers nothing to
commit. It ends
each turn with the result it relays, in the language the user writes.
Asked for more on one finding, it runs `report --finding <number>`; for
the whole result, `report --brief`; for what the run changed,
`report --fixes`; and for the statistics of the run, `report --stats`.
Asked to review a pull request, it passes `--pr`, and after such a
review, with or without `--fix`, it offers to post it; asked to post
it, and only then, it runs `publish` and shows the URL that it prints,
with no summary of the review. Asked for a run the
user cannot name, it runs `status --all`. Asked for a
configuration file, it writes it with `config init --repository`,
`--operator` or `--clone`. Asked why a run reviewed what it did, it
answers from that run's record, `status` for the active run and, for a
finished one, the `Settings:` line of the report's facts of the run and
the gaps its brief lists, since
`config show` says only what a run would take now. The skill's `allowed-tools` approves the
engine's own command with any of its arguments, and nothing else, in
the Bash tool and in the PowerShell tool alike, for the turn in which
the user invokes it, so the run starts without a permission prompt. Those arguments include `--check <kind>=<command>`
and `--executable <path>`, which run what they name; the skill passes
`--check` only for a command the user names. A later
turn, such as one that commits or answers, prompts again. Node 26 or
newer must be on the machine. The plugin carries no
version field on purpose, so `/plugin marketplace update deep-review`
follows the latest commit.

On Windows, when PowerShell 7 comes from the Microsoft Store, Claude Code
cannot check any command of its PowerShell tool ("malformed syntax ...
The command line is too long"), so each engine command asks for approval
despite the skill's `allowed-tools`. The fault is in Claude Code,
tracked in anthropics/claude-code#102430. The fix is to turn the
PowerShell tool off, so that Claude Code uses Git Bash, which needs Git
for Windows: add `"env": { "CLAUDE_CODE_USE_POWERSHELL_TOOL": "0" }` to
`~/.claude/settings.json`. To keep PowerShell instead, install
PowerShell 7 from the MSI or the zip and put its folder before
`%LOCALAPPDATA%\Microsoft\WindowsApps` on PATH. The plugin's
SessionStart hook (`deep-review hook session-start`) says the same once
at the start of a new session on such a machine, and nothing anywhere
else; the skill runs its commands with the Bash tool once the
PowerShell tool fails to check one.

From a local checkout, the same two steps take the checkout path instead of
the GitHub name, and the plugin then loads in place: edits under `dist/`
show up at the next session start or `/reload-plugins`.

### Codex

The repository is also a plugin marketplace for Codex. With Codex CLI 0.174.0, 2 commands at a terminal install the plugin:

```sh
codex plugin marketplace add josephjang/deep-review
codex plugin add deep-review@deep-review
```

Node 26 or newer and git must be on the machine: Codex clones the repository with git, and the skill runs the engine with Node. A version of Codex without the command `codex plugin` cannot install the plugin; update Codex. Codex clones the whole repository, with its sources, its tests and each committed bundle. When that clone is slow, `codex plugin marketplace add josephjang/deep-review --sparse .agents/plugins --sparse dist/codex` checks out only the 2 directories that the plugin needs.

The skill is then `$deep-review:deep-review`: Codex puts the name of a plugin before the name of each of its skills. Codex does not show the skill to the model, so it starts only when the user names it. It runs the bundled engine in the skill's directory with `--runtime codex`, after the same `status` and `config show` as in Claude Code, but it writes its message with the scope before the review, in the foreground of the turn, since Codex shows a message the model writes before a command. Codex reports no cost, so a Codex run has no budget and its report says so. Codex has no counterpart of the argument hint or of `allowed-tools`.

The installed copy follows the main branch. With Codex CLI 0.174.0, Codex updates it in 2 ways. When a session starts, also a session that resumes a conversation, Codex reads the last commit of the repository, and if that commit is new, it installs the plugin of that commit in the background; the next session loads the new copy. `codex plugin marketplace upgrade deep-review` does the same when the user asks. In each way, Codex replaces the installed copy when the commit is new, and no other command is necessary. When the update at the start of a session fails, Codex prints a warning that starts with `Codex could not update marketplace` and keeps the old installed copy.

`codex plugin list` shows the version of the installed copy. The build computes it from the files of the plugin: the version of the package, a `+`, and 12 characters of a digest, such as `0.0.0+6c687aadf50c`. 2 copies with the same files have the same version, and a copy that differs by one byte has another. The version has no order in time. The line `Engine:` of a report has the same form, but another value: it is the digest of the engine alone, and the version of the plugin also covers the skill text, the roles and the manifest.

The installed engine is `~/.codex/plugins/cache/deep-review/deep-review/<version>/skills/deep-review/engine/main.mjs`, under the Codex home that `CODEX_HOME` names when it is set. A command of a report that a person types at a terminal, such as the `answer` command in the section "About this run", runs that file, and its path names the version, so it tells which installed copy ran. An update removes the directory of the older version, so a command in an older report can name a directory that is gone. `deep-review report` writes the report again with the path of the engine that runs it.

A review takes many minutes, and an update can remove the engine of a run in progress. The run keeps its record, because its ledger is in the repository under review. A conversation that used the skill before the update still has the paths of the old copy, also when the update starts as that conversation resumes, so a later step of the run that needs the old engine fails and Node prints `Cannot find module`. Name `$deep-review:deep-review` again and ask for the same step: the skill then runs the engine of the new installed copy, which continues the run from its ledger. Until then, read the state of the run from what the engine prints, not from a status that the model gives from earlier in the conversation, which can be old. If the update changed a role, the new engine refuses the run and names 2 actions: run it with the roles of its start, with `--roles <dir>` and the directory `roles/` of deep-review at the commit of the start, or abandon it.

From a local checkout, `codex plugin marketplace add <path of the checkout>` and `codex plugin add deep-review@deep-review` install the plugin of the checkout. The installed copy is still a copy: a change of the checkout does not reach it, and `codex plugin marketplace upgrade` refuses a marketplace that is a local path. After `npm run build`, run `codex plugin add deep-review@deep-review` again to replace the installed copy.

`codex plugin remove deep-review@deep-review` removes the installed copy, and `codex plugin marketplace remove deep-review` removes the marketplace.

The measurements of this install used Codex CLI 0.174.0 on Linux. No run used Windows, macOS or the ChatGPT desktop app. `npm run smoke:codex-plugin` repeats the measurements of the install on a machine with Codex (see the section "Developing").

#### From the copied skill

Before the plugin, the install for Codex was a copy of `dist/codex` to `~/.agents/skills/deep-review`. A user who has that directory does 3 steps:

1. Install the plugin with the 2 commands above.
2. Delete the directory `~/.agents/skills/deep-review`.
3. Start a new session, and start the skill with `$deep-review:deep-review`.

Step 2 is necessary because Codex loads the copied skill and the skill of the plugin together. The copied skill keeps the name `$deep-review`, and it runs the engine in its own directory, which no update of the plugin changes, until it is deleted. After step 2, `$deep-review` names no skill: Codex selects a skill of a plugin only by its full name, so it gives the model no skill. The model can then look for the skill itself. In the measurement, the model said that it checks whether the skill is available, searched the disk, found the skill of the plugin, said that it found it and ran the installed engine. Nothing makes the model do this, so name the skill `$deep-review:deep-review`.

Do not copy the new `dist/codex` to `~/.agents/skills/deep-review`. It is a plugin now, so the copy gives a skill at a deeper path, and on top of an older copy it gives 2 skills with the name `deep-review`. In the measurement, with these 2 skills and the plugin, a typed `$deep-review` gave the model neither skill. The model searched the whole home directory for a file `SKILL.md`, and then used the skill of the plugin.

2 paths change for a program that reads them. In the repository, the skill moves from `dist/codex/` to `dist/codex/skills/deep-review/`. On the machine of a user, the engine moves from `~/.agents/skills/deep-review/engine/main.mjs` to the installed copy, `~/.codex/plugins/cache/deep-review/deep-review/<version>/skills/deep-review/engine/main.mjs`.
