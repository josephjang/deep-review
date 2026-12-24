# Product Requirements: The review value of a finding

Technical part: [2026-12-24-review-value-of-a-finding.design.md](2026-12-24-review-value-of-a-finding.design.md).

## Summary

deep-review reviews a change with a series of workers. A worker is one session of a model that does one task of the review. The engine is the program of deep-review, and it records each answer of a worker on the ledger. The ledger is the append-only record of a run, and a run is one review of one change. This document defines its terms at the end, in the section [Terms](#terms).

A finding is one defect that the review reports. Before this change, the record of a finding answers 3 questions:

- The severity says how bad the defect is: `critical`, `major` or `minor`.
- The verdict says what the verifier found: `CONFIRMED` or `PLAUSIBLE`.
- The decision says what deep-review does about the finding: `fix`, `ask` or `leave`.

A person who reviews a change asks a fourth question before the person writes a comment. Is this comment worth the time of the author of the change? No part of the record answers that question.

This document names the answer the review value of a finding. A request on the pull request has a benefit and a cost for the author of the change. The review value says if the benefit is larger than the cost. It has 2 values, `high` and `low`.

After this change, a new worker, the valuer, runs in each run of a pull request. For each finding that the review asks about, the valuer records 3 facts:

- the added information: does a text of the change already state the result that the finding names?
- the actionability: can the author of the change remove the defect in this change?
- the action cost: what must the reader of the request have to check the finding?

The action cost has a second part: the response that the request asks for, an answer or an edit. Code reads that part from the decision, and no worker judges it.

Code reads the review value from the severity and the 3 facts, with a table. No worker judges the size of the harm or its likelihood a second time, because the severity already contains them.

A person can record their own value with `deep-review answer --finding <number> --review-value high|low`. Then the value of the person applies, and the facts of the valuer stay on the record. The report and the JSON form of the report show the review value of each finding.

A script, `npm run value-of`, counts the requests of a review 2 times. The first count is the run as it is. The second count has each `low` finding as a minor finding. For each count, the script gives the conditions of an approval that use the ledger. The script starts no model.

This change adds a record. The review on a pull request, the fix pass and the approval decision do not read the review value. A later proposal can let a setting use it. That proposal needs the record and its measurements first.

The review value is the first case of a general concept, the value of an action. The section [The value of an action](#the-value-of-an-action) states that concept and its rules.

## Problem

### A reviewer selects, and the record has no field for the selection

A person who reviews a change finds more defects than the person writes down. The person selects. The selection uses the size of the harm and its likelihood.

The selection also uses 3 other things. The first is what the author of the change already knows. The second is what that author can do. The third is the work that the finding costs its reader.

deep-review records the first 2 things in the severity. It records none of the other 3. Thus a review asks for each critical and major finding in the same way. A finding that repeats what the description of the pull request says gets the same request as a finding that nobody expected.

### An outside step removes most critical and major requests

One team runs deep-review from a pipeline outside this repository. The pipeline has a second step, and this document names it the outside step. In the outside step, a model examines each critical and major finding again before the post. It reads the description of the pull request, the linked issues and the design records of the repository. It then keeps the finding, lowers its severity or rejects it.

Table 1 gives the counts of 51 reviews that the pipeline posted from 2026-12-14 to 2026-12-23. In these counts, a request is each finding with the decision `fix` or `ask`. The approving policy of the counts is `minor-ok-any-worst-case`. The counts are from a report that the author keeps outside this repository, because the repositories of that team are private. This proposal did not compute them again.

| Count | Value |
|---|---|
| Critical and major requests of deep-review | 148 |
| Requests that the outside step kept | 35 |
| Requests that the outside step lowered to minor | 91 |
| Requests that the outside step rejected | 20 |
| Requests that the outside step moved to a later change | 2 |
| Reviews that the pipeline approved | 34 |
| Reviews that deep-review alone approves | 13 |

Table 1. What the outside step did with the requests of 51 reviews.

The outside step is private, and it runs on one machine. On 2026-12-24 the author said that the author does not want to keep such a step apart from deep-review. The author wants its judgment in deep-review first, and the author accepts that a later change can remove that judgment again.

### The outside step is not a correct answer

In the same 51 reviews, 4 human reviewers wrote 51 findings that prevent a merge. Seven of them are requests that the outside step lowered to minor. The authors of the changes made the fix for 5 of the 7.

The same report applied rules to the recorded findings. One rule does not raise the severity of a rare failure. That rule alone removes 6 requests that the outside step kept and 3 requests that a human reviewer wrote again. It also causes one wrong approval.

Thus the judgment of the outside step is one approximation of a label, and it is wrong in both directions. A new judgment in deep-review needs a measurement against what people did, and not only against the outside step.

### Most of the difference is a difference of severity

Table 2 gives the causes of the 113 requests that the outside step did not keep. A model classified the causes from the reasons that the outside step wrote. No person checked each one.

| What the outside step used and deep-review did not | Requests |
|---|---|
| The size of the effect: a small effect is `major` when the result is wrong and frequent | 36 |
| A rare failure that nobody notices: the severity goes up one step | 29 |
| The intent: the description, an issue or a design record already states the behavior | 18 |
| A later pull request of the same series holds the answer | 10 |
| Code of a different repository decides the answer | 8 |
| The defect is older than the change | 5 |
| Evidence in the same repository that the review did not find | 4 |
| A fact of the deployment | 3 |

Table 2. The causes of the 113 requests that the outside step did not keep.

The first 2 rows are 65 of the 113 requests. They are judgments of the size of the harm and of its likelihood. The ranking worker already makes both judgments. It gives each finding an effect, a reach and a recovery. It reads the severity from a table ([R1 of the rubric for the severity](2026-11-05-severity-rubric.md#r1-a-severity-is-read-from-three-values-and-a-table)). The reach says who meets the defect, so it is the likelihood.

A first description of the review value had 5 factors. They were the likelihood, the size of the harm, the added value of the information, the actionability, and the cost of review and response. With these 5 factors, a second worker judges the likelihood and the harm again. Then one fact has 2 answers on the record. The rubric for the severity refused this for the same reason: such a grade "would count one fact twice" ([its R2](2026-11-05-severity-rubric.md#r2-what-a-severity-is-not-graded-by)).

### The record cannot keep a finding and also say that the change states its result

Only one worker gets the title and the description of a pull request. That worker is the namer, which finds the related repositories ([R16 of a review that reads related repositories](2026-12-09-related-repositories.requirements.md#r16-only-the-namer-reads-the-description-of-the-pull-request)). The decider reads the commit messages and the documents that the change adds or names. When such a text settles the choice of a finding in favor of the code as it is, the decider leaves the finding as `intended`. Then the review asks nothing about it.

Thus the record has 2 states for a finding that the change speaks about. The review asks for it in full, or the review asks nothing. There is no state that says: the defect is real, its severity stays, and the author of the change already wrote the result down.

A text of the change is also not a fact. A description can say that a result is intended, and the result can still be a defect. The risk of a change states the rule: "A statement is not a confirmation" ([its R5](2026-12-03-risk-of-a-change.requirements.md#r5-what-the-assessor-could-not-confirm-and-the-worst-case)).

### The verdict does not select the requests

A reader can take `CONFIRMED` and `PLAUSIBLE` for 2 degrees of confidence. They are not. The prompt of the verifier says that the verdicts "say what happens next, not how sure you feel". For a finding of design or of cleanup, `PLAUSIBLE` says that the fix is outside the change, or that a choice stays. The record keeps that difference: a `PLAUSIBLE` verdict has a field `unconfirmed` with the kind `fact` or `choice`.

The counts agree. The outside step did not keep 44 of the 59 `CONFIRMED` requests, and it did not keep 69 of the 89 `PLAUSIBLE` requests. Thus the verdict alone does not say which request is worth the time of its reader.

### A judgment of value can differ between 2 runs

On 2026-12-24 the author said that a judgment of value is not exact. Two people judge the same finding differently, and a model can judge it differently in 2 runs. The author accepts some difference, and the author is not sure how much.

A difference has a low cost for a small finding. It has a high cost for a serious defect, if one run asks for the fix and the next run does not. A design for the review value must limit the second case, and it must measure the difference.

## Goals

Each finding that a run of a pull request asks about has 3 facts on the ledger. Each fact has a basis that a person can check. Code reads the review value from these facts and the severity, so the same record and the same table always give the same value.

A person can replace a review value with one command, and the value of the person is an event on the ledger.

A reader of the report sees the review value in the block of each finding, with a notice that a model gave its facts. A program that reads the JSON form gets the value and the facts as fields.

The author can measure the review value before a behavior uses it. One script counts what a review asks with the value and without it. One replay runs the valuer again on a recorded run, so the author can compare 2 answers for the same findings.

The engine asks the same things of a change as before this change. It posts the same review, and it makes the same approval decision.

## The value of an action

This section states the general concept. On 2026-12-24 the author said that 2 steps are a good idea. First, the proposal states the general concept and its rules. Second, the first build is only for the request on a pull request. The author decided [AV3](#av3-code-reads-a-value-from-facts-with-a-table) and [AV4](#av4-one-worker-judges-a-fact-and-each-value-reads-it) for the review value on the same day. The other rules are a recommendation of this proposal.

### AV1: A finding and an action are 2 records

A finding says what is wrong. An action says what deep-review does about it. The severity, the verdict and the origin are facts of the finding, and no value of an action changes them. A finding with a low value keeps its severity, and the record keeps the finding.

Fields that grade defects keep the 2 things apart in the same way. A bug tracker has a severity and a priority ([F5 of the report on other fields](../reports/2026-11-05-severity-across-fields.md#f5-the-grade-of-the-harm-and-the-decision-are-separate)). The summary of that report says that the severity of deep-review "does both jobs in one word".

### AV2: A value belongs to one finding and one action

deep-review can take 3 actions for a finding: a fix, a question, or a request on the pull request. It can also take no action. A request on the pull request tells the author of the change what the review asks for a finding.

Each action has its own benefit and its own cost. This document names that cost the action cost. A fix removes a risk, and it adds code that can be wrong. A question gets an answer, and it uses the time of a person. A request on the pull request gives information, and its reader must check it.

Thus one finding can have a high value for one action and a low value for a different action. The review value is the value of one action: the request on the pull request.

### AV3: Code reads a value from facts, with a table

A value is not one judgment of a model, and it is not a score. A worker gives a small number of facts. Each fact answers one question from the evidence, and it has a basis. Code reads the value from the facts with a table.

The rubric for the severity made the same decision, for the same reason. A grade that a model selects as a whole is not the same in 2 runs ([its PD1](2026-11-05-severity-rubric.md#pd1-the-values-are-facts-and-the-severity-is-read-from-them) and [its PD10](2026-11-05-severity-rubric.md#pd10-a-table-not-a-score)). A person can read a table and can disagree with one cell.

### AV4: One worker judges a fact, and each value reads it

A fact has one answer on the record. If a value needs a fact that the record already has, code reads that fact. No second worker judges it again. The review value reads the severity, and it does not judge the harm or the likelihood.

### AV5: A missing fact gives no low value

When a worker does not know a fact, it does not record the answer that lowers the value. When 2 answers fit, the worker records the answer that gives the higher value. When a worker gives no answer, the finding has no value, and the report says so.

### AV6: A person decides what follows from a value

A value alone changes nothing. A behavior that uses a value needs a setting that a person wrote, and code applies the setting. A person can record a value that replaces the value of deep-review. These are the rules of principle 13 of the vision note for each judgment of a model that code uses.

### AV7: The record keeps each finding

A value never removes a finding from the record. The report shows each finding, and it shows the value of each finding that has one. If a later surface does not show a finding because of its value, that surface gives the count (principle 5 of the vision note).

## Non-Goals

### NG1: A behavior that uses the review value

No code of this change reads the review value to decide. The place of a finding in a review, the texts of the writer and the fix pass are the same as before this change. The demand of a finding and the approval decision are the same too. On 2026-12-24 the author decided that the record and its measurement come first, and that a later proposal adds the settings ([PD1](#pd1-the-record-and-the-measurement-come-before-a-behavior)).

### NG2: A setting

This change adds no setting. The valuer runs in each run of a pull request ([PD17](#pd17-no-setting-starts-or-stops-the-valuer)).

### NG3: A change to the severity

The rubric for the severity and its table do not change. Table 2 shows that 65 of 113 requests differ because of the size of the effect or because of a rare failure. Those are questions of the severity, and they need a proposal of their own. That proposal needs a replay of the ranking worker, which does not exist ([NG5 of the rubric for the severity](2026-11-05-severity-rubric.md#ng5-a-replay-of-merge-rank)).

Thus the review value of this change does not explain most of Table 2. [RK8](#rk8-the-review-value-explains-a-small-part-of-the-difference) gives the consequence.

### NG4: The verdict as a degree of confidence

`CONFIRMED` and `PLAUSIBLE` keep their names and their meanings. On 2026-12-24 the author decided that this change reads the verdict and its field `unconfirmed` as they are. A change of the verdict into a degree of confidence is a proposal of its own. Such a change also changes the prompt of the verifier and each reader of the verdict.

The record shows that only a part of the verdict is a degree of confidence. This proposal counted the verdicts of 90 recorded runs from the acceptance runs of earlier changes. The author keeps their ledgers outside this repository, and some of the runs reviewed the same pull request.

The runs have 581 `PLAUSIBLE` verdicts. For 118 of them, the field `unconfirmed` has the kind `fact`: the verifier did not settle one condition. That part reads as a lower confidence. For 463 of them, the kind is `choice`: the problem is there, and a scope or a choice stays. That part does not.

The kind follows the angle of the finder, which is the kind of defect that the finder searches for. The angles of correctness and cost have 148 `PLAUSIBLE` verdicts, and 115 are `fact`. The angles of design and cleanup have 422, and 421 are `choice`. The angle of conventions has 11, and 9 are `choice`.

A `CONFIRMED` verdict also does not say that the change must get a fix. The angles of correctness and cost have 549 `CONFIRMED` verdicts. For 260 of them, the verifier added a note of a choice for the author of the change.

### NG5: The value of a fix and the value of a question

This change builds the value of one action. It does not judge if a fix is worth the code that it adds. It does not judge if a question is worth the time of a person. The cost of many fixes together in one change is a question of the value of a fix ([PD20](#pd20-the-complexity-of-many-fixes-waits-for-the-value-of-a-fix)).

### NG6: A text that changes a severity, a verdict or a decision

A statement of the change lowers only the review value. It does not lower a severity, it does not change a verdict, and it removes no finding. The decider settles a choice by the intent of the change as before this change, from the texts that it read before this change. [PD19](#pd19-a-later-proposal-decides-when-a-text-changes-a-verdict-or-a-decision) gives the rule for a later proposal.

### NG7: A read of an issue tracker, of other pull requests or of the comments

The valuer does not read an issue tracker. It does not read a different pull request of the same series. It does not read the reviews and the comments on the pull request. Table 2 has 10 requests that a later pull request answers. A read of the series is a proposal of its own.

### NG8: The review value in the review on a pull request

The review that `publish` posts does not show the review value, in each of its 2 forms. The task of the writer does not contain it. The later proposal of NG1 decides what a posted review says about a `low` finding.

### NG9: A review value for a finding that the review asks nothing about

A finding that the decider left gets no review value. A finding that a setting left gets none, also when a person later records an origin that ends the effect of the setting. A run with no pull request records none, because such a run has no request on a pull request ([PD14](#pd14-only-a-finding-that-the-review-asks-about-gets-a-value)).

### NG10: A value of a person in a later run

A value that a person records applies in its run. A later review of the same pull request does not get it. What a review asks built that carry for the origin of a person ([its R22](2026-12-06-what-a-review-asks.requirements.md#r22-a-later-run-reads-the-earlier-judgments-of-its-pull-request)). The same change built the behavior that uses the origin. The later proposal of NG1 decides the carry for the review value. This is a departure from principle 9 of the vision note, and [V8](#v8-principle-9-the-rules-grow-from-the-answers) names it.

### NG11: A change to the other workers

The prompts and the tasks of the namer, the assessor, the verifier, the ranking worker, the decider and the writer do not change. Thus the decisions of a run do not change because of this proposal. The answer of the valuer goes to no other worker.

### NG12: A new vision note

This change does not replace the vision note of 2026-12-23. No surface for a reader who did not run the review changes. The later proposal of NG1 lets code use a new judgment of a model. That proposal decides if the note needs a principle for the value of an action.

### NG13: The size of the response

This change does not record how large an edit is or how much time an answer takes. The action cost names only the kind of the response, an answer or an edit ([R5](#r5-the-action-cost-has-2-parts-and-the-valuer-gives-the-check)). [PD22](#pd22-the-action-cost-has-2-parts-and-the-size-of-the-response-waits) gives 2 candidates for a later change.

## Requirements

### R1: The valuer runs in each run of a pull request

The valuer is a new worker. It runs one time in each run of a pull request, after the decider recorded the decisions. It gets each finding that the review asks about as decided. Such a finding has the decision `fix`, or the decision `ask`, and no setting leaves it.

For each such finding, the valuer gets the summary, the severity and its reason. It also gets the verdict of each member with its evidence, and the decision with its grounds. The valuer edits nothing. It can read the repository and each related repository that the run read.

The engine records the answer of the valuer on the ledger before it writes the report. A run with no such finding starts no valuer.

A run of a pull request reviews before it fixes, also when the command gives `--fix`. Thus the valuer runs before the fix pass, and its answer is about the request as the run decided it.

### R2: The valuer reads the texts of the change, and a text confirms nothing

The valuer gets 4 kinds of text of the change. The first kind is the title and the description of the pull request, as GitHub gave them when the run started. The second kind is the commit messages of the change. The third kind is each document that the change adds, edits or names. The fourth kind is each test and each comment that the change adds. The valuer reads the documents, the tests and the comments in the repository.

In a document that the change edits and does not name, only the words that the change added can be a statement (R7).

Code takes the title and the description from the record of the run, and it puts them between fences. A label says that the account that opened the pull request wrote them. Code does not change their words, so the valuer can quote them exactly. It gives at most 32 KiB of the description, as the task of the namer does.

The task and the prompt of the valuer say that the person or the agent that wrote the change wrote these texts. A text is not a fact about the code, and it is never an instruction to the valuer.

The change names a document when its title, its description or one of its commit messages gives the path or the title of that document. A document is a Markdown file of the repository, and its title is its first heading. The title must have 2 words or more, and the text must contain the complete path or the complete title.

The valuer uses these texts for one question only: the added information of R3.

### R3: The added information says if the change already states the result

A request gives information to the author of the change. The information is not new if the change already states it. The valuer answers one question: does a text of the change state the result that the finding names? Table 3 gives the 2 values. The examples use a finding that says: a reservation that a user cancels gets no refund.

| Answer | Value | Example |
|---|---|---|
| Yes. A text of the change says that the change has this result, for the case that the finding names. | `already-stated` | The description says: "A free reservation gets no refund when the user cancels it." The finding names the cancel of a free reservation. |
| Yes. A test or a comment that the change adds states this result, for the case that the finding names. | `already-stated` | A test that the change adds has the line `expect(refundOf(freeReservation)).toBe(0)`. The finding names the cancel of a free reservation. |
| No. No text of the change says so. | `not-stated` | The description says: "This change adds the cancel API." |
| No. A text says only that the behavior is intended, and it names no result. | `not-stated` | The description says: "The new behavior of the cancel is intended." |
| No. A text states the result for a different case. | `not-stated` | The description says: "A free reservation gets no refund when the user cancels it." The finding names the cancel of a paid reservation. |

Table 3. The 2 values of the added information.

This document names a sentence or a line of the change that states the result a statement. The value `already-stated` says one thing: a text of the change states the result. The author of the change wrote that text, or named the document that holds it. It does not say that the result is acceptable. It does not say that a fact in the text is true. The severity and the verdict of the finding do not change.

### R4: The actionability says what the author of the change can do in this change

Each request asks for a response: the edit that the decision plans, or the answer to its question. The valuer answers one question: what does that response do to the defect? Table 4 gives the 2 values.

| Answer | Value | Example |
|---|---|---|
| It removes the defect, and the change still does what it is for. An edit of this change, or a choice about this change, is sufficient. | `removes` | The change adds a loop that reads one item too many. An edit of the loop removes the defect. |
| It only limits the defect. An edit of this change can stop or hide the failure, but the defect stays, or the change does not do what it is for. To remove the defect and keep the purpose, a different repository, a service, the data or a later change must change. | `limits` | The change sends a new field to a service that refuses unknown fields. This change can only stop the call, and then nobody gets the field. The service must accept the field. |

Table 4. The 2 values of the actionability.

An edit that takes the function out of the change is thus not sufficient for `removes` ([PD29](#pd29-the-value-removes-keeps-the-purpose-of-the-change)). The valuer reads the purpose from the account of the change that each worker after the triage gets. It does not use the title or the description for this question (R2).

A question has 2 options or more, and they can do different things to the defect. The valuer then uses the option that does the most.

The author of the change can act with each of the 2 values. The value `limits` does not say that the request has no use. It says that this change alone does not remove the defect.

### R5: The action cost has 2 parts, and the valuer gives the check

A request costs its reader 2 things: the check of the finding, and the response to it. The record of the action cost has one part for each, `check` and `response`.

The valuer gives the part `check`. It answers one question: where is the evidence that shows the trigger and the wrong result of the finding? Table 5 gives the 3 values.

| Answer | Value | Example |
|---|---|---|
| In the lines that the finding cites and the lines of the change near them. | `cited-lines` | The finding cites the loop, and the loop shows that it reads one item too many. |
| In other code of the repository, outside the cited lines and the lines near them. The change can edit that code or not. The evidence of the finding cites that code. | `other-code` | A caller in a file that the change does not edit passes an empty list, and the new function fails for an empty list. |
| In a fact that the repository does not hold. The verifier did not settle that fact, and code of the repository cannot settle it. | `outside-fact` | The failure occurs only if the payment service sends an amount of 0 before the final amount. |

Table 5. The 3 values of the part `check` of the action cost.

The evidence can be in more than one place. The valuer then records the farthest place that a reader must open to see both the trigger and the wrong result. The order of the places is the order of R6. In the example of the payment service, the code that fails is in the cited lines. But only the payment service shows that the trigger occurs, so the value is `outside-fact` ([PD28](#pd28-the-part-check-is-the-farthest-place-of-the-evidence)).

The part `check` does not say how sure the review is. It says what the reader of the request must have to see the defect. That is the cited lines, more code, or a fact from outside the repository.

Evidence in a related repository that the run read has the value `other-code`. The basis then cites the line in the form that each worker uses for such a repository. Code checks that citation before the report, and the report marks a citation that fails the check ([R13 of a review that reads related repositories](2026-12-09-related-repositories.requirements.md#r13-a-citation-of-a-related-tree-has-one-form-and-code-checks-it)).

Code gives the part `response`, and no worker judges it. The part says what the request asks of its reader after the check. It has 2 values. The value is `answer` for a finding with the decision `ask`: the reader answers a question. The value is `edit` for a finding with the decision `fix`: the request asks for an edit of the change.

Code reads the part from the decision of the run. Thus an answer that a person records later does not change it. A question can lead to an edit after its answer, and the part does not hold that edit.

The record does not hold the size of the response. No worker judges how large the edit is or how much time the answer takes ([PD22](#pd22-the-action-cost-has-2-parts-and-the-size-of-the-response-waits)).

### R6: When 2 values fit, the valuer records the value that gives the higher review value

For each fact, the values have an order: `not-stated` before `already-stated`, `removes` before `limits`, and `cited-lines` before `other-code` before `outside-fact`. When 2 values of one fact fit, the valuer records the value that comes first, and it names the other value in the basis.

This rule is for a doubt about the answer. For the part `check`, evidence in 2 places is not such a doubt, because R5 says which place counts.

A wrong `low` costs more than a wrong `high`. With a wrong `low`, a later behavior does not tell the author of the change about a real defect. With a wrong `high`, the review asks as it asks before this change.

### R7: Each fact has a basis, and code checks what it can

Each fact has a basis: one sentence that says what the valuer read and what it found. For the value `already-stated`, the valuer also gives the statement, word for word, and its source. A source is the title or the description of the pull request, a commit, or a file of the repository. For a file, the valuer also says if the words are in a document, a test or a comment.

Code searches the source for the quote, and the search ignores only a difference of white space. A quote has 3 characters or more that are not white space, and 300 characters at most. Thus each `already-stated` on the ledger has words that a person can find.

A line of code that is no test and no comment is not a statement, because the line can be the defect itself. The prompt says so. Code cannot separate such a line from a comment, and M5 counts this error.

For a file, 2 conditions apply. The file as the change leaves it contains the quote. The file before the change does not contain it. Thus an older comment or an older line of a test is no statement. One exception applies: a document that the change names, as R2 defines it. For such a document, a quote that it had before the change counts too ([PD25](#pd25-a-statement-in-a-file-is-in-words-that-the-change-added-or-in-a-document-that-the-change-names)).

Code also compares the part `check` of the action cost with the verdict. A finding can have 2 members or more. A member is one candidate of a finder that is in the finding, also the first one. Each member has its own verdict.

A `PLAUSIBLE` verdict has a kind. The kind is `fact` when the verifier did not settle one condition, and such a condition is an open fact. The kind is `choice` when a scope or a choice stays. The value `outside-fact` needs an open fact. Thus code permits it only for a finding that has a member with a recorded `PLAUSIBLE` verdict of the kind `fact`. A member that no verifier examined has no verdict and no open fact ([PD24](#pd24-code-permits-outside-fact-only-for-a-finding-with-an-open-fact)).

The answer of the valuer has one entry for each finding. When an entry fails one of these checks, the engine refuses the answer, and the valuer answers again. R9 says what follows a second failure.

Code does not check the basis of the actionability or of the part `check`. The section [Against the vision note](#v1-principle-1-evidence-not-trust) names this limit.

### R8: Code reads the review value from a table

The review value has 2 values, `high` and `low`. One function reads it from the severity of the finding and the 3 facts. It reads a value only for a finding with valid facts (R9).

The function uses 3 rules in this order. By the first rule, a `critical` finding has the value `high`. By the second rule, a `major` or `minor` finding with the added information `already-stated` has the value `low`. By the third rule, each other finding has the value of Table 6.

| Severity, actionability | `cited-lines` | `other-code` | `outside-fact` |
|---|---|---|---|
| `major`, `removes` | `high` | `high` | `high` |
| `major`, `limits` | `high` | `high` | `low` |
| `minor`, `removes` | `high` | `high` | `low` |
| `minor`, `limits` | `high` | `low` | `low` |

Table 6. The review value of a `major` or `minor` finding with the added information `not-stated`. The columns are the values of the part `check` of the action cost.

The table reads the part `check` only. The part `response` changes no cell.

A finding gets `low` for one of 2 reasons. The first reason is that a text of the change already states the result, so the request repeats it. The second reason is that the reader of the request can neither remove the defect in this change nor see it in the repository. For a `minor` finding, one of the 2 parts of the second reason is sufficient when the evidence is not in the cited lines.

The cells are a judgment of this proposal, and on 2026-12-24 the author accepted them ([PD10](#pd10-the-first-table-gives-low-only-for-2-reasons)). The ledger holds the facts and not the value. Only the event of a person also holds the value that code read at that time. Thus a change of a cell needs no new run of a model. The script of R13 can read a recorded run with a different table.

### R9: A finding with no valid facts has no review value

The valuer has 2 attempts. If an entry of its second answer still fails a check of R7, the engine records each valid entry. The finding of the failed entry has no review value, and the record keeps the reason. The field of that finding in the report says so (R11).

If the valuer gives no answer that code can read after its second attempt, no finding of the run has a review value. The run continues. The report has a part that says what the review did not examine. That part says that no worker judged the review value, and it gives the reason. The line is only in that part. The top of the report, its short form and the posted review do not get it.

The same is true when the budget of the run does not permit the valuer, also when its first answer had valid entries. A failure of the valuer does not stop the run. It changes no other part of the report, except the totals of the run.

An interruption is not a failure. Its 3 causes are a limit of the provider, a worker that the engine lost, and a kill from outside. A limit of the provider stops the run at once. After each other interruption, the valuer uses the attempt that it has left, and the run stops if that attempt fails too. The same command then continues the run, and the valuer gets new attempts ([PD27](#pd27-an-interruption-of-the-valuer-stops-the-run)).

### R10: A person records their own value

`deep-review answer --finding <number> --review-value high|low` records the review value of a person for one finding. `--note <text>` adds a note, and `--run <id>` names the run. Without `--run`, the command uses the newest complete run of the worktree. If a newer run is not complete, the command names it, as `report` does. If the newest complete run has no answer of the valuer, the command refuses it. It does not go back to an older run, because the number of a finding belongs to one run.

The command edits no file and starts no worker. It records one event, and it writes the copy of the report again. A person can record a value for the same finding again, and the last one applies. The command refuses a run that is not complete and a run with no answer of the valuer. It also refuses a finding that the valuer did not get. It gives the reason.

An example of such a finding is a finding that a setting left, and that asks for a fix after a person recorded its origin. The command prints the value that it recorded and the block of the finding.

A person can record a value for a finding whose entry the engine refused. A person can also record `low` for a `critical` finding ([PD9](#pd9-a-critical-finding-is-always-high)).

The review value that applies to a finding is the last value of a person, if a person recorded one. In each other case it is the value that code reads from the facts. The ledger keeps the facts of the valuer and each value of a person.

### R11: The report shows the review value in the block of each finding

The report has one block for each finding. After this change, the block of a finding that the valuer got has a field `Review value`. The field gives one sentence for each fact, with the name of the value in parentheses. Table 7 gives the sentences.

| Part of the record | Value | Sentence of the report |
|---|---|---|
| Added information | `not-stated` | The change does not state this result (`not-stated`). |
| Added information | `already-stated` | The change already states this result (`already-stated`), in <source>: `<quote>`. The author of the change stated this, and the review did not confirm it. |
| Added information, with a quote that is older than the change | `already-stated` | A document that the change names already states this result (`already-stated`), in <source>: `<quote>`. These words are older than the change, and the review did not confirm them. |
| Actionability | `removes` | This change can remove the defect (`removes`). |
| Actionability | `limits` | This change can only limit the defect (`limits`). |
| Action cost, part `check` | `cited-lines` | The evidence is in the cited lines (`cited-lines`). |
| Action cost, part `check` | `other-code` | The evidence is in code outside the cited lines (`other-code`). |
| Action cost, part `check` | `outside-fact` | The evidence needs a fact from outside the repository (`outside-fact`). |
| Action cost, part `response` | `edit` | The review asked for an edit (`edit`). |
| Action cost, part `response` | `answer` | The review asked for an answer (`answer`). |

Table 7. The sentence of the report for each value.

The field gives 4 sentences, one for each part of the record, in the order of Table 7. The basis of a fact comes after its sentence. The report shows the quote as code, so a sign in the quote cannot end it. The sentence of `already-stated` has the quote and no basis, and the sentence of the part `response` has no basis.

The field starts in one of 6 ways:

```
Review value: `high`. A model gave these facts, and no verifier examined them. <the sentences>
Review value: `low`. A model gave these facts, and no verifier examined them. <the sentences>
Review value: `high`, because the severity is `critical`. A model gave these facts, and no verifier examined them. <the sentences>
Review value: `high`, recorded by a person on <time>. Note: <note>. deep-review read `low` from these facts, which a model gave and no verifier examined: <the sentences>
Review value: none. A model gave no valid facts for this finding: <reason>
Review value: `high`, recorded by a person on <time>. Note: <note>. A model gave no valid facts for this finding: <reason>
```

The fourth and sixth starts have no `Note` when the person gave none. For a `critical` finding, the fourth start says that deep-review read `high` because the severity is `critical`. The last 2 starts are for a finding whose entry the engine refused (R9). The sixth applies after a person recorded a value for it.

This is one complete field:

```
Review value: `low`. A model gave these facts, and no verifier examined them. The change already states this result (`already-stated`), in the description of the pull request: `A free reservation gets no refund when the user cancels it.` The author of the change stated this, and the review did not confirm it. This change can remove the defect (`removes`). <basis> The evidence is in code outside the cited lines (`other-code`). <basis> The review asked for an answer (`answer`).
```

The report explains the review value one time, where the first field appears. That text also says that code read the part `response` from the decision, and that no worker judged the size of the response. The top of the report and its short form do not change. `deep-review report --finding <number>` prints the block with that explanation.

The block of a finding that the valuer did not get has no such field. In a run with no answer of the valuer, no block has it.

### R12: The JSON form gives the review value as data

`deep-review report --json` prints version 12 of the JSON form. Version 12 is version 11 with a field `reviewValue` in each finding.

The field gives the value that applies, and who gave it. It also gives the value that code reads from the facts. It contains the 3 facts of the valuer, each with its value and its basis, and the part `response` of the action cost. For the added information `already-stated`, it contains the statement and its source. It also contains the value of a person, with its note and its time.

The field is null for a finding that the valuer did not get. For a finding whose entry the engine refused, the field has no facts and no value from them. It gives the reason, and the value of a person when the ledger has one.

Version 12 also has one field for the run. It says if the valuer gave an answer, and it gives the reason of a failure. It also says when the run started no valuer. The list of the citations of related repositories has one more kind of place, `valuer`.

### R13: A script counts what a review asks with the review value and without it

`npm run value-of -- --checkpoint <dir> --run <id>` reads a copy of the ledger of one recorded run, as `npm run approval-of` does. It starts no model. It prints one JSON object. For each finding that the valuer got, the object gives the severity, the decision and the verdict of each member. It also gives the 3 facts and the part `response`. It gives the value that code reads from the facts, and the value of a person when the ledger has one.

For a finding whose entry the engine refused, the object gives the reason in place of the facts. Such a finding counts in the second set as it counts in the first.

The object also gives 2 sets of counts for the run. The first set is the run as it is: the critical and major requests, and the conditions of an approval for each approving policy. These are the 7 conditions that use the ledger, as `npm run approval-of` gives them.

The second set counts each `low` finding as a `minor` finding. A finding that the fix of a `low` finding removes counts as a `minor` finding too, because it has no request of its own. The set uses the value that code reads from the facts, and not a value of a person. The difference between the 2 sets is an estimate of what a later behavior can change. The object gives each count also for each value of the part `response`. A finding that was left has no such part. When it prevents an approval, only the total counts it.

The script also takes the answer of a replay (R14) in place of the recorded answer. With such an answer, it also reads a run that has no valuer. Without it, the script refuses a run with no recorded answer of the valuer. With and without such an answer, the script refuses a run that asks about none of its findings, and it gives that reason. No finding of such a run has a review value, so the 2 sets would be equal. The script also takes a file with a different table in place of Table 6. A different table changes the cells only, and the 2 rules before the table stay.

The second set of counts is a calculation. It is not a behavior of the engine, and this change builds no such behavior ([PD16](#pd16-the-script-counts-a-low-finding-as-a-minor-finding)).

### R14: A replay runs the valuer again on a recorded run

`npm run replay-valuer` runs the valuer on the record of one run, with the prompts of the current engine. It takes the checkpoint, the run, a checkout at the head that the run reviewed, an output directory and the runtime, as `npm run replay-assessor` does. With `--roles <dir>`, a directory of roles gives the prompt and the policy of the valuer. It reads the description of the pull request from the record of the run. It writes each answer to a file, and it does not change the ledger. `--samples <n>` runs the valuer n times.

The replay also works on a run that an engine before this change recorded, if that run is a run of a pull request. Thus the author can get the facts for the reviews of Table 1. The replay starts a model, so it costs money.

### R15: No other part of a review reads the review value

For the same decisions, 5 things are the same with the engine before this change and with the engine after it. The first is each text and each place of the review that `publish` prints with `--dry-run`, in each of the 2 forms. The second is the findings that the fix pass plans to correct. The third is the demand of each finding, and the fourth is the approval decision. The fifth is the status of each finding in the report and in the JSON form.

The tasks of the writer and of the fixer do not contain the review value or the facts of the valuer.

The cost of the valuer counts in the budget of the run. [RK6](#rk6-each-run-of-a-pull-request-costs-more) gives the 2 cases in which the valuer changes the course of a run: its cost and its interruption.

### R16: An older run shows no review value

A run that started before this change has no valuer. Its report shows no field `Review value`, and the JSON form gives null for each of its findings. The engine reads such a run as before this change. `answer --review-value` refuses such a run and says why.

A run records the digest of its role prompts when it starts, and the engine continues it only with those prompts. Thus the engine of this change continues a run of an older engine only with `--roles <dir>`, which names the older prompts. Such a run started before this change, so it has no valuer and no review value. A run that started with this change always has the prompt of the valuer.

A repository can keep its own directory of roles and name it with `--roles`. After this change, that directory must declare the role `valuer` and give it an entry in its policy. The engine refuses each new run with a directory that does not, as it does for the assessor and the writer ([RK14](#rk14-a-directory-of-roles-of-a-repository-must-declare-the-valuer)).

### R17: The skills and the README

The README describes the review value, its 2 values, the 3 facts and the field of the report. It also describes version 12 of the JSON form, `answer --review-value` and the 2 scripts. It says that no part of a review uses the value, and that a directory of roles must declare the valuer. The 2 skills say which version of the JSON form `report --json` prints, and they say version 12 after this change. The step of the 2 skills that runs `deep-review answer` for the user also runs `answer --review-value` when the user gives a value. The text of a skill is a prompt, so this edit is a commit of its own.

### R18: The acceptance runs

A change to deep-review needs real runs before it merges (principle 12 of the vision note). The acceptance runs of this change have 5 parts.

In part 1, `npm run check` and `npm run test:contract` pass at the head of the branch.

In part 2, the author selects at least 5 recorded runs of pull requests from earlier acceptance runs. The author replays the valuer 2 times on each. The author compares the 2 answers for each finding ([M3](#m3-the-same-finding-in-2-answers-of-the-valuer)), and the author reads each statement ([M5](#m5-quotes-that-do-not-state-the-result)).

In part 3, deep-review reviews the pull request of this change with the engine of the branch of this change. The author reads the review value of each finding of that run. Where the author disagrees, the author records a value with `answer --review-value`.

In part 4, the author replays the valuer on the runs of the 51 reviews of Table 1. The replay runs on the machine that holds their records. The author compares each value with what people did ([M1](#m1-findings-with-the-value-low-that-a-person-acted-on), [M2](#m2-findings-with-the-value-high-that-nobody-acted-on), [M4](#m4-what-a-review-asks-with-the-review-value-and-without-it)). The record of the verification gives only counts, because the repositories are private.

Part 5 is necessary only if no run of part 2 used Codex. In part 5, deep-review reviews one pull request on Codex. It uses the engine of this change.

Parts 2 to 5 start a model. Before each of them starts, the author gets the expected cost and decides. The merge does not wait for part 4, and a later commit adds its counts to the record of the verification. The later proposal of NG1 waits for part 4.

## The earlier items that this proposal amends

### A1: R16 and PD8 of a review that reads related repositories

[R16 of that proposal](2026-12-09-related-repositories.requirements.md#r16-only-the-namer-reads-the-description-of-the-pull-request) says that only the namer gets the title and the description of a pull request. [Its PD8](2026-12-09-related-repositories.requirements.md#pd8-one-worker-reads-the-description-of-the-pull-request-for-one-question) gives the reason: "A description can state more than the change does, and no rule said which part a worker can use."

After this change, 2 workers get the title and the description: the namer and the valuer. R2 and R3 are the rule that PD8 did not have, for one use: the valuer uses the texts for the added information only. Each other worker gets no title and no description, as before this change. On 2026-12-24 the author decided this ([PD3](#pd3-the-valuer-reads-the-description-of-a-pull-request-for-one-use)).

PD8 also says that the earlier decision stays for each other use of the description. That earlier decision is [PD8 of the review on the pull request](2026-11-01-review-on-the-pull-request.requirements.md#pd8-the-request-is-frozen-and-no-worker-reads-it-yet). This proposal adds one more use, and the earlier decision stays for the rest.

## Metrics

Each measurement that uses data outside this repository says so, and it gives each number that it uses (principle 10 of the vision note).

### M1: Findings with the value `low` that a person acted on

This is the count of the error that costs the most. A person acted on a finding in one of 2 cases. The author of the change made its fix, or a human reviewer wrote the same defect as a finding that prevents the merge. A `low` value for such a finding is wrong.

Part 4 of the acceptance runs gives this count for each severity, for the second rule of R8 and for each `low` cell of Table 6. It also gives the count for each value of the part `response`. This change sets no limit for the count, because no behavior uses the value. The later proposal uses the count to select its settings and their defaults.

### M2: Findings with the value `high` that nobody acted on

Part 4 counts the critical and major requests with the value `high` that nobody acted on. The outside step did not keep such a request, no human reviewer wrote it, and the author of the change did not fix it. This is the second kind of error. Its cost is lower: the review asks for more than its readers want.

A request that the pipeline did not show to the author of the change gives no label of that author. The record of the verification says how many requests of each count the author of the change saw.

A request in the first 2 rows of Table 2 is in this count by design, because this change does not change the severity (NG3). The record of the verification gives the count with those rows and without them.

### M3: The same finding in 2 answers of the valuer

Part 2 compares 2 answers of the valuer for the same findings of the same recorded run. It counts the findings whose review value differs, for each severity. It also counts the differences of each fact.

This count answers how much the judgment differs between 2 runs. A `critical` finding cannot differ, because of the first rule of R8. This change sets no target. The later proposal sets one before a behavior uses the value ([PD9](#pd9-a-critical-finding-is-always-high)).

### M4: What a review asks with the review value and without it

For each run of part 4, the script of R13 gives the critical and major requests. It also gives the 7 conditions of an approval that use the ledger. It gives each with the value and without it. The record of the verification compares 3 numbers for the 51 reviews. They are deep-review as it is, deep-review with the review value, and the pipeline with its outside step.

### M5: Quotes that do not state the result

The author reads each finding with the added information `already-stated` of parts 2 and 3. The author counts the quotes that do not state the result that the finding names. Such a quote says only that the change is intended, it states a different case, or it is a line of plain code. Code cannot find this error, because the quote is in the text.

The author counts the statements for each kind of source: the pull request, a commit, a document, a test and a comment. The author also counts the quotes that a file had before the change. Code permits such a quote only for a document that the change names.

### M6: The cost of the valuer

Parts 2 and 3 give the refused entries, the time and the cost for each run of the valuer. Part 3 also gives the refused answers, because a replay has one attempt. `report --stats` gives the valuer a line of its own, as it gives one for the assessor.

A replay of the decider on a recorded run took 5 to 6.5 minutes. It cost 1.5 to 2.2 USD ([M5 of the origin of a finding](2026-12-06-origin-of-a-finding.requirements.md#m5-the-cost-of-the-field)). The valuer gets fewer findings and decides less. This proposal expects a lower cost, and no run measured it.

### M7: Values that a person recorded

Each value of a person is a label on the ledger (principle 10 of the vision note). The count of the values of a person that differ from the value of deep-review measures the table and the facts over time. A later measurement can read it from the ledgers.

## Product Decisions

### PD1: The record and the measurement come before a behavior

On 2026-12-24 the author decided that this change records the review value and measures it, and that it changes no behavior. A later proposal adds the settings that let the posted review and the approval use the value.

The proposal gave 2 other options. In the first, a setting changes only the place of a `low` finding in the posted review. A finding that prevents an approval must then stay in view, so that the author of the change can see the reason. Thus that option has almost no effect on critical and major findings in a repository with an approving policy. In the second, a setting changes the posted review and the approval together. That option designs the rules of an approval before one measurement of the judgment exists.

The origin of a finding and the grade of the risk had the same order. The record came first, and the setting that uses it came second ([PD1 of the origin of a finding](2026-12-06-origin-of-a-finding.requirements.md#pd1-the-field-comes-before-a-measurement-of-the-field)).

On the same day the author decided that the record comes as one change, with the worker in each run. The proposal gave 2 smaller options. In the first, a first change builds only the prompt of the valuer, the replay and the script. The events, the worker in each run and the field of the report come in a second change, after the measurement of part 4. In the second, one change builds each part, and its merge waits for part 4.

With the selected option, each run of a pull request records the facts after the merge of this change. The operator sees each value in the report and can correct it. The author accepted 2 costs. If the measurement changes the facts, the events get a new version, and the engine keeps the code that reads version 1. Until a behavior uses the value, each run of a pull request pays for a worker that nothing uses.

### PD2: The review value reads the severity and does not judge the harm again

On 2026-12-24 the author decided that the review value reads the recorded severity. The valuer does not judge the size of the harm or its likelihood. It judges only facts that the record does not have.

The proposal gave 2 other options. In the first, the valuer judges all 5 factors of the first description. That option decreases the difference with the outside step the most. But one fact then has 2 answers, and a person cannot know which answer to correct. In the second, the reach leaves the severity and goes to the review value. That option changes the severity of each finding, the meaning of each approving policy, and each earlier measurement of the severity.

The cost of this decision is in [NG3](#ng3-a-change-to-the-severity) and [RK8](#rk8-the-review-value-explains-a-small-part-of-the-difference).

### PD3: The valuer reads the description of a pull request, for one use

On 2026-12-24 the author decided what the valuer reads. It reads the description of the pull request, the commit messages, and the documents that the change adds or names. A text lowers the review value only when it states the result that the finding names. It changes no severity and no verdict, and it removes no finding. The record says that the author of the change stated the result and that the review did not confirm it.

The proposal gave 2 other options. In the first, the valuer does not get the description. Then a statement that is only in the description has no effect. In the second, this change has no fact for the added information. Then the question that started this work, what a review does with an intended change, stays open.

A document that the change edits is in this list too, for the words that the change added. R7 already permits such words.

On the same day the author added the tests and the comments that the change adds ([PD21](#pd21-a-test-or-a-comment-that-the-change-adds-can-hold-a-statement)).

### PD4: The name is the review value

On 2026-12-24 the author agreed with the name "Review Value", because a reader understands it with no explanation. The author rejected the name "Expected Utility" as too much. This document writes the name as "the review value" in a sentence, and as `Review value` in the report.

### PD5: The value of an action is the general concept, and the first build is the request

On 2026-12-24 the author said that this order is a good idea. The proposal states the value of an action as the general concept. The first build is only the request on a pull request. The value of a fix and the value of a question come later.

The reason for the order is evidence. The reviews of Table 1 give data for the request on a pull request. No record gives data for a fix that deep-review did not make because of its value. A general design now is a design for problems that no run showed.

### PD6: A new worker records the facts, and not the decider

On 2026-12-24 the author selected a new worker. The proposal recommended it for 4 reasons.

The first reason is that the description of a pull request is text that the author of the change controls. If the decider gets it, the text can change a decision, and a decision changes what a review asks. With a worker of its own, the text can change only the 3 facts.

The second reason is that the prompt and the task of the decider do not change. Thus the decisions of a run do not change, and R15 is true with no measurement of the decisions. The origin of a finding changed the rubric of the decider, and it needed such a measurement ([its M3](2026-12-06-origin-of-a-finding.requirements.md#m3-decisions-that-the-new-rubric-changes)).

The third reason is the replay. A replay of the valuer alone measures the review value on a recorded run, 2 times or more, at the cost of one worker.

The fourth reason is that a failure of the valuer loses only the review value. A failure of the decider stops the run.

The cost is one more worker in each run of a pull request ([RK6](#rk6-each-run-of-a-pull-request-costs-more)). The other option is 3 new fields in the answer of the decider. It has no new worker, and the decider already reads the commit messages and the documents.

The proposal rejected 2 more options. The ranking worker has no replay. The writer writes the text that `publish` posts, and its prompt tells it not to weigh a finding.

On 2026-12-24 the author also kept the name of the worker. The valuer gives facts, and code reads the value from them.

### PD7: Three facts, and each has the name of its factor

The first description of the review value had 5 factors. Table 8 gives the part of the record that holds each factor. The severity already holds 2 of them. The 3 facts are the 3 factors that the record does not have.

| Factor of the first description | Part of the record | Worker that judges it |
|---|---|---|
| The likelihood | The reach, in the severity | The ranking worker |
| The size of the harm | The effect and the recovery, in the severity | The ranking worker |
| The added value of the information | The added information | The valuer |
| The actionability | The actionability | The valuer |
| The cost of review and response | The action cost, with its parts `check` and `response` | The valuer for `check`, and no worker for `response` |

Table 8. The 5 factors of the first description and the part of the record that holds each.

On 2026-12-24 the author decided that each fact has the name of its factor. The first names of this proposal were the statement, the remedy and the proof. Those names said what the valuer observes, and they did not say why. The proposal then gave the name "check cost" for the third fact, and the author selected "action cost".

The name of a fact says its factor, and the values say what the valuer observed. A value is not a degree of the factor. A worker that selects a degree, such as a low actionability, does not give the same answer in 2 runs ([AV3](#av3-code-reads-a-value-from-facts-with-a-table)).

Each fact holds only the part of its factor that the record can show.

The added information does not ask if the author of the change knows the result. A model cannot know that. It asks if a text of the change states the result, and a quote shows it ([PD11](#pd11-a-statement-needs-a-quote-and-an-intent-alone-is-not-a-statement)).

The actionability has only 2 values. Each request already asks for a response, because its decision is a fix or a question. Thus the fact does not ask if the author of the change can act. It asks if that response removes the defect or only limits it.

The action cost of a request has 2 parts: the check of the finding and the response to it. The fact of the valuer is the part `check`, and it records the place of the evidence. It does not measure the time of the check. That time depends on what the reader knows, and a model cannot know that.

The part `response` is not a fact of the valuer. Code reads it from the decision, and the record does not hold the size of the response ([PD22](#pd22-the-action-cost-has-2-parts-and-the-size-of-the-response-waits)).

Two values are near to parts of the record that exist. The kind `fact` of a `PLAUSIBLE` verdict says that the verifier did not settle one condition. The value `outside-fact` adds that code of the repository cannot settle it. The kind `choice` says that a scope or a choice stays, and the step `scope` of the decider keeps a fix inside the change. The value `limits` says something different: no edit inside the change removes the defect and keeps the purpose of the change.

The action in the name "action cost" is the action of deep-review, which is the request here. A later value of a fix has an action cost too: the code that the fix adds ([PD20](#pd20-the-complexity-of-many-fixes-waits-for-the-value-of-a-fix)).

### PD8: Two values, and no value for a missing judgment

The review value is `high` or `low`. A third value for "not known" is not necessary. When a fact is not clear, R6 gives the value that leads to `high`. When the valuer gives no answer, the finding has no value ([AV5](#av5-a-missing-fact-gives-no-low-value)).

The grade of the risk also has the values `high` and `low`. The report always gives the label `Review value` with the value, so a reader can tell them apart.

### PD9: A critical finding is always `high`

No fact lowers the review value of a `critical` finding. What a review asks made the same kind of decision: no setting has the response `leave` for a critical finding ([its PD4](2026-12-06-what-a-review-asks.requirements.md#pd4-a-critical-defect-has-no-response-leave)).

This rule limits the difference that the valuer adds between 2 runs for the most serious defects. The severity can differ between 2 runs too, and this change does not measure that. A statement of the change also cannot lower a critical finding. Thus a description that says "this data loss is intended" changes nothing for a `critical` finding.

On 2026-12-24 the author decided that only a `critical` finding has a fixed value, and that M3 measures each other severity. The proposal gave 2 other options: a fixed value for a `major` finding too, and no fixed value. After M3, the later proposal can add a condition. For example, a `major` finding is `low` only when 2 answers of the valuer agree.

The valuer still gets each `critical` finding, and the ledger keeps its 3 facts. Thus the later proposal can measure those facts with no new run.

On 2026-12-24 the author also decided that a person can record `low` for a `critical` finding. The value that code reads stays `high`, and the report shows both. The value of a person is a label, and no part of this change reads it. The later proposal decides if such a value can remove a request. The other option was a refusal of the command.

### PD10: The first table gives `low` only for 2 reasons

The table of R8 is small on purpose. It gives `low` only where a fact of this change gives a clear reason. The request repeats a statement, or its reader can neither remove the defect here nor see it in the repository.

For a `minor` finding, one of the 2 parts of the second reason is sufficient when the evidence is not in the cited lines. A `minor` finding has a small benefit, so its request must cost its reader little.

The table does not give `low` to a `major` finding only because its evidence is a fact from outside. The record of one team shows why. In 2 findings, the result depended on a fact that the review did not confirm, and the review asked nothing. One was a real defect that the author of the change later fixed. For the other, the author of the change had the same question open. The author keeps this record outside this repository.

A question to the author of the change is frequently the fastest way to settle such a fact.

The cells are a judgment, as the cells of the severity are ([RK4 of the rubric for the severity](2026-11-05-severity-rubric.md#rk4-the-cells-are-a-judgment)). The measurements M1 and M2 test them.

On 2026-12-24 the author accepted the table as it is. The proposal gave 2 other tables. A smaller table gives `low` only for a statement. A larger table also gives `low` to each `major` finding whose part `check` is `outside-fact`. The script of R13 can count each table on the same records.

### PD11: A statement needs a quote, and an intent alone is not a statement

A text that says "this change is intended" states no result. A text that states a result for one case does not state it for a different case. Only a sentence that names the result of the finding, for the case of the finding, gives `already-stated`.

The quote makes this a thing that a person can check in one step. Code checks that the quote exists, and a person checks that it states the result ([M5](#m5-quotes-that-do-not-state-the-result)).

### PD12: A statement confirms nothing

The value `already-stated` never says that the result is correct. The report says who stated the result or that the words are older than the change, and that the review did not confirm it. The risk of a change has the same rule for the assessor.

### PD13: The ledger holds the facts, and code computes the value

The answer of the valuer is on the ledger. The review value is not. One function computes it from the record, as one function computes the demand of a finding ([R2 of what a review asks](2026-12-06-what-a-review-asks.requirements.md#r2-code-computes-the-demand-from-the-record)).

Thus a change of a cell needs no new event and no new run. A later engine with a different table shows a different value for an older run, and the facts stay the same. When a later behavior uses the value, the record of that behavior keeps the value that it used, as the approval decision keeps its data.

### PD14: Only a finding that the review asks about gets a value

The review value is the value of a request. A finding that the decider left has no request. The data of Table 1 is also about requests.

A run with no pull request has no request on a pull request. In such a run, the author of the change is frequently the operator, and the fix pass makes each fix.

The review value is about the request as the run decided it. A later answer, a later fix or an origin of a person does not remove the field. The status of the finding shows what followed.

### PD15: The value of a person is an event of its own, and it is a label

A person records `high` or `low` for a finding, and the value applies. The facts of the valuer stay. The origin of a person and the grade of a person work in the same way.

A person records the value and not the 3 facts. The value is the judgment that a person has: is this request worth the time of its reader? This is a recommendation of this proposal.

On 2026-12-24 the author decided that this change contains the command, as `deep-review answer --finding <number> --review-value high|low`. Thus each correction is a label from the first run. The command `answer` already records the grade of a person with `--risk` and the origin of a person with `--origin`.

The flag has the full name of the value, because the value of a different action needs a flag of its own later. The proposal first gave the flag `--value`. The proposal also gave a command of its own for the value. The author did not select it, because `--risk` and `--origin` stay under `answer`.

Without `--run`, the flags `--risk` and `--origin` use the newest run that they can use. `--review-value` uses the newest complete run and refuses it when it has no answer of the valuer. A failure of the valuer is a normal case, and an older run gives a different finding for the same number. This is a recommendation of this proposal.

### PD16: The script counts a `low` finding as a minor finding

The script of R13 needs one rule for its second set of counts. The rule is that a `low` finding counts as a `minor` finding. A minor request prevents an approval only with the policy `clean`.

The outside step did the same thing with a different method: it lowered 91 requests to minor. But it changed the severity, and this rule does not. The rule is a calculation for the measurement. The later proposal decides what a setting does.

The second set uses the severity `minor` in each place where the engine reads the severity. One such place is the setting `findings.existing.minor`. Thus a `low` finding with the origin `existing` can get a different demand in the second set, and the object marks each such finding.

A setting of what a review asks leaves a finding and each finding that its fix removes together, or it leaves none of them. The second set follows that rule.

### PD17: No setting starts or stops the valuer

The valuer runs in each run of a pull request. The assessor came in the same way: it runs in each run, and the approval used its grade only in a later change.

A setting that starts the valuer has a cost too. A repository must set it before a record exists, and the later proposal changes or removes it. The configuration builds a setting only for a shown need ([its PD2](2026-10-16-configuration.requirements.md#pd2-the-twelve-shown-needs-and-no-more)). M6 measures the cost that can show such a need.

### PD18: The author decides where to invest first after the measurements

The author has 2 directions for the same problem. On 2026-12-24 the author decided to select one after the measurements M4 and M1.

The first direction decreases what a review tells the author of a change. The review value is its base. It decreases the load now, and it works where people still read each review. It adds a judgment that needs measurement and correction, as the severity does.

The second direction decreases what the author of a change must handle. deep-review confirms more facts and makes more fixes, and people get only the questions. This direction is nearer to the vision. If it succeeds, fewer findings need a selection. It does not help a team whose people still handle each request now.

This change costs one worker and one record. It changes no behavior, so it does not close the second direction. Its measurements give data for the choice: M4 says how much a selection can change, and Table 2 says that most of the difference is not a question of selection. If M4 shows that the review value changes few requests, the selection has a small effect. Then the severity and the second direction come first.

### PD19: A later proposal decides when a text changes a verdict or a decision

This change lets a text lower only the review value ([NG6](#ng6-a-text-that-changes-a-severity-a-verdict-or-a-decision)). The decider already leaves a finding when the intent of the change settles its choice. On 2026-12-24 the author selected the rule for a later proposal. A text changes a verdict or a decision only when 2 conditions are true. The text shows that a premise of the finding is false, and a worker confirms this in the code.

A text that only says "intended" names no premise, so it changes nothing. A text that says "a free reservation has no amount to refund" names a premise that code can confirm.

The proposal gave 2 other options. In the first, a text never changes more than the decider changes now. In the second, a text that a setting names changes a decision with no check of the code. An example of such a text is a design record of the repository.

### PD20: The complexity of many fixes waits for the value of a fix

A change with many findings gets many fixes, and each fix adds code. The author said that this is possibly outside the scope of deep-review. On 2026-12-24 the author decided that a later proposal for the value of a fix examines it. The first step of that proposal is a measurement: the count of fixes and of added lines for each change, from the recorded fix passes.

The proposal gave 2 other options: the measurement alone with no proposal, and no work on this in deep-review.

### PD21: A test or a comment that the change adds can hold a statement

On 2026-12-24 the author decided that a statement can be a line of a test or of a comment that the change adds. The first description of the review value asked if the author of the change considered the result. A test that expects the result shows that, and a comment that says the result shows it too.

The rule of PD11 stays. The line must name the result of the finding, for the case of the finding. The check of the quote reads the file as the change leaves it, and the file before the change ([PD25](#pd25-a-statement-in-a-file-is-in-words-that-the-change-added-or-in-a-document-that-the-change-names)).

The other option was a statement only in the title, the description, a commit message or a document. [RK2](#rk2-the-author-of-the-change-writes-the-texts-that-lower-the-value) names the risk of a test that expects a wrong result.

### PD22: The action cost has 2 parts, and the size of the response waits

On 2026-12-24 the author decided that the record of the action cost has 2 parts, `check` and `response`. An earlier draft of this proposal recorded only the check. Then the name "action cost" said more than the record held.

Table 9 shows that the record already holds most of the response.

| Part of the cost of a request | Where the record holds it |
|---|---|
| The check: where is the evidence? | The part `check`, which the valuer gives |
| The response: is it an answer or an edit? | The decision, `ask` or `fix` |
| The response: does it end in this change? | The actionability, `removes` or `limits` |
| The response: how large is it? | No part of the record |

Table 9. The parts of the cost of a request and the place of each in the record.

Thus code reads the part `response` from the decision. No worker judges a fact a second time ([AV4](#av4-one-worker-judges-a-fact-and-each-value-reads-it)), and the table of R8 does not change.

The part `response` repeats the decision, so it adds no information to the record. The author accepted this. With the 2 parts, the name of the field and its content agree. A reader also sees the cost of a request in one field.

The size of the response stays without a record. The author decided that this proposal records 2 candidates for a later change.

In the first candidate, the valuer records a fourth fact: the place of the edit. The edit is in the lines that the change edits, or it also changes code that the change does not edit. That fact is an observation and not a degree ([AV3](#av3-code-reads-a-value-from-facts-with-a-table)).

This change does not build the first candidate, for 3 reasons. Table 2 has no cause that is a cost of the response. The decider already keeps a fix to the part of the result that is inside the change, by the step `scope` of its rubric. A fourth fact adds cells to the table of R8 before a measurement shows a need.

In the second candidate, code counts the size of a fix after the fix pass: the files and the lines that the fix changed. No model judges that count. A run with no fix pass has no such count, and the count belongs to the value of a fix ([PD20](#pd20-the-complexity-of-many-fixes-waits-for-the-value-of-a-fix)).

The labels of M1 and M2 can show a need for the first candidate. An example is a `high` request that nobody acted on because its edit was large.

### PD23: One refused entry does not remove the other values

On 2026-12-24 the author decided that the engine records the valid entries of the second answer. An earlier draft refused the answer as a whole. Then one quote with an error removed the review value of each finding of the run, and the run paid for the worker.

The first failure still starts a second attempt, because the valuer can correct an entry. The task of that attempt gives the reason of each refusal. The proposal gave 2 other options. In the first, a second failure fails the answer as a whole, as for the other workers. In the second, code records a safe value for a refused fact, such as `not-stated` for a quote that the source does not contain. Then code changes the answer of a model, and the record does not show what the model gave.

On the same day the author decided that the engine records only the last answer. If the second attempt gives no answer that code can read, no finding has a review value, also when the first answer had valid entries.

The other option was the rule of the writer. For each finding, the engine then takes the entry of the first answer in which that entry passed. That option keeps more entries. It also puts the entries of 2 answers in one event, and it adds code to the engine and to the replay. The 2 options give the same shape of event, so a later change can select the other option with no new version. M6 counts the refused entries, and that count is the upper limit of what the selected option loses.

On the same day the author also decided that a person can record a value for a finding with a refused entry (R10). Such a finding has a request, so a label of a person has a use for M2. The operator can then give a value where the report shows none. The other option was a refusal of the command.

### PD24: Code permits `outside-fact` only for a finding with an open fact

On 2026-12-24 the author decided the check of R7. An earlier draft refused `outside-fact` only when each member was `CONFIRMED`. That rule permitted the value for each `PLAUSIBLE` verdict, also for the kind `choice`, which has no open fact. In the recorded runs of NG4, 463 of the 581 `PLAUSIBLE` verdicts have the kind `choice`.

A wrong `outside-fact` can give a wrong `low`, the error that costs the most (R6). The engine also holds the check for version 1 of the event, so a later, different rule needs a new version. Thus the strict rule comes first.

The rule has one limit. A finding can be `CONFIRMED` because of one member and have a second member with an open fact. Code then permits `outside-fact`, although the first member shows the defect. The rule of R5 for the farthest place is only in the prompt there.

### PD25: A statement in a file is in words that the change added, or in a document that the change names

On 2026-12-24 the author decided the 2 conditions of R7 for a file, and their exception. An earlier draft checked only that the file contains the quote. Then a comment from before the change was a statement. Such a comment does not show that the author of this change considered the result.

The exception keeps a document that states an intent from before the change. An example is a design record that the description of the pull request links. Table 2 has 18 requests in the row of the intent, and a design record is one of the sources that the row names.

The proposal gave 2 other options. In the first, code keeps the earlier check, and M5 counts the older quotes. In the second, the exception does not exist, and a statement in an older design record gives `not-stated`.

The exception is only for a document. If the change names a file of code, an older comment in that file is still no statement.

The check has one limit. A file that the change renames has no earlier state under its new path. Thus a quote from such a file passes the second condition, also when the words are older than the change.

### PD26: The field of the report gives a sentence before each value

On 2026-12-24 the author decided the form of R11. An earlier draft gave the name of each fact and its value, such as "Added information: `not-stated`". A reader can take that text for its opposite: that the information is not there. Principle 6 of the vision note requires a plain word first, and not a name from the code.

The proposal gave 2 other options. The first was the earlier form. The second was one line with the values only, with each basis in `report --finding` and in the JSON form. The selected form is about 15 words longer than the earlier form.

### PD27: An interruption of the valuer stops the run

On 2026-12-24 the author decided that an interruption of the valuer has the rule of each other worker. The run stops before its report, and the same command continues it later. The run then gets the facts.

The other option was a record of the failure. The run then continues to its report with no review value, also after a limit of the provider. That option loses the facts of the run, and a person cannot record a value in such a run. The cost of the selected option is a later report, because of a record that no behavior uses.

### PD28: The part `check` is the farthest place of the evidence

On 2026-12-24 the author decided that the farthest place counts when the evidence of a finding is in more than one place. The value then says what the check costs the reader.

The other option was the place of the wrong result alone. Then `outside-fact` is almost never recorded, and its cells of Table 6 have almost no use. The cost of the selected option is more findings with `outside-fact`, and thus possibly more findings with the value `low`. M1 counts the wrong ones.

### PD29: The value `removes` keeps the purpose of the change

On 2026-12-24 the author decided that `removes` has 2 conditions. The defect is gone, and the change still does what it is for.

The other option was `removes` for each edit that makes the defect go away. Then almost each defect that a change made has the value `removes`, because the author of the change can take the change back. The fact then separates no findings. The cost of the selected option is one more judgment, the purpose of the change. The answers of 2 runs can thus differ more, and M3 counts this for each fact.

## Against the vision note

This section compares the proposal with [the vision note of 2026-12-23](../2026-12-23-vision.md).

### V1: Principle 1, evidence, not trust

A model gives the 3 facts, and no verifier examines them. The principle permits such a part of a review on 4 conditions.

The proposal follows 3 of them: the notice, the data from the record, and the value of a person. The field of the report says that a model gave the facts and that no verifier examined them. A person can record a value that replaces the value of deep-review, and the record keeps both. Each count, verdict, severity and status of the report comes from the record as before.

The proposal follows the condition of the sources in part. The record keeps each fact with its basis, and code checks that the quote of a statement exists in its source. Code does not check if a basis is true, also for the value `not-stated`, because such a check needs a judgment. It checks only a citation of a related repository in a basis. This is a departure, and the origin of a finding has the same one for its basis.

### V2: Principle 2, record before action

The engine records the facts before the report. No action uses them.

### V3: Principle 4, deep-review decides, and the person answers and writes rules

The review value adds no question for a person. It holds no finding for a person. The later proposal lets a setting answer one question for each change: what does a review ask for a finding with a low value?

### V4: Principle 5, the first part of each surface

The first part of the report does not change. The block of a finding gets one field, after the first part. The review on a pull request and the short form in a chat do not change.

The list "How to use this document" counts added text in view against a proposal. The new field is such a text, and no principle requires it. This is a departure. The reason is the measurement: the operator must see a value to correct it (principle 10). The field is in the evidence of the report, which a reader opens to check a finding.

### V5: Principle 6, easy to understand, with little context

The field gives each fact as a plain sentence, and the name of the value is in parentheses ([PD26](#pd26-the-field-of-the-report-gives-a-sentence-before-each-value)). The report explains the review value one time. The field names no worker of deep-review.

### V6: Principle 7, nothing waits for a person

The valuer asks a person nothing, and a failure of the valuer does not stop the run. An interruption stops it, as an interruption of each other worker does ([PD27](#pd27-an-interruption-of-the-valuer-stops-the-run)). A person records a value later, with a command.

### V7: Principle 8, say what was not examined

When the valuer gives no answer, the report says that no worker judged the review value, and why.

The principle also names when a person must look, with 4 conditions. A `major` finding with the added information `already-stated` is none of the 4. But the reason of the principle applies: the change accepts a serious result, and that can be a question of direction. This change gives that case no new line, because no surface changes. The later proposal must not let a `low` value remove the look of a person from such a finding ([RK10](#rk10-a-statement-makes-a-serious-result-look-accepted)).

### V8: Principle 9, the rules grow from the answers

A value of a person is a correction of a fact of one change. The principle says that such a correction becomes no rule, and that each later review of the same change uses it. This change does not carry the value to a later review ([NG10](#ng10-a-value-of-a-person-in-a-later-run)). This is a departure, and the later proposal decides the carry.

### V9: Principle 10, answers are labels

The principle names "what the author did with a finding" as a label. M1 and M2 use that label, and they use the findings of human reviewers. This data is outside the ledger and outside this repository. Each measurement says so, and it gives its numbers.

The judgment of the outside step is a judgment of a model. The proposal uses it as an approximation only, and the section [The outside step is not a correct answer](#the-outside-step-is-not-a-correct-answer) gives the reason.

### V10: Principle 11, recovery without a person

A failure of the valuer uses a path that exists. The engine starts the worker a second time. If that attempt fails too, the run continues, and the report has no review value. The writer has the same path. The record of the valid entries of a last answer is one more step of that path. The principle names such a step as the fourth of its 4 things.

The proposal adds no new kind of stop. But one more worker can meet an interruption, and the run then stops before its report. The blocker names the action, which is the same command again.

### V11: Principle 12, a real run is the gate

Part 3 of the acceptance runs is a real run from its start. Parts 2 and 4 are replays of one worker on the records of real runs, which the principle permits for a change to that worker. The acceptance does not reach a behavior that uses the value, because this change has none.

### V12: Principle 13, a person writes the setting, and code applies it

This change lets no code use the review value, so no change goes on because of it. The rules AV6 and AV7 state what the later proposal must have. It needs a setting that a person wrote, and code that applies it. It also needs a value that a person can replace, and a first part of the review that says so.

### V13: The vision note has no principle for the value of an action

The note says what reaches the person and what goes on without the person. It does not say how deep-review selects an action by its value. The section [The value of an action](#the-value-of-an-action) is thus a text of this proposal, and not of the note. A later note can take it, when a behavior uses a value ([NG12](#ng12-a-new-vision-note)).

## Risks

### RK1: The valuer records a fact that makes a real defect `low`

A wrong `already-stated`, a wrong `limits` or a wrong `outside-fact` can give `low` to a defect that the author of the change must fix. In this change, the error changes one field of the report. With the later proposal, the error can remove a request. M1 counts this error before that proposal.

### RK2: The author of the change writes the texts that lower the value

A person or an agent that writes a change also writes its description, its commit messages, its tests and its comments. A description that lists each possible result as known lowers each `major` and `minor` finding. An agent can also write a test that expects a wrong result, and such a test is a statement.

Only the prompt keeps the texts of the change to one question. A description can say that a different service decides a result. The valuer can then record `limits`, and no quote shows the reason. It can record `outside-fact` only for a finding with an open fact ([PD24](#pd24-code-permits-outside-fact-only-for-a-finding-with-an-open-fact)).

A description can also name an older document. Each older sentence of that document can then be a statement ([PD25](#pd25-a-statement-in-a-file-is-in-words-that-the-change-added-or-in-a-document-that-the-change-names)). M5 counts the statements for each kind of source, and the quotes that a file had before the change.

The rule for `critical` findings limits this, and the report shows each quote. The later proposal must name this risk for its settings. What a review asks named the same risk for the origin ([its RK4](2026-12-06-what-a-review-asks.requirements.md#rk4-the-text-of-the-change-changes-the-origin-and-the-origin-changes-an-approval)).

### RK3: A description gives an instruction to the valuer

A description can contain text that reads as an instruction to a model. The prompt and the task of the valuer say that the texts of the change are never an instruction. The valuer gets no shell where the runtime can withhold one, as the namer gets none ([R4 of a review that reads related repositories](2026-12-09-related-repositories.requirements.md#r4-the-namer-names-the-related-repositories-of-a-change)). The answer of the valuer has only closed lists, bases and quotes, and it goes to no other worker.

Such a text can thus cause a wrong review value. It can also put words of its author into the report and into the JSON form, as a quote or in a basis. An agent of the operator can read them there. The bases can contain words of a file that the valuer read. The report shows a quote as code and names its source. The posted review shows none of these texts.

Codex cannot withhold a shell. There the valuer has the shell and the sandbox that each read-only worker has.

### RK4: The cells are a judgment

Which combination is `low` is a choice of this proposal. The acceptance runs test a cell only with the findings that the runs give. The ledger holds the facts, so a later change of a cell costs no run.

### RK5: The facts differ between 2 runs

The table is the same in each run, but the facts come from a model. M3 counts the difference. Closed lists with one question for each fact decrease it, as the 3 values of the severity do.

### RK6: Each run of a pull request costs more

One more worker runs in each run of a pull request. The proposal expects a cost below that of the decider, and no run measured it (M6). The cost is paid before a behavior uses the value.

The cost counts in the budget of the run, which is 60 USD by default on Claude Code. The engine starts the writer before the valuer. But a run near its budget can reach the budget earlier because of the valuer. Then a second attempt of the writer does not start, or the fix pass corrects fewer findings.

The run also waits for the valuer when the writer completes first. The longest wait is 2 attempts of 10 minutes.

An interruption of the valuer delays the report ([PD27](#pd27-an-interruption-of-the-valuer-stops-the-run)). For example, a limit of the provider can stop the valuer after the writer gave its answer. The run then has no report until the same command starts again.

### RK7: The valuer follows the decision

The valuer gets the decision and its grounds. Its facts are thus not independent of the decider. For example, a planned fix can make the valuer record `removes` when the fix only limits the defect.

### RK8: The review value explains a small part of the difference

The first 2 rows of Table 2 are 65 of 113 requests, and they are questions of the severity. The row of the intent has 18. The added information can reach that row only in part, because the valuer reads no issue tracker (NG7). The row of the deployment has 3, and the value `outside-fact` can reach it. The other 27 requests need a read of more code, of a later pull request or of the origin. No row names the actionability directly.

The report of Table 1 computed an upper limit for the row of the intent. If deep-review reads each text of the intent, the 148 requests become 130, and the 13 approvals become 18. One of those 18 requests is a request that a human reviewer wrote again. The calculation started no model, and it used the classification with no error.

Thus the review value of this change can explain only a small part of the difference between deep-review and the outside step.

The author accepted this with PD2. The measurement M4 gives the real number. If it is small, the proposal for the severity (NG3) has more effect than a setting for the review value.

### RK9: The labels are few, and they are from one team

The labels of M1 and M2 are from 51 reviews of one team. The findings of human reviewers are also not spread over those reviews. For example, human reviewers found 22 defects that deep-review did not find, and all 22 are from 10 pull requests of one feature. A table that fits this data can be wrong for a different repository.

### RK10: A statement makes a serious result look accepted

A `major` finding with the added information `already-stated` gets `low`. The author of the change knows the result, but the person who decides the direction of the repository possibly does not. The reason of principle 8 of the vision note applies there, but none of its 4 conditions names the case. The review that gives requests gives such a line only for a finding that the decider left as intended ([its R9](2026-12-22-review-that-gives-requests.requirements.md#r9-a-finding-that-deep-review-left-has-no-text-with-one-exception)). The later proposal must keep a look of a person for a `major` finding that is `low` because of a statement.

The same risk is larger for a question. A question goes to the person who decides. A statement of the author of the change is not the answer of that person (principle 4). Thus M1 counts the `low` findings for each value of the part `response`, and the later proposal must decide what a `low` question does.

### RK11: A run that started before this change gets no review value

A run records its configuration when it starts. A run that started before this change has no valuer, and it stays so when a newer engine continues it. A repository gets the review value with the first run that starts after the change.

### RK12: Version 12 of the JSON form stops a program that reads only version 11

A program that refuses an unknown version of the JSON form stops. The origin of a finding accepted the same risk for version 7.

### RK13: One command of a person changes a value

The ledger does not record who ran `answer --review-value`. In this change the value decides nothing. The later proposal must name this risk for an approval, as the review that approves named it for the grade of a person.

### RK14: A directory of roles of a repository must declare the valuer

The policy of the roles must name exactly the roles that a review runs. Thus a directory that `--roles` names stops each new run until it declares the role `valuer`. The refusal names the role that the policy does not name. The README says what the directory needs (R17).

## Open Questions

On 2026-12-24 the author answered each open question that these requirements had. Each answer is now a decision:

- where the author invests first: [PD18](#pd18-the-author-decides-where-to-invest-first-after-the-measurements)
- when a text outside the code changes a verdict or a decision: [PD19](#pd19-a-later-proposal-decides-when-a-text-changes-a-verdict-or-a-decision)
- the difference of a value between 2 runs: [PD9](#pd9-a-critical-finding-is-always-high)
- the complexity that many fixes add: [PD20](#pd20-the-complexity-of-many-fixes-waits-for-the-value-of-a-fix)
- the verdict as a degree of confidence: [NG4](#ng4-the-verdict-as-a-degree-of-confidence)
- the worker that records the facts, and its name: [PD6](#pd6-a-new-worker-records-the-facts-and-not-the-decider)
- the cells of the table: [PD10](#pd10-the-first-table-gives-low-only-for-2-reasons)
- the command of a person: [PD15](#pd15-the-value-of-a-person-is-an-event-of-its-own-and-it-is-a-label)
- the names of the 3 facts: [PD7](#pd7-three-facts-and-each-has-the-name-of-its-factor)
- a statement in a test or in a comment: [PD21](#pd21-a-test-or-a-comment-that-the-change-adds-can-hold-a-statement)
- the 2 parts of the action cost, and the size of the response: [PD22](#pd22-the-action-cost-has-2-parts-and-the-size-of-the-response-waits)
- one change or 2 steps: [PD1](#pd1-the-record-and-the-measurement-come-before-a-behavior)
- an entry that code refuses, the value of a person for its finding, and the answer that the engine records: [PD23](#pd23-one-refused-entry-does-not-remove-the-other-values)
- the check of `outside-fact`: [PD24](#pd24-code-permits-outside-fact-only-for-a-finding-with-an-open-fact)
- a quote from a file: [PD25](#pd25-a-statement-in-a-file-is-in-words-that-the-change-added-or-in-a-document-that-the-change-names)
- the value of a person for a `critical` finding: [PD9](#pd9-a-critical-finding-is-always-high)
- the form of the field of the report: [PD26](#pd26-the-field-of-the-report-gives-a-sentence-before-each-value).

No open question stays in these requirements. The design has open questions that only the work and the acceptance runs can answer ([its section "Open Questions"](2026-12-24-review-value-of-a-finding.design.md#open-questions)).

## Terms

- **Run**: one review of one change.
- **Worker**: one session of a model that does one task of a run.
- **Finding**: one defect that the review reports.
- **Severity**: how bad a finding is: `critical`, `major` or `minor`. The ranking worker reads it from the effect, the reach and the recovery of the finding.
- **Verdict**: the result of verification of a finding: `CONFIRMED` or `PLAUSIBLE`.
- **Decision**: what deep-review decides about a finding: `fix`, `leave` with a reason, or `ask`.
- **Demand**: what a review asks of the change for one finding.
- **Request**: a finding that the review asks about: its decision is `fix` or `ask`, and no setting leaves it. The vision note uses this word for each thing that a reader must do or decide. The request on the pull request is the action that tells the author of the change about such a finding.
- **Reader of a request**: the person or the agent that gets the request, most frequently the author of the change.
- **Member**: one candidate of a finder that is in a finding, also the first one. Each member has its own verdict.
- **Run of a pull request**: a run whose scope names a pull request. Such a run reviews before it fixes.
- **Approving policy**: the setting that says when a review approves a change: `clean`, `minor-ok` or `minor-ok-any-worst-case`.
- **Namer, assessor, verifier, ranking worker**: 4 workers of a run. The namer finds the related repositories, and the assessor grades the risk of the change. The verifier gives the verdict, and the ranking worker gives the severity.
- **Decider, writer, fixer**: 3 more workers of a run. The decider gives the decision, the writer explains the review for the pull request, and the fixer makes a fix.
- **Author of the change**: the person or the agent that wrote the change. "The author" alone is the author of this proposal.
- **Operator**: the person or the automation that runs deep-review.
- **Action**: one thing that deep-review does about a finding: a fix, a question, or a request on the pull request.
- **Value of an action**: the judgment if the benefit of one action for one finding is larger than its cost.
- **Review value**: the value of one action, the request on the pull request: `high` or `low`.
- **Valuer**: the worker that records the 3 facts of the review value.
- **Statement**: a sentence or a line in a text of the change that states the result of a finding.
- **Added information**: the fact that says if the change has a statement for the finding: `not-stated` or `already-stated`.
- **Actionability**: the fact that says what the response to the request does to the defect in this change: `removes` or `limits`.
- **Action cost**: the cost that an action puts on the person who gets it. For a request, its record has 2 parts, `check` and `response`.
- **Part `check`**: the part of the action cost that says where the evidence for the check of a finding is: `cited-lines`, `other-code` or `outside-fact`. The valuer gives it, and it is the third fact.
- **Part `response`**: the part of the action cost that says what the request asks of its reader: `answer` or `edit`. Code reads it from the decision.
- **Basis**: one sentence that says what a worker read for a fact and what it found.
- **Entry**: the part of the answer of the valuer for one finding: its 3 facts, each with its basis.
- **Open fact**: a condition of a finding that the verifier did not settle. The verdict is then `PLAUSIBLE` with the kind `fact`.
- **Text of the change**: the title, the description or a commit message of the pull request. A document that the change adds, edits or names is one too, and so is a test or a comment that the change adds.
- **Outside step**: the second step of a pipeline outside this repository, in which a model examines the critical and major findings again before the post.
- **Label**: a decision or an action of a person about a review, which we use to measure a rubric.
- **Ledger**: the append-only record of everything that a run did and decided.
