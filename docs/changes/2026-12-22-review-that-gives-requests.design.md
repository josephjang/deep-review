# Technical Design: The review that gives requests

[Product requirements](2026-12-22-review-that-gives-requests.requirements.md)

## Summary

The requirements add the setting `publish.form`. With `report`, the posted review is as before this change. With `requests`, the posted review gives requests in short texts, and it counts the findings that it does not show. This design says how the engine changes.

The change has 6 parts:

- the setting and its record
- version 6 of the answer of the writer, with the short texts and their checks
- a check of the rules of the language, for the short texts and for the fixed words
- a module for the form `requests`, with its words in English and in Korean
- the places and the record of a publication, which get the form
- a script that gives the 2 forms of one recorded run.

Three kinds of event get one more version each: `review.configured`, `explanation.recorded` and `publish.prepared`. The change adds no kind of event, no worker, no role and no call to GitHub. It changes no file under `roles/` and no text of a skill. `dist/` contains the bundle of the engine, so the change builds `dist/` again.

The change also adds the vision note that replaces the note of 2026-12-20 (R23).

This document uses the terms of the requirements. It names a requirement as R1 to R24 and a product decision as PD1 to PD18. It names its own technical decisions as TD1 to TD13.

## Non-Goals

### NG1: No change to what the code of the form `report` gives

`src/review/pull-request-form.ts` and `src/review/pull-request-words.ts` keep each word and each rule. The form `requests` reads the view of the review, and it calls some helpers of these files. The change exports those helpers, and an export changes no output.

### NG2: No role, no fragment and no worker

No file under `roles/` changes. The writer of a run with `requests` has the role `writer`, and its task gives the new instructions (TD4). The digest of the roles stays the same.

### NG3: No kind of event

The change adds versions of 3 kinds of event that the ledger has. It adds no kind.

### NG4: No check that parses a sentence

The check of the language counts words and characters, and it compares words with lists. It does not find the tense or the voice of a verb, a metaphor, or 2 words for one thing. The instructions of the writer give those rules, and the acceptance runs read real output against them.

### NG5: No write to a recorded run

The script of R20 and the replay of the writer read a copy of a ledger. They append nothing to the recorded ledger.

### NG6: No code that removes a form

The later proposal of R22 removes one form. This change keeps the 2 forms apart so that the removal is small (TD1).

## Context

### How a run records a setting

`src/config/settings.ts` declares each setting one time, with its owner, its schema, its default and its description. The resolver gives a setting of the owner `repository-first` its value from the layers, as it does for `review.approval`.

A run of a pull request records each value and its layer in `review.configured`, in the record of the settings. `src/config/record.ts` builds that record. The newest version of the record is 13, and `review.configured@26` holds it. `src/review/controller.ts` configures each run of a pull request at version 26 and each other run at version 25.

`publish` takes no flag `--set`. It reads a setting only from the record of the run, with `recordedMinorOf` and `recordedPolicyOf` in `src/checkpoint/publish-fold.ts`.

### The writer and its answer

One worker with the role `writer` writes the sentences of the review, in the phase `explanation`. `writerTask` in `src/review/writer-task.ts` builds its task from the state of the run. The role prompt defines the parts of the answer, and the last line of the task names the parts to return.

The answer has a version. `explanationVersionOf` in `src/checkpoint/review-fold.ts` gives it from the version of `review.configured`, and the newest is 5. `src/review/schemas.ts` holds one schema for each version. The schema of version 5 gives no limit to the length of a text.

The answer of version 5 has 9 parts. Six are the core, the risk, the conditions, the summary, the areas and the findings. Three are the findings that deep-review left, the refuted candidates, and what the review did not examine. For each finding that the review asks about, it gives a title, a problem, cases, a diagram and how the verifier checked the finding. It also gives an action, what deep-review did not confirm, and the text of a fix or the parts of a question.

### The checks of the answer and the second attempt

`src/review/explanation-checks.ts` checks each part of an answer. For example, a text is not empty, it gives no verdict of the review, and a cited line is in the change.

`writerContribution` in `src/review/explanation.ts` merges the answer with the earlier answers of the unit. The unit has 2 attempts (`maxAttempts` in `src/review/steps.ts`). When a part fails and the unit has an attempt left, the engine refuses the answer, and the next writer receives the failures. On the last attempt, the engine drops each part that fails again. `explanation.recorded@5` names the dropped parts. The form then gives a fixed text of code in the place of a dropped part.

### The form of the posted review

`pullRequestForm` in `src/review/pull-request-form.ts` makes the body and the line comments from one input. The input holds the state of the run, the places, and facts of the publication such as the approval decision. The function returns the body, the comments, the places, the secrets that it removed and the pieces that it left out.

`formViewOf` in `src/review/pull-request-view.ts` first makes a view of the review. The view gives each finding with its decision, its demand, what it needs from a person (`needOf`) and the texts of the writer. `src/review/pull-request-words.ts` holds the fixed words in English and in Korean.

`src/review/markers.ts` gives 2 hidden markers. The marker of the publication is in the body, and the marker of a finding ends each line comment. `publish` reads them to find a review that it posted before.

`pullRequestForm` has 2 callers: `publish` in `src/review/publish.ts`, and the replay of the decider in `src/replay/decider.ts`.

### The places and their record

`placeFindings` in `src/review/pull-request-view.ts` gives each ranked finding a place and a reason. The places are `line`, `body`, `minor-list` and `not-in-the-review`. The reasons are `on-the-diff`, `left`, `outside-the-diff`, `no-patch` and `no-place`.

A finding whose demand does not act has the place `body` and the reason `left`. `actsOf` in `src/checkpoint/demand-state.ts` gives that test. Before this change, only a minor finding with the value `counted` has the place `not-in-the-review`.

Before the post, `publish` appends `publish.prepared` with the places and with a reference to the full text of the post. The newest version is 5. Its schema and the reducer in `src/checkpoint/publish-fold.ts` refuse places that do not follow the recorded settings of the minor findings.

### The pieces that leave a long review

GitHub accepts a text of a limited length, and `maxPostedLength` in `src/review/pull-request-form.ts` is 60,000. `src/review/pull-request-fit.ts` gives the order in which pieces leave a body that is too long. `firstFit` stops at the first step that fits. `commentOf` makes a line comment that is too long shorter in 3 steps: with no record of the decision, then with the facts and the open choices only, then with no choice.

### The scripts that read a recorded run

`npm run place-of` prints the places of the findings of a posted review with given values of the settings of the minor findings. It reads a copy of the ledger. It uses the recorded reason of each finding to know if the line is on the diff, so it does not read GitHub.

`npm run replay-writer` starts one writer for a recorded run, at a version of the answer that the person names. It writes the answer to a file, and it appends nothing to the recorded ledger.

## Design

### The setting (R1, R18)

`src/review/vocabulary.ts` gets the list `publishForms` with the values `report` and `requests`, its schema, and the default `report`. `src/config/settings.ts` declares `publish.form` after the settings of the minor findings. The owner is `repository-first`, the setting has no flag of its own, and the example value is `report`. A test holds each example to its schema, and the schema accepts only `report` until step 6 of the work.

The description is this text: "The form of the review that deep-review publish posts on a pull request. report gives the report of the run: each finding in full, the findings left as is, the refuted candidates and the reasons for the grade of the risk. requests gives only what a reader of the pull request must do or decide, in short texts, and the count of each other finding. With each value, the record keeps each finding and the report of the run shows it. The setting is an experiment, and a later version keeps one of the 2 forms."

`config show`, `config explain` and `config init` read the declaration. Thus they show the setting with no more code.

### The record of the setting, and `review.configured@27` (R1, R19, TD2)

