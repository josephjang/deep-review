# Technical Design: A line comment that says first what a finding needs

[Product requirements](2026-12-15-review-line-comments-need-first.requirements.md)

## Summary

This design changes the functions of `src/review/pull-request-form.ts` that write the text of one finding, and the 2 tables of words in `src/review/pull-request-words.ts`. It selects the facts of the second line beside `needOf` in `src/review/pull-request-view.ts`. The functions for bold lines and headings are in `src/review/markdown.ts`. `publish.ts`, the ledger and the fit of the body keep their code.

The text of a finding gets the new order of the requirements (A1). A line comment, a finding that the body prints in full and the shortest form of a comment use the same functions. The blocks of the 2 folded lists use the functions of the first lines too (PD12 of the requirements).

The design has 3 tables that a reviewer can check against the requirements. Table 1 gives the key of each fixed notice of the second line. Table 2 gives each new entry of the words in English and in Korean. Table 3 gives each short Korean value of before this change that gets a new word.

## The renderer before this change

One function, `findingParts`, gives the parts of the text of a finding. `commentOf` joins them for a line comment, after `findingHeading`. `inFullBlock` joins them for a finding under "Findings outside the diff", after a heading of its own and `titleLine`. So the 2 places cannot differ in the content of a finding.

`findingParts` returns 4 parts. The part `explanation` holds 5 things:

- the line of facts (`findingFacts`)
- the notice of a finding that the writer did not explain
- the problem
- the diagram
- the reason for a `PLAUSIBLE` verdict (`unconfirmedBlocks`).

The part `decision` holds the notices of a late origin and `decisionBlocks`. The part `checked` holds the fold of how the verifier checked a critical or major finding. The part `code` holds `codeLines`.

`decisionBlocks` writes the sentence of the action under `actionLabel` or `askLabel`. For a fix it adds `settledFacts`, `departureBlocks` and the fold of `recordBlocks`. For a question it adds `questionBlocks` and the same fold.

`questionBlocks` writes the question, a table of 5 columns, the line of `questionFacts` and the reason for the recommended option. For an open question it adds `answerNotices` with the command. `departureBlocks` writes the text of the departure and the line of `departureFacts`. For an open departure it adds `departureNotices` with the 2 commands.

`leftBlock` writes the block of a finding in one of the 2 folded lists. It calls `findingFacts` with the reason of the list as an extra fact. `listFold` wraps the blocks of one list in a fold.

`commentOf` renders the comment 3 times at most: whole, without the record of the decision, and in its shortest form. The shortest form is the bold name of the finding and `findingFacts`. The notice `commentFactsNotice` follows with the command that prints the finding, then each choice that no one settled.

`questionFacts` and `departureFacts` have a second caller, `needsSection`, which writes the items of "What needs a person" in the body.

## The parts of the design

### D1: `firstLine` replaces `findingHeading`

`firstLine` returns the first line of R1 as a string. Its last argument selects one of 3 forms.

```ts
function firstLine(view: FormView, finding: FindingView, say: Speaker, form: 'bold' | 'heading' | 'short'): string
```

The values in parentheses are `valueList` of the severity, `decisionValues[decisionValue(finding)]`, and the parts of `verdictText` when the verdict is `PLAUSIBLE`: the word `PLAUSIBLE` and `unverifiedMark`. The `bold` form gives `**<name> (<values>): <title>**`. Omit the colon and title if the writer gave no title. The `short` form always gives only the bold name and values.

`commentOf` calls `firstLine` in place of `findingHeading`. For `inFullBlock`, the `heading` form supplies the `#### ` prefix and omits the bold marks. The anchor element stays on its own line above the heading.

The functions in `markdown.ts` protect the title at the end of the line. In a heading, escape the first of any final hashes that follow a space. Otherwise Markdown treats them as the end of the heading and hides the last character in a title like "Parser drops a trailing #". Keep hashes that already have an escape or sit inside a code span. In a bold line, add one backslash after an odd run of final backslashes so the last one cannot escape the closing bold marks.

The name of the finding is `findingLabel` and the number, as before this change. The first line is never a link, in a comment or in a block.

### D2: `needLine` writes the second line

A new function gives the second line of R2.

```ts
function needLine(view: FormView, finding: FindingView, extra: readonly (readonly [string, string])[] = []): string
```

`needLineOf` selects the need, notice key, extra departure result and answer time together. `needLine` joins the labeled need, `words.needSentences[key]` and any facts with one space between them. For a reviewed departure with a remaining choice, the first fact uses `departureStatusLabel`. It gives `departureStatus.accepted` for acceptance and `departureStatus.rejected` for rejection, including its rule-following consequence (PD16). Rows 8 and 9 already state the result, so they take no such fact.

Next comes `answeredOnLabel` with the time of an answered question or a reviewed departure, then `extra`, then `currentStatusFact`. Give the time only once. `leftBlock` passes the reason of the list and the finding that supersedes as `extra` (D11).

`needLineOf` calls `needOf` once and passes the result to `needKeyOf`. The first matching row of Table 1 gives the key.

| Order | Test | Key |
|---|---|---|
| 1 | `needOf` is `new-review` | `newReview` |
| 2 | `needOf` is `answer` | `answer` |
| 3 | `needOf` is `accept-or-reject` | `acceptOrReject` |
| 4 | `needOf` is `choice` | `choice` |
| 5 | the reason of the demand as it stands is `setting` | `setting` |
| 6 | the reason is `answer-edits` | `answerEdits` |
| 7 | the reason is `answer-keeps` | `answerKeeps` |
| 8 | the reason is `fix`, and a person rejected the departure | `rejected` |
| 9 | the reason is `fix`, and a person accepted the departure | `accepted` |
| 10 | the reason is `fix` | `fix` |
| 11 | the reason is `removed-by-fix` | `removedByFix` |
| 12 | the reason is `left` | `left` |
| 13 | the reason is `no-decision` | `noDecision` |

Table 1. The key of the fixed notice of the second line.

The reasons of a demand are a closed union of 9 values. Rows 5 to 13 cover 7 of them. The other 2 are `question` and `contradicted`. A finding with the reason `contradicted` always has the need `new-review`, so row 1 takes it. A finding with the reason `question` has the need `answer`. The brief reads the current demand even for a finding in one of the lists (TR3).

`needKeyOf` ends with a `switch` that the compiler checks for the 9 reasons. It returns `answer` for `question` and `newReview` for `contradicted`. A test proves each row with a fixture (T2). T6 checks that a question that returns takes row 2.

`needSentences` is a `Record` of the 13 keys in the interface `PullRequestWords`. So the compiler refuses a table of words that lacks an entry, in English or in Korean. An entry is one sentence, and the entries `fix` and `acceptOrReject` have a second sentence.

### D3: `placeLine` writes the line of the place

A new function gives the line of R4, or no line.

```ts
function placeLine(view: FormView, finding: FindingView, link: boolean): string[]
```

