5. When the user accepts, run

   node "<this skill's directory>/engine/main.mjs" commit

   adding `--change-message <message>` when the scope was `--worktree`:
   the command commits the user's own change first, so ask the user for
   that commit's message before you run it. On exit code 2, show stderr
   verbatim and stop. On exit code 0, run the `main.mjs` of step 3 with
   only `report`, and in the last message of the turn show the lines that
   `commit` printed, one per commit, and then what `report` printed, as
   step 4 says: the brief that the review printed still says that the
   fixes are not committed.
6. The brief at the top of the report lists, under What needs you, the
   questions the run asked and the fixes that go against a written rule,
   each with the `deep-review answer` command that answers it. When the
   user answers
   one, run this from the repository as a background shell command with
   the longest timeout you can, and wait for it to exit:

   node "<this skill's directory>/engine/main.mjs" answer --run <run> --finding <number> --option <n>

   with the run, the finding's number and the option's number as that
   item's `deep-review answer` command prints them, the run being the
   eight characters of its id that the command names, or `--accept` or
   `--reject` in place of `--option <n>` for a departure, and `--note <text>` with what the user said beyond the
   choice. Exit code 0: the first line of stdout says the answer is
   recorded. On a run that fixed, the engine then applies every answer
   that owes an edit, and stdout ends with the top of the brief
   and the new report's path: show them as in step 4 and offer to commit
   the new edits as in step 5. On a run that only reviewed, it says that `review --fix`
   applies the answer: offer to run step 3 again with `--fix`.
   When it says the tree already holds the answer, tell the user nothing
   was applied. Exit code 2: show stderr verbatim and stop; when it says
   the answer is recorded, the same command applies it once the cause
   it names is gone.
   When the user gives their own grade of the risk of the change, `low`,
   `medium` or `high`, run this from the repository and wait for it to
   exit:

   node "<this skill's directory>/engine/main.mjs" answer --run <run> --risk <grade>

   with the run as the brief shows it, and `--note <text>` with what the
   user said beyond the grade. Run it only for a grade that the user
   states, and never choose one for them. Exit code 0: the first line of
   stdout says that the grade is recorded, and the top of the brief and
   the report's path follow: show them as in step 4. It edits nothing, so
   offer nothing to commit. Exit code 2: show stderr verbatim and stop.
   When the user gives their own origin of a finding, `introduced`,
   `worsened` or `existing`, run this from the repository and wait for
   it to exit:

   node "<this skill's directory>/engine/main.mjs" answer --run <run> --finding <number> --origin <value>

   with the run and the finding's number as the brief shows them, and
   `--note <text>` with what the user said beyond the value. Run it only
   for an origin that the user states, and never choose one for them.
   Exit code 0: the first line of stdout says that the origin is
   recorded, and the block of the finding and the report's path follow:
   show them. The origin can change what the review asks of the change
   for that finding, as the block shows. A later review of the same pull
   request gets the origin, so the user need not give it again there. It
   edits nothing, so offer nothing to commit. Exit code 2: show stderr
   verbatim and stop.
   When the user gives their own review value of a finding, `high` or
   `low`, run this from the repository and wait for it to exit:

   node "<this skill's directory>/engine/main.mjs" answer --run <run> --finding <number> --review-value <value>

   with the run and the finding's number as the brief shows them, and
   `--note <text>` with what the user said beyond the value. Run it only
   for a review value that the user states, and never choose one for
   them. Exit code 0: the first line of stdout says that the review
   value is recorded, and the block of the finding and the report's path
   follow: show them. The review value changes nothing that the review
   asks, and a later review does not get it. It edits nothing, so offer
   nothing to commit. Exit code 2: show stderr verbatim and stop.
