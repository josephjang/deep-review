# Change Proposal: abandon ends the engine of the run

## Summary

`deep-review abandon` closes a run, so that the next review starts a new one. While an engine runs the review, `abandon` refuses with the blocker `lock-held`, and a person or a model must find the engine and end it. With this proposal, `abandon` asks the engine to end, waits for it, and then closes the run. The request is a file beside the lock of the run, so it works in the same way on Linux, macOS and Windows. The skills get shorter or simpler words, because no model must end a process.

## Problem

An engine is one process of `deep-review` that runs a command. It holds the lock of its run while it works, and a second engine cannot take the run. `abandon` takes the same lock, so it refuses a run whose engine still works.

In the interactive `codex`, the key Esc interrupts the turn of the model and leaves the review command running in the background. The engine keeps the lock. A person who then asks to close the review gets the refusal. Issue #76 records this from a real session on Windows, where the model ended the engine with `taskkill`, which no text told it to do.

Tests with Codex 0.180.0 on Linux gave more detail. They used the interactive screen and a real review that Esc interrupted, and the engine kept the lock each time. In the session that started the review, the model ended the command without an instruction, and the run closed in 2 of 2 tries. In a new session, while the first one was open, `abandon` was refused in 2 of 2 tries. A new session cannot reach the command of the first one.

Two more problems are near this one. The worktrees of a repository share one active run, and `abandon` with no `--run` closed the run of another worktree without a word. And a run that is closed during its fixes leaves edits in the working tree, which `abandon` did not say.

## Goals

One `abandon` closes an active run, from each session and on each operating system. Nobody has to find or end a process.

A command that must not end in the middle continues to its end.

## Non-Goals

### NG1: No way to end a review without closing its run

A person who wants a pause ends the review command as before, for example with Ctrl-C, and the run stays active. A separate `stop` command is a change of its own.

### NG2: No change to what a signal does

SIGTERM, SIGINT and the end of the console end the engine as before. A run that they stop stays active and resumes.

## Requirements

### R1: `abandon` asks the engine to end, and waits

When an engine holds the lock of the run, `abandon` writes the request beside the lock and prints one line on stderr. The line names the run, says that the engine was asked to end, and gives the limit of the wait. Then `abandon` tries to take the lock until the limit. When it has the lock, it reads the run again and closes it.

A review also holds the start lock of the repository while it opens its run. `abandon` waits for that lock with the same limit, and it asks nobody to end. It then finds the run that the review opened.

### R2: A review ends as it does on SIGTERM

The `review` command looks for the request while it holds the lock of its run. When it finds the request, it ends its workers and checks with their child processes, releases the lock, and exits with code 143. SIGTERM gives the same code. This is the same in each phase, the fixes included.

### R3: `abandon` signals no process and reads no process id for this

The request is a file. The refusal of a held lock still gives the process id of the holder, as before, but only as information for a person.

### R4: A holder that does not end in time keeps the lock

After the limit, `abandon` removes the request, refuses with `lock-held` as before, and leaves the run active. This occurs with an engine from before this change. It also occurs with `commit`, `answer` and `publish`, which do not look for the request. The fixes that an `answer` starts are a part of that command, so the request does not end them.

`abandon` asks nobody to end when the run is already complete or closed. It says so and exits with code 1, as before.

### R5: A request that is left over ends no later engine

`abandon` removes its request when its wait ends, and also when a Ctrl-C or a SIGTERM ends it during the wait. A hard kill of `abandon` during the wait can leave the request, and so can a removal that fails, which does not change the result of `abandon`. Thus a review removes each request that it finds when it takes the lock, before it starts to look for a new one.

### R6: Without `--run`, `abandon` closes only a run of this worktree

When the active run belongs to another worktree, `abandon` refuses with exit code 2. The refusal names the run, its worktree, and the command `deep-review abandon --run <id> --reason <text>`, which closes it. No engine is asked to end.

### R7: `abandon` says that edits stay

When the closed run had started its fixes, `abandon` prints a second line after the line of the closed run. It says that any edits of the workers stay in the working tree, uncommitted and perhaps unfinished, and it names the worktree. `abandon` reverts nothing.

### R8: The skills say only when to close a run

The Codex skill says to run `abandon --reason <text>` when the scope is wrong or the user wants the run closed. It says that `abandon` ends the engine itself, and that the review command then exits with code 143. After a pause, the run stays active. The skill names no process, no signal and no command of the Codex screen.