It returns `factsLine` of 2 optional facts. The first is `codeLabel` with `locationLink`, when `link` is true and the finding has a location. The second is `lineLabel` with the note of `lineNoteOf`, when there is one. Use `no-place` for a null location even when the placement reason is `left`.

With no fact it returns no line. `commentOf` passes `link` false. `inFullBlock` and `leftBlock` pass `link` true.

### D4: The order of the parts

`findingParts` returns the parts in the new order. Its interface changes to 5 parts.

| Part | Content |
|---|---|
| `status` | `needLine`, then `placeLine` |
| `explanation` | the ranking under its label if the writer gave no title, the notice of a finding that the writer did not explain, the problem, the diagram |
| `decision` | the notices of a late origin, then `decisionBlocks` |
| `evidence` | `verdictLine`, the fold of the reason for a `PLAUSIBLE` verdict, the fold of how the verifier checked it |
| `code` | the list of the cases, for a critical or major finding that has cases |

`findingParts` takes one more argument, which says if the text is a line comment. The argument selects `link` of `placeLine` and the notice of how to answer (D7). The `code` field maps the applicable cases directly (D10). `joinedParts` joins the 5 parts in this order.

`findingFacts` has no caller after this change. A comment, a block in full, the shortest form of a comment (D12) and `leftBlock` (D11) use the new lines. So the function leaves, with the entries `severityLabel` and `decisionLabel`.

### D5: `decisionBlocks` and `departureBlocks`

For a fix, `decisionBlocks` keeps its order: the sentence of the action under `actionLabel`, `settledFacts`, `departureBlocks`, and the fold of `recordBlocks`.

`departureBlocks` writes the text of the departure, as before this change. It no longer writes the line of `departureFacts`. For an open departure, it writes one line: `factsLine` of the 2 commands, then the notice of D7. `departureFacts` stays for `needsSection`. Both it and the second line in D2 keep the full wording of a rejection.

For a question, `decisionBlocks` no longer writes `askLabel` and the sentence of the action. It writes `questionBlocks` and the fold of `recordBlocks`.

The fix branch of `decisionBlocks` selects the writer's action or the first sentence of the recorded approach directly beside its label. Do not clean and count secrets in text that a comment omits. `needsSection` reads the action of the writer directly. With no writer, the card gives the whole recorded option and its marks. It needs no separate first sentence.

When a late origin lets a setting leave the question, the brief has no question for this finding. Neither `questionBlocks` nor `needsSection` gives it a text. Keep the original question and options in `recordBlocks` as before. Omit the action even if the writer gave one (R6). The shortest body (`floorBody`) has no item for any question.

### D6: `questionBlocks`, the marks and the cards

`questionBlocks` writes the question under `questionLabel`, the options, and the reason under `recommendationLabel`. For an open question it adds the command line of D7. It no longer writes the line of `questionFacts`. `questionFacts` stays for `needsSection`.

`optionsCards` builds the marks beside the heading of each option. It puts `optionMarks.recommended` on `question.choice` first. For an open question it adds `optionMarks.stands` to `question.default`. For an answered question it adds `optionMarks.chosen` to the selected option. Each option ends with `optionMarks.edits` or `optionMarks.keeps`.

`optionsCards` checks the question once. The question stays open if it has no answer or the answer names no option. In either case the default keeps its mark. `questionBlocks` uses `openQuestion` to show the command only for an open question.

A new function, `optionsCards`, writes the options in place of the table of before this change. It returns one block for each option: the line `**<optionLabel> <number>** (<marks>)`, then 3 list items. Each item is a label of `optionColumns`, a colon and the text. The label of the first item is `means`, or the label of the decider for a question that the writer did not restate.

The text of an item is the text of a cell of before this change. `sentenceText` gives it for a text of the writer, and the speaker of the form gives it for recorded words. Both make one line of a text, so a text of a worker cannot end a list item (TR2). `questionBlocks` no longer calls `factsTable`. The form has one function for the options and no value that selects a form (PD6 of the requirements).

### D7: The notice of how to answer

`answerNotices` and `departureNotices` leave the table of words. 2 new entries take their place: `commentAnswerNotice` and `blockAnswerNotice`. A line comment gets the first, and a block of the body gets the second. Neither depends on the state of the fix pass, because the notice of the body gives both wordings for that state (`bodyAnswerNotices`).

The command line of an open question is `factsLine([[commandLabel, <command>]])`, a space, and the notice. The command line of an open departure is `factsLine` of the 2 commands, a space, and the notice. `bodyAnswerNotices` and `answerLine` do not change.

### D8: The titles of the fold of the decision

`recordBlocks` selects the fold title by its content, in its shape `'folded'`:

- `fixRecordSummary`, for a fix whose fold holds the writer's text of the fix and the record
- `questionRecordSummary`, for a question
- `recordSummary`, for a fix with no writer's text of the fix
- `fixTextSummary`, when the record is left out to fit, as before this change.

The parts of the fold do not change. Its first part, `recordNotice`, gets new words in both languages, because it named the fix pass (Table 2). The shape `'inline'` of the 2 folded lists has no fold title. D11 keeps the recorded options and the approach in one place when the review asks again.

### D9: `verdictLine` and the fold of the reason

A new function gives the line of the verdict.

```ts
function verdictLine(view: FormView, finding: FindingView): string
```

It returns `factsLine` of `verdictLabel` with `verdictText`, and `checkedByLabel` with the value of the basis when the record has one. For a finding that no verifier examined, the fixed notice `unconfirmedUnverified` follows on the same line. An older run can hold a `PLAUSIBLE` verdict with no reason of the verifier and no reason of the writer. For such a verdict, the fixed notice `unconfirmedBefore` follows on the same line.

`unconfirmedBlocks` becomes `unconfirmedReason`. In comments and full blocks, it uses the `folded` form. For a `PLAUSIBLE` verdict with a text of the writer or with recorded words of the verifier, it returns a fold. The fold title is `unconfirmedSummary`, and when the verifier gave a kind, a colon and `unconfirmedKinds[kind]` as a labeled value. The fold holds the text of the writer, or the recorded words of the verifier under their label. In each other case it returns nothing.

`details` writes the fold, with an empty line after the fold title and before the closing tag, as each fold of the form has. The entries `unconfirmedLabel` and `whyPlausibleLabel` leave.

### D10: Case links in `findingParts`

`findingParts` fills its `code` field only for a critical or major finding. It maps each case to a link with `caseLink`, on either side of the change. Only a block in the body links to the line of the finding itself, through `placeLine` (D3).

A critical or major finding with no cases had the link to its own line as its line of code. After this change such a finding has no line of code in a line comment, as a minor finding.

### D11: `leftBlock` and `listFold`

`listFold` writes one more block as the first block inside the fold: the notice `noCommentNotice`. The notice is inside the fold, so the form with each finding left out, which has no fold, does not show it. That form is one line that already says that the findings are not listed.

`leftBlock` writes, in this order:

- the anchor
- `firstLine` with the title
- `needLine`, with the reason of the list and the finding that supersedes as `extra`
- `placeLine` with `link` true
- `titleText` under the label of the ranking when the writer gave no title, as in D4
- the original reason under `leftWhyLabel`, `**Why deep-review originally left it.**` in English
- the notices of the setting and of a late origin or answer
- the details of a question or fix that returns (R13)
- `settledFacts`
- `verdictLine`
- the kind and recorded reason of a restored `PLAUSIBLE` question, when available
- the record in view.

`placeLine` supplies the link to the code. A question that returns takes the kind and reason from `finding.unconfirmed`, independently of the choices in its record. Reuse the label and verifier text of D9 inside the list without another fold. Keep both after an answer. For an unverified finding or a verdict without a recorded reason, keep the notice on the verdict line.

Use `finding.question` and `finding.departure` for the details. The decision alone can name a question or a departure that a setting still leaves. For an ordinary fix with current reason `fix`, show the full recorded approach under `actionLabel`. A change of need does not move the block.

For a question, use `questionBlocks` with the notice for the body (D6, D7). In a list the writer gives at most a title and a reason. The cards use the recorded options of the decider. For a departure, give the recorded rule, source and fact from `departureRecord` and the full approach from `departure.fix` under `approachLabel`. Use the same cleaning and labels for recorded words as in the rest of the form.

Use `openQuestion` and `openDeparture` for the commands (D7). For an answer, show the chosen option or the result of the review (D2, D6). Give no answer command for a closed item. Use the brief even if `finding.left` is null or the fit omits the record.

Keep each recorded option or approach once in this block. When the details already give the same recorded text, omit that copy from the inline record. Keep the grounds, rejected alternatives and choices under their existing rules. Without a record, keep the existing call of `choiceRecord`. The details leave with the block at the `left` step, never at the `record` step (TD3).

`decisionContent` selects the details and the parts of the record that go with them. Ordinary blocks use the writer's explanation when they have it. Restored items in a list use recorded details. `questionBlocks`, `departureBlocks` and `recordBlocks` share that choice. The place of a notice and the fold of a record do not change the choice.

### D12: The shortest form of a comment

`commentOf` keeps its 3 renders and its limit. The shortest form becomes:

- `firstLine` with `form` set to `'short'`
- `needLine`
- `placeLine` with `link` false
- `verdictLine`
- the notice `commentFactsNotice`, with the command that prints the finding
- each choice that no one settled
- the line of the id and the marker.

The 4 lines use no text of a worker. If the choices still make the comment too long, omit them together, as `commentOf` does before this change.

### D13: The words

Table 2 gives each new entry of `PullRequestWords` in both languages. It also gives `recordNotice`, an entry of before this change that gets new words. The names of the keys are those of this design, and the implementation can rename a key.

D2 uses `departureStatus.rejected` in both places that give the review result. It reads `rejected, so the fix follows the rule` in English and `거부함, 수정은 규칙을 따름` in Korean.

| Key | English | Korean |
|---|---|---|
| `needLabel` | Needs from a person | 엔지니어가 할 일 |
| `needSentences.fix` | deep-review decided this fix, but this branch does not change by itself. The person who ran the review applies the fix, or the author makes it. | deep-review가 수정하기로 결정했지만, 브랜치가 자동으로 바뀌지는 않습니다. 리뷰를 실행한 사람이 수정을 적용하거나 작성자가 직접 수정하면 됩니다. |
| `needSentences.accepted` | A person accepted this fix against a written rule. | 엔지니어가 이 수정을 수락했습니다. |
| `needSentences.rejected` | A person rejected this fix against a written rule, so the fix follows the rule. | 엔지니어가 이 수정을 거부했으므로, 규칙에 맞게 수정합니다. |
| `needSentences.answerEdits` | A person answered the question, and the answer changes the code. | 엔지니어가 답변했으며, 답변에 따라 코드를 수정합니다. |
| `needSentences.answerKeeps` | A person answered the question, and the answer changes no code. | 엔지니어가 답변했으며, 답변에 따라 코드를 그대로 둡니다. |
| `needSentences.setting` | A setting leaves this finding. | 설정에 따라 그대로 둡니다. |
| `needSentences.left` | deep-review leaves this finding as is. | deep-review가 수정이 불필요하다고 판단했습니다. |
| `needSentences.removedByFix` | The fix of another finding removes this finding. | 다른 지적 사항을 수정하면 함께 해결됩니다. |
| `needSentences.noDecision` | This run recorded no decision for this finding. | 이 실행에는 기록된 결정이 없습니다. |
| `needSentences.answer` | The question is not answered. | 미답변 질문입니다. |
| `needSentences.acceptOrReject` | No person reviewed this fix against a written rule. Until a person does, the fix stands as decided. | 아직 검토되지 않은 수정입니다. 검토 전까지는 결정대로 진행합니다. |
| `needSentences.choice` | A verifier left a choice to the author, and deep-review did not settle it. | 검증 작업자가 작성자에게 남긴 선택이 아직 결정되지 않았습니다. |
| `needSentences.newReview` | A person recorded an origin that contradicts the decision of deep-review. | 엔지니어가 기록한 결함 발생 시점이 deep-review의 결정과 다릅니다. |
| `optionMarks.recommended` | recommended | 권장 |
| `optionMarks.stands` | stands until an answer | 미답변 시 적용 |
| `optionMarks.chosen` | chosen by a person | 선택됨 |
| `optionMarks.edits` | edits the code | 코드 수정 |
| `optionMarks.keeps` | no edit of the code | 코드 변경 없음 |
| `commentAnswerNotice` | deep-review does not read a reply to this comment yet. "What needs a person" in the body of this review says how to answer. | 이 댓글에 답글을 달아도 deep-review는 아직 읽지 못합니다. 답변 방법은 리뷰 본문의 "엔지니어가 할 일"을 참고하세요. |
| `blockAnswerNotice` | deep-review does not read a reply on this pull request yet. "What needs a person" above says how to answer. | 이 풀 리퀘스트에 답글을 달아도 deep-review는 아직 읽지 못합니다. 답변 방법은 위의 "엔지니어가 할 일"을 참고하세요. |
| `fixRecordSummary` | The fix in full, and the decision as deep-review recorded it | 수정 내용 전체와 deep-review가 기록한 결정 |
| `questionRecordSummary` | The options and the grounds as deep-review recorded them | deep-review가 기록한 선택지와 판단 근거 |
| `unconfirmedSummary` | Why it is not CONFIRMED | CONFIRMED가 아닌 이유 |
| `recordNotice` | These are the words that deep-review recorded. An answer and a fix by deep-review apply them. | deep-review가 기록한 원문입니다. 답변과 deep-review의 수정은 이 원문을 따릅니다. 원문은 영어일 수 있습니다. |
| `noCommentNotice` | deep-review puts a line comment only on a finding that it fixes or asks about. No finding of this list has a line comment. | deep-review는 수정하거나 질문하는 지적 사항에만 줄 댓글을 답니다. 이 목록의 지적 사항에는 줄 댓글이 없습니다. |

