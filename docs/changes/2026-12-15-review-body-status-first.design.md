# Technical Design: A review body that gives the status first

[Product requirements](2026-12-15-review-body-status-first.requirements.md)

## Summary

The requirements change the layout of the body of the review that `deep-review publish` posts. This design says how the renderer changes. The change is in 5 source files under `src/review/`, in the tests of the renderer and in the README. It also adds one sentence to the guide of the writer. `dist/` holds the bundle of the engine and the prompts, so the change also builds `dist/` again.

It adds no event to the ledger and no version of an event. It changes no call to GitHub.

This document uses the terms of the requirements. A requirement is named as R1 to R20, and a product decision as PD1 to PD21. A technical decision of this document is named as TD1 to TD12.

## The renderer before this change

The body is made by a function that has no effect outside its result. `pullRequestForm` in `src/review/pull-request-form.ts` takes the state of a run and the facts of a pull request. It returns the body, the line comments and what was left out. The same input gives the same output. `publish` posts that output, and `publish --dry-run` prints it.

`renderBody` joins 14 sections in one fixed order. Each section is a function that returns lines of Markdown: `headingSection`, `coreSection`, `riskSection`, `summarySection`, `needsSection`, `notExaminedSection`, `howSection`, `areasSection`, `inFullSection`, `minorSection`, `laterSection`, `leftSection`, `trustSection` and `lastSection`.

Four other modules take part. `src/review/pull-request-view.ts` builds the view that each section reads, with the predicates on a finding such as `openQuestion` and `acts`. `src/review/pull-request-fit.ts` gives the order in which a body that is too long loses its pieces (`fitOrder`). It also gives what a prefix of that order leaves out (`leftOutOf`). `src/review/pull-request-words.ts` holds each label and each fixed notice, in an English table and a Korean table of one interface, `PullRequestWords`. `src/review/publish.ts` prints the names of the pieces that were left out.

The body is rendered again for each prefix of the order until it fits 60,000 characters (`maxPostedLength`). The last step of the order is the shortest form, which `floorBody` makes.

## The order of the body in code

After this change `renderBody` joins the sections of Table 1. A section with no line is absent, as before this change.

| Order | Section function | State | Requirement |
|---:|---|---|---|
| 1 | `headingSection` | Changed: the heading, `statusLines`, the approval lines, `leftOutNotice` | R1, R2, R14, R15 |
| 2 | `coreSection` | Changed: the fold | R4 |
| 3 | `needsSection` | Changed: no reason to look, the new notice | R5 |
| 4 | `findingsSection` | New: takes the place of `summarySection`, `areasSection` and `minorSection` | R6, R7 |
| 5 | `outsideSection` | Renamed from `inFullSection`: a heading and a notice | R8 |
| 6 | `looksSection` | New: takes the place of `riskSection`, and takes `reasonsToLook` from `needsSection` | R9 |
| 7 | `notExaminedSection` | Changed: its place, and the title of its fold | R10 |
| 8 | `othersSection` | New: the heading `othersHeading` and the folds of rows 9 and 10 | R11 |
| 9 | `laterFold`, `leftFold` | Renamed from `laterSection` and `leftSection`: one fold each, its lines and no heading of its own, joined by `othersSection` | R11 |
| 10 | `aboutSection` | New: takes the place of `howSection` and `trustSection`, joined by `othersSection` | R12 |
| 11 | `lastSection` | Changed: more facts | R3 |

Table 1. The sections that `renderBody` joins after this change, those of rows 9 and 10 through `othersSection`.

## The parts of the design

### What a finding needs: `needOf`

`pull-request-view.ts` gets one new type and one new function.

```ts
export type Need = 'nothing' | 'answer' | 'accept-or-reject' | 'choice' | 'new-review';
export function needOf(finding: FindingView): Need;
```

`needOf` returns the first value of this order whose test is true:

1. `new-review`, when `contradictedNow(finding)` is true. The demand as it stands has the reason `contradicted`.
2. `answer`, when `openQuestion(finding)` is true.
3. `accept-or-reject`, when `openDeparture(finding)` is true.
4. `choice`, when `unsettledChoices(finding)` is above 0.
5. `nothing`.

`unsettledChoices` moves from `pull-request-fit.ts` to `pull-request-view.ts`, because `needOf` reads it and the view module does not import the fit module. `waitsOnPerson` stays in the fit module with its definition and its code of before this change: `openQuestion || openDeparture || unsettledChoices > 0`. It does not read `needOf`. The reason is that `needOf` gives one value, the first of its order. A finding can have a contradicted decision and also a choice that no one settled. Then `needOf` gives `new-review`, but `waitsOnPerson` is true because of the choice (TD3).

`openQuestion`, `openDeparture` and `contradictedNow` read the answers and the origins that a person recorded. So `needOf` reads the demand as it stands, as R17 requires.

### The status table: `statusLines`

`statusLines(view)` returns the table of R2 and the lines below it. `headingSection` and `floorBody` both call it, so the full body and the shortest form show the same table.

The table is made with `factsTable`, with 5 column heads and one row. The first head is the new entry `waitingLabel`. The other 4 heads are entries of before this change: `counts.fix`, `counts.ask`, `counts.leave` and `riskGradeLabel`. Each cell is built from numbers and from values of closed lists:

- The first cell counts the findings whose `needOf` is not `nothing`. Its parentheses give the count of each value above 0, after the word of the value in `needValues`.
- The second cell is `decided.fix`. Its parentheses come from `severityCounts`, which the approval block uses too, over `decided.fixSeverities`: `decisionCountsOf` gives the severity of each finding it counts as `fix`, from the same set as the count. Each such finding acts, and its decision is `fix`. A finding left as superseded is not among them, but its demand as decided is an edit (the reason `removed-by-fix`). It does not act, so `decisionCountsOf` counts it as left. Thus the counts by severity add up to the count of the cell.
- The third cell is `decided.ask`. Its parentheses give the word `answered` with the count of the questions whose answer has an option, when that count is above 0. A question whose answer has no option is still open (`openQuestion`).
- The fourth cell is `decided.leave`. Its parentheses give the words `for a later change` with `decided.later`, when that count is above 0. `decisionCountsOf` counts it from the same set as `leave`: each finding that does not act and whose demand as decided is in the list for a later change, the rule of `listedLater`. Thus the count of the parentheses stays within the count of the cell.
- The fifth cell is the grade of the risk. Its parentheses give the worst case when it is different, and the grade of a person when one is recorded. For a run whose assessment failed, the cell is the fixed value `not assessed`, with the grade of a person in parentheses when one is recorded. For an older run, it is the fixed value `not assessed, older run`.

In each parentheses except those of the second cell, a count or a grade follows its word of `needValues` or `statusWords` and a colon. Examples are `an answer: 1` and `worst case: high`. The second cell keeps the form of `severityCounts`, such as `major 2`.

`decided` is the result of `decisionCountsOf`, which `summaryFacts` reads before this change. Its 3 counts `fix`, `ask` and `leave` add up to the count of the findings, and its new count `later` is a part of `leave`.

Below the table, `statusLines` returns the line of the counts as they stand, in the cases in which `summaryFacts` writes it before this change. The code of that line moves, and its content does not change. The links to the findings that an origin changed stay out of the shortest form. Then `statusLines` returns `continuedNotice` for a continued run.

`summaryFacts` is removed. Its table becomes the status table. Its notice of what happens next moves to `nextLines`, with the command that applies the fixes and the notice of a contradicted decision. `findingsSection` and `floorBody` call `nextLines`.

