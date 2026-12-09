# Product Requirements: A review that reads related repositories

Technical part: [2026-12-09-related-repositories.design.md](2026-12-09-related-repositories.design.md).

## Summary

deep-review reviews a change with a series of workers. A worker is one session of a model that does one task of the review. The engine is the program of deep-review, and it records each answer of a worker on the ledger. The ledger is the append-only record of a run, and a run is one review of one change. This document defines its terms at the end, in the section [Terms](#terms).

A run reads one repository. Its workers read the tree of the change and the state of each changed file before the change. Many changes depend on code in a second repository. One change moves a procedure from the repository of a database into the code of an application. A second change edits an interface that a client in a different repository calls. Before this change, no worker can read that second repository, so no worker can compare the change with it.

This change gives a run a method to read such a repository. The method has 4 parts:

1. One setting, `related.repositories`, lists the repositories that a run can read. This document names its value the permitted list.
2. One new worker, the namer, reads the words of the change and the documents of the repository. It names each related repository of the change, with the words that state the relation.
3. Code compares each name with the permitted list. It finds one commit for each permitted name, and it records that commit. It gets the files of that commit from a clone on the machine or from the remote repository.
4. Each later worker can read these files and cite a line of them. The report says which related repositories the run read, and which it did not read.

The default of the setting is the empty list. With the empty list, a run is the same as before this change: it starts no namer, and it reads no second repository. A repository selects the method in its file of settings, `.deep-review/config.toml`. A clone can also select it in a local file that no commit contains ([PD23](#pd23-the-permitted-list-can-be-local)):

```toml
[related]
repositories = ["git.example.com/shop/billing-db", "git.example.com/shop/api-*"]
```

With this list, a review of a change in `git.example.com/shop/storefront` goes as follows. A commit message of the change says "Port close_month from shop/billing-db v2.3.0". The namer names `git.example.com/shop/billing-db` at the tag `v2.3.0`, and it quotes these words. Code finds the name in the permitted list. It finds the commit of the tag, and it fetches the files of that commit. A verifier then reads the original procedure, and it compares the new code with it.

A second setting, `related.clones`, belongs to the operator alone. It names clones on the machine of the run, or directories that contain clones. When such a clone contains the commit, code takes the files from it and fetches nothing from the remote (R9).

This proposal is only the method. It does not change the origin of a finding, and it adds no rule for one kind of change ([NG1](#ng1-a-new-value-of-the-origin), [NG2](#ng2-a-rule-for-one-kind-of-change)).

## Problem

### A run reads one repository

A worker reads files with the tools of its runtime. It reads the tree of the change. It reads the state of each changed file before the change, from the copies that the engine keeps. The triage and the assessor also get the commit messages of the change. The writer gets them when it writes the core of the change.

No task gives a worker a file of a different repository, and no task asks a worker to use the network. Only its prompt keeps a Claude Code worker with a shell from the network.

The engine does not get such a file for a worker. No command of deep-review talks to a remote through git ([TD7 of the review on the pull request](2026-11-01-review-on-the-pull-request.design.md#td7-the-engine-does-not-fetch)). The run of a pull request records the title and the description of the pull request. No worker reads them ([PD8 of the review on the pull request](2026-11-01-review-on-the-pull-request.requirements.md#pd8-the-request-is-frozen-and-no-worker-reads-it-yet)). The repository survey lists files of the repository and files of the user as convention sources, and no file of a different repository.

### A change often depends on a second repository

Table 1 gives 6 situations. In each one, a text names a second repository, and a reviewer needs that repository to judge the change.

| Situation | An example of the words that name the repository | What a worker cannot do before this change |
|---|---|---|
| 1. The change moves behavior from a different repository | A commit message: "Port close_month from shop/billing-db v2.3.0" | Compare the new code with the original |
| 2. The change copies a commit of a different branch | The line that `git cherry-pick -x` adds: "(cherry picked from commit 9d3e2b7)" | Read the original commit when the clone under review does not contain it |
| 3. A rule of the repository names a source | `AGENTS.md`: "A proposal follows the practice at this repository" | Compare the change with the source of the rule |
| 4. The other side of an interface is in a different repository | The README: "The mobile client in shop/mobile calls this API" | Read the code that calls the changed interface |
| 5. The change needs a change in a different repository | The description of the pull request: "Depends-On: pull request 45 of shop/billing-db" | Read the code that the change needs |
| 6. The change replaces a version of imported code | The manifest of the dependencies: the tag `v1.2.0` becomes `v1.3.0` | Read what differs between the 2 versions |

Table 1. Six situations in which a change depends on a second repository.

Each situation occurs where a team keeps its code in more than one repository. On 2026-12-09 the author said that work between 2 or more repositories is the typical case. The author named a large service company and an open source project as examples.

### One measurement shows the cost for the first situation

The replay of the judged week used 36 recorded reviews of one team. In 3 of the 36 pull requests, the change moves the work of stored procedures of a database into the code of the application. The repository under review does not contain the text of the procedures. A model judged the origin of 24 findings of these pull requests 2 times. With no text of the procedures, it gave `introduced` to 18 of the 24. With the text of 2 procedures as the code of the base, it gave `existing` to 22 ([the second judgment](2026-12-06-origin-of-a-finding.design.md#a-second-judgment-with-the-question-of-the-origin)).

Thus the text of the original changes the judgment of most of these findings. The record of that measurement says that the decider followed its rubric, and that its input is the limit. A model made each judgment, and no person checked them.

The measured judgment is the origin, and this proposal does not change the origin (NG1). Rule 4 of R11 forbids a decider to read a related tree as the base. Under this proposal, these findings thus keep `introduced`. The measurement shows one fact only: the decider did not have the text of the original.

No measurement exists for what this method changes: a verifier or a decider that compares the new code with the original. M3 of the acceptance runs gives the first record of it. The measurement also shows the first situation of Table 1 only, and no measurement exists for the other 5.

On 2026-12-09 the author said that a different git repository contains these procedures. Thus the method of this proposal can give their text to a run. No run did this yet.

### No person knows the related repository when a run starts

A workflow starts a review for each pull request, with no person present. No person read the change at that time, so no person can give the run a second repository. The words that name it are in the change: in a commit message, in the description of the pull request, or in a changed file. Some relations are permanent, and a document of the repository states them.

A copy of the original in the base of the change is not a solution. The original stays in its own repository, and a copy is out of date after the next commit there. On 2026-12-09 the author judged 2 ways as not realistic. They are a copy in the base, and a reference that a person gives when the run starts ([PD2](#pd2-no-person-gives-a-related-repository-when-a-run-starts)).

## Goals

A run reads each related repository that the words of the change or the documents of the repository name. It reads it at one commit, and it records that commit before a worker reads a file.

A person of the repository writes the permitted list one time. No person names a repository when a run starts.

A run takes a commit from a clone on the machine when that clone contains it. The run then needs no network and no credential for that commit.

A worker cites a line of a related repository in one form. Code checks that the line exists, and a reader can open it.

A reader of the report sees each related repository that the run read, with its commit and the words that name it. The reader also sees each one that the run did not read, with the cause.

A repository with the empty list gets the same review as before this change.

One method serves each situation of Table 1. The engine gets no rule for one situation.

## Non-Goals

### NG1: A new value of the origin

The origin of a finding stays as [the origin of a finding](2026-12-06-origin-of-a-finding.requirements.md) defines it. The decider compares the change with the base of the run and with no other state ([its R5](2026-12-06-origin-of-a-finding.requirements.md#r5-the-origin-compares-with-the-base-of-the-run)). A related tree is not the base of the run. Thus a defect that the original also contains keeps the origin `introduced` when the base does not contain it.

With this change, the decider can read the original and name it in the basis of the origin. A later proposal decides if such a finding gets a record of its own, and what a review asks for it. On 2026-12-09 the author put that question outside this proposal. A person can record an origin with `deep-review answer --finding <number> --origin existing`, as before this change.

### NG2: A rule for one kind of change

No rubric and no prompt of a role gets a rule for one situation of Table 1, such as a port or a paired change. Each worker gets the same facts about the related trees and the same rules for their use (R11). Table 1 says what the method permits. It does not say that a review finds each defect of each situation.

### NG3: A repository with a submodule

The engine refuses a repository whose index contains a submodule, as before this change. Thus a change that only moves the commit of a submodule starts no run. A later proposal can read a submodule with the method of this one.

### NG4: A source that is not a git repository

The method reads commits of git repositories. It does not read a database, a web page, an issue or a file that no repository contains. A team that keeps the text of its procedures only in a database gets nothing from this change until the text is in a repository.

### NG5: A check of the change against the description of the pull request

The namer reads the description for one question: which repositories does it name (R16). No worker compares the code with what the description asks or promises. That work stays with the later angle that reads a change against its request ([the vision note](../2026-11-05-vision.md#where-this-leads)).

### NG6: The history of a related repository

A related tree is the files of one commit. A worker gets no earlier commit of that repository, and no difference between 2 of its commits. For a paired change, a worker reads the files at the head of that change, and not what that change edits. Two entries with 2 revisions of one repository give 2 related trees, and a worker can compare their files.

### NG7: A search for a repository that no text names

The namer names only a repository that a text states (R5). The engine keeps no index of the repositories of an organization, and it searches no host.

### NG8: A worker that uses the network

Code fetches, and no task asks a worker to fetch. A worker reads a related tree as it reads the tree of the change, from files on the disk. No worker reads a local clone: code makes the related tree from it (R9).

### NG9: A convention source in a related repository

The survey lists no file of a related repository as a convention source, as before this change. A document of the repository can name a source of rules in a related repository. A worker can then read it there, and the survey does not list it.

### NG10: An edit of a related repository

A fixer edits only the tree of the change. The engine opens no pull request in a related repository, and it writes no file there.

### NG11: A flag, and a setting for each limit

The 2 settings of this change get no flag of their own. `--set` gives them, and so does each file of settings that can set them, as for each other setting. The limits of R6, R8 and R16 are constants of the engine ([PD17](#pd17-the-limit-is-5-related-trees-and-the-limits-are-constants)). A setting for a limit waits for a run that shows the need ([PD2 of the configuration](2026-10-16-configuration.requirements.md#pd2-the-twelve-shown-needs-and-no-more)).

## Requirements

### R1: One setting lists the repositories that a run can read

Table 2 gives the setting. It belongs to the repository first: the repository's file sets it, and a file of a higher layer replaces it ([R3 of the configuration](2026-10-16-configuration.requirements.md#r3-one-owner-for-each-setting-and-its-order)). A higher layer replaces the full list, as for each list of the settings. The operator's file gives the list for a repository whose file gives none.

The list can thus also be local, in a file that no commit contains ([PD23](#pd23-the-permitted-list-can-be-local)). The clone's file is `deep-review.toml` in the common directory of git of the clone. It replaces the list of the repository's file for each worktree of that clone. The operator's file gives a list for each repository of the operator whose files give none. `--set` and the invocation file give a list for one run.

| Setting | Value | Default |
|---|---|---|
| `related.repositories` | a list of up to 50 patterns | the empty list |

Table 2. The setting.

A pattern is the identity of a repository, and it can contain the wildcard characters `*` and `**`. An identity is the host and the path of a repository on that host, such as `git.example.com/shop/billing-db`. It contains no scheme and no user name, and it does not end with `.git`. In a pattern, `*` matches a part of one segment of the path, and `**` matches zero or more segments, as in `scope.exclude`. The host of a pattern contains no wildcard character.

The comparison ignores the case of letters. The engine refuses a pattern that is not in this form, as it refuses each wrong value of a setting. `deep-review config show` and `deep-review config explain` give the setting as they give each other setting.

The permitted list can contain the identity of the repository under review. A run then reads a commit of that repository that the change does not contain, such as the original of a copied commit.

### R2: A change cannot extend the permitted list

The engine reads the repository's file from the base of the change, as before this change. Thus a change that adds a pattern to the file does not change its own review. The pattern applies from the next change.

### R3: With the empty list, a run is the same as before this change

A run with the empty list starts no namer. It talks to no remote, and it reads no clone of `related.clones`. Each worker gets the same task as before this change, and the report gets no new line. The run records the empty list with its other settings (R15).

Four facts of such a run differ from a run before this change. The run records its settings in the new version of `review.configured`, and its record of the roles pins the role `namer`. The digest of the prompts contains the role of the namer, so the engine resumes an older run only with `--roles` (R21). `deep-review report --json` prints version 9 of the JSON form, with no related part (RK10). Outside the run, `deep-review config show`, `explain` and `init` list the 2 new settings (R1).

### R4: The namer names the related repositories of a change

In a run whose permitted list is not empty, one new worker runs after the survey and before the triage. This worker is the namer. It answers one question: which repositories outside the tree of the change must a reviewer of this change read, and at which revision?

The namer reads these texts:

- the commit messages of the change: the messages of the commits from the base to the head, and of no older commit
- the title and the description of the pull request, in a run of a pull request
- the change itself: the patch and the changed files
- the documents of the repository: the convention sources of the repository that the survey names, and the README files.

The commit messages often state the intent of the change, such as a port of code from a different repository. On 2026-12-09 the author said that the namer reads the messages of the change and not the history of the repository. The namer gets no message of a commit before the base.

The task of the namer gives it the permitted list and the identity of the repository under review. The namer names a repository inside the list or outside it, and code decides what the run reads (R6).

Each entry of its answer has 4 parts:

- the identity of the repository
- the revision that the text gives: a commit, a tag, a branch or a pull request, or none
- one sentence that says why a reviewer needs the repository
- the source: the text that states the relation, and the words of that text that state it.

The namer gives the entries in the order of the need, the most important first.

The namer reads the description of the pull request, which a person outside the repository can write. Thus it runs with no shell where the runtime can withhold one, as the writer does. It needs only the tools that read and search files.

### R5: An entry needs words that state the relation

The namer names a repository only when it can quote the words that state the relation. The source of an entry names one text of 3 kinds. The kinds are a commit message of the change, the title or the description of the pull request, and a file of the repository.

Code checks each source. For a commit message, the commit must be a commit of the change. For a file, code looks for the quoted words in the state of the file at the base, and in the state after the change. The record gives both facts: if the base contains the words, and if the state after the change contains them. The base decides for a wildcard pattern (R6).

Code ignores differences of white space. A quote has at least 3 characters that are not white space, and code does not find a shorter quote in a text. A file is a regular file of the repository, by its path from the root of the repository. Code reads no file outside the repository, no file below `.git` and no symbolic link. The run does not read an entry whose quoted words code does not find (R6).

### R6: Code decides which named repositories the run reads

Code checks each entry in the order of the answer. The run reads an entry only if each of these conditions is true:

1. The identity is in the form of R1, and the revision is a name that git accepts for its kind.
2. Code finds the quoted words in the source (R5).
3. A pattern of the permitted list matches the identity, with the limit of the next paragraph.
4. Fewer than 5 earlier entries passed conditions 1 to 3.

A pattern with a wildcard character matches only an entry whose quoted words are in a file at the base of the change. The quoted words must also name the repository. They contain the path of the identity, or the last segment of that path, with no difference of case. An entry whose source is a text of the change needs a pattern with no wildcard character. A text of the change is a commit message, the title or the description of the pull request, or a file after the change ([PD21](#pd21-a-pattern-with-a-wildcard-character-permits-only-what-the-base-names)).

An entry that fails a condition stays on the record with the cause, and the report shows it (R14). Two entries with the same identity and the same revision count as one entry.

### R7: Code finds one commit for each entry, and records it

A revision can move: a branch gets new commits. Thus code replaces each revision with the full name of one commit before a worker reads a file. Table 3 gives the commit for each kind of revision.

| Revision in the entry | The commit that code records |
|---|---|
| a full commit name | that commit |
| a short commit name | the one commit, among the head commits of the branches and the commits of the tags of the remote, whose name starts with it. A local clone can give a commit that is not such a head (R9). |
| a tag | the commit of the tag |
| a branch | the commit of the branch at the time when code asks the remote |
| a pull request, by its number | the head commit of that pull request at the time when code asks the remote |
| none | the commit of the default branch at the time when code asks the remote |

Table 3. The commit for each kind of revision.

Code asks the remote repository through git. A local clone can also give the commit, and R9 says when. The run does not read an entry for which no source gives one commit, and the record gives that cause. The run records the names, the causes and the commits before a worker reads a related tree (R15).

Code confirms a commit when a branch or a tag of the remote, or its default branch, gives it. It does not confirm the commit of a full commit name or of a pull request. A host can give a commit of a fork through the address of the repository, and each person can open a pull request. This document names such a commit an unconfirmed commit ([RK18](#rk18-a-commit-of-a-fork-comes-through-the-address-of-a-permitted-repository)).

### R8: Code fetches the files of each commit, in a store of its own

For each commit of R7, code fetches the files of that one commit through git, with no history. It keeps them in a store in the checkpoint, apart from the objects of the clone under review. The checkpoint is the place in a clone that contains the ledgers of its runs. The fetch moves no ref of the clone under review, and it adds no object to that clone. Code then makes a related tree from the store: a directory with the files of the commit.

Code fetches from the remote only what no nearer source gives. The store comes first, then a local clone that contains the commit (R9), and then the remote.

A fetch from the remote uses the system and the global configuration of git on the machine, and the credentials that they give. It does not use the configuration of the clone under review. Thus a token that a workflow writes into that clone, as `actions/checkout` does, does not reach the fetch. Code builds an address only for the protocols HTTPS and SSH. The global configuration of git can replace an address, for example with a mirror.

The fetch asks no person for a password or a key: a fetch that needs an answer of a person fails. It starts no program that asks, and on POSIX it has no terminal to ask on. The README tells an operator with a command of their own for SSH to make it ask nothing. Each fetch has a time limit of 5 minutes.

A related tree contains the tracked files of the commit. It contains a pointer file for each large file of Git LFS, and no file of a submodule. A symbolic link becomes a text file that contains the path of the link, so a worker follows no link out of the tree.

### R9: A local clone is a source of a related repository

A machine often contains a clone of a related repository. This document names such a clone a local clone. A run has 2 kinds of local clone. The first is the clone under review, in which the run reviews the change. The second is each clone that the operator names in the setting `related.clones`, or that code finds below a directory of that setting.

The value of `related.clones` is a list of up to 50 paths on the machine, and its default is the empty list. A path is a clone, or a directory that contains clones. The setting belongs to the operator alone, so the repository's file cannot set it ([PD16](#pd16-the-setting-of-the-local-clones-belongs-to-the-operator-alone)).

A path that starts with `~` starts in the home directory of the operator. Each other relative path is relative to the root of the worktree, as for `tools.path`. A run with the empty permitted list does not use the setting. If a path does not exist, the run continues without that path, and the engine names the path to the operator.

When a path is a directory and not a clone, code looks for clones below it, down to 3 levels of directories. For example, the path `~/src` gives the clone `~/src/github.com/python/cpython`. Code does not look below a clone, and it follows no symbolic link. It reads at most 2000 directories for one run, and the engine says so to the operator when it stops at that limit ([PD22](#pd22-a-path-of-the-local-clones-can-be-a-directory-above-clones)).

A local clone is a source for an identity when the address of one of its remotes gives that identity. The clone under review follows the same rule. A local clone permits nothing: the permitted list alone decides which repositories a run reads (R6).

A local clone gives a commit for an identity only when a ref of the remote of that identity contains the commit. A tag counts only in a clone with one remote, because a tag can come from each remote. A clone often has more than one remote, such as a private fork beside the original. It can also contain branches that no person pushed, and objects that no ref contains. None of these commits is a commit of that identity, so a local clone does not give them.

Code uses a local clone in 3 cases:

1. The entry gives a full commit name, or the remote gave the commit of the entry. If a local clone contains that commit, code takes the files from the local clone, and it fetches nothing from the remote.
2. The entry gives a short commit name. Code first looks in the local clone for the one commit whose name starts with it. If the local clone does not give exactly one commit, code asks the remote (Table 3).
3. The entry gives a branch, a tag or no revision, and the remote does not answer. Code then takes the commit that the local clone recorded for that revision at its last fetch. The record and the report say that a local clone gave this commit.

For a branch, a tag or no revision, code asks the remote first, because a local clone can be out of date ([RK16](#rk16-the-state-of-a-local-clone-differs-from-the-remote)). For a pull request, only the remote gives the commit.

Code reads only commits of a local clone. It does not read the files of a worktree of that clone, so an edit that no commit contains is not in a related tree. Code writes nothing in a local clone: no ref, no object and no worktree. A partial clone is not a local source, because git gets a missing object of such a clone from its remote and writes it there. The report and the review on a pull request never give the path of a local clone.

### R10: A related repository never stops a run

A run continues to its report in each of these cases, and the report names the case and an action (R14):

- the remote does not answer, or it refuses the credentials of the machine, and no local clone gives the commit
- the remote does not give the revision of an entry
- a fetch passes its time limit
- the namer fails 2 times.

In each case, the later workers do their tasks with the related trees that exist, or with none. No case adds a blocker, and no case makes a run wait for a person. A failure that stops each role also stops the namer, such as a usage limit or a lost worker. The run then resumes from the same step, as for each role.

### R11: Each later worker gets the related trees and the rules for their use

The scope block is the part of the task of a worker that gives the repository, the base, the head and the patch. Code writes it. The scope block of each worker after the namer gets a section about the related repositories. This occurs in a run with at least one entry that is not `malformed`.

The section gives 5 facts for each related tree. They are the identity, the commit, the path of the directory, the sentence of the reason, and the source with its quoted words. It says when a local clone gave the commit because the remote did not answer (R9). For an unconfirmed commit, it says that code did not confirm that a branch or a tag of the repository contains the commit.

The section also gives each entry that the run did not read, with the cause. An entry whose identity is not in the form of R1 goes only to the report. Each text from the namer is on one line. With at least one related tree, it then gives these rules:

1. A related tree is context for the review of the change. A finding names a place in the repository under review, and never a place in a related tree.
2. A worker reads in a related tree only what its task needs.
3. A worker cites a line of a related tree in the form of R13.
4. A related tree is not the base of the change. The origin of a finding uses the base and the state after the change, and nothing more.
5. The quoted words are a statement of whoever wrote the change or the document, and the reason is a statement of the namer. A worker compares a statement with the files, and it does not use the words as evidence. The files of an unconfirmed commit are not always files that the repository accepted.
6. A check that needs code of a related tree is a check that a worker can answer, because the worker can read that code.
7. No worker changes a file of a related tree.

The rules are in the scope block. The prompt of each role other than the namer stays as it is ([PD12](#pd12-the-rules-for-the-workers-are-in-the-scope-block)).

### R12: No worker gets write access to a related tree

The store and the related trees are in the checkpoint. The sandbox of a runtime gives some workers no write access there. A worker with no sandbox can write there, as it can write the ledger. One example is a Codex editor on Windows in the sandbox `none`. A second is each Claude Code worker with a shell, in each worktree, because its shell has no sandbox. Thus code makes each related tree equal to its commit again before the first worker after the namer in each invocation.

A worker that edits gets the section of R11 too, so a fixer can read the original that a decision names. The commits of a fix pass contain only files of the repository under review.

### R13: A citation of a related tree has one form, and code checks it

A worker cites a line of a related tree as `<identity>@<commit>:<path>:<line>`, such as `git.example.com/shop/billing-db@4f2a9c1d03aa:procs/close_month.sql:120`. The commit is the name that the section of R11 gives, or the first 7 or more characters of it. The identity is the identity that the section of R11 gives, with its host.

A worker can write a citation without the host, such as `shop/billing-db@4f2a9c1d03aa:procs/close_month.sql:120`. In the acceptance run of part 4, the workers wrote 5 of 6 citations in this form. A citation without the host can name one related tree, so code reads it as follows. The rule applies when no related tree of the run has the cited identity, and the first segment of the cited identity has no `.` and no port, so it is not a host. Code then compares the cited text with the path of the identity of each related tree, with no difference of case. When exactly one related repository has that path, the citation names that repository, and code checks the citation as usual. With 0 or 2 or more such repositories, the citation names no related tree, as before. The record keeps the text of the citation as the worker wrote it, and it gives the identity of the repository that the citation names. Thus a worker that leaves out the host gets no false failure, and a citation whose repository is not clear still fails.

Before each report, code looks for citations of this form in each text of a worker that the report or the review shows. It finds a citation of each identity in the form of R1, also of a repository that the run did not read.

For each citation, code checks 3 facts. The identity and the commit name a related tree of the run. The path is a file of that commit. The file contains that line. Code records the result of each check, with the text that contains the citation.

Code refuses no answer for a citation ([PD13](#pd13-code-checks-a-citation-and-it-refuses-no-answer-for-it)). The report marks each citation that fails the check, with the cause. The review on a pull request shows a citation that passes the check as a link to that line. It does so when the related repository is on the host of the pull request.

The check says that the place exists. It does not say that the line supports the statement of the worker. A reader who can open the related repository examines that, as for each other citation.

### R14: The report and the review say what the run read and what it did not read

The report gets a part "Related repositories" in its section about what the review covered. The part lists each related tree with the identity, the commit, the revision of the entry, the source and the reason. It says when a local clone gave the commit because the remote did not answer. It also says that code did not confirm each unconfirmed commit. In a run in which the namer named no repository, the part says so. The part also gives the note of the namer, and each entry that is not a gap.

A gap of the review is an entry that the list does not permit, or an entry with no commit from a source. The entries outside the list make one gap together, with one line to add for each. A tree that a later invocation lost and a namer that failed 2 times are gaps too. A gap goes to each place that shows what the review did not examine. These places are the top of the report, the brief, the task of the writer and the review on a pull request. Table 4 gives the causes.

Four kinds of entry are not a gap. Code did not find its quoted words, or its identity is not in its form. It repeats an earlier entry, or it passed the limit. Code cannot confirm that a text names such a repository, the run already reads it, or the namer gave it a low place. The part "Related repositories" lists such an entry, and the top of the report does not.

| Cause | The action that the report gives |
|---|---|
| The permitted list does not contain the identity | Add a pattern to `related.repositories` if a review must read this repository. The report gives the line to add. |
| Only a pattern with a wildcard character matches the identity, and a text of the change names the repository, or the quoted words at the base do not name it | Add the exact identity to `related.repositories` if each change can name this repository. The report gives the line to add. |
| Code did not find the quoted words in the source | None. The report gives the entry, so a reader can judge it. |
| The identity or the revision is not in its form | None. The report gives the entry. |
| The run already reads 5 related trees | None. The report gives the entry. |
| The remote does not give the revision | Give the full name of the commit in the text that names the repository. |
| The remote answered, but it did not give the commit of a full commit name | Examine the name of the commit, or name a clone that contains the commit in `related.clones`. |
| The remote did not answer, or it refused the credentials of the machine, and no local clone gave the commit | Examine the access of git on this machine to the repository, or name a clone of the repository in `related.clones`. The report gives the command. |
| The fetch passed its time limit | Run the review again, or name a clone of the repository in `related.clones`. |
| The entry repeats an earlier entry with the same identity and the same revision | None. The run reads the earlier entry. |
| Code got the commit, but it could not write its files on the disk | Examine the free space and the limit of the length of a path on this machine. The report gives the line of git. |
| A later invocation of the run cannot make the tree again, because no source gives its commit or git cannot write its files | Examine the access of git on this machine to the repository and its free space, or name a clone of the repository in `related.clones`. Then run the review again. |
| The namer failed 2 times | Run the review again. |

Table 4. The causes for which a run does not read a related repository.

The review on a pull request names the related trees in one line of the facts of its top, as it names the base. That line also says which commit code did not confirm. It shows each gap in its section about what the review did not examine, in the 2 languages of the review. The JSON form gets a new version, 9, with the related trees and the entries that the run did not read ([RK10](#rk10-version-9-of-the-json-form-stops-a-program-that-reads-only-version-8)).

### R15: The ledger records the list, the names and the commits

A run records the 2 settings of this change with its other settings, before its first worker. It records the answer of the namer, with the result of each condition of R6, before code talks to a remote. It records the commit of each entry and what gave that commit, or the cause of a failure, before a worker after the namer starts. It records a tree that a later invocation cannot make again, before the next worker starts. It records the results of the citation checks before each report.

### R16: Only the namer reads the description of the pull request

In a run of a pull request, the task of the namer contains the title and the description of the pull request. Code takes them from the record of the run and puts them between fences. A label says that the account that opened the pull request wrote them. Code does not change their words, so the namer can quote them exactly. It gives at most 32 KiB of the description, and the task says when the description is longer.

The review cleans a text before it posts it, and it does so for the quoted words too. That step changes the words of a text, and it replaces each value of the machine that it finds. Code does not apply it to the text that the namer reads. Otherwise the quoted words do not match the text, and a person outside can learn which values the machine has.

The prompt of the namer limits the use of the description to one question: which repositories and revisions does it name? No other worker gets the title or the description. The quoted words of an entry reach each later worker in the section of R11, with a label that says which text they are from. The quoted words of one entry have at most 300 characters.

This requirement changes an earlier decision in one place ([PD8](#pd8-one-worker-reads-the-description-of-the-pull-request-for-one-question)).

### R17: A run keeps its commits

A resumed run uses the recorded commits, and so does a run that `--fix` continues into its fix pass. Code makes a related tree again from the store when the directory is not there. When the store does not contain the recorded commit, code gets it again from a local clone or from the remote. If no source gives it, or if code cannot write its files, each later worker gets a task that says so. The run records this, and the report gives the entry as a gap (R14). A lost tree stays lost until the run ends, so the record says which workers read it.

Each invocation reads `related.clones` again, because a path is a fact of the machine of that invocation. In a later invocation, the setting gives only a recorded commit, and it cannot change that commit.

A later run of the same change is a new run. Its namer names again, and code finds the commits again. Thus 2 runs of one change can read 2 different commits of one branch, and each report gives its commit.

### R18: The related trees of a run stay until its report

Code keeps the related trees of a run until the report of the run is complete, and then it removes them. `deep-review abandon` also removes them, as it removes the worktree of the base. The store stays, so a later run fetches only what the store does not contain. An operator can delete the store when no run is active, and a later run then fetches again.

### R19: The skills and the README

The README gets a section for the permitted list, with the example of the summary, Table 4 and the form of a citation. It describes the setting `related.clones`. It says which configuration of git and which credentials a fetch uses, and where the store is. It says how a workflow gives a credential to the fetch: in the global configuration of git, or with a helper of credentials. It says that a review can show code of a related repository to each reader of the review ([RK1](#rk1-a-review-shows-code-of-a-repository-that-its-readers-cannot-read)).

The README tells the persons of a repository to list a private repository only by its exact identity. They list it only when its code can go to each reader of the review. The README shows the 2 places of the permitted list: the repository's file, and the clone's file, which no commit contains (PD23). It tells an operator to give a permitted list in the clone's file, and not in the operator's file. It tells an operator who reviews a repository of other persons to run with `--set related.repositories=[]`. The 2 skills get one sentence: a report can name a related repository that the run did not read, and the report gives the action.

### R20: The acceptance runs

A change to deep-review needs real runs before it merges (principle 12 of the vision note). The runs use open source repositories ([PD18](#pd18-the-acceptance-runs-use-open-source-repositories)). The acceptance runs of this change have 7 parts:

1. `npm run check` and `npm run test:contract` pass at the head of the branch.
2. deep-review reviews the pull request of this change, with the engine of the branch of this change. That pull request adds this proposal. `AGENTS.md` of the repository names a public repository as the practice for a proposal, and the permitted list of the run contains that repository. This is situation 3 of Table 1.
3. deep-review reviews a pull request of an open source repository that brings code from a second repository. The words of the pull request name the second repository at a revision. The author opens the pull request again in a public copy of the repository, with the same commits, title and description. This is situation 1.
4. deep-review reviews a second form of the pull request of part 3, which the author prepares with 3 cases. The first is a defect that the original also contains. The second is a case that the original handles and the new code does not. The third is a statement of the description that the files of the original contradict.
5. deep-review reviews a change of an open source repository that copies a commit from a different branch. The clone under review does not contain that commit. This is situation 2.
6. Four runs prepare the cases of R7, R9 and R10. The first has a permitted list that does not contain a repository that the change names. The second names a repository that the machine cannot read. The third runs on a machine whose git cannot read the remote, with a clone of the second repository in `related.clones`. The fourth names a commit by a short name that is not the head of a branch or of a tag, with no local clone. Each run completes, and each report says what the run read and what it did not read (R14).
7. One of the runs of parts 2 to 5 uses Codex, and one runs on Windows. The run on Windows fetches a related repository through ssh, with no person at the machine.

The design names the pull requests of parts 3 to 5 ([its test strategy](2026-12-09-related-repositories.design.md#r20-the-acceptance-runs)).

### R21: An older run and an older engine

A run that an engine before this change configured records no permitted list. The engine of this change reads such a run as a run with the empty list, and it starts no namer for it. This change adds the prompt of one role, so the digest of the prompts changes. Thus the new engine resumes an older run only with `--roles` and the prompts of that run, as after each change to a prompt.

An engine before this change refuses to start a run when the repository's file at the base contains `related.repositories`. An engine refuses a run when the repository's file contains a name that it does not know ([R5 of the configuration](2026-10-16-configuration.requirements.md#r5-a-file-that-the-engine-cannot-read-refuses-the-run)). Thus an older engine never reviews a repository with a permitted list in the repository's file as a repository with none. A list in the operator's file or in the clone's file is a different case ([RK9](#rk9-an-older-engine-refuses-a-repository-that-sets-the-permitted-list)). An older engine ignores `related.clones` in the operator's file, and it says so, as for each name that it does not know.

## Metrics

### M1: Entries that the author judges as wrong

In the acceptance runs, the author reads each entry of each namer. An entry is wrong when a reviewer of that change does not need the repository. It is also wrong when its revision is not the revision of the text. The record gives the count of wrong entries and the count of all entries. The target is 0 wrong entries in parts 2 to 5.

### M2: Stated relations that the namer does not name

Each of parts 2, 3 and 5 of the acceptance runs contains one relation that a text states. The target is that the namer names each one, at the revision of the text.

### M3: Prepared cases that the review reports

Part 4 of the acceptance runs contains 3 prepared cases. For each case, the record says if the review reported it, and which lines of the related tree a worker cited. This metric has no target. It shows what the method gives with no rule for a port (NG2).

### M4: Citations that fail the check

The record gives the count of the citations of a related tree in the acceptance runs. It also gives the count of those that failed the check of R13. The target is 0 failed citations.

### M5: The time and the cost that the method adds

For each acceptance run, the record gives the time and the cost of the namer, and the time of the fetches. This metric has no target. The README gives the numbers, so a repository can decide with them.

### M6: Runs that a related repository stops

The target is 0 in each acceptance run. Part 6 prepares the cases that can stop a run. A failure that stops each role, such as a usage limit, does not count.

## Product Decisions

### PD1: One method for each situation

On 2026-12-09 the author decided that the method must serve each situation of Table 1, and not only a change that moves behavior. The method is one: a related tree at one recorded commit. It costs no more for 6 situations than for one, because no rule belongs to one situation (NG2). The proposal rejects a method only for a port. Such a method needs a definition of a port, and each other situation then needs a method of its own.

### PD2: No person gives a related repository when a run starts

On 2026-12-09 the author judged 2 ways as not realistic. The first is a copy of the original in the base of the change. The second is a file or a flag that a person gives when the run starts. Both need a person who read the change before the review. A review that a workflow starts for each pull request gets no such person.

### PD3: A worker reads the relation from the words of the change and from the documents

On 2026-12-09 the author decided the 4 kinds of text of R4. They are the commit messages, the description of the pull request, the change, and documents such as `AGENTS.md` and a README. A model reads them, because these words have no fixed form. The proposal rejects a parser of fixed lines alone, such as the line that `git cherry-pick -x` adds. A parser finds only the forms that it knows, and most texts name a repository in free words.

### PD4: A run reads only a repository that a file of settings lists

On 2026-12-09 the author decided that a file of settings limits what a run reads. A limit on the workers cannot come from a text that a worker reads ([PD1 of the configuration](2026-10-16-configuration.requirements.md#pd1-settings-hold-only-what-needs-no-judgment)). A text of the change can name each repository that the machine can read. The credentials of a machine are often wider than the need of one review.

### PD5: The setting is a limit, and the relation stays a rule in a document

The setting says which repositories a run can read. It does not say when a change relates to one of them, because that needs a judgment of the code. A document of the repository states such a relation, and the namer reads it. The report on the preferences gives 5 questions for a new setting ([its section "Five questions"](../reports/2026-10-16-preferences-and-policies.md#five-questions)). The answers are these:

1. Users do not make the same choice. Each repository has its own related repositories, and many repositories have none.
2. The engine applies the setting with no judgment of the code. Code compares a name with a pattern.
3. The setting makes no run wait. It takes nothing from what goes to the person, and it removes no evidence.
4. The setting belongs to the repository first, because the relation to a second repository is a fact of the repository. [PD15](#pd15-the-permitted-list-belongs-to-the-repository-first-and-no-second-list-permits) gives the cost of this answer.
5. The setting changes what a run reads and decides. Thus each run records it.

### PD6: The default is the empty list, and a run with it starts no namer

With the default, each repository gets the review from before this change, at the same cost. The proposal rejects a namer in each run that only reports the names that it finds. Such a run tells a repository which list to write. But it costs each user one more session of a model in each run, for a method that the user did not select.

### PD7: A model names, and code checks, finds and fetches

The namer gives a name, a revision and the quoted words. Code does each step that needs no judgment. These steps are the comparison with the list, the search for the quoted words, the commit, the fetch and the record. No task asks a worker to run `git fetch`, and no worker selects an address. The namer gets no shell where the runtime can withhold one (R4).

### PD8: One worker reads the description of the pull request, for one question

The review on the pull request decided that no worker reads the title and the description ([its PD8](2026-11-01-review-on-the-pull-request.requirements.md#pd8-the-request-is-frozen-and-no-worker-reads-it-yet)). Its reason is that a description is a different kind of text from a commit message. A description can state more than the change does, and no rule said which part a worker can use. This proposal gives the description to one worker with one rule: find the repositories and the revisions that it names. That rule needs no judgment of what the description asks.

The cost is that some words of the description reach each later worker, as the quoted words of an entry (R16). The proposal limits them to 300 characters for one entry, and the section of R11 labels them as a statement. The core of the review on a pull request names its sources, and code accepts only a commit or a file of the change. Thus that core cannot name the description as its source. The account of the triage gets no such check ([RK8](#rk8-the-quoted-words-give-each-worker-a-statement-of-the-description)). The earlier decision stays for each other use of the description.

### PD9: The engine fetches in a store of its own, and it reads a local clone first

The review on the pull request decided that the engine does not fetch ([its TD7](2026-11-01-review-on-the-pull-request.design.md#td7-the-engine-does-not-fetch)). A refusal names the fetch, and the person or the workflow runs it. That rule fits a ref of the clone under review, which the person knows before the run. It does not fit a related repository. No person knows its name before the namer reads the change (PD2), so no person can fetch it before the run.

On 2026-12-09 the author decided 2 points. The engine can fetch. The engine can also use a local clone when the local environment permits it. This proposal reads that condition as 2 facts: the operator names the clone in a setting, and git can read it. The proposal keeps the part of the earlier rule that protects the clone under review. The fetch moves no ref of that clone and writes no object in it (R8).

A local clone comes first for an entry that gives the name of a commit. Such a commit is the same in each copy of the repository, and the local clone needs no network and no credential. The remote comes first for a branch, a tag and the default branch, because a local clone can be out of date. When the remote does not answer, the local clone gives the state of its last fetch, and the report says so ([RK16](#rk16-the-state-of-a-local-clone-differs-from-the-remote)). The operator names each local clone in a setting ([PD16](#pd16-the-setting-of-the-local-clones-belongs-to-the-operator-alone)).

The proposal rejects 2 other ways to find a local clone. The first is a search of the directories near the clone under review. The engine then reads a directory that no person named. The second is the configuration of git that replaces an address, `url.<base>.insteadOf`. It also replaces the address for each fetch and each push of the operator. Thus it does not fit a clone in which a person works.

### PD10: A related tree is one commit, and a text with no revision gives the default branch

One recorded commit makes a citation exact, and a reader can open the same line later. A relation that a document states is permanent, and it has no revision. The newest commit of the default branch is then the state that a reviewer compares with. [RK5](#rk5-two-runs-of-one-change-read-2-commits-of-one-branch) gives the cost.

### PD11: A failure costs the related tree, and never the run

A review with no related tree is the review from before this change. Thus the run continues, and the report names the gap (R10). The proposal builds no second attempt of a fetch and no second address of a remote. Principle 11 does not permit a recovery path for a failure that no run showed. A local clone is the one second source of this proposal, and the author decided it (PD9).

### PD12: The rules for the workers are in the scope block

Code writes the scope block, and each worker gets it. Thus one text gives each worker the rules of R11, and the prompt of each role other than the namer stays as it is. A run with no entry gets no such text. The acceptance runs show if the workers use the related trees with these rules alone ([OQ4 of the design](2026-12-09-related-repositories.design.md#oq4-do-the-workers-use-a-related-tree-with-the-rules-of-the-scope-block-alone)).

### PD13: Code checks a citation, and it refuses no answer for it

A reader often cannot open a related repository. Thus a check by code matters more for a citation of a related tree than for a citation of the repository under review. The proposal rejects a refused answer for a failed check. The second refused answer of the decider blocks a run, and R10 does not permit a block for a related repository. The result of the check is on the record, and the report shows it.

### PD14: The origin does not change

On 2026-12-09 the author put the record of the origin outside this proposal (NG1). Rule 4 of R11 exists for this reason. Without it, a decider can read the original as a base, and it can then give `existing` with a citation of a related tree.

### PD15: The permitted list belongs to the repository first, and no second list permits

The relation is a fact of the repository, so each run of each operator reads the same related repositories. The repository's file comes from the base, so a change cannot extend the list (R2). The cost is [RK1](#rk1-a-review-shows-code-of-a-repository-that-its-readers-cannot-read): the persons who merge to the base decide what a machine fetches with its credentials.

The proposal examined a second setting that only the operator sets, with the repositories that the machine permits. A run then reads only a repository that both lists contain. On 2026-12-09 the author decided against it: one setting gives the permitted list. An operator who does not accept the list of a repository runs with `--no-repository-config`, or gives a list in a higher layer. The setting `related.clones` is not a second list of this kind, because it permits nothing (R9).

This decision departs in part from [PD3 of the configuration](2026-10-16-configuration.requirements.md#pd3-three-owners-each-with-its-own-order). That decision rejects an order in which a repository chooses an executable that runs with the credentials of the operator. Here the repository chooses which repositories the machine fetches with those credentials. The proposal accepts this for the reason of PD5: the relation is a fact of the repository. PD21 and RK1 limit the cost, and an operator who does not accept the list runs with `--no-repository-config`.

### PD16: The setting of the local clones belongs to the operator alone

A path on a machine is a fact of that machine, as a directory of `tools.path` is. Thus only the operator sets `related.clones`. A path in the repository's file makes each machine read a directory that the persons of the repository selected. The engine applies the setting with no judgment of the code: it compares an identity with the addresses of the remotes of each clone. The setting makes no run wait, and it removes no evidence. It can change the commit that a run reads, so each run records it (R15).

The setting changes a commit only when code finds the commits. Each later invocation reads the setting again, and it uses the setting only to get a recorded commit (R17).

The setting is a list of paths, with no wildcard character. A path can be a directory above clones ([PD22](#pd22-a-path-of-the-local-clones-can-be-a-directory-above-clones)). A clone states its own identity through its remotes, so the operator gives no identity.

The setting itself departs from [PD2 of the configuration](2026-10-16-configuration.requirements.md#pd2-the-twelve-shown-needs-and-no-more), because no run showed the need for it yet. On 2026-12-09 the author decided that a run can use a local clone when the local environment permits it (PD9). The proposal rejects the other ways to find such a clone (PD9), so a setting of the operator is the one way that stays.

### PD17: The limit is 5 related trees, and the limits are constants

On 2026-12-09 the author set the limit of related trees for one run to 5. The time limit of a call of git is 5 minutes, and the quoted words of an entry have at most 300 characters. The proposal keeps the 3 limits as constants of the engine (NG11). The search for clones below a directory has 2 more limits, which are constants too (PD22). No run gave a number for them yet, and the acceptance runs give the first numbers.

### PD18: The acceptance runs use open source repositories

On 2026-12-09 the author decided that the acceptance runs use open source repositories. Each reader of the record can then open each pull request and each related repository. Parts 3 and 5 review a change as its writer wrote it, so the words that name a repository come from a real change. The design names the pull requests ([its test strategy](2026-12-09-related-repositories.design.md#r20-the-acceptance-runs)).

The proposal does not use the repositories of the measured team for these runs. The record of such a run gives counts only, and no reader can examine it.

### PD19: The names

The first setting is `related.repositories`, and the term is "related repository". The word "reference" is not the term, because the flag `--ref` already names a ref of git. The second setting is `related.clones`, and the term is "local clone". The worker is the namer, after its one task. A related repository is the repository, and a related tree is the directory with the files of one commit of it.

### PD20: The vision note does not change, and the proposal names its departures

The section [Against the vision note](#against-the-vision-note) names each departure from a principle. This proposal also changes 2 earlier decisions, and PD8 and PD9 name them. It departs in part from 2 decisions of the configuration, and PD15 and PD16 name them.

### PD21: A pattern with a wildcard character permits only what the base names

Whoever wrote a change writes its commit messages and its description, and that can be a person outside the repository. A wide pattern, such as `github.com/shop/*`, then lets such a person select each repository that the pattern matches. The run fetches it with the credentials of the machine, and the review on the pull request shows its code (RK1).

Thus a pattern with a wildcard character permits only an entry whose quoted words are in a file at the base. The persons who merge to the base accepted such a file, as they accepted the permitted list itself (R2). A local list follows the same rule, because a text of the change reaches each run, also a run with a local list. An entry that only a text of the change names needs the exact identity in the list. The persons of the repository then decide each repository that a change can name.

The quoted words must also name the repository of the entry: they contain the path of the identity or the last segment of that path as a whole word. Letters of the name inside a longer word name nothing, so "rapid builds" does not name `github.com/org/api`. The namer selects the identity, and a text of the change can tell it what to give. Without this check, such a text gives a private repository and any sentence of a base file as its quote. Code compares 2 strings, so this check is no parser of fixed lines (PD3).

For example, the sentence "Lib/ is a copy of files of CPython" names `github.com/python/cpython` by its last segment.

The proposal rejects 2 other limits. The first refuses a wildcard character in the owner of a pattern. It still lets a change select each repository of one owner. The second removes the list of the operator's file. The operator decides about the credentials of the operator, so the README gives advice for that list, and RK1 names its risk.

### PD22: A path of the local clones can be a directory above clones

On 2026-12-09 the author decided that a path of `related.clones` can also be a directory above clones. An operator often keeps each clone below one directory, such as `~/src`. One line then names each of them, and the operator does not write a line for each new clone.

Code looks for clones only below a directory that the operator names. Thus this is not the search that PD9 rejects, which reads directories near the clone under review that no person named. A clone that code finds permits nothing, as each local clone (R9).

The search has 2 limits. It goes down 3 levels of directories, so it finds the form `<host>/<owner>/<repository>` below the named directory. It reads at most 2000 directories for one run, so a large directory, such as the home directory, costs a known time. Both limits are constants of the engine ([PD17](#pd17-the-limit-is-5-related-trees-and-the-limits-are-constants)).

### PD23: The permitted list can be local

On 2026-12-09 the author decided that `related.repositories` can also be in a local file. A team can then use the method with no commit, for example before it agrees on a list. A repository can also keep the names of its private repositories out of its committed files.

The layers of the settings give this with no new rule. `related.repositories` belongs to the repository first, so the clone's file replaces the list of the repository's file ([R3 of the configuration](2026-10-16-configuration.requirements.md#r3-one-owner-for-each-setting-and-its-order)). A local list replaces the full list, as each list of a higher layer does. Thus a clone that adds one repository to the list of the repository repeats that list in its own file.

A local list does not come from the base of the change, and no change edits it. Thus a change cannot extend a local list either (R2). PD21 and its check of the quoted words apply to a local list in the same way. The run records the layer of the list with its value (R15), and the report names the file that gave it, as for each setting.

The proposal rejects a merge of a local list with the list of the repository. Each list of the settings is one value, and a merge needs a rule of its own for this one setting.

## Against the vision note

This section compares this proposal with the vision note of 2026-11-05. The proposal supports the first property of the premise: each verdict has evidence. A verifier that can read the original can examine a candidate that it only graded `PLAUSIBLE` before this change. A departure of this proposal is a point at which it does not follow a principle. This proposal departs in part from principles 1, 9, 10 and 11.

### Principle 1, evidence, not trust

This proposal follows the principle in most points. A run records the commit of each related tree, so a citation names one exact line (R7, R13). Code checks the quoted words of each entry and the place of each citation (R5, R13).

The proposal departs in one point. The note says that "a person must be able to check the record later". A reader who cannot read a related repository cannot open a citation of it. For that reader, the evidence is the check by code that the place exists, and the report says so ([RK15](#rk15-a-reader-cannot-open-a-related-repository-that-a-finding-cites)).

### Principle 2, record before action

A run records the permitted list before its first worker. It records each name before code talks to a remote, and each commit before a worker reads a file (R15). The fetch edits no file of the change, and a fixer edits only the tree of the change (R12).

### Principle 3, rules can be wrong, and a departure is reported

This proposal changes no rule of a departure. A decider that finds a rule of the repository wrong can now read the source that the rule names. The departure goes to the report as before this change.

### Principle 4, deep-review decides; the person answers and writes rules

deep-review decides which repositories a review reads, from the texts, and no person names one when a run starts (PD2). The person writes 2 rules: the permitted list, and the relations that a document states. The proposal adds no question to a person.

### Principle 5, the core, the questions, and the departures come first

Each gap of R14 is part of what the run did not examine. Thus it is at the top of the report and of the review on a pull request. The entries outside the list make one gap, and an entry that code does not confirm is only evidence. In the report, the part "Related repositories" is evidence, and it comes after the top. The review on a pull request gives only one line of facts about the related trees at its top.

The note says that the description of a pull request does not take the place of the core. This proposal keeps that for the review on a pull request: its core cannot name the description as its source (PD8).

This proposal accepts one cost. A document can state a relation to a repository that the persons of the repository leave out of the list. Each pull request then shows the same gap of one line.

### Principle 6, easy to understand, with little context

The report says in plain words that deep-review also read a second repository, at which commit, and which text names it. A gap gives its cause and one action. The action for a repository outside the permitted list gives the line to add, so a reader needs no other document.

### Principle 7, nothing waits for a person

No step waits. A fetch asks no person for a password, and it has a time limit (R8). A related repository that the run cannot read costs only that tree (R10).

### Principle 8, say what was not examined, and when a person must look

The report names each related repository that a text names and that the run did not read, with the cause (R14). It also says when the namer failed. A run with the empty list says nothing about related repositories, as before this change (R3). This is a limit of the proposal: such a run does not know that a text names a second repository.

### Principle 9, the rules grow from the answers

This proposal departs from the principle in part, as each setting does. The note "does not permit a rule that only a person can write by hand". A person writes the permitted list by hand. The proposal decreases the departure in one way: for a repository outside the list, the report gives the exact line to add (R14). The engine does not write that line itself, because a wider list is a decision of the persons of the repository.

The operator also writes the paths of `related.clones` by hand. A path is a fact of one machine, and it is not a rule for a change.

### Principle 10, answers are labels

This proposal adds no answer of a person. The ledger records each entry, each cause and each result of a citation check, so a later measurement can use them. The judgments of M1 to M3 are judgments of the author in the acceptance runs.

The proposal departs from the principle in this point. The note "does not permit a measurement that we keep outside the ledger". No answer of a person records these judgments, so they are outside the ledger. The record of the verification says so, and it gives each judgment.

### Principle 11, recovery without a person

Each case of R10 continues to the report, and the report names an action. The proposal builds no second attempt of a fetch and no second address of a remote (PD11). The measurement shows the need for the first situation of Table 1 only. The proposal builds nothing that only one of the other 5 situations uses (PD1).

The proposal departs in one point. When the remote does not answer, a local clone gives the commit of a branch or of a tag (R9). The note does not permit "a recovery path for a failure that no run has shown", and no run showed this failure yet. On 2026-12-09 the author decided that a run can use a local clone (PD9). Without this path, a local clone gives nothing to an entry that names a branch, a tag or no revision.

### Principle 12, a real run is the gate

The acceptance runs are real runs on real repositories, with real remotes (R20). The note "does not permit a gate on a repository that we selected because it is easy". Parts 3 and 5 review changes of open source repositories as their writers wrote them. Only part 4 and part 6 use prepared cases.

## Risks

### RK1: A review shows code of a repository that its readers cannot read

A worker quotes a related tree in its evidence, and the review on a pull request shows that evidence. The readers of that pull request can differ from the persons who can read the related repository. The persons who merge to the base write the permitted list, and the machine fetches with its own credentials. Thus a wrong list can show private code to the readers of a different repository.

A person outside the repository can also open a pull request from a fork. Its description can name a private repository that a wide pattern matches. Before the limit of PD21, the run then fetches that repository with the credentials of the machine, and the review shows its code. With the limit, a text of the change selects only a repository that the list names by its exact identity (R6). A wildcard pattern permits only a repository that a file at the base names in the quoted words.

The list of the operator's file has a second form of this risk. That list applies to each repository that the operator reviews, and the base of such a repository can name a repository of the list. The README tells the operator to give a list in the clone's file (R19). An operator who reviews a repository of other persons gives no list in the operator's file. That operator runs with `--set related.repositories=[]`, which keeps the other settings of the repository. `--no-repository-config` also works, but it removes each setting of the repository's file.

The proposal accepts the risk that stays for a repository whose maintainers the operator trusts. The report and the review name each related repository that the run read (R14). The README says that the credentials of the machine are the real limit (R19). On 2026-12-09 the author decided that no second list of the operator permits (PD15).

### RK2: A text of the change makes the namer name a repository that no reviewer needs

A person or an agent writes the commit messages and the description of a change, and no review checks them against the code. Such a text can name a repository to make the run fetch it. The permitted list limits the result: the run reads no repository outside it (R6). Inside the list, a wrong name costs the time of one fetch and one more tree in the scope block. M1 counts the wrong entries.

### RK3: A file of a related tree instructs a worker

A related tree can contain text that tells a model what to do, as each file of the change can. The risk is the same kind as for the reviewed code. The permitted list keeps it to repositories that the persons of the repository selected. For an unconfirmed commit, the files can come from a different person ([RK18](#rk18-a-commit-of-a-fork-comes-through-the-address-of-a-permitted-repository)).

### RK4: A large related repository costs time and disk space

The fetch gets each file of one commit. For a very large repository, the fetch can pass its time limit, and the run then does not read it (R10). A local clone that contains the commit removes the fetch from the remote (R9). The store stays on the disk until an operator deletes it (R18). The proposal accepts this cost, and M5 measures the time.

### RK5: Two runs of one change read 2 commits of one branch

A text with no revision gives the newest commit of the default branch (PD10). Thus a later run of the same change can read a newer commit, and its findings can differ. Each run records its commit, and each report gives it. A text that names a commit gives the same commit in each run.

### RK6: A worker reports a defect of the related repository

A worker that reads an original can report a defect that only the original contains. Rule 1 of R11 forbids a finding with a place in a related tree. A finding about the new code that only repeats a defect of the original is a correct finding, and its origin stays as NG1 says. M3 shows what the reviews of the acceptance runs report.

### RK7: A decider gives `existing` with a citation of a related tree

The rubric of the origin permits `existing` only with a place in the base. A decider can read a related tree as a base. Rule 4 of R11 forbids that, and code cannot judge it. Part 4 of the acceptance runs prepares the case, and the author reads the origin of that finding.

### RK8: The quoted words give each worker a statement of the description

The section of R11 gives each later worker up to 300 characters of the description for each entry (PD8). A worker can read such words as a fact about the change. The triage can use them as the reason of the change in its account, and no code checks the sources of that account. The section labels the words as a statement, and rule 5 tells a worker to compare them with the files.

### RK9: An older engine refuses a repository that sets the permitted list

An engine before this change refuses to review a change whose base contains `related.repositories` in the repository's file (R21). The engine refuses an operator who did not update it, and it names the setting. `--no-repository-config` runs without the file. This is the cost of the rule that an older engine never reviews such a repository as a repository with no list.

The rule applies only to the repository's file. An older engine ignores a name that it does not know in the operator's file and in the clone's file, and it says so. Thus it reviews a repository with a list in such a file as a repository with no list.

### RK10: Version 9 of the JSON form stops a program that reads only version 8

`deep-review report --json` prints version 9 for each run. A program that accepts only version 8 then fails. The README names the new version, as it did for version 8.

### RK11: Each run of a repository with a permitted list costs one more session

The namer runs in each run of such a repository, also for a change that names no repository. The proposal accepts this cost, because only the namer can say that a change names none. M5 gives the time and the cost.

### RK12: The remote does not give a commit by its name

Some servers refuse a fetch of a commit that no ref names. Such a refusal gives the cause `not-found` of the design, the same cause as a wrong name. Without a local clone, a short commit name works only for the head of a branch or of a tag (R7). In both cases the run does not read the entry, and the report gives the action of Table 4. A local clone that contains the commit removes both limits (R9). The acceptance runs show how often this occurs ([OQ2 of the design](2026-12-09-related-repositories.design.md#oq2-does-a-remote-give-a-commit-by-its-name)).

### RK13: A fetch uses credentials that the operator did not intend for a review

The fetch uses each credential that git on the machine can use. A machine of a developer often has access to many repositories. The permitted list limits the fetch to its patterns, and the report names each fetch. A workflow gives the fetch a token in the global configuration of git, with only the access that a review needs (R19).

### RK14: The store is in the checkpoint, and each worktree of the clone uses it

One clone has at most one active run, in each of its worktrees together. A replay can still read the store, and `deep-review abandon` can still use it, when a run uses it. A replay writes only in a store of its own, under its output directory. The design gives each repository of the store a lock that ends with its process, also after a hard kill. Each command that writes in the store runs under that lock. A related tree belongs to one run, so one run never removes the tree of a different run.

### RK15: A reader cannot open a related repository that a finding cites

Such a reader cannot examine the cited line. The check of R13 says only that the place exists at the recorded commit. The report says which citations code checked. The reader then accepts the finding on the verdict of the verifier, as for a file that the reader does not open.

### RK16: The state of a local clone differs from the remote

A local clone shows the remote as it was at the last fetch of that clone. When the remote does not answer, a branch or the default branch can thus give an old commit (R9). A review then compares the change with an old state, and a finding can be wrong for the newest state. The report says that a local clone gave the commit, and it gives the commit. A run on a machine that can read the remote takes the commit from the remote.

A local clone can also give a commit that the remote no longer contains, for example after a force push. A text that names this commit by its full name gets it from the local clone. A reader then cannot open a citation of it at the remote. The check of R13 still says that the place exists at the recorded commit.

### RK17: The search below a directory reads many directories

A directory of `related.clones` can contain many directories, such as the home directory of the operator. The search reads at most 2000 directories for one run, and it stops there. A clone that it did not reach then gives no commit, and the engine says so to the operator (R9). The README tells the operator to name the directory that contains the clones, and not a wider one.

### RK18: A commit of a fork comes through the address of a permitted repository

A host can keep the objects of a repository and of its forks in one store. It then gives a commit of a fork through the address of the repository. GitHub is one such host. Thus a full commit name or a pull request can give files that the persons of the repository did not accept. A text in such a file can instruct a worker under the name of a permitted repository (RK3).

The section of R11, the report and the review on a pull request say that code did not confirm such a commit. Rule 5 of R11 tells each worker that its files are not always files of the repository. The acceptance runs show if the host of their repositories gives such a commit ([OQ2 of the design](2026-12-09-related-repositories.design.md#oq2-does-a-remote-give-a-commit-by-its-name)).

## Open Questions

No open question stays in these requirements. On 2026-12-09 the author answered each open question that these requirements had. Each answer is now a product decision:

- the fetch by the engine, and the use of a local clone: [PD9](#pd9-the-engine-fetches-in-a-store-of-its-own-and-it-reads-a-local-clone-first)
- one list that permits: [PD15](#pd15-the-permitted-list-belongs-to-the-repository-first-and-no-second-list-permits)
- the limits: [PD17](#pd17-the-limit-is-5-related-trees-and-the-limits-are-constants)
- the repositories of the acceptance runs: [PD18](#pd18-the-acceptance-runs-use-open-source-repositories).

The design contains open questions that only the work and the acceptance runs can answer ([its section "Open Questions"](2026-12-09-related-repositories.design.md#open-questions)).

## Terms

This document and the design use the terms below. They also use the terms of the vision note, such as run, finding, decision, verifier, fixer and ledger ([its section "Terms"](../2026-11-05-vision.md#terms)). The 2 documents use rules of language from Simplified Technical English (ASD-STE100). The rules ask for common words with one meaning, short sentences, simple verb forms and the active voice.

- **Related repository**: a git repository that a text names, and that a reviewer needs to judge the change. The repository under review is a related repository when a text names a commit of it that the change does not contain.
- **Related tree**: a directory with the files of one commit of a related repository. The workers of one run can read it.
- **Identity**: the host and the path of a repository on that host, such as `git.example.com/shop/billing-db`.
- **Pattern**: an identity that can contain the wildcard characters `*` and `**`.
- **Permitted list**: the value of the setting `related.repositories`, a list of patterns. A run reads only a repository whose identity a pattern of this list matches.
- **Namer**: the worker that names the related repositories of a change.
- **Entry**: one related repository in the answer of the namer, with its revision, its reason and its source.
- **Revision**: the name that a text gives for a state of a related repository: a commit, a tag, a branch or a pull request.
- **Source of an entry**: the text that states the relation, with the words of that text that state it. The text is a commit message, the title or the description of the pull request, or a file.
- **Quoted words**: the words of the source that the namer copies into its answer.
- **Words of the change**: the commit messages of the change, and the title and the description of its pull request.
- **Text of the change**: a text from whoever wrote the change. It is a commit message, the title or the description of the pull request, or the state of a file after the change.
- **Description of the pull request**: the text below the title of a pull request, from the account that opened it.
- **Store**: the place in the checkpoint where code keeps the commits that it fetched from related repositories.
- **Fetch**: the step in which code gets the files of one commit through git, from the remote or from a local clone.
- **Remote**: a related repository at the address that code builds from its identity. Code reads it through git.
- **Local clone**: a clone of a repository on the machine of the run. It is the clone under review or a clone that the operator names in the setting `related.clones`. It can also be a clone that code finds below a directory of that setting.
- **Clone under review**: the clone in which the run reviews the change.
- **Remote of a clone**: a name with an address in the configuration of git of a clone, such as `origin`.
- **Unconfirmed commit**: the commit of a full commit name or of a pull request. Code did not confirm that a branch or a tag of the repository contains it.
- **Citation of a related tree**: the name of one line of a related tree, in the form `<identity>@<commit>:<path>:<line>`.
- **Gap**: one thing that the review did not examine. The report and the review on a pull request show each gap near their top.
- **Scope block**: the part of the task of a worker that gives the repository, the base, the head and the patch. Code writes it.
- **Base of the run**: the commit that the run compares the change with.
- **Origin**: the record of how the defect of a finding relates to the change, as the origin of a finding defines it.
- **Convention source**: a file of the repository that states rules for a change, as the repository survey names it.
- **Survey**: the first step of a run, in which one worker, the surveyor, names the convention sources and the checks of the repository.
- **Triage**: the step after the survey, in which one worker reads the change and gives the first candidates and the account of the change.
- **Core of the change**: the sentences of the report that say what the change does and why.
- **Brief**: the short form of the report, with what a reader must know first.
- **Assessor**: the worker that grades the risk of the change.
- **Decider**: the worker that decides each finding, and that records its origin.
- **Writer**: the worker that writes the sentences of the review on a pull request.
- **Checkpoint**: the directory in a clone that contains the ledgers of its runs. Each worktree of the clone uses it.
- **Layer**: one source of settings, such as the repository's file, the operator's file or the clone's file.
- **Repository's file**: the file `.deep-review/config.toml`, which the engine reads from the base of the change.
- **Operator**: the person who runs deep-review.
- **Engine**: the program of deep-review.
- **Worker**: one session of a model that does one task of the review.
- **Judged week**: the week of posted reviews whose findings a model judged later, as the origin of a finding describes it. No person checked the judgments.
- **Acceptance run**: a real run on a real repository that a change to deep-review must pass before it merges. Principle 12 of the vision note requires these runs.
- **JSON form**: the form of the report that `deep-review report --json` prints for a program.
- **Departure of this proposal**: a point at which this proposal does not follow a principle of the vision note.