Table 2. The new entries of the words.

The 2 notices of how to answer quote the heading of the section. A test compares the quoted words with `needsHeading` in each language, so a later change of the heading cannot leave the notice false (T4).

These entries leave, because no code reads them after this change: `askLabel`, `answerNotices`, `departureNotices`, `unconfirmedLabel`, `whyPlausibleLabel`, `severityLabel`, `decisionLabel`, `optionColumns.number` and `optionColumns.edits`. A card names its option with `optionLabel`, so the heading of the first column of the table has no reader. The type of `optionColumns` then has 3 keys.

These entries stay with no change in English, because the body or another part reads them. D14 gives the Korean values that change.

`needValues`, `decisionValues`, `unverifiedMark`, `verdictLabel`, `checkedByLabel`, `lineLabel`, `codeLabel`, `recommendedLabel`, `standingLabel`, `editsLabel`, `questionStatusLabel`, `departureStatusLabel`, `answeredLabel`, `answeredOnLabel`, `currentStatusLabel`, `recordSummary`, `fixTextSummary`, `unconfirmedUnverified` and `unconfirmedBefore`. The cards read `optionLabel` and the entries `means`, `cost` and `rule` of `optionColumns`, which stay with no change in English too.

### D14: The Korean words of the whole review

R15 of the requirements gives one Korean word to each term. The change is in the Korean table of `pull-request-words.ts` alone. D11 gives the English change to `leftWhyLabel`. Table 3 gives each of the 65 short Korean values that change. `recordNotice` changes in both languages, and Table 2 gives it. A value of a record has the key of the record, a point and its own key.

| Key | Korean before this change | Korean after this change |
|---|---|---|
| `waitingLabel` | `사람을 기다림` | `엔지니어를 기다림` |
| `needValues.answer` | `답` | `답변` |
| `needValues.accept-or-reject` | `받아들이거나 거부` | `수락 또는 거부` |
| `statusWords.answered` | `답함` | `답변함` |
| `counts.fix` | `고칠 것` | `수정 필요` |
| `counts.ask` | `작성자에게 물을 것` | `질문` |
| `counts.leave` | `그대로 둘 것` | `수정 불필요` |
| `currentDemandLabels.fixNow` | `지금 고칠 것` | `지금 수정 필요` |
| `currentDemandLabels.openQuestions` | `답하지 않은 질문` | `미답변 질문` |
| `needsHeading` | `### 사람이 해야 할 일` | `### 엔지니어가 할 일` |
| `departureItem` | `명문화된 규칙과 다른 수정` | `규칙 예외 수정` |
| `recommendedLabel` | `권하는 선택지` | `권장 선택지` |
| `standingLabel` | `답하기 전까지 유지되는 선택지` | `미답변 시 적용되는 선택지` |
| `editsLabel` | `코드를 고침` | `코드 수정` |
| `departureStatusLabel` | `규칙과 다른 수정 검토` | `규칙 예외 검토` |
| `answeredLabel` | `고른 선택지` | `답변한 선택지` |
| `answeredOnLabel` | `답한 때` | `답변 시각` |
| `questionStatus.open` | `답하지 않음` | `미답변` |
| `questionStatus.answered` | `답함` | `답변함` |
| `departureStatus.accepted` | `받아들임` | `수락함` |
| `departuresLabel` | `명문화된 규칙과 다른 수정` | `규칙 예외 수정` |
| `shortPlaces.left` | `그대로 둔 지적 사항 목록에 있음` | `처음에 그대로 둔 지적 사항 목록에 있음` |
| `otherNeedsLabel` | `사람이 할 일이 있는 다른 지적 사항` | `엔지니어가 할 일이 있는 다른 지적 사항` |
| `looksHeading` | `### 사람이 살펴볼 곳` | `### 엔지니어가 살펴볼 곳` |
| `looksNotice` | `이 절의 항목을 기다리는 것은 없으며, 답하는 명령도 없습니다.` | `이 절의 항목을 기다리는 것은 없으며, 답변하는 명령도 없습니다.` |
| `diagram.decider` | `결정 작업자가 고칠지, 물을지, 그대로 둘지 정합니다` | `결정 작업자가 수정할지, 질문할지, 그대로 둘지 정합니다` |
| `diagram.answer` | `리뷰를 실행한 사람이 질문에 답합니다` | `리뷰를 실행한 사람이 질문에 답변합니다` |
| `needMeanings.waiting` | `사람이 할 일이 있는 지적 사항입니다.` | `엔지니어가 할 일이 있는 지적 사항입니다.` |
| `findingsArea` | `deep-review가 고치거나 묻는 major 지적 사항` | `deep-review가 수정하거나 질문하는 major 지적 사항` |
| `noMajor` | `고치거나 물을 major 지적 사항은 없습니다.` | `수정하거나 질문할 major 지적 사항은 없습니다.` |
| `decisionValues.fix` | `고칠 것` | `수정 필요` |
| `decisionValues.fix-against-rule` | `명문화된 규칙과 다르게 고칠 것` | `수정 필요, 규칙 예외` |
| `decisionValues.ask` | `작성자에게 물음` | `질문` |
| `decisionValues.leave` | `그대로 둠` | `수정 불필요` |
| `statusValues.question` | `물음` | `질문` |
| `statusValues.fixed` | `고침` | `수정됨` |
| `statusValues.fixed-against-rule` | `명문화된 규칙과 다르게 고침` | `수정됨, 규칙 예외` |
| `statusValues.not-fixed` | `고치지 못함` | `수정하지 못함` |
| `statusValues.planned` | `고칠 예정` | `수정 예정` |
| `statusValues.planned-against-rule` | `명문화된 규칙과 다르게 고칠 예정` | `수정 예정, 규칙 예외` |
| `departureLabel` | `**명문화된 규칙과 다른 수정.**` | `**규칙 예외 수정.**` |
| `acceptLabel` | `받아들이는 명령` | `수락하는 명령` |
| `optionColumns.means` | `뜻` | `의미` |
| `optionColumns.cost` | `대가` | `비용` |
| `costLabel` | `대가` | `비용` |
| `optionColumns.rule` | `그 뒤로 따를 규칙` | `이후 규칙` |
| `recommendationLabel` | `**deep-review가 권하는 이유.**` | `**deep-review가 권장하는 이유.**` |
| `settleSteps.none` | `실제로 남은 선택이 없음, 고치는 방법이 하나뿐임` | `실제로 남은 선택이 없음, 수정 방법이 하나뿐임` |
| `minorFoldLabels.fix` | `고칠 것` | `수정 필요` |
| `minorFoldLabels.ask` | `물을 것` | `질문` |
| `leftSummary` | `그대로 둔 지적 사항` | `처음에 그대로 둔 지적 사항` |
| `leftWhyLabel` | `**deep-review가 그대로 두는 이유.**` | `**처음에 그대로 둔 이유.**` |
| `missingLabel` | `이 리뷰에 없는 설명 작업자의 답` | `이 리뷰에 없는 설명 작업자의 답변` |
| `writerParts.left` | `그대로 둔 지적 사항` | `처음에 그대로 둔 지적 사항` |
| `answeredAfterLabel` | `설명 작업자가 쓴 뒤에 답한 것` | `설명 작업자가 쓴 뒤에 답변한 것` |
| `leftOutLabels.left` | `적지 않은 그대로 둔 지적 사항` | `처음에 그대로 둔 지적 사항 중 적지 않은 것` |
| `approvalFindingsRows.clean` | `고치거나 물을 지적 사항` | `수정하거나 질문할 지적 사항` |
| `approvalFindingsRows.minor-ok` | `고치거나 물을 critical 또는 major 지적 사항` | `수정하거나 질문할 critical 또는 major 지적 사항` |
| `answersUsedLabel` | `조건이 쓴 답` | `조건이 쓴 답변` |
| `optionValues.keeps` | `코드를 그대로 둠` | `코드 변경 없음` |
| `optionValues.edits` | `코드를 고침` | `코드 수정` |
| `otherAnswersLabel` | `그 밖의 답` | `그 밖의 답변` |
| `notUsedLabels.left` | `그대로 둔 지적 사항` | `결정 작업자가 그대로 두기로 한 지적 사항` |
| `findingsReasonLabels.clean` | `고치거나 물을 지적 사항` | `수정하거나 질문할 지적 사항` |
| `findingsReasonLabels.minor-ok` | `고치거나 물을 critical 또는 major 지적 사항` | `수정하거나 질문할 critical 또는 major 지적 사항` |

