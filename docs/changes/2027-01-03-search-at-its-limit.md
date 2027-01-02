# Change Proposal: say when a search reached its limit of candidates

## Summary

deep-review reads a change in 11 searches. A candidate is a possible defect that a search returns, and one search returns 12 candidates at most. A search that returns 12 can have more that it did not return, and today nobody learns this.

With this proposal, a review with such a search says so in one line, beside what the review did not examine. The line names what each of these searches looks for, and it says that there can be more. `deep-review report --stats` gives the number of candidates of each search. No decision of a review changes.

## Terms

The 11 searches are one search for each of the 10 angles, and the sweep. An angle is one point of view on the change. For example, `RIPPLE` looks for code elsewhere that the change breaks. The sweep runs last and looks for what the other searches missed.

A search is at the limit when it returned 12 candidates.

## Problem

`maxCandidates` in `src/review/schemas.ts` is 12, and the prompt of each search says "up to 12". The search selects what it returns. It does not say if it had more.

The report and the posted review list what the run did not examine. A search at the limit is not in that list. When each search ran and a verifier examined each candidate, the report says: "Every review pass ran, and a verifier examined each candidate." In a fix run, the sentence also says that each check ran. The form `report` of the posted review says "Gaps: none". A reader who decides on a merge then takes the list of the findings for the whole.

The case is frequent. Of the 45 recorded reviews of this repository, 17 have a search at the limit. Of 23 recorded reviews of a second repository, 11 have one, and in one of them 5 of the 11 searches are at the limit. The numbers also show that the limit stops searches that have more. In these 68 reviews, the search `DESIGN` returned 12 candidates 22 times, 11 candidates 9 times and 10 candidates 6 times. The author keeps the records of these reviews outside the repository.

## Goals

A reader knows that the list of the findings can be incomplete, and for which kinds of problem. The reader does not read that the review missed something, because 12 candidates can also be all that there is.

## Non-goals

### NG1: No change to the limit or to a prompt

The limit stays 12, and the files under `roles/` keep their bytes. A change of the limit needs a measurement of its own.

### NG2: No change to the ledger, and the JSON form stays at version 12

The ledger already has each candidate with its search. In the JSON form, `notExamined` is a list of texts from version 5 on, and the line is one more text in it. No field and no closed list of the JSON changes.

### NG3: The line of a search that did not run keeps its words

The posted review names a search that did not run by its internal name, such as `RIPPLE`. The plain names of this proposal are better for that line too. But that change is about a different case, and it changes the text of other reviews. Thus one posted review can have "one part of the review" for a search that did not run and "the search" for one at the limit.

### NG4: No second search

deep-review does not start a search again because it was at the limit.

## Requirements

### R1: One entry for the run

When at least one search of the run is at the limit, the list of what the run did not examine has one entry more. It is the last one. The entry names each search at the limit, in the order in which the searches run. A run with no search at the limit shows what it shows today, byte for byte, except in `--stats`.

### R2: The count comes from the record

The count of a search is the number of candidates that the ledger has from it, before the deduplication. A candidate of the sweep also names an angle, and it counts for the sweep only. A search with no recorded answer has no count, and it is not at the limit. Thus the report of an older run has the entry too, and nobody must run a review again.

### R3: The report and its JSON form

The entry is in "Before you merge" and in "What the review covered", so the short form in the chat and the JSON form have it too. The words are in Table 1.

The sentence "Every review pass ran, and a verifier examined each candidate." stays when this entry is the only one (PD3).

### R4: The posted review, in its 2 forms and 2 languages

The entry is one item of "What this review did not examine". It names each search by what it looks for, with the words of Table 2. In `requests`, one sentence gives 3 names at most, because a sentence of this form has 25 words at most in English and 20 word units at most in Korean. For more searches, the sentence "There can be more: {names}." of Table 1 repeats in the same item, with the next names. The shortest form of each of the 2 forms names no search: `requests` gives the number of the searches, and `report` gives the label.

### R5: The writer

The writer is the worker that writes the text of the posted review. Its task has the entry in the list of what the review did not examine. The entry names each search with the words of Table 2. The task says that nobody knows if there are more candidates, and that the text must not say that the review missed one. When the entry is the only one, the list takes the place of the sentence of the task that the review has no gap.

### R6: The statistics

`report --stats` has one row for each of the 11 searches, with the number of candidates that the search returned. The row of a search at the limit says so. A search with no recorded answer has no number. The heading of the table is `Searches` and its first column is `Search`, in place of `Angles` and `Angle`, because the sweep has a row too.