### The heading and the last lines

`headingFacts` is removed. `headingSection` returns the heading, `statusLines`, the approval lines or `noApprovalLine`, and `leftOutNotice`.

`lastSection` adds 2 facts to the last line: the count of changed files (`filesLabel`) and what the run did after the review (`afterLabel` with `afterValues`). `relatedTreesLine` moves to the line below it, with no change of content. The marker of the publication stays the last line. The labels `headLabel` and `baseLabel` are removed from the interface and from both tables.

### The core: `coreSection`

For a core of the writer, `coreSection` returns these blocks:

1. the heading
2. the title in bold
3. the first element of `say.paragraphs(what)`
4. the reason under `whyLabel`, or the fact that the change states no reason
5. the notice of who wrote the core, `coreWhoseWriter`, with its new text (PD15)
6. the fold.

The fold is made with `details`. Its content is the line of the sources, the other elements of `say.paragraphs(what)`, and the diagram or the notice that the diagrams are left out. Its fold title is `coreMoreLabel` and a line of facts: the count of paragraphs, of sources and of diagrams, each only when above 0. When the step `diagrams` took the diagram, the fold holds the notice and the count of diagrams is 0. When the fold has no content, `coreSection` writes no fold.

For a core of the triage, the account is one paragraph. The fold holds only the sources. For a run with no account, the section does not change.

`say.paragraphs` splits the text of the writer at each empty line. Then it cleans each part and drops each part that is empty when it is clean. So "the first paragraph" is the first part that is not empty when it is clean. Code cuts nothing inside a paragraph.

### What needs a person: `needsSection`

Each item starts with its kind and the name of the finding in bold. The name follows the rule of part 1 of `shortLine`: the name of a finding on a line is not a link. Then come ` - ` and the place from `locationLink`, only when the finding has a location. Where the text of the finding is follows in parentheses and a period, by the rule of parts 5 and 6 of `shortLine`. It is `shortPlaces.line`, `shortPlaces.body`, or the command that prints the finding when its text is left out. The other parts of an item do not change.

An item can be of a finding for which `needOf` gives `choice` or `new-review`. Then the item adds `needsWord` and that value of `needValues`, after where its text is. So each finding that the first cell of the status table counts shows its need in the section.

`answerLine` reads the new entry `bodyAnswerNotices` in place of `answerNotices`. The text of a question continues to read `answerNotices`, and the text of a fix against a written rule continues to read `departureNotices` (PD8). A line comment shows that text, and so does a block under "Findings outside the diff". The command and the flags follow as facts, as before this change.

With no item, the section is one line of 3 or 4 facts. They are `questionsLabel` with `none`, `departuresLabel` with `none`, `conditionsLabel`, and the facts of the other findings that wait. When the count of the reasons to look is above 0, the value of the third fact is that count as a link to `#where-to-look`. Otherwise it is `none` when the run judged the conditions, and `notJudged` when it did not.

The count is the length of `lookReasonsOf(view)`, the reasons to look as data: one for each condition of `heldConditionsOf(view)`, and one more when a fix on a `PLAUSIBLE` verdict exists (`plausibleFix`). `reasonsToLook` writes one item for each of them, so the count is the number of its items. So a run that did not judge the conditions and has such a fix gets the count 1, as a link.

After `answerLine`, `needsSection` writes the line of the other findings that wait on a person (R5, PD20). A finding is on that line when `needOf` gives `choice` or `new-review` and the section has no item for it. The line is a line of facts with the label `otherNeedsLabel` and a list of entries. The line is absent when no finding is on it. In the one-line form with no item, it is the fourth fact of that line.

An entry is the name of the finding, then in parentheses its value of `needValues`, its place, and where its text is. The name is a link only when the body holds the block of the finding, by the rule of part 1 of `shortLine`. The place comes from `locationLink`, only when the finding has a location. Where its text is comes from `shortPlaces`: `line`, `body`, `left` or `later`. When a step of the order took the block of the finding, or the fit took the text from the comment on its line, the command that prints the finding takes the place of `shortPlaces`.

`needsSection` no longer calls `reasonsToLook`, and it uses no Speaker for the count. `reasonsToLook` posts the texts of the writer through the Speaker, and the Speaker counts the secrets of a text each time it posts the text. A second call counts the same secrets again, and `publish.prepared` records that count. `looksSection` alone calls `reasonsToLook`.

### The index: `findingsSection`, `shortLine`, `minorFold`

`findingsSection` returns these blocks:

1. the heading `findingsHeading`
2. the paragraphs of the summary of the writer
3. `nextLines`
4. the areas
5. the line of the late critical or major findings
6. the notice that the diagrams of the areas are left out, when they are
7. `minorFold`.

With no critical or major finding that asks, block 4 is the fixed line `noMajor` or `noMajorDecided`, as in `areasSection` before this change.

`shortLine(view, finding, say)` takes the place of `findingLine`. It returns one string with these parts:

1. The name of the finding in bold. It is a link to `#finding-N` only when `shownAs` is `block` or `item` and the finding is placed in the body. For a finding on a line, the name is not a link.
2. The parentheses, with the values that the paragraph below this list gives.
3. A colon and the title, from `titleText`.
4. ` - ` and the place, from `locationLink`, when the finding has a location.
5. Where the text of the finding is, in parentheses: `shortPlaces.line` for a finding on a line, or `shortPlaces.body` when `shownAs` is `block`.
6. In place of part 5, the command that prints the finding, when `shownAs` is `item` or `line`, as before this change. The text of the finding is then not in the body, so part 5 is not written. The command also takes the place of `shortPlaces.line` when the fit took the text from the comment on the line of the finding. A comment that lost only its recorded decision still holds the text, so part 5 names it.

The parentheses hold the severity and `decisionValues[decisionValue(finding)]`. They hold `PLAUSIBLE` when that is the verdict, and `unverifiedMark` when the finding is unverified. They hold `needsWord` with `needValues[needOf(finding)]` when the value is not `nothing`. They hold the pair of `currentStatusFact` when it returns one.

`findingRef` and `findingRefs` do not change. They link a finding from other places of the body, such as the line of the fixes on a `PLAUSIBLE` verdict.

`minorFold` takes the place of `minorSection`. With no minor finding that asks, it returns nothing. Otherwise it returns one fold, or one line when the piece is left out. The fold title is `minorLabels.total` with the count. Then in parentheses come the 2 words of `minorFoldLabels`, each with a colon and its count by the demand as decided.

The content is one group for each kind that has a finding, in the order `user`, `code`, `none`. `minorActing` gives `user` first and the other kinds mixed. So `minorFold` groups the findings by kind and keeps the order of rank inside each group. Each group is a line of facts with the label of `minorLabels` and the count, then the short lines of the group as a list.

With the piece `minor-index` left out, `minorFold` returns no fold. It returns one line of facts: `minorLabels.total` with the count, the 2 counts of the title, and each group with its count. `minorCut` follows that line.

### Findings outside the diff: `outsideSection`

`inFullSection` is renamed. With no finding to show, it returns nothing. Otherwise it returns the heading `outsideHeading` and the notice `outsideNotice`. The 3 parts of before this change follow. They are the blocks, the list of the findings whose text is left out, and the count of the findings that are not listed.

`inFullBlock` writes the heading of a finding with 4 number signs in place of 3. `joinedParts(findingParts(...))` is called as before this change, so the content of a finding is the content of its comment.

