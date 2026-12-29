# Change Proposal: a verifier is told why the earlier answer was refused

## Summary

A verifier is a worker that judges a group of candidates, which are possible defects that a review found. When the engine refuses its answer, the engine starts a second verifier for the same group. With this proposal, the task of the second verifier says why the first answer was refused. The decider and the valuer, two other workers, get this information already. `npm run replay`, which runs the verifiers of a recorded run again, sends a task that names no refusal.

## Problem

The engine holds each answer of a verifier to a set of rules. For example, only a verdict that rests on a run of code cites a run. When one verdict breaks a rule, the engine refuses the whole answer and runs the group a second time. After a second refusal the group is unverified: each of its candidates goes on as `PLAUSIBLE`, also a candidate that both answers refuted.

The second verifier got the same task as the first one, with no word about the refusal, so it could make the same mistake. Issue #183 records this from a real run. In a group of 5 candidates, both answers cited a probe for a verdict that did not rest on a run. The engine refused both for that reason. Both answers had refuted one of the candidates, and the report still showed it as a finding.

## Goals

A second verifier knows each reason for which the engine refused an earlier answer for its group.

A first verifier gets the same task as before this change.

## Non-Goals

### NG1: No verdict of a refused answer is kept

The engine still discards the whole answer when one verdict breaks a rule. To keep the other verdicts is a separate decision, as issue #183 says.

### NG2: No change to the rules or to the words of a refusal

`checkVerdicts` still stops at the first fault that it finds, so a refusal names one fault and not each fault of the answer. Issue #157 asks for better words in one of the refusals.

### NG3: A replay names no refusal to its second attempt

`npm run replay` gives a group a second attempt with the same prompt, as before. It measures how verifiers judge one recorded prompt, and a changed prompt would add a second variable to the sample.

## Requirements

### R1: The task of a later attempt names each refusal

This requirement applies when the engine refused an earlier answer for a group. The task of the next verifier then ends with the section "What failed in the earlier answer". The section gives each refusal, and it tells the verifier to give the whole answer again. This applies to both verification phases: the one after the finders and the one after the sweep, which is the later search for gaps.

### R2: The section says whose runs and files a refusal names

A refusal can name a command, a probe file or a scratch directory of the earlier verifier. The section says that these belong to that verifier. The next one has another scratch directory and its own record of runs, so it must make each run that it cites.

### R3: Only a refusal by a rule is named

A timeout, a crash or an answer outside the output schema adds nothing to the task, as for the decider. After a resume of a stopped phase, the group gets fresh attempts, and the first of them is told nothing.

### R4: A replay sends a prompt that names no refusal

`npm run replay` sends each group the prompt of the attempt whose answer the run recorded. When none answered, it is the prompt of the last attempt. This is as before this change, but now that prompt can hold a refusal, which is no part of the question that the replay measures. In that case the replay sends the nearest earlier prompt of the group that names no refusal.

The replay does not always send the prompt of the first attempt. After a stop and a resume, the engine writes the task again, and the new task names no refusal. It can differ from the first one: a related repository can be lost, or a newer engine can use other words. The recorded verdicts answer the new task. With the first one, the replay could need a repository that the answering verifier never read, or compare verdicts that answer two different prompts.

## Product and technical decisions

### PD1: The existing section, with words for a verifier

The section is the one that the decider and the valuer get, built from the failed attempts that the ledger already holds. No new event is necessary. Its text said "every finding of it", so the verifier gets its own words, "every verdict of it". The bytes of the tasks of the decider and the valuer do not change, with one exception. A refusal can quote a NUL character from an answer, and the engine cannot start a worker with a prompt that holds one. All three tasks write it as the text `\u0000`.

### PD2: The section is the last part of the task

The candidates come before it. If the section came first, the list of candidates would look like a part of it.

## Against the vision note

This section compares the proposal with [the vision note of 2026-12-23](../2026-12-23-vision.md).

### V1: Principle 11, recovery without a person

The principle permits a recovery when a real run showed the failure, or when the recovery is one more step of a path that exists. Both are true here.

### V2: Principle 12, a real run is the gate

The refusal is rare, so a real run probably does not reach it. The Verification section names the real run of this change and each case that it did not reach.

## Risks

### RK1: The second verifier can still fail

The reason makes the same mistake less likely, but it does not prevent a different one. The result is then the same as before this change: the group is unverified.

### RK2: The second verifier is less independent

It learns that one verdict of the earlier answer broke a rule, and sometimes the basis or the value of that verdict. It does not get the evidence or the other verdicts. The proposal accepts this, because the alternative is often no verdict at all.

## Verification

`npm run check` and `npm run verify` pass on Linux with the change. CI runs them, and the contract test of resumable runs, on Linux, macOS and Windows.

`test/review/phases.test.ts` holds R1 and R3. It checks that the task of the next verifier names the refusal in both verification phases. It also checks that a timeout adds nothing and that a resume starts without the section. `test/review/tasks.test.ts` holds R2, and that the text before the section is the task of the first attempt, byte for byte. `test/review/runs-on-the-record.test.ts` runs a review with a fake verifier whose first answer is refused, and reads the prompts that the engine sent to both verifiers. `test/replay/recorded.test.ts` holds R4. It checks that the answered prompt is taken when it names no refusal. It also checks that otherwise the nearest earlier prompt without a refusal is taken.

One real run accepts the change: the review of the pull request of this change, on Claude Code 2.1.358 with the engine of the pull request, before the fixes of that review. It reached its report. Each of its 12 verification groups, 10 after the finders and 2 after the sweep, had an accepted answer from its first verifier.

The real run did not reach these cases, and only the tests above cover them: a refused answer of a verifier, a second verifier that is told of it, and a refusal that quotes a NUL character. No replay of a recorded run ran on a real runtime with this change.
