# Report: Readability and noise in `deep-review publish` reviews (author and responder perspective)

This report was written on 2026-12-14, at commit `b48fa11b`. It examines the pull request review body and inline comments that `deep-review publish` posts on GitHub from the perspective of an author or responder who must read the review, edit code, decide open questions and resolve conversations.

Rather than starting from the current implementation and proposing local tweaks, this report first defines an implementation-independent consumption model for a pull request author and responder on GitHub, and then evaluates the current output against it across correctness and state consistency, information hierarchy and noise, inline comment scannability, GitHub interaction and thread lifecycle, and English and Korean wording. It synthesizes three independent review passes (information hierarchy and code reading, empirical measurement of live posted reviews, and renderer execution with state-transition reproduction). The individual working notes are kept outside the repository; every number, code reference and posted review cited here is public in this repository and its pull requests.

This report changes no code or behavior. For each issue, it states what the current design intends first, separates unintended defects from design tensions, and proposes a staged roadmap with trade-off resolutions.

## Summary

- **The first screen of the review body gives no verdict, and what needs action sits far down the page.** Across five live reviews posted on this repository (#140, #144, #149, #150 and #156), "What needs a person" starts between character 11,289 and character 16,200 of the body, and "The major findings" starts between character 27,311 and character 33,746. An author must scroll past a long explanation of their own change, a risk section with a static glossary, and roughly 2,300 characters of identical pipeline documentation before reaching what to fix.
- **90% of inline threads ask nothing of a person, yet every thread uses the same heavy layout.** Of 102 live inline comments, 92 (90.2%) are minor findings, with an average comment length of 3,234 to 4,320 characters (1,546 to 1,889 characters visible outside folds). The first line is only `**Finding N**`, so a reader must read into the third paragraph to learn severity and decision type, and the action sentence arrives 945 to 1,117 characters into the comment on average.
- **After a late origin judgment or recorded answer, the same review gives contradictory instructions.** When a person corrects a finding's `origin` after the writer ran, approval reads the current demand (`current`) while the summary, areas and placement read the initial demand (`decided`). As a result, the same body can print "Approval: not given" (1 finding to fix or ask) followed by "deep-review asks for no change, so nothing on this branch needs to change", while that finding stays hidden inside the folded "For a later change" section. Answered departures still display accept and reject commands, and answered minor questions remain listed under `Need a person`.
- **Static boilerplate repeats on every review, and part of it defines terms that never appear on the pull request.** `How the review worked` renders a 7-node vertical Mermaid diagram and a long glossary unfolded before the major findings on every review. Its `severityValues` paragraph spends roughly 600 characters explaining `effect`, `reach` and `recovery`, even though `finding.reason` (where those values live) is never printed in the posted pull request review.
- **Navigation and thread closure are broken in the GitHub workflow.** Clicking `Finding N` in the review body opens a static code blob (`/blob/<head>/...`) outside the pull request instead of the review thread. Across all 102 live threads, 0 were resolved, 0 had replies and 75 became Outdated after fixes were pushed. Under `review.approval = "minor-ok"`, deep-review can post an `APPROVE` review while still opening minor inline threads that block merge in repositories requiring conversation resolution.
- **When a review hits the 60,000-character limit, the index drops before audit material.** In two of the five live reviews (#140 and #156), the minor findings table was dropped first, leaving 27 minor inline comments unindexed while the same body kept 12,134 to 19,765 characters of folded "Findings left as is" (up to 33.4% of the body), 23 refuted candidates and the unfolded static "How the review worked" section.
- **The highest-leverage path splits into three tracks.** Track 0 fixes objective consistency defects (late-origin contradictions, answered items shown as open, three-way `Status` ambiguity, Korean `고침` tense collision, phantom `severityValues` glossary and `Critical`/`Major` count mismatches). Track 1 reshapes layout and noise with no ledger or API change (top status table, condensed unfolded core, folded static documentation and trust details, 1-line comment headers with an explicit required-action line, and revised truncation order). Track 2 covers prompt length guides, minor inline thread policy, direct thread links and thread lifecycle in follow-up proposals.

## Data and method

### Sources

- Renderer, word tables, placement, fitting, markdown utilities, approval and publishing: `src/review/pull-request-form.ts`, `src/review/pull-request-words.ts`, `src/review/pull-request-view.ts`, `src/review/pull-request-fit.ts`, `src/review/markdown.ts`, `src/review/approval.ts`, `src/review/publish.ts` and `src/github/pull-request.ts`.
- Writer prompts and task builder: `roles/fragments/writer-brief.md`, `roles/fragments/writer-explanation.md` and `src/review/writer-task.ts`.
- Test suites and helpers: `test/review/pull-request-form.test.ts`, `test/review/pull-request-approval.test.ts`, `test/review/pull-request-responses.test.ts` and `test/helpers/pull-request-review.ts`.
- Vision note, prior report and change proposals: [`2026-11-05-vision.md`](../2026-11-05-vision.md), [`2026-11-05-review-written-and-read.md`](2026-11-05-review-written-and-read.md), [`2026-11-01-review-on-the-pull-request.requirements.md`](../changes/2026-11-01-review-on-the-pull-request.requirements.md), [`2026-11-04-review-that-reads-as-a-report.requirements.md`](../changes/2026-11-04-review-that-reads-as-a-report.requirements.md), [`2026-11-09-core-of-the-change-on-the-pull-request.requirements.md`](../changes/2026-11-09-core-of-the-change-on-the-pull-request.requirements.md), [`2026-11-12-review-in-the-writers-words.requirements.md`](../changes/2026-11-12-review-in-the-writers-words.requirements.md), [`2026-11-14-review-that-always-posts.requirements.md`](../changes/2026-11-14-review-that-always-posts.requirements.md), [`2026-12-03-risk-of-a-change.requirements.md`](../changes/2026-12-03-risk-of-a-change.requirements.md), [`2026-12-04-review-that-approves.requirements.md`](../changes/2026-12-04-review-that-approves.requirements.md) and [`2026-12-06-what-a-review-asks.requirements.md`](../changes/2026-12-06-what-a-review-asks.requirements.md).
- Five live deep-review pull request reviews posted in this repository: pull requests #140, #144, #149, #150 and #156 (5 review bodies, 102 inline comments and GraphQL `reviewThreads` state).

### Measurements from five live reviews

All five live pull requests were reviewed in English, posted with GitHub state `COMMENTED`, and later merged.

| PR | Body chars | Inline comments | Mean comment chars | Body + comments | Start of "What needs a person" | Folded share of body | URL share of body | Minor table dropped |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| #156 | 56,065 | 34 | 3,234 | 166,012 | 16,200 | 52% | 17% | yes |
| #150 | 49,118 | 21 | 3,373 | 119,958 | 15,348 | 61% | 19% | no |
| #149 | 43,579 | 6 | 4,320 | 69,499 | 15,627 | 59% | 16% | no |
| #144 | 51,117 | 16 | 3,794 | 111,819 | 14,286 | 64% | 17% | no |
| #140 | 59,115 | 25 | 3,611 | 149,380 | 11,289 | 56% | 12% | yes |

Inline comment and thread measurements:

| PR | Minor comments | Mean visible comment chars | Folded share of comment | Start of "What deep-review would do/asks" | Threads resolved | Threads outdated | Threads with replies |
|---|---:|---:|---:|---:|---:|---:|---:|
| #156 | 27 / 34 | 1,649 | 49% | 945 | 0 | 27 | 0 |
| #150 | 21 / 21 | 1,546 | 54% | 1,000 | 0 | 14 | 0 |
| #149 | 5 / 6 | 1,889 | 56% | 1,117 | 0 | 1 | 0 |
| #144 | 16 / 16 | 1,716 | 55% | 1,038 | 0 | 14 | 0 |
| #140 | 23 / 25 | 1,631 | 55% | 957 | 0 | 19 | 0 |
| Total | 92 / 102 | - | - | - | 0 | 75 | 0 |

Section breakdown of #156's body (56,065 characters); the other four bodies follow a similar distribution:

| Order | Section | Chars | Share | Start offset |
|---|---|---:|---:|---:|
| 1 | Heading, top facts and left-out notice | 996 | 1.8% | 0 |
| 2 | What this change does | 5,443 | 9.7% | 996 |
| 3 | How much is at stake in this change | 7,699 | 13.7% | 6,439 |
| 4 | Summary | 2,062 | 3.7% | 14,138 |
| 5 | What needs a person | 3,522 | 6.3% | 16,200 |
| 6 | What this review did not examine | 11,602 | 20.7% | 19,722 |
| 7 | How the review worked | 2,422 | 4.3% | 31,324 |
| 8 | The major findings | 5,113 | 9.1% | 33,746 |
| 9 | Finding 14, Finding 23 (in full, no line comment) | 3,517 | 6.3% | 38,859 |
| 10 | The minor findings (table dropped, counts only) | 388 | 0.7% | 42,376 |
| 11 | The findings left as is | 12,134 | 21.6% | 42,764 |
| 12 | How far to trust this review | 1,167 | 2.1% | 54,898 |

In addition, `renderedOf` and `approvalOf` from `test/helpers/pull-request-review.ts` were executed on Node 26 across baseline, `clean` approval (English and Korean), late `origin.judged` reclassifications in both directions, and answered states, and all 116 test cases across the three pull request form test suites passed.

### Limits

- All five live samples come from one repository, in English, where the author and the review runner are the same person. Korean observations rest on `src/review/pull-request-words.ts` and synthetic renders rather than a live Korean run.
- Browser pixel height, narrow diff-box table wrapping, click time and reader error rates were not measured in a live browser.
- Because this repository does not require conversation resolution before merging, the 0-of-102 resolved count shows that the current flow does not lead to thread closure, not the exact blocking cost in a repository that enforces that rule.
- GitHub API paths considered in Track 2 (creating a pending review to read comment IDs before submitting, and short-SHA blob permalink resolution) were not tested against live GitHub endpoints.

## Reference model: how an author and responder consume a pull request review

Before inspecting the implementation, we define how a person who must act on a GitHub pull request review actually uses it.

### Reader roles

| Role | Prior context on the change | Actions available | First need from the review |
|---|---|---|---|
| A. Author who ran the review | High (authored the change) | Answer questions, run `--fix`, edit code, resolve threads | Action queue, open decisions and exact commands |
| B. Author who did not run the review (CI or reviewer ran it) | High (authored the change) | Edit code directly, reply on threads, resolve threads, coordinate with runner | Whether to edit now or wait, and concrete fix direction |
| C. Responder agent | Medium (re-reads code) | Parse body and comments via API, edit code, verify | Machine-clear type, severity, location, fix direction and current demand |
| D. Low-context reviewer or maintainer | Low (did not read the diff) | Decide direction, judge risk, approve or merge | Core of the change (what and why), risk and unconfirmed facts, questions and departures |

The vision note (`docs/2026-11-05-vision.md`) centers on Role D, while the day-to-day responder who carries a pull request to merge is usually Role A, B or C. A strong pull request format preserves Role D's context and evidence without obstructing Roles A, B and C.

### Four GitHub surfaces and the consumption sequence

Responders encounter the review on four surfaces: notifications (the top of the body acts as the summary), the Conversation tab (full body with folded `<details>` followed by inline threads), the Files changed tab (inline threads only, ordered by file and line rather than severity, with no body visible) and raw API text for agents (where folds have no effect). Two rules follow immediately: **the body owns the verdict and action index, and each inline comment must stand on its own without the body.**

```mermaid
flowchart LR
    S1["S1. 5-second verdict: approval, action counts, risk"] --> S2["S2. Open decisions: unanswered questions, rule departures"]
    S2 --> S3["S3. Action index: severity, location and thread jump"]
    S3 --> S4["S4. Per-thread resolution: problem, fix, evidence"]
    S4 --> S5["S5. Closure and Resolve: verify fix, close condition"]
    S5 -.->|"Only if surprised or skeptical"| S6["S6. Context and audit: detailed how, pipeline, stats"]
```

Figure 1. Consumption sequence of a pull request author and responder.

| Criterion | Requirement |
|---|---|
| C1. First-screen verdict | Within roughly the first 1,500 characters, a reader must see approval state, count of items waiting on a person, count of fixes by severity and risk grade. |
| C2. Action-first order | Items requiring human decisions come before defects to fix, which come before background context and audit material. |
| C3. Consistent point in time | Approval status, summary guidance, action index and inline comments must all agree on the current demand of the review. |
| C4. Single home per fact | Full detail lives in one place; other locations carry a short summary and a link. |
| C5. Two-line inline scan | On the Files changed tab, the first two lines of a comment must reveal number, severity, decision type, gist and what is needed from a person. |
| C6. Folded static material | Documentation that never changes across reviews (pipeline flow, glossaries, generic disclaimers) is folded by default. |
| C7. Honest 1-click targets | Finding names link to where the conversation lives (thread or body anchor), code locations link to code, and link labels match their target. |
| C8. Explicit closure path | Every thread states when it can be resolved, and the workflow supports closing handled threads. |
| C9. Index-preserving truncation | Under length limits, static explanations and audit logs drop before the action index. |

## Detailed findings on the current `deep-review publish` output

Each finding below states the design intent first and then documents the defect or readability cost with code locations and measured evidence.

### A. Correctness and state-consistency defects (fix first)

#### A1. Late `origin.judged` updates create direct contradictions between approval and body guidance (C3)

Design intent: [`2026-12-06-what-a-review-asks.requirements.md`](../changes/2026-12-06-what-a-review-asks.requirements.md) keeps the writer's initial text, placement and counts intact, appending a fixed notice when a person later records an `origin`. Approval (`src/review/approval.ts:98-113`) reads the `current` demand.

Problem: `src/review/pull-request-view.ts:277-305,413-432` and `src/review/pull-request-form.ts:1308-1315,1520-1523` drive the summary table, next-step guidance and major findings section solely from the `decided` demand. Reproducing `test/review/pull-request-responses.test.ts:186-190` with `clean` approval after a person corrects an `existing` finding to `introduced` renders the following in one body:

```text
Approval: not given. Policy: `clean`. Not met: findings to fix or to ask: 1 (the policy requires none).
...
deep-review asks for no change, so nothing on this branch needs to change.
...
No major finding asks for a fix or a question.
### For a later change
<details><summary>The findings for a later change</summary>
... After the writer wrote this review, a person recorded an origin, and this review now asks the change to correct this finding...
```

The reverse direction (`test/review/pull-request-responses.test.ts:216-228`, changing `introduced` to `existing`) produces `Approval: given` alongside `To fix: 1`, the `--fix` command, and an inline comment showing `Status: left as is` and "no longer asks" right above `**What deep-review would do.**`. Preserving initial counts should not emit present-tense instructions ("nothing on this branch needs to change") that contradict the current demand.

#### A2. Answered items still render as open or actionable (C3)

Design intent: `src/review/pull-request-view.ts:419-423` defines `openQuestion` and `openDeparture`, and `test/review/pull-request-form.test.ts:154-160` hides the top answer command once items are answered.

Problem: Three places ignore open state:

- `departureBlocks` (`src/review/pull-request-form.ts:607-615`) always renders both `Command to accept` and `Command to reject`, even after the departure is `rejected` or `accepted`.
- `minorSection` (`src/review/pull-request-form.ts:1571-1574`) checks `finding.question !== null || finding.departure !== null`, so answered minor questions stay under `Need a person: [Finding 2]`.
- `needsSection` (`src/review/pull-request-form.ts:1389-1398`) emits flags (`--option <k>`, `--accept`, `--reject`) for every kind present in the run whenever any single item remains open, even if all items of the other kind are already answered.

#### A3. The `Status` label carries three distinct meanings (C5)

`statusLabel` is reused for a finding's post-answer state (`findingFacts`, `src/review/pull-request-form.ts:428`), a question's answer state (`questionFacts`, `:558-559`) and a departure's review state (`departureFacts`, `:567-568`). In live PR #156 (Finding 31), one comment displays both `Decision: ask the author. Status: to fix.` and `Recommended option: 2. Status: answered.`, reading at first glance like a contradiction between "ask" and "to fix".

#### A4. `Critical` and `Major` counts diverge across tables, and area lines omit severity (C1, C5)

`summaryFacts` (`src/review/pull-request-form.ts:1311`) separates `Critical` and `Major` (`counts.major - counts.critical`), whereas `trustTables` (`:1768-1770`) includes `critical` inside `Of them major` (`reviewCountsOf`, `src/review/pull-request-view.ts:254`). Meanwhile `areasSection` (`src/review/pull-request-form.ts:1509-1529`) groups critical and major findings together without printing severity on each `findingLine`, so a reader scanning the areas cannot spot which entry is `critical`.

#### A5. `severityValues` is a phantom glossary for fields never shown on the pull request (C6)

Design intent: `docs/changes/2026-11-05-severity-rubric.md` defines severity via `effect`, `reach` and `recovery`, which appear in `finding.reason` in the local report.

Problem: The posted pull request review never renders `entry.finding.reason` (`test/review/pull-request-form.test.ts:677` explicitly verifies it is absent). Yet `howSection` (`src/review/pull-request-form.ts:1479`) unconditionally prints `words.severityValues` (`src/review/pull-request-words.ts:596,1007`), roughly 600 characters explaining `loss/wrong/costly/none`, `always/common/rare` and `self-fixed/needs-fix/unnoticed` that never appear anywhere on the pull request.

#### A6. Korean tense collision and misleading code-section heading

- In `src/review/pull-request-words.ts:1021-1025`, both `decisionValues.fix` (planned fix) and `statusValues.fixed` (already fixed) translate to `'고침'`, making `결정: 고침.` read as already fixed.
- `codeLines` (`src/review/pull-request-form.ts:731-743`) places removed-line links labeled `At the merge base:` underneath the heading `Code at the reviewed head:`.

### B. Review body hierarchy and noise

#### B1. No verdict on the first screen, while `floorBody` already computes the waiting counts (C1)

`headingFacts` (`src/review/pull-request-form.ts:1077-1081`) prints only commit SHAs, file count and `After the review: no file changed`. The `Summary` table starts 9,416 to 14,138 characters down the body in the five live samples. Without an approval policy, GitHub's timeline shows `commented` identically whether a PR has 1 critical defect or 0 findings. Notably, `floorBody` (`:1167-1173`) already computes the exact waiting counts (unanswered questions, unreviewed departures, unsettled choices) in `waitingLabels`, yet the normal body never shows them at the top.

#### B2. Action items sit 11,289 to 16,200 characters into the body (C2)

Design intent: Vision principle 5 places core, questions, departures and not-examined first; `2026-12-03-risk-of-a-change` R10 places risk immediately after core.

Problem: In the five live reviews, `What this change does` runs 5,443 to 5,981 characters and `How much is at stake` runs 2,617 to 7,893 characters. Although principle 6 calls for "a few sentences", `roles/fragments/writer-explanation.md:70-80` guides the writer toward ~4,000 characters for `what` and ~2,000 for `why`. As a result, `What needs a person` starts at 11,289 to 16,200 characters and `The major findings` at 27,311 to 33,746 characters.

#### B3. Identical static documentation and disclaimers repeat unfolded on every review (C6)

- `howSection` (`src/review/pull-request-form.ts:1475-1499`) prints role descriptions, a 6-column internal funnel table, a 7-node vertical Mermaid diagram and verdict/severity glossaries unfolded directly above `The major findings` (an identical 2,317 characters in 4 of the 5 live reviews).
- `riskMeanings` (`src/review/pull-request-form.ts:1285`, ~400 characters) appears unfolded between the risk grade and the risk explanation on every review.
- Model and human-review disclaimers repeat across up to five places (`coreWhoseWriter`, `approvalNotices`, `riskModelNotice`, `approvalTrust` and `modelNotice`).

#### B4. 2x to 4x duplication across sections and unheaded `inFullSection` (C4)

- Candidate counts, refuted counts, finding counts, `Checks run: none` and gaps repeat 2 to 4 times across `Approval block`, `Summary`, `Not examined`, `How the review worked` and `How far to trust`.
- A single major question or departure appears up to 4 times: in `Summary`, `What needs a person`, `The major findings` and its comment or in-full block.
- `inFullSection` (`src/review/pull-request-form.ts:1536-1559`) emits `### Finding N` with no parent heading, so out-of-diff **minor** findings appear at the same heading level right underneath `### The major findings`.

#### B5. Truncation order (`fitOrder`) drops the minor index before audit material (C9)

Design intent: `2026-11-14-review-that-always-posts` R2 row 1 drops the minor table first because each row repeats its comment (`src/review/pull-request-fit.ts:80`).

Problem: What the table repeats is prose; what it provides is an **index**. In 2 of the 5 live reviews (#140 and #156), dropping the table left 27 minor inline comments unindexed while keeping 12,134 to 19,765 characters of folded `Findings left as is` (up to 33.4% of the body), 23 refuted candidates and the unfolded static `How the review worked` section (which is not in `fitOrder` at all until `floor`). Meanwhile, 40-character commit SHA URLs account for 12% to 19% of total body characters, accelerating truncation.

#### B6. Non-blocking items share "What needs a person", and zero-count sections still occupy space (C2)

- Per `2026-11-09` PD8, `needsSection` (`src/review/pull-request-form.ts:1387-1391`) appends non-blocking "reasons to look" after questions and departures. In #156, only ~450 of 3,522 characters in that section were an actual question; the rest were non-blocking notices.
- Empty sections remain printed when counts are zero, and `writer-explanation.md:227` asks the writer to produce prose for `notExamined` even when there are zero gaps.

### C. Inline comment scannability and actionability

#### C1. Uninformative first line and flat metadata line (C5)

`findingHeading` (`src/review/pull-request-form.ts:539`) and `findingFacts` (`:425-439`) emit `**Finding 1**`, a blank line, `**title**`, a blank line, and a flat period-separated line (`Severity: major. Verdict: CONFIRMED. Checked by: tracing the code. Decision: fix.`). On the Files changed tab, where 1 critical finding and 27 minor findings interleave by file order, a responder must read three paragraphs per thread to tell its weight and type.

#### C2. Action sentence arrives ~1,000 characters in, and minor comments are oversized (C5)

`2026-11-04-review-that-reads-as-a-report` R5 intended minor comments to fit problem and action in one paragraph, yet `roles/fragments/writer-explanation.md:161-203` gives the same length guides regardless of severity (`title` ~400, `problem` ~2,000, `fix.text` ~2,000). Live minor comments average 2,809 to 3,794 characters (~1,500 visible), and `What deep-review would do/asks` starts 945 to 1,117 characters in on average.

#### C3. Threads do not state what they require from the reader (C5, C8)

Fix comments say `What deep-review would do`, not whether the reader must answer, edit code now, wait for `--fix`, or resolve the thread. The 90.2% of threads that are minor fixes ask nothing of a person, yet look identical to question threads.

#### C4. Intra-comment repetition and narrow-column 5-column question tables (C4, C5)

- Question comments (`decisionBlocks`, `src/review/pull-request-form.ts:717`; `questionBlocks`, `:639-655`) print `**What deep-review asks.**` (`action`) directly above `**The question.**` (`ask.question`), stating the same question twice.
- In #156 Finding 31, the recommended option repeats 4 times in the visible region (`What deep-review asks`, table row, `Recommended option: 2`, and `Why deep-review recommends it`).
- The 5-column option table (`Option | What it means | What it costs | The rule from then on | Edits the code`) with ~400-character cells wraps heavily in GitHub's narrow inline diff box, and the line below (`Option that stands until an answer: 1. Edits the code: no.`) duplicates the last column while leaving unclear what `Edits the code` modifies.
- Fix comments describe the fix three times: `What deep-review would do` (visible), `**The fix.**` (folded) and `Approach:` (folded).

#### C5. Self-referential code links and repeated operator notices

- Minor inline comments already anchored on `src/a.ts:4` still end with `Code at the reviewed head: [src/a.ts:4](...)` (`src/review/pull-request-form.ts:738-744`).
- The ~200-character `answerNotices` and `departureNotices` repeat in the body and on every question or departure comment (`:614,654,1398`).

### D. GitHub interaction and thread lifecycle

#### D1. Body links jump out of the pull request and omit `path:line` (C7)

`hrefOf` (`src/review/pull-request-form.ts:363-367`) links inline findings to `/blob/<head>/path#L<line>` because comments and body are posted in one request before comment URLs exist and R14 requires drift-proof permalinks. However, clicking `Finding 1` navigates away from the pull request to a static file view with no comment, and the body line does not even print `src/a.ts:4` to help the reader find it on Files changed. There is also no back-link from comments to the review body.

#### D2. No thread closure path (C8)

Across 102 live threads, 0 were resolved, 0 had replies and 75 became Outdated. Reviews are never updated after posting (`src/review/publish.ts:535-536`), completing `--fix` leaves threads untouched, and pull request replies are not read (`2026-11-01` left both as later work). In repositories requiring conversation resolution, an author receiving a review like #156 must manually inspect and resolve 34 threads.

#### D3. 90% minor threads collide with `review.approval = "minor-ok"`

`placeFindings` (`src/review/pull-request-view.ts:70-80`) posts inline comments for minor fixes and questions regardless of `review.approval`. Under `minor-ok`, deep-review can submit `APPROVE` while simultaneously opening minor inline threads that block merge under "Require conversation resolution before merging".

#### D4. Dense `looksLine` and unnamed repository config path in approval blocks

`approvalBlock` (`src/review/pull-request-form.ts:904-924`) spans roughly 25 lines, and `looksLine` (`:989-1004`) joins bold condition sentences, `Checks run` and `Gaps` on one line. References to `the repository's file` do not name `.deep-review/config.toml`.

### E. Wording and Korean readability

- **Repeated third-person runner phrasing and missing non-runner guidance:** `the person who ran the review` and `on the machine that holds the run` repeat more than ten times (`src/review/pull-request-words.ts:426,479-480,508-509,641-642,736,756,758`), giving no actionable guidance to a pull request author who did not run the review (Role B).
- **Verbose truncation notices:** Twelve separate `To fit the length GitHub takes` notices exist, with the top `leftOutNotice` (`:736`) spanning ~700 characters above the core of the change.
- **Korean table inconsistencies (`src/review/pull-request-words.ts:830-1237`):**
  - Mixed role naming (`분류 작업자(triage)`, `평가 작업자(assessor)`, `찾는 작업자`, `검증자`, `설명 모델`).
  - Literal translations that obscure meaning (`사용자가 보는 것에 닿음` / `닿는 곳`, `빠진 곳`, `승인: 함 / 하지 않음`, `함께 붙일 것 중 하나`, `상태: 유지됨`, `이 변경에 걸린 위험`, inconsistent casing for `Head`/`Merge base` and `Major`/`major`).
  - Long period-delimited `factsLine` chains of 4 to 6 Korean labels read stiffly and scan poorly.
  - `recordNotice` (`:1081`) does not warn Korean readers that the folded recorded words beneath it may be in English.

## Key design trade-offs and cross-review resolutions

Five places where reasonable interpretations diverge, with the synthesized recommendation:

### Trade-off 1: Top-of-body order (action first vs core first)

An author alone wants Status -> Action -> Core, whereas vision principle 5 requires Core -> Questions -> Departures -> Not examined for a low-context reader. The recommended compromise is **a 2-line top status table (`Waiting on a person | To fix | To ask | Left as is | Risk`) -> condensed unfolded Core (title, first paragraph of `what`, `why` and sources, with detailed `how` and diagram folded) -> `What needs a person` (questions and departures only)**. This honors principle 5 while pulling the first action item in #156 from character 16,200 to roughly character 2,500.

### Trade-off 2: Exposing `written.fix.text` outside the fold in `fix` comments

Exposing the full fix explanation helps an author editing manually, but live measurements show visible comment text already averages 1,546 to 1,889 characters. Unfolding `fix.text` would worsen thread fatigue. Keep `fix.text` folded alongside rejected options and decider words, make `action` a crisp 1-to-2-sentence concrete fix direction, shorten `problem`, and label the fold explicitly ("Full fix notes and recorded decision") so it stays one click away.

### Trade-off 3: Question options as a 5-column table vs numbered cards

A table excels at side-by-side comparison of meaning, cost and rule on wide screens, while 5 columns with 400-character cells risk cramping in narrow inline diff boxes. Immediately remove the duplicate `What deep-review asks` line and merge `recommended` / `stands` (and `edits`) into the option column or header; then compare a 4-column table against numbered option cards in a live browser on narrow diff views before committing to one form.

### Trade-off 4: Minor inline thread policy

90.2% of live threads (92/102) are minor, yet suppressing all minor threads by default would reduce line-level discoverability for authors and responder agents editing directly. Use a three-step approach: first, immediately add `Needs from a person: nothing` on line 2 of every minor fix comment and shrink minor comment prose; second, offer an opt-in setting (especially for `minor-ok` or conversation-resolution repositories) to keep minor or code-only minor findings in the body index without opening inline threads; third, add automated reply-and-resolve thread lifecycle once `--fix` lands.

### Trade-off 5: Direct thread links (`#discussion_r<id>`) from the body

Editing a posted review touches the one-shot immutability rule and recovery design. Split it in two steps: first (no API change), print `` `path:line` (inline) `` vs `(body)` on every index line so readers know where links go and can jump immediately on Files changed; second (separate proposal), verify GitHub's pending-review flow or single recorded post-edit to link `Finding N` directly to `#discussion_r<id>`, which also cuts link length from ~130 to ~70 characters.

## Improvement roadmap and target layouts

### Track 0: Correctness and consistency defects (uncontroversial, do first)

1. **Align late `origin.judged` guidance with `current` demand:** Drive top status, `nextNotices` and the active action index from `demandOf(review, id, 'current')`. Clearly label initial vs current counts when they differ, and never emit "nothing on this branch needs to change" while a current fix or question remains.
2. **Stop showing answered items as open:** Use `openQuestion` and `openDeparture` consistently in `departureBlocks`, `minorSection` (`Need a person`) and `needsSection` flag lists.
3. **Fix ambiguous and misleading labels:** Split `Status` into `After the answer`, `Answer` and `Departure`. Change Korean `decisionValues.fix` from `'고침'` to `'수정 제안'` (or `'고칠 예정'`) so it no longer collides with `statusValues.fixed`. Rename `Code at the reviewed head` to `Evidence` (`근거 코드`) and tag each link as head or base.
4. **Remove phantom `severityValues` and align `Critical`/`Major` reporting:** Drop `severityValues` from the pull request review where `finding.reason` is absent. Print severity on every `areasSection` line and align `major` definitions between Summary and Trust tables.

### Track 1: Body and inline layout and noise reduction (no ledger or API change)

5. **Top status table and section reorder:** Promote `floorBody` waiting counts and `summaryFacts` counts into one top status table, and move commit/file/related metadata into `lastSection`. Unfold only Core's title, first paragraph of `what`, `why` and sources, folding the rest. Put `What needs a person` (questions and departures only) right after Core, and group `Not confirmed` risk facts with non-blocking reasons to look under `Where a person should look`.
6. **Fold static documentation and revise `fitOrder`:** Consolidate `How the review worked` (roles, funnel table, 7-node Mermaid diagram, verdict/severity glossaries), `How far to trust` detail tables, `riskMeanings`, verbose `leftOutNotice` explanation and repeated disclaimers into one bottom `<details><summary>About this review</summary>`. Update `fitOrder` so static explanations and audit logs (`refuted`, `risk-reasons`, `left` records) drop before the lightweight minor index.
7. **Compact index, explicit `inFullSection` heading and zero-count compression:** Shorten major area lines to `(critical/major, fix)` plus `path:line` (omitting `Verdict: CONFIRMED` and long repeated action sentences). Replace the 5-column minor table with a compact one-line-per-finding folded list. Add `### Findings outside the diff` above `inFullSection`, remove nested `<details>` inside `Findings left as is`, and collapse zero-count sections to one line.
8. **Inline comment redesign:**
   - Line 1: `**Finding 20 (minor, fix): <title>**` (include `PLAUSIBLE` or `unverified` in the parentheses only when applicable).
   - Line 2: closed-list action line (`Needs from a person: nothing / an answer / accept or reject.`).
   - Question comments: drop `What deep-review asks`, merge recommended/standing markers into the option label, and fold `Why it is not CONFIRMED`.
   - State how to answer (including non-runner guidance) once in `What needs a person`, leaving only the copyable 1-line command in each comment.
   - Omit self-referential single-line `Code at the reviewed head` links on minor inline comments.
9. **Korean table and approval block polish:** Standardize role names on `작업자`, replace literal labels (`닿음`, `빠진 곳`, `함께 붙일 것 중 하나`, `승인: 함`), convert 4+ item `factsLine` blocks into tables or lists, split approval `looksLine` into a 3-item list naming `.deep-review/config.toml`, and note in Korean `recordNotice` that recorded words may be in English.

### Track 2: Prompt, thread policy and GitHub workflow extensions (separate proposals and live tests)

10. **Adjust `writer-explanation.md` length guides:** Give minor findings smaller guides (`problem` ~500 chars, `fix.text` ~600 chars), aim for single-line titles and a crisp first-paragraph TL;DR in `core.what`, and allow empty/one-line `notExamined` when there are zero gaps.
11. **Opt-in minor inline thread suppression:** Evaluate a configuration option for `minor-ok` or conversation-resolution repositories to keep minor (or code-only minor) findings in the body index without opening inline threads.
12. **Direct thread links and thread lifecycle:** Link `Finding N` directly to `#discussion_r<id>` via pending review or a recorded post-edit; add `--fix` completion reply-and-resolve, superseded-review thread cleanup on new head pushes, and pull request reply ingestion.

### Target layout examples

#### Target review body (no approval policy)

```markdown
## deep-review's review of this pull request

| Waiting on a person | To fix | To ask the author | Left as is | Risk of the change |
|---|---|---|---|---|
| 1 (questions 1, rule departures 0) | 7 (critical 1, major 2, minor 4) | 1 (answered 0) | 3 | medium, worst case high |

### What this change does

**<Change title>**

<First paragraph of what: 2 to 3 sentences stating what changes>

**Why.** <Reason>  Sources: [`abc1234`](...), [`docs/proposal.md`](...)

<details><summary>How the change does it (details & diagram)</summary>
<Remaining paragraphs of what, Mermaid diagram>
</details>

<sub>Model reading of the code and commits; not examined by a verifier.</sub>

### What needs a person

- **Question - Finding 2 (`src/a.ts:12`, inline):** Should `parse()` throw or return empty on empty input? Recommended: option 2 (edits code). Stands until answered: option 1 (no edit).

How to answer: run the command below in the clone that ran this review. Replies on this pull request are not read yet. If you did not run the review, share your choice with the person who did.

Command: `deep-review answer --run 81a3a838 --finding <n> --option <k>`

### Summary and findings

<Writer's summary>

Next: `deep-review review --pr 42 --fix` applies fixes and recorded answers in the clone that ran this review; nothing on this branch changes until pushed.

**<Area 1 title>** <Area intro>
- **Finding 1 (critical, fix):** <title> - [`src/a.ts:4`](...) (inline)
- **Finding 3 (major, fix, PLAUSIBLE):** <title> - [`src/b.ts:20`](...) (inline)

<details><summary>Minor findings: 4 (to fix 3, to ask 1)</summary>

- Finding 2 (minor, question, open): <title> - [`src/a.ts:12`](...) (inline)
- Finding 4 (minor, fix): <title> - [`src/c.ts:8`](...) (inline)

</details>

### Findings outside the diff

<a id="finding-5"></a>

#### Finding 5 (major, fix): <title>
...

### Where a person should look

- **Not confirmed (risk):** <Unconfirmed fact 1>
- **Public interface:** <Explanation> - Files: [`src/a.ts`](...)
- **Fixes on a PLAUSIBLE verdict:** Finding 3

<details><summary>Risk assessment details and assessor reasons</summary> ... </details>

### What this review did not examine

- Checks run in this review: none.
- Review pass not run: `FOOTGUNS`.
- Excluded by `scope.exclude`: 3 paths (`*.lock`, repository config).

<details><summary>Refuted candidates: 1</summary> ... </details>
<details><summary>Deferred for follow-up (1) and left as is (3)</summary> ... </details>
<details><summary>About this review: how it worked, glossary, and trust metrics</summary>
<Role descriptions, candidate-to-finding funnel table, flowchart, verdict/severity meanings, verdict/basis tables, model disclaimer>
</details>

<sub>Reviewed by deep-review 0.0.0+dev | Runtime: claude 2.1.283 (opus, sonnet) | Run: `81a3a838` | Commits: `11111111..22222222` (3 files)</sub>
```

#### Target inline comments (Fix and Question)

```markdown
<!-- Fix comment (minor example) -->
**Finding 20 (minor, fix): Mutable variable travels 300 lines from assignment to read**

Needs from a person: nothing. The fix pass applies this fix.

**What goes wrong.** `reviewedIdentity` is declared near the top of the function, assigned in the launch step, and read 300 lines later, forcing readers to search for other writers.

**What deep-review would do.** Compute it as a constant in the launch step and pass it directly to the namer function.

<details><summary>Verdict CONFIRMED (traced) | Full fix notes, verifier check, and recorded decision</summary>
...
</details>

<sub>Finding: `DESIGN-4`. Run: `81a3a838`.</sub>
```

```markdown
<!-- Question comment -->
**Finding 2 (minor, question, PLAUSIBLE): Undefined behavior on an empty input**

Needs from a person: an answer. Option that stands until an answer: 1 (no edit).

**What goes wrong.** Callers cannot tell whether `parse()` treats an empty file as an error or an empty result.

**The question.** Should `parse()` reject an empty file or return an empty result? The repository states no rule.

| Option | What it means | What it costs | The rule from then on |
|---|---|---|---|
| **1** (stands, no edit) | `parse()` throws. | Callers must catch it. | Empty input is an error. |
| **2** (recommended, edits) | `parse()` returns an empty result. | Empty files pass silently. | Empty input is valid. |

**Why deep-review recommends option 2.** Empty files are common and throwing breaks existing callers.

Command: `deep-review answer --run 81a3a838 --finding 2 --option <k>` (see "What needs a person" in the review for how to answer).

<details><summary>Why PLAUSIBLE, verifier check, and recorded options (applied by answer)</summary>
...
</details>

<sub>Finding: `SWEEP-1`. Run: `81a3a838`.</sub>
```

## Tensions with the vision note and existing proposals

| Principle or proposal | Tension with the responder perspective | Resolution |
|---|---|---|
| Vision principle 5 (core, questions, departures, not-examined first) | Authors want the verdict and action items first, while principle 5 forbids putting core after evidence | Place only a 2-line factual status table above core, keep core's what and why unfolded immediately below it, and fold only the detailed how and diagram |
| Vision principle 6 (low-context reader, evidence one step away) | Replacing `left as is` records with a local CLI command moves evidence more than one step away | Keep recorded decisions folded on the page for acting items and for `left as is` items with unsettled choices; remove only nested folds |
| Risk proposal R10 & Core proposal PD8 (risk right after core; reasons to look inside "What needs a person") | Risk prose and non-blocking reasons to look bury actual questions and departures | Surface the risk grade even earlier in the top status table, and move long risk prose plus non-blocking reasons to look into a separate section after questions and departures (naming R10 and PD8 in the proposal) |
| Writer proposal R14 (understanding ahead of brevity) | Individual comments read clearly, yet 34 threads total 110,000 characters | Align with the vision non-goal ("not a longer report") and `2026-11-04` R5 (minor in one paragraph) by giving minor findings smaller length guides while keeping guides non-enforced |
| Writer proposal R1 (code writes no sentence of the run) | Adding a required-action line on comments risks returning to templated sentences | Choose the line from a closed table of fixed notices and keep variable numbers (such as option numbers) as labeled values (`Option that stands until an answer: 1.`) |
| Always-posts proposal R2 row 1 (drop minor table first) | Dropping the minor table removes the responder's only index before dropping audit material | Make the minor index a compact list and drop static explanations plus `refuted`, `risk-reasons` and `left` records ahead of it |
| Pull-request review proposal (never edit a posted review) | Direct thread links require either a pending review or a one-time post-edit | Step 1 labels `path:line (inline)` without touching GitHub API flow; step 2 evaluates pending reviews or a ledger-recorded post-edit (honoring principle 2) |
| Approval proposal R9 to R11 (full approval block at top) | A 25-line approval block pushes core and action items down | Step 1 splits `looksLine` and names `.deep-review/config.toml`; folding the approval detail table requires explicit sign-off against R9 |

## What to keep intentionally

Any redesign should preserve these 15 existing strengths:

1. Problem-first titles ("what goes wrong and for whom") and area grouping of major findings.
2. Commit-pinned permalinks (`head` and `base`), which keep evidence valid even when 74% of threads become Outdated.
3. Clear separation between the writer's prose and the folded decider record that answers and `--fix` actually apply.
4. Honest fallback to labeled recorded words whenever a writer part fails, without fabricating templated sentences.
5. Replacing internal IDs (`RIPPLE-2`) with finding numbers (`Finding 1`) while keeping internal IDs only in the `<sub>` trace line.
6. Pre-post cleaning of secrets, local paths, `@mentions` and `#issue` references (`Speaker`).
7. Posting no inline threads for findings left as is.
8. Transparent reporting of `PLAUSIBLE` reasons, unverified findings, coverage gaps and unmet approval conditions.
9. The concise single-line `noApprovalLine` and explicit "no person read the diff" disclosure on automated approvals.
10. Guaranteed posting under GitHub's length cap while protecting `waitsOnPerson` items to the end.
11. Complete question framing (meaning, cost, future rule, recommended option and reversible standing default).
12. Per-language string tables that keep verdicts (`CONFIRMED`/`PLAUSIBLE`), severities, identifiers and CLI commands untranslated.
13. Restricting finding diagrams to major findings only.
14. HTML comment markers on the last line of the body and every comment (the foundation for thread links and lifecycle).
15. Explicit `For a later change` listing for deferred existing defects and transparent disclosure of findings excluded from approval.

## Verification and acceptance criteria

1. **Track 0 (correctness):** Render the bidirectional late-origin and contradiction cases (`test/review/pull-request-responses.test.ts:155-228`) and answered/mixed cases (`test/review/pull-request-form.test.ts:154-160`) in English and Korean, confirming zero contradictory action instructions and zero commands shown for already-answered items.
2. **Track 1 (readability and noise):** Re-render the exact run data behind the five live samples (#140, #144, #149, #150 and #156) and compare before/after on:
   - Character offset of "What needs a person" (target: reduced from 11,000-16,000 to under 3,000).
   - Position where comment severity, decision type and required human action become clear (target: within the first two lines).
   - Mean visible inline comment length and character offset to the action sentence.
   - Preservation of the minor index when approaching the 60,000-character cap.
3. **Live pull request reading check:** Test both body-first readers and Files-changed-first readers on real pull requests, measuring time to first correct action, misclicked links, missed out-of-diff items and narrow-width readability of question options before proceeding to Track 2 thread links and lifecycle automation.
