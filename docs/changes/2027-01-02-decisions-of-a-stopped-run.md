# Change Proposal: the decisions of a stopped run

## Summary

A run of deep-review can stop before it writes its report, for example at a usage limit of the model provider. At that moment, its record often contains the findings and the decision on each one. A run can also stop in a step after a report. No message about the stop says so. With this proposal, the messages of `review` and `report` about such a run name what a person can read now. For a run with an earlier report, they give the path of that report. For a run that never wrote one, they name the command that gives the findings and the decisions.

## Problem

deep-review records its work step by step in the ledger, the append-only record of a run. It first records the findings of the run with their severity. Then it records one decision for each finding: fix it, leave it, or ask the author. After that, a run of a pull request writes the explanation of the review, and a run with `--fix` applies the fixes. Only then does it write its report. Thus a run can stop with each decision on the record and with no report.

Two commands tell a person about a stopped run, and neither names the findings. The last lines of `review` are the blocker and the action. The blocker is the reason of the stop, and the action says how to continue or to close the run. `report` refuses a run with no report, and its refusal names the same blocker:

```text
refused: run <id> has no current report, since it is blocked (worker-failed); deep-review status --run <id> shows where it is
```

`deep-review status --run <id>` then gives the number of the decisions of each kind, and not the findings. `deep-review status --run <id> --json` gives the findings in `review.ranking` and the decisions in `review.decisions`. A person who does not know the fields of this output does not learn that.

On 2027-01-02, a real run met a usage limit in the last step before its report. Its record contained 57 findings, each with its decision. The person waited until the reset of the limit to read them. That run reviewed a private repository, so the author keeps its record outside this repository.

A run can also stop after a report. `review --pr <number> --fix` writes the report of the review, and then the same run applies the fixes. When the fixes stop, the command prints nothing on stdout, and its last lines do not name that report. `report` refuses the run with the words above. The path of the report is only in earlier lines of the log, and in the line `Continued from:` of `deep-review status --run <id>`. Two other steps can stop after a report in the same way. One is an answer pass, which applies the answers of a person. The other is a fix pass that a command opens again.

## Goals

A run can stop with findings on the record, or with an earlier report, and with no current report. The person then learns this from the messages about the stop. The person also learns which file or which command gives the findings now. An agent that runs the skill of deep-review can give the same messages to the person, and it can run the command.

## Non-Goals

### NG1: No report for a stopped run

The change writes no part of the report for a stopped run. The report comes when the same command completes the run.

### NG2: No new words where deep-review shows another run

`report` with no `--run` can show the report of an older run. It then names each later run with no report in a line `Not shown:`. This line stays as it is. `report --run <id>` with the id from that line gives the new words. The refusals of `publish` stay as they are too, because a person who wants to post a review needs the report.

### NG3: No count of the questions that wait

