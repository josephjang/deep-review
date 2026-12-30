# Change Proposal: commit refuses a repository with no git identity

## Summary

`deep-review commit` makes the commits of a run that fixed a change. Git needs an identity for each commit: the name and the email address of its author and of its committer. When git has none, the command ends today with a stack trace and exit code 1. With this proposal, the command refuses with exit code 2 and names the settings that the operator must set. It does so before it writes any git object.

## Problem

A fresh clone can have no `user.name` and no `user.email`, for example when the operator keeps them only in the configuration of another worktree. Issue #116 records this from the fix pass of a real run. `git commit-tree` failed with "Author identity unknown", and the engine showed the failure as an error of its own, with a JavaScript stack trace.

The usage text gives exit code 2 to a refusal, with the blocker and the action of the operator on stderr. Any other error has exit code 1. The operator can clear a missing identity with 2 settings, so it is a refusal. No work was lost: the same command made all 31 commits after the clone had an identity.

## Goals

The operator reads which settings are missing, sets them, runs the same command again, and gets every commit.

## Non-Goals

### NG1: No warning before the fixes start

The issue names one more possible step: the fix pass could warn before its first fixer. The commits lose nothing when they wait for the identity, and the operator can commit on another day. The refusal solves the problem without the warning.

### NG2: No identity from deep-review

The author and the committer stay what git takes from the configuration of the user, as the design of the fix pass says. The engine invents no name and offers no flag for one.

## Requirements

### R1: A missing identity is a refusal

When git gives no identity for the author or for the committer, `deep-review commit` prints one line that starts with `refused:` and exits with code 2. It prints no stack trace.

### R2: The refusal names the blocker and the action

The line says which identity git does not have and gives the reason in the words of git. It tells the operator to set `user.name` and `user.email`, in the repository or for every repository, and to run the command again.

### R3: The refusal comes before any git object

The command writes no object, does not move the branch, and records no series of commits. After the operator sets the identity, the same command makes every commit.

## Product and technical decisions

### PD1: Ask git, and do not read the settings

The command runs `git var GIT_AUTHOR_IDENT` and `git var GIT_COMMITTER_IDENT`. Git applies the same rules there as in `git commit-tree`. It reads variables such as `GIT_AUTHOR_NAME` and settings such as `author.email`, and it can detect a name and an address from the system. A repository in which `git commit-tree` works is thus not refused.

Rejected: a read of `user.name` and `user.email`. It would refuse an operator who gives the identity in another way.

Rejected: a refusal made from the failure of `git commit-tree`. At that point the command has already written blobs and a tree. The engine would also have to recognize the failure by its text, which git translates.

### PD2: Only an answer of git is a refusal

Git ends `git var` with exit status 128 when it refuses an identity, so only this status is a refusal. A git that exits with another status stays an error with exit code 1. The same is true of a git that a signal or its time limit ends, or that does not start. Git can also end with 128 for another reason, such as no memory. The command cannot tell that case apart, but the refusal still shows the reason that git gave.

The check also ignores `GIT_AUTHOR_DATE` and `GIT_COMMITTER_DATE`. A wrong date makes `git var` fail too, but the action of this refusal would not correct it.

### PD3: The check is the last one before the commits are built

Most of the earlier refusals say that the run cannot be committed as the repository stands, for example because `HEAD` moved. Others are about `--change-message`, and the operator clears them with another command line. They all come first, so that nobody sets an identity for a run that is then refused for another reason. Two refusals still follow this check. One is a file that is too large for the run to keep, and it also comes before any object. The other is a branch that moved while the command built the commits. It comes after the objects are written, because the command learns of it only when it moves the branch.

## Against the vision note

This section compares the proposal with [the vision note of 2026-12-23](../2026-12-23-vision.md).

### V1: Principle 11, recovery without a person

The principle does not permit a blocker without a documented action. [The design of the answers](2026-10-11-answers.design.md) names this stop as one that breaks the rule, and 2 real runs showed it. The engine cannot clear this blocker alone, because only the operator knows the identity.

### V2: Principle 12, a real run is the gate

The tests use fake workers and a real git. The review of the pull request of this change is the real run, and the description of the pull request says what it reached.

## Risks

### RK1: An empty variable wins over the settings

When `GIT_AUTHOR_NAME` is set but empty, git refuses the identity whatever `user.name` holds. The action in the refusal does not clear that case. The reason in the words of git, "empty ident name", still points to it.

## Verification

`npm run check` and `npm run verify` pass on Linux with the change. CI runs the tests on Linux, macOS and Windows.

`test/review/commit.test.ts` runs the real command on a completed fix run of fake workers. The repository has no `user.name` and no `user.email`, the global and the system configuration of git are out of reach, and `user.useConfigOnly` is set. The command exits with code 2 and prints the one line of R2. `HEAD`, the count of git objects, the working tree and the record of the run stay the same. With an author from the variables and no committer, the refusal names the committer. When git writes a trace to stderr, the refusal still gives the reason of git and not a line of the trace. With the identity set, a date that git cannot read stays an error with exit code 1, and the same command then makes every commit. Before the change, the same test failed with the stack trace of the issue.

`test/review/commit-identity.test.ts` puts a fake git before the real one, and the fake one ends each `git var` in a chosen way. Exit status 128 gives the refusal with exit code 2. Exit status 1, exit status 129 and the signal SIGKILL each give an error with exit code 1 and no refusal. This test does not run on Windows, because the engine does not take the first git of `PATH` there.

No test makes git end at its time limit during this check (PD2). The description of the pull request says what the real run reached.
