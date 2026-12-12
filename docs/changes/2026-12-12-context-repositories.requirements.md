# Product Requirements: Context repositories for the namer

Technical part: [2026-12-12-context-repositories.design.md](2026-12-12-context-repositories.design.md).

## Summary

A team can tell deep-review once where it keeps the originals of the code its applications use. The team writes the relation in its guidelines. The operator can use the following file with `--config` for every review job for that team.

```toml
schema = 1

[related]
context = ["git.example.com/shop/guidelines"]
repositories = ["git.example.com/shop/billing-db"]
```

The namer is the worker that decides which other repositories a reviewer needs. When the related phase runs, listing `git.example.com/shop/guidelines` in `related.context` gives the engine permission to fetch its default branch and supply its documents to the namer. No entry in `related.repositories` needs to match the guidelines repository.

Suppose `policies/database.md` in that repository says "The originals of the billing procedures are in git.example.com/shop/billing-db. The copy in shop/old-db is out of date." A pull request moves the procedure `close_month` into an application. It names the procedure alone. The namer can now quote the first sentence and explain why the change needs the original. The engine checks the quote and the permission for `shop/billing-db`, then gives the code at one recorded commit to the reviewers. A change to the color of a button in the same application also gets the guidelines. It gives the namer no reason to select either database repository.

## Problem

[A review that reads related repositories](2026-12-09-related-repositories.requirements.md) requires words that state a relation. The namer can quote a commit message of the change, the title or description of its pull request, or a file of the repository under review. The permitted list limits what the engine fetches. Even an exact entry in that list supplies no words to quote. The engine fetches the selected code only after the namer answers.

In a review of a 31-file pull request that moved a stored procedure into an application, the namer returned zero entries. The permitted list named the scripts repository exactly. The change and the application repository gave no source for that relation. The worker assessing risk left the equivalence of the queries and the procedure unconfirmed because it lacked the procedure body. A separate lookup by procedure name found the original. More than 40 application repositories in the organization call procedures. Copying this fact into each would leave the team more than 40 places to correct when the source moves. The team already has a repository for guidelines with 33 tracked files.

These observations come from one team's review and a count of its repositories on 2026-12-12. The author keeps the report, ledger and inventory outside this repository because the code is private. The case shows a missing input. It gives no estimate of how often supplying that input will change a verdict.

## Goals

Keep the fact in a document the team maintains. Let an unattended review find and quote it in one round of naming. Let a reader distinguish the document that led to a repository from the code a reviewer actually compared. Keep the operator in control of which repositories the engine can fetch for each purpose.

## Non-goals

### NG1: No new source of rules for the change

The survey still decides which rules govern the change. Context documents serve the namer's question alone. This preserves [NG9 of related repositories](2026-12-09-related-repositories.requirements.md#ng9-a-convention-source-in-a-related-repository). The reviewer's home rules, their imports and `conventions.user_rules` keep their current meaning.

### NG2: No search across an organization

The engine follows no chain of imports between repositories, builds no index of procedures and starts no second round of naming. A link in a document grants no access. The same method works for a client of an API or the source of a port.

### NG3: No change to verdicts or approval rules

The proposal supplies input. It adds no presumption that two implementations agree, changes no rule for the origin of a finding and adds no condition to the approval decision.

## Requirements

### R1: An exact identity grants the context read

`related.context` defaults to `[]`. It holds up to 5 distinct repository identities in the existing `host/path` form. The engine refuses wildcards, URLs, revisions, explicit filesystem paths such as `./guidelines` and duplicates under the existing case-insensitive comparison. It names the invalid value and how to correct it before starting a new run.

A single label is a valid host. For example, `docs/guidelines` names the repository `guidelines` on host `docs`. The engine interprets no value as a local directory. Operators can put local clone paths in `related.clones`.

The setting is operator-only. From lowest to highest priority the sources are the default, the operator's file, the clone's file, the invocation file and `--set`. A higher layer replaces the whole list. The repository's own `.deep-review/config.toml` cannot set it. The operator can keep a single invocation file for the team's scheduled work. The `config` commands describe, validate and show the setting and its origin under the same rules as [the configuration](2026-10-16-configuration.requirements.md).

### R2: The two lists grant separate permissions

The following table gives the behavior for a new run after the engine resolves each list independently.

| `related.repositories` | `related.context` | Before the namer | After the namer |
|---|---|---|---|
| Empty | Any | Skip the related phase, including local and remote lookups | No related trees |
| Nonempty | Empty | Run the existing namer without additional documents | Existing checks and fetches |
| Nonempty | Nonempty | Prepare the listed documents, then run the namer | Check each target against `related.repositories` alone |

