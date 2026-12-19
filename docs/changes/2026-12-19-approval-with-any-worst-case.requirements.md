# Product Requirements: A policy that approves with any worst case

[Technical design](2026-12-19-approval-with-any-worst-case.design.md)

## Summary

deep-review reviews one change to a repository. The command `deep-review publish` posts the result on the pull request as one review. The setting `review.approval` says when that review is an approval. Before this change it has 3 values: `never`, `clean` and `minor-ok` ([the review that approves](2026-12-04-review-that-approves.requirements.md)).

Each review gives 2 grades of the risk of the change. The grade is the judgment that the confirmed facts support. The worst case is the grade that applies if each fact not confirmed is bad. A fact not confirmed is a fact that the assessor needs for the grade and cannot confirm from the repository. An example is the fact that no code outside the repository reads a field that the change removes.

`minor-ok` approves only when the grade and the worst case are `medium` at most. The author applied this rule to the records of 41 reviews. The grade is `low` or `medium` in 36 of them, and the worst case is `high` in 18 of those 36. Thus the rule on the worst case prevents about half of the approvals that the rule on the grade permits.

This proposal adds a fourth value, `minor-ok-any-worst-case`. It has the condition of `minor-ok` on the findings, and it approves with a grade of `low` or `medium`. The worst case prevents no approval. The review shows the worst case and each fact not confirmed, and an approving review says in view how many such facts it has.

The default stays `never`. The values `clean` and `minor-ok` approve as before this change. No worker changes, and the assessor grades as before this change.

On 2026-12-19 the author decided 2 things. The worst case prevents no approval, and the review continues to show it. The name of the value is `minor-ok-any-worst-case`. The section "Product Decisions" says for each other decision who made it. On the same day the author answered 3 questions of this proposal, and no open question stays.

The proposal amends the minimum conditions of the review that approves and the decision on them. The section "The earlier items that this proposal amends" gives each amendment. The proposal departs from principle 1 of [the vision note](../2026-11-05-vision.md), and from principle 10 in part. The section "Against the vision note" gives each departure and its reason.

## Problem

### The condition on the worst case prevents about half of the approvals that the grade permits

The records are of one organization that uses deep-review on its pull requests. They contain the first review of each of 41 pull requests, from 2026-12-04 to 2026-12-18. The author keeps the records outside the repository, because they name private repositories. This proposal gives only their counts.

The engine ran with `review.approval = never` in these reviews. The author applied the conditions of `minor-ok` to the record of each review. No run of `publish` computed these results.

Table 1 gives the 41 reviews by the grade and the worst case of the assessor.

| Grade | Worst case | Reviews | The conditions of `minor-ok` on the risk |
|---|---|---:|---|
| `low` | `low` | 2 | true |
| `low` | `medium` | 3 | true |
| `medium` | `medium` | 13 | true |
| `medium` | `high` | 18 | not true: the worst case |
| `high` | `high` | 5 | not true: the grade and the worst case |

With `minor-ok`, 9 of the 41 reviews approve. In 8 more reviews, the condition on the worst case is the only condition that is not true. Each of those 8 reviews has the grade `medium` and the worst case `high`.

The grade is `low` or `medium` in 36 of the 41 reviews. The condition on the worst case is not true in 18 of those 36, which is half. With the condition on the grade and no condition on the worst case, 17 reviews approve. Thus the condition on the worst case prevents 8 of 17 approvals.

### The rule on the worst case acts almost as the rule that the author rejected

