# Product Requirements: A line comment that says first what a finding needs

[Technical design](2026-12-15-review-line-comments-need-first.design.md)

## Summary

deep-review reviews one change to a repository. The command `deep-review publish` posts the result on the pull request as one review. The review has a body and line comments for the fixes and questions that meet the rule of NG7. This proposal changes the form of a line comment. The body uses the same form in 2 other places, and this proposal changes them too. They are the findings under "Findings outside the diff" and the findings in the 2 folded lists.

The proposal changes no record of the ledger and no call to GitHub. In Korean, it also changes fixed words of the whole review, because a comment and the body read one table of words (R15).

The report [Readability and noise in `deep-review publish` reviews](../reports/2026-12-14-publish-review-readability.md) measured 5 posted reviews. It gives the work 3 tracks. Track 0 corrected the statements that did not agree, and it is merged ([the consistency fixes](2026-12-14-publish-review-consistency.md)). Track 1 changes the layout, and the author split it into 2 changes.

The first change of Track 1, for the body, is merged ([the review body that gives the status first](2026-12-15-review-body-status-first.requirements.md)). This proposal is the second one. Track 2 is later work.

After this change, a line comment starts with 2 lines. The first line names the finding and gives its severity, its decision and its title. The second line says what the finding needs from a person, with one fixed notice of the reason. A question shows its marks on each option, and it no longer repeats the notice of how to answer. The reason for a `PLAUSIBLE` verdict is in a fold. The fold of a fix says in its title that it holds the fix.

The proposal renders 6 recorded runs again with the renderer of `main`, which gives 111 line comments (see "Problem"). A prototype predicts the new form for each of them. A reader learns the decision of a finding after 24 to 59 characters, where the comment of before this change needs 165 to 294. The text in view of a comment goes from a median of 1,516 characters to 1,371.

In a fix with a `CONFIRMED` verdict, which is 72 of the 111 comments, the sentence of the action starts about 100 characters later. The second line of a fix is the reason (PD14). The proposal says so in "Metrics" and names what waits for Track 2.

The options of a question are cards, one for each option, and no longer a table. The author decided this on 2026-12-15, from renders of recorded comments at the widths of a comment on a diff (PD6). On the same day the author answered the 2 other open questions of this proposal (PD12, PD13). The author also decided the text of the second line of a fix (PD14) and the Korean words of the whole review (PD15).

## Problem

### The numbers of this proposal

The numbers below come from 6 recorded runs of deep-review on pull requests of this repository: #140, #144, #149, #150, #156 and #161. The proposal renders each run again with the renderer of `main`, in English. The 6 renders give 111 line comments: 25, 16, 6, 21, 34 and 9. They are the same, byte for byte, as the comments that the review body's proposal measured before its change. So that change kept its statement that it changes no line comment in English.

Of the 111 comments, 101 are of minor findings and 10 are of critical or major findings. By decision, 107 are fixes and 4 are questions. Of the 107 fixes, 2 are fixes against a written rule. By verdict, 74 are `CONFIRMED` and 37 are `PLAUSIBLE`, one of them `unverified`.

A count of characters is a count of the Markdown text. The count of unfolded characters leaves out each fold with its fold title. A link counts with its address, which a browser does not show. The author keeps the records of the runs outside the repository.

### A reader learns the decision on the third line

A comment starts with 3 lines. The first line is the name of the finding, such as "Finding 12". The second line is the title that the writer wrote. The third line is a line of 4 to 6 labeled values. The first 4 are the severity, the verdict, how the verifier checked it, and the decision. The other 2 apply only to some findings.

A reader must know 2 things to decide how to read a comment: how severe the finding is, and what deep-review does about it. Both are on the third line, after the title. In the 111 comments, the period after the decision is 165 to 294 characters from the start of the comment. The median is 217.

The third line also gives the same weight to each value. `Verdict: CONFIRMED` is true for 74 of the 111 comments, so most readers do not need it first. `Checked by: running it` is evidence, and a reader uses it only to check the verdict.

### A comment does not say what it needs from a person

The body has a status table. Its first cell counts the findings that wait on a person, and it says what each one needs. The 4 values are an answer, accept or reject, a choice to settle, and a new review. The short lines of the body give the same value for each finding.

A line comment does not give this value. A reader of a comment of a fix does not learn from the comment that nothing waits on a person. A reader of a question finds the status in a line of facts below the table of the options, as `Question status: not answered`. A reader of a fix against a written rule finds it below the text of the departure, as `Departure review: not reviewed, stands`.

### A question says the same thing in 3 places

A comment of a question has this order:

- the problem
- the label "What deep-review asks" with one sentence
- the label "The question" with the question
- the table of the options
- a line of facts
- the reason for the recommended option.

The sentence below "What deep-review asks" says what the question asks and which option deep-review recommends. The question directly below it says the first part again, in more words. The recommended option is in view 3 times: in that sentence, in the fact `Recommended option`, and in the reason of the writer. In the 4 recorded questions, the sentence is 156 to 268 characters.

The marks of an option are not on the option. The table has a column "Edits the code". The line of facts below the table gives the recommended option and the option that stands until an answer, as 2 numbers. A reader looks from the numbers back to the rows.

When the verdict is `PLAUSIBLE`, the reason is a paragraph between the problem and the question. In the 37 comments with this verdict, it has a median of 280 characters and a maximum of 468. In the 2 recorded questions with this verdict, the question starts 1,514 and 1,744 characters after the start of the comment.

### Each open question repeats a notice that the body gives

The text of an open question ends with a fixed notice of 184 characters and the command. The notice says who answers, on which machine, and that deep-review does not read a reply on the pull request yet. An open fix against a written rule ends with a notice of the same kind.

The review body's change added a new notice of how to answer in "What needs a person". It kept the earlier notice in the text of each finding, because the 2 changes stay apart. So one review now shows 2 wordings for the same instruction. The body's proposal names this as its risk RK3 and says that this change removes the earlier notice.

### The fold of a fix does not say that it holds the fix

A comment of a fix shows one sentence under the label "What deep-review would do". The writer's text of the fix in full is in a fold. The fold title is "The decision as deep-review recorded it". The title names the second part of the fold and not the first part. A reader who wants the fix in the writer's words does not know that the fold holds it.

### A line comment links to the line that it is on

A comment of a minor finding ends with a line "Referenced code" that links to one line of one file. That line is the line of the comment itself. GitHub shows the comment directly below that line. The line is 141 to 229 characters of Markdown, and its link leads to where the reader already is. It is in 101 of the 111 comments.

### A finding left as is does not say that it has no line comment