Table 3. The short Korean values that change.

The heading and the reason name the original decision, because an origin correction can restore a required fix in the same list (PD15). The list includes findings that a setting left there. The approval block counts only decisions of `leave` under `notUsedLabels.left`. It names the decider so readers can tell the counts apart.

21 longer Korean sentences change as follows. The list gives the words and the keys:

- `답` becomes `답변`, as a noun and as a verb. The keys are `nextNotices.to-come`, the 2 entries of `bodyAnswerNotices`, `lateMajorLabel`, `areaDiagramsCut`, `diagramBroken`, `diagramNamesIds`, `lateAnswerSettingNotice`, `leftOutMore`, `coreDiagramCut`, `findingDiagramCut`, `floorNotice` and `commentFactsNotice`.
- `고칠지` and `물을지` become `수정할지` and `질문할지`: `rolesNotice` and `rolesNoticeOlder`.
- `고치거나 물을` becomes `수정하거나 질문할`: `noMajorDecided` and the 2 entries of `policyMeanings`.
- `그대로 둔` becomes `처음에 그대로 둔` in `leftOutMore`. `leftCut` reads `GitHub가 받는 길이에 맞추느라 처음에 그대로 둔 지적 사항들은 여기에 적지 않았습니다. 실행 보고서에 모두 있습니다.`
- `사람을 기다리는 것` becomes `엔지니어를 기다리는 것`: `floorNotice`.
- `needMeanings.answer` becomes `미답변 질문입니다. 리뷰를 실행한 사람이 "엔지니어가 할 일"의 명령으로 답변합니다.`
- `needMeanings.accept-or-reject` becomes `규칙 예외 수정을 아직 아무도 검토하지 않았습니다. 리뷰를 실행한 사람이 같은 명령으로 수락하거나 거부합니다.`

These Korean values keep their words. The words `답글` and `응답` keep `답`. `statusValues.left` stays `그대로 둠`. Each sentence of the body that says `사람` keeps that word, apart from `floorNotice`. `answerNotices` and `departureNotices` hold words of before this change too, and they leave the table (D13).

The Korean text of the second line is not a translation word for word. The entries `accepted` and `rejected` do not repeat "against a written rule", because the first line gives `규칙 예외` as a value.

## Technical Decisions

### TD1: The key of the sentence is beside `needOf`, and the sentence is in the words

`needLineOf` and `needKeyOf` are in `pull-request-view.ts`, beside `needOf`. The view module holds each predicate of a finding, and the form module only renders. The 13 fixed notices are entries of `PullRequestWords`, as each fixed notice of the form is. So a new language is one more table of strings, and no code holds an English word.

The design rejected a table with the pair of the need and the reason as its key. That table has 45 cells, and most of them can never occur. A key of 13 values has one entry for each state that can occur.

### TD2: The form reads no new field of the view

Each new line reads what `FindingView` already holds. That is the demand in both views, the question with its answer, and the departure with its review. It is also the status, the placement and the entry of the ranking. So `formViewOf` and the fold of the review do not change, and an older run renders in the new form with no migration.

### TD3: No new piece of the fit

The order of the fit names a piece by a kind and a finding. This design adds no kind. The new fold of the reason for a `PLAUSIBLE` verdict is part of the text of a finding, as the paragraph was before this change. It leaves with the text, in the shortest form of a comment and in the step `text` of the body. So `pull-request-fit.ts` does not change, and the type `CommentLeftOut` does not change.

### TD4: The heading of a block holds the first line as plain text

A Markdown heading is bold on GitHub. So `inFullBlock` uses the `heading` form of `firstLine`, which supplies `#### ` without bold marks. A code span in the title stays a code span. The index links to the `a` element above the heading, as before this change. So the length of the heading changes no link.

### TD5: The fixed notice of the second line does not depend on the state of the fix pass

The earlier notices had 2 wordings. One was for a run whose fix pass is to come, and one was for a run that continued into its fix pass. The entries of Table 2 are true in both states, because no entry names the fix pass. The entry `fix` says that the branch does not change by itself. That is true before the fix pass, and it is true after it, because a person must push each commit that the fix pass makes. The body keeps the 2 wordings in its notices of what happens next and of how to answer.

## The ledger and the calls to GitHub

The design checked `src/review/publish.ts`, `src/checkpoint/events.ts` and `src/review/markers.ts`.

The event `publish.prepared` records the marker, the target, the commit and a reference to the frozen text of the post. It also records the place of each finding with its reason, and the count of secrets. The event `publish.posted` records the review and the comment of each finding. `publish` matches a posted comment to its finding by the marker on the last line of the comment. No schema of an event names a label, a heading, a line or a fold of a comment.

So this change needs no new version of an event, no change of the DDL and no new golden fixture. The marker and the line of the id stay the last 2 lines of a comment. The payload of each call to GitHub keeps its shape: a body, and for each comment a path, a line and a text. This change does not require the contract test of resumable runs. It changes nothing in how the engine stops, resumes, launches a child or appends to the ledger.

## Compatibility

A run that an older engine recorded renders in the new form, because the form reads only the fold of the run (TD2). A run with no writer's text gives the need on the second line, before the recorded words of the ranking (D4, D11).

