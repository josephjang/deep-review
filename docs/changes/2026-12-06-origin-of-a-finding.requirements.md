# Product Requirements: The origin of a finding

Technical part: [2026-12-06-origin-of-a-finding.design.md](2026-12-06-origin-of-a-finding.design.md).

## Summary

deep-review reviews a change with a series of workers. A worker is one session of a model that does one task of the review. The engine is the program of deep-review, and it records each answer of a worker on the ledger. The ledger is the append-only record of a run, and a run is one review of one change. This document defines its terms at the end, in the section [Terms](#terms).

A finding is one defect that the review reports. A reviewer of a change asks one question about each finding: did this change make the defect? A reviewer frequently does not ask a change to correct a defect that was in the code before the change.

Before this change, the record of a run has no field that answers this question. Two workers answer it in sentences. The ranking worker is the worker that merges the findings and ranks them by severity. It answers in one clause of its reason for the severity. The decider is the worker that decides each finding, and it answers in a check of its rubric. Code cannot read these sentences, and a person cannot correct them.

After this change, the decider records an origin for each finding. The origin is the judgment of how the defect of a finding relates to the change. It has a value and a basis. The value is one of these:

- `introduced`: the change made the defect.
- `worsened`: the defect was in the code before the change, and the change made it worse or easier to reach.
- `existing`: the defect was in the code before the change, and the change did not change it.

The basis is one sentence that cites the code that the decider compared. A person can record their own value with `deep-review answer --finding <number> --origin <value>`. Then the origin of the person applies, and the origin of the decider stays on the record. The report and the JSON form of the report show the origin of each finding.

This change adds a record. The engine uses the origin for no decision, except for one rule that keeps the origin and the decision consistent (R6). The review on a pull request, the fix pass and the approval decision do not read the origin.

But the rubric of the decider changes, so its decisions can change. For example, a finding that the decider left as outside the change can now get the decision `fix` or `ask`. The acceptance runs measure such changes before the merge (M3). A later proposal lets a repository state what a review asks of a change for a finding with the origin `existing`. That proposal needs this field first.

## Problem

### The record does not say if the change made a defect

The rubric for the severity decided that the origin "is recorded, not graded" ([PD14 of the rubric for the severity](2026-11-05-severity-rubric.md#pd14-the-origin-is-recorded-not-graded)). It put the origin in the reason of the ranking worker. The prompt of that worker tells it to "say whether the change introduced the defect, made it worse or found it there". The record of a ranked finding has 5 fields: the id, the members, the severity, the summary and the reason. No field contains the origin.

The decider answers the same question in the check "Regression" of its rubric: "Did the change cause what the finding names?" Its answer has no field for the result. The result shows only when the decider leaves a finding with the reason `outside-change-not-regression`.

That proposal expected a later proposal that uses the origin. It recorded the origin "so that proposal can count how often it would apply" ([its NG6](2026-11-05-severity-rubric.md#ng6-whether-the-change-introduced-a-defect-decides-the-form)). A count needs a field.

### Code cannot read the sentences

The author searched the reasons of 567 ranked findings with text patterns. The findings are from 29 recorded runs. These runs are acceptance runs of earlier changes, and each ran after the rubric for the severity. The author keeps the ledgers of these runs outside this repository. The counts are approximate, because a text pattern is not a judgment. Table 1 gives them.

| What the sentence of the ranking worker says | Findings |
|---|---|
| The change introduced the defect | 449 |
| The change made the defect worse | 36 |
| The defect was there before the change | 37 |
| More than one of these | 17 |
| No pattern matched | 28 |

Table 1. The reasons of 567 ranked findings, by what a text pattern found in them.

The patterns did not classify 45 of the 567 sentences. A frequent sentence says 2 things: the review found the defect in the code, and the change made its effect larger. Code that reads such a sentence gives a guess, not a record.

### Two workers answer the question, and nothing compares the answers

In the same 29 runs, the decider left 37 findings with the reason `outside-change-not-regression`. That reason says that the change "neither caused nor worsened" the defect. For 3 of the 37 findings, the sentence of the ranking worker says that the change introduced the defect or made it worse. For 12 more, no pattern matched the sentence.

The 2 answers are in 2 sentences of 2 different events. No code compares them, and the report shows both.

### One decision uses the answer, and it has a second condition

Of the reasons of a decision, only the reason `outside-change-not-regression` uses the origin. It has 2 conditions. The first condition is that the change did not cause or worsen the defect. The second condition is that the fix edits only code "outside every function the patch edits". The rubric of the decider says: "A defect in a function the patch edits is inside the change, whoever wrote it."

Thus the decider decides `fix` or `ask` for a defect that was in an edited function before the change. In Table 1, 37 sentences say that the defect was there before the change. The decider left 22 of these findings with this reason. It decided `fix` for 7 and `ask` for 2, and it left 6 with a different reason. The record of the 9 findings does not say that the change did not make them.

### One week of posted reviews showed the cost

A pipeline outside this repository posted findings of deep-review on the pull requests of one team for one week. Later, a model read the posted findings in a session of its own and judged 156 of them. No person checked these judgments. The model judged that the severity of 105 was too high. For 47 of the 156 findings, the model judged that the change did not make the defect. The model judged that the severity of 39 of these 47 was too high.

The judgment "the change did not make the defect" answers one question: which pull request wrote the code that the finding names? The answer is the reviewed pull request, a different pull request, or the code from before. This is not the question of the origin (R2). The author keeps this data outside this repository, because the repositories of that team are private.

The severity answers one question: how bad is the defect? A reader of a review asks a second question: what does the review ask of this change? For these 47 findings, the origin changed the answer to the second question. The record did not contain the origin. Thus no person and no program was able to select these findings.

## Goals

Each finding that a run decides has an origin on the ledger, with a basis that a person can check. A person can correct an origin with one command, and the correction is an event on the ledger.

A reader of the report sees the origin in the block of each finding. A program that reads the JSON form gets the origin as a field.

A replay of the decider on a recorded run gives the origin of each finding of that run. Thus the author can measure the field against the judgments of a person.

The engine asks the same things of a change as before this change, except where the new rubric changes a decision. The acceptance runs measure such changes against a target (M3).

## Non-Goals

### NG1: A behavior that uses the origin

No code of this change reads the origin to decide, except the rule of R6. The code that places a finding in a review does not read the origin. The code that selects the findings for the fix pass, the approval decision and the status of a finding do not read it either. A later proposal defines one value for what a review asks of a change, and a setting for a finding with the origin `existing`. On 2026-12-06 the author decided that the field comes first ([PD1](#pd1-the-field-comes-before-a-measurement-of-the-field)).

### NG2: A change to the ranking worker

The prompt, the task and the record of the ranking worker do not change. Its reason continues to say the origin in one clause, as PD14 of the rubric for the severity decided. That worker has no replay ([NG5 of the rubric for the severity](2026-11-05-severity-rubric.md#ng5-a-replay-of-merge-rank)). Thus a change to its prompt has no measurement on recorded runs.

### NG3: An origin that changes the severity

The origin decides no severity. The prompt of the ranking worker already says that "whether the change introduced the defect" decides no severity. This proposal does not change that rule.

### NG4: The origin in the review on a pull request

The review that `publish` posts does not show the origin. The task of the writer does not contain it. The writer is the worker that writes the sentences of the review. The later proposal of NG1 decides how a review shows a finding that a setting leaves. On 2026-12-06 the author decided that the later proposal also decides if a review shows the origin ([PD15](#pd15-the-later-proposal-decides-if-the-review-on-a-pull-request-shows-the-origin)).

### NG5: A change to the second condition of `outside-change-not-regression`

The reason `outside-change-not-regression` keeps its condition on the place of the fix. A defect in a function that the change edits is inside the change, as before this change. The origin and this reason answer 2 different questions ([PD11](#pd11-the-reason-outside-change-not-regression-stays-and-code-compares-it-with-the-origin)).

### NG6: A rule written from the origin of a person

The origin of a person does not become a rule in a convention source. An origin is a fact of one defect in one change. A rule of the repository applies to each change, and an origin of one defect does not. A later run of the same change is a different case ([RK11](#rk11-the-origin-of-a-person-does-not-reach-a-later-run)). This is a departure from principle 9 of the vision note, and the section [Against the vision note](#principle-9-the-rules-grow-from-the-answers) names it.

### NG7: An origin given on the pull request

A person records an origin with a command, and not with a reply on the pull request. Before this change, no answer of a person comes from the pull request. The risk of a change made the same decision for a grade ([its NG10](2026-12-03-risk-of-a-change.requirements.md#ng10-a-grade-given-on-the-pull-request)).

### NG8: A second worker that checks the origin

No verifier examines the origin. A second worker costs time and money in each run, and no run showed that the origin of the decider is wrong. The measurements of this change show how frequently it is wrong ([M1](#m1-findings-with-the-origin-existing-that-a-person-judges-as-made-by-the-change)).

### NG9: A base other than the base of the run

The origin compares the change with the base of the run. The base of the run is the commit that the run compares the change with. This proposal defines no second comparison, such as a comparison with the default branch ([RK5](#rk5-the-base-of-a-run-is-not-always-the-base-of-the-full-work)).

## Requirements

### R1: The decider records an origin for each finding

The answer of the decider contains, for each finding, an origin with a value and a basis. This is true for each decision: `fix`, `ask` and `leave` with each reason. This is also true for a finding with the verdict `PLAUSIBLE`. The engine records the origin in the same event as the decision. Thus the ledger contains the origin before a fixer edits a file.

### R2: The value answers one question

The decider answers one question for the defect that the finding names. The question is: without the change, does the same failure occur? Table 2 gives the value for each answer. The examples use a change that edits one branch of a function, `applyDiscount`.

| Answer | Value | Example |
|---|---|---|
| Yes, on the path of use that the finding names, with the same result | `existing` | Before the change, the function divided by zero for a quantity of 0. The change did not edit that line. |
| Yes, but only on a different path, or with a smaller result. The change adds a path to the failure or makes its result worse. | `worsened` | The function never refused a negative amount, and one caller already passed a negative amount. The change adds a second call that passes a negative amount. |
| No. No path of the code without the change reaches the failure. | `introduced` | The branch that the change adds applies the discount 2 times. |

Table 2. The 3 values of the origin.

A failure that only a path of the change reaches is `introduced`, also when the defect is in old code. In the second example, if no caller before the change passed a negative amount, the value is `introduced`.

Some findings name no failure, such as a break of a convention or a cost. For such a finding, the question uses what the finding names: is it there, to the same degree, without the change?

### R3: The basis cites the code, and `existing` cites the base

The basis is one sentence. It says what the decider compared, and it cites the code as `file:line` or as a commit. For `introduced` and `worsened`, the basis cites the part of the change that makes the defect or makes it worse. For `existing`, the basis cites the place in the base of the run where the same defect is.

If the decider cannot cite such a place, it does not record `existing`. It then records `worsened` if the change adds a path to the failure or makes its result worse, and `introduced` in each other case. The basis then says that the decider found no such place.

A citation of the base has one of 2 forms:

- A file that the change does not change has the same lines at the base and at the head. The basis cites it as `file:line`.
- For a file that the change changes, the basis cites the line of the base as `<base>:file:line`. `<base>` is the short form of the commit that the scope block names as the base.

The basis does not cite the path of the copy of the before state that the engine gives to a worker. That path is on one machine only, so a person or a program cannot open it.

### R4: When 2 values fit, the decider records the one that asks more

The order of the values is `introduced`, `worsened`, `existing`. A value that comes first in this order asks more of the change. When 2 values fit a finding, the decider records the one that comes first, and the basis names the other value. A finding with members has one origin. When its members have different origins, the finding takes the one that comes first in this order.

### R5: The origin compares with the base of the run

The decider compares the state of the code at the base of the run with the state after the change. The scope block in the task of each worker gives these 2 states. The origin uses no other state. Thus a defect from an earlier commit of the same branch is `existing` when the run reviews only the last commit.

### R6: Code refuses an answer in which the origin and the decision disagree

Code checks 2 rules in the answer of the decider:

- A finding that the decider leaves with the reason `outside-change-not-regression` has the origin `existing`.
- A basis is not blank.

When an answer breaks a rule, the engine refuses the answer. The decider then answers again, and its task names each rule that the earlier answer broke. This is the procedure for each check of the answer of the decider before this change. The ledger checks the same 2 rules when it reads the event of the decisions.

For the first rule, the text of the refusal tells the decider to change the decision first. An origin `introduced` or `worsened` says that the change made the defect or made it worse. Thus the finding is inside the change: the decider decides `fix` or `ask`, or it gives a different reason. The text permits `existing` only with a place in the base (R3). A wrong `existing` is the error that costs the most ([PD5](#pd5-when-2-values-fit-the-value-that-asks-more)), so the refusal must not lead to it.

Code refuses no other combination. A decision `fix` or `ask` with the origin `existing` is correct for a defect that was in an edited function before the change.

### R7: Code adds a note when the change added the line of an `existing` finding

Code can check one part of the origin without a model. If the origin that applies is `existing`, the defect was in the code before the change. Then the line of the finding is usually not a line that the change added. Code reads the place of the primary candidate of the finding and the patch that the run captured. If the change added that line, the report and the JSON form show a note of an added line.

The note refuses nothing. A change that moves code adds lines that contain an old defect, and `existing` is correct for such a line. A change that edits a line for a different reason also adds that line. An example is a new name or a new argument on the line of an old defect.

### R8: A person records their own origin

`deep-review answer --finding <number> --origin introduced|worsened|existing` records the origin of a person for one finding. `--note <text>` adds a note, and `--run <id>` names the run. Without `--run`, the command uses the newest complete run of the worktree whose decisions contain an origin.

The command edits no file and starts no worker. It records one event, and it writes the copy of the report again. A person can record an origin for the same finding again, and the last one applies. The command refuses a run that is not complete and a run whose decisions contain no origin, and it gives the reason.

### R9: The origin of a person applies, and the origin of the decider stays

The origin that applies to a finding is the last origin of a person, if a person recorded one. In each other case it is the origin of the decider. Each reader of the origin uses this one rule. The ledger keeps the origin of the decider and each origin of a person. The grade of a person replaces the grade of the assessor in the same way ([PD16 of the review that approves](2026-12-04-review-that-approves.requirements.md#pd16-the-grade-of-a-person-replaces-the-grade-of-deep-review)).

The rule of R6 applies only to the answer of the decider. An origin of a person does not change a decision of the decider, and code does not compare the two.

### R10: The report shows the origin in the block of each finding

The report has one block for each finding. After this change, the block has a field `Origin`. It shows the value that applies, who recorded it, and the basis of the decider. These are the 3 forms of the field:

```
Origin: `existing`, recorded by deep-review. <basis>
Origin: `introduced`, recorded by a person on <time>. Note: <note>. deep-review recorded `existing`: <basis>
Check this origin: the change added the line of this finding.
```

The third line comes after the first or the second line when R7 applies. The top of the report and its short form do not change. `deep-review report --finding <number>` prints the block, so it prints the origin too.

### R11: The JSON form gives the origin as data

`deep-review report --json` prints version 7 of the JSON form. Version 7 is version 6 with a field `origin` in each finding. The field contains these parts:

- the value that applies, and who recorded it
- the value and the basis of the decider
- the origin of a person, with its note and its time
- the note of an added line.

The field is null for a finding that has no origin on the record. A program outside this repository can then select findings by their origin, and it does not have to use the severity for that.

### R12: An older run shows no origin

A run that recorded its decisions before this change has no origin. Its report shows no field `Origin`, and the JSON form gives null for each of its findings. The engine reads such a run as before this change. `answer --origin` refuses such a run and says why.

### R13: A run that uses older prompts records the origin too

A person can resume a run with the prompts of an older engine, with `--roles <dir>`. The rubric in those prompts does not define the origin. The task of the decider is code of the engine. It states the 3 values, the question of R2, and the rules of R3, R4 and R6. Thus each decider gets the definitions, with each set of prompts.

### R14: No other part of a review reads the origin

For the same decisions, these things are the same with the engine before this change and with the engine after it:

- the place of each finding in the review that `publish` prints with `--dry-run`
- the findings that the fix pass plans to correct
- the approval decision
- the status of each finding in the report and in the JSON form.

Thus the origin changes none of them. A decision itself can change, because the rubric of the decider changes ([RK2](#rk2-the-new-field-changes-the-decisions-of-the-decider), [M3](#m3-decisions-that-the-new-rubric-changes)). The tasks of the writer, the fixer and the ranking worker do not contain the origin.

### R15: The skills and the README

The README describes the origin, its 3 values, the field of the report, version 7 of the JSON form and `answer --origin`. The step of the 2 skills that runs `deep-review answer` for the user also runs `answer --origin` when the user gives an origin. The text of a skill is a prompt, so this edit is a commit of its own.

### R16: The acceptance runs

A change to deep-review needs real runs before it merges (principle 12 of the vision note). The acceptance runs of this change have 5 parts:

1. `npm run check` and `npm run test:contract` pass at the head of the branch.
2. The author replays the decider 3 times on each of at least 5 recorded runs of earlier acceptance runs. The first 2 replays use the engine of `main`, and the third uses the engine of this change. Each decision of the third replay has an origin with a basis. The author compares the decisions of the replays ([M3](#m3-decisions-that-the-new-rubric-changes)).
3. The author replays the decider on the runs of the judged week ([the section "One week of posted reviews showed the cost"](#one-week-of-posted-reviews-showed-the-cost)). The author compares each origin with the judgment of that week ([M1](#m1-findings-with-the-origin-existing-that-a-person-judges-as-made-by-the-change), [M2](#m2-the-origin-and-the-judgment-of-a-person-for-each-value)). The record of the verification gives only counts, because the repositories are private.
4. deep-review reviews the pull request of this change with the engine of the branch of this change. An installed plugin built from `main` records no origin. The author reads the origin of each finding of that run.
5. If no recorded run of part 2 used Codex, deep-review reviews one pull request on Codex with the engine of this change. This part answers the third open question of the design.

Parts 1, 2, 4 and 5 run before the merge. The merge does not wait for part 3, and a later commit adds its counts to the record of the verification ([PD16](#pd16-the-merge-does-not-wait-for-the-counts-of-the-judged-week)).

## Metrics

### M1: Findings with the origin `existing` that a person judges as made by the change

This is the count of the error that costs the most. The later proposal lets a setting leave an `existing` finding. Then a wrong `existing` removes a defect of the change from what the review asks.

Part 3 of the acceptance runs gives this count for each severity. For part 3, the judgment is the judgment of a model for the judged week, and no person checked it. Part 4 gives the count for the pull request of this change. This change sets no limit for the count, because no behavior uses the origin. The later proposal uses the count to select its defaults.

### M2: The origin and the judgment of a person, for each value

Part 3 of the acceptance runs gives a table: the judgment of the judged week ("the change made it" or "the change did not make it") against the 3 values of the origin. A model made that judgment, and no person checked it. The table shows the errors in each direction. A finding that the judgment gives as not made by the change, with the origin `introduced`, is the second kind of error. Its cost is lower: the review asks for more than a reviewer wants.

### M3: Decisions that the new rubric changes

The rubric of the decider changes, so its decisions can change. R3, R4 and R6 together can move a finding from a `leave` with the reason `outside-change-not-regression` to `fix` or `ask`.

Part 2 of the acceptance runs compares, for each finding, the kind of the decision and the reason of a `leave`. It makes 2 comparisons: the first replay against the second, and the second replay against the third. The first 2 replays use the same engine and the same prompts. Thus the first comparison shows how much the decisions differ with no change of the prompt. The record of a run is not a correct base. The prompts and the task of the decider changed after many of the recorded runs.

Each comparison gives a table: each kind of decision and reason of a `leave` in one replay, against each kind in the other. Part 2 also counts the findings with the reason `outside-change-not-regression` in each replay.

The target has 2 parts:

- The second comparison changes no more decisions than the first.
- The count of the reason `outside-change-not-regression` does not decrease more in the second comparison than it changes in the first.

If part 2 misses the target, the words of the rubric change before the merge, and part 2 runs again.

### M4: Notes of an added line

This is the count of findings with the origin `existing` on a line that the change added (R7). The author reads each such finding of the acceptance runs. The author records 3 counts. The first is the findings in code that the change moved. The second is the findings on a line that the change edited, with the defect in the part that the change kept. The third is the findings with a wrong origin.

### M5: The cost of the field

Part 2 of the acceptance runs gives 3 numbers for each replay. They are the refused answers, the time of the decider, and its cost. A refused answer counts here if R6 or the schema of the origin refused it. For each refusal because of R6, part 2 also records what the next answer changed: the decision or the origin.

Earlier replays of the decider took 5 to 6.5 minutes and cost 1.5 to 2.2 USD for one attempt. The target is that the replay of this change stays in the range of the 2 replays of `main`. Part 2 has at least 15 replays, so it costs about 23 to 33 USD.

### M6: Origins that a person recorded

Each origin of a person is a label on the ledger (principle 10 of the vision note). The count of the origins of a person that differ from the origin of the decider measures the rubric over time. This change does not report this count. A later measurement can read it from the ledgers.

## Product Decisions

### PD1: The field comes before a measurement of the field

On 2026-12-06 the author decided that a field for the origin is the first step. The author rejected a different order: first measure how accurate the judgment is, then add the field. A measurement needs the field, because code cannot read the sentences ([the section "Code cannot read the sentences"](#code-cannot-read-the-sentences)). The author also decided that a later proposal builds the behavior that uses the field.

### PD2: The decider records the origin

On 2026-12-06 the author decided that the decider records the origin. This proposal recommended it, for 3 reasons:

- The decider already answers the question in its check "Regression", and it cites the code for its answer.
- The only reason of a decision that uses the origin is a reason of the decider. With the origin in the same answer, code can compare the two (R6).
- The decider has a replay, `npm run replay-decider`. The ranking worker has none. Thus only the origin of the decider has a measurement on recorded runs.

The author rejected 2 options. In the first, the ranking worker records the origin. That change is smaller, but it has no measurement, and a second rule must say what applies when the reason of the decider disagrees. In the second, the 2 workers each record an origin, and the one that asks more applies. That option changes 2 prompts and 2 events.

The cost of this decision is that the decider reads the sentence of the ranking worker in its task. Thus its origin is not independent of that sentence ([RK9](#rk9-the-decider-reads-the-sentence-of-the-ranking-worker)).

### PD3: Three values, not two

A field with 2 values is sufficient for the later setting, because only `existing` changes what a review asks. But with 2 values, the second example of Table 2 has no correct value. The decider then selects between "the change made it" and "the change did not make it" for a defect that the change made reachable. The value `worsened` gives that case its own name. Thus fewer such cases get the value `existing`.

### PD4: One question defines the 3 values

The question of R2 compares the code with the change and the code without it. A reviewer can answer it from the 2 states of the code, and the decider already compares these 2 states. The question does not ask who wrote the code or how old the code is. A defect in old code is `introduced` when only the change makes it occur. It is `worsened` when code without the change already reaches the failure on a different path, and the change adds a path.

### PD5: When 2 values fit, the value that asks more

The rubric for the severity says: "when two values of one axis both fit, take the lower". The origin goes in the opposite direction, because its errors have different costs.

A wrong `existing` can later remove a defect of the change from what the review asks. A wrong `introduced` asks a change to correct an old defect. The second error costs less. The risk of a change made the same decision for a grade ([its PD19](2026-12-03-risk-of-a-change.requirements.md#pd19-when-two-grades-fit-the-higher-one)).

### PD6: An origin has a basis, and `existing` needs a place in the base

Principle 1 of the vision note says: "A verdict without evidence is not a verdict." A value alone is a statement that a person cannot check. The basis lets a person open the cited code and check the comparison. The value `existing` makes the strongest statement, because a later setting can use it to ask nothing. Thus it needs the place in the base where the same defect is.

The 2 forms of a citation of the base let each reader open that place. They also let the decider cite a file that the change does not change. Such a file is the usual place of a finding left as outside the change.

The engine does not check that the cited place shows the defect. A check of that kind is a judgment, and code cannot make it ([RK1](#rk1-the-decider-records-existing-for-a-defect-that-the-change-made)).

### PD7: The origin compares with the base of the run

Each worker of a run reads the same 2 states: the base of the run and the change. An origin against a different base needs code that no worker reads now. The cost is RK5: with `deep-review review --last-commit`, a defect from an earlier commit of the same work is `existing`.

### PD8: Code compares what it can, and a note does not refuse

Code can check 2 things. The first is that the origin agrees with the reason `outside-change-not-regression`. The second is that the line of an `existing` finding is not an added line.

The first check refuses an answer, because the 2 statements of one answer contradict each other. The second check gives only a note, because moved code makes it wrong in a correct answer. A refusal there forces the decider to change a correct origin.

### PD9: The origin of a person is an event of its own, and it applies

A person records an origin with the command that a person already uses for an answer and for a grade. The origin of a person applies in each direction: a person can change `existing` into `introduced`, and `introduced` into `existing`. The author made this decision for the grade of a person on 2026-12-04, and this proposal follows it ([PD16 of the review that approves](2026-12-04-review-that-approves.requirements.md#pd16-the-grade-of-a-person-replaces-the-grade-of-deep-review)).

In this change, the origin of a person changes only what the report and the JSON form show. With the later proposal, one command of a person can change what a review asks ([RK8](#rk8-one-command-of-a-person-changes-an-origin)).

### PD10: The sentence of the ranking worker stays

This change does not remove the clause of the origin from the reason of the ranking worker. The removal changes a prompt that has no replay (NG2). The cost is that one report can show 2 different statements of the origin: the sentence of the ranking worker and the field ([RK3](#rk3-one-report-shows-2-statements-of-the-origin)). Code reads only the field.

### PD11: The reason `outside-change-not-regression` stays, and code compares it with the origin

The reason and the origin answer different questions. The reason is a rule of scope: deep-review does not edit code outside the change to correct a defect that the change did not make. It applies to each repository and to each severity. The origin is a fact: how the defect relates to the change. A finding with the origin `existing` in an edited function is not outside the change, and the decider decides it as before this change.

The rule of R6 keeps the 2 records consistent. The rubric of the decider states the first condition of the reason with the word `existing`.

### PD12: This change uses the origin for no decision

A behavior that uses the field needs 2 things: a measurement of the field, and a decision of the repository. This change makes the measurement possible. The new rubric can change decisions, and M3 measures that before the merge. The later proposal gives the decision, as a setting whose default is the behavior before the change. On 2026-12-06 the author decided on 2 proposals.

### PD13: The name is `origin`, and the values are `introduced`, `worsened` and `existing`

The rubric for the severity already uses the word origin for this fact. The 3 values use the words of the prompt of the ranking worker: "introduced the defect, made it worse or found it there". `existing` replaces "found it there", because a value names a state of the defect and not an act of the review.

The word `origin` already has 2 other uses in deep-review. The event `checks.planned` records the origin of each check, and `deep-review config show` gives the origin of each setting. Those are fields of other records, and their values differ from the values of this field.

### PD14: The vision note does not change, and the proposal names its departures

This proposal departs in part from principles 1, 9 and 10. The section [Against the vision note](#against-the-vision-note) names each departure and its reason. No departure needs a change of the note.

### PD15: The later proposal decides if the review on a pull request shows the origin

On 2026-12-06 the author decided that this change does not answer this question. The later proposal of NG1 answers it. Thus the review on a pull request does not show the origin in this change, as this proposal recommended (NG4).

A reader reads the review on a pull request first, and this change has no measurement of the field yet. A fact next to each finding there has more weight than a field in the block of the report. The cost is that a reviewer on GitHub does not see the origin until the later proposal.

### PD16: The merge does not wait for the counts of the judged week

On 2026-12-06 the author decided that the merge of this change does not wait for part 3 of the acceptance runs (R16). This proposal recommended it. Part 3 needs the branch of this change and an environment that only the author has. It needs about 72 replays, about 7 hours and about 110 to 160 USD. Its counts decide nothing in this change, because no behavior uses the origin (PD12).

A later commit adds the counts to the record of the verification. The author rejected the other option, which keeps the pull request open until the counts are in the record.

## Against the vision note

This section compares this proposal with the vision note of 2026-11-05. The proposal supports the first property of the premise: each statement has evidence that a person can check later. A departure of this proposal is a point at which it does not follow a principle. This proposal departs in part from principles 1, 9 and 10.

### Principle 1, evidence, not trust

This proposal follows the principle in part. The origin has a basis that cites code, and a person can check it (R3). But no verifier examines the origin (NG8). The principle says that deep-review "marks a finding that no verifier examined". The field of the report says that the decider recorded the origin, so a reader knows that it is the judgment of one worker. The note of an added line marks the one case that code can check (R7).

### Principle 2, record before action

The engine records the origin in the event of the decisions, before a fixer edits a file (R1). The origin of a person is an event of its own (R8). No event replaces an earlier one: the ledger keeps the origin of the decider and each origin of a person (R9).

### Principle 4, deep-review decides; the person answers and writes rules

The origin is not a question of direction. The code answers it, so deep-review decides it and does not ask. A person can correct it, but no part of the review waits for that.

### Principle 5, the core, the questions, and the departures come first

The top of the report does not change. The origin is evidence, and it shows in the block of a finding (R10). The review on a pull request does not change (NG4).

### Principle 6, easy to understand, with little context

The field of the report gives the value as a word of the product and a sentence of the decider. The sentence cites files and lines, so it is evidence and not a text for a reader with little context. This is correct for the block of a finding, which a reader opens to check a statement. The README defines the 3 values in plain words (R15).

### Principle 7, nothing waits for a person

No step waits. A refused answer of the decider runs the decider again (R6). The command of a person runs after the report.

### Principle 9, the rules grow from the answers

This proposal departs from the principle in part. The note says that a proposal is against the vision when it "uses an answer or a reviewed departure one time instead of making a rule from it". The origin of a person applies to one finding of one run, and it makes no rule (NG6).

The reason is that an origin is a fact of one defect in one change. No rule of the repository follows from it. The same pull request can have a later run, and that run does not read the origin of a person (RK11). The record of the origins of a person is a set of labels for the rubric (M6).

### Principle 10, answers are labels

This proposal follows the principle for the origins that a person records on the ledger. It departs for part 3 of the acceptance runs. The principle "does not permit a measurement that we keep outside the ledger". The judgments of that week are outside the ledgers of deep-review, because a pipeline outside this repository collected them. The record of the verification gives the counts and says where the data is not.

### Principle 11, recovery without a person

This change adds one cause of a refused answer of the decider (R6). The engine runs the decider again with the reason, as for each refused answer. The decision phase has 2 attempts, and no other procedure follows them. Thus 2 refused answers stop the run, as each other fault does before this change. The change adds no new kind of stop, but it adds a cause for that stop. M5 counts the refusals.

### Principle 12, a real run is the gate

The acceptance runs include a real run of deep-review on the pull request of this change, and replays on recorded runs of real repositories (R16).

## Risks

### RK1: The decider records `existing` for a defect that the change made

In this change, the effect is small: a reader of the report gives less weight to a real defect of the change. With the later proposal, the effect is larger, because a setting can leave the finding. Four things decrease the risk:

- the basis, with a place in the base for `existing` (R3)
- the rule for 2 values that fit (R4)
- the note of an added line (R7)
- the origin of a person (R8).

The note cannot find one frequent kind of wrong `existing`. Old code on a line that the change did not edit can fail only because a new caller of the change reaches it. That line is not an added line, so the note does not show. M1 measures the errors that stay.

### RK2: The new field changes the decisions of the decider

A decider that must give an origin can decide differently. For example, R3, R4 and R6 can prevent a `leave` of a finding with the reason `outside-change-not-regression`. Then the finding gets `fix` or `ask`, and the fix pass and the review on a pull request change too. The decider can also leave more findings with that reason. M3 measures both directions on recorded runs before the merge, and a missed target changes the rubric.

### RK3: One report shows 2 statements of the origin

The reason of the ranking worker says the origin in a clause, and the field gives the origin of the decider. The two can differ, as they did for 3 of 37 findings before this change. The field says who recorded it. A later change can remove the clause when the ranking worker has a replay.

### RK4: The text of the change changes the origin

A comment or a commit message of the change can say that a defect was there before. The decider reads the change, so that text can move its origin to `existing`. The review that approves accepted the same risk for an approval decision ([its RK5](2026-12-04-review-that-approves.requirements.md#rk5-the-text-of-the-change-changes-the-approval-decision)). The rule of R3 decreases the risk: `existing` needs a place in the base, and a comment in the change is not such a place.

### RK5: The base of a run is not always the base of the full work

With `deep-review review --last-commit`, the base is the commit before the last one. A defect that an earlier commit of the same pull request made is then `existing`. The report gives the scope of the run. A person who reads the origin of such a run must know that base.

### RK6: A correct answer gets a note of an added line

A change that moves a function adds each of its lines. An old defect in that function is `existing`, and the note shows. A change that edits a line for a different reason, such as a new name, has the same effect. A reader can then doubt a correct origin. The note says only what code found, and M4 counts how frequently each case occurs.

The note reads only the place of the primary candidate. A member of the finding on an added line gives no note.

### RK7: A run that started before this change cannot continue with the new prompts

A run records the digest of its prompts when it starts. The engine refuses to resume it with different prompts, and it names the action: resume with `--roles <dir>` and the older prompts. Each edit of a prompt has this effect ([RK5 of the rubric for the severity](2026-11-05-severity-rubric.md#rk5-a-run-started-before-the-change-cannot-resume-after-it)). R13 makes sure that such a run records the origin.

### RK8: One command of a person changes an origin

`answer --origin` needs no evidence. In this change it changes only what the report shows, and the report says that a person recorded the value. The later proposal must state what one command can change in what a review asks. The review that approves did this for a grade ([its RK18](2026-12-04-review-that-approves.requirements.md#rk18-a-grade-of-a-person-causes-an-approval)).

The engine also cannot check that a person ran the command. An agent that runs a skill can run it too. Thus an origin of a person is a record of the command, and M6 counts each such record.

### RK9: The decider reads the sentence of the ranking worker

The task of the decider shows the reason of the ranking worker for each finding. A wrong clause there can lead the decider to the same wrong origin. The rubric tells the decider to compare the 2 states of the code itself and to cite them. M2 measures the result, and it cannot separate this cause from others.

### RK10: The answer of the decider is longer

Each decision gets one more sentence and one more value. The decider can then fail more frequently, or cost more. M5 measures this.

### RK11: The origin of a person does not reach a later run

A later run of the same pull request, after a push or after a fix, gives new ids to its findings. Its decider can record `existing` again for a defect that a person changed to `introduced`. In this change, the effect is only on the report of the later run. With the later proposal, a setting can leave that defect again.

Thus the later proposal must carry the origin of a person to a later run of the same change. It must do this before a setting uses the value `existing`. This proposal does not do it, because no behavior uses the origin.

### RK12: The origin of a person can contradict the decision

A person can record `introduced` for a finding that the decider left with the reason `outside-change-not-regression`. The block of the finding then shows the origin `introduced` above a decision that says the change did not make the defect. No code marks this, because R9 does not compare the origin of a person with a decision.

In this change, no behavior uses the origin, so the decision stays and nothing else changes. A person who wants the finding corrected can correct it, or can run a new review. The later proposal decides if an origin of a person changes a decision of this kind.

### RK13: Version 7 of the JSON form stops a program that reads only version 6

`deep-review report --json` prints version 7 for each run, also for a run from before this change. A program that accepts only version 6 then fails. The design accepts this ([its TD8](2026-12-06-origin-of-a-finding.design.md#td8-version-7-of-the-json-form-for-each-run)), and the README names the new version.

## Open Questions

No open question stays in these requirements. On 2026-12-06 the author answered the 2 open questions that these requirements had. Each answer is now a product decision:

- the origin in the review on a pull request: [PD15](#pd15-the-later-proposal-decides-if-the-review-on-a-pull-request-shows-the-origin)
- the counts of the judged week: [PD16](#pd16-the-merge-does-not-wait-for-the-counts-of-the-judged-week).

The design has open questions that only the acceptance runs can answer ([its section "Open Questions"](2026-12-06-origin-of-a-finding.design.md#open-questions)).

## Terms

This document and the design use the terms below. They also use the terms of the vision note, such as run, finding, decision, verifier, fixer and ledger ([its section "Terms"](../2026-11-05-vision.md#terms)). The 2 documents use rules of language from Simplified Technical English (ASD-STE100): common words with one meaning, short sentences, simple verb forms and the active voice.

- **Origin**: the judgment of how the defect of a finding relates to the change. It has a value and a basis.
- **Value of the origin**: `introduced`, `worsened` or `existing`, as R2 defines them.
- **Basis**: the sentence of the decider that says what it compared, with the code that it cites.
- **Origin of the decider**: the origin that the decider records for a finding.
- **Origin of a person**: the value that a person records for a finding with `deep-review answer --origin`, with an optional note. It has no basis.
- **Origin that applies**: the last origin of a person if the finding has one, and the origin of the decider in each other case.
- **Note of an added line**: what code adds to an origin `existing` when the change added the line of the finding.
- **Base of the run**: the commit that the run compares the change with.
- **Judged week**: the week of posted reviews whose findings a model judged later, as the section "One week of posted reviews showed the cost" describes. No person checked the judgments.
- **Engine**: the program of deep-review.
- **Worker**: one session of a model that does one task of the review.
- **Decider**: the worker that decides each finding.
- **Ranking worker**: the worker that merges the findings and ranks them by severity.
- **Writer**: the worker that writes the sentences of the review.
- **Member**: a finding that the ranking worker merged into a different finding, because the two have one root cause.
- **Rubric**: the part of a prompt that tells a model how to grade.
- **Replay**: a run of one worker again on the record of an earlier run, which changes nothing in that record.
- **Acceptance run**: a real run on a real repository that a change to deep-review must pass before it merges. Principle 12 of the vision note calls these runs the gate.
- **JSON form**: the form of the report that `deep-review report --json` prints for a program.
- **Departure of this proposal**: a point at which this proposal does not follow a principle of the vision note.
