# Technical Design: Related repositories of a listed owner

[Product requirements](2026-12-21-related-owners.requirements.md)

## Summary

The requirements add the setting `related.owners`, whose value is the owner list. A listed owner permits a repository of that owner when each reader of the review can read it. This design says how the engine changes.

Each run records the new setting, and the phase `related` runs when the permitted list or the owner list has a value. The check of the answer of the namer gets 2 new inputs: the owner list and the identity of the repository under review.

In a run with no pull request, the check decides alone. In a run of a pull request, the check gives an entry the new state `waits`. A new step then asks GitHub for the visibility of each repository. A new kind of event records the answers and the last state of each such entry.

The change adds one setting, 2 causes, `not-confirmed` and `commit-not-confirmed`, and one step of the phase `related`. It adds one kind of event, `related.readers`. It adds new versions of `related.named`, of `related.resolved`, of `review.configured` and of the record of the settings. It adds 2 calls to GitHub: `GET /repos/{owner}/{repo}` for the visibility, and `GET /repos/{owner}/{repo}/git/commits/{sha}` for a commit. It adds one section to the task of the namer, and it changes fixed words of the report and of the review in 2 languages. `dist/` contains the bundle of the engine, so the change also builds `dist/` again.

It adds no worker and no role, and it changes no prompt of a role. It changes the text of the 2 skills (R13).

## Non-Goals

### NG1: No change to a prompt of a role