The record of the settings gets version 14. It is version 13 with one more name, `publish.form`. `src/checkpoint/events.ts` gets a frozen copy of the names and of the 2 values. `review.configured` gets version 27, which is version 26 with the record of the settings at version 14. Its reducer in `src/checkpoint/review-fold.ts` applies each rule of version 26.

In `src/config/record.ts`, the type `SettingsRecordVersion` gets the value 14. The table `addedNames` gets an entry for version 14, and a new function, `settingsRecordV14Of`, makes the record. `settingsRecordVersion` gives 14 for a record that has the name `publish.form`.

In `src/review/controller.ts`, the code that configures a run of a pull request builds version 27 in place of version 26. Each check of `configure.version === 26` there then tests version 27. A run with no pull request stays at version 25, and it records no value of the setting.

A new function, `recordedFormOf`, is in `src/checkpoint/settings-state.ts`. It is not next to `recordedMinorOf` in `publish-fold.ts`, because `review-fold.ts` needs it, and `publish-fold.ts` imports `review-fold.ts`. It returns the recorded value with its layer, or null for a run whose record has no value. `publish`, the reducers, the task of the writer and the script read the setting only with this function.

### The version of the answer (R2, R13, TD3)

The type `ExplanationVersion` gets the value 6. `explanationVersionOf` gives 6 for a run at `review.configured@27` whose recorded form is `requests`. It gives 5 for a run at version 27 whose recorded form is `report`, as it does for a run at version 26.

Thus the writer of a run with `report` gets the task and the schema of version 5. No file under `roles/` changes, so its role prompt has the same bytes (R2). The line of the log that gives the version of the answer reads it from `explanationVersionOf`.

`explanationVersionOf` takes 4 fields of the state before this change. It gets the configuration too, because the recorded form is there. These places name the versions 4 and 5, and each gets version 6:

- `writesReview`, `OlderVersion`, `writtenExplanationRecord` and the test of the dropped parts in `src/review/explanation.ts`
- `frozenWrittenAnswerOf` and `keptAnyWritten` in the same file, which read the frozen answer and find if the merge kept a part
- `versionHasRisk` and `explanationConfiguredAt` in `src/checkpoint/review-fold.ts`
- `returnLines` in `src/review/writer-task.ts`
- the flag `--version` of `scripts/replay-writer.ts`.

### The answer of version 6 (R6, R8, R9, R11, R13, TD12)

`writerOutputSchemaV6` in `src/review/schemas.ts` is the schema of version 5 with one more part, `short`. Table 1 gives its fields. The schema gives no limit to a length, as the schema of version 5 gives none.

Table 1. The fields of the part `short`.

| Field | What it holds | Requirement |
|---|---|---|
| `change` | The change, in one or two sentences | R6 |
| `look` | A list of places to look. An item has `path`, `name`, `text` and `condition`. The name is a name from the code, or null. The condition is `public-interface`, `wide-effect` or null | R8 |
| `risk` | One sentence for each fact not confirmed of the risk, in the order of the record | R10 |
| `findings` | One entry for each finding that the review asks about | R11 |
| `accepted` | One entry for each finding of the exception of R9, with `id` and `text` | R9 |

An entry of `findings` has the fields `id`, `title`, `problem`, `unconfirmed`, `fix` and `ask`. The field `unconfirmed` is a text for a finding with the verdict `PLAUSIBLE` whose verifier recorded a reason, and null for each other finding. This is the test of `decisionFactsOf` in `src/review/explanation.ts`.

The field `fix` has `request`, `done`, `departure` and `choice`. The field `departure` is null for a fix that departs from no written rule. The field `choice` is null for a fix with no open choice, by the test of `choicesShown` that `needOf` uses. It gives each open choice, because a finding can have more than one.

The field `ask` has `question`, `options` and `recommendation`, and an option has `number`, `means`, `cost` and `rule`. Exactly one of `fix` and `ask` is not null, as in version 5.

The field `done` completes the text "Close this thread when" in English. The full sentence is an instruction, so the limit of the field is 16 words. In Korean it is a full sentence, because it follows a colon.

`src/review/explanation.ts` gets the frozen shape of the answer of version 6, as it has one for each earlier version.

### The task of the writer (R13, R14, TD4)

`writerTask` builds the task of version 6 as the task of version 5 with 2 changes. A new section, "The short form of the review", follows the section of the findings. The last line names the 9 parts that the role prompt defines, and then the part `short`, which the task defines.

A new function, `shortAsks`, builds the section, as `riskAsks` builds the section of the risk. The section says these things:

- The review on the pull request shows only the part `short`. Its reader did not run the review and does not know deep-review.
- What each field of Table 1 must say, with its limit from Table 6 of the requirements.
- The findings that get an entry of `findings`, and the findings that get an entry of `accepted`, each by its id.
- The conditions of principle 8 that are true for the run. Each of them needs one item of `look`.
- The rules of the language of R14 for the language of the review, and the names of Table 7 of the requirements.
- The engine counts the limits and the rules, and the record keeps each failure.
- The sentences of the role prompt that do not apply to `short`, and that they stay correct for the 9 other parts. They are the 4 statements below.

The role prompt makes 4 statements that the section replaces for `short`:

- A text that a reader understands comes before a short text. For `short`, the limits apply first.
- The size of a text is a guide, and no check limits its length.
- The engine does not judge how the writer wrote a text.
- The review on the pull request shows the 9 parts in their order.

The text of the section is a prompt. A test holds its exact sentences, as `test/roles/repository.test.ts` holds sentences of the role prompts. The lists of the words and of the names come from the module of the check of the language. Thus the task and the check cannot differ.

### The check of the language (R14, TD7)

A new module, `src/review/language-rules.ts`, exports the function of the check, `languageFailures`. The function takes a text, the language of the review and the limits of the text, and it returns the failures. Each failure names one rule. Table 2 gives the rules.

Table 2. The rules that code counts.

| Rule | What fails | Languages |
|---|---|---|
| `length` | The text has more characters than its limit. | English, Korean |
| `sentences` | The text has more sentences than its limit. | English, Korean |
| `sentence-length` | A sentence has more than 25 words in English, or more than 20 word units in Korean. For the field `request`, the limit in English is 20, and for the field `done` it is 16. | English, Korean |
| `word` | The text has "may", "might", "should", "shall", "would" or "could". | English |
| `semicolon` | The text has a semicolon, or the full-width semicolon ； of Japanese and Chinese. | English, Korean |
| `contraction` | The text has a contraction, such as "don't". | English |
| `name` | The text has a name of the list below Table 7 of the requirements. | English, Korean |

Before it counts, the function replaces each code span with one word. Thus an identifier or a path adds one word to a sentence, and a word in a code span fails no rule. A sentence ends at a period, a question mark or an exclamation mark that is before a space or at the end of the text. A word is a run of characters between spaces. A line break also ends a sentence. A period, a question mark or an exclamation mark before a bracket, a quotation mark or `**` ends a sentence too. One or more of the full-width stops 。 ！ ？ ． end a sentence in each language, with no space after them. The closing marks that follow the end of a sentence are part of that sentence.

The rule `length` counts the characters of the full text, with its code spans. The rule `contraction` finds a word that ends in "n't", "'re", "'ll", "'ve" or "'d", and the word "I'm". It also finds "'s" after a word that has no possessive with "'s": "it", "that", "there", "let", "what", "who", "here", "where", "how", "he" and "she". It does not find a possessive, such as "the author's".

A language for which the module has no list gets the rules `length`, `sentences` and `semicolon` only. The module also exports `primarySubtag`, which gives the primary subtag of a language tag, such as `ko` for `ko-KR`. The check, the task of the writer and the fixed words of the form `requests` read the language with it.

### The checks of the short texts (R13, TD5, TD6)

