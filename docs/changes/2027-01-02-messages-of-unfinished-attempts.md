# Change Proposal: the commit messages of unfinished attempts

## Summary

With `--fix`, deep-review starts fixers, which are models that edit the code. A fixer can end before it gives an answer, for example at its time limit. deep-review keeps the edits of that attempt, and it writes the commit message itself. Today the subject always starts with a lowercase letter, and the body repeats the raw error, which can hold the output of a tool. With this proposal, the subject follows the letter case of the recent commits of the reviewed repository. The body says in one fixed sentence how the attempt ended.

## Problem

Issue #9 records two defects in the messages that `attemptRevisionEvents` in `src/review/fix-events.ts` writes.

The first defect is the subject. It is `chore: keep the edits an unfinished attempt made for <id>` for the edits of one finding. It is `chore: keep the partial edits of <unit>` for the edits that no finding accounts for. When the issue was written, the commits of this repository had a capital letter after the type, and these two subjects did not. The author rewrote them by hand in that run. Later subjects of this kind reached `main` as they were.

The second defect is the body. It holds the reason of the failure as the engine recorded it, up to 1000 characters. A real run on Windows put the output of `taskkill` there, in the language of the system and with unreadable characters. Commit `60c4de01` on `main` holds it. The engine now decodes that output correctly, but it still puts it in the message. An answer that the output schema refuses and an error of the model provider reach the commit in the same way.

## Goals

The author can keep these commits without a rewrite. A reader of the history learns why the attempt ended, and reads no output of a tool.

## Non-Goals

### NG1: The other messages that the engine writes

The engine also writes `chore: apply the <kind> check's rewrite` for the edits of a check, and `Keep the edits made for <id>` in one rare case of an answer. The issue does not ask for a change of the first one. The owner called the path of the second one fixed. It also writes `<type>: Apply <ids>` for the edits of several findings. All three stay as they are. Thus a repository with capital letters can get `chore: Keep the partial edits of batch c1-1` beside `chore: apply the build check's rewrite`.

### NG2: The type of the subject

The subject keeps the type `chore`, also in a repository that writes no types. The comment of the owner says that these subjects "have a type", and it names only the letter case as their defect.

### NG3: The messages on existing ledgers

A recorded event never changes. A run that recorded such a message before this change commits it as it stands.

## Requirements

### R1: The subject follows the letter case of the repository

The first letter after `chore: ` follows the recent commits. It is a capital letter when more of them start their description with a capital letter than with a lowercase letter. In all other cases, it is a lowercase letter, as today. The rest of both subjects does not change.

### R2: The body names the failure in a fixed sentence

The body says that the attempt ended without a recorded answer, and how it ended. The engine holds one sentence for each kind of end. The body holds no text from a tool, from a runtime, from a model or from an exception. The sentences about what the files hold stay as they are.

### R3: The record keeps the full reason

The events `attempt.failed` and `worker.lost` record the full reason, as today. No event gets a new version.

## Product and technical decisions

### PD1: Read the letter case from the history

The engine reads the subjects of the last 50 commits of `HEAD` in the worktree, without merge commits. It removes a type and scope from each subject, and looks at the first character that is left. The type can start with a capital letter and can have digits and joined parts, as in `Fix`, `i18n` and `drivers/net`. The scope can hold spaces, as in `feat(api, ui)`. The key of a ticket, such as `ABC-123`, is no type, and it stays (RK2). A character with no case, such as a digit or a Korean letter, counts for neither side. The command has `--no-show-signature` and `--encoding` for the reasons that `commitMessages` in `src/scope/git.ts` gives, so a configured `log.showSignature` adds no lines.

The prompt of a fixer already asks for a message "in the style the repository's `git log` shows". The messages of the engine then follow the rule that the messages of the fixers follow. This gives a capital letter in the history that the comments on the issue describe. It gives a lowercase letter in the history of today, where 49 of the last 50 commits of this repository had one on 2027-01-02.

A history that gives no majority keeps the form of today. The same is true when git cannot read the history, because a letter must not stop a fix pass.

Rejected: always a capital letter. It is simpler and reads no history. But it is the same defect again in each repository that writes lowercase subjects, and this repository is now one of them.

Rejected: no change of the subject. It fits this repository today, but not a repository with capital letters, and the comment of the owner names the subject as open.

Rejected: a setting. Code can read the answer from the repository.

### PD2: One sentence for each kind of end

The engine selects the sentence from a kind of end that it holds as data. It does not read the text of the reason.

Three kinds are not data today: a runtime that refuses to run commands, an answer that the output schema refuses, and a failure of the engine to store or record the result of the worker. The code that detects each of them now marks it on the result of the worker, which is in memory only. The first kind matters most. On `main`, 19 commits hold the edits of an unfinished attempt, and the runtime refused the commands in 11 of them. The third kind has its own sentence because the worker may have given a valid answer, for example when the disk is full. "The worker failed" would then be false.

`contributionOf` in `src/review/phases.ts` and `recordLostWorkers` in `src/review/controller.ts` know how the attempt ended. Each passes the kind to `attemptRevisionEvents` in place of the text of the reason, so the text cannot reach the body. A lost claims directory comes before every other kind, as it does for the recorded failure today.