`outsideNotice` says only why the findings of the section have no line comment. It says nothing about their text. The list of the findings whose text is left out and the count of those not listed have their own notices.

### Where a person should look: `looksSection`

`looksSection` returns an anchor line `<a id="where-to-look"></a>`, the heading `looksHeading`, and these blocks:

1. `looksNotice`
2. `gradeFacts`, and `personGradeLine`
3. the text of the writer on the risk, or the recorded sentence of the assessor
4. the items of the facts that the assessor did not confirm
5. the items of `reasonsToLook`
6. the fold of the reasons for the grade, or its notice with the command when the piece is left out.

For a run whose assessment failed, blocks 2 to 4 are the fixed line `riskNotAssessed` and the grade of a person. For an older run, they are the fixed line `riskOlder`. Blocks 1 and 5 stay for both. When no condition is true, block 5 starts with `conditionsLabel` and `none`, or with `notJudged` when the run did not judge the conditions. The line of the fixes on a `PLAUSIBLE` verdict follows it when such a fix exists, as in the shortest form before this change. `riskHeading` and the use of `riskMeanings` in this section are removed.

`looksNotice` gets a new text, because the section no longer follows a list of items that wait for an answer. The text of before this change starts with "A person should also look".

### What the review did not examine: `notExaminedSection`

The function moves in `renderBody` and changes in one place. The title of the fold of the refuted candidates is a line of facts with `refutedSummary` and the count. The item of the list that gave the same count is written only when the piece is left out. It keeps the notice of before this change.

### The 2 folded lists: `listFold`, `leftBlock`

`othersSection` returns the heading `othersHeading` with what it introduces, `laterFold`, `leftFold` and `aboutSection`, one blank line between each two. `renderBody` joins it directly after `notExaminedSection`. It is in each body, because `aboutSection` always returns its fold. Without the heading, a reader reads the 3 folds at the end as a part of "What this review did not examine".

`listFold` writes no heading of its own, and returns the lines of its fold, not a section. Its fold title is a line of facts with `leftSummary` or `laterSummary` and the count of the list. When each finding of a list is left out, the list has no fold. It is a line with the same label, the count of the findings that are not listed, and the notice of before this change.

`recordBlocks` gets a parameter, its shape, that says if the record is folded: `'folded'` or `'inline'`. `leftBlock` passes `'inline'`, and gets the notice of the record, the recorded decision and the choices as blocks in view. `findingParts` passes `'folded'`, so a line comment and a finding outside the diff keep their fold. When a step of the order takes the record, `leftBlock` shows the command that prints the finding, as before this change.

### About this review: `aboutSection`

`aboutSection` returns one fold. Its content is, in this order:

1. `rolesNotice` or `rolesNoticeOlder`
2. the table of the counts of the run, and the line of the findings by severity
3. the fixed diagram of `howDiagram`
4. `verdictMeanings`, `unverifiedMeaning` when it applies, `severityMeanings`, `riskMeanings` for a run with a grade, and `needMeanings` when a finding waits on a person
5. the tables of `trustTables`, and the line of the candidates and the refuted candidates that `trustSection` gives before this change
6. the notices about models from `modelNotes`, which are those of `riskTrust` and `approvalTrust` and `modelNotice` when the review posts a text of the writer, and `noExplanation` for a run with no explanation
7. the facts of `missingParts`, and the findings that were answered after the writer ran.

When the piece `static-explanation` is left out, blocks 1, 3 and 4 are absent.

The fold title is `aboutLabel`, a colon, and the names of `aboutParts` that apply, joined by `valueList`. `how it worked` applies when the fold holds one of blocks 1 to 3. `what its words mean` applies when it holds block 4. `how far to trust it` applies when it holds one of blocks 5 to 7. So with `static-explanation` left out, the title does not say what its words mean.

The line of the findings by severity is new. It gives 4 counts under `counts.findings`, `counts.critical`, `counts.major` and `counts.minor`. `counts.major` of the view includes the critical findings, so the line gives `counts.major` less `counts.critical`, as `summaryFacts` does. The table of the summary gave these counts before this change, and the status table does not give them.

### The approval block: `approvalBlock`

`approvalBlock` returns the 3 lines of before this change, then one fold made with `details`. Its fold title is `approvalMoreSummary`, which names the conditions, what the policy did not use, the reasons to look and the gaps. Its content is the table of the conditions, the line of the answers, `leftBySettingLine`, `notUsedLine`, the list of `looksItems`, and `repositoryLine`.

`looksItems` takes the place of `looksLine`. It returns the same facts as 3 or 4 list items:

- the conditions, with the count of fixes on a `PLAUSIBLE` verdict
- the checks that ran
- the kinds of gaps
- the excluded paths, with their layer, only when the run excluded a path.

`repositoryLine` starts with a new fact, the label `policyFileLabel` with the path from `repositoryConfigPath` as code.

In the shortest form `approvalBlock` is called with no speaker, as before this change, so the fold leaves out the name of the base branch. Each value in the fold is of a closed list, a number, a commit or a login. So the block keeps a length that no run decides.

### The notice of what was left out: `leftOutNotice`

The function keeps its place in `headingSection`, which now puts it below the status table and the approval lines. Its map of the whole pieces gets the 2 names of TD2. The table of words gets the new names in `wholePieces`.

The function returns 2 blocks in place of 1 (PD17). The first block is the new short text of `leftOutNotice` and the line of facts, which ends with the command that prints a finding. The second block is a fold made with `details`, with the fold title `leftOutMoreSummary` and the text `leftOutMore`. `leftOutMore` says what the explanation of the notice of before this change says, in shorter sentences.

The command is above it and no longer below it. It also says that no command prints the fixed explanation. The notice of the shortest form, `floorNotice`, does not change.

### The order of the pieces: `pull-request-fit.ts`

`FitStep` gets one new piece and one new name.

```ts
export type FitStep =
  | { readonly piece: 'static-explanation' }
  | { readonly piece: 'risk-reasons' }
  | { readonly piece: 'record'; readonly finding: string }
  | { readonly piece: 'refuted' }
  | { readonly piece: 'left'; readonly finding: string }
  | { readonly piece: 'diagrams' }
  | { readonly piece: 'minor-index' }
  | { readonly piece: 'text'; readonly finding: string }
  | { readonly piece: 'line'; readonly finding: string }
  | { readonly piece: 'floor' };
```

`fitOrder` returns the steps in the order of Table 2 of the requirements. The step `static-explanation` is the first step, and each run has it. The step `minor-index` is after `diagrams`, only for a run with a minor finding that asks. The other steps keep their conditions and their order.

The rule for a finding for which `waitsOnPerson` or `asksLate` is true stays. The steps on the records, the findings left as is, the texts and the lines skip it. The last 2 rows before the shortest form take it.

`LeftOut` gets the field `staticExplanation`, and `minorTable` is renamed to `minorIndex`. It also gets `wholes`, the pieces taken whole other than the floor, in the order the steps took them; the notice of what was left out names them in that order, so it follows `fitOrder` with no order of its own. `leftOutOf` and `nothingLeftOut` follow. `firstFit` does not change.

`stepBounds` reads `shortLine` in place of `findingLine`. A whole piece has no bound, so the body is rendered again after each of the 2 whole steps that this design adds or moves. `stepElsewhere` stays at 4,000. The texts that a step on one finding changes outside its block are the same as before this change. Each one is under some hundreds of characters.

### The shortest form: `floorBody`

`floorBody` returns these blocks, in the order of R16:

