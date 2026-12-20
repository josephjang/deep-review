# Technical Design: The minor findings in the posted review

[Product requirements](2026-12-20-minor-findings-in-the-posted-review.requirements.md)

## Summary

The requirements add 2 settings, `publish.minor.fix` and `publish.minor.ask`. They say how the posted review gives a minor fix and a minor question. The 3 forms are a place of its own, an entry in the list of the minor findings, and a count. The requirements also add the general setting `publish.minor.all`, which gives one value to each of the 2 settings. This design says how the engine changes.

The change adds the 3 settings and one rule of the resolver for a general setting. It also adds one function that gives the value that applies to a finding. The function of the places gets 2 more places. Two kinds of event get one more version each, `review.configured` and `publish.prepared`, because the record gets new settings and new places.

The form of the review changes in 5 parts:

- the list of the minor findings
- the lines below the status table
- the names of the findings
- the order of the pieces that leave a long body
- the words in both languages.

The change also adds one script. `dist/` contains the bundle of the engine, so the change builds `dist/` again.

It adds no kind of event, no worker and no call to GitHub. It changes no prompt of a role and no text of a skill.

This document uses the terms of the requirements. It names a requirement as R1 to R16 and a product decision as PD1 to PD17. It names its own technical decisions as TD1 to TD11.

## Non-Goals

### NG1: No worker, no role, no phase, no prompt of a role

The change is in code that reads the record. The task of the writer does not change (PD9).

### NG2: No new kind of event

The change adds one version to each of 2 kinds of event. `publish.posted` keeps its version, because a posted review records the same things as before this change.

### NG3: No change to the place of a finding with `individual`

With `individual` for each setting, the function of the places returns the places of before this change. No reason of a place gets a different meaning.

### NG4: The script makes no body of a review

The script of R13 prints places and counts. A body uses facts that the record does not hold, such as the paths on the machine that posted the review. Thus the script does not make one.

### NG5: No change to how the report, the brief and `status` show a finding

These surfaces do not read the place of a finding. They show each finding as before this change (NG4 of the requirements). The report and `status` print the list `notFollowed` of the record. Thus they can give an entry for one of the 2 settings with no new code.

### NG6: No code for a second surface

The values are a list of their own in code, and only the function of the places of a pull request reads them (TD9). This design adds no interface for a later surface.

## Context

### The place of a finding

`placeFindings` in `src/review/pull-request-view.ts` gives the place of each ranked finding. It reads the state of the review and the files of the pull request from GitHub. A finding goes on its line when 2 things are true. The review asks for its fix or for an answer. Its line is on the new side of the diff. Each other finding goes in the body.

`src/review/vocabulary.ts` contains 2 lists. `findingPlaces` is `line` and `body`. `placeReasons` has 5 reasons: `on-the-diff`, `left`, `outside-the-diff`, `no-patch` and `no-place`. The severity of a finding has no effect on its place.

### What a finding needs from a person

`needOf` in the same file gives what a finding needs from a person. It reads a view of the finding, and it makes 4 tests in this order:

1. An origin of a person contradicts the decision.
2. A question has no answer.
3. A fix against a written rule has no review of a person.
4. A choice of a verifier is not settled.

The value is `nothing` when no test is true. The view of a finding contains its place, and `formViewOf` makes the views after `publish` computed the places. Thus the function of the places cannot call `needOf`.

### The record of the settings

A run of a pull request records its settings in `review.configured@23`, before its first worker. The record of the settings is at version 10. `src/config/record.ts` makes the record. Its table `addedNames` gives the names that each version of the record adds, and `settingsRecordVersion` identifies a record by its names.

The fold reads a recorded setting by its name. For example, `recordedPolicyOf` in `src/checkpoint/publish-fold.ts` returns the policy and its layer. It returns null for a run that records no policy.

`src/config/settings.ts` declares each setting. `existingSetting` declares the 3 settings `findings.existing` with one function, one for each severity.

### How the engine gives a setting its value

`parseConfig` in `src/config/files.ts` reads a file of settings as TOML. `flatten` gives each value its name, and the schema of the declaration checks the value. `parseSetFlag` and `flagLayerOf` in `src/config/resolve.ts` do the same for a flag `--set`.

`resolveSettings` gives each setting a value and a layer. For each setting, `winner` reads the layers of its owner from the highest to the lowest. The first layer that sets the setting gives the value. Before this change, no setting gets its value from a different setting.

A declaration can have optional fields that the resolver reads, such as `normalize`. Thus a setting gets a rule of its own from its declaration, and not from a name in the resolver.

`resolveSettings` also makes the list `notFollowed`. An entry names a repository-first setting whose value in the repository's file a higher layer replaced with a different value. The record of the settings holds the list, and `config show` and the report of a run print it.

### The record of the places

`publish` appends `publish.prepared` before the post, as R13 of the review on the pull request requires. Its field `places` has one entry for each ranked finding: the id of the finding, the place and the reason. Each version of the event uses the same shape of that field, with the 2 lists of version 11 of the frozen vocabulary in `src/checkpoint/events.ts`. The rule `refinePlaces` of the schema accepts the place `line` exactly with the reason `on-the-diff`.

Two parts of the engine read the recorded places. When a stop left a publication open, the next `publish` finds the review by its marker. `matchedComments` then matches each comment to a finding with the place `line`. The reducer of `publish.posted` refuses a comment for a finding whose recorded place is not `line`. No part reads the recorded reason.

`preparedVersion` selects the version of the event, which is 4 for a run at `review.configured@23`. The reducer of `publish.prepared` refuses a place of a finding that is not a ranked finding of the run.

### The form of the review

`src/review/pull-request-form.ts` makes the body and the comments from the view. These parts use the place of a finding:

- `inFull` is true for a finding that acts and whose place is `body`. `outsideSection` prints each such finding under "Findings outside the diff", with `inFullBlock`.
- `minorFold` makes the list of the minor findings. It takes the findings of `minorActing`, and it prints one line for each with `shortLine`. Its title gives their count.
- `needsSection` makes "What needs a person". Each item gives the name of a finding and the place of its text, with `textPlace`. With no item, the section gives one line of facts with fixed words, such as "Questions: none". With items, it gives no count of the questions.
- `statusLines` makes the status table and the lines below it. `floorBody` makes the shortest form, and it calls `statusLines`. Its part "What needs a person" has the heading, the notice of how to answer and the count of the other findings that wait, and no item.
- `findingRef` and `findingName` make the name of a finding. The name links the line of the finding or its block in the body, or it has no link.
- `shownAs` says in which form the body holds a finding after pieces left: its block, its one line, or nothing.

`namedFindings` in `src/review/finding-names.ts` replaces the id of a finding in a text of a worker with its name, such as "finding 3". `src/review/pull-request-words.ts` contains each label and each fixed notice in an English table and a Korean table.

### The order of the pieces that leave a long body

`fitOrder` in `src/review/pull-request-fit.ts` makes the order of Table 2 of the status first as a list of steps. The step `minor-index` removes the list of the minor findings. A step `text` removes the text of one finding of `inFull`, and a step `line` removes the short line of such a minor finding. The steps `record` and `diagrams` also use the findings of `inFull`.

`waitsOnPerson` is true for a finding with an open question, an open fix against a written rule, or an unsettled choice. The order has no step `text` for such a finding. Thus its text stays until the step `floor`, which gives the shortest form.

### The dry run and the scripts

`dryRunLines` in `src/review/publish.ts` prints one line for each finding, with the words of `placeWords` for its reason. `layerWords` gives the words for a layer, such as "the repository's file".

`npm run demand-of` and `npm run approval-of` each apply values of settings to the record of a run. Their code is in `src/replay/`. Each script reads a copy of the ledger, starts no worker and prints one JSON object.

## Design

### The settings (R1, R11, TD9)

`src/review/vocabulary.ts` gets the list `minorValues`, which is `individual`, `listed` and `counted`, and the default `individual`. The 2 settings use the same list and the same default.

`src/config/settings.ts` declares `publish.minor.fix` and `publish.minor.ask` with that list. One function declares both, as `existingSetting` declares the 3 settings of `findings.existing`. The owner is `repository-first`, as for `review.approval`, and the settings have no flag of their own. The descriptions are the texts of R11. In a file of settings, the 2 names are the keys `fix` and `ask` of the table `[publish.minor]`.

`config show`, `config validate`, `config explain` and `config init` read the declarations. Thus they need no code of their own.

### The general setting (R16, TD11)

`src/config/settings.ts` also declares `publish.minor.all` with the list `minorValues`. Its owner is `repository-first`. Its default is null, as for `review.base`, and its example for `config init` is `listed`. Its default in words is "no value". Its description is the text of R11. In a file of settings, it is the key `all` of the table `[publish.minor]`.

