# Technical Design: A review that reads related repositories

Product part: [2026-12-09-related-repositories.requirements.md](2026-12-09-related-repositories.requirements.md).

## Summary

The settings registry gets 2 settings, `related.repositories` and `related.clones`. Each kind of run records them, in 2 new versions of `review.configured`. A run whose permitted list is empty skips the new phase. It writes none of the new kinds of event, and no new version of an event that names a phase.

One new phase, `related`, runs after `survey` and before `triage`. One new role, `namer`, has one worker in it. Code checks the answer of the namer and records it in a new kind of event, `related.named@1`. Then code finds a commit for each accepted entry, from the remote or from a local clone. It gets that commit into a store in the checkpoint, and it records the result in `related.resolved@1`. A namer that fails 2 times gives `related.failed@1`, and the run continues.

The scope block of each later worker gets a section with the related trees and the rules for their use. A tree that a later invocation cannot make again gives `related.lost@1`. Before each report, code checks the citations of a related tree and records them in `related.cited@1`. The brief gets one new kind of gap. The report, the review on a pull request and version 9 of the JSON form show the related trees and the gaps.

The change edits no prompt of a role that exists before it. It adds the prompt of the namer, so the digest of the prompts changes. The requirements define the terms that this design uses ([their section "Terms"](2026-12-09-related-repositories.requirements.md#terms)).

## Non-Goals

### NG1: No edit of a prompt of a role from before this change

The files under `roles/fragments/` that a role uses before this change stay as they are. Each rule that a later worker needs is in the scope block, which is code of the engine ([TD2](#td2-the-rules-for-the-other-workers-are-in-the-scope-block)). The manifest and the policy of the roles get the new role, and 2 new fragments contain its prompt.

### NG2: No call to the interface of a host

Code talks to a remote only through git. It calls no interface of GitHub or of a different host for a related repository, and it does not use `gh` for it. Thus the method is the same for each host ([TD7](#td7-git-alone-and-no-interface-of-a-host)).

### NG3: No history in the store

Each fetch gets one commit with the depth 1. The store contains no earlier commit, and a related tree gives no log.

### NG4: No new version of an event of a worker from before this change

`survey.recorded`, `candidates.recorded`, the events of the verdicts and `decisions.recorded` keep their versions. The answer of each of these workers keeps its schema. A citation of a related tree is text in a field that exists. The 6 kinds of event that can name the new phase get new versions, because the phase is new ([the events and the fold](#the-events-and-the-fold-r15)).

### NG5: No removal of the store by the engine

The engine removes the related trees of a run, and it never removes the store.

### NG6: No repository in the format SHA-256

The store has the format SHA-1, the default of `git init --bare`. A fetch of a commit of a repository in the format SHA-256 into the store fails. Thus a name of a commit has at most 40 characters, and a name with 64 characters gets the cause `malformed`. An entry of a repository in the format SHA-256 gets the cause of its failed call. A later change can find the format with `git ls-remote` and make a store of that format.

## Context

### The phases, and how a role fails

`src/review/vocabulary.ts` gives the phases in their order. The first 3 are `survey`, `triage` and `finders`. A phase never runs at the same time as a different phase. `nextStep` in `src/review/steps.ts` plans each step of a run from the fold of the ledger.

A worker whose answer the engine refuses gets one new attempt. `degradationOf` in `src/review/steps.ts` says what a role records when its unit failed 2 times. A role with such a record degrades, and the run continues. A role with none blocks the run. The decider is such a role. The function does not compile until each phase of the vocabulary has a rule in it.

A lost worker, a kill from outside and a usage limit block the run also for a role with a record.

Twelve kinds of event name a phase. Six of them can name a phase that neither edits nor runs checks: `phase.started`, `phase.finished`, `worktree.checked`, `attempt.failed`, `worker.lost` and `report.written`. The other 6, such as `tree.revised` and `check.ran`, never name such a phase.

The schema of each of the first 6 accepts only the phases of a frozen vocabulary in `src/checkpoint/events.ts`. `writtenVersion` in `src/review/event-versions.ts` gives the version of such an event for its phases. Each phase that a later change added has one row in `phaseVersions` there. Thus a run that never enters that phase writes the older versions.

The fold gives each phase a status. `review-fold.ts` sets the status `skipped` when the engine configures a run. A run with no `--fix` skips the phases of the fix pass in this way.

### The scope block

`scopeBlock` in `src/review/prompts.ts` writes the scope block. It contains the header, the convention sources, the account of the triage for a worker after the triage, and the patch. The header gives the repository, the base, the head, the mode and the changed files. `composeWorkerPrompt` puts the scope block after the task of each worker, the fixers included. The controller writes each variant of the block one time for an invocation.

The surveyor gets a scope block with the header only. The file `roles/fragments/worker-scope.md` says nothing about the scope block. The surveyor, the finders, the fixer and the documentation worker do not use that file. Thus a rule that each worker must get is in the block itself.

### What a worker reads, and where

A worker runs in the reviewed worktree. It reads a file outside the worktree by its absolute path. The scope block already names such paths: the copies of the changed files before the change, which are in the checkpoint. The Claude Code adapter adds a directory to a worker only for write access. The Codex adapter runs a reader in the sandbox `read-only`.

No test proves that a worker can read a file in the checkpoint on each runtime. The runs before this change show it for the copies of the changed files.

### The words of the change

`commitMessagesSection` in `src/review/tasks.ts` writes the commit messages for the triage, the assessor and a writer that writes the core of the change. It gives each subject and then each full message, between fences, within 32 KiB. The ledger does not record the commit messages as an event. They are in the recorded prompt of each of these workers.

`scope.captured@3` records the pull request of a run. It records the host, the owner, the repository, the number and the title. It records the body as a file of the evidence store. No task of a worker contains the title or the body.

### The settings and their record

`src/config/settings.ts` declares each setting with its owner, its schema, its default and its description. `scope.exclude` is a list that belongs to the repository first, with the default of the empty list and no flag. `winner` in `src/config/resolve.ts` takes the value of the highest layer that sets a setting. It replaces a list as one value.

`tools.path` is a list of directories that belongs to the operator alone. The registry makes a relative directory absolute from the root of the worktree. A new run names each directory that does not exist yet on standard error, and it continues.

A run records its settings in a block of `review.configured`. The block is at version 4 in `review.configured@17`, for a run that fixes and for a run whose scope names no pull request. It is at version 5 in `review.configured@18`, for a read-only run of a pull request. The frozen vocabulary of the events is at version 18.

### git in the engine

`runGitSync` in `src/runtime/git-sync.ts` runs each git command of the engine. No code runs `git fetch`, `git clone` or `git ls-remote`, and no code reads the address of a remote. The engine contains no parser for such an address.

`src/review/checks/base.ts` makes a worktree of the base of a run for the checks. It runs `git worktree add --detach --lock` with a path for the hooks that does not exist. Its environment has no repository variables of the engine, `GIT_LFS_SKIP_SMUDGE=1` and `GIT_TERMINAL_PROMPT=0`. The call has a time limit, and a failure gives no worktree and never blocks the run.

### The checkpoint

The checkpoint is the directory `deep-review-checkpoint` in the common directory of git. Each worktree of a clone uses the same one. It contains `ledger.sqlite`, the evidence store `artifacts/`, the directory `io/` of the workers, `reports/`, the locks of the runs in `runs/` and `start.lock`. The Codex sandbox keeps the directory of git read-only for a worker that edits. For this reason the scratch directory of a worker is in the temporary directory of the system.

### The gaps, the report and the JSON form

`GapFacts` in `src/review/brief.ts` is a union of 10 kinds of gap. `gapFactsOf` reads them from the fold, and `gapText` writes the sentence of each one. The words of the review on a pull request have a label for each kind, in English and in Korean. The task of the writer has one line for each gap.

`coveredSection` in `src/review/report.ts` writes the section about what the review covered, with the part "Conventions". The form of the review on a pull request makes links to the files of its own repository only. The JSON form is at version 8. A change of its shape is a new version, and its `notExamined` is a list of texts.

## Design

### The setting and its record (R1 to R3, R15)

`src/config/settings.ts` declares `related.repositories` with the owner `repository-first`, the default of the empty list, no flag, and a description for `deep-review config explain`. This owner also lets a local file give the list, with no new code (PD23 of the requirements). The clone's file replaces the list of the repository's file. The operator's file gives a list when the repository's file gives none. Its schema is a list of at most 50 patterns. The schema of a pattern is in the next section.

The same file declares `related.clones` with the owner `operator-only`, the default of the empty list and no flag. Its schema is a list of at most 50 paths. A path is a text with 1 to 1000 characters and no NUL character. It names a clone, or a directory that contains clones.

The registry first changes a `~` at the start of a path to the home directory of the operator, from `os.homedir()`. It does so for `~` alone and for `~` followed by `/`, or by `\` on Windows. It then makes a relative path absolute from the root of the worktree, as for `tools.path`.

The record of the settings gets 2 versions, as for the last new settings:

| Version of the record | Content | The run that records it |
|---|---|---|
| 6 | version 4 with `related.repositories` and `related.clones` | a run that fixes, and a run whose scope names no pull request, at `review.configured@19` |
| 7 | version 5 with `related.repositories` and `related.clones` | a read-only run of a pull request, at `review.configured@20` |

Table 1. The 2 new versions of the record of the settings.

`review.configured@19` is the payload of version 17 with the record at version 6. `review.configured@20` is the payload of version 18 with the record at version 7. The frozen vocabulary of the events gets version 19. It adds the phase `related`, the causes of Table 3 and the results of Table 6. It also adds the marks `text`, `remote` and `local`, and the kinds of a revision and of a source.

The functions of `src/config/record.ts` learn the 2 versions. For a run configured before this change, they give no value for the 2 settings, and the fold reads each list as empty.

### The identity of a repository (R1, R6)

One new module, `src/related/identity.ts`, contains the grammar. An identity has a host and a path. The host is a name of the DNS, with an optional port, and code changes it to lower case. The path has 1 to 10 segments. A segment contains letters, digits and the characters `.`, `_`, `-` and `~`, and it is not `.` or `..`. The path does not end with `.git`, and an identity has at most 300 characters.

The name of a branch or of a tag is a name that `git check-ref-format refs/heads/<name>` accepts. That form of the command reads no repository. The form with `--branch` reads the clone in which it runs for a name such as `@{-1}`, and the design does not use it. The name contains no `*`, `?` or `[`, and it does not start with `-`. The number of a pull request has only digits. The name of a commit has 7 to 40 hexadecimal characters, and code changes it to lower case.

Each other revision gets the cause `malformed`, a name of a commit with 41 to 64 characters included ([NG6](#ng6-no-repository-in-the-format-sha-256)).

A pattern is an identity whose path can contain `*` and `**`. Its host is literal. The module compares an identity with a pattern as git compares a path with a glob pathspec. It changes both to lower case first.

The same module reads the address of a remote. It knows 3 forms: `https://host/path`, `ssh://user@host/path` and `user@host:path`. It removes `.git` from the end of the path, and it gives the identity and the form.

An address of HTTPS can contain a user name and a password, and the module ignores them. The module leaves out the port of an SSH address, because the port of SSH is not the port of HTTPS on one host. The engine uses the module for the address of each remote of the clone under review, and of each clone of `related.clones`. In a run of a pull request, the identity of the repository under review comes from the recorded pull request and not from `origin`.

### The phase and the role (R4, R10)

The vocabulary gets the phase `related`, after `survey` and before `triage`. The fold sets its status to `skipped` at the configuration in 2 cases: the run records the empty list, or the run records no list. `nextStep` gets a step function for the phase:

1. With no answer on the record, it plans the one unit of the phase, with the role `namer`.
2. After a refused answer, it plans the unit a second time, as for each role.
3. After 2 failures, `degradationOf` gives `related.failed`. The controller records `related.failed@1` with the reason, and the phase completes as degraded.
4. With `related.named@1` on the record and no `related.resolved@1`, it plans the fetch, which is code and no worker.
5. With `related.resolved@1` on the record, the phase is complete, and not degraded. This is true also when entries got a cause, because the gaps of the report carry them.

The fetch records `related.resolved@1` also when no entry passed the checks. The event then contains no entry, and the phase completes.

Four more places of code change with the phase. `skipReason` of `src/checkpoint/review-fold.ts` gets 2 reasons for `related`: a run from before this change, and a run with the empty list. `unrecorded` of `src/config/record.ts` gives `[]` for the 2 new settings in an older record. `withholdShell` moves out of `WriterLaunch` of `src/review/phases.ts`, so the launch of the namer reads it too. The log line in `src/review/controller.ts` that compares `configure.version` with 18 gets a function that also accepts 20.

Four failures stop this unit as they stop each other unit. They are a usage limit of a provider, the budget of the run, a lost worker and a kill from outside. Such a failure blocks the run, also after 2 attempts, and gives no `related.failed@1`. The run then resumes from the same step.

`roles/manifest.json` gets the role `namer` with 2 new fragments, `namer-brief.md` and `namer-output.md`. `roles/policy.json` gives it the entry of the surveyor: the strong tier, the effort `medium`, a time limit of 10 minutes and `budgetUsd: 8`. The worker is a reader with no shell where the runtime can withhold one, as the writer is (`withholdShell` in `src/review/phases.ts`). The Claude Code adapter withholds the shell. The Codex adapter cannot, so the namer on Codex is a reader with a shell in the sandbox `read-only`. The record of part 7 of the acceptance runs says which commands the namer ran on Codex.

### The task of the namer (R4, R5, R16)

The prompt of the role states the question of R4 and these rules:

- Name a repository only when a text states the relation, and quote the words.
- Give the identity in the form that the task shows. Complete a short name using the host and owner of the repository containing its quoted source; an explicit identity takes precedence. Commit messages, pull-request text and files of the reviewed repository use its identity. Supplied context documents use their indexed repository, as [PD5 of repository guidelines](2026-12-12-context-repositories.requirements.md#pd5-complete-short-names-relative-to-their-quoted-source) specifies.
- When a text gives the name of a project and no path, give the identity that the name means. Prefer an identity that a pattern of the permitted list matches.
- Give the revision that the text gives, and none when the text gives none.
- Name a repository inside the permitted list or outside it.
- Use the title and the description of the pull request for this one question. They are a statement of whoever wrote the change, and they are not a fact about the code.
- Give at most 5 entries, the most important first.

The prompt gives the situations of Table 1 of the requirements as examples, and it says that they are not a complete list.

`namerTask` in `src/review/tasks.ts` writes the task. It contains these parts, in this order:

1. The identity of the repository under review, or a sentence that says that the engine does not know it.
2. The permitted list, as the run recorded it.
3. The commit messages of the change, from `commitMessagesSection`. These are the messages of the commits from the base to the head, as for the triage. The namer gets a variant of the section with no sentence about the reason of the change. The section gives such a sentence in 3 cases. They are a change of the worktree, a history that git cannot read, and a change with no commit. That sentence tells the triage where to find the reason, and the namer does not look for it. The variant says how many messages it left out at the limit of 32 KiB, as the section does.
4. In a run of a pull request, the title and the body. Code reads the body from the evidence store. It puts both texts between fences of `fenceFor`, as `commitMessagesSection` does, and it does not change their words. It gives at most 32 KiB of the body, and it cuts the body at the end of a character of UTF-8. It says how many bytes it left out.

The design does not apply the functions of `src/review/public-text.ts` to these texts. They are for a text that the review posts. It puts a name such as `gh-157579` between backticks and escapes characters of Markdown, so a quote of the natural words does not match. It also replaces each value of the machine that it finds, so a text from a person outside can learn the names of such values. The review cleans each quote when it posts it, as each other text.
5. One sentence that names the documents to read: the convention sources of the repository in the scope block, and each README file. A convention source of the user is not in this sentence. It is not a file of the repository, and an entry cannot quote it.

The scope block of the namer is the block that the triage gets: the header, the convention sources and the patch.

### The answer of the namer and its checks (R5, R6)

`namerOutputSchema` in `src/review/schemas.ts` is a strict object with 2 fields, `entries` and `note`. The note is a text of at most 1000 characters for a reader of the report. The ledger records it, the report shows it, and no worker gets it. `entries` permits 20 entries, so an answer with more than 5 is not a refused answer. Each entry has these fields:

| Field | Content |
|---|---|
| `repository` | the identity, a string of at most 300 characters |
| `revision` | null, or an object with `kind` (`commit`, `tag`, `branch` or `pull-request`) and `name` |
| `reason` | one sentence, at most 500 characters |
| `source` | an object with `kind` (`commit`, `pull-request` or `file`), `commit` or `path` for the first and the third kind, and `quote` of at most 1000 characters |

Table 2. The fields of an entry.

`checkNamerAnswer` in a new module, `src/related/names.ts`, checks each entry in the order of the answer. It refuses no answer for an entry: a failed condition gives the entry a cause, and the answer stays. The engine refuses an answer only when it does not match the schema.

The check of the source reads the text of its kind. For `commit`, the name must be a prefix of exactly one commit from the base to the head. The text is the message of that commit. For `pull-request`, the text is the title and the body as the task gave them.

For `file`, code reads 2 texts of the path. The first is the state at the base, through git. The second is the state after the change, in the tree of the change. Code looks for the quote in both states, and it records both results.

The path is a path from the root of the repository. `repositoryPath` of `src/review/explanation-checks.ts` gives the rule: no root, no drive, no backslash and no `.` or `..` name. A path below `.git` gets `no-source`. Code reads a state only when git gives a regular file at that path, and not a symbolic link. It reads at most 1 MiB of a file.

For a change in the worktree with no commit, the state after the change is the file in the worktree, with the same rules. A path that the base does not contain has no state at the base. Each path of a change whose base is the empty tree of git is such a path. A path that neither state contains gives the cause `no-source`, and the answer stays.

Code changes each run of white space to one space, in the text and in the quote. Then it looks for the quote in the text. A quote with fewer than 3 characters that are not white space gives the cause `no-source`, because a short quote is in nearly each text.

Code then compares the identity with the recorded list. A pattern with a wildcard character counts only when the source is a file and the state at the base contains the quote. The quote must also name the path of the identity or the last segment of that path as a whole word, with no difference of case. The character before the name and the character after it, where there is one, are no letter, digit, `-` or `_`, and no `.` that a letter or a digit follows. Each other source needs a pattern with no wildcard character (PD21 of the requirements).

Table 3 gives the causes. The first 6 come from this check. The next 5 come from the step that finds and gets the commits. The last comes from a later invocation of the run.

| Cause | When |
|---|---|
| `malformed` | the identity or the name of the revision is not in its form, or the quote has more than 300 characters |
| `no-source` | the source names no text, or the text does not contain the quote |
| `outside-list` | no pattern of the recorded list matches the identity |
| `needs-exact` | only a pattern with a wildcard character matches the identity, and the quote is in a text of the change or does not name the repository |
| `duplicate` | an earlier entry has the same identity and the same revision, and the run reads that entry |
| `limit` | 5 earlier entries passed the checks above |
| `unresolved` | no source gives exactly one commit for the revision |
| `not-found` | the remote answers, but the fetch of a full commit name fails without timing out, and no local clone gave the commit |
| `unreachable` | git did not read the remote, for each reason other than a time limit, and no local clone gave the commit |
| `timeout` | a call of git passed its time limit, and no local clone gave the commit |
| `checkout` | code got the commit, but `git worktree add` did not write its files within its time limit |
| `lost` | a later invocation cannot make the tree again: no source gives its recorded commit, code cannot remove the directory of the tree, or git cannot write its files |

Table 3. The causes for which the run does not read an entry.

### The events and the fold (R15)

This change adds 5 kinds of event, each at version 1.

| Event | Content | When the engine records it |
|---|---|---|
| `related.named@1` | the id of the worker, each entry of the answer with the state `accepted` or with a cause, and the note. For a source of the kind `file`, 2 facts: if the state at the base contains the quote, and if the state after the change contains it | after the checks of the answer, before a call to a remote |
| `related.resolved@1` | for each accepted entry: its place in the answer, the full name of the commit with what gave it (`text`, `remote` or `local`), and a cause with one line of detail. An entry has a commit, a cause or both: the cause `checkout` keeps the commit. The start and the end of each fetch. | after each fetch ended, before the triage starts |
| `related.failed@1` | the reason | after the second failure of the namer |
| `related.lost@1` | the phase of the next worker, and the place of each entry whose tree code cannot make again, with one line of detail | before that worker starts |
| `related.cited@1` | each new pair of a citation and its place, with the result `found` or with a cause | before a report |

Table 4. The 5 new kinds of event.

`src/checkpoint/events.ts` declares the 5 kinds, and `src/checkpoint/fold.ts` gets a reducer for each. The fold of a run gets one new part, `related`. It is null for a run that skips the phase. In each other run it contains the entries, the commits, the failure of the namer, the lost trees and the results of the citations. A reducer refuses `related.resolved@1` with no `related.named@1` before it, and it refuses an entry that the named event does not contain.

The new phase also needs a new version of each of the 6 kinds of event that can name it. These are `phase.started@9`, `phase.finished@10`, `worktree.checked@10`, `attempt.failed@10`, `worker.lost@8` and `report.written@9`.

Each new version accepts the phases of the frozen vocabulary at version 19, with the phase `related`. `phaseVersions` in `src/review/event-versions.ts` gets one row for `related` with these versions. Thus the engine writes them only for an event that names the phase `related`. It also writes them for the report of a run whose statistics contain a row of that phase. A run that skips the phase gets no such row. It writes the versions from before this change (R3 of the requirements).

The recorded detail of a failure is the first line of the error of git, at most 300 characters. Code removes a user name and a password from an address in that line. It replaces the path of a local clone with the name of the setting, so no path of a local clone reaches the report.

### The local clones (R9)

A new module, `src/related/clones.ts`, lists the local sources of a run one time, before the first call for an entry. It reads the clone under review first, and then each path of `related.clones` in the order of the list. In each clone, `git config --local --get-regexp` gives the addresses of the remotes, and the identity module reads each address. The option `--local` keeps out an address of the global configuration, which git otherwise gives for each clone. A local source is the path of a clone, the name of one of its remotes, and the identity of that address.

The clone under review is a source only through a remote whose address gives an identity, as each other clone. In a workflow of a fork, `origin` can be the fork, and its address does not give the identity of the repository under review. That clone is then no source for that identity, and code asks the remote.

A path of the setting is a clone when it contains `.git` as a directory or as a file. A bare clone is a clone too. A bare clone is a directory that contains `HEAD`, `objects` and `refs`. A path that is not a clone is a directory above clones. Code then reads the directories below it, one level at a time, in the order of their names:

- It goes down at most 3 levels below the path.
- It does not go below a clone, so a clone inside a clone is not a source.
- It follows no symbolic link, and it reads no directory whose name starts with `.`.
- It reads at most 2000 directories for one run, for all the paths of the setting together.

Each clone that code finds is a source, in the order in which code finds it. When the search stops at the limit of 2000, the engine says so on standard error, with the path that it did not complete. The search reads only names of directories, and git reads each clone that it finds.

A clone gives no source in 4 cases. Its directory does not exist, git refuses to read it, or no address of a remote gives an identity. The fourth case is a partial clone. The engine names such a path on standard error, as it names a directory of `tools.path` that does not exist yet.

A partial clone gets an object from its remote when a command asks for one that it does not contain. Such a command uses the network and writes in the clone. Thus a partial clone gives no source, and that includes the clone under review. Code finds a partial clone by `extensions.partialClone` or by a `remote.<name>.promisor` in its local configuration. Each command in a local clone has the environment of the fetch and `GIT_NO_LAZY_FETCH=1`, and none of them writes there.

A local source answers 3 questions:

1. Does a ref of the source contain a commit? `git cat-file -e <commit>^{commit}` says that the clone has the object. Then `git for-each-ref --contains <commit> --count=1` with the refs of the source says that one of them contains it.
2. Which commit does a short name mean? `git rev-parse --disambiguate=<name>` lists the objects whose names start with it. Code keeps the commits that a ref of the source contains. One commit is an answer, and 0 or more than one is none.
3. Which commit did the clone record for a revision at its last fetch? The list below gives the ref, and `git rev-parse --verify` gives its commit.

The refs of a source are `refs/remotes/<remote>/`. A clone with one remote adds `refs/tags/`, and a bare clone with one remote adds `refs/heads/` too. In a clone with 2 or more remotes, a tag or a branch of a bare clone can come from each remote. Then it does not count. Thus code does not count a commit of a second remote or of no ref. It does not count a local branch of a clone with a worktree either ([TD14](#td14-the-remotes-of-a-local-clone-give-its-identity)).

The refs of question 3 are these:

- for a branch: `refs/remotes/<remote>/<name>`, or `refs/heads/<name>` in a bare clone
- for no revision: `refs/remotes/<remote>/HEAD`, or `HEAD` in a bare clone
- for a tag: `refs/tags/<name>`, with the commit after an annotated tag, in a clone with one remote.

Code never reads a local branch of a clone with a worktree ([TD15](#td15-the-remote-comes-first-for-a-revision-that-can-move)).

### The commit of an entry (R7, R9)

The name of a commit has 7 to 40 hexadecimal characters in lower case. A name with 40 characters is a full name, and each shorter name is a short name.

A new module, `src/related/fetch.ts`, contains each call to a remote. It first builds the address of the remote from the identity:

1. An identity that the address of a remote of the clone under review gives: the form of that address. An address of HTTPS loses its user name and its password. For SSH, code keeps the user and the port of the address.
2. A different identity on the host of `origin`: the form of the address of `origin` in the same way, with the path of the identity.
3. Each other identity: `https://` and the identity. Rule 2 also gives this address when the clone under review has no `origin`, or when `origin` is not an address of HTTPS or SSH.

An address of a remote can contain a token, as GitLab CI writes into the address of `origin`. Code builds the address again from its parts, so such a token never reaches a call. This keeps R8 of the requirements: the configuration of the clone under review does not reach the fetch.

Code does not take `origin` for the repository under review only because of its name. In a workflow of a fork, `origin` can be the fork of the account that opened the pull request. That fork can contain commits that the repository under review does not contain.

Code passes the address to git after `--`, so git cannot read it as an option. git applies the configuration of the machine to it. Thus `url.<base>.insteadOf` of the operator can replace the address with a mirror.

One call, `git ls-remote <address> <patterns>`, gives the commit. Table 5 gives the patterns.

| Revision | Patterns of `git ls-remote` | The commit |
|---|---|---|
| none | `HEAD` | the commit of `HEAD` |
| a branch | `refs/heads/<name>` | the commit of that ref |
| a tag | `refs/tags/<name>` and `refs/tags/<name>^{}` | the commit of the tag, after an annotated tag |
| a pull request | `refs/pull/<number>/head` and `refs/merge-requests/<number>/head` | the commit of the one ref that exists |
| a full commit name | no call | that name |
| a short commit name | `refs/heads/*` and `refs/tags/*` | the one commit among these refs whose name starts with it, after each annotated tag |

Table 5. The call for each kind of revision.

For an annotated tag, `git ls-remote` gives 2 lines: the tag object at `refs/tags/<name>`, and its commit at `refs/tags/<name>^{}`. Code uses the commit of the line with `^{}`, and it ignores the tag object. For a short commit name, code then removes each repeated commit. Thus a commit at the head of a branch and of a tag is one match, and not 2. Code reads the output of `git ls-remote` as a stream, line by line, because a large repository gives many refs.

An entry with no commit, or with more than one, gets the cause `unresolved`. A call that fails gets `unreachable` or `timeout`, unless a local source gives the commit.

The local sources of the identity change 2 rows of Table 5. For a short commit name, code asks each local source first. It makes the call of Table 5 only when no local source gives one commit. For a branch, a tag or no revision, code makes the call of Table 5 first. If that call fails, code asks each local source for the ref that the clone recorded.

The record of each commit says what gave it. `text` is a full commit name of the entry. `remote` is an answer of the remote. `local` is an answer of a local source. If the remote answers and gives no commit, code asks no local source, and the entry gets `unresolved`.

### The fetch and the store (R8, R9, R18)

The store is the directory `related/store/` of the checkpoint. It contains one bare repository for each identity. The name of its directory is the first 16 characters of the SHA-256 of the identity in lower case. The scratch directory of a checkpoint gets its name in the same way. Code makes the repository with `git init --bare` the first time, under the lock of the store. It runs `git init --bare` and writes each value of the configuration in the directory `<name>.making-<pid>` beside the store, and only when each step succeeded does it rename that directory to the store. Thus the directory of the store exists only as a whole store, and a second process never sees one in the making. A make that fails or that a kill stops leaves no store, and the next make first removes each directory in the making of that name.

After each fetch, code writes the ref `refs/related/<commit>`. Thus a later fetch gives git the commits that the store contains, and the collection of garbage of git keeps them.

For each entry with a commit, code first asks the store if it contains the commit. If it does not, code asks each local source of the identity. When a local clone contains the commit, code runs `git fetch --depth 1 --no-tags <path> <commit>` in the bare repository, and no call to the network occurs. In each other case, code runs the same command with the address of the remote.

The fetch of a full commit name fails in 2 cases. The remote refuses a commit that no ref names or does not contain it, or git cannot read the remote. A fetch that times out keeps the cause `timeout`. Only after a fetch failure without a timeout, code runs `git ls-remote <address> HEAD` with the same limits. When that call gives a commit, the remote answered, and the entry gets `not-found`. Otherwise, it keeps the cause of the fetch failure.

Each call of git in this module has the same environment and the same limits:

- the environment of the engine with no repository variables, as for the worktree of the base. These variables include `GIT_CONFIG_COUNT` and its pairs, so a setting that a parent process gives through them does not reach the fetch. The fetch reads the system and the global configuration of git, and not the configuration of the clone under review.
- `GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never` and `GIT_LFS_SKIP_SMUDGE=1`, with no `GIT_ASKPASS` and no `SSH_ASKPASS`
- `-c core.askPass= -c credential.interactive=never`, so git starts no program that asks for a password
- `GIT_SSH_COMMAND` with `-o BatchMode=yes`, only when the operator set no command for SSH. A command for SSH is `GIT_SSH_COMMAND`, `GIT_SSH` or `core.sshCommand`.
- for a command for SSH of the variant `plink` or `tortoiseplink`, `GIT_SSH_COMMAND` with that command and the option `-batch`. The variant comes from `ssh.variant`, or from the name of the program as git finds it.
- on POSIX, a new session with no terminal, so ssh cannot ask on a terminal. The module starts git with `spawn` and the option `detached`, and it waits for each call.
- `-c protocol.allow=never -c protocol.https.allow=always -c protocol.ssh.allow=always -c protocol.file.allow=user`, so git uses no other transport
- a time limit of 300 seconds, and closed standard input unless a caller supplies a finite batch of at most 16 MiB, closed after writing. Context preparation uses this bounded input for selected-object size checks.

Code reads `core.sshCommand` and `ssh.variant` with `git config --system` and `git config --global` only. Thus the clone under review cannot set them for a fetch.

The module calls `superviseChild` of `src/runtime/process.ts` right after each spawn of git. At the time limit, it calls `killTreeNow`, which kills git and each process below it, such as ssh and a helper for credentials. When the engine stops on `SIGINT` or exits, the same function kills the tree, as for a worker. A child of git in a new session of its own escapes that kill, as for a worker.

On Windows, git starts the ssh that it finds itself, often the ssh of Git for Windows. Part 7 of the acceptance runs fetches a related repository through ssh on Windows, and it records the result.

Each call of git names its repository with `--git-dir`. A call for the store names the bare repository of the identity, `git ls-remote` included. A call in a local clone names the git directory of that clone. Code makes the bare repository of an identity before its first call of git, `git ls-remote` included. A call fails when its directory is not a repository, because `--git-dir` stops the search of git in the directories above.

Without `--git-dir`, git finds a repository from the directory in which it runs. In the reviewed worktree or in the checkpoint, that is the clone under review. Its local configuration then reaches the call, such as the token of `actions/checkout` in `http.<address>.extraheader`. A fetch into a store that `git init --bare` did not complete then writes in the clone under review.

Code makes the fetches of a run one after another, because the module waits for each call of git.

Each bare repository has a lock: an SQLite database file, as for the lock of a run in `src/review/lock.ts`. Such a lock ends with its process, also after a hard kill. The lock file is `related/locks/<name>.lock` in the checkpoint, with the name of the directory of the bare repository. It is not in that directory, so a removal of the store does not remove a lock that a process has.

The lock of a run refuses at once when a second process has it. The lock of the store waits instead, with the busy timeout of SQLite, up to 300 seconds. A wait that ends gives the entry the cause `timeout`, with the detail that a second process used the store.

Code takes the lock before each command of git that writes in the bare repository or in one of its trees. These are `git init --bare`, the fetch, `git update-ref`, `git worktree add`, `git reset --hard`, `git clean` and `git worktree remove`, also in `deep-review abandon`. The command `git worktree prune` does not prune a tree that code made with `--lock`. Code never runs it, as for the worktree of the base.

When code has the lock, it removes each lock file of git in that bare repository and in its directory `worktrees/`. Examples are `shallow.lock` and `index.lock`. Each command that writes there runs under the lock, so such a file is from a git that stopped before its end. A fetch starts no automatic maintenance (`--no-auto-maintenance`). In the background, the maintenance could outlive the lock and hold its own lock file. In the foreground, the collection of garbage of a large repository could pass the time limit of the fetch. A store holds only commits fetched with the depth 1, so it grows by one pack or a few objects for each commit. Without this step, a fetch that stopped leaves a file that makes each later fetch fail.

### The related trees (R8, R12, R17, R18)

A related tree is a detached worktree of its bare repository. Its path is `related/trees/<run>/<number>` in the checkpoint, with the place of the entry in the answer as the number. Code makes it with `git worktree add --detach --lock` and the lock reason of the run, as for the worktree of the base. The command has a time limit of 600 seconds, as for the worktree of the base. A command that passes it gives the cause `checkout`, with the time limit in the detail.

The configuration of the bare repository applies to each of its worktrees and to each later command there. Code writes these values into it at `git init --bare`:

- `core.hooksPath=<a path that does not exist>`, so no hook runs
- `core.symlinks=false`, so a symbolic link becomes a text file
- `core.longpaths=true` on Windows, so a long path can be in a tree.

A failure of this step gives the entry the cause `checkout`, with the line of git as the detail.

The tree is in the checkpoint for 3 reasons. The path stays the same in each invocation of the run, and the recorded prompts name it. The disk of the repository takes the files, and the temporary directory of the system does not. The Codex sandbox gives a worker that edits no write access to the checkpoint. R12 of the requirements names the workers that can write there, and the check at each invocation covers them ([TD5](#td5-the-related-trees-are-in-the-checkpoint-and-not-in-the-scratch-directory)).

Code prepares the trees before the first worker after the phase `related` in each invocation. A run of a pull request with `--fix` runs its read-only pass and its fix pass in one process. The report of the first pass removes the trees. Code thus prepares them again before the first worker of the fix pass. An invocation that starts no worker, such as one that only writes the report, prepares no tree.

To prepare a tree, code runs `git reset --hard <commit>` and `git clean -ffdx` in each recorded tree. These commands write only the files that differ from the commit. They also remove each file that the commit does not contain, an ignored file included.

When the directory is not there or a command fails, code removes the directory of the tree. Then it runs `git worktree remove -f -f`, which removes the entry of a tree whose directory is not there, also a locked entry. Then it makes the tree again. The command `git worktree remove` refuses a directory with no valid `.git` file, so code removes the directory first.

If the store does not contain the commit, code gets it again by its recorded name, from a local source or from the remote. If that fails, if code cannot remove the directory of the tree, such as one with a file that a second process holds open, or if git cannot write the files of the tree, code records `related.lost@1` before the next worker starts. The section of the scope block then says that the tree is not on this machine. The report gives the entry as a gap, because the later workers did not read the tree.

A lost tree stays lost until the run ends, and code does not make it again. Thus the fold gives the state of each tree for each worker by the order of the events. A worker before `related.lost@1` had the tree, and a worker after it did not. The replays of the decider and of the writer then write the same section as the recorded prompt.

When the report of a run is complete, code removes each worktree with the lock reason of that run. A later pass of the same run, such as a fix pass or an answer pass, makes the trees again in the same way.

### The scope block (R11)

`scopeBlock` gets one optional input, the related part of the fold. With at least one entry that is not `malformed`, it writes a section "Related repositories" after the convention sources and before the account of the triage. The section has 3 parts, and the third part is in it only with at least one related tree.

The first part has one item for each related tree. An example:

```text
1. git.example.com/shop/billing-db at 4f2a9c1d03aa (the text gives the tag v2.3.0)
   Directory: /work/storefront/.git/deep-review-checkpoint/related/trees/6c1f/1
   Why, in the words of the namer: The change ports the procedure close_month from this repository.
   Named by a commit message of the change (9b1d44c0e2f7), in these words: `Port close_month from shop/billing-db v2.3.0`
```

The second part lists each entry that the run did not read, with the identity, the revision and the sentence of its cause. An entry with the cause `malformed` is not in this part, because its identity and its revision are free text of the namer. The report gives it.

Code writes each text from the namer through `inlineText` of `src/review/markdown.ts`. Thus a reason or a quote stays on one line, and it cannot add a heading such as the line that the replay looks for. The third part is the 7 rules of R11 of the requirements, as fixed text. A section with no related tree has no rules, because no worker can read or cite a tree.

An item of the first part says when a local clone gave the commit of a branch, of a tag or of the default branch. An unconfirmed commit has the mark `text` or is the commit of a pull request. Its item says that code did not confirm that a branch or a tag of the repository contains the commit. The section never gives the path of a local clone.

The surveyor never gets the section, because the phase `survey` runs first. The namer does not get it. Each worker from the triage on gets it, the fixers and the writer included.

`scopeBlockFor` in `src/review/controller.ts` writes each variant of the block one time for an invocation, and it keeps it in a cache. The namer and the triage both get the variant with no account of the triage, so they share one entry of that cache. The design gives the namer an entry of its own, with no section. The other variants get the section, and code writes them after the phase `related` ended. Thus the triage gets the section in the same invocation as the namer.

### The citations (R13)

`src/related/citations.ts` finds each citation in a text. A citation starts with an identity in the form of R1 of the requirements. Then come `@`, 7 to 40 hexadecimal characters in lower case, `:`, a path, `:` and a line number. The path of an identity contains at least one `/` before the `@`, so a mail address is not a citation. A citation of an identity with no related tree of the run gets the result `no-tree`.

A citation without the host, such as `shop/billing-db@4f2a9c1d03aa:procs/close_month.sql:120`, is also in the form of R1, because a host can be one label of the DNS. The grammar reads `shop` as its host. In the acceptance run of part 4, the workers wrote 5 of 6 citations in this form, and each got `no-tree`. Thus, before the check, `src/related/citations.ts` reads such a citation again when 3 conditions are true. First, no related tree of the run has the cited identity. Second, the first segment of the cited identity has no `.` and no port, so the rule reads it as no host. Third, exactly one identity of the related trees has a path that is equal to the cited text, with no difference of case. 2 trees of one identity at 2 commits are one identity, and the commit of the citation selects the tree, as for each other citation. The citation then names that identity, and the check of Table 6 uses it. With 0 or 2 or more such identities, the citation keeps its identity, and the result is `no-tree`, as before. `related.cited@1` records the text as the worker wrote it, and the identity of the tree in `repository`. The schema of the event accepts each identity in that field, so the event keeps its version 1, and an older ledger folds as before. The review on a pull request takes the identity of the record for the link of a `found` citation. Thus the link uses the host of the tree, under the same rule as each other citation. The third rule of the scope block tells the workers to write the identity as the section gives it, with its host.

At the start of the phase `report`, code collects each text of a worker that the report or the review on a pull request shows. These are the texts of the candidates and of the findings, the evidence of the verdicts, and the texts of the writer. They are also the grounds, the basis and the questions of the decisions. The account of the triage and the reasons and the lists of the assessor are in this set. So are the answers of the fixers and of the documentation worker.

Each citation has a place: the kind of the text that contains it and the id of that text. The kinds are a candidate, a finding, a verdict and a decision. The other kinds are the answers of the triage, the assessor, the writer, a fixer and the documentation worker. The id is the number of the finding or of the candidate, or the id of the worker. Thus the report can name the text of each citation from the fold alone, also a text that no finding contains.

For each pair of a citation and its place that no earlier `related.cited@1` contains, it checks the 3 facts of R13 in the bare repository. `git cat-file` gives the file at the commit, and code counts its lines. Table 6 gives the results.

| Result | When |
|---|---|
| `found` | the commit is the commit of a related tree, the path is a file there, and the file contains the line |
| `no-tree` | the run has no related tree of that identity at that commit, such as a repository that the run did not read |
| `no-file` | the path is not a file at the commit |
| `no-line` | the file contains fewer lines |
| `unchecked` | the store does not contain the commit at the time of the check |

Table 6. The results of the check of a citation.

One `related.cited@1` records the new results of a report. A run with no new pair records none. A second place of a citation that an earlier event contains gets its own pair, with the result of the earlier check.

### The gaps, the report and the JSON form (R14)

`GapFacts` gets one kind, `related`, with 3 forms. The first form is one entry of the cause `unresolved`, `not-found`, `unreachable`, `timeout`, `checkout` or `lost`: its identity, its revision, its cause and its detail. The second form is the group of the entries of the causes `outside-list` and `needs-exact`, with the line to add to `related.repositories` for each. Code gives each line to add one time, also when the namer names one identity at 2 revisions. The third form is the failure of the namer, with the reason. `gapFactsOf` reads them from the fold, and `gapText` writes the sentence, with the action of Table 4 of the requirements.

An entry of the cause `no-source`, `malformed`, `duplicate` or `limit` is not a gap. The part "Related repositories" of the report lists it (R14 of the requirements).

A gap of the kind `related` changes no condition of the approval. `src/review/approval.ts` has no condition on a gap, and this change adds none. The form gives the label of the kind with the other gaps, as for each kind.

`gapKinds` in `src/review/brief-json.ts` gets the new kind `related`, because the brief types its gaps by that list. The frozen lists `gapKindsV1` and `gapKindsV2` stay as they are, so no version from 1 to 4 gets the kind. No version after 4 contains a kind, so the JSON form of a gap stays as it is.

`src/review/pull-request-words.ts` contains only fixed labels and the names of closed lists, and the writer writes each sentence about a run. Thus its 2 tables get the label of the new kind and a fixed label for each cause, in English and in Korean. They also get the short note of each result of a citation other than `found`. The sentence of each cause stays in `gapText`, for the report and the brief, and the writer writes its own sentences. The line of a gap in the task of the writer gets the new kind.

`coveredSection` gets the part "Related repositories", after "Conventions". The part starts with the note of the namer, when the note is not empty. Then comes a table with one row for each related tree. A row gives the identity, the commit, what gave the commit, the revision of the entry, the source and the reason. The row of an unconfirmed commit says that code did not confirm that a branch or a tag of the repository contains the commit.

With no related tree, one sentence takes the place of the table. When the namer named no repository, the sentence says so. When the namer named repositories and the run read none of them, the sentence says that the run read no related repository. The lists below and the gaps then give each entry.

Below the table, the part lists each entry that is not a gap, with its cause: `no-source`, `malformed`, `duplicate` or `limit`. Code writes each text of such an entry through `inlineText`. Then the part lists the citations whose result is not `found`, each with its cause and its place. A place names the text, such as finding 3 or the account of the triage.

The form of the review on a pull request gets one line with the facts of its top, for the related trees. The line says when a local clone gave the commit of a branch, of a tag or of the default branch. It also names each unconfirmed commit with the same statement as the report.

A tree on the host of the pull request is a link to its commit there. In each text that the form shows, a citation with the result `found` becomes a link to the line. This applies when its identity is on that host. A citation with a different result gets a short note after it, from the table of words of the language of the review.

The form cleans each text with `speakerOf` of `src/review/pull-request-form.ts`. That step escapes `[` and the characters of Markdown, such as `_` in `__init__.py`. It also puts `@` and the name after it between backticks, as a mention. Thus code finds each citation in the text before that step, and it keeps the citation as one part of the text. The step cleans the other parts, and code writes the link for the citation.

Code writes a link only when 2 conditions are true. The first is that the step of `speakerOf` leaves the citation unchanged, as `sourceLink` requires for a file of the change. The second is that the identity is on the host of the pull request and has 2 segments in its path, such as `github.com/python/cpython`. The form gives each other citation as code. A citation that is the full content of a span of code becomes a link whose text is that span.

Version 9 of the JSON form adds one field, `related`. It is null for a run that skips the phase. In each other run it contains 4 parts. They are the related trees, the entries that the run did not read, the failure of the namer, and the citations with their results. Each related tree has a field that says what gave its commit, and a field that says if a later invocation lost it.

### A resumed run, a continued run and a replay (R17, R21)

A resumed run plans the next step from the fold, so it never names or resolves a second time. A run that `--fix` continues keeps its configuration, its list and its commits. The answer pass gets the same section.

Each invocation reads `related.clones` again, also a resumed run, a continued run and an answer pass. The setting joins `perCommand` of `src/review/configuration.ts`, with `github.executable` and `github.args`. The record of the configuration keeps the first value. A later value can only give a recorded commit, so it cannot change what the run reads. A path is a fact of the machine of each invocation, and a run can resume on a machine whose clones are in different places.

A run that an engine before this change configured skips the phase `related`. The roles of this change have a different digest from the roles of that run. Thus the engine resumes it only with `--roles` and the older prompts, as the refusal says before this change.

Four replays send a prompt of the run to a worker. They are the replays of the decider, the writer, the assessor (`src/replay/assessor.ts`) and the verifier (`src/replay/run.ts`). Each of them makes the related trees of the run before it writes a prompt. If it cannot make a tree, it refuses with the identity and the commit in its message.

A replay reads the recorded checkpoint and never writes to it. Thus a replay keeps its store and its trees in the directory `related/` under its own output directory. The recorded store is a local source of each identity, and code only reads it, as a local clone. A replay reads the `related.clones` of its machine, and not the recorded value. When no local source contains a commit, the replay fetches it from the remote. Thus a replay can now use the network.

The replays of the assessor and of the verifier make a prompt from the recorded one. `src/replay/prompt.ts` replaces the path of the repository and the path of the evidence store. It learns one more replacement, for each line that starts with `Directory:` after the start of the scope block. Such a line gets the path of the tree of the replay with the same number. Code reads the recorded path with the separators of either system, so a ledger of Windows replays on Linux.

The replays of the decider and of the writer do not use the recorded scope block. They write it again from the fold, in `scopeBlockOf` of `src/replay/decider.ts` and of `src/replay/writer.ts`. Both pass the related part of the fold and the paths of the trees of the replay to `scopeBlock`. Thus the replayed worker gets the same section, with the paths of the replay.

### The golden fixture

The new kinds and the new versions of events change the identity of the checkpoint. Thus the golden test fails until a new fixture exists.

`scripts/golden-checkpoint.ts` gets 4 runs, because the check accepts at most 5 entries in one run. The first is a read-only run of a pull request at `review.configured@20`. It contains the events of the phase `related` at their new versions. It also contains `related.named@1` with 5 accepted entries and one entry of each cause of the check. Its `related.resolved@1` gives commits of the marks `text`, `remote` and `local`, and the run contains `related.cited@1`.

The second run has 5 accepted entries, and its `related.resolved@1` gives one entry of each cause of that step, `not-found` included. The third is at `review.configured@19`, and it contains `related.failed@1`. A fourth run has one related tree and a later `related.lost@1`.

`npm run golden -- --output test/fixtures/checkpoints/schema-1-27` writes the fixture. Each older fixture stays, and each must open and fold.

### The skills and the README (R19)

The README gets a section "Related repositories" after the section of the repository survey. It changes in the places that describe the phases, the scope block, the settings, the report and the JSON form. The 2 skills get one sentence in the step that reads a report. For Codex that step is in `skill/codex/skills/deep-review/references/review.md`, and not in its `SKILL.md`. That edit is a commit of its own, and `npm run build` builds `dist/` again in the last commit.

### The steps of the work

Each step contains its tests, and `npm run check` passes at each commit. A function that switches on a phase does not compile without a branch for each phase. The tests of the vocabulary also compare each frozen vocabulary with the phases of the code. Thus the step that adds the phase also adds a branch in each such function.

Two more rules give the order. First, a test compares each list of the code with its frozen copy. Examples are the names of the settings of a record and the phases of an older vocabulary. The step that changes such a list updates each such test in the same commit. Second, the configuration of a run pins each role of the review. The golden fixture thus needs the role `namer` in the step that writes it.

1. The module of the identity, with the grammar, the comparison and the parser of an address. This step changes no behavior.
2. The 2 settings in the registry, with the tests of the record of the settings. The role `namer`: its 2 fragments, the manifest, the policy and the list of the roles of a review, which must name the same roles. No task uses the role yet. The phase `related` in `src/review/vocabulary.ts`, with a branch in `unitsOf`, `degradationOf`, `taskFor` and each other function that switches on a phase. In this step the phase has no unit, and each run skips it. The frozen vocabulary at version 19. The 5 kinds of event with their reducers, and the 2 versions of the configuration. The 6 new versions of the events that name a phase, with the row of `phaseVersions`. The fixture `schema-1-27`. The engine does not yet write the new events.
3. The modules of the local clones, of the fetch and of the store, with tests against local repositories. No step of a run calls them yet.
4. The task of the namer, the schema and the check of the answer. No run starts the namer yet.
5. The step function of the phase in `nextStep`, its unit, its degradation and the related trees. The controller writes the configuration at versions 19 and 20. From this step, a run with a list starts the namer. The cases of the contract test for R10 and R17 come in this step, because it changes how a run resumes.
6. The section of the scope block.
7. The citations, the report and version 9 of the JSON form.
8. The kind `related` of `GapFacts`. The same commit changes each function that switches on the kind of a gap. These are the words in 2 languages, the form of the review on a pull request, the task of the writer and `gapKinds` of `src/review/brief-json.ts`. The links of the citations in the review on a pull request.
9. The replay, the README, the skills and the build.
10. The acceptance runs, and the record of the verification.

Between step 2 and step 5, the engine knows the 2 settings and records them in no run. The series merges as one pull request, so a marketplace installs no engine at such a commit.

## Technical Decisions

### TD1: The namer has a phase of its own, after the survey

The design rejects 3 other places for the question.

The first is the surveyor. Its answer selects the checks that a fix run executes, and a fix run can block when the surveyor fails 2 times. A question about the description of a pull request does not belong in that answer. The description then reaches the worker that selects commands, and one more question gives the survey one more way to fail.

The second is the triage. The repository survey rejected more questions for the triage, because its prompt is the longest of a run ([its product decisions](2026-10-03-repository-survey.requirements.md#product-decisions)). The triage also needs the related trees itself, for the account of the change.

The third is a second unit in the phase `survey`, at the same time as the surveyor. It saves the time of one session. But the namer then starts before the survey names the convention sources, which are the documents that the namer must read. The design accepts the time of one more session, and M5 of the requirements measures it.

### TD2: The rules for the other workers are in the scope block

A rule in a fragment changes the prompt of each role that uses the fragment, in each run. That costs each repository with the empty list a changed prompt for a method that it does not use. A rule in the scope block reaches a worker only in a run whose namer gave at least one entry. The task of the decider already gives the meanings of the origin in this way, as code of the engine.

### TD3: Two events, one before the calls to the remotes and one after

The names are a decision of a worker, and the fetch is an action of the engine. Principle 2 asks for the record of the decision before the action. A process that stops during a fetch then resumes with the names on the record, and it starts no second namer. One event for both parts loses the names when a fetch stops the process.

### TD4: The store is one bare repository for each identity, with the depth 1

A bare repository of git keeps the objects of each fetched commit one time, and a later fetch gets only new objects. The depth 1 keeps the fetch small. The design rejects a copy of the files in the evidence store. Such a copy doubles each file for each run, and the recorded commit already names the content exactly.

### TD5: The related trees are in the checkpoint, and not in the scratch directory

The scratch directory is in the temporary directory of the system. On some machines that directory is small and in memory, and a full tree of a repository fills it. A worker that edits has write access to its scratch directory. The Codex sandbox gives it none to the checkpoint. R12 of the requirements names the workers that can write there, and the check at each invocation covers them. The path of a tree in the checkpoint is also the same in each invocation.

The worktree of the base is in the scratch directory because the checks run there and write files. A related tree is only read, so that reason does not apply.

### TD6: Code builds the address, and the configuration of git can replace it

The namer gives an identity and never an address. Thus no text of a change selects a scheme, a user name or an option of git. The grammar of an identity permits no character that starts an option or a transport. An operator with a mirror or a proxy states it in the global configuration of git. Each `git fetch` of that machine already uses that configuration. The design adds no setting for an address, and a local clone has a setting of its own ([TD14](#td14-the-remotes-of-a-local-clone-give-its-identity)).

### TD7: git alone, and no interface of a host

`git ls-remote` and `git fetch` work in the same way for each host. An interface of a host can resolve a short commit name. With git alone, code can do so only with a fetch of the history of a branch, and the design makes no such fetch ([TD16](#td16-a-short-commit-name-resolves-only-at-a-head-or-in-a-local-clone)). The design accepts that limit ([RK12 of the requirements](2026-12-09-related-repositories.requirements.md#rk12-the-remote-does-not-give-a-commit-by-its-name)). An interface needs a program and a credential for each host, and a run with no pull request uses no such program before this change.

### TD8: The check of a citation records a result, and it refuses no answer

A refused answer of a verifier costs one attempt, and the second one leaves its group with no verdict. A refused answer of the decider blocks the run after the second one. The design does not add these costs for a citation. The check runs one time before a report, on the texts that the report shows, and its results are one event.

The check runs at the report and not at each answer. One place then reads each text, and no event of a worker needs a new version (NG4). The cost is that a run that stops before its report records no result.

### TD9: Two new versions of `review.configured`

The 2 kinds of run record 2 versions of the configuration before this change, and each kind must record the list. The design follows the decision of the last new settings ([TD4 of what a review asks](2026-12-06-what-a-review-asks.design.md#td4-two-new-versions-of-reviewconfigured)).

### TD10: The limits are constants, and no setting gives them

The limits are 5 related trees, 300 seconds for a call of git, and 300 characters for a quote. On 2026-12-09 the author set the first limit to 5. The 3 limits are constants in `src/related/`. No run gave a number for them yet. The acceptance runs give the first numbers, and a setting follows only when a run shows the need.

The search for clones below a directory of `related.clones` has 2 more constants: 3 levels and 2000 directories for one run (PD22 of the requirements). The form `<host>/<owner>/<repository>` below a directory, which tools such as `ghq` make, needs 3 levels. The limit of 2000 directories keeps the time of the search short also for a wide directory.

### TD11: The schema of the answer permits more entries than the run reads

A strict limit of 5 in the schema makes an answer with 6 entries a refused answer. The second such answer costs the run each related tree. With a limit of 20 in the schema, code reads the first 5 entries that pass the checks. It records the other entries with the cause `limit`.

### TD12: A local clone gives its objects to the store, and code makes no worktree in it

A copied commit of a different branch is often in the clone under review. A developer also often has a clone of the second repository. Code then takes the objects from that clone, with no network and no credential. The objects go into the store, and the tree is a worktree of the store. Thus `git worktree list` of the user shows no new entry for a local clone.

The design rejects a related tree that is the worktree of a local clone itself. Such a worktree contains the edits of a person, and it is not the files of one recorded commit.

### TD13: Version 9 of the JSON form for each run

The JSON form has one current version, and the engine writes it for each run. A run that skips the phase gets `related: null`. A program that examines the version number must accept 9.

### TD14: The remotes of a local clone give its identity

The setting `related.clones` is a list of paths. The design rejects a table that gives an identity for each path. With such a table, a wrong line gives the files of one repository under the identity of a different one. A run then reads a repository that the permitted list does not contain. The addresses of the remotes are the statement of the clone itself. A clone of a fork often has 2 remotes, and it is then a source for 2 identities.

Only the local configuration of a clone counts, and the clone under review gets no exception. Its `origin` is often a fork, and a fallback to the repository under review then gives the commits of the fork under the wrong identity.

The design also rejects the configuration `url.<base>.insteadOf` for a local clone. That configuration replaces the address for each fetch and each push of the operator, and not only for a review.

### TD15: The remote comes first for a revision that can move

A full commit name means the same commit in each copy of a repository, so the nearest copy gives it. A branch moves, and a local clone knows it only as of its last fetch. Thus the remote comes first for a branch, a tag and the default branch. A local source gives such a commit only when the call to the remote fails.

The design rejects the other order, in which a local clone comes first. That order needs no network for such an entry. But a review on the machine of a developer then reads an old state, and no failure tells the reader so. Two machines then also read 2 different commits for one change.

Code reads only the refs that a clone recorded for its remote. It does not read a local branch of a clone with a worktree, because such a branch can contain a commit that no person pushed. In a bare clone, the branches are the copy of the remote.

### TD16: A short commit name resolves only at a head or in a local clone

A text often names a commit by a short name, and such a commit is often not the head of a branch. Code can resolve it with git: a fetch of the commits of a branch with no files, `git fetch --filter=tree:0`, and then `git rev-parse --disambiguate`. The design does not make this fetch. Its size grows with the history of the repository, and for a large repository it can pass the time limit. No run showed the need yet (principle 11 of the vision note).

Without a local clone, such an entry thus gets `unresolved`. The report tells whoever wrote the text to give the full name of the commit (Table 4 of the requirements). Part 6 of the acceptance runs prepares this case, and [OQ7](#oq7-how-often-does-a-real-change-name-a-commit-by-a-short-name) gives the condition for a later change.

## Open Questions

### OQ1: Can a worker read a related tree on each runtime?

The copies of the changed files are in the checkpoint, and workers read them before this change. A related tree contains many files in directories, and a worker searches it with its tools. Parts 2 to 5 and part 7 of the acceptance runs show this on Claude Code, on Codex and on Windows. If a runtime refuses the read, the work adds the directory to the launch of a reader for that runtime.

### OQ2: Does a remote give a commit by its name?

`git fetch <address> <commit>` works only when the server permits a fetch by a commit name. Part 5 of the acceptance runs names a commit that is not the head of a branch. If the server refuses, the record of the verification says for which host. The work then decides between a fetch of the branch with more depth and the limit as it is.

### OQ3: Does the namer complete with a long description?

A description of 32 KiB and a patch of 256 KiB are both in one prompt. One acceptance run uses a pull request with a long description. If the namer fails, the work decreases the limit of the description.

### OQ4: Do the workers use a related tree with the rules of the scope block alone?

No prompt of a finder or of a verifier names a related tree (NG1). Part 4 of the acceptance runs prepares a case that only the original shows. If no worker reads the original, the work adds one sentence to the task of the triage, so its leads name the related tree. A change to a fragment is the last option.

### OQ5: Does a path of a related tree fit the limit of Windows?

The path of a tree is in the directory of git, and a repository can contain long paths. On Windows, a checkout fails for a path over the limit when `core.longpaths` is off. The run on Windows of part 7 shows the result. The store sets `core.longpaths` on Windows. If a checkout still fails, the entry gets the cause `checkout`, and the record of the verification gives the path.

### OQ6: Does the namer give the identity for the name of a project?

The words of a change often give the name of a project and not the path of its repository. The pull request of part 3 does so: its title names CPython, and the identity is `github.com/python/cpython`. Part 3 shows if the namer gives the identity of the permitted list for such a name. If it does not, the work changes the rule of the prompt. The README then also tells a repository to state the path of a related repository in a document.

### OQ7: How often does a real change name a commit by a short name?

The record of the acceptance runs gives each entry with a short commit name, and the cause that it got. A real run can show such an entry with the cause `unresolved` and no local clone. A later change then adds the fetch of TD16 and its limit of time. The record of the verification gives the count.

## Test Strategy

### R1 to R3: The setting and a run with the empty list

A table test of the identity module gives valid and wrong identities and patterns, with each wildcard and each case of letters. The tests of the settings and of their record get the new setting and the 2 versions. A test of `related.clones` gives the paths `~`, `~/src` and `src`, and proves that the first 2 start in the home directory.

A test of the configuration gives a list in the clone's file and a different list in the repository's file. It proves that the run uses the list of the clone's file and records that layer. A second test gives a list only in the operator's file.

The tests of `deep-review config show`, `explain`, `validate` and `init` get the 2 new settings. `validate` refuses a pattern that is not in its form. `init` writes each setting as a comment only in a file of a layer that can set it. Thus the repository's file gets no line of `related.clones`.

A test of the controller runs a review with the empty list. It compares the prompts, the events and the report of that run with a run of the engine before this change. Only 4 facts differ (R3 of the requirements). They are the version of the configuration, the pin of the role `namer`, the digest of the prompts and the version of the JSON form. The run calls no remote, and it reads no local clone.

### R4 to R6: The answer of the namer

A table test of `checkNamerAnswer` gives each cause of the check. Its rows are a wrong identity, an identity outside the list, a quote that the text does not contain, and a sixth entry. It also has one row for each kind of source. One more row has a quote that only the state of a file at the base contains. One more has a quote that both states of a file contain, under a wildcard pattern, and code accepts it.

Four more rows give a pattern with a wildcard character. In the first, the quote is in a commit message. In the second, the quote is in a file at the base and names the last segment of the identity as a word at the end of a sentence. In the third, the quote is in a file at the base and does not name the repository, or holds the last segment only inside a longer word. In the fourth, the quote has 2 characters. Three more rows give a file source with the path `../x`, the path `.git/config` and a symbolic link, and each gets `no-source`.

A test of `namerTask` compares the task of a run of a pull request and of a run with none. It proves that the task of no other worker contains the title or the body.

### R7 to R9: The commit, the fetch and the local clones

The tests of the fetch use local bare repositories and the transport `file`, with no network. They cover each row of Table 5 and a tag with an annotation. They also cover a short commit name with 2 matches and a remote that does not exist. A full commit name that the remote does not contain gets `not-found`, and the same name at a remote that does not exist gets `unreachable`. One test proves that the clone under review gets no new ref and no new object.

One test gives a short commit name of the commit at the head of a branch and of an annotated tag. It gets that commit, and never the tag object. A name in upper case gets the commit of its lower case. A name with 41 or 64 characters, and a branch `@{-1}`, get `malformed`.

One test gives the clone under review `http.<address>.extraheader` and a local `url.<base>.insteadOf`, and it proves that neither reaches a call. One test gives a store directory with no `HEAD`, and it proves that the call fails and the clone under review does not change. One test proves that a symbolic link of the remote is a text file in the tree.

One test gives a global `ssh.variant` of `plink`, and it proves that the command gets `-batch`. A local `core.sshCommand` of the clone under review does not reach a call. One test stops a fetch at its time limit, and it proves that no process of the fetch stays.

One test gives the clone under review an `origin` that is a fork and a second remote that is the repository under review. It proves that the address of the second remote gives the commits of the repository under review. In one more test, the address of the second remote contains a user name and a token. The test proves that the call gets neither.

The tests of the local clones use a clone with a worktree and a bare clone. They cover the 3 questions of a local source, a clone with 2 remotes, a partial clone and a path that does not exist. One test proves that a commit of a second remote, of a local branch or of no ref is not a commit of the identity.

One test proves that an address in the global configuration of git gives no identity to a clone. One test proves that a tag of a clone with 2 remotes is not a commit of the identity. One test uses a clone under review whose only remote is a fork. It proves that this clone gives no commit for the identity of the repository under review.

One test makes the call to the remote fail. It proves that the commit of a branch comes from the ref of the remote, and never from a local branch. One test proves that a local clone gets no new ref, no new object and no new worktree.

The tests of the search use a directory above clones. It contains a clone at each of 3 levels, a clone at a fourth level and a clone inside a clone. It also contains a symbolic link to a clone, a directory whose name starts with `.`, and a bare clone. The tests prove that code finds the clones of the 3 levels and the bare clone, and no other. One more test gives more than 2000 directories, and it proves that the search stops and names the path.

### R10 and R17: Failures, a resumed run and a continued run

The contract test of resumable runs gets 4 cases. A namer fails 2 times, and the run reaches its report with the gap. A process stops after `related.named@1`, and the resumed run fetches and starts no second namer. A run with a related tree continues into its fix pass with the same commit. A resumed run finds no tree, no store and no remote, and it records `related.lost@1` and reports the gap. The next invocation finds the remote again, and it does not make the lost tree.

A test of the fold reads 2 continued runs with a related tree. In the first, `fix.pinned@2` follows `review.configured@19`, and in the second it follows `review.configured@20`. Each fold keeps the related part, and the fix pass gets the same section.

### R9 and R14: No path of a local clone reaches a reader

One test makes a call of git in a local clone fail, so that the error of git contains the path of the clone. A second test fetches a commit from a local clone with success. In both, the path of the clone is not in `related.resolved@1` or in the scope block. It is also not in the report, the JSON form or the review on a pull request. The detail of the failure names the setting `related.clones` in place of the path.

### R15, R16 and R18: The order of the record, the limits and the removal

A test of the controller reads the ledger of a run with a related tree. It proves that `related.named@1` comes before the first call of git to a remote, and `related.resolved@1` before the first event of the triage. A test of `namerTask` gives a description of more than 32 KiB. A test of the check gives a quote of more than 300 characters. A test proves that a complete report removes the trees of its run and keeps the store, and that `deep-review abandon` removes the trees too. A test of the check of an answer gives 2 entries with the same identity and the same revision.

### R11 and R12: The scope block and the trees

A test of `scopeBlock` compares the section for a run with a tree, with an entry that the run did not read, and with neither. A run whose only entry is `malformed` gets no section, and a run with no tree gets no rules. A test proves that the block of the surveyor and of the namer contains no such section. One more test runs the namer and the triage in one invocation, and it proves that the block of the triage contains the section. For a run with a related tree, a test proves that each of the 4 replays contains the section.

In each replay, the lines `Directory:` give the trees of the replay, and the recorded checkpoint does not change. One test gives the replay a recorded store and no network, and the replay makes the trees from that store. One test replays a prompt with paths of Windows.

A test of the trees removes a directory, edits a file and adds an ignored file. It proves that the next invocation makes the tree equal to its commit. A tree with a symbolic link stays the same at the next invocation.

### R13 and R14: The citations, the report and the review on a pull request

A table test of the citation module gives each result of Table 6 and texts with `@` that are not citations. One row cites a repository that the run did not read. A test gives citations without the host. With one related tree of that path, they get `found`, `no-file` and `no-line`, and the record gives the identity of the tree. With 2 related trees of that path on 2 hosts, the result is `no-tree`. A citation with a host is the same as before. A test of the form proves that a `found` citation without the host links to its line on the host of the tree.

A test of the form gives 4 citations. The first cites `Lib/zoneinfo/__init__.py`, and the second cites a repository whose name ends with `-`. The third is in a span of code, and the fourth has 3 segments in the path of its identity. The test proves the link of each of the first 3 and the code of the fourth.

The fixtures of the report, of the review on a pull request and of the JSON form get one new run. That run has a related tree, each cause of a gap and a failed citation. It also has a note of the namer and one entry of each cause that is not a gap. A test of `coveredSection` gives the 2 sentences with no related tree: a namer that named no repository, and entries that all got a cause. The test of the words proves that each new label exists in the 2 languages. One gap names one identity at 2 revisions outside the list, and it gives one line to add.

### R21: An older run and an older engine

The golden test opens each older fixture with the new engine. A test of the fold reads a run at `review.configured@18` as a run with the empty list.

### R20: The acceptance runs

The record of the verification gives, for each part of R20, what ran and the counts of M1 to M6. It names each run by its repository and its pull request. Table 7 gives 2 pull requests of open source repositories that fit parts 3 to 5, as they were on 2026-12-09. The work can replace one of them with a different pull request of the same kind, and the record then says so.

| Part | Repository | Pull request | The words that name the second repository |
|---|---|---|---|
| 3 and 4 | `RustPython/RustPython` | 7285, "Update zoneinfo from CPython v3.14.3" | the title, and the sentence "Upgrade `zoneinfo` from CPython v3.14.3." of the description |
| 5 | `python/cpython`, the branch `3.13` | 162210, "[3.13] gh-157579: Fix TemporaryDirectory cleanup fallbacks with bytes paths (GH-162116)" | the line "(cherry picked from commit aa17c688d2c160969f2c8963f4454cdd139808e7)" of the commit message |

Table 7. The pull requests of parts 3 to 5.

The first pull request changes 7 files. It brings the module `zoneinfo` and its tests from the repository `python/cpython` at the tag `v3.14.3`. `AGENTS.md` of `RustPython/RustPython` says that the directory `Lib/` is a copy of files of CPython. These texts name the project CPython and not the path of its repository ([OQ6](#oq6-does-the-namer-give-the-identity-for-the-name-of-a-project)). The repository `python/cpython` is large, so this run also gives a first number for the time of a large fetch.

The second pull request changes 4 files. The copied commit is a commit of the branch `main`, and a clone with only the branch `3.13` does not contain it. The related repository of this run is the repository under review.

## Verification

The checks ran on 2026-12-09. This section gives what ran for each part of R20, and the counts of M1 to M6. It names each run by its repository and its pull request. The pull requests of parts 3 to 6 are in copies of open source repositories in the GitHub organization `deep-review`. The pull requests of parts 3 and 5 have the same commits, title and description as the original. The pull request of part 4 is the prepared form of part 3. The 4 pull requests of part 6 are prepared changes in a copy of `pallets/click`, and each ports a function of `pallets/jinja`.

### Part 1: The tests

`npm run check` and `npm run test:contract` pass at the head of the branch on Linux, macOS and Windows, in the CI of the pull request. On Linux the check runs 4577 tests: 4564 pass, 0 fail, and 13 are skipped. The contract test runs 158 tests, and all pass. `npm run verify` proves that `dist/` is what `skill/` gives. Before the commit "test(related): Make 3 tests of related repositories hold on each system", the check failed in CI on macOS and on Windows. The 3 tests expected a path of the operator's file and a code of a refused removal that only Linux gives, and the engine did what the design intends on each system.

### The engine of the runs

Part 2 used the engine of the branch before the fixes of its own review. Parts 3 to 6 used the engine at the commit "chore(build): Build dist/ for the fixes of the review", which contains those fixes. The change "Read a citation without the host as the one tree of its path" came after part 4 showed the defect, and no acceptance run used it. It changes only the check of a citation (R13), so the other results of the runs stay valid for the head of the branch.

### The runs

Table 8 gives each run. The time and the cost are the values at the start of the report phase. The namer column gives the time and the cost of the namer. The fetch column gives the time from the end of the namer to the end of the phase `related`.

| Part | Pull request | Runtime and machine | Time, cost | Findings | Namer | Entry and result | Fetch |
|---|---|---|---|---|---|---|---|
| 2 | josephjang/deep-review#156 | Claude Code, Linux | 42 min, 37.61 USD; the fix pass 25.95 USD more | 42; 35 to fix, 1 question, 6 left as is; 36 fixed | 11.7 s, 0.30 USD | `github.com/josephjang/change-proposal` at the default branch, from `AGENTS.md`; read, given by the remote | about 5 s |
| 3 | deep-review/RustPython#1 | Claude Code, Linux | 9 min, 12.46 USD | 6; 1 to fix, 5 left as is | 5.8 s, 0.35 USD | `github.com/python/cpython` at the tag `v3.14.3`, from the title; read, given by the remote | about 13 s |
| 4 | deep-review/RustPython#2 | Claude Code, Windows | 13.49 USD in all | 8; 2 to fix, 6 left as is | 6.1 s, 0.35 USD | `github.com/python/cpython` at the tag `v3.14.3`; read, given by the remote through ssh | about 8 s |
| 5 | deep-review/cpython#1 | Codex, Linux | 21 min; Codex reports no cost | 14; 7 to fix, 7 left as is | 68.6 s | `github.com/deep-review/cpython` at the full commit name of the line "(cherry picked from commit ...)" of the commit message; read, given by the text, not confirmed | about 10 s |
| 6a | deep-review/click#2 | Claude Code, Linux | 12 min, 5.14 USD | 10; 6 to fix, 2 questions, 2 left as is | 7.0 s, 0.09 USD | `github.com/pallets/jinja` at the tag `3.1.4`; not read, cause `outside-list` | none |
| 6b | deep-review/click#3 | Claude Code, Linux | 13 min, 4.55 USD | 7; 5 to fix, 1 question, 1 left as is | 7.2 s, 0.05 USD | `github.com/deep-review/jinja-internal` at the branch `main`; not read, cause `unreachable` | none |
| 6c | deep-review/click#4 | Claude Code, Linux | 10 min, 3.90 USD | 8; 4 to fix, 4 questions | 7.0 s, 0.06 USD | `github.com/pallets/jinja` at the tag `3.1.4`; read, given by a local clone | about 0 s, in the 1 s steps of the log |
| 6d | deep-review/click#5 | Claude Code, Linux | 11 min, 3.98 USD | 9; 7 to fix, 2 questions | 6.9 s, 0.06 USD | `github.com/pallets/jinja` at the short commit name `0ee5eb41d1`; not read, cause `unresolved` | none |

Table 8. The acceptance runs.

Each run completed, and each was published as a review on its pull request. A second `deep-review publish` of each run posted nothing. The dry runs of the publications of parts 2, 3, 5 and 6 contained no path of the machine.

### Part 2: The pull request of this change

The namer named the practice of proposals that `AGENTS.md` names, at the default branch, and its note says why it named no other repository. No worker cited a line of the related tree. The one citation of the run is a text that a fixer wrote in the account of a test that it added. The text is the fixture of that test, and it is not evidence. It got `no-tree`, which is the correct result for a repository that the run did not read.

The verification of one group of candidates degraded after 2 failures of the check of a verdict. The verifier printed a line of its command output with U+2028 replaced by a space, so the line was not in the recorded output. This is the existing check of the verdicts, and the run did what its design intends. It is not a result of this change.

### Part 3: A port from a second repository

The namer named CPython at `v3.14.3` from the title, with the identity `github.com/python/cpython` ([OQ6](#oq6-does-the-namer-give-the-identity-for-the-name-of-a-project)). Two verdicts cited lines of the related tree, and both citations got `found`. The decider referred to the tree 3 more times with a path and no line. Those references are not in the form of a citation, so the check did not read them and the review did not link them.

### Part 4: The 3 prepared cases, on Windows

The run used Claude Code on Windows, with no person at the machine. The fetch of CPython ran through `ssh` with `BatchMode=yes` and asked for nothing. The run stopped once at the usage limit of the account during the finders, and the next invocation resumed it to its report. Nothing degraded.

The review reported case 2, the dropped `encoding="utf-8"`, as a confirmed finding to fix. The finding cites line 135 of `Lib/zoneinfo/_tzpath.py` of the related tree as the line of the original. The review did not report case 1, the signed index of an abbreviation and the unchecked `charcnt`. A finding at the same lines reports a different defect, the reads that a truncated file makes, and cites the related tree to show that the original has the same code. The decision left that finding as is, because `AGENTS.md` permits a change of `Lib/` only for a limit of RustPython. The review did not report case 3, the false statement of the description about the C module of CPython.

Five of the 6 citations of the run had no host, such as `python/cpython@323c59a5e348:Lib/zoneinfo/_tzpath.py:135`, and got `no-tree`, although the lines are in the tree. The sixth, a citation with its host in a verdict, got `found`. This result made the change "Read a citation without the host as the one tree of its path" (R13). A recorded citation keeps its recorded result, so the record of this run does not change.

### Part 5: A commit of a different branch, with Codex

The clone under review contains only the branch of the pull request, and not the copied commit. The namer named the repository under review at the full commit name of the commit message. The commit came from the remote, and the review says that code did not confirm that a branch or a tag contains it. The run cited no line of the tree.

The explanation of the review degraded. The Codex writer called a tool of an MCP server 2 times, and the existing check of the writer refused its answer. The Codex of this machine has MCP servers. This is not a result of this change.

### Part 6: The 4 prepared failures

In run (a), the permitted list contained only `github.com/pallets/werkzeug`. The namer named `github.com/pallets/jinja` from the commit message, and the entry got `outside-list`. The report gives the line to add to the list, and the review on the pull request gives the cause, as R14 intends. In run (b), the namer named a repository that does not exist, and the entry got `unreachable` with the message of git. In run (c), `GIT_CONFIG_GLOBAL` sent each address of `github.com/pallets/` to a host that does not exist, and `related.clones` named a clone of Jinja. The commit of the tag came from that clone, and the review says that a local clone gave it. In run (d), the description names a commit by a short name that is not the head of a branch or of a tag, and no local clone is in `related.clones`. The entry got `unresolved` (TD16), and the report asks for the full name of the commit in the text that names the repository. The reviews of these runs are in Korean, because the repository's file sets `review.language`, and each gives the cause with its Korean label.

### The metrics

M1: The entries of parts 2 to 5 are 4, and 0 of them are wrong. Each names the repository and the revision that the words of its change name. The agent that ran the runs made this judgment, and the author of this change has not yet read each entry.

M2: Each of parts 2, 3 and 5 contains one stated relation. The namer named each one, at the revision of the text.

M3: Of the 3 prepared cases of part 4, the review reported 1, case 2, and cited the line of the original for it. It did not report cases 1 and 3.

M4: The runs made 12 citations of a related tree: 1 in part 2, 2 in part 3, 6 in part 4 and 3 in part 6c. 6 got `found`: the 2 of part 3, the 3 of part 6c, and the one citation of part 4 with its host. 6 failed the check with `no-tree`, so the target of 0 is not met. 5 of them are the citations of part 4 with no host, and 1 is the fixture of a test in part 2. After the change of R13, a citation with no host of the form of part 4 gets `found` when its line exists, and the tests of the citation module prove it.

M5: The namer took 5.8 s to 11.7 s and 0.05 USD to 0.35 USD with Claude Code, and 68.6 s with Codex. A fetch of CPython at the depth 1 took about 8 s to 13 s, and the phase `related` ended within 20 s of its start in each run with Claude Code on Linux.

M6: No related repository stopped a run.