1. the heading and `statusLines`
2. `approvalBlock` with no speaker, or `noApprovalLine`
3. the notice of the shortest form with the counts of the comments that lost a piece and the command that prints a finding
4. `nextLines`
5. `needsHeading`, then `answerLine` when an item is open, and the count under `otherNeedsLabel` when it is above 0
6. `looksHeading`, `looksNotice`, the labels of the conditions that are true, and the count of fixes on a `PLAUSIBLE` verdict
7. `notExaminedHeading`, the fixed line on the checks, and the kinds of gaps
8. the heading `othersHeading`, and the fold of `aboutSection` with the content that the paragraph below this list gives
9. the last line with the 2 new facts, without the version of the runtime and the models, then `relatedTreesLine`, and the marker.

The count of block 5 is of each finding for which `needOf` gives `choice` or `new-review`, also one with a question or a departure. The shortest form lists no item that would name its need, so the count names each finding of that need that the status table counts.

In block 6, a fixed value takes the place of the labels when no condition is true, or when the run judged none. The fold of block 8 holds the line of the findings by severity and `trustTables`. It holds block 4 of `aboutSection`, with the meanings of the verdicts, the severities, the grades and the needs, each when `aboutSection` gives it. These are fixed texts, so the shortest form keeps them, but the first step of the order takes them from the full body. The fold also holds the notices of `modelNotes`, the list that block 6 of `aboutSection` starts from: `riskTrust`, `approvalTrust`, and `modelNotice` when a comment holds a text of the writer. Its title follows the rule of `aboutSection`.

`floorRisk` is removed, because the status table gives the grades and the fold gives their meanings. The line of the 3 counts of `waitingLabels` is removed, because the first cell of the status table gives the findings that wait by kind. The count of the list for a later change is in the fourth cell.

Each new text of the shortest form is a fixed notice, a label, a number or a value of a closed list. `pullRequestForm` throws an error if the shortest form is over the limit, as before this change. A test renders the shortest form with the longest values of each list.

### The table of words

Table 2 gives the entries of `PullRequestWords` that are new, that change, or that are removed. The Korean texts are a first version, which the author reads in the Korean acceptance run. A parameter of a text is written in braces.

| Entry | State | English | Korean |
|---|---|---|---|
| `waitingLabel` | New | `Waiting on a person` | `사람을 기다림` |
| `needValues` | New | `nothing`, `an answer`, `accept or reject`, `a choice to settle`, `a new review` | `없음`, `답`, `받아들이거나 거부`, `선택 결정`, `새 리뷰` |
| `needsWord` | New | `needs` | `필요:` |
| `statusWords` | New | `answered`, `for a later change`, `worst case`, `a person graded`, `not assessed`, `not assessed, older run` | `답함`, `나중 변경으로 미룸`, `최악의 경우`, `사람이 매긴 등급`, `평가하지 않음`, `평가하지 않음, 이전 실행` |
| `needMeanings` | New | See below | See below |
| `coreMoreLabel` | New | `More about this change` | `이 변경에 대해 더 보기` |
| `coreMoreLabels` | New | `Paragraphs`, `Sources`, `Diagrams` | `문단`, `출처`, `다이어그램` |
| `bodyAnswerNotices` | New | See below | See below |
| `coreWhoseWriter` | Changed | `A model wrote this account from the code and the commit messages of the change. No verifier examined it.` | `이 설명은 모델이 변경의 코드와 커밋 메시지를 보고 썼습니다. 검증 작업자는 이 설명을 검토하지 않았습니다.` |
| `leftOutNotice` | Changed | `This review does not hold all of the run. To fit the length that GitHub takes, the pieces below are left out.` | `이 리뷰에는 실행의 모든 내용이 담겨 있지 않습니다. GitHub가 받는 길이에 맞추느라 아래 조각을 뺐습니다.` |
| `leftOutMoreSummary` | New | `Where to read what is left out` | `뺀 내용을 읽을 수 있는 곳` |
| `leftOutMore` | New | See below | See below |
| `findingsHeading` | New, in place of `summaryHeading` and `areasHeading` | `### Summary and findings` | `### 요약과 지적 사항` |
| `shortPlaces` | New | `line`: `comment on that line`. `body`: `text in this body`. `left`: `text in the fold of the findings left as is`. `later`: `text in the fold of the findings for a later change` | `해당 줄의 댓글`, `이 본문에 있음`, `그대로 둔 지적 사항 목록에 있음`, `나중 변경으로 미룬 지적 사항 목록에 있음` |
| `otherNeedsLabel` | New | `Other findings that need a person` | `사람이 할 일이 있는 다른 지적 사항` |
| `outsideHeading` | New | `### Findings outside the diff` | `### diff 밖의 지적 사항` |
| `outsideNotice` | New | `GitHub takes a line comment only on a line of the diff. No finding below has such a line.` | `GitHub는 diff에 있는 줄에만 줄 댓글을 받습니다. 아래 지적 사항에는 그런 줄이 없습니다.` |
| `looksHeading` | New, in place of `riskHeading` | `### Where a person should look` | `### 사람이 살펴볼 곳` |
| `looksNotice` | Changed | `Nothing waits on the items of this section, and no command answers them.` | `이 절의 항목을 기다리는 것은 없으며, 답하는 명령도 없습니다.` |
| `othersHeading` | New | `### Other parts of this review` | `### 이 리뷰의 다른 부분` |
| `aboutLabel` | New, in place of `howHeading` and `trustHeading` | `About this review` | `이 리뷰에 대해` |
| `aboutParts` | New | `how it worked`, `what its words mean`, `how far to trust it` | `진행 방식`, `용어의 뜻`, `믿을 수 있는 정도` |
| `approvalMoreSummary` | New | `The conditions of this approval, what it did not use, the reasons to look and the gaps` | `이 승인의 조건, 승인에 쓰지 않은 것, 살펴볼 이유, 검토하지 못한 부분` |
| `policyFileLabel` | New | `File of the repository` | `저장소 설정 파일` |
| `wholePieces` | Changed | `static-explanation`: `the explanation that is the same in each review`. `minor-index`: `the list of the minor findings` | `모든 리뷰에 똑같이 들어가는 설명`, `minor 지적 사항 목록` |
| `minorCut` | Changed | `To fit the length that GitHub takes, the list of the minor findings is left out. The report of the run holds them all.` | `GitHub가 받는 길이에 맞추느라 minor 지적 사항 목록은 뺐습니다. 실행 보고서에 모두 있습니다.` |
| `minorFoldLabels` | New | `fix`: `to fix`. `ask`: `to ask` | `고칠 것`, `물을 것` |
| `minorLabels` | Changed | `onLine` and `needs` are removed | `user`: `사용자가 보는 것에 영향`. `code`: `코드에만 관한 것`. `none`: `영향 범위를 정하지 않음` |
| `leftSummary`, `laterSummary`, `refutedSummary` | Changed | Used in a fold title, with a count | Used in a fold title, with a count |
| `headLabel`, `baseLabel` | Removed | | |
| `summaryHeading`, `areasHeading`, `minorHeading`, `minorSummary`, `minorColumns`, `kindValues` | Removed | | |
| `howHeading`, `trustHeading`, `riskHeading`, `leftHeading`, `laterHeading` | Removed | | |
| `waitingLabels` | Removed | | |

Table 2. The entries of the table of words that this change adds, changes or removes.

The status table and the line of the findings by severity also use 8 entries that do not change. They are `counts.fix`, `counts.ask`, `counts.leave`, `riskGradeLabel`, `counts.findings`, `counts.critical`, `counts.major` and `counts.minor`. So the Korean head of "Left as is" stays `그대로 둘 것`.

