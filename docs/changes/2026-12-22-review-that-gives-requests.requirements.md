# Product Requirements: The review that gives requests

[Technical design](2026-12-22-review-that-gives-requests.design.md)

## Summary

deep-review reviews one change to a repository. The command `deep-review publish` posts the result on the pull request as one review. The review has a body and line comments. A line comment is a comment on one line of the diff, and GitHub shows it as a thread.

Before this change, the posted review shows almost all of the record of the run. It gives each finding in full, each finding that deep-review left and each candidate that deep-review refuted. It also gives the reasons for the risk grade and the method of the review. The review of pull request #177 of this repository has 85,866 characters. It asks for 8 minor fixes, and it has no open question.

On 2026-12-22 the author named 2 problems of that form. First, a reader who must respond to the review does not need each detail of the record. That reader needs a part of the record, or a text that a model makes from it. Second, a text that shows each fact for accuracy is a load on its reader. The reader then does not find the facts that are true and important.

This proposal adds one setting, `publish.form`, with 2 values.

- With `report`, which is the default, each review is as before this change.
- With `requests`, the posted review gives requests. A request is one thing that a reader of the pull request must do or decide. The body is about one screen. A line comment gives the problem, the request and the condition that closes its thread. The review shows no other part of the record, and it gives the count of the findings.

In a run with `requests`, the writer writes short texts for the new form. Each text of the new form follows the writing rules of Simplified Technical English (ASD-STE100). In each language, the text uses the words that an engineer who speaks that language uses.