`src/review/explanation-checks.ts` gets a check of the part `short`. The part has 5 kinds of piece, and each piece passes or fails alone: `short-change`, `short-look`, `short-risk`, one `short-finding` for each finding, and one `short-accepted` for each finding of the exception. The list `explanationParts` in `src/review/vocabulary.ts` gets these 5 names.

A piece can fail in 2 ways. The first is a failure of a fact, which is the kind of failure that the checks of version 5 give. Table 3 gives these failures. The second is a failure of the language: a failure of Table 2, with the limits of Table 6 of the requirements.

Table 3. The failures of a fact in the part `short`.

| Piece | What fails |
|---|---|
| Each piece | A text is empty, or it has an escaped line break. A text has the word `CONFIRMED`, `PLAUSIBLE` or `REFUTED` in upper case outside a code span. |
| `short-change` | The text names an id of a candidate of the run. |
| `short-look` | The list has more than 3 items. The head has no file at a `path`, and the change removes none there. An item has a condition that is not true for the run. A true condition has no item. Two items have the same condition. |
| `short-risk` | The number of the sentences is not the number of the facts not confirmed of the assessment. |
| `short-finding` | A finding that the review asks about has no entry. `fix` and `ask` do not follow the decision. `unconfirmed` does not follow the test of version 5. `departure` does not follow the decision. `choice` does not follow the open choices of the finding. The numbers of the options are not the numbers of the record. |
| `short-accepted` | A finding of the exception has no entry, or an entry names a different finding. |

The answer of version 5 has the field `unexplained` for a finding and for a condition. When the same answer gives it, the finding has no entry in `short.findings`, and the condition has no item in `short.look`. Neither is a failure.

An entry of `findings` that names no finding that the review asks about is a stray entry. The engine does not keep it, and it costs no piece, as in version 5.

A failure of a fact follows the rules of version 5. The engine takes a piece from the first answer that passed it. When no answer passed it and the unit has an attempt left, the engine refuses the answer, and the next writer receives the failures. On the last attempt, the engine drops the piece.

A failure of the language has no effect on the merge. A piece with only such failures passes. `mergeWrittenAnswers` in `src/review/explanation.ts` takes it, and `refuseOnFailure` does not see it. The engine counts the failures of the kept pieces after the merge, and it records them. `droppedExplanation`, which records the kept pieces when no writer completed the unit, records their failures too.

A failure in the part `short` never drops a part of version 5. A failure in a part of version 5 never drops a piece of `short`.

### The record of the answer, and `explanation.recorded@6` (R13, M5)

`explanation.recorded` gets version 6. It is version 5 with 2 changes. Its dropped parts can have the 5 new names. It also gets the field `language`, a list of the failures of the language that stay in the kept pieces. An entry gives the piece, the finding when the piece has one, the field of Table 1 and the rule of Table 2. An entry holds no text of the writer.

`src/checkpoint/events.ts` gets version 22 of the frozen vocabulary, because version 21 holds the lists of the change before this one. It holds the new names of the parts, the names of the fields, the names of the rules and the 2 forms. The fold holds `explanation.recorded@6` to a run whose answer has version 6. It holds `explanation.recorded@5` to each other run at `review.configured@27`.

M5 reads the field `language` of each run.

### The texts that the form reads (R13)

A new module, `src/review/requests-view.ts`, gives the short texts of a review from the folded state: the texts of the review, and the texts of each finding by its id. It gives null for a piece that the record does not have. That is the case when the engine dropped the piece, when the writer gave no answer, or when the answer has version 5.

The form `requests` reads a text in this order. First it takes the short text. When the piece is absent, it takes the text of version 5 that R6 and R13 name. When that text is also absent, it takes the recorded words of the run that the form `report` gives in that case. The label of these words comes from the table of the form `requests`, because the labels of the form `report` name the workers.

This order also makes the form `requests` possible for an answer of version 5. The form then shows the texts of version 5 in the layout of R3 and R11. The script of R20 refuses that case, because such a review does not have the short texts that the comparison is about.

### The test of the exception of R9 (R9, TD9)

A new function, `acceptedByTheChange`, tests one ranked finding with its decision. It reads the state of the run and not the view, because the places come before the view. It returns true when 4 things are true:

- The severity is critical or major.
- The decision is `leave`.
- The reason of the decision is `intended`, a value of `leaveReasons`.
- One settled choice of the decision has the step `intent`, a value of `settleSteps`.

The step `intent` says that the stated intent of the change settled the choice. The task of the writer, the places and the form call this one function. The second check of the ledger has the same test in code of its own.

### The places (R9, R12, R17, TD10)

`placeFindings` gets a fourth parameter, the form. With `report`, it gives each place as before this change. With `requests`, it reads the demand of each finding 2 times: as decided, and as it stands at the post. `demandOf` in `src/checkpoint/demand-state.ts` gives both. Table 4 gives the places.

Table 4. The places of the form `requests`.

| What the finding asks as decided | What it asks at the post | Place | Reason |
|---|---|---|---|
| Nothing | Nothing, and `acceptedByTheChange` is true | `body` | `left` |
| Nothing | Nothing, and `acceptedByTheChange` is false | `not-in-the-review` | `left` |
| Nothing | Something | `body` | `left` |
| Something | Nothing | `not-in-the-review` | The reason that the diff gives |
| Something | Something | The place that the diff and the settings of the minor findings give | The reason that the diff gives |

A finding asks something at the post in 3 cases: it needs a fix of its own, its question is open, or it needs a new review. `demandAsks` in `src/checkpoint/demand-state.ts` is the one place of this rule. The places come before the view, so `placeFindings` applies the rule to the state of the run, through `asksAtThePost`. `requestOf` in `src/review/requests-view.ts` applies it to the demand that the view holds. The view also has the 3 cases as `editsNow`, `openQuestion` and `contradictedNow`, and a test makes sure that they agree with the rule.

The settings of the minor findings apply as before this change (R12). The reason of a finding is the same in the 2 forms.

`placeFindings` has 3 callers in the code of before this change. `publish` passes the recorded form. `addedLinesOf` reads only the state of the diff, and it passes `report`. The replay of the decider passes `report` too.

### The record of the places, and `publish.prepared@6` (R17, TD10)

`publish.prepared` gets version 6. It is version 5 with one more field, `form`, with a value of the frozen list of the 2 forms. The record needs no new place and no new reason.

The schema of version 6 applies the rules of version 5 to a publication with `report`. For a publication with `requests`, it also permits the place `not-in-the-review` with each reason, for a finding of each severity.

`preparedVersion` in `src/checkpoint/publish-fold.ts` gives 6 for a run at `review.configured@27`. Thus each publication of such a run records its form, with `report` too.

### The second check of the ledger (R17)

The reducer of `publish.prepared@6` checks the places with code of its own, as `requireMinorPlaces` does before this change. It reads the severity, the decision, the settings, the answers and the origins from the run. It does not read the reason in the event, and it does not call `placeFindings` or `acceptedByTheChange`. Thus a defect in the places cannot record a review that leaves out a critical fix. A run that continued into its fix pass is an exception, and the text below the 4 facts gives it.

The reducer refuses a publication in 5 cases:

- The run is not at `review.configured@27`, or the field `form` is not the value that `recordedFormOf` gives.
- The form is `report`, and a finding has a place that version 5 refuses.
- The form is `requests`, and a finding has the place `not-in-the-review`, but no fact of the run permits it.
- The form is `requests`, and a finding of the exception of R9 has a place other than `body`.
- The form is `requests`, and a finding with the decision `leave` has the place `line` or `minor-list`.

One of 4 facts permits the place `not-in-the-review`:

- The decision is `leave`. If its reason is `outside-change-not-regression`, no person recorded the origin `introduced` or `worsened` in this run.
- The recorded setting `findings.existing.*` for the severity is not `act`, the origin of the finding is `existing`, and no person answered it. Also, its fix removes no superseded finding for which one of these 3 conditions is false.
- A person answered the question with an option that keeps the code.
- The finding is minor, and the rules of `requireMinorPlaces` for the value `counted` permit it.

`publish` reads a run that continued into its fix pass as it stood before that point, but the reducer reads the run as it is. A person can record an answer or an origin between the 2. Thus, in such a run, the reducer reads no answer and no origin. The first fact is then only the decision `leave`. The second is only the setting, and the third is only the decision `ask`.

In such a run, the check protects a critical fix only with the setting `act`. It does not protect an open question or a finding that a person brought back.

Version 6 keeps each rule of version 5 about the approval. Three places in `src/checkpoint/publish-fold.ts` name the versions, and each gets version 6:

- `frozenLimits` gives the limits of `approvalLimitsV2`.
- `publishPrepared` calls `requireLeftBySettings`.
- `publishPrepared` compares the version of the event with the version that `preparedVersion` gives for the run. `preparedVersion` is the one place that ties the configuration of a run to a version, and `publish` reads it too.

The reducer also refuses `publish.prepared@5` in a run at version 27, and version 6 in a run before version 27. For each other place, it applies the rules of the settings of the minor findings, as `requireMinorPlaces` does before this change.

### The words (R15, TD8)

A new module, `src/review/requests-words.ts`, holds the fixed words of the form `requests`. It has one type with the keys of Table 8 of the requirements, one table in English and one table in Korean. A key that the work adds later goes into Table 8 too, so that the author can read its Korean text. A function gives the table for the language of the review, with the same rule for a different language as `pullRequestWords` has.

Three lists come from `src/review/pull-request-words.ts`: the names of the files that set a setting, the causes of a related repository, and the causes of guidelines not read. The test of the language reads them too. The cause `failed` names a worker, and the form does not use it, because Table 8 has a line for that case.

The naming of a finding by its id in a text of a worker comes from that file too. The form changes only the name of a refuted candidate, because Table 7 does not permit the word "refuted" and the form has no list of these candidates. `requestsNaming` puts the name of Table 8 in its place, also when the text says "the refuted candidate" before the id. It does so only when "refuted" describes the candidate, and it keeps the verb in a text such as "the check that refuted DESIGN-1". It does not find each form of these words: "the refuted candidates" before 2 ids, or an adverb before "refuted", stays as the worker wrote it. The form `report` keeps its name.

A test applies the check of the language to each fixed word of the 2 tables. Before the check, it puts a sample value in the place of each value in braces.

### The form: the body (R3 to R10)

A new module, `src/review/requests-form.ts`, exports `requestsForm`. It has the input type of `pullRequestForm`, and an output with the same fields. It calls `formViewOf` for the view, and it builds the 9 parts of R3 in their order.

The heading and the count lines (R4) come from the view and from the demand at the post (`demandAsks`, `editsNow`, `openQuestion` and `needOf`). They do not use `decisionCountsOf`, which counts the demand as decided. They are the number of the ranked findings, the findings that the review asks about by decision and severity, and what each of them needs. For each setting that left findings, the demand of a finding names the setting, and the form counts the findings by that name. The form writes the lines of the value `counted` with its own words. It counts only the minor findings that ask something at the post and have the place `not-in-the-review`.

The approval lines (R5) come from the approval decision of the input, as in the form `report`. The form builds them with the words of the new table, and it adds no fold.

The change (R6) and the places to look (R8) come from the piece `short-change` and the piece `short-look`. The grade line reads the recorded assessment and the grade of a person, as the status table of the form `report` does.

"To do" (R7) reads `needOf` for each finding that the review asks about. The value of `needOf` gives the kind of the request, and the value `nothing` gives a fix. The heading reads the same kinds. The 2 paragraphs below the list and the line of the checks read the field `fixPass` of the input. For the value `continued`, they give the words of Table 8 of the requirements for a run that continued into its fix pass. The paragraph about how to answer gives the command that the form `report` gives.

"What this review did not examine" (R10) reads the gaps of the brief of the run as data, and then the piece `short-risk`. The brief has one gap for each group of candidates that no verifier examined. The form joins them into one gap that names each finding one time. The brief and the form `report` keep one gap for each group.

The last part gives the last line, the line of the related repositories and the marker of the publication. The 2 forms use the same function for the marker. The line of the related repositories gives the same facts as in the form `report`, with the words of the new table.

The form cleans each text of a worker with the functions that the form `report` uses, and it returns the secrets that it removed.

### The form: the line comment (R11, R12)

`requestsForm` makes one comment for each finding with the place `line`. A function gives the parts of a finding in the order of R11, and 3 places use it: a line comment, the part "Findings with no line comment", and the list of the minor findings. The 2 places in the body also get the link to the code.

The words for how deep-review checked a finding (Table 5 of the requirements) come from 3 facts of the record: if a verifier examined the finding, the verdict, and its basis. The form reads the first fact first, because a finding that no verifier examined also has the verdict `PLAUSIBLE`. The basis is a value of `verdictBases` in `src/review/vocabulary.ts`: `ran`, `traced` or `read`. A verdict `CONFIRMED` with the basis `ran` gives "reproduced", and with `traced` or `read` it gives "confirmed in the code". With no recorded basis, it gives "confirmed".

The second line, the request and the condition depend on what a person recorded. The form reads them with `needLineOf` in `src/review/pull-request-view.ts`, as the form `report` does. Code gives the request and the condition of R11 in place of the texts of the writer in 2 cases. The first is the key `answerEdits`. The second is a fix that a person rejected: the key `rejected`, or the key `choice` with the value `rejected` in the field `departure`.

For the key `choice` with a value in `departure`, the second line gives the result of that review and then the need for the choice. The text of an option comes from the short text of that option, and the rule comes from the recorded decision.

When the fix of a finding also removes a finding that deep-review left as `superseded`, the decision of that finding names the first finding. The form reads that name, and it adds the line of code of R11. It adds no such line after a person rejected the fix, because the decision says it of the rejected fix.

The marker of the finding ends each comment. Thus `publish` matches the comments of a review in the form `requests` as it does in the form `report`.

### The pieces that leave a long review (R16)

`src/review/requests-form.ts` has its own type of a step and its own order: the steps of R16 and then the shortest form. It calls `firstFit`, which takes only the number of the steps and the size of a text. The type `FitStep` of the form `report` does not change, because a new piece there needs a word in each table of that form. The form has its own notice of the pieces that left.

The output type of `pullRequestForm` names the pieces that left a body and a comment. The 2 forms get one output type each for these pieces, and `leftOutLines` in `src/review/publish.ts` prints both.

A line comment has 4 forms, from the longest to the shortest: the full comment, the comment with no paragraph "Not confirmed.", the comment with no problem, and the shortest comment.

The shortest body and the shortest comment have no text of a model and no text whose length a run decides. Thus they always fit, as the shortest forms of the form `report` do. This keeps the rule of the review that always posts.

### `publish`, the dry run and the log (R2, R18)

In `src/review/publish.ts`, the function that makes the form reads `recordedFormOf`. It calls `requestsForm` for `requests`. It calls `pullRequestForm` for `report` and for a run with no recorded value. It gives the form to `placeFindings` and to the event `publish.prepared@6`.

`dryRunLines` prints one more line with the value of `publish.form` and its layer, next to the lines of the settings of the minor findings. The line of the log that says what `publish` posts names the form.

Three readers in the code give the place `not-in-the-review` its meaning of before this change, a minor finding with `counted`:

