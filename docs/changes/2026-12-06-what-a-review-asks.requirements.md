# Product Requirements: What a review asks of a change

Technical part: [2026-12-06-what-a-review-asks.design.md](2026-12-06-what-a-review-asks.design.md).

## Summary

deep-review reviews a change with a series of workers. A worker is one session of a model that does one task of the review. The engine is the program of deep-review, and it records each answer of a worker on the ledger. The ledger is the append-only record of a run, and a run is one review of one change. This document defines its terms at the end, in the section [Terms](#terms).

A finding is one defect that the review reports. For each finding, a review asks one of 3 things of the change: an edit of the code, an answer of a person, or nothing. Before this change, no record and no function states which of the 3 applies. Four parts of the engine compute it, each with a rule of its own.

The origin of a finding says how its defect relates to the change ([the origin of a finding](2026-12-06-origin-of-a-finding.requirements.md)). The value `existing` says that the defect was in the code before the change, and that the change did not change it. Before this change, no part of a review uses the origin.

This change does 4 things:

1. It defines one value, the demand of a finding. The demand says what the review asks of the change for that finding. Each part of the engine reads this one value.
2. It adds 3 settings, one for each severity. A setting says what a review does with an `existing` finding of that severity: `act`, `follow-up` or `leave`.
3. It adds a list to the report and to the review on a pull request. The list contains the defects that the change did not make and that a later change must correct.
4. It carries the origin that a person recorded to a later run of the same pull request.

The default of each setting is `act`. With `act`, a review asks the same things of a change as before this change. A repository selects the other values in its file of settings:

```toml
[findings.existing]
critical = "act"
major = "follow-up"
minor = "leave"
```

With these values, a review asks a change to correct a critical defect that was in the code before. It lists a major one for a later change, and it leaves a minor one. A defect that the change made or made worse gets no setting. The review asks for it as before this change.

## Problem

### Four parts of the engine each decide what a review asks

The decider is the worker that decides each finding: `fix`, `leave` with a reason, or `ask` a person. A person can answer a question later with `deep-review answer`. Four parts of the engine then read the decision and the answer. Each part has a rule of its own, and Table 1 gives the 4 rules.

| Part of the engine | The review asks something for a finding when | Reads the answers of a person | A finding that the fix of a different finding removes | A finding with no decision |
|---|---|---|---|---|
| The place of a finding in the review on a pull request, and the findings that the writer explains | the decision is `fix` or `ask` | no | asks nothing | asks nothing |
| The approval decision | the decision is `fix`, or it is `ask` and no answer keeps the code | yes | prevents an approval | prevents an approval |
| The fix pass | the decision is `fix`, the default option of an `ask` edits the code, or an answer owes an edit | yes | goes to no fixer | is not possible, because the fix plan needs the decisions |
| The status of a finding in the report | the decision is `fix`, or it is `ask` with no answer or with an answer that edits the code | yes | `left` | `left` |

Table 1. The 4 rules for what a review asks, before this change.

The differences are correct. For example, an approval must wait for a fix that removes 2 findings, and the review shows only one of the 2 as a comment. But no function states the common part. A change to what a review asks must edit each rule, and more than 10 functions read the kind of a decision for this purpose. The design lists them.

### The record has the origin, and no part of a review uses it

The origin of a finding added a field to the record. It also required that no other part of a review reads the field ([its R14](2026-12-06-origin-of-a-finding.requirements.md#r14-no-other-part-of-a-review-reads-the-origin)). It left the use of the field to this proposal ([its NG1](2026-12-06-origin-of-a-finding.requirements.md#ng1-a-behavior-that-uses-the-origin), [its PD12](2026-12-06-origin-of-a-finding.requirements.md#pd12-this-change-uses-the-origin-for-no-decision)).

The acceptance runs of that change recorded real origins ([the record of its verification](2026-12-06-origin-of-a-finding.design.md#verification)). In the replays of 5 recorded runs, the decider recorded `existing` for 15 of 93 findings. In one run on Codex, it recorded `existing` for 8 of 10 findings. A reader of those reports sees the value in the block of each finding, and the review asks for each finding as before.

### A defect that the change did not make gets the same demand as a defect of the change

The rubric of the decider says: "A defect in a function the patch edits is inside the change, whoever wrote it and whatever its origin." Thus the decider decides `fix` or `ask` for a defect that was in an edited function before the change. In the run on Codex, the decider decided `fix` for 2 critical findings with the origin `existing`.

A model judged the findings that deep-review posted on the pull requests of one team in one week ([the section "One week of posted reviews showed the cost"](2026-12-06-origin-of-a-finding.requirements.md#one-week-of-posted-reviews-showed-the-cost)). No person checked these judgments. For 47 of the 156 judged findings, the model judged that the change did not make the defect. The model judged that the severity of 39 of these 47 was too high. A reviewer of that team does not ask a change to correct such a defect.

Table 2 gives the severity that the review gave to these 47 findings. The author keeps this data outside this repository, because the repositories of that team are private.

| Severity that the review gave | Findings that the change did not make |
|---|---|
| critical | 5 |
| major | 38 |
| minor | 4 |

Table 2. The 47 judged findings that the change did not make, by severity.

Not each user makes the choice of that team. In a run that fixes, deep-review corrects such a defect itself, and the person pays little for it. In 29 recorded runs, the decider decided `fix` for 7 of 37 findings that were in the code before the change ([the section "One decision uses the answer, and it has a second condition"](2026-12-06-origin-of-a-finding.requirements.md#one-decision-uses-the-answer-and-it-has-a-second-condition)).

### A team does not make one choice for each severity

A team can accept a minor defect in old code and not accept a critical one. A team can also want a record of a major defect, so that a later change corrects it. One response for each `existing` finding does not express these choices. A bar at one severity expresses only the first one.

### The origin of a person does not reach the next run

A person can correct an origin with `deep-review answer --finding <number> --origin <value>`. The correction applies to one finding of one run. A later run of the same pull request gives new ids to its findings, and it does not read the earlier correction. Its decider can record `existing` again for a defect that a person judged as `introduced`.

Before this change, the effect is only on the report. With a setting that leaves an `existing` finding, the later review leaves a defect that a person judged as a defect of the change. The origin of a finding named this risk, and it required that this proposal carries the origin of a person first ([its RK11](2026-12-06-origin-of-a-finding.requirements.md#rk11-the-origin-of-a-person-does-not-reach-a-later-run)).

## Goals

One function gives what a review asks of a change for a finding. Each part of the engine that needs this fact calls that function. A later change to what a review asks edits one place.

A repository states, for each severity, what a review does with a defect that the change did not make. A review of that repository then asks a change only for what the repository wants from a change. A repository that states nothing gets the same review as before this change.

A reader sees each finding that a setting leaves, with the setting, the origin and the basis of the origin. No finding leaves the report or the review on a pull request.

A person who corrects an origin does it one time for a pull request. A later run of the same pull request applies the correction, and it shows where the correction came from.

## Non-Goals

### NG1: An issue that the engine files

The response `follow-up` puts a finding in a list of the report and of the review. The engine files no issue, and it writes no file in the repository. An issue is a call to a service outside the machine, as `publish` is. It needs a command and a permission of its own. It also needs a method to find an issue that a different pull request already filed. On 2026-12-06 the author decided that `follow-up` is a list ([PD3](#pd3-the-response-follow-up-is-a-list-and-the-engine-files-no-issue)).

### NG2: A change to what the decider decides

The prompts of the roles do not change, and the task of the decider does not contain the settings. The decider decides each finding as before this change. Code applies the settings to the recorded decisions ([PD6](#pd6-code-applies-a-setting-and-no-worker-reads-it)). The reason `outside-change-not-regression` keeps its 2 conditions ([PD12](#pd12-the-reason-outside-change-not-regression-stays)).

### NG3: A setting for a different kind of finding

This proposal adds no setting for a finding with the verdict `PLAUSIBLE`, and no setting for a finding with the origin `introduced` or `worsened`. It adds no file of settings for an organization. No record shows a need for these, and the configuration builds only a setting with a shown need ([its PD2](2026-10-16-configuration.requirements.md#pd2-the-twelve-shown-needs-and-no-more)).

### NG4: A change to the severity

A setting reads the severity that the ranking worker recorded. This proposal does not change the rubric for the severity, and a setting changes no severity ([RK2](#rk2-a-wrong-severity-changes-what-a-setting-does)).

### NG5: A carry between runs that are not runs of the same pull request

The engine carries the origin of a person only between 2 runs of one pull request. A run with no pull request has no identity that a later run can compare. The engine carries no answer and no grade of a person. It reads the earlier run from the checkpoint of the clone, so it carries nothing between 2 machines ([PD18](#pd18-the-carry-is-for-runs-of-one-pull-request-in-one-clone)).

### NG6: A rule written from the origin of a person

The origin of a person does not become a rule in a convention source, as the origin of a finding decided ([its NG6](2026-12-06-origin-of-a-finding.requirements.md#ng6-a-rule-written-from-the-origin-of-a-person)). The carry of this proposal is not a rule: it applies to one defect of one pull request.

### NG7: A new decision after an origin of a person

A run records its decisions one time. An origin of a person starts no worker and changes no decision on the record. It changes the demand, which code computes from the record (R19, R20).

### NG8: A fix that an origin of a person starts

`answer --origin` edits no file and starts no fixer, as before this change. An origin of a person can make a review ask for an edit after the fix plan. The report then says so and names the next action (R21).

### NG9: A flag for the settings

The 3 settings have no flag of their own. A repository states them in its file. An operator can set them in a file of a higher layer or with `--set`, as each setting ([RK6](#rk6-a-layer-above-the-repositorys-file-sets-a-response)).

### NG10: A decision that a person replaces

A person cannot replace the decision of the decider for a finding. A person can answer a question, accept or reject a departure, and record an origin. On 2026-12-06 the author said what fits the intent of a person better than a correction of the origin. It is an answer that replaces the decision of the decider. With such an answer, the person states what the review asks, and the finding of R20 gets its decision in the same run. The author left this to a later proposal.

## Requirements

### R1: Each finding has one demand

The demand of a finding is what the review asks of the change for that finding. It has a kind and a reason. Table 3 gives the 4 kinds.

| Kind | The review asks for | When |
|---|---|---|
| `edit` | an edit of the code | The decision is `fix`. Or the decision is `ask`, and the answer of a person selects an option that edits the code. Or the fix of a different finding removes this finding. |
| `answer` | an answer of a person | The decision is `ask`, and no person answered it. |
| `nothing` | nothing | The decider left the finding, for a reason other than the fix of a different finding. Or the answer of a person selects an option that keeps the code. Or a setting leaves the finding (R6). |
| `undecided` | a decision | The run has no decision for the finding. Or the origin of a person contradicts the reason of its decision (R20). |

Table 3. The 4 kinds of the demand.

The reason says which case of Table 3 applies. For a finding that a setting leaves, the reason also gives the setting, its value and its layer.

### R2: Code computes the demand from the record

One function computes the demand. It reads these parts of the record of a run:

- the decision of the finding
- the last answer of a person to the finding
- the origin that applies to the finding
- the severity of the finding
- the settings that the run recorded.

It reads no file and no artifact, and no worker gives a part of the demand. Thus the same record always gives the same demand.

Some parts of the engine show a finding as the run decided it. These are the places of the review on a pull request, the texts of the writer, and the counts beside them. They use the demand as decided. The same function computes it, and it then reads nothing that a person recorded in the run. It reads no answer and no origin of a person. A setting applies to the demand as decided too, with the origin of the decider or a carried origin.

A person records an answer or an origin after the writer wrote its texts. Thus the demand as decided is the same before and after the writer, and no later command makes a text of the writer false. The review that the writer writes has this rule ([R6 of the review in the writer's words](2026-11-12-review-in-the-writers-words.requirements.md#r6-the-writer-writes-only-what-is-settled-when-it-runs)). The review on a pull request shows each later fact as data below its finding, with fixed words (R19).

### R3: Each part of the engine reads the demand

Each part of Table 1 reads the demand, and no part reads the kind of a decision for this purpose. Each part keeps its rule from before this change for each case that Table 1 gives. Table 4 gives what each part does in the 2 new cases.

| Part of the engine | A finding that a setting leaves (R6) | A finding with a contradicted decision (R20) |
|---|---|---|
| The place in the review on a pull request | The place follows the demand as decided (R2). A finding that a setting leaves as decided gets no line comment. It is in the body: in the list for a later change, or with the findings left as is. A finding that a setting leaves only after a command of a person keeps its place, with the fixed words of R19. | It keeps its place in the body, with the words of R20. |
| The writer | The writer gives a finding that a setting leaves as decided a title and a reason, as for each finding left as is. Its task gives the setting as data. | No change. The writer wrote before the person recorded the origin. |
| The fix pass | No fixer gets it. The report of the fix pass says that a setting left it. | No fixer gets it, as before this change. |
| The approval decision | It does not prevent an approval. | It prevents an approval. |
| The status in the report and in the JSON form | `left`, or the status of the fix if a fixer corrected the finding before the origin of a person (R21) | `left` |
| The questions and the departures at the top of the report | Its question is not in the questions. Its departure is not in the departures, unless a fixer applied the fix (R21). | No change. |

Table 4. What each part of the engine does in the 2 new cases.

### R4: With the response `act`, a review does not change

This requirement applies when each of the 3 responses is `act`. For the same record, these things are the same with the engine before this change and with the engine after it:

- the place of each finding in the review that `publish` prints with `--dry-run`
- the findings that the writer explains
- the findings that the fix pass plans to correct
- the approval decision
- the status of each finding.

A run from before this change records no response, and the engine reads it as a run with `act` for each severity. Two things change with each response, and only after a command of a person. The first is the demand of a finding with a contradicted decision (R20). The second is the origin that a later run shows after a carry (R24).

### R5: Three settings state the response for each severity

Table 5 gives the 3 settings. Each setting belongs to the repository first: the repository's file sets it, and a file of a higher layer replaces it ([R3 of the configuration](2026-10-16-configuration.requirements.md#r3-one-owner-for-each-setting-and-its-order)).

| Setting | Values | Default |
|---|---|---|
| `findings.existing.critical` | `act`, `follow-up` | `act` |
| `findings.existing.major` | `act`, `follow-up`, `leave` | `act` |
| `findings.existing.minor` | `act`, `follow-up`, `leave` | `act` |

Table 5. The 3 settings.

Table 6 gives what each response does with an `existing` finding of the severity of its setting.

| Response | What the review does |
|---|---|
| `act` | It asks for the finding as the decider decided it. This is the behavior before this change. |
| `follow-up` | It asks nothing of this change for the finding. It puts the finding in the list for a later change (R12). |
| `leave` | It asks nothing of this change for the finding. It shows the finding with the findings left as is (R13). |

Table 6. The 3 responses.

The engine refuses the value `leave` for `findings.existing.critical`, as it refuses each value that a setting does not have. It refuses no combination of the 3 settings ([PD11](#pd11-the-engine-refuses-no-combination-of-responses)). `deep-review config show` and `deep-review config explain` give the 3 settings as they give each other setting.

### R6: When a setting leaves a finding

A setting leaves a finding when each of these conditions is true:

1. The run recorded the 3 settings (R10).
2. With no setting, the demand of the finding is `edit` or `answer`.
3. The origin that applies to the finding is `existing`.
4. The response for the severity of the finding is `follow-up` or `leave`.
5. No person answered the finding (R9).
6. The rule of R8 does not prevent it. That rule applies to a finding whose fix removes a different finding, and to a finding that a different fix removes.

The demand of such a finding is `nothing`, and its reason is the setting. The origin that applies is the origin of a person if a person recorded one, and the origin of the decider in each other case. A carried origin is an origin of a person (R23).

The demand as decided uses the origin as decided. That is the carried origin if the finding has one, and the origin of the decider in each other case. Condition 5 does not apply to the demand as decided (R2).

### R7: A finding that a setting leaves keeps its decision on the record

A setting changes no event of the ledger. The decision of the decider stays, with its grounds, its approach or its question, and its origin. The block of the finding in the report shows the decision and, above it, what the setting did.

Thus the question of an `ask` that a setting leaves stays in the block of its finding, with its options. The review on a pull request keeps the question and the options in the record of the finding. The review does not ask it: it is not in the questions at the top of the report, and it does not prevent an approval. On 2026-12-06 the author decided this ([PD5](#pd5-a-question-on-a-finding-that-a-setting-leaves-is-not-asked)).

### R8: A setting does not leave a finding whose fix removes a finding that the review asks for

The decider can leave finding B because the fix of finding A removes it. Finding B then depends on the fix of finding A. If a setting leaves A, no fix removes B.

Thus a setting leaves A only when each finding that the fix of A removes meets conditions 1, 3, 4 and 5 of R6. If B does not meet them, the demand of A is `edit`, as with `act`. The block of A says that the setting did not apply, and it names B.

A setting leaves B only when a setting leaves A. If the review asks for A, the fix of A removes B. The demand of B is then `edit`, with its reason from before this change, and B is not in the list for a later change. Thus a setting leaves A and each finding that its fix removes, or it leaves none of them.

### R9: An answer of a person applies before a setting

A person can answer a finding that a setting leaves: a question, or a fix that departs from a rule. After the answer, the setting no longer applies to that finding. The demand follows the decision and the answer, as before this change. An answer that selects an edit owes that edit, and an answer pass applies it. The review on a pull request keeps the place of the finding, and it shows the answer as data below it (R2).

### R10: Each run records the 3 settings before its first worker

The engine reads the 3 settings when it configures a run, and it records each value with its layer ([R6 of the configuration](2026-10-16-configuration.requirements.md#r6-recorded-before-the-first-worker)). Each kind of run records them: a run that only reviews, a run that fixes, and a run with a pull request or with none.

A run uses the values that it recorded. When the engine continues a run into its fix pass, it does not read the 3 settings again. Thus the review that `publish` posted and the fix pass of the same run use the same responses. A new value applies to the next run.

### R11: No task of a worker contains the settings

The tasks of the finders, the verifiers, the ranking worker, the decider and the fixers do not contain the 3 settings or their effect. The task of the writer gives, for each finding that a setting leaves, the setting, its value and the origin as data. The writer writes the title and the reason of that finding from this data.

### R12: The list for a later change

The report, the JSON form and the review on a pull request get a list for a later change. The list contains 2 kinds of finding:

- a finding that a setting leaves with the response `follow-up`
- a finding that the decider left with the reason `outside-change-not-regression`, when the response for its severity is `follow-up`.

The second kind is a defect that the change did not make, in code that the change did not edit. It belongs to the same list for the same reason: a later change must correct it. With the response `act` or `leave`, such a finding is with the findings left as is, as before this change.

Each entry of the list gives the number of the finding, its severity, its place and its title. It also gives the origin and the basis of the origin. The list is evidence. It comes after the top of the report, directly before the findings left as is. In the review on a pull request, it is a section of the body with a heading of its own. That section gives the list as decided, and the report gives the list with each command of a person applied (R2).

A review on a pull request can be too long for the limit of GitHub. The form then shortens the list by the rules for the findings left as is. The shortest form gives the count of the list and the command that prints the report.

### R13: The response `leave` shows a finding with the findings left as is

A finding that a setting leaves with the response `leave` is with the findings left as is, in the report and in the review. Its reason is the setting. It gets no entry in the list for a later change.

### R14: Each place that shows such a finding gives the setting and the origin

A finding that a setting leaves shows in its block of the report and in the review on a pull request. A finding with the response `follow-up` also shows in the list for a later change. Each of these places gives these facts:

- the name of the setting, its value and its layer
- the value of the origin, and who recorded it
- for a carried origin, the earlier finding and the reason of the match
- the basis of the decider
- the decision of the decider
- the note of an added line, if code added that note to the finding.

The engine gives these facts as data, and the fixed words of the engine say what they mean. The words say that the review does not ask this change to correct the defect. No word says that the defect is not real, and no word says that the defect is not important.

### R15: The approval block gives the findings that a setting leaves

An approval of a review uses the demand (R3). Thus a setting can change a comment into an approval. For a run with a policy other than `never`, the approval decision records each finding that a setting leaves. It records them for each severity that the policy names. For each such finding, it records the setting, the value, the layer and who recorded the origin.

The approval block of a review that approves gives the count of these findings for each severity. It gives the numbers of 5 of them at most, and the count of the others. It gives the settings with their layers. It also gives the count of those whose origin a person recorded in the run, and the count of those with a carried origin. The line of no approval does not change, because these findings are not a reason for a comment. With the policy `minor-ok`, the block counts a minor finding that a setting leaves under a label of its own.

### R16: The JSON form gives the demand as data

`deep-review report --json` prints version 8 of the JSON form. Version 8 is version 7 with 3 changes:

- Each finding has a field `demand`. The field gives the kind, the reason, the setting with its value and its layer, and a mark for the list for a later change. It also gives the findings of R8 that prevent the setting.
- The field `origin` of a finding gives the facts of a carried origin (R24).
- A new list gives each earlier judgment that the decider matched to no finding.

A program outside this repository can then select the findings that a review asks for. It does not have to compute them from the severity and the status.

### R17: The report says which settings acted

The report has lines that give the settings of a run ([R7 of the configuration](2026-10-16-configuration.requirements.md#r7-the-report-and-status-say-where-a-setting-acted)). These lines give each of the 3 settings that is not `act`, with its layer. The report also gives the count of findings that each setting leaves. `deep-review status` gives the same counts.

### R18: The review on a pull request shows the origin only where a setting uses it

The review on a pull request shows the origin of a finding that a setting leaves, as R14 says. It also shows the origin in each entry of the list for a later change. It shows an origin of a person in the fixed words of R19 and R20. It shows no origin for each other finding. Thus a review of a repository with the response `act` for each severity does not change. This requirement answers the question that the origin of a finding left open ([its PD15](2026-12-06-origin-of-a-finding.requirements.md#pd15-the-later-proposal-decides-if-the-review-on-a-pull-request-shows-the-origin)).

### R19: One command of a person changes the origin of one finding

`deep-review answer --finding <number> --origin <value>` records the origin of a person, and that origin applies (R6). Table 7 gives what one command can change.

| The command records | For a finding | What changes |
|---|---|---|
| `existing` | whose decision asks something, and whose severity has the response `follow-up` or `leave` | The setting leaves the finding. The finding no longer prevents an approval. If the fix plan is not yet on the record, no fixer gets the finding. |
| `introduced` or `worsened` | that a setting leaves | The setting no longer leaves the finding. The review asks for it as the decider decided it. |
| `introduced` or `worsened` | that the decider left with the reason `outside-change-not-regression` | The decision no longer applies (R20). |

Table 7. What one command `answer --origin` can change.

The command records one judgment for one finding. It changes the demand of that finding. It can also change the demand of a finding that R8 ties to it. That is a finding whose fix removes it, or a finding that its fix removes. It changes no severity, no decision on the record and no setting. With the response `act` for the severity of the finding, the first 2 rows change only what the report shows.

In a later run of the same pull request, a carried `existing` applies to one finding at most (R23).

A person records an origin after the writer wrote its texts, and the command starts no worker. Thus the review on a pull request keeps the place of the finding (R2). Below the finding, fixed words give the origin of the person, with its time and its note. They also say what the origin changed: a setting now leaves the finding, or the review now asks for it. A finding that R8 ties to it gets the same words, with the number of the finding that has the origin. The report, the status, the approval decision and the fix plan use the origin of the person at once.

The report says that a person recorded the origin, with the time and the note. The approval block gives the count of findings that a setting leaves by an origin of a person (R15). This requirement answers the question that the origin of a finding left open ([its RK8](2026-12-06-origin-of-a-finding.requirements.md#rk8-one-command-of-a-person-changes-an-origin)).

### R20: An origin of a person can contradict the reason of a decision

The reason `outside-change-not-regression` says that the change did not make the defect and did not make it worse. A person can record `introduced` or `worsened` for a finding with this reason. The 2 statements then contradict each other, and the statement of the person applies.

The demand of that finding is `undecided`, and its reason is the contradiction. The finding prevents an approval, as each finding with no decision does. No fixer gets it, because the decider gave no approach.

The block of the finding says that the decision no longer applies. For a run of a pull request, it names the action: a new review of the pull request. That review gets the origin of the person (R22). For a run with no pull request, it says that a new review does not get the origin ([RK17](#rk17-a-run-with-no-pull-request-gets-no-origin-of-a-person-from-an-earlier-run)).

In a new run of the same pull request, the decider gets the origin of the person (R22). If the decider matches the finding to that judgment, code refuses a decision that leaves the finding with this reason (R25). If the decider gives no match, the report lists the judgment as not matched (R24). This requirement answers the question that the origin of a finding left open ([its RK12](2026-12-06-origin-of-a-finding.requirements.md#rk12-the-origin-of-a-person-can-contradict-the-decision)).

### R21: An origin of a person after the fix plan does not change the plan

The fix plan of a run records each finding that no fixer gets. A person can record an origin after the fix plan. The plan does not change, and the engine starts no fixer.

If the fix plan left the finding by a setting, and the finding then has the demand `edit`, its status is `not-fixed`. The report says that the origin of a person changed the demand after the fix plan. For a run of a pull request, it names the action: a new review of the pull request with `--fix`, which gets the origin (R22). For a run with no pull request, it says that a new review does not get the origin.

If a fixer already corrected a finding that a setting now leaves, the fix stays, and the finding keeps the status of the fix. That status is `fixed`, or `fixed-against-rule` for a fix that departs from a rule. Such a departure stays at the top of the report, and a person can accept or reject it.

### R22: A later run reads the earlier judgments of its pull request

An earlier judgment is the last origin that a person recorded for one finding of an earlier run of the same pull request. Two runs are runs of the same pull request when their scopes name the same host, owner, repository and number.

Before the decision step, the engine reads the runs of the checkpoint of the clone. It collects the earlier judgments of the pull request of the run. It records them on the ledger of the run as one event. Each entry gives these facts:

- the run and the number of the earlier finding
- the summary and the place of the earlier finding
- the value, the note and the time of the origin of the person
- the origin of the decider of that run
- the earlier judgment that the finding matched in that run, if it matched one.

A run with no pull request records no such event. A run of a pull request with no earlier judgment records the event with no entry. Thus a resumed run does not read the checkpoint again. For each of these runs, the task of the decider is the same as before this change.

### R23: The decider names the match, and code applies the origin of the person

In a run with earlier judgments, the task of the decider gives the entries as data. For each finding, the decider answers one more question: does an earlier judgment name the same defect? If so, the decider names that entry and gives one sentence of reason. This is a match. A finding has one match or none.

A later run can report one earlier defect as 2 findings. Two findings can then match one entry with the value `introduced` or `worsened`, because that value asks more. An entry with the value `existing` has one match at most, and code refuses an answer that gives it 2. Thus one judgment `existing` of a person applies to one finding of a later run at most. The rule of R8 can then leave more findings with it.

Two findings name the same defect when they name the same failure in the same code. The lines can differ, because a push can move the code. When the decider is not sure, it gives the match only if the value of the person asks more than its own value.

Code checks that a match names an entry of the event of R22. Then the origin of the person of that entry applies to the finding, as an origin of a person. This is a carried origin. The decider still records its own origin with its basis, and the ledger keeps it. A person can record an origin for the finding in the later run, and that origin then applies.

### R24: The report shows a carried origin and where it came from

The field `Origin` of the block of a finding gets a fourth form:

```
Origin: `introduced`, recorded by a person on <time> for finding <number> of run <id>. Note: <note>. deep-review matched that finding to this one: <reason>. deep-review recorded `existing`: <basis>
```

The form has the note only when the person gave one. The JSON form gives the same facts in the field `origin`. The report of the later run also lists each earlier judgment that the decider matched to no finding. A run with no finding lists each earlier judgment in this way. A person then sees a correction that the later run did not apply. The defect of such an entry can be gone, or the decider can be wrong ([RK9](#rk9-the-decider-finds-no-match-for-a-defect-that-is-still-in-the-change)).

### R25: Code refuses a decision that contradicts a carried origin

The rule of the origin of a finding compares the reason `outside-change-not-regression` with the origin of the decider ([its R6](2026-12-06-origin-of-a-finding.requirements.md#r6-code-refuses-an-answer-in-which-the-origin-and-the-decision-disagree)). In a run with earlier judgments, code also compares that reason with a carried origin. It refuses an answer that leaves a finding with this reason when the carried origin is `introduced` or `worsened`. The decider then answers again, and its task names the rule. The words of the refusal tell the decider to change the decision and to keep the match. Code cannot make the decider keep the match ([RK9](#rk9-the-decider-finds-no-match-for-a-defect-that-is-still-in-the-change)).

### R26: The carry needs the earlier run in the checkpoint

The engine carries an origin only when the checkpoint of the clone contains the earlier run. A workflow that removes its clone after each job keeps no earlier run, so it carries nothing. The README says this. In such a workflow no person records an origin either, because the origin of a person is a command on a clone.

### R27: The skills and the README

The README describes the demand, the 3 settings, the responses, the list for a later change and the carry. It names version 8 of the JSON form. It gives the example of the summary. It says that a response other than `act` can change a comment into an approval. It gives the counts of M2, so that a repository can decide with them. It says that an engine before this change refuses a repository whose file states a response (R29).

The 2 skills have a step that runs `answer --origin` for the user. That step now says that an origin can change what the review asks, and that it reaches a later run of the same pull request. The text of a skill is a prompt, so this edit is a commit of its own.

### R28: The acceptance runs

A change to deep-review needs real runs before it merges (principle 12 of the vision note). The acceptance runs of this change have 7 parts:

1. `npm run check` and `npm run test:contract` pass at the head of the branch.
2. With no model, the author compares the rules from before this change with the demand, on recorded runs. A script of the design prints each finding for which a result of R4 differs. The runs include the runs with an origin of the acceptance runs of the origin of a finding. Each result of R4 must be the same ([M1](#m1-results-that-change-with-the-response-act)).
3. With no model, the author computes the demand of each finding of the same runs for each combination of responses ([M3](#m3-the-effect-of-each-setting-on-recorded-runs)).
4. deep-review reviews a pull request on a repository with old code. The change contains 6 prepared cases. Three are old defects in edited functions, and the author prepares one for each severity: critical, major and minor. The fourth is an old defect outside each edited function. The fifth is a defect that the change made. The sixth is a defect that the change made worse. The repository's file has the example of the summary and the policy `clean`. Thus the cases use each of the 3 responses, and the approval decision records the findings that a setting leaves. The author reads the review, posts it, and continues the run into its fix pass ([M2](#m2-findings-that-a-setting-leaves-and-that-the-change-made)).
5. On the same pull request, the author records an origin for 3 findings. The first origin is `existing`, for a finding that the review asks for. The second is `introduced`, for a finding that a setting leaves. The third is `introduced`, for the finding that the decider left as outside the change. The author pushes a commit that moves the code of one of them and corrects none. The commit also adds a new defect next to the finding with the origin `existing`. deep-review reviews the pull request again ([M4](#m4-matches-of-the-carry)). Then the author corrects each finding that the review asks for, and deep-review reviews the pull request a third time. That review approves, and its approval block gives the findings that a setting leaves (R15).
6. deep-review reviews the pull request of this change with the engine of the branch of this change.
7. One of the runs of parts 4 and 5 uses Codex.

Each part runs before the merge. The counts of the judged week for M2 come from the replay that the origin of a finding planned ([part 3 of its R16](2026-12-06-origin-of-a-finding.requirements.md#r16-the-acceptance-runs)). The merge does not wait for them ([PD21](#pd21-the-merge-does-not-wait-for-the-counts-of-the-judged-week)).

### R29: An older run and an older engine

A run that an engine before this change configured records no response. The engine of this change reads such a run as a run with `act` for each severity (R4). It continues such a run with the versions of the events of that run, and with no carry. No step adds a response to a run after the engine configured it.

An engine before this change skips a run that records the 3 settings, as it skips each new version of an event. It also refuses to start a run when the repository's file at the base contains one of the 3 settings. An engine refuses a run when the repository's file contains a name that it does not know ([R5 of the configuration](2026-10-16-configuration.requirements.md#r5-a-file-that-the-engine-cannot-read-refuses-the-run)). Thus an older engine never reviews a repository with a response in the same way as a repository with none. The review that approves has the same rule for its policy ([its R16](2026-12-04-review-that-approves.requirements.md#r16-an-older-run-and-an-older-engine)).

## Metrics

### M1: Results that change with the response `act`

Part 2 of the acceptance runs uses `act` for each severity. It counts the results of R4 that differ between the rules from before this change and the demand. For the place of a finding, it compares if the finding acts, because the lines of the place come from the pull request. The target is 0. A difference is a defect of this change, and the work corrects it before the merge.

### M2: Findings that a setting leaves and that the change made

This is the count of the error that costs the most. A finding that a setting leaves, and that the author judges as a defect of the change, is such an error. Part 4 of the acceptance runs gives the count for its pull request, and part 6 for the pull request of this change. The target is 0.

The replay of the judged week gives the same count for each severity, with 156 judged findings ([M1 of the origin of a finding](2026-12-06-origin-of-a-finding.requirements.md#m1-findings-with-the-origin-existing-that-a-person-judges-as-made-by-the-change)). The README gives these counts for each severity, so a repository can decide with them (R27).

### M3: The effect of each setting on recorded runs

Part 3 of the acceptance runs gives a table for the recorded runs with an origin. For each severity and each response, the table gives these counts:

- the findings that the setting leaves, by the kind of their decision
- the questions that the review no longer asks
- the findings that R8 keeps
- the findings with the note of an added line among those that a setting leaves
- the approval decisions that change with the policy `clean`, for the runs of a pull request.

The table has no target. It shows a repository what a response changes, and the README gives its totals.

### M4: Matches of the carry

Part 5 of the acceptance runs gives 3 counts. The first is the earlier judgments whose defect is still in the change, and that the decider matched. The target is each of them. The second is the matches that the author judges as wrong, and the target is 0. A match of the new defect of part 5 to the judgment `existing` is such a match.

The third is the refused answers of the decider because of R25. For each of them, the record of the verification says what the next answer changed: the decision or the match.

### M5: The cost of the carry

Part 5 gives the time and the cost of the decider in the run with earlier judgments. It gives the same numbers for the run before it. The record of the verification gives both. This change sets no limit.

### M6: Origins of a person that change an approval

Each approval decision records the findings that a setting leaves by an origin of a person (R15). The count of approvals with one or more such findings measures the risk of R19 over time. This change does not report the count. A later measurement can read it from the ledgers.

## Product Decisions

### PD1: The response is a setting, and its default is the behavior before this change

On 2026-12-06 the author decided that the response to an `existing` finding is a setting, and not a fixed behavior of the engine. The author also decided that the default is the behavior before this change.

Users differ, as the section [A defect that the change did not make gets the same demand as a defect of the change](#a-defect-that-the-change-did-not-make-gets-the-same-demand-as-a-defect-of-the-change) shows. The error of the origin is also not yet known for the judged week ([M2](#m2-findings-that-a-setting-leaves-and-that-the-change-made)). A fixed behavior applies a wrong `existing` to each user. With the default `act`, only a repository that selects a different response accepts that risk.

The setting needs no judgment of the code at the time that it applies. Code compares 2 recorded values, the origin and the severity, with the response ([PD1 of the configuration](2026-10-16-configuration.requirements.md#pd1-settings-hold-only-what-needs-no-judgment)). The report on the preferences gives 5 questions for a new setting ([its section "Five questions"](../reports/2026-10-16-preferences-and-policies.md#five-questions)). The answers are these:

1. Users do not make the same choice.
2. The engine applies the setting with no judgment of the code.
3. The setting makes no run wait and removes no evidence. But it takes a question from what goes to the person. The review does not ask the question of a finding that a setting leaves (PD5). The report refuses such a preference, or it changes the form of the preference. This proposal keeps the preference, for 2 reasons. A person of the repository wrote the response in the repository's file, and the question stays in the block of its finding. The section "Against the vision note" names the departure from principles 4 and 5.
4. The setting belongs to the repository first.
5. The setting changes what a run asks, edits and approves. Thus each run records it.

### PD2: One setting for each severity

On 2026-12-06 the author decided the form: one setting for each severity, whose value is the response. The author rejected 2 forms.

The first form is one setting, `findings.existing`, with the values `act` and `leave` and a fixed bar at critical. Table 2 shows that 5 of 47 such findings were critical and 38 were major. A fixed bar does not let a team choose a different response for the 38.

The second form is a setting that gives one bar, such as `findings.existing.min_severity`. The name of a bar does not say what the review does above it and below it. With 3 responses, one bar is also not sufficient. The form of this proposal reads as it says: `major = "follow-up"`.

### PD3: The response `follow-up` is a list, and the engine files no issue

On 2026-12-06 the author decided that this proposal includes `follow-up`, as a list in the report and in the review on a pull request. This proposal recommended a different option: only `act` and `leave` now, and `follow-up` later. The author also rejected an issue that the engine files (NG1).

The cost of the decision is a third value in each test and each text. The benefit is that a team can keep a record of a major defect and not ask the change for it. Without `follow-up`, the only records are a comment on the change and a line among the findings left as is.

### PD4: A critical defect has no response `leave`

On 2026-12-06 the author decided that `findings.existing.critical` has the values `act` and `follow-up`. A review that does not ask for a critical defect must put it in the list for a later change. A reader of the review then sees it under a heading of its own. The author rejected an option with no setting for critical, in which a review always asks for a critical `existing` finding. With that option, the line `critical = "act"` of the example is an error of the configuration. The risk of the decision is RK12.

### PD5: A question on a finding that a setting leaves is not asked

On 2026-12-06 the author decided that a setting leaves an `ask` as it leaves a `fix`. The question stays in the block of the finding. A second option keeps the question at the top of the report and in the approval decision. Then a question about old behavior prevents each approval of a repository that selected `leave`, and the setting has little effect. A third option keeps the question at the top of the report, with a mark that the review does not need its answer. This proposal does not use it, because such a question increases what a person reads first.

The decision is a departure from principles 4 and 5 of the vision note, and the section [Against the vision note](#against-the-vision-note) names it.

### PD6: Code applies a setting, and no worker reads it

The decider decides each finding with no knowledge of the settings, and code applies them to its recorded decisions. The review that approves made the same decision for its policy ([its NG4](2026-12-04-review-that-approves.requirements.md#ng4-a-change-in-how-a-run-grades-the-risk-or-decides-a-finding)). This decision has 3 benefits:

- The record keeps what the decider decided. When a person corrects an origin, the recorded decision applies again with no new worker.
- The prompts do not change, so the decisions do not change, and no replay must measure that.
- A setting cannot change a judgment of a model, because no model reads it.

### PD7: The demand has 4 kinds and a reason

A value with 2 states, such as "asks" and "does not ask", cannot give the 4 rules of Table 1. The rules differ in 3 points: the answers of a person, a finding that a different fix removes, and a finding with no decision. With 4 kinds and a reason, each part of the engine gets its rule from the one value. The fix pass also reads the default option of a question, as before this change. A later response or a later kind of finding adds a reason, and no part changes its rule.

### PD8: A finding that a different finding depends on is not left

The other option applies each setting to each finding alone. Then a setting can leave finding A and the review still asks for finding B, which only the fix of A removes. No fixer gets B, and an approval waits for a fix that no part of the review asks for. The rule of R8 prevents this state, and the block of A gives the reason.

The same option can leave B when the review asks for A. The list for a later change then names a defect that the fix of A removes. The rule of R8 prevents this state too.

### PD9: An answer of a person applies before a setting

On 2026-12-06 the author decided that an answer of a person applies before a setting. A setting is a statement about each `existing` finding of a severity. An answer is a statement of a person about one finding, made after the review. The more specific statement applies. The author rejected the option that ignores the answer of a person. With that option, a person cannot ask for one fix in a repository with `leave`.

### PD10: The note of an added line does not stop a setting

Code adds a note to an `existing` finding whose line the change added ([R7 of the origin of a finding](2026-12-06-origin-of-a-finding.requirements.md#r7-code-adds-a-note-when-the-change-added-the-line-of-an-existing-finding)). The design of that change asks how frequently the change moved or edited the code of such a finding ([its OQ2](2026-12-06-origin-of-a-finding.design.md#oq2-how-frequently-is-an-existing-finding-on-an-added-line-moved-code-or-an-edited-line)). This proposal does not wait for the answer. On 2026-12-06 the author decided that a setting leaves such a finding, and that each place of R14 shows the note.

The acceptance runs of that change gave 4 notes among 23 findings with the origin `existing`. Each of the 4 origins was correct. Thus a rule that keeps such a finding keeps about 1 of 6 correct findings, and the runs show no wrong origin that it stops. The note also does not show for one frequent kind of wrong `existing`: old code that only a new caller of the change reaches. The author rejected the option that keeps such a finding until a person records its origin. M3 counts the notes.

### PD11: The engine refuses no combination of responses

A repository can state `major = "leave"` and `minor = "act"`. The review then asks more for a minor defect than for a major one. On 2026-12-06 the author decided that the engine accepts each combination. Each setting reads as it says, and `deep-review config show` gives the 3 values. A repository that fixes can want the small defects corrected with the change and a major one in a change of its own. The author rejected the option that refuses such a combination as an error of the configuration.

### PD12: The reason `outside-change-not-regression` stays

This reason and the settings answer different questions. The reason is a rule of scope: deep-review does not edit code outside the change to correct a defect that the change did not make. It applies to each repository and to each severity. A setting is a rule of responsibility: must this change correct an old defect in a function that it edits? The decider continues to judge the place of the fix, because that needs a read of the code.

### PD13: The review on a pull request shows the origin only where a setting uses it

The origin of a finding left this question to this proposal ([its PD15](2026-12-06-origin-of-a-finding.requirements.md#pd15-the-later-proposal-decides-if-the-review-on-a-pull-request-shows-the-origin)). On 2026-12-06 the author decided R18. Where a setting leaves a finding, the origin is the reason, and a reason without its evidence is against principle 1. For each other finding, the origin changes nothing that the review asks. A line of origin on each comment increases what a reader reads, and it changes the review of each repository with the default settings. The author rejected the option that adds such a line to each finding.

### PD14: One command of a person can change an approval, and the review says so

The review that approves accepted that a grade or an answer of a person changes a comment into an approval ([its RK18](2026-12-04-review-that-approves.requirements.md#rk18-a-grade-of-a-person-causes-an-approval), [its RK19](2026-12-04-review-that-approves.requirements.md#rk19-an-answer-of-a-person-changes-a-comment-into-an-approval)). On 2026-12-06 the author decided the same for an origin of a person. The person who corrects an origin knows the code better than one worker, and a correction that changes nothing has no use.

The limits are in R19: one judgment for one command, only with the response that the run recorded, and never the severity. The approval decision records each such finding, and the approval block gives the count ([RK7](#rk7-one-command-of-a-person-causes-an-approval)). The author rejected the option that does not count an origin of a person in an approval decision.

### PD15: The origin of a person applies before the decision that it contradicts

The origin of a finding left open if an origin of a person changes a decision ([its RK12](2026-12-06-origin-of-a-finding.requirements.md#rk12-the-origin-of-a-person-can-contradict-the-decision)). On 2026-12-06 the author decided that the origin of a person comes first: the decision that it contradicts no longer applies (R20). The author rejected the option that keeps the decision. With that option, a review can approve a change after a person recorded that the change made a defect.

The origin of a person states a fact about the defect. It does not state what to do with the defect. The decider can leave a defect of the change for a different reason, and it can ask a question about it. Thus code does not make a decision `fix` from the origin, and the demand is `undecided`: no decision of the record applies.

A new decision in the same run is not possible, because a run records its decisions one time (NG7). The cost is that the finding gets its decision only in a new review. This is a departure from principle 7 of the vision note. A later proposal can let a person replace the decision itself ([NG10](#ng10-a-decision-that-a-person-replaces)).

### PD16: The decider names the match, and code applies the value

On 2026-12-06 the author decided how the origin of a person reaches a later run (R22, R23). The author rejected 2 options.

In the first option, the decider gets the earlier judgments and uses them for its own origin. The record then shows only an origin of the decider, and code cannot know if the decider followed the person. In the second option, code matches 2 findings by their file and their title. A model writes the title again in each run, and a push moves lines. A match that fails is a correction that no report shows.

The decision divides the work: a judgment for the question "is this the same defect?", and code for the value. The decider cannot change the value of the person. Its costs are RK8 and RK9.

### PD17: The carry applies in each direction

A carried origin applies when it asks more than the origin of the decider, and when it asks less. A person who recorded `existing` for a defect does not have to record it again after each push. The risk is a wrong match that applies `existing` to a different defect (RK8). The rule for a match that is not sure decreases this risk (R23).

### PD18: The carry is for runs of one pull request, in one clone

A pull request has an identity that 2 runs can compare: host, owner, repository and number. A run of a branch or of a worktree has none. The engine reads the earlier run from the checkpoint, which each worktree of a clone uses. It reads nothing from GitHub for the carry. A record of an origin on the pull request needs a check of who wrote it, and this proposal does not build that.

### PD19: The names

The value is the demand, because it says what the review demands of the change. The words "ask" and "request" already have other uses: the decision `ask`, and a pull request. The kinds are `edit`, `answer`, `nothing` and `undecided`. The kind `edit` differs from the decision `fix`. An answer of a person or a different fix can also make a review ask for an edit.

The settings are `findings.existing.<severity>`, with the value of the origin in the name. The responses are `act`, `follow-up` and `leave`. `leave` is the word of the decision that has the same effect on one finding.

### PD20: The vision note does not change, and the proposal names its departures

This proposal departs in part from principles 1, 4, 5, 7, 9 and 10. The section [Against the vision note](#against-the-vision-note) names each departure and its reason. No departure needs a change of the note.

### PD21: The merge does not wait for the counts of the judged week

On 2026-12-06 the author decided that the merge of this change does not wait for the replay of the judged week. The default of each setting is `act`, so a repository that states nothing gets the same review. The replay needs an environment that only the author has, and about 110 to 160 USD. The author made the same decision for the origin of a finding ([its PD16](2026-12-06-origin-of-a-finding.requirements.md#pd16-the-merge-does-not-wait-for-the-counts-of-the-judged-week)). The cost is that the README gives the counts of M2 for the judged week only after a later commit. The author rejected the option that keeps the pull request open until the counts are in the record.

### PD22: The list for a later change includes a finding that the decider left as outside the change

On 2026-12-06 the author decided that the list has the 2 kinds of finding of R12. In 29 recorded runs, 37 findings were in the code before the change, and the decider left 22 of them with the reason `outside-change-not-regression`. The origin of a finding gives these counts ([its section "One decision uses the answer, and it has a second condition"](2026-12-06-origin-of-a-finding.requirements.md#one-decision-uses-the-answer-and-it-has-a-second-condition)). A list with only the findings that a setting leaves does not contain these defects, and the author rejected that option. The cost is one more rule. The response `follow-up` also moves a finding that the decider left, from the findings left as is to the list.

### PD23: A command of a person does not move a finding in the review on a pull request

A person records an origin or an answer after the writer wrote its texts. The review that the writer writes shows each such fact as data beside the text. Thus no later fact makes a text of the writer false ([R6 of the review in the writer's words](2026-11-12-review-in-the-writers-words.requirements.md#r6-the-writer-writes-only-what-is-settled-when-it-runs)). This proposal keeps that rule for the origin of a person. The place of a finding, the texts of the writer and the counts beside them follow the demand as decided (R2). The approval decision, the fix plan, the report and the status follow the origin of the person at once.

The other option moves the finding to its new place in the same review. The summary and the counts of the writer then describe a finding that the review no longer shows there. The moved finding also has no text of the writer for its new place. A later run of the same pull request shows the finding in its new place. The carry applies the origin before the writer of that run starts (R23).

## Against the vision note

This section compares this proposal with the vision note of 2026-11-05. The proposal supports the third property of the premise: a person reads and decides only what a person must. A departure of this proposal is a point at which it does not follow a principle. This proposal departs in part from principles 1, 4, 5, 7, 9 and 10.

### Principle 1, evidence, not trust

This proposal follows the principle in part. Each place that shows a finding that a setting leaves gives the origin and its basis (R14). The demand has a reason, and the report shows it. But a setting acts on an origin that no verifier examined. The report says who recorded the origin, and M2 measures the error. A carried origin shows its source and the reason of the match (R24).

### Principle 2, record before action

Each run records the 3 settings before its first worker (R10). The decision of the decider stays on the record when a setting leaves its finding (R7). The approval decision records the findings that a setting leaves, and the fix plan records that no fixer gets them (R15, R21). The list of earlier judgments is on the ledger before the decider starts (R22).

### Principle 3, rules can be wrong, and a departure is reported

A finding that a setting leaves gets no fix, so the review makes no departure for it. The block of the finding keeps the departure that the decider planned. A fixer can apply a fix before a person records `existing` for its finding. The departure of that fix stays at the top of the report (R21). No departure that a run makes is hidden.

### Principle 4, deep-review decides; the person answers and writes rules

This proposal departs from the principle in part. The note says that a proposal is against the vision when it "decides a question of direction inside deep-review and does not record an ask or a departure". A setting leaves a question of the decider, and the review does not ask it (R7, PD5). The ask stays on the record and in the block of the finding. The reason is that the repository answered a more general question first: this change is not responsible for that defect. The principle "does not permit deep-review to hold a finding for the person when the repository already answers the question".

### Principle 5, the core, the questions, and the departures come first

This proposal departs from the principle in part. The note says that a proposal is against the vision when it "hides the core of the change, a question, or a departure". The note says the same of a proposal that puts a question after the evidence in the review on a pull request. This proposal does both for one kind of question. The question of a finding that a setting leaves is not at the top of the report. The review on a pull request shows it below the findings that the review asks for.

The list for a later change is evidence, and it comes after the top (R12). The proposal decreases what a reader reads first: a review no longer asks about defects that the repository does not want from a change.

### Principle 6, easy to understand, with little context

The words for a finding that a setting leaves say the setting in plain words. They say that the repository does not ask a change to correct a defect that was there before. They give the name of the setting for a reader who wants to change it. An entry of the list gives the place and the title of the defect, so a reader can open a later change from it.

### Principle 7, nothing waits for a person

This proposal departs from the principle in part. No step of a run waits: a setting applies with no person present, and the carry reads the checkpoint and asks no person. But the principle "does not permit a full review again as the cost of an answer". An origin of a person that contradicts a decision gets its new decision only in a new review (R20). An origin of a person after the fix plan gets its fix only in a new run (R21).

The reason is that an origin of a person starts no worker (NG7, NG8). The origin of a finding made that decision for its command, and this proposal keeps it. A later proposal can let a person replace the decision of a finding (NG10). Such a finding then needs no new review.

In a run with no pull request, a new review does not get the origin of the person. The carry needs a pull request (NG5). The report says so, and it names no new review as the action there (RK17).

### Principle 8, say what was not examined, and when a person must look

The review examined a finding that a setting leaves, and it shows that finding. The approval block says how many such findings an approval did not count (R15). The report lists each earlier judgment that the later run matched to no finding (R24).

### Principle 9, the rules grow from the answers

This proposal departs from the principle in part, as the origin of a finding did. The origin of a person makes no rule (NG6). This proposal decreases the departure. The origin of a person no longer applies one time only, because a later run of the same pull request applies it. A setting is itself a rule of the repository, written by a person in the repository's file.

### Principle 10, answers are labels

Each origin of a person and each match is on the ledger. The counts of the judged week for M2 come from data outside the ledgers, as the origin of a finding said. The record of the verification gives the counts and says where the data is not.

### Principle 11, recovery without a person

This change adds 2 causes of a refused answer of the decider. The first is a decision that contradicts a carried origin (R25). The second is 2 matches of one judgment `existing` (R23). The engine runs the decider again with the reason.

An earlier run of the checkpoint can contain an event that the engine does not know. The later run then continues with no earlier judgment from that run, and its log names the run. A ledger with a different fault stops the review at its start, as before this change.

### Principle 12, a real run is the gate

The acceptance runs include real runs on a real pull request with each response and a real fix pass. They also include a real second run for the carry, and a real review that approves with a finding that a setting leaves (R28).

## Risks

### RK1: A setting leaves a defect that the change made

The decider can record `existing` for a defect of the change. With the response `follow-up` or `leave`, the review then does not ask for that defect, and it can approve the change. The origin of a finding named this risk ([its RK1](2026-12-06-origin-of-a-finding.requirements.md#rk1-the-decider-records-existing-for-a-defect-that-the-change-made)). These things decrease it:

- The default is `act`, so only a repository that selects a response accepts the risk.
- `existing` needs a place in the base, and when 2 values fit, the decider records the one that asks more.
- The finding stays in the review, with the origin and its basis (R14).
- A person can correct the origin, and the correction reaches each later run of the pull request (R22).
- The approval block gives the count of the findings that an approval did not count (R15).

M2 measures the errors that stay. The README gives the counts, so a repository decides with them.

### RK2: A wrong severity changes what a setting does

A setting reads the severity. In the judged week, a model judged that the severity of 105 of 156 findings was too high. A severity that is too high keeps a finding in a response that asks more, so the setting has less effect than a team expects. A severity that is too low moves a critical defect to the response of major. This proposal does not change the rubric for the severity (NG4).

### RK3: Two runs of one change give different results

In the replays of the origin of a finding, 13 of 93 decisions differed between 2 replays with the same engine. The same worker records the origin. Thus a finding can have `existing` in one run and `worsened` in the next, and a setting then leaves it in one run only. A person who records the origin stops this for a pull request (R22).

### RK4: The text of the change changes the origin, and the origin changes an approval

A comment or a commit message can say that a defect was there before. The decider reads the change, so that text can move its origin to `existing` ([RK4 of the origin of a finding](2026-12-06-origin-of-a-finding.requirements.md#rk4-the-text-of-the-change-changes-the-origin)). With this change, such a text can remove a finding from an approval decision. The review that approves accepted the same kind of risk ([its RK5](2026-12-04-review-that-approves.requirements.md#rk5-the-text-of-the-change-changes-the-approval-decision)).

### RK5: A worker reads the repository's file

No task contains the settings (R11). But a worker can read the files of the repository, and the repository's file states the responses. A decider that reads it can record `existing` more frequently, to decrease what the review asks. The task of the decider does not name the file, and the rule for the base decreases the risk. M2 cannot separate this cause from others.

### RK6: A layer above the repository's file sets a response

An operator can set a response in the clone's file, in a file that `--config` names, or with `--set`. Each of these replaces the value of the repository. Thus an operator can change a comment into an approval for a repository that selected `act`. The review that approves accepted this for its policy ([its RK11](2026-12-04-review-that-approves.requirements.md#rk11-a-higher-layer-than-the-repositorys-file-sets-the-policy)). The report and the approval block give the layer of each setting (R14, R15). The report also says when a higher layer replaced a value of the repository.

### RK7: One command of a person causes an approval

`answer --origin existing` needs no evidence. In a repository with a response other than `act`, it can remove the last finding that prevents an approval (R19). The engine cannot check that a person ran the command, because an agent that runs a skill can run it too. The record of the approval decision names each such finding, the approval block gives the count, and M6 counts the approvals.

### RK8: A wrong match applies the origin of a person to a different defect

The decider can match 2 findings that name different defects. If the origin of the person is `existing`, a setting can then leave a defect of the change. An entry `existing` has one match at most (R23), so one wrong match gives a wrong origin to one finding. The rule of R8 can then leave more findings with it, but each of those has the origin `existing` by its own record.

The report and the review on a pull request show the match, its reason and the earlier finding (R14, R24). A person can record a new origin in the later run. The earlier judgment stays in the list of each later run, so a wrong match removes no judgment of a person (R22). M4 counts the wrong matches of the acceptance runs.

### RK9: The decider finds no match for a defect that is still in the change

The correction of a person is then not applied, and a setting can leave a defect that a person judged as `introduced`. The report lists each earlier judgment with no match (R24), so a person can see this case. The list also contains the judgments whose defect a later commit corrected, and code cannot separate the 2 cases.

The decider can also give no match in its second answer, after code refused its first answer by R25. The reason of the refusal is on the ledger, and it names the entry. M4 counts these cases in the acceptance runs.

### RK10: The carry does not work where the clone is not kept

A workflow that removes its clone keeps no checkpoint (R26). A review in such a workflow gets no earlier judgment. Before this change, such a workflow also records no answer of a person. That problem is not part of this proposal.

### RK11: A critical defect outside the edited functions gets a different result

The decider leaves an old defect outside each function that the change edits, for each severity. It decides `fix` or `ask` for an old defect in an edited function. Thus, with `act`, a review asks for a critical old defect only when the change edits its function. This difference comes from the rule of scope (PD12), and this proposal does not change it. With `follow-up` for critical, the 2 defects are in the same list (R12).

### RK12: With `follow-up` for critical, a review can approve a change next to a critical defect

The defect was in the code before the change, and the change did not make it worse. But a reader of an approval can miss it. The list for a later change shows it under a heading of its own, and the approval block gives the count by severity (R15). A repository that does not accept this keeps the default.

### RK13: The same old defect is in the list of each pull request that edits its function

The engine does not compare the lists of 2 pull requests. A defect that no person corrects shows again in each review of a change that edits its function. This is the cost of a list with no issue (NG1). A later proposal can add the issue.

### RK14: The base of a run can be a commit of the same work

With `deep-review review --last-commit`, a defect from an earlier commit of the same branch is `existing` ([RK5 of the origin of a finding](2026-12-06-origin-of-a-finding.requirements.md#rk5-the-base-of-a-run-is-not-always-the-base-of-the-full-work)). A setting then leaves a defect that the same work made. A run of a pull request does not have this problem, because its base is the merge base. The README says that the settings compare with the base of the run, and the report names the base.

### RK15: Version 8 of the JSON form stops a program that reads only version 7

`deep-review report --json` prints version 8 for each run. A program that accepts only version 7 then fails. The README names the new version, as it did for version 7.

### RK16: The task of the decider is longer in a run with earlier judgments

The task gets one entry for each earlier judgment, and each decision gets one more part. The decider can then fail more frequently, or cost more. M5 measures this. A run with no earlier judgment has the same task as before this change (R22).

### RK17: A run with no pull request gets no origin of a person from an earlier run

The carry needs a pull request (NG5). In a review of a branch with no pull request, an origin of a person applies only in its run. After a contradicted decision or an origin after the fix plan, a new review of that branch decides with no knowledge of the origin. The report says so (R20, R21). A person who knows the origin before the fix pass can record it between a read-only review and `--fix`. The fix plan of that run then uses the origin.

### RK18: An older engine refuses a repository that sets a response

An engine before this change refuses to review a change whose base contains one of the 3 settings in the repository's file (R29). The engine refuses an operator who did not update it, and it names the setting. `--no-repository-config` runs without the file. This is the cost of the rule that an older engine never reviews a repository with a response as a repository with none.

## Open Questions

No open question stays in these requirements. On 2026-12-06 the author answered each open question that these requirements had. Each answer is now a product decision:

- the response `follow-up`: [PD3](#pd3-the-response-follow-up-is-a-list-and-the-engine-files-no-issue)
- the method of the carry: [PD16](#pd16-the-decider-names-the-match-and-code-applies-the-value)
- the response for a critical defect: [PD4](#pd4-a-critical-defect-has-no-response-leave)
- an answer of a person and a setting: [PD9](#pd9-an-answer-of-a-person-applies-before-a-setting)
- the note of an added line: [PD10](#pd10-the-note-of-an-added-line-does-not-stop-a-setting)
- a combination of responses: [PD11](#pd11-the-engine-refuses-no-combination-of-responses)
- the origin in the review on a pull request: [PD13](#pd13-the-review-on-a-pull-request-shows-the-origin-only-where-a-setting-uses-it)
- what one command of a person can change: [PD14](#pd14-one-command-of-a-person-can-change-an-approval-and-the-review-says-so)
- an origin of a person that contradicts a decision: [PD15](#pd15-the-origin-of-a-person-applies-before-the-decision-that-it-contradicts)
- the counts of the judged week: [PD21](#pd21-the-merge-does-not-wait-for-the-counts-of-the-judged-week)
- the content of the list for a later change: [PD22](#pd22-the-list-for-a-later-change-includes-a-finding-that-the-decider-left-as-outside-the-change).

The design has open questions that only the work and the acceptance runs can answer ([its section "Open Questions"](2026-12-06-what-a-review-asks.design.md#open-questions)).

## Terms

This document and the design use the terms below. They also use the terms of the vision note, such as run, finding, decision, verifier, fixer and ledger ([its section "Terms"](../2026-11-05-vision.md#terms)). They use the terms of the origin of a finding too ([its section "Terms"](2026-12-06-origin-of-a-finding.requirements.md#terms)). The 2 documents use rules of language from Simplified Technical English (ASD-STE100). The rules ask for common words with one meaning, short sentences, simple verb forms and the active voice.

- **Demand**: what the review asks of the change for one finding. It has a kind and a reason.
- **Kind of the demand**: `edit`, `answer`, `nothing` or `undecided`, as R1 defines them.
- **Demand as decided**: the demand that code computes when it reads nothing that a person recorded in the run. It does not change after the decisions of the run. The places of the review on a pull request, the texts of the writer and the counts beside them use this demand.
- **Response**: the value of one of the 3 settings: `act`, `follow-up` or `leave`.
- **The 3 settings**: `findings.existing.critical`, `findings.existing.major` and `findings.existing.minor`.
- **`existing` finding**: a finding whose origin that applies is `existing`. Its defect was in the code before the change, and the change did not change it.
- **Finding that a setting leaves**: a finding for which each condition of R6 is true. Its demand is `nothing`, and the reason is the setting. The response of that setting is `follow-up` or `leave`, so the verb "leaves" is not only the response `leave`.
- **Finding left as is**: a finding that the review does not ask the change to correct. A finding that a setting leaves is such a finding.
- **Section of the findings left as is**: the place in the report and in the review on a pull request that shows these findings together. A finding in the list for a later change is not in this section. The words "with the findings left as is" name this section.
- **List for a later change**: the list of the findings of R12. It is in the report, in the JSON form and in the review on a pull request.
- **Contradicted decision**: a decision with the reason `outside-change-not-regression` for a finding whose origin of a person is `introduced` or `worsened`.
- **Origin that applies**: the last origin that a person recorded in the run, if the finding has one. If it has none, it is the carried origin if the finding has one, and the origin of the decider in each other case. A carried origin is an origin of a person.
- **Origin as decided**: the carried origin if the finding has one, and the origin of the decider in each other case. The demand as decided uses it.
- **Earlier judgment**: the last origin that a person recorded for one finding of an earlier run of the same pull request.
- **Match**: the statement of the decider that a finding of a run names the same defect as the finding of an earlier judgment. It has one sentence of reason.
- **Carried origin**: the origin of the person of an earlier judgment, applied to the finding that a match names.
- **Carry**: the steps that apply an earlier judgment to a finding of a later run.
- **Runs of the same pull request**: runs whose scopes name the same host, owner, repository and number.
- **Checkpoint**: the store in a clone that contains the ledgers of its runs. Each worktree of the clone uses it.
- **Layer**: one source of settings, such as the repository's file, the operator's file or the clone's file.
- **Repository's file**: the file `.deep-review/config.toml`, which the engine reads from the base of the change.
- **Operator**: the person who runs deep-review.
- **Fix pass**: the part of a run in which fixers edit the code.
- **Fix plan**: the record of the fix pass that says which findings go to a fixer.
- **Approval decision**: what code decides when `publish` runs, which is an approval or a comment, with each condition and each reason.
- **Approval block**: the lines of a review that approves that say what the approval is.
- **Line comment**: a text that a review attaches to one line of the diff.
- **Engine**: the program of deep-review.
- **Worker**: one session of a model that does one task of the review.
- **Decider**: the worker that decides each finding.
- **Ranking worker**: the worker that merges the findings and ranks them by severity.
- **Writer**: the worker that writes the sentences of the review.
- **Judged week**: the week of posted reviews whose findings a model judged later, as the origin of a finding describes it. No person checked the judgments.
- **Acceptance run**: a real run on a real repository that a change to deep-review must pass before it merges. Principle 12 of the vision note requires these runs.
- **JSON form**: the form of the report that `deep-review report --json` prints for a program.
- **Departure of this proposal**: a point at which this proposal does not follow a principle of the vision note.
