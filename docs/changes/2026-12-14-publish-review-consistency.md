# Change Proposal: Consistency and accuracy fixes for the review on a pull request

## Summary

`deep-review publish` renders a pull request review body and inline comments from the run's ledger and the writer's explanation (`src/review/pull-request-form.ts`). The report [Readability and noise in `deep-review publish` reviews](../reports/2026-12-14-publish-review-readability.md) separated three tracks of work. Track 0 collects six objective consistency and accuracy defects in the rendered review where the review contradicts itself, marks answered work as still open, collides labels across distinct concepts or defines terminology the pull request review never shows.

None of these defects require changing the ledger schema, the worker prompts, the GitHub API flow or the overall section order of the body. Each is a defect inside the pure pull request renderer (`src/review/pull-request-form.ts`, `src/review/pull-request-view.ts`, `src/review/pull-request-fit.ts` and `src/review/pull-request-words.ts`) and can land safely before the larger layout and workflow changes of Track 1 and Track 2.

After this change, a review posted after a late origin judgment or a recorded answer gives next-step guidance consistent with the run's current demand and surfaces late demand changes in the summary and major-findings sections; answered questions and reviewed departures never render as open or print answer commands; finding status, question status and departure review carry distinct labels; Korean decision labels no longer share past-tense wording with applied fixes; the code-references heading is accurate for both head and merge-base links; the `severityValues` glossary moves out of the posted review while staying in the run report; and critical findings are visible in `The major findings` with consistent `Critical or major` labels in the trust table.

## Problem

### Late origin judgments make the review body contradict itself