- `placeWords` names the setting of the minor findings for the place, and `minorSettingWords` throws for a finding with the decision `leave`.
- `minorLogLines` counts each finding with the place.
- The type `FindingPlacement` does not permit the place with the reason `left`.

With `requests`, the first 2 apply that meaning only to a minor finding that asks something at the post. For each other finding with the place, the dry run says that the review asks nothing about it. For a finding with the place `body` and the reason `left`, the dry run says why it is there. The change accepts its result, or a person brought it back. `notShownOf` is a reader too, but only the form `report` calls it.

The replay of the decider in `src/replay/decider.ts` keeps the form `report`. Its lines name the recorded form too. When that form is `requests`, one more line says that the text has the form `report` and that the run would post the form `requests`.

### An older run and an older engine (R19)

A run before `review.configured@27` has no value of the setting. `recordedFormOf` gives null, `publish` posts the form `report`, and the publication stays at the version of that run.

An engine before this change does not know the name `publish.form`. It refuses the file of the repository and the file of `--config` with that name, and it ignores the name in the file of the operator and in the file of the clone. It stops at an event of a version that it does not know.

### The script (R20, TD11)

`scripts/form-of.ts` and `src/replay/form-of.ts` add `npm run form-of`:

```sh
npm run form-of -- --checkpoint <dir> --run <id> --form <report|requests> [--tree <dir>] [--answer <file>] [--output <dir>]
```

The script reads a copy of the ledger. It reads the run as `publish` read it for the posted publication, with the function that `place-of` uses for that purpose. It reads the files of the change from the patch that the run froze, with `capturedFiles` in `src/review/patch-files.ts`, as the replay of the decider does. It then calls `placeFindings` with these files, the recorded values of the settings of the minor findings and the given form. In the recorded form, it compares the places with the recorded places, and it prints each difference.

It gives the form the approval decision and the version of the engine of the recorded publication. It reads the commits of the change with git from the clone that `--tree` names. With no `--tree`, a commit in the reason of the core is code with no link in the form `report`, and the script says so. The form `requests` does not show that reason, so the script says nothing about it for that form.

The script prints the recorded form and the given form. It then prints 2 counts for the body and for each line comment: the characters, and the characters in view. A character is in view when it is not inside a `<details>` element. After the counts, it prints the body and each comment. With `--output`, it writes each of them to a file in an empty directory and does not print them.

When the given form is the recorded form, the script also compares its text with the recorded text of the post. It prints one of 3 results: the 2 texts are the same, the 2 texts differ only in the marks of local paths, or the first difference. The second result occurs because the script does not know the paths of the machine that posted (TD11).

For the form `requests`, the script needs an answer of version 6. A run with `requests` has one in its record, but not when its writer gave no usable answer. In that case, the script gives the review as it was posted, and it compares that review with the post. When the person gives `--answer` for such a run, the script reads the file and compares nothing, because the post did not use that answer. For a run with `report`, the person gives `--answer` with the file of the kept answer that `npm run replay-writer` wrote at version 6. The form `requests` then reads each text of the writer from that file. The form `report` always reads the recorded answer.

The script refuses these cases:

- The form is `requests`, the run did not record that form, and the person gives no `--answer`.
- The form is `requests`, and the run was configured for version 4 or earlier of the answer. The replay of the writer cannot give such a run an answer of version 6 (`replayVersionsOf` in `src/replay/writer.ts`), so the script gives only the form `report` for it, also with `--answer`.
- The person gives `--answer`, and the form does not read the file.
- The file of the facts of the replay, `facts.json` in the directory of the kept answer, names a different run.
- The kept answer names a finding that the run did not rank, in its findings, in `short.findings` or in `short.accepted`. When there is no `facts.json`, this is the only check that the answer is of the run.

### The replay of the writer (R20)

`src/replay/writer.ts` accepts version 6. It builds the task of version 6 for the recorded run, and it starts one writer. Before this change, it permits only version 4 and the version of the run. It now also permits version 6 for a run whose own answer has version 5.

The replay checks the answer with the checks of version 6 and merges it as the engine does. It writes the kept answer to a second file, `kept-answer.json`, in the shape that the ledger of a run freezes. Its file of facts gets the failures of the language.

### The golden fixture

The new versions change the identity of the checkpoint, so the golden test fails until a new fixture exists. `scripts/golden-checkpoint.ts` gets one more run at `review.configured@27`. The file of the repository of that run sets `requests`.

The run has an `explanation.recorded@6` record with one failure of the language and one dropped piece. Its findings include a major fix on the diff, a question and a minor fix. They also include a finding of the exception of R9 and a finding that deep-review left as `settled`. Its publication has a `publish.prepared@6` record with the form `requests` and with the places `line`, `body` and `not-in-the-review`.

The work needs 2 fixtures, because 2 commits add versions of events. `schema-1-33` has the first run at `review.configured@27`, with the form `report`. `schema-1-34` has that run and the run with the form `requests`. `npm run golden -- --output test/fixtures/checkpoints/schema-1-34` writes the second one. The fixtures up to `schema-1-33` stay, and the current engine continues to open and fold each of them.

### The README (R21)

The section "Posting the review" of the README gets the paragraphs of R21, with Table 3 of the requirements and the rules of R14. A new subsection next to "The minor findings in the review" has a table with the values and the default. The paragraph of the section "Configuration" that lists the repository-first settings gets the name `publish.form`. The list of the scripts that read a recorded run gets the usage line of `npm run form-of`.

### The new vision note (R23)

The change adds 2 files under `docs/`: the note with the date of its text, and its Korean copy. Each is a copy of the note of 2026-12-20 with the changes N1 to N10 of the requirements. The files of the note of 2026-12-20 do not change.

The new note uses the 4 figures of the note of 2026-12-20 by their paths, because no figure changes (TD13). `AGENTS.md` names the new note in the 2 places that name the latest note.

### The steps of the work

1. The list of the forms, the setting and its description, with their tests.
2. The frozen lists, the record of the settings at version 14, `review.configured@27`, `recordedFormOf`, and `publish.prepared@6` with the form `report` for each run.
3. The check of the language, with its tests.
4. The answer of version 6: the schema, the task, the checks, the merge and `explanation.recorded@6`. The golden fixture gets its new run.
5. The form `requests`: the words, the view of the short texts, the body and the line comment. Also the places, the order of the pieces and the second check of the ledger.
6. `publish` selects the form. The dry run and the log name it.
7. The script, the replay of the writer at version 6, and the README.
8. `npm run build`, and then `npm run check`, `npm run verify` and `npm run test:contract`.
9. The new vision note and the 2 edits of `AGENTS.md`.
10. The acceptance runs of R24, after the author approves their cost.

The list gives an order of the work and not the commits. Each commit must pass `npm run check`. Thus a commit that adds a version of an event also contains a golden fixture. The work can need more than one fixture, and each takes the next serial.

Until step 6, the schema of the setting accepts only the value `report`. Thus no run records `requests` before the form exists.

The contract test is a part of step 8, because the change adds versions of events that a resumed run appends.

## Technical Decisions

### TD1: The form `requests` is a module of its own, and one function selects the form

The 2 forms share the view, the places, the markers, the functions that clean a text and the fit. They share no layout and almost no word. Thus `requestsForm` is in its own module with its own table of words.

Rejected: branches by the form inside `pull-request-form.ts`. That file has about 2,400 lines, and each branch is a place where a change to one form can change the other. At the end of the experiment, the removal of a form is then an edit of many functions. With 2 modules, the removal of the form `requests` is the removal of its modules and its table.

The removal of the form `report` needs one more step first, because the form `requests` calls helpers of `pull-request-form.ts` (NG1). That step moves the shared helpers out of this file: the cleaning of a text, the links, the limit of the length and the reading of the approval. It also moves the lists of words that the form `requests` takes from `pull-request-words.ts`. This change does not do that step, because the decision about which form leaves comes after the experiment.

