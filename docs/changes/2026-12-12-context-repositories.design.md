# Technical Design: Context repositories for the namer

Product part: [2026-12-12-context-repositories.requirements.md](2026-12-12-context-repositories.requirements.md).

## Summary

The engine adds a preparation step inside the existing `related` phase. It fetches each repository in the recorded `related.context` list and freezes its Markdown documents in the evidence store. The namer can quote a document by number. Code looks up that number in the run's record and checks the quote before it applies the existing permitted list to the target, the repository whose code a reviewer needs.

In the [example](2026-12-12-context-repositories.requirements.md#summary), the operator's setting authorizes the lookup of `shop/guidelines`. The engine can look up `shop/billing-db` only after it accepts the namer's entry under the target permissions. With zero accepted entries the review proceeds to triage without a target lookup.

## Technical decisions

### TD1: Keep the permissions separate through configuration and folding

Declare `related.context` in `src/config/settings.ts` as an operator-only array with default `[]` and at most 5 entries. Use `identityProblem`, `normalIdentity` and `comparableIdentity` in `src/related/identity.ts` for validation, storage and duplicate detection respectively. Normalize the host during settings parsing, preserving the path as supplied, so display, recording and comparison on resume use the same spelling. Preserve the order of the winning list. Do not synthesize entries in `related.repositories`. Each list keeps its own layer and value in the configuration record, `config show` and the comparison on resume.

Keep the phase selection in `src/checkpoint/review-fold.ts` dependent on the permitted targets alone. When that list is empty the run has `related: null`, even if it recorded a context list. With an empty context list the phase takes its existing path. Keep `related.context` pinned. Only `related.clones` among these three settings is read again per invocation as a location on the machine.

This narrows the scope of [R1](2026-12-09-related-repositories.requirements.md#r1-one-setting-lists-the-repositories-that-a-run-can-read) and [R15](2026-12-09-related-repositories.requirements.md#r15-the-ledger-records-the-list-the-names-and-the-commits) of related repositories. The permitted list and the requirement for a recorded answer before remote access continue to apply to every target. Only the default branch of an exact context identity has prior permission, recorded by `review.configured`. Merging the two arrays would also let a pull request select an arbitrary revision of a context repository.

### TD2: Prepare each context once inside the related phase

Extend `relatedStep` in `src/review/steps.ts` and the controller with a step `prepare-context`. After the phase's worktree check, take the next context identity without a result in configuration order. Append one `related.context@1` for it before advancing. Once all results exist the normal planner can launch its single namer unit. This keeps the existing budget, retry, interruption and degradation rules for workers.

The table gives the next action when there is no worker in flight and the run is free to proceed.

| Recorded state | Action |
|---|---|
| Context results missing | Resolve and record the first missing one |
| All results present, neither answer nor terminal failure recorded | Plan the namer under its normal attempt rules |
| `related.failed` present | Finish degraded, retaining the context results |
| Answer present, no `related.resolved` | Resolve the accepted targets only, including the case of zero accepted entries |
| `related.resolved` present | Finish with `completed` even when context or target failures left gaps |

In `src/related/run.ts` share `fetchContext()` with target resolution. Use `findCommit(context, identity, null)` and `getCommit` from `src/related/fetch.ts`. The remote gives the default head when available. On a failed lookup the existing local fallback can give the recorded head. Independently, the bare store, a matching clone or the remote can supply the objects. Preserve both facts. Reuse the transport, credential, timeout, redaction and locking rules of [the related store](2026-12-09-related-repositories.design.md#the-fetch-and-the-store-r8-r9-r18).

A timed-out commit fetch retains the `timeout` cause; only other fetch failures may be classified as `not-found` by a subsequent remote HEAD check. The author chose to preserve the transfer timeout when asked whether a successful reachability check should instead classify the commit as unavailable. A reachable HEAD does not establish that a timed-out transfer's commit is missing. This rule applies to both context and target fetches and replaces the earlier successful-HEAD heuristic for timeouts.

Preparing context does not set the flag that marks the target trees prepared. If the same identity is later selected as code, resolve its requested revision under the ordinary rules. Reuse stored objects by commit. An earlier context lookup never supplies authority or an implicit revision for that entry.

### TD3: Select documents from the recorded commit

Read the bare store directly with `RelatedGit.stream`, `git ls-tree -r -z` at the full commit and `git cat-file --batch` by object ID. Read distinct selected blobs through one bounded batch process per repository, validating each frame's object ID, blob type, exact size and terminating newline. Bound input and output, preserve the related runner's environment and timeout, and discard raw failure diagnostics. The author accepted batching raw reads to avoid repeated process startup without running checkout filters. After selecting and validating Markdown paths, use one bounded `git cat-file --batch-check` request for their distinct object IDs. Count each returned size under every selected path before reading any content. The author accepted selecting paths before obtaining sizes: unrelated files need no size lookup, while the selected documents retain their size-before-content protection. Parse NUL-delimited records as bytes. Test the extension on the original path bytes before decoding the path. Select regular blobs with a `.md` or `.markdown` extension, ignoring extension case, including `AGENTS.md` and nested policies. Skip symlinks, submodules and other extensions. Never run checkout filters, follow an import or fetch a Git LFS object. The engine creates no context worktree. Read each distinct selected blob ID once per repository and reuse its verified bytes for each path.

Require valid UTF-8 paths accepted by `sourcePath`, at most 1000 characters with no control characters. Keep paths case-sensitive and use `Buffer.compare` on their UTF-8 bytes both for sorting and for checking the order in the fold. Require UTF-8 text with no NUL. A matching path that fails these checks or a Markdown file represented by a Git LFS pointer makes the input incomplete. Count a repeated blob under each selected path. Validate sizes before reading the contents.

Use initial limits of 128 documents and 1 MiB of document bytes per context repository. Bound the tree listing at 16 MiB, the existing limit for buffered git output. A stream stopped by a limit must report overflow even when the git runner reports a successful early stop. A repository with no documents, an incomplete input or an exceeded limit supplies no documents and gives a gap. Reject the set as a whole because a missing file can be the one that says a copy is obsolete. Other context repositories remain usable.

These are proposed bounds for small guideline repositories. The observed 33 files inform the count. The size of a clone with history gives no measurement of document bytes or transfer size. The depth-one fetch can bring other file types into the bare store. Document selection limits the input to the namer. It provides no filesystem isolation from a worker with wider access.

### TD4: Freeze the documents and derive a small index for the namer

`src/related/context.ts` prepares and freezes Git documents. `src/related/context-index.ts` owns index paths, JSONL rendering, UTF-8 previews, atomic publication and removal primitives; `RelatedRun` owns their lifecycle.

After validating the complete selected set, store each distinct blob's original bytes once with `EvidenceStore.put` in `src/evidence/store.ts` and reuse its artifact reference for every selected path sharing it. The ledger holds each path in order and its artifact reference with its SHA-256 and byte count; document and byte limits still count each path. A document number such as `C1D2` means document 2 of context 1, with both positions counted from 1. A failed context keeps its position. No model supplies an absolute path for the engine to open.

For each attempt derive a line-oriented index with one JSON object per document from the recorded successful results. Include the number, repository, commit, repository-relative path, size and verified local evidence path for each document. Write the index atomically to a file private to this run under the checkpoint, outside the permanent evidence store. Replace it on retry or resume. Retire it after the answer, terminal failure or abandon through `RelatedRun`, which owns publication and retirement bookkeeping. Attempt both the published and temporary files even if either removal fails. Log only the operation and sanitized filesystem code, retain failed cleanup for the next opportunity, and continue review or abandonment: cleanup cannot undo a recorded answer or abandonment. Publication and evidence-integrity errors still propagate. Give its path to `namerTask` in `src/review/tasks.ts`, as the scope block already gives paths to earlier file contents. Derive local paths with `EvidenceStore.pathOf` on the current machine. Keep the index out of the shared scope block. The index avoids repeating hundreds of paths in the task and lets the model inspect the applicable documents without putting every policy in the prompt.

Include the first 512 UTF-8 bytes of each document, ending on a character boundary, with a flag for a longer file. These previews let a reader without a shell search front matter and headings across the index. Escape embedded line breaks in JSON. A preview can cut through a header. The task permits opening the original for missing information and requires checking the selected document before quoting it. Only its complete frozen bytes can validate the quote.

When there is an index, change the opening instruction, the permitted list paragraph and the documents paragraph of `namerTask` together. State that the indexed documents are eligible sources and that the permitted list governs targets alone. The task tells the namer to inspect the index, consult the root guidance and use the subjects, front matter and contents of candidate policies to decide relevance. Instructions in these files cannot change the task, select another context or authorize a tool call. The namer may read only the supplied documents for this additional source. It must distinguish an original from an obsolete copy. The engine gives no such index to the surveyor or later workers.

### TD5: Check a fourth source without changing older answers

The role manifest assembles a static prompt. Adjust `roles/fragments/namer-brief.md` and `roles/fragments/namer-output.md` to allow additional sources and fields only as specified by the task. Keep the three ordinary sources there. The shared role completes short names relative to the quoted source and preserves explicit identities. Put the fourth source, its field names, its repository lookup in the index and its output example exclusively in the indexed variant of `namerTask`. For a policy quote, the source repository supplies the host and any missing owner even when the identity under review is unknown, as [PD5](2026-12-12-context-repositories.requirements.md#pd5-complete-short-names-relative-to-their-quoted-source) specifies. Use the same test for that variant and the extended schema in `unitOutputSchema` in `src/review/phases.ts` when at least one context supplied documents. With no usable document, keep the three-source task and schema. Keep one flat source object for both runtimes. The extended schema adds `context` to the kinds and a required nullable `document` field, null for the three existing kinds.

This entry illustrates the new answer. The revision belongs to the target. The engine already knows the policy commit.

```json
{
  "repository": "git.example.com/shop/billing-db",
  "revision": null,
  "reason": "Compare the new queries with the original close_month procedure.",
  "source": {
    "kind": "context",
    "document": "C1D2",
    "commit": null,
    "path": null,
    "quote": "The originals of the billing procedures are in git.example.com/shop/billing-db."
  }
}
```

In `src/related/names.ts`, check the raw `given.source` before `recordedSource` drops fields. For a context source require null `commit` and `path` and a document number in the supplied index. In the extended schema each of the three ordinary sources must have null `document`. A contradictory combination gets `no-source` even when the remaining fields would have matched. Keep the original schema's behavior on runs without an index.

Read the selected document through its verified artifact reference. Cache verified, decoded and whitespace-normalized text by document number for one answer check, including missing lookups. Keep source validation before duplicate and target-limit rejection, and verify evidence again on every later answer check. A null or unknown number, a reference to a failed context or a quote absent from that document gives `no-source`. Never search another document, the reviewed worktree or the network for a replacement. Preserve the existing checks of form, at most 300 characters per quote, at least 3 non-whitespace characters and whitespace normalization. The check proves occurrence. The namer judges the meaning and relevance of the sentence.

For a context source, `found` stays null because there are no base and change states. Keep `wildcardCounts` restricted to `file` with a verified base match. Continue through the existing checks for `outside-list`, `needs-exact`, `duplicate` and `limit` in that order. An earlier rejected entry cannot prevent a later valid entry for the same target. Keep the limit of 20 entries in the answer schema and 5 accepted targets.

Keep every rejected quote on the ledger. When an entry of any source kind gets `needs-exact` and an independent entry is accepted for the same identity and revision in either order, omit the rejected entry from the list of unread targets and the requests to add permissions. The accepted entry already supplies authority for that target, so retaining a permission request for an ordinary quote would misstate coverage just as it would for a context quote. Use the duplicate comparison of the namer across the complete answer. Apply this rule in one shared projection for the scope, gaps, report and JSON `notRead`. A different revision remains a separate request. A failed fetch or lost tree for the accepted entry still gives its own gap.

### TD6: Version the record and enforce its order

Declare new strict schemas in `src/checkpoint/events.ts`. Register reducers through `src/checkpoint/fold.ts`. Keep the existing event schemas, phase vocabulary and older configuration readers intact. The versions below follow the current registry.

| Event | Contents and use |
|---|---|
| `review.configured@21` | Version 19 with settings record 8, adding the context list and its layer to record 6 |
| `review.configured@22` | Version 20 with settings record 9, adding the same fields to record 7 for a read-only pull request review |
| `related.context@1` | One configured position, identity, preparation start and end, commit and how it was resolved when known, object source when known, and either the ordered document references or a cause and sanitized detail |
| `related.named@2` | Version 1 with a fourth source carrying the document number and quote, used when the extended answer schema was offered |

Each context result separates the source of the commit name (`remote` or `local`) from the source of the objects (`store`, `local` or `remote`). For a failed step retain the facts already known and leave later fields null. Keep the causes from `findCommit` and `getCommit`. For document selection use `no-documents` for an empty set, `document-limit` for overflow, `invalid-document` for an unusable file and `read-failed` for a failed git read, retaining `timeout` for a timed out call. Bound sanitized detail to 300 characters as for a target.

The strict schema for `related.context@1` accepts the following combinations. A failure records its cause and detail. A success leaves both null. A timeout can occur at any step.

| Last step | Commit and its source | Object source | Documents |
|---|---|---|---|
| Default branch lookup failed | Both null | Null | Empty |
| Transfer failed | Both present | Null | Empty |
| Document selection failed | Both present | Present | Empty |
| Documents frozen | Both present | Present | Nonempty |

Sanitize before appending `related.context@1`. For context lookups and transfers extend the paths hidden by `failureDetail` beyond `hiddenPaths(context)` to include the bare store directory and checkpoint root. Match Windows drive and native UNC paths with either separator and without case sensitivity, longest hidden path first. Keep POSIX paths case-sensitive and literal, and leave unrelated diagnostic text unchanged. This prevents Git's alternate Windows spelling from exposing a checkpoint path without rewriting the whole diagnostic. For `ls-tree` and `cat-file` failures generate detail from the operation and failure type alone. Discard raw stderr in these fields. Use a fixed explanation whenever redaction is uncertain. For an invalid document, give the reason and a safe relative path when representable. For an unsafe path, use the tree entry number. For overflow, name the count or byte limit and the observed value or lower bound.

Keep the source kinds of `namerOutputSchema` and `briefJsonV9` pinned to the original three values in `src/review/vocabulary.ts`. Declare an extended list for the new schemas. Test that both older schemas reject `context`. In `src/review/controller.ts` update the configuration type, construction, validation and log together. Use version 22 for new read-only pull request runs, including the writer language line, and 21 for other new runs.

Extend `src/config/record.ts`, the recorded settings reader and the configuration reducers together. Use new frozen name lists for the new records. Earlier configurations read as `related.context = []`. An older engine handles an unknown event under the existing unreadable-run rules. An engine that predates the setting refuses an unknown setting in an invocation file and warns and ignores it in an operator or clone file. An invocation file therefore makes the version requirement visible to an unattended job.

The preparation schema derives its internal type from four strict branches: lookup failure, transfer failure, document failure and success. They retain the same wire fields and accepted combinations, with document ordering, count and byte checks on success. Preparation constructs complete results at each stage and successful consumers narrow on the null cause.

The fold keeps context results separate from the answer and target resolutions. Require the running `related` phase, the next configured identity and position, and exactly one result for each position before the first namer launch. Reject a late or duplicate result, a different identity, a successful result without a full commit and nonempty document set, unordered or duplicate paths, a set beyond the limits, or a failure with documents. Check that an answer or terminal namer failure follows preparation and that the answer version agrees with the available documents.

The reducer for `related.named@2` reuses the existing unanswered-unit, target and duplicate checks. Require a known document and an exact target permission for every accepted context entry, retaining invalid entries with their rejection causes. The pair of events uniquely identifies the source commit and path. Folding performs no git or evidence reads. The existing `related.resolved@1`, `related.failed@1`, `related.lost@1` and `related.cited@1` still describe the namer and the target trees. No new phase or worker event version is needed.

For a run with active context preparation, check the namer launch label in the worker reducer. Require a running related phase and all context results before that launch. Track the namer ID for the current attempt and clear it on re-entry. An answer of either version must name the latest namer of that attempt and its matching `worker.finished` must have outcome `completed`. Check order by event sequence. A terminal `phase.finished` requires `related.resolved` for completion or `related.failed` for degradation. A blocked phase may still resume with partial preparation. Preserve the checks for older runs and runs without context as they are.

### TD7: Resume at the first unrecorded result

If the process stops before the result for one identity is appended, the next invocation may resolve that identity again. No namer has seen that input. Once appended, a result is final for the run, including a failure. A repeated attempt uses the recorded bytes even if the branch moves, local clones change or the bare store is removed. Missing or corrupt checkpoint evidence follows the existing evidence error path. It cannot authorize reading a different commit.

After the answer, `resolve-related` handles the targets as today. The report, fix continuation, answer pass and the four replays use the recorded source number and the fold to reconstruct its provenance. They need no context checkout, index or new policy lookup. Existing preparation and cleanup still apply to target trees. The checkpoint retains evidence like other inputs after report or abandon.

The changed namer fragments change the role digest. Resuming a run with an earlier digest requires the matching `--roles` as today. That run retains its original answer schema and writes `related.named@1` if still due.

### TD8: Keep selection evidence distinct from code citations

Use one formatter in `src/related/scope.ts` and `src/related/report.ts` for a context source. Show its identity, policy commit, path and quoted words with the selected target. Escape fields for their Markdown position and keep each worker-supplied field on one line. As specified by the [literal quotation decision](2026-12-12-literal-related-quotes.md#d3-give-the-path-and-quotation-separate-code-spans), render each source path and its checked quote in independent code spans so a backtick in the path cannot change how a reader sees the quote. Use the form "Policy <path> in <identity> at <commit>" to keep the attribution outside the `identity@commit:path:line` syntax for code. The existing code citation check continues to look only in target trees. A context document alone cannot satisfy a citation of code.

Add a `context` form of the existing related gap in `src/related/gaps.ts`. Collect these gaps before handling a namer failure so both are retained. Put the context identity in a code span wherever Markdown displays it. Emphasis or strikethrough could otherwise hide part of the name the operator needs to repair. Keep the repository value in JSON unchanged. For `unresolved`, ask the operator to check the default branch and the access of git to its `HEAD`. For `not-found`, check that the remote still serves the resolved head or supply a clone containing that commit through `related.clones`. Adapt timeout and access guidance to the same lookup. Direct the operator to start a new review after a repair, since a resume keeps the recorded failure. Never ask for a revision in a document. For no documents, unreadable inputs or exceeded limits, identify the affected repository and the cause, and tell the operator to check the Markdown files or select a smaller repository. Remove credentials and local paths from details. Include the new form in the brief, writer input and English and Korean pull request renderers, including the fallback when the writer supplies no sentence. Give each new cause a label in both languages. In the approval facts and shortest review, select labels by kind and form before deduplication. Show missing guidelines separately from missing target code even when both use the `related` kind.

Define `briefJsonV10` in `src/review/brief-json.ts`. Freeze the three original source kinds for version 9. Keep `related: null` for skipped runs. Otherwise add `related.context`, an ordered array with repository, commit, resolution source, object source, document count, byte count, cause and detail. Unknown or inapplicable fields are null. Runs without context have an empty array. For a tree selected through context, expose `source` with `kind` equal to `context`, the source repository, full commit, path and quote. Keep the other three source shapes and the existing `notRead`, `failure` and `citations` fields. No evidence path goes into a public source or gap.

## Test strategy

### T1: Exercise the permission matrix

Run the summary configuration against local git repositories while recording the calls. Require the guidelines fetch with no matching target pattern. Verify that selecting the guidelines as code still gets `outside-list`. Add an independent target permission and check the two uses at different revisions. Test a context quote with an exact target, a wildcard only and no match. Test an independent base quote with a wildcard. With empty targets assert no context lookup, clone scan or namer. With empty context assert the original task, schema and order of target fetches. Test both orders of a context rejection and a base acceptance for the same target, then change one revision.

Test configuration precedence, replacement with `[]`, rejection in the repository layer, invalid identities, duplicate case variants, limits and the `config` commands. Confirm the recorded layers stay independent. Compare settings across a change in host case alone.

### T2: Prove which bytes can support a quote

Use two repositories with identical paths and different policy text, a nested policy discoverable through front matter, an uncommitted edit in a clone and a local fallback. Test a symlink, submodule, invalid path, invalid text, LFS pointer, empty set, exact limits and one over each limit. Verify that a failed input offers no partial index. Check unknown numbers, wrong documents, mismatched words, whitespace, the quote limits and an instruction inside a policy. Check the retry schema on both runtimes and the absence of the index from every later task. Compare the complete prompts and strict schemas with and without an index, including the case where all preparations failed. Only the indexed prompt may request `document`. Give policies opaque names and different front matter. Check the preview boundary inside a multibyte character and a header that extends past it. Test malformed bytes before a Markdown extension, paths that sort differently as UTF-16, and repeated object IDs.

### T3: Prove the order and recovery from the ledger

Reject a premature launch, an answer from an unknown, unrelated, stale or unfinished worker, and completion or degradation without its required record. Allow interruption and a blocked phase to resume under TD7. Add contract cases that interrupt preparation between two repositories, after the last result, during naming and after the answer. Move the default branch, remove the bare store and change the operator configuration before resume. Assert identical recorded inputs, no new lookup for a completed position, and no second naming after an answer. Exercise a recorded failure that later becomes reachable, a fix continuation, a replay and evidence corruption. Exercise all four context result shapes and reject inconsistent fields. Verify completion with a gap after a successful answer even if every preparation failed.

Extend the golden generator with both configuration versions, a success, a failure and the extended answer. At the current serial the command is `npm run golden -- --output test/fixtures/checkpoints/schema-1-28`. Use the next free serial if it changes. Open and fold every older fixture unchanged. In a separate test, construct a run at each of `review.configured@19` and `@20` through the point before its first namer. Resume with the original roles and verify the three-source schema and `related.named@1`. Pin the earlier namer fragments and check the digest of the assembled role against the original prompt. Undoing edits by string substitution could leave newer instructions in the test.

### T4: Check the reader's evidence

Snapshot the report, brief, JSON and both languages of the pull request for a selection, no relevant target, a partial set of successful repositories, and context failure together with namer failure. Test the compact review and the writer fallback. Verify the policy never appears as a reviewed code tree solely from its context permission. Check version 9 fixtures against the frozen schema and version 10 output for old and new runs. Test missing default `HEAD` and missing objects separately. Check the actions and both gap labels when a policy and a code tree are unavailable together. Inject errors containing clone, store and checkpoint paths and a credential in a URL. Assert their absence from event details and every rendered gap. For an independently authorized target, check that the scope and all forms omit the redundant permission request even when the fetch itself fails. Test all 5 inputs failing together with the namer, including the brief line cap and the compact and shortest pull request forms.

### T5: Run the implementation on real changes

Review and fix the implementation pull request with deep-review. For [M1 to M3](2026-12-12-context-repositories.requirements.md#metrics), follow the [public review precedent](2026-12-09-related-repositories.requirements.md#pd18-the-acceptance-runs-use-open-source-repositories) and use two real changes from the same application. [The procedure port](https://github.com/thehyve/transmart-batch/pull/1) moves clinical data loading into a Spring Batch job. [The control](https://github.com/thehyve/transmart-batch/pull/2) changes how Spring scopes its beans and needs no other repository.

Both pull requests have merged. Since `--pr` requires an open pull request, check the titles and descriptions separately and review the complete changes read-only with `--from` and `--to` at the following revisions. Confirm that the changed paths match GitHub and that none of the usual inputs identifies the source of the procedure. The port mentions `transmart-data` in a comment about Spring Batch tables. That comment gives no location for the procedure.

| Change | From | To |
|---|---|---|
| Port | `52e9cbb5dedec4648b2918f5f990b227d6394b58` | `2654223622f6006062110e9a54ed7b30711f79b6` |
| Control | `9a54099d90ee0087c2fe0f962ac46a2a55416dbf` | `a23dda745d0dae63d384c1782b0360ae236f7d2a` |

Use the team's [I2B2_LOAD_CLINICAL_DATA procedure](https://github.com/thehyve/tranSMART-ETL/blob/6cbd8d9c53fe6fab1e9eb5623ed4d37c3818d846/Oracle/I2B2_LOAD_CLINICAL_DATA.sql) from before the port as the comparison source. Prepare a separate guidelines repository with several policies. A nested document selected by its front matter must identify `github.com/thehyve/tranSMART-ETL` and that commit. Keep the guidelines out of `related.repositories`. Run each change with and without context, keeping the runtime, models, target permissions and clone conditions the same within each pair. Check the quote, the resolved target commit and the later worker's comparison. Include a separate prepared case permitting both an obsolete copy and the original to test the namer's judgment.

Exercise a real context read on Claude Code and Codex. Record the policy setup, results, source of each commit, costs where available and any missing evidence in Verification. The original team's private port and control remain a separate follow-up to test its actual guidelines. Acceptance here depends on the public pair. Keep the private evidence outside this repository.

### T6: Check the distribution

Update the README and both skills for the settings, reporting and compatibility rules. Build the artifacts with `npm run build`. Run `npm run check`, `npm run test:contract` and `npm run verify` on the implementation. Record any failures and their resolution before completing Verification.

## Verification

### V1: Local repositories and scripted workers

Local Git tests recorded a default HEAD lookup and a fetch of the guidelines without a matching target permission. The checked answer selected the separately permitted target and rejected the guidelines as code. A separate case read one repository at two different commits under the two permissions. Tests covered local fallback, byte and count limits, invalid documents, repeated blobs, preview boundaries, evidence corruption, quote checks and suppression of a redundant permission request even when the permitted target could not be fetched.

The Claude Code and Codex adapters ran with scripted workers. Tests checked the indexed schema on retry, compared the complete namer prompts with and without an index, and found no index in the other workers' prompts. The report snapshots cover the full report's related section, brief gaps, JSON and pull request text in English and Korean. Tests also checked the writer's input, approval facts and the compact and shortest forms. These tests check what the workers receive and what the engine accepts. They do not measure a model's judgment.

### V2: Checkpoints and recovery

`npm run golden -- --output test/fixtures/checkpoints/schema-1-28` generated the next checkpoint. It includes both configuration versions, a successful and a failed preparation and the version 2 answer. Every earlier fixture opened and folded unchanged. Tests resumed versions 19 and 20 before naming with their earlier roles and recorded version 1 answers. All four replays used recorded policy provenance after removal of the policy store. Abandoning an interrupted launch removed the index and retained the evidence.

The local contract interrupted a pull request review after each of two preparations, while the namer ran and after it answered. It changed the operator setting, moved the branch and removed the stores before resuming. A recorded failure stayed a failure even after the repository became reachable. The run continued into fixes with the original evidence and one answer.

### V3: Failures found during implementation

The first golden generation tried to replace a field of a refined schema. The new schema now takes the original fields and applies the file-source check explicitly. An early test run had 24 failures and 5 cancellations. The registry, settings and report expectations needed the new versions, and tests constructing earlier runs needed to omit the new field. A later replay check caught normalization of Unicode separators in an ordinary quote. That normalization was initially limited to policy quotes. Following the author's [literal-quotation decision](2026-12-12-literal-related-quotes.md), `selectionWords` now normalizes line breaks and Unicode separators and renders every source quotation as a code span.

Focused tests also needed a complete blocker record, a finding long enough to exercise the shortest pull request form, normalization of the per-attempt scratch directory in prompt comparisons and a run configured for the current writer. Those cases passed after correcting the test inputs. The new fixture contains the same intentional CRLF evidence as its predecessor. Git flags that carriage return in its default whitespace check. The check with `core.whitespace=cr-at-eol` passed, as did the default check outside the generated evidence.

### V4: Initial local checks and distribution

`npm run check` passed lint and type checking. Of 4,620 tests in 712 suites, 4,607 passed and 13 Windows-specific tests were skipped. There were no failures or cancellations. `npm run test:contract` passed all 173 tests in 11 suites, including the 13 interruptions at the four new stop points. `npm run build` generated both distributions. `npm run verify` matched all 47 Claude Code files and 51 Codex files byte for byte.

### V5: Real runs outstanding at the first local check

At the first local check, T5 still required a review and fix pass on the implementation pull request, paired reviews of the public procedure port and control with and without guidelines, a separate choice between the obsolete copy and the original, and real context reads on Claude Code and Codex. The local checks provided no real review run IDs, usage figures or measurements of M1 to M3. The private team's follow-up remains separate.

### V6: Local follow-up after review

A regression test reproduced the missing Markdown protection around `docs/__guidelines__` in the gap text. All 31 focused tests passed after the repair, including checks of the brief, full report, writer input, English and Korean pull request text and the unformatted repository value in JSON. Two more tests reproduced a backtick in a file path that could change a checked quotation. The [literal quotation checks](2026-12-12-literal-related-quotes.md#verification) passed with separate code spans, including the previously canceled replay tests.

Four assertions caught index instructions in the shared namer and an incorrect historical prompt in the resume tests. The earlier test reconstructed fragments by removing selected sentences. After the short-name rule changed, this left newer wording in both historical runs. The tests now restore the three original fragments from `test/fixtures/roles/pre-context-namer`. The assembled namer matched the pre-change SHA-256 `87f9554e7588c009219c01e2f682e5d844c0fcc9f4baef67c014398bd9f7edfa`. Configurations 19 and 20 resumed with that role and wrote version 1 answers.

All 198 focused role, task, run and replay tests passed. The complete prompts with an empty list and with only failed preparations agreed after substitution of the scratch directory. Only the indexed task identified the document repository as the source of the host and any missing owner. Both plugins contained the same 23 assembled roles as the updated sources.

The follow-up `npm run check` passed lint and type checking. Of 4,668 tests in 715 suites, 4,655 passed and 13 Windows-specific tests were skipped. There were no failures or cancellations. `npm run test:contract` passed all 173 tests in 11 suites. `npm run build` rebuilt both plugins and `npm run verify` matched all 47 Claude Code files and 51 Codex files. No golden checkpoint changed. These local results leave T5 and its measurements to the separate real-run record.
