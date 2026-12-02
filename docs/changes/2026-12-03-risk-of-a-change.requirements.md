# Product Requirements: The risk of a change

Technical part: [2026-12-03-risk-of-a-change.design.md](2026-12-03-risk-of-a-change.design.md).

## Summary

deep-review reviews a change with a series of model workers and records each answer on a ledger. Its report, and the review that it posts on a pull request, start with what the change does, what deep-review asks a person, where it went against a written rule and what it did not examine. It says when a person must look by the four conditions of principle 8 of the vision note. Two of them are judgments of the change that the first worker after the survey, the triage, answers with yes or no: whether the change alters a public interface, and whether it affects many files beyond the ones it changes ([R4 of the brief of a run](2026-10-20-run-brief.requirements.md#r4-the-triage-judges-a-public-interface-and-a-wide-effect)).

Nothing in the review says how much is at stake in the change itself. A change in which the review finds no defect can still be the one that a person must look at, such as a migration that deletes a column, and a change with a dozen findings can be the rewrite of a guide. The two conditions do not tell these apart: in the four runs of the gate of the core of the change, the triage judged that a public interface holds in every one. The vision note names, as the third place in which a review runs, "the triage that selects which pull requests from agents a person looks at", and deep-review gives that selection nothing to go on.

After this change a new worker, the assessor, reads the change as submitted and grades its risk: `low`, `medium` or `high`. It chooses the grade whole, and weighs five considerations: how far the effect goes, the weight of what the changed code does, whether the effect can be undone, whether data and interfaces stay compatible, and whether tests cover what changed. Its reasons name facts of the code and the files that show them. It lists each fact that it needed and could not confirm from the repository, and gives a second grade, the worst case: the grade that the change would have if each of those facts turned out the worst way that the repository allows. It judges the two conditions too, and the triage no longer does. The report and the review on a pull request show the risk right below the core of the change. A person records their own grade with `deep-review answer --risk`. A run whose assessor fails still reaches its report, which then says that the risk was not assessed.

The change adds no act on the merge. The review on a pull request stays a comment, and what a repository does with a grade is a later change.

```mermaid
flowchart TD
    S["Survey"] --> T["Triage: the account of the change, and a lead for each angle"]
    T --> F["Finders, verifiers and the decider: the findings and their decisions"]
    T --> A["Assessor: the grade, its reasons, what it could not confirm, the worst case, and the two conditions"]
    P["The patch, the repository and the commit messages"] --> A
    A --> B["Brief: the risk, right below the core of the change"]
    F --> B
    H["A person: deep-review answer --risk"] --> B
    B --> R["Report, short form and JSON form"]
    B --> W["Writer: what is at stake, for a reader of the pull request"]
    W --> V["Review on the pull request"]
```

Figure 1. Where the risk of a change comes from and where it shows after this change.

## Problem

### The review does not say how much is at stake

The findings say what is wrong in a change, and each has a severity, which grades one defect ([a rubric for the severity of a finding](2026-11-05-severity-rubric.md)). None of this says what the change puts at risk when nothing in it is wrong. A pull request that deletes a column of a table, and the field of an API that carried it, can be right in every line. The review then finds nothing, and the change still cannot be undone once it has run, and it breaks every reader of the field. A pull request that rewrites a guide can collect a dozen findings and put nothing at risk. A reader who opens the two reviews sees a short one and a long one, and the short one is the one that needs a person.

### The two conditions answer yes or no, and one of them answered yes in every run

Principle 8 asks the review to name when a person must look, and two of its four conditions are judgments of the change: a change to a public interface, and a change that affects many files. The triage judges each as holding or not ([PD8 of the brief of a run](2026-10-20-run-brief.requirements.md#pd8-the-triage-judges-a-public-interface-and-a-wide-effect-not-a-rule-of-the-engine)). The gate of the core of the change recorded them as a baseline ([its M4](2026-11-09-core-of-the-change-on-the-pull-request.requirements.md#m4-the-reasons-to-look)). In every one of its four runs the triage judged that a public interface holds and that a wide effect does not. The triage of a copy of #130 did not judge the wide effect that the triage of #130's own run had judged, on the same commits. A condition that holds in every run tells a reader nothing about this change. A yes also says nothing of degree: a field added to a response and a field removed from it are both a change to a public interface.

### A person asks which change to look at, and no record answers

The vision note says where this leads: a review runs "as the triage that selects which pull requests from agents a person looks at". After a run, the first thing a person asks is whether the change can merge, and each host answers from the report in its own way (#87). The author judges the risk of a change today after its review, with a skill kept outside this repository, and no record holds the judgment. So it cannot be checked later (principle 1), nothing measures it against what people decide (principle 10), and a second reader of the pull request never sees it.

### The triage judges the conditions beside everything else it does

The triage runs the `SCAN` angle, gives a lead to each of the nine other angles and writes the account of the change, and a triage that fails twice blocks the run. It judges the two conditions from the patch, in one sentence each, for the workers that follow it. On #130 it counted a local typecheck cache among the public interfaces ([RK3 of the core of the change](2026-11-09-core-of-the-change-on-the-pull-request.requirements.md#rk3-the-triages-conditions-are-wrong-or-missed)). That proposal left the rubric of the conditions to a later change and recorded M4 as the baseline for it.

## Goals

A reader who opens the report or the review on a pull request learns, right after what the change does, how much is at stake in it: a grade, the reasons for it with the files that show each one, and what deep-review could not confirm, with how bad the change could be if those facts turned out badly. The grade is a record on the ledger, with its evidence, before any text shows it. A program reads it from the JSON form, and a person can put their own grade beside it. The grade does not depend on what the review found. A run reaches its report whatever its assessor does, and a change never reads as low risk because nobody assessed it.

## Non-Goals

### NG1: An act on the merge

The review on a pull request stays a comment ([PD4 of the review on the pull request](2026-11-01-review-on-the-pull-request.requirements.md#pd4-the-review-is-a-comment)), and the report gives the grade as it gives the facts before a merge, without saying whether to merge ([the non-goal of the report for the person](2026-10-29-report-for-the-person.requirements.md#a-verdict-on-the-merge)). A later change can let a repository state when a review approves a pull request. It would read the grade and the worst case that this change records, and this proposal builds no part of it.

### NG2: A check run, a label, or a store outside the ledger

The grade lives on the ledger and in the forms of the brief. deep-review still posts no check run ([the non-goal of the review on the pull request](2026-11-01-review-on-the-pull-request.requirements.md#no-check-run-and-no-required-check)), sets no label, and writes the assessment to no other store.

### NG3: Facts that a repository declares

No setting and no file lets a repository state how critical it is, and the assessor assumes nothing where the repository is silent. It reads what the changed code does (R4). What is at stake outside the repository, such as the callers of a library in other repositories or the traffic of a service, is what the assessor cannot confirm (R5).

### NG4: A repository's own definitions of the grades

One set of definitions ships in the assessor's role prompt (PD9). Which risks a repository accepts is a rule of its own, and no setting states it here.

### NG5: A rule across runs

Two runs of one change each show their own grade (PD11). Nothing compares the grade of a run with that of an earlier run of the same change.

### NG6: The results of CI

No worker reads the checks of a pull request on GitHub, and a run that only reviews runs no check, as today. The fifth consideration reads the tests in the repository (R6).

### NG7: The description of the pull request

No worker reads it, still ([PD8 of the review on the pull request](2026-11-01-review-on-the-pull-request.requirements.md#pd8-the-request-is-frozen-and-no-worker-reads-it-yet)).

### NG8: The tree after the fixes, and a second revision

The grade is of the change as submitted (PD5). A fix pass does not assess again, and a pull request whose head moved gets its grade from a new run of its new head.

### NG9: A rule written from a person's grade

A person's grade is a record on the ledger (R12). No convention source gets a rule from it, as none gets one from an answer today ([the non-goal of the brief of a run](2026-10-20-run-brief.requirements.md#a-rule-written-from-an-answer)).

### NG10: A grade given on the pull request

A reply on the pull request is still not read ([the non-goal of the review on the pull request](2026-11-01-review-on-the-pull-request.requirements.md#no-answers-from-the-pull-request)). A person records their grade with the command, on the machine that holds the run.

## Requirements

### R1: An assessor grades the risk of every change

Every run configured after this change, of any scope, read-only or fixing, runs one worker in a role of its own, the assessor. It runs after the triage, beside the finders and under the same limit of workers at once, so a run waits for it alone only when it is the last of them to end. It is read-only with a shell, as every worker of the review is.

Its task gives it what every worker after the triage gets, the patch, the scope block with the convention sources and the triage's account of what the change does, and the commit messages of the change as the triage's task gives them (PD8). It reads the triage's account as deep-review's earlier, unverified reading. It is given no candidate, no finding and no verdict (R8), and not the description of a pull request (NG7).

### R2: The grade is `low`, `medium` or `high`, chosen whole

The assessor gives the change one grade. The table gives the three, as the role prompt defines them.

| Grade | When |
|---|---|
| `low` | The effect of the change is limited, and undoing it is easy |
| `medium` | The change can alter how the software behaves for those who use it, or what code outside the change relies on |
| `high` | The change can cause an outage, a loss of data, or an effect that is hard to undo |

The assessor chooses the grade whole. It weighs the five considerations of the next table, and no table or sum combines them (PD2). Each consideration is a question that the code answers.

| Consideration | The question |
|---|---|
| Extent | How far does the effect go when the change runs: one caller, one feature, or everyone who uses the software? |
| Weight | What does the changed code do, and who meets it (R4)? |
| Undoing | What does it take to undo the effect once the change has run: reverting the change, a repair by an operator, or nothing that brings the old state back? |
| Compatibility | Do data written before the change, and code built against an interface as it was before the change, still work after it? |
| Tests | Do tests in the repository exercise the behavior that the change alters (R6)? |

The grade rests on what the assessor confirmed from the repository. When two grades both fit what it confirmed, it gives the higher one, and its reasons say why the lower one fits too (PD19).

### R3: The reasons name facts and files

The assessor gives one sentence that says why the change has its grade, and then its reasons, at least one and at most six. Each reason states one fact of the change, in plain words, and names the files that show it, at most ten. A reason says what the code does, not how sure the assessor is.

The engine checks that each file a reason names is a changed file of the scope, or a file of the repository at its head commit. An answer that names another path fails its check, and the worker runs again as a worker with a failed answer does.

### R4: The weight of what the changed code does is read from the code

The assessor reads the weight from the code: whether what the change alters moves money, signs a person in, holds personal data, deletes or rewrites stored data, or lies on a path that a user of the software meets. It follows what calls the changed code, with its shell, and its reason names the file of the caller.

A name decides nothing. A test fixture named for payments weighs little. A helper with a plain name weighs much when the capture of a payment calls it. The repository declares nothing for this consideration (NG3): changing code that captures a payment and changing one line of a document differ in risk, and the code shows which of the two a change is.

### R5: What the assessor could not confirm, and the worst case

The assessor lists each fact that it needed for the grade and could not confirm from the repository. Each entry says what the fact is, where the assessor looked, and how the grade would differ. It lists a fact only when the fact could raise the grade, and it lists at most four. Two examples: whether code outside the repository reads a field that the change removes, and how many rows a table holds that a migration rewrites.

A statement is not a confirmation. What a commit message says, or a document that the change adds or edits, confirms nothing by itself: the assessor confirms a fact from the code, and from the repository as the base of the change holds it.

The assessor gives a second grade, the worst case: the grade that the change would have if each listed fact turned out the worst way that nothing in the repository contradicts. When it lists no fact, the worst case is the grade. The engine refuses an answer whose worst case is below its grade, one that lists a fact while the two grades are the same, and one that lists no fact while they differ.

### R6: Whether tests cover the change is read from the repository

The assessor answers the fifth consideration from the tests in the repository: whether a test exercises the behavior that the change alters, and whether the change edits or removes tests of it. It runs no check, and it does not ask whether a check passed. A run that only reviews runs no check, and the checks of a pull request belong to the rules of its branch. So the result of a check is never a fact that the assessor could not confirm. That no check ran is still said where the review says what it did not examine, as today.

### R7: The assessor judges the two conditions, and the triage no longer does

The assessor says whether the change alters a public interface and whether it affects many files beyond the ones it changes, each with one sentence and the files that show it when it holds, as [R4 of the brief of a run](2026-10-20-run-brief.requirements.md#r4-the-triage-judges-a-public-interface-and-a-wide-effect) defines the two. The triage's task and its answer drop them. Every reader of the conditions takes them from the assessment: the report, the writer's sentence on each, the reasons to look of the review on a pull request, and the JSON form. A worker of the review no longer gets them with the triage's account, since the finders run while the assessor does.

### R8: The grade does not depend on the findings

The assessor runs beside the finders and reads none of their work. No form raises or lowers a grade by what the review found. The findings say what is wrong in the change, and the grade says what is at stake in it when nothing is wrong.

### R9: The assessment is a record before any form reads it

The engine records the assessor's answer on the ledger when it has checked it: the grade, the sentence and the reasons, the facts not confirmed, the worst case, and the two conditions. The prompt and the answer are frozen in the evidence store, as every worker's are. The brief, which the engine computes from the ledger ([R1 of the brief of a run](2026-10-20-run-brief.requirements.md#r1-the-brief-is-one-value-that-the-engine-computes-from-the-ledger)), carries the assessment, and every form takes it from the brief.

### R10: The risk shows right below the core of the change

In the report, in the short form that a command prints, and in the review on a pull request, the risk comes right after the core of the change, before the count of the findings and what needs a person. It holds, in this order: the grade as a labeled value; the worst case as a labeled value, when it differs from the grade; the sentence that says why; each fact that was not confirmed; and each reason with its files. The engine shows the two grades as data, and writes no sentence of the run itself. The short form gives one line: the two grades, and how many facts were not confirmed.

In the report and in the short form, the sentences are the assessor's, in its own words. In the review on a pull request, the sentence that says why and each fact that was not confirmed are in the writer's words (R11). The reasons follow as the assessor recorded them, folded, with each file a link at the reviewed head. The two grades as labels are part of what the review always posts ([R5 of the review that always posts](2026-11-14-review-that-always-posts.requirements.md#r5-the-floor-always-fits)): a review cut to its floor still gives them. This adds one line to the floor that R5 of that proposal lists. The fold of the reasons is a text that a reader opens to check a statement that stays, so it joins the order in which a review that does not fit loses its pieces ([R2 of the same proposal](2026-11-14-review-that-always-posts.requirements.md#r2-what-does-not-fit-leaves-in-one-order)): it leaves in the second step of that order, whole, before the record of any finding, and the command that prints the brief of the run stands in its place. The rest of the section stays as long as the text of the core does.

The words `low`, `medium` and `high` are explained where a reader first meets them, in one fixed line under the grade, in the report and in the review, its floor included. The short form gives the values alone. The report says under the risk that a model chose the grade and that no verifier examined it, and the review says so where it says how far to trust it, in its floor too.

In the review on a pull request the two conditions stay where they are today, among the reasons to look in what needs a person. In the report they follow the risk, where today they close the account of the change. In both they now come from the assessment.

### R11: The writer explains the risk for a reader of the pull request

The writer's answer gains one part. For a run with an assessment, the writer says in the language of the review, for the reader with the least context, what is at stake in the change and why, from the assessment and the code, and restates each fact that was not confirmed in plain words. The writer decides nothing: it changes no grade, and it adds and removes no reason and no fact.

The engine checks what it can count in the part: that it restates each fact not confirmed and no other, that it names no finding and holds no verdict of the review, and that no text is empty. A run with no recorded assessment has no such part: its writer is asked for none, and nothing is dropped for it. A part that fails twice is dropped alone, and the review then shows the assessor's own sentences under a label that names the worker, as a missing part of the writer's does today ([R8 of the review in the writer's words](2026-11-12-review-in-the-writers-words.requirements.md#r8-a-part-of-the-writers-that-is-missing-gives-way-to-data-and-recorded-words)).

### R12: A person records their own grade

`deep-review answer --risk <grade>` records a person's grade of the change on the ledger of a run that has written its report, with an optional `--note`. A grade equal to the assessor's confirms it, and another one corrects it. A later one takes the place of an earlier one. It starts no fixer, since a grade owes no edit.

From then on the brief gives both: deep-review's grade with its reasons, and the person's grade with its note, marked as the person's. The JSON form gives the two apart, so a program can tell them. A review that was posted is not posted again, as today. The command is refused on a run configured before this change, with the reason (R14).

### R13: A run whose assessor fails still reaches its report

An assessor that does not complete, or whose answer fails its schema or a check, runs once more as a fresh worker, as every role does. After a second failure the run goes on without an assessment. The brief then says, in the place of the risk, that the risk of the change was not assessed, and lists among what the run did not examine that the assessment did not run and that the two conditions were therefore not judged. No form shows a grade of deep-review's for such a run, and none says `low`. A person's grade, when one is recorded, shows as the person's. The run budget and a stop hold for the assessor as for any worker, so an assessor lost with its engine runs again when the run resumes.

### R14: An older run

A run configured before this change has no assessor. Its two conditions are its triage's, as recorded, and its forms show them as they do today. In the place of the risk its forms give one fixed line: that the run was configured before deep-review assessed risk.

### R15: The skills and the README

The README says what the assessor does, what the two grades mean, where they show and how a person records a grade, and that a grade is a model's reading and no act on the merge. Both skills name the line of the risk among the lines of the top of the brief that they show as printed. They still interpret nothing beyond those lines. The step of both skills that runs `deep-review answer` for the user also runs `answer --risk <grade>` when the user gives their own grade.

### R16: The gate

The gate is real runs (principle 12), each read through `publish --dry-run` as well as in its report.

deep-review, built from the branch of this change, reviews the pull request of this change on Claude Code. The engine before this change reviews the same commits of that pull request once, on Claude Code, for M5 and for OQ3 of the design, which both compare with it. The new engine reviews four pull requests in a copy of a public repository that is a service, with migrations and an API, under an account that the author controls: the correction of a document, a change inside one function together with its test, a field added to a response, and a migration that deletes a column together with the field that carried it. The four changes are written for the gate, and two of them, the correction of a document and the deleted column, are cases whose grade nobody doubts. Three of the four run on Claude Code, one of them with `review.language = "ko"` from the repository's file, and one runs on Codex.

For each run, a replay runs the assessor four more times on the task that the run recorded, and the five answers are compared (M2). Before reading a report, the author writes down their own grade of its change, and then records it with `deep-review answer --risk` (M1). The author reads each reason against its files (M3). The design's Verification section records each run, each sample and each reading. The author chooses the repository and approves the cost of the runs.

## Metrics

### M1: A change that the author grades high and the worst case does not

For each change of the gate, the author's own grade beside the assessor's grade and worst case. The target is that no change that the author grades `high` has a worst case below `high`, and that the correction of a document is graded `low` with the same worst case. Every other difference is listed with both reasons.

### M2: One change, one grade

For each run of the gate, the five answers of the assessor on one recorded task: how many runs gave more than one grade, and how many more than one worst case. The target is that the five answers agree in both grades for the correction of a document and for the deleted column, the two changes whose grade a person does not doubt. A difference on the other changes is recorded and read. If a clear case splits, the gate does not pass (PD2).

### M3: Reasons that their files bear out

For each reason of each run, whether the files it names show the fact it states, and for each statement of weight, whether the named caller calls the changed code, by the author's reading. The target is none that fails.

### M4: What was not confirmed

For each run, the facts listed, by kind (code outside the repository, size or traffic, other), and how often the worst case is above the grade and reaches `high`. This has no target. It is the baseline for the later change that decides on these grades (NG1), and RK4 names what it watches.

### M5: The two conditions under the assessor

For each change of the gate, the two conditions as the assessor judged them, whether the author judges each right, and, for the pull request of this change, the conditions that the triage of an earlier engine gives the same commits. This continues M4 of the core of the change and has no target.

### M6: The cost and the time of the assessor

The assessor's time and cost in each run, beside the time of the finders' phase that it runs beside. This has no target. Principle 12 asks that a new worker be measured on a real run.

### M7: A reader with only the top

A fresh session with no other context is given the core of the change and the risk of each posted body, and writes what is at stake and what a person should check. The author compares it with the change. The target is a match in each run, and no word of the section left unexplained.

## Product Decisions

### PD1: A grade of the change, apart from the findings

A severity grades one defect by its effect, its reach and its recovery, and a change with no defect has no severity. What a change puts at risk is a property of the change, so it gets a grade of its own, from a worker that reads no finding. The proposal rejects reading the risk from the findings, such as "high when a critical finding stays open": that counts one fact two times, and it says nothing of the change in which nothing is wrong, which is the case the grade is for.

### PD2: The grade is chosen whole

On 2026-12-03 the author chose a grade that the assessor chooses whole, with reasons, over a value for each consideration that a table turns into a grade. The form is the simplest to build and to read, and the reasons still name facts and files (R3).

The proposal names what this accepts. The first rubric of a severity was this form, a grade defined in words and chosen whole, and its gate did not pass: one consequence was graded two ways in one run ([the problem "A severity chosen whole is a feeling"](2026-11-05-severity-rubric.md#a-severity-chosen-whole-is-a-feeling)). The form that passed gives each axis a value answered by a fact and reads the grade from a table. M2 measures the same failure here, on five answers for one task, and its target can be missed. If a clear case splits, the next step is the form this decision rejects: a value for each consideration, each with its fact, and a table.

### PD3: All five considerations

On 2026-12-03 the author chose the five considerations over the three that the code answers most directly, extent, undoing and compatibility. The two others are defined so that the code answers them too: the weight of what the code does (PD4), and the tests in the repository (R6).

### PD4: The weight is read from the code, and the repository declares nothing

How critical a service is to its business is not written in most repositories, and a setting in which a repository declares it was weighed for this consideration. On 2026-12-03 the author pointed out that the code shows what a change touches: changing code that captures a payment and changing one line of a document differ in risk, and no declaration is needed to see it. So the consideration is the weight of what the changed code does, read from the code and its callers (R4).

The proposal rejects a setting or a file that declares how critical a repository is, and a default when none is given. Each is one more thing for a repository to keep true, and no run has shown a change whose weight the code hides. What the code cannot show, such as the readers of a library in other repositories, goes to the facts not confirmed (R5).

### PD5: The change as submitted is assessed

The grade is of the change that was submitted for review, as the core of the change is ([PD7 of the facts before a merge](2026-10-28-facts-before-a-merge.requirements.md#pd7-the-core-of-the-change-stays-the-change-as-submitted)). On 2026-12-03 the author chose this over the tree after the fixes, and over both. A grade of the fixed tree would differ between a run that only reviews and a run that fixes, and it would grade edits that no reader of the pull request can see.

### PD6: A worker of its own, not the triage

On 2026-12-03 the author chose a new worker over the triage. Two earlier proposals rejected a new worker for a judgment of the whole change, since it "brings its own failures, retries, budget and resume" ([PD2 of the brief of a run](2026-10-20-run-brief.requirements.md#pd2-the-triage-writes-the-core-not-a-new-worker-and-not-the-angle-of-the-intent), [PD2 of the core of the change](2026-11-09-core-of-the-change-on-the-pull-request.requirements.md#pd2-the-writer-writes-the-core-and-the-triages-account-is-its-input-and-its-fallback)). This proposal pays that cost for three reasons. The triage already carries the `SCAN` angle, nine leads and the account, and the assessor follows callers through the repository, which is work of its own. A triage that fails blocks the run, and a failed assessment must not (PD12). And M2 needs the judgment as a unit that runs again alone, on a recorded task, which a part of the triage's answer is not.

### PD7: One judge for the two conditions

On 2026-12-03 the author chose that the assessor takes the two conditions from the triage. The assessor reads the extent of the effect and the compatibility of the interfaces to give its grade, so a triage that kept the conditions would be a second judge of the same facts, and the two could disagree in one review. The proposal rejects keeping both, and it rejects dropping the conditions: principle 8 names them, and they say where to look in terms that a grade does not.

### PD8: The assessor reads the commit messages

On 2026-12-03 the author chose that the assessor reads the commit messages of the change, as the triage and the writer do, over the patch and the repository alone. They state what the change is for, which the code does not always show. The cost is that the words of whoever wrote the change reach the worker that grades it. R5 holds a statement apart from a confirmation, and RK2 names what remains.

### PD9: The definitions ship with deep-review

On 2026-12-03 the author chose one set of definitions in the role prompt over a file in which a repository gives its own. A repository's own definitions are a text of the repository that enters a prompt and changes what a grade means from one repository to the next, and they need a setting and a rule for where that text is read. Which risks a repository accepts is still its own rule (principle 4), and the later change that acts on a grade is where a repository states it (NG1).

### PD10: What is not confirmed is listed apart, and the worst case says what it could mean

On 2026-12-03 the author chose that the assessor grades on what it confirmed and lists apart what it could not, over a grade raised one step by any doubt and over no grade at all. A list alone does not say what a missing fact could cost, and a rule such as "nothing unconfirmed" would hold for almost no change: a repository rarely shows who reads its interfaces from outside. So the author also chose the worst case. It turns each missing fact into the grade that it could lead to, and a later rule can then tell a missing fact that matters from one that does not.

The proposal rejects a level of confidence from the assessor. Principle 1 does not permit a verdict whose evidence is the confidence of the model, and a level names no fact that a person could go and check.

### PD11: Each run shows its own grade

On 2026-12-03 the author chose no rule across runs over "the higher grade stands" and over "the later grade stands". A run then needs no other run to read its own record. The cost is RK6: two reviews of one change can show two grades.

### PD12: A failed assessor does not stop the review

On 2026-12-03 the author chose that the run goes on over a blocked run. The findings of a review do not depend on the grade, and a person would rather read a review that says the risk was not assessed than no review. The review then loses the two conditions for that run too, which RK9 names.

### PD13: The risk sits right below the core

On 2026-12-03 the author chose the place right below the core of the change over the reasons to look in what needs a person, and over the first line of facts. What is at stake belongs with what the change is, and a reader weighs each question and each finding by it. This changes the order that principle 5 gives, and the section against the vision note names it.

### PD14: A person's grade is an answer on the ledger

On 2026-12-03 the author chose that a person corrects a wrong grade with the answer command, and that a sample of the changes not graded `high` is checked apart, over a grade that the person gives before each report and over no grade from a person. A grade given before every report costs a person a step on every change. A missed `high` leaves no record unless someone looks at a change that was not graded `high`, which is what the sample is for. The gate grades every one of its changes before reading its report (R16). How a sample is drawn outside a gate is an open question of the design.

### PD15: The vision note stays, and the proposal names its departures

On 2026-12-03 the author chose to keep the vision note of 2026-11-05 and to name each departure here, as `AGENTS.md` asks, over a new note written first. The section against the vision note lists them, so the next note can decide each.

### PD16: The writer explains, and the engine shows the grades as data

In the review on a pull request the writer says what is at stake, and the engine shows the two grades as labeled values beside it, as [PD1 of the review in the writer's words](2026-11-12-review-in-the-writers-words.requirements.md#pd1-a-model-writes-the-sentences-and-code-states-the-facts) decided for every text and every fact. The assessor is not told the language of the review, as no worker but the writer is ([PD4 of the same proposal](2026-11-12-review-in-the-writers-words.requirements.md#pd4-rejected-tell-each-worker-the-language-of-the-review)), so its sentence of why and its facts not confirmed reach a reader of the pull request only when the writer's part is missing. Its reasons show in every review as it recorded them, folded, as the record of a decision does.

### PD17: The considerations have their own names

The five considerations are named extent, weight, undoing, compatibility and tests. A severity is read from an effect, a reach and a recovery, which are values of one defect. A reader meets both on one page, so the considerations of a change take none of those three names.

### PD18: The grade shows from the first run

On 2026-12-02 the author chose that the report and the review show the grade from the first run that has one, over a grade kept on the ledger and in the JSON form alone until people's grades have measured it. A grade that nobody sees gets no correction, and the labels come from the people who read it. This goes against a decision of the brief of a run, which the section against the vision note names under principle 10.

### PD19: When two grades fit, the higher one

When two grades both fit what the assessor confirmed, it gives the higher one and says why the lower one fits too (R2). The rubric of a severity takes the lower of two values that both fit, since a severity decides only how a finding is shown. A grade of risk says how much a person should look, so a doubt between two grades errs toward the look.

## Against the vision note

This proposal is read against the vision note of 2026-11-05. It departs from principles 5, 8 and 9, in part from principle 10, and from one earlier decision that rests on principle 10, and it names each.

### Principle 1, evidence, not trust

A grade is a model's judgment of the whole change, and no verifier examines it. The proposal does not make it evidence. Each reason names a fact and the files that show it, and the engine checks that the files exist (R3). What the assessor could not confirm is a list of facts, never a level of confidence (PD10). The review says that a model chose the grade and that no verifier examined it (R10), a person can put their own grade beside it (R12), and the gate reads each reason against its files (M3). The proposal accepts an unverified statement near the top of the review, as the core of the change is one, and names the cost as RK3.

### Principle 2, record before action

The assessment is on the ledger before the brief, the writer or any form reads it (R9), and a person's grade is recorded before any form shows it (R12). The form adds no judgment: it shows the grade that the record holds, and no grade when the record holds none (R13).

### Principle 4, deep-review decides; the person answers and writes rules

deep-review gives the grade and reports it, and asks nothing. Which risks a repository accepts, and what follows from a grade, stay with the person: this proposal acts on no grade (NG1) and lets no repository redefine one (NG4).

### Principle 5, the core, the questions, and the departures come first

The proposal departs from this principle. The principle gives the first part of a report and of a review an order: the core of the change, the questions, the departures, and what the run did not examine. The proposal puts the risk between the core and the questions (PD13). The vision note also counts against a proposal one that "increases what the person must read", and this one does: by up to 21 lines at the top of the report, ten of them the facts and the reasons with their files, and by a section with a fold in the review. The reason is that a reader weighs each question and each finding by what is at stake, so the grade is part of knowing what the change is. The next note can say whether the risk joins the order.

### Principle 6, easy to understand, with little context

The proposal serves this principle. The section is written for the reader with the least context: the grades are explained where they appear, each reason says what the code does in plain words, and the writer says what is at stake in the language of the review (R10, R11). In a run whose writer gave no part, a review in another language shows the assessor's sentences in English, which the same principle accepts today for the triage's account. The assessor's reasons show in every review in the words it recorded, which are English, folded under the writer's text, as the record of a decision is shown today.

### Principle 7, nothing waits for a person

Nothing waits on the grade. It blocks no run and no merge, an assessor that fails stops nothing (R13), and a person's grade comes later, by a command, and owes no edit (R12). The principle names the pull request as the surface on which a person answers. A grade is given by the command alone (NG10), so the proposal stops short of the principle there, as the review on the pull request did for its answers.

### Principle 8, say what was not examined, and when a person must look

The proposal departs from this principle in one point. The principle lists the cases in which a person must look, each as "a condition that the report can test", and an earlier proposal held that the list is the vision note's and that a new condition is a change of it ([PD6 of the facts before a merge](2026-10-28-facts-before-a-merge.requirements.md#pd6-the-sentence-on-the-validation-in-the-brief-not-in-the-short-form-or-in-where-to-look)). A grade is a statement of how much a person should look, it is a model's judgment and not a condition that the report can test, and the list does not hold it. The proposal keeps the four conditions as they are and adds the grade beside them, outside the list. The next note can decide whether a grade becomes a condition, such as a change graded `high`.

The proposal serves the rest of the principle. It keeps the two conditions and gives them one judge (R7), and it says in each form when a run did not assess its change (R13).

### Principle 9, the rules grow from the answers

The proposal departs from this principle. A person's grade is used to measure the assessor, and no rule is written from it (NG9), which the principle does not permit for an answer. The reason is that nothing yet writes a rule from any answer, and a grade gives no rule text as the options of an ask do. A later change that carries answers into the convention sources can say what a corrected grade becomes.

### Principle 10, answers are labels

The proposal serves the principle in part, departs from it in part, and departs from one decision that rests on it. A person's grade is a record on the ledger, so the definitions of the grades can be measured against what people decided (R12, M1).

The rest of the gate has no label on the ledger: the reasons (M3), the conditions under their new judge (M5), the reader with only the top (M7), and what the finders lose (OQ3 of the design). The gate measures them by the author's reading, which the principle calls an approximation. The samples of M2 are kept by the replay, outside the ledger of the run, which the principle does not permit for a measurement. The proposal accepts both for this gate, as the rubric of the severity did for its own.

The decision that the proposal departs from is of the brief of a run: "It gives no single score. A score for the triage of many pull requests needs the answers of people as labels first" ([its non-goal](2026-10-20-run-brief.requirements.md#a-score-that-ranks-pull-requests)). This proposal shows a grade before any such label exists (PD18).

### Principle 11, recovery without a person

A failed assessor gets the one fresh retry that every role gets and then gives way, and the run reaches its report (R13). The proposal builds no new recovery.

### Principle 12, a real run is the gate

R16 is real runs on this repository and on a public repository that is a service, chosen because this repository and the libraries of the earlier gates do not show what a migration or an API puts at risk. M1, M2, M3 and M7 have targets that a run can miss, so the gate can fail. The four changes on that repository are written for the gate and are not changes from its history. So the gate shows how the assessor grades cases that were chosen for it, and not how often the changes of a real repository fall in each grade.

## Risks

### RK1: A grade chosen whole differs from run to run

A model that chooses a grade whole can give one change two grades, as the first rubric of a severity did. The definitions of R2 and the rule for two grades that both fit narrow it, M2 measures it on five answers for one task, and PD2 names the step that follows a failure.

### RK2: The words of the change move the grade

The assessor reads the commit messages (PD8), and the change can hold text aimed at a model, in a message, a comment or a document. A sentence such as "no client reads this field" can lower a grade that the code does not support. R5 tells the assessor that a statement confirms nothing, and M3 reads each reason against its files. The check finds a reason whose file does not exist, not one that repeats what the change says of itself. A person's grade (R12) is the record that corrects it.

### RK3: A wrong grade is read first and believed

The grade is near the top, and a reader who sees `low` may read no further. The review says that a model chose it and that no verifier examined it, the worst case and the facts not confirmed stand beside it, and M1 counts each change that the author grades `high` and the worst case does not.

### RK4: The worst case reaches `high` for most changes

An assessor that takes "the worst way" widely gives nearly every change a worst case of `high`, and the second grade then tells a reader nothing. R5 bounds it: a fact is listed only when it could raise the grade, and the worst case is the worst that nothing in the repository contradicts. M4 counts how often it happens.

### RK5: A name misleads the weight

A model can take a name for what the code does. R4 asks for the caller and its file, and M3 checks each statement of weight against the code.

### RK6: Two runs of one change show two grades

With no rule across runs (PD11), a second review of one head can show another grade than the first, and a person can run again until a grade is lower. Each review names its run, and both stay on the ledger. A later change that acts on a grade has to decide what a second run means.

### RK7: A library's stakes are outside its repository

For shared code, what is at stake is in the repositories that use it, which the assessor cannot see. Its worst case is then often above its grade. That errs toward one more look by a person, and M4 records it.

### RK8: The assessor costs one more worker in every run

Every run pays for the assessor, in a review whose cost a person already weighs. It runs beside the finders, so it adds cost and little time. M6 records both.

### RK9: A failed assessor takes the two conditions with it

Today the two conditions fail only with the triage, which blocks the run. After this change an assessor that fails twice leaves a review with no grade and no judgment of the two conditions (R13). The review says so, and the same command on a new run assesses again.

### RK10: Three scales on one page

A reader meets a severity, a verdict and a grade of risk in one review. Each is explained where it first appears, the considerations take no name of a severity's values (PD17), and M7 lists each word that a reader could not follow.

### RK11: A run configured before the change cannot resume after it

A run pins the digest of its roles when it is configured, and this change adds a role and edits the triage's prompt. A resume with other roles is refused with the action to name the old roles directory, as after every edit of a role prompt.