The author first selected a stricter rule: no approval when the assessor lists a fact not confirmed. The author then rejected it, because such a rule "prevents almost all approvals" ([PD5 of the review that approves](2026-12-04-review-that-approves.requirements.md#pd5-the-minimum-conditions-use-the-grade-and-the-worst-case)). The rule on the worst case replaced it.

In the records, 21 of the 41 reviews list one or more facts not confirmed. The worst case is `high` in 18 of the 21. Thus the 2 rules give a different result in only 3 reviews, which have the grade `low` and the worst case `medium`.

The risk of a change named this risk. It says that the worst case can reach `high` for most changes, "and the second grade then tells a reader nothing" ([its RK4](2026-12-03-risk-of-a-change.requirements.md#rk4-the-worst-case-reaches-high-for-most-changes)). It also says that its counts are "the baseline for the later change that decides on these grades" ([its M4](2026-12-03-risk-of-a-change.requirements.md#m4-what-was-not-confirmed)). This proposal is such a change.

### A second step gives the approvals in that organization, and it does not use the risk

In that organization, a second step reads each review of the engine before the post. The second step is a session of a model with its own instructions. It examines the critical and major findings again, and it decides if the posted review approves. That decision uses the findings. It does not use the grade or the worst case.

The second step approved 32 of the 41 reviews. `minor-ok` approves 9 of those 32. The conditions on the risk are not true in 16 of the 32. In 8 of the 32, the condition on the worst case is the only condition that is not true.

The author wants the engine to give these approvals from its record, with code. A session of a model that decides an approval has no record that code can compute again ([NG3 of the review that approves](2026-12-04-review-that-approves.requirements.md#ng3-a-policy-written-as-free-text)).

### In the records, no fact not confirmed was bad

The second step approved 13 reviews with the grade `medium` and the worst case `high`. The assessor listed 17 facts not confirmed in those 13 reviews. The second step examined the 17 facts with sources that the engine did not read in those runs. Examples are other repositories, the description of the pull request and the issue tracker. It settled 9 facts, it settled 6 in part, and it did not settle 2. It found no bad fact.

The records also give, for each of the 17 facts, the place of the evidence that decides it. For 10 facts, that place is the description of the pull request or the issue tracker. For the other 7, it is code. Each group contains one of the 2 facts that the second step did not settle. An example of the first group is the fact that no report of the business depends on a removed event. No worker can confirm such a fact from a repository.

Two models judged the 23 reviews of the last week of the records. In their judgment, the grade of the assessor was correct in 17 reviews and too high in 6. It was too low in none.

### No value of the setting expresses this choice

A repository selects one of 3 values, and it cannot write its own condition ([NG1 of the review that approves](2026-12-04-review-that-approves.requirements.md#ng1-conditions-that-a-repository-writes-itself)). Each approving value sets one limit for the grade and for the worst case together. Thus a repository that accepts a worst case of `high` has 2 options before this change, and each has a cost.

The first option is the grade of a person. A person records it with `deep-review answer --risk`, and it replaces the grade and the worst case ([PD16 of the review that approves](2026-12-04-review-that-approves.requirements.md#pd16-the-grade-of-a-person-replaces-the-grade-of-deep-review)). In the records, a person must then record a grade for 16 of the 32 pull requests.

The second option is a second step of a model that decides the approval, as in that organization. Then no record explains the approval.

## Goals

A repository can select an approval that uses the grade and does not use the worst case. The review continues to show the worst case and each fact not confirmed. A reader of an approving review of the new value sees, with no click, that the review approved with facts not confirmed. This applies when the conditions use the grades of the assessor.

The values `never`, `clean` and `minor-ok` give the same reviews as before this change.

## Non-Goals

### NG1: Conditions that a repository writes itself

A repository cannot write its own limit or its own condition after this change. This stays a non-goal, as in the review that approves. [PD4](#pd4-no-structured-form-of-a-policy-now-and-the-condition-that-starts-one) gives the reason and the condition that starts such a change.

### NG2: A change to `never`, `clean` or `minor-ok`, or to the default

A repository that sets one of the 3 values gets the same approval decisions and the same reviews as before this change. A repository that sets no value gets comments, as before this change.

### NG3: A value that changes `clean` in the same way

`clean` approves only with the grade `low` and the worst case `low`. This proposal adds no value that approves with the grade `low` and each worst case. The records show no need for it: only 3 of the 41 reviews have the grade `low` and a higher worst case.

### NG4: A change in how the assessor grades or lists a fact

The task of the assessor, its answer and its record do not change. The assessor does not learn the policy from its task, as before this change. A change that lets the assessor read more sources is a separate change.

### NG5: An answer of a person to a fact not confirmed

No command records that a person confirmed a fact not confirmed. A person can record a grade with `deep-review answer --risk`, as before this change.

The account that opened the pull request cannot answer a question of a review on GitHub ([issue #103](https://github.com/josephjang/deep-review/issues/103)). A change for that issue can later record an answer to a fact not confirmed. Such an answer is not a condition of an approval with the new value.

### NG6: A statement in the description of the pull request confirms no fact

A statement confirms nothing ([R5 of the risk of a change](2026-12-03-risk-of-a-change.requirements.md#r5-what-the-assessor-could-not-confirm-and-the-worst-case)). This proposal does not change that rule. The assessor does not get the description of the pull request, as before this change.

### NG7: A change to the condition on the findings

The new value uses the condition of `minor-ok` on the findings, with the settings of [what a review asks](2026-12-06-what-a-review-asks.requirements.md). A finding with the verdict `PLAUSIBLE` prevents an approval as before this change. A question prevents an approval as before this change.

### NG8: A recommendation of one value

The README says what each value approves. It does not say which value a repository must select. The evidence of this proposal is the records of one organization, and [RK6](#rk6-the-evidence-is-41-reviews-of-one-organization) gives its limits.

## Requirements

### R1: `review.approval` has a fourth value, `minor-ok-any-worst-case`

The setting `review.approval` accepts 4 values: `never`, `clean`, `minor-ok` and `minor-ok-any-worst-case`. The default stays `never`. The setting stays repository-first, and each layer that can set it before this change can set the new value.

A run records the value and its layer before its first worker, as before this change. `publish` reads the policy only from that record.

### R2: The new value approves with the condition of `minor-ok` on the findings and with a grade of `low` or `medium`

With `minor-ok-any-worst-case`, code approves when each of these conditions is true:

- No critical or major finding prevents the approval. This is the condition of `minor-ok` on the findings, with each rule that applies to it before this change.
- The grade that the conditions use is `low` or `medium`.
- The minimum conditions are true ([R3](#r3-the-minimum-conditions-are-3-and-each-policy-sets-its-limit-of-the-worst-case)).
- The conditions on the run and on the 2 accounts are true, as with each approving value before this change.

The value sets no limit for the worst case. Thus a review with the grade `medium` and the worst case `high` approves when each other condition is true.

The conditions use the grade of a person when a person recorded one, as before this change. Table 2 gives the result of the conditions on the risk for each pair of grades.

| Grade | Worst case | `minor-ok` | `minor-ok-any-worst-case` |
|---|---|---|---|
| `low` | `low` | true | true |
| `low` | `medium` | true | true |
| `low` | `high` | not true: the worst case | true |
| `medium` | `medium` | true | true |
| `medium` | `high` | not true: the worst case | true |
| `high` | `high` | not true: the grade and the worst case | not true: the grade |

### R3: The minimum conditions are 3, and each policy sets its limit of the worst case

Code approves only when the minimum conditions are true, with each policy. After this change, the minimum conditions are these 3:

- The run has a grade that the conditions use.
- The grade that the conditions use is not `high`.
- The change does not edit the repository's file, `.deep-review/config.toml`.

The limit of the worst case is a condition of each policy, as the limit of the grade is. Table 3 gives the 2 limits of each approving value.

| Value | Limit of the grade | Limit of the worst case |
|---|---|---|
| `clean` | `low` | `low` |
| `minor-ok` | `medium` | `medium` |
| `minor-ok-any-worst-case` | `medium` | no limit |

The new value approves with each worst case. The record of a run gives `high` for this limit, because `high` is the highest grade. The review says "no limit" ([R6](#r6-the-table-of-the-conditions-gives-no-limit-for-the-worst-case)).

Code checks the conditions on the risk 2 times, as before this change. The function that decides checks them. The ledger checks the minimum conditions and the 2 limits of the policy again when it accepts the record of an approval. Thus a defect of that function cannot record an approval of `minor-ok` with a worst case of `high`.

A later change that adds a policy cannot remove the minimum conditions with the text of that policy. This rule stays.

### R4: The fixed line of the new value says that the worst case prevents no approval

The second part of the approval block is a fixed line that says what the policy approves. The table of words gets one line for the new value, in English and in Korean. Table 4 gives the 2 lines.

| Language | Fixed line |
|---|---|
| English | `` `minor-ok-any-worst-case`: deep-review approves when no critical or major finding is left to fix or to ask, when the grade of the risk is `medium` at most, and when the change does not edit the repository's file. The worst case of the risk prevents no approval. `` |
| Korean | `` `minor-ok-any-worst-case`: 수정하거나 질문할 critical 또는 major 지적 사항이 없고, 위험 등급이 `medium` 이하이며, 변경이 저장소 설정 파일을 고치지 않을 때 deep-review가 승인합니다. 위험의 최악의 경우는 승인을 막지 않습니다. `` |

The line is in view in each approving review of the new value, as the line of each other value is.

### R5: An approving review says in view how many facts not confirmed it has

This requirement applies to an approving review of the new value in which the worst case is higher than the grade. Both grades are the grades that the conditions use. In such a review, the approval block has one more line in view. The line comes directly after the fixed notice of which account approves, and before the fold.

The line gives 2 facts as data and 2 fixed sentences:

- the number of facts not confirmed that the assessment lists, as a link to the section "Where a person should look"
- the worst case
- that deep-review did not confirm these facts
- that the facts did not prevent this approval, because this policy sets no limit for the worst case.

The 2 fixed sentences have one form for one fact and one form for 2 or more facts. Table 5 gives the words of each form, for the worst case `high`.

| Language | Facts | The line |
|---|---|---|
| English | 2 or more | `` Facts not confirmed: [2](#where-to-look). Worst case: `high`. deep-review did not confirm these facts. They did not prevent this approval, because this policy sets no limit for the worst case. `` |
| English | 1 | `` Facts not confirmed: [1](#where-to-look). Worst case: `high`. deep-review did not confirm this fact. It did not prevent this approval, because this policy sets no limit for the worst case. `` |
| Korean | 2 or more | `` 확인하지 못한 사실: [2](#where-to-look). 최악의 경우: `high`. deep-review가 이 사실들을 확인하지 못했습니다. 이 정책은 최악의 경우에 한도를 두지 않으므로, 이 사실들은 이 승인을 막지 않았습니다. `` |
| Korean | 1 | `` 확인하지 못한 사실: [1](#where-to-look). 최악의 경우: `high`. deep-review가 이 사실을 확인하지 못했습니다. 이 정책은 최악의 경우에 한도를 두지 않으므로, 이 사실은 이 승인을 막지 않았습니다. `` |

The line names deep-review and not the assessor. No text in view says what the assessor is, and the approval block names the 2 grades as the grades of deep-review.

The line contains no text of a model. The section "Where a person should look" gives each fact in the sentences of the writer or of the assessor, as before this change. The line gives no advice about the merge, and it gives no instruction ([PD8](#pd8-one-line-in-view-gives-the-count-of-the-facts-not-confirmed-and-no-instruction)).

The review has no such line in 3 cases:

- The worst case is the same as the grade. Then the assessment lists no fact not confirmed.
- A person recorded the grade. Then the conditions use that grade as the grade and as the worst case.
- The policy is `clean` or `minor-ok`. The reviews of those values do not change.

The shortest form of the review contains the same line with no link. The shortest form contains no text of a model, so it does not contain the facts. Its notice names the command that prints the report, as before this change.

The author wrote the illustration below for this proposal. It is not the output of a run.

```text
Approval: given. Policy: `minor-ok-any-worst-case`. Set by: the repository's file. Account: `review-app[bot]`.

`minor-ok-any-worst-case`: deep-review approves when no critical or major
finding is left to fix or to ask, when the grade of the risk is `medium` at
most, and when the change does not edit the repository's file. The worst case
of the risk prevents no approval.

Code of deep-review gave this approval. It used the record of this review and
the policy above. No person read the diff to give this approval. On GitHub,
this is the approval of the account above.

Facts not confirmed: [2](#where-to-look). Worst case: `high`. deep-review did
not confirm these facts. They did not prevent this approval, because this
policy sets no limit for the worst case.
```

### R6: The table of the conditions gives "no limit" for the worst case

The table of the conditions keeps its 4 rows with the new value. The row of the findings has the label of `minor-ok`. The row of the grade gives the limit `medium` and the grade of the run.

The row of the worst case gives a fixed value in place of a limit. The value is "no limit" in English and "한도 없음" in Korean. The row gives the worst case of the run, as before this change.

Each other part of the fold does not change. The line of what the policy did not use gives the minor findings that the policy does not weigh, as it does with `minor-ok`.

### R7: A comment of a run with the new value never names the worst case

A review of a run with the new value is a comment when a condition is not true. Its line of no approval names the policy and each condition that is not true ([R11 of the review that approves](2026-12-04-review-that-approves.requirements.md#r11-a-comment-of-a-run-with-an-approving-policy-names-the-policy-and-each-condition-that-is-not-true)). With the new value, the condition on the worst case is true in each run that has a grade. Thus the line never names it.

For the findings, the line uses the label of `minor-ok`. For the grade, it gives the grade and the limit `medium`. A comment has no line of the facts not confirmed ([R5](#r5-an-approving-review-says-in-view-how-many-facts-not-confirmed-it-has)). The section "Where a person should look" gives the facts, as in each review.

### R8: The dry run, the log, `status`, the report and the commands of the settings give the new value

`publish --dry-run` and the log give the approval decision of a run with the new value in the same form as before this change. For the condition on the worst case, they give the worst case and the limit that the record contains. The design says which value the record contains for a policy with no limit.

The line that `publish` prints before the URL names the policy by its value. `status` and the part "About this run" of the report say if the review is an approval, as before this change.

`config show` and `config validate` accept the new value. `config explain` and `config init` print the description of `review.approval`. That description gets 2 sentences for the new value: "minor-ok-any-worst-case approves when deep-review decides no fix and no question for a critical or major finding, and the grade of the risk is low or medium. With this value, the worst case prevents no approval."

### R9: An older run and an older engine

A run that an engine before this change configured keeps its record. Its policy is one of the 3 values, or it has none. The engine of this change resumes and posts such a run with the rules of its record.

An engine before this change skips a run that the engine of this change configures for a pull request. It skips each version of an event that it does not know. It also refuses to start a run when a file of the settings gives the new value. That applies to the repository's file at the base, the operator's file, the clone's file and the invocation file. A flag `--set` with the new value has the same result. The reason is that the older engine does not accept the value ([R5 of the configuration](2026-10-16-configuration.requirements.md#r5-a-file-that-the-engine-cannot-read-refuses-the-run)).

### R10: The script of the acceptance runs takes the new value

`npm run approval-of` prints the conditions of the approval decision for a recorded run and a policy. After this change, its flag `--policy` accepts `minor-ok-any-worst-case`. The script uses the function that `publish` uses. It starts no model, and it appends nothing to the ledger.

### R11: The skills and the README

The README says these things:

- that `review.approval` has 4 values, and what the new value approves
- that the minimum conditions are 3, and that each value sets its limit of the worst case
- what the line of the facts not confirmed says, and when an approving review has it
- that the worst case and each fact not confirmed stay in the review with each value.

The README no longer says that the worst case is one of the minimum conditions.

The skills are the texts that tell Claude Code and Codex how to run deep-review. They name the setting and the value `never`, and they list no other value. Thus the skills do not change.

### R12: The acceptance runs

The acceptance runs are real runs, as principle 12 requires. No acceptance run that starts a model starts before the author approves the cost. The design records each run, each post and each observation in its Verification section.

The acceptance has 5 parts.

1. Run the checks of the repository. They include a test of each row of Table 2 with the function that decides, and a test of the second check of the ledger.
2. Apply `npm run approval-of` with each of the 3 approving values to each recorded run of the earlier acceptance runs. This part starts no model. It gives [M1](#m1-how-frequently-each-value-approves-on-recorded-runs).
3. Review a change on the public copy `deep-review/linkding` with `--set review.approval=minor-ok-any-worst-case`. Use a change that gets the worst case `high` and a grade of `low` or `medium`. Post the review with the GitHub App of the earlier acceptance runs. The review must approve, and its approval block must contain the line of R5.
4. Review the same change again with the same policy and `--set review.language=ko`. Run `publish --dry-run` and read the Korean words of R4, R5 and R6. Do not post this review.
5. Review the pull request that deletes a column on the same copy, with the new value. The review must not approve, because the grade is `high`. Its line of no approval must name the grade and the limit `medium`, and it must not name the worst case. Post the review.

Each `publish` and each `publish --dry-run` of parts 3 to 5 uses a token of the GitHub App. The account of the author opened the pull requests of the copy, and that account cannot approve them. Thus a dry run with the token of that account shows a comment and no approval block.

Part 3 needs a review with the worst case `high`, a lower grade, and no finding that prevents the approval. Only the new value approves such a review. A review with the grade `low` and the worst case `medium` is not sufficient, because `minor-ok` also approves it. Apply `npm run approval-of --policy minor-ok` to the run of part 3. It must give no approval, and its only reason must be the worst case.

Part 2 gives the 2 grades of each recorded run. If a recorded run has the grades that part 3 needs, use its change. If no recorded run has them, open a new pull request on the copy. If the run of part 3 does not give such a review, record the run and use a different change.

Part 4 is a new run, so its assessor can give different grades. If its review does not approve with the line of R5, record the run and do part 4 again. In part 5, the assessor can give a grade lower than `high`. Then record the run, and record the grade `high` with `deep-review answer --risk high` before the post. The line of no approval must then name the grade `high` of a person and the limit `medium`.

After parts 3 and 4, give the heading and the approval block of each review to a new session of a model ([M3](#m3-a-reader-who-reads-only-the-approval-block)).

The author can also apply the script of part 2 to the recorded runs of the organization of the records. The design then gives only the counts.

## The earlier items that this proposal amends

Each item gives what the earlier text said, what it says after this change, and why. An earlier item that this section does not name stays as it is.

### A1: R1 and PD2 of the review that approves, the number of values

[R1](2026-12-04-review-that-approves.requirements.md#r1-a-repository-states-when-a-review-approves-with-reviewapproval) and [PD2](2026-12-04-review-that-approves.requirements.md#pd2-the-policy-is-a-setting-of-the-repository-with-3-values-that-deep-review-defines) gave the setting 3 values. After this change it has 4 ([R1](#r1-reviewapproval-has-a-fourth-value-minor-ok-any-worst-case)). PD2 also said that each value sets its condition on the findings and the limit of the policy together. That rule stays: the new value sets its condition on the findings and its 2 limits together ([PD3](#pd3-a-fourth-value-and-no-second-setting)).

### A2: R5 of the review that approves, the minimum conditions

[R5](2026-12-04-review-that-approves.requirements.md#r5-code-checks-the-minimum-conditions-with-each-policy) gave 4 minimum conditions. The third was that the worst case is not higher than the limit of the policy. After this change the minimum conditions are the other 3, and the limit of the worst case is a condition of each policy ([R3](#r3-the-minimum-conditions-are-3-and-each-policy-sets-its-limit-of-the-worst-case)). For `clean` and `minor-ok`, the same conditions are true in the same runs as before this change. [PD6](#pd6-the-minimum-conditions-become-3) gives the reason.

### A3: PD5 of the review that approves, the grade and the worst case

[PD5](2026-12-04-review-that-approves.requirements.md#pd5-the-minimum-conditions-use-the-grade-and-the-worst-case) recorded that the minimum conditions use the grade and the worst case. It also said this of `clean`: "If `clean` must approve a change for which the assessor lists such a fact, the definition of the value or the minimum conditions must change." This proposal applies that sentence to a new value, and it changes both things. It defines a new value, and it removes the worst case from the minimum conditions. It does not change `clean`. The decision of the author on 2026-12-19 is the cause ([PD1](#pd1-the-worst-case-prevents-no-approval-and-the-grade-stays-a-condition)).

### A4: R9 of the review that approves and R14 of the status first, the lines in view

[R9](2026-12-04-review-that-approves.requirements.md#r9-an-approving-review-says-first-what-the-approval-is) gave the approval block 7 parts. [R14 of the status first](2026-12-15-review-body-status-first.requirements.md#r14-an-approving-review-keeps-3-lines-at-the-top-and-folds-the-other-parts-of-the-approval-block) keeps 3 of them in view and folds the other parts. After this change, an approving review of the new value can have a fourth line in view ([R5](#r5-an-approving-review-says-in-view-how-many-facts-not-confirmed-it-has)). Each approving review of `clean` and of `minor-ok` keeps 3 lines in view. The author accepted this fourth line on 2026-12-19 ([PD8](#pd8-one-line-in-view-gives-the-count-of-the-facts-not-confirmed-and-no-instruction)).

The decision to keep 3 lines used this reason: "in an approving review each row says that a condition is true" ([PD6 of the status first](2026-12-15-review-body-status-first.requirements.md#pd6-the-approval-keeps-3-lines-at-the-top)). With the new value, the row of the worst case can give `high`, and no limit applies to it. Thus the fold then contains a fact that a reader of the 3 lines does not expect.

### A5: R10 of the review that approves and R16 of the status first, the shortest form

[R10](2026-12-04-review-that-approves.requirements.md#r10-the-approval-block-is-part-of-the-shortest-form-and-the-other-parts-of-the-review-do-not-change) says that the shortest form contains the approval block. After this change, the block of the shortest form also contains the line of R5, with no link. Each value of the line is a number, a value of a closed list or a fixed text. Thus the shortest form continues to contain no text whose length a run decides.

[R16 of the status first](2026-12-15-review-body-status-first.requirements.md#r16-the-shortest-form-has-the-same-shape) says that the shortest form holds "the 3 approval lines and the fold of R14". After this change, the shortest form of an approving review of the new value can hold 4 approval lines.

### A6: The term "limit of the policy" of the review that approves

The review that approves defined the limit of the policy as "the highest grade and the highest worst case with which a policy approves". That is one limit for 2 grades. After this change a policy has 2 limits: the limit of the grade and the limit of the worst case ([Terms](#terms)). For `clean` and `minor-ok`, the 2 limits are the same value.

### A7: M5 of the review that approves, how frequently each value approves

[M5](2026-12-04-review-that-approves.requirements.md#m5-how-frequently-each-value-approves-and-which-conditions-prevent-an-approval) gives the approval decision of each recorded run with `clean` and with `minor-ok`. After this change the same measure includes the new value ([M1](#m1-how-frequently-each-value-approves-on-recorded-runs)).

### A8: R17 of the review that approves, the README

[R17](2026-12-04-review-that-approves.requirements.md#r17-the-skills-and-the-readme) says that the README gives the minimum conditions. After this change the README gives the 3 minimum conditions and the 2 limits of each value ([R11](#r11-the-skills-and-the-readme)).

### A9: R3 and R4 of the review that approves, the source of the limit of the worst case

[R3](2026-12-04-review-that-approves.requirements.md#r3-clean-approves-when-deep-review-decides-to-fix-nothing-and-asks-nothing-and-the-grade-is-low) and [R4](2026-12-04-review-that-approves.requirements.md#r4-minor-ok-approves-when-no-critical-or-major-finding-has-the-decision-fix-or-ask-and-the-grade-is-low-or-medium) each contain this sentence: "The minimum conditions of R5 give the worst case the same limit". After this change, the policy gives that limit, and the minimum conditions do not ([R3](#r3-the-minimum-conditions-are-3-and-each-policy-sets-its-limit-of-the-worst-case)). The limit of the worst case stays `low` for `clean` and `medium` for `minor-ok`.

### A10: The Summary and the Terms of the review that approves, the 4 cases and the 3 values

The Summary of the review that approves lists 4 cases in which code does not approve a change, with each value. The third case is: "The worst case is higher than the limit of the policy, which is `low` for `clean` and `medium` for `minor-ok`." After this change, 3 cases apply with each value. The third case applies only with `clean` and with `minor-ok`, as a condition of each of those values.

Its Terms say that a policy "is `never`, `clean` or `minor-ok`" and that an approving policy "is `clean` or `minor-ok`". After this change, each of the 2 lists also contains the new value. This proposal names an approving policy an approving value ([Terms](#terms)).

### A11: The fourth part of R9 of the review that approves, the row of the worst case

R9 says of the table of the conditions: "Each row gives what the policy requires and what the run has." With the new value, the policy requires nothing of the worst case. Thus the row of the worst case gives the fixed value "no limit" in the column of what the policy requires ([R6](#r6-the-table-of-the-conditions-gives-no-limit-for-the-worst-case)). Each other row gives what the policy requires, as before this change.

### A12: PD3 of the review that approves, what a name gives

[PD3](2026-12-04-review-that-approves.requirements.md#pd3-the-names-are-reviewapproval-never-clean-and-minor-ok) says this of `clean` and `minor-ok`: "The name does not give the limit of the policy." For the new value, that statement applies to the limit of the grade. The name of the new value gives its condition on the findings. It also says that the value permits each worst case. The fixed line of R4 and the description of the setting give the limit of the grade, as PD3 requires for each value.

### A13: RK1 of the review that approves, what restricts a wrong approval

[RK1](2026-12-04-review-that-approves.requirements.md#rk1-a-wrong-grade-causes-an-approval) says: "A wrong approval is possible only when 2 things are true. The assessor graded the change lower than `high`, and the worst case is not higher than the limit." With the new value, the second thing is true for each worst case. Thus only the first thing restricts a wrong approval of the new value ([RK1](#rk1-a-wrong-grade-causes-an-approval-more-frequently)). For `clean` and `minor-ok`, the statement of the earlier risk stays correct.

## Metrics

### M1: How frequently each value approves on recorded runs

This metric uses the recorded runs of the earlier acceptance runs, which the author keeps, and each acceptance run of this proposal. For each run, it gives the approval decision with `clean`, with `minor-ok` and with the new value, and each condition that is not true. It uses the grades of the assessor and no grade of a person. The script of R10 computes it, and no model runs.

This metric has no target. It shows in which runs the new value and `minor-ok` give different approval decisions.

### M2: The facts not confirmed of each approving review, after the merge

This metric uses each approving review of the new value in which the worst case is higher than the grade. After the merge, the author records one of 3 results for each fact not confirmed of such a review. The results are: the fact was good, the fact was bad, or nobody knows. The author also records each such change that caused a failure after the merge.

The target is no approving review in which a fact not confirmed was bad and the change caused damage. If one such review occurs, the author decides again if the value stays ([RK2](#rk2-a-fact-not-confirmed-is-bad-and-the-review-approved)). The author keeps these records outside the repository, and a later proposal gives their counts.

### M3: A reader who reads only the approval block

A new session of a model gets the heading and the approval block of an approving review, with the content of the fold. One session gets the English block of the posted review of part 3 of the acceptance runs. A second session gets the Korean block of the dry run of part 4. Each session gets no other context, and it answers these questions:

- Did the approval use the worst case?
- How many facts did deep-review not confirm?
- Where does the review give those facts?
- Does the review say that the facts are bad?
- Does the review tell the reader to do something before the merge?
- Which words of the block does the block not explain?

The author compares the answers of each session with its run. The target is a correct answer to each of the first 5 questions. The correct answer to the fourth and the fifth question is no. The last question has no target. The Verification section of the design gives each word that a session names.

## Product Decisions

### PD1: The worst case prevents no approval, and the grade stays a condition

On 2026-12-19 the author decided this. The review continues to show the worst case and each fact not confirmed. The author had the option of no change and 4 other options, with the counts of the 41 reviews. Table 6 gives them.

| Option | Approvals among the 32 reviews that the second step approved |
|---|---|
| Keep the condition on the worst case | 9 |
| Keep the condition, and let the assessor read more repositories | 10, if the assessor confirms what the second step confirmed from code |
| Let an answer of a person settle a fact not confirmed | 9 at the first review, and 17 if each fact gets an answer |
| Show the worst case, and use only the grade | 17 |
| Let the operator record a grade for each pull request | 18, if a person records a grade for 16 pull requests |

The author selected the option that shows the worst case and uses only the grade. With each option, none of the 9 reviews that the second step did not approve gets an approval.

This proposal recommended the option with the reasoning of an earlier decision: a reason to look does not prevent the approval. That decision says: "A serious reason has its effect through the grade" ([PD17 of the review that approves](2026-12-04-review-that-approves.requirements.md#pd17-a-reason-to-look-does-not-prevent-the-approval)). A fact not confirmed is not evidence that the change is bad. The assessor grades from what it confirmed, and a grade of `high` continues to prevent each approval.

The cost is an approval of a change for which the review names a fact that nobody confirmed. [RK1](#rk1-a-wrong-grade-causes-an-approval-more-frequently) and [RK2](#rk2-a-fact-not-confirmed-is-bad-and-the-review-approved) state the risks.

### PD2: The name is `minor-ok-any-worst-case`

On 2026-12-19 the author selected this name from 4 candidates. The name starts with `minor-ok`, because the condition on the findings is the condition of `minor-ok`. A name gives the condition on the findings ([PD3 of the review that approves](2026-12-04-review-that-approves.requirements.md#pd3-the-names-are-reviewapproval-never-clean-and-minor-ok)). The second part of the name uses the words of the row "Worst case" of the approval block.

The author did not select 3 candidates. A reader can understand `minor-ok-worst-case-ok` as "the worst case is low". A reader can understand `minor-ok-worst-case-high` as "approves when the worst case is `high`". A reader can understand `minor-ok-confirmed-risk` as "a person confirmed the risk".

This proposal rejected 4 more names before it gave the candidates. `minor-ok-by-grade` does not say which grade it means. A reader can understand `minor-ok-unconfirmed-ok` as a rule for findings with the verdict `PLAUSIBLE`. A reader can understand `minor-ok-no-worst-case` as "approves only when the review has no worst case". `minor-ok-worst-case-shown` does not identify the value, because each value shows the worst case.

### PD3: A fourth value, and no second setting

This proposal recommended a fourth value. The author accepted that form on 2026-12-19, when the author selected the name of the value.

The review that approves rejected 2 settings, one for the findings and one for the limit. Its reason was: "No acceptance run measured that combination" ([its PD2](2026-12-04-review-that-approves.requirements.md#pd2-the-policy-is-a-setting-of-the-repository-with-3-values-that-deep-review-defines)). A setting for the limit of the worst case has the same problem. With `clean`, it permits a combination that no record measured.

A later proposal added 3 settings that change an approval: the settings `findings.existing` of what a review asks. Those settings say what the review asks for one finding, and the fix pass and the report read them too. The limit of the worst case is different. Only the approval decision reads it, so it is a part of the policy.

### PD4: No structured form of a policy now, and the condition that starts one

This is a decision of this proposal. The author asked on 2026-12-19 if this change must add a policy that a repository writes itself. The proposal recommended against it, and the author then asked for this proposal with a fourth value.

The review that approves excluded 2 forms: a structured form for the conditions of a repository, and a policy in free text. It says that the author intends to offer both later (its NG1). This proposal adds neither, for 3 reasons:

- The records show one need: a different limit of the worst case. A proposal builds a setting only when a run shows its need ([PD2 of the configuration](2026-10-16-configuration.requirements.md#pd2-the-twelve-shown-needs-and-no-more)).
- A structured form has 3 fields: the severities that prevent an approval, the limit of the grade and the limit of the worst case. With the values that exist today, it permits 10 combinations. The records measured 3 of them.
- The ledger must read each setting of each older run. A form that is wrong stays in the ledger.

The reasons against a policy in free text did not change. `publish` starts no worker, and code cannot compute again a decision that a model made.

This proposal prepares a structured form in 2 ways. A policy is a row of those 3 fields. The minimum conditions contain only what no policy can remove.

The next need that no value expresses starts a proposal for a structured form. That proposal does not add a fifth value. An example of such a need is a question that does not prevent an approval.

### PD5: The default and the 3 values do not change

This is a decision of this proposal. The proposal recommended it together with the option that the author selected.

The evidence is 41 reviews of one organization. That is not sufficient to change what `minor-ok` approves for each repository that sets it. A repository that wants the new rule sets the new value, and its file then records that choice.

### PD6: The minimum conditions become 3

This proposal recommended this amendment, and the author accepted it on 2026-12-19.

The minimum conditions are the conditions that no policy can remove. After the decision of PD1, one policy approves with each worst case. Thus the worst case is no longer such a condition.

The author had 2 options for the text. The first option is the text of R3. The second option keeps 4 minimum conditions and gives the new value the limit `high` for the worst case. The 2 options give the same approval decision for each run, and they differ only in the text. The author selected the first option.

The second option keeps the words of the earlier requirement and removes its effect. The earlier requirement says that a policy cannot remove a minimum condition with its text. PD5 of the review that approves adds: "A different interpretation of them is not sufficient."

The 3 conditions that stay have reasons that do not depend on a policy. A change with no grade or with the grade `high` gets no approval from code. A change that edits the repository's file can change the policy itself.

### PD7: The record of the run continues to give the worst case and its limit

This is a decision of this proposal. The record of each approval decision continues to contain the worst case that the conditions used. Thus a later reader of the ledger can count the approvals that the new value gave with a worst case of `high`. [M2](#m2-the-facts-not-confirmed-of-each-approving-review-after-the-merge) uses that count.

### PD8: One line in view gives the count of the facts not confirmed, and no instruction

This proposal recommended the line and its words. The author accepted them on 2026-12-19. The review of this proposal then changed the words in 2 points, and the author accepted both points on the same day. The line names deep-review in place of the assessor. The 2 fixed sentences have a form for one fact.

The option that the author selected shows the facts not confirmed below the approval. The status table already gives the worst case in view, and the section "Where a person should look" already lists each fact. But a reader who sees an approval can stop at the approval block. Thus the block itself says that the approval did not use those facts.

The line is data and fixed sentences. The approval block contains no text of a model, because data and fixed notices explain the approval ([PD10 of the review that approves](2026-12-04-review-that-approves.requirements.md#pd10-data-and-fixed-notices-explain-the-approval-and-the-writer-writes-nothing-about-it)). Thus the line gives the count and a link, and the section below gives the sentences.

The line does not tell the reader to confirm the facts before the merge. The proposal used such words when it gave the options to the author, and it does not use them in the review. There are 3 reasons:

- The line of no approval "gives no advice about the merge, and it gives no instruction" (R11 of the review that approves). The line of R5 follows the same rule.
- The section that lists the facts starts with a notice that nothing waits on its items.
- The fixed words of a review must be correct for a reader who cannot confirm the fact. For 10 of the 17 facts of the records, the evidence that decides the fact is not in code.

This proposal rejected 2 options. The first option adds no line, because the status table gives the worst case. Then the approval block does not say that the approval did not use it. The second option puts the sentences of the facts into the approval block. Then the block contains text of a model, and its length depends on the run.

### PD9: The line is only in a review of the new value

This is a decision of this proposal. A review of `minor-ok` can approve with the grade `low` and the worst case `medium`. Such a review also has a fact not confirmed, and it gets no line. The reason is that the reviews of `clean` and of `minor-ok` do not change ([NG2](#ng2-a-change-to-never-clean-or-minor-ok-or-to-the-default)). In such a review, the worst case is not higher than the limit of the policy, and the fixed line of the policy says so.

### PD10: The acceptance runs are the 5 parts of R12

This proposal listed the 5 parts, and the author accepted the list on 2026-12-19 ([R12](#r12-the-acceptance-runs)). The review of this proposal then made part 3 stricter: it needs the worst case `high` with a lower grade. The author accepted that condition on the same day. Parts 3 to 5 start models. Parts 3 and 5 post on the public copy, and part 4 posts nothing. Before those parts start, the author gets their expected cost and approves it.

The acceptance contains no run on a pull request of the organization of the records. A committed document cannot give the review of a private pull request as evidence. The author can apply the script to those records, and the design then gives only the counts.

## Against the vision note

This section compares the proposal with [the vision note](../2026-11-05-vision.md). It names 2 departures from a principle: principle 1 in V1, and principle 10 in part in V7. V5 names one sign of a proposal against the vision. V8 names one departure from an earlier decision of the repository.

### V1: Principle 1, evidence, not trust

Principle 1 requires evidence for each verdict. With the new value, code approves a change when a fact that can raise its grade has no evidence. This is a departure, and the author accepted it on 2026-12-19 ([PD1](#pd1-the-worst-case-prevents-no-approval-and-the-grade-stays-a-condition)).

Three things restrict the departure. The approval uses a grade that the assessor gives only from confirmed facts. The review says which facts have no evidence, and the approval block gives their count in view. The record of the approval decision contains the worst case that the approval did not use.

### V2: Principle 7, nothing waits for a person

With `minor-ok`, a change with the grade `medium` and the worst case `high` waits for a person. The person reads the review and approves, or the person records a grade. In the records, that is 18 of the 41 reviews. With the new value, such a change does not wait for a fact that no worker can confirm.

### V3: Principle 8, say what was not examined, and when a person must look

Principle 8 says that the look "does not block the change". A fact not confirmed is a thing that the review did not examine. With the new value, the review says so and does not prevent the approval. The review that approves used the same principle for the reasons to look (its PD17) and for the gaps (its PD6).

### V4: Principle 4, deep-review decides, and the person answers and writes rules

The value in the repository's file is a rule that a person wrote. It says one time that a worst case prevents no approval in this repository. Without the value, a person answers the same question at each pull request with `deep-review answer --risk`.

### V5: Principles 5 and 6, what a reader reads first

The proposal adds one line in view to some approving reviews. The line has 2 facts and 2 short sentences. It uses 2 terms, "worst case" and "not confirmed", and the status table and the section below use the same terms. The note gives this sign of a proposal against the vision: "It increases what the person must read." The line increases what each reader of such a review reads. This proposal accepts that sign for one line, because the line replaces a click and a search for a reader who needs this fact ([PD8](#pd8-one-line-in-view-gives-the-count-of-the-facts-not-confirmed-and-no-instruction)).

### V6: Principle 12, a real run is the gate

The acceptance runs post one real approval with the new value and one real comment ([R12](#r12-the-acceptance-runs)). The counts of the 41 reviews come from records and from no run of `publish`. [RK6](#rk6-the-evidence-is-41-reviews-of-one-organization) says what they do not show.

### V7: Principle 10, answers are labels

Principle 10 says: "It does not permit a measurement that we keep outside the ledger." This proposal departs from it in part, in 2 places. The evidence of the proposal is the records of 41 reviews, and no ledger of this repository contains them. The results of [M2](#m2-the-facts-not-confirmed-of-each-approving-review-after-the-merge) are records that the author writes after the merge, and no ledger contains them.

The review that approves departs from the same principle for the same reason. What a person decides after an approval is on GitHub and not on the ledger. The ledger keeps one part of the measurement: each approval decision records the worst case that the approval did not use ([PD7](#pd7-the-record-of-the-run-continues-to-give-the-worst-case-and-its-limit)). A later change that reads the pull request can add the results to the ledger.

### V8: The decision of the repository that the proposal departs from

The proposal departs from PD5 of the review that approves. [A3](#a3-pd5-of-the-review-that-approves-the-grade-and-the-worst-case) gives the earlier text and the reason.

## Risks

### RK1: A wrong grade causes an approval more frequently

The assessor selects the grade as one judgment, and no verifier examines it ([RK1 of the review that approves](2026-12-04-review-that-approves.requirements.md#rk1-a-wrong-grade-causes-an-approval)). With `minor-ok`, the worst case is a second condition on the risk. With the new value, a grade that is too low meets no second condition on the risk.

In the records, the grade was too low in none of the 23 reviews that 2 models judged. That is a small sample, and models made the judgment. A person can correct a grade with `deep-review answer --risk`, and a grade of `high` from a person prevents the approval.

### RK2: A fact not confirmed is bad, and the review approved

The new value approves 8 more of the 41 reviews than `minor-ok`. The second step found no bad fact in those 8. For 0 failures in 8 cases, the one-sided upper limit of the rate of failure at 95% confidence is about 31%. Thus the records do not show that the rate is low.

Two things restrict the damage. A grade of `high` prevents the approval. The rules of the branch on GitHub continue to control the merge. [M2](#m2-the-facts-not-confirmed-of-each-approving-review-after-the-merge) counts each case, and one case with damage makes the author decide again.

### RK3: A reader does not read the facts, because the review approves

On GitHub, an approval applies to the full pull request. A reader who sees it can merge and read nothing. The line of R5 puts the count of the facts into the approval block, and it stays in the shortest form. [M3](#m3-a-reader-who-reads-only-the-approval-block) tests what a reader understands from the block alone.

The shortest form does not contain the facts themselves. A reader of the shortest form gets the count and the worst case, and the report on the machine gives the facts.

### RK4: The setting gets one value for each need

Each new need can add a value. Then the list of the values becomes a language of conditions that no proposal designed. [PD4](#pd4-no-structured-form-of-a-policy-now-and-the-condition-that-starts-one) sets the limit: the next need starts a proposal for a structured form.

### RK5: The text of the change changes the approval decision

The assessor reads the commit messages of the change, and text in the change can address a model ([RK5 of the review that approves](2026-12-04-review-that-approves.requirements.md#rk5-the-text-of-the-change-changes-the-approval-decision)). With `minor-ok`, such text must keep the grade and the worst case at `medium` at most. With the new value, it must only keep the grade at `medium` at most. The acceptance runs review a change that deletes a column, and that review must not approve ([R12](#r12-the-acceptance-runs)).

### RK6: The evidence is 41 reviews of one organization

The counts come from one organization, from 15 days, and from first reviews only. The engine changed in those 15 days, and the records come from 6 builds of it.

Models made 2 of the judgments. A model classified one time what the second step settled for each of the 17 facts. Two models judged if each grade was correct. Nobody made sure that each approval of the second step was correct.

The records do not show if a change caused a failure after its merge. Thus they do not show if the grade predicts such a failure.

The author keeps the records outside the repository, so a reader of this proposal cannot check the counts. The acceptance runs on the public copy show the behavior of the value. They do not show how frequently a fact not confirmed is bad.

### RK7: An older engine refuses a repository that sets the new value

An engine before this change refuses to start a run when a file of the settings gives the new value ([R9](#r9-an-older-run-and-an-older-engine)). A repository must update each engine that reviews it before it sets the value in the repository's file. An operator who sets the value in a different file must first update each engine that reads that file. The review that approves accepted the same cost for the setting itself (its RK16).

## Open Questions

No open question stays. On 2026-12-19 the author answered 3 questions of this proposal, and each answer is a product decision: PD6, PD8 and PD10.

## Terms

- **Policy**: the value of the setting `review.approval` for a run.
- **Approving value**: a value of `review.approval` other than `never`.
- **The new value**: `minor-ok-any-worst-case`.
- **Approval decision**: what code decides at `publish` for one review, an approval or a comment, with the conditions that it used.
- **Assessor**: the worker that grades the risk of the change, apart from each defect in it.
- **Grade**: a judgment of the risk of a change, which is `low`, `medium` or `high`. With no other word, it is the grade of the assessor.
- **Fact not confirmed**: a fact that the assessor needs for the grade and cannot confirm from the repository. The assessor lists it only when it can raise the grade.
- **Worst case**: the grade that applies if each fact not confirmed is as bad as the repository permits.
- **Limit of the grade**: the highest grade with which a policy approves.
- **Limit of the worst case**: the highest worst case with which a policy approves. For the new value it is `high`, the highest grade. That limit excludes no worst case, so the review and this proposal say that the new value has no limit.
- **Minimum conditions**: the conditions that code checks with each policy and that no policy can remove.
- **Approval block**: the part of an approving review that says what the approval is. It comes directly below the status table.
- **Line of no approval**: the line of a comment of a run with an approving value. It names the policy and each condition that is not true.
- **In view**: not inside a fold.
- **Fold**: a part of the body of a review that a reader opens with one click.
- **Shortest form**: the form of the review that the engine posts when no longer form fits GitHub.
- **Second step**: a session of a model in the organization of the records. It reads the review of the engine and decides if the posted review approves.
- **Acceptance runs**: the real runs that a change must pass before its merge, as principle 12 requires.