| How the attempt ended | The words in the body |
|---|---|
| The time limit of the worker | the worker ran past its timeout |
| The budget of the worker | the worker stopped at its budget |
| A usage limit or a rate limit of the provider | a limit of the provider stopped the worker |
| A crash by a signal, or a kill from outside the engine | the worker crashed or was killed |
| A lost claims directory, in which fixers reserve files | the directory in which the workers reserve files was removed while the worker ran |
| An answer that a structural check refused | the engine refused the worker's answer |
| A runtime that refused to run the commands of the worker | the runtime refused to run the worker's commands |
| An answer that the output schema refused | the worker's answer did not have the required form |
| A failure of the engine to store or record the result of the worker | the engine could not record the worker's result |
| Any other failure | the worker failed |
| A stop of the engine | the engine exited while the worker ran |

The data does not tell a crash by a signal from a kill from outside the engine, so one sentence covers both.

For example, a body starts with "An attempt of batch c2-1 ended without a recorded answer: the worker ran past its timeout."

Rejected: the reason without the output of the tool. The reason is one string, and the output of a tool can be at different places in it. Code that removes the output must know each such place, and a new one would reach a commit again.

The cost is detail. A reader of the commit no longer sees, for example, which rule an answer broke. The ledger still holds it, and the last line of the commit names the run.

## Against the vision note

This section compares the proposal with [the vision note of 2026-12-23](../2026-12-23-vision.md). The proposal departs from no principle.

### V1: Principle 6, easy to understand, with little context

The principle asks for a commit message that says why. The fixed sentence says why the edits are partial, in words that a reader who does not know deep-review can follow.

### V2: Principle 1, evidence, not trust

The principle does not permit a summary that replaces its evidence in the record. The commit message gets shorter, and the record keeps the full reason.

### V3: Principle 12, a real run is the gate

The tests use fake workers and a real git. The review of the pull request of this change is the real run. It reaches the new messages only when one of its fixers ends without a recorded answer. The description of the pull request names each kind of end that the run did not reach, and does not count it as passed.

## The recorded decision that changes

[The design of the fix pass](2026-10-01-fix-pass.design.md), in its part "A failed attempt's edits (R20)", gives both subjects with a lowercase letter. That statement is no longer true for each repository. The change adds a dated note there that points to this proposal. The requirement R20 of the fix pass says only that the engine composes a message, and it stays true. R11 of [commit series integrity](2026-10-09-commit-series-integrity.requirements.md) says the same of a refused attempt, and it stays true too.

## Does the design need the approval of the owner?

The owner delegated the approval of this design, unless one of three conditions is true. An independent reviewer checked the answers.

### A1: Is the damage of a wrong choice not affordable? No

Only the text of later commits changes. A test shows a wrong text, and a revert takes the change back.

### A2: Does the design change a recorded decision that no comment of the owner settles? No

It changes the statement of the fix pass that the section above names, but only for a repository whose commits have capital letters. The comments of the owner on issue #9 name the lowercase subject in such a repository as the defect. In a repository with lowercase commits, the recorded subject stays.

The rule that selects the letter is a choice that the comments leave open. PD1 gives the other ways and the reason for this one.

### A3: Does the design leave out a part of the issue? No

It covers both subjects and the body, which the last comment of the owner names as open. That comment says that the other messages of the issue are fixed.

## Risks

### RK1: A mixed history gives a letter that some readers do not expect

A repository can change its style, as this one did. For some time after such a change, the majority of 50 commits is the old style. The cost is one letter in a commit that the author can edit.

### RK2: A name at the start of a subject counts as a capital letter

A subject such as `fix: README names the flag` counts as a capital letter. One such subject does not change the majority of 50 commits. A repository that starts each subject with the key of a ticket, such as `ABC-123: fix the parser`, gets a capital letter. The cost is the same one letter.

## Test strategy

### T1: The body holds no raw output

A test gives `contributionOf` a worker whose error holds the localized output of `taskkill`. It does so for the edits of a finding and for the edits that no finding accounts for. Neither body holds any part of that output, and the recorded failure holds all of it. Another test checks the sentence for each kind of end.

### T2: The subject follows the history

Tests use real repositories with a capitalized history, a lowercase history, a history with no majority, and no readable history. They check both subjects in each. Other tests check the spellings of a type and scope that PD1 names, and the key of a ticket.

## Verification

`npm run check`, `npm run verify` and `npm run test:contract` pass on Linux with the change. CI runs the tests on Linux, macOS and Windows.

`test/review/attempt-messages.test.ts` uses fake workers and a real git. A fixer that ended at its time limit has an error with the output of `taskkill` in Korean. The test reads the whole message for the edits of a finding and for the edits that no finding accounts for. Neither holds the output, and the recorded failure holds all of it (T1). The same file checks the words of each kind of end. It also checks a capitalized history, a lowercase one, and one with no majority. Two more tests check a history that is longer than 50 commits, and one that git cannot read (T2). One test for each spelling of a type and scope, and for the key of a ticket, checks which letter counts (T2).

`test/runtime/codex.test.ts` and `test/runtime/launcher.test.ts` check that the three new kinds are marked where the code detects them.
