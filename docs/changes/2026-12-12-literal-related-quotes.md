# Change Proposal: Display related-source quotations literally

## Summary

Checked quotations identify why a related repository was selected. Ordinary commit, pull-request and file quotations currently interpret embedded Markdown, which can hide an HTML comment or turn quoted syntax into a link. The author answered the presentation question with "Display all checked quotes literally."

## Requirements

### R1: Keep checked words visible

Render checked quotations from every source as literal text so Markdown and HTML cannot hide or reinterpret their contents. Apply this rule to both the scope block and the report, including context sources.

### R2: Preserve the surrounding structure

Keep quotations on one line and retain report table escaping. Embedded backticks must not close the quotation's code span. Source validation, target selection and recorded quote bytes remain unchanged.

## Decisions

### D1: Share literal rendering across source kinds

Use the existing code-span formatter in `selectionWords` for every source. Normalize line breaks and Unicode line separators for display, as context quotations already do. Update the scope and report expectations that previously required double-quoted ordinary quotations.

### D2: Replace interpreted ordinary quotations

Preserving their earlier Markdown interpretation was the default while the question awaited an answer. The author's answer replaces that default: quoted syntax is evidence a reader must see, even when it was intended as formatted prose in its original source.

## Non-goals

### N1: Change selection or other report fields

Do not change quote matching, permission checks, provenance labels or the formatting of the namer's reason.

## Test strategy

### T1: Exercise each source and Markdown boundary

Check ordinary and context sources with plain text, HTML comments, links, backticks, spaces and line separators. Check report rows with pipes and newlines. Run the new assertions against the old formatter, then verify the fixed scope, report, context-report and replay tests alongside typechecking and focused linting.

## Against the vision note

### V1: Preserve visible evidence and the author's decision

Principles 1, 6 and 9 of the [vision note](../2026-11-05-vision.md) call for inspectable evidence, understandable reporting and rules that retain answers. Literal quotations keep the checked words visible and record the author's rule without changing which repository a review selects.

## Verification

The updated scope and report tests failed eight assertions against the old formatter, including a report row that emitted its HTML comment and link outside a code span. All 11 scope and report tests pass with the fix, as do the four context-report tests. Typechecking and typed linting of the edited TypeScript files pass.

The broader replay check could not reach the formatter: its setup timed out after 120 seconds while invoking the fake GitHub CLI to read pull request 42, canceling its three tests. The engine's final checks and real review remain required; no replay success or release validation is claimed here.