The setting is an experiment, because the author is not sure which form is better. [R22](#r22-the-experiment-has-an-end) names the measures that decide. A later proposal then removes the form that the author does not select.

The vision note of 2026-12-20 does not permit the form `requests`. Its principle 5 says: "Each surface shows the same record". Thus a new vision note replaces that note in this change ([R23](#r23-a-new-vision-note-replaces-the-note-of-2026-12-20)). The section "The words of the new vision note" gives each sentence that changes.

The author decided the direction and 15 points of this proposal on 2026-12-22. PD1 to PD15 and PD18 of the section "Product Decisions" record them. The writer of this document decided 2 points, PD16 and PD17. The proposal has no open question.

## Problem

### The review of pull request #177 has 85,866 characters and asks for 8 minor fixes

The review that `publish` posted on pull request #177 of this repository on 2026-12-21 is the newest example. Table 1 gives its size. The counts are characters of the texts that the API of GitHub gives. A text is in view when it is not in a fold.

Table 1. The size of the posted review of pull request #177.

| Part | Characters | Characters in view |
|---|---|---|
| The body | 50,695 | 10,464 |
| The 8 line comments | 35,171 | 14,978 |
| One line comment | 3,234 to 6,348 | 1,347 to 3,611 |

The review asks for 8 fixes, and each of them is minor. One of the 8 is a question that a person answered before the post. The review has no open question. It has no critical or major finding that needs a fix or an answer.

The section "What needs a person" starts after 6,612 characters of the body. The section "Summary and findings" starts after 7,143 characters.

### The largest parts of the body ask for no action

Table 2 gives the folds of the same body. No reader of the pull request must act on a text of these folds.

Table 2. The folds of the body of pull request #177.

| Fold | Characters |
|---|---|
| The 10 findings that deep-review left | 20,196 |
| The reasons for the risk grade | 5,255 |
| The 10 candidates that deep-review refuted | 4,525 |
| More about the change | 4,071 |
| About this review | 2,968 |
| The list of the minor findings | 2,693 |

A fold hides its text only on the web page of GitHub. A program that reads the review through the API receives each character. An agent that responds to the review for the author of the change is such a program.

### Readers do not answer in the threads

The readability report counted 102 threads of 5 posted reviews of this repository. No person resolved a thread, and no thread had a reply. Later commits made 75 of the threads outdated ([the report](../reports/2026-12-14-publish-review-readability.md)).

The records of one organization show the same result from the other side. They contain the first review of each of 41 pull requests. In that organization, a second step reads each review of the engine and posts its own review. The rule of the place of the engine gives 125 line comments for the 41 reviews. The second step posted 7.

The author keeps these records outside the repository, because they name private repositories. This proposal gives only their counts. The proposal of [the minor findings in the posted review](2026-12-20-minor-findings-in-the-posted-review.requirements.md) uses the same records.

### A complete text does not give its reader a true picture

The form before this change aims at a text in which each statement is true and no fact is absent. A reader does not read 85,866 characters. The reader reads the first screen and some lines after it. What the reader then believes is the result of the review for that reader.

In the review of pull request #177, deep-review left one major finding. It is the only major finding of the review. A reader finds it in the middle of the summary paragraph and in a fold of 20,196 characters. The status table counts it with 9 minor findings in the column "Left as is".

Thus the accuracy of a posted review is a property of what its reader understands. It is not a property of the text alone.

### The findings that deep-review left are seldom a request

The records of the same organization have one week, from 2026-12-07, in which the second step examined each critical or major finding. The engine left 27 critical or major findings in that week. The second step made a request from none of them. It refuted 17, it lowered 7 to minor, and it kept 3 as major with no request. The records do not give the reason for which the engine left each finding.

A line for each critical or major finding that deep-review left is thus mostly text on which no reader acts.

## Goals

A person can set the posted review to a form that gives only requests. A reader of that form knows 3 things after about 30 seconds: what the review asks, what that reader must do, and where the review does not vouch for the change.

Each request is sufficient to act on. A reader needs only the text of the request and the code of the change.

The same run can show its 2 forms, so that the author can compare them and decide which form stays.

With the default value, each review is the same as before this change.

## Non-Goals

### NG1: No change to the form `report`

With `report`, the body, the line comments, the places and the task of the writer are as before this change. This proposal does not make the form `report` shorter, and it does not apply the rules of the language to it.

### NG2: No place on the pull request for the record

The form `requests` does not put the record on the pull request, in a second comment or in a check run. It also gives no sentence that names the command of the report. The author decided both points ([PD3](#pd3-the-record-is-not-on-the-pull-request-and-no-sentence-points-to-it)). How a reader who did not run the review reads the record is a question for a later proposal.

### NG3: No change to what a review asks

The demand of each finding, the fix pass and the approval decision do not change. The form changes only what one surface shows.

### NG4: No change to the settings of the minor findings

`publish.minor.fix`, `publish.minor.ask` and `publish.minor.all` keep their values, their defaults and their meaning. They give the place of a minor finding in each of the 2 forms.

### NG5: No feature that explains the change

The form `requests` gives the change in one or two sentences. A feature that helps a reader understand a change is a different feature, and the author plans it for later.

### NG6: No issue and no second surface for a defect that is older than the change

The form `requests` counts such a finding and gives no text of it. This proposal does not open an issue for it, and it adds no surface that lists it.

### NG7: No change to the report, the brief and the JSON form

The report of the run, the brief, `status` and `report --json` show each finding as before this change.

### NG8: No update of a posted review

deep-review does not edit a review after the post, and it resolves no thread. The text "Close this thread when" tells a reader when to resolve a thread.

### NG9: No statement of conformity with ASD-STE100

The dictionary of the standard is not in the repository. Thus no text of deep-review says that it conforms to the standard. [R14](#r14-the-text-of-the-form-follows-the-rules-of-the-language) names the rules that apply and the rules that code checks.

### NG10: No removal of a form

This change keeps the 2 forms. A later proposal removes one of them after the measures of [R22](#r22-the-experiment-has-an-end).

### NG11: No change to the decider, the verifier or the assessor

Only the writer gets new texts. The decision of each finding, its verdict and the grade come from the same workers and the same prompts as before this change.

### NG12: No other test for the exception of R9

The test of [R9](#r9-a-finding-that-deep-review-left-has-no-text-with-one-exception) reads the step `intent` of a settled choice. A wider test, or a new fact from the decider, is not part of this change. The author decided this on 2026-12-22 ([PD15](#pd15-the-stated-intent-of-the-change-is-the-test-of-the-exception-of-r9)).

## Requirements

### R1: The setting `publish.form` has 2 values

The setting accepts `report` and `requests`. Its default is `report`. The setting is repository-first, as `review.approval` is. Each layer that can set `review.approval` can set it: the file of the operator, the file of the repository, the file of the clone, the invocation file and the flag `--set`.

A value names what the posted review gives. With `report`, the review gives the report of the run. With `requests`, the review gives the requests of the run.

A run of a pull request records the value and its layer before its first worker. `publish` reads the value only from that record. Thus a file that a person edits after the start of the run has no effect on the review of that run. A run with no pull request does not record the setting, because it has no posted review.

### R2: With `report`, each review is as before this change

With `report`, `publish` gives the body, the line comments and the places that the engine before this change gives for the same record. The writer of such a run has the same role and the same task as before this change.

### R3: The body of the form `requests` has 9 parts in one order

Table 3 gives the parts. A part with no content is absent, and its heading is absent with it.

Table 3. The parts of the body of the form `requests`.

| Number | Part | Who writes it |
|---|---|---|
| 1 | The heading with the conclusion, and the count lines ([R4](#r4-the-heading-and-the-count-lines-give-the-conclusion)) | Code, from the record |
| 2 | The approval lines ([R5](#r5-an-approving-review-keeps-its-lines-and-has-no-fold)) | Code, from the record |
| 3 | The change ([R6](#r6-the-change-is-one-or-two-sentences)) | The writer, below a label of code |
| 4 | "To do" ([R7](#r7-to-do-gives-each-request-in-one-line)) | Code, with the short titles of the writer |
| 5 | "Where an engineer must look" ([R8](#r8-where-an-engineer-must-look-gives-the-grade-and-at-most-3-places)) | Code for the grade, the writer for the places |
| 6 | "What this review did not examine" ([R10](#r10-what-this-review-did-not-examine-gives-data-and-the-facts-not-confirmed)) | Code, with one sentence of the writer for each fact not confirmed |
| 7 | "Findings with no line comment", in the form of a line comment ([R11](#r11-a-line-comment-gives-the-problem-the-request-and-the-condition-that-closes-its-thread)) | The same as a line comment |
| 8 | The list of the minor findings, in a fold ([R12](#r12-a-minor-finding-follows-the-settings-of-the-minor-findings)) | The same as a line comment |
| 9 | The last line, the line of the related repositories and the marker | Code |

The body does not have these parts of the form `report`:

- the status table
- the fold of the core
- the summary paragraph and the areas
- the list of the fixes on a `PLAUSIBLE` verdict
- the text and the reasons of the risk
- the text of what the review did not examine
- the refuted candidates
- the findings that deep-review left, and the findings for a later change
- the fold "About this review".

The last line gives the run, the commits that the review read and the version of deep-review. A reader uses the commits to know if the review is about the head of the branch. The line of the related repositories gives the same facts as before this change.

The example below is for the record of pull request #177. The writer of this document wrote its sentences from the facts of the posted review. It is not the output of a run.

```markdown
## deep-review: 8 minor fixes, no open question

deep-review has 18 findings for this change. It asks for a fix of 8 of them. It asks nothing about 10 of them (1 major, 9 minor). No critical or major finding needs a fix or an answer.

**What this review understands of the change.** With the new setting `related.owners`, a review can read other repositories of the owners that the setting lists. For a pull request, deep-review reads such a repository only if each reader of the pull request can read it.

**To do**

- Make the 8 minor fixes. Each has a comment on its line.

The person who ran the review can apply all fixes with `deep-review review --pr 177 --fix`. The author of the change can also make each fix by hand.

**Where an engineer must look**

Risk grade of the change: high.

- `src/related/readers.ts`: The table `readerCondition` decides which repositories a review can read. If the table is wrong, the review posts code of a private repository on the pull request. Nobody can fully remove a posted text.
- `src/review/brief-json.ts`: `report --json` now prints version 11. A program that expects version 10 fails.
- deep-review asks for no fix of finding 1 (major), because the change says that it accepts this result. A commit that only a fork contains can pass the check on GitHub. The review then reads that commit as code of the listed owner.

**What this review did not examine**

- 255 changed files that the setting `scope.exclude` leaves out: `dist/**`, `test/fixtures/checkpoints/**`.
- deep-review ran no check of the repository, such as a test or a build.

Run `fe6cde91`. Commits: 7eaac3fb..d2dff10a. deep-review 0.0.0+9c9b3d9ee4e5.
```

### R4: The heading and the count lines give the conclusion

The heading is `## deep-review:` and the conclusion. Code writes the conclusion from the record. The conclusion names, in this order, each kind of request that the review has:

- the fixes that deep-review asks for, by severity
- the open questions
- the fixes against a written rule that wait for a person
- the choices that wait for a person
- a new review, when a finding needs one.

Each finding has one kind of request, the first of this order that applies: a new review, a question, a fix against a written rule that waits, a fix with an open choice, and each other fix. Thus the heading and "To do" give each finding one time. This is the order of `needOf`, which the form `report` uses.

A review with an approval starts its conclusion with "approved". A review that asks for nothing has the conclusion "no request". A review with no open question says "no open question" when it asks for a fix.

The count lines follow the heading. The first line gives the number of the findings of the run. The second line gives how many of them the review asks about, as fixes, as questions and as new reviews. A fix that waits for a person is a fix in this line. A third line gives the number of the findings about which the review asks nothing, with the number of each severity.

A fourth line says that no critical or major finding needs a fix or an answer, when that is true. It is absent when a fix of the review also removes a critical or major finding, or when such a finding needs a new review. One more line names each setting that left findings and gives their count. For a setting of the minor findings with the value `counted`, one line names the setting. It gives the count of the minor fixes or questions of which the review gives no text. The line names the setting of the decision, and its words follow what the finding asks at the post.

The count lines are the only place where the form gives the findings that it does not show. The form gives no sentence that names the report or its command.

Each count reads the demand of a finding as it stands at the post. This differs from the status table of the form `report`, which counts the fixes and the questions as deep-review decided them.

### R5: An approving review keeps its lines and has no fold

With an approving policy that approves, the body gives the facts that the form `report` gives in view. They are the approval, the policy, where a person set the policy and the account. They are also the meaning of the policy and the notice of whose data the approval used. The line of the worst case follows when it applies. The body has no fold of the conditions.

With an approving policy that does not approve, the body gives the line of no approval. With the policy `never`, the body gives no approval line.

The words of these lines follow [R14](#r14-the-text-of-the-form-follows-the-rules-of-the-language).

### R6: The change is one or two sentences

The label is "What this review understands of the change." The writer writes the text below it: what the change does, and why when the change says why. The text has 2 sentences at most and 400 characters at most.

The part has no line of sources, no fold and no diagram. The label says that the text is what the review understands. The body gives no other notice about who wrote it.

When the writer gave no such text, the body gives the title of the core that the writer wrote for the form `report`. When the writer gave no core, the body gives the recorded words of the run, as the form `report` does. The label of Table 8 is above them.

### R7: "To do" gives each request in one line

The part lists the requests in this order:

- each open question
- each fix against a written rule that a person must accept or reject
- each choice that a person must settle
- each finding that needs a new review
- each critical or major fix
- one line for the minor fixes, with their count.

A line of the first 5 kinds gives the number of the finding, its severity, its short title and its place. The place is "comment on" and the path with the line, or "below" for a finding with no line comment. A question that the setting `counted` leaves out has no line in "To do", because the review has no text of it. The heading and the count lines count it.

The line of the minor fixes says where they are: a comment on each line, the list at the end of the body, or the part "Findings with no line comment". With more than one place, the line gives the count for each. For the fixes that `counted` leaves out, it says that this review gives no text of them.

One paragraph follows the list when the review asks for a fix. It says how the fixes reach the branch. Before a fix pass, it gives the command for the person who ran the review. It also says that the author of the change can make each fix by hand.

A run can continue into its fix pass before the post. The paragraph about the fixes then says that deep-review started to make the fixes in the clone of the person who ran the review. It also says that this review does not say which fixes are complete, because `publish` reads the run as it stood before the fix pass.

One more paragraph follows when the review shows an open question or an open fix against a written rule. It says how to answer, one time for all of them, with the same facts as the form `report` gives. In a run that continued into its fix pass, it says that the answer must wait until the fixes are complete.

A question that a person answered is not an open question. When its answer edits the code, the review counts it as a fix.

### R8: "Where an engineer must look" gives the grade and at most 3 places

The first line of the part gives the risk grade of the change, from the record. When the worst case is above the grade, the line also gives the worst case and the number of the facts not confirmed. When a person recorded a grade, the line gives that grade, says so, and gives the grade of deep-review too. When the run has no grade, the line says that deep-review did not grade the risk.

The writer then gives 3 items at most. Each item names one place: a file, with a name from the code when one helps. Code checks that the file is in the change or in the repository. It says what goes wrong for a user or an engineer if the change is wrong there. An item has 300 characters at most.

The run judges 2 conditions of principle 8: the change alters a public interface, or the change has an effect on many files. Each condition that is true gets one of the 3 items. The other items come from the reasons for the grade.

After the items of the writer, the part gives one line for each finding of the exception of [R9](#r9-a-finding-that-deep-review-left-has-no-text-with-one-exception).

The part does not list the fixes on a `PLAUSIBLE` verdict. The line comment of such a fix says what deep-review did not confirm.

When no item of the writer names a condition that is true, the part gives the name of that condition, also when the writer gave a different item. Thus, when the writer gave no item, the part gives the grade line and the name of each condition that is true.

### R9: A finding that deep-review left has no text, with one exception

The form `requests` gives no text of a finding that deep-review left. The count lines of [R4](#r4-the-heading-and-the-count-lines-give-the-conclusion) count it.

A person can change what the review asks after the decision, because `deep-review answer` records an answer or the origin of a finding. Thus the form reads what the review asks of each finding at the time of the post.

A person can also change the result for a finding that deep-review left. This document says that the person brought the finding back. One example is a defect that a person records as a result of the change. Such a finding needs a fix, an answer or a new review, so it is a request. It gets its line in "To do" and its text in the part "Findings with no line comment".

The opposite also occurs: the review asked something about a finding, and now it asks nothing. One example is a question with an answer that keeps the code. Such a finding gets no comment and no text, and the count lines count it.

The exception is a finding that the review asks nothing about, with these 3 properties:

- Its severity is critical or major.
- deep-review left it with the reason `intended`.
- Its decision settled a choice by the stated intent of the change. One such choice is sufficient, also when the decision settled a second choice by a different step.

Such a finding gets one line in "Where an engineer must look". Code writes the first sentence: deep-review asks for no fix of the finding, because the change says that it accepts this result. The writer writes the rest, 300 characters at most: what goes wrong, and what the change states.

Table 4 gives the result for each reason that the record has.

Table 4. What the form `requests` gives for a finding that deep-review left.

| Reason in the record | What it means | What the form gives |
|---|---|---|
| `superseded` | The fix of a second finding removes this finding. | No text. The request of the second finding gets one line of code that names this finding and its severity, but not after a person rejected that fix. When the setting `counted` leaves out the second finding, only the count lines have this finding. |
| `settled` | The finding is a choice between 2 shapes of the code, and the rule for shapes keeps the code. | No text. |
| `intended`, and no choice of the decision has the step `intent` | The decision rests on what the repository states, such as a document, a comment or a test. | No text. |
| `intended`, and a choice of the decision has the step `intent` | The decision rests on what the change itself states. The change decided a question for the person. | One line in "Where an engineer must look", for a critical or major finding. |
| `outside-change-not-regression`, or a setting `findings.existing.*` left the finding | The defect is older than the change. | No text. A count line names the setting when a setting left it. |

### R10: "What this review did not examine" gives data and the facts not confirmed

The part gives one line of code for each kind of gap that the record has. One example is the changed files that `scope.exclude` leaves out, with their count and the patterns. A second example is the checks of the repository that deep-review did not run. Each kind of gap that the form `report` shows as data has a line in Table 8. A gap of the fix pass has none, because `publish` reads the run as it stood before the fix pass.

The part then gives one line for each fact not confirmed of the risk. The line starts with "Not confirmed:", and the writer writes its sentence as a short text ([R13](#r13-the-writer-writes-the-short-texts-in-a-run-with-requests)).

The part has no paragraph of the writer about the gaps.

### R11: A line comment gives the problem, the request and the condition that closes its thread

A line comment of the form `requests` has these parts, in this order.

The first line gives "Finding", the number, the short title in bold, and then the severity and how deep-review checked the finding. The short title is one sentence of the writer of 120 characters at most. It says the result that a user or an engineer sees. Table 5 gives the words for how deep-review checked the finding. The first row that applies gives the words.

Table 5. The words for how deep-review checked a finding.

| The record | English | Korean |
|---|---|---|
| No verifier examined the finding | not examined | 미검토 |
| The verdict `CONFIRMED`, and the verifier ran the code | reproduced | 재현함 |
| The verdict `CONFIRMED`, and the verifier read or traced the code | confirmed in the code | 코드에서 확인함 |
| The verdict `CONFIRMED`, and the record does not say how the verifier checked it | confirmed | 확인함 |
| The verdict `PLAUSIBLE` | not confirmed | 미확인 |

The second line is present when the finding waits for a person, or when a person answered it. It says what the finding needs: an answer, a decision to accept or reject, a choice, or a new review. After an answer, it says what the engineer decided. A line about the place follows when the pull request does not change the line of the finding, as before this change.

The problem follows. The writer writes it in 600 characters at most. It says what goes wrong, for whom, and in which condition. It names a thing from the code by what the thing does, and it gives the identifier in parentheses.

For a fix, the request follows, with the label "Request." The writer writes what to change, in 300 characters at most. For a fix against a written rule, the comment also gives the rule, the fact against it and what the fix does.

A fix can have a choice that no decision settled. The comment then also gives the choice, below the label "Choice". For a question, the comment gives the question, the options with their marks, and the recommendation. Each option says what it means, what it costs and the rule from then on. The writer writes these parts as short texts, with the limits of Table 6.

One paragraph with the label "Not confirmed." follows when the verifier recorded why it did not confirm the finding. It gives the fact that deep-review did not confirm, as a question that the author of the change can answer.

For a fix, the last text is "Close this thread when" and one condition that a reader can test. The writer writes the condition in 200 characters at most. For a question and for a fix against a written rule, code writes the condition: the answer is on the record.

A person can answer a question before the post. When the answer edits the code, the comment is a request for a fix. The second line says that an engineer answered the question. The comment gives the question and no other option than the one of the answer. The request is what that option means, and code writes the condition: the branch has the change of that option.

A person can also review a fix against a written rule before the post. When the person accepted the fix, the second line says so, and the comment has the request and the condition of the writer.

When the person rejected the fix, the fix must follow the rule. The second line says so, and the request is the recorded rule. The comment then does not have the request and the condition of the writer, because they describe the fix that the person rejected. For the same reason, it has no line about a finding that the rejected fix removes. Code writes the condition: the branch has a fix that follows the rule.

When the fix of the finding also removes a finding that deep-review left as `superseded`, one line of code says so. It gives the number and the severity of that finding.

The hidden marker of the finding ends the comment, as before this change.

The comment does not have these parts of the form `report`:

- the decision, and the decision as recorded
- the rejected options
- the choices that deep-review settled
- the words `CONFIRMED` and `PLAUSIBLE`
- the cases with their lines
- the diagram
- the line with the identifier of the finding and the run.

A finding in the body has the same parts below its first line. It is in the part "Findings with no line comment" or in the list of the minor findings. Its second line gives its place: the path and the line, as a link to the code at the commit that the review read. A line comment does not need it, because GitHub shows the line. A finding in the body has no thread, so its last text starts with "This finding is complete when".

The writer gave no short text of a finding that a person brought back. Its title is the title that the writer gave for it as a left finding. Its problem, its request or its question are the recorded words of the run, below a label that says so. A finding that needs a new review has no request.

The example below is for finding 3 of pull request #177. The writer of this document wrote its sentences from the facts of the posted comment. It is not the output of a run.

```markdown
**Finding 3: A run record that a person made by hand can stop the `report` command with an error** (minor, reproduced)

deep-review saves each run as a list of records. Two pieces of code decide if deep-review permits a record of a related repository. The first is the check that runs when a review names a related repository (`listPermission`, `ownerPermission`). The second is the code that loads a saved run (`listAccepts`, `ownerAccepts`). The rule of the second is less strict.

Thus the loader accepts a record that the check refuses. Then `ownerGrounds` throws an error, and the `report` command stops. deep-review does not write such a record, so only a record from a different source causes this error.

**Request.** Put the rule for owners in one function, and use that function in the two places. Add a test for each of the 2 cases that the loader accepts now and must refuse.

**Close this thread when** the 2 tests are on the branch and pass.
```

The posted comment of finding 3 has 6,348 characters, and 2,072 of them are in view. The example has 955 characters.

### R12: A minor finding follows the settings of the minor findings

The settings `publish.minor.fix`, `publish.minor.ask` and `publish.minor.all` apply to the form `requests` with the same values.

- With `individual`, a minor finding on the diff gets a line comment in the form of [R11](#r11-a-line-comment-gives-the-problem-the-request-and-the-condition-that-closes-its-thread).
- With `listed`, it gets no line comment. The list of the minor findings, a fold at the end of the body, holds it in the same form.
- With `counted`, the review gives no text of it, and a count line gives the setting and the count. The rules that keep a minor fix in the list, such as a verdict that is not `CONFIRMED`, are as before this change.

The list holds the full short form and not one line for each finding. The reason is that the record is not on the pull request, and one line is not sufficient to make a fix.

With `individual` for the 2 settings, the body has no list of the minor findings. The threads are the list.

### R13: The writer writes the short texts in a run with `requests`

In a run whose record has the value `requests`, the task of the writer asks for the texts of Table 6. In a run with `report`, the task is as before this change.

Table 6. The texts that the writer adds for the form `requests`.

| Text | For | Limit |
|---|---|---|
| The change | The review | 2 sentences, 400 characters |
| The short title | Each finding that the review asks about | 1 sentence, 120 characters |
| The short problem | Each finding that the review asks about | 600 characters |
| The request | Each fix | 300 characters |
| The condition that closes the thread | Each fix | 1 sentence of 16 words in English, 200 characters |
| The choice | Each fix with a choice that no decision settled | 300 characters |
| A place to look | The review, 3 items at most | 300 characters for each item |
| What the change accepts | Each finding of the exception of R9 | 300 characters |
| The fact not confirmed | Each finding that the review asks about, with the verdict `PLAUSIBLE` and a recorded reason | 300 characters |
| The rule, the fact against it and what the fix does | Each fix against a written rule | 400 characters |
| The question | Each question | 300 characters |
| What an option means, what it costs, and the rule from then on | Each option of a question | 200 characters for each of the 3 texts |
| The recommendation | Each question | 300 characters |
| A fact not confirmed of the risk | Each such fact of the record | 1 sentence, 200 characters |

Table 6 holds each text of the writer that the form `requests` shows. Thus the rules of [R14](#r14-the-text-of-the-form-follows-the-rules-of-the-language) apply to each of them. The form shows a text that the writer wrote for the form `report` only when a short text is absent.

In a run with `requests`, the writer also writes each text of the form `report` ([PD14](#pd14-a-run-with-requests-records-the-texts-of-the-2-forms)). Thus one run can show its 2 forms.

Code checks each limit of Table 6 and each rule of [R14](#r14-the-text-of-the-form-follows-the-rules-of-the-language) that a program can count. The task gives these limits and rules to the writer. A text that fails stays in the review, and the record keeps its failures. A failure of this kind never removes a text and never starts a second attempt of the writer ([PD16](#pd16-a-failure-of-the-language-removes-no-text-and-starts-no-second-writer)).

When the writer gave no short texts of a finding, the review gives texts of the form `report` in their place. They are the title, the problem, the action, and the parts of a question or of a fix against a written rule. For a choice, the review gives the recorded words of the run. When the writer gave none of them, the review gives the recorded words of the run, as the form `report` does. The label of Table 8 is above them.

The writer can also say that it cannot explain a finding or a condition from the code, as in the form `report`. The review then gives that sentence below a label, and the recorded words of the run.

No verifier examines the short texts. They are unverified statements, as each text of the writer is.

### R14: The text of the form follows the rules of the language

The rules apply to each text that the form `requests` shows: the fixed words of code and the texts of Table 6. They do not apply to a text in a code span or to a quotation from the change. They also do not apply to the recorded words of a different worker. The review shows such words below a label when the writer gave no text.

The rules for English are the writing rules of Simplified Technical English:

- A sentence has 25 words at most. A sentence that tells the reader to do something has 20 words at most.
- A paragraph has 6 sentences at most and one topic.
- A verb is in the simple present, the simple past, the future with "will", the imperative or the infinitive.
- A sentence is in the active voice and names who acts.
- The text does not use "may", "might", "should", "shall", "would" and "could".
- The text has no semicolon, no contraction, no metaphor and no idiom.
- One word names one thing in the full review.

The rules for Korean are the rules above that do not depend on English, and 4 more:

- A sentence has 20 word units (어절) at most and says one thing.
- A sentence ends with a predicate. A label, a heading and a status word are exceptions.
- The text does not drop a particle or an ending.
- The text uses a plain word where a figurative word is possible.

The words are the words of an engineer who speaks the language. Table 7 gives the names of deep-review that the form does not use.

Table 7. The names that the form `requests` does not use.

| Name | English | Korean |
|---|---|---|
| A worker of deep-review: verifier, decider, assessor, finder, fixer, writer | deep-review | deep-review |
| The fix pass | "deep-review makes the fixes", or the command | "deep-review가 수정합니다", 또는 명령 |
| `CONFIRMED`, `PLAUSIBLE` | The words of Table 5 | Table 5의 단어 |
| A refuted candidate | a ruled-out possible defect | deep-review가 결함이 아니라고 판단한 후보 |
| The person, as the role with the right to decide | engineer | 엔지니어 |
| Departure | a fix against a written rule | 적힌 규칙과 다른 수정 |
| Left as is | asks for no fix | 수정을 요청하지 않음 |
| The ledger, the checkpoint | the record of the run | 실행 기록 |
| Pull request, merge, comment, in Korean | | PR, 머지, 코멘트 |

A name from the code of the reviewed repository is not a word of an engineer who does not know that repository. The writer says what the thing does and gives the name in a code span.

Code checks the rules that a program can count: the length of a sentence, the 6 words, the semicolon, the contraction and some names of Table 7. It finds a name only as a full word outside a code span.

- In English, in upper or lower case: "verifier", "decider", "assessor", "fixer", "the finder", "the writer", "fix pass", "left as is", "the ledger", "the checkpoint". The plural of a name counts too, such as "verifiers" and "fix passes".
- In Korean: 작업자, 수정 단계, 체크포인트, 풀 리퀘스트, 병합, 댓글. A particle can follow the word. The forms of the copula 이다, such as 입니다 and 이며, count as particles. A verb made from a name, such as 병합하다, is a different word and does not count.

The words `CONFIRMED`, `PLAUSIBLE` and `REFUTED` outside a code span are a failure of a fact and not of the language. They give a verdict of the record. A text of the writer with such a word gets one more attempt. If it fails again, the texts of [R13](#r13-the-writer-writes-the-short-texts-in-a-run-with-requests) take its place.

Each other name of Table 7 is a rule for the writer and for the fixed words, and code does not count it. A test applies the same check to each fixed word of the 2 languages. The other rules are in the instructions of the writer, and the acceptance runs read real output against them.

For a language other than English and Korean, the fixed words are in English, as before this change. The writer then gets the rules that do not depend on English.

No text of deep-review says that it conforms to ASD-STE100 ([NG9](#ng9-no-statement-of-conformity-with-asd-ste100)).

### R15: The fixed words in English and in Korean

Table 8 gives the fixed words of the form `requests`. A text in braces is a value from the record. The English table has one form of a text for the number 1 and one for each other number. Each reason of no approval and each piece that left a review is one item of a list below its text.

The form uses 3 lists of words that the form `report` has. The first has the names of the files that set a setting. The second has the causes for which the review did not read a related repository. The third has the causes for which it did not read guidelines.

Table 8. The fixed words of the form `requests`.

| Use | English | Korean |
|---|---|---|
| Heading | `## deep-review: {conclusion}` | `## deep-review: {conclusion}` |
| Conclusion, fixes | {n} critical fixes, {n} major fixes, {n} minor fixes | critical 수정 {n}건, major 수정 {n}건, minor 수정 {n}건 |
| Conclusion, questions | {n} open questions, no open question | 미답변 질문 {n}건, 미답변 질문 없음 |
| Conclusion, other | {n} fixes to accept or reject, {n} choices to settle, new review necessary | 수락하거나 거부할 수정 {n}건, 정할 선택 {n}건, 새 리뷰 필요 |
| Conclusion, nothing | no request | 요청 없음 |
| Conclusion, approval | approved | 승인함 |
| Approval | deep-review approved this change with the policy `{policy}`. The policy comes from {file}. On GitHub, this is the approval of the account `{login}`. | deep-review가 정책 `{policy}`에 따라 이 변경을 승인했습니다. 정책을 설정한 곳은 {file}입니다. GitHub에서 이 승인은 계정 `{login}`의 승인입니다. |
| Meaning of `clean` | The policy requires that no finding needs a fix or an answer. It requires a low risk grade and a low worst case. It requires that the change does not edit the settings file of the repository. | 이 정책으로 승인하려면 수정이나 답변이 필요한 지적 사항이 없어야 합니다. 위험 등급과 최악의 경우가 모두 낮음이어야 합니다. 변경이 저장소의 설정 파일을 고치지 않아야 합니다. |
| Meaning of `minor-ok` | The policy requires that no critical or major finding needs a fix or an answer. It requires a risk grade and a worst case of medium or low. It requires that the change does not edit the settings file of the repository. | 이 정책으로 승인하려면 수정이나 답변이 필요한 critical이나 major 지적 사항이 없어야 합니다. 위험 등급과 최악의 경우가 모두 중간 이하여야 합니다. 변경이 저장소의 설정 파일을 고치지 않아야 합니다. |
| Meaning of `minor-ok-any-worst-case` | The policy requires that no critical or major finding needs a fix or an answer. It requires a risk grade of medium or low, and it has no limit for the worst case. It requires that the change does not edit the settings file of the repository. | 이 정책으로 승인하려면 수정이나 답변이 필요한 critical이나 major 지적 사항이 없어야 합니다. 위험 등급이 중간 이하여야 하며, 최악의 경우에는 한도가 없습니다. 변경이 저장소의 설정 파일을 고치지 않아야 합니다. |
| Who approved, with no data of a person | Code of deep-review gave this approval from the record of the run. No person read the diff for this approval. A model gave the grade and the decisions, and no person checked them. | deep-review의 코드가 실행 기록에 따라 승인했습니다. 이 승인을 위해 diff를 읽은 사람은 없습니다. 등급과 결정은 모델이 정했고, 사람이 확인하지 않았습니다. |
| Who approved, with data of a person | Code of deep-review gave this approval from the record of the run. It also used data that the command `deep-review answer` recorded, and deep-review does not know who ran that command. No person checked the judgments of the model. | deep-review의 코드가 실행 기록에 따라 승인했습니다. `deep-review answer` 명령이 기록한 데이터도 사용했으며, 그 명령을 누가 실행했는지는 deep-review가 알지 못합니다. 모델의 판단은 사람이 확인하지 않았습니다. |
| Approval, the worst case | deep-review did not confirm {n} facts, and the worst case of the risk is {grade}. This did not prevent the approval, because the policy has no limit for the worst case. | deep-review가 확인하지 못한 사실이 {n}건 있고, 위험의 최악의 경우는 {grade}입니다. 이 정책은 최악의 경우에 한도를 두지 않으므로, 이 점이 승인을 막지 않았습니다. |
| No approval | deep-review does not approve this change with the policy `{policy}`. The list below gives the reasons. | deep-review는 정책 `{policy}`에 따라 이 변경을 승인하지 않습니다. 이유는 아래 목록에 있습니다. |
| Reason, findings, with `clean` | {n} findings need a fix or an answer | 수정이나 답변이 필요한 지적 사항이 {n}건 있음 |
| Reason, findings, with each other policy | {n} critical or major findings need a fix or an answer | 수정이나 답변이 필요한 critical이나 major 지적 사항이 {n}건 있음 |
| Reason, no grade | the change has no risk grade | 위험 등급이 없음 |
| Reason, grade or worst case | the risk grade is {grade}, the worst case is {grade} | 위험 등급이 {grade}임, 최악의 경우가 {grade}임 |
| Reason, settings file | the change edits the settings file of the repository | 변경이 저장소의 설정 파일을 고침 |
| Reason, settings file not known | the review left out files with no record of their names, so deep-review does not know if the change edits the settings file | 제외한 파일 가운데 이름이 기록되지 않은 파일이 있어서, 변경이 저장소의 설정 파일을 고치는지 알 수 없음 |
| Reason, fix pass | deep-review started to make the fixes | deep-review가 수정을 시작함 |
| Reason, GitHub | GitHub refused the approval | GitHub가 승인을 거부함 |
| Reason, account not known | deep-review does not know the name of the account that posts | 리뷰를 게시하는 계정의 이름을 알 수 없음 |
| Reason, own pull request | the account that posts opened this pull request | 리뷰를 게시하는 계정이 이 PR을 열었음 |
| Count line 1 | deep-review has {n} findings for this change. | deep-review는 이 변경에서 지적 사항 {n}건을 찾았습니다. |
| Count line 1, no finding | deep-review has no finding for this change. | deep-review는 이 변경에서 지적 사항을 찾지 못했습니다. |
| Count line 2 | It asks for a fix of {n} of them. It asks a question about {n} of them. A new review is necessary for {n} of them. | 그중 {n}건에 수정을 요청합니다. 그중 {n}건은 질문입니다. 그중 {n}건은 새 리뷰가 필요합니다. |
| Count line 3 | It asks nothing about {n} of them ({n} critical, {n} major, {n} minor). | 그중 {n}건에는 아무것도 요청하지 않습니다(critical {n}건, major {n}건, minor {n}건). |
| Count line 4 | No critical or major finding needs a fix or an answer. | critical이나 major 지적 사항 가운데 수정이나 답변이 필요한 것은 없습니다. |
| Count line of a setting | The setting `{name}` has the value `{value}`. Thus the review does not ask about {n} findings. | 설정 `{name}`의 값이 `{value}`입니다. 그래서 지적 사항 {n}건에는 수정이나 답변을 요청하지 않습니다. |
| Count line of `counted`, fixes | The setting `{name}` has the value `counted`. Thus this review gives no text of {n} minor fixes. | 설정 `{name}`의 값이 `counted`입니다. 그래서 이 리뷰는 minor 수정 {n}건의 내용을 보여 주지 않습니다. |
| Count line of `counted`, questions | The setting `{name}` has the value `counted`. Thus this review gives no text of {n} minor questions. | 설정 `{name}`의 값이 `counted`입니다. 그래서 이 리뷰는 minor 질문 {n}건의 내용을 보여 주지 않습니다. |
| Label of the change | What this review understands of the change. | 이 리뷰가 이해한 변경. |
| Heading of the requests | To do | 엔지니어가 할 일 |
| Line of a question | Answer the question of finding {n} ({severity}): {title} ({place}). | 지적 사항 {n}({severity})의 질문에 답변합니다: {title} ({place}). |
| Line of a fix against a rule | Accept or reject the fix of finding {n} ({severity}): {title} ({place}). | 지적 사항 {n}({severity})의 수정을 수락하거나 거부합니다: {title} ({place}). |
| Line of a choice | Make the choice of finding {n} ({severity}): {title} ({place}). | 지적 사항 {n}({severity})의 선택을 정합니다: {title} ({place}). |
| Line of a new review | Start a new review for finding {n} ({severity}): {title} ({place}). | 지적 사항 {n}({severity}) 때문에 새 리뷰를 실행합니다: {title} ({place}). |
| Line of a critical or major fix | Make the fix of finding {n} ({severity}): {title} ({place}). | 지적 사항 {n}({severity})의 문제를 수정합니다: {title} ({place}). |
| "To do" in the shortest form | Questions to answer: {n}. Fixes to accept or reject: {n}. Choices to make: {n}. Findings that need a new review: {n}. Fixes to make: {n} critical, {n} major, {n} minor. | 답변할 질문: {n}건. 수락하거나 거부할 수정: {n}건. 정할 선택: {n}건. 새 리뷰가 필요한 지적 사항: {n}건. 반영할 수정: critical {n}건, major {n}건, minor {n}건. |
| Line of the minor fixes | Make the {n} minor fixes. | minor 수정 {n}건을 반영합니다. |
| Place of the minor fixes, one place | Each has a comment on its line. The list at the end of this review has them. The part "Findings with no line comment" has them. This review gives no text of them. | 각각 해당 줄에 코멘트가 있습니다. 이 리뷰 끝의 목록에 있습니다. "줄 코멘트가 없는 지적 사항"에 있습니다. 이 리뷰는 그 내용을 보여 주지 않습니다. |
| Place of the minor fixes, more than one place | Comments on lines: {n}. List at the end: {n}. "Findings with no line comment": {n}. No text in this review: {n}. | 줄 코멘트 {n}건, 끝의 목록 {n}건, "줄 코멘트가 없는 지적 사항" {n}건, 이 리뷰에 내용이 없는 것 {n}건. |
| Place of one finding | comment on {path}:{line}, below | {path}:{line}의 코멘트, 아래 |
| How the fixes reach the branch, before a fix pass | The person who ran the review can apply all fixes with `{command}`. The author of the change can also make each fix by hand. | 리뷰를 실행한 사람은 `{command}`로 수정을 모두 반영할 수 있습니다. 변경의 작성자가 직접 고쳐도 됩니다. |
| How the fixes reach the branch, in a run that continued into its fix pass | deep-review started to make the fixes in the clone of the person who ran the review. This review does not say which fixes are complete. A fix reaches this branch when that person pushes it. | deep-review가 리뷰를 실행한 사람의 클론에서 수정을 시작했습니다. 이 리뷰는 어떤 수정이 끝났는지 알려 주지 않습니다. 그 사람이 푸시하면 수정이 이 브랜치에 반영됩니다. |
| How to answer | To answer, run `{command}` in the clone that ran the review. deep-review does not read a reply on this pull request. If you did not run the review, give your answer to the person who ran it. | 답변하려면 리뷰를 실행한 클론에서 `{command}`를 실행합니다. deep-review는 이 PR의 답글을 읽지 않습니다. 리뷰를 직접 실행하지 않았다면, 실행한 사람에게 답변을 전합니다. |
| How to answer, in a run that continued into its fix pass | To answer, wait until deep-review completes the fixes. Then run `{command}` in the clone that ran the review. deep-review does not read a reply on this pull request. If you did not run the review, give your answer to the person who ran it. | 답변하려면 deep-review가 수정을 마칠 때까지 기다립니다. 그다음 리뷰를 실행한 클론에서 `{command}`를 실행합니다. deep-review는 이 PR의 답글을 읽지 않습니다. 리뷰를 직접 실행하지 않았다면, 실행한 사람에게 답변을 전합니다. |
| Flags of the answer | Add `--option <k>` to answer a question. Add `--accept` or `--reject` for a fix against a written rule. | 질문에는 `--option <k>`를 붙입니다. 적힌 규칙과 다른 수정에는 `--accept`나 `--reject`를 붙입니다. |
| Heading of the places | Where an engineer must look | 엔지니어가 살펴볼 곳 |
| Condition, public interface | The change alters a public interface. | 변경이 공개 인터페이스를 바꿉니다. |
| Condition, many files | The change has an effect on many files. | 변경이 많은 파일에 영향을 줍니다. |
| Grade line | Risk grade of the change: {grade}. | 변경의 위험 등급: {grade}. |
| Grade line, a worst case above the grade | Risk grade of the change: {grade}. The worst case is {worst}, because deep-review did not confirm {n} facts. | 변경의 위험 등급: {grade}. 확인하지 못한 사실이 {n}건 있어서 최악의 경우는 {worst}입니다. |
| Grade line, a person's grade | Risk grade of the change: {grade}. An engineer recorded this grade. The grade of deep-review is {own}. | 변경의 위험 등급: {grade}. 엔지니어가 기록한 등급입니다. deep-review가 매긴 등급은 {own}입니다. |
| Grade line, a person's grade and no other | Risk grade of the change: {grade}. An engineer recorded this grade. deep-review did not grade the risk. | 변경의 위험 등급: {grade}. 엔지니어가 기록한 등급입니다. deep-review는 위험을 평가하지 않았습니다. |
| Grade line, no grade | deep-review did not grade the risk of this change. | deep-review는 이 변경의 위험을 평가하지 않았습니다. |
| Line of the exception of R9 | deep-review asks for no fix of finding {n} ({severity}), because the change says that it accepts this result. | deep-review는 지적 사항 {n}({severity})에 수정을 요청하지 않습니다. 변경이 이 결과를 받아들인다고 적고 있기 때문입니다. |
| Heading of the gaps | What this review did not examine | 이 리뷰가 검토하지 않은 것 |
| Line of the files left out | {n} changed files that the setting `scope.exclude` leaves out: {patterns}. | 설정 `scope.exclude`가 제외한 변경 파일 {n}개: {patterns}. |
| Line of no check | deep-review ran no check of the repository, such as a test or a build. | deep-review는 테스트나 빌드 같은 저장소의 검사를 실행하지 않았습니다. |
| Line of the checks, in a run that continued into its fix pass | This review has no result of a check of the repository, such as a test or a build. | 이 리뷰에는 테스트나 빌드 같은 저장소 검사의 결과가 없습니다. |
| Fact not confirmed | Not confirmed: | 미확인: |
| Line of a part of the review that did not run | One part of the review did not run: `{name}`. | 리뷰의 한 부분을 실행하지 않았습니다: `{name}`. |
| Line of the findings that no verifier examined | deep-review did not examine the evidence of these findings: {numbers}. | 다음 지적 사항의 근거를 검토하지 않았습니다: {numbers}. |
| Line of the findings with a part that no verifier examined | deep-review did not examine one part of the evidence of these findings: {numbers}. | 다음 지적 사항의 근거 가운데 일부를 검토하지 않았습니다: {numbers}. |
| Line of the other candidates that no verifier examined | deep-review did not examine {n} other possible defects. | 결함일 수 있는 다른 {n}건을 검토하지 않았습니다. |
| Line of the files that are too large | {n} files were too large to read: {paths}. | 너무 커서 읽지 못한 파일 {n}개: {paths}. |
| Line of the workers that a stop ended | A stop ended {n} steps of this review. | 중단 때문에 끝나지 못한 리뷰 작업이 {n}건 있습니다. |
| Line of the conditions not judged | deep-review did not judge if the change alters a public interface or has an effect on many files. | 변경이 공개 인터페이스를 바꾸는지, 많은 파일에 영향을 주는지 판단하지 않았습니다. |
| Line of related repositories not read | deep-review did not read these related repositories: {names}. Cause: {causes}. | 읽지 않은 관련 저장소가 있습니다: {names}. 원인: {causes}. |
| Line of related repositories not found | deep-review did not find which repositories relate to this change, so it read none. | 이 변경과 관련된 저장소를 찾지 못해서, 관련 저장소를 읽지 않았습니다. |
| Line of guidelines not read | deep-review selected the related repositories without the guidelines of {name}. Cause: {cause}. | 관련 저장소를 고를 때 {name}의 지침을 사용하지 못했습니다. 원인: {cause}. |
| The gaps in the shortest form | Changed files that `scope.exclude` leaves out: {n}. Files too large to read: {n}. Findings with evidence not examined: {n}. Other possible defects not examined: {n}. Parts of the review that did not run: {n}. Related repositories not read: {n}. Repositories with guidelines not read: {n}. | `scope.exclude`가 제외한 변경 파일: {n}개. 너무 커서 읽지 못한 파일: {n}개. 근거를 검토하지 않은 지적 사항: {n}건. 검토하지 않은 다른 결함 후보: {n}건. 실행하지 않은 리뷰 부분: {n}건. 읽지 않은 관련 저장소: {n}개. 지침을 읽지 못한 저장소: {n}개. |
| Related repositories | This review also read these repositories: {list}. | 이 리뷰는 다음 저장소도 읽었습니다: {list}. |
| Note, a commit of a local clone | the commit comes from a local clone | 로컬 클론에서 가져온 커밋 |
| Note, a commit not confirmed | deep-review did not confirm the commit | 확인하지 않은 커밋 |
| Note, an owner of the settings, `public` | the settings permit its owner, and GitHub says that it is `public` | 설정이 이 저장소의 소유자를 허용하고, GitHub에 따르면 이 저장소는 `public`임 |
| Note, an owner of the settings, `internal` | the settings permit its owner, and GitHub says that it is `internal` and that this repository is `{visibility}` | 설정이 이 저장소의 소유자를 허용하고, GitHub에 따르면 이 저장소는 `internal`, 이 PR의 저장소는 `{visibility}`임 |
| Note, a different owner | deep-review did not confirm that the 2 owners are in one enterprise | 두 소유자가 같은 엔터프라이즈에 있는지 확인하지 못함 |
| Note, the repository of the pull request | it is the repository of this pull request | 이 PR의 저장소 |
| First line of a finding | **Finding {n}: {title}** ({severity}, {checked}) | **지적 사항 {n}: {title}** ({severity}, {checked}) |
| First line of a finding with no title of the writer, and of a comment that is too long | **Finding {n}** ({severity}, {checked}) | **지적 사항 {n}** ({severity}, {checked}) |
| Need, an answer | This question waits for an answer. | 미답변 질문입니다. |
| Need, accept or reject | This fix goes against a written rule. An engineer accepts it or rejects it. | 이 수정은 적힌 규칙과 다릅니다. 엔지니어가 수락하거나 거부합니다. |
| Need, a choice | The author of the change must make the choice below before the fix. | 수정하기 전에 변경의 작성자가 아래의 선택을 정해야 합니다. |
| Label of a choice | Choice. | 선택. |
| Line of a comment that is too long | The text of this finding is too long for GitHub. | 이 지적 사항의 내용이 GitHub의 길이 제한을 넘습니다. |
| Need, a new review | This finding needs a new review of the pull request. | 이 지적 사항 때문에 PR을 새로 리뷰해야 합니다. |
| An answer that edits the code | An engineer answered this question. The answer asks for a fix. | 엔지니어가 이 질문에 답변했습니다. 답변에 따라 코드를 수정해야 합니다. |
| A fix against a rule, accepted | This fix goes against a written rule. An engineer accepted it. | 이 수정은 적힌 규칙과 다릅니다. 엔지니어가 이 수정을 수락했습니다. |
| A fix against a rule, rejected | An engineer rejected a fix that goes against a written rule. The fix must follow the rule. | 엔지니어가 적힌 규칙과 다른 수정을 거부했습니다. 규칙에 맞게 수정해야 합니다. |
| Label of the request | Request. | 요청. |
| Request after an answer | Make the change of option {n}: {text} | 선택지 {n}대로 수정합니다: {text} |
| Request after a rejected fix | Make a fix that follows this rule: {rule} | 다음 규칙에 맞게 수정합니다: {rule} |
| Label of a fact not confirmed | Not confirmed. | 미확인. |
| Labels of a fix against a rule and of a question | Rule. Question. Option {n}. Recommendation. | 적힌 규칙. 질문. 선택지 {n}. 권장 이유. |
| Labels in an option | What it means. What it costs. The rule from then on. | 의미. 비용. 이후 규칙. |
| Marks of an option | recommended, applies until an answer, chosen by an engineer, edits the code, keeps the code | 권장, 미답변 시 적용, 엔지니어가 선택함, 코드 수정, 코드 변경 없음 |
| Label of the recorded words | Recorded during the review: | 리뷰 중에 기록한 내용: |
| Label of a thing that the writer cannot explain | deep-review cannot explain this from the code: | deep-review가 코드에서 설명하지 못한 내용: |
| Name of a refuted candidate, in place of its id in a text of a worker | ruled-out possible defect, ruled-out possible defects | deep-review가 결함이 아니라고 판단한 후보 |
| Line about the place | This pull request does not change this line. This pull request does not change this file. GitHub shows no diff of this file. This finding has no place in the repository. | 이 PR이 바꾸지 않은 줄입니다. 이 PR이 바꾸지 않은 파일입니다. GitHub가 이 파일의 diff를 보여 주지 않습니다. 저장소에 해당하는 위치가 없습니다. |
| Place of a finding in the body | Code: {path}:{line}. | 코드: {path}:{line}. |
| Condition of a fix | Close this thread when {condition} | 이 스레드를 닫는 조건: {condition} |
| Condition, for a finding in the body | This finding is complete when {condition} | 이 지적 사항의 완료 조건: {condition} |
| Condition of a question or of a fix against a rule | Close this thread when the answer is on the record of the run. | 이 스레드를 닫는 조건: 답변이 실행 기록에 있습니다. |
| Condition after an answer | Close this thread when the branch has the change of option {n}. | 이 스레드를 닫는 조건: 선택지 {n}의 수정이 브랜치에 있습니다. |
| Condition after a rejected fix | Close this thread when the branch has a fix that follows the rule. | 이 스레드를 닫는 조건: 규칙에 맞는 수정이 브랜치에 있습니다. |
| Line of a finding that the fix removes | This fix also removes finding {n} ({severity}). | 이 수정으로 지적 사항 {n}({severity})도 없어집니다. |
| Heading of the findings in the body | Findings with no line comment | 줄 코멘트가 없는 지적 사항 |
| Notice of the pieces that left | This review is too long for GitHub. The list below gives the texts that are not in it. | 리뷰가 GitHub의 길이 제한을 넘습니다. 이 리뷰에 없는 내용은 아래 목록에 있습니다. |
| Pieces | the texts of {n} minor findings, the texts of {n} findings with no line comment, the places to look, the titles of the requests, the text of the change, the names and the facts of what this review did not examine, some texts of {n} comments | minor 지적 사항 {n}건의 내용, 줄 코멘트가 없는 지적 사항 {n}건의 내용, 살펴볼 곳, 요청의 제목, 변경에 대한 설명, 이 리뷰가 검토하지 않은 것의 이름과 사실, 코멘트 {n}건의 일부 내용 |
| Title of the list | Minor findings: {n} | minor 지적 사항: {n}건 |
| Last line | Run `{run}`. Commits: {range}. deep-review {version}. | 실행 `{run}`. 커밋: {range}. deep-review {version}. |

The words for a severity are `critical`, `major` and `minor` in the 2 languages, as before this change. The words for a grade are low, medium and high in English, and 낮음, 중간 and 높음 in Korean. The form `report` shows the value of the record, such as `high`, in the 2 languages.

### R16: A review that is too long

A body of the form `requests` that is too long for GitHub loses its pieces in the order below. It stops at the first piece after which it fits.

- the texts of the list of the minor findings, the last finding first, and the first line and the place of each finding stay
- the texts of the findings with no line comment that need nothing from a person, in the same way
- the items of the writer in "Where an engineer must look"
- the texts of the other findings with no line comment, in the same way.

After these 4 steps, the body has the heading, the count lines, the approval lines and "To do". It also has the text of the change and each other line that no step takes.

If the body is still too long, it is the shortest form. The shortest form gives fixed words, numbers and values of closed lists only, so it always fits. "To do" then gives one line for each kind of request with its count. The part of the gaps gives each line with its count and with no name, path or pattern. A notice below the count lines says which pieces the review left out. It names the part of the gaps only when a name, a path, a pattern, a number of a finding or a fact left that part. It names no command.

The first of the 4 steps does not take the text of a minor finding that waits for a person. Such a text leaves with the last step.

A line comment that is too long loses the paragraph "Not confirmed." and then the problem. If it is still too long, it gives only 3 lines: its first line with no title, its second line, and a fixed line. The fixed line says that the text is too long for GitHub.

### R17: The record gives the form before the post

Before the post, the record of the publication gives the form of the review and the place of each finding. A finding that the form does not show has the place "not in the review". A finding of the exception of [R9](#r9-a-finding-that-deep-review-left-has-no-text-with-one-exception) has the place "body". A finding that a person brought back also has the place "body".

When the engine reads the ledger, a second check refuses 2 kinds of publication. The first has a form that is not the recorded value of the setting. The second has places that do not follow the form.

### R18: The dry run, the log and the commands of the settings give the form

`publish --dry-run` prints the value of `publish.form` and its layer, and then the review in that form. The log of `publish` names the form. The commands that list the settings show `publish.form` with its values and its default.

### R19: An older run and an older engine

A run that an engine before this change recorded has no value of the setting. `publish` posts it in the form `report`.

An engine before this change treats `publish.form` as each setting that it does not know. It refuses the file of the repository and the file of `--config` with that name. It ignores the name in the file of the operator and in the file of the clone.

### R20: A script gives the 2 forms of one recorded run

A script reads a recorded run and prints its review in the form that the person names. It prints the count of the characters and of the characters in view, for the body and for each line comment. It appends nothing to the ledger, it starts no worker, and it does not read GitHub.

For a run with `requests`, the script prints each of the 2 forms. For a run with `report`, the script prints the form `requests` only after a replay of the writer gave the short texts. Before that, it refuses the run.

### R21: The README

The README describes the setting, the 2 forms, the parts of the form `requests` and the rules of the language. It says that the form `requests` does not show the record. It says that the report of the run shows the record on the machine of the person who ran the review. No text of a skill changes. The skills do not name the settings that give the form of the posted review, and `config show` lists each setting for the user.

### R22: The experiment has an end

The setting is an experiment. The measures [M1](#m1-the-size-of-the-2-forms-for-the-same-run) to [M6](#m6-what-a-reader-knows-after-30-seconds) compare the 2 forms.

The author decides which form stays when at least 3 reviews with `requests` are on pull requests ([PD18](#pd18-the-experiment-ends-after-3-posted-reviews)). The reviews of the acceptance runs count. A later proposal then removes the other form, or it keeps the 2 forms and gives the reason.

With 3 reviews, M2 to M4 give few data. The decision then depends mostly on M1, M5 and M6, and on what the author reads in the 3 reviews.

Until that decision, each proposal that changes the posted review says what it does for each form.

### R23: A new vision note replaces the note of 2026-12-20

This change adds a vision note with the date of its text and a Korean copy. The note of 2026-12-20 stays in the repository, and no person edits it. `AGENTS.md` names the new note as the latest note.

The new note has each sentence of the note of 2026-12-20, with the changes that the section "The words of the new vision note" gives. Its section "What changed from the last note" names each change and this proposal.

### R24: The acceptance runs

Real runs accept this change. Each run that starts a model has a cost estimate before it starts.

- Part 1: a run with `requests` in English reviews the pull request of this change, and `publish` posts its review. The script of [R20](#r20-a-script-gives-the-2-forms-of-one-recorded-run) gives the form `report` of the same run, and M1 compares them.
- Part 2: a run with `requests` in Korean posts its review on a pull request. The author reads each Korean text of it.
- Part 3: a run with `requests` posts a review with an open question and with a critical or major fix. The author of the change is not the person who ran the review.
- Part 4: a run with `requests` and an approving policy posts an approval.
- Part 5: a run with `requests` and `listed`, and a run with `requests` and `counted`, post their reviews.
- Part 6: the engine of this change gives the same form `report` as the engine before this change, for the record of one posted review. This part starts no model.
- Part 7: the program of the language checks each text of parts 1 to 5. The author reads the failures that it gives.

The acceptance names each case that its runs did not reach, as principle 12 requires.

## The words of the new vision note

This section gives the sentences of the note of 2026-12-20 that the new note changes. Each part of the note that this section does not name stays the same.

### N1: Principle 5 lets a surface give less than the record

The sentence to compare a proposal with becomes: "Each surface of the review starts with the status, the core of the change, the questions, and the departures. After them, a surface gives its readers what they must do or decide, and the report holds the full record."

The paragraph that starts with "Each surface shows the same record" becomes the paragraph below. Its sentence "A surface with less space gives less space to the evidence first" leaves the note, because the 4 rules below replace it. "The surfaces have different readers. The report goes to the operator, and it holds the full record. The review on a pull request and the short form in a chat go to readers who did not run the review. Each surface shows facts of the same record, and no surface shows a fact that the record does not have. The JSON form gives the full record to a program. The review on a pull request can be a shorter form, but it cannot leave the core out. The description of the pull request does not take the place of the core, because an agent often writes it and no review checks it against the code."

A new paragraph follows it. "A surface for readers who did not run the review can have one of 2 forms, and a setting selects the form. The first form shows the evidence after the first part, as the report does. The second form gives requests. A request is one thing that a reader must do or decide. This note does not say which form is better. The measures of the proposal of the review that gives requests decide it, and a later note records the result."

A second new paragraph gives the 4 rules of a form that gives requests. "A sentence is on the surface only if a reader of the surface acts differently because of it. We measure the accuracy of the surface by what a reader understands after a short read, and not by what the text contains. The surface gives the count of the findings that it does not show. The space of a text follows the decision that a reader makes with it: a question gets the space of its options, and a small fix gets a few lines."

The sentence "Three things stay for each finding, in each place: its record, its full text one step away, and the way to answer it." becomes: "The record keeps each finding, and the report gives each finding in full. A surface that asks something about a finding gives the way to answer it."

The sentence that says that the status gives the grade of the risk gets one more sentence after it. "A surface that gives requests can give the grade with the places where a person must look."

The list of what the principle does not permit gets one more sentence: "It does not permit a surface that shows fewer findings than the record and does not give their count."

### N2: Principle 1 says where the notice and the sources of an unverified statement are

The first 2 of the 4 conditions change. The first becomes: "A reader can see that the statement is not a verdict. A notice says that a model wrote it and that no verifier examined it. On a surface that gives requests, a label can take the place of the notice, such as what the review understands of the change." The second becomes: "The record keeps the statement and its sources, and code checks that each source exists. A surface gives the sources one step away from the statement, or it names the place in the code."

The sentence "This principle does not permit a summary that replaces its evidence." becomes: "This principle does not permit a summary that replaces its evidence in the record. A surface can show a short text of a finding, because the record keeps the evidence."

The paragraph about a reader who cannot open a piece of evidence gets 2 more sentences. "The record of a run is on the machine of the operator. A reader who did not run the review checks a request against the code of the change, and the request names the place and the condition."

### N3: Principle 6 gives the rules of the language

The sentence "The evidence for each statement is one step away from the statement, for the reader who wants to go deeper." becomes: "In the report, the evidence for each statement is one step away from the statement. On a surface that gives requests, a request names the place in the code and the condition, so that a reader can check it there."

A new paragraph follows the paragraph about the 2 kinds of text. "A text that deep-review posts follows the writing rules of Simplified Technical English: short sentences, one topic for a paragraph, the active voice, and one word for one thing. In each language, the text uses the words that an engineer who speaks the language uses. A name of a worker or of a step of deep-review is not such a word."

The list of what the principle does not permit gets one more sentence: "It does not permit a posted text that names a worker or a step of deep-review where a plain word says the same."

### N4: Principle 4 says where a finding without its question is shown

The sentence "The record keeps the question that the review did not ask, and the review shows the finding." becomes: "The record keeps the question that the review did not ask. The report shows the finding, and each other surface shows it or counts it."

### N5: Principle 8 says how a surface of requests gives the conditions

A new paragraph follows the list of the 4 conditions. "The report gives each condition that is true. A surface that gives requests gives a departure from a rule as a request. It gives a change to a public interface or an effect on many files as a place to look and what goes wrong there. A fix whose verdict is only `PLAUSIBLE` says in its own text what the review did not confirm. Such a surface can limit the number of the places. A change to a public interface and an effect on many files each keep one."

### N6: Principle 13 lets a surface count the findings that a setting left

The sentence "The first part of the review says that the setting left findings, and the review shows each finding that the setting left." becomes: "The first part of the review says that the setting left findings, and it names the setting. The report shows each finding that the setting left, and each other surface shows them or gives their count."

### N7: The list "How to use this document" gets 2 items and one more sentence

The first item gets one more sentence: "A program that reads the surface receives the text of a fold, so a fold is not free."

The list gets 2 new items. "It leaves a finding out of a surface, and the surface does not give the count." "It posts a text that does not follow the rules of the language of principle 6."

### N8: The terms

The section "Terms" gets these terms. "**Request**: one thing that a reader of a surface must do or decide about the change: a fix, an answer, a choice, a new review, or a decision to accept or reject." "**Form**: how a surface for readers who did not run the review gives the record: as the report does, or as requests." "**Record**: all that a run decided and found, with its evidence. The ledger holds it."

The last sentence of the term "Status" becomes: "They say what the review found, what it asks, and the grade, when the surface gives the grade there."

The term "Core of the change" becomes: "what the change does and why. The report gives it in a few sentences, and a surface that gives requests gives it in one or two."

### N9: The table of the departures that stay gets 5 rows

The row of the review that always posts stays, and it now names the shortest form of each of the 2 forms.

The table gets these rows.

- The premise and principles 1 and 5, the review that gives requests: a reader of the pull request who did not run the review cannot open the record, now or later. The review does not say where the record is.
- Principle 1, the review that gives requests: the problem, the request and the condition of a finding, and each place to look, are unverified statements. They have no label that says so. The first line of a finding says only how the review checked the finding.
- Principle 6, the review that gives requests: the form `report` does not follow the rules of the language.
- Principle 8, the review that gives requests: a finding that deep-review left as intended gets a line only when its decision settled a choice by the stated intent of the change.
- Principle 13, the review that gives requests: a layer other than the file of the repository can set the form of the posted review.

### N10: The other parts

The premise does not change. Figure 2 gets a new caption, because a surface of requests does not show the second layer: "The report has 2 layers: what a reader reads first, and the evidence behind it. A surface that gives requests shows the first layer and the requests."

The section "What changed from the last note" of the new note names N1 to N9 and this proposal. It keeps only the part "The departures that stay" of that section of the note of 2026-12-20, with the rows of N9. There, "new words of this note" becomes "new words of the note of 2026-12-20", and each short name of a proposal gets its path. It keeps no other text of that section, because that text compares with the note of 2026-11-05.

The paragraph "Status" at the start gets the date of the new note. It says that the new note replaces the note of 2026-12-20.

## The earlier items that this proposal amends

Each amendment applies only to a review with `requests`. With `report`, each earlier item applies as written.

### A1: R9 and R10 of the review on the pull request

[R9](2026-11-01-review-on-the-pull-request.requirements.md#r9-the-body-is-the-brief-for-a-reader-of-the-pull-request) makes the body the brief of the run. With `requests`, the body has the parts of R3 of this proposal. [R10](2026-11-01-review-on-the-pull-request.requirements.md#r10-a-comment-on-its-line-for-each-fix-and-each-question) stays for each finding that the review asks about at the post: a fix or a question on the diff gets a comment, and R11 of this proposal gives its form.

### A2: R3, R4, R10, R11 and R12 of the review that reads as a report

[The review that reads as a report](2026-11-04-review-that-reads-as-a-report.requirements.md) gives the counts of how the review worked and the major findings by area. It also gives the line of how deep-review checked each finding, a line for each refuted candidate, and the part about trust. With `requests`, the body has none of them. The first line of a finding gives how deep-review checked it.

### A3: R1 to R4 and R6 of the core of the change on the pull request

[The core of the change on the pull request](2026-11-09-core-of-the-change-on-the-pull-request.requirements.md) opens the review with the core and its reason. It also gives the sources of the core and the notice of who wrote it. With `requests`, the core is the text of R6 of this proposal, after the count lines, and the label is its only notice. The reasons to look are the items of R8 of this proposal.

### A4: R5 and R14 of the review in the words of the writer

[R5](2026-11-12-review-in-the-writers-words.requirements.md#r5-each-fact-is-shown-as-data-beside-the-text-it-belongs-to) shows each fact as data beside its text. With `requests`, a line comment shows as data only the severity and how deep-review checked the finding. [R14](2026-11-12-review-in-the-writers-words.requirements.md#r14-being-understood-comes-first-in-the-writers-text) puts a text that a reader understands before a short text. For the texts of Table 6, the limits apply first, and the writer makes the text clear inside them.

### A5: R4 to R12, R14 to R16 of the status first

[The status first](2026-12-15-review-body-status-first.requirements.md) gives the order of the body, the status table, the core with its fold, and the sections with their folds. It also gives the approval block with its fold, the order of the pieces that leave, and the shortest form. With `requests`, R3 to R10 and R16 of this proposal give them.

### A6: R1 to R5, R9, R10 and R14 of the line comments

[The line comments](2026-12-15-review-line-comments-need-first.requirements.md) give the first line, the second line for each finding, and the text of a fix. They also give the fold of the decision, the verdict with its evidence, and the shortest comment. With `requests`, R11 and R16 of this proposal give them. The second line is present only when the finding waits for a person, or when a person answered it.

### A7: R4 of the minor findings in the posted review

[R4](2026-12-20-minor-findings-in-the-posted-review.requirements.md#r4-with-listed-the-list-of-the-minor-findings-holds-the-finding-in-full) puts a listed finding in the list in full. With `requests`, the list holds the finding in the form of R11 of this proposal.

### A8: R2 and R5 of the review that always posts

[The review that always posts](2026-11-14-review-that-always-posts.requirements.md) gives one order of the pieces that leave, and one shortest form. With `requests`, R16 of this proposal gives them.

### A9: The risk of a change and what a review asks

The proposal of [the risk of a change](2026-12-03-risk-of-a-change.requirements.md) shows the text and the reasons of the risk in the posted review. The proposal of [what a review asks](2026-12-06-what-a-review-asks.requirements.md) shows each finding that a setting left, in a fold. With `requests`, the review gives the grade line and the places of R8, and it counts the findings that a setting left.

## Metrics

Each measure says where its data is, as principle 10 requires. The threads, the replies and the commits are on GitHub. The answers and the places are on the ledger of each run.

### M1: The size of the 2 forms for the same run

For each run with `requests`, the script of R20 gives 2 counts for the body and for each line comment, in each form. The counts are the characters and the characters in view. The aims are a body of 2,000 characters in view at most in English, and a comment of a fix of 1,000 characters at most. An aim is a measure. Code removes no text to meet it.

### M2: What the author of a change does with each request

For each request of a posted review, a person records what followed: a fix on the branch, a reply, a resolved thread, or nothing. The measure compares the 2 forms. Before this change, the 102 threads of the readability report had no reply and no resolved thread.

### M3: What follows a line of "Where an engineer must look"

For each line of the part, a person records what followed: a reply, a change, a grade that a person recorded, or nothing. A line after which nothing follows in most reviews is a text on which no reader acts.

### M4: The lines of the exception of R9, and the findings that the rule does not reach

The measure counts the lines of the exception in each review. It also counts the critical or major findings that deep-review left as `intended` with no choice that the stated intent of the change settled. A person reads each of them and says if a text of the change permits the result.

### M5: The failures of the language in the texts of the writer

The record of each run with `requests` gives the failures of the texts of the writer. The measure gives their count for each rule, and the number of the texts. The author then knows if the writer follows the rules with one attempt.

### M6: What a reader knows after 30 seconds

In parts 1 to 3 of the acceptance runs, a reader who did not run the review reads each form for 30 seconds. The reader then says what the review asks, what the reader must do, and where the review does not vouch for the change. The measure compares the answers with the record. The first reader is the author. Thus the measure is of one reader, and the acceptance says so.

## Product Decisions

### PD1: The posted review is a request and not a copy of the record

The author gave the direction on 2026-12-22. A reader who must respond to the review needs a part of the record or a text made from it. A text that shows each fact for accuracy is a load on the reader, and the reader then does not find the true facts.

The 4 rules of the form follow from that direction. A sentence is in the review only if a reader of the pull request acts differently because of it. The accuracy of the review is what a reader understands after a short read. The review gives the count of what it does not show. The space of a text follows the decision that a reader makes with it.

Rejected: a shorter form `report` with more folds. A fold does not remove a text for a program, and the folds of pull request #177 already hold 39,708 characters.

### PD2: A setting selects the form, and its default is the form as before this change

The author asked for a setting on 2026-12-22, because the author is not sure which form is better. The name is `publish.form`, and the values are `report` and `requests`. The author accepted them.

The group is `publish`, as for the settings of the minor findings. The value `report` uses the word of the proposal that made that form, the review that reads as a report. The value `requests` names what the review gives.

The default is `report`. A repository that sets nothing gets no different review.

### PD3: The record is not on the pull request, and no sentence points to it

The author decided on 2026-12-22 that deep-review does not write the record on the pull request for now. A reader sees it only with the command of the report, on the machine of the person who ran the review.

The author also decided that the body has no sentence that names that command. The person who ran the review knows the command. For each other reader, the sentence has no use.

How a reader who did not run the review reads the record is a question for a later proposal. This proposal knows 3 ways. The first is a reply that gives the record of one finding when a reader asks. The second is a check run, when a GitHub App posts the review. The third is a page that has the same access rules as the repository.

### PD4: A minor fix follows the settings of the minor findings

The author decided on 2026-12-22 that the thread of a minor fix follows `publish.minor.fix`, with no change. This proposal recommended no thread for a minor fix as the behavior of the form. The author kept the setting as the one place that decides it.

### PD5: The core is one or two sentences

The author decided on 2026-12-22 that the core is one or two sentences in the form `requests`. A feature that makes a change easy to understand is a different feature for later.

The author of the change knows the change. For that reader, the sentences show if the review understood the change. For a reader with little context, they say what the pull request is about.

### PD6: A finding that deep-review left gets a line only when the change itself accepts the result

The first form of this proposal gave one line to each critical or major finding that deep-review left. The author asked if that depends on the reason for which deep-review left the finding. It does, and Table 4 gives the result for each reason.

Only one case meets the 4 rules of PD1. When the change itself states that it accepts a result, the review stops its judgment on a text of the party under review. If an agent wrote the change and that text, no person decided to accept the result. A person with the right to decide acts on that line.

When a text of the repository at the base permits the result, a person decided it before the change. When a second fix removes the finding, the request of that fix covers it. A choice between 2 shapes of the code has no effect that a user sees.

### PD7: A defect that is older than the change is counted and has no line

The first form of this proposal gave such a critical or major finding one line as a candidate for later work. The author asked if the 2 cases meet the 4 rules of PD1. This case does not. The action that follows, an issue or a later change, is not an action on this pull request. In a text of requests, a reader can take the line for a request.

### PD8: The first version changes the texts of the writer

The writer of this document recommended a first version that uses only the texts that the record has before this change. A line comment then has about the size of its part in view before this change, 1,347 to 3,611 characters for pull request #177. On 2026-12-22 the author decided that the first version changes the texts of the writer.

### PD9: Each posted text follows 2 rules of the author

On 2026-12-22 the author gave 2 rules for each text that the review posts. The text follows ASD-STE100. In each language, the text uses the words that an engineer who speaks that language uses.

This proposal applies the 2 rules to the form `requests`. Thus the writer writes each text of that form as a short text, and Table 6 has no exception. The form `report` is the base of the comparison, and it stays as it is.

The standard is for English. For Korean, this proposal applies its rules that do not depend on English, and the rules of the guide `fluent-korean` (<https://github.com/snflkd/fluent-korean>). The author accepted this on 2026-12-22.

### PD10: The Korean text says PR, 머지 and 코멘트

The Korean words of the form `report` are 풀 리퀘스트, 병합 and 댓글. The pages of GitHub are in English, and an engineer who speaks Korean says PR, 머지 and 코멘트. The author accepted these 3 words for the form `requests` on 2026-12-22. The Korean words that the author settled before stay: 지적 사항, 질문, 미답변, 답변, 엔지니어가 할 일 and 엔지니어가 살펴볼 곳.

### PD11: The aim for a comment of a fix is 1,000 characters in English

The first form of this proposal gave 600 characters. The example of R11, in full short sentences, has 955 characters in English. The same text in Korean has about 565 characters. The author accepted the aim of 1,000 on 2026-12-22.

### PD12: The experiment ends with a decision, and one form leaves

On 2026-12-22 the author accepted 2 points. The proposal names the measures that decide. A later proposal removes the form that the author does not select. With 2 forms, each change to the posted review edits the fixed words of 2 forms in 2 languages.

### PD13: The new vision note is part of this change

On 2026-12-22 the author asked that this proposal also changes the principles of the vision note. The note of 2026-12-20 says that no person edits it, and that a later note replaces it. Thus this change adds a new note.

The new principle 5 permits the 2 forms and does not say which is better. The reason is PD2: the author is not sure yet.

On 2026-12-22 the author also decided that the pull request of this change holds the new note. The other option was a pull request of its own before this change, as the note of 2026-12-20 had.

### PD14: A run with `requests` records the texts of the 2 forms

The writer of this document recommended this point, and the author decided it on 2026-12-22.

The purpose of the setting is a comparison. The most direct comparison shows one run in its 2 forms. Thus the writer of a run with `requests` writes the texts of the form `report` and the texts of Table 6.

Rejected: only the texts of Table 6. The task of the writer is then smaller, but no run shows its 2 forms without a replay of the writer.

### PD15: The stated intent of the change is the test of the exception of R9

The writer of this document recommended this test in the first form of the proposal. On 2026-12-22 the author decided to keep it. The author also decided that a change of the test, or a different test, is outside this change.

The record says by which step a decision settled a choice. The step `intent` is the stated intent of the change: its commit messages, and a proposal or a document that the change adds or names. The step `contract` is what the repository states: a document, a comment, a type or a test. The record does not say if the change itself wrote the text of a step `contract`.

This proposal uses the step `intent`, which the record has, and it changes no other worker ([NG11](#ng11-no-change-to-the-decider-the-verifier-or-the-assessor)).

The author decided with a count of the recorded runs on the machine of the author. The author keeps these records outside the repository, and this proposal gives only their counts. The records are of 2026-10 to 2026-12. They hold 39 critical or major findings that deep-review left as `intended`. Eight are of runs before the record had the step of a settled choice.

Of the other 31 findings, 26 have the step `intent`. Three have the step `contract` and no step `intent`. Two have no settled choice, and they are of 2026-11-07.

In each of these 5, the grounds of the decision name a text that the change itself wrote: a test, a design document, a commit message or the proposal of the change. The writer of this document read the grounds, and did not compare them with the diffs. Thus the test gives no line to 5 of the 31 findings.

Two other tests are not part of this change. The first gives a line to each critical or major finding that deep-review left as `intended`. The second adds one fact to the output of the decider: if the change itself wrote the text that permits the result. After the count, the writer of this document recommended the first of them. The author kept the test of R9.

### PD16: A failure of the language removes no text and starts no second writer

A text that is too long or that uses a name of a worker is still a true text. The review keeps it, and the record keeps the failure for M5. A failure of a fact, such as an option that the record does not have, has the same effect as before this change. It gets one more attempt, and then it removes the text.

The first form of this proposal gave one more attempt of the writer for a failure of the language. The design review showed 2 results of that rule. A second writer gives its whole answer again, with a budget of 8 USD and a limit of 30 minutes. A review such as the one of pull request #177 has about 40 short texts, so one long sentence can start it in many runs. If an interruption also stopped the first writer, the refused answer blocks the run.

If M5 shows too many failures, a later change can add the second attempt.

### PD17: The number of the finding stays in the first line

A reader matches a line of "To do" with its comment by the number. The person who ran the review gives the number to the commands of deep-review.

### PD18: The experiment ends after 3 posted reviews

The writer of this document recommended 20 posted reviews from 2 repositories or more. On 2026-12-22 the author decided on 3 posted reviews.

The acceptance runs of R24 post 6 reviews with `requests`. Thus the author can decide after the acceptance runs. The measures of what readers do after a post, M2 to M4, then have few data ([RK15](#rk15-three-reviews-are-a-small-base-for-the-decision)).

## Against the vision note

This section compares the proposal with [the vision note of 2026-12-20](../2026-12-20-vision.md). The new note of R23 changes the sentences that N1 to N8 name. The departures that stay are in N9.

### V1: Principle 5, the same record on each surface

The principle says: "Each surface shows the same record". The form `requests` shows a part of the record and texts made from it. The proposal departs from that sentence, and N1 changes it. The reason is PD1.

### V2: Principle 5, the 3 things that stay for each finding

The principle says that the record, the full text one step away and the way to answer stay for each finding, in each place. With `requests`, the full text is in the report on the machine of the operator. A reader of the pull request who did not run the review cannot open it. The proposal departs from that sentence. N1 changes the sentence, and N9 lists what stays a departure.

### V3: Principle 5, the first part and the core

The principle requires the status, the core, the questions and the departures before the evidence. The form keeps the 4 pieces. The heading and the count lines are the status. The grade is in "Where an engineer must look", and N1 permits that. The core is the text of R6.

"To do" lists each open question and each open fix against a written rule first. The exception is a minor question that the value `counted` leaves out, as before this change. The proposal follows this part of the principle.

### V4: Principle 1, the conditions of an unverified statement

The principle requires that the text says that a model wrote the statement, and that the sources are one step away. With `requests`, the label of the core says what the review understands, and the sources are in the record. The short texts of a finding have no notice. The proposal departs from the first 2 conditions, and N2 changes them.

The short texts of a finding and the places to look depart from the new first condition too, because they have no label. The author asked for a review with less text, and a label on each text adds text that changes no action. N9 lists this departure. The third condition stays: each count, severity and grade that the form shows as data comes from the record.

### V5: Principle 1, a reader who cannot open a piece of evidence

The principle says that the review says so when a reader cannot open a piece of evidence. With `requests`, the review does not say where the record is ([PD3](#pd3-the-record-is-not-on-the-pull-request-and-no-sentence-points-to-it)). The proposal departs, and N9 lists the departure.

### V6: Principle 6, the evidence one step away and the words

The principle puts the evidence for each statement one step away. With `requests`, a reader checks a request against the code. N3 changes the sentence. The rules of the language of R14 are new, and N3 adds them to the principle.

### V7: Principle 8, when a person must look

The principle names 4 conditions. With `requests`, a fix against a written rule is a request in "To do". A fix on a `PLAUSIBLE` verdict says in its comment what deep-review did not confirm. The other 2 conditions each get one place in "Where an engineer must look". The grade and each fact not confirmed are in the review. N5 says this for a surface of requests.

The rule of the exception of R9 does not reach each finding that the change itself accepts ([RK4](#rk4-the-test-of-the-exception-of-r9-does-not-reach-each-case)). N9 lists that departure.

### V8: Principle 13, a setting that decreases what a review asks

The principle requires that the review shows each finding that a setting left. With `requests`, a count line names the setting and gives the count. The proposal departs from that sentence, and N6 changes it.

The principle also requires that a person writes the setting, and that the review does not use settings that its own change edited. `publish.form` is repository-first, and the engine reads the file of the repository at the base. But the file of the operator, the file of the clone and the command line can also set it. In a workflow, a change can edit the command line. N9 lists that departure, as the note of 2026-12-20 lists it for the approving policy.

### V9: Principle 4, a question that a setting answers

The principle says that the review shows the finding of a question that a setting answered. With `requests`, the review counts it. N4 changes the sentence.

### V10: Principles 2, 3, 7 and 9

The record, the decisions and the answers do not change. An answer comes from the same command as before this change. The setting is an input of the second kind of principle 9: a person writes it by hand. The proposal follows these principles.

### V11: Principle 10, answers are labels

M2 and M3 use what readers did with a review. These labels are on GitHub and not on the ledger. The proposal says where the data of each measure is.

### V12: Principle 12, a real run is the gate

R24 gives the real runs. Part 6 starts no model, and the acceptance does not count it as a real run.

### V13: The list "How to use this document"

The form `requests` decreases the text in view and the text in folds. It leaves no core, no question and no open fix against a written rule out of the review. The exception is a minor question that the value `counted` leaves out, as before this change. It shows the core with a label that says whose judgment it is.

The proposal is against one item: "It shows an unverified statement in a form that a reader can take for a verdict." The short texts of a finding have no label. V4 gives the reason, and N9 lists the departure.

## Risks

### RK1: A reader who did not run the review cannot read the record

The author of a change, in a team where an automation runs the review, has only the posted text. If a request is not clear, that reader has no second text to read. Mitigation: R11 requires that a request names the place and the condition, and M2 shows requests after which nothing follows.

### RK2: A short text leaves out a condition or states it wrongly

The writer makes a text of 600 characters from the record, and no verifier examines it. A wrong short text is the only text that a reader of the pull request has. Mitigation: the record keeps the full finding, and the acceptance runs compare each short text with it.

### RK3: A wrong severity gives a large problem a small space

The space of a finding follows its severity and what it asks. When the severity of a finding is too low, its request can be in a folded list. This risk is the same as before this change for the settings of the minor findings.

### RK4: The test of the exception of R9 does not reach each case

The step `contract` can rest on a text that the change itself wrote, such as a test that the change adds. Such a finding gets no line. A finding that deep-review left as `intended` with no settled choice also gets no line. In the recorded runs of the author, 5 of 31 such critical or major findings are of these 2 kinds. The author accepted this result for this change ([PD15](#pd15-the-stated-intent-of-the-change-is-the-test-of-the-exception-of-r9)). M4 counts these findings.

### RK5: Two forms cost each later change

Each change to the posted review edits 2 forms, and the fixed words are in 2 languages for each. Mitigation: R22 ends the experiment.

### RK6: The check of the language gives a failure for a correct text

A correct sentence can have more than 25 words, and a repository can use a word of Table 7 with its own meaning. M5 then counts a failure that is none. Mitigation: the check counts a code span as one word, and a failure removes no text and starts no writer.

### RK7: A reader takes the rules for the full standard

The form follows the writing rules, and no program checks the words against the dictionary of the standard. Mitigation: no text of deep-review names conformity.

### RK8: The task of the writer grows in a run with `requests`

The writer writes the texts of 2 forms. The run then costs more and takes longer. The acceptance runs measure the difference. The author accepted this cost ([PD14](#pd14-a-run-with-requests-records-the-texts-of-the-2-forms)).

### RK9: A reader takes the core for a verified statement

The label says what the review understands, and no notice says that a model wrote it. Mitigation: the label names the review as the source, and it says "understands" and not "confirmed".

### RK10: The condition that closes a thread does not prove the fix

The writer writes the condition, and no verifier examines it. An author of a change can close a thread on a condition that is too weak. Mitigation: the acceptance runs read each condition against the recorded fix.

### RK11: Three places are not sufficient for a large change

A change with 4 or more places that need a look shows 3. Mitigation: each condition that is true keeps one place, and the grade line is always present.

### RK12: An engine before this change refuses a repository that sets the setting

A repository that sets `publish.form` in its file needs the engine of this change on each machine that reviews it.

### RK13: Nobody acts on a defect that is older than the change

The form counts such a finding and gives no text. Only the person who ran the review sees it, in the report. The author accepted this result ([PD7](#pd7-a-defect-that-is-older-than-the-change-is-counted-and-has-no-line)).

### RK14: The evidence is of one repository and of one organization

The sizes are of one review of this repository. The counts of the second step are of one organization, and the author keeps them outside the repository.

### RK15: Three reviews are a small base for the decision

The author decides after 3 posted reviews ([PD18](#pd18-the-experiment-ends-after-3-posted-reviews)). Three reviews show the size of each form and what one reader understands. They do not show what the authors of changes do with a request in most cases. The later proposal of R22 says on which data the decision rests.

## Open Questions

This proposal has no open question. On 2026-12-22 the author answered the 4 questions of its first form. PD13, PD14, PD15 and PD18 record the answers.

## Terms

- **The author**: with no other word, the author of this proposal.
- **Author of the change**: the person or the agent that wrote the change. The vision note names this role the author.
- **Operator**: the person or the automation that runs deep-review. A posted text says "the person who ran the review".
- **Posted review**: the review that `deep-review publish` posts on a pull request.
- **Body**: the text of the review that is not a line comment.
- **Line comment**: a comment of the review on one line of the diff. GitHub shows it as a thread.
- **Thread**: a line comment with the replies below it. It stays open until a person resolves it.
- **Fold**: a part of the body that a reader opens with one click. A text in a fold is not in view.
- **In view**: not inside a fold.
- **Record**: all that a run decided and found, with its evidence. The ledger holds it, on the machine of the operator.
- **Report**: the surface that shows the full record to the operator.
- **Form**: how the posted review gives the record. The 2 forms are `report` and `requests`.
- **Request**: one thing that a reader of the pull request must do or decide about the change: a fix, an answer, a choice, a new review, or a decision to accept or reject.
- **Count lines**: the lines below the heading of the form `requests`. They give the number of the findings and of the requests.
- **Short texts**: the texts of Table 6, which the writer writes for the form `requests`.
- **Writer**: the worker that writes the sentences of the posted review. The writer is not the author of the change.
- **Fix against a written rule**: a fix that departs from a rule of the repository. A person accepts or rejects it.
- **Finding that deep-review left**: a finding with the decision `leave`. The review asks for no fix of it.
- **Stated intent of the change**: what the change itself says about its purpose, in a commit message or in a file that the change adds. It is one of the steps with which a decision settles a choice.
- **Demand**: what the review asks of the change for one finding. The fix pass and the approval decision read it.
- **Fix pass**: the part of a run that applies the fixes. A posted text of the form `requests` does not use this name.
- **Second step**: a session of a model in the organization of the records. It reads the review of the engine and posts its own review.
- **Rules of the language**: the rules of R14.
- **Shortest form**: the form of the review that the engine posts when no longer form fits GitHub.
- **Acceptance runs**: the real runs that a change must pass before its merge, as principle 12 requires.
- **Experiment**: a setting or a value that a later proposal keeps, changes or removes after its measurement.