The English text of `bodyAnswerNotices` for a run with its fix pass to come is: "To answer, run the command below in the clone that ran this review. The fix pass then applies the answer. deep-review does not read a reply on this pull request yet. If you did not run this review, give your answer to the person who ran it." For a continued run it is: "After the fix pass of this run ends, run the command below in the clone that ran this review. The command then applies the answer. deep-review does not read a reply on this pull request yet. If you did not run this review, give your answer to the person who ran it."

The Korean text for a run with its fix pass to come is: "답하려면 이 리뷰를 실행한 클론에서 아래 명령을 실행하세요. 그다음 수정 단계가 그 답을 적용합니다. deep-review는 이 풀 리퀘스트에 단 답글을 아직 읽지 않습니다. 이 리뷰를 직접 실행하지 않았다면, 실행한 사람에게 답을 전하세요." The text for a continued run starts with "이 실행의 수정 단계가 끝난 뒤, 이 리뷰를 실행한 클론에서 아래 명령을 실행하세요. 그 명령이 답을 적용합니다." and ends with the same 2 sentences.

The English text of `leftOutMore` is: "The report of the run is on the machine of the person who ran the review. The command above prints a finding from it, with its evidence and its decision in the words of the workers that recorded them. A text of deep-review's writer that is left out is kept in its answer on that machine, and no command prints it. Examples are a diagram, the text of a finding, the line of a refuted candidate and the reason of a finding left as is. No command prints the explanation that is the same in each review either."

The Korean text is: "실행 보고서는 이 리뷰를 실행한 사람의 컴퓨터에 있습니다. 위 명령은 그 보고서에서 지적 사항 하나를 근거와 함께 보여 주며, 결정은 그것을 기록한 작업자의 원문으로 보여 줍니다. deep-review 설명 작업자가 쓴 글 가운데 뺀 것은 그 컴퓨터에 있는 설명 작업자의 답에 남아 있으며, 이를 보여 주는 명령은 없습니다. 다이어그램, 지적 사항의 본문, 반박된 후보의 한 줄, 그대로 둔 지적 사항의 이유가 그런 글입니다. 모든 리뷰에 똑같이 들어가는 설명을 보여 주는 명령도 없습니다."

The English text of `needMeanings` is a list of 5 items. Each item starts with the words that the status table and the short lines show.

- **Waiting on a person**: the findings that need something from a person.
- **an answer**: the question of the finding has no answer. The person who ran the review answers it with the command of "What needs a person".
- **accept or reject**: no person reviewed the fix against a written rule. The person who ran the review accepts or rejects it with the same command.
- **a choice to settle**: a verifier left a choice to the author, and deep-review did not settle it. The author of the change makes the choice.
- **a new review**: deep-review left the finding as a defect from before the change. A person recorded that the change made it or made it worse. The pull request needs a new review.

The Korean text has the same 5 items:

- **사람을 기다림**: 사람이 할 일이 있는 지적 사항입니다.
- **답**: 지적 사항의 질문에 아직 답이 없습니다. 리뷰를 실행한 사람이 "사람이 해야 할 일"의 명령으로 답합니다.
- **받아들이거나 거부**: 명문화된 규칙과 다른 수정을 아무도 검토하지 않았습니다. 리뷰를 실행한 사람이 같은 명령으로 받아들이거나 거부합니다.
- **선택 결정**: 검증 작업자가 작성자에게 선택을 남겼고, deep-review는 그 선택을 정하지 않았습니다. 변경의 작성자가 선택합니다.
- **새 리뷰**: deep-review는 이 지적 사항을 변경 전부터 있던 결함으로 보고 그대로 두었습니다. 사람은 이 변경이 결함을 만들었거나 더 나쁘게 했다고 기록했습니다. 이 풀 리퀘스트를 새로 리뷰해야 합니다.

The Korean table also changes these entries, for R18:

| Entry | Before | After |
|---|---|---|
| The name of the verifier, in each text | `검증자` | `검증 작업자` |
| The name of the writer, in each text | `설명 모델` | `설명 작업자` |
| The name of the triage and of the assessor | `분류 작업자(triage)`, `평가 작업자(assessor)` | `분류 작업자`, `평가 작업자` |
| `gapsLabel` | `빠진 곳` | `검토하지 못한 부분` |
| `flagsLabel` | `함께 붙일 것 중 하나` | `함께 쓰는 옵션 (하나)` |
| `approvalValues` | `함`, `하지 않음` | `승인함`, `승인하지 않음` |
| `recordNotice` | `답과 수정 단계가 적용하는 것은 이 원문입니다.` | `답과 수정 단계가 적용하는 것은 이 원문입니다. 원문은 영어일 수 있습니다.` |

Table 3. The Korean entries that change for R18.

The name `설명 작업자` is chosen in place of `작성 작업자`, because the Korean table names the author of the pull request `작성자`. The English table does not change for R18.

### The words that `publish` prints: `publish.ts`

`wholeWords` takes its names from `wholePieces` of the English table and adds only the floor, so it gets the 2 names of TD2 with their English texts. The line of the log that says "as the notice under its heading says" changes to "as the notice at its top says". `findingPieceWords`, `bodyLeftOutWords` and `leftOutLines` do not change.

### The guide of the writer

One commit of this change edits `roles/fragments/writer-explanation.md` (PD16). The item of the guide on `what` gets one sentence after its first sentence, which ends with the words "only as far as the reader needs it to follow the findings." The text of the new sentence is: "The first paragraph must state alone what the change does for its users, because the review shows that paragraph and folds the others." The guide is a prompt, so this is the exact text of the commit.

`roles/manifest.json` names this fragment only for the writer role. So only the prompt of the writer and its hash change. `npm run build` writes the new prompt and the new bundle hash into `dist/`. The form of the answer of the writer does not change. So the checks of the answer and the events that record it do not change.

This commit changes no other sentence of a prompt (PD21). Sentences of the guide of the writer and of the brief of the assessor (`roles/fragments/assessor-brief.md`) still describe the layout of before this change. RK9 of the requirements names each one, and Track 2 corrects them.

### The README

The section "Posting the review" lists the parts of the body by number, and the section "When the review approves" describes the approval block. Both get the new order and the new parts. The paragraph on a body that is too long gets the order of Table 2 of the requirements and the new shortest form.

### The ledger

This change adds no event, changes no payload, and adds no DDL. So it needs no new version of an event and no new golden fixture.

The names of the pieces are in no event. The schemas in `src/checkpoint/events.ts` and the reducers in `src/checkpoint/fold.ts` do not name `minor-table`, `risk-reasons`, `FitStep` or `leftOut`. The events `publish.prepared` of versions 1 to 3 record the marker, the target, the commit and the payload. They also record the places of the findings and the count of secrets.

Versions 2 and 3 add the event of the review and the approval. None records which piece was left out. The names of the pieces are only in the 4 modules of the renderer and in their tests.

The payload that `publish.prepared` records is the body and the comments as text. `publish` never posts that payload again. It settles a publication that a stop left open by its marker, before anything else (`publishLocked` in `src/review/publish.ts`).

If a review on the pull request carries the marker, `publish` records the publication as posted, and nothing posts. If no review carries it, `publish` records the publication as dropped. Then it renders the review again, with the renderer of the engine that runs. So an engine before this change can leave a publication open, and this engine can settle it. When GitHub has no review with its marker, the review posts in the new layout.