Table 1. The words of the entry.

| Place | English | Korean |
|---|---|---|
| The report, one search | The review pass for this kind of problem returned 12 candidates, which is its limit. There can be more: {names}. | |
| The report, more searches | The review pass for each of these kinds of problem returned 12 candidates, which is its limit. There can be more: {names}. | |
| `requests`, one search | The search for this kind of problem reached its limit of 12 possible defects. There can be more: {names}. | 다음 종류의 문제를 찾는 탐색은 결함 후보를 한도인 12건까지 찾았습니다. 문제가 더 있을 수 있습니다: {names}. |
| `requests`, more searches | The search for each of these kinds of problem reached its limit of 12 possible defects. There can be more: {names}. | 다음 종류의 문제를 찾는 탐색은 각각 결함 후보를 한도인 12건까지 찾았습니다. 문제가 더 있을 수 있습니다: {names}. |
| `requests`, the shortest form | Kinds of problem for which the search reached its limit of possible defects, so there can be more: {n}. | 탐색이 결함 후보 한도에 도달해서 더 있을 수 있는 문제의 종류: {n}개. |
| `report`, the label | Searches that reached their limit of candidates, so there can be more | 후보 한도에 도달해서 문제가 더 있을 수 있는 탐색 |
| `report`, the second fact | Limit for each search: 12. | 탐색마다의 한도: 12. |

Table 2. What each search looks for, in the words of each surface.

| Search | English | Korean |
|---|---|---|
| `SCAN` | errors in changed lines | 바뀐 줄의 오류 |
| `REMOVALS` | behavior that the change removed | 변경으로 사라진 동작 |
| `RIPPLE` | effects on other code | 다른 코드에 미치는 영향 |
| `FOOTGUNS` | known pitfalls of the programming language | 프로그래밍 언어에서 흔한 실수 |
| `WRAPPERS` | errors in code that wraps other code | 다른 코드를 감싸는 코드의 오류 |
| `EFFICIENCY` | wasted time or memory | 시간이나 메모리의 낭비 |
| `DESIGN` | design problems | 설계 문제 |
| `DUPLICATION` | repeated or unneeded code | 중복되거나 필요 없는 코드 |
| `ALTITUDE` | changes that treat only a symptom | 증상만 고친 변경 |
| `CONVENTIONS` | code that breaks a repository rule | 저장소의 규칙을 어긴 코드 |
| The sweep | problems that the other searches missed | 다른 탐색이 놓친 문제 |

## Product decisions

### PD1: The entry is under the heading of what was not examined

The search did examine the change. But a candidate that it did not return got no verifier, so the review did not examine that candidate if there is one. The heading is also the place where a reader looks for the limits of a review. It already has lines that are not about a failure, such as the paths that the settings leave out.

Rejected: a line of its own beside that heading. It needs its own heading or an introduction, and that is more text in view for one line. The words of the entry say what happened, so the heading does not make the entry false.

### PD2: The entry changes no decision

