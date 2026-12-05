# Product Requirements: The Codex plugin

Technical part: [2026-12-05-codex-plugin.design.md](2026-12-05-codex-plugin.design.md).

## Summary

deep-review reviews one change to a repository. Its engine is a Node program. The build puts the same engine in 2 artifacts under `dist/`: a plugin for Claude Code and a skill for Codex. This document defines its terms at the end, in the section [Terms](#terms).

A user of Claude Code installs the plugin with 2 commands, and the installed copy follows the last commit of the repository. A user of Codex copies the directory `dist/codex` by hand. Nothing tells that user that a newer engine exists. Thus the 2 installed engines can be different, also when each user follows the README. Issue [#145](https://github.com/josephjang/deep-review/issues/145) asks for an install of the same kind for Codex.

Codex now installs plugins from a Git repository. After this change, the repository is also a marketplace for Codex, and `dist/codex` is a Codex plugin. A user of Codex installs deep-review with these 2 commands:

```sh
codex plugin marketplace add josephjang/deep-review
codex plugin add deep-review@deep-review
```

The plugin contains the skill and the engine that the copied directory contains before this change. The user starts the skill with `$deep-review:deep-review`, because Codex puts the name of a plugin before the name of each of its skills. Codex starts the skill only when the user names it, as before this change.

Codex 0.174.0 gives the model only the first 8,000 bytes of the `SKILL.md` of such a plugin, and the skill text has 14,414 bytes. Thus `SKILL.md` keeps only the rules for each request and a pointer to each reference file. The other parts of the text move to 4 reference files. The model reads a reference file when a pointer tells it to ([R12](#r12-the-model-gets-all-of-skillmd-and-the-other-text-is-in-reference-files)).

Codex updates the installed copy from the repository when a session starts. The user can also update it with `codex plugin marketplace upgrade deep-review`. No person copies a directory.

The build gives each plugin a version. The version is the version of the package and 12 characters of a digest of the files of the plugin, such as `0.0.0+3f9c2a71d0be`. No person changes a number.

The engine, the review and the plugin for Claude Code do not change. The Claude skill stays one file ([R7](#r7-the-plugin-for-claude-code-does-not-change)). The measurements in this document ran with Codex CLI 0.174.0 on Linux, on 2026-12-05. The design gives each measurement and how it ran ([its section "Context"](2026-12-05-codex-plugin.design.md#context)).

## Problem

### The install for Codex is a copy by hand, and it has no update

The README gives one line for Codex: copy `dist/codex/**` to `~/.agents/skills/deep-review/`. The report on the skill surface recorded this as its first finding ([F1](../reports/2026-10-18-skill-surface.md#f1-the-codex-install-is-a-copy-by-hand-with-no-update-path)). It says that the user has no way to know which engine the copy holds, or that a newer engine exists. It also says that the author copied the directory by hand after each merge.

A copy that a person forgets stays old. Then a review in Codex runs an older engine than a review in Claude Code, and no message says so. The 2 reviews can give different results for the same change.

### The 2 commands of the issue install the wrong plugin today

Codex reads the catalog of Claude Code when a repository has no catalog for Codex. Before this change, the repository has only `.claude-plugin/marketplace.json`. Thus the 2 commands of the summary run without an error today, and they install the plugin for Claude Code in Codex.

That install is wrong in 3 ways. The text of its skill is the text for Claude Code, so it runs the engine with `--runtime claude`. Codex does not read the line `disable-model-invocation` of that skill. Thus Codex shows the skill to the model, and the model can start a review that the user did not ask for. Codex also registers the hook of the plugin for Claude Code, which reports a fault of Claude Code on Windows.

### The remedy of the report was a script, and Codex now has an install command

The report offered 2 remedies. The first is a paragraph in the README that tells the user how to compare the 2 engines. The second is an install script that the build writes. The repository built neither. Codex CLI now has the commands `codex plugin marketplace` and `codex plugin add`, which install a plugin from a Git repository and update it. An install path of Codex itself needs no script of deep-review.

### Codex cuts the skill text of the plugin at 8,000 bytes

The first review of the acceptance runs, on 2026-12-06, found a new problem. Codex printed a warning that the skill "exceeded the main prompt context limit and was truncated". The model got the first 8,000 bytes of `SKILL.md` and not its last 6,414 bytes. Codex put no mark at the cut, so the model did not know that text was absent. The lost text holds the answers, the exit codes, the publish step, the configuration and the rule that the model never edits the code itself.

In earlier sessions with Codex 0.164.0 and 0.167.0, the model got the whole text of the copied skill. Thus the limit is a failure that the plugin brings. The command of R10 and the tests did not show it, because no model runs in them. The design gives the measurement and the source ([C18 of the design](2026-12-05-codex-plugin.design.md#c18-codex-cuts-skillmd-of-the-plugin-at-8000-bytes)).

## Goals

A user of Codex installs deep-review with 2 commands and never copies a directory.

After a commit reaches the main branch, the next session of Codex gets the engine of that commit with no command of the user. The engine that Codex runs is then the engine that Claude Code runs.

The user starts the skill by its name, and Codex never starts it without that request.

A user who has the copied skill finds each step of the change to the plugin in the README.

The repository proves, with its own build, that the committed plugin is what the sources produce and that the 2 artifacts hold the same engine.

## Non-Goals

### NG1: A change of the engine or of the review

The engine, the roles, the commands of the skill and the checkpoint do not change. The bundle of the engine has the same bytes before and after this change. The text of the Codex skill changes in 2 ways only. First, the 2 places that name the skill change ([R3](#r3-the-user-starts-the-skill-as-deep-reviewdeep-review-and-only-the-user-starts-it)). Second, most of the text moves to reference files, and `SKILL.md` gets a pointer to each file and a list of the requests ([R12](#r12-the-model-gets-all-of-skillmd-and-the-other-text-is-in-reference-files)). The moved text keeps its bytes, except one sentence that refers to a paragraph in another file.

### NG2: A change of the plugin for Claude Code

The artifact `dist/claude` and the catalog `.claude-plugin/marketplace.json` keep their bytes. The Claude skill stays one file, and it does not get the split of the Codex skill ([R7](#r7-the-plugin-for-claude-code-does-not-change)). The plugin for Claude Code gets no version. Claude Code follows the last commit when a plugin has no version, and that decision stays ([D5 of the repository skeleton](2026-09-26-repository-skeleton.md#decisions)).

### NG3: The public plugin directory of OpenAI

This change does not submit the plugin to the public directory. The repository is public, and a user adds it as a marketplace by its name, with no credentials. A submission is a separate process of OpenAI, and it is a later change.

### NG4: The ChatGPT desktop app

The plugin documentation of OpenAI describes the install mostly for the ChatGPT desktop app ("Package your plugin", <https://developers.openai.com/plugins/build/plugins>). This change supports and measures the Codex CLI only. The README says so. The app can work with the same files, but no acceptance run shows it.

### NG5: Releases, tags and a pinned install

A user follows the main branch, as a user of Claude Code does. This change makes no release and no tag. Codex can pin a marketplace to a Git ref with `--ref`. A user is free to do so, but the README does not recommend a ref.

### NG6: A program that finds or removes the copied skill

The README tells the user to delete the copied skill. No command of deep-review looks for it, and the engine prints no warning about it. The engine cannot know which skills Codex loaded.

### NG7: Hooks, MCP servers and apps in the Codex plugin

The Codex plugin contains one skill and nothing else. The hook of the plugin for Claude Code reports a fault of the PowerShell tool of Claude Code, and it has no use in Codex.

### NG8: An install script of deep-review

The repository gets no script that copies the artifact to the machine of a user. The install command of Codex does that work.

## Requirements

### R1: The repository is a marketplace for Codex, and it lists one plugin

The repository has a catalog for Codex at `.agents/plugins/marketplace.json`. The catalog names the marketplace `deep-review`. It lists one plugin, `deep-review`, whose files are the directory `dist/codex`.

After `codex plugin marketplace add josephjang/deep-review` and `codex plugin add deep-review@deep-review`, `codex plugin list` shows `deep-review@deep-review` as installed and enabled. Codex reads the catalog for Codex and not the catalog of Claude Code. Thus the 2 commands no longer install the plugin for Claude Code.

### R2: The plugin contains the skill and the engine of the copied directory

The directory `dist/codex` is a plugin: a manifest `plugin.json` at its root, and the skill in `skills/deep-review/`. The skill directory contains what `dist/codex` contains before this change: `SKILL.md`, `agents/openai.yaml` and `engine/`, with the bundle, its sidecar and the roles. It also contains the directory `references/` with the 4 reference files of [R12](#r12-the-model-gets-all-of-skillmd-and-the-other-text-is-in-reference-files). The skill finds the engine in its own directory, as before this change.

The engine in `dist/codex` and the engine in `dist/claude` have the same bytes. The build fails when they differ ([R6](#r6-the-build-produces-the-plugin-and-verify-proves-it)).

### R3: The user starts the skill as `$deep-review:deep-review`, and only the user starts it

Codex names a skill of a plugin `<plugin>:<skill>`. The skill of this plugin is `deep-review:deep-review`, and the user starts it with `$deep-review:deep-review`. This is the same pair of names that Claude Code uses, `/deep-review:deep-review`.

A typed `$deep-review` does not select the skill of the plugin. Thus the 2 places of the skill that give its name change: the last sentence of the description in `SKILL.md`, and the `default_prompt` in `agents/openai.yaml`. Each names `$deep-review:deep-review` after this change. Other text of the skill changes only as [R12](#r12-the-model-gets-all-of-skillmd-and-the-other-text-is-in-reference-files) says: it moves to reference files, and `SKILL.md` gets the pointers.

The skill keeps `allow_implicit_invocation: false`. Codex does not show the skill to the model, so a session starts it only when the user names it.

### R4: Each plugin has a version that the build computes

The manifest of the Codex plugin has a `version`. Its form is `<version of the package>+<12 characters>`, such as `0.0.0+3f9c2a71d0be`. The 12 characters are the start of a SHA-256 digest of the files of the plugin. The build computes the version. A source file never states it.

Two artifacts with the same files have the same version. Two artifacts that differ in one byte have different versions. Thus the version of an installed copy tells which artifact it is. `codex plugin list` shows it.

The version has no order in time. A later artifact can have a version that sorts before an earlier one ([RK6](#rk6-the-versions-have-no-order-in-time)).

### R5: An installed copy follows the main branch

Codex updates an installed copy in 2 ways:

- When a session starts, Codex reads the last commit of the marketplace. If the commit is new, Codex installs the plugin of that commit in the background.
- `codex plugin marketplace upgrade deep-review` does the same when the user asks.

In each way, Codex replaces the installed copy when the commit of the marketplace is new. It does not compare versions for that. The user runs no other command, and `codex plugin add` is necessary only one time.

Codex 0.174.0 also has a third way that replaces the installed copy, and it is not an update from the main branch. A list of the plugins in a checkout of deep-review can install the plugin of that checkout ([RK11](#rk11-a-list-of-the-plugins-in-a-checkout-of-deep-review-can-replace-the-installed-copy)). The installed copy then has the files of the checkout until a later list or command installs the plugin of the main branch again.

The README states this behavior with the version of Codex that the acceptance runs used. It states only behavior that a measurement of this change showed ([PD6](#pd6-the-readme-states-only-what-a-measurement-showed)).

### R6: The build produces the plugin, and `verify` proves it

`npm run build` writes the Codex plugin to `dist/codex` from the sources under `skill/codex`, with the engine and the computed version. `npm run verify` fails when the committed `dist/codex` differs by one byte from what the build produces. A manifest with an old version is such a difference.

The build and `verify` also fail when the engine directories of the 2 artifacts differ. The message names the first file that differs.

The rule of the repository stays: nobody edits `dist/`.

### R7: The plugin for Claude Code does not change

After this change, `dist/claude` and `.claude-plugin/marketplace.json` have the bytes that they have before it. `claude plugin validate .` and `claude plugin validate dist/claude` pass. A user of Claude Code sees no difference.

The Claude skill stays one file, and it does not get the split of [R12](#r12-the-model-gets-all-of-skillmd-and-the-other-text-is-in-reference-files). The author decided this on 2026-12-06, after 2 reviews of the split and a survey of 116 skills ([TD11 of the design](2026-12-05-codex-plugin.design.md#td11-the-claude-skill-stays-one-file)). This decision reverses an earlier decision of the same day, which gave the Claude skill the same split as the Codex skill.

The design gives the reasons. Claude Code gives the model the whole skill, and the skill has about 3,700 tokens. After a compaction, Claude Code attaches the skill again, but not the files that the model read. Thus a split loses the moved rules after a compaction. Each read of a reference file can also ask the user for a permission. The test of the shared text needs no split of the Claude skill. It first puts the reference files of the Codex skill back in their places.

### R8: The README says how to install, start, update and remove the plugin

The section "Installing" of the README, under Codex, gives:

- the 2 commands of the install, and that Node 26 or newer and git are necessary
- the name `$deep-review:deep-review`
- the 2 ways of an update of R5, and the version of Codex that showed them
- that Codex prints a warning and keeps the old installed copy when an update at the start of a session fails
- how to see the installed version, with `codex plugin list`
- that the version of the plugin and the digest of the engine in a report have the same form, but different values
- that the path of the engine in the section "About this run" of a report tells which installed copy ran
- where the installed engine is, for a person who types a command of a report at a terminal
- how to install from a local checkout, and how to install again after `npm run build`
- how to remove the plugin and the marketplace
- what to do when an update removes the engine of a run in progress: name `$deep-review:deep-review` again ([RK3](#rk3-an-update-removes-the-engine-of-a-run-that-is-in-progress))
- that the measurements used the Codex CLI on Linux, and not Windows, macOS or the ChatGPT desktop app.

The section "Developing" of the README gives contributors the condition and the recovery of [RK11](#rk11-a-list-of-the-plugins-in-a-checkout-of-deep-review-can-replace-the-installed-copy). A session of Codex in a checkout of deep-review can replace the installed copy with the plugin of the checkout.

The line "Copy the built skill directory" leaves the README. The first paragraph of the README, its layout and `AGENTS.md` name `dist/codex` a Codex plugin.

### R9: The README gives the steps from the copied skill to the plugin

A user who has `~/.agents/skills/deep-review` does 3 steps:

1. Install the plugin with the 2 commands.
2. Delete the directory `~/.agents/skills/deep-review`.
3. Start a new session, and start the skill with `$deep-review:deep-review`.

The README says why step 2 is necessary. Codex loads the copied skill and the skill of the plugin together. The copied skill keeps the name `$deep-review`, and it runs its old engine until the user deletes it.

The README also names the 2 paths that change for a program that reads them. In the repository, the skill moves from `dist/codex/` to `dist/codex/skills/deep-review/`. On the machine of a user, the engine moves from `~/.agents/skills/deep-review/engine/main.mjs` to the installed copy, under `~/.codex/plugins/cache/deep-review/deep-review/<version>/skills/deep-review/engine/main.mjs`.

### R10: One command of the repository repeats the measurements of the install

`npm run smoke:codex-plugin` runs with the `codex` program of the machine, in a new and empty Codex home. It needs no account and no network. It runs with its own Git configuration and its own Codex home, in an empty directory. Thus no configuration of the user and no `AGENTS.md` of the checkout changes its result. It makes a Git marketplace of 2 commits from the files of the checkout, and it makes sure of these things:

- Codex installs the plugin at the first commit, with the version of its manifest and with the files of `dist/codex`.
- After the upgrade to the second commit, the installed copy has the files and the version of that commit. The first copy does not exist.
- At the first commit, the list of skills that Codex shows to the model does not contain the skill.
- The second commit permits Codex to start the skill by itself, as a control. Codex then shows the skill to the model with the name `deep-review:deep-review`.

The command prints the version of Codex. It is not part of `npm run check`, because it needs Codex on the machine. CI runs it in one job on Linux, with Codex 0.174.0 from npm ([PD10](#pd10-ci-runs-the-command-of-r10-with-a-pinned-codex)). A person runs it before the README names a new version of Codex, and then raises the version of the job.

### R11: The acceptance runs use the real repository and a real review

The command of R10 uses a local repository. The acceptance runs use GitHub and a real review, because a real run is the gate ([principle 12](../2026-11-05-vision.md#12-a-real-run-is-the-gate)). They run on Linux ([PD9](#pd9-the-acceptance-runs-use-linux-only)). They run before the merge, from the branch of the pull request. The default branch has only the catalog of Claude Code until the merge, so the install adds `--ref feat/codex-plugin` to the command of the README. The design records the results of these runs:

- An install with `codex plugin marketplace add josephjang/deep-review --ref feat/codex-plugin` at one commit of the branch, in a Codex home that has no deep-review. The engine of the installed copy has the digest of `dist/codex` at that commit.
- An update to a later commit of the branch in each of the 2 ways of R5, with `codex` and with `codex exec`. The engine of the installed copy then has the digest of the later commit.
- A review of a real pull request of this repository, which the user starts with `$deep-review:deep-review` from the installed plugin. The run reaches its report, and the report names the engine of the installed copy.
- A fix run from the installed plugin. Its fixers run the commands `claim` and `snapshot` of the installed engine from the sandbox of Codex.
- The 3 steps of R9 on a machine that has the copied skill. After them, Codex lists one skill of deep-review.
- A session in which the user types the old name, `$deep-review`, with only the plugin installed. The README says what the user sees.
- A session with 2 skills of the name `deep-review`, after a copy of the new `dist/codex` on top of an older copied skill. The user types `$deep-review`, and the design records which skill Codex uses, or that it uses none.
- A session in a checkout of deep-review. The checkout is at another commit of the branch, so its `dist/codex` differs from the installed copy. Its path sorts before the snapshot, such as `~/.cache/deep-review` when the Codex home is `~/.codex`. The user opens `/plugins` in `codex` in that checkout. The design records the output of `codex plugin list` and the digest of the installed engine. Then the user does the recovery of [RK11](#rk11-a-list-of-the-plugins-in-a-checkout-of-deep-review-can-replace-the-installed-copy), and the design records which way recovers the installed copy.
- A review during which the author moves the branch to a commit whose `dist/codex` differs. The author then starts a second `codex` session, and runs the next step of the first conversation. The design records what that step prints. The design also records if that step reads a reference file at the old path, and what the model then tells the user. Then the author names `$deep-review:deep-review` again, and the design records that the run continues.
- A review with `codex exec --json` from the installed plugin, after the split of [R12](#r12-the-model-gets-all-of-skillmd-and-the-other-text-is-in-reference-files). Its events contain no warning that the skill was truncated. The model reads `references/review.md` before the first command of the engine. The model also does a step that only a reference file states, such as the message with the `Scope:` line before the review starts.
- A later turn in the same conversation as that review, with `codex exec resume --last "<request>" --json`. The request answers a question of the run or commits its fixes. The model reads `references/answers.md` before the command of the engine.
- A new conversation that continues the run of that review, with a request of `references/answers.md`. The model reads `references/review.md` and then `references/answers.md` before the command of the engine.
- At the end, `codex plugin marketplace remove deep-review` removes the marketplace that `--ref` pinned to the branch, because the branch does not exist after the merge.

In the 3 runs after the split, the model reads each reference file whole. It does not read only the first lines of a file, such as with `sed -n 1,Np`. These runs use `-c approval_policy="never"` and `-s danger-full-access`. The first run of `codex exec` on 2026-12-06 used other settings and started no review, for a cause that is not known ([C18 of the design](2026-12-05-codex-plugin.design.md#c18-codex-cuts-skillmd-of-the-plugin-at-8000-bytes)). The design records the model and its settings for each run.

After the merge, one more check runs. It installs the plugin with the exact commands of the README, from the default branch and with no ref. The design records its result and the first measure of [M1](#m1-the-engine-of-a-codex-run-after-a-merge) in its section "Verification".

### R12: The model gets all of `SKILL.md`, and the other text is in reference files

The file `SKILL.md` of the Codex skill has 7,000 bytes or less, with its front matter. Codex gives the model the first 8,000 bytes of this file, so the model gets all of it ([C18 of the design](2026-12-05-codex-plugin.design.md#c18-codex-cuts-skillmd-of-the-plugin-at-8000-bytes)). A test fails when the file has more than 7,000 bytes. The Claude skill stays one file ([R7](#r7-the-plugin-for-claude-code-does-not-change)).

`SKILL.md` keeps the text that applies to each request. This text is the front matter, the first paragraph, the first paragraph of step 7 (exit code 2), step 8 and the last paragraph. The last paragraph is the rule that the model never reviews, fixes or commits the change another way. This rule also forbids a post to the pull request another way ([RK12](#rk12-the-model-does-not-read-a-reference-file)). `SKILL.md` also gets one pointer for each reference file, and a paragraph with a list of the requests.

The other text moves to 4 reference files in the directory `references/` of the skill. Each file has 8,000 bytes or less:

- `review.md`: steps 1 to 4, which start a review, resume it and show its result
- `answers.md`: steps 5 and 6, the commit of the fixes and the answers
- `check-unavailable.md`: the second paragraph of step 7, the answer to a `check-unavailable` blocker
- `other-requests.md`: the 3 paragraphs after step 8, about a finished run, the publish step and the configuration.

The moved text keeps its bytes and its step numbers. Thus a reference such as "the `main.mjs` of step 3" stays true in each file. One sentence of `check-unavailable.md` changes, because the configuration paragraph that it names is now in `other-requests.md`. Its words "the configuration paragraph below" become "the configuration paragraph of this skill". The new words name no file. The pointer of `check-unavailable.md` names both files.

The paragraph of the requests comes after the first paragraph. Its list gives the file of each request of the skill text. These requests are the start, the resume, the fix and the stop of a review, and its result. The list also names the commands `report`, `status` and `abandon`, a commit, an answer, a blocker, a finished run, a publish and the configuration.

The paragraph names `references/` with the words that the skill already uses for its engine: "this skill's directory, the one that holds this SKILL.md". Before the first command of the engine, for any request, the model reads `references/review.md` to its end. The other files use its step 3, so this rule applies also to a commit or an answer. Then the model reads the other file of the request to its end. Each read has the condition "unless its text is in front of you now". Thus the model reads a file again in a new conversation, and in a long conversation that no longer holds its text.

The files of the installed copy include the reference files and `engine/main.mjs`. The paragraph of the requests gives a rule for these files. If one is not there, the model asks the user to start the skill again by its name. This rule does not apply to a configuration file that the request creates. For such a file, the model follows the instructions of `config init`. An update of the installed copy can remove the files of a conversation ([RK3](#rk3-an-update-removes-the-engine-of-a-run-that-is-in-progress)).

Some kept words refer to text that is in another file after the split. These words stay, and the paragraph of the requests keeps them true:

- "Run each command below as it is written, alone", in the first paragraph. The commands are now in the reference files. The paragraph says that each rule of `SKILL.md` applies to the commands of a reference file.
- "`engine/main.mjs` is in this skill's directory, the one that holds this SKILL.md", in step 3 in `review.md`. A model that reads these words in `references/` can take `references/` as the directory. The paragraph says that in a reference file, these words name the directory of `SKILL.md`.
- "The same `main.mjs` with `status` in place of `review`", in the last paragraph. The command of the review is in `review.md`, and the model reads that file before each command of the engine.
- "the `main.mjs` of step 3" and "as step 4 says", in `answers.md` and `other-requests.md`. Steps 3 and 4 are in `review.md`, which the model reads first.

The words that change are the pointers, the paragraph of the requests, the sentence of `check-unavailable.md` and the last rule. Each reference file that `SKILL.md` names exists in the skill directory. Each file of `references/` has a pointer. No reference file names another reference file.

The 2 skills are still one text. A test puts the text of each reference file of the Codex skill in the place of its pointer. The result is the text before the split, with the paragraph of the requests, the changed sentence and the changed last rule. The tests of the skill text run on it. The test of the shared text compares this result with the Claude `SKILL.md`. The Claude skill has no paragraph of the requests, and it keeps the old sentence and the old last rule. Thus the test lists this text with the lines that each skill words in its own way.

## Metrics

### M1: The engine of a Codex run after a merge

After a commit reaches the main branch, the next review in Codex names its engine in the section "About this run" of the report. The measure is that this engine is the engine of `dist/` at the main branch. The user runs no command between the merge and the review. Before this change, the measure fails each time the author forgets the copy. The first measure is possible only after the merge, and the check after the merge of [R11](#r11-the-acceptance-runs-use-the-real-repository-and-a-real-review) records it.

### M2: The steps of an install

The measure is the number of steps in the README from a machine with Codex to a first review: 2 commands and the name of the skill. No step names a path of the file system.

### M3: The command of R10 on each version of Codex that the README names

The command passes in the job of CI, with the version of Codex that the README names ([PD10](#pd10-ci-runs-the-command-of-r10-with-a-pinned-codex)). When it fails on a later version, the behavior of Codex changed. Then a person reads the README and this proposal again.

## Product Decisions

### PD1: The plugin replaces the copied skill, and the repository offers one install

The README gives the plugin as the only install for Codex. This proposal rejects a second, documented install by copy. Two installs on one machine give 2 skills and 2 engines, which is the problem of this proposal.

The skill directory inside the plugin is still a complete skill. A person can copy `dist/codex/skills/deep-review` to a host that has no plugins. The README does not say so, and no test protects that use.

### PD2: The marketplace, the plugin and the skill keep the name `deep-review`

The name of the skill in Codex becomes `deep-review:deep-review`. This proposal rejects a shorter skill name, such as `review`. It gives `$deep-review:review` in Codex and leaves `/deep-review:deep-review` in Claude Code, so one product has 2 names. The repository skeleton chose the 3 equal names for Claude Code ([its D7](2026-09-26-repository-skeleton.md#decisions)), and this decision extends it to Codex.

The cost is that the name of the skill in Codex changes for each user who has the copied skill. The author decided to keep the name on 2026-12-05.

### PD3: Codex gets its own catalog

The repository gets a second catalog, `.agents/plugins/marketplace.json`, beside the catalog of Claude Code. Codex prefers it. This proposal rejects one catalog for the 2 hosts. Codex installs each plugin that the catalog of Claude Code lists, and that plugin is the one for Claude Code. The 2 hosts need different skill texts, so they need different plugins.

### PD4: The build computes the version, and no person changes a number

This proposal rejects a version that a person raises, for the reason that the repository skeleton gives ([its D5](2026-09-26-repository-skeleton.md#decisions)). In the proof of concept, a change of the engine shipped with no new version, and each install stayed on the old copy. A computed version changes exactly when a byte of the plugin changes, and `verify` fails on an old one.

This proposal also rejects a manifest with no version. Codex 0.174.0 installs such a plugin with the version `1.0.0` if its manifest is the portable `plugin.json` at the root. It uses the version `local` only for a manifest of an older format ([C4 of the design](2026-12-05-codex-plugin.design.md#c4-an-install-is-a-copy-in-a-directory-that-the-version-names)). The 2 ways of R5 still update the plugin. But the plugin documentation of OpenAI names the version as a required field for Codex, and it names the installed directory by the version. A host that updates only when the version changes then never updates a plugin whose version is always `1.0.0`.

### PD5: A user follows the main branch

The install of the README follows the default branch, with no ref. This is how the plugin for Claude Code works. A user who wants a fixed revision uses `--ref` of Codex. deep-review makes no promise about a ref, because it makes no release ([NG5](#ng5-releases-tags-and-a-pinned-install)).

### PD6: The README states only what a measurement showed

The documents of OpenAI do not say what `codex plugin marketplace upgrade` does to an installed plugin, or when Codex updates a marketplace by itself. The behavior of R5 comes from measurements with Codex 0.174.0 and from the source of that version. Thus the README names the version of Codex with each statement about an update. It states nothing about a later version.

### PD7: The skill stays in the plugin as one directory with its engine

The engine stays inside the skill directory, and the skill text keeps the sentence that says so. This proposal rejects an engine at the root of the plugin, which is its place in the plugin for Claude Code. Codex gives a skill no variable for the root of its plugin, so the skill text cannot name that place.

### PD8: The user deletes the copied skill by hand

No program removes `~/.agents/skills/deep-review`. deep-review did not put the directory there, and a user can keep other files in it. The README gives the step and the reason ([R9](#r9-the-readme-gives-the-steps-from-the-copied-skill-to-the-plugin)).

### PD9: The acceptance runs use Linux only

The acceptance runs of R11 and the command of R10 run on Linux. The author decided this on 2026-12-05. This proposal recommended Linux and Windows, because earlier acceptance runs of Codex ran on Windows, and the author decided against that.

No run of this change uses Windows or macOS. The README says that the measurements of the install used Linux. [RK10](#rk10-no-run-accepts-the-plugin-on-windows-or-macos) gives what is not known for the other 2 systems.

### PD10: CI runs the command of R10 with a pinned Codex

CI runs `npm run smoke:codex-plugin` in one job on Linux, `ubuntu-latest`. The job installs Codex from npm at a pinned version, `@openai/codex@0.174.0`, whose program is `codex`. The author decided this on 2026-12-05, after an explanation of the command. This decision replaces an earlier answer of the same day, which was that CI does not run the command, as this proposal recommended.

The reason is that the job checks the layout of the plugin, the catalog and the version against a real Codex at each push. Thus a change of the repository that breaks the install fails CI.

The version of Codex in the job is pinned, so CI does not see a new release of Codex. A person raises the version of the job, runs the command, and the README then names the new version. This keeps the rule that the README states only what a measurement showed ([PD6](#pd6-the-readme-states-only-what-a-measurement-showed)). The cost is one download of Codex in each run of the job.

## Against the vision note

This section compares this proposal with the vision note of 2026-11-05. The proposal departs from no principle by design. But it accepts one risk against principles 5 and 6, and the section below names it. It replaces 1 requirement and extends 2 decisions of the repository skeleton, and it names each.

### V1: The vision, a change does not wait for a person

The vision says that the development moves at the speed of agents. Before this change, a merged change of the engine reaches Codex only after a person copies a directory. That copy is a wait for a person between a merge and its use. After this change, the next session of Codex has the merged engine.

### Principles 1 to 10, the record and what reaches the person

This proposal changes no verdict, no decision, no question, no report and no review on a pull request. It changes where the files of the skill are and how they reach a machine.

But the split of the skill text touches principles 5 and 6 ([principle 5](../2026-11-05-vision.md#5-the-core-the-questions-and-the-departures-come-first-wherever-the-review-reaches-a-reader), [principle 6](../2026-11-05-vision.md#6-easy-to-understand-with-little-context)). After the split, the rules that relay a result are in the reference files, such as the rule to show the brief as printed. The model has these rules only after a read. If it skips the read, it can show the result in its own words ([RK12](#rk12-the-model-does-not-read-a-reference-file)). That text can leave out the core of the change, a question or a departure. It can also give them after the evidence, or in a form that needs more context.

The proposal accepts this risk. The paragraph of the requests tells the model to read each file before the command of the engine. The last rule of `SKILL.md` forbids a post to the pull request another way, so a review on a pull request comes only from `publish`. The acceptance runs show the reads in a first turn, in a later turn and in a new conversation ([R11](#r11-the-acceptance-runs-use-the-real-repository-and-a-real-review)). This proposal does not change what the other principles of 1 to 10 cover.

### Principle 11, recovery without a person

The principle says that deep-review builds recovery when a run shows the need, and not before. No run showed one of the 3 failures below. Thus the proposal builds nothing for them:

- no version with an order in time ([RK6](#rk6-the-versions-have-no-order-in-time))
- no protection of a run against an update ([RK3](#rk3-an-update-removes-the-engine-of-a-run-that-is-in-progress))
- no program that finds the copied skill ([NG6](#ng6-a-program-that-finds-or-removes-the-copied-skill)).

RK2, RK3 and RK6 say what this proposal knows about each failure.

The principle also does not permit a blocker without a documented action. An update during a run is such a blocker. RK3 documents the action: the user names the skill again, and the engine of the new installed copy continues the run.

A measurement of the review showed one more failure: a list of the plugins in a checkout of deep-review can replace the installed copy ([RK11](#rk11-a-list-of-the-plugins-in-a-checkout-of-deep-review-can-replace-the-installed-copy)). The author decided on 2026-12-05 to accept it. The proposal builds nothing for it, and the README gives its condition and its recovery.

### Principle 12, a real run is the gate

The command of R10 is an offline check, and it does not accept this change alone. R11 requires an install from GitHub, a real review and a real fix run from the installed plugin. The fix run is necessary because its fixers call the installed engine from the sandbox of Codex, at a path that no earlier run used.

The acceptance runs use Linux only ([PD9](#pd9-the-acceptance-runs-use-linux-only)). Thus no real run accepts the plugin on Windows or macOS, and RK10 names that limit.

The first review of the acceptance runs showed the reason for this principle. The command of R10 and `npm run check` passed. But in the real review, the model got only the first 8,000 bytes of the skill text ([C18 of the design](2026-12-05-codex-plugin.design.md#c18-codex-cuts-skillmd-of-the-plugin-at-8000-bytes)). No offline check runs a model. R12 adds a test of the size, but only a real run shows that the model reads a reference file. Thus R11 adds a review after the split.

### R4 of the repository skeleton, a copy gives Codex the skill

The repository skeleton requires that a copy of `dist/codex` to `~/.agents/skills/deep-review` gives Codex the skill ([its R4](2026-09-26-repository-skeleton.md#requirements)). This proposal replaces that requirement with R1 and R2. After this change, such a copy gives a skill at a deeper path, and the README does not offer it.

### D5 of the repository skeleton, no version and users track commits

D5 gives the plugin manifest no version, so that users track commits. The manifest of the Codex plugin gets a version. But the build computes it, and users still track commits. The reason of D5 stays true: no engine ships under an old number.

### D7 of the repository skeleton, the names

D7 says that the copied skill replaces the skill of the proof of concept in Codex. It also says that the decision needs a new look if the two must exist together. After this change, the skill of the plugin has the name `deep-review:deep-review`, and a copied skill has the name `deep-review`. They can exist together, and R9 tells the user to delete the copied one.

## Risks

### RK1: Codex changes a behavior that its documents do not state

This proposal uses 3 behaviors that the documents of OpenAI do not state in full:

- the update of R5
- the order in which Codex looks for a catalog
- the name of a skill of a plugin.

They come from measurements and from the source of Codex 0.174.0. A later version can change each of them. Then an install can stop its updates, or it can read the catalog of Claude Code again.

The command of R10 shows such a change in one run. The README names the version that the measurements used. The risk stays for the time between a release of Codex and the next run of that command.

### RK2: A user keeps the copied skill and runs the old engine

A user who installs the plugin and does not delete the copied skill has 2 skills. A typed `$deep-review` starts the copied skill with its old engine, and no message says so. This is the problem of this proposal, on one machine.

The README gives the step and the reason. The new `default_prompt` names the skill of the plugin. The section "About this run" of each report names the path of the engine that ran, so a user who looks sees the old directory. This proposal accepts the risk, because the engine cannot know which skills Codex loaded.

### RK3: An update removes the engine of a run that is in progress

Each change of `dist/codex` gives a new version, and Codex installs a new version to a new directory. Codex then deletes the directories of the older versions (source: `store.rs:648-655` and `remove_old_plugin_versions` at `store.rs:693`, and measured in the review). A review takes many minutes. A commit that changes `dist/codex` can reach the main branch during a run. Then the next start of a program of Codex updates the installed copy ([R5](#r5-an-installed-copy-follows-the-main-branch)).

The update starts when an app server of Codex starts. The interactive `codex`, `codex exec` and the IDE extension each start one. `codex exec` runs its app server in its own process (source: `exec/src/lib.rs:27-28,233`, `in_process.rs:634` and `message_processor.rs:602-619`). The workers of deep-review do not start the update. They run with `--ignore-user-config` and `features.plugins=false` (`src/runtime/codex.ts`), and the update needs plugins (`manager.rs:3180`).

After Codex deletes the old directory, these steps of the run fail:

- each process that the run starts later, because the engine starts each process through its own file `main.mjs` (`guardEntry` in `src/runtime/process.ts`)
- the commands `claim` and `snapshot` of the fixers, which name the path of the engine that started the run (`src/review/controller.ts`)
- the steps `commit`, `answer` and the continuation with `--fix` later in the same conversation, because they run the engine at the old path. After [R12](#r12-the-model-gets-all-of-skillmd-and-the-other-text-is-in-reference-files), steps 2 to 6 of the skill text give these commands, in `skill/codex/skills/deep-review/references/review.md` and `answers.md`.
- the read of a reference file later in the same conversation, such as `answers.md` or `other-requests.md`, because the model reads it at the old path. This read fails before any command of the engine.

The run does not lose its record, because the ledger is in the repository under review and not in the installed copy. The action is to name `$deep-review:deep-review` again and to ask for the same step. If a file of the installed copy does not exist, `SKILL.md` tells the model to give the user this action ([R12](#r12-the-model-gets-all-of-skillmd-and-the-other-text-is-in-reference-files)). The skill then runs the engine of the new installed copy, and that engine continues the run from its ledger. The acceptance runs show what the run prints when its engine is gone, and that the action continues the run ([R11](#r11-the-acceptance-runs-use-the-real-repository-and-a-real-review)).

A run does not pin its engine, but it pins the digest of its roles (`resumePinned` in `src/review/controller.ts`). If the update changed no role, the new engine continues the run. If the update changed a role, the new engine refuses the run. Its message names 2 actions: run it with the roles of its start (`--roles <dir>`), or abandon it. The roles of the start are the directory `roles/` of deep-review at the commit of the start.

The author accepted the risk on 2026-12-05 with this action, and the engine does not change ([NG1](#ng1-a-change-of-the-engine-or-of-the-review)). The README gives the action ([R8](#r8-the-readme-says-how-to-install-start-update-and-remove-the-plugin)).

### RK4: A command in an older report names a directory that is gone

The section "About this run" of a report gives the path of the engine, for a person who types a command at a terminal. The path contains the version. After an update, a report of an earlier run names a directory that does not exist.

The same is true for Claude Code, whose installed directory has the name of a commit. `deep-review report` writes the copy of a report again with the path of the engine that runs it. The README says where the installed engine is ([R8](#r8-the-readme-says-how-to-install-start-update-and-remove-the-plugin)). This proposal accepts the risk.

### RK5: A program that reads the old paths breaks

After this change, `dist/codex/SKILL.md` and `dist/codex/engine/main.mjs` do not exist. A script that copies `dist/codex/**` to `~/.agents/skills/deep-review/` then makes a skill at a deeper path.

If an older copy is there, Codex has 2 skills with the name `deep-review`. The result of a typed `$deep-review` is then not known. One part of the source of Codex selects neither skill. Another part can use the first of them with no message, and that skill can be the old one ([C8 of the design](2026-12-05-codex-plugin.design.md#c8-a-typed-name-selects-only-a-skill-with-that-full-name)). An acceptance run records what occurs ([R11](#r11-the-acceptance-runs-use-the-real-repository-and-a-real-review)).

A program that calls the engine at `~/.agents/skills/deep-review/engine/main.mjs` calls an old engine, and after R9 it finds no file. The author keeps one such program outside the repository. The change is a breaking change for these programs. The pull request says so first, and R9 names the new paths.

### RK6: The versions have no order in time

Codex keeps one version of a plugin. When it cannot remove the directory of the old version, 2 directories exist, and Codex uses the one whose version sorts last. A computed version sorts by its digest. Thus, in that failure, Codex can keep the old copy, and it reports an error.

The failure needs a directory that the system refuses to remove, such as a file that a program holds open on Windows. A version with an order in time needs a number that a person raises, or the history of git. The build cannot read that history from the files alone. The design rejects both ([TD3 of the design](2026-12-05-codex-plugin.design.md#td3-the-version-is-the-version-of-the-package-and-a-digest-of-the-files)). This proposal accepts the risk until a run shows it.

### RK7: The install clones the whole repository

Codex clones the whole repository for a marketplace, and it clones again for each update. The repository holds the sources, the tests and each committed bundle, about 11 MiB today. The repository is public, so the install needs no credentials.

Codex can clone only the 2 directories that the plugin needs, with `--sparse .agents/plugins --sparse dist/codex`. The README gives that form in one sentence, for a user for whom the clone is slow.

### RK8: An older Codex has no plugin commands

A version of Codex without `codex plugin` cannot install the plugin. This proposal does not know the first version that has the commands. The README names the version that the acceptance runs used, and it tells the user to update Codex.

### RK9: The catalog for Codex is removed or invalid

If `.agents/plugins/marketplace.json` is absent or Codex cannot read it, Codex reads the catalog of Claude Code and installs the wrong plugin, as before this change. A test makes sure that the file exists, that it lists one plugin, and that the directory of that plugin is `dist/codex`.

### RK10: No run accepts the plugin on Windows or macOS

The measurements and the acceptance runs use Linux ([PD9](#pd9-the-acceptance-runs-use-linux-only)). 3 behaviors can be different on Windows. The path of an installed copy contains a `+`. Codex also removes a directory at each update, and Windows refuses that when a program holds a file open. Last, the sandbox mode `elevated` of Codex runs commands as a separate user, and no run shows if that user can read `%USERPROFILE%\.codex`. If it cannot, the fixers of a fix run in that mode cannot run the installed engine ([C17 of the design](2026-12-05-codex-plugin.design.md#c17-the-sandbox-of-codex-runs-the-installed-engine-on-linux)).

A user on Windows or macOS can find a failure that no run of this change showed. The README names the system of the measurements. The command of R10 runs on each system that has Codex, so a person on that system can repeat the measurements with one command. The author accepted the risk on 2026-12-05.

### RK11: A list of the plugins in a checkout of deep-review can replace the installed copy

After this change, each checkout of deep-review is also a marketplace with the name `deep-review`, and its plugin has the plugin ID `deep-review@deep-review`. Codex 0.174.0 can list the plugins for a session in a checkout. It can then install the plugin of the checkout in place of the installed copy ([C16 of the design](2026-12-05-codex-plugin.design.md#c16-a-list-of-the-plugins-in-a-checkout-of-deep-review-can-replace-the-installed-copy)). A review then runs the engine of the checkout, and `codex plugin list` shows the version of the checkout.

2 conditions must be true. A person runs Codex with a current directory in a checkout of deep-review. The path of that checkout sorts before `<Codex home>/.tmp/marketplaces/deep-review`, the snapshot. Examples are a checkout at `/code/deep-review` or at `C:\Projects\deep-review`, or a Codex home at a path that sorts after the checkout. A checkout under the home directory, such as `~/projects/deep-review`, sorts after `~/.codex`, because `.` sorts before letters. The replacement has an effect only when the `dist/codex` of the checkout differs from the installed copy.

The interactive `codex` lists the plugins only for `/plugins` and after a command that changes a plugin or a marketplace. `codex exec` does not list them. The plugin views of the IDE extension and of the app can list them too.

The recovery is `/plugins` in a session of `codex` outside each checkout of deep-review, or `codex plugin add deep-review@deep-review` again. The acceptance runs show which of the 2 recovers the installed copy ([R11](#r11-the-acceptance-runs-use-the-real-repository-and-a-real-review)). A constant version does not prevent the risk ([TD3 of the design](2026-12-05-codex-plugin.design.md#td3-the-version-is-the-version-of-the-package-and-a-digest-of-the-files)). The README tells contributors the condition and the recovery ([R8](#r8-the-readme-says-how-to-install-start-update-and-remove-the-plugin)). The author accepted the risk on 2026-12-05.

### RK12: The model does not read a reference file

A pointer only tells the model to read a file. The model can skip the read, and then it does not know the steps of that file. It can then do the step in its own way, or show a result in its own words.

Before a review, the risk is small. `SKILL.md` contains no command of the engine, so without `references/review.md` the model cannot start a review. It must read the file, or it must say that it cannot use the skill. If a session has the skill instructions of Codex, they tell the model to read each file that a skill names ([C19 of the design](2026-12-05-codex-plugin.design.md#c19-the-model-gets-the-path-of-skillmd-and-a-rule-for-the-files-that-a-skill-names)).

For a later request, the risk is larger. The brief of a run prints each `deep-review answer` command in full. A model that did not read `answers.md` can run that command, and the engine records the answer correctly. But the rules of step 6 for its result then do not apply, such as the rule to show the brief as printed.

The publish step has the largest risk of a later request. Its rule "post nothing to the pull request another way" is in `other-requests.md`. A model that skips that file can post its own summary of the review with `gh`. That post is public, and it is hard to undo. Thus the last rule of `SKILL.md` also forbids a post to the pull request another way, and the model has that rule without a read.

This risk goes against principles 5 and 6 of the vision note, and the proposal accepts it ([its section "Against the vision note"](#principles-1-to-10-the-record-and-what-reaches-the-person)). A result in the words of the model can leave out the core of the change, a question or a departure. It can also give them in a form that needs more context.

The acceptance runs show that the model reads `references/review.md` before the first command of the engine. They also show that it reads `references/answers.md` before an answer or a commit, in a later turn and in a new conversation ([R11](#r11-the-acceptance-runs-use-the-real-repository-and-a-real-review)). The author chose this split on 2026-12-06 with the acceptance runs as the proof that the model reads a file ([TD9 of the design](2026-12-05-codex-plugin.design.md#td9-the-skill-is-a-router-to-4-reference-files)).

## Open Questions

No open question stays in these requirements. On 2026-12-05 the author answered each of the 3 open questions that these requirements had. Each answer is now a product decision. The list gives the decision for each question:

- the name of the skill in Codex: [PD2](#pd2-the-marketplace-the-plugin-and-the-skill-keep-the-name-deep-review)
- the operating systems of the acceptance runs: [PD9](#pd9-the-acceptance-runs-use-linux-only)
- the command of R10 in CI: [PD10](#pd10-ci-runs-the-command-of-r10-with-a-pinned-codex).

The author decided against the recommendation of this proposal in PD9 and in PD10. The design has open questions that only the acceptance runs can answer ([its section "Open Questions"](2026-12-05-codex-plugin.design.md#open-questions)).

## Terms

This document and the design use the terms below. They also use the terms of the vision note ([its section "Terms"](../2026-11-05-vision.md#terms)). The 2 documents use rules of language from Simplified Technical English (ASD-STE100). The rules are common words with one meaning, short sentences, simple verb forms and the active voice.

- **Engine**: the Node program of deep-review, one bundled file `engine/main.mjs` with its sidecar `engine.json` and a copy of the roles.
- **Artifact**: one directory under `dist/` that the build writes for one host, `dist/claude` or `dist/codex`.
- **Host**: the program in which a user starts deep-review, which is Claude Code or Codex.
- **Skill**: a directory with a file `SKILL.md` and its reference files, the text that tells the model of a host how to run the engine.
- **Skill text**: the text of `SKILL.md` and of its reference files.
- **Reference file**: a file in the directory `references/` of a skill. It holds a part of the skill text, and the model reads it when a pointer tells it to.
- **Pointer**: a sentence of `SKILL.md` that names a reference file and says when the model reads it.
- **Working directories**: the directories in which Claude Code reads a file with no permission. They are the directory in which the session starts and the directories that the user adds.
- **Plugin**: a directory that a host installs as one unit, with a manifest and one or more skills.
- **Plugin ID**: the name of a plugin and the name of its marketplace, as `<plugin>@<marketplace>`, such as `deep-review@deep-review`.
- **Manifest**: the file `plugin.json` of a plugin, which gives its name, its version and its description.
- **Marketplace**: a source from which a host installs plugins. Here it is this Git repository.
- **Catalog**: the file of a marketplace that lists its plugins: `.agents/plugins/marketplace.json` for Codex, and `.claude-plugin/marketplace.json` for Claude Code.
- **Codex home**: the directory in which Codex keeps its own files, `~/.codex` unless the variable `CODEX_HOME` names another.
- **Snapshot**: the clone of a Git marketplace that Codex keeps in the Codex home.
- **Installed copy**: the files of a plugin that Codex copied from the snapshot to its cache, and that a session loads.
- **Copied skill**: the directory `~/.agents/skills/deep-review` that a user made by hand from `dist/codex`, which is the install before this change.
- **Version**: the value of `version` in the manifest of the Codex plugin, which the build computes from the files of the plugin.
- **Acceptance runs**: the real installs and reviews of R11, which accept this change.
- **Turn**: one message of the user and the work of the model on it, up to the answer of the model. A conversation has one or more turns.
