# Change Proposal: Display related-source quotations literally

## Summary

Checked quotations identify why a related repository was selected. Ordinary commit, pull-request and file quotations currently interpret embedded Markdown, which can hide an HTML comment or turn quoted syntax into a link. The author answered the presentation question with "Display all checked quotes literally."

## Requirements

### R1: Keep checked words visible

Render checked quotations from every source as literal text so Markdown and HTML cannot hide or reinterpret their contents. Apply this rule to both the scope block and the report, including context sources.

### R2: Preserve the surrounding structure

Keep the source path and quotation on one line and retain report table escaping. Embedded backticks must not open or close a code span in the adjacent field. Source validation, target selection and the recorded path and quote bytes remain unchanged.

## Decisions

### D1: Share literal rendering across source kinds

Use the existing code-span formatter in `selectionWords` for every source. Normalize line breaks and Unicode line separators for display, as context quotations already do. Update the scope and report expectations that previously required double-quoted ordinary quotations.

### D2: Replace interpreted ordinary quotations

Preserving their earlier Markdown interpretation was the default while the question awaited an answer. The author's answer replaces that default: quoted syntax is evidence a reader must see, even when it was intended as formatted prose in its original source.

### D3: Give the path and quotation separate code spans

A Git path may contain an unmatched backtick. Left unprotected, that backtick can pair with the opening delimiter of a checked quote and expose the quote to Markdown interpretation. Render the file path and the quote as separate code spans, choosing each delimiter from its own contents. Normalize line breaks and Unicode line separators in both fields before escaping table pipes in the report.

## Non-goals

### N1: Change selection or other report fields

Do not change quote matching, permission checks, provenance labels or the formatting of the namer's reason.

## Test strategy

### T1: Exercise each source and Markdown boundary

Check ordinary and context sources with plain text, HTML comments, links, backticks, spaces and line separators. Check report rows with pipes and newlines. Put a path with an unmatched backtick before a quote containing an HTML comment and a link in both the scope and the report. Run the new assertions against the old formatter, then verify the fixed scope, report, context-report and replay tests alongside typechecking and focused linting.

## Against the vision note

### V1: Preserve visible evidence and the author's decision

Principles 1, 6 and 9 of the [vision note](../2026-11-05-vision.md) call for inspectable evidence, understandable reporting and rules that retain answers. Literal quotations keep the checked words visible and record the author's rule without changing which repository a review selects.

## Verification

The updated scope and report tests failed eight assertions against the old formatter, including a report row that emitted its HTML comment and link outside a code span. At that point all 11 scope and report tests and the four context-report tests passed, as did typechecking and typed linting of the edited TypeScript files.

The first broader replay check timed out after 120 seconds during setup when the fake GitHub CLI read pull request 42. All three related-tree replay tests were canceled before reaching the formatter.

Two later regression tests reproduced the unmatched backtick in the scope block and report table. With independent code spans, all 43 focused tests passed, including 13 scope and report tests, seven context-report tests, 20 replay prompt tests and the three previously canceled related-tree replay tests. The replay checks used scripted workers.

In the [paired reviews](2026-12-12-context-repositories.design.md#v8-the-paired-reviews) and [billing case](2026-12-12-context-repositories.design.md#v10-the-original-and-an-obsolete-copy), the Codex and Claude Code triage prompts put the policy path and checked quote in separate code spans. The Claude Code report kept both spans and its version 10 JSON preserved the exact quote. The Codex port with guidelines stopped in the decision phase, so it supplied no final report to inspect. The real quotes were plain sentences. The scripted cases cover embedded Markdown and HTML.
