# Product Requirements: The minor findings in the posted review

[Technical design](2026-12-20-minor-findings-in-the-posted-review.design.md)

## Summary

deep-review reviews one change to a repository. The command `deep-review publish` posts the result on the pull request as one review. The review has a body and line comments. A line comment is a comment on one line of the diff, and GitHub shows it as a thread.

Before this change, each finding that deep-review decided to fix or to ask about gets a line comment when its line is on the diff. The severity of the finding has no effect on its place. Most of these line comments are for minor findings that deep-review decided to fix. Such a finding needs no answer and no decision from a person.

This proposal adds 2 settings. `publish.minor.fix` says how the posted review gives a minor finding that deep-review decided to fix. `publish.minor.ask` says how the posted review gives a minor finding that deep-review asks about. A value names what the review gives, and not a form of GitHub.

- With `individual`, which is the default of each setting, the review gives each finding a place of its own. Each review is as before this change.
- With `listed`, such a finding has no place of its own in the review. The list of the minor findings holds it, and its full text is one step away. On a pull request, it gets no line comment, and its text is in a folded list of the body.
- With `counted`, the review gives no text of the finding, and one line below the status table gives the count. For a fix, the value applies only to a fix with the verdict `CONFIRMED`. That fix also departs from no written rule and needs nothing from a person. For a question, the value is an experiment.

A third setting, `publish.minor.all`, is the general setting. It gives one value to each of the 2 settings. Thus one line of a file of settings applies to the minor fixes and to the minor questions. A person sets one of the 2 settings only when its value must be different.

The settings change what one surface shows, the posted review. They do not change what the review asks of the change. The record keeps each finding. The fix pass fixes each of them as before this change, and the conditions of an approval read them as before this change. The report on the machine of the operator shows each finding as before this change.

Each critical or major finding keeps its place. A minor fix that waits for a person is in the review with each value. A minor question is in the review with each value other than `counted`.

On 2026-12-20 the author decided the direction of this proposal. The author said that a finding that the posted review leaves out is not a finding that gets no response. The posted review says what deep-review asks of a person, and a person decides that with a setting.

On the same day, the author answered the open questions of 2 earlier forms of this proposal. The author also asked for the general setting. The author then accepted the 3 recommendations that were open. They are the names of the values, the default of each setting and the name of the general setting. The section "Product Decisions" records each answer, and no decision waits for the author.

A design review of this proposal followed on 2026-12-20. On the same day, the author approved the reviewed requirements and design, with the Korean texts of R4 to R8.