Under [R2 of what a review asks](2026-12-06-what-a-review-asks.requirements.md#r2-code-computes-the-demand-from-the-record), placement and the writer's texts follow the demand as decided (`decided`), while approval (`src/review/approval.ts`) reads the demand as it stands (`current`). However, `summaryFacts` (`src/review/pull-request-form.ts`) and `areasSection` also read `decided` to produce present-tense action instructions. When a person records `deep-review answer --finding <n> --origin introduced` on a finding that a `follow-up` setting originally left, the same review body prints `Approval: not given. Policy: clean. Not met: findings to fix or to ask: 1 (the policy requires none).`, followed by `deep-review asks for no change, so nothing on this branch needs to change.` and `No major finding asks for a fix or a question.`, while the newly required finding stays hidden inside the folded `For a later change` section. In the reverse direction (recording `existing` on a finding originally decided `fix`), the review approves the pull request while `Summary` still tells the runner to apply fixes with `--fix`. When a recorded origin contradicts an `outside-change-not-regression` decision (R20 of what a review asks), approval is refused, yet `summaryFacts` still treats the finding as asking for nothing.

### Answered questions and reviewed departures still render as open

`questionBlocks` already guards its answer command with `openQuestion(finding)`, but three other places ignore whether an item is still open. `departureBlocks` prints `departureNotices` and both `Command to accept` and `Command to reject` even after a departure has been accepted or rejected. `minorSection` lists every minor finding with a non-null `question` or `departure` under `Need a person`, including answered ones. `needsSection` passes `questions.length > 0` and `departures.length > 0` to `answerLine`, so if one question stays open while all departures are reviewed, `With one of:` still prints `--accept` and `--reject`.

### Shared and inaccurate labels obscure what a finding means

Three separate concepts share `statusLabel` (`Status` in English, `상태` in Korean): a finding's post-answer status in `findingFacts`, whether a question is answered in `questionFacts` and whether a departure has been reviewed in `departureFacts`. A single answered question comment therefore prints both `Decision: ask the author. Status: to fix.` and `Recommended option: 2. Status: answered.`, and `Status: stands.` (`상태: 유지됨.`) reads as ambiguous between unreviewed and accepted. In Korean, `decisionValues.fix` (`고침`) and `decisionValues['fix-against-rule']` (`명문화된 규칙과 다르게 고침`) are identical to `statusValues.fixed` and `statusValues['fixed-against-rule']`, making a planned fix read as already applied. Finally, `codeLines` places removed-line links labeled `At the merge base` under the heading `Code at the reviewed head`.

### The posted review defines unused severity axes and hides critical severity in areas

[PD17 of the severity rubric](2026-11-05-severity-rubric.md#pd17-the-values-are-named-in-plain-words-and-defined-where-a-reader-meets-them) added `severityValues` to both the run report and the posted review's `How the review worked` section because each finding's `reason` names `effect`, `reach` and `recovery`. The run report prints `reason` whole, so readers meet those ten values there. The posted pull request review never prints `reason`, so `howSection` spends roughly 600 characters on every review defining `loss`, `wrong`, `costly`, `none`, `always`, `common`, `rare`, `self-fixed`, `needs-fix` and `unnoticed` that never appear anywhere on the pull request. Meanwhile, `summaryFacts` splits `Critical` and `Major` into separate columns while `trustTables` labels `critical + major` as `Of them major`, and `areasSection` groups critical and major findings together without printing severity on each finding's line.

## Goals

Every factual statement, label, count and action instruction in a posted pull request review is internally consistent with the run's current record, never marks already-answered work as open, never collides labels across distinct concepts or tenses, and never defines rubric terms that the posted review does not show. The ledger schema, worker prompts, placement rules, section order and the local run report's content stay unchanged.

## Non-Goals

### NG1: Layout reorganization, top status table and folding static sections

Reordering the body sections, adding a top status table, condensing `What this change does`, folding `How the review worked` and `How far to trust`, adding a heading for `inFullSection` and redesigning inline comments belong to Track 1 of [the readability report](../reports/2026-12-14-publish-review-readability.md) and will be proposed separately.

### NG2: Prompt length guides, minor inline thread policy and thread lifecycle

Changing `roles/fragments/writer-explanation.md`, suppressing inline threads for minor findings, linking `Finding N` directly to GitHub review threads and resolving threads automatically belong to Track 2 of the report.

### NG3: Moving findings after the writer runs

A late `origin` or `answer` still does not move a finding between inline comments, the body, `For a later change` and `The findings left as is`, and still launches no worker. [R2 of what a review asks](2026-12-06-what-a-review-asks.requirements.md#r2-code-computes-the-demand-from-the-record) stays intact.

### NG4: Broad Korean terminology cleanup

Unifying Korean worker role names and rewriting literal translations (`닿음`, `빠진 곳`, `함께 붙일 것 중 하나`) belong to Track 1. This change updates or adds only the Korean strings directly required by Track 0 (R1's current-demand, contradicted-origin and late-major strings, the three `Status` labels, the `고침` tense collision, the `codeLabel` heading and the `Critical or major` trust column labels).

### NG5: Changing the local run report or JSON form

`src/review/report.ts` keeps printing `finding.reason` and the `severityValues` paragraph that defines its ten values, and `report --json` does not change version or shape.

## Requirements

### R1: Post-time demand governs next-step guidance and surfaces late demand changes

The summary table in `summaryFacts` (which takes `view: Page` so it can build truncation-aware `findingRefs` links and read `view.leftOut.floor`) keeps counting findings by `decided` demand so it remains consistent with the writer's summary paragraph directly above it ([R6 of the review in the writer's words](2026-11-12-review-in-the-writers-words.requirements.md#r6-the-writer-writes-only-what-is-settled-when-it-runs)). Whenever at least one finding satisfies `finding.demand.current.kind !== finding.demand.decided.kind || lateChangeOf(view, finding) !== null`, `summaryFacts` renders one labeled facts line directly below the summary table showing the current counts using the shared predicates `editsNow`, `openQuestion` and `contradictedNow`: findings to fix now (`editsNow`: `kind === 'edit' && reason !== 'removed-by-fix'`), open questions (`openQuestion`, equivalent to `kind === 'answer'`) and findings needing a new review (`contradictedNow`: `reason === 'contradicted'`). When `!view.leftOut.floor` and at least one finding has `lateChangeOf(view, finding) !== null`, that line also includes a labeled fact linking those origin-changed findings; when no finding has `lateChangeOf(view, finding) !== null` (for example, an answer-only change) or in `floorBody`, that link fact is omitted so no empty value is printed and `floorBody` stays strictly bounded (RK3). When no finding satisfies the trigger, this line is omitted so an ordinary run is unchanged.

The next-step notice in `summaryFacts` (and `floorBody`) reads `current` demand rather than `decided` demand. If at least one finding has `current` demand `edit` (with `reason !== 'removed-by-fix'`) or `answer`, it shows `nextNotices['to-come']` with `fixCommand` (or `nextNotices.continued` when `fixPass === 'continued'`). If at least one finding has `current.reason === 'contradicted'`, it also shows a fixed notice stating that a recorded origin contradicts the decision on at least one finding and that each such finding receives no fix from the fix pass and needs a new review of the pull request, without naming `--fix` so it neither contradicts the fix command on a mixed read-only run nor violates the no-`--fix` invariant of [R6 of the review of a fix run](2026-11-08-review-of-a-fix-run.requirements.md#r6-the-posted-review-says-that-the-run-went-on-to-fix) when `fixPass === 'continued'`; when no finding asks for an edit or an answer, this notice stands in place of `nextNotices.nothing`. `nextNotices.nothing` is shown only when zero findings have `current` demand `edit` (non-superseded), `answer` or `reason === 'contradicted'`. Legacy pre-decision runs (`review.decisions === null`, where both `decided` and `current` have `reason === 'no-decision'`) therefore keep their existing `nextNotices.nothing` and `words.noMajor` behavior rather than triggering a contradicted-origin notice.

In `areasSection`, compute the late critical or major findings unconditionally via `asksLate`: every finding with `!isMinor(finding) && !acts(finding)` whose `current` demand asks for a fix of its own (`editsNow`), an open question (`openQuestion`), a new review (`contradictedNow`), or an edit through another finding's fix (`current.kind === 'edit' && decided.kind !== 'edit'`, covering a superseded critical or major finding left by a setting when written and brought back late, while leaving already-superseded ordinary findings unchanged and keeping `To fix now` counted by `editsNow` alone). When `majorActing(view).length === 0` and that list is non-empty, the section replaces `words.noMajor` ("No major finding asks for a fix or a question.") with a fixed notice stating that no critical or major finding asked for a fix or a question when the review was written, followed by a labeled fact linking those findings (which reside in `For a later change` or `The findings left as is`). When `majorActing(view).length > 0` and that list is non-empty, `areasSection` appends the same labeled fact after the areas so newly promoted or contradicted critical or major findings are never hidden by unrelated acting major findings. In `leftBlock`, whenever a finding has a decided setting notice (`leftNoticeOf !== null`) and a standing answer of a person (on the finding or on the finding whose fix removes it) lifted that setting (`current.reason !== 'setting'` and `lateChangeOf === null`), `lateAnswerSettingLines` prints a fixed notice (`lateAnswerSettingNotice`) with the answer's timestamp below `settingNoticeLines`, keeping the decided setting notice intact per [R9 of what a review asks](2026-12-06-what-a-review-asks.requirements.md#r9-an-answer-or-a-grade-of-a-person-beats-a-setting). In addition, `findingLine` and each row of the table in `minorSection` append `[words.currentStatusLabel, words.statusValues[finding.finding.status]]` whenever `finding.finding.status !== decidedStatus(finding)`, through the helper `currentStatusFact` that `findingFacts` reads too, so a major finding in `areasSection` or a minor finding in its table demoted by a late origin or a keep-code answer displays `Current status: left as is.` while ordinary runs are unchanged.

Because the summary and `areasSection` link these late critical or major findings, a body too long for GitHub keeps what those links lead to. `fitOrder` (`src/review/pull-request-fit.ts`) keeps each finding for which `asksLate` (`src/review/pull-request-view.ts`) holds, a critical or major finding left as decided whose `current` demand asks for an edit, an open question or a new review, as long as a finding that waits on a person: its recorded decision and its block leave only in the last rows of the order, with those of the findings that wait on a person. This amends [R2 of the review that always posts](2026-11-14-review-that-always-posts.requirements.md#r2-what-does-not-fit-leaves-in-one-order), whose order keeps only a finding that waits on a person that long; the author chose it so that a link from the summary or the major findings still leads to the finding's text.

The table below gives the `PullRequestWords` keys and plain strings added for R1 in English and Korean, keeping every entry a fixed string with no interpolated sentence per [R1 of the review in the writer's words](2026-11-12-review-in-the-writers-words.requirements.md#r1-code-writes-no-sentence-of-the-run).

| Key | English | Korean |
|---|---|---|
| `currentDemandLabels.fixNow` | `To fix now` | `지금 고칠 것` |
| `currentDemandLabels.openQuestions` | `Open questions` | `답하지 않은 질문` |
| `currentDemandLabels.needsNewReview` | `Needs a new review` | `새 리뷰가 필요함` |
| `currentDemandLabels.changedByOrigin` | `Changed by a recorded origin` | `기록된 발생 시점으로 바뀐 지적 사항` |
| `contradictedNextNotice` | `A recorded origin contradicts the decision on at least one finding; each such finding receives no fix from the fix pass and needs a new review of the pull request.` | `기록된 결함 발생 시점이 결정과 맞지 않는 지적 사항이 있습니다. 그런 지적 사항은 수정 단계가 고치지 않으며, 이 풀 리퀘스트를 새로 리뷰해야 합니다.` |
| `noMajorDecided` | `No critical or major finding asked for a fix or a question when this review was written.` | `이 리뷰를 쓸 때 고치거나 물을 critical 또는 major 지적 사항은 없었습니다.` |
| `lateMajorLabel` | `Critical or major findings asking after a recorded answer or origin` | `기록된 답이나 발생 시점으로 새로 요구하는 critical 또는 major 지적 사항` |
| `lateAnswerSettingNotice` | `After the writer wrote this review, a person recorded an answer that lifts the setting above, so what this review asks now follows that answer.` | `설명 모델이 이 리뷰를 쓴 뒤에 사람이 위의 설정을 푸는 답을 기록했습니다. 이제 이 리뷰가 요구하는 것은 그 답을 따릅니다.` |

### R2: Answered questions and reviewed departures never render as open or show answer commands

`departureBlocks` renders `departureNotices` and the `Command to accept` / `Command to reject` facts line only when `openDeparture(finding)` is true, matching how `questionBlocks` already guards its command with `openQuestion(finding)`. Once a departure is accepted or rejected, its block still displays the writer's departure text (or recorded rule) and its reviewed status with timestamp, with no commands.

`minorSection` computes `Need a person` from minor findings satisfying `openQuestion(finding) || openDeparture(finding)`, rather than `finding.question !== null || finding.departure !== null`.

`answerLine` computes `view.findings.some(openQuestion)` and `view.findings.some(openDeparture)` itself and gives no line when neither holds, so `--option <k>` is listed only when an open question exists and `--accept`, `--reject` are listed only when an open departure exists, in `needsSection` and in `floorBody` alike.

### R3: Distinct labels for finding status, question status and departure review

`PullRequestWords` replaces the single `statusLabel` with three distinct labels so no comment or body block reuses one label for different meanings.

| Usage | Label key | English | Korean |
|---|---|---|---|
| Post-answer or late-origin finding state in `findingFacts` | `currentStatusLabel` | `Current status` | `현재 상태` |
| Question answer state in `questionFacts` | `questionStatusLabel` | `Question status` | `질문 상태` |
| Departure review state in `departureFacts` | `departureStatusLabel` | `Departure review` | `규칙과 다른 수정 검토` |

In addition, `departureStatus.stands` changes from `stands` (`유지됨`) to `not reviewed, stands` (`검토 전, 결정대로 진행`) so an unreviewed departure is clearly distinguished from an accepted one.

### R4: Korean decision labels distinguish a planned fix from an applied fix

In the Korean word table (`pull-request-words.ts`), `decisionValues.fix` changes from `고침` to `고칠 것`, and `decisionValues['fix-against-rule']` changes from `명문화된 규칙과 다르게 고침` to `명문화된 규칙과 다르게 고칠 것`. `statusValues.fixed` (`고침`) and `statusValues['fixed-against-rule']` (`명문화된 규칙과 다르게 고침`) stay unchanged, so a planned decision and an applied fix never share the same string.

### R5: The code-references heading is accurate for both head and merge-base links

`codeLabel` changes from `Code at the reviewed head` (`리뷰한 head의 코드`) to `Referenced code` (`근거 코드`) wherever `findingParts` and `leftBlock` render code links. Links to removed lines keep their `At the merge base` (`merge base의 코드`) label, and links to head lines keep their commit-pinned permalinks to the reviewed head.

### R6: Remove `severityValues` from the posted pull request review while preserving it in the run report

`howSection` (`src/review/pull-request-form.ts`) stops appending `words.severityValues`. `severityValues` is removed from `PullRequestWords` in `src/review/pull-request-words.ts`. The English paragraph that defines `effect`, `reach` and `recovery` moves to a dedicated constant used by `src/review/report.ts` (such as in `src/review/report.ts` or `src/review/vocabulary.ts`), so the local run report continues to define the ten values right above the findings whose `reason` fields name them. The existing rubric-sync test continues to verify that the run report's paragraph names the exact ten values of `roles/fragments/phase4-list.md` in order. This amends [PD17 of the severity rubric](2026-11-05-severity-rubric.md#pd17-the-values-are-named-in-plain-words-and-defined-where-a-reader-meets-them) for the posted pull request review only.

### R7: Show severity on each line in `The major findings` and align `Critical or major` trust column labels

`findingLine` (`src/review/pull-request-form.ts`) includes `[words.severityLabel, finding.finding.severity]` as the first fact in its `factsLine`, so every entry in `The major findings` (and any cut minor finding line in `inFullSection`) states whether it is `critical`, `major` or `minor`.

`verdictColumns.major` and `verdictColumns.majorRan` in `pull-request-words.ts` are updated to match the actual counts computed by `reviewCountsOf` (`severity !== 'minor'`, which includes both `critical` and `major`):

| Key | Current English / Korean | New English / Korean |
|---|---|---|
| `verdictColumns.major` | `Of them major` / `그중 major` | `Critical or major` / `그중 critical 또는 major` |
| `verdictColumns.majorRan` | `Of the major, reproduced by running` / `major 중 실행해 재현함` | `Critical or major, reproduced by running` / `critical 또는 major 중 실행해 재현함` |

### R8: Documentation and acceptance gate

`README.md` is updated where it describes `How the review worked` (removing the claim that the posted review defines the three severity values, while keeping that description for the run report), the summary's current-demand handling, the `areas` lines (which now show severity and surface late critical or major findings), the `trust` table columns (`Critical or major`) and reviewed departures (which show accept/reject commands only while unreviewed).

The change is verified by the full test suite (`npm run check`, `npm run verify`) and by real runs (principle 12): an English review of this change's pull request printed with `publish --dry-run` and posted, a Korean dry-run render of the same pull request, and deterministic renders covering a late `origin` change in both directions, a contradicted `origin`, an answered departure, an answered minor question, a `critical` finding and a merge-base case link.

## Metrics

### M1: Contradictory guidance on late-origin and answered runs

Count of rendered reviews (across English and Korean cases of bidirectional late origins, contradicted origins, answered questions and reviewed departures) in which approval, summary next-step guidance, major-findings emptiness notice, `Need a person` or displayed answer commands disagree with `current` demand or open state. Target: 0.

### M2: Label collisions and unused rubric definitions

Count of occurrences in a posted pull request review where `Status` / `상태` is used with two different meanings in one comment, Korean `decisionValues` collides with `statusValues.fixed`, a merge-base link sits under a head-only heading, or `severityValues` terms appear in `How the review worked`. Target: 0.

### M3: Unchanged baseline for ordinary runs

For a run with no late answers and no late origins, no finding changes placement, no extra line is added to `Summary`, and the only body differences are the removed `severityValues` paragraph, the clarified label names, `Severity:` on `findingLine` and the aligned `Critical or major` trust headers.

## Product Decisions

### PD1: Keep `decided` counts in the summary table and add a `current` line only when they diverge

Replacing the summary table's numbers with `current` counts would make the table disagree with the writer's summary paragraph directly above it, which was written before any late answer or origin ([R6 of the review in the writer's words](2026-11-12-review-in-the-writers-words.requirements.md#r6-the-writer-writes-only-what-is-settled-when-it-runs)). Keeping the decided table and adding a labeled `current` line only when `current` diverges preserves consistency with the writer's prose, adds zero noise to ordinary runs and eliminates the contradiction with approval and `nextNotices`.

### PD2: Rejected: move findings out of `For a later change` on a late `origin`

Moving a finding into an inline comment or `The major findings` after the writer ran would contradict [R2 of what a review asks](2026-12-06-what-a-review-asks.requirements.md#r2-code-computes-the-demand-from-the-record), because the writer wrote a `left` entry rather than a full explanation and no area names the finding. Linking the finding directly from the new `current` line in `Summary` and from `areasSection` makes it immediately discoverable without violating R2.

### PD3: Hide commands on reviewed departures just as `questionBlocks` hides them on answered questions

A reader seeing `Command to accept` and `Command to reject` below `Status: rejected, so the fix follows the rule.` reasonably assumes the rejection did not take effect. Hiding commands once `openDeparture(finding)` is false aligns departures with questions. A person who still wants to change an earlier answer can run `deep-review answer` from the run report as before.

### PD4: Use `고칠 것` for Korean `decisionValues.fix`

`counts.fix` already uses `고칠 것` ("to fix"), while `decisionValues.fix` used `고침`, which is identical to `statusValues.fixed` ("fixed"). Using `고칠 것` and `명문화된 규칙과 다르게 고칠 것` matches the existing vocabulary of the table, avoids past-tense ambiguity and stays faithful to deep-review's decision semantics (a decided fix, not a tentative suggestion).

### PD5: Use `Referenced code` (`근거 코드`) uniformly rather than branching on whether a base link is present

Switching the heading dynamically between `Code at the reviewed head` and `Referenced code` depending on whether a case cites `side === 'base'` adds conditional wording for minimal benefit. `Referenced code` (`근거 코드`) is always truthful for head links, merge-base links and single-location links alike, while base-side links retain their explicit `At the merge base` (`merge base의 코드`) tag.

### PD6: Remove `severityValues` from the posted review instead of adding `finding.reason` to the posted review

[PD17 of the severity rubric](2026-11-05-severity-rubric.md#pd17-the-values-are-named-in-plain-words-and-defined-where-a-reader-meets-them) placed `severityValues` in the posted review to define terms a reader meets in `reason`. Printing raw merge-rank `reason` strings on the pull request would violate the separation between writer prose and internal worker text and add noise to every comment. Removing the unused definition from the posted review while keeping it in the run report fulfills PD17's own rule ("defined where a reader meets them") accurately.

### PD7: Relabel trust columns as `Critical or major` instead of splitting `Critical` out of the trust table

Adding two more columns (`Critical`, `Critical reproduced by running`) to the already 5-column trust table would widen it for a rare count. Renaming the existing columns to `Critical or major` matches `reviewCountsOf` and `approvalFindingsRows['minor-ok']` with zero extra width, while `Summary` and `findingLine` continue to distinguish `critical` from `major`.

## Against the vision note

This proposal is read against [the vision note of 2026-11-05](../2026-11-05-vision.md).

### Principle 1, evidence, not trust

Removing contradictory instructions and aligning table headers with the exact counts computed from the ledger ensures the posted facts match the record. Keeping `severityValues` in the run report preserves the rubric definition beside every `reason` that cites it.

### Principle 6, easy to understand, with little context

Distinct labels for finding status, question status and departure review, non-colliding Korean tenses, an honest code heading, visible `critical` severity in `The major findings` and removing an unused 600-character glossary all reduce context needed to read a review without losing any fact.

### Principle 12, a real run is the gate

R8 requires real dry-run and posted renders in English and Korean alongside full unit coverage of every late-origin and answered state.

### The checklist of the note

The change reduces what a person must read on ordinary runs (dropping ~600 characters of unused glossary), never hides the core, a question or a departure, adds no blocking behavior and keeps every rule and decision on the ledger.

## Risks

### RK1: Existing tests and downstream scripts matching old label strings

Tests in `test/review/pull-request-form.test.ts`, `test/review/pull-request-words.test.ts` (including Korean `고침`), `test/review/pull-request-responses.test.ts` and `test/review/pull-request-left-out.test.ts` assert exact strings for `Status:`, `Code at the reviewed head`, `Of them major`, `findingLine` without `Severity:`, Korean decision labels and `severityValues`. Updating those assertions is straightforward and proves every call site moved cleanly; no JSON schema or machine-parsed contract changes.

### RK2: A late `origin` changing a finding's demand in a run already continued into `--fix`

When `fixPass === 'continued'`, `publish` renders the run as it stood before continuation (`publishedState` folded before `fix.continued`), so answers or origins recorded after continuation do not enter the posted review (existing rule in `README.md`). R1 operates strictly on the folded `FormView` that `publish` already builds, so it preserves that boundary.

### RK3: Floor body length when adding the current-demand line

`floorBody` must stay bounded regardless of run size (enforced in `pullRequestForm`). In `floorBody`, the current-demand line includes only the three bounded integer counts (`To fix now`, `Open questions`, `Needs a new review`) and no per-finding link list, keeping `floorBody` strictly bounded.

### RK4: `severityValues` rubric-sync test drift

Moving `severityValues` out of `PullRequestWords` could accidentally drop the test that checks `severityValues` against `roles/fragments/phase4-list.md`. The test is updated to import the report's constant directly, keeping the rubric check enforced.

## Test Strategy

### TS1: Late-origin and contradicted-origin consistency

Extend `test/review/pull-request-responses.test.ts` (English and Korean), `test/review/pull-request-late-demand.test.ts` and `test/review/pull-request-fit.test.ts` to cover: `follow-up` finding promoted to `introduced` with `clean` policy (verifying the current-demand line, link to the promoted finding, `--fix` notice instead of `nothing` and non-contradictory `areasSection` both when `majorActing` is empty and when another major finding already acts), `introduced` finding demoted to `existing` with `clean` policy (verifying `nothing` notice, no `--fix` command and `Current status: left as is.` on its `areasSection` line and minor table row), a major fix brought back by an accept answer under a leave setting (verifying `lateMajorLabel` without origin links), `outside-change-not-regression` contradicted by `introduced`/`worsened` (verifying the new-review notice without `--fix`, both alone and alongside another fix, and on a continued fix run), `fitOrder` and end-to-end shortening keeping `asksLate` blocks as long as findings waiting on a person so links stay live, and `floorBody` staying bounded with counts only.

### TS2: Answered questions and reviewed departures

Extend `test/review/pull-request-form.test.ts` to cover: an accepted or rejected departure showing no accept/reject commands, an answered minor question disappearing from `minorSection`'s `Need a person`, and a mixed run (open question + reviewed departure, and open departure + answered question) where `needsSection`'s and `floorBody`'s `With one of:` lists only the flags for still-open kinds.

### TS3: Labels, Korean tenses and code heading

Update `test/review/pull-request-words.test.ts` and `test/review/pull-request-form.test.ts` to assert distinct `Current status` / `Question status` / `Departure review` labels, `not reviewed, stands`, Korean `decisionValues.fix` (`고칠 것`) distinct from `statusValues.fixed` (`고침`), and `Referenced code` (`근거 코드`) over both head and merge-base links.

### TS4: `severityValues`, `areasSection` severity and trust table headers

Verify `howSection` no longer prints `severityValues` in English or Korean while `src/review/report.ts` still prints it and remains synced to `roles/fragments/phase4-list.md`; verify `findingLine` prints `Severity: critical.` / `Severity: major.` in `areasSection`; and verify `trustTables` renders `Critical or major` headers in both languages.

## Verification

### Implementation

The implementation landed on pull request #161 across three waves of commits: the initial six-commit Track 0 series (`fix(review): align pull request next-step guidance with current demand`, `fix(review): hide commands and open marks for answered items`, `fix(review): disambiguate PR status, Korean fix and code labels`, `fix(review): drop severityValues from PR review, align major labels`, `docs(readme): update pull request review description for Track 0` and `chore(dist): rebuild plugins for Track 0 pull request consistency fixes`); the English deep-review fix series and its re-review polish (`fix(review): keep late-asking major findings as long as waiting ones`, `fix(review): give minor table rows the current status, as area lines do`, `fix(review): name an answer or an origin in the late major label`, `fix(review): word the contradicted-origin notice for each such finding`, `refactor(review): read the current status fact from one helper`, `refactor(review): count current demand with the next-step predicates`, `refactor(review): let answerLine derive the open kinds it lists`, `test(review): share reranked between pull request form and responses`, `docs(review): say the contradicted-origin notice gives no --fix command`, `docs(review): align summaryFacts comment and test title on --fix`, `docs(changes): bring R1 in line with the late demand fixes`, `docs(changes): say answerLine derives the open kinds it lists`, `chore(dist): rebuild plugins for Track 0 review fixes` and `docs(review): align fit wording, test strategy and overflow test`); and the two follow-up major fixes identified by the Korean dry-run gate (`fix(review): note in leftBlock when an answer lifts a setting`, `fix(review): include late-promoted superseded majors in asksLate` and `chore(dist): rebuild plugins for late-answer and asksLate fixes`). All changes stay inside the pure pull request renderer (`src/review/pull-request-form.ts`, `src/review/pull-request-view.ts`, `src/review/pull-request-fit.ts` and `src/review/pull-request-words.ts`), the run report's `severityValuesParagraph` constant (`src/review/report.ts`), `README.md`, tests (`test/review/pull-request-responses.test.ts`, `test/review/pull-request-late-demand.test.ts`, `test/review/pull-request-fit.test.ts`, `test/review/pull-request-form.test.ts`, `test/review/pull-request-words.test.ts`, `test/review/pull-request-left-out.test.ts` and `test/helpers/pull-request-review.ts`) and the rebuilt plugin bundles under `dist/`.

### Changes of the proposal during the work

An independent read-only design review found one high-severity, four medium-severity and one low-severity issue, each amended in its own commit for high and medium findings and one shared commit for low findings: keeping `--fix` out of the contradicted-origin notice so mixed read-only runs and continued fix runs remain consistent (`docs(changes): keep --fix out of the contradicted-origin notice`), scoping the new-review notice and counts strictly to `current.reason === 'contradicted'` so legacy pre-decision runs stay unchanged (`docs(changes): scope R1 undecided notice to contradicted origins only`), surfacing late critical or major findings in `areasSection` even when other major findings already act and showing `Current status` on `findingLine` (`docs(changes): surface late major changes when majorActing is non-empty`), specifying `summaryFacts(view: Page)` and the exact divergence and link-omission rules (`docs(changes): specify summaryFacts Page parameter and divergence rule`), declaring the exact `PullRequestWords` keys and English/Korean strings for R1 (`docs(changes): declare PullRequestWords keys and strings for R1`), and tightening README, RK1, RK3 and gate wording (`docs(changes): tighten README, test and gate notes from design review`).

During the pull request reviews on pull request #161, the proposal was further amended in line with author decisions: naming both an answer and an origin in `lateMajorLabel` (`fix(review): name an answer or an origin in the late major label`), wording `contradictedNextNotice` for each such finding, extending `currentStatusFact` to minor table rows and keeping `asksLate` blocks in `fitOrder` as long as findings waiting on a person, amending R2 of `2026-11-14-review-that-always-posts` (`docs(changes): bring R1 in line with the late demand fixes`), recording that `answerLine` derives open kinds itself and listing `src/review/pull-request-fit.ts` (`docs(changes): say answerLine derives the open kinds it lists`), updating TS1, TS2 and R1 predicates (`docs(review): align fit wording, test strategy and overflow test`), and adding `lateAnswerSettingNotice` in `leftBlock` plus widening `asksLate` to cover late-promoted superseded critical or major findings while keeping `To fix now` counted by `editsNow` alone (`fix(review): include late-promoted superseded majors in asksLate`).

### Checks

At the final head before this Verification commit, `npm run check` passed (`eslint`, `tsc --noEmit` and 4,691 tests: 4,678 passed, 0 failed, 13 skipped), `npm run verify` confirmed `dist/claude` (47 files) and `dist/codex` (51 files) match `skill/` byte for byte, and `npm run typecheck && npm run lint` passed at every commit on the branch.

### The gate (R8)

Two real pull request review runs on pull request #161 using the branch's built Claude plugin bundle proved the rendered output in English and Korean:

1. English run (`ffeba1c4-fe7b-4a1c-b30f-d242f8301e5e`, total spend 50.76 USD): the read-only review produced 14 minor findings (0 critical, 0 major: 9 to fix, 1 question, 4 left as is). Recording the author's three answers (accepting the two proposal-string departures and choosing option 2 on `fitOrder`) and running `deep-review publish --dry-run` before and after those answers confirmed R1 through R7 live: the current-demand line (`To fix now: 10. Open questions: 0. Needs a new review: 0.`) appeared once answers diverged from decided demand, answered questions and accepted departures dropped their answer commands and switched to `Question status: answered` and `Departure review: accepted`, `Referenced code` replaced the head-only heading, `severityValues` no longer appeared in `How the review worked`, and `How far to trust this review` rendered `Critical or major` headers with 0 secrets replaced and nothing left out. Posting the review with `deep-review publish` created review 6333826848 on pull request #161 (9 inline comments), and running `deep-review publish` a second time confirmed idempotency with no duplicate post. Continuing the run with `--fix` applied all 9 applicable fixes, deferred 1 commit-subject finding on an already-pushed commit, updated docs and `dist/`, and passed all repository checks.
2. Korean dry-run gate (`ca8b50f4-94bb-4f33-9a33-38b3573f8fd8`, `--set review.language=ko`, read-only, spend 21.37 USD): running `deep-review publish --dry-run` (not posted) on the updated pull request head confirmed R3 through R7 in natural Korean, including `고칠 것` and `명문화된 규칙과 다르게 고칠 것` separated from applied-fix wording, `질문 상태: 답하지 않음` and `규칙과 다른 수정 검토: 검토 전, 결정대로 진행`, `근거 코드`, no `severityValues` glossary in `리뷰가 진행된 방식`, `심각도: major.` on lines in `major 지적 사항` and `그중 critical 또는 major` trust table headers, with 0 secrets replaced and nothing left out. The Korean run also surfaced two confirmed major consistency edge cases (an answer lifting a decided setting in `leftBlock`, and a superseded critical or major finding promoted late), both fixed directly on the branch with unit tests in English and Korean and rebuilt `dist/`.
3. Late-origin promotion, demotion, contradicted-origin, answered-departure, answered-minor, `leftBlock` answer-lifted setting, late-promoted superseded major and `asksLate` shortening states are also pinned deterministically in both English and Korean by `test/review/pull-request-responses.test.ts`, `test/review/pull-request-late-demand.test.ts`, `test/review/pull-request-fit.test.ts`, `test/review/pull-request-form.test.ts` and `test/review/pull-request-words.test.ts`.