### TD2: Each new run of a pull request uses the new versions, and the numbers are the next free numbers

The record of the settings gets version 14, `review.configured` gets version 27, and `publish.prepared` gets version 6. Each new run of a pull request uses them, with the value `report` too. The engine then has one path for a new run, and the record of each new publication says its form.

This is the rule of the proposal of the minor findings in the posted review for its versions. If a different change takes one of these numbers first, this change takes the next free number.

### TD3: Only a run with `requests` has an answer of version 6

A run with `report` keeps version 5: the same task, the same schema and the same checks. The form `report` of this engine is then the base of the comparison, and R2 holds for the writer too.

Rejected: version 6 for each new run, with an empty part `short` for `report`. The task and the schema of each run with `report` then change, and a difference in the form `report` can come from this change.

### TD4: The task gives the instructions of the short texts, and no file under `roles/` changes

The role prompt of the writer says that the answer has 9 parts. The task of version 6 says that it asks for one more part, and it defines that part. It also names the statements of the role prompt that do not apply to that part.

Rejected: a new fragment in the role `writer`. Each run with `report` then gets a different role prompt, and R2 does not hold. The earlier versions of the answer changed the role prompt for each run. This change cannot, because one form is the base of a comparison.

Rejected: a new role for the writer of a run with `requests`. A role has an entry in the list of the roles and in the frozen vocabulary. It also has an entry in the role policy, with its tier, its effort, its budget and its timeout. The experiment does not need a second set of those values.

The instructions leave with the form `requests` or move to the role prompt, after the decision of R22.

### TD5: One writer gives the texts of the 2 forms in one answer

The answer of version 6 holds the parts of version 5 and the part `short`. One worker reads the change one time. This follows PD14 of the requirements.

Rejected: a second unit of the phase with a second worker for the short texts. The form `report` of a run with `requests` then comes from exactly the task of a run with `report`. But the second worker reads the change again, the phase gets a second set of attempts, and the record needs a new kind of event.

This design accepts one result of the decision. The texts of version 5 in a run with `requests` come from a longer task. Thus they can differ from the texts of a run with `report`. The measure M1 compares 2 forms of one record, and that comparison stays correct.

### TD6: The engine records a failure of the language and does not refuse the answer

PD16 of the requirements says that such a failure removes no text and starts no second writer. Thus the check of the language runs on the kept pieces, after the merge. The merge and the attempts of the unit stay as they are for version 5.

Rejected: a refused answer for a failure of the language when the unit has an attempt left. `degradesOnNextFailure` in `src/review/steps.ts` is false after an interruption. The engine then refuses the second answer for one long sentence, the unit has no attempt left, and the phase blocks with `worker-failed`.

### TD7: The check of the language counts, and its lists are in one module

A count is the same for each run, and a test can hold it. A check that parses a sentence needs a parser for 2 languages, and it gives more wrong failures.

The check gives a wrong failure in known cases. An abbreviation with a period, such as "e.g.", ends a sentence for the check. A quotation from the change can contain one of the 6 words. The instructions tell the writer to put a quotation in a code span, and the check does not read a code span.

The check does not find the rules of NG4. For those rules, the proposal depends on the instructions and on a person who reads the acceptance runs.

### TD8: The words of the form `requests` are a table of their own

The table of the form `report` has about 270 keys for each language. The form `requests` needs about 110, and its Korean words for a pull request, a merge and a comment differ (PD10). A table of its own keeps the 2 sets apart, and the test of the language reads each of its words.

Rejected: more keys in the table of the form `report`. The test of the language then needs a list of the keys that it reads. The removal of a form is then an edit of that table.

### TD9: The test of the exception reads 4 facts of the record

The record has the severity, the decision, the reason and the step of each settled choice. It does not say if the change itself wrote the text of a step `contract`. This design uses the facts that the record has, as PD15 of the requirements decides.

On 2026-12-22 the author decided to keep this test. A different test is outside this change (NG12 of the requirements). One function holds the test for the engine, and the reducer holds it a second time. A later change that replaces the test edits these 2 places, and the frozen one gets a new version of the event.

### TD10: The record of a publication gets the form, and the places keep their lists

A finding that the form `requests` does not show has the place `not-in-the-review`, which the record has from the settings of the minor findings. Its reason stays the reason that the form `report` gives. Thus the record needs no new value.

The place then has 2 causes in a run with `requests`: the value `counted`, or a finding that asks nothing. A reader of the place separates them by the demand of the finding and not by the reason.

The field `form` is necessary, because the same places can come from 2 forms. A review with `report`, with `counted` and with no left finding has the places of a review with `requests`. The second check needs the form to know which rules apply.

### TD11: The script builds a form from the record, and it compares the recorded form with the post

The script does not start a worker and does not read GitHub, as `place-of` does not. It reads the same record as `publish` read, so its text of the recorded form must be the text of the post.

The comparison with the recorded text of the post is the check of part 6 of the acceptance runs. It also shows a difference that the record cannot remove. One example is a file whose patch GitHub did not give to `publish`, but which the run froze. The section "Verification" names each such difference.

A second example is the marks of local paths. The form writes a mark such as `<git>`, `<checkpoint>` or `<engine>` in the place of a path of the machine that posted, and the record does not hold these paths. Thus the comparison reads each of these marks as the same mark. When the 2 texts have the same mark in one place, it also compares the paths after that mark. One case can still show as a difference: a path of an engine that is inside the worktree, which the script gives as a path of the worktree.

### TD12: The limits of the short texts are not in the schema

The launcher refuses a full answer that fails its schema. A limit in the schema then makes one long sentence a failure of each part of the answer. The limits are in the check of the language, where a failure drops no piece.

The number of the items of `look` is a failure of a fact and not a limit of the schema, for the same reason.

### TD13: The new vision note uses the figures of the note of 2026-12-20

N10 of the requirements changes the caption of Figure 2 and no figure. A copy of the 8 files of the figures adds files with the same content. The new note thus names the files of 2026-12-20. A later note that changes a figure adds a file with its own date.

## Open Questions

This design has no open question, and the requirements have none. On 2026-12-22 the author answered each question of the requirements. A run with `requests` records the texts of the 2 forms (TD5). The test of the exception of R9 stays as written (TD9). The pull request of this change holds the new vision note, which is step 9 of the work.

## Test Strategy

### R1, R18 and R19: The setting, its record and an older run

The tests of the settings make sure that each layer accepts the 2 values and refuses a different value. They also make sure that `config explain` prints the description. A test configures a run of a pull request with each value. It reads the value and its layer with `recordedFormOf` from `review.configured@27`. A second test configures a run with no pull request, and it makes sure that the record has no value of the setting.

A test folds a ledger with `review.configured@26`. It makes sure that `recordedFormOf` returns null and that the publications of the run stay at version 5. Each older golden fixture continues to fold.

A test of the dry run makes sure that the output names the setting, its value and its layer, for each value. Its state has a finding that deep-review left and a major finding that a setting left, together with the value `counted`.

### R2: The bytes with `report`

One test builds the task of the writer for a run at version 26 and for the same run at version 27 with `report`. It makes sure that the 2 tasks have the same bytes. A second test builds the review of one state at version 26 and at version 27 with `report`. It makes sure that the body and each line comment have the same bytes.

No test of the form `report` under `test/review/` changes its expected output. These 2 tests run in one engine, so they do not find a change that alters the form for each version. Part 6 of R24 compares with the engine before this change.

### R3 to R10: The body

The tests of the body use one state for each case. They make sure of the order of the 9 parts, and that a part with no content is absent with its heading. For each kind of request of R4, a test makes sure of the conclusion and of the count lines in the 2 languages. A test makes sure that the body names no command of the report.