deep-review then reviewed the pull request of this proposal on 2026-12-20. After that review, the author removed the fixed words of R7. [PD17](#pd17-a-name-of-a-finding-that-the-review-does-not-show-gets-no-fixed-words) records that decision.

The proposal amends items of 4 earlier proposals, and the section "The earlier items that this proposal amends" gives each amendment.

With `counted`, the proposal departs from one sentence of principle 5 and from one sentence of principle 13 of [the vision note](../2026-12-20-vision.md). With each value, it departs from a second sentence of principle 13 and from the item of the list "How to use this document" that says the same. The reason is that a layer other than the repository's file can set the 3 settings. With `counted` for the questions, it departs from a second sentence of principle 5 and from one sentence of principle 7. It also departs from 2 other items of that list. The section "Against the vision note" gives each departure and its reason.

## Problem

### Most line comments are for minor fixes that need nothing from a person

The proposal of the line comments measured the 6 reviews that deep-review posted on pull requests of its own repository. They contain 111 line comments. Of these, 101 are for minor findings, and 107 are for fixes ([its section on the problem](2026-12-15-review-line-comments-need-first.requirements.md)). Only 4 are for questions, and only 2 of the fixes are fixes against a written rule.

After that proposal, the second line of each comment says what the finding needs from a person ([its R2](2026-12-15-review-line-comments-need-first.requirements.md#r2-the-second-line-says-what-the-finding-needs-from-a-person)). For a fix with no open point, the line gives "Needs from a person: nothing". Thus the review says that a person has nothing to answer, and it puts the finding in the place where a person answers.

### A thread costs each reader more than a line of a list, and deep-review does not close it

GitHub shows each line comment as a thread, in the conversation of the pull request and in the diff. A thread stays open until a person resolves it. A repository can require that each thread is resolved before a merge.

deep-review opens the threads, and it resolves none of them. The readability report counted 102 threads of 5 posted reviews. None was resolved, none had a reply, and 75 were outdated after the fixes ([the report](../reports/2026-12-14-publish-review-readability.md)). In those 5 reviews, 92 of the 102 threads are for minor findings.

### An approving review opens threads that can prevent the merge

The approving policies `minor-ok` and `minor-ok-any-worst-case` approve a change that has minor findings to fix or to ask about ([the review that approves](2026-12-04-review-that-approves.requirements.md)). The place of a finding does not use the approval decision. Thus an approving review opens a thread for each minor finding on the diff. In a repository that requires resolved threads, a person must then resolve each thread before the merge. The readability report names this conflict (its item D3).

### In the records of one organization, two thirds of the line comments are for minor findings

The records are of one organization that uses deep-review on its pull requests. They contain the first review of each of 41 pull requests, from 2026-12-04 to 2026-12-18. The author keeps the records outside the repository, because they name private repositories. This proposal gives only their counts. The proposal of [a policy that approves with any worst case](2026-12-19-approval-with-any-worst-case.requirements.md) uses the same records.

In that organization, a second step reads each review of the engine before the post. The second step is a session of a model with its own instructions, and it posts the review. No run of `publish` posted these reviews. The author applied the rule of the place to the record of each review.

With that rule, the 41 reviews get 125 line comments. Of these, 9 are for critical findings, 33 are for major findings, and 83 are for minor findings. Table 1 gives the reviews by their line comments.

| Reviews | Count |
|---|---:|
| All reviews | 41 |
| With one or more line comments for a minor finding | 30 |
| With line comments for minor findings only | 11 |
| With no line comment, as before this change | 9 |
| With no line comment for a critical or major finding | 20 |

Table 1. The 41 reviews of the records by their line comments.

One review gets 10 line comments for minor findings, and the median of the 41 reviews is 1. The policy `minor-ok` approves 9 of the 41 reviews. Five of those 9 get line comments for minor findings, 16 in total, and one of them gets 10.

The stored reports of the last week of the records give the decision of each finding. That week has 23 reviews and 69 line comments. Table 2 gives the minor findings that the engine decided to fix or to ask about in that week.

| Minor finding | On a line of the diff | No line on the diff |
|---|---:|---:|
| To fix, with the verdict `CONFIRMED` | 20 | 6 |
| To fix, with the verdict `PLAUSIBLE` | 18 | 2 |
| To ask about | 9 | 7 |

Table 2. The 62 minor findings to fix or to ask about in the 23 reviews of the last week.

Thus 38 of the 69 line comments are for minor fixes, and 9 are for minor questions. With `publish.minor.fix = "listed"`, the week has 31 line comments. With `listed` for each of the 2 settings, it has 22, and each of them is for a critical or major finding.

### A list is sufficient for the author of a change to fix a minor finding

The second step of that organization posts no line comment for a minor finding, a question also. It lists the minor findings in a table of its review. In the last week of the records, the authors of 5 pull requests fixed minor findings that were only in that table. Examples are a comment, a log line and a document.

The records give no comparison. The second step never posted a line comment for a minor finding. Thus the records do not show if authors fix fewer minor findings from a list than from line comments.

### No setting changes the place of a finding

The settings `findings.existing` change what a review asks ([what a review asks](2026-12-06-what-a-review-asks.requirements.md)). With `findings.existing.minor = "leave"`, the review asks nothing for a minor finding whose defect is older than the change. Such a finding gets no line comment, but the fix pass also does not fix it. The setting has no effect on a minor finding whose defect the change made.

Two earlier proposals left the place of a minor finding to a later change. The proposal of the line comments says: "A setting that posts no line comment for a minor finding is a policy of threads" ([its NG2](2026-12-15-review-line-comments-need-first.requirements.md#ng2-a-setting-that-posts-no-comment-for-a-minor-finding)). The proposal of the status table has the same non-goal ([its NG3](2026-12-15-review-body-status-first.requirements.md#ng3-the-length-guides-the-policy-of-threads-the-links-to-threads-and-the-replies)). The readability report proposes such a setting as its item 11.

## Goals

With 2 settings, a person can decide that the posted review gives a minor finding no place of its own. On a pull request, the review then opens no thread for it. The person can also decide that the review gives no text of such a finding. With each value, the record keeps the finding, the fix pass does the same work, and the first part of the review gives its count.

One general setting gives one value to each of the 2 settings. Thus the frequent case is one line of a file of settings.

With the default values, each review is the same as before this change.

## Non-Goals

### NG1: No change to what a review asks

The settings do not change the demand of a finding. The demand is what the review asks of the change for one finding ([R1 of what a review asks](2026-12-06-what-a-review-asks.requirements.md#r1-each-finding-has-one-demand)). The fix pass, the status table, the approval decision and the report read the demand as before this change. A repository that wants no fix of a minor finding uses a setting of what a review asks, and this proposal adds none.

### NG2: No setting for a critical or major finding

The settings have no effect on a critical or major finding. No record shows a need to move such a finding, and the configuration builds only a setting with a shown need ([its PD2](2026-10-16-configuration.requirements.md#pd2-the-twelve-shown-needs-and-no-more)).

### NG3: No value that leaves a fix that waits for a person out of the review

A fix against a written rule and a fix with a choice to settle are in the review with each value. "What needs a person" lists each of them in view. For the fixes, the value `counted` leaves out only a fix that needs nothing from a person (R2). The author opened that value for the minor questions, as an experiment ([PD14](#pd14-the-value-counted-is-open-for-the-minor-questions-as-an-experiment)).

### NG4: No change to how the report and the brief show a finding

The report on the machine of the operator, `status` and the brief show each finding as before this change. The settings apply to one surface, the posted review. The report and `status` list each value of the repository's file that the run does not follow, as for each repository-first setting. Thus they can list one of the 2 settings (R16, RK13).

### NG5: No change to the task of the writer or to a prompt

The writer explains each finding that deep-review decided to fix or to ask about, as before this change. With `counted`, the review does not show some of these explanations ([PD9](#pd9-the-task-of-the-writer-does-not-change)). The length of the text of a minor finding is also not a subject of this proposal. The readability report proposes shorter length guides as its item 10.

### NG6: No resolved threads, no links to threads and no replies

deep-review does not resolve a thread after a fix, and a line of the body does not link to a thread. Issue #103 says that the author of a pull request cannot answer a question in its thread. Each of these is a different change.

### NG7: No change of the default

The default of each setting is `individual`, which gives the review of before this change ([PD15](#pd15-the-default-of-each-setting-is-individual)). A later proposal can change a default when [M2](#m2-what-a-person-does-with-a-minor-finding-by-its-place) gives a comparison.

### NG8: No second place where a reader of the pull request reads what `counted` leaves out

With `counted`, the text of a finding that the review leaves out is only in the record of the run. This proposal adds no second comment, no file and no link for it ([RK1](#rk1-with-counted-and-no-fix-pass-no-reader-of-the-pull-request-can-fix-the-finding)).

### NG9: No rule that uses the approval decision

The place of a finding does not use the approval decision. An approving review and a comment put a finding in the same place ([PD11](#pd11-the-settings-do-not-use-the-approval-decision)).

### NG10: No new name for `review.language` and `review.approval`

These 2 settings are also settings of the posted review. A new name for them changes each file of settings that uses them. Thus it is a different change ([RK9](#rk9-the-settings-of-the-posted-review-are-in-2-groups)).

### NG11: No second surface

This proposal adds no surface. R1 defines each value for each posted review. R4 and R5 give the form of a value only for the review on a pull request.

## Requirements

### R1: The 2 settings and their values

Each of the 2 settings accepts 3 values: `individual`, `listed` and `counted`. The default of `publish.minor.fix` is `individual`. The default of `publish.minor.ask` is `individual`. Each setting is repository-first, as `review.approval` is. Each layer that can set `review.approval` can set them: the operator's file, the repository's file, the clone's file, the invocation file and the flag `--set`.

A value says what the posted review gives for a finding. It does not name a form of one medium.

With `individual`, the finding has a place of its own in the review. A person reads it there and answers it there.

With `listed`, the finding has no place of its own. The review lists it with the other minor findings, and its full text is one step away.

With `counted`, the review gives no text of the finding. The first part of the review gives the count of such findings.

R4 and R5 give the form of each value in the review on a pull request. A later surface gives its own form to the same values. The value `counted` of `publish.minor.ask` is an experiment ([PD14](#pd14-the-value-counted-is-open-for-the-minor-questions-as-an-experiment)).

The general setting `publish.minor.all` gives one value to each of the 2 settings ([R16](#r16-the-general-setting-gives-one-value-to-each-of-the-2-settings)). The default of a setting applies when no layer sets the setting and no layer sets the general setting.

A run of a pull request records the 2 values and their layers before its first worker ([R6 of the configuration](2026-10-16-configuration.requirements.md#r6-recorded-before-the-first-worker)). `publish` reads the values only from that record. Thus a file that a person edits after the start of the run has no effect on the review of that run. A run with no pull request does not record the settings, because it has no posted review.

### R2: The findings of each setting

`publish.minor.fix` applies to each minor fix. A minor fix is a minor finding that deep-review decided to fix, and the review asks for that fix. A finding that a setting leaves, and a finding that the fix of a different finding removes, are not minor fixes.

`publish.minor.ask` applies to each minor question. A minor question is a minor finding that deep-review asks about. It stays a minor question after a person answered it.

The settings have no effect on each other finding. A critical or major finding keeps its place. A finding that deep-review left as is stays in its fold.

With `counted`, the review leaves out a minor fix only when 3 things are true when `publish` makes the review. Its verdict is `CONFIRMED`, the fix does not depart from a written rule, and it needs nothing from a person.

The third condition is the value "nothing" of the second line of a comment ([R17 of the status first](2026-12-15-review-body-status-first.requirements.md#r17-one-helper-says-what-a-finding-needs-from-a-person)). For a fix with no departure, this means that no choice of a verifier waits for a person. An origin of a person never contradicts a decided fix. A contradiction applies only to a finding that the decider left ([R20 of what a review asks](2026-12-06-what-a-review-asks.requirements.md#r20-an-origin-of-a-person-can-contradict-the-reason-of-a-decision)).

With `counted`, each other minor fix has the form of `listed`. Examples are a fix on a `PLAUSIBLE` verdict, a fix that no verifier examined, and a fix against a written rule.

With `counted` for the questions, the review leaves out each minor question, with an answer or with none. The value has no condition on the verdict, because a question is frequently on a `PLAUSIBLE` verdict. In the last week of the records, 15 of the 16 minor questions are.

Table 3 gives the place of each finding in the review on a pull request. In the table, "as before" is the place of before this change. That place is a line comment when the line is on the diff, and "Findings outside the diff" in each other case.

| The finding | `individual` | `listed` | `counted` |
|---|---|---|---|
| A minor fix with the 3 conditions of `counted` | As before | The list of the minor findings, in full | Not in the review, and counted |
| Each other minor fix | As before | The list of the minor findings, in full | The list of the minor findings, in full |
| A minor question | As before | The list of the minor findings, in full | Not in the review, and counted |

Table 3. The place of a minor finding in the review on a pull request, for each value of its setting.

### R3: With `individual`, each review is as before this change

This requirement applies to a run in which each of the 2 settings is `individual`. It also applies to a run whose record has no value of the settings. The body, the line comments, the calls to GitHub and the output of `publish` are as before this change. A test compares the bytes of the body and of each comment with those of before this change.

When only one setting is `individual`, each finding of that setting has the place of before this change.

### R4: With `listed`, the list of the minor findings holds the finding in full

With `listed`, a finding of the setting gets no line comment. The body gives it in the list of the minor findings. That list is a fold at the end of "Summary and findings" ([R7 of the status first](2026-12-15-review-body-status-first.requirements.md#r7-the-minor-findings-are-a-folded-list-of-one-line-each)). The title of the fold and its groups do not change.

In the list, such a finding is in full. It has the form of a finding that the body prints in full ([R12 of the line comments](2026-12-15-review-line-comments-need-first.requirements.md#r12-a-finding-that-the-body-prints-in-full-has-the-same-form-under-a-heading)). That form has the same first 2 lines as a line comment, the place of the finding, and the same parts. Each other minor finding of the list keeps its one line, as before this change.

In each group of the list, the blocks of the findings that wait for a person come first. The other blocks follow, and then the findings of one line. Each of these 3 parts is in the order of rank. The reason is that principle 5 puts a finding that waits for an answer before a finding that asks nothing.

A minor finding that waits for a person stays in "What needs a person", as before this change. Its item there is in view, and the name of the finding in the item links its text in the list. The item gives the place of the text with fixed words: "text in the list of the minor findings". The Korean words are "minor 지적 사항 목록에 있음".

The list starts with fixed notices when it holds a finding in full. It has one sentence for each setting that put a finding in the list, with the setting and its layer:

> This review puts no line comment on a minor finding to fix. Setting: `publish.minor.fix` = `listed`, set by the repository's file.

> This review puts no line comment on a minor finding to ask about. Setting: `publish.minor.ask` = `listed`, set by the repository's file.

One more fixed sentence follows: "This list holds the text of each such finding that is in this review." The words for the layer are the words that the approval block uses. When the general setting gave the value, these words name it (R16).

The Korean notice of the fixes is "이 리뷰는 수정이 필요한 minor 지적 사항에 줄 댓글을 달지 않습니다. 설정: `publish.minor.fix` = `listed`, 정한 곳: 저장소 설정 파일." The Korean notice of the questions is "이 리뷰는 질문이 있는 minor 지적 사항에 줄 댓글을 달지 않습니다. 설정: `publish.minor.ask` = `listed`, 정한 곳: 저장소 설정 파일." The Korean sentence that follows them is "이 리뷰에 있는 그런 지적 사항의 본문은 이 목록에 있습니다."

A finding of the setting with no line on the diff is also in the list, and not under "Findings outside the diff". Thus `listed` puts no text of a finding in view that `individual` does not put in view. But 2 texts in view can be longer with `listed`. In "What needs a person", the words that place a minor finding that waits for a person are "text in the list of the minor findings", and not "comment on that line". The name of such a finding there is also a link. A body that `listed` makes too long also gets the notice at its top that names the pieces that left (R8).

### R5: With `counted`, the finding is not in the review, and one line gives the count

With `counted`, the review leaves out each minor fix with the 3 conditions of R2. The review then gives no line comment and no text for the fix, and the body does not list it.

One fixed line below the status table gives the count of these fixes, the setting and its layer. The line is in view. An example is:

> Minor fixes not in this review: 5. Each one has the verdict `CONFIRMED` and needs nothing from a person. Setting: `publish.minor.fix` = `counted`, set by the repository's file. The report of the run holds each one, and that report is only on the machine that ran the review.

The Korean line is: "이 리뷰에 없는 minor 수정 필요 지적 사항: 5건. 각각 판정이 `CONFIRMED`이고 엔지니어가 할 일이 없습니다. 설정: `publish.minor.fix` = `counted`, 정한 곳: 저장소 설정 파일. 실행 보고서에 모두 있으며, 그 보고서는 리뷰를 실행한 컴퓨터에만 있습니다."

The line is absent when the count is 0. The shortest form of the review also gives the line ([R16 of the status first](2026-12-15-review-body-status-first.requirements.md#r16-the-shortest-form-has-the-same-shape)).

Each other minor fix is in the list of the minor findings, in full, as with `listed`. The list then starts with the notices of R4, and the first notice gives the value `counted`. The reason is that a person must be able to look at a fix whose verdict is only `PLAUSIBLE` ([PD4](#pd4-counted-leaves-out-only-a-confirmed-fix-that-needs-nothing)).

With `counted` for the questions, the review gives no line comment and no text for a minor question, and "What needs a person" has no item for it. A second fixed line below the status table gives the count of these questions:

> Minor questions not in this review: 2. Setting: `publish.minor.ask` = `counted`, set by the repository's file. The report of the run holds each one, and that report is only on the machine that ran the review. The operator answers with `deep-review answer`.

The Korean line is: "이 리뷰에 없는 minor 질문: 2건. 설정: `publish.minor.ask` = `counted`, 정한 곳: 저장소 설정 파일. 실행 보고서에 모두 있으며, 그 보고서는 리뷰를 실행한 컴퓨터에만 있습니다. 운영자가 `deep-review answer`로 답변합니다."

This line is also absent when its count is 0, and the shortest form also gives it.

The lines below the status table have this order. The first line is the line of the counts of the demand as it stands. A review has that line when an answer or an origin of a person changed a demand. The line of the fixes and the line of the questions follow it. The notice of a run that continued into its fix pass stays the last line, as before this change.

### R6: The status table and the other parts of the body give the same counts

The status table counts each finding from the record, as before this change ([R2 of the status first](2026-12-15-review-body-status-first.requirements.md#r2-the-status-table-says-what-the-review-asks)). Its cell "To fix" counts each minor fix, also one that the review does not show. The counts of "About this review" do the same.

The title of the list of the minor findings counts the findings that the list holds. With `counted`, it does not count a fix that the review does not show. Thus the number of the title and the number of the line of R5 give together the minor findings to fix or to ask about. When the list holds no finding, the list is absent.

"Where a person should look" lists the same findings as before this change. It names each fix on a `PLAUSIBLE` verdict. With each value, the review shows such a fix, because `counted` leaves none out.

"What needs a person" has no item for a question that the review does not show. The section gives the count of such questions from the record, with one new fact: "Questions not in this review: 2". The Korean fact is "이 리뷰에 없는 질문: 2". When the section has no item, this fact replaces the fact "Questions: none" of its line of facts. When the section has items, a line of facts after the items gives the fact. The shortest form gives the fact below the heading of the section.

The fact is absent when its count is 0. The first cell of the status table counts each finding that waits for a person, also such a question.

### R7: A name of a finding that the review does not show has no link

With `counted`, a text of the review can name a finding that the review does not show. Examples are the summary of the writer, and the block of a finding that a fix of such a finding removes. Such a name has no link, because the review has no text of the finding. No fixed words follow the name, in English and in Korean ([PD17](#pd17-a-name-of-a-finding-that-the-review-does-not-show-gets-no-fixed-words)).

### R8: A review that is too long loses the texts of the list before the list

When the body is over the limit, the form removes pieces in the order of Table 2 of the status first ([its R15](2026-12-15-review-body-status-first.requirements.md#r15-a-body-that-is-too-long-loses-its-pieces-in-a-new-order)). This proposal changes the seventh step of that order, and only for a review whose list holds a finding in full.

The seventh step first removes the text of each finding that the list holds in full, the last-ranked first. The one line of the finding stays in the list, with the command that prints the finding. If the body is still too long, the step then removes the list. Its counts and a notice stay in its place. The steps before and after the seventh do not change.

The step skips each finding that rows 3, 5, 8 and 9 of that order skip. Such a finding has an open question, an open fix against a written rule, or a choice that no one settled. Its text stays in the list until the list leaves. Then its block stays in a fold of its own below the counts of the list, until the shortest form.

Before this change, the text of such a finding outside the diff also stays until the shortest form. The text of such a finding on the diff is in its line comment, which has a limit of its own. The shortest form keeps that comment. With `listed`, that text counts against the one limit of the body ([RK16](#rk16-with-listed-a-long-list-of-minor-findings-that-wait-for-a-person-gives-the-shortest-form)).

The fold that holds these blocks after the list leaves has the title "The minor findings that need a person". The Korean title is "엔지니어가 할 일이 있는 minor 지적 사항". The item of such a finding in "What needs a person" links its block in that fold. The item gives the place of the text with the fixed words "text in the fold of the minor findings that need a person". The Korean words are "엔지니어가 할 일이 있는 minor 지적 사항 목록에 있음".

The notice of before this change says that the list is left out. When such blocks stay, a different notice replaces it:

> To fit the length that GitHub takes, the list of the minor findings is left out. Only the minor findings that need a person stay, in the fold below. The report of the run holds them all.

The Korean notice is: "GitHub가 받는 길이에 맞추느라 minor 지적 사항 목록은 뺐습니다. 엔지니어가 할 일이 있는 minor 지적 사항만 아래 목록에 남겼습니다. 실행 보고서에 모두 있습니다."

When no such block stays, the notice of before this change stays.

Step 3 treats a finding that the list holds in full as a finding that the body prints in full. Thus its recorded decision leaves in that step.

When the step removed one or more texts and the list stays, the notices of R4 must stay true. A fixed sentence then replaces the last sentence of the notices: "To fit the length that GitHub takes, this list does not hold the text of 3 of these findings. The line of each one gives the command that prints it." The Korean sentence is: "GitHub가 받는 길이에 맞추느라 이 목록에는 그런 지적 사항 3건의 본문이 없습니다. 각 지적 사항의 줄에 본문을 출력하는 명령이 있습니다."

### R9: The approval decision does not change

The conditions of each approving policy read the findings of the record, as before this change. A minor fix or a minor question prevents an approval with `clean`, and it prevents none with `minor-ok` or `minor-ok-any-worst-case`. The values of the 2 settings have no effect on that. The approval block gives the same counts with each value. Its lines are also the same.

### R10: The record gives the place of each finding and its reason before the post

`publish` records the place of each finding before it posts the review ([R13 of the review on the pull request](2026-11-01-review-on-the-pull-request.requirements.md#r13-the-record-comes-before-the-post-and-a-stop-is-settled-by-its-marker)). After this change, the record has 2 more places: "in the list of the minor findings" and "not in the review". Only the settings give these 2 places. For such a finding, the record also keeps what the diff says of its line, as it does for each other finding. Thus a reader of the record can compute the place of the finding with each value of the settings.

The ledger refuses a record of the places that the recorded values do not permit. When a setting is `individual`, no finding of that setting has one of the 2 new places. When a setting is `listed`, no finding of that setting has the place "not in the review".

The ledger also refuses one of the 2 new places for a finding that is not minor. It refuses the place "not in the review" for a fix that departs from a written rule, and for a fix whose verdict is not `CONFIRMED`.

### R11: The dry run, the log and the commands of the settings give the settings

`publish --dry-run` prints where each finding goes and why ([R14 of the review on the pull request](2026-11-01-review-on-the-pull-request.requirements.md#r14-a-dry-run)). For a finding that a setting moved, it prints one of 4 lines after the number of the finding.

For a minor fix in the list, the line is "in the list of the minor findings, because publish.minor.fix is listed (the repository's file)". For a minor question in the list, it is "in the list of the minor findings, because publish.minor.ask is listed (the repository's file)". For a minor fix that is not in the review, it is "not in the review, because publish.minor.fix is counted (the repository's file)". For a minor question that is not in the review, it is "not in the review, because publish.minor.ask is counted (the repository's file)".

A fix that `counted` keeps in the list gets the first line, with the value `counted`. A line names the setting of the finding, also when the general setting gave the value. The words in parentheses then name the general setting, such as "(set by publish.minor.all in the repository's file)" (R16). The log of `publish` gives the count of the findings with each of the 2 places. The line that `publish` prints before the URL gives the number of comments, as before this change.

`config show` and `config validate` accept the 2 settings and the general setting. `config explain` and `config init` print the description of each one. The description of `publish.minor.fix` is: "How the review that deep-review publish posts gives a minor finding that deep-review decided to fix. individual gives it a place of its own: on a pull request, a comment on its line when the line is on the diff. listed gives it no place of its own: on a pull request, no comment on its line, and its text in a folded list of the body. counted gives no text of such a finding when its verdict is CONFIRMED, it needs nothing from a person and its fix departs from no written rule, and one line of the review gives the count; each other such finding is as with listed. With each value, the record keeps the finding, the fix pass fixes it, and the conditions of an approval read it. publish.minor.all gives one value to this setting and to publish.minor.ask."

The description of `publish.minor.ask` is: "How the review that deep-review publish posts gives a minor finding that deep-review asks about. individual gives it a place of its own: on a pull request, a comment on its line when the line is on the diff. listed gives it no place of its own: on a pull request, no comment on its line, and its text in a folded list of the body. counted is an experiment: the review gives no text of such a finding, one line of the review gives the count, and only the report of the run shows the question. With each value, the record keeps the finding. publish.minor.all gives one value to this setting and to publish.minor.fix."

The description of `publish.minor.all` is: "One value for publish.minor.fix and for publish.minor.ask. A layer that sets it gives that value to each of the 2 settings that the same layer does not set. A higher layer can give one of the 2 settings a different value. counted also leaves each minor question out of the review, which is an experiment. No layer has to set it, and it has no default."

`status`, the report and the brief show each finding as before this change ([NG4](#ng4-no-change-to-how-the-report-and-the-brief-show-a-finding)). The report and `status` can list one of the 2 settings among the values that the run does not follow (R16).

### R12: An older run and an older engine

A run that an engine before this change configured has no value of the settings on its record. The engine of this change resumes and posts such a run with the rule of before this change, which is the rule of `individual`. A resume of such a run with `--set publish.minor.fix`, `--set publish.minor.ask` or `--set publish.minor.all` ignores the flag with no line. The resume compares only the settings that the run recorded. This is intended, because the record decides the review of a run.

An engine before this change does not know the settings. It refuses to start a run when the repository's file at the base, the invocation file, or a flag `--set` gives one of them. It ignores them in the operator's file and in the clone's file, with a line on stderr ([R5 of the configuration](2026-10-16-configuration.requirements.md#r5-a-file-that-the-engine-cannot-read-refuses-the-run)). The engine of this change configures a run of a pull request with a new version of an event. An engine before this change does not know that version, and it skips such a run.

### R13: A script applies values of the settings to a recorded run

A script of the repository applies a value of each setting to the record of a run that `publish` posted. It prints the place of each finding with those values. It also prints 3 counts: the line comments, the findings in the list in full, and the findings not in the review. It reads a copy of the ledger. It starts no model, and it posts nothing. The design gives its name and its options.

The script uses the recorded places of the posted review. Thus it does not read GitHub, and it works for a pull request that is closed.

### R14: The README and the skills

The README says that the 2 settings exist, what each value does, and that each default is `individual`. It says that `publish.minor.all` gives one value to each of the 2 settings, with the rule of the layers and Table 4, and that `publish.minor.all` with `counted` also leaves each minor question out of the review. It says which findings each setting applies to, with Table 3, and that the settings do not change what the fix pass fixes or when a review approves.

The README says that `counted` is for an operator who runs the fix pass, and that with `counted` and no fix pass, no reader of the pull request can read the text of such a fix. It says that with `listed` for the questions, a minor question has no thread, and the operator answers it with `deep-review answer`. It says that `counted` for the questions is an experiment, and that only the operator then reads a minor question.

The README says that a repository does not let a workflow on `pull_request` take its command line from the change when the change must not set these settings. It says that in a workflow whose checkpoint goes away with the job, no person can read or answer a minor finding that `counted` leaves out. It also says that an engine before this change refuses a repository's file that gives one of the settings.

The table of the settings in the README gets a row for each of the 2 settings and a row for the general setting. The skills are the texts that tell Claude Code and Codex how to run deep-review. They do not describe the place of a finding, so the skills do not change.

### R15: The acceptance runs

The acceptance runs are real runs, as principle 12 requires. No acceptance run that starts a model starts before the author approves the cost. The design records each run, each post and each observation in its Verification section.

The acceptance has 5 parts.

Part 1 runs the checks of the repository. They include a test of each cell of Table 3 and a test of R3 on the bytes. They also include a test of the rule of the ledger of R10 and a test of each row of Table 4.

Part 2 applies the script of R13 to each recorded run of the earlier acceptance runs that `publish` posted. It uses 3 pairs of values: `listed` for the fixes only, `listed` for each setting, and `counted` for each setting. This part starts no model. It gives [M1](#m1-the-line-comments-for-each-pair-of-values-on-recorded-runs).

Part 3 reviews a pull request of the public copy `deep-review/linkding` with `--set publish.minor.all=listed`, which gives `listed` to each of the 2 settings. It runs `publish --dry-run`, then posts the review. The review must have no line comment for a minor finding. Its list must hold each minor fix and each minor question in full, below the notices of R4. The item of a minor question in "What needs a person" must link it. A second `publish` must post nothing.

Part 4 reviews the same pull request with `--set publish.minor.fix=counted`, `--set publish.minor.ask=counted` and `--set review.language=ko`. It runs `publish --dry-run`, reads the Korean words of R4 and R5 and the names of R7, then posts the review. The 2 lines of R5 must give the counts of the fixes and of the questions that the review leaves out. A fix on a `PLAUSIBLE` verdict must be in the list. The review must give no text of a minor question.

Part 5 continues the run of part 4 into its fix pass with `--fix`. The fix pass must fix each minor fix that the review does not show and that the demand still asks. `deep-review commit` makes one commit for each revision of the fix pass. A revision names one finding or more ([R6 and R17 of the fix pass](2026-10-01-fix-pass.requirements.md)). Each such fix must be in one of these commits. Part 5 also records what the fix pass does with each minor question that the review does not show ([M6](#m6-what-happens-to-a-minor-question-that-the-review-does-not-show)).

Parts 3 and 4 need a change with 2 or more minor fixes and one minor question. One or more of the fixes must be on the diff. Part 4 also needs one minor fix with the 3 conditions of `counted`, and one minor fix on a `PLAUSIBLE` verdict. If a run does not give such findings, record the run and use a different pull request of the copy.

After part 4, give the body of the review to a new session of a model ([M4](#m4-a-reader-who-reads-only-the-first-part-of-a-review-with-counted)).

### R16: The general setting gives one value to each of the 2 settings

`publish.minor.all` is the general setting. It accepts the 3 values of R1. It is repository-first, and each layer that can set the 2 settings can set it. It has no default. When no layer sets it, it has no value and no effect.

For each of the 2 settings, the engine reads the layers from the highest to the lowest. The first layer that sets the setting or the general setting gives the value. When one layer sets both, the setting gives the value. When no layer sets one of them, the default of the setting applies.

The rule gives 2 results. First, one file can hold the general setting and, for a different value, one of the 2 settings. Second, the general setting of a higher layer replaces the value that a lower layer gives one of the 2 settings.

The layers of a repository-first setting have this order: the operator's file, the repository's file, the clone's file, the invocation file and the flag `--set`. Each layer is higher than the layers before it. Table 4 gives 6 examples. In the table, `all`, `fix` and `ask` are the keys of the table `[publish.minor]` of a file of settings.

| What the layers set | `publish.minor.fix` | `publish.minor.ask` |
|---|---|---|
| The repository's file: `all = "listed"` | `listed`, from the repository's file | `listed`, from the repository's file |
| The repository's file: `all = "listed"` and `ask = "individual"` | `listed`, from the repository's file | `individual`, from the repository's file |
| The repository's file: `all = "listed"`. A flag: `--set publish.minor.ask=individual` | `listed`, from the repository's file | `individual`, from the flag |
| The operator's file: `ask = "individual"`. The repository's file: `all = "listed"` | `listed`, from the repository's file | `listed`, from the repository's file |
| The repository's file: `ask = "individual"`. The invocation file: `all = "counted"` | `counted`, from the invocation file | `counted`, from the invocation file |
| The repository's file: `fix = "listed"` | `listed`, from the repository's file | `individual`, the default |

Table 4. The value of each of the 2 settings, and the layer that gives it, for 6 examples.

The general setting gives each of its values to each of the 2 settings, with no exception. Thus `counted` in the general setting also leaves each minor question out of the review. That is the experiment of [PD14](#pd14-the-value-counted-is-open-for-the-minor-questions-as-an-experiment). A person who wants `counted` only for the fixes sets `publish.minor.fix`.

A run of a pull request records the value of the general setting and its layer, with the 2 values of R1 and their layers. The layer of a value is the layer that gave it, also when that layer set the general setting. The ledger reads only the 2 values, and `publish` reads the general setting only to name it. Thus the general setting changes no rule of R2 to R10.

The general setting can give the value of one of the 2 settings. Then `config show`, the dry run, the notices of R4 and the lines of R5 say so. Their words for the layer then name the general setting, such as "set by `publish.minor.all` in the repository's file". The Korean words are "정한 곳: 저장소 설정 파일의 `publish.minor.all`". `config show` gives "from publish.minor.all in the repository's file" in the row of the setting.

The engine finds this in the record. The general setting gave the value when the recorded general setting has the same layer and the same value as the setting. The record does not change for it. One case is ambiguous: one layer sets the general setting and the setting to the same value. The outputs then name the general setting, and the review is the same with each key.

The report of a run lists each value of the repository's file that a higher layer replaced ([R7 of the configuration](2026-10-16-configuration.requirements.md#r7-the-report-and-status-say-where-a-setting-acted)). For each of the 2 settings, the list uses the value that the repository's file gives the setting. The file gives that value with the key of the setting or with the general setting. The list has no entry for the general setting.

The rules of R12 for the 2 settings apply to the general setting also. The script of R13 takes a value for each of the 2 settings, and it has no option for the general setting.

## The earlier items that this proposal amends

Each amendment applies only to a finding of a setting whose value is not `individual`. With `individual` for each setting, each earlier item applies as written.

### A1: R10 of the review on the pull request, a comment for each fix and each question

[R10](2026-11-01-review-on-the-pull-request.requirements.md#r10-a-comment-on-its-line-for-each-fix-and-each-question) gives a line comment to each finding that deep-review decided to fix or asks about, when its line is on the diff. After this change, a minor finding gets none when the value of its setting is not `individual`.

### A2: R9 of the review on the pull request and R8 of the status first, the findings in full

[R9](2026-11-01-review-on-the-pull-request.requirements.md#r9-the-body-is-the-brief-for-a-reader-of-the-pull-request) prints in full each finding to fix or to ask about that has no line in the diff. [R8 of the status first](2026-12-15-review-body-status-first.requirements.md#r8-findings-outside-the-diff-has-a-heading) puts these findings under "Findings outside the diff". After this change, a minor finding of a setting whose value is not `individual` is not under that heading. It is in the list of the minor findings, or it is not in the review (Table 3).

### A3: R7 of the status first, the list of one line each

[R7](2026-12-15-review-body-status-first.requirements.md#r7-the-minor-findings-are-a-folded-list-of-one-line-each) gives each minor finding one line in the list. After this change, the list holds in full each finding that a setting puts there. The list also starts with notices then (R4).

### A4: R15 of the status first, the seventh step of the order

[R15](2026-12-15-review-body-status-first.requirements.md#r15-a-body-that-is-too-long-loses-its-pieces-in-a-new-order) removes the list of the minor findings in its seventh step. After this change, that step first removes the texts that the list holds in full. It skips the text of a finding that waits for a person (R8).

### A5: R2 and R16 of the status first, the lines below the status table

[R2](2026-12-15-review-body-status-first.requirements.md#r2-the-status-table-says-what-the-review-asks) names the lines that follow the status table, and [R16](2026-12-15-review-body-status-first.requirements.md#r16-the-shortest-form-has-the-same-shape) names the parts of the shortest form. After this change, a review with `counted` has one or 2 more lines there (R5).

### A6: NG2 of the line comments and NG3 of the status first, the policy of threads

[NG2 of the line comments](2026-12-15-review-line-comments-need-first.requirements.md#ng2-a-setting-that-posts-no-comment-for-a-minor-finding) and [NG3 of the status first](2026-12-15-review-body-status-first.requirements.md#ng3-the-length-guides-the-policy-of-threads-the-links-to-threads-and-the-replies) left this setting to a later change. This proposal is that change, for the minor findings only. The links to threads, the replies and the length guides stay non-goals ([NG5](#ng5-no-change-to-the-task-of-the-writer-or-to-a-prompt), [NG6](#ng6-no-resolved-threads-no-links-to-threads-and-no-replies)).

### A7: R5 of the status first, the items of "What needs a person"

[R5](2026-12-15-review-body-status-first.requirements.md#r5-what-needs-a-person-lists-what-waits-for-an-answer-and-names-each-other-finding-that-waits) gives each question that waits for an answer an item in "What needs a person". After this change, a minor question has no item there when the setting of the questions is `counted`. The section gives the count of such questions (R6).

## Metrics

### M1: The line comments for each pair of values on recorded runs

This metric uses the recorded runs of the earlier acceptance runs, which the author keeps, and each acceptance run of this proposal. For each run and each pair of values, it gives the 3 counts of R13. The script of R13 computes it, and no model runs.

For the runs of parts 3 and 4, the metric also gives the characters of the posted body, in view and in total. This metric has no target.

The metric gives no body of the same run with a different value, because the script makes no review. A test of the form gives that comparison for R4. It makes one review with `individual` and with `listed`, and it compares the characters in view.

### M2: What a person does with a minor finding, by its place

For each minor fix of a posted review, record its place and what the author of the change did with it before the merge. For each minor question, record its place and if a person answered it before the merge. The result is one share for each place: a line comment, the list, and no text. What a person did with a finding is a label of principle 10.

The label of a fix is on GitHub and not on the ledger. In the organization of the records, a weekly review of the posted reviews already records it. A measurement of this metric says where its data is, and it gives each number that it uses. This metric has no target. It is the comparison that a change of a default needs ([NG7](#ng7-no-change-of-the-default)).

### M3: How frequently a review with `listed` leaves a piece out

Count the posted reviews with `listed` whose body is over the limit, and name each piece that leaves. The notice at the top of such a body names the pieces. For each such review, the script of R13 gives the number of the findings in the list in full.

Also count the reviews with `listed` that reach the shortest form. For each one, give the number of the minor findings in its list that wait for a person. This metric has no target. It shows the cost of [RK3](#rk3-with-listed-a-long-list-makes-other-pieces-leave) and of [RK16](#rk16-with-listed-a-long-list-of-minor-findings-that-wait-for-a-person-gives-the-shortest-form).

### M4: A reader who reads only the first part of a review with `counted`

Give the body of the review of part 4 of R15, down to the end of "What needs a person", to a new session of a model. Ask 3 questions. How many findings does this review not show? Why does it not show them? Who can read them? The session must answer each question from the lines of R5 alone.

### M5: The text of the writer that `counted` does not show

For each run with `counted`, count the findings that the writer explained and that the review does not show. This metric has no target. It shows what a later change saves if the writer does not explain such a finding ([PD9](#pd9-the-task-of-the-writer-does-not-change)).

### M6: What happens to a minor question that the review does not show

The metric uses the run of part 4 of R15. It also uses each posted review with `counted` for the questions, in each repository that sets that value. For each run, count the minor questions that the review does not show. For each one, record if the operator answered it, and if the fix pass applied its default. The ledger holds both facts. Compare the share of the answered questions with the runs in which the review shows the minor questions.

This metric has no target. It is the measurement of the experiment of [PD14](#pd14-the-value-counted-is-open-for-the-minor-questions-as-an-experiment). The minimum is 20 minor questions that the reviews did not show. After that minimum, a later proposal decides to keep the value, to change it or to remove it. On 2026-12-20 the author decided that this proposal gives no share of answered questions below which the value goes. The person who reads the measurement decides.

Before issue #103 is solved, each answer comes from the terminal of the operator, also for a question that the review shows. Thus the comparison shows the effect of the place of a question better after a person can answer in its thread.

## Product Decisions

### PD1: The settings say what the posted review puts before a person, and a person writes them

The author decided this on 2026-12-20. The posted review is the surface on which a person reads and answers. A finding that needs nothing from a person does not have to be there. A finding that the review leaves out still gets a response. The fix pass fixes it, or the agent of the author of the change fixes it. The vision note says the same of the cost: "A review that gives a finding to a person to read uses the judgment of the person on a question that the code can answer."

What a review asks of a person is a question of direction. A person answers it one time with a setting (principles 4 and 13). Thus deep-review does not decide it for each finding, and the defaults change nothing.

### PD2: One setting for the minor fixes and one for the minor questions

The first form of this proposal had one setting, and it kept each minor question on its line. On 2026-12-20 the author asked for a policy that also applies to the minor questions and to the other findings that the first form kept. This proposal follows that direction with 2 settings. On the same day, the author accepted the split by the decision of the finding.

The split uses the decision of the finding, which is `fix` or `ask`. The status table and the title of the list already count the findings by these 2 words. Thus a reader can tell which setting applies to a finding from words that the review shows.

A minor fix against a written rule and a minor fix with a choice to settle are fixes. They follow `publish.minor.fix`. With `listed`, such a fix has no thread, and "What needs a person" lists it in view. No record shows a team that needs a third setting for them, and the 6 reviews of the problem have 2 such fixes among 107.

Two needs are in the records. The second step of the organization posts no line comment for each minor finding, a question also. That is `listed` for each of the 2 settings. Issue #103 asks for an answer in the thread of a question. A repository that wants that keeps `individual` for the questions and sets `listed` for the fixes.

### PD3: The values name what the review gives, and not its form

The first form of this proposal named 2 of the values after forms of GitHub, a line and a fold. On 2026-12-20 the author said that a value must not name a form of one medium. A later surface, or a later form of the review on a pull request, then needs no new value.

The second form used the names "full" and "summary". Those names suggest a difference in the length of the text, but with the second value the full text stays. The author then asked for better names. The 3 names of this proposal say how the review gives a finding. It gives the finding as an individual finding, as an entry of a list, or as a part of a count. On 2026-12-20 the author accepted the 3 names.

The author did not select 2 other sets. The set `separate`, `listed` and `counted` has a shorter first word. The set `in-view`, `one-step-away` and `counted` uses the words of the vision note, and its names are longer.

Each value is for a different way to run deep-review. `individual` is for a team that reads each finding at its place. `listed` is for a team in which the author of the change makes the fixes. The author, or the agent of the author, reads the list, and no thread stays open.

`counted` is for an operator who runs the fix pass. deep-review then makes each fix, and a commit with its message is what a reader of the pull request sees.

### PD4: `counted` leaves out only a confirmed fix that needs nothing

The author accepted this recommendation on 2026-12-20. Principle 8 names a fix whose verdict is only `PLAUSIBLE` as a case in which a person must look. The section "Where a person should look" names each such fix. If `counted` leaves the fix out, that section names a finding that no reader of the pull request can read.

A `PLAUSIBLE` verdict also says that the finding can be wrong. With `counted` and a fix pass, deep-review changes code for a finding that the review does not show. For a confirmed finding, a verifier examined the evidence. For a different verdict, a person keeps the possibility to look before the fix lands. Principle 1 also requires a mark on a finding that no verifier examined, and a finding that is not in the review has no mark.

In the last week of the records, 26 of the 46 minor fixes have the verdict `CONFIRMED` (Table 2). The other 20 have the verdict `PLAUSIBLE`. Thus `counted` leaves out about half of what `listed` moves.

### PD5: The demand of a finding does not change

The author decided this on 2026-12-20. An earlier form of this direction used a setting of what a review asks, which leaves the finding. With such a setting, the fix pass does not fix the finding. The author rejected that form: the finding gets its fix, and the review does not put it before a person.

Thus the settings are settings of the posted review, in the group `publish`. They are not settings of the group `findings`, which changes the demand.

### PD6: With `listed`, the full text is in a fold, and not one line only

Principle 5 lets a surface give a finding of a low severity "one line, a fold, or no comment on a line of the diff". It also requires that the full text of the finding stays one step away. With `listed`, the full text is in the fold, which is one click away for each reader of the pull request.

One line with no text is not sufficient. The report of the run is on the machine of the operator, and the author of the change frequently cannot read it. The text in view is also not an option. Before this change, a finding with no line on the diff is in full in view. With that form, a review with 10 such findings gets a long body.

### PD7: `counted` gets one line in the first part, and `listed` gets none

Principle 13 says of a setting that decreases what a review asks: "The first part of the review says that the setting left findings." These settings do not decrease what the review asks of the change, but with `counted` the review shows less. Thus the same rule applies, and the line of R5 is in view below the status table.

With `listed`, the review shows each finding. The notices in the list give the settings, and the first part gets no new line. The vision note counts a text in a fold as not in view, so `listed` adds no text of a finding in view. But 2 texts in view can be longer (R4). The first text is the words that name and place a minor finding that waits for a person. The second text is the notice at the top of a body that is too long.

### PD8: The status table keeps its counts

The status table gives the counts of the record (principle 1: each count comes from the record). A cell that counts only the findings that the review shows gives a different number than the report and the fix pass. Thus the cell "To fix" counts each fix, and the line of R5 says how many of them the review does not show.

### PD9: The task of the writer does not change

The writer explains each finding to fix or to ask about, also one that `counted` leaves out. The cost is a text that no review shows. The benefit is that no worker, no prompt and no check of the writer changes.

The summary of the writer can name a finding that the review does not show. R7 gives such a name no link and no words after it. [M5](#m5-the-text-of-the-writer-that-counted-does-not-show) counts the texts, so a later change can decide with a number.

### PD10: The group is `publish`, and the names are `publish.minor.fix` and `publish.minor.ask`

The first form of this proposal named the setting `review.minor`. On 2026-12-20 the author said that the name `review` is too general, and that the name must be specific to `publish`. This proposal follows that direction. On the same day, the author accepted the 2 names with `fix` and `ask`.

The group `publish` has the name of the command that posts. A setting of that group applies to what `deep-review publish` posts, on each surface. The second part of the name is the severity, as in `findings.existing.minor`. The third part is the decision of the finding, with the 2 words that the review shows.

The 2 older settings of the posted review, `review.language` and `review.approval`, keep their names ([NG10](#ng10-no-new-name-for-reviewlanguage-and-reviewapproval)).

### PD11: The settings do not use the approval decision

A rule that moves the minor findings only in an approving review answers the conflict of the problem directly. This proposal rejects it. The place of a finding then depends on the approval decision, and 2 reviews of one repository have different shapes for the same findings. A repository that sets an approving policy can set the 2 settings in the same file, and the README says so.

### PD12: The texts of the list leave before the list, and a finding that waits for a person keeps its text

With `listed`, the list of a long review can hold more text than each other part of the body. When the body is too long, the text of a minor finding is the first text of a finding that leaves. The reason is that the minor findings are the last in rank. The one line of each finding stays, so the list is then the list of before this change.

The pieces of steps 1 to 6 leave before these texts, as they leave before each other text of a finding. This proposal keeps that order ([RK3](#rk3-with-listed-a-long-list-makes-other-pieces-leave)).

The text of a finding that waits for a person stays until the shortest form. The order of the status first has this rule for each such finding, and a setting of the place must not weaken it. A reader who must answer a question needs its text.

### PD13: The acceptance runs are the 5 parts of R15

The author accepted the 5 parts on 2026-12-20. Parts 3 to 5 start models. Part 5 is the proof of PD5: a fix that the review does not show still gets its commit.

The author accepted the parts before parts 3 and 4 got the setting of the questions, and before part 3 got the general setting. The number of the runs did not change. The design gives an estimate of the cost before the first run that starts a model, and the author approves that cost (R15).

### PD14: The value `counted` is open for the minor questions, as an experiment

The second form of this proposal gave the setting of the questions no such value. Its reason was that a review cannot ask a person a question that it does not show. On 2026-12-20 the author decided to open the value and to measure what it does.

With `counted` for the questions, the posted review asks no minor question of a reader of the pull request. The operator reads the questions in the report of the run and answers them with `deep-review answer`. This fits a team in which only the operator answers. Before this change, each answer already comes from the terminal of the operator.

The value is an experiment. [M6](#m6-what-happens-to-a-minor-question-that-the-review-does-not-show) measures it, and the description of the setting and the README say so. A later proposal keeps the value, changes it or removes it. For this value, the proposal departs from one sentence of principle 5 and from one sentence of principle 7. It also departs from 2 items of the list "How to use this document" ([V11](#v11-the-list-how-to-use-this-document-a-question-that-a-surface-leaves-out)). [RK10](#rk10-with-counted-for-the-questions-a-default-applies-to-a-question-that-no-reader-of-the-pull-request-saw) and [RK11](#rk11-a-later-change-can-remove-the-value-of-the-experiment) give its risks.

This proposal does not open the value for a fix that waits for a person. A fix against a written rule is a departure that deep-review made, and principle 3 requires that deep-review reports it. A fix with a choice to settle needs a decision before the fix lands. The 6 reviews of the problem have 2 fixes against a written rule among 107 fixes, so the value saves little there ([NG3](#ng3-no-value-that-leaves-a-fix-that-waits-for-a-person-out-of-the-review)).

### PD15: The default of each setting is `individual`

On 2026-12-20 the author asked for a definition of the default of each setting. The default of `publish.minor.fix` is `individual`, and the default of `publish.minor.ask` is `individual`. The author accepted these defaults on 2026-12-20.

With these defaults, an engine of this change posts the same review as an engine before this change. A person who wants a different review writes a setting. The 2 other values show less than `individual` does. Principle 13 says that a person writes a setting that decreases what a review asks, and the same reason applies to what a review shows.

The costs of the 2 directions are also different. With `individual`, the cost is threads that no one needs. Each reader sees that cost, and one line of a file of settings removes it. With `listed` as the default, the cost is a minor fix that the author of the change does not read. The reason is that the fix is in a fold. No reader sees that cost.

A default of `listed` for the fixes also has reasons. In the 5 posted reviews of the readability report, no thread had a reply, and none was resolved. The organization of the records posts no line comment for a minor finding. But no record compares what authors do with a fix by its place. The list of that organization is also in view, and not in a fold. [M2](#m2-what-a-person-does-with-a-minor-finding-by-its-place) gives that comparison.

### PD16: One general setting, and each of the 2 settings can replace its value

On 2026-12-20 the author asked for a general setting. Each of the 2 settings then replaces its value only when a person needs a different value. This proposal follows that direction with `publish.minor.all` ([R16](#r16-the-general-setting-gives-one-value-to-each-of-the-2-settings)).

The reason is the frequent case. A team that wants no thread for a minor finding wants that for the fixes and for the questions. The second step of the organization of the records has that rule. With the general setting, such a team writes one line. A team that wants the thread of a question writes one more line.

The rule of R16 reads the layers first, and then the names. A different rule lets one of the 2 settings win in each layer. With that rule, a value in the operator's file replaces the general setting of the repository's file. That is against the order of a repository-first setting, in which the repository's file is above the operator's file.

The general setting has no default. PD15 gives the default of each of the 2 settings. A default of the general setting is a second place for the same decision.

The general setting accepts `counted`, and it gives that value to the questions also. A general setting that refuses `counted` has fewer values than the settings that it sets. A general setting that gives the questions a different value makes one word mean 2 things. [RK12](#rk12-the-general-setting-with-counted-also-leaves-out-each-minor-question) gives the risk of this decision.

The name is `publish.minor.all`. The exact name `publish.minor` is shorter, but a file of settings is TOML. In TOML, one name cannot be a value and a table in the same file. Thus a file with `publish.minor = "listed"` and `publish.minor.ask = "individual"` is not valid. A person who knows the rule of R16 expects that such a file works. With the exact name, `config init` also prints 3 lines that one file cannot hold together.

With `all`, the 3 names are keys of one table, and one file can hold each of them. The author accepted the name on 2026-12-20.

The general setting adds no value and no form to the review. Thus it changes no item of the section "Against the vision note".

### PD17: A name of a finding that the review does not show gets no fixed words

An earlier form of R7 put the fixed words "(not in this review)" after such a name. The Korean words were "(이 리뷰에 없음)".

On 2026-12-20, deep-review reviewed the pull request of this proposal. That review asked where the words go after an English possessive, as in "Finding 3 (not in this review)'s fix". The author answered that the review adds no words at all.

The answer applies to each name of such a finding in the review. These are a name that the form makes, a name in a text of a worker and a name in a diagram of the writer. They are also a name in the line of the approval block that gives the answers that the conditions used. Each such name has no link, because the review has no text of the finding. No words follow it, in English and in Korean.

The counts do not change. In English and in Korean, the 2 lines of R5 and the fact of R6 count the findings that the review does not show. Thus the review still says that it leaves findings out ([V5](#v5-principle-1-evidence-not-trust)).

## Against the vision note

This section compares the proposal with [the vision note of 2026-12-20](../2026-12-20-vision.md).

### V1: Principle 5, the evidence and its order

The principle says: "a surface can give a finding of a low severity one line, a fold, or no comment on a line of the diff." The value `listed` follows it. The principle then says: "Three things stay for each finding, in each place: its record, its full text one step away, and the way to answer it."

With `listed`, the 3 things stay. The way to answer a question is the command `deep-review answer`, as before this change.

With `counted`, the record stays, and a fix that needs nothing has no answer to give. But the full text is not one step away in the posted review. It is in the report of the run, which only the operator can open. This proposal departs from that sentence for `counted`. The reason is the decision of the author that a person can decide what a surface shows ([PD1](#pd1-the-settings-say-what-the-posted-review-puts-before-a-person-and-a-person-writes-them)).

### V2: Principle 13, a setting that decreases what a review asks

The principle says: "The first part of the review says that the setting left findings, and the review shows each finding that the setting left." The first half applies to `counted`, and the line of R5 follows it. The proposal departs from the second half for `counted`: the review does not show each finding that the setting leaves out.

The proposal keeps 2 other parts of the principle. A person writes the settings. Code applies them to the record, and no model decides the place of a finding.

The proposal departs from one more sentence of the principle, with each value: "It does not permit a review that uses settings that its own change edited." An item of the list "How to use this document" says the same: "it lets a review use settings that its own change edited". Table 1 of the note records this departure for the review that approves. This proposal has the same departure, in the same words. The operator can set the 3 settings, and the file of the operator sets them when the file of the repository sets none. The file of the clone, the invocation file and the command line replace the value of the repository.

In a workflow, a change can edit the command line that sets the 3 settings ([RK14](#rk14-in-a-workflow-a-change-can-set-the-values-of-its-own-review)). The reason for the departure is R1: each layer that can set `review.approval` can set the 3 settings, and the author decided R1. RK14 gives the forms that this proposal rejects.

### V3: Principle 4, a setting answers a question for every change

Each setting answers one question for every change: does the review give a minor finding of this kind a place of its own? deep-review then does not decide it for each finding. The proposal follows the principle.

### V4: Principle 8, when a person must look

A fix whose verdict is only `PLAUSIBLE` is one of the 4 conditions of the principle. With each value, the review shows each such fix ([PD4](#pd4-counted-leaves-out-only-a-confirmed-fix-that-needs-nothing)). The proposal follows the principle.

### V5: Principle 1, evidence, not trust

Each count of the review comes from the record (R6). A fix that no verifier examined keeps its mark, because `counted` does not leave such a fix out. With `counted`, a reader of the pull request cannot open the evidence of a finding that the review does not show. The principle says for that case that the review says so. The lines of R5 say so, and for the questions the fact of R6 also says so. A name of such a finding has no link, and no words follow it (R7).

### V6: Principle 7, nothing waits for a person

With `listed` or `counted`, an approving review opens no thread for a minor finding of the setting. Thus fewer changes wait for a person who resolves threads. The principle permits an answer "from a pull request thread or from a terminal". With `listed` or `counted` for the questions, the answer from a terminal stays.

With `individual` and with `listed`, the proposal follows the principle. The value `counted` for the fixes leaves out only a fix that needs no answer. With `counted` for the questions, the proposal departs from the last sentence of the principle ([V11](#v11-the-list-how-to-use-this-document-a-question-that-a-surface-leaves-out)).

### V7: The list "How to use this document"

The first item of the list is a proposal that "increases the text in view of a surface, and no principle requires the added text". With `listed`, no text of a finding is in view that is not in view with `individual` (R4). A minor finding that waits for a person gets longer place words in "What needs a person", and its name becomes a link. These words give the place of the full text of the finding, and principle 5 requires that the full text is one step away. A body that `listed` makes too long also gets the notice at its top, as each body that is too long gets it.

With `counted`, one or 2 lines are new in view below the status table, and principle 13 requires them. With `counted` for the questions, "What needs a person" also gets the fact of R6, as PD7 applies principle 13 to these settings. Principle 1 also requires these lines and this fact: when a reader cannot open a piece of evidence, the review says so. A name of a finding that the review does not show gets no new words, and it has no link (R7).

One item is a proposal that hides a question or a departure. A second item is a proposal that leaves one out of a surface or puts it after the evidence. With `individual` and with `listed`, "What needs a person" lists each question in the first part, in view. With each value, it lists each fix against a written rule there ([NG3](#ng3-no-value-that-leaves-a-fix-that-waits-for-a-person-out-of-the-review)). V11 gives the departure for `counted` for the questions.

A third item is a proposal that presents a question "in a form that needs more context to understand". With `listed`, a minor question is not next to the lines of the diff, as it is in a thread. Its text gives a link to its line. Before this change, a question with no line on the diff has the same form. This proposal names the cost ([RK8](#rk8-with-listed-a-minor-question-is-not-next-to-its-lines-and-has-no-thread)), and the default keeps the thread.

### V8: Principle 9, the 3 kinds of input

Each setting is an input of the second kind: a person writes it by hand, in a file of settings or on the command line. deep-review does not write it. The proposal follows the principle.

### V9: Principle 10, answers are labels

What a person did with a finding is a label. [M2](#m2-what-a-person-does-with-a-minor-finding-by-its-place) uses it, and the label of a fix is on GitHub and not on the ledger. The proposal names this as the principle requires. It gives the counts of the records that it uses, and it says where the author keeps them.

### V10: Principle 12, a real run is the gate

Parts 3 to 5 of R15 are real runs on a public repository. The acceptance names what its runs did not reach, in the Verification section of the design.

### V11: The list "How to use this document", a question that a surface leaves out

With `counted` for the questions, the posted review leaves each minor question out. The proposal departs from the first 2 items of V7 for this value. It hides a question from a reader of the pull request, and it leaves a question out of a surface. The reason is the decision of the author to open the value as an experiment ([PD14](#pd14-the-value-counted-is-open-for-the-minor-questions-as-an-experiment)).

For this value, the proposal also departs from 2 sentences of the principles, with the same reason. [M6](#m6-what-happens-to-a-minor-question-that-the-review-does-not-show) measures the result.

Principle 7 says: "The pull request is the surface on which a person answers." With this value, a reader of the pull request cannot answer a minor question, because the review does not show it.

Principle 5 says: "Each surface of the review starts with the status, the core of the change, the questions, and the departures." With this value, the posted review gives only the count of the minor questions.

Three things limit the departure. A person writes the setting, and the default does not use the value. The first part of the review gives the count of the questions that it does not show (R5). The report of the run is a different surface, and it shows each question in its first part, as before this change.

Principle 7 says that deep-review applies the default of a question and continues. With this value and a fix pass, deep-review applies the default of a question that no reader of the pull request saw ([RK10](#rk10-with-counted-for-the-questions-a-default-applies-to-a-question-that-no-reader-of-the-pull-request-saw)).

## Risks

### RK1: With `counted` and no fix pass, no reader of the pull request can fix the finding

When the operator runs the review and not the fix pass, the author of the change makes each fix. With `counted`, the author cannot read a fix that the review does not show. The line of R5 gives the count, and the README says which way to run deep-review each value fits (R14). The person who writes the setting accepts this cost. The value `listed` has no such cost.

### RK2: A wrong severity moves a finding that is not minor in truth

A model gives the severity. If it gives minor to a defect that is major in truth, the finding has no thread with `listed`. With `counted`, a fix has no text. With `listed`, a reader can still open the list. With `counted`, only the fix pass or the operator sees the finding. A proposal that changes the rule of the severity must count the findings that it moves to minor, because these settings then move them also.

### RK3: With `listed`, a long list makes other pieces leave

The body has one limit of length, and each line comment has a limit of its own. With `listed`, the texts of the minor findings count against the limit of the body. A review with many minor findings then loses the pieces of steps 1 to 6 of the order. Examples are the refuted candidates and the findings left as is. In the records, one review of 41 has 10 line comments for minor findings, and the median is 1. [M3](#m3-how-frequently-a-review-with-listed-leaves-a-piece-out) measures this.

### RK4: A reader does not open the fold

With `listed`, a reader who does not open the list sees no minor fix. The status table gives their count in the cell "To fix". The records show that authors fix minor findings from a list, but they give no comparison with line comments ([M2](#m2-what-a-person-does-with-a-minor-finding-by-its-place)). A minor question that waits for an answer does not have this risk, because "What needs a person" gives it in view.

### RK5: A commit of the fix pass has no finding in the review

With `counted` and a fix pass, a reader of the pull request sees a commit for a finding that the review does not show. The message of the commit says what the fix does and why, as principle 6 requires of each fix. The line of R5 gives the count of such findings.

### RK6: An engine before this change refuses a repository that sets a setting

An engine before this change refuses to start a run when the repository's file gives one of the 3 new settings (R12, R16). A repository must update each engine that reviews it before it sets a value in that file. An older engine does not refuse the settings in the operator's file. That engine posts the review of before this change.

### RK7: The evidence is of one organization and of one repository

The counts of the problem come from the pull requests of deep-review and from the records of one organization. In a different repository, the share of the minor findings can be different. The defaults change nothing, so a repository with a different share has no cost.

### RK8: With `listed`, a minor question is not next to its lines and has no thread

In a thread, GitHub shows the lines of the diff above the question. In the list, the text of the question gives only a link to its line. A reader of the pull request also has no thread for a comment on the question. The operator answers with `deep-review answer`, as before this change.

Issue #103 asks for an answer in the thread of a question. If a later change adds that answer, a question with `listed` does not get it. The person who writes the setting accepts this cost, and the default keeps the thread.

### RK9: The settings of the posted review are in 2 groups

After this change, 5 settings apply to the posted review. `review.language` and `review.approval` are in the group `review`, and the 3 new settings are in the group `publish`. A person who looks for a setting of the posted review must look in 2 groups. The README lists the 5 settings together. A later proposal can move the 2 older settings, with a period in which each engine accepts both names.

### RK10: With `counted` for the questions, a default applies to a question that no reader of the pull request saw

The fix pass applies the default of a question that has no answer. With `counted` for the questions, only the operator can read a minor question. If the operator does not read the report, no person reads the question, and the default stays. The line of R5 gives the count of such questions in view. [M6](#m6-what-happens-to-a-minor-question-that-the-review-does-not-show) measures how many of them get an answer.

### RK11: A later change can remove the value of the experiment

The value `counted` of `publish.minor.ask` is an experiment. If a later proposal removes it, an engine of that proposal refuses a file of settings that gives the value. The description of the setting and the README say that the value is an experiment. Thus a person who writes the value knows this cost.

### RK12: The general setting with `counted` also leaves out each minor question

A person can write `publish.minor.all = "counted"` for the fixes only. That line also starts the experiment of PD14 for the questions. The description of the general setting and the README say so. The dry run prints one line for each question that the review leaves out, and the review gives their count in view. A person who wants `counted` only for the fixes sets `publish.minor.fix`.

### RK13: The general setting of a higher layer replaces a value of the repository

A repository sets `publish.minor.ask = "individual"`, because its team answers a question in its thread. An operator then runs with `--set publish.minor.all=listed`, and each minor question goes to the list. Each repository-first setting has this property: a higher layer replaces the value of the repository. The report of the run names `publish.minor.ask` in its list of the values that the run does not follow (R16).

### RK14: In a workflow, a change can set the values of its own review

A workflow on the event `pull_request` runs the workflow file that the pull request contains. Thus the change can edit the command line, its `--set` among it ([RK12 of the review that approves](2026-12-04-review-that-approves.requirements.md#rk12-in-a-workflow-the-pull-request-can-control-the-command-line-and-the-token)). A change can then add `--set publish.minor.all=counted`, and its review shows fewer of its own minor findings. The notices of R4 and the lines of R5 name the layer that gave each value, such as "a flag". Thus a reader sees that the value did not come from the repository's file. The fix pass and the approval decision read each finding as before this change (R9).

This proposal rejects 2 other forms. The first form adds a line with the value of the repository's file when the run did not follow it. The approval block has such a line for `review.approval`. The notices and the lines of R5 already name the layer, so that line adds text in view and no new fact. The second form accepts `counted` only from the repository's file. That form changes R1, which gives the 3 settings each layer that can set `review.approval`, and the author decided R1.

### RK15: In a workflow, no person can read or answer what `counted` leaves out

The record of a run is the checkpoint, under the git directory of the clone. In a workflow, the checkpoint goes away with the job (README, "In a workflow"). The report of the run then goes away too. No person can read a minor fix that `counted` leaves out, and no person can answer a minor question that `counted` leaves out. If the job runs the fix pass, the fix pass applies the default of each such question.

The lines of R5 say that the report is only on the machine that ran the review. The README says what happens in a workflow (R14). The value `listed` has no such cost, because the review holds the text of each finding.

### RK16: With `listed`, a long list of minor findings that wait for a person gives the shortest form

Before this change, the text of a minor finding on the diff that waits for a person is in its line comment. Each line comment has a limit of its own, and the shortest form of the body keeps the line comments. With `listed`, these texts are in the list, and they count against the one limit of the body. Only the shortest form removes them (R8). The shortest form also leaves out the core of the change and each text of a worker in the body.

[The readability report](../reports/2026-12-14-publish-review-readability.md) gives a mean of 3,234 to 4,320 characters for a line comment, in each of 5 posted reviews. In those reviews, the section "What this change does" of the core had 5,443 to 5,981 characters. With these sizes, the core and about 12 to 17 blocks of such findings fill the limit of 60,000 characters. This number is an estimate, because a block in the list is not exactly a line comment. [M3](#m3-how-frequently-a-review-with-listed-leaves-a-piece-out) counts the reviews with `listed` that reach the shortest form.

## Open Questions

No question is open. An earlier form of this section had 3 questions, and on 2026-12-20 the author answered each of them as this proposal recommended. [PD3](#pd3-the-values-name-what-the-review-gives-and-not-its-form) records the names of the values. [PD15](#pd15-the-default-of-each-setting-is-individual) records the default of each setting. [PD16](#pd16-one-general-setting-and-each-of-the-2-settings-can-replace-its-value) records the name of the general setting.

## Terms

- **The author**: with no other word, the author of this proposal.
- **Author of the change**: the person or the agent that wrote the change. The vision note names this role the author.
- **Operator**: the person or the automation that runs deep-review.
- **The 2 settings**: `publish.minor.fix` and `publish.minor.ask`.
- **General setting**: `publish.minor.all`. It gives one value to each of the 2 settings.
- **Layer**: one source of the value of a setting. The layers are the operator's file, the repository's file, the clone's file, the invocation file and the flag `--set`.
- **Workflow**: a job of GitHub Actions that runs deep-review, for example on the event `pull_request`.
- **Posted review**: the review that `deep-review publish` posts. The only posted review of this proposal is the review on a pull request.
- **Line comment**: a comment of the review on one line of the diff. GitHub shows it as a thread.
- **Thread**: a line comment with the replies below it. It stays open until a person resolves it.
- **Body**: the text of the review that is not a line comment.
- **Fold**: a part of the body that a reader opens with one click. A text in a fold is not in view.
- **Core of the change**: what the change does and why, in a few sentences. The review on a pull request gives it in its first part.
- **In view**: not inside a fold.
- **Minor fix**: a minor finding that deep-review decided to fix, and the review asks for that fix.
- **Minor question**: a minor finding that deep-review asks about.
- **Needs nothing from a person**: the value "nothing" of the second line of a comment. The finding has no open question and no choice to settle. It has no fix against a written rule that waits for a review, and it needs no new review.
- **Waits for a person**: the finding has an open question, an open fix against a written rule, or a choice that no one settled.
- **Fix against a written rule**: a fix that departs from a rule of the repository. A person accepts or rejects it.
- **List of the minor findings**: the fold at the end of "Summary and findings" that lists each minor finding to fix or to ask about.
- **In full**: with each part that a line comment of the finding has.
- **Place**: where the review on a pull request puts a finding. The 4 places are its line, the body, the list of the minor findings, and no place in the review.
- **Demand**: what the review asks of the change for one finding. The fix pass and the approval decision read it.
- **Status table**: the table of one row at the top of the body. It gives the counts of the findings and the grade of the risk.
- **Shortest form**: the form of the review that the engine posts when no longer form fits GitHub.
- **Second step**: a session of a model in the organization of the records. It reads the review of the engine and posts its own review.
- **Acceptance runs**: the real runs that a change must pass before its merge, as principle 12 requires.
- **Experiment**: a value that a later proposal keeps, changes or removes after its measurement.
