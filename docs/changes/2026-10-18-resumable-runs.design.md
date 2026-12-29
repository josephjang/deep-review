# Technical Design: Resumable runs

Product part: [2026-10-18-resumable-runs.requirements.md](2026-10-18-resumable-runs.requirements.md).

## Summary

The design has one test and ten mechanisms. The test (R2) runs a fix run on the fakes in a child process. It stops the engine at a chosen point in a chosen way. Then it runs the same command again and compares the result with a run that had no stop. A preload in the child process stops the engine, so the engine has no hook for the test. The mechanisms close each point that the test or a run showed:

| Mechanism | What it does | Requirements |
|---|---|---|
| Old and current runs of a check | A run of a check is old when a later revision changed the state that its phase checks, and a baseline run never grows old. A phase that starts again after a stop runs again each kind whose last run of a cut attempt did not pass, and `check.ran@3` names the run that it replaces. | R3, R11, R15 |
| The start of a check | `check.started@1` records each start. After a check that a kill cut short, at once or at the next start of the phase, the engine writes back the files that it changed, after `tree.restored@1` records what was there. | R7 |
| A cut child | A check or a worker whose process ended with a kill mark is cut. A cut check has no result and runs again, and a cut worker is an interruption of its unit. | R4 |
| Attempts after a stop | A phase that starts again after a stop gives its units fresh attempts. | R5 |
| One append for the end of a worker | The end of a worker and its contribution are one append. | R6 |
| A guard for each child | A small guard process ends the tree of its child when the engine ends. | R8 |
| A prepared series of commits | `commit` appends `commits.prepared@1` before it moves the branch, and the next command completes or drops the series. | R9 |
| A bounded lost attempt | The revision of a lost attempt holds only its snapshots, its owned files and its claimed files. | R10 |
| A reopened fix pass | `fix.reopened@1` reopens a complete fix run that the budget stopped. | R11, R12, R13 |
| A usage limit | The Claude adapter knows the words of a usage limit. `attempt.failed@7` records the failure with the fault `limit`, and the phase blocks at once. | R14 |
| An awake clock | The timeout of a child counts only the time that the machine is awake. | R19 |

This design calls the continuation of R11 a reopened fix pass. It is apart from the continuation of a read-only run into the fix pass, which `fix.pinned` records.

## Non-Goals

### No native job object and no detector of stops

Node gives no way to create a Windows job object, and the engine cannot see its own `TerminateProcess`. The guard (R8) does the work of a job object. The kill mark (R4) is the part of a detector that the engine can see: how its child ended.

### No write back of a file outside the files that the run expects

After a cut check, the engine writes back only the files that the run expects (R7). A tracked file outside them, which the cut check changed, stays a stray file. For a check that a stop cut, this is as today. Before this change, a check that the engine killed at its timeout recorded such a write in its revision. Now that write stays a stray file too, as PD7 chose. The rerun of the check records it in its revision only when the rerun changes it again.

### No change to the continuation into the fix pass, to #44, or to the answer pass at the budget