## Technical Decisions

### TD1: `needOf` is in the view module

The helper is beside the predicates that it reads, `openQuestion`, `openDeparture` and `contradictedNow`. The form, the fit module and the later change for the line comments all import the view module. The rejected option was a helper in the fit module, beside `waitsOnPerson`. The form of a comment does not import the fit module for a predicate on a finding, and the helper is not about length.

### TD2: The piece `minor-table` is renamed, and `static-explanation` is new

The piece is no longer a table, so the name `minor-table` is false after this change. The names are in no event (see "The ledger"), so the new name costs only the edits in the 4 modules and their tests. The rejected option kept the name to make the change smaller. A false name in a type that 4 modules read costs more later.

### TD3: `waitsOnPerson` keeps its meaning

`waitsOnPerson` keeps its definition and its code, and it does not read `needOf`. The value `new-review` counts in the status table, but it does not make `waitsOnPerson` true. The decider can leave a finding as outside the change. That finding can have a choice that no one settled, and an origin of a person can contradict its decision. For that finding, `needOf` gives `new-review`, and `waitsOnPerson` is true because of the choice.

Before this change, the order protects a critical or major finding with a contradicted decision through `asksLate`, and it does not protect a minor one. This design does not change which finding the order protects: R15 of the requirements keeps the rules of the order of before this change. A change of that rule needs its own reason and its own acceptance run.

The rejected option derived `waitsOnPerson` from `needOf`: true when the value is `answer`, `accept-or-reject` or `choice`. That option loses the finding above, because `needOf` gives it `new-review`. A test on the fixtures alone can miss the difference. The case needs one finding with a contradicted decision and a choice that no one settled.

### TD4: One function makes a line of the index

`shortLine` makes the line in an area and in the list of the minor findings. It also makes the line in the list of the findings whose text is left out. The rejected option kept `findingLine` for the last list. Two forms of a line for one finding in one body is the defect that the report names.

### TD5: The record of a finding left as is is in view inside its fold

`recordBlocks` gets a parameter. The rejected option removed the outer fold and kept the inner one. The list of the findings left as is is 6,929 to 19,634 characters in the recorded runs, so it must stay folded.

### TD6: The anchor of "Where a person should look" is an `a` element

GitHub gives no anchor to a heading in a review. The body already links a finding with `<a id="finding-N"></a>` and a link to `#finding-N`. The new anchor uses the same means, with the fixed id `where-to-look`. A test of the links proves that each link of the body to `#...` has its anchor in the body.

### TD7: The status table is in the shortest form

`statusLines` returns only bounded text: numbers, values of closed lists, and labels. The grade of a person is a value of a closed list, so the cell gives it, also for a run whose assessment failed. An approval can use that grade (`usedGradesOf` in `src/review/approval.ts`). `floorRisk` showed it in the shortest form before this change, beside the fixed line of a failed assessment.

The note of a person on a grade is not in the cell, because its length is not bounded. The full body gives the note in "Where a person should look". The shortest form does not give it, as before this change.

The first cell counts findings, and the line that it replaces counted choices. A finding with 2 choices that no one settled counts as 1 finding. The body gives each such choice in the block or the comment of its finding.

### TD8: The body and the comments read 2 entries for the notice of how to answer

`bodyAnswerNotices` is new. `answerNotices` stays for the text of a question, and `departureNotices` stays for the text of a fix against a written rule. `findingParts` gives that text to a line comment and to a block under "Findings outside the diff" (NG1). So the body itself shows the earlier notice when an open question or an open fix against a written rule has no line comment.

The rejected option changed `answerNotices`, which changes each line comment of a question and each such block. That belongs to the later change (NG1, PD8). The later change removes `answerNotices` from the text of a finding.

### TD9: A group of the list of the minor findings is a line of facts and a list

The label and the count of a group are a line of facts, not a heading. A heading inside a fold adds a level to the outline of the page, and the groups are 2 or 3 short lists.

### TD10: The fold of the core is written by `details`, with an empty line after the fold title

`details` joins its parts with an empty line, so GitHub renders the Markdown inside the fold. That Markdown is the links of the sources, the paragraphs and the Mermaid diagram. The folds of before this change use the same helper. The acceptance runs look at each diagram inside a fold on GitHub: the diagram of the core and the fixed diagram of "About this review" (TR2).

### TD11: The sentence of the guide is its own commit

The rule of this repository separates a commit that changes what a prompt says from a commit that changes where that text lives. This change moves no text of a prompt, so that rule does not apply. The sentence of PD16 is still one commit, with the reason in its message. A reader can then revert the sentence alone if the acceptance run shows that it makes the core worse. The series ends with the commit that builds `dist/` again.

### TD12: The measure of unfolded characters is a script of the tests

One function of the tests removes each `details` element from a body and returns the offset of a heading in what stays. The tests of the 6 recorded bodies and the acceptance use it, so M1, M3 and M6 are measured in one way. The function is not part of the product.

## Compatibility

A review that is posted is never edited, so each review of before this change keeps its form on GitHub. `publish --dry-run` prints the new form for an older run that is not yet posted. The reason is that the form reads the state of the run and no stored text. A run of an older engine has no grade of the risk and can have no answer of the writer. The fixed lines and the recorded words that the form shows for such a run stay, in their new sections.

A publication that a stop left open before this change does not post its recorded text either. When GitHub has no review with its marker, `publish` renders the review again in the new form ("The ledger").

The report on the machine and the JSON form do not change. The line comments change only in the Korean words of R18.

## Test Strategy

### T1: Unit tests of each part

The tests of the renderer under `test/review/` get the new expected texts. Each part of R1 to R16 has at least one test that reads the rendered body. The tests cover these parts:

- the order of the sections
- the cells of the status table, for each value of `needOf`
- the risk cell with a grade, with a different worst case, with a grade of a person, and for an older run
- the risk cell of a run whose assessment failed, with a grade of a person and without one
- the count of the answered questions in the cell "To ask the author", and the count for a later change in the cell "Left as is"
- the line of the counts as they stand and the notice of a continued run below the status table
- the cell "To fix" in a run with a finding left as superseded, whose counts by severity add up to the count of the cell
- the last lines
- the fold of the core, with 1 paragraph and with more
- "What needs a person", with items and with none, and its third fact in each of its 3 forms
- the 2 forms of the notice of how to answer, for a fix pass to come and for a continued run
- the short line, with each optional part
- the short line and the item of "What needs a person" of a finding whose text is left out, with the command in place of `shortPlaces`
- the line of the other findings that wait on a person, for each need and each form, and its count in the shortest form
- the groups of the list of the minor findings, in their order, and the line of facts when the list is left out
- the heading and the notice of "Findings outside the diff"
- "Where a person should look": the order of its blocks, its forms for a failed assessment and for an older run, and its form with no reason to look
- the title of the fold of the refuted candidates
- the titles of the 2 folds of the lists, and the form of a list whose findings are all left out
- the block of a finding left as is, with no second fold
- each part that is absent or one line when it has nothing to list
- the heading `othersHeading` directly after "What this review did not examine", in the full body and in the shortest form
- the fold "About this review", with its title in the full form and with `static-explanation` left out
- the approval lines with their fold
- the notice of what was left out, with its fold
- the shortest form with the line of the related repositories, and with a failed assessment and a grade of a person.

### T2: Tests of `needOf`

One test for each value, and one for each pair of conditions that are true together, proves the order of the helper. One test proves that `waitsOnPerson` has the same result as before this change for each finding of the fixtures.