The approval, the status of the review and "What needs you" stay as they are. [PD6 of the review that approves](2026-12-04-review-that-approves.requirements.md#pd6-the-minimum-conditions-do-not-include-2-conditions) already decided that what a review did not examine prevents no approval. The entry does not say that there is a defect, and nobody can act on it to remove it. It is in 4 of 10 recorded reviews. A condition of an approval that is false so often, for a reason that shows no defect, makes the approval useless.

An approving review shows the entry where it shows each other limit of the review. Thus a person who set the approving policy can see it.

### PD3: The sentence about the passes and the verifiers stays

With each other entry, the report gives the entries in place of the sentence. With this entry alone, both statements of the sentence are true. Without the sentence, a reader can think that a pass failed. So the report gives the sentence and then the entry. This is true for each form of the sentence, with the checks and without them.

"Gaps: none" in the form `report` goes, because a list with one item does not say that it is empty.

### PD4: No surface gives an internal name in this entry

Principle 6 of the vision note does not permit the name of a step where a plain word says the same. The author of a change can act on "design problems" and not on `DESIGN`. The report uses the same names, because the short form in the chat also goes to readers who did not run the review. An operator who wants the internal names has them in `--stats`.

Rejected: the names that the report has for its review passes, such as "altitude". They explain nothing to a new reader, and the list in "What the review covered" does not have the sweep.

The name of the sweep is "problems that the other searches missed", because its task asks only for candidates that no other search returned. The name says what the sweep looks for. It does not say that there is one more such problem, because the sentence says "can be".

Rejected: "problems of any kind" for the sweep. After a list of kinds, this name takes the meaning from the list, and a reader thinks that the whole review reached a limit.

### PD5: The entry gives no number of the missing candidates

No record has that number. A question to the search, such as "did you have more?", changes its prompt (NG1).

## Against the vision note

This section compares the proposal with [the vision note of 2026-12-23](../2026-12-23-vision.md).

### V1: Principle 8, say what was not examined

"A review that is the only gate must say where it is not a gate." A search at the limit is such a place, and no surface says it today.

### V2: Principle 5 and the first item of its list, the text in view

The entry adds one line to the text in view, and principle 8 requires it. A reader can act on it: look at the change for these kinds of problem, or ask for one more review. It is evidence, so it comes after the status, the core, the questions and the departures. Its length does not grow with the number of the findings.

### V3: Principle 6, easy to understand, with little context

The posted review names no worker and no step. Its line gives the kinds of problem, which is what a reader can look for.

### V4: Principle 13, the approval

Code still computes the approval from the conditions of today, and PD2 adds none.

## Risks

### RK1: A reader takes the entry for a missed defect

The words say "can be more", and the numbers of R6 let an operator see how near to the limit the other searches were. A reader can still take the line for more than it says.

### RK2: A line that is often there gets no attention

4 of 10 reviews have the line. It is short, it is not in the first part of a surface, and it asks for nothing.

### RK3: A later change of the limit

The record of a run does not have the limit. Each version of the event `candidates.recorded` of today permits 12 candidates, and this change compares each run with 12. A later change of the limit, to a higher or a lower number, needs a new version of the event. It must compare each search with the limit of the version that recorded it, or the wrong older runs get the entry.

### RK4: The text of the writer in a review from before this change

A review can be explained by an engine before this change and posted by an engine with it. The writer then did not know of the entry, and its text can say that the review examined everything. The entry is below that text and is correct.

### RK5: A body at its length limit leaves out one piece more

The entry makes a posted body longer by one line. A body that was almost at its length limit then leaves out one piece more, such as the recorded decision of one finding. It gives the command that shows this piece. This occurred in 1 of 244 posted bodies of the recorded reviews.

## Test strategy

### T1: Each surface

The tests give a run no search at the limit, one, several, and the sweep alone. They give it the entry with another entry beside it, and a sweep whose candidates name an angle that returned 11. They read the report, the brief, the chat form, the JSON, the task of the writer and `--stats`. They read the posted review in the 2 forms and the 2 languages, in the full body and in the shortest form. For the form `requests`, the check of the rules of the language reads the entry with the real names. It reads it for each single search, for the 5 searches of the largest recorded case, for the 3 searches with the longest names, and for all 11 searches. In the shortest form of `requests`, a test reads that the entry comes after each other gap.

The tests also read an approving review, a run in which one search failed, and a run of the first version of the event. `report` refuses a run that stopped before its sweep. For such a run, the tests read the functions that give the entry and the statistics.

### T2: The bytes of the other runs

A script renders each surface of the recorded reviews with the code before this change and with the code after it. The text of a review with no search at the limit must be the same, `--stats` aside. In each other review, only the entry can differ, with 3 effects of it. These are "Gaps: none" in the form `report`, the sentence of R5 in the task of the writer, and the pieces of RK5.

## Verification

Before the review of this change, `npm run check` and `npm run verify` passed: 5988 tests passed, 0 failed, and 13 run only on Windows. The fixes of the review add 1 test. The tests of this change are in `test/review/candidate-limit.test.ts`, and the added test, for the order in the shortest form of `requests`, is in `test/review/requests-gaps.test.ts`. To test the tests of the first file, 6 rules of the code were broken one at a time, such as the count by search. At least one of the tests failed each time.

For T2, a script rendered 68 recorded reviews with the code before this change and with the code after it. Of these reviews, 28 have a search at the limit. The script compared 573 texts: each surface of T1, with the full posted bodies. In the 40 other reviews, each text is the same, byte for byte, `--stats` aside. In the 28 reviews, each text has the entry, and only the differences that T2 permits. This comparison is also from before the review of this change, so it did not read what the fixes changed. These are the names of more than 3 searches in `requests`, the place of the entry in its shortest form, and the heading of the searches in `--stats`.

2 tasks of the writer are not in the comparison, because the clone no longer has the commits of these 2 reviews. The author keeps the recorded reviews and the script outside the repository.

No run with a model has used the new line in the task of the writer. Thus no check shows what a writer makes of it.
