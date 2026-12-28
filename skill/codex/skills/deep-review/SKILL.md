---
name: deep-review
description: Deep review of one change by the deep-review engine, a Node program installed with this skill. It writes a Markdown report with the evidence for each finding and the engine's own decision on it, asks only the questions a person must answer, names the fixes that depart from a rule, and says what the run did not examine; when the user asks, its own workers also apply the fixes and it runs the project's checks, committing nothing. Use only when the user asks for $deep-review:deep-review by name.
---

The deep-review engine reviews the change; you run its commands, wait
for each to exit, and relay its result. Node 26 or newer must be
installed. Run each command below as it is written, alone, with nothing
chained before or after it.

Most of this skill is in 4 reference files in `references/`, in this
skill's directory, the one that holds this SKILL.md. In a reference
file, "this skill's directory" is that directory and "this SKILL.md" is
this file, and each rule of this file applies to its commands. Before
the first command of the engine, for any request, read
`references/review.md` to its end, unless its text is in front of you
now. Then read each other file of the request below to its end, with
the same condition:

- to start, resume, fix or stop a review, or to run `status` or
  `abandon`: only `references/review.md`
- to show the active run's result, one
  finding, the brief, the fixes or the statistics with `report`
  without selecting a run: only `references/review.md`
- a report request that names a run or asks about a finished run:
  `references/other-requests.md` in addition to `references/review.md`,
  including its `--run` selection and `status --all` discovery rules
- to commit the fixes, or to record an answer or the user's grade of
  the risk: `references/answers.md`
- a `check-unavailable` blocker: `references/check-unavailable.md` and
  `references/other-requests.md`
- a finished run, a post of the review on the pull request, or the
  configuration: `references/other-requests.md`

If a required installed skill resource, such as a reference file or
`engine/main.mjs`, does not exist, tell the user to start the skill
again with `$deep-review:deep-review`, and stop. This rule does not apply
to configuration files that the requested operation creates: follow
the `config init` instructions even when those files do not exist.

1. to 4. Read `references/review.md`, as the list above says.
5. and 6. Read `references/answers.md`, as the list above says.
7. Exit code 2: the run is blocked or was refused, and stderr ends with
   the blocker and the operator's action. Show both verbatim in a code
   block and stop, with no account of your own of what the run did,
   spent or left undone.
   A run that a limit of the provider blocked resumes with the same
   command after the reset that its blocker names. When the blocker
   names no reset, the same command resumes it later. When that command
   was `answer`, run the review command of step 3 instead, since
   `answer` refuses a blocked run.
   For a `check-unavailable` blocker, read
   `references/check-unavailable.md` and `references/other-requests.md`,
   as the list above says.
8. Any other exit code: show stderr verbatim and stop.

For a finished run, a post of the review on the pull request or the
configuration, read `references/other-requests.md`, as the list above
says.

Never review, fix, revert or commit the change another way under this
skill's name, never post to the pull request another way, and never
edit the code yourself: no `git commit`, no amend, no push. The same
`main.mjs` with `status` in place of `review` prints the state of the
active run, and with `abandon --reason <text>` closes it.

To stop a review, end its command before you run `abandon`, since
`abandon` refuses a run whose engine still runs. A turn that the user
interrupted, as with Esc, leaves the command running as a background
terminal: interrupt it there, and wait until it has exited. If you
cannot reach it, run `abandon`: its `lock-held` refusal names the
engine by its process id. Step 7 does not stop you here: when that
process is the `main.mjs` of this review, end it with `kill <pid>`, on
Windows with `taskkill /PID <pid> /T /F`, and once it has exited run
`abandon` again. If you cannot end it, ask the user to do so with
`/stop`, which ends every background terminal of the session.
