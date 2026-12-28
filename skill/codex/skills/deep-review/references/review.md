1. Decide the scope from what the user asked for:
   - the uncommitted changes in the worktree: `--worktree`
   - the last commit of a clean tree: `--last-commit`
   - the user's branch: `--branch`, adding `--base <rev>` when the user
     names what the branch starts from
   - everything since a ref: `--ref <ref>`
   - a range ending at HEAD: `--from <rev> --to HEAD`, adding
     `--merge-base` to measure from the merge base
   - a pull request on GitHub: `--pr <number>`, or `--pr <URL>` when the
     user gives the pull request's URL
   With no instruction, pass no scope flag: the engine chooses the scope
   its configuration names. Add `--path <path>` for each path the
   user limited the review to. `--budget-usd` does not apply to Codex,
   which reports no cost; do not pass it.
   When the user supplies guidelines for the namer, use the operator-only
   setting `related.context` for up to 5 exact host/path names. It reads
   Markdown on their default branches when `related.repositories` or
   `related.owners` is nonempty. Keep the lists separate. Only the last
   2 permit code, and a policy quote requires an exact target or a
   listed owner. Do not grant code access to read guidelines. For a new
   run, `--set 'related.context=[]'` disables guidelines. To disable all
   related reads, give both `--set 'related.repositories=[]'` and
   `--set 'related.owners=[]'`. A clone in `related.clones` can supply
   commits. A fetch can transfer a whole commit. The checkpoint retains
   private material and readers can see quotes. A resume keeps recorded
   inputs and failures.
2. Decide whether to fix. When the user asks for the findings to be
   fixed or applied, add `--fix`. When a read-only run of the same
   change has finished and the change is unchanged since, the same
   command with `--fix` continues that run and reviews nothing again,
   so the fixes are of the findings the user read. The engine surveys
   the repository for its checks itself; add
   `--check <kind>=<command>` only for a check command the user names,
   and `--no-check <kind>` only for a check the user says to skip (kind
   `build`, `typecheck`, `lint` or `test`): each settles its kind over
   the survey. Before you run it, tell the
   user that the engine's workers will edit the working tree, that it
   runs the check commands it chose from the repository, and that the
   run commits nothing. Without such a request, do not pass `--fix`: the
   review then edits nothing and runs no check. With `--fix` on Windows,
   also tell the user that the workers that edit run with no sandbox and
   with network access unless the user names
   `--codex-windows-sandbox unelevated`, under which they cannot run most
   build and test commands, or `--codex-windows-sandbox elevated`, which
   needs Codex's elevated setup; pass that flag only when the user names
   it.
3. First find out what the run will review. Run this from the
   repository and wait for it to exit. `engine/main.mjs` is in this
   skill's directory, the one that holds this SKILL.md:

   node "<this skill's directory>/engine/main.mjs" status

   When it prints no line that starts with `Run `, no run is active. Run
   this from the repository, with the flags the review below takes, and
   wait for it to exit:

   node "<this skill's directory>/engine/main.mjs" config show --runtime codex <scope flags> [--fix]

   When it exits 0, write the user a message before your next tool call,
   in this same reply: copy its `Scope:` line and the `budget.usd` line
   under its `Settings:` into a code block, character for character, and
   below it say whether the run fixes.
   When `status` prints a `Run ` line instead, that run is active and the
   review below resumes it: run no `config show`, and in that message
   copy the `Run `, `Scope:` and `Settings:` lines of `status` into a
   code block, character for character, and say that the review
   continues that run with the scope and the settings it recorded and
   ignores the scope flags.
   The user does not see the command's output, so this message is where
   they see the scope. Then, in the same reply, start the review at once;
   the message does not end your turn: do not ask the user to confirm,
   and do not wait for an answer. A user who sees a wrong scope stops the
   review before it has spent much; until its fixes phase the run has
   edited nothing. When the user stops it because its scope is wrong,
   end its command, then `abandon` it as this SKILL.md says, before you
   run the corrected request, so that the next review starts a new run
   rather than resume this one. When `config show` exits with code 2,
   show stderr verbatim and stop, as step 7 says for a refusal.

   Run the review from the repository, with the longest timeout you can,
   and wait for it to exit:

   node "<this skill's directory>/engine/main.mjs" review --runtime codex <scope flags> [--fix]

   When the command returns to you before it exits, poll it until it
   exits, and do not end your turn while it runs: `codex exec` stops a
   command that still runs when the turn ends.

   A review takes many minutes, a fix run longer. Do not poll the
   ledger, read the checkpoint or inspect the workers while it runs; the
   engine prints its progress on stderr. If the command is interrupted,
   run the same command again: it continues from the last step its ledger
   holds and pays for no completed worker twice.
4. Exit code 0: stdout ends with the top of the run's brief: its title,
   the line of the change and the line of the risk, the status line,
   What needs you and Before you merge as the report has them, and a
   line that names `report --fixes`; its last line is the report's path.
   Show the lines
   before the path to the user in a code block, as printed, then show
   the path and say the report is theirs to read: it starts with the
   brief, and a block for each finding and the evidence follow. Put them
   in the last message of the turn, after any other command you run. The
   report can name a related repository that the run did not read, and
   it gives the action for it. Missing guidelines are a separate gap.
   The full report gives policy quotes with the chosen code.
   `report --json` requires a version 12 reader. A skipped phase has
   `related: null`. Otherwise `related.context` lists the inputs (empty
   for older runs), and a tree source of kind `context` names the policy
   repository, commit, path and quote. Older runs need their matching
   `--roles` if the role digest differs. Do
   not summarize, quote or interpret the findings beyond those lines.
   Answer the user in the language that the user writes, and quote ids,
   paths and commands as printed. After a run with `--fix` that ran its
   fix pass, also say that the fixes are in the working tree,
   uncommitted, one patch per finding as the report's Patches lists them,
   and offer to commit them. When stderr says that a run of `--pr` has
   no finding to fix and ends with its read-only report, say that
   instead, and offer nothing to commit.
   After a run of `--pr`, with or without `--fix`, also offer to post its review
   on the pull request. After a run of `--pr` with `--fix`, offer to post
   it before the fixes are pushed to the branch of the pull request, and
   say why: a push moves the head of the pull request, and `publish`
   refuses a head that is not the one the run reviewed.
   When the user asks for more on one finding, run the `main.mjs` of
   step 3 with only `report --finding <number>`, with the number that
   the brief shows. When the user asks for the whole result, run it with
   only `report --brief`; when the user asks what the run changed, with
   only `report --fixes`; when the user asks for the statistics of the
   run, with only `report --stats`. Show the lines before the path as
   printed, the Markdown of `--brief`, `--finding` and `--stats` as
   Markdown, and then the path.
