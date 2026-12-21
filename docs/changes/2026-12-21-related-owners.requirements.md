# Product Requirements: Related repositories of a listed owner

Technical part: [2026-12-21-related-owners.design.md](2026-12-21-related-owners.design.md).

## Summary

deep-review reviews a change with a series of workers, and a run is one review of one change. A run can read a second repository that the change names, when the setting `related.repositories` permits it. The value of that setting is the permitted list. [A review that reads related repositories](2026-12-09-related-repositories.requirements.md) gave this method, and this document names it the first proposal. This document uses the terms of the first proposal. It defines its own terms at the end, in the section [Terms](#terms).

A text of the change is a commit message, the title or the description of the pull request, or a file after the change. Before this change, such a text selects only a repository that the permitted list gives by its exact identity. A pattern with a wildcard character, as in `github.com/shop/*`, does not permit it. Such a pattern permits a repository only when a file at the base of the change names it.

This change adds one setting, `related.owners`, and its value is the owner list. An owner is an identity without its last segment, such as `github.com/shop`. On GitHub, an owner is an organization or a personal account. A person writes each owner by hand.

A listed owner permits a repository of that owner when the reader condition is true. The reader condition is true when each reader of the review can read the repository. Code decides it from the visibility that the host gives. In a run with no pull request, the reader is the operator, and code asks the host nothing.

For example, a team keeps its repositories with the visibility `internal`, and its code uses the Go language. Its file of settings has these lines:

```toml
[related]
owners = ["github.com/shop", "github.com/golang"]
```

A pull request in `github.com/shop/storefront` has this commit message: "The readers of the blocked accounts moved to shop/ticket-ready". Before this change, the run does not read `shop/ticket-ready`, and the review gives the line to add. With this change, code asks the host for the visibility of `shop/ticket-ready` and of `shop/storefront`. Both are `internal`, so each member who can read the pull request can also read `shop/ticket-ready`. The run reads it.

A second commit message names `golang/go`. That repository is `public`, so the run reads it too.

The enterprise of the team has a second organization, `github.com/platform`. With that owner in the list too, a commit message can name `platform/billing-db`, which is `internal`. The host gives `internal` for that repository and for `shop/storefront`, so the run reads it. Code does not confirm that the 2 organizations are in one enterprise, and the report says so.

The default of the new setting is the empty list. A run with 2 empty lists is the same as before this change. The setting `related.repositories` does not change: an exact identity and a wildcard pattern permit as before this change. A `private` repository still needs its exact identity in the permitted list.

## Problem

### A text of the change selects only what a person listed by its exact identity

The first proposal limits a wildcard pattern ([its PD21](2026-12-09-related-repositories.requirements.md#pd21-a-pattern-with-a-wildcard-character-permits-only-what-the-base-names)). Its reason has 3 parts. Whoever wrote a change writes its commit messages and its description, and that can be a person outside the repository. A wide pattern lets such a person select each repository that the pattern matches. The run then fetches that repository with the credentials of the machine, and the review on the pull request shows its code.

Thus a wildcard pattern permits only an entry whose quoted words are in a file at the base, and the words must name the repository. The persons who merge to the base accepted that file. For each other repository, a person adds the exact identity to the list. The report gives the line to add ([R14 of the first proposal](2026-12-09-related-repositories.requirements.md#r14-the-report-and-the-review-say-what-the-run-read-and-what-it-did-not-read)).

### The reason is not true for each repository

GitHub gives each repository one visibility: `public`, `private` or `internal`. Each person can read a `public` repository. The members of an enterprise can read each `internal` repository of that enterprise, and no person outside the enterprise can read one. The documents of GitHub say so ([About repositories](https://docs.github.com/en/enterprise-cloud@latest/repositories/creating-and-managing-repositories/about-repositories)). They name one exception, the guest collaborator, and [RK11](#rk11-a-guest-collaborator-reads-code-of-an-internal-repository) gives it.

Thus 2 cases give no reader new code. In the first case, the related repository is `public`. In the second case, the related repository and the repository under review are `internal` repositories of one enterprise. In both cases, whoever wrote the change can read the related repository too. So that person selects only a repository that the person can read without deep-review.

### One week of reviews shows the cost

One team reviewed its pull requests with a wildcard pattern for its owner and with a small number of exact identities. From 2026-12-14 to 2026-12-18, 29 of its reviews ran the namer. In 8 of the 29 reviews, the permitted list refused 10 entries.

For 4 of the 10, no pattern matched, because the repository had a different owner or a different host. For 6 of the 10, only the wildcard pattern matched, and no file at the base named the repository. Each of the 6 named an `internal` repository of the owner of the repository under review. They named 5 repositories.

The 6 refusals are in 5 pull requests. In the reports of these 5 reviews, the verifier of 4 findings gave the code of the refused repository as the reason for `PLAUSIBLE`. Two of the 4 findings are major. For 4 more findings, that code was a part of the reason. One fact not confirmed of the risk had the same cause, and it gave the change the worst case `high`.

The counts use the sentences of the verifiers in the reports. Nobody read the refused repositories to learn if a verdict changes.

On 2026-12-19 the owner had 241 repositories that are not archived: 233 `internal` and 8 `private`. It had no outside collaborator. The permitted list has at most 50 patterns. Thus the team cannot write each repository as an exact identity. Each new exact identity also comes after one review that did not read the repository.

The author keeps the reports and the counts outside this repository, because the code is private.

### No setting can contain the decision of the operator

The operator of these reviews decided that a review can read the repositories of the owner. No setting can say this. A wildcard pattern for the owner is the nearest value, but the limit of PD21 removes most of its effect. In that week, a commit message or the description of a pull request named most related repositories. A file at the base named few.

### An open source repository needs one line for each repository

A change often names an open source repository: a library, a compiler, or the project from which it copied code. Each such repository needs its exact identity in the permitted list. On 2026-12-21 the author gave an aim: a review must be able to read an open source repository without a complex setting.

Each person can read a `public` repository, so only one question is open for it. Whose files can a review read? A person can answer that question for an owner, and not only for one repository.

### An enterprise can have 2 owners or more

An enterprise on GitHub is an account that has organizations. It can have 2 organizations or more. Each member of the enterprise who is no guest can read the `internal` repositories of each of them. So a review of an `internal` repository of one organization gives its readers no new code from an `internal` repository of a second one.

The measured week has at most one entry of this kind. Of the 4 entries with no pattern, 2 named a `private` repository of a second owner, and 1 named a repository on a different host. The last one named a repository of a third owner, and the author did not learn its visibility. On 2026-12-21 the author asked for a way to read an `internal` repository of a second owner.

## Goals

A team that keeps its code under one owner writes one line. A review then reads the repositories of that owner that each reader can read. One line for an owner of open source repositories gives a review the `public` repositories of that owner. A person decides whose repositories a review reads, and code confirms who can read each of them. A review shows no reader code of a `private` repository that no person listed. The permitted list means what it meant before this change.

A team whose enterprise has 2 owners or more writes one line for each owner. A review of an `internal` repository then reads the `internal` repositories of each listed owner that the account of the run can read. The team writes no second setting for this.

## Non-Goals

### NG1: A check by code that 2 owners are in one enterprise

Code does not ask the host if the owner of an entry and the owner of the repository under review are in one enterprise. [PD5](#pd5-a-different-owner-gives-its-internal-repositories-to-a-review-of-an-internal-repository) gives the rule for 2 owners and its reason. This change also adds no setting in which a person declares an enterprise ([PD16](#pd16-no-setting-declares-an-enterprise-and-no-call-confirms-one)).

### NG2: A check of the outside collaborators

Code does not ask the host for the outside collaborators of the repository under review. [PD6](#pd6-code-does-not-ask-for-the-outside-collaborators) gives the decision, and [RK1](#rk1-an-outside-collaborator-of-the-repository-under-review-reads-code-of-an-internal-repository) gives the risk.

### NG3: A permission that no person wrote

The default of the owner list is the empty list, and an owner of the list has no wildcard character. So a person writes each owner. The reader condition permits nothing alone: a `public` repository of an owner that no list gives stays outside ([PD3](#pd3-a-person-writes-each-owner)).

The author gave the aim of a review that reads open source without a complex setting. This change gives one line for each owner. A review that reads open source with no line is not a part of this change.

### NG4: A new meaning for a wildcard pattern

A wildcard pattern of the permitted list permits only what a file at the base names, as before this change. PD21 of the first proposal stays ([PD2](#pd2-the-owner-list-is-a-setting-of-its-own)).

### NG5: A check of an entry that the permitted list permits

Code does not examine the reader condition for an entry that the permitted list permits. A person wrote that line, for one repository or for the names in the files at the base. This change also adds no sentence about a reader who cannot open such a repository. The first proposal names that case ([its RK15](2026-12-09-related-repositories.requirements.md#rk15-a-reader-cannot-open-a-related-repository-that-a-finding-cites)).

### NG6: A second host in a run of a pull request

In a run of a pull request, code asks only the host of the pull request, through the GitHub CLI. The engine reads each other fact of a pull request in the same way. So a listed owner on a different host permits nothing in such a run. The engine has no run of a pull request on a different kind of host, and this change builds no call for one.

### NG7: A search for a repository that no text names

The first proposal does not search a host for a repository ([its NG7](2026-12-09-related-repositories.requirements.md#ng7-a-search-for-a-repository-that-no-text-names)). This change keeps that. The namer still names only a repository that a text names, and a listed owner permits only such an entry.

### NG8: A change of the limits

The run reads at most 5 related trees, and the permitted list has at most 50 patterns, as before this change. The owner list has at most 50 owners.

## Requirements

### R1: The setting `related.owners` lists owners

The value of the new setting `related.owners` is a list of owners, the owner list. Its default is the empty list, and it has at most 50 owners. Each value is a host, a slash and a path, in the form of an identity, with no wildcard character. The setting refuses a list that gives one owner 2 times, with no difference of case. For example, `github.com/shop` is the owner of `github.com/shop/storefront`.

The setting follows the rules of `related.repositories` for the files that give a value ([R1](2026-12-09-related-repositories.requirements.md#r1-one-setting-lists-the-repositories-that-a-run-can-read) and [R2](2026-12-09-related-repositories.requirements.md#r2-a-change-cannot-extend-the-permitted-list) of the first proposal). The repository gives it first, from its file at the base of the change. The operator's file gives it when the repository gives none. Thus a change cannot add an owner for its own review. The run records the value and the file that gave it, as for each setting.

### R2: The phase runs when one of the 2 lists has a value

Before this change, a run with the empty permitted list starts no namer. It also talks to no remote for a related repository ([R3 of the first proposal](2026-12-09-related-repositories.requirements.md#r3-with-the-empty-list-a-run-is-the-same-as-before-this-change)). With this change, that is true for a run in which the permitted list and the owner list are empty. A run with a value in one of the 2 lists has the phase `related` and its namer. The switch `--set related.repositories=[]` thus stops each read of a related repository only when the owner list is empty too (PD19). The task of the namer then gives the owner list after the permitted list.

### R3: A listed owner permits an entry when the reader condition is true

The first proposal gives 4 conditions for an entry ([its R6](2026-12-09-related-repositories.requirements.md#r6-code-decides-which-named-repositories-the-run-reads)). Condition 3 says that the permitted list permits the identity. This change adds a second way to pass condition 3: the owner of the identity is a listed owner, and the reader condition is true. Code examines the second way only for an entry that the permitted list does not permit.

The owner of an identity is the identity without its last segment. Thus the owner of `github.com/shop/ticket-ready` is `github.com/shop`. Code compares an owner with the owner list with no difference of case. A listed owner permits only an identity with that whole owner. Thus `gitlab.example.com/group` does not permit `gitlab.example.com/group/sub/project`.

The reader condition is true when each reader of the review can read the repository of the entry. R4 and R5 say how code decides it.

### R4: In a run of a pull request, the visibility on the host decides the reader condition

A run of a pull request is a run that `review --pr` started. The readers of its review are the persons who can read the pull request. Code asks the host of the pull request for the visibility of the repository of the entry. Table 1 gives the reader condition for each answer.

| The repository of the entry | The repository under review | The reader condition |
|---|---|---|
| `public` | each case | true |
| `internal` | `internal` | true |
| `internal` | `private`, and it has the owner of the entry | true |
| `internal` | each other case | not true |
| `private` | each case | not true |

Table 1. The reader condition in a run of a pull request.

For the second and the third row, code also asks the host for the visibility of the repository under review. In the second row, the 2 repositories can have different owners. Code does not confirm that these owners are in one enterprise ([PD5](#pd5-a-different-owner-gives-its-internal-repositories-to-a-review-of-an-internal-repository)). The third row is only for a repository under review that has the owner of the entry ([PD17](#pd17-for-a-different-owner-the-repository-under-review-must-be-internal)).

When the host gives no visibility for a repository, the reader condition is not true. This is the case for a repository that the host does not show to the account of the run. It is also the case for a call that fails or passes its time limit. For an entry on a different host from the pull request, the reader condition is not true, and code asks nothing (NG6).

A repository can move to a different owner. The host then answers a call for the old name with the facts of the repository at its new place. But no person listed that new owner. So when the answer names a repository of a different owner, code uses it as an answer with no visibility.

An entry can name the repository under review, for a commit that the change does not contain. Each reader of the pull request can read that repository. So the reader condition is true for such an entry, and code does not ask for its visibility.

The third row follows PD6. On 2026-12-21 the author confirmed it ([PD17](#pd17-for-a-different-owner-the-repository-under-review-must-be-internal)).

### R5: In a run with no pull request, the operator is the reader

`publish` posts only a run of a pull request, and it refuses each other run. Thus the report of a run with no pull request stays on the machine of the run, and the operator reads it. The fetch uses the credentials of that machine. So the operator can read each repository that the run can fetch. A run with `--fix` also makes commits, and RK7 gives the risk of a push.

Thus the reader condition is true for each entry of such a run, and code asks the host nothing. The owner of the entry must still be a listed owner. On 2026-12-21 the author decided this ([PD8](#pd8-the-reader-of-a-run-with-no-pull-request-is-the-operator)).

### R6: A listed owner permits each source of an entry

A listed owner permits an entry with each kind of source: a commit message, the pull request, a file, or a context document. Code must find the quoted words in the source, as for each entry. The words do not need to be in a file at the base.

The last kind of source changes one rule of [Context repositories for the namer](2026-12-12-context-repositories.requirements.md). Before this change, a quote from a context document needs the exact identity of its target in the permitted list ([its R5](2026-12-12-context-repositories.requirements.md#r5-a-context-quote-needs-an-exact-target-permission)). With this change, a listed owner with the reader condition also permits that target. A wildcard pattern still does not. On 2026-12-21 the author decided this ([PD10](#pd10-a-context-document-can-name-a-repository-of-a-listed-owner)).

### R7: The permission is for the repository, at each revision

A listed owner with the reader condition permits a repository as an exact identity does. The entry can name each kind of revision of the first proposal ([its R7](2026-12-09-related-repositories.requirements.md#r7-code-finds-one-commit-for-each-entry-and-records-it)). The kinds are a commit, a tag, a branch, a pull request, or none. The commit of a full commit name or of a pull request stays an unconfirmed commit. Each surface says so, as before this change.

The visibility is a fact of the repository on the host. But a local clone on the machine, or the store of an earlier run, can give a commit that the host does not have. For example, a team deletes a `private` repository and makes a `public` one with the same name and a new history. An old clone still has the `private` history, and a commit message can name a commit of it.

So in a run of a pull request, code asks the host for the commit of each entry that only a listed owner permits. When the host does not give that commit, the run does not read the repository, and the entry is a gap. The gap says that the host did not confirm the commit. A local clone still saves the fetch of a commit that the host has. On 2026-12-21 the author decided this ([PD18](#pd18-the-host-confirms-the-commit-too)).

### R8: The order and the limit of 5 do not change

Code checks each entry in the order of the answer of the namer. The namer gives the most important repository first, as its prompt says. The run reads the first 5 entries that pass each condition. The way in which an entry got its permission does not change its place. On 2026-12-21 the author decided that the importance gives the order ([PD11](#pd11-the-importance-gives-the-order-of-the-entries)).

### R9: The run records each fact before it uses it

The run records the answer of the namer before code asks the host. For an entry that needs an answer of the host, that record says so. The run then records the answer of the host for each repository. It records the result of the reader condition for each entry before code fetches a commit.

Code asks the host one time for the visibility of each repository of a run. A run that stopped before it recorded the answers asks again. It asks only for an entry that can still get one of the 5 places. A later invocation of the same run uses the record, and it does not ask the host again. A run with an answer of 5 entries asks for at most 6 repositories: the 5 of the answer and the repository under review. It also asks for at most 5 commits, one for each entry that R7 names.

### R10: Each surface says what permitted a related repository

For each related tree, the report says what permitted it. The value is an exact identity, a wildcard pattern, or a listed owner. For a listed owner, the report gives the fact that code used. The fact is the visibility that the host gave, or that the run has no pull request.

The review on a pull request gives that fact for each related tree that a listed owner permitted. For a tree that the permitted list permits, the review gives the words of before this change. The words give the visibility as the host gave it. They do not say that each reader can read the repository, because code did not examine the outside collaborators (RK1).

An `internal` repository can have a different owner from the repository under review. Each surface then also says that code did not confirm one enterprise for the 2 owners ([RK9](#rk9-the-account-of-the-run-reads-internal-repositories-of-2-enterprises)).

### R11: The text for a refused entry does not say if a repository exists

An entry of a listed owner is a gap when the reader condition is not true and the permitted list does not permit it. No surface shows such an entry when the run read the same revision of the repository for a different entry. The gap gives the line to add to the permitted list, as before this change ([PD14](#pd14-the-gap-gives-the-exact-identity-and-not-the-owner)). Its text says only that code did not confirm that each reader of the review can read the repository.

No surface says if such a repository exists, and no surface gives its visibility. Before this change, a review says nothing about a repository that the list refuses, only the name that a text gave. This change keeps that ([RK6](#rk6-a-review-shows-that-a-private-repository-exists)).

The log of the run follows the same rule. Each person who can read a public repository can also read the log of its workflow. So the log says for each entry only that code confirmed the readers or did not confirm them. The ledger and the JSON form keep the answer of the host, for the operator. The README tells a person not to print the JSON form in a workflow whose log other persons can read.

An entry of an owner that is not in the owner list gets the cause that it got before this change.

### R12: A failure of the host never stops a run

A call that fails, or that passes its time limit, makes the reader condition not true for its entries. The run continues to its report, and the entries are gaps (R11). A call for a commit that fails gives its entry no commit, and that entry is a gap too (R7). Code does not repeat a call that failed.

After a call for a visibility that passes its time limit, code asks for no more visibilities. The same is true for the calls for a commit. The first proposal has the same rule for a fetch ([its R10](2026-12-09-related-repositories.requirements.md#r10-a-related-repository-never-stops-a-run)).

### R13: The README and the skills

The section "Related repositories" of the README gets the owner list, with the example of the summary and Table 1. It says that code does not examine the outside collaborators. It tells a person to list a `private` repository by its exact identity, as before this change. It tells a person to list only an owner whose files that person accepts as the input of a review. It names the risk of RK4 too.

The README also says what an owner list in the operator's file gives. In a run of a pull request, Table 1 applies to each repository that the operator reviews. Thus a review of an `internal` repository gets the `internal` repositories of each listed owner that the account of the run can read. In a run with no pull request, the list gives each repository of a listed owner that the machine can fetch. The README tells an operator to read the commits of such a run with `--fix` before a push (RK7). The table of the causes gets the new causes of R7 and R11.

The README names the risk of RK9. It tells a person not to list owners of 2 enterprises in one file, when the account of the run reads `internal` repositories of both. Such a person gives each repository its own owner list, in the file of that repository. The README names the risk of RK11 for a team with guests.

The README and the 2 skills say before this change that `--set related.repositories=[]` stops each read of a related repository. An operator who reviews a repository of other persons uses that switch. With this change, they tell such an operator to give `--set related.repositories=[]` and `--set related.owners=[]` ([PD19](#pd19-the-2-settings-do-not-change-each-other)). The skills also say that a listed owner permits the target of a quote from a context document. They name the new version of the JSON form.

### R14: The acceptance runs

A change to deep-review needs real runs before it merges (principle 12 of the vision note). The acceptance runs of this change use open source repositories, as the first proposal decided ([its PD18](2026-12-09-related-repositories.requirements.md#pd18-the-acceptance-runs-use-open-source-repositories)). They have 5 parts:

1. `npm run check` and `npm run test:contract` pass at the head of the branch.
2. deep-review reviews the pull request of this change, with the engine of the branch of this change.
3. A run of a pull request reviews a change whose commit messages name 2 `public` repositories. The first has the owner of the repository under review, and the second has a different owner. The owner list has the 2 owners, and the permitted list is empty. The run reads the 2 repositories, and the report gives the visibility of each.
4. A run with no pull request reviews the same change with the same lists. The run reads the 2 repositories, and it asks the host nothing.
5. A run of a pull request reviews a change that names 4 more repositories. The first has an owner that is not in the owner list. The second is a `private` repository of a listed owner, and the account of the run can read it. The third is a name of a listed owner with no repository. The fourth is the old name of a `public` repository that moved from a listed owner to an owner that is not in the list. The run reads none of the 4, and the last 3 have the same words on each surface (R11).

Open source repositories do not reach the second and the third row of Table 1, because an `internal` repository needs an enterprise. The author runs these cases outside this repository, and this proposal does not record those runs ([PD12](#pd12-the-case-of-an-internal-repository-runs-outside-this-repository)). The acceptance does not count them as passed. Four more cases are only in the tests, and the acceptance does not count them either. The first 2 are a context document as the source of an entry, and a call that fails. The others are a commit that only a local clone has, and a run that stops between the new events.

### R15: An older run and an older engine

A run that an engine before this change started has no owner list on its record. The engine of this change reads such a run with the empty owner list. Each entry of such a run keeps the cause that the record gives.

The design says how an engine before this change reads a run of this change ([its section on compatibility](2026-12-21-related-owners.design.md#compatibility)).

## Metrics

### M1: Entries that a listed owner permitted and that the author judges as wrong

In the acceptance runs, the author reads each entry that a listed owner permitted. An entry is wrong when a reviewer of that change does not need the repository. The record gives the count of wrong entries and the count of all such entries. The target is 0 wrong entries in parts 3 and 4.

### M2: Refusals of the measured week that a listed owner removes

The week of the problem section had 10 refused entries. With the owner of that team in the owner list, 6 of the 10 pass the reader condition. Each of the 6 names an `internal` repository of that owner. A person applied the rule to the 10 entries by hand. The first reviews of that team with this change give the real count, and the author keeps that count outside this repository.

The other 4 have a different owner or a different host. Two of them name a `private` repository, and one names a repository on a different host. These 3 stay refused. The last one names a repository of a third owner, and the author did not learn its visibility. It passes only if it is `internal`, and if the team lists its owner.

### M3: The time that the calls add

For parts 3 and 5 of the acceptance runs, the record gives the time that the calls to the host took. This metric has no target.

## Product Decisions

### PD1: A person names the owner, and code confirms the readers

A permission for a related repository answers 2 questions. Whose files can a review read? And can the review show those files to its readers? Only a person can answer the first question, and the owner list is that answer. The host knows the answer to the second question for each repository, at the time of the run.

The proposal examined an owner list with no reader condition. With it, a person declares that the code of each repository of the owner can go to each reader. The proposal rejects that for 3 reasons. An owner has repositories with different readers: the owner of the problem section had 8 `private` repositories. An owner also gets new repositories that no person examined. And code cannot refuse a declaration that is not true.

Without the reader condition, the case of PD21 of the first proposal comes back. A person outside a `public` repository of the owner names a `private` repository, and the review shows its code.

The proposal also examined a skill that makes a list of exact identities for each run from the texts of the change. It rejects that, because the skill then repeats the checks of the engine, and a run that no skill starts gets nothing.

### PD2: The owner list is a setting of its own

On 2026-12-21 the author decided that the owners are in a setting of their own. The proposal examined a second design, in which a wildcard pattern of the permitted list gets the reader condition. It rejects that design for 2 reasons. A pattern then has 2 meanings, and its form selects one of them. And a list that a person wrote before this change then permits more, with no new line of that person. With a setting of its own, only a person who writes the new line gets the new permission.

The name of the setting is `owners`, and it does not contain the word "trusted". The setting says whose repositories a change can name. It does not say that the code of an owner can go to each reader, because code decides that.

### PD3: A person writes each owner

The proposal examined a reader condition with no list, with which a run reads each `public` repository that a text names. It rejects that. A person outside the repository can then name a repository of that person, with a text that instructs a worker. A run with 2 empty lists also starts no namer, and each run then pays for one more session. A wildcard character in an owner has the same effect, so the owner list refuses it.

The aim of the author is a review that reads open source without a complex setting. This change gives one line for each owner. A change that needs no line must first decide which `public` repositories a review accepts as its input. This proposal does not decide that.

### PD4: An owner is an organization, a personal account or a group

On GitHub, an organization or a personal account has repositories, and the API of GitHub names each of the 2 an owner. The proposal examined an owner list for organizations only. It rejects that for 3 reasons. Personal accounts have open source repositories, such as `github.com/torvalds/linux`. A check of the kind of an owner needs one more call to the host. And an identity of the engine is a host and a path, so a host of a different kind has groups in that place.

A repository of a personal account is `public` or `private`. So in a run of a pull request, only its `public` repositories pass the reader condition.

### PD5: A different owner gives its internal repositories to a review of an internal repository

Each person can read a `public` repository, so the owner of the repository under review does not change the answer. An `internal` repository is different, because its readers are the members of one enterprise, without its guests (RK11). For 2 repositories of one owner, no question is open, because one owner is in one enterprise.

For 2 owners, the rule uses 2 facts. The host gives `internal` only for a repository that the account of the run can read. And most accounts can read the `internal` repositories of one enterprise only. For such an account, 2 repositories that the host gives as `internal` are in one enterprise.

Code does not confirm that the account reads the repositories of one enterprise only. On 2026-12-21 the author decided that a listed owner is enough for this case, and accepted the risk ([RK9](#rk9-the-account-of-the-run-reads-internal-repositories-of-2-enterprises)). PD16 gives the 2 designs that this decision rejects.

### PD6: Code does not ask for the outside collaborators

An outside collaborator is a person who is not a member of the organization and who has access to one repository. GitHub lets an organization add one to a `private` or an `internal` repository ([Adding outside collaborators](https://docs.github.com/en/enterprise-cloud@latest/organizations/managing-user-access-to-your-organizations-repositories/managing-outside-collaborators/adding-outside-collaborators-to-repositories-in-your-organization)). Such a person reads the review of that repository, and cannot read a second `internal` repository.

Code can ask GitHub for the outside collaborators of a repository. On 2026-12-21 the author decided against that call and accepted the risk (RK1). The call needs an account with write access to the repository, and a workflow often has less.

### PD7: The permitted list gets no check

A person wrote an exact identity for one repository, and the README tells that person when to list a `private` repository. A check that refuses such an entry goes against that decision. So the reader condition is only for the owner list, where no person examined each repository.

### PD8: The reader of a run with no pull request is the operator

On 2026-12-21 the author decided that a listed owner also permits in a run with no pull request, with the operator as the reader. R5 gives the result. The proposal examined a rule that gives such a run only the permitted list, and the author rejected it.

### PD9: A repository is permitted at each revision

On 2026-12-21 the author decided that the permission is for the repository. The proposal examined a limit to the commits that a branch or a tag of the repository contains. It rejects that limit, because a change often depends on a pull request of a second repository that is not merged yet. The label of an unconfirmed commit stays (R7), and RK3 gives the risk.

### PD10: A context document can name a repository of a listed owner

On 2026-12-21 the author decided that a listed owner also permits an entry that a context document names. The operator selects each context repository by its exact identity. So a context document is not a weaker source than a text of the change. With this decision, one document of a team can state which repository contains each service, and no person lists each of them. The decision changes R5 of the context repositories (PD15).

### PD11: The importance gives the order of the entries

The proposal examined an order by the way of the permission: first the permitted list, then the owner list. On 2026-12-21 the author rejected it. The importance for the review gives the order. That is the order of the answer of the namer, as before this change, so R8 changes nothing. RK3 gives the cost: a text of the change can name repositories that take the 5 places.

### PD12: The case of an internal repository runs outside this repository

On 2026-12-21 the author decided that the run for 2 `internal` repositories is outside this repository. This proposal does not record it, and R14 names the case as one that the acceptance runs do not reach.

### PD13: The words of a surface do not confirm a repository

R11 gives one text for each case in which the reader condition is not true. The proposal examined a text with the cause, such as "the repository is `private`". It rejects that text. A person outside a `public` repository can then write names in a pull request and read from the review which names are `private` repositories. On 2026-12-21 the author confirmed this decision.

### PD14: The gap gives the exact identity, and not the owner

A gap for a refused entry gives the line to add to the permitted list, as before this change. The proposal examined a gap that also gives the line for the owner list. It rejects that.

The exact identity is the smallest permission that lets the next review read the repository. A line for an owner permits each repository of that owner, and a report must not propose that for one refused name. The README tells a person when an owner is the right value. On 2026-12-21 the author confirmed this decision.

### PD15: This proposal changes decisions of 2 earlier proposals

This proposal changes R3 and R6 of the first proposal. The phase also runs for the owner list, and a listed owner is a second way to pass condition 3. It adds 2 causes to Table 4 of the first proposal, for R11 and for R7.

It changes R5 of the context repositories: a listed owner also permits the target of a quote from a context document. It also limits R9 of the first proposal. A commit of a local clone needs the confirmation of the host when only a listed owner permits the entry (R7). PD21 of the first proposal stays.

It also changes the one switch that stops each read, which RK1 of the first proposal and R2 of the context repositories give. An operator now needs 2 switches (PD19). The earlier documents stay as written, and this document is the later decision.

### PD16: No setting declares an enterprise, and no call confirms one

The proposal examined a second setting, in which a person declares the owners of one enterprise. On 2026-12-21 the author rejected it. A person then writes an owner in 2 settings, and nothing becomes safer, because code cannot examine the declaration. The declaration prevents only the case of RK9, and only until a person declares the 2 owners.

The proposal also examined a call that confirms the fact. In the GraphQL API of GitHub, the field `viewer.enterprises` gives the enterprises of the account. On 2026-12-21 that call failed with the token that `gh auth login` gave, because the field needs the scope `read:enterprise`. So each operator must then give the token one more scope. The proposal did not examine a token of a workflow. A later change can build this check, and this change does not.

### PD17: For a different owner, the repository under review must be internal

Table 1 gives a `private` repository under review the `internal` repositories of its own owner only. A `private` repository can be outside each enterprise. A personal account has such repositories, and so does an organization with no enterprise. Its readers are then no members of the enterprise of the entry. For one owner, this case cannot occur, because an owner with an `internal` repository is in an enterprise.

An `internal` repository under review is in an enterprise, and its readers are the members of that enterprise. So the second row of Table 1 needs `internal` for the 2 repositories. On 2026-12-21 the author confirmed this limit. Its cost is one exact identity in the permitted list, for a `private` repository under review that needs an `internal` repository of a different owner.

For one owner, the proposal gives a `private` repository under review the same row as an `internal` one. The members who can read the `private` repository are members of the enterprise, so each of them can read the `internal` repository. Only an outside collaborator cannot, and PD6 accepts that risk. On 2026-12-21 the author confirmed this row too.

### PD18: The host confirms the commit too

For a listed owner, the visibility on the host is the only proof that a reader can read the code. That proof is not for a commit that only the machine has (R7). The first proposal accepts such a commit for a repository that a person listed ([its RK16](2026-12-09-related-repositories.requirements.md#rk16-the-state-of-a-local-clone-differs-from-the-remote)). There, the decision of that person is the proof.

The proposal examined 2 other designs. In the first, code gets each such commit from the remote again, with a fetch of the depth 1. It rejects that, because a run then transfers code that the machine already has, and the setting `related.clones` has no effect for a listed owner. In the second, a risk names the case and the behavior does not change. On 2026-12-21 the author decided for the call, which costs one call for each such entry.

### PD19: The 2 settings do not change each other

The switch `--set related.repositories=[]` stopped each read of a related repository before this change. The proposal examined a rule that keeps this. With it, an empty permitted list of a higher layer, such as the command line, also makes the owner list empty. On 2026-12-21 the author rejected it. Each of the 2 settings then has one meaning, and an operator who wants no read gives 2 switches. RK10 gives the cost.

## Against the vision note

This section compares this proposal with the vision note of 2026-12-20, `docs/2026-12-20-vision.md`. The note says, in its section "Where this leads", that a review reads the other repositories that the change names, when a setting permits them. This proposal follows that sentence: a person writes the setting, and one line gives what a team needs.

### V1: Principle 1, evidence, not trust

The principle says that a review says so when a reader cannot open a piece of evidence. The reader condition makes that case less frequent, because it uses the visibility of the host and not a statement of a person.

The proposal departs in 2 points. First, a surface gives the visibility as a fact. But an outside collaborator of the repository under review can lack the right to open the related repository (RK1). No surface says this for one review. The README says it (R13).

Second, for 2 `internal` repositories of different owners, code does not confirm that the owners are in one enterprise (PD5). When they are not, a review shows its readers code that they cannot open (RK9). When they are, a guest collaborator of one owner still cannot open the code of the second (RK11). Each surface says for such a tree that code did not confirm this (R10). So the review says what code examined in place of the reader, and what it did not examine.

### V2: Principle 2, record before action

The run records the answer of the namer before code asks the host, and each visibility before code fetches (R9). No step of this change edits a file of the change.

### V3: Principles 4 and 7, no question and no wait

This proposal adds no question to a person. A call to the host has a time limit, and a failure costs only the entry (R12).

### V4: Principles 5, 6 and 8, the gaps and their words

A refused entry stays a gap in the place that each surface gives its gaps, with one action in plain words (R11). The words that say what permitted a repository come with the related trees (R10). They are in view, because principle 1 asks a review to say what code examined in place of the reader. This proposal adds no text to the first part of a surface.

### V5: Principles 9 and 13, a person writes the setting

Principle 9 names a setting that says which repositories a review reads, and the owner list is such a setting. A person writes it by hand, and this proposal writes no line of a setting. The report gives the exact line for a refused repository, and it proposes no owner (PD14). The run reads the owner list of the repository at the base of the change, as principle 13 says for the settings of the repository. A change also cannot set the visibility of a repository.

### V6: Principle 10, where the data is

The counts of the problem section and of M2 use reports of one team. The author keeps them outside this repository, and this document gives each number that it uses. No answer of a person records the judgment of M1, so it is outside the ledger too.

### V7: Principle 11, recovery

This proposal builds no recovery. A call that fails gives the result that each entry had before this change.

### V8: Principle 12, a real run is the gate

The acceptance runs are real runs on open source repositories (R14). They do not reach the second and the third row of Table 1, and 4 cases that R14 names. The acceptance names each of these cases as not reached.

## Risks

### RK1: An outside collaborator of the repository under review reads code of an internal repository

Table 1 gives the reader condition as true for 2 `internal` repositories, of one owner or of 2 owners. An outside collaborator of the repository under review can read its pull requests. That person cannot read the related repository. The review then shows that person its code. The same is true for a `private` repository under review.

On 2026-12-21 the author accepted this risk (PD6). The README tells a person when not to list an owner. That is the case for an owner with outside collaborators who must not read its other repositories.

### RK2: The visibility changes after the review

A repository can become `private` after a review quoted it. An organization can also add an outside collaborator later. The posted review keeps the quoted lines, and code cannot prevent this. A visibility can also change between the call and `publish`, and `publish` does not ask again. On 2026-12-21 the author accepted this risk.

### RK3: Whoever wrote the change selects each repository of a listed owner

Before this change, a text of the change selects only a repository that a person listed by its exact identity. With this change, it selects each repository of a listed owner that passes the reader condition. Three costs follow, and the first proposal names each of them for the listed repositories ([its RK2, RK3 and RK18](2026-12-09-related-repositories.requirements.md#rk2-a-text-of-the-change-makes-the-namer-name-a-repository-that-no-reviewer-needs)).

First, each wrong name costs one fetch and one place of the 5. A text can name 5 repositories, and a repository that the review needs then gets no place (PD11). Second, a file of a related tree can instruct a worker. For a commit that code confirmed, the persons of the listed owner accepted that file. Third, a pull request of each such repository gives an unconfirmed commit. Each person can open a pull request in a `public` repository, and that person writes its files.

The proposal accepts these costs. In a run of a pull request, whoever wrote the change can read each repository that passes the reader condition. RK1, RK9 and RK11 give the exceptions. That person can also write the same instruction in the change. In a run with no pull request, that person can name a repository that only the operator can read, and RK7 gives that risk. M1 counts the wrong entries.

### RK4: A different person takes the name of a listed owner

An owner can change its name or delete its account, and a different person can then take the name. A listed owner is a name. So the owner list then permits the `public` repositories of that person. The same is true for an exact identity of the permitted list before this change. Code cannot see this. The README names this risk next to its advice for the owner list (R13).

A repository can also move from a listed owner to a different one. In a run of a pull request, code sees this in the answer of the host, and the entry does not pass (R4). In a run with no pull request, code asks the host nothing. The fetch then follows the old address, and the run reads the repository of the new owner. The proposal accepts this, because the operator is the reader of such a run and can read that repository.

### RK5: The operator's file gives the owner list to each repository of the operator

The first proposal names this risk for the permitted list of the operator's file ([its RK1](2026-12-09-related-repositories.requirements.md#rk1-a-review-shows-code-of-a-repository-that-its-readers-cannot-read)). An owner list of that file applies to each repository that the operator reviews and that gives no owner list. Table 1 limits the effect in a run of a pull request. A `public` repository under review gets only the `public` repositories of a listed owner. An `internal` repository under review also gets the `internal` repositories of each listed owner, and RK9 gives that risk. In a run with no pull request, the operator is the reader (RK7).

### RK6: A review shows that a private repository exists

Code asks the host with the account of the run, and that account can see `private` repositories. A text that says "this repository is `private`" confirms a name to each reader of the review. R11 prevents this: one text for each case, and no visibility of a refused repository on a surface or in the log of the run.

### RK7: The operator gives the result of a run with no pull request to other persons

In a run with no pull request, a listed owner also permits a `private` repository of that owner (R5). The report can quote its code. An operator who posts that report in a different place shows that code. This is an action of the operator with code that the operator can read, and the proposal accepts it. The README says so.

A run with `--fix` has a second result. A fixer can read the related trees, and it writes the message of a commit. For example, a person outside the repository writes a commit message that names a `private` repository of a listed owner. The operator reviews that branch with `--fix`. A commit of the run can then contain words or code of the `private` repository, and the operator can push it.

A push is an action of a person too. On 2026-12-21 the author accepted this risk with the decision of PD8. The README tells an operator to read the commits of such a run before a push.

### RK8: The account of the run cannot ask the host

A token of a workflow can lack the right to read a second repository. The host then gives no visibility, the reader condition is not true, and the entry is a gap. The README says which access the call needs.

### RK9: The account of the run reads internal repositories of 2 enterprises

Table 1 uses no fact about an enterprise. An operator can work for 2 enterprises, with one account and with one operator's file that lists owners of both. A pull request in an `internal` repository of the first enterprise can then name an `internal` repository of the second. The host gives `internal` for the 2 repositories, so the run reads the second one. The review then shows its code to the members of the first enterprise.

Two facts limit the risk. A person wrote the owner of the second enterprise in a file that the run reads. And whoever wrote the change must know the name of a repository of that owner. On 2026-12-21 the author accepted this risk (PD5).

The report and the review say for such a tree that code did not confirm one enterprise (R10). The README tells such an operator to give each repository its own owner list (R13).

### RK10: An operator uses only the old switch

A script or a person can continue to run with only `--set related.repositories=[]`. The repository under review can then give an owner list in its file, with an owner whose repositories the operator can read. The run starts the namer and reads repositories of that owner. In a run with no pull request, a `private` repository is one of them (R5).

The persons who merge to the base of that repository write its file. A change cannot add the owner for its own review (R1). The README and the 2 skills give the 2 switches (R13). On 2026-12-21 the author accepted this risk with PD19.

### RK11: A guest collaborator reads code of an internal repository

An enterprise that manages the accounts of its members can give an account the role of guest collaborator. A guest reads the `internal` repositories of an organization only when that organization added the guest ([Enabling guest collaborators](https://docs.github.com/en/enterprise-cloud@latest/admin/managing-accounts-and-repositories/managing-users-in-your-enterprise/enabling-guest-collaborators)). So a guest of `github.com/shop` can read a pull request of `shop/storefront` and cannot read `platform/billing-db`. With the 2 owners in the list, the review can show that guest its code.

This occurs only for 2 different owners. On 2026-12-21 the author accepted this risk, as for an outside collaborator (RK1). The README tells a team with guests not to list a second owner whose code the guests must not read.

## Open Questions

This document has no open question. On 2026-12-21 the author answered the questions of its first version, and PD13, PD14 and PD17 record the answers.

## Terms

This document and its design use the terms of the vision note and of the first proposal ([its section "Terms"](2026-12-09-related-repositories.requirements.md#terms)). They use the terms below too. The 2 documents use rules of language from Simplified Technical English (ASD-STE100), as the first proposal does.

- **First proposal**: the change proposal "A review that reads related repositories", of 2026-12-09.
- **Owner**: an identity without its last segment, such as `github.com/shop` for `github.com/shop/storefront`. On GitHub it is an organization or a personal account. These 2 documents do not use the word for the kind of a setting.
- **Owner list**: the value of the setting `related.owners`.
- **Listed owner**: an owner that the owner list contains.
- **Enterprise**: on GitHub, an account that has organizations. Each member of an enterprise who is no guest collaborator can read each `internal` repository of each of its organizations.
- **Wildcard pattern**: a pattern of the permitted list that contains the wildcard character `*` or `**`.
- **Exact identity**: a pattern of the permitted list with no wildcard character. It matches one repository.
- **Visibility**: the value that the host gives for who can read a repository. On GitHub it is `public`, `private` or `internal`.
- **Reader condition**: each reader of the review can read the repository of an entry, as code decides it by R4 and R5.
- **Run of a pull request**: a run that `review --pr` started. Only such a run can go on a pull request.
- **Outside collaborator**: a person who is not a member of an organization and who has access to one repository or more of it.
- **Guest collaborator**: a member of an enterprise with managed accounts who reads `internal` repositories only in the organizations that added that member.
- **Context document**: a document of a repository that the operator named in the setting `related.context`. The namer can quote it.