A posted review keeps its form and its Korean words (D14). If an older engine stopped after it recorded `publish.prepared`, `publish` first looks for the marker on GitHub. If it finds the review, it records the post and posts nothing. If it finds no review, it records `publish.dropped` and checks again that it can post. If the checks pass, it renders the new form and records a new preparation with the next serial before it posts. The frozen text of the first preparation stays on the record.

A reader or a script that looks for `**Finding <n>**` at the start of a comment finds a longer first line. The line `<sub>Finding: ...</sub>` and the marker do not change, and they are what identifies a comment.

## Test Strategy

### T1: Unit tests of each part of the text of a finding

The tests of `test/review/pull-request-form.test.ts` and its neighbor files render fixtures and compare lines. Each of these cases gets an assertion on the whole text of the comment, in English:

- a minor fix with a `CONFIRMED` verdict, on an added line and on a line that the pull request did not change
- a critical or major fix with cases, and one with no cases
- a fix with a `PLAUSIBLE` verdict and a text of the writer
- a fix with a `PLAUSIBLE` verdict and recorded words of the verifier
- a fix with a `PLAUSIBLE` verdict of an older run, and one that is `unverified`
- a fix against a written rule: not reviewed, accepted and rejected
- a fix with a choice that no one settled
- an accepted departure and a rejected departure, each with a choice that no one settled
- a question: open, answered with an option that edits, answered with an option that keeps, and answered with no option
- a question that the writer did not restate
- a finding that the writer did not explain
- a fix that a setting leaves after an origin that a person recorded late
- a question that the same change leaves, with and without the writer's action.

For the last case, check that the action and answer command are absent and the recorded question and options stay when the record fits. Check the shortest body separately for an open question. It keeps the general instructions and omits the item.

The tests also render each case as a block under "Findings outside the diff". They assert the heading, the line of the place and the notice of how to answer. Without a title, check that the need precedes the ranking in the comment, the full block and both lists.

### T2: Tests of `needLineOf`

One test for each of the 13 rows of Table 1 gives a fixture and compares the key. One test reads each finding of each fixture of the tests. It checks the result of `needLineOf` against `needOf`. Each need other than `nothing` gives the key of that need. The compiler checks that the final `switch` names each of the 9 reasons.

For each reviewed departure with an open choice, check that row 4 wins. The second line gives the result just before the time. A rejection says that the fix follows the rule. Test both languages, the full and shortest comment and the blocks of the body. Check that no command asks for the review again. Without the choice, check that rows 8 and 9 give the result only in the notice.

### T3: Tests of the cards

One test renders each question of T1. It asserts that each card holds its 3 texts whole, its number, and its marks in the order of the requirements. One test gives a question with 4 options of 400 characters for each text, and it asserts that each text is whole. One test gives a text of an option with a line break, and it asserts that the list item stays one item.

### T4: Tests of the words

The tests of the words assert that the Korean table has each key of the English table, which the compiler also checks. One test asserts that each of the 2 notices of how to answer quotes the words of `needsHeading` of its language. One test asserts that no entry of this design holds a placeholder of a value, so no code joins a value into a sentence.

Render each case of T1 in Korean. Check the values without labels on the first line, the need and its facts on the second line, and the place and verdict separately. Count the labels of the form alone. The text of a worker, the record of a choice and the notice of a setting have no such limit. For a superseded finding, check the need, the reason and the reference to the other finding (R15).

One test asserts the Korean value of each key of Table 3. One test allows `답` in `답변`, `답글` and `응답`. It also allows `댓글을 답니다` in `noCommentNotice` alone. That verb means to post a comment. One test asserts that no entry of `needSentences` holds the words "fix pass" or `수정 단계`, and that `recordNotice` does not hold them.

Check that the Korean label of the cost is `비용` on the card and in the record of the option. Update the Korean assertions in `pull-request-words.test.ts`, `pull-request-form.test.ts`, `pull-request-core.test.ts` and `pull-request-responses.test.ts`. Check the other tests for the old first line and for keys that D13 removes, including `answerNotices` in `pull-request-needs.test.ts`.

### T5: Tests of the shortest form and of the fit

The tests of `test/review/pull-request-fit.test.ts` and `pull-request-left-out.test.ts` keep their cases. One case gets new expected lines. A comment whose text does not fit renders the first line with no title, the second line and the line of the verdict. The notice with the command follows. One test asserts that the shortest form is under the limit for a finding whose title and texts are each at their largest size.

### T6: Tests of the 2 folded lists

One test asserts that each fold of a list starts with `noCommentNotice`, and that a list with each finding left out does not show it. One test for each reason of a finding left as is asserts the first 2 lines of its block. One more test gives a finding that needs a new review. Check that a finding with no location in each list gives the note of R4 and no link.

Use a folded history for each of `leave` and `follow-up`. Start with an existing defect, then record `introduced` or `worsened` for it. Check the same list, anchor and absence of a line comment before and after the change. After the correction, check the need and the link from "What needs a person" against the block.

Test a question and a departure with and without a text of the writer for the list. Check the recorded question, the cards and marks or the rule, source, fact and complete approach. Check the exact commands and the notice for a block in both languages. Before the correction, the setting still applies and no command asks for an answer. After an answer, check the chosen option or the review result and the absence of an answer command.

Check the full approach of an ordinary fix, with and without the writer's text. For a restored `PLAUSIBLE` question, check the kind and the verifier's own words before and after an answer.

Make the record too long, then the entire block. Check that the first cut keeps the details without duplicate options or approaches. When the block leaves, check the notice and the reference to the report instead of a link to a missing anchor.

### T7: The recorded runs

The acceptance renders the 6 recorded runs with the new renderer and measures M1 to M5 of the requirements on the 111 comments. The measure of unfolded characters is the function of the tests that the review body's change added (`test/helpers/unfolded.ts`). Compare each English body with the body of `main` before either renderer removes pieces to fit. Only the blocks of R12 and R13 and the 2 list notices differ.

Also render each body with the limit in effect. The bodies of #140 and #156 already omit pieces to fit. A change of length can move the point at which the body fits, even with the same order. Record and explain each difference in the pieces that the renderer omits. Check the links, counts and notices against the pieces that remain.

The acceptance renders the Korean body and the Korean comments of one recorded run of a Korean review with the new table of words. Compare the Korean bodies the same way. Check the wording against D13 and D14 and the form against the requirements. The author keeps the records of the runs outside the repository, so this part is not a test of CI. The numbers go into the section "Verification".

### T8: The acceptance runs

R17 of the requirements gives the steps. A script renders the 5 questions of R17 with the new renderer. It posts them as one review on a pull request of a test repository. The record of the read in the split view and the 6 checks of the real review go into the section "Verification".

### T9: The checks of the repository

