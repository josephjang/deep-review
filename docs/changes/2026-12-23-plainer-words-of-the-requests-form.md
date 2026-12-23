# Change Proposal: Plainer words of the form `requests`

## Summary

The setting `publish.form` has the value `requests` since [the review that gives requests](2026-12-22-review-that-gives-requests.requirements.md). With it, the review that `deep-review publish` posts gives only what a reader must do or decide. The author read the first Korean review in that form on 2026-12-23 and gave 4 remarks. This proposal changes the form for each of them:

- The count of the findings about which the review asks nothing has no severities.
- "To do" says each action one time, and the findings are in a list below it.
- The review tells its reader to run no command of deep-review.
- The grade of the risk stays in English in a Korean review.

The form `report` does not change. No setting, no record and no instruction of the writer changes.

## Problem

### One count has severities and the others have none

The count lines of the first Korean review say how many findings need a fix, how many are questions and about how many the review asks nothing. Only the last count gave the severities. The reader asked why the findings that need no action have more detail than the findings that need one.

### "To do" repeats its phrases

Each line of "To do" was one full sentence, such as "Answer the question of finding 4 (major): {title} (comment on {place})." A review with 2 questions and 3 major fixes repeated the same words 5 times, and only the number and the title were different.

### The commands are for a person who does not need them

2 paragraphs below "To do" gave the command that makes the fixes and the command that records an answer. Only the person who ran the review can run them, because the record of the run is on the machine of that person. That person has the commands in the report of the run. Each other reader got instructions that the reader cannot follow.

### One closed list is in English and one is in Korean

The severity is `critical`, `major` or `minor` in each language. The grade of the risk is also a value of a closed list, but the Korean table had Korean words for it. The settings and the report use `low`, `medium` and `high`, so a reader had 2 names for one value.

## Goals

A reader of the pull request reads each instruction one time, and can follow each instruction with only the pull request.

## Non-Goals

### NG1: No change to the form `report`