`fix.pinned` is appended after the start lock is released (#44), and this design does not change it. The new event `fix.reopened` avoids that order (TD8). The answer pass keeps its block at the budget (TD8 of answers).

Superseded 2026-12-29: `fix.pinned` is now appended before the start lock is released ("Choosing the run" of `2026-10-10-fix-pass-continuation.design.md`).

## Context

All paths and symbols were verified at `97ecac0`.

### How the engine ends

`releaseOnExit` in `src/review/lock.ts` listens for SIGINT, SIGTERM, SIGHUP and SIGQUIT on POSIX, and for SIGINT, SIGBREAK and SIGHUP on Windows. It releases the lock and exits with 128 plus the number of the signal. The exit listener of `LiveProcesses` in `src/runtime/process.ts` then kills the process tree of each live worker and check: `taskkill /T /F` on Windows, and a SIGKILL of the process group on POSIX. A SIGKILL, a `TerminateProcess` or a crash of Node itself runs no listener, as the comment in `process.ts` says.

On POSIX, each child is detached, so it leads its own process group and lives after a SIGKILL of the engine. On Windows, libuv puts each child in a job object that ends it with the engine, but the descendants of the child leave that job. A test on Windows used a parent that started four children through `cmd.exe`, as `runCheck` does, and logged the end of each child. `taskkill /T /F` on the parent, three times, left no logged end, so a plain tree kill reaches each process before the parent can record anything.

The ledger of run `8dbe23ad` gives the times of #25, in UTC. The killed typecheck ended at 11:06:37.203 with exit code 143. The engine recorded it at 11:06:37.215. The resumed engine made its first record at 11:06:37.542. Thus the first engine stopped less than 0.34 seconds after the check ended. The stop of that run was a person's stop through the session that ran the engine, and it reached the check first.

A second test on Windows, on 2026-10-18, started a check as `runCheck` does and ended it in five ways. A check that failed by itself, `taskkill /F` on its process and `taskkill /T /F` on its shell each gave exit code 1. The `kill` of Git Bash on its process or on its shell gave 143. Thus the 143 of run `8dbe23ad` is the mark of the `kill` of Git Bash, and a kill with `taskkill` looks like a real failure.

### What a run appends, and what it does outside the ledger

The launcher in `src/runtime/launcher.ts` appends `worker.launched` before it spawns a worker, and `worker.finished` after the worker ends. The controller's `record` in `src/review/controller.ts` then appends the contribution of the worker in a second append (`contributionOf` in `src/review/phases.ts`). At the next start, `recordLostWorkers` records each worker that the ledger shows in flight as lost, with the edits of a lost fixer.

A check has no record of its start. `runDueCheck` in `controller.ts` takes a manifest of the tracked files (`prepareCheckManifest` in `src/review/snapshot.ts`) and runs the check. Then it appends `check.ran@2` with the revision of the check in one append.

`commit` in `src/review/commit.ts` builds the commits, moves the branch with `update-ref`, runs `git reset -q`, and appends `commits.created@1`. `refuse` in that file refuses a `HEAD` that is not the head of the run (`runHead` in `src/checkpoint/fix-state.ts`).

### Checks and their runs

`dueCheck` in `src/review/steps.ts` returns the first kind, in the order of the kinds, that has no run in the phase past `checksFloor`. Once `build` did not pass, the controller records each later kind as skipped. `checks` runs only after a revision of the fixes, and `repair-checks` runs when the repair has a target, even when the repair did not run. The reducer `checkRan` in `src/checkpoint/fix-fold.ts` refuses a second run of a kind past the floor. `checksFloor` in `fix-state.ts` gives the attempt at which the current answer pass opened `answer-checks`, and 0 for the other phases.

`failedAtBaseline` and `repairTargets` in `fix-state.ts`, the fixer's task in `phases.ts`, and `status` read the last run. The Checks table in `src/review/fix-report.ts` shows the last run of each kind in each phase. It has its own `failedAtBaseline`, which reads the first baseline run with `find` and counts `not-started` as a failure.

### Units and their attempts

A unit has two attempts (`maxAttempts` in `steps.ts`). `interrupted` treats a failure with the cause `lost` or `environment` as an interruption. Thus a unit with such a failure blocks with `worker-failed` and does not degrade. `phaseStarted` in `src/checkpoint/review-fold.ts` gives the units fresh attempts when a phase starts again after a block, not after a stop. `attempt.failed@6` has a `fault`, `unit` or `environment`, and the reducer accepts `environment` only in the fixes phase, for a lost claims directory.

`workerVerdict` in `launcher.ts` takes a worker that ended with a signal or an exit code other than 0 as failed. The Claude adapter in `src/runtime/claude.ts` takes a result with `is_error` true as failed. Its comment says that a usage limit arrives that way and counts against the unit (#40). On run `e21b026d`, the words were `You've hit your session limit`, a middle dot (U+00B7) and `resets 12:10pm (Asia/Seoul)`.

### The edits of a lost attempt

`attemptRevisionEvents` in `src/review/fix-events.ts` builds the revisions of a lost or failed attempt. Its paths are the paths that the snapshots name and each path that git reports as changed (`changedPaths`). It leaves out the files of other clusters, strays, leftovers and ignored files. Thus a change of a person to a file of the change, made while the engine was stopped, goes into the revision of the attempt.

### The scope of a command

`scopeRequestOf` in `src/cli.ts` gives the mode and the request that a command names. It refuses `--last-commit` on a tree with uncommitted changes and `--worktree` on a clean tree, with exit code 1. Its request is `{ paths }` for `--last-commit`, `--worktree` and no scope flag alike, so only its mode tells them apart. `--branch` gives a range from `review.base` to `HEAD` from their merge base.

`resolveScopeRequest` in `src/scope/capture.ts` resolves a request with no ref and no range by the state of the tree. Thus the edits of a fix run change what the same request resolves to. `scopeMismatch` in `src/scope/compare.ts` compares that resolution, so a fix run whose edits changed the tree does not match its own request.

### The budget, complete runs, and older engines

The spend can reach the run budget in the fixes or the repair. Then `budgetDegradations` in `steps.ts` names each unit that did not settle and has no worker in flight. The controller records each one as `unit.unattempted@1` with the cause `budget`, and the run goes on to its report. The planner plans the second round once each batch of the first round settled, answered or not attempted. On run `0d63437e`, the engine planned the second round and recorded its three batches as not attempted 8 milliseconds later. `repair-checks` then ran the failed build again on the same tree, for a repair that did not run.

A complete run is not resumable (`isResumable` in `controller.ts`), and `continuable` takes only a finished read-only run. The reducer of `limits.changed` refuses new limits after the report. The run budget in force is the flag of the invocation or the pinned budget (`limitsInForce`), so each resume names `--budget-usd` again. `pinFix` and `answerPass` move a phase out of `completed`, `degraded` or `skipped`, and each keeps the report that it replaces. `committedWords` in `fix-report.ts` calls each revision after a committed series a revision of an answer pass.

`listRuns` in `src/checkpoint/checkpoint.ts` passes over a run with an event kind or version that the engine does not declare. Each other failure of the fold throws, `InvalidHistoryError` too, and stops `review`, `status`, `abandon`, `answer` and `commit` in each worktree (`readableRuns` in `src/review/runs.ts`). Thus a reducer that accepts more at the same version stops each older engine.

### The ways that no run showed

A search of the code found these nine ways in which a stop can leave work undone or a record false. W3 was tested on Windows, and the other rows are from the code. Runs showed #25, #48 and #40, which the Problem of the product part gives.

| Way | What the stop leaves, and what the next command does | Requirement |
|---|---|---|
| W1 | A worker that a stop kills before the engine is `attempt.failed` with the fault `unit`. The unit has one attempt left, and a second failure degrades it. A unit that a stop leaves lost at its last attempt blocks the resumed run, and only one more command gives it its attempts again. | R4, R5 |
| W2 | On POSIX, after a SIGKILL, detached workers and checks continue. The resume records them as lost and reads their edits while they edit. | R8 |
| W3 | On Windows, after a `TerminateProcess` of the engine alone, its direct children stop, but their descendants continue. Late writes become drift or strays. | R8 |
| W4 | A check that writes files and that the engine did not record leaves a part of its writes. The next start of the phase blocks on drift. | R7 |
| W5 | A hard kill after `worker.finished` and before its contribution leaves a finished worker with no answer. The unit runs again, and the edits of a fixer are in no revision. | R6 |
| W6 | A kill after `commit` moved the branch and before `commits.created` leaves commits that the ledger does not hold. `commit` and `answer` then refuse. | R9 |
| W7 | An active run whose worktree a person removed refuses each review in another worktree. | Not handled: a person's change |
| W8 | A person edits the tree while the engine is down. The revision of a lost fixer takes the edits as its own, and `commit` commits them. | R10 |
| W9 | The timeout of a worker or a check can count the time that the machine slept. The engine then kills it at the wake and records a timeout. | R19: the timeout counts only the time that the machine is awake. The gate showed it on Windows. |

## Design

### The contract test (R1, R2)

A helper in `test/helpers/` runs `src/cli.ts review --fix` in a child process, on a repository that the helper makes, with the fake runtimes and the fake checks. The run has one worker at a time. Thus a stop meets the same workers in flight in each run, and they end in the same order.

The child loads a preload with `--import`. The preload wraps `Checkpoint.prototype.append` and stops the process after the append that the test names. A test names an append by the kind of its event and its unit, not by a count. The order of the appends of concurrent workers changes from one run to the next.

A point while a child runs is a point of its own kind. At an append, no child of that step runs yet: the launcher spawns a worker right after the append of `worker.launched`, and the engine starts a check right after `check.started`. Thus each fake writes a start marker with its pid, starts a grandchild, and waits for a release file.

The helper stops the engine when the marker appears, in each of the four ways. For the handled signal, the preload watches for the marker. After the stop, the helper writes the release file and starts the next command. In the run with no stop, the release file is there from the start.

The run holds each case that a way needs. The first attempt of one unit fails, so that a stop can meet a unit at its last attempt. One fake check rewrites a file that the run expects, as a formatter does, before it writes the file that marks its start. A stop at that check thus cuts a check after its first write. At one point while a fixer runs, the helper also edits another file of the change, as a person does (W8). It does this after the stop and before the next command.

The helper stops the engine in four ways. For a handled signal, the preload emits SIGINT in the process, which runs the path of `releaseOnExit` on each platform. For a hard kill of the engine alone, the helper calls `process.kill` with SIGKILL on the engine's pid, which is `TerminateProcess` on Windows. For a hard kill of the tree, it runs `taskkill /T /F` on Windows and a SIGKILL of the process group on POSIX.

For a kill of a child before the engine, the fake writes its pid in the file that marks its start. The helper ends that pid with a kill mark: SIGTERM on POSIX, and the `kill` of Git Bash on Windows, which the suite finds from `git --exec-path`. The engine records the end of the child. The preload then stops the engine at its next append that launches a worker, starts a check or finishes a phase. Then the helper kills the engine alone as above.

This is the order of run `8dbe23ad`, and only this way can show #25 and W1. On that run, the engine recorded the end of each check 12 to 19 milliseconds after the check ended. The phase finished 5 milliseconds after its last record. Thus the engine of today makes the failure final before its next step. The stop at that step lets it do so in each run.

The first design waited 100 milliseconds after the kill of the child. Under the load of the suite, the engine then went one or two steps further in some runs. Thus one point gave different results from one run to the next. The stop at the next step gives the same result in each run.

The helper then runs the same command again with no preload, until the run writes its report or blocks. It checks R1 against a run of the same repository with no stop, in four parts, and it checks R8 in a fifth.

First, the second command exits as the run with no stop exits, with no added flag. Second, no worker that settled before the stop is launched again. The next command launches one more time each unit that was in flight when the engine ended.

Third, nothing is false. Each current run of a check has the outcome of the run with no stop. A failure of a worker that the stop killed costs its unit nothing: the unit does not degrade, and it gets its two attempts again at the next command. No revision holds a file that its unit did not touch.

Fourth, the report holds the same findings, decisions, fixes, check results, changed files and patches as the report of the run with no stop. The comparison leaves out what a resume changes by its nature: times, durations, paths of the evidence, run ids and the lines of R15. It also leaves out the Statistics table, the spend, the workers with no reported cost and the count of the checks of the tree.

The comparison also leaves out how the patches split the edits of a fixer that the stop cut. The revision of its unfinished attempt holds what it edited (R20 of the fix pass). Thus the fixer of the next attempt can have no revision of its own. The test compares the patches by what they change in each file. It leaves out the notes that name the patches of a finding and the list of the patches. It also leaves out the name of the attempt in Changed files.

The test compares the lines of Limitations as a set, because some of them follow the order in which the workers ended.

Fifth, no process that the stopped engine started is alive a short time after the stop (R8). The helper reads the pids from the start markers before it writes the release file, and then it ends each process that is still alive.

The suite runs a fixed set of points. They are the first and the last append of each phase, and the launch and the end of a worker and of a check. They are also the record of a revision, the write of the report before its record, and `commit` before and after it moves the branch. The point after the record of the report is not in the set, because the run is complete there (Risks of the product part). A script, `npm run resume-test`, runs each append of the run in the first three ways. It runs each child of the run in each of the four ways.

CI runs the suite on three systems, and the gate runs the script. The marks of the known failures are kept for each system, because some ways show on one system only: W2 on POSIX, and W3 on Windows.

### Old and current runs of a check (R3, R11)

A run of a check checks the tree of its time. Each checks phase checks one state of the fix pass. A later revision makes a run old only when it changes the state that its phase checks. A revision by a check makes no run old, because a check that writes files records its own writes as part of its run. The fold keeps the ledger order of each run and each revision, so each reader can tell an old run from a current one.

| Phase | A later revision that makes its runs old | When it runs each kind again in a later attempt |
|---|---|---|
| `baseline-checks` | None. A baseline run checks the tree before each edit, and it stays the baseline. | Never for an old run. Only R3 below. |
| `checks` | A revision of the fixes or of an answer pass. | In a reopened run, when its last runs are old. |
| `repair-checks` | A revision of the fixes, of the repair or of an answer pass. | In a reopened run, when a revision of the repair came after its last runs. |
| `answer-checks` | A revision of the fixes or of the repair. Each answer pass that revised the tree also runs each check once again (`checksFloor`). | As today: once for each answer pass that revised the tree. |

A phase whose last runs are old has no current run of a kind. Thus it runs each kind again, and the reducer accepts the new runs as first runs. No floor moves at `fix.reopened` (TD3). `checks` still runs only after a revision of the fixes, and `repair-checks` now runs only after a revision of the repair. The Checks table marks a column whose last runs are old with "(an earlier tree)", and its notes name the edit that came after. Thus the "After answers" column of a run that reopened after an answer pass says that a later fix changed the tree.

On 2026-10-19, the author chose that the "After the fixes" column takes no mark for an answer pass. The "After answers" column shows that tree.

R3 is a separate rule, for a stop in the middle of a phase. The fold keeps the last finished attempt of each checks phase. A cut attempt is an attempt after it and before the current attempt, with no `phase.finished`. The current attempt is never a cut attempt, so a check that fails in it does not run again by R3.

`dueCheck` returns the first kind, in the order of the kinds, with a command and one of four states. The kind has no current run. Its last current run did not pass and is from a cut attempt (R3). Its last current run is cut (R4). Or its last current run is its first timeout in the current attempt (R7).

The skip rule reads the last current run of `build`. Thus a `build` that runs again runs first, and the kinds after it read its new outcome. A run from a completed attempt never runs again by R3.

Each reader reads the last current run of its phase: `dueCheck`, the reducer, `repairTargets`, the Checks table and `status`. `failedAtBaseline` and the task of a fixer read the last baseline run, which never grows old. Thus `repairTargets` reads the last baseline run and the last current run of `checks`. The own `failedAtBaseline` of the Checks table goes, and the table reads the same last baseline run, with its mark for `not-started` as today. The notes under the table read the current runs, so a phase with no current run says why it did not run.

### The record of a check: `check.started@1` and `check.ran@3` (R3, R7, R15)

`runDueCheck` appends `check.started@1` with the phase, the attempt, the kind and the command before it starts the check. The reducer refuses a start of a kind that is not due. `check.ran@3` is `check.ran@2` with one more field, `replaces`. It is null for the first current run of a kind. Else it holds the attempt and the outcome of the run that it replaces.

The reducer folds version 3 with three rules. With `replaces` null, the kind has no current run in the phase. With `replaces` set, it names the last current run of the kind by its attempt and its outcome, and one of three cases holds. In the first, that run did not pass and is from a cut attempt (R3). In the second, that run is cut (R4). In the third, it is the first timeout of the kind in the current attempt (R7).

The fold keeps, with the new run, the place of the run that it replaces among the runs of its phase. Thus the report reads the run that the fold matched, and it does not search for that run again.

A version 3 run that ran has a start of the same kind in the same attempt, with no run after that start. A skipped run has no start, because nothing ran. Versions 1 and 2 keep their rule: the kind has no current run, and no start is necessary.

Before a rerun, `runDueCheck` logs `check typecheck (baseline-checks): running again; attempt 1 failed in 4.4 s before the phase started again`. Each new fix run records its checks with `check.ran@3`, so an older engine passes over each new fix run (R16).

### A check that a stop cut (R7)

A cut check is a `check.started` with no `check.ran` after it in the same attempt, or a `check.ran` with the outcome `cut`. When a checks phase starts again, the planner first looks in the earlier attempt for a check that a kill cut short: a cut check, or a run that timed out. Sometimes one exists, and the start check of the tree finds drift only in files that the run expects. The planner then returns a new step, `restore-tree`, instead of the block. Drift of `HEAD` or of a file outside the run's files still blocks, as today.

In the same attempt, the planner cannot compare the tree, because it reads only the ledger. Thus the controller does the work in the step that ran the check, after a run that a kill cut short. It compares the files that the run expects and freezes each one that differs. It appends `tree.restored@1` with `check.ran@3` in one append, with an empty list when nothing differs. Then it writes the expected bytes and checks the tree again. The planner reads the record, so the rerun or the next kind comes next, and nothing repeats.

`dueCheck` also returns a kind whose last current run is its first timeout in the attempt, so the kind runs again. Its rerun names the timeout in `replaces`. A second timeout of the kind in the attempt is its result, as the readers take a timeout today.

For `restore-tree`, the controller freezes the bytes of each drifted file as evidence, or records that the file is absent. It then appends `tree.restored@1`, with the phase, the attempt, the cut check, and each file with its frozen bytes and its expected state. Then it writes the expected bytes, and it checks the tree again. It records that check as `worktree.checked@6`, whose new moment `restored` follows a write back.

Sometimes a write of a file can lose bytes, or it cannot succeed. Then the write back leaves the file as the tree holds it, and it logs the file with the reason.

The reason can be one of four. The bytes of the file in the tree, or its expected bytes, were too large to keep. A directory is where the file must be. A file is where a parent directory must be. Or the write fails.

The check after the write back then finds that the file drifted, and the run blocks. The blocker names the file.

A stop between the append and the writes is safe, because the next start finds the drift and the record, and it writes again. The drift rule of the planner reads only the checks of the tree after the last `tree.restored` of the attempt. Thus a drift that a write back resolved does not block. The log names each file and where its earlier bytes are. Then R3 runs the cut check again, because it has no current run.

### The outcome `cut` (R4)

`endedByKill` in `src/runtime/kill-marks.ts`, a pure module that the spawn code, the fold and the report all import, holds the one list of kill marks: a signal, or the exit code 129, 130, 131, 137, 143 or 3221225786. `checkOutcomeOf` gives `cut` for a check that exited with a mark, and `check.ran@3` permits that outcome. A check that the engine killed at its timeout stays `timeout`, because its process result is `killed`, not `exited`. Under the guard of R8, the exit code and the signal come from the result file of the guard. A guard with no result file is a mark too.

`dueCheck` treats a cut run as a run with no result. Thus the kind is due again, its rerun names the cut run in `replaces`, and a phase does not finish while a kind is cut. `runDueCheck` records the second cut of a kind in one attempt as `failed`, with an error that names both marks. It records no revision for a run that a kill ended, and it reads that from the process result, not from the recorded outcome. A kill mark, a guard with no result file and the engine's own kill at the timeout each end a run so. Thus a second cut, which the run records as `failed`, records no revision either, and the write back of R7 follows it.

No reader of the last current run then sees `cut` as a result: `failedAtBaseline`, `repairTargets`, the task of a fixer and the Checks table. The log says `check typecheck (baseline-checks): cut by exit code 143, a kill mark; it runs again`.

For a worker, `workerVerdict` in `src/runtime/launcher.ts` reads the mark right after its checks for a worker that did not start or ran past its timeout. It gives such a worker the outcome `failed`, so `worker.finished` does not change, and the receipt gets the cause `cut`. `contributionOf` then records `attempt.failed@7` with the fault `cut`, a new fault of that version. The fold counts it as an interruption, as a lost worker. It uses an attempt, and `exhaustedOutcome` blocks a unit with a cut among its failures and never degrades it.

The planner launches a unit with an attempt left again at once, as after each failure. A cut does not block the phase at once, as the limit of R14 does.

### Attempts after a stop (R5)

`phaseStarted` gives the units of a phase fresh attempts when the phase was `running`, as it does when the phase was `blocked`. A phase is `running` at a start only when an earlier engine stopped while the phase ran. A unit keeps each answer that it gave, and a degraded unit stays degraded. The event does not change, so this is not a new version. An older engine that folds the same ledger only keeps more failures, and it refuses nothing.

A phase can be blocked by `worker-failed` with a failure of the fault `limit` among its units. Then `phaseStarted` first keeps the phase, the attempt and the detail of the blocker in `limitBlocks`. It keeps them because the fresh attempts clear the failure, and the start clears the blocker. The report and `status` name each such block (R15).

### The end of a worker and its contribution in one append (R6)

`runWorker` in the launcher appends `worker.finished` as today, if its caller does not ask for the payload of the finish instead. Only the controller asks. Thus the replay in `src/replay/run.ts`, `scripts/smoke-runtime.ts` and the helpers of the tests do not change. The controller's `record` appends the finish and the contribution in one append.

`record` appends the finish alone in two cases. One is an answer that it sets aside, because the tree of a phase that only reads drifted. The worker is then not lost at the next start, and its cost stays counted. The other is a contribution that it cannot build, or that the fold refuses, and then it throws, as today's two appends end. A worker that the ledger shows as launched and not finished is lost at the next start, as today.

The cost of a worker thus reaches the ledger only in `record`, and the budget check before a launch reads the ledger alone. Thus `recordSettled` in the controller records the first worker that settles. Then it records each other worker that settled at the same time, before the planner plans the next step. If it did not, the spend that the next launch checks can omit a worker that settled with the one that it recorded.

### Each child ends with the engine (R8)

`runProcess` starts each worker and each check through a guard: `node <engine entry> guard <request file>`. The engine writes the request file beside the output files of the child. The file holds the command, its arguments and how Windows quotes them. It also holds the directory and the file of standard input. The environment of the child is the environment of the guard, so no secret of the environment goes to disk.

The engine opens the output files, as it does today. It gives them to the guard as its own standard output and error, which the child inherits. Thus an error of the guard itself lands in the standard error of the child too. On Windows, the guard is detached, so it leaves the job object of libuv. On POSIX, it leads the process group of the child, as the child does today.

`runProcess` finds the engine entry from where its own module lies: in the bundle that is `main.mjs`, and in the sources `src/cli.ts`. Thus no caller passes it, and a test that calls `runProcess` runs the real guard.

The guard starts the child and waits for it. It holds a pipe from the engine on its standard input. When the pipe closes before the child ends, the engine ended, so the guard kills the child's tree: `taskkill /T /F` on Windows, a SIGKILL of the group on POSIX. Then it exits.

When the child ends, or when it cannot start, the guard writes a result file in its directory. The file holds the termination, `exited` or `not-started`, with the exit code, the signal and the error of a spawn that failed. The engine reads the end of the child from that file, not from the exit of the guard. Thus a spawn that fails stays `not-started`, as today.

When the child starts, the guard writes the time in a start file beside the result. The engine counts the timeout from that time. Before the guard, it counted the timeout from the spawn of the child. Thus the time that the guard takes to start does not go into the timeout of the child. When the timeout ends before the guard wrote the file, the engine waits for it. A guard that wrote none a whole timeout past the deadline is killed as it stands.

A child can leave processes behind when it ends, such as the grandchild of a check that a kill ended. On Windows, the guard then exits with the child's exit code, and nothing ends what the child left: the descendants of the child leave the job of the guard, and once the child is gone no handle reaches them (Risks & Migration). On POSIX, the guard then ends its process group with SIGKILL, and it ends with the group. The first CI run of this change showed the gap: on Linux and macOS, the grandchild of a killed child outlived the engine.

A guard that ends with no result file, when the engine did not kill it at the timeout, was killed from outside. The engine then records the run as cut (R4), with a null exit code and signal. Its error says that no result came. On POSIX, it first kills the process group of the guard, so that a child that the guard left does not run beside the rerun. On Windows, the descendants of the child leave the job of the guard, and nothing reaches them (Risks & Migration). The engine still owns the timeout: it kills the tree of the guard, which holds the tree of the child.

The guard is the same file as the engine, so the build ships nothing more. `src/cli.ts` dispatches `guard` before it loads its other modules, so a guard starts in a fraction of a second, in the tests too. On Windows, a stop that kills the whole tree also kills the guard, and that case needs no guard. On POSIX, the guard leads a group of its own, which a kill of the engine's group does not reach. A stop that kills the engine alone, or the engine's group on POSIX, leaves the guard, which ends the child at once.

On Windows, a detached guard has no console. A Ctrl-C in the console of the engine thus reaches the engine alone, while today it reaches each child too. The engine then ends the tree of each guard, as at each end that it handles. Thus that Ctrl-C ends no child before the engine, and no check records a failure from it.

### A timeout counts only the time that the machine is awake (R19)

`runProcess` in `process.ts` counts the timeout of each child on an awake clock, `awakeClock` in `src/runtime/awake-clock.ts`. The clock reads the wall clock, and it has a tick each 10 seconds, which does not keep the engine alive. Two ticks can be more than 70 seconds apart. Then the machine slept, or the engine did not run, for the time past 10 seconds, and the clock leaves that time out. A read of the clock between two ticks does the same check. Thus the order of the timers at a wake does not change the result.

The deadline of a child is its start on the awake clock plus its timeout. The guard writes the start of the child in wall time, and the engine changes it to awake time when it first reads it. At each timer, the engine gets the time that is left on the awake clock, and it sets the timer again for that time. Thus after a sleep, a child has the time that it had before the sleep.

The limit of 70 seconds is above the longest wait of the engine itself, a call of git, which `gitTimeoutMs` stops at 60 seconds. A longer pause of the engine counts as a sleep, and a child then gets more time than its timeout. The design accepts this, because only a machine that does not run the engine makes such a pause. A wall clock that moves forward is a gap too, and a wall clock that moves back counts as no time.

### `commit` records its series first (R9)

`commit` appends `commits.prepared@1`, with the head that it starts from, the head that it makes and each commit, before it moves the branch. After `update-ref` and `git reset -q`, it appends `commits.created@1`, as today. The fold keeps a prepared series with no `commits.created` as open, and `runHead` does not move for it.

Each command that reads `runHead` first settles an open series: `commit`, `answer`, and a `review --fix` that reopens the run. If `HEAD` is at the head that the series makes, the command runs `git reset -q` and appends `commits.created@1`. The reset unstages each staged path that no commit of the series holds, and it leaves the path as it is in the tree. The command names each such path, as `commit` does for a series that it completes itself. If `HEAD` is at the head that it starts from, the command appends `commits.dropped@1`, and the series can be built again. If `HEAD` is at another commit, the command refuses, and it names both heads.

### A lost attempt records only its own work (R10)

`recordLostWorkers` asks `attemptRevisionEvents` for the narrow paths of a lost worker. For a lost worker, it no longer adds each path that git reports as changed. A snapshot names each path that changed after the launch and each path that the run expects. Thus the snapshot alone does not bound the work of the worker.

Each revision from a snapshot stays as it is, because a snapshot holds what the worker wrote while it ran. The revision of what the tree holds after the last snapshot takes only three kinds of file. These are the files that its unit owned, the files that its unit claimed and the files that a snapshot showed it changed. A change outside these files stays in the tree. The next check of the tree then finds it as a drift, for a file that the run expects, or as a stray file.

The first rule took the paths that the snapshots name. The contract test showed that this rule takes the edit of a person in a file of the change that no unit owned.

A worker that failed while the engine lived keeps the paths of today. Its edit of a file that it did not claim is still attributed as git reports it (R5 and PD9 of commit series integrity). The edit of a person while the engine is down meets only a lost worker. On 2026-10-19, the author chose to narrow the paths for a lost worker only.

### The reopened fix pass (R11, R12, R13)

#### How the command finds the run

The scope source of `review` gives the mode and the request that the command names. It gives them before the check of the tree that `scopeRequestOf` makes for `--last-commit` and `--worktree`. `openRun` compares them with each complete fix run of the worktree that has a unit not attempted because of the budget, newest first. It does this when the command has `--fix`, no `--fresh` and no active run. It tries this before the continuation of a read-only run into the fix pass (`continuable`), so a fix run that the budget stopped comes first.

The mode and the request are those that `scopeRequestOf` resolves from the flags and from `scope.default`, before its check of the tree. A `last-commit` or `worktree` mode matches a run of that mode. The mode `auto` matches a run of either mode whose request has no ref and no range. A ref or a range, with `--branch` among them, matches a run with the same request. The paths must be equal after the normalization of the capture. The check of the tree runs only when no such run matches, before a new run or a read-only continuation, as today.

When a run matches, `openRun` takes the run lock and folds the run again, as it does for a continuation. Then it reads the open series of commits of the run (R9). When `HEAD` is at the head that an open series makes, the reopen completes the series in its own append. When `HEAD` is at the head that the series starts from, the reopen drops the series in the same way.

Then `findDrift` in `src/review/drift.ts` decides the next step, against the head that the settled series gives. `HEAD` can be away from that head, or a file that the run expects can differ from what the run recorded. Then the command goes on to a new run (R12), and it leaves an open series for `commit` to settle. Its log names the run and each file or `HEAD` that moved.

When the tree is where the run left it, `openRun` holds the run as a continuation is held. It checks the runtime (`refuseOtherRuntime`) and the spend against the budget in force. It also checks the roles digest and the executable, with `resumePinned` and the use `continue`, whose way out is `--fresh`. When the budget in force is not above the spend, `openRun` refuses with exit code 2 (R12):

`run 0d63437e stopped its fix pass at the run budget: spent 61.16 USD of the 60.00 USD run budget; run the command again with --budget-usd above 61.16 to continue it, or with --fresh to review the change again in a new run`

When each check passes, `openRun` appends `fix.reopened@1`, `limits.changed@1` and the event that settles an open series in one append. It does this under the start lock and the run lock (TD8). The run is then active, and `runReview` resumes it as a found run. A refusal appends nothing, the settle of a series too, so the series stays open for the next command. A later resume of the reopened run names `--budget-usd` again, as each resume does today. Without it, the pinned budget applies, and the planner records the listed units as not attempted again.

#### The event and the fold

`fix.reopened@1` has one field, `units`: each unit as its phase, `fixes` or `repair`, and its key. The reducer refuses the event if the run is not active with its report written, or if the run does not fix. Each listed unit must be not attempted because of the budget, and the list must hold each such unit of the run one time. The list must not be empty.

The reducer removes each listed unit from `notAttempted`, so the unit can launch again, and the failures of the unit stay. It keeps the event with its time, its units and the report that it replaces. It sets the report to null. It sets `checks`, `repair`, `repair-checks` and `report` to `pending` at their attempts, and `fixes` too when a unit of the fixes is listed. `checks` opens again in each case, because an answer pass can revise the tree after its last runs.

With `fix.pinned` and `answer.pass`, this is the third reducer that moves a phase out of `completed`, `degraded` or `skipped`. `limits.changed` after it is accepted, because the report is null.

#### The planner in a reopened run

Each unit that `fix.reopened` lists is not settled, so `launchableUnit` lets it launch, within the order of its cluster. A unit that answered or that failed twice stays settled, so nothing launches it again. The read-only phases are completed, so no worker of them launches.

The planner plans the second round only when each batch of the first round settled and none is not attempted because of the budget (PD13). A batch of the second round does not launch while a batch of the first round did not settle. Today this holds because the second round is planned after the first round. The new rule keeps it for a run that an older engine planned.

`checks`, `repair` and `repair-checks` then follow the rules of the old and current runs. The repair unit launches when `repairTargets` names a kind and the unit did not settle. The answer phases are `completed` or `skipped`, so they do not run again. Figure 1 shows the flow of a reopened run.

```mermaid
flowchart TB
    A["Complete fix run: units not attempted because of the budget"] -->|"review --fix: same scope, tree as the run left it, budget above the spend"| B["fix.reopened@1 and limits.changed@1 in one append"]
    B --> C{"Did the budget stop a batch of the fixes?"}
    C -->|yes| D["fixes: the batches that the budget did not launch, then the second round when the first round is whole"]
    C -->|no| E
    D --> E{"Did a worker revise the tree after the last runs of checks?"}
    E -->|yes| F["checks: each kind again"]
    E -->|no| G
    F --> G{"Does a check fail after the fixes, and did the repair not settle?"}
    G -->|yes| H["repair, then repair-checks if the repair changed the tree"]
    G -->|no| R["report, which replaces the earlier report"]
    H --> R
```

Figure 1. A reopened run does only the work that the budget left. The earlier runs of a checks phase stay current when no worker revised the tree after them.

#### Answers in a reopened batch

`answeredFor` in `phases.ts` gives a fixer only an answer that still needs an edit. An answer pass can apply an answer to a finding of a batch that the budget did not launch. A reopened batch then gets that answer too, with the note that the tree holds it. The fixer then answers `already-applied` and keeps the edit of the answer pass. `withApplied` in `src/checkpoint/answer-state.ts` changes nothing for an answer that is already applied.

### The usage limit (R14)

The Claude adapter returns a new kind of decoded result, `limit`, for a result with `is_error` true. That result has text that names a usage limit or a session limit. It keeps the text, with the time of the reset. `workerVerdict` gives such a worker the outcome `failed`, so `worker.finished` does not change, and the receipt gets the cause `limit`. `contributionOf` then records `attempt.failed@7` with the fault `limit` and the reason, and it keeps the edits of a failed fixer as today.

`attempt.failed@7` is version 6 with two more faults: `cut` (R4) and `limit` (R14). The fault `environment` stays as it is, in its phase: an attempt of the fixes whose claims directory was removed.

The planner blocks the phase at the first failure with the fault `limit`, after the workers in flight end. This rule comes before the rule for a unit out of attempts. The blocker is `worker-failed`, and `workerFailedBlocker` gets its own words for `limit` and for `cut`: the detail names the limit and the reset, or the kill mark. Its action is the action of today, except for the survey of a fix run.

For the survey of a fix run, a block for the limit takes the general action of `worker-failed`. It does not take the action that says the run can go on without the survey when flags give each kind. The survey reads only that action as a survey that failed. Thus, after the reset, flags that give each kind make the survey run again, and no unit degrades because of the limit. The next start of the phase gives fresh attempts (R5 and the rule after a block). The words that the adapter knows are in one list beside the adapter, and a test pins them with the text of run `e21b026d`.

### The record of a stop (R15)

The Limitations section of the report gets one line for each case of this table. The examples are invented.

| Case | Line |
|---|---|
| A check that ran again | `- Ran again after a stop: typecheck in baseline-checks, failed in 4.4 s at attempt 1, passed in 3.1 s at attempt 2.` |
| A cut check | `- Cut by a stop: test in baseline-checks at attempt 1, with no end on record.` |
| A check that ended with a kill mark | `- Cut: typecheck in baseline-checks ended with exit code 143, a kill mark, and ran again: passed in 3.1 s.` |
| A check whose guard left no result | `- Cut: test in checks ended with no result from its guard, and ran again: passed in 5.2 min.` |
| A worker that ended with a kill mark | `- Cut: the worker of finder REMOVALS ended with exit code 143, a kill mark, and ran again.` |
| A worker that a stop of the engine lost | `- Lost with the engine: the worker of fixer fixes:c3-1, and ran again; its edits are in a revision of its unfinished attempt.` |
| A block for the usage limit that the run resumed after | `- Usage limit: fixes blocked at attempt 1, and the run resumed after it: the fixer worker for fixes:c1-1 stopped at the provider's usage limit: Claude Code reported a usage limit of the provider, which resets 12:10pm (Asia/Seoul): You've hit your session limit.` |
| A file that the engine wrote back | `- Written back after a cut check: src/a.ts; the bytes before are at <path>.` |
| A file written back after a timeout | `- Written back after build timed out: dist/claude/engine/main.mjs; the bytes before are at <path>.` |
| A file the write back left, its bytes too large to keep | `- Not written back after a cut check: assets/model.bin; its bytes in the tree were too large to keep.` |
| A check that ran again after a timeout | `- Ran again after a timeout: test in checks timed out after 20 min at its first run, and passed in 5.2 min at its second.` |
| A fix pass that the budget stopped | `- The run budget stopped the fix pass: 3 batches and the repair did not start. node "<engine>" review --repo "<worktree>" --runtime claude --last-commit --fix --budget-usd 62 continues it and reviews nothing again.` |

The command in the last line comes from the run. It names the entry of the engine, as the answer command of the report does (R9 of the skill surface corrections). It also names the run's worktree with `--repo`, the runtime, the scope flags and the paths of the run's request, and `--budget-usd` above the spend. Only a command over the run's worktree reopens the run. The linked worktrees of a repository share the checkpoint, so `status` can print the line in another worktree. With `--repo`, the command reopens the run from each directory.

The command names `--roles` too, when the run did not use the default roles. In a run whose first round the budget stopped, the fate of a finding that the first round blocked says `Second round not planned: the run budget stopped the first round`.

Revised 2026-12-20: for both runtimes, the line of the table for a block at a limit now starts with `Limit of the provider:`. Its detail says `stopped at a limit of the provider` (R4 of [the proposal for the limits of Codex](2026-12-20-codex-limits.md)).

After `fix.reopened`, the header gets one line, as an answer pass does: `Reopened: the fix pass past the run budget on <time>, after the report at <path>`. A run that reopened more than one time names the last one and the count. The Changed files section names the phase of each revision after a committed series: the reopened fix pass, or an answer pass. `committedWords` and the comment of `whyNotCommittable` in `commit.ts` change with it.

The line of the run budget in Limitations names the spend that the budget check counted when it is not the reported spend. The check counts a worker that reported no cost at its per-worker cap, and it leaves out a worker lost with an earlier engine. An example: `- Run budget: 55.00 USD, checked before every launch; spent 42.78 USD; the budget check counted 66.78 USD, counting 3 workers that reported no cost at their per-worker caps.` In the gate, the report of a run that the budget stopped said `spent 42.78 USD` of 55 USD, so the stop did not look necessary. On 2026-10-19, the author chose to name both amounts, as `status` does.

`status` gives the same facts and an open or dropped series of commits. For a complete run that the budget stopped, it names the command that continues it. At the end of such a run, after the line of the report, the controller logs that command too.

### Skills and README (R17)

Step 3 of the Claude Code skill already says to run the same command again after an interruption. It gets two sentences. A fix run that the budget stopped continues with the same command and a higher `--budget-usd`, with no new review. A run that a usage limit blocked resumes with the same command after the reset that the blocker names. Step 4 tells the model to show the stderr line about the budget as printed and to offer that command.

The Codex skill does not get these lines, because Codex reports no cost and this design knows no limit of Codex. The test that keeps the two skills one text lists the new lines as lines of the Claude Code skill only. The README gets a section that states the contract of R1, the budget case for runtimes that report cost, and the limit of Claude Code.

Revised 2026-12-20: the sentence about a limit gets new words and moves to step 7 of the Claude Code skill. It is a line of the Codex skill too. The README names the limits of both runtimes (R5, R6 and D8 of [the proposal for the limits of Codex](2026-12-20-codex-limits.md)).

### Golden fixture (R16)

The registry gets `check.started@1`, `check.ran@3`, `tree.restored@1`, `worktree.checked@6`, `attempt.failed@7`, `fix.reopened@1`, `commits.prepared@1` and `commits.dropped@1`. One commit adds all of them with their reducers and the new fixture, `schema-1-13`, made with `npm run golden -- --output test/fixtures/checkpoints/schema-1-13`. The same commit changes `phaseStarted` (R5). The golden script re-enters a phase that a stop cut while it ran, so the fixture pins that rule too. A later step that changes what the fold gives for the golden run writes `schema-1-13` again, before the merge.

The fixtures from `schema-1-01` to `schema-1-12` stay, and each must still fold. An older engine passes over each run that holds one of these, as `listRuns` does for each version that it does not declare.

### Steps of the work (PD15)

Each step is its own commits, with its tests, and `npm run check` passes after each step. A step that closes a point removes its mark of a known failure from the test of step 1. The test then shows each closed point from then on.

| Step | Work | Requirements |
|---|---|---|
| 1 | The contract test with its fixed set of points and the script, on the engine as it is. Each point that fails is marked as a known failure with the requirement that closes it, which gives the baseline of the metric. A requirement for a way that no run showed leaves the proposal by an amendment before its step when no point shows its way (PD1). | R1, R2 |
| 2 | The ledger: each new event kind and version, its reducer, and `schema-1-13`. | R16 |
| 3 | Checks: old and current runs, the rerun and its record, `check.started`, and the write back. | R3, R7 |
| 4 | Failures and attempts: the outcome `cut` with its write back, the fresh attempts, and one append for the end of a worker. | R4, R5, R6 |
| 5 | Children: the guard. | R8 |
| 6 | Commits and lost attempts. | R9, R10 |
| 7 | The budget: the reopened fix pass. | R11, R12, R13 |
| 8 | The usage limit. | R14 |
| 9 | The record, the skills and the README, and the comments that the change makes false. | R15, R17 |
| 10 | The gate. | R18 |

The comments of step 9 are these. `checkOutcomeOf` in `run.ts` and the decoder in `claude.ts` link #25 and #40 as behavior of today. `contributionOf` in `phases.ts` says that a usage limit counts against the unit. The comments in `review-fold.ts`, `fix-fold.ts` and `answer-fold.ts` say that two reducers move phases. And `whyNotCommittable` in `commit.ts` says that a later series is an answer pass's.

Other comments say what the old rules do. In `process.ts`, they are the comments on `detachedChild`, `runProcess` and `LiveProcesses`. Elsewhere, they are the doc of `runWorker` in `launcher.ts` and the doc of `recordLostWorkers` in `controller.ts`. In `fix-state.ts`, they are the docs of `lastRun`, now `lastFreshRun`, and of `checksFloor`. The comments on the reducers of runs and revisions in `fix-fold.ts` and on fresh attempts in `review-fold.ts` change too. So do the docs of `interrupted` and `dueCheck` in `steps.ts`, and the doc of `attemptRevisionEvents` in `fix-events.ts`.

Two texts of the report become false as well. One is the line in `report.ts` that says that each drift blocked the run until the tree was restored. The other is the note in `fix-report.ts` that says that the check after the repair did not run because no check failed after the fixes.

### The findings of the gate (R18)

The gate found faults that are older than this change, and the author decided each one on 2026-10-19. The faults that the change itself caused have their place in the sections above.

#### The subject of a revision with more than one message

Sometimes one revision holds the edits of more than one finding, because no snapshot of the fixer set them apart. Its commit then has the subject `Apply RIPPLE-2, DESIGN-3`, from `revisionMessage` in `fix-events.ts`, and the body holds each message of the fixer. In a repository that writes conventional commits, this subject breaks its rule. The gate made such a commit.

The subject now starts with a type when each subject of the fixer starts with one. When all the types are the same, the subject takes that type, and the scope too when all the scopes are the same. When the types are different, the subject takes the type `fix`. An example: `fix(checkpoint): Apply RIPPLE-2, DESIGN-3`. When a subject of the fixer has no type, the repository does not write conventional commits, and the subject stays `Apply` with the findings.

#### The message of a tree kill that failed on Windows

When `taskkill /T` cannot end each process of a tree, `killTreeNow` in `process.ts` ends the root alone. It records why, with the message of `taskkill`. That message is in the code page of the console, which is 949 on a Korean system. The engine read it as UTF-8, so the log, the ledger and the report kept the message with each Korean letter replaced. The gate showed this three times.

The engine now reads the bytes of the message. If they are valid UTF-8, it uses them as they are, as for a console set to code page 65001.

Else the engine reads the OEM code page of the system from the registry, with `reg query`. It does not ask the console, because a process with no console has no console code page. Then it decodes the bytes with that code page. For a code page that `TextDecoder` does not know, the engine reads the bytes as UTF-8, as today. These steps run only when a tree kill fails.

#### The type `perf`

A fixer of the gate gave its commit the type `perf` (`e919167`), which the list of types in `AGENTS.md` did not have. `perf` is the usual type of conventional commits for a change that makes the code faster or smaller, and that change was one. The list now has it, so a later fixer that picks it follows the rule of the repository. The commit stays as it is, because the record of the gate names its hash.

#### Partial edits of an attempt in their own commit

When a worker stops before its answer, its edits go into a revision of its unfinished attempt. Then `commit` gives that revision a commit of its own (R20 of the fix pass). A partial edit can leave code that does not build until the next commit of the unit. In the gate, five commits failed the typecheck so. The rule of the repository asks that `npm run check` pass at each commit.

A fix puts the partial edits into the next commit of the unit. A commit then holds more than one revision, which `commits.created@1` cannot record. Thus the fix needs a new version of that event and a new golden fixture. On 2026-10-19, the author chose to leave it to an issue: <https://github.com/josephjang/deep-review/issues/63>.

## Technical Decisions

### TD1: The test stops the engine from a preload, not from a hook in the engine

A failpoint in `Checkpoint.append` that an environment variable turns on was rejected. It puts code for tests into each run of the product. The preload wraps the same function in the child process of the test only, so the product does not change. The preload sees the same module instance as the engine, because `--import` loads it into the same module graph.

### TD2: New versions, not wider reducers at the same version

A reducer that accepts more at version 2 stops each older engine in the repository (Context). After the change for #37, an engine passes over a run with a version that it does not declare. Thus `check.ran@3` and `attempt.failed@7` let an older engine pass over the run. The `replaces` field of `check.ran@3` also makes the correction a statement of the ledger, which the reducer can check. A version 3 with no new field was rejected, because the reader then has to find the replaced run by an inference.

### TD3: Old runs by the order of the ledger, not a floor for each event

A floor that moves only on `fix.reopened` was the first design. A review of it showed two faults. An answer pass between the stop of the budget and the reopen revised the tree. The floor did not see it, so the repair read old runs. And a reopen after an answer pass left the "After answers" column on a tree that a later fix changed.

The rule of each phase covers each order of the edits with one comparison: a run is old when a later revision changed the state that its phase checks. One rule for all phases was rejected, because a baseline run checks the tree before each edit. Under one rule, each baseline run grew old at the first fixer, and the repair then found no target. The fold does not keep that order today, because the runs and the revisions are two lists. The commit of the ledger (step 2) adds the order of the ledger to each.

### TD4: One list of kill marks for checks and workers, not a wait

One list in `kill-marks.ts` serves checks and workers, so the two cannot disagree on a mark. A wait in the controller was the first design. It held a checks phase or a degradation for 10 seconds after the recorded end of a failed child. It was rejected for the reasons of PD5, and also for two faults of its own. It held back the record of the other workers in flight, and a change of the clock moved its end. The list does not hold 1, because `taskkill` gives it, and so does a program that fails.

### TD5: A guard per child, not a cleanup at the resume or the means of each system

A cleanup at the resume was the other choice. On POSIX it can kill each recorded process group that is still alive. On Windows it must find the descendants of a dead child by their parent pid, with a list of the processes from WMI or PowerShell. It must also guard against reused pids by the start time. That list is slow and depends on a tool that the engine does not use today.

Also, an orphan writes to the tree from the stop to the resume, which can be hours later. The guard ends the child at the stop, on both systems, with code that the engine already has (`killTreeNow`). The cost is one more Node process for each child, which starts in a fraction of a second.

The means of each system were rejected for now. A Windows job object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` ends the whole tree when its last handle closes, also after a hard kill of its owner. Node has no API for it, and the job of libuv permits silent breakaway, so the children of a child leave it. A native helper, such as the Rust tool `w32die`, makes the repository ship a native binary for each architecture, and today it ships none.

On Linux, `PR_SET_PDEATHSIG` reaches only the direct child, and `unshare --pid --fork --kill-child` needs user namespaces, which some systems restrict. macOS has no such means. Revisit the job object if a run shows the guard fail on Windows.

### TD6: `commits.prepared` before the branch moves, not an adoption by the trailers of the commits

The next command can read the trailers of the commits on the branch and adopt a series that names the run. That was rejected, because it reads the run's state back from git. Principle 2 asks for the record first. The prepared series is a statement of intent, and the next command checks it against `HEAD`, which is one comparison.

### TD7: The write back is a step of the planner with a record, not a part of the start check

A write back inside the start check of the tree was rejected. The check reports, and the record of what it overwrites must come before the write. A step of its own puts `tree.restored@1` on the ledger first. A stop between the record and the writes is then safe, because the next start writes again.

### TD8: One append under both locks, in `openRun`

`fix.pinned` is appended after the start lock is released, and #44 tracks the race that this opens. `fix.reopened` is appended before `openRun` releases the start lock, so no other engine can create a run beside it. The limits are in the same append, so a stop between two appends cannot leave a reopened run at the old budget.

Superseded 2026-12-29: `fix.pinned` is now appended before `openRun` releases the start lock too, so the race of #44 is closed. See "Choosing the run" of `2026-10-10-fix-pass-continuation.design.md`.

### TD9: The run is found by the named mode and request, before the check of the tree

`scopeRequestOf` refuses `--last-commit` after the fixes changed the tree, and `--worktree` after `commit` cleaned it. It also gives the same request for three modes. Thus the comparison must use the mode and the request as the command names them, before that check. The check then runs only for a new run. The resolution of the request was rejected, because the edits of a fix run change it (Context). A run that `commit` committed has its head at `runHead`, so `findDrift` accepts it, and a later series commits the new revisions (R8 of answers).

### TD10: The reopened run keeps the settings that it recorded

A reopened run is held as a continuation is held (TD6 of fix pass continuation), with `--fresh` as the way out. Only `--budget-usd` and `--concurrency` apply, as on a resume. Settings read again at `fix.reopened` were rejected. The run reviewed and fixed with its settings, so the rest of its fix pass uses them too.

### TD11: `repair-checks` runs only after a revision of the repair

Today `repair-checks` runs when the repair has a target, also when the repair did not run. On run `0d63437e`, it ran the failed build again on a tree that nothing changed. The report then showed "After the repair" for a repair that did not run. The check after the repair now needs a revision of the repair, as the check after the fixes needs a revision of the fixes.

## Open Questions

### Do Ctrl-C and the shells of macOS and Linux leave the marks of the list?

The test on Windows measured `taskkill` and the `kill` of Git Bash. Ctrl-C on Windows, and SIGTERM and SIGINT through `/bin/sh` on macOS and Linux, are not measured yet. The test of R4 measures SIGTERM and SIGINT on macOS and Linux in CI. Ctrl-C on Windows needs a console, so the gate measures it by hand, with the stop of Claude Code. The gate also checks by hand that under the guard, such a Ctrl-C reaches the engine alone. A mark that the list lacks goes into it before the merge.

### Does a timer count the sleep of the machine?

The gate answered this for Windows on 2026-10-19: a timer of Node counts the sleep. At a wake, four fixers were killed at once, 8820 to 9082 seconds into a timeout of 1800 seconds. On Linux, a timer of Node does not count a suspend, but the deadline of a child also reads the wall clock, which does. The awake clock of R19 does not depend on the answer, because it reads only the wall clock.

### How long does the script of R2 take?

A fix run on the fakes appends a few hundred events, and each point runs two commands in each way that applies to it. Step 1 measures the time. If the script is too slow for each pull request, the gate runs it, and CI runs the fixed set.

## Test Strategy

### R1 and R2: The contract

`test/review/resume-contract.test.ts` runs the fixed set of points in the four ways, on the three systems of CI, against a run with no stop. Each point checks the five parts of the contract in the Design. Step 1 records the points that fail on the engine as it is, and each later step removes the marks that it closes. The script runs each point in each way that applies to it. (2026-10-22: the file is now `test/review/resumable-runs.contract.ts`, run by `npm run test:contract` and the `contract` job of CI on the same three systems, not by `npm test`; see `docs/reports/2026-10-22-test-suite-after-resumable-runs.md`.)

### R3: A check that a stop cut short runs again

In `test/review/fix-steps.test.ts`, a cut attempt runs again a kind whose last current run failed, timed out, did not start or was skipped. It does not run again a kind that passed, or a run of a completed attempt. It runs the kinds in their order, so a `build` that runs again runs first. In `test/checkpoint/fix-fold.test.ts`, version 3 with `replaces` null folds only for a kind with no current run. With `replaces` set, it folds only when that names the last current run, which did not pass and is from a cut attempt. Versions 1 and 2 fold as before.

### R4: A child that something outside ended is cut, not failed

In `test/review/checks/run.test.ts`, `checkOutcomeOf` gives `cut` for each mark of the list, `failed` for exit code 1 and `timeout` for a kill at the timeout. A real check that the test ends with SIGTERM and with SIGINT on POSIX is cut. On Windows, a real check that the `kill` of Git Bash ends is cut. One that `taskkill` ends is failed, which pins the gap of the accepted risk.

In `test/review/fix-steps.test.ts`, a kind whose last current run is cut is due again, and the phase does not finish. A second cut of a kind in one attempt is recorded as failed. A fold test records a worker with the fault `cut`: its unit gets its second attempt, and with two failures it blocks and does not degrade. The contract test kills the last baseline check first in the fourth way, and the resumed run runs it again.

### R5 and R6: Attempts and the end of a worker

A fold test starts a phase again that an engine left in progress. It checks that each unit that did not settle has no failures, and that answers and degradations stay. A test of the controller ends a worker and checks that `worker.finished` and the contribution are in one append. A worker whose answer a drift sets aside still has its finish on the ledger. A contribution that the fold refuses leaves the finish alone, and `record` throws. The contract test covers a stop between the two.

### R7: A cut check

A fake check writes a file of the run and then hangs, and the test stops the engine. The resumed run records `tree.restored@1`, writes the expected bytes and keeps the earlier bytes as evidence. Then it runs the check again and names the file in the log and the report. A drift of `HEAD` with a cut check still blocks.

A fake check writes a file of the run and then ends with a kill mark, while the engine lives. Its run records no revision. The engine records `tree.restored@1` with the run and writes the expected bytes. Then it records the check of the tree as `restored`, and it runs the check again. A run that a kill cut short with no change of a file records an empty `tree.restored@1`, and nothing repeats. A stop between the record and the writes writes again at the next start, and the resolved drift does not block.

A fake check writes a file of the run and then runs past its timeout. Its run records no revision, and the engine writes the expected bytes back. Then the check runs again. A fake that hangs again ends as `timeout`, and the repair reads the tree of the fixes, with no half rewrite in it. A fake that passes at its second run passes.

### R8: Each child ends with the engine

In `test/runtime/process.test.ts`, an engine starts a worker with a grandchild through the guard. A hard kill of the engine alone then ends both, on each system. The cases of today stay: a timeout, a crash, an exit and the signals. A kill of the guard alone, while its check runs, leaves no result file, and the engine records the check as cut.

A command that cannot start gives the result `not-started` through the guard. A guard that starts late gives its child the whole timeout. A guard that never starts its child is killed one whole timeout after the deadline.

### R9: `commit`

A test cuts `commit` after `commits.prepared` and before `update-ref`, and after `update-ref` and before `commits.created`. The next `commit` drops the series in the first case and completes it in the second. A `HEAD` at a third commit refuses and names both heads.

### R10: A lost attempt

A fake fixer edits a file that it owns, and the test then edits another file of the change. Then it stops the engine. The revision of the lost attempt holds only the file of the fixer. The next check of the tree finds the other file as a drift.

### R11, R12 and R13: The reopened fix pass

A fix run on the fakes reaches a low budget in its second round. The same command with a higher budget appends `fix.reopened@1` and `limits.changed@1` in one append. It launches only the units that the budget did not launch and the units that the rest of the fix pass plans. No worker of a read-only phase launches.

A CLI test reopens a run of `--last-commit` after its fixes changed the tree, and a run of `--worktree` after `commit` cleaned the tree. Other cases give a new run with the log line: another scope, a changed expected file, and `HEAD` moved. With `--fresh`, the command creates a new run. With an active run, the command resumes it. A run whose `commit` a stop cut between `update-ref` and `commits.created` reopens, and the reopen completes the series in its append. A resume of a reopened run with no `--budget-usd` records the units as not attempted again and completes.

The same run can reopen a second time, and the header names the last one and the count. A run that `commit` committed reopens, a later `commit` makes a second series, and the Changed files section names the reopened fix pass.

A run whose budget stops its first round plans no second round, and its reopened run plans and runs the second round. A test builds the shape of run `0d63437e`, with three second-round batches and the repair not attempted. The reopened run runs them, the checks and the repair.

Two tests cover an answer pass with the budget. In the first, the answer pass comes between the stop and the reopen, and the reopened `checks` runs again before the repair. In the second, the reopen comes after the answer pass, and the "After answers" column says "(an earlier tree)". The same command with the same budget refuses and appends nothing. An answer that an answer pass applied before the reopened batch reaches the fixer, and a fake fixer that answers `already-applied` keeps it.

### R14: The usage limit

An adapter test decodes the text of run `e21b026d` as a limit with its reset. A run on the fakes has a fixer that reports the limit. The phase blocks at once with `worker-failed`, no unit degrades, and the next run of the command launches the unit with two attempts.

### R15, R16 and R17: The record, older engines and the texts

Report tests check each line of R15, the command in the budget line, and the header line. `status` tests check the same facts. The golden test passes with `schema-1-13`. A test folds a run with each new record on a model without these entries, and `listRuns` gives the run as unreadable. `test/skills.test.ts` checks the new sentences in the Claude Code skill, and that the Codex skill does not have them. The README is checked by review.

### R18: The gate

Three real runs on the pull request of this change. In the first, a script stops the engine while the baseline test runs: it kills the check first with the `kill` of Git Bash, and the engine 0.3 seconds later, which is the order of #25. One more stop, with the command of Claude Code that stops a background command, shows which mark that stop leaves (Open Questions). In the second, a hard kill of the engine alone stops it while fixers run, and the processes of the fixers end at once.

In the third, a budget that the fixes reach stops the fix pass, and the same command with `--budget-usd 120` continues it. After each stop, the same command resumes the run. The script of R2 runs on the same commit. Commands: `npm run check`, `npm run verify`, `npm run resume-test` and the golden command above.

### R19: The awake clock

A test drives the clock with a wall clock that the test sets. Ticks 10 seconds apart keep the awake time equal to the wall time. A jump of two hours between two ticks adds 10 seconds. A read of the clock after such a jump, before the next tick, leaves the jump out too. A wall clock that moves back adds no time.

A test in `test/runtime/process.test.ts` uses an awake clock that does not move. On it, a child that runs for a second and a half has a timeout of half a second. The child ends by itself, and the engine does not kill it. The tests of today keep the timeout on the real clock.

## Verification

### Implementation

The proposal and the work are the 63 commits from `424b2d3` to `b1e5ec6`, on `97ecac0`, in the steps of the design. `npm run check` passed at each commit as it was made, on Windows. At `b1e5ec6`, `npm run check` passed, with 2446 tests that passed, and `npm run verify` passed. CI passed there on Linux in 393 seconds, on macOS in 747 seconds and on Windows in 1335 seconds.

The first CI run of the guard failed on Linux and macOS: the grandchild of a killed child outlived the engine. Commits `c1ad254` and `4de89c6` made the guard end its process group on POSIX, and the next run passed.

The guard makes the suite longer by approximately 55 seconds on Windows. The runs were made one after the other on one machine. Before the guard, the suite took 274 to 292 seconds, and after it 336 to 343 seconds.

### The contract test (R2, PD1)

At `62f0714`, on the engine before the change, `npm run resume-test` ran 494 cases on Windows, and 107 of them broke the contract. Each way that PD1 puts under its condition showed at some point: W1, W3, W4, W5, W6 and W8, and the check with no end of #25. Thus no requirement left the proposal.

At the head of the gate, `7c41aea`, the script ran 437 cases in 19.6 minutes. 0 cases broke the contract, and 0 cases had a result that the marks did not expect. At `17e9906`, the result was the same, in 21.0 minutes.

The set has fewer cases than at the start, because R6 makes the end of a worker and its answer one append (`0172649`). Each append is a point, so the run has fewer points.

### The gate (R18)

The engine of the gate was a copy of `dist/claude` at `b1e5ec6`. It ran from outside the worktree of the gate, because the build check rewrites `dist/`. Each run used the settings of the repository.

Run `16ed26e1` reviewed 84 files of the change with `--branch --fix`. Three stops came during the run:

- While the baseline `test` check ran, a script killed the check with the `kill` of Git for Windows. Then it killed the engine, 1.5 seconds later. Before it ended, the engine recorded the check as cut by exit code 143, a kill mark, and it started the rerun. The same command then ran the check again at attempt 2, and the check passed in 361.3 seconds.
- The command of Claude Code that stops a background command ended only the shells of that command. The engine and its fixers continued, so this stop leaves no mark.
- A hard kill of the engine alone stopped it while four fixers ran. Two seconds later, none of the 41 processes of its tree was alive. The same command recorded the four fixers as lost. It kept the edits of three of them in revisions of their unfinished attempts, and it launched the four batches again.

The gate was planned with the hard kill in a second run, but it was made in the first run. No second run was made.

Run `16ed26e1` then wrote its report. It had 40 findings: the fixers applied 24, and 6 were already applied. The reported spend was 57.22 USD. The budget check counted 89.22 USD, because it counts four timeouts at their caps. `deep-review commit` made 38 commits.

Run `beaef8b8` had a run budget of 55 USD. In its verification, the session limit of the provider blocked it. After the reset, the same command continued the run from that phase.

Then the budget stopped the fix pass of `beaef8b8`, with 16 batches not started. The same command with a higher `--budget-usd` continued it three times, at 120, 130 and 145 USD. After the first continuation, the run launched only fixers. The header of the report names the continuations: `Reopened: the fix pass past the run budget 3 times`.

The machine slept two times during the fixes of `beaef8b8`, which showed W9 (R19). The reported spend was 59.49 USD, and the budget check counted 131.49 USD. `deep-review commit` made 42 commits.

A Ctrl-C by hand in a console stopped a run on the fakes while its baseline `test` check ran. The engine ended with exit code 130. The ledger held the start of the check and no end of it. Thus the Ctrl-C reached the engine first, and no check recorded a failure from it. The same command then ran to the report, which says `Cut by a stop: test in baseline-checks at attempt 1, with no end on record`.

After each run, `npm run check` and `npm run verify` passed at its head. At `7c41aea`, the head of the commits of both runs, the suite had 2533 tests: 2509 passed, 0 failed, and 24 were skipped. `npm run golden` at `7c41aea` wrote the bytes of `schema-1-13`.

An audit read a copy of the ledger. No commit of either run holds a path that its cluster did not own or claim. Typecheck and lint passed at each commit alone, except at 5 commits of run 1. Their partial edits do not build until the next commit of their unit (#63).

The gate found eight findings that its fixers did not see. The section "The findings of the gate" and R19 say what the author decided for each one. The fixes are the 15 commits from `37c0928` to `17e9906`, in pull request #64.

At `17e9906`, the suite had 2549 tests: 2525 passed, 0 failed, and 24 were skipped. `npm run verify` passed, and typecheck and lint passed at each of the 15 commits alone.

CI passed at `17e9906` on the three systems, in the run of #64: Linux in 595 seconds, macOS in 956 seconds and Windows in 1460 seconds. Then `feat/resumable-runs` moved to `17e9906` by a fast-forward, which merged #64 with the same hashes.

The fast-forward started a second CI run at `17e9906`, the run of #62. It failed on Windows in one test. The test kills a check at its timeout and expects the kill to reach the whole tree. `taskkill /T /F` exited with code 255, and it said `There is no running instance of the task` for one process of the tree. Thus the engine recorded a kill of the root only, and the test failed. The cause is not known yet.

CI passed at `0bfa8e6` on the three systems: Linux in 378 seconds, macOS in 867 seconds and Windows in 1431 seconds.

## Risks & Migration

### Ledgers before this change

A ledger with the earlier versions folds as before, because those versions keep their rules. A phase of such a run that starts again after a stop now gives its units fresh attempts (R5), which only adds attempts. A complete run that the budget stopped before this change can reopen, if its scope, its tree and its roles still match. `resumePinned` refuses a run whose roles digest changed, if `--roles` does not name its roles. The roles changed on 2026-10-16, so run `0d63437e` itself needs its old roles.

A run whose second round an older engine planned after a cut first round reopens too. Its cut batches of the first round run first, and then its second round. A finding that a reopened batch blocks then gets no second round. The design accepts this, because only runs before this change have this shape.

### An older engine and a newer run

An older engine passes over each fix run of the new engine (R16). It cannot resume, answer or commit such a run. Operators update the plugin and the Codex skill together, as for each earlier new version. An older engine can fold a run that has only earlier versions, such as a read-only run. It then gives fewer attempts after a stop, as today.

### An abandoned reopened run

`commit` refuses an abandoned run (`whyNotCommittable` in `commit.ts`). A person who abandons a reopened run can then apply its patch files only manually, also the patches from before the reopen. The design accepts this, because the same command resumes a reopened run that a stop cut, so an abandon is the choice of the person.

### The guard changes each spawn

Each worker and each check now runs under the guard. A fault in the guard can break each run. The design accepts this, because the process tests of today run through the guard, and the contract test stops it in each way.

### A guard that a kill ends alone on Windows

A kill of the guard alone ends its child through the job of the guard, but the descendants of the child continue. The rerun can then run beside them. The design accepts this, because a stop rarely kills the guard alone: a kill of the tree of the engine reaches the descendants too.

### A stop while the engine starts a guard on Windows

libuv starts each child suspended, and it lets the child run after it sets the child up. When a stop kills the engine between these two steps, the guard stays suspended. Because the guard is detached, it is in no job of the engine, so nothing ends it. The guard never starts its child, so no child runs beside the rerun. The suspended process stays until a person kills it or Windows restarts.

The gate showed three such guards, from test suites that kill an engine while it starts a child. A test killed a parent 100 times while it started children. 71 detached children stayed suspended, and no child that was not detached stayed. The design accepts this, because the time between the two steps is short. A guard that is not detached ends with the job of the engine, and then it cannot end the tree of its child (R8).

### The fakes are not the real runtimes

A point can pass on the fakes and fail with Claude Code or Codex. The design accepts this, because the gate stops real runs too.

### Rollback

A rollback to an older engine passes over each fix run of the new engine (R16). Such runs then need the newer engine to complete or to commit.