The Claude Code skill keeps its order: it stops the background command, and then it closes the run. PD5 gives the reason.

## Product and technical decisions

### PD1: A file beside the lock, not a signal

Windows has no SIGTERM: a kill there is a hard kill, and the engine cannot end its workers. The Linux sandbox of Codex hides the processes outside it, so a model in it cannot signal the engine. A process id can also belong to a new process after the engine has ended. A file has none of these problems. Each command that can take the lock can also write a file beside it.

Rejected: a request in the ledger. The engine is the one writer of its run, and an event of another process makes its next append fail.

Rejected: a socket or a named pipe. It needs 2 implementations and a cleanup, and it gives nothing more here.

### PD2: The start lock keeps the request with its engine

`abandon` holds the start lock from before it finds the run until the run is closed. A review takes the lock of its run only while it holds the start lock. Thus no second review can take the run while a request for the first one is there. A request that a review finds when it takes the lock is always an old one, and R5 can remove it without a check of its content.

### PD3: The workers end before the lock is free

The engine first ends its workers, and then it exits, which releases the lock. In this order, `abandon` closes the run and removes the worktrees of the run only after the kill of the workers. The next review also meets no worker that still edits.

### PD4: The wait is 30 seconds

The engine looks 5 times in a second. It can look only between 2 steps of its own, and a step can be a git command that reads a large repository. On Windows it then ends each worker with `taskkill`, one after the other. 30 seconds covers both with a margin, and it is short enough for a person who waits. A holder that needs longer is refused, and the same `abandon` can run again.

### PD5: The Claude Code skill still stops its background command first

In Claude Code, the session that started the review can always stop its background command. This stop also ends a review that has no run yet (RK1), and `abandon` cannot do that. When the model stops the command itself, it also gets no later message about a command that failed with code 143. So the order stays, and only its reason changes in the text.

## Against the vision note

This section compares the proposal with [the vision note of 2026-12-23](../2026-12-23-vision.md).

### V1: Principle 11, recovery without a person

The principle asks deep-review to clear a blocker alone when a real run showed it. The refusal of `abandon` was such a blocker. After this change it needs a person only when the holder must not end, or cannot.

### V2: Principle 12, a real run is the gate

The tests of the repository use an engine in a process of its own, with fake workers. They do not show what a model does with the new text of the skill. The Verification section says which real sessions ran.

## Risks

### RK1: A review with no run cannot be asked

A review of `--pr` reads GitHub before it takes a lock or creates a run. This takes some seconds. An `abandon` in that time says that there is no active run and exits with code 1, and the review continues. A solution needs a second kind of lock or request for a review that has no identity yet, which is too large for these seconds. The Codex skill says to wait until `status` shows the run and then to run `abandon` again. When the review already holds the start lock, R1 applies and no second try is necessary.

### RK2: A short gap between the 2 passes of `review --pr --fix`

This command writes a complete read-only report, and then it continues the same run into the fixes. Between the 2 passes the run is complete for a moment. An `abandon` in that moment says so and does not end the engine. A second `abandon` ends it.

### RK3: A slow engine can end after the refusal

An engine can see the request just before `abandon` removes it at the limit. Then `abandon` refuses, and the engine ends a moment later. The run stays active and no work is lost. The next `abandon` closes it, and the same review command resumes it.

## Verification

`npm run check`, `npm run verify` and the contract test of resumable runs pass on Linux with the change. CI runs all of them on Linux, macOS and Windows.

`test/abandon.test.ts` runs real commands on fake workers. One review runs a finder and one runs a fixer when `abandon` asks them to end. In both, the engine exits with code 143, the held worker and its child process end, and the run is closed. The edit of an earlier fixer stays in the tree, and `abandon` says so. The same file covers a holder that does not end, a review without the request such as the pass of an `answer`, an old request, the wait for the start lock, and a run of another worktree. No test signals the engine, so the result on Windows comes from the request.

The tests in "Problem" used the interactive `codex` 0.180.0 on Linux. A prototype of this solution also ran there: in a new session, one `abandon` closed the run, in 1 of 1 tries. No session of Codex ran with the final engine and the final text of the skill yet. The author repeats those tests on the final head of the pull request. No session of Codex ran on Windows.