The type of a declaration gets one optional field, `general`, which holds the name of a setting as a string. The type `SettingName` comes from the registry of the declarations, so a field of that type in a declaration makes a circular type. The test of the registry makes sure that the field names a declared setting. The declarations of `publish.minor.fix` and `publish.minor.ask` give the field the value `publish.minor.all`.

`resolveSettings` reads the field. For a setting with the field, it calls `winner` for the setting and for its general setting. The general setting gives the value in 2 cases. In the first case, a layer sets the general setting and no layer sets the setting. In the second case, the layer of the general setting is above the layer of the setting in `layerOrder`.

In each other case, the setting keeps the result of `winner`. Thus the setting gives the value when the 2 layers are equal. When the general setting gives the value, the resolved setting has the value and the layer of the general setting.

This is the rule of R16. Each call of `winner` gives the highest layer that sets one name. The higher of the 2 layers is the first layer that sets one of the 2 names.

The list `notFollowed` changes in 2 parts. For a setting with the field `general`, the repository's value is the value of its own key in the repository's file. When the file has no own key, it is the value of the general key. The resolver also makes no entry for a setting that a declaration names in the field `general`.

`flatten`, `parseSetFlag`, `flagLayerOf` and the 4 `config` commands do not change, because the general setting is a declared setting. `config show` prints a row for each of the 3 settings. In the row of a setting whose value the general setting gave, it names the general setting with the layer, as R16 says. It finds that with `generalThatGave` in `src/config/settings.ts`, on the resolved settings. That function calls `generalGave` in `src/checkpoint/settings-state.ts`, the test that `recordedMinorOf` below calls too. `flagLayerOf` refuses 2 flags for one setting. The flags `--set publish.minor.all=listed` and `--set publish.minor.ask=individual` are for 2 settings, so it accepts them.

### The record of the settings, and `review.configured@24` (R1, R12, TD5)

`src/checkpoint/events.ts` gets a frozen copy of the list. The record of the settings gets version 11. It is version 10 with 3 more names: `publish.minor.all`, `publish.minor.fix` and `publish.minor.ask`. In its schema, the value of the general setting is one of the 3 values or null. `review.configured` gets version 24, which is version 23 with the record of the settings at version 11.

The engine configures each new run of a pull request at version 24. It configures each other run at version 21, as before this change. The reducer of version 24 applies each rule of version 23. It also sets the field `worstCaseLimits` of the state, as the reducer of version 23 does in `src/checkpoint/review-fold.ts`.

In `src/review/controller.ts`, the code that builds the configuration of a run of a pull request builds version 24 in place of version 23. Three checks of `configure.version === 23` there then test version 24. The first check is in the line of the log that gives the language. The second is the type of the field `configure`. The third chooses the schema that checks the payload before the run exists.

In `src/config/record.ts`, the type `SettingsRecordVersion` gets the value 11. The table `addedNames` gets an entry for version 11 with the 3 new names. A new function, `settingsRecordV11Of`, makes the record of version 11 as `settingsRecordV10Of` makes the record of version 10. `settingsRecordVersion` gives 11 for a record that has the new names.

A new function, `recordedMinorOf`, is next to `recordedPolicyOf`. It returns the 2 recorded values with their layers, or null for a run whose record has no value. `publish`, the reducer and the form read the settings only with this function. For each value, it also says if the general setting gave it, so that the outputs of R16 can name the general setting. The test is `generalGave` in `src/checkpoint/settings-state.ts`: the recorded general setting has a value from a layer above the default, with the same layer and the same value. The reducer does not read that mark, because the 2 recorded values are the values that apply (R16).

### The function that gives the value of a finding (R2, TD1, TD3)

`src/review/pull-request-view.ts` gets the function `minorValueOf`. It reads the state of the review, one ranked finding and the 2 values. It returns the value that applies to the finding, or null when no setting applies. Table 1 gives its result.

| The finding | Result |
|---|---|
| It is not minor, or `actsOf` is false for it | null |
| Its recorded decision is `ask` | The value of `publish.minor.ask` |
| Its recorded decision is `fix`, and the value of `publish.minor.fix` is `individual` or `listed` | That value |
| Its recorded decision is `fix`, the value is `counted`, and the 3 tests below are true | `counted` |
| Its recorded decision is `fix`, the value is `counted`, and one of the 3 tests is false | `listed` |

Table 1. The result of `minorValueOf`.

The 3 tests are the conditions of `counted` in R2:

1. The verdict of the finding is `CONFIRMED`.
2. The decision names no departure from a written rule.
3. No origin of a person contradicts the decision, and no choice of a verifier is unsettled. These are the tests of `contradictedNow` and of `unsettledChoices`.

For a decided fix with no departure, test 3 is the test of `needOf` for the value `nothing`. Such a finding has no question and no fix against a written rule. Thus tests 2 and 3 of `needOf` are never true for it. `contradictedNow` is also never true for a decided fix, because `contradicted` in `src/checkpoint/demand-state.ts` applies only to a decision `leave`. The function keeps the test, so it stays equal to `needOf`.

`actsOf` is false for a finding that a setting leaves and for a finding that the fix of a different finding removes. Thus the function returns null for them, as R2 requires.

`actsOf` reads the demand as decided. After the decision, a person can record the origin `existing` for a minor fix. A setting of `findings.existing` can then leave the fix in the current demand. Such a fix still acts, so `counted` can leave it out of the review. `routeOf` reads the current demand, so the fix pass does not fix it. Part 5 of R15 counts only the fixes that the demand still asks.

### The places (R2 to R5)

`findingPlaces` gets 2 more values: `minor-list` and `not-in-the-review`. `placeReasons` does not change. `placeFindings` gets a third parameter, the 2 values. `publish` gives it the recorded values, or `individual` for each setting in a run that records none.

`placeFindings` has 2 other callers, and each gives it `individual` for each setting. The first caller is `renderedReview` in `src/replay/decider.ts`, which also calls `pullRequestForm` and `dryRunLines` with no recorded settings. The second caller is `addedLinesOf` in `pull-request-view.ts`, which `src/review/phases.ts` and `src/replay/decider.ts` call. `addedLinesOf` reads only the state of the diff, which the settings do not change.

The function first computes the place of each finding as before this change. It then calls `minorValueOf` for the finding. With the result `listed`, the place is `minor-list`. With the result `counted`, the place is `not-in-the-review`. With `individual` or null, the place stays.

The reason of a finding does not change in each case. It continues to say what the diff says of the line. The type `FindingPlacement` gets a third member for the 2 new places. Its reason is one of the 4 reasons other than `left`. It keeps the location of the finding and the state of the diff, as the 2 other members do.

### The record of the places, and `publish.prepared@5` (R10, TD2, TD5)

The frozen vocabulary gets a new version with the list of the 4 places. `publish.prepared` gets version 5. It is version 4 with the field `places` on the new list. The approval decision stays at version 3, and `publish.posted` stays at version 2.

The schema of version 5 accepts the pairs of Table 2, and it refuses each other pair.

| Place | Reasons that the schema accepts |
|---|---|
| `line` | `on-the-diff` |
| `body` | `left`, `outside-the-diff`, `no-patch`, `no-place` |
| `minor-list` | `on-the-diff`, `outside-the-diff`, `no-patch`, `no-place` |
| `not-in-the-review` | `on-the-diff`, `outside-the-diff`, `no-patch`, `no-place` |

Table 2. The pairs of a place and a reason that `publish.prepared@5` accepts.

The first 2 rows are the rule of before this change. A run that the engine configured at version 24 prepares each publication at version 5. Such a run records a policy, so each of its publications has an approval decision, as at version 23.

The fold refuses version 5 in each other run, and it refuses versions 1 to 4 in a run at version 24. `preparedVersion` and the reducer read `recordedMinorOf` for this rule. A run records the settings exactly when the engine configured it at version 24. The return type of `preparedVersion` gets the value 5.

Before this change, the code ties the rules of an approval to version 4 in 4 places. Version 5 must keep each of these rules, so each place changes:

- `frozenLimits` in `src/checkpoint/publish-fold.ts` returns the limits of `approvalLimitsV2` only for version 4. Each other version gets the limits of `approvalLimitsV1`, which have no `minor-ok-any-worst-case`. After this change, versions 4 and 5 share the limits of `approvalLimitsV2`.
- The reducer of `publish.prepared` refuses each version other than 4 in a run with `worstCaseLimits`. After this change, it accepts version 5 in a run at `review.configured@24`, and version 4 in a run at version 23.
- The reducer runs `requireLeftBySettings` only for versions 3 and 4. After this change, it also runs it for version 5.
- The schema of version 4 uses `refineApprovalPublication` in `src/checkpoint/events.ts`, which calls `refinePlaces`. `refinePlaces` refuses each of the 2 new places. The schema of version 5 uses the same rules of an approval, with the limits of `approvalLimitsV2`. It uses the rule of Table 2 in place of `refinePlaces`.

