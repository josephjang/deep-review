# Technical Design: The origin of a finding

Product part: [2026-12-06-origin-of-a-finding.requirements.md](2026-12-06-origin-of-a-finding.requirements.md).

## Summary

The decider gets one more part in its answer: an origin for each finding, with a value and a basis. The engine records it in a new version of the event of the decisions, `decisions.recorded@3`. The same event records the findings whose line the change added. A person records their own origin with `deep-review answer --finding <number> --origin <value>`, and the engine records it as a new kind of event, `origin.judged@1`. One function gives the origin that applies to a finding. The report shows it in the block of each finding, and version 7 of the JSON form gives it as data.

The change adds no worker, no phase and no version of `review.configured`. It changes 2 texts that a model reads. The rubric of the decider is a prompt, and the task of the decider is code of the engine. No code reads the origin to decide, except the rule that keeps the origin and the decision consistent. The new rubric can change decisions, and the acceptance runs measure that ([M3 of the requirements](2026-12-06-origin-of-a-finding.requirements.md#m3-decisions-that-the-new-rubric-changes)). The requirements define the terms that this design uses ([their section "Terms"](2026-12-06-origin-of-a-finding.requirements.md#terms)).

## Non-Goals

### NG1: No worker, no role, no phase

The decider is the only worker that changes. Its role keeps its name, its model and its place in the run. The ranking worker, the writer and the fixer get the same prompts and the same tasks as before this change.

### NG2: No new version of `review.configured`

The event of the decisions does not follow the configuration of a run ([TD1](#td1-a-new-version-of-decisionsrecorded-that-each-run-records)). Thus this change adds no version of `review.configured`, and it changes none of the configurations that the engine writes.

### NG3: No change to `publish`, to the fix pass or to the form of the review

These 4 functions do not read the origin:

- `placeFindings`, which decides the place of a finding in a review
- `routeOf`, which decides the findings that the fix pass corrects
- `findingsCondition`, which is the condition of the findings in an approval decision
- `findingStatusOf`, which gives the status of a finding.

The later proposal changes them.

### NG4: No check of the cited place

The engine does not open the place that a basis cites. It does not check that the place is in the base of the run. A basis is a sentence, and code cannot find the citation in it with certainty. The acceptance runs read the citations ([M1 of the requirements](2026-12-06-origin-of-a-finding.requirements.md#m1-findings-with-the-origin-existing-that-a-person-judges-as-made-by-the-change)).

## Context

### Where the origin is before this change

The prompt of the ranking worker, `roles/fragments/phase4-list.md`, tells that worker to say the origin in the reason of each finding. `rankedFindingSchema` in `src/checkpoint/events.ts` has the fields `id`, `members`, `severity`, `summary` and `reason`. `deciderTask` in `src/review/tasks.ts` prints that reason for each finding, on a line that starts with `merge and rank:`.

The rubric of the decider, `roles/fragments/decider-rubric.md`, has a table of 6 checks. The check "Regression" asks: "Did the change cause what the finding names?" The same file defines the 4 reasons of a `leave`. The reason `outside-change-not-regression` is the only reason of a decision that uses the answer to that check. The steps `before` and `kept` also ask if the change altered a behavior, but they settle a choice, and R6 does not check them.

### The answer of the decider, its check and its record

`deciderOutputSchema` in `src/review/schemas.ts` defines the answer: for each finding, the decision, the grounds, the part that the decision names, the departure and the settled choices. `checkDecisions` in the same file checks the answer against the findings of the task. It collects each fault and throws one `StructuralCheckError` that lists them. The decision phase then starts the next attempt, and `deciderTask` names the faults under the heading "What failed in the earlier answer" ([R9 of the settled choice](2026-11-06-choice-settled-on-the-record.requirements.md#r9-a-refused-answer-is-named-to-the-next-attempt)).

The phase records the checked answer as `decisions.recorded@2`. The reducer `recordDecisions` in `src/checkpoint/review-fold.ts` checks the event again. It makes sure of these things:

- Each ranked finding has one decision.
- A `superseded` finding names a finding with the decision `fix`.
- Each decision follows `settlementRulesV1`.

The engine reads version 1 with an empty list of settled choices.

A run records its decisions one time. Thus the event does not follow the configuration, and the fold accepts each version in each run ([TD1 of the settled choice](2026-11-06-choice-settled-on-the-record.design.md#td1-a-new-version-of-decisionsrecorded-which-any-run-may-record)).

### The events of a person

`answer.recorded@1` is an answer of a person to a finding. It applies to a decision that takes an answer, which is an `ask` or a `fix` that departs from a rule. An answer that selects an edit owes that edit, and an answer pass applies it.

`risk.graded@1` is the grade of a person for the risk of a change. It is about the run, it owes no edit, and it opens no pass ([TD7 of the risk of a change](2026-12-03-risk-of-a-change.design.md#td7-a-persons-grade-is-a-kind-of-event-of-its-own)). `gradeRun` in `src/review/answer.ts` selects the run, appends the event and writes the copy of the report again. `gradeRisk` in `src/command.ts` refuses the flags that apply only to an answer to a finding.

### The report and the JSON form

`briefOf(state)` in `src/review/brief.ts` builds the brief of a run from the fold only. It reads no artifact and no file of the repository. `findingBlock` in `src/review/report.ts` writes the block of one finding. The block gives the place, the summary, the reason of the ranking worker and the evidence. Then it gives the lines of the decision and the lines of the fix. `decisionBlockLines` in `src/review/decision-report.ts` writes the lines of the decision.

`src/review/brief-json.ts` defines each version of the JSON form as a schema of its own. Version 6 is the newest. Each of its findings has the number, the id, the merged ids, the severity, the verdict, the status and the summary.

### The place of a finding in the patch

A run captures the patch of its change as an artifact, and the scope of the run names it. `patchFiles` in `src/replay/decider.ts` reads that patch and gives the files of the change with their parts of the patch. `diffStateOf` in `src/review/pull-request-view.ts` says what a patch does to one line: `added`, `context`, or a state outside the hunks. `placeFindings` uses the place of the primary candidate of a finding.

`contributionEvent` in `src/review/phases.ts` builds the event of a phase from the answer of a worker. Its context, `ContributionContext`, can read the artifacts of the run.

### The replay of the decider

`npm run replay-decider` builds the task of the decider again from the ledger of a recorded run. It uses the engine and the prompts of the checkout that runs it. It checks the answer with `deciderOutputSchema` and `checkDecisions`, and it writes the decisions to a directory. It appends nothing to the ledger of the run.

### The digest of the prompts

A run records the digest of its prompts when the engine configures it. The engine refuses to resume the run with different prompts, and it names `--roles <dir>` as the action. With `--roles`, a newer engine runs with older prompts. Thus the task of a worker, which is code of the engine, must not depend on a definition that only the newest prompts contain.

## Design

### The vocabulary (R2)

`src/review/vocabulary.ts` gets `origins`, the list `['introduced', 'worsened', 'existing']` in the order of R4, with a schema and words for the report. `src/checkpoint/events.ts` gets a new frozen vocabulary, `reviewVocabularyV17`, which is version 16 with `origins`. A test makes sure that the frozen list is equal to the list of `vocabulary.ts`.

### The rubric (R1 to R5)

The fragment `roles/fragments/decider-rubric.md` changes in 3 places. The row "Regression" of the table of checks becomes the row "Origin". One paragraph after the table tells the decider to record the origin. The first reason of a `leave` uses the value `existing`. This is the proposed text of the 3 places. The work can change the words after the first replays, and the record of the verification then says so.

```
| Origin | How does what the finding names relate to the change? | Compare the before state the scope block freezes with the after state, and ask: with the change reverted, does the same failure happen? `existing`: yes, on the path the finding names, with the same result. `worsened`: yes, but only on another path or with a smaller result: the change adds a path to it or makes its result worse. `introduced`: no path of the code before the change reaches it. Cite the lines you compared. |
```

```
**Record the origin of every finding** in `origin`: the `value`, and
one `basis` sentence that says what you compared and cites it, as
`file:line` or a commit. For `introduced` or `worsened`, cite the part
of the change that makes the defect or makes it worse. Give `existing`
only when you can cite where the base has the same defect. A file the
patch does not change reads the same at base and head: cite it as
`file:line`. For a file the patch changes, cite the base line as
`<base>:file:line`, with the short base commit the scope block names.
Never cite the path of a frozen before state: no one else can open it.
When you cannot cite the base, do not give `existing`: give `worsened`
if the change adds a path to the failure or makes its result worse,
else `introduced`, and say in the basis that you found no such place.
When two values fit, give the one that asks more of the change,
`introduced` before `worsened` before `existing`, and name the other
in the basis. A finding with members takes the value of the member
that asks most. For a finding that names no failure, such as a broken
convention or a cost, ask if what it names is there, to the same
degree, without the change. How old the code is and who wrote it
decide nothing: an old defect that only the change makes happen is
`introduced`.
```

```
- `outside-change-not-regression`: acting on it would edit only code
  the patch neither adds nor changes, outside every function the patch
  edits, and its origin is `existing`. A defect in a function the patch
  edits is inside the change, whoever wrote it and whatever its origin.
```

The fragment is a prompt, and its bytes are the product. The edit is one commit, and that commit changes no code.

### The task of the decider (R13)

`deciderTask` gets a part for the origin, after the part for the settled choices. It states the question of R2, one line for each value, and the rules of R3, R4 and R6.

For R3, it states the 2 forms of a citation of the base and the rule against the path of a frozen before state. The scope block of the task gives the before state of a changed file as such a path, so the task must state the rule. It builds the lines of the values from `origins` and a map of meanings in `tasks.ts`. It builds the lines of the steps in the same way, from `settleSteps` and `settleStepMeanings`. The last paragraph of the task, which describes the answer, names `origin` with its 2 parts.

The task states these definitions because a run with older prompts has a rubric without them. The settled choice made the same decision for its steps.

### The answer and its check (R1, R3, R6)

`deciderOutputSchema` adds `origin` to each decision: an object with `value`, one of `origins`, and `basis`, a text of 1 to 400 characters. Each decision must have the field.

A new function in `src/checkpoint/events.ts`, `originFaultsV1`, gives the faults of one decision:

- The decision is a `leave` with the reason `outside-change-not-regression`, and the value is not `existing`.
- The basis is blank after the removal of spaces, periods and Unicode format characters. The function uses `blankOriginText`. It is `blankText` of the rules of the settled choice, and it also removes zero-width characters such as U+200B, which `\s` does not match. `blankText` does not change, because the rules of `decisions.recorded@2` cannot change.

`checkDecisions` calls it for each decision and adds its faults to the list of the refusal. Each fault names the index of the decision and says what to change. For the first fault, the text tells the decider to change the decision first. An origin `introduced` or `worsened` puts the finding inside the change, so it gets `fix`, `ask` or a different reason. The text permits `existing` only with a citation of the base (R3).

`recordedDecisions` in `src/review/phases.ts` maps the answer to recorded decisions with the strict schema of version 2. It uses the schema of version 3 after this change.

### The events and the fold (R1, R6, R8, R9, R12)

One kind gets a version, and one kind is new.

| Event | Payload |
|---|---|
| `decisions.recorded@3` | Version 2 with an `origin` in each decision, and `addedLines`, the ids of the findings whose line the change added |
| `origin.judged@1` | The id of a finding, a value of `reviewVocabularyV17.origins`, and a note or null |

`recordedDecisionSchemaV3` is each variant of version 2 with `origin`. The decision phase records version 3 in each run. It computes `addedLines` before it appends the event ([the section "The note of an added line"](#the-note-of-an-added-line-r7)).

`recordDecisions` applies to version 3 each rule of version 2. It also refuses an event in which a decision has a fault of `originFaultsV1`. It refuses an event in which `addedLines` names an id that is not a decided finding.

The fold also refuses an event in which `addedLines` names one id 2 times. The decisions of the same event already refuse an id that occurs 2 times, and `addedLines` follows the same rule. The rules of version 3 cannot change after the merge ([TD3](#td3-the-phase-and-the-fold-check-the-same-rules)), so this rule is part of version 3 from the start. The engine never records an id 2 times, so the rule refuses no event that a correct engine records.

The reducers of versions 1 and 2 give each decision the origin null and an empty `addedLines`. `RecordedDecision`, the type of a decision in the review state, is the type of the schema of version 2. That schema does not change, because a changed payload is a new version (AGENTS.md). The fold gets a new type for a decision, with `origin`, an object or null. `ReviewState` gets `addedLines`.

The reducer of `origin.judged@1` is in `src/checkpoint/answer-fold.ts`, with the reducer of `risk.graded@1`. It requires an active run with a written report, as that reducer does. It requires that the id is the id of a ranked finding whose decision has an origin. `ReviewState` gets `personOrigins`, which keeps the last event for each finding, with the time of the event. The event is no entry of `review.answers`. Thus it owes no edit and opens no pass.

### The origin that applies (R9)

A new function, `originOf(review, id)`, is in `src/checkpoint/answer-state.ts`, with `standingAnswer`. For a finding whose decision has an origin, it gives these parts:

- `value`: the value of the person if `personOrigins` has the finding, and the value of the decider in each other case
- `by`: `person` or `decider`
- `decider`: the value and the basis of the decider
- `person`: the value, the note and the time of the person, or null
- `addedLine`: true if `value` is `existing` and `addedLines` contains the finding.

For each other finding it gives null. The report and the JSON form call this function, and each later reader of the origin calls it too. The function is in `src/checkpoint/` because the later proposal reads it from the fold.

### The note of an added line (R7)

`patchFiles` moves from `src/replay/decider.ts` to a module of `src/review/`, and `diffStateOf` becomes an export of `src/review/pull-request-view.ts`. The move is a commit of its own with no change of behavior.

When the decision phase builds `decisions.recorded@3`, it reads the patch of the scope through `ContributionContext`. For each ranked finding, it takes the place of the primary candidate, as `placeFindings` does. If the candidate has a place in the repository and `diffStateOf` gives `added` for it, the id of the finding goes into `addedLines`. A finding with no place, a file with no patch and a line outside the hunks give no entry.

`patchFiles` finds the part of each file by its header `a/<path> b/<path>`. Before this change, the capture of the patch used the git configuration of the user. With `diff.noprefix` or `diff.mnemonicPrefix`, the headers had other prefixes, and `patchFiles` found no file. Thus the capture now gives `--src-prefix=a/` and `--dst-prefix=b/` to `git diff`, also for an untracked file. With the default configuration of git, the patch does not change. With other configurations, each worker now reads the default prefixes in the patch.

One case stays. A run captures its patch one time, when it starts. If an older engine captured the patch with other prefixes, and this engine resumes the run before its decision phase, `addedLines` is empty. The note then does not show in that run. This case needs a change of the configuration and of the engine during one run, so the design accepts it.

The event records a fact of the patch, and it does not record the note. The note depends on the origin that applies, and a person can change that origin later. `originOf` computes the note from the 2 records.

### The command (R8)

`deep-review answer` takes `--origin <value>` in `src/command.ts`. It needs `--finding`, and it permits `--note`, `--run` and `--repo`. With `--origin`, the flags `--option`, `--accept`, `--reject`, `--record-only`, `--budget-usd`, `--roles` and `--risk` are a usage error. The command reads `--finding` as `answer` does: the number that the report prints, or an id.

A function `judgeOrigin` in `src/review/answer.ts` is next to `gradeRun`, and it uses the same locks. It takes the run that `--run` names. Without `--run`, it takes the newest complete run of the worktree whose decisions have an origin. It refuses these, each with its reason:

- a run of a different worktree
- a run that is not complete
- a run configured before the decision step, which records no decisions
- a run whose decisions have no origin
- a run that ranked no finding, because such a run records no decisions
- a finding that the run does not have.

It appends `origin.judged@1` and writes the copy of the report again.

The command prints one line first, and then the block of the finding and the path of the report:

```
origin recorded: run <id>, finding <number>, <value>
```

### The report (R10)

`decisionBlockLines` gets the origin of the finding from `originOf` and writes the field `Origin` before the line of the decision. It writes the 3 forms of R10. The basis and the note go through the same function that quotes each text of a worker in the block. `findingBlock` does not change, and no other part of the report reads the origin.

### The JSON form, version 7 (R11)

`briefJsonV7` is a schema of its own. It has the fields of version 6, and each finding has `origin`: null, or an object with the 5 parts that `originOf` gives. `BriefFinding` in `src/review/brief.ts` gets the same field, and `briefOf` fills it from the fold. The short form of the brief and the top of the report do not read it. `deep-review report --json` prints version 7 for each run, and an older run has null for each finding.

### The replay (R16)

The replay of the decider uses `deciderOutputSchema`, `checkDecisions` and the function that maps an answer to recorded decisions. `withDecisions` in `src/replay/decider.ts` writes version 2 of the event, and it writes version 3 after this change. Thus `decisions.json` of a replay with this engine contains the origin of each decision. The replay computes `addedLines` from the same captured patch, and `facts.json` gives the list. The replay needs no new flag.

### An older run and an older engine (R12)

A run with `decisions.recorded@1` or `@2` folds as before this change, with the origin null for each decision. `originOf` gives null, the report writes no field `Origin`, and the JSON form gives null. `judgeOrigin` refuses such a run.

An older engine cannot read `decisions.recorded@3`. It does not open a run that contains this event. It does the same for each run with an event that it does not know.

### The golden fixture

The new version and the new kind change the identity of the checkpoint, so the golden test fails until a new fixture exists. `scripts/golden-checkpoint.ts` gets a run whose decisions are at version 3. That run has one finding for each value, a finding left with `outside-change-not-regression`, an entry of `addedLines`, and 2 events `origin.judged@1` for one finding. `npm run golden -- --output test/fixtures/checkpoints/schema-1-25` writes the fixture. The fixtures up to `schema-1-24` stay, and each must open and fold.

### The skills and the README (R15)

The README changes in these places:

- the description of the decision step
- the description of the block of a finding
- the version of the JSON form
- the list of what `deep-review answer` records.

It gets a short section that defines the 3 values with the examples of Table 2 of the requirements. The step of the 2 skills that answers for the user names `answer --origin`. That edit is a commit of its own, and `npm run build` builds `dist/` again in the last commit.

### The steps of the work

Each step has its tests, and `npm run check` passes at each commit.

1. The vocabulary, `originFaultsV1`, the 2 events, the reducers, `originOf` and the fixture `schema-1-25`.
2. The move of `patchFiles` and the export of `diffStateOf`, with no change of behavior.
3. The schema of the answer, `checkDecisions`, the task of the decider, and `addedLines` in the decision phase. The fake runtime of the tests gives an origin.
4. The rubric of the decider, as a commit that changes only the fragment.
5. The report and version 7 of the JSON form.
6. `answer --origin`.
7. The replay, the contract test, the README, the skills and the build.
8. The acceptance runs, and the record of the verification.

Part 3 of the acceptance runs can complete after the merge ([PD16 of the requirements](2026-12-06-origin-of-a-finding.requirements.md#pd16-the-merge-does-not-wait-for-the-counts-of-the-judged-week)). A later commit then adds its counts to the section Verification.

## Technical Decisions

### TD1: A new version of `decisions.recorded` that each run records

The design follows the settled choice: a run records its decisions one time, so the fold accepts version 3 in each run. The other option is a new version of `review.configured` for each configuration that the engine writes. Its only benefit is that a run from before this change, resumed after it, keeps the older answer. Such a run gets the definitions from the task (R13), so it does not need that benefit.

### TD2: The origin is part of the decision

The origin is in the answer of the decider and in the event of the decisions. A different option is an event of its own, such as `origins.recorded@1`, from the same answer. That option permits a run that has decisions and no origins, and each reader must then handle that state. With one event, a run after this change has an origin for each decision or no decision.

### TD3: The phase and the fold check the same rules

`checkDecisions` refuses an answer before the engine records it, so the decider answers again. The fold refuses an event that breaks the same rules, so a fault of the engine cannot record one. The settled choice made this decision for its rules ([its TD3](2026-11-06-choice-settled-on-the-record.design.md#td3-the-phase-and-the-fold-both-hold-the-rules-of-the-settlement)). The cost is the same: the rules of version 3 do not change after the merge, and a new rule is a new version.

### TD4: The origin of a person is a kind of event of its own

`answer.recorded@1` applies to a decision that takes an answer, and its answer selects an option or accepts a departure. An origin applies to each decided finding, and it selects no option and owes no edit. A new version of `answer.recorded` needs an exception in each of these rules. `origin.judged@1` needs none. The name follows `risk.graded@1`: a person graded the risk, and a person judged the origin. The command stays `deep-review answer`, which a person already knows.

### TD5: The event records the added lines, and the note is computed

The brief reads the fold only, and the fold reads no artifact. Thus a reader of the report cannot compute the note from the patch. The decision phase can read the patch, so it records the fact that the note needs. A boolean list is sufficient, because the note has one condition: the change added the line.

The fold does not check `addedLines` against the patch, because it cannot read the patch. It checks only that each id is a decided finding. The design rejects a record of the note itself, because the note changes when a person records an origin.

### TD6: The basis is a text, and the engine checks only that it is not blank

A structured citation, such as a path and a line in the base, lets code check that the file exists in the base. But a basis frequently cites 2 places, or a commit, and a structure for each case costs the decider more than it gives. The grounds of a decision are a text with citations for the same reason. The cost is NG4: no code checks the citation.

### TD7: `originOf` is the only reader of the 2 records

Each place that shows or uses an origin calls `originOf`. No place reads `decision.origin` or `personOrigins` directly, except the function and the fold. Thus the rule of R9 is in one place, and the later proposal changes no reader when it uses the origin.

### TD8: Version 7 of the JSON form for each run

The JSON form has one current version, and `report --json` prints it for each run that the engine can read. An older run gives null for the origin, as it gives `older` for the risk in version 6. A program that checks the version number of the JSON form must accept 7.

## Open Questions

### OQ1: Does the decider follow the rule for 2 values that fit?

The rule of R4 is against the habit of a model to select the middle value. The first replays show how frequently the decider records `worsened`. They also show if the basis names the other value. If the share of `worsened` is high, the words of the rubric change before the merge.

### OQ2: How frequently is an `existing` finding on an added line moved code or an edited line?

No recorded run answers this, because no run recorded an origin. M4 of the requirements gives the counts. If the change moved the code of most such findings, a later change can read the removed lines of the patch to find a move. If the change edited most such lines, a later change can compare the line with its removed line. If the note is wrong for most findings, a later change can remove it from the report.

### OQ3: Does the decider complete with the longer answer on Codex?

The replays of the acceptance runs use the runtime of each recorded run. If no recorded run used Codex, the acceptance runs add one real run on Codex.

## Test Strategy

### R1, R3 and R6: The answer and its check

Tests of `checkDecisions` give an answer with each fault of `originFaultsV1` and make sure that the refusal names the index and the rule. They make sure that the engine accepts `fix`, `ask` and each other reason of a `leave` with each of the 3 values. A test of `deciderTask` makes sure that the task contains the question, the 3 values and the 2 rules. It also makes sure that the task states the 2 forms of a citation of the base. The task must also forbid the path of a frozen before state. It also makes sure that the task shows the faults of a refused answer.

### R1, R8, R9 and R12: The events and the fold

Tests of the fold make sure of these things:

- Version 3 folds with an origin for each decision.
- Versions 1 and 2 fold with the origin null.
- The fold refuses an event with a fault of `originFaultsV1`.
- The fold refuses an entry of `addedLines` for an id that is not decided.
- The fold refuses an id that `addedLines` names 2 times.

Tests of `origin.judged@1` make sure of these things:

- The last event applies, and the earlier events stay in the ledger.
- The reducer refuses a run with no origin.
- The reducer refuses a finding that the run does not have.

The golden test makes sure that the fixture `schema-1-25` folds to what it recorded, and that each older fixture opens and folds.

### R7: The note of an added line

A test of the decision phase uses a patch with one added line, one context line and one file with no patch. It makes sure that only the finding on the added line is in `addedLines`. A test of `originOf` makes sure that the note is true only when the value that applies is `existing`. It also makes sure that an origin of a person changes the note.

### R8: The command

Tests of the command make sure of these things:

- the usage errors
- the run that the command selects with no `--run`
- each refusal, with its reason
- the line that the command prints.

One test makes sure that the command starts no worker and edits no file of the worktree.

### R10 and R11: The report and the JSON form

Tests of the report make sure of the 3 forms of the field, with a basis that contains characters of Markdown. Tests of the JSON form use 3 runs: a run with origins, a run with an origin of a person, and an older run. They make sure that version 7 passes its schema for each run.

### R13: A run with older prompts

A test makes sure that the task of the decider contains the definitions, so they do not depend on the role prompt. The contract test of resumable runs gives an origin in each answer of its decider. It makes sure that a run that stopped in the decision phase records version 3 after a resume.

### R14: No other part of a review reads the origin

The tests compare 4 results with their values from before this change:

- the places that `placeFindings` gives
- the plan that `planFixes` gives
- the approval decision
- the status of each finding.

They use the runs of the golden fixtures and the runs of the tests of the form. The tests of these functions from before this change must pass with no edit of an expected value. The only exception is the version of the JSON form.

Those runs have no origin, so a reader that wrongly reads the origin passes them. Thus one more test changes only the origin. It takes one run with `decisions.recorded@3`. It gives each finding each of the 3 values, and it adds `origin.judged@1` and entries of `addedLines`. It makes sure that the 4 results are the same for each of these variants. This test protects TD7.

### R16: The acceptance runs

The record of the verification gives, for each part of R16, what ran and the counts of M1 to M5. It names each run by its repository and its pull request when these are public, and by a count when they are not.

## Verification

The checks below ran on Linux with Node 26.13.1, at the commit "chore(dist): Rebuild for the origin of a finding", the head of the steps 1 to 7 of the work.

`npm run check` passed: lint, typecheck and 4248 tests. 4235 tests passed, the runner skipped 13, and none failed. The tests include the golden fixture `schema-1-25`, committed with "feat(checkpoint): Record the origin of a finding on the ledger". It contains a run with one finding for each value and a finding left with `outside-change-not-regression`. The run also has an entry of `addedLines` and 2 events `origin.judged@1` for one finding. Each older fixture still opens and folds.

`npm run test:contract` passed with 129 tests and no failure. The contract test now stops the fix run during the work of its decider. It also stops the run after the end of the decider, before the engine records its decisions. Each stop keeps the contract, and the run with no stop records its decisions at version 3 with an origin for each finding.

`npm run verify` passed: both artifacts match `dist/`. `npm run typecheck` and `npm run lint` passed at each commit of the series, from "feat(checkpoint): Record the origin of a finding on the ledger" to the head.

After part 2, the author asked to remove 2 departures from this design. The commit "fix(review): Show the time of a person's origin, not only the day" changed the line of the origin of a person. Before it, the line gave only the day, such as `recorded by a person on 2026-12-06 (UTC)`.

Now the line gives the time that the ledger recorded, such as `recorded by a person on 2026-12-06T04:12:33.123Z`. This is the form of R10, and the line of the answer of a person uses the same form for its time. Thus 2 origins of one finding on one day show which is later. The JSON form did not change.

The commit "docs(changes): Record the duplicate ids and the time of a person's origin" adds to this design the rule that refuses an id that `addedLines` names 2 times. The fold already had this rule, and its test is in the first commit of the series. The commit "chore(dist): Rebuild for the time of a person's origin" builds `dist/` again. These changes do not change the decider, so part 2 below did not run again.

The checks below ran on Linux with Node 26.13.1 at the commit "chore(dist): Rebuild for the time of a person's origin". `npm run check` passed: lint, typecheck and 4249 tests. 4236 tests passed, the runner skipped 13, and none failed. `npm run test:contract` passed with 129 tests and no failure. `npm run verify` passed: both artifacts match `dist/`. `npm run typecheck` and `npm run lint` passed at each of the 3 commits.

### Part 2 of the acceptance runs

The replays ran on 2026-12-06 with `npm run replay-decider`, on Claude Code 2.1.337. Each replay used the model and the effort of the decider of its recorded run: opus at effort high. The first 2 replays of each run used the engine of `main` at the commit "docs(changes): Record the check of the Codex plugin after the merge". The third replay used the engine of this branch, with the roles of this branch. The ledgers of the recorded runs and of the replays are on the machine of the author and are not in the repository.

The 5 recorded runs are the 5 most recent runs on Claude Code of the acceptance runs of [the risk of a change](2026-12-03-risk-of-a-change.requirements.md):

| Run | Change | Findings |
|---|---|---|
| d9a74797 | the correction of a document, on the copy of linkding | 2 |
| aa690579 | the third change, on the copy of linkding | 10 |
| 59e36115 | the deleted column, on the copy of linkding | 12 |
| 1d8a395f | pull request 140, reviewed by the engine before the risk of a change | 31 |
| 096d289a | pull request 140, reviewed by the engine of the risk of a change | 38 |

The second change of those acceptance runs is more recent, but its run used Codex. Codex reports no cost, so a replay on Codex cannot be held to the limit of the cost. Thus no replay of part 2 used Codex, and part 5 of R16 is still necessary. The 2 runs of pull request 140 reviewed the same commit. The clones of these runs contain the edits of their fixes. Thus their replays ran in one new clone at that commit.

Each of the 15 replays ended with exit code 0. Each decision of the 5 replays of this branch has an origin with a basis: 93 of 93. No basis cites a path of a frozen before state.

#### M3: Decisions that the new rubric changes

The first comparison is the first replay of `main` against the second. The second comparison is the second replay of `main` against the replay of this branch. Each comparison uses the 93 findings of the 5 runs.

| Comparison | Decisions that changed | Findings with `outside-change-not-regression`, before and after |
|---|---|---|
| First (`main` against `main`) | 13 | 9, then 8 |
| Second (`main` against this branch) | 12 | 8, then 8 |

The table below gives each kind of decision that changed, with its count in each comparison. A kind of `leave` shows its reason.

| From | To | First comparison | Second comparison |
|---|---|---|---|
| `fix` | `ask` | 3 | 3 |
| `fix` | `leave` (`settled`) | 3 | 0 |
| `fix` | `leave` (`intended`) | 1 | 0 |
| `fix` | `leave` (`outside-change-not-regression`) | 0 | 1 |
| `ask` | `fix` | 1 | 1 |
| `ask` | `leave` (`settled`) | 1 | 0 |
| `ask` | `leave` (`intended`) | 1 | 0 |
| `leave` (`superseded`) | `fix` | 1 | 0 |
| `leave` (`superseded`) | `leave` (`settled`) | 1 | 0 |
| `leave` (`outside-change-not-regression`) | `fix` | 1 | 0 |
| `leave` (`outside-change-not-regression`) | `ask` | 0 | 1 |
| `leave` (`settled`) | `leave` (`intended`) | 0 | 2 |
| `leave` (`settled`) | `leave` (`superseded`) | 0 | 1 |
| `leave` (`settled`) | `fix` | 0 | 1 |
| `leave` (`intended`) | `leave` (`settled`) | 0 | 1 |
| `leave` (`intended`) | `ask` | 0 | 1 |

The next table gives the count of each kind of decision in each replay, and the decisions that did not change in each comparison.

| Kind | Replay 1 of `main` | Replay 2 of `main` | Replay of this branch | Same in the first comparison | Same in the second comparison |
|---|---|---|---|---|---|
| `fix` | 53 | 49 | 47 | 46 | 45 |
| `ask` | 9 | 9 | 13 | 6 | 8 |
| `leave` (`settled`) | 10 | 15 | 12 | 10 | 11 |
| `leave` (`intended`) | 10 | 12 | 12 | 10 | 10 |
| `leave` (`outside-change-not-regression`) | 9 | 8 | 8 | 8 | 7 |
| `leave` (`superseded`) | 2 | 0 | 1 | 0 | 0 |

The count of `outside-change-not-regression` in the 3 replays of each run:

| Run | Replay 1 of `main` | Replay 2 of `main` | Replay of this branch |
|---|---|---|---|
| d9a74797 | 1 | 1 | 1 |
| aa690579 | 6 | 5 | 5 |
| 59e36115 | 1 | 1 | 1 |
| 1d8a395f | 0 | 0 | 0 |
| 096d289a | 1 | 1 | 1 |

The target of M3 is met. The second comparison changed 12 decisions, and the first changed 13. The count of `outside-change-not-regression` did not decrease in the second comparison. It decreased by 1 in the first. Thus the words of the rubric did not change.

The replay of this branch has 4 more questions than each replay of `main`. Of the 12 decisions that changed in the second comparison, 5 became `ask`. The replays do not show if the origin causes this, or the variation of the model.

#### M4: Notes of an added line

2 findings of the replays of this branch have the origin `existing` on a line that the change added. The first is finding SCAN-1 of run d9a74797. The change edited the line of the document and kept the wrong sentence. Thus it is an edited line, with the defect in the part that the change kept.

The second is finding SWEEP-6 of run 096d289a, on a line of a new file. Its decision narrowed the finding to 2 functions that the patch does not change. The origin is correct for those functions, and the finding is in none of the 3 counts.

| Count | Findings |
|---|---|
| Code that the change moved | 0 |
| An edited line, with the defect in the part that the change kept | 1 |
| A wrong origin | 0 |
| None of the 3 | 1 |

#### M5: The cost of the field

The engine refused no answer of a replay of this branch, by R6 or by the schema of the origin. Thus no answer changed after a refusal of R6. In 3 replays of `main`, the engine refused one answer. The rule of each refusal was that a settled choice names the candidates of its verifiers. The engine accepted the second answer of each of these replays.

| Run | Replay 1 of `main` | Replay 2 of `main` | Replay of this branch |
|---|---|---|---|
| d9a74797 | 27.3 s, 0.26 USD | 31.9 s, 0.28 USD | 22.6 s, 0.25 USD |
| aa690579 | 91.5 s, 0.48 USD | 101.8 s, 0.57 USD | 104.6 s, 0.58 USD |
| 59e36115 | 302.6 s, 1.40 USD, 2 answers | 322.2 s, 1.57 USD, 2 answers | 181.0 s, 0.78 USD |
| 1d8a395f | 182.9 s, 1.20 USD | 177.4 s, 1.20 USD | 232.0 s, 1.57 USD |
| 096d289a | 647.7 s, 3.58 USD, 2 answers | 376.3 s, 2.09 USD | 410.7 s, 2.40 USD |

The time and the cost are those of the decider, summed over its answers. The replay of this branch is in the range of the 2 replays of `main`, or below it, for 3 runs. It is above the range for 2 runs. For aa690579, it is above by 3 % in the time and 2 % in the cost. For 1d8a395f, it is above by 27 % in the time and 31 % in the cost. Thus the target of M5 is not met for 2 of 5 runs.

The 15 replays cost 18.21 USD. They ran 3 at a time and took 19 min.

#### OQ1: The rule for 2 values that fit

The replays of this branch gave `introduced` 62 times, `worsened` 16 times and `existing` 15 times. The share of `worsened` is 17 %.

3 of the 16 bases of `worsened` name `existing` as a value that fits a part of the finding. The other 13 bases name no other value. Of the 16 findings with `worsened`, 10 are about the design or a copy of code, such as a fourth copy of a helper. They are not about a failure. The author decides if the share is high. The words of the rubric did not change for OQ1.

### Part 3 of the acceptance runs

Part 3 ran on 2026-12-08, after the merge ([PD16 of the requirements](2026-12-06-origin-of-a-finding.requirements.md#pd16-the-merge-does-not-wait-for-the-counts-of-the-judged-week)). The author ran it on the machine that keeps the ledgers of the judged week. The engine was `main` at the commit "docs(changes): Record parts 4, 5 and 7 of the acceptance runs of R28". That engine contains this change and the settings of [what a review asks of a change](2026-12-06-what-a-review-asks.requirements.md).

The judged week has judgments for the findings of 56 pull requests. For 36 of them, the judgments and the report of the recorded run agree. They give the same count of findings, in the same order, with the same severity and the same verdict. Part 3 used these 36 runs. They have 624 findings. A judgment exists only for a posted finding that is critical or major, and 135 of the 624 findings have one.

`npm run replay-decider` ran one time for each run, with the model and the effort of the recorded decider. Each of the 36 replays completed, and each of the 624 decisions has an origin. The engine refused 1 of 37 answers, because its decision settled a choice that no verifier named. The engine accepted the second answer. The replays cost 41.90 USD, and they read copies of the ledgers.

The ledgers, the judgments and the output of the replays are on the machine of the author and are not in the repository. The repositories of that team are private, so this record gives only counts.

A model made the judgments of that week, and no person checked them ([the section "One week of posted reviews showed the cost"](2026-12-06-origin-of-a-finding.requirements.md#one-week-of-posted-reviews-showed-the-cost)). A judgment says which pull request wrote the code that the finding names.

Part 3 reads the answer "the reviewed pull request" as "the change made it". It reads each other answer as "the change did not make it". This is not the question of the origin. Thus a difference in the table of M2 has one of 3 causes. The origin is wrong, the judgment is wrong, or the 2 questions differ.

#### M2: The origin and the judgment of the judged week

The rows are the judgments, and the columns are the origins that the decider recorded in the replays.

| Judgment | `introduced` | `worsened` | `existing` | Total |
|---|---|---|---|---|
| The change made it | 95 | 0 | 1 | 96 |
| The change did not make it | 27 | 8 | 4 | 39 |
| Total | 122 | 8 | 5 | 135 |

The decider gave `existing` to 5 of the 135 findings. It gave `existing` to 4 of the 39 findings that the judgment gives as not made by the change. It gave `introduced` to 27 of the 39 and `worsened` to 8. The judgment gives no answer for a defect that the change made worse.

The next table gives the origin of each of the 624 findings, by severity.

| Severity | `introduced` | `worsened` | `existing` | Total |
|---|---|---|---|---|
| critical | 16 | 0 | 2 | 18 |
| major | 106 | 8 | 3 | 117 |
| minor | 444 | 21 | 24 | 489 |
| Total | 566 | 29 | 29 | 624 |

#### M1: Findings with the origin `existing` that the judgment gives as made by the change

The count is 1 for major and 0 for critical. A minor finding of that week has no judgment, so part 3 gives no count for minor.

The 1 finding is on a line that the change added. The recorded run and the replay both left it as intended. Thus no setting changes what a review asks for it.

#### A second judgment, with the question of the origin

The judgment of that week does not ask the question of the origin. Thus, on 2026-12-08, a model judged the 135 findings again with the question of the rubric: with the change reverted, does the same failure happen? The model ran in sessions of its own. It got the title, the place and the evidence of each finding, and it read the code at the base and at the head. It did not get the origin or the decision of the decider, and it did not get the first judgment.

The model also did not get the 2 rules of the rubric that select a value. The first rule forbids `existing` when the decider cannot cite the base. The second rule selects the value that asks more of the change when 2 values fit. The model gave the value that fits best. No person checked this judgment.

3 of the 36 pull requests move the work of stored procedures of a database into the code of the application. The repository does not contain the text of the procedures. For 24 findings of these pull requests, the model judged a second time, with the text of 2 procedures as the code of the base. The counts below use that second answer for the 24 findings.

The rows are the values of the second judgment, and the columns are the origins of the decider.

| Second judgment | `introduced` | `worsened` | `existing` | Total |
|---|---|---|---|---|
| `introduced` | 88 | 2 | 0 | 90 |
| `worsened` | 6 | 3 | 0 | 9 |
| `existing` | 28 | 3 | 5 | 36 |
| Total | 122 | 8 | 5 | 135 |

The 2 agree for 96 of the 135 findings. Each of the 5 findings with `existing` of the decider has `existing` in the second judgment too. For 37 of the 39 differences, the decider gave the value that asks more of the change.

The second judgment gives `existing` to 31 findings for which the decider gave a different value. A model read the 2 reasons of each of these findings and gave each finding a cause. No person checked the causes.

| Cause | Findings |
|---|---|
| The change moves the work of a stored procedure into the code of the application. The behavior from before the change is outside the repository, so the decider cannot cite the base. | 22 |
| The change adds a check that the base did not have. The check stops some cases of a failure and leaves one path open. The decider cited the new check as the part of the change that makes the defect. | 5 |
| One finding names a new element of the change and a failure of the base. The decider cited the failure of the base and gave the value that asks more. | 4 |

For the first cause, the decider followed the rubric, and its input is the limit. With no text of the procedures, the model of the second judgment gave `introduced` to 18 of the 24 findings. With the text, it gave `existing` to 22 of them.

For the second cause, the definition of R2 fits `existing`: with the change reverted, the open path fails in the same way. But the judgment of that week gives 2 of the 5 findings as made by the change. The third cause is the rule for 2 values that fit, and the decider applied it as the rubric says.

The other 8 differences are between `introduced` and `worsened`. No setting reads that difference.

#### What part 3 shows

The decider seldom gives a wrong `existing`. M1 is 1 of 135, and that finding has the decision `leave`. The decider also seldom gives `existing`. It gave `existing` to 4 of the 39 findings that the first judgment gives as not made by the change. It gave `existing` to 5 of the 36 findings that the second judgment gives as `existing`.

Thus a setting that reads `existing` leaves few findings in such a week. [The verification of what a review asks of a change](2026-12-06-what-a-review-asks.design.md#the-counts-of-the-judged-week) gives those counts.

This change does not change the rubric after part 3. A later proposal decides if the first 2 causes need a change of the rubric or of the input of the decider.

Part 3 has these limits. Models made both judgments. Each run has one replay, and no replay used the engine from before this change. Thus part 3 does not separate an error of the origin from the variation of the model. The replay and the recorded run give the same decision, with the same reason for a `leave`, for 528 of the 624 findings.

The 36 runs are one week of one team. 3 of them move stored procedures, and this makes the first cause large.

### Part 4 of the acceptance runs

deep-review reviewed pull request 149, the pull request of this change, as run c6d449ed on 2026-12-06. The engine was the built output of the branch at the commit "chore(dist): Rebuild for the time of a person's origin", on Claude Code 2.1.337. The run used a copy of that engine outside the worktree, so the fix pass did not change the engine during the run.

The review took 23 min and 20.17 USD. It found 11 findings: 1 critical and 10 minor. The decider decided 6 to fix and 5 to leave, and it asked no question. `publish --dry-run` gave 6 findings a comment on a line and put 5 in the body. Then `publish` posted the review with 6 comments on lines, and a second `publish` posted nothing.

The origin of each finding:

| Value | Findings |
|---|---|
| `introduced` | 10 |
| `worsened` | 1 |
| `existing` | 0 |

The change adds most of the code that the findings name, so 10 of 11 are `introduced`. Finding 8 is `worsened`. The base already chose the rules of the decisions by their version, and the basis cites that place as `<base>:file:line`. Each basis cites the code, and no basis cites a path of a frozen before state. No finding has the note of an added line.

The fix pass of the same run took 10 min and 4.57 USD, so the run cost 24.74 USD. Each check passed before and after the fixes. The 6 fixes are these commits:

- "fix(scope): Pin git's default prefixes in the captured patch", for the critical finding. The section "The note of an added line" describes the change.
- "fix(review): Read the origin through originOf in whyNotJudgeable"
- "fix(checkpoint): Count a basis of zero-width characters as blank"
- "fix(review): Name a run before the decision step in answer --origin"
- "refactor(review): Read the added lines from placeFindings"
- "refactor(checkpoint): Reuse the origin types in FindingOrigin"

Before the push, 4 subjects became shorter and the bodies got lines of 72 columns, with the same trees. One sentence of a message named edits of a different commit, and the message no longer has it.

A reviewer who did not see the run then read the 8 commits of the fix pass. It found no defect of high or medium severity. It found 2 small defects. The commit "fix(review): Say which characters a blank basis may hold" corrects one. The second paragraph about the prefixes above records the other.

### Part 5 of the acceptance runs

No replay of part 2 used Codex, so deep-review reviewed one pull request on Codex. It is pull request 2 of the public copy of linkding. It was the second change of the acceptance runs of [the risk of a change](2026-12-03-risk-of-a-change.requirements.md).

The run is 8865d196, on 2026-12-06, with Codex CLI 0.174.0. The engine was the built output of the branch at the commit "chore(dist): Rebuild for the words of a blank basis". The run only reviewed, and it posted nothing. Codex reports no cost.

The run took 15 min. The decider completed in 138.7 s at its first attempt, and the engine refused no answer. Thus the answer of the decider with the origin completes on Codex, which answers OQ3. The decider decided 5 findings to fix and 5 to leave, and it asked no question. The writer failed 2 times with "Codex used mcp_tool_call, which the worker is not given", as in the earlier run of this change on Codex. That failure is issue #99, and it does not come from this change.

The origin of each finding:

| Value | Findings |
|---|---|
| `introduced` | 1 |
| `worsened` | 1 |
| `existing` | 8 |

Each basis of `existing` cites the base as `<base>:file:line`. 2 findings with `existing` have the note of an added line. Each is on a line that the change edited, and its basis says that the same line of the base has the same defect. Thus M4 counts each as an edited line, with the defect in the part that the change kept. The decider decided `fix` for 2 critical findings with `existing`. Their defects are in the function that the change edits, so R6 permits this.