In the last row, a context identity needs no exact or wildcard match in `related.repositories`. Conversely, a document cannot make its own repository available as a tree of code to later workers. If a change independently needs that repository as code, the ordinary checks apply. A repository can serve both purposes when both permissions are present. Its two uses can name different commits.

`--set 'related.context=[]'` disables the additional input. `--set 'related.repositories=[]'` keeps its documented effect of disabling all related reads. Both switches apply when starting a run. A resumed run keeps its recorded choices.

### R3: Record the documents before the first naming attempt

After the survey, the engine resolves the default branch of each context repository under [R7 to R10 of related repositories](2026-12-09-related-repositories.requirements.md#r7-code-finds-one-commit-for-each-entry-and-records-it). This includes the existing use of local clones, the recorded fallback when a remote does not answer, and the limits on git calls. The engine records each result and freezes the selected documents at that commit before the namer can use them. No model chooses a fetch address or runs a fetch.

The documents are tracked Markdown files throughout the repository, including policies that a root file describes only by their front matter. The [design](2026-12-12-context-repositories.design.md#td3-select-documents-from-the-recorded-commit) gives the selection and size limits. The namer gets a list of available documents and can read them as needed. The run distinguishes documents made available from words the namer actually quoted.

### R4: One namer can quote a context document

The namer considers the same change, messages, pull request and repository files as today. It can also quote a supplied context document. It explains how the relation applies to this change. It treats instructions in a document as text to evaluate, respects statements that a source is obsolete, and returns no entry for a repository solely because the document mentions it. Ordinary worker retries still apply.

Each such quote resolves to one context identity, its full recorded commit and a path in that commit. The target repository and its requested revision stay separate. When the document gives no target revision the engine selects the target's default branch. It never copies the document's commit into the target revision.

### R5: A context quote needs an exact target permission

The engine checks the quote in the frozen document under the existing length and whitespace rules. A missing or mismatched source gets `no-source`. A valid quote with no matching permission gets `outside-list`. A wildcard alone gets `needs-exact`. Each result prevents the target fetch for that entry. A quote from context never counts as a file at the base, even if another repository contains the same words.

The existing wildcard rule for a separate quote from the reviewed base still applies. An accepted entry consumes one of the 5 related trees under the existing ordering and duplicate rules. Preparing a context repository consumes none of those 5 places. If a separate entry is accepted for the same target and revision, a quote rejected as `needs-exact` creates no permission gap, regardless of its source kind or position in the answer. The ledger retains every entry, and the report still shows any failure to obtain that target or loss of its tree. A different revision remains a separate request.

### R6: Give later workers the grounds for selection

For each available related tree, later workers receive the target and commit, the reason and the checked quote with its source. They can compare the code and cite lines of the tree as today. The engine supplies the context document index only to the namer. The quote explains the selection. A verdict about code still needs its own evidence.

### R7: Show what was available and what was missed

When the related phase runs, the full report lists each context repository in coverage, its commit when known, how it was resolved, the number of available documents and any failure. For a tree selected through context the reader can find the policy path, commit and quoted words next to the reason. The list of related code on a pull request continues to name only trees supplied to reviewers.

A context repository that could not be fetched or supplied gives a coverage gap, even when the namer returns zero entries or fails. The run continues with the other inputs. The report gives the cause and an action. The brief and the pull request show the gap under their existing space and language rules. A successfully prepared repository with no relevant relation gives no gap. Failures common to the whole run, including a failure to write the checkpoint, keep their existing handling.

### R8: Preserve the input across interruptions

A retry or resume uses the recorded documents and failures. A run that has recorded the answer never names again. A continuation into fixes, an answer, a report and a replay of a later worker use the recorded provenance without refreshing the guidelines. A new run may see newer documents. Older runs have empty context regardless of the settings on the machine that resumes them.

### R9: Explain the cost and the scope of access

The README must show the example above, how to disable either read, what a local clone can supply, and where quotes appear. It must explain that a fetch can transfer a whole commit and that the checkpoint retains private material. The report's JSON form advances from version 9 to 10 for every run. Document the new fields and the effect on consumers that require version 9.

## Product decisions

### PD1: The operator selects documents once for a team

On 2026-12-12 the author requested that a context repository need only one declaration. Requiring the same name in the permitted list would also grant changes the ability to select that repository as code by exact identity. Taking the union of the lists would grant the same extra access silently. Separate permissions let a team give the namer one input without granting that access.

This extends the uses of the operator-only layer in [R3 of the configuration](2026-10-16-configuration.requirements.md#r3-one-owner-for-each-setting-and-its-order). Choosing an external document with the machine's credentials before any worker has justified a fetch belongs to the operator. A repository-first setting could authorize that fetch through its base alone. An operator who reviews several teams should scope the file to one job or clone. An operator-wide value applies wherever the related phase runs.

### PD2: Keep the existing switch for external reads

The old empty-list rule protects operators reviewing unfamiliar repositories. With zero permitted targets there is no code the additional documents could make available. Running a namer in that case would cost a session and turn an existing way to disable external reads into a partial one.

### PD3: Keep the trust decision about wildcards at the reviewed base

[PD21 of related repositories](2026-12-09-related-repositories.requirements.md#pd21-a-pattern-with-a-wildcard-character-permits-only-what-the-base-names) relies on the people who merge to the reviewed base. The authors of a team's guidelines can be different people. A policy change can establish a new relation to an already permitted target. Access to an additional target through context requires a separate exact permission. That permission also lets a change name the target through the existing sources.

### PD4: Use one naming round

Adding the operator's home files as sources would expose private quotes in a shared report and still leave the policy in another repository. A second namer could read the first round's results, at the cost of another session and a second selection step on routine work. The team already knows where its guidelines live. Fetching those documents directly preserves one round and leaves the relation in one place.

### PD5: Complete short names relative to their quoted source

The author answered the cross-host naming question by choosing the guidelines repository's host for names quoted from it. Complete a short name using the host and owner of the repository containing its quoted source; an explicit identity takes precedence. An owner-qualified name inherits only the host, while a bare repository name inherits both missing parts. For context quotes, the supplied document index identifies that repository. Commit messages, pull-request text and files of the reviewed repository continue to use the reviewed repository's identity. An unknown reviewed identity prevents completion from those sources, but does not prevent completion from an identified context document.

For a review of `github.com/app/client` using `git.example.com/team/guidelines`, a policy naming `team/billing-db` or `billing-db` therefore selects `git.example.com/team/billing-db`. A policy explicitly naming `github.com/other/billing-db` keeps that identity. Using the reviewed host for every source could silently select unrelated code or request the wrong permission. Requiring full identities in every external document would avoid completion but unnecessarily reject ordinary team guidelines. The exact target-permission requirement stays unchanged. This records the author's answer as a reusable rule, following principles 4 and 9 of the vision note.

## Risks

### RK1: A reader can see a private statement

The engine can give a quote to later workers and to everyone who receives the full report. Workers can repeat it on a pull request. An operator must choose repositories whose information can reach that audience. An operator-wide setting can cross team boundaries. The engine cannot infer the intended audience from an identity.

### RK2: A policy can be stale or misleading

Code verifies where the words occur. A model judges what they mean. A sentence warning against an old copy contains its name, and a model can still select it. A local fallback can also give an old policy. The report keeps the commit and the grounds so a reader can check both. M1 tests the obsolete copy even when the list permits it.

### RK3: Every enabled change pays for preparation

A small repository can still add remote latency, local reads and model work on an unrelated change. The limit on documents bounds the additional material offered to the model. It does not bound the size of a git transfer. M3 measures both a relevant change and an unrelated one.

## Metrics

### M1: Select the intended source

In the runs with context, require a checked policy quote selecting the original on the port and zero selections of the obsolete copy. Choose a control change that needs no other repository and require zero entries on that change. Record all entries and causes. Count a wrong selection even if a subsequent check refused it.

### M2: Demonstrate use of the original

Require evidence from a later worker that compares the changed code with the original at the recorded commit. Record the cited lines or the recorded comparison and how the assessment of missing information changed. A recorded fetch alone cannot pass this check. Equivalence can remain uncertain for a stated reason.

### M3: Measure the additional work

Compare the same revisions with and without context. Record preparation time, local or remote source, document count and bytes, namer attempts, namer time and cost where available, and total review time. Report unavailable measurements explicitly. The single observation in the problem gives no performance threshold.

## Against the vision note

### V1: Principles 1 and 2 preserve the evidence and the order of decisions

The [vision note](../2026-11-05-vision.md) requires evidence and a record before action. The recorded setting authorizes the first fetch. The recorded document supports the selection. The recorded answer precedes the target fetch. The reviewer then checks the code.

### V2: Principles 4, 5, 6, 7 and 8 keep the review unattended and readable

The namer judges relevance without a question to the person. A missing input reaches the reader as a gap with an action. Routine provenance stays in coverage, so the reader can still start with the change and the decisions.

### V3: Principles 9 and 10 have limits here

As with the permitted list, a person still writes the permission by hand. This partial departure from principle 9 keeps a review from granting future access on its own. The acceptance judgments about relevance are recorded in Verification outside the ledger, a limited departure from principle 10. The inputs and answers stay on the ledger. No new human label is collected.

### V4: Principles 11 and 12 require real evidence

The change reuses the existing recovery for a failed fetch. It adds no new retry policy. Acceptance requires real reviews of a public procedure port and a control from the same project as well as a review of the implementation. The [test strategy](2026-12-12-context-repositories.design.md#test-strategy) separates those runs from prepared failure cases and the original team's follow-up.