The fragments of the prompt of the namer say that the engine decides which repositories the run reads. That stays true. The task of the namer is text of the engine, and it gets one section ([its part of the design](#the-task-of-the-namer-r2)). With no change to a prompt of a role, the digest of the prompts stays. So this change gives no new reason for the flag `--roles` at a resume.

### NG2: No second attempt of a call

Code asks GitHub one time for the visibility of each repository of a run. It compares 2 identities with no difference of case. It builds no cache between runs, and it makes no second attempt after a failure (R12). Only a run that stopped before it recorded the answers asks again.

### NG3: No call for the outside collaborators

Code does not call `GET /repos/{owner}/{repo}/collaborators` (PD6 of the requirements).

### NG4: No setting for a limit

The limits of this design are constants of the engine, as the first proposal decided for its limits ([its PD17](2026-12-09-related-repositories.requirements.md#pd17-the-limit-is-5-related-trees-and-the-limits-are-constants)).

### NG5: No call for the enterprise of an owner

Code does not ask GitHub if 2 owners are in one enterprise, and no setting declares it (PD16 of the requirements).

## Context

### The setting and its record

`src/config/settings.ts` declares `related.repositories` with the kind `repository-first`, and with at most `maxRelatedEntries` patterns, which is 50. Each run records its settings in `review.configured`. `src/config/record.ts` gives the version of that record from the names of its settings.

`configure` in `src/checkpoint/review-fold.ts` reads the permitted list from the record. For a list with a value, it makes the state of the related repositories with `emptyRelatedState`. For the empty list, the run skips the phase `related`.

### The check of the answer of the namer

`checkNamerAnswer` in `src/related/names.ts` gives each entry of the answer the state `accepted` or one cause. The causes are `malformed`, `no-source`, `outside-list`, `needs-exact`, `duplicate` and `limit`. The function examines the entries in the order of the answer. It counts the accepted entries for `limit`, and it compares each entry with the accepted entries before it for `duplicate`.

The function is synchronous, and it talks to no remote. `contributionEvent` in `src/review/phases.ts` calls it when the receipt of the namer comes. Its result is the payload of `related.named`. The version is 2 when the run has context documents, and 1 for each other run.

### The steps of the phase

`relatedStep` in `src/review/steps.ts` gives the next step of the phase `related`. It prepares each context repository, then the namer runs. With `related.named` on the record, it gives the step `resolve-related`. The controller, `src/review/controller.ts`, then finds and fetches the commit of each accepted entry, and it appends `related.resolved@1`. The fold, `src/checkpoint/related-fold.ts`, refuses `related.resolved` before `related.named`. It also refuses a record that does not give one resolution for each accepted entry.

### The readers of the entries

The fold keeps the answer as `named` in `RelatedState` (`src/checkpoint/related-state.ts`). These parts read the state of each entry from it:

- `rejectedEntries` in the same file, and the gaps in `src/related/gaps.ts`
- the scope block in `src/related/scope.ts`, and the report in `src/related/report.ts`
- the task of the writer in `src/review/writer-task.ts`, which gives the cause of each refused entry
- the resolution and the removal of the trees in `src/related/run.ts`
- the review in `src/review/pull-request-form.ts` and `src/review/pull-request-words.ts`
- the JSON form of the brief in `src/review/brief-json.ts`
- the replay in `src/replay/related.ts`.

### The way to GitHub

`runGhApi` in `src/github/gh.ts` is the one way of the engine to GitHub. A call names an endpoint and a host, and it never throws for an answer of GitHub. Each call has a time limit, `ghTimeoutMs`, of 120 seconds, and a `Gh` value can give a different limit. A run of a pull request records the host, the owner and the name of its repository in `scope.captured@3`. `RelatedRun.reviewedIdentity` in `src/related/run.ts` gives the identity of the repository under review. It uses that record, or the address of `origin` in a run with no pull request.

### The task of the namer

`namerTask` in `src/review/tasks.ts` makes the task of the namer. The task gives the identity of the repository under review, the permitted list, the commit messages, and the text of the pull request. Its section "The permitted list" says what a pattern means, and then it lists each pattern.

## Design

### The setting and its record (R1, R2, R15)

`src/config/settings.ts` declares `related.owners` with the kind `repository-first`, as `related.repositories`. Its value is a list of at most `maxRelatedEntries` owners, and its default is the empty list. A new function, `ownerProblem`, in `src/related/identity.ts` says why a text is not an owner. An owner has the form of an identity with no wildcard character ([TD8](#td8-an-owner-has-the-form-of-an-identity)). The setting refuses a list that gives one owner 2 times, with no difference of case. It records each owner with its host in lower case.

The engine writes 2 versions of `review.configured` now: 24 for a run of a pull request, and 21 for each other run. Each gets a new version that adds `related.owners`.

Version 25 is for a run with no pull request. It has version 12 of the record of the settings, which adds the name to version 8. Version 26 is for a run of a pull request. It has version 13 of the record, which adds the name to version 11. Its reducer keeps the limits of the worst case and the settings of the minor findings.

`settingsRecordVersion` in `src/config/record.ts` finds a version of the record by its names. A record with `related.owners` has version 13 when it also has `publish.minor.fix`, and else version 12. The fold reads a run of an older version with the empty owner list.

`deep-review config show`, `explain` and `init` list the new setting, as they list each setting.

`RelatedState` gets the field `owners`. `configure` makes the state when one of the 2 lists has a value, and the run skips the phase `related` only when both are empty. The words for a skipped phase then say that the 2 lists are empty.

Two descriptions of settings name only the permitted list now. The one of `related.context` says that its documents go to the namer when that list has a value, and that only that list permits code. The one of `related.clones` names the repositories that the list permits. Each of them gets the words for the 2 lists.

### The task of the namer (R2)

`namerTask` gets the owner list as an input. When the owner list has a value, the task gets the section "The owner list" after the section "The permitted list". The section says that the run also reads a repository of one of these owners, from each kind of source. It says that code must first confirm that each reader of the review can read the repository. Then it lists each owner.

Two sentences of the section "The permitted list" are not true with an owner list. One says that the run reads only a repository that a pattern of the list matches. The other is for a run with context documents, and it says that a quote from them needs an exact target permission. When the owner list has a value, each of them also names the owner list as a permission.

A run of this change can have the empty permitted list. The section "The permitted list" then has one line. It says that the list is empty.

It also says that the run reads only a repository of an owner of the owner list. In a run with context documents, it says that a quote from them needs a target of such an owner. It still asks the namer to name a repository outside the 2 lists. Then the report gives the line to add for each (R14 of the related repositories).

A run with the empty owner list gets the task of before this change, with the same bytes.

### The check in 2 steps (R3 to R6, R8)

`NamerCheckInput` gets 2 fields. `owners` is the owner list. `reviewed` is the identity of the repository of the pull request, which `scope.captured@3` gives, or null in a run with no pull request. The input already has `pullRequest`, which is null in such a run too.

`checkNamerAnswer` changes only for an entry that the permitted list does not permit. Before this change, such an entry gets `outside-list` or `needs-exact`. With this change, the function first examines the owner of the entry. When that owner is not a listed owner, the entry gets the cause of before this change. For a listed owner, the function examines these cases in this order:

1. In a run with no pull request, the entry continues as a permitted entry.
2. When the entry names the repository under review, the entry continues as a permitted entry.
3. When the host of the entry is not the host of the pull request, the entry gets the new cause `not-confirmed`. An entry whose path does not have 2 segments gets it too, because GitHub has no such repository.
4. Each other entry gets the new state `waits`.

A permitted entry gets `duplicate`, `limit` or `accepted`, as before this change. These 3 states use the accepted entries before the entry. So an entry that comes after an entry with `waits`, and that passes each other condition, gets `waits` too ([TD2](#td2-each-permitted-entry-after-an-entry-that-waits-also-waits)).

A new function, `ownerOf`, in `src/related/identity.ts` gives the owner of an identity. The owner is the host and the path without its last segment, in lower case. The function gives null for a path of one segment.

A new function, `settleReaders`, in `src/related/names.ts` gives the last state of each entry with `waits`. Its inputs are the entries, the 2 lists, `reviewed`, and the visibility of each repository that code asked for. It examines the entries in the order of the answer. For an entry that needs the reader condition, it first gives `duplicate` or `limit` when one of them applies ([TD7](#td7-code-gives-duplicate-or-limit-before-it-asks-the-host)). Then it uses Table 1 of the requirements, and it gives `accepted` or `not-confirmed`. For the third row of that table, it compares the owner of the entry with the owner of `reviewed`.

When the function needs a visibility that it does not have, it gives the identity of that repository and no states. The function is synchronous, and it talks to no remote. The step below uses it.

### `related.named@3` (R9)

Version 3 of `related.named` adds 2 values to version 2: the state `waits` and the cause `not-confirmed`. The schema keeps the limit of 5 accepted entries, and it does not count an entry that waits. The fold examines that limit again with the next event.

The engine writes version 3 for a run whose recorded owner list has a value ([TD3](#td3-only-a-run-with-an-owner-list-records-relatednamed-at-version-3)). Each other run gets version 1 or 2, as before this change. The fold requires the version that this rule gives.

### The step `check-readers` and `related.readers@1` (R4, R9, R12)

`relatedStep` gives the new step `check-readers` when `related.named` has an entry with `waits` and the record has no `related.readers`. The controller runs it as a loop. It calls `settleReaders` with the answers that it has. When the function gives a repository, the controller asks GitHub for it, adds the answer, and calls the function again. The loop stops when the function gives the last states.

For each repository, the controller calls `GET /repos/{owner}/{repo}` with `runGhApi`, with the host of the identity as the host of the call. The answer of a success has the field `visibility`, with `public`, `private` or `internal`. Each other answer gives no visibility. Examples are a status that is not a success, a body without that field, and a different value. A call with no account, or one that passes its time limit, gives none too.

The answer also has the field `full_name`. For the old name of a moved repository, GitHub gives the facts of the new place. `gh` follows the redirect with no message. So the owner in `full_name` must be the owner of the identity, with no difference of case. Else the answer gives no visibility. A repository that got a new name under the same owner passes, because the visibility and the fetch are then for that same repository.

The controller has no value of `Gh` before this change, because only the capture of the scope uses one. The command now gives the controller a function that makes it, from the settings `github.executable` and `github.args` that the command reads. The controller calls the function at the first call to GitHub of an invocation, so a resumed run gets one too. An error of that function gives no visibility, and it does not stop the run. Examples are a machine with no `gh`, and a file of settings that the engine cannot read.

A run of a pull request removes the variables of the token of `gh` before it starts a worker. The value of `Gh` uses the environment of the command, which still has them. The workers do not get them, as before this change.

The time limit of each of these calls is 30 seconds. After the first call that passes it, the controller makes no more calls, and each later repository gets no visibility ([TD5](#td5-each-call-has-a-time-limit-of-30-seconds-and-the-first-one-that-passes-it-is-the-last-call)). The schema of the answer of the namer permits 20 entries, so one run asks for at most 21 repositories. An answer that follows the prompt of the namer has at most 5 entries, and such a run asks for at most 6.

The controller then appends `related.readers@1`. The payload has 2 lists. `repositories` gives each repository that the controller asked for, in the order of the calls, with its visibility or null. For null it gives one line of detail, such as the status of GitHub. `entries` gives the place and the last state of each entry with `waits`.

The log of the run gets one line for each entry that waited, with its place and one of 2 texts. They say that code confirmed the readers, or that code did not confirm them (TD6). An entry whose last state did not need the reader condition gets its state in place of these texts.

The fold before this change refuses an accepted entry of `related.named` that no pattern of the permitted list matches. For an entry of a context document, it needs an exact identity. Versions 1 and 2 keep this rule.

For version 3, the fold judges the permitted list by `listPermission`, the rule of the check. An accepted entry needs `exact` or `wildcard` from it. An accepted entry of version 3 passes in one more case. `ownerPermission` gives it `permitted`: its owner is a listed owner, and the run has no pull request or the entry names the repository under review.

The fold refuses `related.readers` in 4 cases: before `related.named`, a second time, with no entry that waits, and after `related.resolved`. It also refuses a payload that does not give one state for each entry with `waits`, or that gives a state for a different entry.

An accepted entry of `related.readers` must have a permission in the record. `listPermission` gives it `exact` or `wildcard`, as for `related.named@3`. Or `ownerPermission` gives it `permitted`. Or `ownerPermission` gives it `waits`, and the recorded visibilities make the reader condition true. An entry gets `waits` only in one case. Its owner is a listed owner, its host is the host of the pull request, and its path has 2 segments.

The fold refuses each other accepted entry. It also refuses 2 accepted entries with one target, and more than 5 accepted entries, in the 2 events together. The function that applies Table 1 of the requirements is in a new file, `src/related/readers.ts`, so the step and the fold use the same one. `ownerPermission` is in `src/checkpoint/related-state.ts` beside `listPermission`, so the check of the answer and the fold use the same rule of a listed owner too.

The fold refuses `related.resolved` when an entry with `waits` has no last state.

### The commit on the host (R7, R12)

`resolveEntries` in `src/related/fetch.ts` finds the commit of each accepted entry and then gets it into the store. In a run of a pull request, it gets 2 new inputs. They are the places whose value of `permittedBy` is `owner`, and the function that asks GitHub. For such a place, it asks GitHub between the 2 steps, with `GET /repos/{owner}/{repo}/git/commits/{sha}`. A run with no pull request makes no such call.

An answer of a success confirms the commit. Each other answer gives the entry no commit and the new cause `commit-not-confirmed`. Examples are a status 404, a call with no account, and a call that passes its time limit. The detail says in one line what GitHub answered. After the first call that passes its limit, each later entry of this kind gets the cause with no call.

`related.resolved` gets version 2, which adds this cause ([TD10](#td10-a-commit-that-github-does-not-confirm-has-its-own-cause)). As for `related.named@3`, only a run whose owner list has a value records it. An entry with the cause is a gap of its own, and its words are the same on each surface. In English they are "GitHub did not confirm that the repository contains this commit". The action of the gap tells a person to add the exact identity to `related.repositories` if that code can go to each reader. It also names the access of `gh` to the repository as a thing to examine.

A later invocation that makes a lost tree again uses the recorded commit, which GitHub confirmed one time.

### The state that the readers of the entries see (R10, R11)

On `related.readers@1`, the fold writes the last state of each entry into `named.entries` of `RelatedState`, and it keeps the payload as the new field `readers`. Thus each reader of the entries reads one list with last states, as before this change. The step `resolve-related` then resolves each accepted entry of that list, and the fold examines `related.resolved` against the same list.

Each form of `report` refuses a run with no finished report, and the phase `related` ends before a report. So no surface shows an entry with `waits`, and that state gets no words. `rejectedEntries` leaves such an entry out, so the type of a cause does not contain `waits`.

A new function, `permittedBy`, in `src/checkpoint/related-state.ts` says what permitted an accepted entry. It examines these cases in this order:

1. It gives `exact` when a pattern of the recorded permitted list with no wildcard character matches the identity.
2. It gives `wildcard` when a wildcard pattern matches, the source is a file, the base contains the quote, and the quote names the repository.
3. It gives `owner` when the owner of the identity is in the recorded owner list.
4. It gives `wildcard` for each other entry.

The last case is for a run of an older engine, whose rule for a wildcard pattern was different. The fold accepted such an entry because a pattern matches it, so the value is true. The function uses only the record ([TD4](#td4-code-computes-what-permitted-an-entry-from-the-record)). The test of a name in a quote moves from `src/related/names.ts` to `src/related/identity.ts`, because `names.ts` imports `related-state.ts`.

### The words of the surfaces (R10, R11)

The table of the related trees in the report gets one column, "Permitted by", after "Named by". Table 1 gives its values.

| `permittedBy` | The case | The words of the column |
|---|---|---|
| `exact` | each run | "an exact identity of the permitted list" |
| `wildcard` | each run | "a wildcard pattern of the permitted list" |
| `owner` | a run of a pull request, and the host gave `public` | "the owner list, and the host gives the visibility `public`" |
| `owner` | a run of a pull request, and the host gave `internal` | "the owner list, and the host gives the visibility `internal` for it and `private` for the repository under review", with the 2 recorded values |
| `owner` | the case of the row above, for a tree whose owner is not the owner of the repository under review | the words of the row above, and then "The 2 repositories have different owners, and code did not confirm that the owners are in one enterprise." |
| `owner` | a run of a pull request, and the entry names the repository under review | "the owner list, and it is the repository under review" |
| `owner` | a run with no pull request | "the owner list, and the run has no pull request, so the operator is its reader" |

Table 1. The words that say what permitted a related tree.

Code finds the row from the record. `related.readers` gives the visibilities, and `scope.captured` gives the pull request and its repository. The row of the repository under review comes before the rows of a visibility, here and in Table 2. For the row of a different owner, code compares the owner of the tree with the owner of that repository, with `ownerOf`.

The line of the related trees in the review, `relatedTreesLine` in `src/review/pull-request-form.ts`, gets a short note for a tree with `owner`. Table 2 gives the notes in English, and the table of Korean words gets each of them in Korean. The notes name GitHub, because a review is only on GitHub.

| The case | The note |
|---|---|
| GitHub gave `public` | "the settings permit its owner, and GitHub says that it is `public`" |
| GitHub gave `internal` | "the settings permit its owner, and GitHub says that it is `internal` and that this repository is `private`", with the 2 recorded values |
| the row above, for a different owner | the note of the row above, and then "deep-review did not confirm that the 2 owners are in one enterprise" |
| the entry names the repository under review | "it is the repository of this pull request" |

Table 2. The notes of a related tree that a listed owner permitted.

The line gets no note for `exact` or `wildcard`. So the line of a run with no tree of `owner` has the same bytes as before this change.

The cause `not-confirmed` gets words on each surface that gives a cause. Table 3 gives them. No form gives the visibility of a repository, and no form says if the repository exists (R11).

| The surface | The words for `not-confirmed` |
|---|---|
| The scope block | "The owner of the identity is in the owner list, and code did not confirm that each reader of the review can read the repository." |
| The gap of the report and of the brief, after the identity | "its owner is in the owner list, and code did not confirm that each reader of the review can read it" |
| The task of the writer of the review, in its list of what the review did not examine | the words of the gap above, and then "The engine gives no reason, so give none." |
| The review, in English | "not confirmed that each reader of this review can read it" |
| The review, in Korean | the same meaning in Korean |

Table 3. The words of the cause `not-confirmed`.

An entry with `not-confirmed` is a part of the gap that the 2 causes `outside-list` and `needs-exact` make. The action of that gap does not change: it gives the line to add to `related.repositories` (PD14 of the requirements). For a gap with such an entry, the text gets one more sentence. It tells a person to add the exact identity only if the code of the repository can go to each reader. A gap with no such entry has the same bytes as before this change.

The JSON form of the brief gets its next version, 11. The schemas of the older versions keep their list of causes, so they do not get the 2 new ones. For each related tree, it gives the value of `permittedBy`. Its entries can have the 2 new causes. It also gives the list `repositories` of `related.readers@1` as recorded, with each visibility. A program on the machine of the operator reads this form, and no command posts it.

### The context documents (R6)

An entry whose source is a context document gets the same check. Before this change, the permitted list permits such an entry only by an exact identity, and that stays. With this change, the entry also comes to the check of the owner list, as each other entry does.

The context repositories gave a rule for a `needs-exact` entry: no surface shows it when an accepted entry has the same target. `rejectedEntries` applies this rule to the last states, and it now applies to a `not-confirmed` entry too. For example, a commit message and then a file at the base name one `private` repository. A wildcard pattern permits the second entry, so the run reads the repository. Without the rule, a gap says that the run did not read it.

### A resumed run, an older run and a replay (R9, R15)

A later invocation of a run reads `related.readers` from the ledger. `relatedStep` gives `check-readers` only when the record has none, so the run asks GitHub one time. An invocation that stops in the middle of the step wrote no event, and the next invocation makes each call again. The calls only read, so this is safe.

The engine of this change reads a run that an older engine started. Such a run has the empty owner list, and its `related.named` has version 1 or 2, with no entry that waits. So `relatedStep` never gives `check-readers` for it, and each entry keeps its recorded cause.

No replay runs the namer. The replays of the later workers make the trees of the accepted entries from the fold, which gives the last states. So they change nothing, and they ask GitHub nothing. Before a replay makes a tree again, the run already confirmed its commit.

### Compatibility

An engine before this change does not know the 2 new versions of `review.configured`. It refuses such a ledger with the error for a ledger of a newer engine. It does the same for each version that it does not know. Thus an older engine cannot continue a run of this engine. This is the same limit as for each earlier change that added a version of an event.

An older engine also refuses a file of settings that has a name it does not know. So when a repository adds `related.owners` to its file, each person with an older engine must update it before a review. The first proposal names the same cost for its setting ([its RK9](2026-12-09-related-repositories.requirements.md#rk9-an-older-engine-refuses-a-repository-that-sets-the-permitted-list)). Version 11 of the JSON form stops a program that reads only version 10.

The golden test needs a new fixture for each commit that changes the kinds of events or their versions. The first commit of the work changes `review.configured`, and the second one adds `related.readers@1`, `related.named@3` and `related.resolved@2`. So the change adds 2 fixtures, `test/fixtures/checkpoints/schema-1-31` and `schema-1-32`. In the first one, no run with an owner list has an answer of the namer. The second commit changes the version of that answer. The older fixtures stay, and each must open and fold under the engine of this change.

### The README, the skills and the build (R13)

The section "Related repositories" of the README gets the text of R13, with the example and Table 1 of the requirements. Its table of the causes gets the 2 new causes. Some sentences of the README name the permitted list as the only permission, and each of them also names the owner list. The paragraph on the JSON form names version 11.

The section says that a run of a pull request can call `GET /repos/{owner}/{repo}` for each repository that needs the reader condition. It names the call for a commit too. It says that the token needs read access to the metadata and to the contents of each of them.

Two places of the README give the switch that stops each read, and each skill gives it one time: `skill/claude/skills/deep-review/SKILL.md` and `skill/codex/skills/deep-review/references/review.md`. Each of the 4 places gets the 2 switches.

Four more sentences of the skills change. They say that the documents go to the namer when `related.repositories` has a value, and that only this setting permits code. They also say that a quote from a policy needs an exact target, and that `report --json` needs a reader of version 10. A test limits the file `review.md` of the Codex skill to 8,000 bytes, and it has 7,895 now. So its text must become shorter in other places.

`npm run build` makes `dist/` again in the last commit of the series.

### The steps of the work

The work has these commits, in this order:

1. The setting: `ownerOf`, `ownerProblem`, `related.owners`, the record of the settings, and `review.configured@25` and `@26`. It also has the phase for one of the 2 lists, and the task of the namer.
2. The check and the step: the 2 new inputs, `waits`, `not-confirmed`, `settleReaders`, `check-readers`, the 2 calls to GitHub, `permittedBy`, the 3 events and their fold. It also has the words of the 2 new causes on each surface, because each table of words must have an entry for each cause.
3. The contract test of resumable runs for the 2 stops of the test strategy.
4. The words that say what permitted a tree, in the report and in the review in 2 languages, and version 11 of the JSON form.
5. The README, the 2 skills and `dist/`.

Commit 2 is one commit, because a record with `waits` needs the step that gives its last state. Commits 1 and 2 each add one golden fixture.

## Technical Decisions

### TD1: A step of its own asks the host, and not the check of the answer

The requirements say that the run records the answer of the namer before code asks the host (R9). `contributionEvent` is synchronous, and it makes the event from the receipt. A call to GitHub inside it comes before the record of the answer, and it makes the function asynchronous for each phase. A step of its own keeps the order of the record, and a later invocation can resume between the 2 events.

### TD2: Each permitted entry after an entry that waits also waits

`duplicate` and `limit` use the accepted entries before an entry. When an earlier entry waits, code does not know these 2 states yet. The design examined a record of states that can change later. It rejects that, because a state on the ledger is then not the last state. With this decision, each state of `related.named@3` that is not `waits` is the last state. `settleReaders` gives the last state of each other entry in one pass.

### TD3: Only a run with an owner list records `related.named` at version 3

Only a run with an owner list can have an entry with one of the 2 new values. Before this change, the version also follows from the record: it is 2 for a run with context documents, and 1 for each other run. With this rule, a run that an older engine started keeps its version when this engine continues it.

The design examined a field with the identity of the repository under review in each such event. It rejects that field. In a run of a pull request, `scope.captured@3` already gives that identity. In a run with no pull request, no rule uses it.

### TD4: Code computes what permitted an entry from the record

The design examined a field on each entry with what permitted it. It rejects that field. The record already has the 2 lists, the source of the entry, the result for the base, and the 2 events of the states. So the value follows from the record, and a run of an older engine gets the column too. The function that computes it is next to the fold.

One test compares it with the check for each case of the 2 lists. A second test reads each recorded fixture. It makes sure that no run with the empty owner list gives `owner`.

### TD5: Each call has a time limit of 30 seconds, and the first one that passes it is the last call

The time limit of each other call of `gh` is 120 seconds. A host that does not answer then costs 2 minutes for each repository, before the first finder starts. The call reads one small object, so 30 seconds is enough.

A host that passed the limit one time is not likely to answer the next call. So the controller stops there. A host that does not answer costs one wait of 30 seconds in each of the 2 steps that ask it. A slow host that answers each call before the limit can cost more, at most 30 seconds for each call. The limit is a constant in `src/related/limits.ts`.

### TD6: The surfaces do not show the detail of a call

The visibility of a refused repository and the detail of the call for it go to the ledger and to the JSON form. This decision is not for the call for a commit, because code makes that call only after the reader condition is true. The log of the run, the report, the scope block and the review do not show them. A workflow writes the log of the run to a place that each reader of a public repository can open. A status 404 for one name and a visibility for a second name say which name is a repository that the account can read. PD13 of the requirements keeps that fact from the readers of a review.

### TD7: Code gives `duplicate` or `limit` before it asks the host

The first proposal gives the limit of 5 as the last condition of an entry. In that order, code asks the host for an entry that cannot get a place. The design rejects that order for an entry of a listed owner. Such an entry gets `duplicate` or `limit` with no call. The words of the 2 causes stay true: an earlier entry has the same target, or 5 earlier entries passed.

### TD8: An owner has the form of an identity

`github.com/shop` is a host, a slash and a path, as an identity is. So `ownerProblem` uses the check of an identity, and the engine gets no second form to parse. It adds one rule. A path with 10 segments, the most of an identity, is no owner, because no identity has such an owner.

### TD9: The numbers of the versions are the next free numbers

`related.named` gets version 3, `related.resolved` gets version 2, and `review.configured` gets versions 25 and 26. The record of the settings gets versions 12 and 13, and the JSON form of the brief gets version 11. The golden fixtures get the serials 31 and 32. If a different change takes one of these numbers first, this change takes the next one.

### TD10: A commit that GitHub does not confirm has its own cause

The design examined the causes `not-found`, `timeout` and `unreachable`, which exist. It rejects them, because their words are about git and local clones. For example, the words of `not-found` say that no local clone gave the commit, and the action is to name a clone. Here a clone can have the commit, and a second clone does not help. The entry passed the reader condition, so the new words tell no reader about a repository that the reader cannot read.

The design also examined a check in the step `check-readers`, next to the visibility. It rejects that, because the engine finds the commit of a branch or a tag only in the step `resolve-related`. The check also asks for a commit that the remote gave in the same step. That call is not necessary, but a rule with one case is simpler, and the cost is at most 5 calls.

## Open Questions

### OQ1: Does the token of a workflow get the visibility of a second repository?

The answer of `GET /repos/{owner}/{repo}` has the field `visibility`. The design confirmed it for 2 `public` repositories, with the token of a person. It did not confirm it for the token that a workflow gets, which has access to one repository. Part 3 of the acceptance runs gives the answer for a `public` repository. For an `internal` repository, the run of the author outside this repository gives it (PD12 of the requirements).

## Test Strategy

### R1, R2 and R15: The setting and the phase

Tests of the setting cover an owner in its form and a wildcard character. They cover a duplicate with a difference of case, and a path of 10 segments. Tests of the record cover the 2 new versions, for a run of a pull request and for a run with none. Tests of the fold cover a run with only the owner list, a run with 2 empty lists, and a run of an older version. Tests of the task of the namer cover the new texts, with context documents and with none. One test makes sure that a run with the empty owner list gets the task of before this change.

### R3, R5 and R6: The check

Tests of `checkNamerAnswer` cover each of the 4 cases of the design. They use entries with each kind of source, a context document included. They cover an owner that is not listed, an owner of 2 segments, a difference of case, and a null `reviewed`. They make sure that the permitted list gives the same states as before this change. They cover a run with no pull request: the entry is `accepted`, and no entry gets `waits`. A test of `rejectedEntries` covers a `not-confirmed` entry with the target of an accepted one.

### R4: The reader condition

Tests of `settleReaders` cover each row of Table 1 of the requirements, for the same owner and for a different owner. They make sure that a `private` repository under review passes only for an entry of its own owner. They cover a repository with no visibility, and the repository under review as the entry. They make sure that the function gives a repository when it needs a visibility, and the states when it needs none.

### R8: The order

Tests cover an answer in which a permitted entry comes after an entry that waits. They make sure that `limit` and `duplicate` follow the order of the answer after the last states. They make sure that code asks nothing for an entry after 5 accepted entries.

### R7: The commit on the host

A test makes a local clone with a commit that the host does not give. It makes sure that an entry with `owner` gets `commit-not-confirmed`, and that an entry with an exact identity still gets the commit. Tests cover a commit that the host gives, a time limit and a different failure. They make sure that a run with no pull request makes no call.

### R9 and R12: The record and the call

Tests of the fold cover each refusal of `related.readers`, and each accepted entry of the 2 events that has no permission in the record. They cover an answer in which the repository under review comes after a `public` repository that waits. A test with a `gh` that a script replaces covers each answer. The answers are the 3 visibilities, a status 404, a body with no field, no account, and a time limit. One more answer names a repository of a different owner, and one names a new name under the same owner.

The test makes sure that the step makes no call after a call that passed its time limit. The contract test of resumable runs stops the engine between `related.named` and `related.readers`, and between `related.readers` and `related.resolved`. It makes sure that the second invocation makes no call when the record has the answers. A test gives the command a token in the variable `GH_TOKEN`. It makes sure that the call to GitHub gets the token and that no worker gets it. A test resumes a run on a machine with no `gh` and makes sure that the run continues.

### R10 and R11: The words

Tests of each surface and of the JSON form cover each row of Tables 1, 2 and 3 of this design. The tests of the review cover English and Korean. One test uses a repository that the run did not read. It makes sure that no surface and no line of the log contains its recorded visibility or the detail of the call for it. One test makes sure that a review of a run with the empty owner list has the same bytes as before this change.

### R15: An older run

Each older golden fixture opens and folds. A test resumes a recorded run with `related.named@2` and makes sure that the engine gives no step `check-readers`.

### R13 and R14: The README and the acceptance runs

`npm run verify` makes sure that `dist/` is what the sources give. The acceptance runs are the 5 parts of R14. The record of the verification names each run by its pull request and gives M1 and M3.

## Verification

The checks below ran on Linux with Node 26. They used the sources of the commit "chore(dist): rebuild for the repositories of a listed owner". The work has these commits, in this order:

1. "feat(config): add related.owners, a list of owners that a run can read" adds the setting, its record, `review.configured@25` and `review.configured@26`. It also adds the phase for one of the 2 lists, the task of the namer and the fixture `schema-1-31`.
2. "feat(related): read the repositories of a listed owner" adds the check, the step `check-readers`, the 2 calls to GitHub and `permittedBy`. It also adds the 3 events and their fold, and the words of the 2 new causes. It adds version 11 of the JSON form and the fixture `schema-1-32`.
3. "test(related): stop a run on each side of the check of the readers" adds the 2 stops to the contract test of resumable runs.
4. "feat(related): say what permitted each related repository" adds the column of the report and the notes of the review in English and in Korean.
5. "docs(related): describe the owner list in the README and the 2 skills" changes the README and the 2 skills.
6. "chore(dist): rebuild for the repositories of a listed owner" builds `dist/`.
7. "docs(changes): record the local checks of the related owners" writes this section.

Each number of a version in TD9 was free, so the change uses the numbers of the design.

### The checks that ran

`npm run check` passed: lint, typecheck and 5236 tests. Of these tests, 5223 passed, 13 were skipped and none failed. The 13 skipped tests run only on Windows.

The contract test of resumable runs passed with 181 tests and no failure. It ran as 4 parts at the same time, and the parts together are each test of `npm run test:contract`.

Of these tests, 8 are new. They run a pull request with an owner list, in which GitHub gives `internal` for the 2 repositories. They stop the run between `related.named` and `related.readers`, and between `related.readers` and `related.resolved`, in 3 ways each. After each stop, the calls to GitHub of the 2 invocations together are the calls of the run with no stop.

`npm run verify` passed: the 2 artifacts match `dist/`. No text under `roles/fragments/` changes.

`npm run typecheck` and `npm run lint` passed at each of the commits 1 to 6. The whole of `npm run check` ran only with the sources of commit 6. Each of the commits 1 to 5 passed the tests that it touches.

These tests cover the rules that keep a repository from a reader:

- A run of a pull request names a `private` repository, a name with no repository and a moved repository of a listed owner. The test compares the 3 on the log, the report, the brief, the review in 2 languages and the prompt of each worker. The words are the same, and none of them gives a visibility.
- The answer for a repository that moved to a different owner gives no visibility. The answer for a new name under the same owner gives one.
- A local clone contains a commit that GitHub does not give. An entry of a listed owner gets `commit-not-confirmed`, and an entry with an exact identity still gets the commit.
- Each call to GitHub gets the token of the command. No worker gets a variable with a token.

### Where the implementation differs from this design

None of these points changes a requirement or the format of a record.

- Version 11 of the JSON form is in the second commit and not in the fourth. The table of the causes has the 2 new causes from the second commit, and the schema of version 10 cannot contain them.
- The design names one new file, `src/related/readers.ts`. The change has 2 more. `src/github/repository.ts` makes the 2 calls, and `src/related/host.ts` asks the questions of one step.
- `settleReaders` does not get the owner list. An entry with `waits` already has a listed owner or a permission of the permitted list, and the fold examines the owner list again.
- After a call for a visibility that passed its time limit, code asks for no more repositories. `related.readers` does not list the repositories that code did not ask for.
- The description and the words of the default of `related.repositories` also name the owner list. The design changes the descriptions of `related.context` and `related.clones` only, and the old words are not true with an owner list.
- The section "The owner list" of the task of the namer has one more sentence, which says what the owner of a repository is.
- The fold also refuses an entry with `waits` that quotes a context document that the run does not have.
- In the line of the related trees, semicolons separate the notes of a tree of a listed owner, because these notes contain commas. The notes of each other tree keep their commas.

### The review of the pull request (part 2 of R14)

deep-review reviewed the pull request of this change, [#177](https://github.com/josephjang/deep-review/pull/177), with the engine of its branch and Claude Code on Linux. The run took 33 minutes and 26.68 USD, and its fix pass took 7.25 USD more.

It gave 18 findings: 7 to fix, 1 question and 10 left as is. One finding is major, and the run left it as is. It is about a commit that GitHub gives at the address of the repository. R7 of the requirements reads such a commit with the note of an unconfirmed commit. The question asked if the namer of a run with the empty permitted list must still name a repository outside the 2 lists. The author answered yes.

The review is posted on the pull request, and the fix pass made the 11 commits of the review on the branch.

The lint check before the fix pass failed. A copy of the engine was in an ignored directory of the worktree, and eslint read it. The copy then moved out of the worktree, and the lint check after the fixes passed.

After the fixes, `npm run check` passed with 5258 tests: 5245 passed, 13 were skipped and none failed. `npm run verify` passed, the contract test passed with 181 tests, and typecheck and lint passed at each commit of the fix pass.

### The acceptance runs (parts 3 to 5 of R14)

The runs used the engine of the branch after the fixes of its review, with Claude Code on Linux. The pull requests are in [deep-review/click](https://github.com/deep-review/click), a public copy of pallets/click, which reviews in Korean. Each run gave the owner list in a file of `--config`, and the permitted list was empty. No run posted its review: `publish --dry-run` gave the review on the pull request.

| Part | Run | The owner list | Time and cost | The result |
|---|---|---|---|---|
| 3 | deep-review/click#6 | `github.com/deep-review`, `github.com/pallets` | 18 min, 6.88 USD | read `pallets/jinja` at the tag `3.1.4` and `deep-review/cpython` at the branch `main`, each `public` |
| 4 | the branch of part 3, with no pull request | the same | 5.76 USD; stopped in the phase `decision` | read the same 2 repositories, with no call to GitHub |
| 5 | deep-review/click#7 | the list of part 3 and `github.com/facebook` | 14 min, 5.33 USD | read none of `python/cpython`, `deep-review/deep-review-gate` and `facebook/jest` |
| 5 | deep-review/click#8 | the list of part 3 | 13 min, 5.73 USD | read none of `deep-review/click-test-helpers` and `deep-review/deep-review-gate` |

Table 4. The acceptance runs.

Part 3: for each of the 2 trees, the report gives "the owner list, and the host gives the visibility `public`". The review gives the same in Korean. `report --json` gives `permittedBy` `owner` and the 2 visibilities.

Part 4: the run had `github.executable` set to a path with no file, so each call to GitHub fails and gives `commit-not-confirmed`. The 2 entries got `accepted` in `related.named@3`, with no `related.readers`, and `related.resolved@2` gives the 2 commits. The decider of the run then failed 4 times on its own structural check, which this change does not touch, and the run was abandoned. The phase `related` ended before the decider started, so the part has its result.

Part 5: the namer of the run of deep-review/click#7 did not name `deep-review/no-such-repository`.

Its note gives 2 reasons. It names a limit of 5 entries, and the name suggests a repository that does not exist. The limit of 5 is for the trees that a run reads, and an answer can have 20 entries.

So the run of deep-review/click#8 named a name with no repository that does not suggest it, `deep-review/click-test-helpers`, beside the `private` repository. In the 2 runs, `python/cpython` got `outside-list`. The `private` repository, the name with no repository and the moved repository got `not-confirmed`. GitHub gave `private`, a status 404, and an answer for `jestjs/jest`, which is the repository of a different owner.

The log, the report, the brief and the review in Korean give the same words for the 3 repositories. No surface gives a visibility, a status or the new place of the moved repository.

M1: the author read the 4 entries that a listed owner permitted in parts 3 and 4, 2 in each part. Each one names the original of code that the change ports, and the author judged none of them as wrong. The target of 0 is met.

M3: the times between `related.named` and `related.readers` give the calls for the visibility. They took 1.2 s for 2 repositories in part 3. They took 3.0 s for 4 repositories in the run of deep-review/click#7, and 2.4 s for 4 in the run of deep-review/click#8. The calls for the commits are in the step that also finds the commit of each revision. The record does not give their own time. That step took 5.4 s in each run of part 5, with no fetch, because the store had the 2 commits from part 3.

### What did not run

The cases of an `internal` repository did not run here, as [PD12](2026-12-21-related-owners.requirements.md#pd12-the-case-of-an-internal-repository-runs-outside-this-repository) of the requirements says. No run used the token of a workflow, so [OQ1](#oq1-does-the-token-of-a-workflow-get-the-visibility-of-a-second-repository) has no answer yet. Nothing ran on Windows or macOS except the checks of CI.