The form `report` keeps its words and its commands. The experiment of [R22 of the review that gives requests](2026-12-22-review-that-gives-requests.requirements.md#r22-the-experiment-has-an-end) compares the 2 forms, and the default stays `report`.

### NG2: No read of the replies

deep-review does not read a reply on the pull request, as before this change. Issue #103 is about that.

### NG3: No change to a posted review

A review that is on a pull request keeps its text.

## Requirements

### R1: The count of the findings with no request has no severities

The line says "It asks nothing about {n} of them." The heading gives the severities of the fixes, as before. The line that says that no critical or major finding needs a fix or an answer stays.

### R2: "To do" has one line for each kind of request

The kinds and their order are those of [R7 of the review that gives requests](2026-12-22-review-that-gives-requests.requirements.md#r7-to-do-gives-each-request-in-one-line). One line gives the action, and the findings of that kind are a list below it. An item gives the number, the severity, the short title and the place. The place is a link to the line of the code, or "below" for a finding with no line comment. The line of the minor fixes and the shortest form of "To do" stay as they are.

### R3: The review tells its reader to run no command

The 2 paragraphs with the commands and the sentences about the flags leave the body, also in the shortest form.

One paragraph stays, because it has no command and it prevents double work. In a run that continued into its fix pass before the post, it says that deep-review started to make the fixes in the clone of the person who ran the review.

The meaning of an approval can still name `deep-review answer`. That sentence says whose data the approval used, and it does not tell the reader to run the command.

### R4: The condition of a question says where the answer goes

An open question, and an open fix against a written rule, had the condition that the answer is on the record of the run. A reader who did not run the review cannot see that record. The condition is now that the answer is in the thread. For a finding in the body, which has no thread, the condition is that the answer is in a comment on the pull request.

### R5: The grade and the worst case stay in English

A review in each language gives `low`, `medium` or `high`, with no code span, as it gives a severity. This is true for the grade line, for the reasons of no approval, and for the meaning of each approving policy.

### R6: The fixed words

Table 1 gives the words that change. It replaces the rows of the same use in Table 8 of [the review that gives requests](2026-12-22-review-that-gives-requests.requirements.md#r15-the-fixed-words-in-english-and-in-korean). The rows of the 2 commands and of the flags leave.

Table 1. The fixed words that change.

| Use | English | Korean |
|---|---|---|
| Count line 3 | It asks nothing about {n} of them. | 그중 {n}건에는 아무것도 요청하지 않습니다. |
| Line above the questions | Answer this question: Answer these questions: | 다음 질문에 답변합니다. |
| Line above the fixes against a rule | Accept or reject this fix: Accept or reject these fixes: | 다음 수정을 수락하거나 거부합니다. |
| Line above the choices | Make this choice: Make these choices: | 다음 선택을 정합니다. |
| Line above the findings that need a new review | Start a new review for this finding: Start a new review for these findings: | 다음 지적 사항 때문에 새 리뷰를 실행합니다. |
| Line above the critical and major fixes | Make this fix: Make these fixes: | 다음 문제를 수정합니다. |
| Item below each of these lines | Finding {n} ({severity}): {title} ({place}) | 지적 사항 {n}({severity}): {title} ({place}) |
| Condition of an open question or fix against a rule, in a thread | the answer is in this thread. | 답변이 이 스레드에 있습니다. |
| The same condition, for a finding in the body | the answer is in a comment on this pull request. | 답변이 이 PR의 코멘트에 있습니다. |
| Meaning of `clean`, the grade | a low risk grade and a low worst case | 위험 등급과 최악의 경우가 모두 low여야 합니다. |
| Meaning of `minor-ok`, the grade | a risk grade and a worst case of medium or low | 위험 등급과 최악의 경우가 모두 medium 이하여야 합니다. |
| Meaning of `minor-ok-any-worst-case`, the grade | a risk grade of medium or low | 위험 등급이 medium 이하여야 하며, 최악의 경우에는 한도가 없습니다. |

## Product decisions

### PD1: The severities leave the count and do not go into the other counts

The author asked for the same form in each count and proposed to remove them. The other solution gives the severities in each count. The heading already gives the severities of the fixes, so that solution writes them 2 times.

### PD2: The commands leave, also for the person who ran the review

The author decided this. [PD3 of the review that gives requests](2026-12-22-review-that-gives-requests.requirements.md#pd3-the-record-is-not-on-the-pull-request-and-no-sentence-points-to-it) removed the command of the report for the same reason: the person who ran the review knows the commands, and for each other reader they have no use.

### PD3: The thread takes the place of the command

With no command, a question also needs a place for its answer. The writer of this document selected the thread, because each reader who can comment can use it. Rejected: a sentence that tells the reader to give the answer to the person who ran the review. The review does not say who that person is.

## Against the vision note

This section compares the proposal with [the vision note of 2026-12-23](../2026-12-23-vision.md).

### V1: Principle 5, the way to answer

The principle says that a surface that asks something about a finding gives the way to answer it. R4 gives that way in the condition of each question, so the proposal follows the principle.

### V2: Principle 13, the findings that a setting left

The principle requires that the first part of the review names the setting that left findings, and that a surface shows the findings or gives their count. The lines of the settings and the counts stay. Only the severities leave.

### V3: Principle 8, the grade of the risk

The review still gives the grade, and only its word changes in Korean.

## Risks

### RK1: An answer in a thread does not reach the record

deep-review does not read the thread. If the person who ran the review does not record the answer, the next review can ask the question again. The review no longer says this. The author accepts that risk by the decision to remove the commands.

### RK2: A major finding that deep-review left is not visible as major

The count does not say that one of the findings with no request is major. A critical or major finding that the change itself accepts still has its line in "Where an engineer must look". The report gives each other one.

## Verification

`npm run check` passes with the change: 5,563 tests, 5,550 pass, no failure, and 13 tests for Windows only are skipped. `npm run verify` passes. The tests of the form read the body and the comments in the 2 languages, before and after the start of a fix pass, and find no command of deep-review that a reader is told to run.

`npm run form-of` gave the changed form for 4 recorded acceptance runs of the review that gives requests, with no call of a model. For the first Korean review, the body went from 3,023 to 2,710 characters. Of its 7 line comments, the 2 questions have the new condition, and the other 5 are the same byte for byte.

No review in the changed form is on a pull request yet.
