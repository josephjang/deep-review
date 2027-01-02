# Change Proposal: the decisions of a stopped run

## Summary

A run of deep-review can stop before it writes its report, for example at a usage limit of the model provider. At that moment, its record often contains the findings and the decision on each one, but no message says so. With this proposal, the messages of `review` and `report` about such a run say how many findings the record contains. They also say if each finding has its decision, and they name the command that gives both.

## Problem

deep-review records its work step by step in the ledger, the append-only record of a run. It first records the findings of the run with their severity. Then it records one decision for each finding: fix it, leave it, or ask the author. After that, a run of a pull request writes the explanation of the review, and a run with `--fix` applies the fixes. The report comes last. Thus a run can stop with each decision on the record and with no report.

Two commands tell a person about a stopped run, and neither names the findings. The last lines of `review` are the blocker and the action. The blocker is the reason of the stop, and the action says how to continue or to close the run. `report` refuses a run with no report, and its refusal names the same blocker:

```text
refused: run <id> has no current report, since it is blocked (worker-failed); deep-review status --run <id> shows where it is
```

`deep-review status --run <id>` then gives the number of the decisions of each kind, and not the findings. `deep-review status --run <id> --json` gives the findings in `review.ranking` and the decisions in `review.decisions`. A person who does not know the fields of this output does not learn that.

On 2027-01-02, a real run met a usage limit in the last step before its report. Its record contained 57 findings, each with its decision. The person waited until the reset of the limit to read them. That run reviewed a private repository, so the author keeps its record outside this repository.

## Goals

A run can stop with findings on the record and with no report. The person then learns this from the messages about the stop. The person also learns which command gives the findings now. An agent that runs the skill of deep-review can give the same messages to the person, and it can run the command.

## Non-Goals

### NG1: No report for a stopped run

The change writes no part of the report for a stopped run. The report comes when the same command completes the run.

### NG2: No new words for a run whose report a later step set aside

A complete run can start to work again. This occurs when a fix pass continues a read-only review, when an answer pass starts, and when a command opens a fix pass again. The report of the run is then no longer current, and the run can stop again. Such a run keeps its messages as they were. Its report gave the findings and the decisions to the person, in a form that is easier to read than the JSON.

### NG3: No new words where deep-review shows another run

`report` with no `--run` can show the report of an older run. It then names each later run with no report in a line `Not shown:`. This line stays as it is. `report --run <id>` with the id from that line gives the new words. The refusals of `publish` stay as they are too, because a person who wants to post a review needs the report.

### NG4: No count of the questions that wait

The messages give no number of questions. Issue [#182](https://github.com/josephjang/deep-review/issues/182) is about that count in `status`, and it stays a separate change.

## Requirements

### R1: `review` names the findings on the line of the action

When `review` stops before the report and the record contains the findings, the line `action:` of stderr gets three more facts after the action. They are the number of the findings, if each has its decision, and the command that gives them. The line also says that the command changes nothing and that its output is not the report. This is an example:

```text
action: run the command again, which gives the failed worker two fresh attempts, or abandon the run. Run fd604c66 has 57 findings, each with its decision, and they can be read now: deep-review status --run fd604c66 --json gives them in review.ranking and review.decisions. The command changes nothing, and its output is not the report.
```

### R2: Both refusals of `report` name the findings

`report --run <id>` gets the same words at the end of its refusal when the run never had a report. `report` with no `--run` gets them for the newest run of the worktree when no run of the worktree has a report.

These refusals also apply to an abandoned run and to a run with no blocker. The words are the same there, and PD3 gives the reason.

### R3: A run with no decision gets no promise of one

A run can stop between the record of the findings and the record of the decisions. Its messages then say `with no decision recorded`, and they name only `review.ranking`.

### R4: Each other run keeps its messages byte for byte

These runs are:

- a run that stopped before it recorded its findings
- a run that found nothing
- a run with a current report
- a run of NG2.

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

`report --run <id>` gives the words for each run that recorded its findings and never had a report. Such a run has a blocker, or a person abandoned it, or it has neither. After a kill, the engine leaves no blocker on the record, so its run looks like a run in progress. The engine cannot tell the two apart from the ledger, and the words are true for both.

### PD4: One function decides, and one writes the words

`recordedFindings` in `src/review/report-choice.ts` reads from a run what its record contains, and `recordedFindingsWords` writes the sentences. The three messages use both, so they cannot disagree. The words name the run by the first 8 characters of its id, which `--run` takes. Thus they keep their sense when a host shows them alone.

## Against the vision note

This section compares the proposal with [the vision note of 2026-12-23](../2026-12-23-vision.md). The proposal departs from no principle.

### V1: Principle 11, recovery without a person

The principle asks that each stop before the report names the action to take. The action stays first on its line. The new words add what a person can do until the run continues, for example at the reset of a limit.

### V2: Principle 5, what comes first on a surface

The principle does not permit a surface that leaves out the core of the change or puts it after the evidence. The surfaces are the report, the review on a pull request and the short form in a chat. A message about a stopped run is none of these, and it says that the output of the command is not the report.

### V3: Principle 1, evidence, not trust

The number of the findings comes from the record. The command gives each finding with the evidence of its verdict, because its output contains the whole review on the record.

### V4: The list in "How to use this document"

The list names a proposal that increases the text in view of a surface. This proposal adds two sentences to a message of a stopped run, and no text to a surface.

## Risks

### RK1: A host reads 352 KB into its context

An agent that runs the command gets the whole output, and a large run costs many tokens. The message names the two fields, so an agent can select them. In the run of the section "Problem", the two fields have 116 KB.

### RK2: A person takes the decisions for the result of the review

The run can still add facts after the decisions, such as the explanation and the fixes. No later step of the review changes a recorded decision. The message says that the output is not the report.

## Verification

No checks have run yet.