### The second check of the ledger (R10, TD4)

The reducer of `publish.prepared@5` applies each rule of the reducer of version 4. It also refuses a record in these 5 cases. It reads the values of the settings and the findings from the state of the run, and not from the event.

1. A finding with one of the 2 new places is not minor.
2. A finding has the place `minor-list`, and the value of the setting of its decision is `individual`. The setting is `publish.minor.fix` for the decision `fix`, and `publish.minor.ask` for the decision `ask`.
3. A finding has one of the 2 new places, and its decision is not `fix` and not `ask`.
4. A finding has the place `not-in-the-review`, and the value of the setting of its decision is not `counted`.
5. A fix has the place `not-in-the-review`, and its decision names a departure or its verdict is not `CONFIRMED`.

The reducer has its own lines of code for these tests. It does not call `placeFindings` or `minorValueOf`. Thus a defect of those functions cannot record a review that leaves out a critical or major finding. It also cannot record one that leaves out a fix against a written rule or a fix on a `PLAUSIBLE` verdict. Such a defect can leave out a question only in a run that recorded `counted` for the questions.

The reducer of `publish.posted` does not change. It accepts a comment only for a finding whose recorded place is `line`. Thus no posted review has a comment for a finding with one of the 2 new places. `matchedComments` also does not change, because it reads only the findings with the place `line`.

### The form: the list of the minor findings (R4, R6, TD7)

`pull-request-view.ts` gets 2 tests of a view: `inList`, for the place `minor-list`, and `notShown`, for the place `not-in-the-review`. `inFull` does not change. Its test is the place `body`, so `outsideSection` prints no finding that a setting moved.

`minorFold` takes the findings of `minorActing` that are not of `notShown`. Its title and its groups count that set. A finding of `inList` is its block of `inFullBlock`, with its anchor. Each other finding is its one line, as before this change.

In a group, the blocks of the findings of `inList` for which `waitsOnPerson` is true come first. The other blocks follow, and then the one-line items. Each of the 3 parts is in the order of rank, as R4 says. `outsideSection` also does not mix the 2 forms: it gives the blocks, and then the items whose text left.

When the set has a finding of `inList`, the fold starts with the notices of R4. It has one sentence for each setting that gave a finding the place `minor-list`. The sentence gives the recorded value and the words of the layer from `recordedMinorOf`. When the general setting gave the value, the words of the layer name it, as R16 says. The last sentence is the sentence of R4, or the sentence of R8 after a step removed a text of the list.

`shownAs` gets 2 rules. A finding of `notShown` has the form of nothing. A finding of `inList` has its block. After a step removed its text, it has its one line with its anchor. After the step `minor-index`, a finding of `inList` for which `waitsOnPerson` is true keeps its block, and each other finding of `inList` has nothing. `hrefOf` reads `shownAs`, so the name of such a finding links its block or its line, or it has no link.

`textPlace` gets one case. For a finding of `inList` that has its block, it returns a new entry of `shortPlaces`. Before the step `minor-index`, the entry is the words of R4. After that step, it is a second new entry, the words of R8 for the fold of the minor findings that need a person.

`needsSection` changes in 2 places. It makes no item for a question of `notShown`. It gives the fact of R6 with the count of the questions of `notShown`, when the count is not 0. With no item, the fact replaces the fact "Questions: none" in its line of facts. With items, the fact starts a line of facts after the notice of how to answer. The fact of the other findings that wait follows it in that line.

`floorBody` gives the same fact in its part "What needs a person". The fact comes before the count of the other findings that wait, in the same line of facts.

For each other finding, the items of `needsSection` already use `findingName` and `textPlace`. Thus an item links the block in the list and names the list.

`postsNeedsText` does not count a question of `notShown`, because `needsSection` gives it no item. Thus the notice that a model wrote the sentences reads only the texts that the body shows.

### The form: the line of `counted` and the names (R5 to R7, TD8)

`statusLines` returns the lines of R5 after the status table, in the order of R5. They come after the line of the counts of the demand as it stands. They come before the notice of a run that continued into its fix pass.

`statusLines` has one line for the fixes of `notShown` and one line for the questions of `notShown`. A line is absent when its count is 0. A line gives the count, the recorded value and the words of the layer. When the general setting gave the value, the words of the layer name it, as R16 says.

`floorBody` calls `statusLines`, so the shortest form also has the lines. The cells of the status table do not change. They count each finding from its view, with each place.