The tests of the body and of the comment also use a state for each record of a person before the post. The states are a question with an answer that edits the code, and one with an answer that keeps it. They are also an accepted fix and a rejected fix against a written rule, each with and without an open choice. One more is an origin that brings a finding back. The last is an origin with which a setting leaves a finding.

For each, the test makes sure of the counts, the place, the request and the condition. A test uses a run that continued into its fix pass, and it makes sure that no text claims a result of that pass.

The tests of "To do" make sure of the order of R7 and of the 2 paragraphs. They also make sure of the line of the minor fixes, for each value of the settings of the minor findings. The tests of "Where an engineer must look" make sure of the grade line in its 5 cases. They also make sure of the limit of 3 items, and of the case with no item of the writer.

A test of the approval makes sure of the lines of R5 for each policy, and that the body has no fold of the conditions.

### R9: The exception

A test of `acceptedByTheChange` uses one finding for each row of Table 4 of the requirements. It makes sure that only the fourth row gives true, and only for a critical or major finding. A test of the body makes sure that such a finding has its line, and that each other left finding has no text.

### R11 and R12: The line comment and the minor findings

The tests of the comment make sure of the order of the parts for a fix, a fix against a written rule and a question. They make sure of the 5 words of Table 5 of the requirements, and of the line about a finding that the fix removes. They make sure that the comment has no verdict word of the record, no case and no diagram. They make sure that it has no line with the identifier of the run.

A test places the findings of one state with each pair of values of the settings of the minor findings and with `requests`. It makes sure of the place of each finding, and that the list holds a finding in the short form.

### R13: The answer of version 6

The tests of the schema make sure that version 6 accepts an answer with the part `short` and refuses an answer with no such part. The tests of the task make sure that the section of the short form is in the task of version 6 only. They also hold its sentences.

The tests of the checks use one answer for each failure of Table 3. The tests of the merge make sure of 2 things. A failure of a fact refuses the answer on the first attempt and drops the piece on the last. A failure of the language does neither, also after an interruption of the first writer. A test makes sure that `explanation.recorded@6` holds the failures of the language of the kept pieces.

The tests of the form make sure of the order of the texts: the short text, then the text of version 5, then the fixed text of code.

### R14 and R15: The language and the words

The tests of the check use one text for each rule of Table 2, in English and in Korean. They make sure that a code span fails no rule and counts as one word. One test applies the check to each fixed word of the 2 tables, and it must give no failure. A second test renders a full body and a comment for each text that takes the place of a short text. It also uses the notice of R16 and the lines of `counted`. It removes the recorded words of the run and applies the check to the rest.

A test compares the keys of the English table and of the Korean table. A test makes sure that no Korean word of the form has 풀 리퀘스트, 병합 or 댓글.

### R16: A review that is too long

The tests of the fit build a state whose body is too long. They make sure of the order of the 4 steps and of the shortest form. A test of the comment makes sure of its 4 forms. One test uses a title of 70,000 characters, and it makes sure that the body and the comment fit.

### R17: The record

The tests of the events make sure that `publish.prepared@6` accepts each place that the form permits. They make sure that the schema refuses the place `not-in-the-review` with the reason `left` for the form `report`.

The tests of the fold use one ledger for each of the 5 cases that the reducer refuses. One ledger gives a critical fix the place `not-in-the-review` with the reason `left`, and the reducer must refuse it. A test posts an approval at version 6 for each approving policy. A test uses a run that continued, with an answer after that point.

The reducer must accept a left finding with the reason `settled` and the origin `introduced`. It must refuse a finding that a setting leaves and that a person then answered with an edit. They also make sure that the fold refuses version 5 in a run at version 27, and version 6 in a run at version 26.

The golden test folds the new run of the fixture `schema-1-34`.

### R20: The script

A test runs the script on a recorded run with `requests`, for each form. It makes sure of the counts, and that the text of the recorded form is the recorded text of the post. A test runs it on a run with `report` and makes sure that it refuses the form `requests` with no answer of version 6. A test makes sure that the script appends nothing to the ledger. One recorded run has a finding on a line that the change does not edit. A test makes sure that its text in the recorded form is the text of the post.

### R21 and R23: The documents

No test reads the README or the vision note. The review of the pull request reads the README against R21, and the new note against N1 to N10 of the requirements.

### R22 and R24: The measures and the acceptance runs

No unit test replaces a real run. The acceptance runs of R24 give the first data of M1, M5 and M6. M2, M3 and M4 need what readers do after a post. With the 3 reviews of R22, they give few data, and RK15 of the requirements names that risk.

## Verification

The checks below ran on Linux with Node 26, on the sources of the commit "docs: replace the vision note for a review that gives requests", with `dist/` built from those sources. The part "The review of the pull request" below gives what ran after them. The work has these commits, in this order:

1. "feat(config): add publish.form and record the form of each review" adds the list of the forms, the setting and its description, version 14 of the record of the settings, `review.configured@27`, `recordedFormOf`, `publish.prepared@6` and the golden fixture `schema-1-33`. The schema of the setting accepts only `report`.
2. "feat(checkpoint): hold the places of the form requests to the run" adds the rules of the reducer for the places of the form `requests`.
3. "feat(review): add the check of the language of the short texts" adds `languageFailures` and its lists.
4. "feat(review): ask the writer for the short texts of the form requests" adds version 6 of the answer: the schema, the section of the task, the checks, the merge, `explanation.recorded@6` and the golden fixture `schema-1-34`.
5. "docs(changes): name the 2 fixtures of the review that gives requests" amends this design.
6. "feat(review): add the form requests of the posted review" adds the words, the view, the body, the line comment, the places and the order in which the pieces leave.
7. "docs(changes): add the fixed words that the shortest review needs" amends Table 8 of the requirements.
8. "feat(review): post the form that the run recorded" makes the setting accept `requests`, and makes `publish`, the dry run and the log use the recorded form.
9. "test(review): share the pull request of the tests that post a review" moves the pull request of `test/review/publish.test.ts` to a helper.
10. "feat(replay): replay the writer at version 6 of its answer" changes `npm run replay-writer`.
11. "feat(replay): add npm run form-of for the 2 forms of one run" adds the script.
12. "docs(readme): describe the 2 forms of the posted review" changes the README.
13. "docs(changes): say what form-of prints and which answers it refuses" amends this design.
14. "chore(dist): rebuild the plugins for the review that gives requests" builds `dist/`.
15. "docs: replace the vision note for a review that gives requests" adds the new vision note and its Korean copy, and changes the 2 places of `AGENTS.md`.
16. "docs(changes): record the local checks of the review that gives requests" writes this section.

Each number of a version in this design was free, so the change uses the numbers of the design.

`npm run check` passed: lint, typecheck and 5517 tests. Of these tests, 5504 passed, 13 were skipped and none failed. The 13 skipped tests run only on Windows. `npm run check` also passed at each of the commits 1 to 4, 6 and 8, with 5295, 5303, 5312, 5401, 5501 and 5508 tests, 13 of them skipped each time and none failed. It passed on the sources of commit 13 too, with 5517 tests, 13 of them skipped and none failed. `npm run typecheck` and `npm run lint` passed at each of the commits 9 to 15.

`npm run test:contract` passed with 181 tests and no failure.

`npm run verify` passed: both artifacts match `dist/`. The build changes only the bundle of the engine, its hash and the version of the Codex plugin. No file under `skill/` or `roles/` changes.

