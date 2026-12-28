# Change Proposal: The Codex skill ends the engine before it abandons a run

## Summary

A person can stop a review because its scope is wrong. The skill then closes the run with `deep-review abandon`, so that the next review starts a new run. The Codex skill did not say to end the engine first, and `abandon` refuses a run whose engine still runs. This proposal gives the Codex skill the order that the Claude Code skill has: end the review command, then abandon the run. It also says how to end the command in Codex. The engine does not change.

## Problem

In the interactive `codex`, the key Esc interrupts the turn of the model. The review command continues as a background terminal, which is a command that Codex keeps after the turn. The engine thus holds the lock of the run, and `abandon` refuses with the blocker `lock-held`.

The gate of [the questions in the chat](2026-10-24-questions-in-the-chat.md) showed this in a real session of Codex on pallets/click #3878. The first `abandon` was refused. The model then ended the engine with `taskkill`, which no text of the skill told it to do, and the second `abandon` closed the run. Issue #76 records it.

R13 of that proposal gave the order to the Claude Code skill only, because Codex runs the review in the foreground of the turn. That reason does not hold after an interrupted turn.

Step 7 of the Codex skill makes the problem larger. It says to show a refusal and stop. A model that obeys step 7 leaves the engine running and the run active.

## Goals

A person who stops a review in Codex gets a closed run, and the person does not have to find the process of the engine.

## Non-Goals

### NG1: No change to the engine

`abandon` continues to refuse a run whose engine runs, and the text of the refusal stays. An `abandon` that ends another process is a larger change, and the skill does not need it.

### NG2: No change to the Claude Code skill

Its step 3 has the order already.

## Requirements

### R1: The Codex skill ends the review command before `abandon`

The skill says to end the command first, and it gives the reason. It says that an interrupted turn leaves the command running as a background terminal. The model interrupts the command there and waits until it has exited.

### R2: The refusal leads to the process when the model cannot reach the command

A later turn or a new session sometimes cannot reach the background terminal. Then the model runs `abandon`, and the refusal `lock-held` gives the process id of the engine. The model makes sure that the process is the engine of this review, ends it, waits until it has exited, and runs `abandon` again. The skill says that step 7 does not stop the model here.

### R3: The person gets the last way

When the model cannot end the process, it asks the person to end it with `/stop`. The skill says that this command of Codex ends every background terminal of the session, because the person can have others.

## Product and technical decisions

### PD1: The rule is in `SKILL.md`, and step 3 points to it

Step 3 is in `references/review.md`. That file has 7,959 bytes, and [the Codex plugin](2026-12-05-codex-plugin.requirements.md) keeps each reference file at 8,000 bytes or less, so that the model gets it in one read. The rule does not fit there. `SKILL.md` has more than 3,000 bytes free, and its last paragraph already describes `abandon`. The rule there also applies to a stop for a reason other than a wrong scope.

Step 3 keeps the order in a few words and points to `SKILL.md`. Rejected: a fifth reference file, because the model must then read one more file while the engine spends usage.

### PD2: The skill gives a signal that the engine can handle

On macOS and Linux the skill gives `kill <pid>`. The engine handles that signal: it ends its workers and releases the lock. A hard kill does not let the engine end its workers. On Windows no such signal exists, so the skill gives `taskkill /PID <pid> /T /F`, which also ends the child processes. The session of the gate used the same command.

### PD3: The model checks the process before it ends it

The process id comes from a file beside the lock. The file can be out of date for a moment, as `src/review/lock.ts` says. A check that the process is the `main.mjs` of this review prevents the end of a different process.

## Against the vision note

This section compares the proposal with [the vision note of 2026-12-23](../2026-12-23-vision.md).

### V1: Principle 11, recovery without a person

The principle asks for a recovery when a real run showed the failure. The gate of the questions in the chat showed this one. The person must act only in the case of R3.

### V2: Principle 12, a real run is the gate

deep-review reviews the pull request of this change. That run does not reach a stop in an interactive session of Codex. The Verification section names it as a case that did not run.

## Risks

### RK1: A later Codex can change its background terminals

The skill names `/stop` and the behavior of an interrupted turn. Codex can change both. The path of R2 uses only the refusal of the engine, so it stays correct.

## Verification

`npm run check` passes on Linux with the change: 5,754 tests, 5,741 pass, no failure, and 13 tests are skipped. `npm run verify` passes. The tests of the skill texts in `test/skills.test.ts` read the order in both skills, and the 3 requirements in the Codex `SKILL.md`. They also check that each file of the Codex skill stays below its limit of bytes: `SKILL.md` has 4,432 and `references/review.md` has 7,977.

Tests that existed before show the behavior of the engine on which the text relies. `test/cli.test.ts` shows that `abandon` refuses a run that another process holds, that the refusal gives the process id, and that `abandon` closes the run after the release. `test/review/lock.test.ts` shows that a real SIGTERM releases the lock. The source of Codex gives "stop all background terminals" as the description of `/stop`.

No session of the interactive `codex` ran with the new text. Thus no real run shows yet that a model follows it after Esc.