The body lists the findings that deep-review leaves as is in a fold. Each one names a file and a line. A reader who looks for a comment on that line finds none, because deep-review puts no comment on a finding that it leaves. Nothing in the fold says so. This is [issue #166](https://github.com/josephjang/deep-review/issues/166).

### The Korean line of facts is a chain of labels

The report names the lines of 4 to 6 labeled values as hard to read in Korean. An example is `심각도: minor. 판정: CONFIRMED. 확인 방법: 실행해 재현함. 결정: 고칠 것.`. The review body's proposal replaced such lines in the body, and its R18 left the line of facts of a finding to this change.

### The Korean words of a review do not read as natural Korean

On 2026-12-15 the author read recorded comments in Korean, in the form of before this change and in the new form. The author named the Korean marks of an option as unnatural. The author named the word `답` as not clear, and gave other words for the decisions.

The Korean table also has 2 words for one decision. The status table says `작성자에게 물을 것` and `그대로 둘 것`. The line of facts of a finding says `작성자에게 물음` and `그대로 둠`. The word `답` is one syllable, and it is also the first syllable of `답글`, the word for a reply on the pull request.

## Goals

A reader of one comment learns 3 things from its first 2 lines. They are the severity of the finding, what deep-review does about it, and what it needs from a person. Each value of a question is in one place, on the option that it describes. The instruction of how to answer is in the body one time, and a comment points to it. A fold title says what the fold holds. No fact of the run leaves the comment and its folds without a reason that this proposal names.

No fixed notice of a comment requires that its reader knows the fix pass. In Korean, one term has one word in the whole review.

## Non-Goals

### NG1: The length of a text of the writer

This proposal cuts no text of the writer and changes no guide of length. The title of a finding has a median of 118 characters, and the writer's text is more than half of a comment. Track 2 of the report holds the guides of length for the title and for the problem.

### NG2: A setting that posts no comment for a minor finding

The 6 reviews post 6 to 34 comments each, and 101 of the 111 are of minor findings. A setting that posts no line comment for a minor finding is a policy of threads. It belongs to Track 2.

### NG3: The links to threads and the replies

A comment does not link to the thread of another comment, and deep-review does not read a reply. Both belong to later work. This proposal keeps the statement that deep-review does not read a reply yet.

### NG4: The ledger and the calls to GitHub

No event of the ledger changes, and no call to GitHub changes. The design names what it checked. The marker on the last line of a comment does not change, so `publish` still matches each posted comment to its finding.

### NG5: A posted review

deep-review never edits a posted review. A review that is on a pull request keeps the form of before this change.

### NG6: The other parts of the body

In English, the status table, the core, "What needs a person", the index of the findings and the other sections do not change. This proposal changes 3 things in the body:

- the block of a finding under "Findings outside the diff"
- the block of a finding in the 2 folded lists
- one notice at the top of each of the 2 lists.

In Korean, fixed words of each part of the body change too (R15). The layout of those parts does not change.

### NG7: Where a finding goes

The rule that gives a finding its place does not change. For a line comment, the demand as decided must ask for the finding's own fix or an answer. The line must also be on the diff. A setting can leave a finding even when the decider gave a fix or a question. A later origin or answer can change what the finding needs, but its place stays the same (R13).

### NG8: The prompts

This proposal changes no sentence of a prompt. The guide of the writer describes no part of a line comment that this proposal changes. The form of each answer of a worker does not change.

### NG9: The report on the machine

The report that `deep-review report` prints on the machine of the person who ran the review does not change.

## Requirements

### R1: The first line names the finding and gives its severity, its decision and its title

The first line of a comment is one line in bold. It holds the name of the finding, then values in parentheses, then a colon and the title of the writer.

The values in parentheses have this order: the severity, the decision, then the marks of the verdict. The marks are `PLAUSIBLE` when that is the verdict, and `unverified` when no verifier examined the finding. The decision is one of the 4 values of before this change: fix, fix against a written rule, ask the author, leave as is. The values have no labels, because each value is from a closed list that names itself.

```markdown
**Finding 12 (minor, fix): A local clone whose config writes true or false as `yes`, `1`, `no` or `0` is misread as not bare or as partial**
**Finding 17 (minor, fix, PLAUSIBLE): When two earlier judgments share a timestamp at the cut of 50, the newer one can be dropped and the person asked again**
**Finding 10 (minor, ask the author): After deep-review has fixed findings, the risk still reads as if it described the fixed code**
```

The line does not name the verdict `CONFIRMED`. It is the verdict of most findings, and the line of the verdict (R10) names it in each comment. So a comment with no verdict on its first line has the verdict `CONFIRMED`.

A finding can have no title of the writer. Then the first line holds the name and the parentheses. The recorded words of the ranking follow the need and the line of the place, under their own label. This keeps the need on the second line even when the ranking gives a long summary. The shortest form omits the summary (R14).

### R2: The second line says what the finding needs from a person

The second line starts with the label "Needs from a person" and one of 5 values. The values are nothing, an answer, accept or reject, a choice to settle, and a new review. One fixed notice of the reason follows, of one or 2 sentences (R3). Then the facts of what a person did follow as labeled values, when they apply.

```markdown
Needs from a person: nothing. deep-review decided this fix, but this branch does not change by itself. The person who ran the review applies the fix, or the author makes it.
Needs from a person: an answer. The question is not answered.
Needs from a person: nothing. A person answered the question, and the answer changes the code. Answered on: 2026-12-09T09:45:14.338Z. Current status: to fix.
```

The value comes from the helper that the review body's change added (its R17). The helper reads the demand as it stands. So the value follows an answer or an origin that a person recorded after the writer wrote. The status table, the short lines and the second line use one helper, so they cannot disagree.

A person can accept or reject a departure and still have a separate choice to settle. Then the notice explains the choice. The fact "Departure review" gives the result, `accepted` or `rejected, so the fix follows the rule`, immediately before "Answered on" (PD16). In Korean, the result is `규칙 예외 검토: 수락함.` or `규칙 예외 검토: 거부함, 수정은 규칙을 따름.` If the notice already gives the result, the line does not repeat it.

"Answered on" gives the time of the answer for each answered question and each reviewed departure. The facts of a finding left as is follow when they apply (R13). "Current status" comes last, only when an answer or an origin of a person changed the status of the finding.

### R3: The notice of the reason comes from a closed table

Code writes no sentence. The text on the second line is a fixed notice from a closed table of 13 entries, and code joins no value into it. An entry is one sentence, and 2 entries have a second sentence. The key of an entry is the need and, for the value "nothing", the reason of the demand as it stands. Table 1 gives each entry in English. The design gives the Korean entries and the exact key of each one.

| Need | When | The fixed notice |
|---|---|---|
| nothing | deep-review decided to fix the finding | deep-review decided this fix, but this branch does not change by itself. The person who ran the review applies the fix, or the author makes it. |
| nothing | a person accepted the fix against a written rule | A person accepted this fix against a written rule. |
| nothing | a person rejected the fix against a written rule | A person rejected this fix against a written rule, so the fix follows the rule. |
| nothing | a person chose an option that edits the code | A person answered the question, and the answer changes the code. |
| nothing | a person chose an option that edits no code | A person answered the question, and the answer changes no code. |
| nothing | a setting leaves the finding | A setting leaves this finding. |
| nothing | deep-review leaves the finding | deep-review leaves this finding as is. |
| nothing | the fix of another finding removes it | The fix of another finding removes this finding. |
| nothing | the run has no decision for it | This run recorded no decision for this finding. |
| an answer | the question has no answer | The question is not answered. |
| accept or reject | no person reviewed the fix against a written rule | No person reviewed this fix against a written rule. Until a person does, the fix stands as decided. |
| a choice to settle | a choice of a verifier is not settled | A verifier left a choice to the author, and deep-review did not settle it. |
| a new review | an origin of a person contradicts the decision | A person recorded an origin that contradicts the decision of deep-review. |

Table 1. The fixed notices of the second line.

The author decided on one fixed notice for each of the 5 values. The value "nothing" needs more than one. Its reason is different for a fix, for an answered question and for a finding that a setting leaves. One notice for all of them says nothing about the finding. So the table has 9 entries for "nothing" and one for each other value (PD3).

Each entry states what the record of the run holds, and the entry of a fix also states how a fix reaches the branch. No entry names the fix pass, and no entry says that deep-review changes the branch. A reader of a comment can be an author who does not know the fix pass. That author can also intend to make the fix by hand. So the entry of a fix says that the branch does not change by itself, and it names the 2 persons who can act (PD14). The body has a notice of what happens next, which gives the command that applies the fixes.

A line comment and a finding under "Findings outside the diff" use 9 of the 13 entries. The other 4 apply only to a finding in one of the 2 folded lists (R13). Three of them are for a finding that deep-review leaves, that another fix removes, or that has no decision. The fourth is the entry for a new review. A new review applies only to a finding that deep-review left as is, and such a finding has no line comment (NG7).

### R4: The line of the place follows the second line when it has something to say

A line comment is on the line of its finding, so it gives no link to that line (R11). A finding in the body has no such place. So the line of the place gives 2 facts when they apply. The first is the link to the line of the finding, under the label "Referenced code". The second is the note of the line, under the label "Its line".

In a line comment, the line of the place holds only the note. It shows only when the comment is on a line that the pull request did not change. That is 7 of the 111 comments. In a block of the body, it holds the link and the note. A finding with no place in the repository gets only the note that says so.

```markdown
Its line: not changed by this pull request.
Referenced code: [`src/review/pull-request-form.ts:1625`](https://github.com/<owner>/<repository>/blob/<head>/src/review/pull-request-form.ts#L1625). Its line: not changed by this pull request.
```

### R5: The text of a fix keeps its order

After the first lines, the text of a fix has the order of before this change:

- the notice of a finding that the writer did not explain
- the problem in the writer's words
- the diagram, for a critical or major finding
- the sentence of the action under the label "What deep-review would do"
- the steps that settled its choices.

For a fix against a written rule, the text of the departure follows under its label. The separate line about the review of the departure leaves. The second line gives the result and time of a review, even when a choice remains (R2). Until a person reviews it, the 2 commands follow, to accept and to reject (R8).

The reason for a `PLAUSIBLE` verdict leaves its place between the problem and the action. It goes to a fold after the decision (R10). The notices of an origin that a person recorded keep their place and their text.

### R6: The text of a question has no sentence above the question

The label "What deep-review asks" and its sentence leave the text of a question. The text then has this order:

- the problem
- the label "The question" with the question of the writer
- the options (R7)
- the reason for the recommended option
- the command, until a person answers the question (R8).

When the writer gave a sentence of the action, the question's item in "What needs a person" shows it. Without that sentence, the item gives the recorded question.

There are 2 exceptions. A later correction of the origin can make a setting leave a finding that had a question. The review no longer asks the question, so it omits the writer's request everywhere. The record still gives the original question and options when it fits. The shortest body also omits each question's item to fit the limit of GitHub. Neither exception changes the record of the run.

The line of facts below the options leaves. Its values go to these places:

- `Recommended option` and `Option that stands until an answer` become marks on the options (R7).
- `Edits the code` becomes a mark on each option (R7).
- `Question status` becomes the value and the fixed notice of the second line (R2).
- `Answered with option` becomes a mark on the option that the person chose (R7).
- `Answered on` goes to the second line (R2).

The item of the question in "What needs a person" keeps its line of facts, because it does not show the options.

### R7: Each option carries its own marks

Each option of a question shows its number in bold and, after it in parentheses, its marks. A mark is one of a closed list, in this order:

- "recommended", for the option that deep-review recommends
- "stands until an answer", for the option that applies until a person answers the question
- "chosen by a person", for the option of an answer
- "edits the code" or "no edit of the code".

The mark "stands until an answer" shows only for an open question. The mark "chosen by a person" shows only after an answer. Each option has one of the last 2 marks.

The options are cards, one card for each option. A card is the bold line of the option with its marks, then a list of 3 items. The labels of the items are the labels of 3 columns of the table of before this change.

```markdown
**Option 1** (recommended, edits the code)
- What it means: The risk is marked: [...]
- What it costs: Every reader of a run with fixes reads a few more words at the top, [...]
- The rule from then on: Once a fix or an answer was applied, [...]

**Option 2** (stands until an answer, no edit of the code)
- What it means: The risk stays unmarked, [...]
- What it costs: After a run with fixes, a reader can take a reason, [...]
- The rule from then on: Only the description of the change is marked [...]
```

Before this change the options were a table of 5 columns. The column "Edits the code" leaves, because the mark gives its value. The cards keep these things of the table:

- each text of the writer for an option
- the 3 labels
- the numbers and the order of the options
- the place of the options, between the question and the reason.

A card cuts no text. A question that the writer did not restate shows the recorded words of the decider under their label, as before this change.

The options have one form, and no setting selects a form. PD6 gives the reason for the cards and the measures that the author read.

### R8: A comment gives the command and points to the body for how to answer

The text of an open question ends with one line: the command as a fact, then one fixed notice. The earlier notice leaves. An open fix against a written rule ends with its 2 commands and the same notice.

```markdown
Command: `deep-review answer --run 096d289a --finding 10 --option <k>`. deep-review does not read a reply to this comment yet. "What needs a person" in the body of this review says how to answer.
```

The notice has 2 statements. The first one prevents a wrong action: a reader who replies to the comment gets no effect, and nothing else tells that reader so. The second one names the one place that says how to answer. A block of the body has its own wording of the notice, which says "on this pull request" and "above".

A reader of the comment alone still learns 4 things:

- that the finding needs an answer (R2)
- which option stands until an answer (R7)
- the exact command, with the run and the number of the finding
- that a reply has no effect.

That reader does not learn from the comment who runs the command, on which machine, and when the fix pass applies the answer. The notice in "What needs a person" says each of them, one step away.

The earlier notice of an open fix against a written rule said one more thing. It said that `--fix` makes the fix as decided unless a person rejects it first. The second line now says that the fix stands as decided until a person reviews it (R3).

A question with an answer and a reviewed fix against a written rule show no command and no notice, as before this change.

### R9: The fold of the decision has a title that says what it holds

The fold after the decision keeps its 3 parts. The first is the notice of the record. The other 2 are the writer's text of the fix in full and the recorded words of the decider. Its title follows its content. Table 2 gives the 4 titles.

The notice of the record gets new words, because it named the fix pass (PD14). The first line below is the notice of before this change, and the second line is the new one. The same notice is above each record in a block of the body, and it changes there too.

```markdown
These are the words an answer and the fix pass apply.
These are the words that deep-review recorded. An answer and a fix by deep-review apply them.
```

| The fold holds | Fold title |
|---|---|
| the writer's text of the fix, and the recorded decision | The fix in full, and the decision as deep-review recorded it |
| the recorded options and the grounds of a question | The options and the grounds as deep-review recorded them |
| the recorded decision alone | The decision as deep-review recorded it |
| the writer's text of the fix alone, because the record does not fit | The fix in full, in the writer's words |

Table 2. The titles of the fold of the decision.

The third title and the fourth title are the titles of before this change. The first 2 are new. So a reader of the sentence of the action sees, directly below it, a fold that names the fix in full.

### R10: The verdict and its evidence come after the decision

After the fold of the decision, one line gives the verdict and how the verifier checked it, as 2 labeled values. The line is in view in each comment and each block, and it always names the verdict.

```markdown
Verdict: CONFIRMED. Checked by: running it.
Verdict: PLAUSIBLE. Checked by: tracing the code.
```

The reason for a `PLAUSIBLE` verdict follows in a fold. The fold title is "Why it is not CONFIRMED", then the kind that the verifier gave as a value: a fact not settled, or a choice that remains. The fold holds the writer's text of the reason, or the recorded words of the verifier under their label.

```markdown
<details><summary>Why it is not CONFIRMED: a fact not settled</summary>

The verifier could not show that two `deep-review answer` processes, for different runs of one pull request, can record judgments in the same millisecond while more than 50 judgments exist. [...]

</details>
```

A fold holds only a text of a worker. Two cases have a fixed notice in place of such a text. They are a finding that no verifier examined, and a verdict that an older run recorded with no reason. In both cases the notice is in view on the line of the verdict, and the comment has no such fold.

For a critical or major finding, the fold "How the verifier checked it" follows, as before this change. The reason for a `PLAUSIBLE` verdict is in a fold for a fix and for a question (PD13).

### R11: A line comment does not link to its own line

The line "Referenced code" that links to the line of the finding itself leaves a line comment. A critical or major finding keeps the list of the cases that the writer cites, after the folds of R10. Each case has its link and its sentence. A finding in the body gets the link to its line in the line of the place (R4).

### R12: A finding that the body prints in full has the same form under a heading

A finding under "Findings outside the diff" has the form of a line comment, with 3 differences. Its first line is a heading, one level below the heading of the section. Its line of the place holds the link to the code (R4). Its notice of how to answer has the wording for the body (R8).

```markdown
#### Finding 4 (minor, fix): A minor finding that a later origin or answer set aside still reads as work to do in the minor table, while the summary says nothing needs to change

Needs from a person: nothing. deep-review decided this fix, but this branch does not change by itself. The person who ran the review applies the fix, or the author makes it.

Referenced code: [`src/review/pull-request-form.ts:1625`](https://github.com/<owner>/<repository>/blob/<head>/src/review/pull-request-form.ts#L1625). Its line: not changed by this pull request.
```

The anchor of the finding stays above the heading, so each link of the index still leads to it. Before this change the heading held only the name of the finding, and the title was a bold line below it.

### R13: The 2 folded lists say that their findings have no line comment, and their findings start with the same 2 lines

The fold of the findings left as is and the fold of the findings for a later change each start with one fixed notice. This is the answer to issue #166. The notice is true for each finding of both lists. The demand as decided put the finding in the list (NG7). The demand as it stands gives the need on the second line.

```markdown
deep-review puts a line comment only on a finding that it fixes or asks about. No finding of this list has a line comment.
```

The block of a finding in these lists starts with the first line (R1), the second line (R2) and the line of the place (R4). For a decision to leave a finding, the second line gives the reason from the closed list. If another finding supersedes it, that finding follows under its label.

```markdown
**Finding 3 (minor, leave as is): <title>**

Needs from a person: nothing. deep-review leaves this finding as is. Reason: outside the change and not a regression.
```

A setting can leave a question or a fix. If a correction of the origin brings it back, the same block gives the details (PD17). In English the label of the original reason reads `**Why deep-review originally left it.**`. The notices of the setting and the correction come before the details. For an ordinary fix, show the full recorded approach once. The reader opens no second fold.

For a question, give the question and each option with its meaning, cost, rule and marks (R6, R7). For a departure, give the rule, its source, the fact against it and the proposed fix. Give the command for the question or both commands for the departure, with the notice for a block of the body (R8). Use the recorded words even when the writer gave no text for the list.

If a person already answered, give the details with the answer and no command. If the setting still leaves the finding, keep the record as before and ask for nothing about the question or departure. The details stay with the block even if its separate record does not fit. The existing order can still omit the entire block.

The line of the verdict (R10) follows the steps that settled the choices. Only for a question that returns with a `PLAUSIBLE` verdict, give the kind and the verifier's recorded reason directly below that line when available. Keep them after an answer and when the separate decision record does not fit. The list itself is already a fold. The author decided that these blocks start with the same lines as a comment (PD12).

### R14: A comment that is too long keeps the first 2 lines

A comment over the limit of length loses its pieces in the order of before this change. First it loses the record of its decision. Then it takes its shortest form. This proposal adds no piece and changes no step of that order.

The shortest form of a comment starts with 4 lines. They are the first line with no title, the second line, the line of the place when it applies, and the line of the verdict. The notice that the text does not fit follows, with the command that prints the finding. Then each choice that no one settled follows. If the comment still exceeds the limit, those choices leave together, as before this change. The first line has no title, because the form must fit whatever the length of a text of the writer.

### R15: The Korean words

Each new line, label, mark, notice and fold title of this proposal has a Korean entry. The design gives the table of each entry in both languages. The 13 entries of Table 1 have 13 Korean entries, and no code joins a Korean particle to a value.

The first line in Korean gives the severity and the decision without labels. The second line starts with one labeled need and one fixed notice. The line of the place and the line of the verdict each have at most 2 labeled values. These lines replace the old line of 4 to 6 facts in a comment and in a block of the body. This closes what R18 of the review body's proposal left to this change.

The limit on labels does not apply to records or notices of a setting. The second line also gives each applicable fact of R2 and R13. For example, a superseded finding gives the need, the reason and a reference to the finding whose fix removes it.

```markdown
**지적 사항 12 (minor, 수정 필요): <제목>**

엔지니어가 할 일: 없음. deep-review가 수정하기로 결정했지만, 브랜치가 자동으로 바뀌지는 않습니다. 리뷰를 실행한 사람이 수정을 적용하거나 작성자가 직접 수정하면 됩니다.
```

In Korean, one term has one word in the whole review. The author decided the words of Table 3 on 2026-12-15 (PD15). A comment and the body read one table of words. So the Korean words of the body change with the words of a comment. The parts are the status table, "What needs a person", the index, the 2 folded lists, the approval block and the fold "About this review". The design gives each entry that changes.

| Term | Korean before this change | Korean after this change |
|---|---|---|
| the label of the second line, "Needs from a person" | no entry | `엔지니어가 할 일` |
| the heading "What needs a person" | `사람이 해야 할 일` | `엔지니어가 할 일` |
| the cell "Waiting on a person" of the status table | `사람을 기다림` | `엔지니어를 기다림` |
| the heading "Where a person should look" | `사람이 살펴볼 곳` | `엔지니어가 살펴볼 곳` |
| the decision "fix" | `고칠 것` | `수정 필요` |
| the decision "fix against a written rule" | `명문화된 규칙과 다르게 고칠 것` | `수정 필요, 규칙 예외` |
| the decision "ask the author" | `작성자에게 물음`, and `작성자에게 물을 것` in the status table | `질문` |
| the decision "leave as is" | `그대로 둠`, and `그대로 둘 것` in the status table | `수정 불필요` |
| the status "fixed" | `고침` | `수정됨` |
| the status "to fix" | `고칠 예정` | `수정 예정` |
| a fix against a written rule, as a noun | `명문화된 규칙과 다른 수정` | `규칙 예외 수정` |
| the need "an answer", and each other use of the word for an answer | `답`, and the verb `답하다` | `답변`, and the verb `답변하다` |
| a question with no answer | `답하지 않음` | `미답변` |
| the need "accept or reject" | `받아들이거나 거부` | `수락 또는 거부` |
| the recommended option | `권하는 선택지` | `권장 선택지` |
| the 3 items of an option | `뜻`, `대가`, `그 뒤로 따를 규칙` | `의미`, `비용`, `이후 규칙` |
| an option that edits the code, and one that does not | `코드를 고침`, `코드를 그대로 둠` | `코드 수정`, `코드 변경 없음` |

Table 3. The Korean words that change in the whole review.

The cost of an option has the label `비용` on the card and in the record of the decision. The 2 places read different entries of the table of words.

The word `엔지니어` names the person whom the review asks to act. It is in the label of the second line and in the entries of Table 1. It is also in the headings and labels of the body that name that person. The phrase `이 리뷰를 실행한 사람`, for the person who ran the review, keeps its words. The word `답글`, for a reply on the pull request, keeps its word. The status "left as is" keeps `그대로 둠`, and only the decision becomes `수정 불필요`.

Other Korean sentences of the body say `사람` for a person who recorded a grade, an origin or an answer. They keep that word (PD15). One English notice of the body changes, which is the notice of the record (R9).

### R16: The README

The README describes a line comment part by part, in one paragraph. It gets the new order of A1. Its sentence on the earlier notice changes: it says that the text of a finding gives the command and points to "What needs a person". Its words on a question name one card for each option with its marks, and no table of the options.

Three more statements of the README change. The item on the findings outside the diff says that each one has a heading with its severity, its decision and its title. The item on the 2 folded lists names their notice and the first 2 lines of each block. It explains where to find the details when a question or a departure returns. The sentence on a comment that is too long names the lines of its shortest form. The README describes the review in English and quotes no Korean word of R15, so R15 changes no sentence of it.

### R17: The acceptance runs

Real runs accept the change, as principle 12 of the vision note requires. The design gives the test strategy. The acceptance has 4 parts:

- The acceptance renders the 6 recorded runs again with the new renderer. It measures the metrics M1 to M5 on the 111 comments, and it makes the test of M6.
- A person reads questions in the new form on GitHub, in the split view. The steps follow below.
- deep-review reviews the pull request of this change, in English, and posts the review. A person reads its comments on GitHub in the tab "Files changed".
- deep-review reviews the same pull request in Korean, and `publish --dry-run` prints the review. The author reads the Korean comments and the Korean body, because the Korean words of the body change too (R15).

The read of the questions checks the decision for the cards in GitHub's own rendering, because the author decided from renders with estimated widths (PD6). The acceptance renders 5 questions with the new renderer. Four are the recorded questions of the runs on #140, #144, #156 and #161. They have 2 or 3 options, and each text of an option is 94 to 176 characters.

The fifth question is the largest case, which the acceptance writes: 4 options, each with 3 texts of 400 characters. The ledger permits 4 options at most and 400 characters for each recorded text of an option. The guide of the writer gives about 400 characters for each text.

A script posts the 5 texts as line comments of one review, on a pull request of a test repository. A person reads them in the tab "Files changed", in the split view. The person reads them in a browser window of 1,280 pixels and again of 1,024 pixels. For each text and each width, the person records 3 values:

- the width of the box of the comment
- the number of lines of the longest item of a card
- if the options need a horizontal scroll.

The target is no horizontal scroll, and no item of a recorded question over 12 lines. The author confirmed this target on 2026-12-15. If the read misses the target, the author reads the record and decides before the merge.

For the real review, a person makes these 6 checks and records the result:

- The first 2 lines of each comment agree with the short line of the same finding in the body.
- Each fold opens on GitHub, and its title says what it holds.
- A comment of a `PLAUSIBLE` finding shows the verdict on its first line and the kind of the reason in a fold title.
- A question, if the review has one, shows the marks on its options, and its command is on one line.
- Each block under "Findings outside the diff" has a heading that the index links to.
- Each of the 2 folded lists starts with its notice.

The review of this change can hold no question and no fix against a written rule. Then the read on the test repository is the only real post of a question. The tests of the form give the open fix against a written rule. The record of the acceptance says so.

## Examples from recorded runs

Each example gives a text of a recorded run 2 times. The first is the text that the renderer of `main` gives. The second is the same text in the new form, as the prototype predicts it.

The mark `[...]` shows where this document cuts a text of a worker. A fold shows only its title. This document shortens the address of each link.

### E1: A minor fix, Finding 12 of the run on #156

Before this change, 2,696 characters:

```markdown
**Finding 12**

**A local clone whose config writes true or false as `yes`, `1`, `no` or `0` is misread as not bare or as partial**

Severity: minor. Verdict: CONFIRMED. Checked by: running it. Decision: fix.

**What goes wrong.** Git accepts several spellings of true and false in its config: `true`, `yes`, `on` and `1`, and `false`, `no`, `off` and `0`. [...]

A bare clone written as `bare = yes` is therefore read as not bare. [...]

**What deep-review would do.** deep-review would read `core.bare` and `remote.*.promisor` by git's own rules for true and false.

<details><summary>The decision as deep-review recorded it</summary> [...] </details>

Referenced code: [`src/related/clones.ts:148`](https://github.com/<owner>/<repository>/blob/<head>/src/related/clones.ts#L148).

<sub>Finding: `FOOTGUNS-9`. Run: `81a3a838`.</sub>
```

After this change, 2,744 characters:

```markdown
**Finding 12 (minor, fix): A local clone whose config writes true or false as `yes`, `1`, `no` or `0` is misread as not bare or as partial**

Needs from a person: nothing. deep-review decided this fix, but this branch does not change by itself. The person who ran the review applies the fix, or the author makes it.

**What goes wrong.** Git accepts several spellings of true and false in its config: `true`, `yes`, `on` and `1`, and `false`, `no`, `off` and `0`. [...]

A bare clone written as `bare = yes` is therefore read as not bare. [...]

**What deep-review would do.** deep-review would read `core.bare` and `remote.*.promisor` by git's own rules for true and false.

<details><summary>The fix in full, and the decision as deep-review recorded it</summary> [...] </details>

Verdict: CONFIRMED. Checked by: running it.

<sub>Finding: `FOOTGUNS-9`. Run: `81a3a838`.</sub>
```

### E2: A major fix, Finding 3 of the run on #156

Before this change, 4,023 characters:

```markdown
**Finding 3**

**A password written in an `ssh://` remote of the reviewed clone is passed to git on its command line, where the process list shows it**

Severity: major. Verdict: CONFIRMED. Checked by: running it. Decision: fix.

**What goes wrong.** To reach a related repository, the engine copies the form of a remote of the clone under review on the same host. [...]

**What deep-review would do.** deep-review would keep only the text before the first colon as the SSH user, so the address passed to git carries `deploy` and never the password.

<details><summary>The decision as deep-review recorded it</summary> [...] </details>

<details><summary>How the verifier checked it</summary> [...] </details>

Referenced code:
- [`src/related/identity.ts:219`](https://github.com/<owner>/<repository>/blob/<head>/src/related/identity.ts#L219) The address pattern's user group admits a colon, [...]

<sub>Finding: `FOOTGUNS-7`. Run: `81a3a838`.</sub>
```

After this change, 4,236 characters:

```markdown
**Finding 3 (major, fix): A password written in an `ssh://` remote of the reviewed clone is passed to git on its command line, where the process list shows it**

Needs from a person: nothing. deep-review decided this fix, but this branch does not change by itself. The person who ran the review applies the fix, or the author makes it.

**What goes wrong.** To reach a related repository, the engine copies the form of a remote of the clone under review on the same host. [...]

**What deep-review would do.** deep-review would keep only the text before the first colon as the SSH user, so the address passed to git carries `deploy` and never the password.

<details><summary>The fix in full, and the decision as deep-review recorded it</summary> [...] </details>

Verdict: CONFIRMED. Checked by: running it.

<details><summary>How the verifier checked it</summary> [...] </details>

Referenced code:
- [`src/related/identity.ts:219`](https://github.com/<owner>/<repository>/blob/<head>/src/related/identity.ts#L219) The address pattern's user group admits a colon, [...]

<sub>Finding: `FOOTGUNS-7`. Run: `81a3a838`.</sub>
```

This comment is 213 characters longer. It has no link to its own line to lose. It gains the second line in view, and 40 characters of the notice of the record in its fold.

### E3: An open question, Finding 10 of the run on #140

Before this change, 5,074 characters, of which 3,489 are in view:

```markdown
**Finding 10**

**After deep-review has fixed findings, the risk still reads as if it described the fixed code**

Severity: minor. Verdict: CONFIRMED. Checked by: running it. Decision: ask the author.

**What goes wrong.** deep-review can review a change and then fix what it found. [...]

**What deep-review asks.** deep-review asks whether the risk should say that it was graded before the fixes, and recommends marking it in the report, the short form and the JSON form.

**The question.** Once deep-review has fixed some findings, should the risk say that it was graded before those fixes, as the description of the change above it does? [...]

| Option | What it means | What it costs | The rule from then on | Edits the code |
|---|---|---|---|---|
| 1 | The risk is marked: [...] | Every reader of a run with fixes [...] | Once a fix or an answer was applied, [...] | yes |
| 2 | The risk stays unmarked, [...] | After a run with fixes, a reader can take a reason, [...] | Only the description of the change is marked [...] | no |

Recommended option: 1. Option that stands until an answer: 2. Edits the code: no. Question status: not answered.

**Why deep-review recommends it.** deep-review recommends option 1, which costs a few words in a run with fixes and one more JSON field. [...]

The person who ran the review answers on the machine that holds the run, with the command below, and the fix pass then applies the answer. A reply on this pull request is not read yet. Command: `deep-review answer --run 096d289a --finding 10 --option <k>`.

<details><summary>The decision as deep-review recorded it</summary> [...] </details>

Referenced code: [`src/review/brief.ts:921`](https://github.com/<owner>/<repository>/blob/<head>/src/review/brief.ts#L921).

<sub>Finding: `SCAN-4`. Run: `096d289a`.</sub>
```

After this change, 4,730 characters, of which 3,088 are in view:

```markdown
**Finding 10 (minor, ask the author): After deep-review has fixed findings, the risk still reads as if it described the fixed code**

Needs from a person: an answer. The question is not answered.

**What goes wrong.** deep-review can review a change and then fix what it found. [...]

**The question.** Once deep-review has fixed some findings, should the risk say that it was graded before those fixes, as the description of the change above it does? [...]

**Option 1** (recommended, edits the code)
- What it means: The risk is marked: [...]
- What it costs: Every reader of a run with fixes [...]
- The rule from then on: Once a fix or an answer was applied, [...]

**Option 2** (stands until an answer, no edit of the code)
- What it means: The risk stays unmarked, [...]
- What it costs: After a run with fixes, a reader can take a reason, [...]
- The rule from then on: Only the description of the change is marked [...]

**Why deep-review recommends it.** deep-review recommends option 1, which costs a few words in a run with fixes and one more JSON field. [...]

Command: `deep-review answer --run 096d289a --finding 10 --option <k>`. deep-review does not read a reply to this comment yet. "What needs a person" in the body of this review says how to answer.

<details><summary>The options and the grounds as deep-review recorded them</summary> [...] </details>

Verdict: CONFIRMED. Checked by: running it.

<sub>Finding: `SCAN-4`. Run: `096d289a`.</sub>
```

### E4: An answered question with a `PLAUSIBLE` verdict, Finding 31 of the run on #156

Before this change, 5,045 characters, of which 3,592 are in view. The question starts 1,514 characters after the start of the comment.

```markdown
**Finding 31**

**A dry-run replay changes related trees in an output folder that another replay may be using, without locking that folder**

Severity: minor. Verdict: PLAUSIBLE. Checked by: tracing the code. Decision: ask the author. Current status: to fix.

**What goes wrong.** `--dry-run` of a verifier replay used to write prompt files only. [...]

**Why it is not CONFIRMED.** Nobody ran the two replays at once. [...] Why PLAUSIBLE: a fact not settled.

**What deep-review asks.** deep-review asks whether a dry-run replay should lock its output folder while it makes the related trees there, and recommends option 2, to lock it and release it before the prompts are written.

**The question.** Should a replay with `--dry-run` lock its output folder while it makes the related trees there, so it is refused while another replay is running in that folder? [...]

| Option | What it means | What it costs | The rule from then on | Edits the code |
|---|---|---|---|---|
| 1 | Keep the dry run as it is: [...] | When a tree has to be made again, [...] | A dry-run replay never takes the lock [...] | no |
| 2 | Lock the output folder while the dry run makes the trees, [...] | A dry run into the folder of a running replay is refused, [...] | Every replay that writes into its output folder, [...] | yes |

Recommended option: 2. Question status: answered. Answered with option: 2. Answered on: 2026-12-09T09:45:14.338Z.

**Why deep-review recommends it.** deep-review recommends option 2. [...]

<details><summary>The decision as deep-review recorded it</summary> [...] </details>

Referenced code: [`src/replay/run.ts:498`](https://github.com/<owner>/<repository>/blob/<head>/src/replay/run.ts#L498).

<sub>Finding: `REMOVALS-2`. Run: `81a3a838`.</sub>
```

After this change, 4,827 characters, of which 2,973 are in view. The question starts 1,038 characters after the start of the comment.

```markdown
**Finding 31 (minor, ask the author, PLAUSIBLE): A dry-run replay changes related trees in an output folder that another replay may be using, without locking that folder**

Needs from a person: nothing. A person answered the question, and the answer changes the code. Answered on: 2026-12-09T09:45:14.338Z. Current status: to fix.

**What goes wrong.** `--dry-run` of a verifier replay used to write prompt files only. [...]

**The question.** Should a replay with `--dry-run` lock its output folder while it makes the related trees there, so it is refused while another replay is running in that folder? [...]

**Option 1** (no edit of the code)
- What it means: Keep the dry run as it is: [...]
- What it costs: When a tree has to be made again, [...]
- The rule from then on: A dry-run replay never takes the lock [...]

**Option 2** (recommended, chosen by a person, edits the code)
- What it means: Lock the output folder while the dry run makes the trees, [...]
- What it costs: A dry run into the folder of a running replay is refused, [...]
- The rule from then on: Every replay that writes into its output folder, [...]

**Why deep-review recommends it.** deep-review recommends option 2. [...]

<details><summary>The options and the grounds as deep-review recorded them</summary> [...] </details>

Verdict: PLAUSIBLE. Checked by: tracing the code.

<details><summary>Why it is not CONFIRMED: a fact not settled</summary> [...] </details>

<sub>Finding: `REMOVALS-2`. Run: `81a3a838`.</sub>
```

### E5: A fix against a written rule, Finding 5 of the run on #161

A person accepted this fix before the post. No recorded run holds a fix against a written rule that no person reviewed. The last block below shows the lines that differ for such a fix. This document wrote that block from the fixed words, and no run gave it.

Before this change, 6,872 characters:

```markdown
**Finding 5**

**A finding that a person's answer brought back is listed as "asking after a recorded origin" when no origin was recorded, so the review contradicts its own summary**

Severity: minor. Verdict: CONFIRMED. Checked by: running it. Decision: fix against a written rule.

**What goes wrong.** The new line in the major findings, "Critical or major findings asking after a recorded origin", lists every critical or major finding [...]

**What deep-review would do.** deep-review would keep these findings in the late major list and relabel it in English and Korean [...]

Choices settled by: the stated intent of the change.

**Against a written rule.** The rule is the string table of R1 in the change's own proposal, `docs/changes/2026-12-14-publish-review-consistency.md`. [...]

Departure review: accepted. Answered on: 2026-12-14T15:35:46.143Z.

<details><summary>The decision as deep-review recorded it</summary> [...] </details>

Referenced code: [`src/review/pull-request-form.ts:1568`](https://github.com/<owner>/<repository>/blob/<head>/src/review/pull-request-form.ts#L1568).

<sub>Finding: `SCAN-1`. Run: `ffeba1c4`.</sub>
```

After this change, 6,776 characters:

```markdown
**Finding 5 (minor, fix against a written rule): A finding that a person's answer brought back is listed as "asking after a recorded origin" when no origin was recorded, so the review contradicts its own summary**

Needs from a person: nothing. A person accepted this fix against a written rule. Answered on: 2026-12-14T15:35:46.143Z.

**What goes wrong.** The new line in the major findings, "Critical or major findings asking after a recorded origin", lists every critical or major finding [...]

**What deep-review would do.** deep-review would keep these findings in the late major list and relabel it in English and Korean [...]

Choices settled by: the stated intent of the change.

**Against a written rule.** The rule is the string table of R1 in the change's own proposal, `docs/changes/2026-12-14-publish-review-consistency.md`. [...]

<details><summary>The fix in full, and the decision as deep-review recorded it</summary> [...] </details>

Verdict: CONFIRMED. Checked by: running it.

<sub>Finding: `SCAN-1`. Run: `ffeba1c4`.</sub>
```

The same fix, if no person reviewed it, after this change:

```markdown
**Finding 5 (minor, fix against a written rule): A finding that a person's answer brought back is listed as "asking after a recorded origin" [...]**

Needs from a person: accept or reject. No person reviewed this fix against a written rule. Until a person does, the fix stands as decided.

[...]

**Against a written rule.** The rule is the string table of R1 in the change's own proposal, `docs/changes/2026-12-14-publish-review-consistency.md`. [...]

Command to accept: `deep-review answer --run ffeba1c4 --finding 5 --accept`. Command to reject: `deep-review answer --run ffeba1c4 --finding 5 --reject`. deep-review does not read a reply to this comment yet. "What needs a person" in the body of this review says how to answer.
```

### E6: A fix with a `PLAUSIBLE` verdict, Finding 17 of the run on #150

Before this change, 2,724 characters. The sentence of the action starts 1,176 characters after the start of the comment.

```markdown
**Finding 17**

**When two earlier judgments share a timestamp at the cut of 50, the newer one can be dropped and the person asked again**

Severity: minor. Verdict: PLAUSIBLE. Checked by: tracing the code. Decision: fix.

**What goes wrong.** A new run of a pull request carries the origins people recorded in its earlier runs, keeping the newest 50. [...]

**Why it is not CONFIRMED.** The verifier could not show that two `deep-review answer` processes, for different runs of one pull request, can record judgments in the same millisecond while more than 50 judgments exist. [...] Why PLAUSIBLE: a fact not settled.

**What deep-review would do.** deep-review would add a tiebreaker to the sort, later run first and then the later-recorded judgment, so the cut always keeps the newest.

<details><summary>The decision as deep-review recorded it</summary> [...] </details>

Referenced code: [`src/review/earlier-judgments.ts:75`](https://github.com/<owner>/<repository>/blob/<head>/src/review/earlier-judgments.ts#L75).

<sub>Finding: `FOOTGUNS-1`. Run: `659ac3b5`.</sub>
```

After this change, 2,786 characters. The sentence of the action starts 915 characters after the start of the comment.

```markdown
**Finding 17 (minor, fix, PLAUSIBLE): When two earlier judgments share a timestamp at the cut of 50, the newer one can be dropped and the person asked again**

Needs from a person: nothing. deep-review decided this fix, but this branch does not change by itself. The person who ran the review applies the fix, or the author makes it.

**What goes wrong.** A new run of a pull request carries the origins people recorded in its earlier runs, keeping the newest 50. [...]

**What deep-review would do.** deep-review would add a tiebreaker to the sort, later run first and then the later-recorded judgment, so the cut always keeps the newest.

<details><summary>The fix in full, and the decision as deep-review recorded it</summary> [...] </details>

Verdict: PLAUSIBLE. Checked by: tracing the code.

<details><summary>Why it is not CONFIRMED: a fact not settled</summary> [...] </details>

<sub>Finding: `FOOTGUNS-1`. Run: `659ac3b5`.</sub>
```

### E7: A finding under "Findings outside the diff", Finding 4 of the run on #161

Before this change:

```markdown
<a id="finding-4"></a>

#### Finding 4

**A minor finding that a later origin or answer set aside still reads as work to do in the minor table, while the summary says nothing needs to change**

Severity: minor. Verdict: CONFIRMED. Checked by: running it. Decision: fix. Its line: not changed by this pull request.

**What goes wrong.** A person can record that a minor finding deep-review decided to fix or ask about was not introduced by the change [...]

**What deep-review would do.** deep-review would add the current status to a minor table row whenever an answer or a recorded origin changed it, as the major findings' lines already show it.

Choices settled by: the stated intent of the change.

<details><summary>The decision as deep-review recorded it</summary> [...] </details>

Referenced code: [`src/review/pull-request-form.ts:1625`](https://github.com/<owner>/<repository>/blob/<head>/src/review/pull-request-form.ts#L1625).
```

After this change:

```markdown
<a id="finding-4"></a>

#### Finding 4 (minor, fix): A minor finding that a later origin or answer set aside still reads as work to do in the minor table, while the summary says nothing needs to change

Needs from a person: nothing. deep-review decided this fix, but this branch does not change by itself. The person who ran the review applies the fix, or the author makes it.

Referenced code: [`src/review/pull-request-form.ts:1625`](https://github.com/<owner>/<repository>/blob/<head>/src/review/pull-request-form.ts#L1625). Its line: not changed by this pull request.

**What goes wrong.** A person can record that a minor finding deep-review decided to fix or ask about was not introduced by the change [...]

**What deep-review would do.** deep-review would add the current status to a minor table row whenever an answer or a recorded origin changed it, as the major findings' lines already show it.

Choices settled by: the stated intent of the change.

<details><summary>The fix in full, and the decision as deep-review recorded it</summary> [...] </details>

Verdict: CONFIRMED. Checked by: running it.
```

## The earlier requirements that this proposal amends

Each item gives what the earlier requirement said, what it says after this change, and why. An item that says "not amended" names a requirement that a reader can expect in this list.

### A1: R5 of the review that reads as a report, the order of a comment

[R5](2026-11-04-review-that-reads-as-a-report.requirements.md#r5-each-comment-says-each-fact-once) gave a comment this order:

- the number and the title
- one line with the severity, the verdict with how the verifier checked it, and the decision
- the problem, with the reason for a `PLAUSIBLE` verdict
- the decision, and the folded fix
- how the verifier checked it, folded
- the lines of code
- the id and the marker.

After this change the order is:

- the first line (R1)
- the second line (R2)
- the line of the place (R4)
- the problem
- the decision, and the fold of the decision (R9)
- the line of the verdict with its folds (R10)
- the cases (R11)
- the id and the marker.

The reason is the reader who decides how to read a comment. That reader needs the severity, the decision and the need first, and the verdict with its evidence last. The title of R5 is "Each comment says each fact once". It stays true, and it is more true for a question (R6).

R5 also said that the comment of a minor finding ends with "one line of code". After this change a line comment has no such line (R11), because that line is the line of the comment.

### A2: R7 of the review that reads as a report, the reason for a `PLAUSIBLE` verdict

[R7](2026-11-04-review-that-reads-as-a-report.requirements.md#r7-a-plausible-verdict-says-why) said that the review writes the reason beside the verdict. After this change the verdict is on the first line. The reason is in a fold, and the fold title gives the kind of the reason (R10). The reason is one click from the line of the verdict. The reason for the change is the place of the decision. In the 35 recorded fixes with this verdict, the reason has a median of 280 characters, and it is before the sentence of the action.

### A3: R8 of the review that reads as a report, what a question and a departure say

[R8](2026-11-04-review-that-reads-as-a-report.requirements.md#r8-a-question-and-a-departure-say-what-stands) said 2 things that this proposal amends. A fix against a written rule says that `--fix` makes it as decided unless a person rejects it first. Each question and each departure ends with the command that answers it.

After this change the second line says that the fix stands as decided until a person reviews it (R3). It does not name `--fix`. The command still ends the text of an open item (R8). The notice between them changes: it no longer says who answers and where, and it points to "What needs a person". The reason is that the body says it one time for the whole review.

### A4: R3 of the review in the writer's words, the data beside the options

[R3](2026-11-12-review-in-the-writers-words.requirements.md#r3-a-question-is-restated-option-by-option) said that code shows the options as a table, "and beside it, as data, the number of the option recommended, the number of the one that stands until someone answers, and whether that one edits the code".

After this change each of the 3 values is a mark on the option that it describes (R7). Each option also says if it edits the code. The options are cards and no longer a table (R7, PD6). The values stay data that code writes from the ledger. The reason is that a reader compares options, and a mark on the option needs no look from a number back to a row.

### A5: R5 of the review in the writer's words, the facts of a finding on one line

[R5](2026-11-12-review-in-the-writers-words.requirements.md#r5-each-fact-is-shown-as-data-beside-the-text-it-belongs-to) said: "A finding's severity, verdict, how the verdict was reached, its decision, what became of it since and the note on its line are labeled values on one line under its title".

After this change the 6 values are in 4 places:

- The severity and the decision are values on the first line, with the verdict when it is `PLAUSIBLE`.
- What became of the finding is on the second line.
- The note of the line is in the line of the place.
- The verdict and how the verifier reached it are the line of the verdict.

Each value is still data, and no sentence of code carries one. The reason is the order of A1.

### A6: R1 and R11 of the review in the writer's words are not amended

[R1](2026-11-12-review-in-the-writers-words.requirements.md#r1-code-writes-no-sentence-of-the-run) says that code writes no sentence of the run. The entries of Table 1 are fixed notices from a closed table, and code joins no fact into them. A fixed notice is one of the 4 kinds of text that R1 permits.

[R11](2026-11-12-review-in-the-writers-words.requirements.md#r11-the-review-does-not-grow-without-need) says that the sentence of what the fix does and the text of a departure stay in view. Both stay in view. R11 does not require the sentence of the action of a question. R6 gives the rule for that sentence and its exceptions.

### A7: R2, R3 and R5 of the consistency fixes

[R2](2026-12-14-publish-review-consistency.md#r2-answered-questions-and-reviewed-departures-never-render-as-open-or-show-answer-commands) said that a command shows only for an open question or an open departure. It also said that a reviewed departure still shows "its reviewed status with timestamp". The rule of the commands stays. After this change the status and the time of a reviewed departure are on the second line (R2, R5).

[R3](2026-12-14-publish-review-consistency.md#r3-distinct-labels-for-finding-status-question-status-and-departure-review) gave 3 labels: `Current status`, `Question status` and `Departure review`. After this change the second line can show `Current status`. It shows `Departure review` only for a reviewed departure with a choice to settle (PD16). The need and its notice replace `Question status`. The items of "What needs a person" keep their labels. So no label has 2 meanings, which is what R3 asked for.

[R5](2026-12-14-publish-review-consistency.md#r5-the-code-references-heading-is-accurate-for-both-head-and-merge-base-links) said that the label "Referenced code" is in each place that gives links to code. The label stays. After this change a line comment gives no link to its own line (R11).

### A8: R7 of the review that always posts, the shortest form of a comment

[R7](2026-11-14-review-that-always-posts.requirements.md#r7-a-comment-that-does-not-fit-is-posted-with-less) said that the shortest form of a comment holds "the finding's number, its facts, the notice that its text did not fit, and the command that prints the finding", then each choice that no one settled. After this change "its facts" are 4 lines. They are the first line with no title, the second line, the line of the place and the line of the verdict (R14). The order in which a comment loses its pieces does not change.

### A9: The settled choice and what a review asks are not amended

[R5 of the settled choice](2026-11-06-choice-settled-on-the-record.requirements.md#r5-a-fix-says-which-choice-it-makes) puts the steps that settled a choice below the sentence of the action, and each choice in the record. Both keep their place.

[R14](2026-12-06-what-a-review-asks.requirements.md#r14-each-place-that-shows-such-a-finding-gives-the-setting-and-the-origin) and [R19](2026-12-06-what-a-review-asks.requirements.md#r19-one-command-of-a-person-changes-the-origin-of-one-finding) of what a review asks put fixed words below 2 kinds of finding. The first is a finding that a setting leaves. The second is a finding whose origin a person recorded. Those notices keep their place and their text. The second line adds the need and one short sentence above them.

### A10: NG1 and NG2 of the review body that gives the status first

[NG1](2026-12-15-review-body-status-first.requirements.md#ng1-the-line-comments-and-the-form-of-a-finding) named 4 things that belong to the later change. They are the first line of a comment, the line "Needs from a person", the form of a question and the fold of the verdict. [NG2](2026-12-15-review-body-status-first.requirements.md#ng2-the-form-of-the-options-of-a-question) said the same of the form of the options. This proposal is that change. After it, NG1 and NG2 describe the state between the 2 changes.

### A11: PD8, R19 and RK3 of the review body, the earlier notice of how to answer

[PD8](2026-12-15-review-body-status-first.requirements.md#pd8-one-new-notice-of-how-to-answer-is-in-what-needs-a-person-and-the-text-of-a-finding-keeps-its-notice-for-now) said that the text of an open question or of an open fix against a written rule keeps its notice of before that change. It also said that the later change removes that notice. Its R19 put the same statement in the README.

After this change the earlier notice is not in a comment and not in a block of the body (R8). The README says so (R16), and the risk RK3 of that proposal no longer applies. One review has one wording of how to answer.

### A12: R8 and R11 of the review body, the blocks of the body

[R8](2026-12-15-review-body-status-first.requirements.md#r8-findings-outside-the-diff-has-a-heading) said that the heading of each finding is one level below the heading of the section. It also said that the content of each finding does not change. After this change the heading holds the whole first line of R1, and the content has the new form (R12).

[R11](2026-12-15-review-body-status-first.requirements.md#r11-the-findings-for-a-later-change-and-the-findings-left-as-is-are-one-fold-each) gave the 2 folds of the lists. After this change each fold starts with the notice of R13. Each block starts with the first lines of R13 (PD12). A question or fix that returns gets its details in that block (PD17). The recorded decision stays in view inside the block when it fits.

### A13: PD9 and M5 of the review body, what a short line relies on

[PD9](2026-12-15-review-body-status-first.requirements.md#pd9-a-short-line-does-not-repeat-what-the-comment-says) said that a short line drops the verdict `CONFIRMED`, the sentence of the action and the recommended option. Its reason was that the comment gives them one step from the line. After this change the comment gives the verdict in the line of the verdict, and the recommended option as a mark. The sentence of the action of a fix is in the comment. The item in "What needs a person" gives the sentence of the action of a question when it applies (R6). A setting that now leaves the finding removes that item.

The shortest body gives neither the item nor the short line.

### A14: R18 of the review body, the Korean line of facts

[R18](2026-12-15-review-body-status-first.requirements.md#r18-the-korean-words) said that the line of facts of a finding belongs to the later change. R15 of this proposal closes it.

R18 also gave plain Korean words to the labels that were word-for-word translations. R15 continues that work for the words of the decisions, of the answers and of the person. The design of the review body gave the Korean words `사람을 기다림`, `답` and `받아들이거나 거부`, and it said that the Korean head of "Left as is" stays `그대로 둘 것`. After this change the 4 words are `엔지니어를 기다림`, `답변`, `수락 또는 거부` and `수정 불필요`.

The author accepted the Korean body of that change in its acceptance run. On 2026-12-15 the author read the Korean comments of this proposal and decided the new words for the whole review (PD15).

### A15: R1, R4 and PD4 of the consistency fixes, the Korean words of a decision

[R4](2026-12-14-publish-review-consistency.md#r4-korean-decision-labels-distinguish-a-planned-fix-from-an-applied-fix) and its PD4 gave the decision "fix" the Korean word `고칠 것`. The reason was that a decision and an applied fix must not share one word. After this change the decision is `수정 필요`, and the status of an applied fix is `수정됨`. So the 2 words are still different.

[R1](2026-12-14-publish-review-consistency.md#r1-post-time-demand-governs-next-step-guidance-and-surfaces-late-demand-changes) of the same proposal gave 2 Korean labels, `지금 고칠 것` and `답하지 않은 질문`. After this change they are `지금 수정 필요` and `미답변 질문`.

## Metrics

The numbers "before" are measures of the 111 comments of the 6 renders. The numbers "predicted" come from a prototype that rewrites each of the 111 rendered comments into the new form. The prototype is not the implementation. The acceptance measures each metric again with the new renderer (R17).

### M1: Where a reader knows the severity, the decision and the need

The target is that the decision ends in the first 80 characters of each comment. Count from the start of the comment through the last letter of the decision. Before this change the count is 164 to 293, with a median of 216. The prediction is 23 to 47, with a median of 24.

The numbers in the introduction include the punctuation that ends the group of values. The count through the period after the decision is 165 to 294, with a median of 217. The prediction through the closing parenthesis is 24 to 59, with a median of 25. This count includes the marks of the verdict when present.

Before this change a comment of a fix does not state the need. After this change the second line ends 195 to 395 characters after the start, with a median of 324. This offset has no target, because the title of the writer is before it and code does not cut the title (NG1).

### M2: The start of the decision, in unfolded characters

The measure is the offset of the label "What deep-review would do" for a fix, and of the label "The question" for a question. Table 4 gives it by kind.

| Kind of comment | Comments | Before, median | Predicted, median | Change, median |
|---|---|---|---|---|
| A fix with a `CONFIRMED` verdict | 72 | 870 | 971 | +101 |
| A fix with a `PLAUSIBLE` verdict | 35 | 1,142 | 963 | -185 |
| A question | 4 | 1,620 | 1,105 | -353 |

Table 4. The start of the decision, before this change and predicted.

For the 4 questions, the label "The question" starts at 1,066, 1,744, 1,514 and 1,727 before this change. The prediction is 876, 1,172, 1,038 and 1,497. In the one open question, the command starts at 3,133 before this change and at 2,724 in the prediction.

In a fix with a `CONFIRMED` verdict, the sentence of the action starts about 100 characters later than before this change. The second line is the reason. Its fixed notice for a fix has 143 characters. It says that the branch does not change by itself and who makes the fix (PD14).

In such a comment, code writes about 230 of the 971 characters before the sentence of the action. They are the name, the values, the second line and one label. The writer wrote the other characters, as the title and the problem. Only a guide of length for the writer lowers that number, and that is Track 2 (NG1).

So this metric has no target for the 72 comments, and the author accepted the later start as the cost of the fixed notice (PD14). The targets are a median below 1,000 for a fix with a `PLAUSIBLE` verdict, and a lower offset for each of the 4 questions.

### M3: The text in view of a comment

The measure is the count of unfolded characters of a comment. Table 5 gives it. Its last column counts a link with its text and not with its address, which is what a browser shows.

| Comments | Before, median | Predicted, median | Change, median | Change that a browser shows, median |
|---|---|---|---|---|
| All 111 | 1,516 | 1,371 | -31 | +96 |
| The 101 of minor findings | 1,481 | 1,333 | -33 | +95 |
| The 10 of critical or major findings | 2,667 | 2,760 | +152 | +152 |
| The 72 fixes with a `CONFIRMED` verdict | 1,366 | 1,352 | -15 | +104 |
| The 35 fixes with a `PLAUSIBLE` verdict | 1,659 | 1,377 | -317 | -189 |
| The 4 questions | 3,878 | 3,358 | -515 | -395 |

Table 5. The unfolded characters of a comment, before this change and predicted.

A fix with a `CONFIRMED` verdict loses the link to its own line and gains the second line. The line of that link is 141 to 229 characters of Markdown, and a browser shows about 45 of them. The second line of a fix has 173 characters, and a browser shows each of them. So such a comment is 15 characters shorter in Markdown, and it shows about 104 characters more. In what a browser shows, 72 of the 111 comments grow. A comment of a critical or major finding has no such link to lose, so it grows by 152 characters.

The whole length of a comment, with its folds, goes from a median of 3,240 to 3,299. This metric has 2 targets. A fix with a `PLAUSIBLE` verdict and a question show less text than before this change, in their median. No other kind of comment of Table 5 grows by more than 160 characters in its median. The author accepted the longer second line of a fix as the cost of its words (PD14).

### M4: The values that a question repeats

The measure is the number of places in view that name the recommended option, in the text of a question. Before this change it is 3: the sentence below "What deep-review asks", the fact `Recommended option`, and the reason of the writer. The target is 2: one mark that code writes, and the reason that the writer writes.

The second measure is the number of notices of how to answer that one review shows with different words. Before this change it is 2 in a review with an open question. The target is 1.

### M5: No fact of the run leaves a comment and its folds

The measure compares each of the 111 comments before and after this change. Each fact and each text of the comment of before is in the comment of after, in view or in a fold. The comparison is piece by piece. The exceptions are these 5, and each has its reason:

- the link to the own line of a line comment, because the comment is on that line (R11)
- the sentence of the action of a question, which the body gives in "What needs a person" except in the 2 cases of R6
- the 3 statements of the earlier notice on who answers, on which machine and what applies the answer, which the body gives (R8)
- the labels `Severity`, `Decision`, `Recommended option`, `Option that stands until an answer`, `Edits the code`, `Answered with option`, `Question status` and `Departure review`, whose values stay without a label, as a mark or as a sentence
- the value of `Edits the code` in the line of facts of an open question, which repeated the value of one row of the table.

R2 keeps the label of a reviewed departure when a choice remains. None of the 111 comments has that combination. The target is no other loss. The acceptance makes the comparison, because the author keeps the records of the runs outside the repository.

### M6: What a reader finds in one comment

Principle 6 asks that a reader with little context understands a text. The measure is a test with one new session of a model for each of 7 comments, in English and in Korean. A session has no tool and no other context. The 7 comments are the kinds of "Examples from recorded runs". The session gets one comment as text and answers these questions:

- How severe is the finding, and what did deep-review decide?
- Does the finding need something from a person, and why?
- What does deep-review do about it?
- For an open question: which option applies if no person answers, how does a person answer, and where is the instruction?
- Did a verifier confirm the finding, and how?

The author compares the answers with the run. The target is a correct answer to each question. For each answer the author also records where it is: in the first 2 lines, lower in view, or in a fold.

## Product Decisions

### PD1: The first line holds the name, the values and the title

On 2026-12-15 the author decided the form of the first line. It is the name of the finding, then the severity and the decision in parentheses, then the title of the writer. All of it is in bold on one line. `PLAUSIBLE` and `unverified` show only when they apply. The form is the form of a short line of the body, so one finding reads the same in the index and in its comment.

The values have no labels. The 3 severities, the 4 decisions and the 2 marks of a verdict are closed lists of words that do not overlap. The fold "About this review" of the body gives the meaning of each one.

### PD2: The second line is "Needs from a person"

On 2026-12-15 the author decided the second line: the 5 values of the need, each with a fixed sentence of the reason. The value comes from the helper of the review body's change, which reads the demand as it stands. So the comment and the status table of the body always agree.

### PD3: The value "nothing" has one entry for each reason

This proposal gives the value "nothing" 9 entries, and not one. This departs from the wording of PD2, and the author confirmed it on 2026-12-15. The reason is that "nothing" is the value of 4 different states in a line comment. They are a fix that deep-review decided, a reviewed fix against a written rule, an answered question, and a finding that a setting leaves. One sentence that is true for all 4 can say only that no person must act, which the value already says.

The proposal rejected 2 options. The first is no sentence for "nothing". Then the most common comment has a second line of 28 characters that gives no reason. An answered question does not say that a person answered. The second is a sentence that code builds from parts. That breaks the rule that code writes no sentence.

### PD4: The 2 changes of Track 1 stay apart

On 2026-12-15 the author decided that the body changes first and the comments later, each with its own proposal and its own acceptance run. This proposal amends the review body's proposal only where it must, and A10 to A14 name each place.

### PD5: The measures count unfolded characters

On 2026-12-15 the author decided that a measure of position counts unfolded characters. A fold does not lower an offset in the Markdown text, and this proposal uses folds. The unfolded count agrees with what a reader scrolls past.

### PD6: The options of a question are cards, and no setting selects a form

On 2026-12-15 the author decided that the options are cards and not a table. The author first intended to decide in a real run, with both forms in the implementation. The author then read renders of recorded comments in both forms and decided from them. So the implementation has one form.

The renders show recorded comments in a browser, with the font size and the table rules of GitHub. They are not GitHub's own rendering. The text of a comment has 3 widths in them. The first is about 746 pixels, for the unified view. The other 2 are about 508 and about 380 pixels, for the split view. The widths are estimates.

Table 6 gives the measures of 3 questions. Two are from recorded runs. They are Finding 10 of the run on #140, with 2 options, and Finding 14 of the run on #144, with 3 options. The third is a largest case of 4 options, each with 3 texts of about 400 characters. The author keeps the records of the renders outside the repository.

| Question | Measure | About 746 pixels | About 508 pixels | About 380 pixels |
|---|---|---|---|---|
| Finding 10 of #140 | The longest cell of the table, in lines | 7 | 14 | 18 |
| Finding 10 of #140 | The height of the options in pixels, table and cards | 334 and 356 | 628 and 440 | 853 and 545 |
| Finding 14 of #144 | The longest cell of the table, in lines | 6 | 12 | 17 |
| Finding 14 of #144 | The height of the options in pixels, table and cards | 452 and 521 | 830 and 626 | 1,160 and 773 |
| The largest case | The longest cell of the table, in lines | 17 | 33 | 45 |
| The largest case | The height of the options in pixels, table and cards | 1,494 and 1,232 | 2,859 and 1,736 | 3,924 and 2,240 |

Table 6. The table and the cards in the renders, by the width of the text.

The table scrolls horizontally at about 380 pixels in each of the 3 questions. The longest item of a card is 8 lines or fewer at each width, the largest case included. In the unified view the table is a little shorter than the cards for the 2 recorded questions. In the split view a cell of the table has 12 to 18 lines for the recorded questions. There the cards are shorter than the table.

The author rejected the table for this reason. A comment on a diff is narrow in the split view, and 4 columns divide that width. The author also rejected a setting that selects the form. A setting adds a choice that no user asked for, and each setting is a second form to keep correct. The widths of the renders are estimates, so the acceptance reads the cards on GitHub in the split view (R17).

### PD7: The verdict and its evidence come after the decision

This proposal puts the line of the verdict after the fold of the decision. `CONFIRMED` is the verdict of 74 of the 111 comments, so it is not the fact that a reader needs first. A `PLAUSIBLE` verdict is, and the first line names it. The line of the verdict is in view, so each comment still states its verdict and how the verifier checked it. The author confirmed this decision on 2026-12-15.

The proposal rejected 2 options. The first puts both values on the second line. Then the second line is a chain of labeled values again. The second puts them in a fold. Then a comment with a `CONFIRMED` verdict does not say so in view. A reader must know that a missing word on the first line means `CONFIRMED`.

### PD8: A comment points to the body for how to answer

The notice of a comment has 2 statements: deep-review does not read a reply to the comment, and "What needs a person" says how to answer. The command stays in the comment, with the run and the number of the finding. The author confirmed this decision on 2026-12-15.

The proposal rejected 2 options. The first is the command alone. Then a reader who replies to the comment does not learn that the reply has no effect. The second is the full notice of the body in each comment. Then a review with 3 open questions shows the same 4 statements 4 times.

### PD9: The sentence of the action of a question stays in the body alone

The writer writes the sentence of the action of a question to say what the question asks and which option deep-review recommends. In the comment, the question is directly below that sentence, and the mark names the recommended option. Code cannot judge if a sentence of the writer repeats another one. So the rule is by place: the body shows the sentence, where the question is not in view, and the comment does not. The author confirmed this decision on 2026-12-15.

If a setting now leaves the question, the review omits that sentence even when the writer gave it (R6). A sentence that asks for a decision can suggest that an answer is still necessary. The record gives the original question without that request.

### PD10: A finding in the body gives its place below the second line

A line comment has its place from GitHub. A finding in the body does not, so its text names the file and the line before the problem. Before this change the link was the last line of the block, after the folds. The author confirmed this decision on 2026-12-15.

### PD11: The 2 folded lists get one notice each, and not one line for each finding

Issue #166 names 2 places for the statement: the fold title or each block. This proposal puts one notice inside each fold, as its first line. A fold title is one line that also holds the name and the count of the list. A line in each block repeats one fact for each finding. The author confirmed this decision on 2026-12-15.

### PD12: The blocks of the 2 folded lists start with the same lines as a comment

On 2026-12-15 the author decided that a block of the 2 folded lists starts with the lines of a comment. They are the first line, the second line and the line of the place. The line of the verdict is lower in the block (R13). One review then shows a finding in one form in each place. The Korean chain of labels leaves these blocks too.

A finding that needs a new review is always in one of these lists. Only this form lets a block state that need on its second line. The cost is a larger change to the body, which the acceptance must read.

The author rejected the option that keeps these blocks as they are and adds only the notice of R13. Such a block starts with `**Finding 3**`, then the title, then one line of up to 6 labeled values. Then one review shows a finding in 2 forms.

### PD13: The reason for a `PLAUSIBLE` verdict is in a fold for a fix and for a question

On 2026-12-15 the author decided that the reason for a `PLAUSIBLE` verdict is in a fold in each text that has one (R10). This is true for a fix and for a question, in a line comment and in a finding that the body prints in full. A finding then has one form. The decision of a fix is as near to the top as the writer's text permits. In Finding 17 of the run on #150, the sentence of the action starts at 915 characters and not at 1,176.

The cost is that the fact which the verifier did not settle is one click away. Principle 8 names this verdict as a reason to look (V4, V5, RK3). Three things stay in view. The first line names the verdict in bold. The line of the verdict names it again. The fold title gives the kind of the reason.

The author rejected 2 options. The first folds the reason only in a question, and a fix keeps it in view between the problem and the action. Then the decision of such a fix stays as far from the top as before this change. The second keeps the reason of a fix in view, below the sentence of the action. It costs about 300 characters in view for each of the 35 such fixes.

### PD14: The second line of a fix says that the branch does not change by itself, and no entry names the fix pass

On 2026-12-15 the author read the first form of Table 1. Its entry for a fix was "The fix pass applies this fix as decided." The author rejected it for 2 reasons. An author of a pull request can read a comment and not know what the fix pass is. An author can also intend to make the fix by hand, and the entry said that deep-review makes it.

So no entry of Table 1 names the fix pass. The author read 3 forms of the entry for a fix, and decided on the third one:

- "deep-review decided this fix."
- "deep-review decided this fix. The body of this review says how the fix reaches the branch."
- "deep-review decided this fix, but this branch does not change by itself. The person who ran the review applies the fix, or the author makes it."

The third form tells a reader 2 things that the first form does not tell. Nothing changes on the branch until a person acts, and 2 persons can act. Its cost is its length. It has 143 characters, and the first form has 29.

With the third form, the sentence of the action starts later in a fix with a `CONFIRMED` verdict. Its median is 971 characters, and not 870 (M2). A comment of a critical or major finding grows by 152 characters in view (M3). The author accepted this cost, and confirmed the new targets of M2 and M3 on 2026-12-15.

The entries of an answered question and of a reviewed fix against a written rule became shorter for the same reason. They say what the person decided, and they do not say what the fix pass does next.

One more fixed notice of a comment named the fix pass: the notice of the record, in the fold of the decision. This proposal gives it new words for the same reason (R9). After that, no fixed notice of a comment names the fix pass. The label "What deep-review would do" keeps its words. The author read that label in the renders and did not ask for a change.

### PD15: In Korean, one term has one word in the whole review

On 2026-12-15 the author read recorded comments in Korean in the new form, and decided the Korean words of Table 3. The author said these things:

- The word `답` is not clear, and `답변` is better. `미답변` is shorter and clearer than a sentence that says that a question has no answer.
- The Korean marks of an option are unnatural, and they must be natural Korean.
- The decisions are `수정 필요` and `수정 불필요`.
- `엔지니어가 할 일` is more natural than `사람이 할 일` as the label of the second line.
- The status table and the other parts of the review use the same words.

So this proposal changes Korean words of the body, which the first change of Track 1 gave it. The proposal rejected the option that changes only the words of a comment. Then one review says `수정 필요` in a comment and `고칠 것` in its status table.

The author considered `인간` in place of `엔지니어`, and kept `엔지니어`. The word `사람` stays in 2 kinds of text. The first is the phrase `이 리뷰를 실행한 사람`, which names one person by what that person did. The second is each sentence of the body that says `사람` for a person who recorded a grade, an origin or an answer. The notices of the approval are of this kind too.

The proposal made 6 decisions that the author did not state. The author confirmed them on 2026-12-15:

- The sentences of the body keep `사람`, and only the labels, the headings and the entries of Table 1 say `엔지니어`.
- The word for a fix against a written rule is `규칙 예외`.
- The word for the decision "ask the author" is `질문`.
- The status "left as is" keeps `그대로 둠`, and only the decision becomes `수정 불필요`.
- A sentence of the body that holds the verb `고치다` and no term of Table 3 keeps its words.
- The author read 6 of the 13 Korean entries of Table 1 in renders of recorded runs. The author read the other 7 as text, with the words of the design.

The author chose `처음에 그대로 둔 지적 사항` for the heading of the Korean list and each reference to it. A correction of the origin can bring a fix back without moving the finding. The reason in the list explains why deep-review first left the finding there. The decision labels remain `수정 필요` and `수정 불필요`. This keeps the history and the current need clear, as principles 2 and 6 of the vision note require.

### PD16: A reviewed departure with a choice to settle keeps its result on the second line

A review of a departure settles one question. It does not settle each choice that a verifier left to the author. The notice for a choice gives no result of the review, and a time alone cannot distinguish acceptance from rejection.

The author chose to put the result beside the time even though the line can grow. A separate line below the departure puts the result far from its time. The second line also stays when a comment has room only for the shortest form (R14).

The author accepted restoring the rule-following consequence beside a rejection when a separate choice remains. The comment still describes the originally proposed approach, so rejection alone leaves the reader to find its correction in the body. Keep the full rejection status beside the time in both languages, including the shortest comment and body blocks. The choice notice stays, and no command asks the person to review the departure again. This replaces rejection-only wording to keep the result clear without more context, as principle 6 of the vision note requires.

### PD17: A question or fix that returns gets its details in the same list

For example, a setting leaves existing defects for a later change. A person then records that this change introduced a defect. The review again asks if the parser must accept an empty input. The body can give the numbers of the options without saying what either option does. The text of the writer for the list can be absent.

The author chose to show the details in the same block, even if the body grows. A reader can then compare the options or check the rule and the fact against it. A notice alone requires the reader to find the report on the machine of the person who ran the review. A new comment changes the place of the finding, which the review keeps as decided.

The author also chose to keep the verifier's reason with a question that returns. For example, the verifier can lack a way to check which parser version runs in production. The decision record can lack this fact even when it fits. Likewise, a reader who must apply an ordinary fix needs its full approach even when the writer gave no explanation for the list.

## Against the vision note

This proposal is written against [the vision note of 2026-11-05](../2026-11-05-vision.md).

### V1: Principle 5, what the person must decide comes first

Principle 5 says that the review starts with what a reader must know and what the person must decide, and that the rest is evidence. Inside one comment, this proposal follows the same order. The first 2 lines say what deep-review decided and what a person must do. The problem and the decision follow. The verdict, the reason for a `PLAUSIBLE` verdict and how the verifier checked it are evidence, and they are last.

### V2: Principle 6, a question that a person can decide from the question alone

Principle 6 says that a question names its options, the cost of each option, and the option that deep-review applied. After this change each option names its cost in its own card, and the mark "stands until an answer" is on the option that applies. A card cuts no text of an option (R7).

The instruction of how to answer is one step from the comment, in the body. This is a departure from "the person can then decide from the question alone" for one part: the comment gives the command, and the body says who runs it and where. The reason is that the instruction is the same for each open question of a review. The comment still says that a reply has no effect, which is the one statement whose absence leads to a wrong action (PD8).

### V3: Principle 6, a term is explained where it first appears

A reader of a comment meets `PLAUSIBLE`, `unverified`, "fix against a written rule" and the values of a need with no explanation in the comment. Before this change the comment also used the first 3 with no explanation, and the fold "About this review" of the body defines each of them. The values of a need are new in a comment. The fixed notice beside the value says in plain words what the value means for this finding. So the second line explains its own term.

### V4: Principle 1, the evidence of a verdict stays next to the finding

Principle 1 says that deep-review keeps a finding only with the evidence of its verdict next to it. It also says that deep-review marks a finding that no verifier examined. After this change the first line marks such a finding as `unverified`. The line of the verdict says in view that no verifier examined it.

The reason for a `PLAUSIBLE` verdict moves into a fold. It is one click from the line of the verdict, and its fold title gives the kind of the reason in view. This is the proposal's largest change to what a reader sees of the evidence. The author decided it and accepted its cost (PD13).

### V5: Principle 8, a fix on a `PLAUSIBLE` verdict is a reason to look

Principle 8 names a fix whose verdict is only `PLAUSIBLE` as a condition under which a person looks. Before this change a reader finds the verdict on the third line. After this change it is on the first line, in bold. The body lists each such fix in "Where a person should look", as before this change.

### V6: Principle 12, a real run is the gate

R17 requires a posted review of a real pull request and a Korean read. It also requires a real post of questions in the new form, read on GitHub in the split view. The 111 recorded comments give the numbers of before and after, but they do not accept the change alone. The renders behind the decision for the cards are not a real run either (PD6).

### V7: The non-goal "A longer report", and the list of the note

The note judges a report by how little of it a person must read. This proposal cuts no text of the writer. In Markdown characters, it lowers the text in view of a comment by a median of 31. In the characters that a browser shows, 72 of the 111 comments grow, and the median change is +96 (M3).

Against the list of the note: the proposal increases what the person must read in one place. The place is the second line of a fix, which shows about 100 characters more in 71 of the 72 fixes with a `CONFIRMED` verdict. This departs from the non-goal "A longer report" of the note. The author decided that an author who does not know the fix pass needs these words (PD14).

The proposal hides no question and no fix against a written rule. It presents a question with fewer repeats and with each mark on its option. It makes no question block a run, and it changes nothing in how an answer becomes a rule. It folds the reason for a `PLAUSIBLE` verdict (V4), and it moves the instruction of how to answer one step away (V2).

### V8: Principles 2 and 3, the result of a review of a departure

The record distinguishes the decision to depart from a rule from the answer of a person. R2 keeps that answer next to its time even when the finding still needs a choice. The review gives no command to accept or reject the departure again.

### V9: Principles 4, 5 and 6, a question that returns has its options

"What needs a person" still names a question or a departure that the review asks again. When the block fits, the reader can follow its link to the original list and decide from that block. The block gives each option and its cost or the rule and the fact against it (R13). The review keeps the existing limits of the body.

## Risks

### RK1: A reader of a comment does not open the body

The tab "Files changed" shows the comments and not the body. A reader there sees the command and the notice, but must open the tab "Conversation" for the instruction. The notice names the section. M6 records if a session of a model finds the instruction from the comment.

### RK2: A reader takes a missing verdict on the first line as no verdict

The first line names the verdict only when it is `PLAUSIBLE`. A reader who does not know this rule can ask where the verdict is. The line of the verdict answers it in view, lower in the comment.

### RK3: A reader does not open the fold of the reason for a `PLAUSIBLE` verdict

Before this change the reason is in view. After it, a reader who does not open the fold knows the verdict and the kind of the reason. That reader does not know the fact that the verifier did not settle. The fold title names the kind so that a reader can decide to open it (PD13).

### RK4: The first line is long

The first line holds the title, and the title has a median of 118 characters and a maximum of 192 in the recorded runs. With the name and the values, the predicted line is 97 to 230 characters, in bold, with a median of 149. In the narrow box of the split view it takes 3 or more lines. Before this change the title was a bold line of its own, without the name and the values. The length of the title is the writer's, and Track 2 holds its guide (NG1).

### RK5: An entry of Table 1 does not fit a state that no recorded run holds

The 6 recorded runs hold 5 of the 9 entries that a line comment uses. No recorded run holds the other 4. They are an open fix against a written rule, a rejected one, an open choice, and a finding that a setting leaves late. The tests of the form give each of them with a fixture, and the design names each key. A person reads a real review of such a state only when one occurs.

### RK6: The renders behind the decision for the cards are not GitHub's own rendering

The author decided the form of the options from renders with estimated widths (PD6). GitHub can give a comment another width or another font than the renders have. Then a card can be longer than the renders show. The acceptance reads the cards on GitHub in the split view and records the longest item (R17). An item of a card uses the whole width of the comment, so a narrow comment makes it longer but does not make it scroll.

### RK7: A script or a reader that knows the first lines of before this change

A person or a script can look for the line `**Finding 12**` or for the label `Decision:` in a comment. Both leave. The marker on the last line and the line with the id of the finding do not change, and deep-review itself reads only the marker.

### RK8: The review of this change holds no question

The acceptance run of R17 reviews the pull request of this change. That review can have no question and no fix against a written rule. Then no real review shows the new form of a question in its own run. The read on the test repository is the only real post of one (R17).

### RK9: An author makes a fix by hand, and the run does not continue into its fix pass

The second line of a fix names 2 ways in which the fix reaches the branch. The 2 ways do not combine in one run. When the author pushes a commit, the head of the pull request moves. `review --pr <n> --fix` continues a finished run only at the head that the run reviewed. At another head, the command starts a new run, and the new run reviews the new head. So the first run does not apply its other fixes.

The second line does not say this. On 2026-12-15 the author accepted this risk, and the fixed notice does not become longer. A later change can add the statement to the notice of what happens next in the body, which gives the command.

### RK10: The Korean words of the body change after the author accepted them

The first change of Track 1 gave the Korean body its words, and the author accepted them in the acceptance run of that change. This proposal changes 87 Korean values that the body and a comment read (R15). A reader of an earlier Korean review finds other words for the same decision in a later review. A posted review keeps its words (NG5). The acceptance reads the Korean body again (R17).

A text of the writer in Korean can still use another word for a decision. No prompt gives the writer the Korean words, and this proposal changes no prompt (NG8).

## Open Questions

No question is open. On 2026-12-15 the author answered the 3 questions that this proposal asked, and each answer is a product decision. The blocks of the 2 folded lists start with the same lines as a comment (PD12). The reason for a `PLAUSIBLE` verdict is in a fold for a fix and for a question (PD13). The options of a question are cards (PD6).

The author also decided the fixed notice of a fix (PD14) and the Korean words (PD15). On 2026-12-15 the author confirmed each decision of this proposal that waited. They are PD3, PD7 to PD11, the 6 decisions of PD15, the target of R17, the targets of M2 and M3, and the risk RK9. The new words of the notice of the record (R9) are later than that confirmation, and the author did not read them in a render.

The author chose to show the result of a reviewed departure beside its time when a choice remains (PD16). A question or fix that returns gets its details in the same list (PD17).

## Terms

This proposal uses the terms of [the review body that gives the status first](2026-12-15-review-body-status-first.requirements.md#terms). The list below repeats the ones that a reader of this document needs, and adds 8 new ones.

- **Body**: the text of the review itself, apart from the line comments.
- **Line comment**: the comment that the review puts on the line of one finding in the diff. This document also says "comment".
- **Block**: the text of one finding in the body, under "Findings outside the diff" or in one of the 2 folded lists.
- **The 2 folded lists**: the fold of the findings left as is and the fold of the findings for a later change, in the body.
- **Fold**: a part of a text that a reader opens with one click. In Markdown it is a `<details>` element.
- **Fold title**: the one line of a fold that a reader sees before the click.
- **In view**: not inside a fold.
- **Unfolded characters**: the characters of a text that are in view. A fold title is not counted.
- **First line**: the line of R1, with the name of the finding, its values and its title.
- **Second line**: the line of R2, which starts with "Needs from a person".
- **Line of the place**: the line of R4, with the link to the line of the finding and the note of that line.
- **Line of the verdict**: the line of R10, with the verdict and how the verifier checked it.
- **Mark**: a value in parentheses after the number of an option, on the bold line of its card. It is from the closed list of R7.
- **Card**: the text of one option of a question. It is one bold line with the number and the marks of the option, then a list of 3 items (R7).
- **Earlier notice**: the fixed notice of how to answer of before this change. The text of an open question or of an open fix against a written rule held it.
- **Need**: what a finding needs from a person. One helper gives it as one of 5 values, "nothing" included.
- **Demand**: what the review asks of the change for one finding. The **demand as it stands** reads each answer and each origin that a person recorded.
- **Sentence of the action**: the sentence of the writer that says what deep-review does about a finding, or what it asks.
- **Fix against a written rule**: a fix that departs from a rule of the repository. The vision note names it a departure.
- **Finding that the body prints in full**: a fix or a question with no line comment. Its place is not on a line of the diff.
- **Fix pass**: the part of a run that applies the fixes and the answers, which the person who ran the review starts with `--fix`.
- **Fixed notice**: a text of the form that is the same in each review of its language.
- **Fact**: a value that the ledger or code holds exactly. Code shows a fact as data: a labeled value, a mark, a cell of a table or an item of a list.
- **Code**, with no article: the program of deep-review. "The code", with its article, is the code of the repository under review.
- **Writer**: the worker that writes the sentences of the review from the records of the run.
- **Verifier**: the worker that examines a candidate finding and gives its verdict.
- **Decider**: the worker that decides what deep-review does about a finding.
- **The person who ran the review**: the person whose machine holds the run. This person is not always the author of the pull request.