The golden fixture `schema-1-33` has the run `/fixture/publish-form`, which records `report`. The fixture `schema-1-34` has that run and the run `/fixture/requests-form`, which records `requests` from the file of its repository. The second run has an `explanation.recorded@6` record with one failure of the language and one dropped piece. Its `publish.prepared@6` record gives a major fix and a question the place `line`, and it gives the finding of the exception of R9 the place `body`. A minor fix with the value `counted` and a finding with the reason `settled` have the place `not-in-the-review`. Each older fixture still opens and folds, and no older run records a form.

For R2, `test/review/explanation-v6.test.ts` compares the task of the writer of a run at version 26 with the task of the same run at version 27 with `report`, and the bytes are the same. `test/review/publish-form.test.ts` compares the body, each comment and each place of 2 such runs, for each value of the settings of the minor findings. These tests run in one engine, so they do not take the place of part 6 of R24. No test of a text that the form `report` posts changes its expected text. Some exact expectations of the dry run and of the log in `test/review/publish.test.ts` get the line that names the form (R18).

Among the other new tests, `test/checkpoint/form-fold.test.ts` appends each record that the reducer must refuse, and it folds an approval of each approving policy at `publish.prepared@6`. `test/review/language-rules.test.ts` has the texts for each rule of Table 2. `test/review/explanation-v6.test.ts` also has the task, each failure of Table 3, the merge and the rows of Table 4. `test/review/requests-body.test.ts`, `test/review/requests-comment.test.ts` and `test/review/requests-gaps.test.ts` render the parts of the review. `test/review/requests-places.test.ts` gives the places for each pair of values of the minor settings. `test/review/requests-fit.test.ts` makes a body and a comment too long, and `test/review/requests-words.test.ts` applies the check of the language to the fixed words and to rendered reviews in the 2 languages. `test/replay/form-of.test.ts` runs the script on runs that a test posted, and `test/replay/writer.test.ts` replays a writer at version 6 with a runtime that starts no model.

### The review of the pull request

deep-review reviewed the pull request of this change, [#179](https://github.com/josephjang/deep-review/pull/179), with the engine of the pull request and `publish.form=requests` (run `ae0ffdaa`). The run had 46 findings: it fixed 38, it asked one question, and it left 7. The author answered the question with the option that keeps the code, and accepted the one fix against a written rule. `publish` then posted the review in the form `requests`, with 36 line comments. A second `publish` posted nothing. The same run then made the 38 fixes. The review cost 50.91 USD, and the full run cost 76.64 USD.

A separate review of the riskier fixes found 4 more defects. Three commits correct 3 of them and one part of the fourth: "fix(review): keep the verb before the name of a refuted candidate", "fix(review): find more particles and forms of the copula" and "fix(replay): compare the paths after one mark in form-of". The part that stays is the limit on the word "refuted" that this design states.

At the head of the fixes, `npm run check` passed with 5561 tests, of which 13 were skipped and none failed. `npm run test:contract` passed with 181 tests, and `npm run verify` passed. `npm run typecheck` and `npm run lint` passed at each commit of the fixes.

### The acceptance runs

Each part of R24 ran, but for the steps of a reader: the author has not read the Korean texts of part 2 yet, and M6 has no result.

For part 1, the run above is the run in English. Table 5 gives the 2 forms of it, from `npm run form-of` (M1). The script gives the form `requests` with the same text and the same places as the post.

Table 5. The 2 forms of the review of this change.

| | `report` | `requests` |
| --- | --- | --- |
| Characters of the body | 59,994 | 6,493 |
| Characters of the body in view | 17,759 | 6,493 |
| Line comments | 37 | 36 |
| Characters of the body and the comments | 191,984 | 37,620 |
| Characters of the body and the comments in view | 68,724 | 37,620 |
| Median characters of a line comment | 3,554 | 839 |

The body does not meet the aim of 2,000 characters in view. It names 7 requests one by one, and it gives the text of 2 findings that have no line comment. Three of the 36 comments have more than 1,000 characters. The record has no failure of the language, no dropped piece and no finding that the writer did not explain (M5).

For part 6, `npm run form-of -- --form report` gave the reviews of pull requests #171, #176 and #177, which older engines posted. Each text and each place is the same as in the post.

Parts 2 to 5 used the engine of the commit "docs(changes): record the review and the first acceptance runs", on the public copy [deep-review/linkding](https://github.com/deep-review/linkding). The author approved their cost, with a limit of 60 USD. Each review used the runtime `claude` and a budget of 12 USD. Each `publish` used a token of the GitHub App of earlier acceptance runs, with the login `deep-review-reviewer[bot]`. The account `josephjang` opened each pull request, so the author of the change is not the account that posted. Pull requests 17 and 18 of the copy are new and have changes of earlier acceptance runs. Table 6 gives each run.

Table 6. The runs of parts 2 to 5.

| Run | Pull request of the copy | Settings with `requests` | Fix, ask, left | Cost |
| --- | --- | --- | --- | --- |
| 0e869234 | 3, the latest snapshot in the API | `review.language=ko` | 5, 2, 2 | 8.37 USD |
| 0fdf42d6 | 17, the domain of a bookmark in the API | `publish.minor.all=listed` | 4, 1, 1 | 5.30 USD |
| 093e55d3 | 17, the same head | `publish.minor.all=counted` | 3, 1, 1 | 4.92 USD |
| 6bd6cfab | 18, a docstring of one line | none | 3, 1, 3 | 5.61 USD |
| 27f332c3 | 1, a page of the documentation | `review.approval=minor-ok` | 1, 0, 1 | 3.70 USD |

The 5 runs cost 27.90 USD. Run 6bd6cfab was the first attempt of part 4. It found defects that the function already had, and one of them is a major question, so the policy `clean` gave no approval. No `publish` ran for it. For each other run, `publish` posted the review of the dry run, and a second `publish` posted nothing.

For part 2, [the review of run 0e869234](https://github.com/deep-review/linkding/pull/3#pullrequestreview-6476816403) is in Korean. It has 2 open questions and 3 major fixes.

For part 3, [the review of run 0fdf42d6](https://github.com/deep-review/linkding/pull/17#pullrequestreview-6476754712) has a major fix in a line comment and an open question. Its body says who can answer the question, and it gives the command of the answer.

For part 4, [the review of run 27f332c3](https://github.com/deep-review/linkding/pull/1#pullrequestreview-6476833313) is an approval on GitHub. Its body gives the policy, the account and the statement that no person read the diff. It also asks for one minor fix.

For part 5, the review of run 0fdf42d6 holds the 4 minor findings that ask something in a fold at the end of the body. [The review of run 093e55d3](https://github.com/deep-review/linkding/pull/17#pullrequestreview-6476745855) gives only the counts of 2 minor fixes and one minor question. It names the 2 settings.

Table 7 gives the 2 forms of each posted review (M1). For each one, `npm run form-of` gave the form `requests` with the same text and the same places as the post.

Table 7. The characters of the 2 forms of each posted review of parts 2 to 5.

| Run | Body in view, `report` | Body in view, `requests` | Body and comments, `report` | Body and comments, `requests` |
| --- | --- | --- | --- | --- |
| 0e869234 | 6,244 | 3,023 | 44,484 | 9,458 |
| 0fdf42d6 | 7,982 | 2,941 | 41,616 | 8,990 |
| 093e55d3 | 7,585 | 2,578 | 25,182 | 3,501 |
| 27f332c3 | 4,723 | 1,979 | 19,322 | 3,003 |

Only the body of the approval meets the aim of 2,000 characters in view.

For part 7, the check of the language read each short text again, in the answers of the run of part 1 and of the 5 runs of Table 6. These are 329 texts, and 55 of them are in Korean. No text fails a rule (M5).

These runs did not reach some cases. No posted review has a critical finding, a fix that a person rejected, a finding that the writer did not explain, a dropped piece, a part of the review that did not run, or a text that the length limit takes out. The tests cover these cases, and no real run does.