One more test builds a finding that the decider left as outside the change. It has a choice that no one settled, and an origin of a person contradicts its decision. For it, `needOf` gives `new-review`, and `waitsOnPerson` is true. The test builds the finding, so it does not depend on a fixture that holds such a case (TD3).

### T3: Tests of the order of the pieces

The tests of `fitOrder` get the new order. For a body over the limit, tests prove 3 things. `static-explanation` leaves first. The list of the minor findings leaves after the diagrams. A finding for which `waitsOnPerson` or `asksLate` is true keeps its pieces to the rows of before this change.

The test of the shortest form renders it with the longest values and proves that it is under the limit. It does so in English and in Korean, with and without an approval block.

### T4: Tests of the words

The test of the table of words proves that the Korean table has each entry of the interface. A new test reads each Korean text and fails on each word that R18 removes. These are the role names `검증자` and `설명 모델`, the marks `(triage)` and `(assessor)`, and the labels `닿음`, `닿는 곳`, `빠진 곳` and `함께 붙일 것 중 하나`. The test also fails when the value `given` of `approvalValues` is `함`.

### T5: Tests of the links

For each fixture, each link to `#...` in the body has its anchor in the body. The test reads the full body and the body after each prefix of the order.

### T6: The recorded runs

The 6 recorded runs are rendered with the new renderer. For each one, the acceptance records M1, M2, M3 and M6, and the comparison of M5. The author keeps the records of the runs outside the repository, so this part is not a test of CI. The numbers go into the section "Verification".

For M5, the acceptance renders each run 2 times with nothing left out and no limit of length. The first render uses the renderer of `main` before this change, and the second uses the new renderer. Then it compares the 2 bodies piece by piece. What the bodies of #140 and #156 leave out to fit is the subject of M2, not of M5.

### T7: The acceptance runs

deep-review reviews the pull request of this change and posts the review, in English. A person reads it in the Conversation tab and records the checks of R20. The same pull request is reviewed in Korean and printed with `publish --dry-run`, and the author reads the Korean body.

One real approving review is posted on a small pull request of a test repository with `review.approval = "clean"` (PD19). The posting account is not the account that opened the pull request. A person opens its fold on GitHub and reads the table inside. In each posted review, the person opens each fold that holds a diagram and records if GitHub draws the diagram (TR2).

In each real review, the person also reads the first paragraph of the core, and records if it states alone what the change does (PD16). The person also records each title of a finding in view with a name from the code that no text in view explains (PD21). The reader tests of M4 run on the posted English body and on the Korean body.

### T8: The checks of the repository

`npm run check` passes at each commit. `npm run verify` passes at the head, after `npm run build`. This change requires the build, because `dist/` holds the bundle of the engine from `src/` and the prompts from `roles/` (PD16). This change does not require the contract test of resumable runs. It changes nothing in how the engine stops, resumes, starts a child or appends to the ledger.

## Risks

### TR1: A bound of `firstFit` that is too low

`stepBounds` gives, for a step on one finding, the most that the step can shorten the body. If a bound is too low, `firstFit` can skip a prefix that fits. The new short line is shorter than the line of before this change, and the bound reads the new function, so the bound follows. The test of T3 compares `firstFit` with a render after each step on the fixtures.

### TR2: Markdown inside a fold

GitHub renders Markdown inside a `details` element only after an empty line. The body of before this change has a table inside a fold: the table of the minor findings. No fold of that body holds a Mermaid diagram. So the means is proven for a table and not for a diagram.

After this change 2 folds can hold a diagram. The fold of the core holds the diagram of the writer, and the fold "About this review" holds the fixed diagram. In each posted review of the acceptance, a person opens each fold with a diagram on GitHub and records if GitHub draws it (R20, T7). The fold of the approval block holds a table, which a person reads on GitHub in the approving review of the acceptance (PD19).

### TR3: Many expected texts change

The layout changes most expected bodies of the tests. A reviewer cannot read each changed line. The comparison of M5 on the recorded runs proves that no fact is lost. T1 names the parts that have their own assertion.

## Open Questions

No open question stays. The author answered the 5 open questions of the requirements on 2026-12-15, and the answers are PD15 to PD19 there. Three of them changed this design. They are the text of `coreWhoseWriter` (PD15), the sentence of the guide of the writer (PD16), and the 2 blocks of `leftOutNotice` (PD17).

The design review raised 2 more questions. The answer to the first, PD20 there, adds the line of the other findings that wait on a person to `needsSection` and to `floorBody`. The answer to the second, PD21 there, keeps the other sentences of the prompts as they are, so this design changes no other prompt.

## Verification

### V1: The checks of the repository

`npm run check` passed at each commit of the implementation: "refactor(review): add needOf beside the predicates it reads", "feat(review): open the review body with a status table", "feat(review): fold the core after its first paragraph", "feat(review): move the reasons to look to where a person should look", "feat(review): give the findings as short lines in one section", "feat(review): fold the end of the body under one heading", "feat(review): fold the approval block below its three lines", "feat(review): leave out the fixed explanation first and the index late", "feat(review): give each Korean worker one name and plain labels", "test(review): check the anchors of each link and measure unfolded text", "docs(review): name the sections of the body in their new order", "docs(readme): describe the body that gives the status first", "feat(roles): ask the writer to state the change in its first paragraph" and "chore(dist): build the body that gives the status first".

At the end of the implementation, 4,723 tests ran in 726 suites: 4,710 passed, 13 were skipped and none failed. The fix pass of deep-review's review added 14 commits (V5). After them, `npm run typecheck` and `npm run lint` passed at each commit. At the head, `npm run check` ran 4,724 tests: 4,711 passed, 13 were skipped and none failed.

Before this change, 4,691 tests ran: 4,678 passed and the same 13 were skipped. After `npm run build`, `npm run verify` matched all 47 files of the Claude Code plugin and all 51 files of the Codex plugin. The contract test of resumable runs did not run, because the change does not touch how the engine stops, resumes, starts a child or appends to the ledger (T8).

The change adds no event, no version of an event and no DDL. No schema in `src/checkpoint/events.ts` and no reducer in `src/checkpoint/fold.ts` names a piece of the order of the fit, and no fixture under `test/fixtures/checkpoints/` changed.

### V2: The 6 recorded runs

The author keeps the records of the 6 runs and their renders outside the repository, so this section gives the numbers (T6).

Each run was rendered from a copy of its checkpoint with the input that `publish` built when the run posted: once with the renderer of `main` before this change, and once with the renderer of this change. For M5, a second pair of renders raised `maxPostedLength` so that nothing was left out. The renders of before this change are byte for byte the bodies and line comments of the earlier record of these runs. The line comments of the 2 renderers are byte for byte the same in all 6 runs (NG1). The measure of unfolded characters is `unfolded` of `test/helpers/unfolded.ts` (TD12). On the bodies of before this change it gives the column "Before" of Table 3 of the requirements exactly.

M1, the start of "What needs a person" in unfolded characters, in the body as it posts:

| Pull request | Before | Prediction B | After |
|---|---:|---:|---:|
| #140 | 11,289 | 2,528 | 2,531 |
| #144 | 9,970 | 2,275 | 2,277 |
| #149 | 9,841 | 2,654 | 2,657 |
| #150 | 10,113 | 2,501 | 2,504 |
| #156 | 11,031 | 2,475 | 2,430 |
| #161 | 11,040 | 2,655 | 2,659 |

