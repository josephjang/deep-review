---
name: deep-review
description: Deep review of one change by the deep-review engine, a Node program installed with this skill. It writes a Markdown report with the evidence for each finding and the engine's own decision on it, asks only the questions a person must answer, names the fixes that depart from a rule, and says what the run did not examine; when the user asks, its own workers also apply the fixes and it runs the project's checks, committing nothing. Use only when the user asks for $deep-review:deep-review by name.
---

The deep-review engine reviews the change; you run its commands, wait
for each to exit, and relay its result. Node 26 or newer must be
installed. Run each command below as it is written, alone, with nothing
chained before or after it.

Steps 1 to 4: `references/review.md`.
Steps 5 and 6: `references/answers.md`.
7. Exit code 2: the run is blocked or was refused, and stderr ends with
   the blocker and the operator's action. Show both verbatim in a code
   block and stop, with no account of your own of what the run did,
   spent or left undone.
   The `check-unavailable` blocker: `references/check-unavailable.md`.
8. Any other exit code: show stderr verbatim and stop.

A finished run, a post and the configuration: `references/other-requests.md`.

Never review, fix, revert or commit the change another way under this
skill's name, and never edit the code yourself: no `git commit`, no
amend, no push. The same `main.mjs` with `status` in place of `review`
prints the state of the active run, and with `abandon --reason <text>`
closes it.
