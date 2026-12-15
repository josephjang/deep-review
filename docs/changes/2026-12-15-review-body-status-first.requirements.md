# Product Requirements: A review body that gives the status first

[Technical design](2026-12-15-review-body-status-first.design.md)

## Summary

deep-review reviews one change to a repository. The command `deep-review publish` posts the result on the pull request as one review. The review has a body, and a line comment for each finding that has a line in the diff. This proposal changes the layout of the body. It changes no line comment in English, and in Korean it changes only the words of R18. It changes no record of the ledger and no call to GitHub.

The report [Readability and noise in `deep-review publish` reviews](../reports/2026-12-14-publish-review-readability.md) measured 5 posted reviews. In 2 of the 5, the body was too long for GitHub, and it lost the table of the minor findings first. This proposal renders 6 recorded runs again with the renderer of `main` (see "Problem"). In each render, a reader scrolls past 9,841 to 11,289 unfolded characters before the section "What needs a person".

The report gives the work 3 tracks. Track 0 corrected the statements that did not agree, and it is merged ([the consistency fixes](2026-12-14-publish-review-consistency.md)). Track 1 changes the layout. The author splits Track 1 into 2 changes: this one for the body, and a later one for the line comments.

After this change, the body starts with a status table of one row. The table gives 4 counts and the risk of the change. The counts are the findings that wait on a person, that deep-review fixes, that it asks about, and that it leaves.

The core of the change follows, with its title, its first paragraph and its reason in view. The section "What needs a person" follows the core. It lists the questions and the fixes against a written rule, and it names the other findings that wait on a person. The findings follow as an index of short lines. The text that a reader opens only to check a statement is in folds.

The proposal departs from principle 5 of [the vision note](../2026-11-05-vision.md) in 2 places, and the section "Against the vision note" names them. It amends requirements and decisions of 11 earlier proposals, and the section "The earlier requirements that this proposal amends" gives each amendment.

The author decided the layout on 2026-12-15, and the section "Product Decisions" gives each decision with the options that the author rejected. The first version of this proposal had 5 open questions. The author answered each one on the same day.

The design review raised 2 more questions. The first is about the findings that wait on a person and have no item (PD20). The second is about the sentences of the prompts that describe the layout of before this change (PD21). The author answered both on the same day, and no open question stays.

## Problem

### The top of the body does not say what the review asks

The body starts with one line of facts: the head, the merge base, the count of files, and that no file changed. The table of the findings by severity and by decision is in the section "Summary", 8,000 to 9,400 unfolded characters below the heading. A reader of the first screen does not learn if the review has 1 critical finding or no finding. The shortest form of a review already counts what waits on a person. It counts the questions with no answer, the fixes against a written rule with no review, and the unsettled choices. The full body never shows these counts.

### What a person must answer is far from the top

The numbers below come from the recorded runs of 6 pull requests of this repository: #140, #144, #149, #150, #156 and #161. Each run was rendered again with the renderer of `main` after pull request #161 merged, and each render was compared with the posted review. The author keeps the records of the runs and the renders outside the repository.

| Pull request | Start of "What needs a person", unfolded characters | Start of "The major findings", unfolded characters |
|---|---:|---:|
| #140 | 11,289 | 18,821 |
| #144 | 9,970 | 16,370 |
| #149 | 9,841 | 14,630 |
| #150 | 10,113 | 16,137 |
| #156 | 11,031 | 17,988 |
| #161 | 11,040 | 18,149 |

Before the questions, a reader passes 3 sections. The core of the change is 5,441 to 6,961 characters. The risk is 1,959 to 2,615 unfolded characters. The section "Summary" is 1,608 to 2,119 characters.

In "What needs a person", the questions and the fixes against a written rule are 52 to 2,007 characters. The reasons to look, which wait for no answer, are 1,721 to 3,539 characters in the same section. In #149 and #150 the section has no question and no fix against a written rule, and it is 1,800 and 2,933 characters long.

### The same explanation is in view in each review

The section "How the review worked" is in view before the findings. Its fixed part is 1,547 characters in 5 of the 6 runs. That part is a notice of the roles, a diagram of 7 nodes, and the meanings of the verdicts and the severities. The line that says what `low`, `medium` and `high` mean is 372 characters, in view between the grade and the text of the risk. The notices that a model wrote a text are in 5 places.

### The findings have no index that stays

A line of a major finding repeats 3 facts as labeled values. It also repeats the sentence that says what deep-review does about the finding. This proposal names that sentence the sentence of the action, and the line comment gives it too. The line does not give the path and the line number. The minor findings are a table of 5 columns, 2,527 to 11,991 characters long. A finding that the body prints in full has the heading `### Finding 8` directly below "The major findings", with no heading that says why it is there.

### A body that is too long loses the index first

When the body is over 60,000 characters, the form removes pieces in one order. The table of the minor findings is the first piece. In #140 and #156 the body lost that table, so 23 and 27 line comments of minor findings had no index. The same bodies kept 19,634 and 12,053 characters of folded findings left as is, and the explanation that is the same in each review. That explanation is in no step of the order before the shortest form.

### An approving review puts 25 lines before the core

The approval block of an approving review has up to 9 parts before the core of the change. One line joins the reasons to look, the checks and the gaps. The block names "the repository's file" and does not give its path.

### The Korean words are not consistent

The Korean table names the workers in 4 forms. Some labels are word-for-word translations that a Korean reader does not understand at the first read, such as `닿는 곳`, `빠진 곳` and `함께 붙일 것 중 하나`. The notice above a recorded decision does not say that the recorded words can be in English.

## Goals

A reader who reads only the top of the body learns what the review asks and what waits on a person. That reader also learns what the change does and why. A reader who must act finds each finding from one index, and the index stays when the body is too long. Each text that leaves the top stays on the page, one step away. No fact of the run leaves the review, but for the 5 repeated values that M5 lists.

## Non-Goals

### NG1: The line comments and the form of a finding

This proposal changes no line comment in English. In Korean, a line comment gets only the new words of R18. The first line of a comment, the line "Needs from a person", the form of a question and the fold of the verdict belong to the later change.

One function of the form gives the content of a finding to a line comment and to a finding that the body prints in full. So a finding under "Findings outside the diff" keeps the content that it has before this change. This proposal changes only the heading of that section and the level of the heading of each finding. The author wants the 2 changes apart, so that each one has its own proposal and its own acceptance run.

### NG2: The form of the options of a question

A question shows its options as a table of 5 columns. A table and numbered cards are the 2 candidates, and a real run of the later change compares them in a browser. This proposal changes neither.

### NG3: The length guides, the policy of threads, the links to threads and the replies

Track 2 of the report has 4 items:

- the length guides of the writer
- a setting that posts no line comment for a minor finding
- a link from the body to the thread of a finding
- the answers that a person writes on the pull request.

Each one needs its own proposal. Until the link to a thread exists, the place of a finding in the body is a link to the file at the reviewed head. This proposal changes one prompt in one place: R4 adds one sentence to the guide of the writer (PD16). Other sentences of 2 prompts still describe the layout of before this change. They stay until Track 2 (PD21), and RK9 names them.

### NG4: The ledger and the calls to GitHub

This proposal adds no event and no version of an event. `publish` posts one review with one call, as before this change. A review that is posted is never edited.

### NG5: The report on the machine

The report that `deep-review report` prints does not change, and the JSON form does not change.

### NG6: Where a finding goes

A finding has a line comment or a place in the body by the rules of before this change. An answer or an origin that a person records later moves no finding.

### NG7: The length of a text of the writer

Code cuts no text of the writer and refuses none for its length. The form shows the first paragraph of one text and folds the other paragraphs. The length guides of the writer belong to Track 2.

### NG8: The notices at each place where a piece is left out

A body that is too long shows a fixed notice at each place where a piece is left out. This proposal changes these notices only where a piece has a new name. It changes the notice at the top of the body (R15, PD17).

## Requirements

### R1: The body has one order

The body has the parts of Table 1, in that order. "In view" means that a reader sees the text with no click. "Folded" means that the text is in a fold, which a reader opens with one click.

| Order | Part | In view or folded |
|---:|---|---|
| 1 | The heading | In view |
| 2 | The status table, and below it the line of the counts as they stand and the notice of a continued run, each when it applies (R2, PD12) | In view |
| 3 | The approval lines of an approving review, or the line of no approval (R14) | 3 lines in view, the other parts of the approval block folded |
| 4 | The notice of what was left out, only in a body that is too long (R15) | In view |
| 5 | "What this change does": the title, the first paragraph and the reason (R4) | In view |
| 6 | The other paragraphs, the sources of the reason and the diagram (R4) | Folded |
| 7 | "What needs a person": the questions and the fixes against a written rule, and how to answer (R5) | In view |
| 8 | "Summary and findings": the summary of the writer, what happens next, and the critical and major findings as short lines by area (R6) | In view |
| 9 | The list of the minor findings, one line for each finding (R7) | Folded |
| 10 | "Findings outside the diff": each finding that the body prints in full (R8) | In view, with the folds that a finding has before this change |
| 11 | "Where a person should look": the risk and the reasons to look (R9) | In view, the reasons for the grade folded |
| 12 | "What this review did not examine" (R10) | In view, the refuted candidates folded |
| 13 | "Other parts of this review": the heading above the folds of R11 and R12 (R11) | In view |
| 14 | The findings for a later change, and the findings left as is (R11) | Folded |
| 15 | "About this review" (R12) | Folded |
| 16 | The facts of what the run reviewed, and the marker of the publication (R3) | In view |

Table 1. The order of the body after this change.