The messages give no number of questions. Issue [#182](https://github.com/josephjang/deep-review/issues/182) is about that count in `status`, and it stays a separate change.

## Requirements

### R1: `review` names the findings on the line of the action

When `review` stops with a blocker and the record contains the findings, the line `action:` of stderr gets three more facts after the action. They are the number of the findings, if each has its decision, and the command that gives them. The line also says that the status command changes nothing and that its output is not the report. This is an example with an invented run:

```text
action: run the command again, which gives the failed worker two fresh attempts, or abandon the run. Run 0a1b2c3d has 57 findings, each with its decision, and they can be read now: deep-review status --run 0a1b2c3d --json gives them in review.ranking and review.decisions. The status command changes nothing, and its output is not the report.
```

`review` can also stop with no blocker. This occurs at an error that the engine does not expect, or when a person ends the process. It also occurs when the runtime no longer passes its check during the run. Such a stop prints no line `action:`, and its messages stay as they are. `report` gives the words for the run after that (R2).

### R2: Both refusals of `report` name the findings

`report --run <id>` gets the same words at the end of its refusal. `report` with no `--run` gets them for the newest run of the worktree when no run of the worktree has a report.

These refusals also apply to an abandoned run and to a run with no blocker. The words are the same there, and PD3 gives the reason.

### R3: A run with no decision gets no promise of one

A run can stop between the record of the findings and the record of the decisions. Its messages then say `with no decision recorded`, and they name only `review.ranking`. A run of an older engine, from before the step that decides, never gets decisions. Its messages say the same.

### R4: An earlier report is named, and nothing beside it

A run with a report can start to work again. This occurs when a fix pass continues a read-only review, when an answer pass starts, and when a command opens a fix pass again. The report of the run is then no longer current. The messages of R1 and R2 give the path of that report, and they do not name `status --json`. This is an example with an invented run and path:

```text
action: run the command again, which gives the failed worker two fresh attempts, or abandon the run. Run 0a1b2c3d wrote a report before it worked again, and that report can be read now: /work/app/.git/deep-review-checkpoint/reports/2027-01-02-0a1b2c3d.md
```

The path is that of the copy of the report beside the ledger. When no copy exists, it is the path of the record in the evidence store. When neither file is there, the messages stay as they were. In an answer pass and in a fix pass that continues a read-only review, `status --json` fails on the missing record too. In a fix pass that a command opened again, `status --json` works and still gives the findings and the decisions, but the messages do not say so. This is a known limit: the engine never deletes a record, so it occurs only in a damaged store. A record that a file error makes unreadable counts as missing, so these words never fail the command that prints them.

The words say that the run wrote the report before it worked again, and no more. The answers of a person and the edits of a fixer can be newer than that report. The words name no step, because an abandoned run has none and the refusals of `report` do not name the step of a blocked run.

### R5: Each other run keeps its messages byte for byte

A run that stopped before it recorded its findings gets no new words, and so does a run that found nothing. A run with a current report gets none either.

The ledger, each exit code, both forms of `status`, and the action on the record do not change.

## Product and technical decisions

### PD1: The words are on the line of the action

Step 7 of both skills, for Claude Code and for Codex, tells the host what to do after exit code 2. The host shows the blocker and the action, which end stderr, and it stops with no account of its own. A new line after the action is neither of the two, so a host can leave it out. On the line of the action, the words reach the person with no change to a skill. They also are an action: a thing that the person can do before the run continues.

The engine adds the words when it prints the line. The recorded action stays as it is, so `status` prints it as before.

### PD2: The messages point to the JSON of `status`, and its text form stays

The author chose this on 2027-01-02. `status --json` is the one command that gives the decisions today. In the run of the section "Problem", its output has 352 KB in 5,996 lines. A person cannot read that in a terminal, but the agent that ran the review can read it and give a summary on request. This case is rare, so that request is an acceptable cost.

Rejected: a list of the findings in the text form of `status`. Each finding gets one line with its severity, its decision, its place and its summary. For the same run, the list has 57 lines and 8.6 KB, and a person can read it with no agent. But it is a second list of the findings beside the report, with code and tests of its own. It also makes the output longer that a host reads before each resumed review. The author did not accept these costs for a rare case.

Rejected: a new form of `report` for a stopped run. It is larger than the list, and it presents findings with no core of the change and no questions before them.

[The brief of a run](2026-10-20-run-brief.requirements.md) rejects `status --json` as the contract for a program, because its fields change with each new event (its PD11). This proposal makes no such contract. The engine that prints the message also prints the JSON, and a test makes sure that the fields of the message exist in it.

### PD3: The words depend on the record, not on the blocker

`report --run <id>` gives the words for each run with no current report that has an earlier report or recorded its findings. Such a run has a blocker, or a person abandoned it, or it has neither. After a kill, the engine leaves no blocker on the record, so its run looks like a run in progress. The engine cannot tell the two apart from the ledger, and the words are true for both.

### PD4: One function decides, and one writes the words

`readableNow` in `src/review/report-choice.ts` finds what a person can read of a run, and `readableNowWords` writes the sentences. The three messages use both, so they cannot disagree. The words name the run by the first 8 characters of its id, which `--run` takes. Thus they keep their sense when a host shows them alone.

### PD5: The earlier report comes before the record

The author chose this on 2027-01-02. The first version of this proposal gave no new words to a run with an earlier report. Its reason was that the person already had that report. This is false when one command reviews a pull request and fixes it, because the command then prints nothing of the report. The purpose is the same for both runs: the person reads the finished decisions, and does not wait for the run to continue. A person can read the report with no agent, so the messages name it and not the JSON.

The ledger already keeps each report that a step set aside, beside that step. `status` reads the same facts for its line `Continued from:` and for `answerPasses` in its JSON. `readableNow` reads them too, so this change adds no second rule.

Rejected: both the report and `status --json` in one message. The person then has to choose between them, and the JSON gives nothing that a person needs first.

## Against the vision note

This section compares the proposal with [the vision note of 2026-12-23](../2026-12-23-vision.md). The proposal departs from no principle.

### V1: Principle 11, recovery without a person

The principle asks that each stop before the report names the action to take. The action stays first on its line. The new words add what a person can do until the run continues, for example at the reset of a limit.

### V2: Principle 5, what comes first on a surface

The principle does not permit a surface that leaves out the core of the change or puts it after the evidence. The surfaces are the report, the review on a pull request and the short form in a chat. A message about a stopped run is none of these, and it says that the output of the command is not the report.

### V3: Principle 1, evidence, not trust

The number of the findings comes from the record. The two fields that the message names do not contain everything about a finding. They contain no field for the place and no verdict, and they do not mark a finding that stays unverified. These are in `review.candidates` of the same output, under the id of the finding, with the evidence of the verdict. In the run of the section "Problem", the text of each of the 57 findings names its file, and no finding is unverified.

### V4: The list in "How to use this document"

The list names a proposal that increases the text in view of a surface. This proposal adds at most two sentences to a message of a stopped run, and no text to a surface.

## Risks

### RK1: A host reads 352 KB into its context

An agent that runs the command gets the whole output, and a large run costs many tokens. The message names the two fields, so an agent can select them. In the run of the section "Problem", the two fields have 116 KB. An agent that also needs the verdicts reads `review.candidates`, which has 171 KB in that run.

### RK2: A person takes the decisions for the result of the review

The run can still add facts after the decisions, such as the explanation and the fixes. No later step of the review changes a recorded decision. But a setting such as `findings.existing.minor` can make the report ask nothing for a finding whose recorded decision is `fix`. The message says that the output is not the report.

### RK3: A person takes an earlier report for the present state

The run can hold answers and fixes that came after that report. The message says that the run wrote it before it worked again. Each message also says that the run is blocked, or that it has no current report.

## Verification

The checks ran on Linux on 2027-01-02. This section names a commit by its subject. The first version of the code is in the commit "fix(review): say what can be read of a stopped run", and T3 to T5 give the checks of that version. Later commits changed the words about an earlier report, made a record that a file error makes unreadable count as missing, and added cases to the unit tests. T1 and T2 describe the tests after these commits.

### T1: The real command on the fake runtime

`test/stopped-run.test.ts` runs `review`, `report` and `report --run` as processes, and compares each refusal of `report` and the line `action:` of `review` byte for byte. Each of these tests passes.

A run of a pull request meets a usage limit in the explanation, and each message names 3 findings with their decisions. In the same test, `status --run <id> --json` gives these findings in `review.ranking` and their decisions in `review.decisions`, and it adds no event to the ledger. The same `review` command then completes the run, and its messages contain no new words.

A run that stops in the decision gets the words with no decision, also after a person abandons it. A run that stops in the triage, before the ranking, keeps its messages.

Three runs stop after a report: in the fix pass of one `review --pr 42 --fix`, in an answer pass, and in a fix pass that a higher budget opened again. Each message gives the path of the copy, which exists. In the first of these tests, stdout is empty. Without the copy, the message gives the path of the record that the line `Continued from:` of `status` also gives. Without both files, the messages are as before.

### T2: The functions alone

`test/review/report-choice.test.ts` tests `readableNow` on runs that the test builds from events. Two of these runs are an exception: the test completes by hand the state of a reopened fix pass, and that of a continued run in a later answer pass. It tests `readableNowWords` on values that it gives directly. The file adds the cases that T1 does not run: a run with no blocker, a fix run that never wrote a report, a run that found nothing, a record that cannot be read, one finding in the singular, and a continued run that works again in a later answer pass, whose later report is the one named.

### T3: Messages that stay

`test/stopped-run.test.ts` also ran on the code before this change. The test of a run that stops before the ranking passes there, so that run keeps its messages byte for byte. The five tests that expect new words fail there.

### T4: The run of the section "Problem"

`report --run <id>` ran on a copy of the checkpoint of that run. Before the change, the refusal ended after "shows where it is". With the change, it continues with "Run <id> has 57 findings, each with its decision, and they can be read now", and the exit code is 2 both times.

### T5: The checks of the repository

`npm run check` and `npm run verify` pass at the commit that this section names, on the `main` of that day: 5,860 tests pass, none fails, and 13 are skipped on Linux. `npm run test:contract` did not run on the computer of the author, because the change does not touch how the engine stops, resumes, starts a worker or adds to the ledger. CI runs it for the pull request.