`npm run check` passes at each commit of the series. `npm run verify` passes at the head, after `npm run build`, because the engine bundle under `dist/` holds the form. The README change is its own commit. The tests of `publish` in `test/review/publish.test.ts` cover both results of the search for a marker after a stop. Check that a new preparation uses the new form and that a review already on GitHub gets no second post.

## Risks

### TR1: A bold line that ends with a code span or with punctuation

The first line is one bold run that holds a text of the writer. Markdown closes a bold run only when the closing marks follow a character that is not a space. A title that ends with a space, or a title that holds 2 asterisks, can break the run. The form already cleans a text of the writer before it writes it, and the title is a bold line today. T1 covers a final code span, a final closing parenthesis and a Korean title. The tests of headings also cover final hashes and runs of 1 to 4 backslashes.

### TR2: A list item that holds a text of a worker

An item of a card holds a text of the writer or recorded words of the decider. A line break in such a text can end the item. A list mark at the start of a line can start a new list. The form makes one line of each such text before it writes it (D6). T3 gives a text with a line break.

### TR3: The list can omit what a person needs to answer

A setting leaves an existing defect. A person then records that this change introduced it. In `brief.ts`, `questionsOf` and `departuresOf` read the current demand. The brief gives the question or departure again, and `formViewOf` reads it. So `needOf` already gives the correct need.

The place still follows the demand as decided. Before this change, `leftBlock` can give only the verifier's choices in place of the decision when the writer gave no text for the list. A question then lacks the options, and a departure lacks the source and the fact against the rule. D11 keeps those details in the block even without a separate record. T6 tests the return of a question, a departure and an ordinary fix. T1 tests the reverse change for a question.

### TR4: A fixture of the tests that asserts the form of before this change

Many tests of the form compare whole lines of a comment. Each such assertion changes. The risk is a wrong expected value that a person copies from the new output with no read. The 7 examples of the requirements are the reference. T1 holds one fixture for each example, and its expected text comes from the requirements and not from the output.

### TR5: A Korean value that the design did not list

D14 lists the Korean values that hold a word of before this change. The list comes from a search of the Korean table for the words of R15, and a search can miss a form of a verb. The test of T4 on `답` finds each such value for that word. For the other words, the review of the Korean body in the acceptance is the check (R17 of the requirements).

## Open Questions

No question is open. On 2026-12-15 the author answered the 3 questions of the requirements, and each answer is a product decision there. `leftBlock` writes the first lines (PD12, D11). `unconfirmedReason` folds the reason for a fix or question in a comment or full block (PD13, D9). One function, `optionsCards`, writes the options (PD6, D6). The author also decided the fixed notice of a fix (PD14, Table 2) and the Korean words (PD15, D14).

D2 also keeps the result of a reviewed departure beside its time when a choice remains (PD16). D11 gives the details of a question or fix that returns in its original list (PD17).

## Verification

### VR1: The checks of the repository

Before the implementation, 4,716 tests passed and 13 were skipped. After the change to the form and again after the README change, 4,825 passed and 13 were skipped. A further test puts a code fence at the start of the reason for a verdict. The form escapes the fence so that the reason cannot hide the end of the fold.

At the end of the implementation, `npm run check` passed twice. Of 4,839 tests in 730 suites, 4,826 passed, 13 were skipped and none failed. After the build, `npm run verify` matched all 47 files of the Claude Code plugin and all 51 of the Codex plugin. The change adds no event or event version and changes no schema of the ledger.

After the fixes from the review, 248 tests of the line comments, form, length limit, needs and responses passed. They include a rejection with a choice still open, in both languages. Another 36 tests of the approval block and the words passed. A test with a setting and a decision of `leave` checks the 2 different counts. It also checks the reason that the writer gave before a correction brought the fix back.