Example 1 shows this body with the content of the recorded run of pull request #140. The author of this proposal wrote it by hand from that content. It is not the output of a run. A mark `[...]` shows where the example leaves text out, and each link is shortened to `(...)`. A text in angle brackets, such as `<commit 1>`, takes the place of a commit of the branch of that pull request.

```markdown
## deep-review's review of this pull request

| Waiting on a person | To fix | To ask the author | Left as is | Risk of the change |
|---|---|---|---|---|
| 1 (an answer: 1) | 27 (major 2, minor 25) | 1 | 10 | medium (worst case: high) |

This review does not hold all of the run. To fit the length that GitHub takes, the pieces below are left out. Left out whole: the explanation that is the same in each review, the reasons for the grade of the risk. Findings whose recorded decision is left out: 10. Command that prints a finding: `deep-review report --run 096d289a --finding <n>`.

<details><summary>Where to read what is left out</summary>
[...]
</details>

### What this change does

**Every new review grades how much is at stake in the change under review, with a new worker called the assessor, and shows that grade wherever the review is read**

deep-review reviews a code change by starting a series of model workers, each with one role, and recording every answer in a permanent event log that the code calls the ledger. Until now its result said what is wrong in a change. With this change, each newly configured review also says how much is at stake when the change ships, whether or not it holds a defect.

**Why.** The first commit says: "deep-review says what is wrong in a change and nothing of what the change puts at risk when nothing in it is wrong. [...]" [1,275 characters in all]

A model wrote this account from the code and the commit messages of the change. No verifier examined it.

<details><summary>More about this change. Paragraphs: 6. Sources: 5. Diagrams: 1.</summary>

Sources: [`<commit 1>`](...), [`<commit 2>`](...), [`<commit 3>`](...), [...]

A new worker, the assessor, grades the change as submitted: `low`, `medium` or `high`. [...]

[5 more paragraphs and the diagram]

</details>

### What needs a person

- **Question: Finding 10** - [`src/review/brief.ts:921`](...) (comment on that line). deep-review asks whether the risk should say that it was graded before the fixes, and recommends marking it in the report, the short form and the JSON form. Recommended option: 1. Option that stands until an answer: 2. Edits the code: no. Question status: not answered.

To answer, run the command below in the clone that ran this review. The fix pass then applies the answer. deep-review does not read a reply on this pull request yet. If you did not run this review, give your answer to the person who ran it.

Command: `deep-review answer --run 096d289a --finding <n>`. With one of: `--option <k>`.

### Summary and findings

The review has 38 findings: 2 major, 36 minor and none critical. deep-review would fix 27, asks the author 1 question and leaves 10 as is.

[4 more paragraphs of the summary of the writer]

Nothing on this branch changes until the person who ran the review applies the fixes, and the answers given by then, in their clone with the command below, and pushes them. Command that applies the fixes: `deep-review review --pr 140 --fix`.

**A person who replays a recorded run can pay for model answers and get no measurement from them.** A replay sends the task of a recorded run to fresh, paid model workers, to measure how they answer. [...]

- **Finding 1** (major, fix): When one sample of the assessor's replay fails, the person who runs it loses the answers of the other samples they already paid for - [`src/replay/assessor.ts:265`](...) (comment on that line)
- **Finding 2** (major, fix, PLAUSIBLE): Replaying the writer of an older run gives the model contradictory instructions, so its paid answer can be refused - [`src/replay/writer.ts:251`](...) (comment on that line)

<details><summary>Minor findings: 26 (to fix: 25, to ask: 1)</summary>

Reach what a user sees: 8.

- **Finding 4** (minor, fix): A real file with an unusual name makes the engine refuse the assessor's answer, and a run can end with no grade - [`src/review/assessment.ts:37`](...) (comment on that line)
- **[Finding 8](#finding-8)** (minor, fix): When git cannot read the commit messages, the operator's log leaves out the assessor and can blame workers that were not affected - [`src/review/controller.ts:858`](...) (text in this body)
- **Finding 10** (minor, ask the author, needs an answer): After deep-review has fixed findings, the risk still reads as if it described the fixed code - [`src/review/brief.ts:921`](...) (comment on that line)
- [5 more lines]

About the code alone: 18.

- **Finding 9** (minor, fix): The README and the writer's prompt promise a check that does not exist: a text on the risk is not refused in a run with no grade - [`roles/fragments/writer-explanation.md:289`](...) (comment on that line)
- **Finding 21** (minor, fix, PLAUSIBLE): A new README paragraph is broken over three lines, against the repository's rule of one line for each paragraph - [`README.md:630`](...) (comment on that line)
- [16 more lines]

</details>

### Findings outside the diff

GitHub takes a line comment only on a line of the diff. No finding below has such a line.

<a id="finding-8"></a>

#### Finding 8

**When git cannot read the commit messages, the operator's log leaves out the assessor and can blame workers that were not affected**

Severity: minor. Verdict: CONFIRMED. Checked by: running it. Decision: fix. Its line: not changed by this pull request.

[the text of the finding, as before this change, then Finding 12 and Finding 23 in the same form]

<a id="where-to-look"></a>

### Where a person should look

Nothing waits on the items of this section, and no command answers them.

Risk of the change: medium. Worst case: high.

Everyone who starts a new review meets this change. Each run now pays for one more worker, the assessor, on the stronger model tier, [...]

[2 more paragraphs of the text of the writer on the risk]

- **Not confirmed.** Nobody could see in the repository whether a program outside it, such as a check that a pull request must pass before it merges, reads deep-review's JSON form and accepts only the previous version: [...]
- **It changes a public interface.** The people and scripts that use deep-review meet four changed interfaces: [...] Files that show it: [`src/command.ts`](...), [...]
- Fixes on a PLAUSIBLE verdict: [Finding 2](...), [Finding 21](...), [Finding 23](#finding-23), [...]

To fit the length GitHub takes, the reasons for the grade are left out; the report of the run, on the machine of the person who ran the review, prints them. Command that prints it: `deep-review report --run 096d289a --brief`.

### What this review did not examine

The settings of the repository left 132 changed paths out of this review, under `dist/**` and `test/fixtures/checkpoints/**`. No worker looked for defects in them, so nothing here says that they are right.

[3 more paragraphs of the writer]

- Checks run in this review: none.
- Changed paths left out by `scope.exclude`: 132. Patterns: `dist/**`, `test/fixtures/checkpoints/**`. Set by: the repository's file.

<details><summary>The refuted candidates: 19</summary>
[...]
</details>

### Other parts of this review

<details><summary>The findings left as is: 10</summary>
[...]
</details>

<details><summary>About this review: how it worked, how far to trust it</summary>
[...]
</details>

Reviewed by: deep-review 0.0.0+725602650a9d. Runtime: claude 2.1.332. Models: opus, sonnet. Run: `096d289a`. Commits: <merge base>..<head>. Files changed: 86. After the review: no file changed.
```

Example 1. The body of the review of pull request #140 in the new order, shortened.

### R2: The status table says what the review asks

The status table is the first text below the heading. It has one row and 5 columns. Each cell is a number or a value of a closed list, and a cell can give more counts in parentheses. A count of 0 is not written in the parentheses. In the parentheses, a count or a grade follows its word and a colon, such as "1 (an answer: 1)". The counts by severity keep the form of the approval block, such as "major 2".

The column "Waiting on a person" gives the number of findings that need something from a person. Code computes what a finding needs with one helper, from the demand as it stands (R17). The parentheses give the number of findings for each of the 4 things that a finding can need (R17).

The columns "To fix", "To ask the author" and "Left as is" count the findings by the demand as decided. These are the counts of the table in "Summary" before this change, which the summary of the writer also states.

"To fix" gives its count by severity, over the same findings. So the counts by severity add up to the count of the cell. A finding left as superseded, which the fix of another finding removes, counts as left, as before this change. "To ask the author" gives the number of questions that have an answer with an option. A question whose answer has no option still waits on a person (R17). "Left as is" gives the number of findings in the list for a later change.

The column "Risk of the change" gives the grade. In parentheses, it gives the worst case if the worst case is different from the grade. It gives the grade of a person there too, if a person recorded one.

A run can have no grade of deep-review. If its assessment failed, the cell gives a fixed value that says so. The grade of a person follows in parentheses when a person recorded one, because an approval can use that grade. If the run is older than the assessment, the cell gives a second fixed value. A person cannot grade such a run.

The table in "Summary" is removed, because the status table takes its place. That table also gave the count of all findings by severity. The fold "About this review" gives those counts after this change (R12).

An answer or an origin of a person can change the demand after the writer ran. Then the line of the counts as they stand is directly below the status table. [The consistency fixes](2026-12-14-publish-review-consistency.md#r1-post-time-demand-governs-next-step-guidance-and-surfaces-late-demand-changes) define that line, and its content does not change. For a run that continued into its fix pass, the fixed notice of that fact is below the status table too.

The status table holds no sentence. Each column head is a label, and each cell is a fact of the run that code shows as data. So [R1 of the review in the writer's words](2026-11-12-review-in-the-writers-words.requirements.md#r1-code-writes-no-sentence-of-the-run), which says that code writes no sentence about the run, is true for the table.

### R3: The facts of what the run reviewed are the last lines

The last line of the body gives these facts as labeled values:

- the engine
- the runtime and its version
- the models
- the run
- the commits from the merge base to the head
- the count of changed files
- what the run did after the review.

A run that read related repositories has one more line, with each related repository and its commit. That line has the same content as before this change, the notes on a commit included. The marker of the publication stays the last line of the text.

The labels `Head` and `Merge base` are removed, because the fact "Commits" gives the same 2 commits.

### R4: The core shows its title, its first paragraph and its reason

Under the heading "What this change does", these texts are in view: the title, the first paragraph of the text `what`, and the reason (`why`) under its label. When the change states no reason, the fixed fact that says so is in view.

One fold directly below holds the other texts. Their order is the line of the sources of the reason, the other paragraphs of `what`, and the diagram. The fold title is a fixed label with up to 3 counts: the paragraphs in the fold, the sources, and the diagrams. A count of 0 is not written. When a body that is too long leaves out the diagram, the fold holds a notice and the title gives no count of diagrams. When the fold has no content, the form writes no fold.

The same rule applies when the core is the account of the triage. That account has one paragraph, so the fold then holds only the sources.

The notice that says who wrote the core stays in view, below the reason. It gets a shorter text of 2 sentences: "A model wrote this account from the code and the commit messages of the change. No verifier examined it." The text of before this change is 128 characters, and the new text is 104 (PD15). The notice of a core of the triage does not change.

Code cuts at the first paragraph. So this change adds one sentence to the guide of the writer. The sentence says that the first paragraph of `what` states alone what the change does for the person who uses the software. It also gives the reason: the review shows that paragraph in view and folds the other paragraphs (PD16).

### R5: "What needs a person" lists what waits for an answer and names each other finding that waits

The section lists each question and each fix against a written rule. Each item starts with its kind and the name of the finding, as before this change. The item then gives the place of the finding as a link to the code. It also says where a reader finds the text of the finding: in a comment on that line, or in this body. The text of the writer and the facts of the item do not change.

The name of the finding is a link only when the body holds the text of the finding, as in a short line (R6). An item of a finding with no place in the repository gives no place.

A person can answer a question or review a fix against a written rule, and the finding can still need something. An example is a reviewed fix with a choice of a verifier that no one settled. Then the item also gives the value of R17, as a short line does.

The text of a finding can be left out of a body that is too long. Then the command that prints the finding takes the place of the part that says where the text is.

The reasons to look leave this section. They go to the section "Where a person should look" (R9).

When a question or a fix against a written rule is open, one fixed notice below the items says how to answer. The notice says 4 things:

- A person answers with the command below, in the clone that ran this review.
- The fix pass then applies the answer.
- deep-review does not read a reply on the pull request yet.
- A reader who did not run the review gives the answer to the person who ran it.

The command and its flags follow as facts, as before this change. For a run that continued into its fix pass, the notice has a second form. That form says that the command applies the answer after the fix pass ends.

A finding can wait on a person and have no item in the section. Such a finding needs a choice to settle or a new review (R17). The last line of the section is a line of facts that names each such finding (PD20). For each finding, the line gives its name, its need, its place as a link to the code, and where its text is. The text can be in a comment on its line or in this body, such as in the fold of the findings left as is.

The line does not make such a finding an item, and it gives no command, because no command settles a choice. When no such finding exists, the line is absent. Thus the section names each finding that the column "Waiting on a person" counts.

When the section lists no item, it is one line of 3 or 4 facts. The first 2 facts say that the review has no question and no fix against a written rule. The third fact is about the reasons to look. The fourth fact is the line of the other findings that wait on a person, when such a finding exists.

When the run has a reason to look, the third fact gives the number of reasons to look, as a link to "Where a person should look". This is true also when the run did not judge the conditions, because a fix on a `PLAUSIBLE` verdict is a reason to look. With no reason to look, the value is "none", or it says that the run did not judge the conditions. Thus a reader never reads "none" above reasons to look that the section does not name.

### R6: "Summary and findings" gives the critical and major findings as short lines

The heading "Summary and findings" takes the place of the headings "Summary" and "The major findings". The section holds, in this order:

- the summary of the writer
- the fixed notice of what happens next, with the command that applies the fixes
- the areas of the writer with their findings
- the list of the minor findings, in a fold (R7).

An area keeps its title, its sentences and its diagram. Each finding of an area is one short line with these parts, in this order:

- the name of the finding, which is a link to its text in the body only when the body prints the finding
- in parentheses, the values that the paragraph below this list gives
- the title of the writer
- the place, as `path:line`, which is a link to that line at the reviewed head
- where a reader finds the text of the finding: in a comment on that line, or in this body.

The parentheses always give the severity and the decision. They give the verdict `PLAUSIBLE` only when that is the verdict. They give the mark `unverified` only when no verifier examined the finding. They give what the finding needs from a person when it needs something (R17). They give the current status when an answer or an origin of a person changed it.

The line no longer gives the verdict `CONFIRMED`, the sentence of the action, or the recommended option of a question. The line comment or the text in the body gives each of them. A body that is too long can leave out the text of a finding. Then the command that prints the finding takes the place of the last part. The line then does not say that the text is in this body.

Each part of the line is a fact that code shows as data, or the title of the writer. The values in the parentheses are values of closed lists. Code joins no fact into a sentence, so R1 of the review in the writer's words is true for the line.

Two notices of the consistency fixes stay in this section. One is the fixed line that says that no critical or major finding asks. The other links each critical or major finding that asks after a late answer or origin.

### R7: The minor findings are a folded list of one line each

A fold at the end of "Summary and findings" takes the place of the section "The minor findings" and of its table. The fold title gives the number of minor findings to fix or to ask about. It also gives how many of them are to fix and how many are to ask.

The fold lists each such finding as one line in the form of R6. The lines are in groups by what the finding reaches: what a user sees, the code alone, or not given. The groups are in that order, and the lines of a group keep the order of rank. Each group starts with its label and its count. The groups take the place of the column "Reaches" of the table, so the fact stays for each finding.

### R8: "Findings outside the diff" has a heading

The findings that the body prints in full are under the heading "Findings outside the diff". One fixed notice below the heading gives the reason. GitHub takes a line comment only on a line of the diff, and no finding of the section has such a line. The heading of each finding is one level below the heading of the section.

The notice is true for each finding of the section. Its line can be outside the diff, its file can have no diff on GitHub, or it can have no place in the repository. The notice does not say that the body prints each finding in full. A minor finding whose text is left out stays in the section as a short line or in a count. A major one keeps its short line in its area.

The content of each finding does not change (NG1). The list of the findings whose text is left out, and the count of those that are not listed, stay in this section. When the body prints no finding in full, the section is absent.

### R9: "Where a person should look" holds the risk and the reasons to look

The section "Where a person should look" comes after "Findings outside the diff". It takes the place of the section "How much is at stake in this change". It holds, in this order:

- one fixed notice that nothing waits on the items of the section and no command answers them
- the grade and the worst case as facts, and the grade of a person with its note
- the text of the writer on the risk
- each fact that the assessor did not confirm
- each reason to look: a change to a public interface, an effect on many files, and the fixes on a `PLAUSIBLE` verdict
- the reasons for the grade, folded.

The content of each item is the content of before this change. The line that says what `low`, `medium` and `high` mean goes to the fold "About this review" (R12).

A run can have no grade of deep-review. Then the fixed line of before this change takes the place of the grades and of the text of the writer. The line says that the assessment failed, or that the run is older than the assessment. When no condition is true, the section says so as a fact, or it says that the run did not judge the conditions. The fixes on a `PLAUSIBLE` verdict follow that fact when such a fix exists.

### R10: "What this review did not examine" comes after "Where a person should look"

The section keeps its content. That content is the text of the writer, the fixed line on the checks, each gap as facts, and the refuted candidates in a fold. Its place is after "Where a person should look". The fold title gives the number of refuted candidates. So the list of gaps no longer repeats that number when the fold is in the body.

### R11: The findings for a later change and the findings left as is are one fold each

Each of the 2 lists is one fold with no heading of its own. The fold title gives the name of the list and the number of its findings. A list with no finding is absent. When a body that is too long leaves out each finding of a list, the list has no fold. It is then one line with the name of the list, the count of the findings that are not listed, and a notice.

Inside the fold, the block of a finding holds no second fold. The recorded decision of the finding is in view inside the block, under the label of the worker that recorded it. Before this change, a reader opens 2 folds to read a recorded decision. After this change, a reader opens 1.

One heading, "Other parts of this review", is directly above the 2 folds and the fold of R12. Without it, the folds come directly after "What this review did not examine". Then a reader reads them as a part of what the review did not examine. The fold of R12 is in each body, so the heading is in each body too.

### R12: "About this review" folds what is the same in each review, with the tables of trust

One fold near the end of the body, below the heading of R11, takes the place of the sections "How the review worked" and "How far to trust this review". It holds, in this order:

- the notice of what each worker does
- the counts of the run from the candidates to the findings, and the count of the findings by severity
- the fixed diagram of how the review worked
- what each verdict means, what the mark `unverified` means, what a severity means, and what `low`, `medium` and `high` mean
- when a finding waits on a person, what each need means and what a person does for it
- the table of the verdicts, the table of how the findings were checked, and the counts of the candidates and of the refuted candidates
- the notices about models: who chose the grade of the risk, who wrote the sentences, and for an approving review what the approval uses
- for a run with no explanation of the writer, the notice that says so
- the parts of the answer of the writer that the review lacks
- the findings that a person answered after the writer ran.

The fold title names the parts that the fold holds: how the review worked, what its words mean, and how far to trust it. When a body that is too long leaves out the fixed explanation, the fold title does not say what its words mean.

### R13: A part with nothing to list is one line or is absent

"What needs a person" with no item is one line (R5). A run with no critical or major finding that asks has one fixed line in "Summary and findings". Some parts are absent when they have nothing to list. These are the list of the minor findings, "Findings outside the diff", the fold of the refuted candidates, and the 2 folds of R11.

### R14: An approving review keeps 3 lines at the top and folds the other parts of the approval block

An approving review has these 3 parts in view, directly below the status table:

- the line of the approval, with its policy, its layer and the posting account
- the fixed line that says what the policy approves
- the fixed notice of which account approves.

Their content does not change.

One fold directly below holds the other parts of the approval block:

- the table of the conditions
- the answers that the conditions used
- the findings that a setting leaves
- what the policy did not use
- the reasons to look, with the gaps
- where the engine read the file of the repository.

The second and the third part are absent when they have nothing to list, as before this change. The fold title names the conditions, what the policy did not use, the reasons to look and the gaps.

Inside the fold, the fifth part is a list of 3 or 4 items in place of one line. The items are the reasons to look, the checks, the gaps and the excluded paths. The item of the excluded paths is absent when the run excluded no path. The last part names the file by its path, `.deep-review/config.toml`.

In a review that gives no approval under an approving policy, the line of no approval is directly below the status table. Its content does not change.

### R15: A body that is too long loses its pieces in a new order

When the body is over the limit, the form removes pieces in the order of Table 2. It stops at the first piece after which the body fits.

Three rules of before this change stay. A row on "each finding" takes one finding at a time, the last-ranked finding first. Rows 3, 5, 8 and 9 skip a finding with an open question or an open fix against a written rule. They also skip a finding with a choice that no one settled. The same rows skip a critical or major finding that asks after a late answer or origin.

These rules do not read the helper of R17. So the rows skip the same findings as before this change. A minor finding that needs only a new review is not skipped, as before this change (TD3 of the design).

| Order | What leaves | What stays in its place |
|---:|---|---|
| 1 | The fixed explanation: the notice of the workers, the fixed diagram, and the meanings of the verdicts, the severities, the grades and the needs | Nothing in its place. The notice at the top names the piece |
| 2 | The reasons for the grade | A notice and the command that prints them |
| 3 | The recorded decision of each finding left as is, then of each finding that the body prints in full | The command that prints the finding |
| 4 | The refuted candidates | Their count and a notice |
| 5 | Each finding left as is | Their count as not listed |
| 6 | The diagrams of the areas, of the core and of each finding that the body prints in full | A notice |
| 7 | The list of the minor findings | Their counts and a notice |
| 8 | The text of each finding that the body prints in full | Its short line, and the command that prints it |
| 9 | The short line of each such minor finding | Their count as not listed |
| 10 | The recorded decision of each finding that rows 3 to 9 skip | As row 3 |
| 11 | Each finding left as is that row 5 skips | Their count as not listed |
| 12 | All but the shortest form | The shortest form (R16) |

Table 2. The order in which a body that is too long loses its pieces.

Two things change. The fixed explanation, which is the same in each review, is a new first step. The list of the minor findings moves from the first step to the seventh, after the diagrams. The other steps keep their order.

The notice of what was left out is below the status table and the approval lines, and before the core. It has 2 parts (PD17). The part in view is 2 short fixed sentences, the facts of what was left out, and the command that prints a finding. The first sentence says that the review does not hold all of the run. The second says that the pieces below are left out to fit the length that GitHub takes.

The second part is a fold directly below, with a fixed text. That text says where a reader finds each kind of piece that a command prints. It also says that no command prints a text of the writer or the fixed explanation. The shortest form gives the meanings of the fixed explanation again (R16).

### R16: The shortest form has the same shape

The shortest form is the body that the form posts when no longer body fits. It holds no text of a worker and no text whose length a run decides. After this change it holds, in this order:

- the heading and the status table, with the line of the counts as they stand when that line applies
- the 3 approval lines and the fold of R14, without the name of the base branch, or the line of no approval
- the notice of the shortest form, with the command that prints a finding, and the fixed notice of what happens next
- "What needs a person": the notice of how to answer with the command, and the count of the other findings that wait, each when it applies
- "Where a person should look": the label of each condition that is true, and the number of fixes on a `PLAUSIBLE` verdict
- "What this review did not examine": the fixed line on the checks and the label of each kind of gap
- the heading of R11
- the fold "About this review": the counts by severity, the meanings that R12 lists, the tables of trust and the notices about models
- the last lines of R3, with the line of the related repositories, without the version of the runtime and without the models.

When no condition is true, or when the run judged none, a fixed value says so in place of the labels.

The first step of Table 2 takes the meanings from the full body. The shortest form gives them again, because each one is a fixed text. Thus each word of the status table has its meaning one fold away, also in the shortest form.

The status table takes the place of 2 parts of the shortest form of before this change. They are the table of the findings, and the line of the counts of what waits on a person. That line counted the choices that no one settled. The status table counts the findings that have such a choice.

### R17: One helper says what a finding needs from a person

Code computes what a finding needs from a person in one place. The value is one of 5:

- `nothing`
- an answer, for a question with no answer
- accept or reject, for a fix against a written rule that no person reviewed
- a choice to settle, for a finding with a choice of a verifier that no one settled
- a new review, for a finding whose decision an origin of a person contradicts.

A finding can meet the tests of 2 values. Then the helper gives the first value of this order: a new review, an answer, accept or reject, a choice to settle. The technical design gives the test of each value. So each finding has one value, and the counts of the values add up to the number of findings that wait on a person.

The helper reads the demand as it stands, so an answer or an origin that a person recorded after the writer ran changes the value. The status table (R2) and the short lines (R6, R7) use the helper. The later change for the line comments uses the same helper for the line "Needs from a person". Thus the body and the comments cannot disagree on what a finding needs.

### R18: The Korean words

The Korean table of words changes in 4 ways. The technical design gives each entry.

- Each worker has one name of the form `<role> 작업자`, in each text of the table.
- The labels that are word-for-word translations get plain Korean words. The report names them: `닿음` and `닿는 곳`, `빠진 곳`, `함께 붙일 것 중 하나`, and `승인: 함`.
- The notice above a recorded decision says that the recorded words can be in English.
- Each new label and notice of this proposal has a Korean entry.

A line comment reads the same table, so a Korean line comment shows the new words. Its form does not change (NG1). The lines of 4 to 6 labeled values that the report names are of 2 kinds. Those of the body become the status table, the last line and the lists of this proposal. The line of facts of a finding belongs to the later change.

### R19: The README

The README describes the body of the review part by part. It gets the new order, the status table, the folds, the new order of Table 2 and the new shortest form. It says that the old notice of how to answer stays in the text of a question or of a fix against a written rule. That text is in a line comment, or in a block under "Findings outside the diff". The later change removes the old notice.

### R20: The acceptance runs

The change is accepted by real runs, as principle 12 of the vision note requires. The technical design gives the test strategy. The acceptance has 4 parts:

- The 6 recorded runs are rendered again with the new renderer, and the metrics M1 to M6 are measured on them.
- deep-review reviews the pull request of this change, in English, and posts the review. A person reads it on GitHub in the Conversation tab.
- The same pull request is reviewed in Korean and printed with `publish --dry-run`. The author reads the Korean body.
- One real approving review is posted on a small pull request of a test repository with `review.approval = "clean"` (PD19). The posting account is not the account that opened the pull request. A person reads the review on GitHub.

For each real review, a person makes these 7 checks and records the result:

- The top says what the review asks.
- The first paragraph of the core states alone what the change does (PD16).
- Each link of the index goes where its label says.
- Each fold opens on GitHub.
- Each diagram inside a fold renders when the fold opens. Before this change no fold of the body holds a diagram.
- The fold "About this review" has what a reader looks for there.
- Each title of a finding in view uses only names from the code that the text in view explains. If not, the person records the title and the name (PD21, V10).

## The earlier requirements that this proposal amends

Each item gives what the earlier text said, what it says after this change, and why. An earlier requirement that this section does not name stays as it is.

### A1: R1 of the review that reads as a report, the order of the body

[R1](2026-11-04-review-that-reads-as-a-report.requirements.md#r1-the-body-puts-first-what-a-person-must-know-and-do) gave the body one order, which started with the heading, one line on what the run reviewed, and a summary. Later proposals changed that order. After this change the order is Table 1 of R1. The reason is the first problem of this proposal: the top did not say what the review asks.

### A2: R2 of the review that reads as a report, the notice of how to answer

[R2](2026-11-04-review-that-reads-as-a-report.requirements.md#r2-what-needs-a-person-is-one-list) said that the section ends with the command, who runs it and where, and that a reply is not read yet. After this change the notice also tells a reader who did not run the review what to do (R5). The reason is that the author of a pull request is frequently not the person who ran the review.

### A3: R3 of the review that reads as a report, how the review worked

[R3](2026-11-04-review-that-reads-as-a-report.requirements.md#r3-how-the-review-worked-in-counts-the-engine-takes-from-the-ledger) gave the section "How the review worked" a place before the findings, "so the body needs no legend". After this change its content is in the fold "About this review" (R12). The reason is that the text is the same in each review, and a reader who knows it reads past it each time.

### A4: R4 of the review that reads as a report, the line of a major finding

[R4](2026-11-04-review-that-reads-as-a-report.requirements.md#r4-the-major-findings-by-area) said that the line of a finding gives its verdict and the sentence of the action. After this change the line is the short line of R6. The reason is that the line is an index: a reader uses it to find a finding, and the line comment gives the sentence.

### A5: R12 of the review that reads as a report, how far to trust the review

[R12](2026-11-04-review-that-reads-as-a-report.requirements.md#r12-how-far-to-trust-the-review) gave the tables of trust and the notice about the model a section in view. After this change they are in the fold "About this review" (R12). The author chose this on 2026-12-15 (PD5).

### A6: R13 of the review that reads as a report, the minor findings

[R13](2026-11-04-review-that-reads-as-a-report.requirements.md#r13-the-minor-findings-are-folded) gave the minor findings a section with counts and a folded table of 5 columns. After this change they are a folded list of short lines in groups (R7). The fact "which of them need a person" leaves the counts, because the short line of such a finding says what it needs, and "What needs a person" lists it.

### A7: R5, R7 and R8 of the review that reads as a report are not amended

[R5](2026-11-04-review-that-reads-as-a-report.requirements.md#r5-each-comment-says-each-fact-once), [R7](2026-11-04-review-that-reads-as-a-report.requirements.md#r7-a-plausible-verdict-says-why) and [R8](2026-11-04-review-that-reads-as-a-report.requirements.md#r8-a-question-and-a-departure-say-what-stands) give the form of a comment, of the reason for a `PLAUSIBLE` verdict and of a question. That form is the content of a finding, which this proposal does not change (NG1). The later change for the line comments amends them.

### A8: R1 of the core of the change, nothing between the facts and the core

[R1](2026-11-09-core-of-the-change-on-the-pull-request.requirements.md#r1-the-review-opens-with-the-core-of-the-change) said that the core comes right after the heading and the line on what the run reviewed, and that nothing comes between them. After this change the status table is between the heading and the core (R2). The line on what the run reviewed is the last line (R3). The first departure from principle 5 gives the reason. The sentence that the core is never cut to fit the body stays true.

### A9: R6 and PD8 of the core of the change, the reasons to look

[R6](2026-11-09-core-of-the-change-on-the-pull-request.requirements.md#r6-what-needs-a-person-lists-the-reasons-to-look) put the reasons to look in "What needs a person", after the items that wait for an answer. [PD8](2026-11-09-core-of-the-change-on-the-pull-request.requirements.md#pd8-the-reasons-to-look-belong-to-what-needs-a-person) gave the reason: with a separate section, the body can say "Nothing here needs a person" above a list of reasons to look. After this change the reasons to look are in their own section (R9). The line of R5 keeps what PD8 protects, because it gives the number of the reasons to look as a link.

The reason for the move is the size. In the 6 runs the reasons to look are 1,721 to 3,539 characters. The items that wait for an answer are 52 to 2,007 characters.

### A10: R9 and PD9 of the core of the change, the place of what was not examined

[R9](2026-11-09-core-of-the-change-on-the-pull-request.requirements.md#r9-what-the-run-did-not-examine-follows-what-needs-a-person) put the section directly after "What needs a person", and [PD9](2026-11-09-core-of-the-change-on-the-pull-request.requirements.md#pd9-what-the-run-did-not-examine-moves-up) moved it up for principle 5. After this change the section is after "Where a person should look" (R10). The second departure from principle 5 gives the reason.

### A11: R10 and PD13 of the risk of a change, the place of the risk

[R10](2026-12-03-risk-of-a-change.requirements.md#r10-the-risk-shows-right-below-the-core-of-the-change) put the risk right below the core, with one fixed line under the grade that says what the grades mean. [PD13](2026-12-03-risk-of-a-change.requirements.md#pd13-the-risk-sits-right-below-the-core) gave the reason: a reader weighs each question and each finding by what is at stake. After this change the grade is in the status table, above the core. The text of the risk is in "Where a person should look" (R9), and the line of the meanings is in "About this review" (R12). The grade is now earlier than R10 put it, and the text is later. R10 for the report on the machine does not change.

### A12: R2 and PD1 of the review that always posts, the order

[R2](2026-11-14-review-that-always-posts.requirements.md#r2-what-does-not-fit-leaves-in-one-order) removed the table of the minor findings first, because each row repeats the comment of its finding. [PD1](2026-11-14-review-that-always-posts.requirements.md#pd1-what-a-text-is-worth-is-what-the-reader-loses-without-it) measured a text by what the reader loses without it. After this change the order is Table 2 of R15. A row of the table repeated the sentences of a comment. But the table was the only list of the minor findings, and a reader lost that list.

PD1 gets one more measure, which comes first. A text that is the same in each review says nothing about this run. So it leaves before each text about the run.

### A13: R5 of the review that always posts, the shortest form

[R5](2026-11-14-review-that-always-posts.requirements.md#r5-the-floor-always-fits) lists what the shortest form holds. After this change the list is R16. The shortest form continues to hold no text whose length a run decides.

### A14: R6 and PD10 of the review that always posts, the notice of what was left out

[R6](2026-11-14-review-that-always-posts.requirements.md#r6-the-review-says-what-it-left-out) put the notice "directly under its heading", and [PD10](2026-11-14-review-that-always-posts.requirements.md#pd10-the-notice-comes-first) gave the reason: a reader who reads only the top must know that the page leaves something out. After this change the notice is below the status table and the approval lines, and before the core (R15). The reason of PD10 stays true, because the notice is in the top. The explanation that is the same in each such review goes into a fold directly below the notice (PD17).

### A15: R9 and M4 of the review that approves, the approval block

[R9](2026-12-04-review-that-approves.requirements.md#r9-an-approving-review-says-first-what-the-approval-is) put the 7 parts of the approval block in view, directly after the facts of what the run reviewed. After this change the first 3 parts are in view below the status table. The other parts, up to 6, are in one fold (R14). [M4](2026-12-04-review-that-approves.requirements.md#m4-a-reader-who-reads-only-the-approval-block) tests a reader who gets only the approval block. After this change that reader gets the 3 lines and the content of the fold. The author chose this on 2026-12-15 (PD6).

### A16: R10 and R11 of the review that approves, the shortest form and the line of no approval

[R10](2026-12-04-review-that-approves.requirements.md#r10-the-approval-block-is-part-of-the-shortest-form-and-the-other-parts-of-the-review-do-not-change) said 2 things. The shortest form holds the approval block after the facts of what the run reviewed. The other parts of the review do not change. After this change the shortest form holds the block in the shape of R14. [R11](2026-12-04-review-that-approves.requirements.md#r11-a-comment-of-a-run-with-an-approving-policy-names-the-policy-and-each-condition-that-is-not-true) put the line of no approval directly after the same facts. After this change the line is below the status table.

### A17: R5 of the review in the writer's words, where each fact is

[R5](2026-11-12-review-in-the-writers-words.requirements.md#r5-each-fact-is-shown-as-data-beside-the-text-it-belongs-to) said where the form shows each fact. It named the line on what the run reviewed and the table of the summary. It also named one line of labeled values for a finding in a list.

After this change the facts of the first line are on the last line. The table of the summary is the status table. A finding in the index is the short line of R6. Each fact is still data. R1 of that proposal is not amended, as R2 and R6 of this proposal show.

### A18: R14 of a review that reads related repositories, the line of the related repositories

[R14](2026-12-09-related-repositories.requirements.md#r14-the-report-and-the-review-say-what-the-run-read-and-what-it-did-not-read) said that the review names the related repositories "in one line of the facts of its top". After this change that line is with the last lines of the body (R3). The reason is the first departure from principle 5: the top holds only what a reader needs first. The gaps of the related repositories stay in "What this review did not examine".

### A19: R6 of the review of a fix run, the line on what the run reviewed

[R6](2026-11-08-review-of-a-fix-run.requirements.md#r6-the-posted-review-says-that-the-run-went-on-to-fix) said that the line on what the run reviewed says that the run went on to fix. After this change the fact "After the review" is on the last line. The fixed notice of a continued run is below the status table (R2, PD12). The reason is that a reader of a continued run must know at the top that the fix pass started.

### A20: R12 of what a review asks, the list for a later change

[R12](2026-12-06-what-a-review-asks.requirements.md#r12-the-list-for-a-later-change) said that the list is "a section of the body with a heading of its own". After this change the list is one fold whose fold title names it, with no heading of its own. One heading is above it and the other folds at the end of the body (R11). The status table gives the count of the list, in the full body and in the shortest form.

### A21: R4 of the core of the change, the notice of who wrote the core

[R4](2026-11-09-core-of-the-change-on-the-pull-request.requirements.md#r4-the-review-says-whose-reading-the-core-is) said that a fixed notice under the core says 3 things. The core is deep-review's account of the change. It is written from the code and the commit messages. No verifier examined it.

After this change the notice is shorter, and it is above the fold of the core (R4, PD15). It says that a model wrote the account, from what, and that no verifier examined it. It no longer names deep-review, because the heading of the review names it. What R4 requires stays true.

### A22: R1 and PD1 of the consistency fixes, the table of the summary

[R1](2026-12-14-publish-review-consistency.md#r1-post-time-demand-governs-next-step-guidance-and-surfaces-late-demand-changes) put the line of the counts as they stand directly below the table of the summary. After this change that line is directly below the status table (R2). [PD1](2026-12-14-publish-review-consistency.md#pd1-keep-decided-counts-in-the-summary-table-and-add-a-current-line-only-when-they-diverge) stays true: the counts by decision are the counts as decided, and the line is written only when the 2 are different.

### A23: R4 of the settled choice, what "What needs a person" lists

[R4](2026-11-06-choice-settled-on-the-record.requirements.md#r4-the-form-places-each-finding-by-its-decision-alone) said that "What needs a person" lists the questions and the fixes against a written rule, "and nothing else". After this change the section also names each finding that waits on a person for a choice to settle or a new review. These findings have no item, and one line of facts names them (R5, PD20). The reason is that the status table counts such a finding. So "What needs a person" names each finding that the status table counts.

The line does not make such a finding an item, and it adds no command, because no command settles a choice. The rest of R4 stays. The finding stays in its place, and its block gives each choice of its verifiers.

## Metrics

### M1: The start of "What needs a person", in unfolded characters

The measure is the offset of the heading "What needs a person" in the Markdown text, less each character inside a fold before it. The report gave the offset in the Markdown text. A fold cannot lower that offset, so this proposal counts unfolded characters. The target is under 3,000 in each of the 6 recorded runs.

Table 3 gives the measured value of before this change and 2 predictions. Prediction A keeps 2 notices in view, with their texts of before this change. They are the notice of who wrote the core and the notice of what was left out. The author rejected that option for each notice (PD15, PD17). Prediction B is the prediction for this proposal, with the short notices of R4 and R15. Both predictions count the status table from the labels of R2, which gives 144 to 199 characters in these runs.

| Pull request | Before | Prediction A | Prediction B |
|---|---:|---:|---:|
| #140 | 11,289 | 2,988 | 2,528 |
| #144 | 9,970 | 2,299 | 2,275 |
| #149 | 9,841 | 2,678 | 2,654 |
| #150 | 10,113 | 2,525 | 2,501 |
| #156 | 11,031 | 2,935 | 2,475 |
| #161 | 11,040 | 2,679 | 2,655 |

Table 3. The start of "What needs a person" in unfolded characters.

The target is a measure on these 6 runs and on each acceptance run. It is not a limit that code enforces.

Before "What needs a person", the writer writes 3 texts: the title, the first paragraph of `what`, and `why`. In the 6 runs they are 1,682 to 2,311 characters together, and `why` alone is 953 to 1,593. The guide of the writer permits about 2,000 characters of `why`. A run that used them misses the target, and code does not cut the text (NG7). The author accepts this (PD18). The acceptance records such a run, and Track 2 uses the record for the length guides.

### M2: The list of the minor findings stays in the 2 long runs

The bodies of #140 and #156 are over the limit before this change, and both lose the table of the minor findings. The target is that both bodies keep the list of the minor findings after this change.

An estimate with the steps of before this change in the order of Table 2 gives this result. The body of #140 loses the fixed explanation, the reasons for the grade, and the recorded decisions of 10 findings. Then it fits. The body of #156 loses the first 2 of those pieces and the recorded decisions of 2 findings. Then it fits.

The estimate does not include the shorter lines of R6 and R7, which make both bodies some thousands of characters shorter. The acceptance records the pieces that each body loses.

### M3: The characters that code writes before "What needs a person"

The measure is the same offset as M1, less the 3 texts of the writer. The target is 500 at most for a body with nothing left out and no approving policy. The prediction for the 4 such runs is 333 to 405.

Some texts add to the measure, and the target of 500 does not count them. A body that is too long adds the notice of what was left out. An approving review adds its 3 lines. A continued run adds its notice, and a late answer or origin adds the line of the counts as they stand. The acceptance records each of them.

### M4: What a reader finds within one step

Principle 6 asks that the evidence of a statement is one step from the statement. The measure is a test with 2 new sessions of a model, each with no tool and no other context, in English and in Korean.

The first session gets only the text in view before "What needs a person". It answers these questions:

- What does the change do, and why?
- How many findings wait on a person, and for what?
- How many findings does deep-review fix, and at which severities?
- What is the risk of the change?
- Does the review leave pieces out?

The second session gets the whole body as text. It answers these questions:

- How does a person answer a question?
- Which findings wait on a person, and what does each one need?
- Which findings have no line comment?
- Where does a person look, and why?
- What did the review not examine?
- What do `PLAUSIBLE` and `medium` mean?
- Who wrote the sentences of the review?

The author compares the answers with the run. The target is a correct answer to each question. For each answer of the second session, the author also records the number of steps from the top: in view, 1 fold, or 1 link.

### M5: No fact of the run leaves the body

For each of the 6 runs, each fact and each text of the body of before this change is in the body after this change. The comparison renders the 2 bodies of each run with nothing left out, as if no limit of length applied.

The reason is the 2 long runs, #140 and #156. Their bodies leave out pieces to fit, before this change and after it, and they leave out different pieces. M2 measures what these bodies leave out. So M5 compares the bodies before any piece leaves.

The only exceptions are these 5 values, which the body repeats from another place:

- the verdict `CONFIRMED` in a line of the index
- the sentence of the action in a line of the index
- the recommended option in a line of the index
- the labels `Head` and `Merge base`
- the count "In a comment on their line" of the minor findings.

The count of all findings by severity moves from the table of the summary to the fold "About this review". The target is no other loss.

The acceptance compares the 2 bodies of each run piece by piece (T6 of the design). It is not a test of CI, because the author keeps the records of the runs outside the repository.

### M6: The start of the first line of the index

The measure is the offset, in unfolded characters, of the first short line of a critical or major finding. With no such finding, it is the offset of the fixed line that says so. Before this change it is 14,630 to 18,821. The prediction is 4,300 to 6,600. No target is set, because the summary of the writer is before the index and code does not cut it.

## Product Decisions

### PD1: The status table is above the core

On 2026-12-15 the author chose the full status table as the first text below the heading. The reason is that each reader needs the result first. The author of the pull request learns what to do. A reader with little context learns how much the review found. The table is 144 to 199 characters in the 6 runs.

The author rejected 2 options. One line with only the items that wait and the risk leaves the counts of the findings in "Summary", far from the top. The table directly below the core keeps principle 5 as written, but the table is then about 2,400 unfolded characters below the heading.

### PD2: The counts by decision stay the counts as decided

The 3 columns of the decisions count by the demand as decided, and the column "Waiting on a person" reads the demand as it stands. An answer of a person can make the 2 different. The consistency fixes settled this for the table of the summary ([PD1](2026-12-14-publish-review-consistency.md#pd1-keep-decided-counts-in-the-summary-table-and-add-a-current-line-only-when-they-diverge)). The counts agree with the summary of the writer. One labeled line gives the counts as they stand, only when they are different. This proposal moves the table and keeps the rule.

The rejected option puts the counts as they stand in each column. Those counts disagree with the summary of the writer and with the short lines, and no line says why.

### PD3: The whole section of what was not examined goes after the findings

On 2026-12-15 the author chose to put the whole section after the findings and after "Where a person should look". The section is 1,285 to 1,619 unfolded characters in the 6 runs. With the section in its place of before this change, the index of the findings starts that much later.

The author rejected 2 options. The part in view directly after "What needs a person" keeps principle 5 and costs the full length. Only the list of the gaps at the top, about 400 characters, separates the facts from the text of the writer that explains them.

### PD4: The core shows the title, the first paragraph and the reason, and folds the sources

On 2026-12-15 the author chose to keep 3 texts in view and to fold the sources, the other paragraphs and the diagram. With this choice, each of the 5 runs of the report starts "What needs a person" under 3,000 unfolded characters.

The author rejected 3 options. The report proposed the line of the sources in view. Then 1 of the 5 runs is under 3,000, because that line is 329 to 644 characters of links. With no fold, each run is far over 3,000. A change of the prompt first, with no fold, changes how the writer writes and not what the form shows.

### PD5: The risk and the reasons to look have their own section, and the meanings of the grades are folded

On 2026-12-15 the author chose one section after the findings for the text of the risk and the reasons to look. The line that says what the grades mean goes to the fold "About this review". The grade itself is in the status table.

The author rejected 2 options. The same section with the meanings in view costs 372 characters in each review for a text that does not change. The risk and the reasons to look in their places of before this change put about 6,100 unfolded characters before the first question.

### PD6: The approval keeps 3 lines at the top

On 2026-12-15 the author chose to keep 3 parts in view. They are the approval line, the meaning of the policy, and the notice of which account approves. The table of the conditions and each part after it are folded. The 3 lines say that code approved, by which rule, and as which account. The table shows values that the policy already requires, so in an approving review each row says that a condition is true.

The author rejected 2 options. The first option splits the one long line into a list and keeps the whole block in view. It does not amend R9 of the review that approves, but the block stays about 25 lines above the core. No change keeps the problem.

### PD7: The list of the minor findings leaves after the diagrams

On 2026-12-15 the author chose the order of Table 2. The list of the minor findings is the index of up to 29 line comments in the recorded runs. The diagrams are 225 to 783 characters in those runs, so their step frees little. A reader loses less with a diagram than with the index.

The author rejected 3 options. Two of them put the list before the diagrams, or before the findings left as is. The third adds only the fixed explanation as a first step, and still removes the list next.

### PD8: One new notice of how to answer is in "What needs a person", and the text of a finding keeps its notice for now

The notice of R5 is in "What needs a person" one time, and it tells a reader who did not run the review what to do. The text of an open question or of an open fix against a written rule keeps its notice of before this change. That notice speaks only to the person who ran the review. The text of the finding is in its line comment, or in its block under "Findings outside the diff" when it has no line comment (NG1).

So for a time one review shows 2 wordings. The new one is in "What needs a person". The earlier one is in each line comment of an open question or of an open fix against a written rule. It is also in the body itself, in the block of each such finding under "Findings outside the diff". The author accepts this, because the 2 changes stay apart (NG1). The later change removes the earlier notice from the text of a finding.

### PD9: A short line does not repeat what the comment says

The short line of R6 drops the verdict `CONFIRMED`, the sentence of the action, and the recommended option. `CONFIRMED` is the verdict of most findings, so the line names only the verdict that a reader must notice. The sentence and the option are in the line comment or in the text in the body, one step from the line. The line gains the place of the finding and where its text is, which the line of before this change did not give.

### PD10: The groups of the list of the minor findings keep what the column "Reaches" said

The table of the minor findings had a column that said what each finding reaches. A list of one line each has no column. A value in each line adds about 20 characters to each of up to 29 lines. Two groups with a label give the same fact for each finding at the cost of 2 lines.

### PD11: The target counts unfolded characters

The report measured the start of "What needs a person" as an offset in the Markdown text and set the target of 3,000. A fold does not lower that offset, and this proposal uses folds. The measure that agrees with what a reader scrolls past is the unfolded count. A browser shows each fold as its fold title, which this count leaves out. That is 18 to 65 characters for each fold in the recorded bodies.

### PD12: The notice of a continued run stays at the top

The decisions of 2026-12-15 move the facts of what the run reviewed to the last line. They do not name the notice of a run that continued into its fix pass. This proposal keeps that notice below the status table. A reader of such a review reads "To fix" in the table. That reader must learn there that the fix pass already started on the machine that ran the review. The notice is about 200 characters, only in a continued run.

### PD13: Each text stays on the page

This proposal folds texts and removes none. The report considered a command of the report on the machine in place of the recorded decisions of the findings left as is. That moves the evidence more than one step from the statement, and a reader who did not run the review cannot run the command. So the recorded decisions stay on the page, and only the second fold around them is removed (R11).

### PD14: The body changes first, and the comments later

On 2026-12-15 the author chose to change the body first. The body is where the author of a pull request sees the larger change. The helper of R17 belongs to both changes, so this proposal adds it, and the later change uses it.

### PD15: The notice of who wrote the core stays in view, with a shorter text

On 2026-12-15 the author chose a shorter notice in view, below the reason: "A model wrote this account from the code and the commit messages of the change. No verifier examined it." The text is 104 characters, and the text of before this change is 128. After this change the top is all that many readers read. Principle 1 asks that the reader knows which statement has no evidence, and R4 of the core of the change requires the notice.

The author rejected 3 options. The first keeps the text of before this change in view. That adds 24 characters to each run, and #140 then starts "What needs a person" at 2,552 unfolded characters. With the notice of what was left out of before this change too, #140 starts at 2,988, 12 under the target (prediction A of M1).

The second option moves the notice into the fold of the core. Each run gains 130 characters at the top, but a reader of the top is not told that a model wrote the core. The third moves the notice into "About this review". The gain is the same, and the notice is far from the text that it is about.

### PD16: This change adds one sentence to the guide of the writer

On 2026-12-15 the author chose to add the sentence in this change, as its own commit. The guide of the writer (`roles/fragments/writer-explanation.md`) asks for `what` "in a few short paragraphs, in the order the reader needs: what it does first, then how". It does not say that the first paragraph must state the change alone. After this change code shows only the first paragraph. So the form and the guide must agree in the same change.

The cost is a change of a prompt. The prompt of the writer role gets a new hash, and `dist/` is built again. The change of the renderer also builds `dist/` again, because `dist/` holds the bundle of the engine. The form of the answer of the writer does not change, so no event gets a new version. The acceptance run is the first run with the new text.

The author rejected one option, which leaves the guide to Track 2 with the length guides. Until then the form and the guide disagree. In the recorded runs, 1 first paragraph of 6 does not state the part that a user meets (RK1).

### PD17: The notice of what was left out is short, and its explanation is in a fold

On 2026-12-15 the author chose a short notice in view with a fold directly below (R15). The fixed text in view is 109 characters, and the fixed text of before this change is 545. With the facts of what was left out, the notice in view is about 345 characters in #140 and #156. A reader of the top learns that pieces are missing, which pieces, and the one command. The explanation that is the same in each such review is one step away. With this notice and the notice of PD15, #140 starts "What needs a person" at 2,528 unfolded characters and #156 at 2,475.

The author rejected 3 options. The first keeps the whole notice in view. With the short notice of PD15, #140 then starts "What needs a person" at 2,964 unfolded characters and #156 at 2,911. With the notice of who wrote the core of before this change too, they start at 2,988 and 2,935 (prediction A of M1).

The second option folds the whole notice under one fold title. A reader of the top then does not see which pieces are left out, or the command. The third moves the notice to the end of the body. A reader of the top is then not told, which is against PD10 of the review that always posts.

### PD18: The target of 3,000 characters is a measure, and code cuts no text of the writer

On 2026-12-15 the author chose to treat the target as a measure. The acceptance and each later record give the number, and code cuts nothing. A run that misses the target is data for Track 2, which sets the length guides of the writer. The 6 recorded runs meet the target with a margin of 345 to 725 characters.

The author rejected 2 options. The first lowers the guide for `why` in this change, to about 1,200 characters. That is a second change of a prompt, and the writer treats a guide as advice and not as a limit.

The second option folds the reason when it is longer than a limit. The form posts `why` as one paragraph, so the fold takes the whole reason. A reader of the top then learns what the change does and not why, which principle 5 puts first. A cut of the reason by code is also against [R14 of the review in the writer's words](2026-11-12-review-in-the-writers-words.requirements.md#r14-being-understood-comes-first-in-the-writers-text). That rule puts a text that a reader understands before a short text.

### PD19: One real approving review is a part of the acceptance

On 2026-12-15 the author chose to post one real approving review in the acceptance. No recorded run of the 6 has an approving policy, so no body of the baseline holds an approval block. R14 changes the top of an approving review. Principle 12 does not accept a change on fixtures alone. The approval lines are the part that a reader of an approving review reads first. The cost is one more real run and its setup.

The author rejected one option, which renders the approval block from a recorded approving run and posts nothing. Its cost is small. But the fold inside an approving review is then not seen on GitHub before the merge.

### PD20: "What needs a person" names each other finding that waits on a person

On 2026-12-15 the author chose one more line of facts in "What needs a person" (R5). The cell "Waiting on a person" counts each finding whose need is not `nothing` (R2, R17). Before this choice, the section named only the questions and the fixes against a written rule. A finding that needs a choice to settle or a new review can be a finding left as is. Such a finding has no short line, and only the fold of the findings left as is names it.

Without the new line, the top can show "Waiting on a person: 2 (a choice to settle: 2)" above "Questions: none". The new line names each such finding with its need, its place and where its text is. The shortest form gives only their count, because a list of findings has a length that the run decides.

The author rejected one option. The cell counts only the findings that need an answer or accept or reject. That option is simpler. But then the status table of the body and the line "Needs from a person" of the line comments count what a person must do in 2 ways.

### PD21: The other sentences of the prompts on the layout stay until Track 2

On 2026-12-15 the author chose to change only the sentence of PD16 in the prompts. Other sentences of 2 prompts describe the layout of before this change, and RK9 names each one. They stay as they are, and Track 2 corrects them. The form of each answer does not change, so the checks of the answers and the events do not change.

One of these sentences causes a departure from principle 6 (V10). The guide asks the writer to explain in the core the names that the titles of the findings use. After this change, the core shows its title, its first paragraph and its reason in view, and folds the other paragraphs. So the title of a finding in view can use a name from the code that only a folded paragraph explains. R20 records each such title in the acceptance runs.

The author rejected one option, which corrects these sentences in the same commit as the sentence of PD16. The prompts then stay true. But that commit changes the prompts of 2 roles, the writer and the assessor, and each of the 2 roles gets a new hash.

## Against the vision note

This proposal is written against [the vision note of 2026-11-05](../2026-11-05-vision.md).

### V1: Principle 5, the status table comes before the core

The proposal departs from this principle. Principle 5 says that the review starts with the core of the change. The note also counts against a proposal one that puts the core "after the evidence". After this change the status table is before the core, and the table counts the findings, which are the evidence.

The reason is the reader who must act. The table is one row of 144 to 199 characters in the recorded runs, and the core starts directly below it. A reader learns from it what the review asks before the reader learns what the change does.

The line of the counts as they stand also moves above the core when it applies (R2). Its links lead to findings, which are evidence too. For the same kind of reason, earlier proposals already put 2 texts before the core. They are the approval block and the notice of what was left out. The next note can say if a statement of what the review asks is a part of the order.

### V2: Principle 5, what the review did not examine comes after the findings

The proposal departs from this principle a second time. Principle 5 lists what the run did not examine as the fourth part that a reader reads first, before the evidence. After this change the section is after the findings and after "Where a person should look".

The cost is real. A reader who reads only the top does not learn that no check ran, or that a setting left 132 paths out of the review.

The reason is the order of use. A reader acts on the questions and the findings first. The same reader reads the limits of the review later, to decide how far to trust it. In the 6 runs the section is 1,285 to 1,619 unfolded characters. The section stays in view and keeps its heading. The next note can say if the limits of a review belong to the first part or to the part on trust.

### V3: Principle 8, the reasons to look come after the findings

Principle 8 asks that the review names when a person must look. The review still names each condition, in a section whose heading says so. The section is later than before this change. "What needs a person" points to it when it has no item of its own (R5). So a reader is never told that nothing needs a person above reasons that the section does not name.

Principle 8 starts with this sentence: "A review that is the only gate must say where it is not a gate." In an approving review, the reasons to look and the gaps are in the fold of the approval block, one step from the approval line. They are also in their sections lower in the body. Before this change they were in view above the core. The author accepts this (PD6). M4 measures if a reader finds them.

### V4: Principle 6, a term is explained where it first appears

Principle 6 says that a term of deep-review is explained where it first appears, or left out. After this change a reader meets `medium` in the status table and `PLAUSIBLE` in a short line. A reader also meets the column "Waiting on a person" and the values of a need, such as "a choice to settle" and "a new review". The fixed texts that define each of them are in the fold "About this review". This is a departure for these words and for `unverified`.

The reason is that the definitions are the same in each review. The 3 grades are plain English words, and the short line names `PLAUSIBLE` only when a reader must notice it. The values of a need are short literal words, and their fixed text also says what a person does for each one. Each definition is one fold from the word. When the body is too long, the definitions leave first (R15), and the notice at the top says so. The shortest form gives them again, because each one is a fixed text (R16).

### V5: Principle 6, the evidence is one step away

The principle asks that the evidence for each statement is one step from the statement. Each text that this proposal moves is on the page: in view lower in the body, in one fold, or behind one link. No text goes to a place that needs a command. The findings left as is lose their second fold, so their recorded decisions are one step nearer. M4 records the number of steps.

### V6: Principle 1, the notices about models are in a fold

Principle 1 says that a verdict without evidence is not a verdict, and the review says which of its texts no verifier examined. After this change the notice that a model wrote the sentences, and the notice that a model chose the grade, are in the fold "About this review". The notice below the core stays in view, with a shorter text (PD15). So a reader of the top learns that a model wrote the core and that no verifier examined it.

### V7: Principles 4 and 7, the questions and the answers

Nothing changes in what deep-review asks or decides. A question is earlier in the body. The notice of how to answer now also speaks to a reader who did not run the review. No question blocks a run.

### V8: Principle 12, a real run is the gate

R20 requires a posted review of a real pull request in English, a Korean body that the author reads, and a review that approves. The recorded runs give the numbers of before and after, but they do not accept the change alone.

### V9: The non-goal "A longer report", and the list of the note

The note judges a report by how little of it a person must read. This proposal lowers the unfolded text before the first question from about 10,000 characters to under 3,000. Before the index of the findings, it lowers that text from about 16,000 characters to about 5,000. It adds one notice of about 90 characters in "Findings outside the diff".

Against the list of the note: the proposal does not increase what the person must read. It hides no question and no fix against a written rule, and both are earlier. It leaves the core in the review, in view, but puts one table before it (V1). It folds a part of the core, which the first paragraph and the reason must carry alone (R4, PD16). It makes no question block a run, and it changes nothing in how an answer becomes a rule.

### V10: Principle 6, a name from the code can be explained only in a fold

Principle 6 says that a name from the code is explained where it first appears, or left out. The guide of the writer asks the writer to explain in the core the names that the titles of the findings use. After this change the core shows its title, its first paragraph and its reason in view, and folds the other paragraphs. So the title of a finding in a short line can use a name that only a folded paragraph explains. This is a departure for such a name.

The explanation is one fold from the title, in the core above it. The author accepts the departure until Track 2 corrects the guide (PD21). R20 records each title of a finding in view that uses a name that the text in view does not explain. That record is data for Track 2.

## Risks

### RK1: The first paragraph does not say what the change does

Code shows the first paragraph of `what` and folds the other paragraphs. In 5 of the 6 recorded runs, the title and the first paragraph state what the change does. In #150 the first paragraph describes a change inside the code, and the 3 settings that a user meets are in the second paragraph. A reader of the top of such a review learns less than before this change. For this risk, R4 adds a sentence to the guide of the writer (PD16). The writer treats a guide as advice, so the risk stays, and the acceptance reads the first paragraph of each review (R20).

### RK2: A reader does not open a fold

A fold hides text until a reader opens it. A reader who never opens "About this review" does not read who wrote the sentences or what a verdict means. A reader who gets the review by e-mail can see each fold open, because many mail programs do not fold. M4 measures what a reader finds, and the fold titles name their content.

### RK3: One review shows 2 notices of how to answer

Until the later change, 2 notices of how to answer have different words (PD8). The first is in "What needs a person". The second is in the text of an open question or an open fix against a written rule, in each such line comment. It is also in the body, in each such block under "Findings outside the diff". So the body itself can show both wordings.

The 2 wordings do not contradict: both name the same command and the same machine. A reader can still ask which one is right.

### RK4: A long reason misses the target

The target of M1 depends on 3 texts of the writer. A run with a long `why` or a long first paragraph starts "What needs a person" after 3,000 unfolded characters. The author accepts this (PD18), and the acceptance records each such run.

### RK5: The counts of the table and the counts as they stand are different

After a late answer, the status table says "To fix: 15" by the demand as decided, and the line below says "To fix now: 16". The consistency fixes accepted this for the table of the summary. At the top of the body more readers see it. The line is labeled, and "Waiting on a person" reads the demand as it stands.

### RK6: The numbers for the 2 long runs are estimates

M2 predicts which pieces #140 and #156 lose. The prediction comes from the pieces of before this change in the new order, not from the new renderer. The new layout changes the length of each body by some thousands of characters. The acceptance measures the real result, and the target of M2 is only that the list of the minor findings stays.

### RK7: A script or a reader that knows the headings of before this change

The headings "Summary", "The major findings", "The minor findings", "How the review worked" and "How far to trust this review" are removed or renamed. A script that searches a posted body for one of them finds nothing. The repository has no such script outside its tests. A review that is posted is never edited, so the reviews of before this change keep their form.

### RK8: An approving review shows fewer facts in view

A reader of an approving review can open no fold. After this change, that reader does not see the table of the conditions, the reasons to look or the gaps. GitHub shows above the review that an account approved. The 3 lines in view say that code approved and by which rule. The author accepts the rest behind one fold (PD6, V3).

### RK9: Sentences of 2 prompts describe the layout of before this change

This change edits one sentence of one prompt (PD16). The other sentences of the prompts stay as they are until Track 2 (PD21). Some of them tell a model where the review shows its text, and they describe the layout of before this change. The line numbers below are those of the files before this change:

- `roles/fragments/writer-explanation.md`, lines 3 to 9: the order of the 9 parts that the review posts, which starts "the core of the change, the risk of the change, the summary".
- `writer-explanation.md`, lines 59 to 60: "The review shows the same counts as data beside your text". After this change the counts are in the status table at the top.
- `writer-explanation.md`, lines 87 to 88: "Introduce here the names of the change that the titles of the findings use, so a reader meets them in the core first". After this change a reader can meet such a name first in the title of a finding, and its explanation only in a fold (V10).
- `writer-explanation.md`, lines 98 to 99: the review "shows the grades as data with what each means". After this change the meanings are in the fold "About this review".
- `writer-explanation.md`, lines 138 to 139: "The review shows the counts by decision as a table beside it". After this change the counts are in the status table at the top.
- `writer-explanation.md`, lines 154 to 156: "The engine writes each finding of an area as one line, with its number, its verdict and your `action`". After this change a short line gives the verdict only when it is PLAUSIBLE and does not give `action`.
- `writer-explanation.md`, lines 180 to 182: the review shows `action` "on the finding's line in what needs a person, in its area and in the table of minor findings". After this change a short line and the list of the minor findings do not give it.
- `roles/fragments/assessor-brief.md`, lines 22 to 24: the review shows the answer of the assessor "right below what the change does". After this change the grades are in the status table above the core, and the reasons are in "Where a person should look". The report on the machine does not change (NG5), so the sentence stays true for the report.

A writer or an assessor can then write for a place that is not there after this change. The form of each answer does not change, so no check of an answer fails. The acceptance reads each text in its new place (R20).

## Open Questions

No open question stays. The first version of this proposal had 5 open questions. On 2026-12-15 the author answered each one, and each answer is a product decision: PD15 to PD19. The design review raised 2 more questions, and the author answered both on the same day: PD20 and PD21.

## Terms

- **Body**: the text of the review itself, apart from the line comments.
- **Line comment**: the comment that the review puts on the line of one finding in the diff.
- **Fold**: a part of the body that a reader opens with one click. In Markdown it is a `<details>` element.
- **Fold title**: the one line of a fold that a reader sees before the click. In Markdown it is the `<summary>` element.
- **In view**: not inside a fold.
- **Unfolded characters**: the characters of the body that are in view. A fold title is not counted.
- **The top**: the text in view before the heading "What needs a person".
- **Status table**: the table of one row directly below the heading of the body (R2).
- **Core of the change**: the account of what the change does and why, under the heading "What this change does".
- **Worker**: one session of a model that deep-review starts, in one role.
- **Triage**: the worker that reads the change first and writes a first account of it. The core can show that account in place of the account of the writer.
- **Verifier**: the worker that examines a candidate finding, by a read of the code or by a run, and gives its verdict.
- **Decider**: the worker that decides for each finding if deep-review fixes it, asks the author, or leaves it as is.
- **Assessor**: the worker that grades the risk of the change, apart from each defect in it.
- **Writer**: the worker that writes the sentences of the review from the records of the run.
- **Area**: a group of critical and major findings that the writer makes, with a title and sentences of its own.
- **Code**, with no article: the program of deep-review, which counts, links and renders. "The code", with its article, is the code of the repository under review.
- **Fact**: a value that the ledger or code holds exactly, such as a count, a severity or a path. Code shows a fact as data: a labeled value, a cell of a table or an item of a list.
- **Fixed notice**: a text of the form that is the same in each review of its language.
- **Finding that the body prints in full**: a fix or a question with no line comment. Its place is not on a line of the diff.
- **Short line**: one line of the index that names one finding (R6).
- **Index**: the short lines of the critical and major findings by area, with the list of the minor findings.
- **Demand**: what the review asks of the change for one finding: an edit, an answer, or nothing. The **demand as decided** reads no answer and no origin of a person. The **demand as it stands** reads each of them.
- **Fix against a written rule**: a fix that departs from a rule of the repository. The vision note names it a departure.
- **Need**: what a finding needs from a person. The helper of R17 gives it as one of 5 values, `nothing` included.
- **Finding that waits on a person**: a finding whose need is not `nothing`. The column "Waiting on a person" of the status table counts these findings.
- **Reason to look**: a condition under which a person looks at the change, such as a change to a public interface. Nothing waits on it.
- **Piece**: a text that the form can leave out as a whole when the body is too long.
- **Fixed explanation**: the part of the body that is the same in each review. It is the notice of what each worker does, the fixed diagram, and the meanings of the verdicts, the severities, the grades and the needs.
- **Sentence of the action**: the sentence of the writer that says what deep-review does about a finding, or what it asks.
- **Shortest form**: the body that the form posts when no longer body fits. The review that always posts names it the floor.
- **The person who ran the review**: the person whose machine holds the run. This person is not always the author of the pull request.