`findingRef` gives the name of a finding of `notShown` with no link. It takes the link from `hrefOf`, and `hrefOf` gives none for such a finding, because `shownAs` gives `none`. `findingName` calls `findingRef` for each place other than `line`, so its names of such a finding also have no link. No fixed words follow such a name ([PD17 of the requirements](2026-12-20-minor-findings-in-the-posted-review.requirements.md#pd17-a-name-of-a-finding-that-the-review-does-not-show-gets-no-fixed-words)).

`namedFindings` names a finding in a text of a worker, and `namedInDiagram` names one in a diagram of the writer. These names have no link, as before this change. Thus the 2 functions do not change, and `NamedId` does not change.

The 2 word tables get new entries:

- the sentences of the notices of R4 and of R8
- the words for the place of a text in the list, and in the fold of R8
- the title of the fold of R8, and its notice in place of `minorCut`
- the 2 lines of R5
- the fact of R6.

The words for the layers are the entry `layers` of before this change. One new entry gives the words that name the general setting with a layer.

"Where a person should look" needs no change. `lookReasonsOf` lists each fix on a `PLAUSIBLE` verdict, and Table 1 gives no such fix the result `counted`.

### The order of the pieces (R8, TD10)

`fitOrder` changes in 4 places. In this section, a free finding is a finding for which `waitsOnPerson` is false.

1. The steps `record` of row 3 use the free findings of `inFull` and of `inList` together, the last-ranked first.
2. The step `minor-index` is in the order only when the list holds a finding. Before this change, the order has the step when `minorActing` has a finding. After this change, the order has it when a finding of `minorActing` is not of `notShown`.
3. Before the step `minor-index`, the order gets one step `text` for each free finding of `inList`, the last-ranked first.
4. The steps `record` of row 10 also use the findings of `inList` that are not free.

The step `diagrams` of row 6 does not change. `findingDiagramShown` is false for each minor finding, so the block of a finding of `inList` has no diagram.

`stepBounds` in `pull-request-form.ts` gives a bound to each step of a finding with the place `body`. It also gives a bound to each step of a finding of `inList`. Without that bound, the fit makes the body again after each step of such a finding.

The order gets no step `text` for a finding of `inList` that is not free. After the step `minor-index`, `minorFold` returns the line of the counts. When a finding of `inList` that is not free exists, the notice of R8 follows, in place of the notice of before this change, `minorCut`. Below them, `minorFold` returns a fold with the blocks of these findings, and the title of the fold is the title of R8. When no such finding exists, `minorFold` returns `minorCut` and no fold, as before this change.

The steps `text` and `line` of rows 8 and 9 do not change, because they use `inFull`. The type `FitStep` does not change.

### The approval decision (R9)

`approvalOf` and the conditions of the policies do not read the places. Thus no code of the approval decision changes.

The approval block does not change. The line of the answers that the conditions used makes the name of a finding from the label and the number, in `approvalBlock` of `pull-request-form.ts`. That name has no link with each value, so it follows R7.

### The dry run and the log (R11)

`placeWords` gets 2 cases, by the place and not by the reason. They return the 4 lines of R11. A line names the setting of the decision of the finding, with the recorded value and the words of `layerWords` for its layer. `dryRunLines` gets the recorded settings as a parameter for these lines.

A line names the setting of the decision, also when the general setting gave the value. The reason is that the record gives that setting the value and the layer. The words in parentheses then name the general setting, as R16 says. The 3 lines of before this change that use the word "since" keep their text.

After `publish` computed the places, it writes one line to the log when one of the 2 recorded values is not `individual`. The line gives the 2 values, their layers and the count of the findings with each of the 2 new places. The line that `publish` prints before the URL does not change.

### An older run and an older engine (R12)

A run at version 23 or lower keeps its versions. `recordedMinorOf` returns null for it. `publish` computes its places with `individual` for each setting, and it prepares its publications at version 4 or lower. A resume of such a run with `--set publish.minor.fix`, `--set publish.minor.ask` or `--set publish.minor.all` ignores the flag with no line. The reason is that `unappliedLines` in `src/review/configuration.ts` compares only the names that the run recorded.

An engine before this change does not know `review.configured@24`, so it skips each run of a pull request that the new engine configures. It also does not know the 3 names. It refuses them in the repository's file, in the invocation file and in a flag `--set`. It ignores them in the operator's file and in the clone's file, with a line on stderr.

### The script (R13, TD6)

The script is `npm run place-of`. Its file is `scripts/place-of.ts`, and its code is in `src/replay/place-of.ts`. `package.json` gets its entry, as it has the entries of `demand-of` and `approval-of`.

```
npm run place-of -- --checkpoint <dir> --run <id> [--fix <individual|listed|counted>] [--ask <individual|listed|counted>]
```

`--checkpoint` and `--run` are the options of `npm run demand-of`. Without `--fix` or `--ask`, the recorded value of that setting applies, or `individual` for a run that records none. The script has no option for the general setting, because the 2 options give the 2 values that apply. The script reads the posted publication of the run, and it refuses a run with none. It reads the run as `publish` read it for that publication. Thus an answer or an origin that a person recorded later has no effect.

For a run that did not continue into its fix pass, that is the run as it stood at the `publish.prepared` of the publication. For a run that continued into its fix pass, that is the run as it stood before the continuation. `reviewedOf` in `src/review/publish.ts` reads it so, and `npm run approval-of` also reads it so.

For each recorded place, the script computes the place with the given values. It calls `minorValueOf` with those values. The rule is this:

- With the result `listed`, the finding gets `minor-list`, and with the result `counted`, it gets `not-in-the-review`.
- With the result `individual`, the finding gets `line` when its recorded reason is `on-the-diff`, and `body` in each other case.
- With the result null, the finding keeps its recorded place.

The script prints one JSON object. The object gives the run, the recorded values, the given values, the 2 places of each finding, and the 3 counts of R13. The script appends nothing, starts no worker and does not read GitHub.

### The golden fixture

The new versions change the identity of the checkpoint, so the golden test fails until a new fixture exists. `scripts/golden-checkpoint.ts` gets one more run at version 24. The repository's file of that run sets `listed` with the general setting and `counted` for the fixes. Thus the values that apply are `counted` for the fixes and `listed` for the questions. Its findings include 2 minor fixes, one with the verdict `CONFIRMED` and one with the verdict `PLAUSIBLE`. They also include a minor question and a major fix on the diff.

The publication of that run has a `publish.prepared@5` record with the places `not-in-the-review`, `minor-list` and `line`. It also has a `publish.posted@2` record with one comment.

`npm run golden -- --output test/fixtures/checkpoints/schema-1-30` writes the fixture. The fixtures up to `schema-1-29` stay, and the current engine continues to open and fold each of them. `test/checkpoint/golden.test.ts` gets a case that folds the new run of each fixture from `schema-1-30` on.

### The README and the skills (R14)

The README changes in 3 places. The section "Posting the review" gets the paragraphs of R14, with Tables 3 and 4 of the requirements. Its subsection "In a workflow" gets the 2 sentences of R14 on a workflow. The table of the settings in the section "Configuration" gets the rows of the 3 settings. The list of the scripts that read a recorded run gets the usage line of `npm run place-of`.

No text under `skill/` names the place of a finding. Thus no text there changes.

### The steps of the work

1. The list of the values, the 3 settings and their descriptions, and the rule of the general setting in the resolver, with their tests.
2. `minorValueOf`, the 2 new places and the third parameter of `placeFindings`, with a test of each cell of Table 3 of the requirements.
3. The frozen lists, the 2 new versions of events, the record of the settings at version 11, the reducers, `recordedMinorOf` and the golden fixture.
4. The form: the list, the line of `counted`, the names, the order of the pieces and the words in both languages.
5. The dry run, the log, the script and the README.
6. `npm run build`, and then `npm run check`, `npm run verify` and `npm run test:contract`.
7. The acceptance runs of R15, after the author approves their cost.

The list gives an order of the work and not the commits. Each commit must pass `npm run check`. Thus the commit that adds the versions of the events also contains the golden fixture and the code that configures a run at version 24. Before that commit, `publish` calls `placeFindings` with `individual` for each setting in each run.

The contract test is a part of step 6, because the change adds versions of events that a resumed run appends.

## Technical Decisions

### TD1: A function on the state of the review gives the value, and a test compares it with `needOf`

`needOf` reads a view, and the view contains the place. A function of the places that calls `needOf` needs a view before the places exist. Thus `minorValueOf` reads the state of the review.

One test makes each view of the test data and compares the function with `needOf`. The test uses `counted` for the fixes. The function must return `counted` exactly for a minor finding with 5 properties. They are a decided fix, no departure, a demand that acts, the verdict `CONFIRMED` and the need `nothing`. If a later change adds a need to `needOf`, that test fails until the function has the same test.

This design rejects 2 other forms. The first form computes the places with `individual`, makes the views, and then computes the places again. It makes each view 2 times. The second form moves the 4 tests of `needOf` into functions on the state, and `needOf` calls them. That form changes code that each review with `individual` uses, and R3 requires the same bytes for such a review.

### TD2: The record gets 2 places and no reason

A different form of the record adds one place, "not in the review", and one reason, "the setting". With that form, the record of a finding that a setting moved does not say if its line is on the diff. A reader of the record then cannot compute the place of the finding with `individual`. The script of R13 then cannot apply `individual` to a run with `listed`.

With 2 new places, the reason keeps what the diff says. The place gives the cause, because only the settings give one of the 2 new places. The dry run and the script make their words from the place.

A third form adds no version of `publish.prepared`. It records the place that the diff gives, and each reader applies the recorded settings to it. This design rejects that form. The record then says `line` for a finding that has no comment. Thus it does not say where each finding went, and R13 of the review on the pull request requires that. The ledger then also cannot refuse a record that leaves out a finding against the recorded settings.

### TD3: The test of the verdict `CONFIRMED` is sufficient for R5

The first form of the requirements gave 2 conditions: the verdict is `CONFIRMED`, and a verifier examined the finding. In `src/review/state.ts`, a candidate that no verifier examined gets the verdict `PLAUSIBLE` with a mark. A finding has the verdict `CONFIRMED` only when a verifier confirmed one of its candidates. Thus the code needs one test, and R2 gives one condition.

### TD4: The ledger checks the values, the severity, the decision and the verdict

The second check protects 4 statements of the requirements. The review leaves out no critical or major finding, no fix against a written rule and no fix on a `PLAUSIBLE` verdict. It leaves out a question only when the run recorded `counted` for the questions. The 5 cases use only facts that the run records before `publish`: the values of the settings, the severity, the decision and the verdict.

The reducer does not test the third condition of `counted`: no choice of a verifier waits for a person. A test of it in the reducer repeats the code of the demand, and the reducer must have its own lines. A defect there leaves out a minor fix with a confirmed verdict that needs a choice.

The review still shows that such a finding is absent. The status table counts it in its first cell, and the line of R5 for the fixes counts it. "What needs a person" names it with no link. This design accepts that risk.

### TD5: Each new run of a pull request uses the new versions, and the numbers are the next free numbers

Each new run of a pull request uses `review.configured@24`, with each value of the settings. A different rule uses the new versions only for a run with a value other than `individual`. That rule gives 2 forms of a new run. The record of a run with `individual` then does not say that the engine knew the settings.

This design names the versions that are free on 2026-12-20. They are version 11 of the record of the settings, `review.configured@24`, `publish.prepared@5`, version 20 of the frozen vocabulary and the fixture `schema-1-30`. A different change can take one of these numbers before this change merges. Then this change takes the next free number, and this document gets the new number in the same commit.

### TD6: The script uses the recorded places and does not read GitHub

The record of a posted publication has the place and the reason of each finding. The reason says if the line is on the diff. Thus the script needs no list of files from GitHub. It gives the same result after the pull request closes or its head moves.

A run that `publish` did not post has no recorded places, and the script refuses it. This design rejects a script that reads the pull request, because the diff of a pull request changes after the review.

### TD7: The list holds a moved finding in the block of a finding in full

`inFullBlock` already makes the form that R12 of the line comments requires. The form has the anchor, the first 2 lines, the parts of the finding and the fold of its record. The list uses that block with no change. Thus a finding has one form in the body, and the steps that remove a record or a text need no second form.

The block has a fold of its own inside the fold of the list. An item of "What needs a person" links a block that is inside a fold. Before this change, a name also links the block of a finding left as is, which is inside a fold. The dry run and the post of parts 3 and 4 of R15 show the result on GitHub.

### TD8: A name of a finding that the review does not show has no link, because the form has no anchor for it

Each name of a finding that the review does not show comes from one of 3 places. They are `findingRef`, the function that names a finding in a text of a worker, and the line of the answers in the approval block. `findingRef` takes its link from `hrefOf`, and `hrefOf` gives no link for a finding of `notShown`. The 2 other places give no link to any finding. Thus R7 needs no new code in the 3 places, and no check of the writer and no prompt changes.

An earlier form of this decision added the fixed words of R7 in the 3 places. [PD17 of the requirements](2026-12-20-minor-findings-in-the-posted-review.requirements.md#pd17-a-name-of-a-finding-that-the-review-does-not-show-gets-no-fixed-words) removes the words.

### TD9: The values are a list of their own, and one function gives them a place

PD3 says that a value names what the review gives, and not its form. In code, the list of the values is in the vocabulary, apart from the list of the places. `minorValueOf` returns a value, and `placeFindings` gives the value a place of the review on a pull request. The record of the settings holds the values, and the record of a publication holds the places.

Thus a later surface reads `minorValueOf` and gives each value its own form. A later form of the review on a pull request changes `placeFindings` and the form, and the settings keep their values.

### TD10: The list keeps the block of a finding that waits for a person

Before this change, the order has no step that removes the text of a finding that waits for a person. The text is in the comment of the finding, or in the body under "Findings outside the diff". With `listed`, that text is in the list, and the step `minor-index` removes the list.

Thus the step leaves the blocks of these findings in a fold, with the title and the notice of R8. An item of "What needs a person" then links each block and names that fold. This design rejects a form that puts such a finding under "Findings outside the diff". That form puts its text in view. R4 says that `listed` puts no text of a finding in view that `individual` does not put in view.

### TD11: The general setting is a declared setting, and the resolver compares 2 layers

The general setting is a setting of the registry, with a value and a layer of its own. Thus each part that reads the declarations accepts it with no new code. These parts are the read of a file, the flag `--set` and the 4 `config` commands. The resolver gets one rule, and a field of a declaration starts it.

This design rejects 3 other forms.

The first form replaces the general key with the 2 names when the engine reads a file or a flag. The name is then not a setting. Thus `--set`, `config explain`, `config init` and `config validate` each need code for a name that the registry does not hold. The record then also does not show that a layer set the general setting.

The second form adds a mark to the record of a setting. The mark says that the general setting gave the value. The outputs of R16 find the same fact in the 3 recorded settings, so no part of the engine needs such a mark. One case stays open: one layer gives the general setting and one of the 2 settings the same value. The record then does not say which key the file held, and the review is the same with each key.

The third form uses the exact name `publish.minor` for the general setting. `flatten` then must read a table before it tests a name, because the name is also the start of the 2 other names. That change is one line. But TOML refuses a file that gives one name a value and a key. Thus this design does not use that name ([PD16 of the requirements](2026-12-20-minor-findings-in-the-posted-review.requirements.md#pd16-one-general-setting-and-each-of-the-2-settings-can-replace-its-value)).

## Open Questions

This design has no open question, and the requirements have none. On 2026-12-20 the author accepted the names of the values, the default of each setting and the name of the general setting.

## Test Strategy

### R1 and R12: The settings, their record and an older run

The tests of the settings make sure that each layer accepts each value and refuses a different value. They also make sure that `config explain` prints each description. A test configures a run of a pull request with each pair of values. It reads the values and their layers with `recordedMinorOf` from `review.configured@24`. A second test configures a run with no pull request. It makes sure that the record of the run has no value of the 3 settings.

A test folds a ledger with `review.configured@23`. It makes sure that `recordedMinorOf` returns null and that the publications of the run stay at version 4. Each older golden fixture continues to fold.

Two tests of the fold use one run at version 23 and one run at version 24. The first test makes sure that the fold refuses `publish.prepared@5` in the run at version 23. The second test makes sure that the fold refuses `publish.prepared@4` in the run at version 24.

### R16: The general setting

A test gives `resolveSettings` the layers of each row of Table 4 of the requirements. It compares the 2 values and their layers with the table. One more case sets the general setting and one of the 2 settings with 2 flags. It makes sure that `flagLayerOf` accepts the 2 flags and that the setting gives the value.

A test of `parseConfig` reads a file whose table `[publish.minor]` has the keys `all` and `ask`. It makes sure that the file gives the 2 names.

A test of the list `notFollowed` uses a repository's file that sets only the general setting. A flag then gives `publish.minor.ask` a different value. The test makes sure that the list has one entry, for `publish.minor.ask`, with the repository's value of the general setting.

A test of the registry reads each setting with the field `general`. It makes sure that the field names a declared setting. It also makes sure that the general setting has the same owner and that the 2 schemas accept the same values.

A test configures a run with the general setting only. It makes sure that the record has the 3 names. It also makes sure that `recordedMinorOf` returns the 2 values with the layer of the general setting.

A test uses the layers of row 2 of Table 4 of the requirements. It makes `config show`, the dry run, the notices of R4 and the lines of R5. Each output names `publish.minor.all` in the repository's file for `publish.minor.fix`. Each output names only the repository's file for `publish.minor.ask`. One more case sets the general setting and `publish.minor.fix` to the same value in one file, and each output names the general setting.

### R2 to R5: The value of a finding and the places

A test calls `placeFindings` for each cell of Table 3 of the requirements. Each cell has a finding on the diff and a finding with no line on the diff. It compares the place and the reason of each cell with the table. A second test uses `counted`. It makes sure that a minor fix gets the place `minor-list` when its verdict is `PLAUSIBLE`, when no verifier examined it, when it is against a written rule, before and after the review of a person, and when it has an unsettled choice.

A third test uses the value `counted` for the fixes and `listed` for the questions. It makes sure that a major fix and a major question keep their places of before this change. A minor finding that a setting leaves, and a minor finding that the fix of a different finding removes, also keep their places.

A fourth test uses `counted` for the questions. It makes sure that a minor question with an answer and one with no answer get the place `not-in-the-review`. It also makes sure that a major question keeps its place.

The test of TD1 compares `minorValueOf` with `needOf` on each view of the test data.

### R3: The bytes with `individual`

The tests of the form and of `publish` of before this change compare bodies and comments with fixed texts. They do not change, and they show that a review with no recorded value stays. A new test uses the same findings in a run at version 23 and in a run at version 24 with `individual` for each setting. It makes sure that the body and each comment are equal byte for byte.

### R4 to R8: The form

The tests of the form make a review in English and in Korean, in 9 cases.

Case 1 uses `listed` for the fixes, with 3 minor fixes and one minor question on the diff. One of the fixes has no line on the diff. Case 2 uses `counted` for the fixes and `listed` for the questions. Its findings are 2 fixes that `counted` leaves out, one fix on a `PLAUSIBLE` verdict, and one minor question with no answer. Case 3 uses `counted` for the fixes, with fixes that `counted` leaves out and no other minor finding. Case 4 is the shortest form of case 2.

Case 5 uses `listed` for the fixes, with a body over the limit. Case 6 uses `listed` for each setting, with a body over the limit and one minor question with no answer. Case 7 uses `counted` for each setting, with one fix that the review leaves out and one minor question with no answer. Case 8 uses `counted` for the questions, with one minor question with no answer and one major question. Case 9 uses `listed` for each setting, with minor questions with no answer on the diff whose blocks alone are over the limit.

In case 1, the tests make sure that the review has no comment for the 3 fixes. The list holds each of them in full below the notice of the fixes, and "Findings outside the diff" holds none. The question keeps its comment, and the list has its one line.

In case 2, the line of R5 gives 2, and the cell "To fix" of the status table counts 3. The list holds the third fix and the question in full, below the 2 notices, and its title counts 2. The item of the question in "What needs a person" links its block in the list and gives the words for the list.

In case 3, the body has the line of R5 and no list. In case 4, the shortest form has the line of R5. In case 5, the texts of the list leave before the list, the last-ranked first. The notices then end with the sentence of R8, with the count of those texts.

In case 6, the block of the question stays after the step `minor-index`. It is in the fold of R8, below the line of the counts and the notice of R8. A test of the fit takes each step of the order before the step `floor`. It makes sure that the item of the question in "What needs a person" then links its block and gives the words of R8 for its place.

In case 7, the body has the 2 lines of R5 and no text of the question. "What needs a person" has no item. Its line of facts gives "Questions not in this review: 1" in place of "Questions: none". The first cell of the status table counts the question.

In case 8, "What needs a person" has the item of the major question. A line of facts after the items gives "Questions not in this review: 1". The shortest form of case 8 gives the same fact below the heading of the section.

In case 9, the review is the shortest form, and the body has no text of a question. The same findings with `individual` give a body that is not the shortest form, and a comment with the text of each question.

Three tests are for R7, with `counted`. The first test uses a finding left as is that the fix of a finding of `notShown` removes. The second test uses a sentence of the writer that names such a finding by its id. Each of the 2 tests makes sure that the name has no link and that no words follow it, in both languages.

The third test gives the answer of the writer a diagram. The diagram is a flowchart that names such a finding in the label of a node and in the title of a subgraph. The test uses both languages. It makes sure that the review gives each name with no words, and that the diagram stays valid.

Two tests are for the comparison of R4. Each test makes one review with `individual` and with `listed` for each setting, and it removes each fold from each body. The first test uses the findings of case 1. It makes sure that each line of the body with `listed` is also in the body with `individual`. The only exception is the words that name and place a minor finding that waits for a person.

The second test uses one minor question with no answer on the diff and no minor finding outside the diff. It makes sure that the 2 bodies differ only in the item of the question in "What needs a person". With `listed`, the name in the item is a link to the block of the question. The place words are the words of R4, and not "comment on that line".

The tests of `fitOrder` in `test/review/pull-request-fit.test.ts` get a case with 3 findings of `inList`, one of which waits for a person. The case compares the full order with a fixed list of steps.

### R9: The approval decision

A test computes the approval decision of one state with each pair of values and with each approving policy. It makes sure that the decisions of the pairs are equal. It also makes the lines of the approval block with each pair, and they are equal. A second test gives an answer for a finding that the review does not show. The line of the answers names that finding as it names a shown finding, with no words after the name.

### R10: The record

The tests of the schema make sure that `publish.prepared@5` accepts each pair of Table 2 and refuses each other pair. The tests of the reducer append a record that `placeFindings` cannot compute, and they make sure that the ledger refuses it.

Two of these records give the place `minor-list` to a minor fix in a run with `individual` for the fixes, and to a minor question in a run with `individual` for the questions. Two give the place `not-in-the-review` in a run with `listed` for the fixes and in a run with `individual` for the fixes. One more gives the place `not-in-the-review` to a minor question in a run with `listed` for the questions.

The other records break a rule of the finding and not of the setting. One gives one of the 2 new places to a minor finding that the decider left, and one gives the place `minor-list` to a major fix. The last 2 give the place `not-in-the-review` to a minor fix with a departure and to a minor fix on a `PLAUSIBLE` verdict.

One more test appends a `publish.posted` record with a comment for a finding whose place is `minor-list`. It makes sure that the ledger refuses the record.

Three tests fold a `publish.prepared@5` with the event `APPROVE` in a run at `review.configured@24`. They use the 3 approving policies `clean`, `minor-ok` and `minor-ok-any-worst-case`. Each test makes sure that the fold accepts the approval and holds it to the limits of its policy in `approvalLimitsV2`. Each test also makes sure that the fold refuses an approval whose grade or worst case is above those limits.

### R1, R10 and R16: The tests that compare the lists with a fixed list

The tests of the frozen vocabulary in `test/checkpoint/events-vocabulary.test.ts` compare version 11 with the current lists. After this change, the cases of version 11 use a fixed list of the 2 places. A new case compares version 20 with the 4 places. The test that compares the declared settings with the frozen names gets the 3 new names.

### R11 and R13: The dry run, the log and the script

A test of `publish --dry-run` with the fake `gh` uses 2 runs. The first run has `listed` from the general setting, and the second run has `counted` for each of the 2 settings. It makes sure that the 2 outputs have the 4 lines of R11 and that each log has the line of the counts.

The tests of the script are in `test/replay/place-of.test.ts`. The first test applies each pair of values to a run that recorded `individual`, and it reads the places and the 3 counts. The second test applies `individual` to a run that recorded `counted` and `listed`. It makes sure that each moved finding gets the place that its reason gives.

The third test gives a run with no posted publication, and the fourth test gives an unknown value. Each of the 2 makes sure that the script refuses.

### R14: The README and the skills

No text under `skill/` changes. `npm run verify` makes sure that `dist/` is what the sources produce. A person reads the 3 changed places of the README against R14.

### R15: The acceptance runs

The Verification section records each part of the acceptance runs, with the run, the post and the observation.

## Verification

The checks below ran on Linux with Node 26, on the sources of the commit "chore(dist): rebuild the plugins for the minor findings settings", with `dist/` built from those sources. The acceptance runs of R15 are at the end of this section. The work has these commits, in this order:

1. "feat(config): add the settings of the minor findings in the review" adds the list of the values, the 3 settings with their descriptions, and the rule of the general setting in the resolver and in `config show`.
2. "feat(review): place a minor finding by the value of its setting" adds `minorValueOf`, the 2 new places and the third parameter of `placeFindings`. Each caller still passes `individual` for each setting.
3. "feat(checkpoint): record the minor finding settings and places" adds version 20 of the frozen vocabulary, version 11 of the record of the settings, `review.configured@24`, `publish.prepared@5`, their reducers, `recordedMinorOf` and the golden fixture `schema-1-30`. Each new run of a pull request is configured at version 24.
4. "feat(review): show the minor findings where their settings place them" changes the form: the list, the lines of `counted`, the names of R7, the order of the pieces, and the words in both languages.
5. "feat(publish): place minor findings by the recorded settings" makes `publish` apply the recorded values, and adds the lines of the dry run and the line of the log.
6. "feat(replay): add npm run place-of for the places of a posted review" adds the script.
7. "docs(readme): describe the settings of the minor findings" changes the README.
8. "chore(dist): rebuild the plugins for the minor findings settings" builds `dist/`.
9. "docs(changes): record the local checks of the minor findings" writes this section.

Each number of a version in TD5 was free, so the change uses the numbers of the design.

`npm run check` passed: lint, typecheck and 5080 tests. Of these tests, 5067 passed, 13 were skipped and none failed. The 13 skipped tests run only on Windows. `npm run check` also passed at each of the commits 1 to 6, with 4986, 5001, 5039, 5074, 5076 and 5080 tests, 13 of them skipped each time and none failed. `npm run typecheck` and `npm run lint` passed at each commit of the work.

The tests include the golden fixture `schema-1-30`. Its run `/fixture/minor-findings` is configured at `review.configured@24` with `listed` from the general setting and `counted` for the fixes. Its publication at `publish.prepared@5` gives a major fix the place `line`, a minor fix with the verdict `CONFIRMED` the place `not-in-the-review`, and a minor fix with the verdict `PLAUSIBLE` and a minor question the place `minor-list`. Its `publish.posted@2` has one comment. Each older fixture still opens and folds, and no older run records a value of the settings.

Among the new tests, `test/review/minor-places.test.ts` places a finding for each cell of Table 3 of the requirements and compares `minorValueOf` with `needOf`. `test/checkpoint/minor-fold.test.ts` appends each record of the list of R10 that `placeFindings` cannot compute, and the fold refuses each one. It also folds an approval of each approving policy at `publish.prepared@5`. `test/review/pull-request-minor.test.ts` renders the 9 cases of R4 to R8 in English and in Korean, and compares each fixed sentence of R4, R5, R6, R8 and R16 with the exact text of the requirements. It also holds the tests of R7, of the comparison of R4, of the bytes of R3 and of the approval decision of R9. `test/review/publish.test.ts` reads the dry run and the log of 2 runs of `publish`, and posts one review. `test/replay/place-of.test.ts` runs the script on the runs of the newest fixture.

`npm run test:contract` passed with 173 tests and no failure.

`npm run verify` passed: both artifacts match `dist/`. The build changes only the bundle of the engine, its hash and the version of the Codex plugin. No text under `skill/` or `roles/fragments/` changes.

The implementation differs from the text of this design in these points. None of them changes what a review shows or records.

- The table of words holds only strings, as TD4 of [the review in the writer's words](2026-11-12-review-in-the-writers-words.design.md) requires. The form joins the count, the setting and the words of the layer into the fixed sentences of R4, R5, R8 and R16. The test of each exact sentence makes sure that the joined texts are the texts of the requirements.
- The README has no table of the settings in its section "Configuration". The rows of the 3 settings are in a table of the new subsection "The minor findings in the review", and the section "Configuration" names the 3 settings as repository-first.
- The first test of the comparison of R4 also lets the target of a link differ. The name of a finding in the list links its block, and not its line, because `hrefOf` reads `shownAs`.
- The replay of the decider, `npm run replay-decider`, renders its review with `individual` for each setting, as the design does not name it.

### The acceptance runs of R15

Part 1 of the acceptance runs of R15 is the checks above.

Part 2 applied `npm run place-of` to each recorded run that `publish` posted, in the ledgers that the author keeps. These are 42 runs, and run d1ce7e05 is one of them. It is the review of the pull request of this change. Part 2 started no model, and each of its 168 commands exited 0.

Each of the 42 runs records no value of the settings, so its recorded places are the places of `individual`. In each run, the recorded places give as many line comments as its `publish.posted` record holds. The table gives the 3 counts of R13 for each run, with the recorded values and with each pair of R15 (M1). Each cell gives the line comments, the findings in the list in full, and the findings not in the review, in this order.

| Run | Pull request | Recorded | `--fix listed` | `--fix listed --ask listed` | `--fix counted --ask counted` |
|---|---|---|---|---|---|
| b856cf6f | josephjang/deep-review 96 | 29, 0, 0 | 10, 19, 0 | 10, 19, 0 | 10, 12, 7 |
| c6ed03ed | josephjang/deep-review 126 | 19, 0, 0 | 4, 17, 0 | 2, 19, 0 | 2, 5, 14 |
| ff194d59 | josephjang/deep-review 128 | 6, 0, 0 | 0, 6, 0 | 0, 7, 0 | 0, 0, 7 |
| 9b58f5d7 | josephjang/deep-review 129 | 18, 0, 0 | 1, 17, 0 | 1, 17, 0 | 1, 3, 14 |
| 59ea5eab | josephjang/deep-review 130 | 10, 0, 0 | 1, 11, 0 | 1, 11, 0 | 1, 1, 10 |
| e833f2a5 | josephjang/deep-review 132 | 14, 0, 0 | 2, 14, 0 | 2, 14, 0 | 2, 6, 8 |
| a2250e7e | josephjang/deep-review 138 | 24, 0, 0 | 4, 21, 0 | 2, 23, 0 | 2, 6, 17 |
| 096d289a | josephjang/deep-review 140 | 25, 0, 0 | 3, 25, 0 | 2, 26, 0 | 2, 11, 15 |
| 9856e4c4 | josephjang/deep-review 144 | 16, 0, 0 | 1, 15, 0 | 0, 16, 0 | 0, 6, 10 |
| 00161e91 | josephjang/deep-review 146 | 15, 0, 0 | 5, 10, 0 | 4, 11, 0 | 4, 1, 10 |
| c6d449ed | josephjang/deep-review 149 | 6, 0, 0 | 1, 5, 0 | 1, 5, 0 | 1, 1, 4 |
| 659ac3b5 | josephjang/deep-review 150 | 21, 0, 0 | 0, 22, 0 | 0, 22, 0 | 0, 6, 16 |
| 81a3a838 | josephjang/deep-review 156 | 34, 0, 0 | 8, 28, 0 | 7, 29, 0 | 7, 7, 22 |
| 458b6d08 | josephjang/deep-review 159 | 23, 0, 0 | 7, 18, 0 | 5, 20, 0 | 5, 7, 13 |
| ffeba1c4 | josephjang/deep-review 161 | 9, 0, 0 | 1, 9, 0 | 0, 10, 0 | 0, 4, 6 |
| 92cd4298 | josephjang/deep-review 162 | 11, 0, 0 | 0, 11, 0 | 0, 11, 0 | 0, 3, 8 |
| 6e377bca | josephjang/deep-review 167 | 9, 0, 0 | 0, 9, 0 | 0, 9, 0 | 0, 3, 6 |
| 2ba88183 | josephjang/deep-review 168 | 1, 0, 0 | 0, 1, 0 | 0, 1, 0 | 0, 0, 1 |
| 4d4382e8 | josephjang/deep-review 169 | 4, 0, 0 | 1, 3, 0 | 1, 3, 0 | 1, 1, 2 |
| 93d38b67 | josephjang/deep-review 169 | 8, 0, 0 | 0, 8, 0 | 0, 8, 0 | 0, 2, 6 |
| 72537238 | josephjang/deep-review 169 | 9, 0, 0 | 4, 5, 0 | 4, 5, 0 | 4, 2, 3 |
| 95916e7c | josephjang/deep-review 171 | 6, 0, 0 | 1, 5, 0 | 0, 6, 0 | 0, 2, 4 |
| ff385c5b | josephjang/deep-review 173 | 0, 0, 0 | 0, 1, 0 | 0, 1, 0 | 0, 1, 0 |
| 34876831 | josephjang/deep-review 174 | 9, 0, 0 | 1, 8, 0 | 1, 8, 0 | 1, 5, 3 |
| d1ce7e05 | josephjang/deep-review 176 | 14, 0, 0 | 2, 17, 0 | 1, 18, 0 | 1, 3, 15 |
| deb3f378 | deep-review/deep-review-gate 2 | 23, 0, 0 | 1, 23, 0 | 0, 24, 0 | 0, 5, 19 |
| bc0e5f41 | deep-review/deep-review-gate 5 | 13, 0, 0 | 1, 20, 0 | 1, 20, 0 | 1, 3, 17 |
| 9c3b4d94 | deep-review/linkding 4 | 2, 0, 0 | 2, 0, 0 | 2, 1, 0 | 2, 0, 1 |
| a396d520 | deep-review/linkding 8 | 6, 0, 0 | 2, 4, 0 | 2, 4, 0 | 2, 1, 3 |
| 385d9e13 | deep-review/linkding 8 | 8, 0, 0 | 5, 3, 0 | 5, 3, 0 | 5, 0, 3 |
| 6f43b441 | deep-review/linkding 8 | 10, 0, 0 | 5, 5, 0 | 5, 5, 0 | 5, 3, 2 |
| 59fed21f | deep-review/linkding 9 | 2, 0, 0 | 1, 1, 0 | 1, 1, 0 | 1, 1, 0 |
| 689c71ed | deep-review/linkding 9 | 1, 0, 0 | 1, 0, 0 | 1, 0, 0 | 1, 0, 0 |
| 08316fb3 | deep-review/linkding 9 | 3, 0, 0 | 1, 2, 0 | 0, 3, 0 | 0, 1, 2 |
| d1d9360a | deep-review/linkding 9 | 0, 0, 0 | 0, 0, 0 | 0, 0, 0 | 0, 0, 0 |
| 3d1af95e | deep-review/linkding 10 | 0, 0, 0 | 0, 0, 0 | 0, 0, 0 | 0, 0, 0 |
| 624e5c0b | deep-review/click 2 | 8, 0, 0 | 3, 5, 0 | 1, 7, 0 | 1, 0, 7 |
| 957ed8c6 | deep-review/click 3 | 6, 0, 0 | 2, 4, 0 | 1, 5, 0 | 1, 0, 5 |
| f760edec | deep-review/click 4 | 8, 0, 0 | 4, 4, 0 | 0, 8, 0 | 0, 0, 8 |
| 93f47f47 | deep-review/click 5 | 9, 0, 0 | 4, 5, 0 | 2, 7, 0 | 2, 1, 6 |
| 472bf58c | deep-review/cpython 1 | 7, 0, 0 | 1, 6, 0 | 1, 6, 0 | 1, 2, 4 |
| 8f7faeca | deep-review/RustPython 1 | 1, 0, 0 | 0, 1, 0 | 0, 1, 0 | 0, 1, 0 |

The 42 runs posted 447 line comments. With `listed` for the fixes only, they get 90 line comments. With `listed` for each setting, they get 66 line comments. Each of these 66 comments is for a critical or major finding, and 16 runs get no line comment. With `counted` for each setting, the runs also get 66 line comments. Their lists then hold 116 findings in full, and 298 findings are not in the review.

The last 2 columns give the same sum in each run. The findings in the list with `counted`, plus the findings not in the review, are the findings in the list with `listed`. Thus the script moves the same findings with each value, and only `counted` takes some of them out of the review.

Parts 3 to 5 used the engine of the commit "chore(dist): rebuild the plugins without words after an unshown name", the head of this pull request after the fixes of its review. The author approved their cost, with a limit of 100 USD. Each review used the runtime `claude`. Each `publish` used the account of the author, `josephjang`. The file of the copy sets `review.approval = "clean"`, so each posted review with a finding to fix is a comment.

The recorded runs of the open pull requests of the copy did not give the findings that part 3 needs. In the 3 runs of pull request 8, no minor finding is a question. The run of pull request 9 at its current head has no minor fix and no minor question. The run of pull request 4 has a minor question and no minor fix. Thus part 3 opened 2 new pull requests on the copy, each with a small change of the API.

[Pull request 15](https://github.com/deep-review/linkding/pull/15) adds a parameter `tag` to the list of bookmarks. [Pull request 16](https://github.com/deep-review/linkding/pull/16) has 2 commits. The first commit, "Return the domain of each bookmark in the API", adds a field `domain` to each bookmark that the API gives. The second commit, "Give no domain for a bookmark URL that cannot be parsed", gives no domain for a URL that the parser cannot read. Each review of part 3 used `--set publish.minor.all=listed` and a budget of 25 USD. The table gives each run of part 3.

| Run | Pull request, head | Fix, ask, left | Minor fixes | Minor questions | Cost |
|---|---|---|---|---|---|
| e8301a1e | 15, its only commit | 3, 0, 2 | 1, `CONFIRMED` | 0 | 4.46 USD |
| ca444392 | 16, its first commit | 2, 1, 0 | 1, `PLAUSIBLE` | 1 | 4.04 USD |
| d0a1d5bf | 16, its second commit | 3, 2, 2 | 3: 2 `CONFIRMED`, 1 `PLAUSIBLE` | 0 | 4.74 USD |
| 457e5192 | 16, its second commit | 2, 2, 2 | 2, `CONFIRMED` | 1 | 5.02 USD |

The first 3 runs did not give the findings, and no `publish` ran for them. In run d0a1d5bf, the 2 questions are major. Run ca444392 asks one of them with the severity minor. Thus the severity of one question can change between 2 runs of one change.

Run 457e5192 gives the findings that part 3 needs. Its 2 minor fixes, findings 3 and 4, have the verdict `CONFIRMED` and need nothing from a person. Its minor question, finding 6, has the verdict `PLAUSIBLE`. The line of each of the 3 findings is on the diff. Finding 1 is a major question.

`publish --dry-run` printed the line of R11 for each of the 3 findings. An example is "in the list of the minor findings, because publish.minor.fix is listed (set by publish.minor.all in a flag)". The log of `publish` gave the 2 values with their layer, 3 findings in the list and no finding that is not in the review.

`publish` posted [the review of part 3](https://github.com/deep-review/linkding/pull/16#pullrequestreview-6430977827) with one line comment, for finding 1. A second `publish` posted nothing and printed the same URL. The body on GitHub is the body of the dry run.

The list of the minor findings has the title "Minor findings: 3 (to fix: 2, to ask: 1)". It starts with the 2 notices of R4, each with the words "set by `publish.minor.all` in a flag". The fixed sentence of R4 follows them. The list then holds finding 6 in full in the group "Reach what a user sees", and findings 3 and 4 in full in the group "About the code alone". Each block starts with the name of its finding as a heading and the line "Needs from a person", as a line comment does.

In "What needs a person", the item of finding 6 links its block in the list. Its place words are "text in the list of the minor findings". On GitHub, the link goes to the anchor of the block. Thus part 3 passed each check of R15.

Part 4 reviewed pull request 16 at the same head, its second commit, with `--set publish.minor.fix=counted`, `--set publish.minor.ask=counted` and `--set review.language=ko`. The table gives each run of part 4. The first 2 runs had a budget of 25 USD. The last 3 runs ran at the same time, in 3 clones, each with a budget of 12 USD.

| Run | Fix, ask, left | Minor fixes | Minor questions | Cost |
|---|---|---|---|---|
| 28ce38a5 | 2, 2, 1 | 2, `CONFIRMED` | 1 | 3.96 USD |
| b35a6353 | 2, 2, 2 | 2, `CONFIRMED` | 0 | 5.09 USD |
| 6512cc72 | 3, 0, 2 | 2, `CONFIRMED` | 0 | 4.48 USD |
| 6ef7cdef | 1, 2, 1 | 1, `CONFIRMED` | 2 | 4.63 USD |
| 790c3ee2 | 5, 1, 1 | 4: 2 `CONFIRMED`, 2 `PLAUSIBLE` | 1 | 4.92 USD |

Only run 790c3ee2 has a minor fix on a `PLAUSIBLE` verdict, and no `publish` ran for the other 4 runs. At that head, 2 of the 7 runs of parts 3 and 4 have such a fix. `publish --dry-run` of run 28ce38a5 also ran, and it gave the same Korean words as the dry run of run 790c3ee2.

In run 790c3ee2, findings 2 and 4 are minor fixes with the verdict `CONFIRMED`, no departure and no need of a person. Finding 3 is a minor question with the verdict `CONFIRMED` and no answer. Findings 5 and 6 are minor fixes with the verdict `PLAUSIBLE`. Finding 1 is a major fix, and finding 7 is a minor finding left as is. The line of each of the findings 1 to 6 is on the diff.

The dry run printed the line of R11 for each of the 5 minor findings to fix or to ask about. Findings 2 and 4 got "not in the review, because publish.minor.fix is counted (a flag)". Finding 3 got the same words with `publish.minor.ask`. Findings 5 and 6 got "in the list of the minor findings, because publish.minor.fix is counted (a flag)". The log of `publish` gave 2 findings in the list and 3 findings not in the review.

`publish` posted [the review of part 4](https://github.com/deep-review/linkding/pull/16#pullrequestreview-6431143865) with one line comment, for finding 1. A second `publish` posted nothing. The body on GitHub is the body of the dry run.

Below the status table, the body has the 2 Korean lines of R5, in the order of R5. The line of the fixes gives "2건", and the line of the questions gives "1건". Each line gives the layer "명령줄 플래그". The approval block follows them. The status table counts 5 fixes, of which 4 are minor, and 1 question. Its first cell counts the question as a finding that waits for an answer (R6).

"엔지니어가 할 일", the section "What needs a person", has no item. Its line of facts starts with "이 리뷰에 없는 질문: 1" in place of the fact "Questions: none" (R6).

The list of the minor findings has the title "minor 지적 사항: 2 (수정 필요: 2, 질문: 0)". It starts with the Korean notice of the fixes, with the value `counted`, and the Korean sentence that follows it. It holds findings 5 and 6 in full, each with the verdict `PLAUSIBLE`. "엔지니어가 살펴볼 곳", the section "Where a person should look", names the 2 fixes on a `PLAUSIBLE` verdict, and each name links its block in the list.

The review gives no block and no line comment for findings 2, 3 and 4. The summary of the writer names them as "지적 사항 2", "지적 사항 3" and "지적 사항 4", with no link and no words after the name (R7). That summary also says in one sentence what finding 3 asks, and which option deep-review recommends. R7 and PD9 permit this text of the writer. No other text of the review names finding 3. Thus part 4 passed each check of R15.

For M1, the script gave these counts for the 2 posted runs. For run 457e5192, the recorded values give 1, 3 and 0. `individual` for each setting gives 4, 0 and 0, and `counted` for each setting gives 1, 0 and 3. For run 790c3ee2, the recorded values give 1, 2 and 3. `individual` for each setting gives 6, 0 and 0, and `listed` for each setting gives 1, 5 and 0.

The posted body of part 3 has 34,419 characters, and 8,978 of them are in view (M1). The posted body of part 4 has 20,787 characters, and 5,299 of them are in view. Neither review left a piece out, and neither review has the shortest form (M3).

The writer of run 790c3ee2 explained the 3 findings that the review does not show (M5). Its text for them has about 4,850 characters. Of these, finding 2 has about 900, finding 3 about 2,450 and finding 4 about 1,500.

For M4, a new session of an Opus model got the body of part 4 down to the end of "엔지니어가 할 일", with no tool. It answered the 3 questions of M4 from the 2 lines of R5.

How many findings does the review not show? The session answered 3: 2 minor fixes and 1 minor question. It was not sure that the fact "이 리뷰에 없는 질문: 1" names the same question.

Why does the review not show them? The session found no reason in words. The lines name the setting, the value `counted` and the layer, and the reader must guess what `counted` means. The session read the sentence "각각 판정이 `CONFIRMED`이고 엔지니어가 할 일이 없습니다" as a possible reason. It found that sentence odd beside the words "수정 필요".

Who can read them? The session answered with a place: the report of the run, on the machine that ran the review. The line of the questions names the operator, and the body does not say who the operator is. The session also saw a conflict. The status table and "엔지니어가 할 일" count one question for the engineer, but the engineer cannot read it, and the operator answers it.

Part 5 continued run 790c3ee2 into its fix pass with `--fix` and a budget of 25 USD. The fix pass cost 1.85 USD, so the run cost 6.77 USD. It fixed 5 findings: findings 1, 2, 4, 5 and 6. Thus it fixed the 2 minor fixes that the review does not show, findings 2 and 4.

`deep-review commit` made 5 commits on the clone, one for each revision. Finding 5 is in "Test that a bookmark with an unparseable URL has no domain". Finding 1 is in "Read backslashes as slashes when giving a bookmark's domain". Finding 2 is in "Drop the unused urlparse import from the API serializers". Finding 4 is in "Document what the bookmark domain field holds". Finding 6 is in "Move bookmark host name extraction into a shared URL helper".

Thus part 5 passed each check of R15. The commits are not on the pull request, as R15 does not ask for a push.

The checks of the fix pass did not run as the run intended. The clone has no `node_modules`, so the check `build` failed on the base, as submitted and after the fixes. The run then skipped the checks `lint` and `test`. The report says that it did not compare the failure of `build` with the base. On the head of the 5 commits, `ruff check bookmarks` passed, and `pytest` passed 1387 tests with no failure.

For M6, run 790c3ee2 has 1 minor question that the review does not show, finding 3. No person answered it. The fix pass held it, so its default, option 1, stands, and that option does not edit the code. The report of the fix pass asks the operator the question, because deep-review recommends option 2. The minimum of M6 is 20 such questions, so the experiment of PD14 has only its first measurement.

Parts 3 to 5 cost 43.19 USD. Part 3 cost 18.26 USD for 4 runs, and part 4 cost 23.08 USD for 5 runs. The fix pass of part 5 cost 1.85 USD. The session of M4 is not in a ledger, and its cost is not in this total.

M2 needs what the author of a change did with each minor fix before the merge, and no acceptance run gives that. M3 needs posted reviews with `listed` whose body is over the limit, and parts 3 and 4 have none.