Each run meets the target of under 3,000. In #140 and #156 the notice of what was left out is in view, and it adds 348 and 299 characters. TD12 removes each fold with its title. When the text of each fold title counts as in view, the values are 2,340 to 2,722, also under the target.

M2: the bodies of #140 and #156 both keep the list of the minor findings. #140 leaves out the explanation that is the same in each review, the reasons for the grade and the recorded decisions of 7 findings. #156 leaves out the first 2 of those pieces and no recorded decision. Before this change, both bodies lost the table of the minor findings. Neither run leaves out a line comment.

M3, for the 4 runs with nothing left out and no approving policy: #144 420, #149 359, #150 349 and #161 420. Each meets the target of 500 at most. #144 and #161 hold the line of the counts as they stand, which an answer of a person adds and which the target does not count. It is 59 characters with its empty line, and without it both runs are 361, in the prediction of 333 to 405. #140 and #156, which leave pieces out, are 741 and 761 with the notice of what was left out, and 393 and 462 without it.

M6, the start of the first line of the index in unfolded characters: #140 5,500, #144 4,606, #149 5,096, #150 4,502, #156 5,379 and #161 6,667. #161 is 67 characters over the top of the prediction of 4,300 to 6,600. Its `why` is the longest of the 6 runs, 1,584 characters, and its body holds the line of the counts as they stand. The same function gives 15,498 to 19,253 on the bodies of before this change. M6 of the requirements gives 14,630 to 18,821 for them, and this record does not reproduce that measure. The difference does not change the result.

M5: the old body of each run, with nothing left out, was cut into units: each link target, each cell of a table, each line of a diagram and each sentence. Of the 4,179 units of the 6 runs, the new body holds all but 222 word for word. Each of the 222 is in one of these classes: an exception that M5 names, a severity or a decision of a line of the index that the short line gives in its parentheses, or a fixed text that this design replaces. The fixed texts are headings, fold titles, the headers of the table of the minor findings, the notice of who wrote the core (PD15), the notice of how to answer (TD8) and the first sentences of the reasons to look. Each link target and each line of a diagram is kept. Each of the 117 findings of the old index was compared with its short line. The short line kept the link, the title, the severity, the decision, the verdict `PLAUSIBLE` and the group of the reach. Each of the 110 sentences of an action that the index no longer shows is in the line comment of its finding. The counts by severity are in the fold "About this review", with the numbers of the old table of the summary. No other fact leaves the body.

### V3: Where the code departs from the design

The design was silent or not exact in these places, and the implementation chose as follows. None of them changes an event, a line comment or `findingParts`.

- The fold titles of the refuted candidates and of the 2 lists have no period, as Example 1 of the requirements shows. An example is "The findings left as is: 10".
- The need of an item of "What needs a person" is inside the parentheses of where its text is. An example is "(comment on that line, needs a choice to settle)".
- In "Where a person should look", the facts that the assessor did not confirm, the fact that no condition is true, and the reasons to look are one list.
- When a step of the order takes some findings of a list, the fact "Not listed here" is at the end of the fold of the list.
- When the list of the minor findings is left out, a line of facts stays. It names only the groups that have a finding, and `minorCut` is a paragraph below it.
- `needMeanings` gives the meaning of each of the 5 needs when a finding waits on a person, not only of the needs that occur.
- The notice of what was left out names the whole pieces in the order of the fit.
- A short line shows the title of the writer as it is. A title that ends with a period is then followed by " - " and the place. The fact of `currentStatusFact` keeps its label with a capital letter inside the parentheses.
- In the shortest form, "What needs a person" is only its heading when no item is open and no finding waits on a person.
- The entry `laterLabel` is removed from the table of words, because no part reads it after this change.

### V5: The review of this pull request by deep-review

deep-review reviewed this pull request in English with the engine of its head, run `92cd4298`. The review found 20 findings: 1 major and 19 minor. The decider decided 12 fixes, left 8 findings as is, and asked no question. `publish` posted the review with 11 line comments, and a second `publish` posted nothing. The fix pass then applied the 12 fixes, and each check of the repository passed after them. The run cost 26.74 USD: 21.06 USD for the review and 5.68 USD for the fix pass.

The major finding said that RK9 of the requirements did not name 2 sentences of the prompt of the writer. Its fix adds them to RK9 and does not change the prompt. The 11 minor fixes put a rule of the renderer in one place, and each one says that the output does not change. The 6 recorded runs were rendered again after the fixes. The bodies and the line comments are the same, byte for byte, as the renders of V2.

The Korean acceptance run reviewed the head after these fixes, run `9dc1e401`. It is read-only, and `publish --dry-run` printed its body. The run found 21 findings, decided 13 fixes, left 8 findings as is and asked no question. All 13 findings were minor. Two of them changed the output in a case that the 6 recorded runs do not have:

- A short line of a finding whose line comment lost its text now gives the command that prints the finding.
- The shortest form now counts in "What needs a person" each finding that needs a choice or a new review, as the status table counts it.

The other 11 fixes put a rule in one place or corrected a comment. The fix pass of that run made 15 commits, and `npm run typecheck` and `npm run lint` passed at each one. At the new head, `npm run check` ran 4,729 tests: 4,716 passed, 13 were skipped and none failed. `npm run verify` matched both plugins. The renders of the 6 recorded runs are again the same, byte for byte, as the renders of V2. The Korean run cost 30.67 USD: 23.07 USD for the review and 7.60 USD for the fix pass.

### V4: The acceptance runs

The acceptance of T7 ran on 2026-12-15. The author keeps the records outside the repository, so this section gives the results.

The English review of this pull request is the review of V5, run `92cd4298`, which `publish` posted on GitHub. In its body, "What needs a person" starts at 2,490 unfolded characters (M1).

The Korean body is the body of run `9dc1e401`, which `publish --dry-run` printed. In it, "What needs a person" starts at 1,343 unfolded characters. The fourth column of the status table reads `그대로 둘 것`, the Korean entry `counts.leave` of before this change. The author read the body and accepted it.

The approving review ran on a pull request of a public test repository with `review.approval = "clean"`. The pull request adds one docstring. The run found no finding, and the grade and the worst case were `low`. The run cost 1.22 USD.

A GitHub App posted the review, and the account that opened the pull request is a different account. The approval decision was an approval, and each condition was true. GitHub then showed the pull request as approved, and its merge state as clean. A second `publish` posted nothing.

The author read the 3 reviews on GitHub and in the file of the dry run. The author found no problem in the checks of R20:

- The top says what the review asks.
- The first paragraph of the core states alone what the change does (PD16).
- Each link of the index goes where its label says.
- Each fold opens on GitHub, the fold of the approval block included.
- Each diagram inside a fold renders when the fold opens (TR2).
- The fold "About this review" has what a reader looks for there.
- No title of a finding in view uses a name from the code that no text in view explains.

M4 ran with 4 new sessions of a model. Each session was permitted to read only one file with the questions and the text.

In both languages, the session with the top answered 4 of the 5 questions correctly, from text in view. It did not answer if the review leaves pieces out. Nothing was left out, so no notice was in view, and the session did not conclude that nothing was left out. The session with the whole body answered 4 questions correctly. They are where to look, what the review did not examine, the meanings of `PLAUSIBLE` and `medium`, and who wrote the sentences. Each answer was in view or 1 fold away.

Two questions of M4 had only part of an answer. No run of the acceptance had a question, so no notice of how to answer was in view. A finding left as is has no line comment, but its block does not say so. The later change for the line comments can state it (NG1).