After the English review, the type check and lint passed at each of the 12 commits from the fix pass. A further change distinguished the Korean approval count from the list and the earlier reason from the current need. At that point, `npm run check` passed twice. Of 4,849 tests in 731 suites, 4,836 passed, 13 were skipped and none failed. Both plugins matched the build. All 9 [checks on the pull request](https://github.com/josephjang/deep-review/actions/runs/49579532940) passed, including the contract on Linux, Windows and macOS.

After the Korean preview, all 313 tests in the 9 files selected for the fixes passed. The full `npm run check` ran 4,862 tests in 731 suites. Of these, 4,849 passed, 13 were skipped and none failed. `npm run verify` matched all 47 Claude Code files and 51 Codex files.

### VR2: The 111 line comments

The author keeps the records and the renders outside the repository. The English runs on #140, #144, #149, #150, #156 and #161 gave 25, 16, 6, 21, 34 and 9 comments. Each comment kept its finding, file and line. Each text matched the result of the prototype on the old text, including the folds. No comment lost a piece to the length limit.

All 111 decisions ended within 47 characters (M1). The median fell from 216 to 24. The original figures in the introduction count through the punctuation, including any verdict marks before the closing parenthesis. That median fell from 217 to 25. The second line ended at 195 to 395 characters, with a median of 324.

The offsets in unfolded text matched Table 4 (M2). The median for a fix with a `PLAUSIBLE` verdict fell from 1,142 to 963, below the target of 1,000. For a fix with a `CONFIRMED` verdict it rose from 870 to 971. The 4 questions moved from 1,066, 1,744, 1,514 and 1,727 to 876, 1,172, 1,038 and 1,497. The command of the open question moved from 3,133 to 2,724.

The lengths matched Table 5 (M3). The median of the unfolded lengths fell from 1,516 to 1,371. Counting a link by its text, the median change was -189 for fixes with a `PLAUSIBLE` verdict and -395 for questions. The largest median increase was 152 for critical or major findings, within the limit of 160. The median length with folds rose from 3,240 to 3,299.

Each question gave the recommendation in one mark and the writer's reason (M4). The open question pointed to the one set of instructions in the body. The comparison of the pieces found no loss beyond the exceptions of M5.

### VR3: The bodies and the Korean review

Before the length limit, the only English changes were in the blocks of R12 and R13 and the notices of the lists. Two blocks named the fix that removes the finding and linked to it. One block named the absence of a place in the repository. The prototype missed these 3 details. All links to anchors in the bodies had targets, and each list gave its count and notice.

The full body of #140 grew from 70,634 to 72,076 characters. To fit, both forms left out the common explanation and the reasons for the risk grade. The new form left out 9 recorded decisions in place of 7. Findings 6 and 7 kept their blocks with the command to print each record. The notice counted all 9 omissions. The body then took 59,594 characters.

The full body of #156 grew from 62,568 to 63,570 characters. Both forms left out only the common explanation and the reasons for the risk grade. The new body then took 57,424 characters. The other 4 English bodies fit in full.

The Korean run on #162 gave 11 comments and a body of 39,260 characters. All fit in full. After the review, the heading of the list and the 8 labels of the reasons changed to name the original decision. The rest matched the earlier render, including all 11 comments. The check covered all 26 rows of D13 and 65 short values of D14. T4 allows the verb in the list notice so the test keeps the words of D13.

### VR4: The 5 questions in GitHub's split view

The [test review](https://github.com/deep-review/linkding/pull/11#pullrequestreview-6352914059) put each question on a separate line. The first 4 were the recorded questions of R17, in that order. The fifth had 4 options and 400 characters in each of the 3 fields of each option. The author read all 5 at both widths and reported no problem. The table gives the lines of the longest item for each question in the split view.

| Window in pixels | Comment box in pixels | First | Second | Third | Fourth | Fifth |
|---|---|---|---|---|---|---|
| 1,280 | 578.5 | 3 | 3 | 2 | 3 | 6 |
| 1,024 | 450.5 | 4 | 4 | 3 | 4 | 8 |

No option needed a horizontal scroll. The longest item of a recorded question took 4 lines, within the target of 12. The command for the open question stayed on one line of Markdown and wrapped in the narrower window. After the review fixes, all 5 texts still matched the post.

### VR5: The English review of this change

The [English review](https://github.com/josephjang/deep-review/pull/167#pullrequestreview-6353791226) was run `6e377bca-6902-4886-8bc9-b202252a4f99`. The author accepted the 2 departures in PD15 and PD16. The preview and the post agreed on the body and all 9 line comments, including their places. A second request to publish found the existing review. The same run then made all 9 fixes. It left 4 findings outside this change as they were.

The writer made a tool call outside its allowed set on both attempts. The review omitted 17 parts of the explanation. The author noticed the missing titles. All 9 comments used the recorded summary after the first 2 lines, with the place before the summary in finding 7. This run did not test a writer's title on GitHub. Codex reported no price or token count for the run.

The author asked the driver to finish the English read. The driver opened the review on GitHub, including the comments in Files changed. All 9 openings agreed with the summary on severity, decision and need. Findings 2 and 3 also matched the result and time of acceptance in the body. All 10 folds in the comments and 6 in the body opened and held what their titles named.

Finding 9 showed `PLAUSIBLE` on the first line. The title of the reason named a choice that remains. The list of 4 findings left as is started with the notice that none had a line comment. This review had no question, no finding outside the diff and no list for a later change. The test review covered open questions on GitHub.

### VR6: What readers found in a single finding

Each of 14 new Codex sessions read 1 text and the 5 questions of M6. The model was `gpt-6.3-astra` at medium effort. Each session took one turn and made no tool call. Each language used the 6 line comments of E1 to E6 and the block outside the diff of E7. The Korean texts used Korean labels and notices with the original English explanations.

Each language had 29 questions to score. Only E3 had an open question, so only its 2 readers needed to answer question 4. Both readers identified option 1 as the recommendation and option 2 as the default. Both gave the command and named the section of the body with instructions.

Two independent readers checked the answers against the records. They agreed on 57 answers. In Korean E6, the reader said in answer 1 that deep-review had decided to fix the finding. In answer 2 it said that the engineer had no decision to make and named the people who can apply the fix.

One reviewer looked for the reason again in answer 2. The other read the 2 answers together. The author counted the answer as correct because the reader distinguished the decision from the work of applying it. All 58 answers met the target, 29 in each language.

The table records the places that support each answer, including details that the reader added. "First" means the first 2 lines. "Below" means the rest in view. "Fold" means the content of a fold. In E6 the Korean reader cited the visible order of the sort. The fold also spells out the order within one run.

| Text | Decision | Need and reason | Action | Open question | Verdict and method |
|---|---|---|---|---|---|
| English E1 | First | First | Below | Does not apply | Below |
| English E2 | First | First | Below | Does not apply | Below and fold |
| English E3 | First | First and below | Below | Below | Below |
| English E4 | First | First | First and below | Does not apply | Below and fold |
| English E5 | First | First | Below | Does not apply | Below |
| English E6 | First | First | Below | Does not apply | Below and fold |
| English E7 | First | First | Below | Does not apply | Below |
| Korean E1 | First | First | Below and fold | Does not apply | Below |
| Korean E2 | First | First | Below and fold | Does not apply | Below and fold |
| Korean E3 | First and fold | First and below | Below | Below | Below |
| Korean E4 | First and fold | First | First and below | Does not apply | Below and fold |
| Korean E5 | First | First | Below and fold | Does not apply | Below |
| Korean E6 | First | First | Below and fold | Does not apply | Below and fold |
| Korean E7 | First | First | Below | Does not apply | Below |

The first session finished before a warning about an experimental feature stopped the check of its output. The check kept the first answer and continued with the other 13 texts. No session ran twice. The 14 readings used 134,972 input tokens, including 74,368 cached tokens, and 2,572 output tokens. Codex reported no price. The author keeps the session IDs, inputs and answers outside the repository.

### VR7: The Korean preview of this change

Codex reviewed the same pull request in Korean in run `530c9521-a304-42c5-a7e0-56adc05f4f1e`. It read 19 files after the English fixes. The review took 32 minutes and 42 seconds. It rated the risk medium and kept 14 minor findings, 9 with a confirmed verdict and 5 with a plausible verdict. It proposed 9 fixes, including 2 departures, and left 5 findings as they were. It asked no question.

The review, the report and `publish --dry-run` all succeeded. The preview gave a body of 22,347 characters and 8 line comments. No piece left the body to fit. The writer again made a tool call outside its allowed set on both attempts. The preview lacked 17 parts of the explanation and used Korean notices with the workers' original English text. Codex reported no price or token count for this review.

The author delegated the reading of the Korean preview to the driver, who checked it in a local browser. All 8 comments agreed with the body on the decision, need and summary. All 16 folds opened. The links to finding 14 led to the heading outside the diff. Its first line gave `PLAUSIBLE` and the fold title named the remaining choice. The list of 5 findings started with the notice that none had a line comment.

The preview held no question and no list for a later change. The review stayed local. It posted nothing and made no fixes. The author keeps the full preview and the records of the run outside the repository.

The author declined the change to the Korean status table in finding 5. The column `수정 불필요` still counts findings by the original decision. A reader must read the count in parentheses to see how many repairs the review put off. The author accepted finding 6 and the longer list it can produce (R13, D11).

### VR8: The corrections after the Korean preview

The driver made the 8 approved changes directly and left the Korean run unchanged. The tests covered both lists in both languages, with and without the writer's text. A restored fix gave its full approach once. A restored question kept the verifier's reason after an answer, even when the decision record no longer fit. A separate test kept the original count of 2 deferred repairs after a correction brought one back.

The driver rendered copies of both runs of this pull request without starting a model. The Korean preview matched byte for byte. All 9 English comments matched the post. Only 4 labels in the body changed to name the original reason for leaving the finding. The body grew from 21,075 to 21,111 characters.

In the 6 earlier English runs, the same label changed in 34 places. No other text or omission changed from the preceding check. VR3 gives the final counts. All 111 English comments, the Korean body and its 11 comments, the 5 posted questions and the 14 reader inputs still matched.
