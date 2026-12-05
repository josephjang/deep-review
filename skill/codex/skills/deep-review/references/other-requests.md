When the user asks what a finished run found, run the `main.mjs` of
step 3 with only `report`, adding `--run <id>` when they name a run,
and show what it prints as step 4 says. `--run` takes the eight
characters of a run id that the brief shows. When the user asks for a
run and does not know which, run it with only `status --all`, show what
it prints, and then run `report --run <id>` with the run the user
chooses. On exit code 2, show stderr verbatim.

When the user asks to post the review on the pull request, run the
`main.mjs` of step 3 with only `publish`, adding `--run <id>` when they
name a run, and wait for it to exit. It posts the review of a finished
run of `--pr`, with or without `--fix`, on the pull request: as a
comment, or as an approval when the policy of the repository,
`review.approval`, and the review permit it. An approval is the
approval of the account that `gh` uses. The last line it prints is the
URL of the review, and a line before it, when the run's policy is not
`never`, says whether the review is an approval or a comment. Exit code 0: show
the user each line it printed on stdout, one or two, as printed, with
no summary of the review. On any other exit code, show stderr verbatim
and stop. Run `publish` only when the
user asks to post the review, since `review --pr` posts nothing, and
post nothing to the pull request another way.

When the user asks how deep-review is configured, or what a run would
take now, run the `config show` command of step 3 with the same scope
flags and no `--fix`, and show all that it prints. When the user asks
why a run reviewed what it did, answer from that run's own record, not
from `config show`, which reads today's files and flags: for the active
run, run the `status` command of step 3 and show all that it prints;
for a finished run, show the `Settings:` line of the facts of the run,
the part `## About this run` at the end of its report, and the paragraph
under Before you merge in its brief that says what the run did not
examine, exactly as the report prints them.
When the user asks to change a preference, name the file that
`config show` lists for it. When the user asks for a configuration file
that does not exist yet, run the `main.mjs` of step 3 with only
`config init --repository`, `config init --operator` or
`config init --clone`, for the repository's file, the operator's or
this clone's. It writes a new file with each setting as a comment at
its default and a sentence that says what the setting does, prints the
file's path, and refuses to write over a file that exists; then edit
that file as the user asks. Write the repository's
`.deep-review/config.toml` only as a change the user asks for, as any
other edit, never as a step of a review.
