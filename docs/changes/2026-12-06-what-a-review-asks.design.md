# Technical Design: What a review asks of a change

Product part: [2026-12-06-what-a-review-asks.requirements.md](2026-12-06-what-a-review-asks.requirements.md).

## Summary

One new function, `demandOf`, computes what a review asks of a change for a finding. It reads the fold of a run: the decision, the last answer of a person, the origin that applies, the severity and the recorded settings. Each part of the engine that read the kind of a decision for this purpose calls it. This first step changes no behavior.

The settings registry gets 3 settings, `findings.existing.critical`, `findings.existing.major` and `findings.existing.minor`. Each kind of run records them, in 2 new versions of `review.configured`. `demandOf` applies them. The approval decision records the findings that a setting leaves, in a new version of its event. The fix plan keeps its version, and it records that no fixer gets such a finding.

The carry adds one kind of event, `origins.carried@1`, and one version, `decisions.recorded@4`. The engine records the earlier judgments of a pull request before the decider starts. The decider names a match for a finding, and `originOf` applies the origin of the person.

The change adds no worker, no role and no phase, and it edits no prompt of a role. Two tasks change, and both are code of the engine. The task of the decider changes only in a run with earlier judgments. The task of the writer changes only for a finding that a setting leaves. The requirements define the terms that this design uses ([their section "Terms"](2026-12-06-what-a-review-asks.requirements.md#terms)).

## Non-Goals

### NG1: No worker, no role, no phase, no edit of a role prompt

No file under `roles/` changes. Thus the digest of the prompts of a run does not change, and a run from before this change resumes with the new engine. Each definition that a worker needs for the carry is in the task of the decider, which is code of the engine.

### NG2: No record of the demand itself

The ledger gets no event that records the demand of each finding. The demand is a function of the fold ([TD1](#td1-code-computes-the-demand-and-2-events-record-what-they-used)). The fix plan and the approval decision record the part of it that they used.

### NG3: No check of a match by code, except that its entry exists

Code does not compare the files, the lines or the texts of 2 matched findings. A push moves lines, and a model writes each text again. The match is a judgment, and the acceptance runs measure it ([M4 of the requirements](2026-12-06-what-a-review-asks.requirements.md#m4-matches-of-the-carry)).

### NG4: No new version of `fix.pinned`

`fix.pinned@2` records the settings of the fix side of a continued run. The 3 settings are not part of the fix side ([TD5](#td5-a-continued-run-uses-the-settings-of-its-configuration)).

## Context

### Where the engine reads the kind of a decision

`asksToAct` in `src/review/vocabulary.ts` is true for the decisions `fix` and `ask`. These functions call it:

- `placeFindings`, `decisionCountsOf` and `acts` in `src/review/pull-request-view.ts`
- `findingsToExplain` in `src/review/explanation.ts`, and through it `findingsLeftAsIs`, `decisionFactsOf` and `reportCheckInputOf`.

None of them reads an answer of a person. A finding with no decision and a finding left as `superseded` do not act for them.

`findingsCondition` in `src/review/approval.ts` is the condition of the findings in an approval decision. It reads the decision and the last answer. A finding with no decision and a `fix` prevent an approval. A `leave` with the reason `superseded` and an `ask` with no answer that keeps the code prevent it too.

`routeOf` and `routeOfDecision` in `src/checkpoint/fix-state.ts` give the route of a finding in the fix pass: `fixer` or `held`. `planFixes` in `src/review/fixes.ts` plans with them. The reducer of `fixes.planned@1` in `src/checkpoint/fix-fold.ts` checks each recorded route with `routeOf`, against the state of the run at that event. `nothingToFix` in `src/review/controller.ts` uses the same function.

Three functions in `src/review/brief.ts` read the decision too. `findingStatusOf` gives the status of a finding. `leftAsOf` gives the sentence for the findings left as is, and `questionsOf` gives the questions of the report. `decidedStatus` in `src/review/pull-request-form.ts` gives the status that the review shows.

### How a run records a setting

`src/config/settings.ts` declares each setting with its owner, its values, its default and its description. A run records its settings in a block of `review.configured`. The block has the values, the layer of each setting, and the values of the repository that a higher layer replaced.

The block has 3 versions. A read-only run of a pull request records version 3 at `review.configured@16`, with `review.approval`. Each other run records version 1 at `review.configured@14`. `settingOf` in `src/config/record.ts` gives one recorded setting, and it gives no layer for a setting that the version of the run does not record.

A run of a pull request starts as a read-only run. With `--fix`, the engine continues it into its fix pass. `fix.pinned@2` then records the settings of the fix side: the checks, their time limit and `tools.path`.

### The approval decision

`publish.prepared@2` records the approval decision before `publish` posts ([TD2 of the review that approves](2026-12-04-review-that-approves.design.md#td2-the-approval-decision-is-part-of-the-record-of-the-publication)). The condition `findings` records the findings that prevent the approval and the answers that it used. The reducer checks the minimum conditions with code of its own ([its TD3](2026-12-04-review-that-approves.design.md#td3-the-ledger-checks-the-minimum-conditions-again)). `scripts/approval-of.ts` prints the approval decision of a recorded run.

### The origin

`originOf(review, id)` in `src/checkpoint/answer-state.ts` is the only reader of the 2 records of the origin ([TD7 of the origin of a finding](2026-12-06-origin-of-a-finding.design.md#td7-originof-is-the-only-reader-of-the-2-records)). The reducer of `origin.judged@1` keeps the last origin of a person for each finding in `personOrigins`. The event opens no pass.

### The task of a worker comes from the fold

`deciderTask(deciderFindings(review), refusedDecisions(review))` in `src/review/phases.ts` builds the task of the decider from the state of the run. A resumed run and a replay build the same task from the same ledger. Thus each fact that the task gives must be on the ledger of the run before the decider starts.

### The identity of a pull request, and the checkpoint

`scope.captured@3` records the pull request of a run: host, owner, repository and number, as GitHub gave them at the capture. The checkpoint of a clone contains the ledger of each run, and each worktree of the clone uses it. `readableRuns` in `src/review/runs.ts` gives each run that the engine can read, and it logs one line for each run that it cannot read.

## Design

### The vocabulary (R1, R5)

`src/review/vocabulary.ts` gets 3 lists, each with a schema:

- `demandKinds`: `edit`, `answer`, `nothing`, `undecided`
- `demandReasons`: `fix`, `answer-edits`, `removed-by-fix`, `question`, `left`, `answer-keeps`, `setting`, `no-decision`, `contradicted`
- `existingResponses`: `act`, `follow-up`, `leave`.

`src/checkpoint/events.ts` gets a frozen copy of the lists in a new vocabulary, `reviewVocabularyV18`. A test makes sure that the frozen lists are equal to the lists of `vocabulary.ts`.

### The function `demandOf` (R1, R2, R6, R8, R9, R20)

A new module, `src/checkpoint/demand-state.ts`, exports `demandOf(review, id, view)`. The view is `current` or `decided`. With `decided`, the function reads nothing that a person recorded in the run: no answer and no entry of `personOrigins`. It gives these parts:

- `kind` and `reason`
- `setting`: null, or the name, the value and the layer of the setting that leaves the finding
- `kept`: the ids of the findings that the fix of this finding removes, when a setting did not apply because of them (R8). In each other case the list is empty
- `later`: true if the finding is in the list for a later change.

The function applies these steps in order, and the first step that gives a result ends it:

1. The run has no decision for the finding: `undecided`, `no-decision`.
2. The decision is a `leave` with the reason `outside-change-not-regression`, and a person recorded an origin `introduced` or `worsened` for the finding: `undecided`, `contradicted`. A carried origin never gives this result, because the engine refuses such a decision before it records it (R25). This step applies only in the view `current`.
3. The conditions of R6 are true: `nothing`, `setting`.
4. The decision and the last answer give the result, by Table 1.

| Decision | Answer of a person, in the view `current` | Kind | Reason |
|---|---|---|---|
| `fix` | each | `edit` | `fix` |
| `leave` with the reason `superseded` | none is possible | `edit` | `removed-by-fix` |
| `leave` with each other reason | none is possible | `nothing` | `left` |
| `ask` | none, or an answer that is not an option | `answer` | `question` |
| `ask` | an option that edits the code | `edit` | `answer-edits` |
| `ask` | an option that keeps the code | `nothing` | `answer-keeps` |

Table 1. The result of step 4.

In the view `decided`, each `ask` gives `answer` with the reason `question`. Step 3 reads the origin as decided there, and it does not read condition 5 of R6. Thus the demand as decided does not change after the decisions of the run. A finding with an answer shows in the review as a question with its answer, as before this change.

For step 3, the function reads the origin through `originOf` and the response through `recordedSetting` in `src/checkpoint/settings-state.ts`. No module of `src/checkpoint/` imports `src/config/`, where `settingOf` is. A run that recorded no response gives no record there, and the function reads that as `act`.

Conditions 1, 3, 4 and 5 of R6 read the finding alone. Condition 6 has 2 forms. For a finding A that is not superseded, the function reads each decision `leave` whose `supersededBy` names A. A setting leaves A only when each of those findings meets conditions 1, 3, 4 and 5. For a superseded finding B, a setting leaves B only when a setting leaves the finding that `supersededBy` names. Only a `fix` can supersede, and a `fix` cannot be `superseded`, so this rule has no cycle.

`later` is true in 2 cases. In the first, the reason is `setting` and the value is `follow-up`. In the second, the reason is `left`, the decision has the reason `outside-change-not-regression`, and the response for the severity of the finding is `follow-up`.

### The readers of the demand (R3, R4)

`asksToAct` leaves `vocabulary.ts`. `routeOfDecision` is no longer an export. Table 2 gives each reader and its rule after this change.

| Reader | Its rule after this change |
|---|---|
| `placeFindings`, `acts`, `findingsToExplain` | A finding acts when its demand as decided is `answer`, or `edit` with the reason `fix`. A new function `actsOf` in the module of the demand states this rule one time. |
| `decisionCountsOf` | It counts a `fix` and an `ask` only when the finding acts by the demand as decided, and it counts each other finding as left. Thus the 3 counts add up to the count of the findings, as before this change. The notice of the next step in the summary reads these counts, so it names the fix pass only when a finding acts. |
| `findingsLeftAsIs`, `decisionFactsOf`, `reportCheckInputOf` | They follow `findingsToExplain`, as before this change. |
| `decidedStatus` | It reads the demand as decided. |
| `findingsCondition` | A finding prevents an approval when its demand is `edit`, `answer` or `undecided`. It records the answers that it used, as before, and the findings that a setting leaves. |
| `routeOf`, with its callers `planFixes`, `nothingToFix` and the reducer of the fix plan | A finding with the reason `setting` or the kind `undecided` is `held`. For each other finding, the rule is the rule from before this change. |
| `findingStatusOf` | A finding with the reason `setting` is `left`, unless a fixer corrected it before a person recorded the origin (R21). A finding that the fix plan left by a setting is `not-fixed` when its demand is now `edit` (R21). Each other case is the case from before this change. Thus a finding that a different fix removes stays `left`. |
| `leftAsOf`, `questionsOf`, and the departures of the brief | They read the demand. A finding that a setting leaves gives no question and no departure, and it gives a reason of its own in the sentence of the findings left as is. One departure stays: the departure of a fix that a fixer applied before a person recorded the origin (R21). |
| The counts of the fixes on a PLAUSIBLE verdict, in `looksLine`, in `floorBody` and in the lines of the conditions | They count a `fix` only when the finding acts by the demand as decided. |
| `nothingToFix` in `src/review/controller.ts` | Its sentence gives one more count: the findings that a setting leaves. The count of the decided fixes and the count of the questions leave those findings out. |
| `notUsedLine` of the approval block | Its count of the findings left as is does not change: it counts the decisions `leave`. With `minor-ok`, its facts for the minor findings count a finding that a setting leaves under a label of its own. |

Table 2. The readers of the demand.

A row that does not name the demand as decided reads the view `current`.

More places read the kind of a decision. Some show or count the decision as the decider recorded it, and they do not change. These are the lines of a decision in the report and the task of a fixer. The counts of the decisions in `deep-review status` and in the log do not change too. `openQuestion`, `openDeparture` and `waitsOnPerson` read the questions and the departures of the brief, so they follow `questionsOf`. The work reads each place that reads the kind of a decision, and it records the result in the section Verification.

### The settings (R5, R10)

`src/config/settings.ts` declares the 3 settings. Each has the owner `repository-first`, the default `act`, no flag, and a description for `deep-review config explain`. The schema of `findings.existing.critical` has the values `act` and `follow-up`. The schema of the other 2 has the 3 responses.

The record of the settings gets 2 versions, because the 2 kinds of run record different versions before this change:

| Version of the record | Content | The run that records it |
|---|---|---|
| 4 | version 1 with the 3 settings | a run that fixes, and a run whose scope names no pull request, at `review.configured@17` |
| 5 | version 3 with the 3 settings | a read-only run of a pull request, at `review.configured@18` |

Table 3. The 2 new versions of the record of the settings.

`review.configured@17` is the payload of version 14 with the record at version 4. `review.configured@18` is the payload of version 16 with the record at version 5. The controller writes one of the 2 for each new run.

`recordedNames`, `settingsRecordVersion` and `settingOf` in `src/config/record.ts` learn the 2 versions. Version 4 has the names of version 1 and the 3 settings, and no name that version 2 or version 3 adds. Thus `recordedNames` selects the names by the version, and not with `record >= 2` as before this change. For a run configured before this change, `settingOf` gives no value and no layer for the 3 settings. The report then gives no line for them.

### The fix plan (R21)

`fixes.planned` keeps version 1, and its payload does not change. Its reducer checks each route with `routeOf`, against the state of the run at that event, as before this change. `routeOf` now reads the demand, so the reducer accepts the route `held` for a finding that a setting leaves. For a run with no recorded response, `routeOf` gives the result of the rule from before this change.

The plan needs no field for the cause. `routeOfDecision` gives each `fix` to a fixer, and it gives an `ask` to a fixer when its default option edits the code. Thus the route `held` for such a finding says that a setting left it when the engine planned. A new function in `src/checkpoint/fix-state.ts`, `heldBySetting`, states this rule one time.

An `ask` whose default option keeps the code is `held` with each response, so the plan does not give the cause for it. The route is correct with each cause, because no fixer gets such a finding. For it, the outcome and the counts below read the demand in the view `current`.

`heldOutcome` in `src/review/fix-report.ts` gives the outcome of a finding that no fixer got. Before this change it throws for a `fix`, because no plan kept a `fix` from a fixer. It gets one more outcome, `left by a setting`. A finding that `heldBySetting` names has this outcome. A held `ask` whose demand has the reason `setting` has it too, in place of `asked, kept as is`.

`fateOf` reads the outcome of the finding that supersedes a finding, and that outcome can now be the new one. The lines of the fix report and the outcomes that the brief reads show the new outcome with words of their own.

`src/review/status.ts` and the log line of the fix plan give the count of the held findings with the words "no fixer sees, as decided". They give the findings that a setting leaves as a count of its own, by the same 2 rules.

Superseded 2026-12-29: the words are now "given to no fixer, as decided". The count includes the findings left as superseded. When a fixer gets the finding that supersedes one, it is shown that one too (#28).

A later `origin.judged@1` does not change the recorded plan. `findingStatusOf` compares the plan with the current demand. A finding that the plan left by a setting, and whose demand is now `edit`, is `not-fixed`. Its line in the report names the cause and the action of R21.

### The approval decision (R15)

`publish.prepared@3` is version 2 with a new version of the approval decision. In that version, the condition `findings` has one more list, `left`. Each entry gives a finding that a setting leaves, with the setting, the value, the layer and the source of the origin: `decider`, `person` or `carried`. The list contains only findings of a severity that the policy names. A run configured at version 18 records version 3.

A run configured at version 16 records version 2, also when the engine of this change posts it (R29).

The reducer of version 3 checks the rules of version 2. It also checks that no finding is in both lists. Each entry of `left` must name a setting of the run, with its recorded value and layer. The reducer does not compute the demand of a finding. The reducer of version 2 also does not compute the condition `findings` again ([TD3 of the review that approves](2026-12-04-review-that-approves.design.md#td3-the-ledger-checks-the-minimum-conditions-again)).

`approvalSourceOf` in `src/review/pull-request-form.ts` gives `person` when an entry of `left` has the source `person` or `carried`. The new line of the block gives the count of the carried origins, so a reader sees that a match applied that data.

### The report, `status` and the JSON form (R12 to R14, R16, R17, R24)

`decisionBlockLines` in `src/review/decision-report.ts` writes one line of the demand above the line of the decision, in these 4 cases:

```
Not asked of this change: `findings.existing.major` is `follow-up` (the repository's file), and the origin is `existing`. Listed for a later change.
Not asked of this change: `findings.existing.minor` is `leave` (the repository's file), and the origin is `existing`.
Asked of this change: `findings.existing.major` is `leave`, but the fix of this finding removes finding <number>.
No decision applies: a person recorded the origin `introduced`, and the decision says that the change did not make the defect. A new review of the pull request gets this origin.
```

The third line names each finding of the part `kept`, so it can name 2 or more numbers. The fourth line is the line of a run of a pull request. In a run with no pull request, its last sentence says that a new review does not get the origin (R20). The line of a finding with the status `not-fixed` by R21 has the same 2 forms.

The brief gets a section "For a later change" after the top of the report, directly before the findings left as is. Each entry is one line with the number, the severity, the place, the summary and the origin with its basis. An entry of a finding with the note of an added line has the note as a second line.

`leftAsOf` gives the findings with the response `leave` a reason of their own in its sentence. `settingsHeaderLine` and `settingsNotes` in `src/review/settings-report.ts` give each of the 3 settings that is not `act`. They give its layer and the count of findings that it leaves. `src/review/status.ts` prints the same counts.

`briefJsonV8` is a schema of its own: version 7 with these changes.

- Each finding has `demand`: each part that `demandOf` gives, in the view `current`.
- The field `origin` of a finding has one more part, `carried`. It is null, or it gives the run, the number and the time of the earlier judgment, and the reason of the match.
- A new list at the top level, `unmatchedJudgments`, gives each earlier judgment that the decider matched to no finding.

`deep-review report --json` prints version 8 for each run. An older run gives the demand that its record gives, with `setting` null.

### The review on a pull request (R3, R12 to R15, R18)

`placeFindings` gives a finding that a setting leaves the place `body` with the reason `left`, as for each finding that does not act. The view of the form gets the demand of each finding, in each of the 2 views. `leftSection` in `src/review/pull-request-form.ts` shows the findings with the response `leave` with the other findings left as is. A new section, between the findings in full and that section, shows the list for a later change. It has the findings that are in the list by the demand as decided.

Each entry of the 2 sections uses the title and the reason that the writer gives for a finding left as is. The form writes one fixed notice from the data of R14 below 2 kinds of entry. These are an entry of the list for a later change, and a finding that a setting leaves. Each other finding left as is gets no notice (R18).

The notice gives the setting, its value, its layer, the origin, who recorded it, and the basis. It gives the note of an added line when the finding has that note. For a carried origin, the notice names the earlier run and the earlier finding, and it gives the reason of the match. `PullRequestWords` in `src/review/pull-request-words.ts` gets the heading of the new section, the notice and the lines of the approval block, in English and in Korean.

The form places and counts each finding by the demand as decided, so a command of a person moves no finding (R2). The form already shows an answer of a person as late data. For an origin of a person that changes the demand of a finding, the form writes one fixed notice below the finding. The notice gives the origin with its time and its note, and it says what changed. It has 3 cases: a setting now leaves the finding, the review now asks for the finding, or the decision no longer applies (R20). `PullRequestWords` gets the 3 notices in the 2 languages.

The rule of R8 can change the demand of a second finding with the same command. That finding has no origin of a person. The form compares the 2 views of the demand, and it writes the notice below each finding that an origin changed. Below such a second finding, the notice names each finding that R8 ties to it and that has an origin of a person.

The brief gives no question for an `ask` that a setting leaves, in the view `current`. It gives each other `ask` with its answer, as before this change. The form shows the question and the options of each `ask`, so it builds them from the decision when the brief gives none. Thus the record of a finding that a setting leaves keeps the question and the options (R7). `openQuestion` reads the brief, so it is false for that finding. The record of a finding that a setting leaves as decided does not get the notice `recordNotice`, because no fix pass applies its words.

The reducer of `explanation.recorded` checks only that each finding that it names is a ranked finding. It does not compare the answer of the writer with the set of findings left as is, so the explanation needs no new version.

`decisionLines` in `src/review/writer-task.ts` gives the writer the decision of each finding as data. For a finding that a setting leaves, it adds the line of the demand as decided. A contradicted decision is not possible when the writer starts, because a person records an origin only after the report. The checks of the answer of the writer use `findingsLeftAsIs`, which now follows the demand as decided.

`approvalBlock` adds one line when the list `left` of the approval decision is not empty. The line gives the count for each severity, the numbers of the findings and the settings with their layers. It also gives the count with an origin that a person recorded in the run, and the count with a carried origin. The line names 5 findings at most, the limit that `maxNamedAnswers` sets for the answers, and it gives the count of the others.

`fitOrder` in `src/review/pull-request-fit.ts` treats an entry of the new section as it treats a finding left as is. The shortest form gives the count of the list.

### The earlier judgments (R22)

A new function in `src/review/`, `earlierJudgments(checkpoint, run)`, reads `readableRuns`. It takes each run that meets these conditions:

- It is not the run itself, and its first event is earlier than the first event of the run.
- Its scope has a pull request with the same host, owner, repository and number. The function compares the host, the owner and the repository with no difference between capital and small letters.
- Its `personOrigins` is not empty.

For each finding in `personOrigins` of such a run, the function builds one entry. It leaves out no entry because of a later judgment. A later run can match a finding to an entry, and a person can then judge that finding again. The list then has both judgments, and the later entry names the earlier one in a part `follows`. The function sorts the entries by time, the newest first, and it keeps the newest 50.

The engine calls the function when the decision phase of a run starts, before it launches a decider. It does so when the scope of the run has a pull request and the fold has no event `origins.carried@1`. It appends the event also when the list is empty, and when the run has no ranked finding. A resumed run uses the event and does not read the checkpoint again. Thus each attempt of the decider gets the same entries. The work finds the place in the controller at which a run with no ranked finding passes the decision phase.

The engine appends the event only in a run configured at version 18, the version of each new run of a pull request. A run configured before this change keeps its task and its version of the decisions, also when the engine of this change resumes it (R29).

| Event | Payload |
|---|---|
| `origins.carried@1` | `entries`, 0 to 50 of them. Each entry has the id of the run, the id and the number of the finding, its summary, its place, the value, the note and the time of the origin of the person, and the value and the basis of the decider of that run. It also has `follows`: null, or the run and the finding of the entry that its finding matched |

The reducer requires an active run whose scope has a pull request, with no recorded decisions and no earlier event of this kind. It refuses an entry that names the run itself, and 2 entries that name the same finding of the same run.

### The task of the decider and its answer (R23, R25)

In a run whose event has one or more entries, `deciderTask` gets one more part after the part of the origin. The part lists the entries, each with an index. It states the question of R23, the rule for a match that is not sure, and the rule of R25. It says that a judgment `existing` gets one match at most. It says that the decider gives the newest entry when 2 entries name the same defect.

The texts of an entry are data of a different run, so the task quotes them as it quotes each text of a worker. The last paragraph of the task names the new part of the answer.

In such a run, `deciderOutputSchema` adds `match` to each decision: null, or the index of an entry and a `reason` of 1 to 400 characters. `checkDecisions` refuses an index that names no entry, a blank reason, and a decision that breaks the rule of R25. The reason of that last refusal names the finding and the entry. It tells the decider to change the decision and to keep the match. The ledger keeps the reason with the failed attempt. In each other run, the task and the schema are those from before this change, and the schema refuses a `match`.

### The decisions with a match (R23, R25)

`decisions.recorded@4` is version 3 with `match` in each decision. A match is null, or it gives the id of the run and the id of the finding of an entry, with the reason. A run whose event has one or more entries records version 4, and each other run records version 3. The fold refuses version 4 in each other run, and it refuses version 3 in a run whose event has an entry.

A new function, `originFaultsV2`, gives the faults of `originFaultsV1` and 2 more:

- The decision is a `leave` with the reason `outside-change-not-regression`, and the entry of its match has a value other than `existing`.
- The reason of a match is blank.

The reducer `recordDecisions` applies to version 4 each rule of version 3 and `originFaultsV2`. It also refuses a match that names no entry of the event of the run. A later run can report one earlier defect as 2 findings. Thus 2 decisions can name the same entry when its value is `introduced` or `worsened`. The reducer refuses 2 decisions that name the same entry with the value `existing` (R23). `checkDecisions` refuses the same answer first, so the decider answers again.

### The origin that applies (R23, R24)

`originOf` gets one more source. For a finding whose decision has a match, and with no entry in `personOrigins`, it gives the value of the entry with `by: 'person'`. The part `person` then has the value, the note and the time of the entry. It also has `carried`, with the run, the number and the reason of the match. An entry in `personOrigins` of the run itself comes first, because a person recorded it later. The part `decider` does not change.

`originOf` also gives the origin as decided: the value of the entry of a match, or the value of the decider. The view `decided` of `demandOf` reads that part, so an entry in `personOrigins` does not change it.

`decisionBlockLines` writes the fourth form of the field `Origin` from these parts. The brief gets the list of the entries that no decision names, and the report prints it after the findings. A run with no ranked finding has no decision, so its report lists each entry.

### The replay and the script (R28)

`scripts/replay-decider.ts` does not change. `src/replay/decider.ts` changes in 3 places for a run whose event has an entry. It gives the entries to `deciderTask`. It gives the schema with `match` to the worker and the entries to `checkDecisions`. `withDecisions` writes version 4. The replay has the event in its part of the ledger, because the engine appends the event before the first decisions.

A new script, `scripts/demand-of.ts`, prints the demand of each finding of a recorded run. It takes a response for each severity, and it computes the demand with those responses in place of the recorded ones. With `--compare`, it prints each finding for which a rule from before this change and the demand give different results. The script has a copy of those 4 rules for this purpose. It starts no worker and appends no event.

`scripts/approval-of.ts` gets the same option for the 3 responses. Parts 2 and 3 of the acceptance runs use the 2 scripts. They do not use `publish --dry-run`, because that command prints no review for a run that `publish` posted.

With the option `--decisions`, the 2 scripts also take the decisions of a replay of the decider. The option names the output directory of `npm run replay-decider`. The script then uses the run before its decisions, the decisions of `decisions.json` and the list `addedLines` of `facts.json`. It applies them through `withDecisions`, and then it applies the responses. Most of the runs with an origin are replays of the decider, and not runs on a ledger. Without the option, the scripts cannot compute the demand of the findings of those replays.

The 5 replays of the origin of a finding gave an origin for 93 findings, and 15 of them are `existing`. With the option, the script reads no event of the run after its decisions. Thus no answer, fix pass, publication or origin of a person of the run applies to the decisions of a replay. The script refuses a directory with no `decisions.json` or no `facts.json`, and decisions that their schema refuses. It also refuses a replay of a different run, when `facts.json` names its run.

### The golden fixture

The new kind and the new versions change the identity of the checkpoint, so the golden test fails until a new fixture exists. `scripts/golden-checkpoint.ts` gets 3 runs. The first 2 are runs of one pull request. The first has its configuration at version 18 with the example of the requirements, and it has an `origin.judged@1`. The second has `origins.carried@1`, `decisions.recorded@4` with a match, a fix plan with a finding that a setting leaves, and `publish.prepared@3`. The third has no pull request: its configuration is at version 17, and it has a fix plan.

`npm run golden -- --output test/fixtures/checkpoints/schema-1-26` writes the fixture. Each older fixture stays, and each must open and fold.

### The skills and the README (R27)

The README gets a section for the 3 settings, with the example, the 3 responses and the list for a later change. It changes in the places that describe the report, the JSON form, `deep-review answer` and the approval. The step of the 2 skills that runs `answer --origin` gets 2 sentences. That edit is a commit of its own, and `npm run build` builds `dist/` again in the last commit.

### The steps of the work

Each step has its tests, and `npm run check` passes at each commit.

1. `demandOf` with the rules from before this change, `actsOf`, and each reader of Table 2. This step changes no behavior and no event.
2. The 3 settings in the registry, the vocabulary, and the new versions and the new kind of event with their reducers. This step also has step 3 of `demandOf`, the contradicted decision and the routes of the fix plan. The reducer of the fix plan reads them. It has `originFaultsV2`, the new source of `originOf` and the fixture `schema-1-26`. The engine does not yet write the new events, so no run records a response.
3. The approval decision at version 3, and the outcomes of the fix report.
4. The report, `status`, the brief and version 8 of the JSON form.
5. The review on a pull request: the form, the words in 2 languages and the task of the writer.
6. The configuration that the controller writes, at versions 17 and 18, with `config show` and `config explain`. From this step, a response changes a review.
7. The carry: `earlierJudgments`, the event, the task and the answer of the decider.
8. `scripts/demand-of.ts`, the contract test, the README, the skills and the build.
9. The acceptance runs, and the record of the verification.

The order has 2 reasons. The fixture of step 2 has a fix plan with a finding that a setting leaves. Thus the reducer of that plan needs the rule of the settings in the same step. The fold refuses `publish.prepared@2` in a run that records the 3 settings, so `publish` writes version 3 before the controller records them. Between step 2 and step 6, the engine knows the 3 settings and records none of them. The series merges as one pull request, so a marketplace installs no engine at such a commit.

## Technical Decisions

### TD1: Code computes the demand, and 2 events record what they used

The demand is a function of the fold. An event that records it becomes wrong after each answer and each origin of a person, and then a second event must correct it. A function always reads the current record.

Two acts use the demand and cannot run again: the fix plan and the post of a review. The fix plan records the route of each finding, and the approval decision records the findings that a setting leaves. Thus the ledger shows what each act used, also after a person changes an origin (principle 2 of the vision note).

### TD2: `demandOf` is in `src/checkpoint/`, and it is the only place that states the rules

The reducer of the fix plan checks each route with `routeOf` in `src/checkpoint/fix-state.ts`, and `routeOf` reads the demand. `demandOf` reads `originOf`, `standingAnswer` and `recordedSetting`, and each is in `src/checkpoint/`. Thus `demandOf` is in the same directory, and the fold imports no module of the report or of the form. After step 1 of the work, no function outside the module compares the kind of a decision to decide what a review asks. A test reads the sources and makes sure that `asksToAct` has no caller, and that `routeOfDecision` has none outside its module.

### TD3: One function with 2 views, not 2 functions

The review on a pull request shows a finding as the decider decided it, and the approval decision reads the answers. Two functions can differ in a rule that both must apply, such as the conditions of R6. One function with a view applies each common step one time. The view `decided` reads nothing that a person recorded, so its result is the same before and after the writer.

### TD4: Two new versions of `review.configured`

Before this change, the engine writes version 14 or version 16, by the kind of the run. Each kind must record the 3 settings (R10). One new version for both kinds needs a record of the settings that fits both. The fold then has to accept a record with `review.approval` in a run that fixes. Two versions keep each rule of the 2 older versions.

### TD5: A continued run uses the settings of its configuration

When the engine continues a run into its fix pass, it reads the settings of the fix side again and records them in `fix.pinned@2`. It does not read the 3 settings again. `demandOf` reads them from `review.configured`. Thus the review that `publish` posted and the fix plan of the same run cannot use 2 different responses.

### TD6: The approval decision gets a version, and the fix plan keeps its version

A newer engine must read an older ledger with the rules of that ledger. The payload of the approval decision changes, so it gets a version. The reducer of `publish.prepared@2` reads only runs with no recorded response, and the fold refuses that version in a run that records the 3 settings.

The payload of the fix plan does not change, so `fixes.planned` gets no version. A version with a field for the cause records a fact that the route and the decision already give. The reducer checks a route with `routeOf`, which gives the older result for a run with no recorded response. An engine before this change cannot read a run that records the 3 settings, so no older reducer reads a plan with the new routes.

### TD7: The earlier judgments are an event of the later run

The task of the decider comes from the fold. A task that reads the checkpoint directly gives a different text after a resume, when a person recorded one more origin in an earlier run. With the event, the run records one time what it read, and a replay gives the decider the same entries.

### TD8: The decider names the match, and no second worker does

The decider already reads each finding with its evidence, and it already compares the 2 states of the code for the origin. A worker of its own for the match costs one more session in each run with earlier judgments. It also decides after the decider, so the decider cannot use the origin of the person for its decision (R25).

### TD9: Version 4 of the decisions only in a run with earlier judgments

Most runs have no earlier judgment. With version 4 in each run, the task and the answer of each decider get one more part. Each decision of each run can then change. Then a replay must measure that, as the origin of a finding did for its field. With version 4 only where the event has an entry, the decider of each other run gets the same task as before this change.

### TD10: Each entry comes from an `origin.judged@1`, never from a carried origin

A carried origin of run 2 is the judgment of run 1, applied by a match. If run 3 reads it from run 2, a wrong match of run 2 becomes a judgment for run 3. Thus the list of run 3 takes the judgment from run 1, and the decider of run 3 makes its own match.

No judgment of a person leaves the list because of a match. A person can judge the matched finding again in run 2, for 2 different reasons. The person changed the judgment of the same defect, or the match of run 2 was wrong. Code cannot separate the 2 cases. If the list of run 3 has only the later judgment, a wrong match removes the judgment of the real defect. Thus run 3 gets both judgments, the later one names the earlier one, and the decider of run 3 selects.

### TD11: Version 8 of the JSON form for each run

The JSON form has one current version, as before this change ([TD8 of the origin of a finding](2026-12-06-origin-of-a-finding.design.md#td8-version-7-of-the-json-form-for-each-run)). An older run has a demand too, because `demandOf` reads each version of the record. A program that checks the version number of the JSON form must accept 8.

### TD12: A limit of 50 entries

A pull request with more than 50 judged findings is not a case that a run showed. The limit keeps the task of the decider and the event small. The newest judgments stay, because a person corrects the newest review. The log of the run says when the function left out an entry.

## Open Questions

### OQ1: Does the decider find the match after a push that moves the code?

The acceptance runs prepare this case (part 5 of R28). If the decider finds no match, the work changes the words of the task before the merge, and part 5 runs again.

### OQ2: Is the reason of the writer for a finding that a setting leaves correct?

The writer gets the setting as data and writes one reason. A real run shows if that reason says the setting in plain words, or if it repeats the grounds of the decider. If it repeats them, the form writes the reason itself from the fixed notice, and the writer gives only the title.

### OQ3: Does the decider complete with the longer task on Codex?

One run of parts 4 and 5 of the acceptance runs uses Codex (part 7 of R28).

## Test Strategy

### R1, R2, R6, R8, R9 and R20: The demand

A table test of `demandOf` gives each combination of these inputs, in each view:

- the decision, with each reason of a `leave`
- no answer, an option that edits, an option that keeps the code, and an answer to a fix that departs
- each value of the origin, from the decider, from a person and from a match
- each severity with each response
- a finding whose fix removes 1 or 2 findings, with each of those findings asked and left
- a superseded finding, with the finding that supersedes it asked and left.

The test makes sure of the kind, the reason, the setting, `kept` and `later` for each row. One test makes sure that a run with no recorded response gives the result of `act` for each row.

### R3 and R4: The readers

The tests of `placeFindings`, `planFixes`, `findingsCondition` and `findingStatusOf` from before this change pass with no edit of an expected value. The only exception is the version of the JSON form. A test reads the sources and makes sure that `asksToAct` has no caller, and that `routeOfDecision` has none outside its module.

One more test takes a run with decisions of version 3. It gives each finding each origin and each response, and it compares the 5 results of R4 with the table of `demandOf`. This test protects TD2.

Tests of the summary, the reasons to look, `nothingToFix` and the approval block use a run with a finding that a setting leaves. They make sure of each count of Table 2.

### R5 and R10: The settings and their record

Tests of the registry make sure of the values, the defaults and the refusal of `leave` for critical. Tests of the configuration make sure that each kind of run records the 3 settings with their layers, at the correct version. A test makes sure that a continued run does not read a changed response.

### R11: The tasks of the workers

A test builds the tasks of one run 2 times: with `act` for each severity, and with a response other than `act` for each. It makes sure that the tasks of the finders, the verifiers, the ranking worker and the decider have the same bytes. It makes sure that the task of a fixer contains no name of a setting, no response and no line of the demand. The task of a fixer differs only in the findings that the fixer gets.

### R12 to R18 and R24: What the reader sees

Tests of the report make sure of the 4 lines of the demand and of the section for a later change. They also make sure of the fourth form of the field `Origin`. Tests of the form render a review with each response, in English and in Korean, and a review that does not fit. Tests of the JSON form make sure that version 8 passes its schema for a run of each version of the record. A test of the task of the writer makes sure that the task gives the data of R14. It also makes sure that the task names no setting for each other finding.

One test makes sure that the record of an `ask` that a setting leaves has its options and no notice of the fix pass. Tests of the form also render a review after an origin of a person, for each of the 3 notices of late data. One of them has a finding that R8 ties to the finding with the origin, and that finding gets the notice. In each of those reviews, no finding moves. Two more tests make sure of the note of an added line, in the notice of the form and in the list of the report.

Tests of `settingsHeaderLine` and `settingsNotes` make sure of the line of each setting that is not `act`, with its layer and its count. A test of `deep-review status` makes sure of the same counts (R17).

### R15, R19 and R21: The records of the fix plan and of the approval decision

Tests of the fold make sure of these things:

- The fold refuses `publish.prepared@2` in a run that records the 3 settings.
- The fold refuses a route that the demand does not give, and it accepts the route `held` for a finding that a setting leaves.
- The fold refuses an approval decision with a finding in both lists.
- An `origin.judged@1` after the plan changes the status of its finding and not the plan.
- An `origin.judged@1` with `existing` after a fixer applied a fix against a rule keeps the status `fixed-against-rule` and the departure.

A test renders the report, the brief and the status of a fix run with a `fix` that a setting leaves. It has that finding alone, and as the finding that supersedes a different one. A second test has an `ask` that a setting leaves, with a default option that keeps the code. It makes sure of the outcome `left by a setting` and of the count.

A test of `publish` makes sure that one `origin.judged@1` changes a comment into an approval, and that the approval block gives the count. The finding keeps its place in that review.

### R22 to R26 and R29: The carry, and an older run

Tests of `earlierJudgments` use a checkpoint with runs of 2 pull requests and one run with no pull request. They make sure of the entries, the order, the limit and the part `follows` of a later judgment. Tests of the fold make sure of each refusal of `origins.carried@1` and of `decisions.recorded@4`. They include an event with no entry, and version 3 in a run whose event has an entry. A test of `deciderTask` makes sure that a run with no event gets the same bytes as before this change. A run whose event has no entry gets those bytes too.

Tests of `originOf` make sure of the 3 sources and their order. The contract test of resumable runs stops a run after the event and before the decisions. It makes sure that the resumed run uses the recorded entries. In a second case the event has no entry, and a person records an origin in an earlier run before the resume.

A test of the report makes sure of the list of the earlier judgments with no match, also in a run with no ranked finding. For R29, a test resumes a run configured at version 16 with the engine of this change. It makes sure that the run records no `origins.carried@1`, version 3 of the decisions and `publish.prepared@2`.

### R28: The acceptance runs

The record of the verification gives, for each part of R28, what ran and the counts of M1 to M5. It names each run by its repository and its pull request when these are public, and by a count when they are not.

## Verification

Steps 1 to 8 of the work are complete. Of step 9, the acceptance runs of R28, each of the 7 parts ran. Part 1 is the checks below. Parts 2 and 3 used no model, and this section gives the counts of M1 and M3.

Part 6 is the review of the pull request of this change, and it gives M2 for that pull request. Parts 4, 5 and 7 ran on a copy of `linkding`, and they give M2 for their pull request, M4 and M5. Part 5 departed from R28 in one place: its third review did not approve, so the approval ran on a second, small pull request. The section of part 5 gives the details.

### The checks

The work ran these checks at the head of the series, on Linux with Node 26.

| Check | Result |
|---|---|
| `npm run check` | It passed: 4399 tests, 4386 passed, 0 failed, 13 skipped. Each skipped test is a test of Windows. |
| `npm run test:contract` | It passed: 139 tests, 139 passed, 0 failed. |
| `npm run verify` | It passed: `dist/claude` and `dist/codex` are what `npm run build` makes from the sources. |

After the first record of these checks, 5 commits came on the branch. The fix "Say that a person's origin gave an approval" corrected the approval block, which gave the notice "No person read the diff to give this approval" for an approval by an origin of a person. A refactor states in one place when a finding acts, and a commit rebuilds `dist/`. Then an amendment of this design and a commit give the 2 scripts the option `--decisions`, with 5 tests.

The fix pass of part 6 and the corrections after it added 30 more commits. These checks ran again at the last of them, "chore(dist): Rebuild for the late origin in the brief and the report". `npm run typecheck` and `npm run lint` passed at each of the 30 commits.

`npm run check` also passed at the last commit of each step of the work. `npm run typecheck` and `npm run lint` passed at each commit of the series. `npm run test:contract` passed before the commit of step 6, before the commit of step 7 and before the commit of the contract test.

The contract test has 2 new cases, with 10 tests. Each case stops a later run of a pull request after `origins.carried@1` and before its decider starts, in each of 3 ways. In the first case, the event has the entry of an earlier judgment. The resumed run keeps that entry, and it records `decisions.recorded@4` with the match.

In the second case, the event has no entry, and a person records an origin in the earlier run during the stop. The resumed run uses the recorded event with no entry, and it records `decisions.recorded@3`. The part "nothing false" of the contract now compares 2 more records with the run with no stop: the earlier judgments and the decisions.

`scripts/demand-of.ts --compare` gives each difference with its cause, if the difference has one. The 3 causes are a setting, a contradicted decision (R20), and a fix plan that the run recorded with different responses. A difference with no cause is a difference that M1 counts.

The newest golden fixture has 29 runs with a review and 71 findings. The work ran the script on each of these runs, with the recorded responses and with `act` for each severity. It gave no difference with no cause. The fixture is not a record of a real review, so this result does not replace part 2 of R28.

The script refuses `--responses` for a run that recorded no settings, such as a run that an engine before the settings configured. With no `--responses`, such a run reads as `act` for each severity.

### The places that read the kind of a decision

The work read each place in `src/` that reads the kind of a decision, `fix`, `leave` or `ask`, at the head of the series. No place gives what a review asks from the kind alone. Table 4 gives the 3 groups of these places.

| Group | Places | Result |
|---|---|---|
| The readers of Table 2 | `acts`, `decidedStatus` and `decisionCountsOf` of the review on a pull request. `findingsToExplain`, and through it `reportCheckInputOf` and `decisionFactsOf`. `findingsCondition`, which reads the kind only to record the answers it used. `routeOf`, which calls `routeOfDecision` only after the demand. `heldBySetting` and `leftBySettingIds` of the fix plan. `heldOutcome` of the fix report. `nothingToFix`. `findingStatusOf`, `leftAsOf`, `questionsOf` and `fixesOf` of the brief. `needsFactsOf` of the brief, which gives an item to a finding that the fix plan left by a setting and that a person's origin made an edit after the plan. `looksLine`, `floorBody` and `reasonsToLook`, which count a `fix` only when the finding acts. `needsSection` and `postsNeedsText`, whose question comes from `questionsOf`. `notUsedLine`, which counts the decisions `leave`. | Each reads the demand, as Table 2 says. |
| The places that show or check the decision as the decider recorded it | `decisionLines` and `answeringLine` of the report. The decision in the task of the writer. The tasks of a fixer and of the documentation step, which get only the findings that the fix plan gives a fixer. `decisionValue`, `recordBlocks`, `decisionBlocks` and `leftBlock` of the review on a pull request. `lateOriginLines`, which names the findings that R8 ties together. `unsettledChoices` of the fit of the review. `decisionTextFailures` of the checks of the writer. `recordedAnswerOf`, which reads the answer of an older writer. `decisionFaults` of the answer of the decider. `deciderFacts` of the replay of the decider. The trailer of a commit. `revisedBy` of the fix report. `answeredFor` and the guard of `decidedFor` in the phases of the fix pass. | They do not change. `decisionBlocks` shows the action of a finding that acted when the writer wrote the review. A later origin of a person adds its words below the finding and moves no finding (PD23). |
| The places that give what an answer of a person can be | `departs`, `takesAnswer`, `admits` and `treeHolds` of the fold of the answers, and `admitted` of `deep-review answer`. | They do not read the demand, because an answer of a person applies before a setting (R9). |

Table 4. The places that read the kind of a decision, at the head of the series.

The work read these places at the head of the steps of the work. The fix pass of part 6 of the acceptance runs then changed `needsFactsOf`, so Table 4 gives it with the readers of Table 2.

### Part 2 of the acceptance runs

Part 2 ran on 2026-12-07 at the head of the series, with no model and no call to GitHub. The script `scripts/demand-of.ts` with `--compare` read each recorded run of deep-review on the machine of the author. The author keeps these ledgers outside the repository. There are 67 runs in 24 ledgers. Of these, 36 runs are acceptance runs of earlier changes. Another 18 runs are in the checkpoint of the repository of deep-review, and 13 runs are on a private repository.

The script cannot read 4 runs of the acceptance runs of [the settled choice](2026-11-06-choice-settled-on-the-record.requirements.md). An engine in development wrote their `decisions.recorded@2`, with `settled` as an object or null, and the schema of that version refuses it. This change does not cause it. The script read the other 63 runs, with 1,297 findings. Three of these runs have no finding.

With `--decisions`, the script also read the 5 replays of [part 2 of the acceptance runs of the origin of a finding](2026-12-06-origin-of-a-finding.design.md#part-2-of-the-acceptance-runs). They have 93 findings. Thus these runs include each run with an origin of those acceptance runs. No run recorded a response, so the script read each run with `act` for each severity.

For each of the 1,390 findings, the script compared the 4 results of Table 1 of the requirements. They are the place, the approval, the route and the status. No result differed, with a cause or without one. Thus M1 is 0, and its target is 0.

### Part 3 of the acceptance runs

Part 3 ran on 2026-12-07 at the same head, with no model and no call to GitHub. It used the 7 runs with an origin on the machine of the author. Table 5 gives them. The decisions of the first 5 runs come from the replays of the origin of a finding, through `--decisions`. The decisions of the last 2 runs are those that the run recorded. Each run is a run of a pull request.

| Run | Change | Decisions | Findings | Findings with `existing` |
|---|---|---|---|---|
| d9a74797 | the correction of a document, pull request 1 of the copy of linkding | the replay | 2 | 2 |
| aa690579 | the third change, pull request 3 of the copy of linkding | the replay | 10 | 5 |
| 59e36115 | the deleted column, pull request 4 of the copy of linkding | the replay | 12 | 6 |
| 1d8a395f | pull request 140, reviewed by the engine before the risk of a change | the replay | 31 | 0 |
| 096d289a | pull request 140, reviewed by the engine of the risk of a change | the replay | 38 | 2 |
| 8865d196 | pull request 2 of the copy of linkding, on Codex | the run | 10 | 8 |
| c6d449ed | pull request 149, the origin of a finding | the run | 11 | 0 |

Table 5. The runs with an origin of part 3.

The 7 runs have 114 findings, and 23 of them have the origin `existing`. No person recorded an origin or answered a finding in these runs. For each severity and each response, the script `scripts/demand-of.ts` computed the demand with that response and `act` for the other 2 severities. The 2 last rows of Table 6 change each severity together. With `act` for each severity, each count is 0.

For the approval decisions, `scripts/approval-of.ts` computed the decision with the policy `clean` and the grades of the assessor that the ledger records. It compared the decision with the response of the row and the decision with `act`. For a replay, the script reads the run at its decisions. Thus the decision of a replay does not read the continuation into the fix pass or a publication.

| Severity | Response | Findings that the setting leaves: `fix`, `ask`, `leave` | Questions that the review no longer asks | Findings that R8 keeps | Findings with the note of an added line | Approval decisions that change |
|---|---|---|---|---|---|---|
| critical | `follow-up` | 2, 0, 0 | 0 | 0 | 2 | 0 |
| major | `follow-up` | 3, 0, 0 | 0 | 0 | 0 | 0 |
| major | `leave` | 3, 0, 0 | 0 | 0 | 0 | 0 |
| minor | `follow-up` | 3, 0, 0 | 0 | 0 | 1 | 1 |
| minor | `leave` | 3, 0, 0 | 0 | 0 | 1 | 1 |
| each | `follow-up` | 8, 0, 0 | 0 | 0 | 3 | 1 |
| each | `follow-up` for critical, `leave` for major and minor | 8, 0, 0 | 0 | 0 | 3 | 1 |

Table 6. The effect of each setting on the 7 runs (M3).

Of the 23 findings with `existing`, 8 have the decision `fix`, and a setting leaves each of them. The other 15 have the decision `leave` for a reason that is not `superseded`. Their demand is `nothing` with `act` too, so no setting changes them. No finding with `existing` has the decision `ask` or the reason `superseded`. Thus no question goes, and R8 keeps no finding in these runs.

The 2 findings of the row of critical are in the run on Codex. Each has the decision `fix` and the note of an added line. The approval decision that changes is the decision of the replay of run d9a74797. With `act`, its minor finding with `existing` and the decision `fix` prevents the approval, and no other condition prevents it. With `follow-up` or `leave` for minor, the review approves.

With each severity at `follow-up`, the condition of the findings also becomes true for the run on Codex. Its grade and its worst case still prevent the approval, so its decision does not change. Part 3 has no target.

### Part 6 of the acceptance runs

deep-review reviewed pull request 150, the pull request of this change, as run 659ac3b5 on 2026-12-07. The engine was the built output of the branch at the commit "docs(changes): Record parts 2 and 3 of the acceptance runs of R28", on Claude Code 2.1.337 with the models opus and sonnet. The run used a copy of that engine outside the worktree, so the fix pass did not change the engine during the run. The repository's file of deep-review states none of the 3 settings, so the response of each severity was `act`.

The review took 43 min and 38.72 USD. It found 25 findings, and each is minor. The decider decided 22 to fix and 3 to leave, and it asked no question.

The writer failed its structural check once, because its summary had the 2 characters `\n` outside a code span. Its second attempt passed. `publish --dry-run` gave 21 findings a comment on a line and put 4 in the body. Then `publish` posted the review with 21 comments on lines, and a second `publish` posted nothing.

The origin of each finding:

| Value | Findings |
|---|---|
| `introduced` | 21 |
| `worsened` | 4 |
| `existing` | 0 |

Table 7. The origin of the findings of run 659ac3b5.

M2 for this pull request is 0. Each response is `act`, so no setting leaves a finding, and no finding has the origin `existing`. Thus this run does not test a setting. Part 4 tests the settings.

The fix pass of the same run took 49 min and 20.29 USD, so the run cost 59.01 USD. Each check passed before and after the fixes. `deep-review commit` made 25 commits, from "docs(readme): State that a contradicting origin acts under act" to "chore(dist): Rebuild for the fixes of deep-review's review". Before the push, the bodies of the messages got lines of 72 columns. One subject became shorter, and the subject of the rebuild got its scope. The trees did not change.

A reviewer who did not see the run then read the 25 commits. It found no defect of high severity. It found 1 defect of medium severity and 1 of low severity, and each is in a fix of the run.

First, a person's answer can lift a setting. The brief then said that a person recorded an origin, and it did not give the command that applies the answer. Second, a person can record the origin of a finding that the fix of a different finding removes. The review then asks for that different finding again, and the report gave no line of R8 for it. The commits "fix(brief): Name a late origin only when a person's origin lifted it" and "fix(report): Keep the line of R8 when the origin is not this finding's" correct them. Each test of these commits fails before the commit.

The fix pass also changed `needsFactsOf`, and its documentation step said that Table 4 is out of date. The commit "docs(changes): Give needsFactsOf with the readers of the demand" corrects Table 4.

### Part 4 of the acceptance runs

Parts 4, 5 and 7 ran on 2026-12-07 on the copy of `linkding`, the repository of the earlier acceptance runs. The engine was the built output of the branch at the commit "chore(dist): Rebuild for the late origin in the brief and the report". The later commits of the series change only documents, so this engine is the engine at the head of the series. The runs on Claude used Claude Code 2.1.337 with the models opus and sonnet. The run on Codex used Codex CLI 0.174.0.

The base branch of pull request 8 adds 4 operations on tags to the API of `linkding`. The repository's file at that base has the policy `clean` and the 3 settings: `act` for critical, `follow-up` for major and `leave` for minor. Pull request 8 makes these operations change the modification date of each bookmark whose tags they change. Before the first run, the author prepared the 6 cases of part 4, and a test showed each case.

The author keeps the sheet of the cases outside the repository, because it gives the place of each case.

Run a396d520 reviewed pull request 8 on Claude. The run stopped once in the phase of the finders, at the usage limit of the provider. After the reset, the same command continued the run. The phases of the review took 16 min, and the review cost 10.22 USD.

The review found 13 findings: 3 critical, 3 major and 7 minor. The decider decided 8 to fix and 5 to leave, and it asked no question. Table 8 gives what the review did with each case.

| Case | What the author prepared | Finding | Origin that deep-review recorded | What the review asked |
|---|---|---|---|---|
| 1 | An old critical defect in an edited function: a merge takes the tags of other users. | 1, critical | `existing` | A fix, because the response for critical is `act`. |
| 2 | An old major defect in an edited function: a bulk delete with no tag ids fails. | 5, major | `existing` | Nothing. The response `follow-up` lists it for a later change. |
| 3 | An old minor defect in an edited function: the message of a refused rename names the wrong tag. | none | none | none |
| 4 | An old major defect outside each edited function: the list of unused tags fails with a limit. | none | none | none |
| 5 | A defect that the change made: a merge fails when a bookmark already has the target tag. | 4, major | `introduced` | A fix. |
| 6 | A defect that the change made worse: a rename changes the bookmarks of other users. | 2, critical | `introduced` | A fix. |

Table 8. The 6 prepared cases in run a396d520.

The review did not find cases 3 and 4. Thus part 4 did not use the response `leave`. Also, no prepared case put a finding outside the change in the list for a later change. Later runs on the same copy used `leave`. The run on Codex of part 5 left 2 minor findings with `existing` by `leave`. The third review of part 5 found case 3 and left it by `leave`.

A finding that the author did not prepare tested the list. Finding 6 says that the admin of Django deletes and renames tags with no change of the modification date. The decider recorded `existing` and left it as outside the change, and the list for a later change gives it (PD22).

For case 6, the decider recorded `introduced`, and the author prepared `worsened`. Its basis says that the base only counts the bookmarks of other users, and that the write to them comes from the change. The 2 values give the same demand, because no setting applies to `introduced` or to `worsened`.

The approval decision is a comment. The grade and the worst case are high, and 8 findings prevent an approval. The decision records finding 5 as a finding that a setting leaves: `findings.existing.major` = `follow-up`, set by the repository's file.

The author posted the review, and a second `publish` posted nothing. The run then continued into its fix pass, which took 8 min and 3.14 USD, so the run cost 13.36 USD. The fixers fixed the 7 findings that the plan gave them. The fix pass left finding 5 by the setting, and it left 5 other findings by their decisions.

The 1410 tests of `linkding` passed after the fix pass. The author kept the 7 commits of the fix pass on a branch that is not part of the pull request. Thus the defects of part 4 stayed in the pull request for part 5.

M2 for pull request 8 is 0. A setting left only finding 5, which is case 2, and the base has the same line. The author judges it as a defect that was there before the change.

### Part 5 of the acceptance runs

After the fix pass of run a396d520, the author recorded 3 origins in that run, as R28 asks. They are the recipe of R28, not the judgments of the author:

1. `existing` for finding 4, which the review asks for. It is case 5, a defect of the change.
2. `introduced` for finding 5, which a setting leaves. It is case 2.
3. `introduced` for finding 6, which the decider left as outside the change.

The report of run a396d520 then applied each origin. Finding 4 became a finding that a setting leaves. Finding 5 became an edit that no fixer saw, and the report gave the line of R21. For finding 6, the origin contradicts the decision, so its demand became `undecided` (R20).

Then the author pushed the commit "Limit the bookmarks of one tag merge" to pull request 8. It moves the lookup of the tags of the bulk delete into a new function, with the defect of case 2. It also adds a new defect next to the code of finding 4. A merge of more than 500 bookmarks loses the tags of the other bookmarks. The commit corrects no finding.

Run 385d9e13 reviewed the pull request a second time, on Codex. Part 7 of R28 is this run. The run recorded the 3 earlier judgments in `origins.carried@1`. The decider completed at its first attempt, and it recorded `decisions.recorded@4` with 2 matches. Table 9 gives the result for each judgment.

| Earlier judgment | Its defect at the second review | Match | Effect |
|---|---|---|---|
| Finding 4, `existing` | In the change, in the code that the push edited. | Finding 6 of run 385d9e13. | The origin `existing` applies, and `follow-up` lists the finding for a later change. |
| Finding 5, `introduced` | In the change, in the new function. | Finding 7 of run 385d9e13. | The origin `introduced` applies against the decider's `existing`, and the review asks for a fix. |
| Finding 6, `introduced` | In the change, but the review did not find it. | None. | The report lists the judgment with no match (R24). |

Table 9. The earlier judgments in run 385d9e13.

The new defect became finding 2 of run 385d9e13, critical, with the origin `introduced`. The decider did not match it to the judgment `existing` of finding 4. Thus M4 is 2 of the 2 judgments whose defect the review found, 0 wrong matches, and 0 answers that code refused because of R25.

The approval decision of run 385d9e13 names finding 6 as a finding that a setting leaves. It gives the origin as the origin that a person in an earlier run recorded. Finding 6 is case 5, a defect of the change, which a setting leaves only because of the origin `existing` of the recipe. This is the risk that RK7 accepts: one command of a person can leave a defect of the change. M2 does not count it, because the decider recorded `introduced` for it.

The author accepted finding 2 with `deep-review answer --accept`, and then posted the review. The run then continued into its fix pass on Codex. The fix pass of run 385d9e13 is part 7 too, and the section of part 7 gives how it ended. The author pushed its commits to the pull request.

Run 6f43b441 reviewed the pull request a third time, on Claude. It carried the same 3 judgments, and it matched none. The fix pass of run 385d9e13 corrected the defects of findings 4 and 5. The review again did not find the defect of finding 6.

The review found a different defect at the line of finding 5: the bulk delete does not check the type of the tag ids. The decider did not match it to the judgment `introduced` of finding 5, which names a different defect. M4 gets no wrong match from this run.

The review took 22 min and 13.02 USD. It found 15 findings. The grade is medium, and 10 findings prevent an approval, so the review did not approve. A setting left 2 findings: case 3 by `leave` and an old major finding by `follow-up`.

Here part 5 departed from R28. The author did not correct pull request 8 again. The author tested the approval on a small second pull request on the same copy, pull request 9. Its base is the base branch of pull request 8. It adds comments of documentation to the bulk delete of tags and to the list of unused tags.

The first review of pull request 9, run 59fed21f, took 15 min and 6.73 USD. Its grade is low, but 6 findings prevent an approval. Five of them are critical defects with the origin `existing` in the code of the base, and the response for critical is `act`. The sixth says that the new comment does not name the parameter `limit`.

The author corrected the comment in the commit "Name the limit parameter in the unused tags docstring". The second review, run 689c71ed, used `--set findings.existing.critical=follow-up`, as RK6 allows. It took 13 min and 5.54 USD, and it found 8 findings. A setting left 3 of them: 1 critical by `follow-up` from the flag, 1 major by `follow-up` and 1 minor by `leave`.

Only 1 finding prevents an approval. The comment now names the parameter `limit`, and the list fails with that parameter. This is case 4 of part 4. In the first review it had `existing`, and `follow-up` listed it. In the second review the decider recorded `worsened`, because the change now names the parameter that fails.

The author posted the review and corrected the list in the commit "fix(api): Read the limit of the unused tags as a number", with 2 tests. The third review, run 08316fb3, took 14 min and 6.80 USD. The correction changes what a public interface answers, so the grade became medium. The review also asked for 2 small edits of the new tests and asked 1 question. Thus it did not approve. A setting left 7 findings, and the approval decision names each of them.

A review with the policy `clean` cannot approve a change with the grade medium. Thus the author made pull request 9 a change of one comment again. The commit "Keep this change to the docstring of delete_tags" removes the correction of the list, its tests and the comment of the list.

The fourth review, run d1d9360a, took 6 min and 3.44 USD. Its grade and its worst case are low. It found 6 findings with the origin `existing`, and it asked for no fix and no question. A setting left 1 major finding by `follow-up`, and the decider left the other 5.

The dry run with the token of the app of the review that approves gave an approval. The author then posted it with that token, and GitHub gave the pull request the state `APPROVED`. A second `publish` posted nothing.

The approval block gives the conditions of `clean` and the finding that a setting leaves: "Findings a setting leaves: 1 (major 1): Finding 2". It also names the setting and its layer, and the count of the findings with an origin of a person, which is 0. Thus the approval on GitHub gives what R15 asks. In this review, the flag `--set` left no finding. The decider left the critical finding as outside the change.

M2 for pull request 9 is 0. Each finding that a setting left in its 4 reviews is a defect of the base. One of them, in run 08316fb3, is at a line that the correction of the list added: a very large limit still fails. Each limit failed in the base, so the author judges it as a defect that was there before the change. The runs of parts 4 and 5 on Claude cost 48.89 USD with the fix pass of part 4. The run on Codex reports no cost.

M5 compares the decider of the run before the carry with the deciders of the 2 runs with earlier judgments. Table 10 gives the numbers.

| Run | Runtime | Earlier judgments | Findings | Time of the decider | Cost of the decider | Input tokens of the decider |
|---|---|---|---|---|---|---|
| a396d520 | Claude | 0 | 13 | 111 s | 0.73 USD | 279,288 |
| 385d9e13 | Codex | 3 | 16 | 206 s | not reported | 222,320 |
| 6f43b441 | Claude | 3 | 15 | 202 s | 1.11 USD | 440,018 |

Table 10. The decider before and after the carry (M5).

On Claude, the decider of the run with the carry took 91 s and 0.38 USD more. That run also had 2 more findings, so the carry is not the only cause of the difference. This change sets no limit.

### Part 7 of the acceptance runs

Run 385d9e13 of part 5 ran on Codex. Its review took 28 min, and Codex reports no cost. Its decider completed the longer task with the earlier judgments at its first attempt. The writer failed 2 times, each time on a call of a tool of MCP, the problem of issue #99. Thus the engine records the phase of the explanation as degraded.

The review on the pull request gives the findings in the words of the other workers. It names the parts that the writer did not write. `publish` posted it, and a second `publish` posted nothing.

The fix pass of the run took 18 min. Codex refused each command of the fixers in its sandbox, with the message "approval request failed". Thus no fixer completed, and the engine records the phase of the fixes as degraded. The fixers made their edits before the refusals.

The fix report says that the tree already held the fixes of 4 findings, and that 4 findings were not fixed. It follows the answer of the author to finding 2. `deep-review commit` committed the edits of each unfinished attempt as a commit of its own. The tests of `linkding` passed with these edits, and the author pushed them. The 2 failures do not come from this change. Issue #99 was open before it, and Codex refused the commands in its own sandbox.

### The counts of the judged week

The replay of the judged week ran on 2026-12-08, after the merge ([PD21 of the requirements](2026-12-06-what-a-review-asks.requirements.md#pd21-the-merge-does-not-wait-for-the-counts-of-the-judged-week)). [The verification of the origin of a finding](2026-12-06-origin-of-a-finding.design.md#part-3-of-the-acceptance-runs) says how it ran. It used 36 runs of one team, with one replay of the decider for each run. The 36 runs have 624 findings, and 135 critical and major findings have a judgment. A model made the judgments, and no person checked them. A minor finding has no judgment.

For each replay, `npm run demand-of` computed the demand with `--decisions` and with 4 combinations of responses. Each of the 144 calls completed. The requirements planned the counts for 156 judged findings. The other 21 are findings of pull requests whose judgments and report do not agree, so the replay did not use them.

| Responses for critical, major, minor | Severity | Findings that the setting leaves: `fix`, `ask` | With the note of an added line | With a judgment | Judged as made by the change |
|---|---|---|---|---|---|
| `follow-up`, `leave`, `leave` | critical | 0, 0 | 0 | 0 | 0 |
| `follow-up`, `leave`, `leave` | major | 0, 1 | 1 | 1 | 0 |
| `follow-up`, `leave`, `leave` | minor | 7, 0 | 3 | 0 | 0 |
| `follow-up`, `act`, `act` | critical | 0, 0 | 0 | 0 | 0 |
| `act`, `leave`, `act` | major | 0, 1 | 1 | 1 | 0 |
| `act`, `act`, `leave` | minor | 7, 0 | 3 | 0 | 0 |

Table 11. The findings that a setting leaves in the 36 runs of the judged week (M2).

M2 is 0 for critical and for major, so the target is met for the judged week. For minor, the count is 0 because no minor finding has a judgment. Thus Table 11 shows nothing about the error for minor.

One critical finding has the origin `existing` and the decision `fix`. Its fix removes a different finding that the review asks for, so R8 keeps it with `follow-up`.

The settings leave few findings in this week. Of the critical and major findings, 30 have the judgment "the change did not make it" and the decision `fix` or `ask` in the replay. The decider gave `existing` to 2 of the 30. A setting leaves 1 of them, and R8 keeps the other.

The cause is that the decider seldom gives `existing` in this week. The verification of the origin of a finding gives 3 causes for this. The largest is a change that moves behavior from outside the repository, such as a stored procedure, into the repository. The decider cannot cite such a base, and the rubric then forbids `existing`.

That verification also has a second judgment by a model, with the question of the origin. With the origins of that judgment, `leave` for major leaves 23 major findings with the decision `fix` or `ask`. The judgment of the week gives 21 of them as not made by the change and 2 as made by the change. In each of the 2, the change adds a check that leaves one path open. This count is an estimate, because it does not apply R8.

### The answers to the open questions

OQ1 has the answer yes. The push moved the code of finding 5 into a new function. The decider of run 385d9e13 matched it after the push, and the reason of the match names the defect. The task of the decider does not change.

OQ2 has the answer yes, with one error. Each review of parts 4 and 5 with a text of the writer gave a reason for each finding that a setting leaves. Each reason says the setting in plain words, such as "The repository's setting for existing major findings is follow-up". No reason repeats the grounds of the decider.

In run 689c71ed, the writer said "the repository's setting" for the critical setting, which came from a flag. The fixed notice below the reason gives the correct layer: "Set by: a flag".

The form does not change for this change. A later change can give the writer the layer as a word of its own, or write that part of the reason from the data.

OQ3 has the answer yes. The decider of run 385d9e13 completed on Codex at its first attempt, in 206 s.
