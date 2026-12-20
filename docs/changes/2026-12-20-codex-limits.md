# Change Proposal: A limit of Codex blocks the run

## Summary

deep-review reviews a change with workers. A worker is one session of a model that does one task of the review. On Claude Code, a worker can stop because the provider of the model says that a limit of the account is reached. The engine then blocks the run at once, and the same command resumes the run after the reset ([R14 of resumable runs](2026-10-18-resumable-runs.requirements.md#r14-a-usage-limit-of-the-provider-blocks-the-run-and-the-same-command-resumes-it)).

On Codex, the engine does not know the words of a limit. It reads a limit as a fault of the worker. Real runs showed 2 limits of Codex: the usage limit of the plan ([#170](https://github.com/josephjang/deep-review/issues/170)) and the HTTP status 429 ([#98](https://github.com/josephjang/deep-review/issues/98)). Each time, the run used the 2 attempts of a unit in less than 30 seconds. Then the run lost the work of that unit, or a person had to run the command again.

This change reads these 2 limits of Codex as limits of the provider. The run then blocks at once, as on Claude Code, and the same command resumes it. The change uses the path that R14 of resumable runs built. It adds no event and does not change the ledger. It amends R14 of resumable runs. The section "Terms" near the end defines the terms of this document.

## Problem

### The usage limit of the plan settles a fix pass as not attempted

Run `4d4382e8` reviewed pull request #169 with Codex CLI 0.178.0 on Linux on 2026-12-17. Its read-only review completed. 20 minutes later, its fix pass started 3 fixers at the same time, one for each of the clusters `c1-1`, `c2-1` and `c3-1`. Each fixer ran 4 to 7 commands in about 25 seconds. Then Codex ended the turn of each fixer with this message. Codex writes the apostrophe as U+2019.

```text
You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at Dec 19th, 2026 2:02 PM.
```

The engine read each message as a fault of the unit, and it launched each unit a second time. Each second attempt failed about 2 seconds after it started, with the same message. Its stream has only 4 events: `thread.started`, `turn.started`, `error` and `turn.failed`. The engine then recorded the 3 clusters as not attempted, finished the fix pass as degraded, and completed the run.

`status --run 4d4382e8` says `complete`, with `Fix pass: c1-1 not attempted, c2-1 not attempted, c3-1 not attempted`. The limit gives its reset, but no command continues the run after the reset. `review --fix` on the same change starts a new review, because the run already has its fix pass. The review had used 4,068,547 input tokens.

### A 429 drops the explanation of the review

The acceptance runs of the review on a pull request (pull request #96) included a review in Korean of a copy of click. It ran on Windows with Codex CLI 0.160.0 and a ChatGPT login ([the verification of that design](2026-11-01-review-on-the-pull-request.design.md)). In 2 of its runs, 5 units failed twice each with this message:

```text
exceeded retry limit, last status: 429 Too Many Requests
```

Each attempt failed about 2 seconds after it started. The triage, the deduplication and the sweep block a run when they fail twice. Thus the run blocked, and a person ran the command again. The writer degrades when it fails twice. Thus the writer settled the explanation with all 7 parts dropped, and no command gets that explanation back.

This limit is not the usage limit of the plan. In each session of the first run, the weekly window of the account was at 7 to 8 percent. Codex gave no reset. A prompt of one line passed one minute after each failure. The failed phases passed when the run resumed, 45 to 90 minutes later.

The fourth run used `--concurrency 2`, half the default, and it still met the 429 twice. The author keeps the session logs of Codex outside the repository.

### Why the engine does this

The adapter of Claude Code knows the words of the limits of Claude Code, in `src/runtime/claude-limits.ts`. For such words, it returns a result of the kind `limit`. The launcher records this result as a failure with the cause `limit`. The planner then blocks the phase at the first such failure, and no unit degrades (`workerFailedBlocker` and the branch `limited` in `src/review/steps.ts`). The adapter of Codex, in `src/runtime/codex.ts`, knows no such words. It returns each `turn.failed` event as an ordinary failure.

Resumable runs left this out on purpose. Its non-goal says: "A failure of the network and the limits of Codex get no recovery here". Its PD2 says that the limits of Codex wait for a run, as principle 11 asks. The runs above are those runs.

## Goals

A worker of Codex can stop at one of the 2 limits above. Then its unit keeps its attempts and does not degrade. The run blocks at once and names the limit. The same command resumes the run and does again only the work that the limit stopped. This is true in each phase that launches a worker.

## Non-goals

### NG1: No recovery of a run that already settled its fix pass

Run `4d4382e8` stays complete, with its 3 clusters not attempted. Its ledger records each failure with the fault `unit`. The ledger is append-only, so this change does not rewrite those records. A recovery needs a new event that corrects the fault. It also needs a new path that opens a complete run again, as R11 of resumable runs does for the run budget.

This change is for the runs after it. The operator of such a run starts a new review of the change.

### NG2: No wait inside the run

The engine does not wait and try again after a 429. D6 gives the reason.

### NG3: No other failure of Codex

The change reads the usage limit by its words and a 429 by its status. It does not read a failure of the network or another message of Codex. Principle 11 builds recovery only for a failure that a run showed. When a run shows a new message of a limit, a later change can add it.

### NG4: No time of the reset as a value

The engine keeps the reset as the text that Codex gives. It does not change the text into a time, and it does not start the command at that time. R14 of resumable runs does the same for Claude Code.

### NG5: No change to the replays

A replay of a recorded run launches workers too. A replay that meets a limit of Codex counts the sample as it counts a sample with a limit of Claude Code before this change.

## Requirements

### R1: The usage limit of the plan is a limit of the provider

The adapter of Codex reads the message of the first `turn.failed` event in the stream of a worker. When the message contains the words "You've hit your usage limit", the adapter returns a result of the kind `limit`. The apostrophe can be U+2019 or U+0027, and the case of the letters does not matter.

The reset is the text after "try again at", up to the end of its sentence. The sentence ends at the end of a line, or at a ".", "!" or "?" that ends the message or that a capital letter follows. A period that a lowercase letter or a digit follows, as in "Dec. 19th" or "2:02 a.m. tomorrow", stays in the reset. For run `4d4382e8`, the reset is "Dec 19th, 2026 2:02 PM". When the message does not contain "try again at", the result has no reset.

The text of the result has the form of the text for Claude Code. For run `4d4382e8`, it is this text:

```text
Codex reported a usage limit of the provider, which resets Dec 19th, 2026 2:02 PM: You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at Dec 19th, 2026 2:02 PM.
```

With no reset, the text has no clause "which resets".

### R2: A 429 is a limit of the provider

The message of the first `turn.failed` event can contain the words "429 Too Many Requests", in any case of the letters. Then the adapter returns a result of the kind `limit`, with no reset. For the runs of #98, the text of the result is this text:

```text
Codex reported a rate limit of the provider: exceeded retry limit, last status: 429 Too Many Requests
```

When a message contains the words of R1 and the words of R2, R1 applies.

### R3: The run blocks at once, and the same command resumes it

A result of the kind `limit` from Codex takes the path of R14 of resumable runs, and that path does not change. The ledger records the failure as `attempt.failed@7` with the fault `limit`. The planner blocks the phase with `worker-failed` when the workers in flight end. No unit degrades because of the limit. A fixer keeps the edits of its failed attempt, as before this change.

The next start of the phase gives each unit 2 new attempts. Thus the same command resumes the run. The report and `status` name the block, as R15 of resumable runs says.

For run `4d4382e8`, `review --fix` then exits with code 2 and ends its stderr with these 2 lines:

```text
blocked in fixes (worker-failed): the fixer worker for fixes:c1-1 stopped at a limit of the provider: 1 attempt did not complete: failed: Codex reported a usage limit of the provider, which resets Dec 19th, 2026 2:02 PM: You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at Dec 19th, 2026 2:02 PM.
action: run the command again, which gives the failed worker two fresh attempts, or abandon the run
```

### R4: The words of a block name a limit of the provider

A block for a limit says "a limit of the provider", and not "the provider's usage limit". This is true for both runtimes. The detail of the blocker starts with "the `<role>` worker for `<unit>` stopped at a limit of the provider:". The report and `status` give a line for each block that the run resumed after. That line starts with "Limit of the provider:", and not with "Usage limit:".

A ledger keeps the detail of each blocker that it already records. The report shows such a detail with its recorded words.

The implementation also rewrites each comment of the code that says "the provider's usage limit" or "the provider's usage or session limit" for this path. AGENTS.md asks that comments stay true, and these words are false for a 429. At the base of this proposal, these comments are at these lines:

- `src/review/steps.ts`: 362, 409, 606, 753 and 760
- `src/checkpoint/review-fold.ts`: 155, 322 and 783
- `src/checkpoint/events.ts`: 2008
- `src/review/event-versions.ts`: 53
- `src/review/report.ts`: 298
- `src/review/phases.ts`: 878
- `src/review/vocabulary.ts`: 244
- `src/runtime/launcher.ts`: 485
- `src/runtime/adapter.ts`: 207.

The comment at line 364 of `src/runtime/claude.ts` is about Claude Code alone, so it does not change.

### R5: The 2 skills say how a blocked run resumes

Step 7 of each skill, for Claude Code and for Codex, contains these 2 sentences: "A run that a limit of the provider blocked resumes with the same command after the reset that its blocker names. When the blocker names no reset, the same command resumes it later." It also contains a third sentence, for the one command that does not resume its own run: "When that command was `answer`, run the review command of step 3 instead, since `answer` refuses a blocked run." A limit can block an answer pass, and `answer` refuses a run that is blocked (`whyNotComplete` in `src/review/answer.ts`), so the review command resumes that pass. Step 7 is the step for the exit code 2, in which the skill shows the blocker and its action. The 2 sentences replace the sentence about a usage limit in step 3 of the Claude Code skill. Before this change, the Codex skill had no sentence about a limit.

The sentences go in step 7, and not in step 3, because of the size of the Codex skill. Step 3 of the Codex skill is in `references/review.md`, which has 7,895 bytes. The test of the skills fails a reference file of more than 8,000 bytes, and the 2 sentences add about 190 bytes. Step 7 of the Codex skill is in its `SKILL.md`, which has 3,450 bytes of its limit of 7,000.

The implementation changes the Claude Code skill in 2 commits, as AGENTS.md asks. The first commit moves the sentence about a usage limit from step 3 to step 7, with no change to its words. The second commit changes its words and adds the sentences to the Codex skill.

### R6: The README names the limits of both runtimes

The section "Resuming after a stop" of the README names the limits of both runtimes. Its sentence about Claude Code becomes these 3 sentences: "A worker that meets a limit of the provider blocks the phase at once. On Claude Code, this is a usage or session limit, and on Codex the usage limit of the plan or the HTTP status 429. The block names the reset when the provider gives one, and the same command after the reset resumes the run with no unit degraded."

## How R14 of resumable runs reads after this change

This change amends R14 of resumable runs. The old text stays in that document as it is written, because a proposal is a record. The commits of this proposal add a dated note "Revised 2026-12-20" below 3 items of that document: R14, R17 and the non-goal "Limits of the environment that no run showed". They add the same note below 2 parts of its design, the table of the lines of R15 and the section on the skills (R17). Each note points to this document.

This is how [the proposal for commit series integrity](2026-10-09-commit-series-integrity.requirements.md) amended items of the fix pass. The note is "Revised" and not "Superseded", because this change extends each item and does not replace it. The non-goal also stays in part: a failure of the network still gets no recovery.

After this change, R14 reads as follows:

> ### R14: A limit of the provider blocks the run, and the same command resumes it
>
> A worker can fail because the provider says that a limit of the account is reached. On Claude Code, this is a usage limit or a session limit. On Codex, this is the usage limit of the plan or the HTTP status 429. The engine then records the failure as a limit of the provider, not as a fault of the unit. The phase blocks at once with `worker-failed`. The detail names the limit, and the time of its reset when the provider gives one.
>
> No unit degrades because of the limit, and each unit keeps its attempts. The same command, run after the reset, resumes the run. When the provider gives no reset, the same command resumes the run later. This applies to the words that Claude Code uses for its limits. It also applies to the words of Codex that R1 and R2 of the proposal for the limits of Codex name.

R17 of resumable runs changes too. The sentence about a limit is now a line of both skills, in step 7 (R5). The sentence about the run budget stays a line of the Claude Code skill only, because Codex reports no cost.

## Metrics

### M1: Limits of Codex read as a fault of the unit

A failure with the fault `limit` never makes a unit degrade (`interrupted`, `degradesOnNextFailure` and `exhaustedOutcome` in `src/review/steps.ts`). Thus the metric counts the limits that the adapter did not read: failures with the fault `unit` whose reason names a limit of Codex. RK1 names how this can happen: Codex changes its words.

Baseline: in run `4d4382e8`, the ledger records 3 units as not attempted, and the reason of each contains "usage limit". In the first run in Korean of #96, the writer dropped the 7 parts of the explanation, and the reason contains "429". Target: 0 such records in the runs on Codex after this change.

Measure: the ledger of each run on Codex has records of the units that degraded or were not attempted. Count each such record whose reason contains "usage limit" or "429". Also count each block with `worker-failed` that says "failed twice" and whose detail contains these words. The match ignores the case of the letters. A person reads each match, because these words can also come from another failure.

## Decisions

### D1: Use the result kind `limit` and the path of R14

The launcher, the ledger and the planner already handle a result of the kind `limit` from each runtime. Before this change, only the adapter of Claude Code returns one. Thus this change adds the words of Codex to the adapter of Codex, and it changes nothing after the adapter. It adds no event kind, no version of an event and no field. The golden test of the ledger does not change.

The proposal rejects a new result kind or a new fault for a rate limit. The planner treats both limits in the same way, so a second kind adds a record but no behavior. The words of Codex go in one list in a new file beside the adapter, `src/runtime/codex-limits.ts`. The words of Claude Code are in `src/runtime/claude-limits.ts` in the same way.

### D2: Read only the message of `turn.failed`

The adapter reads a limit only in the message of the first `turn.failed` event. It does not read an `error` event alone, stderr, or the session log of Codex. Codex also writes an `error` event before a turn that completes, for example when it connects to the stream again. The engine judges a turn that completed by its answer, as before this change. The session log of Codex is not part of the record of the worker, and the engine does not keep it as evidence. In the 6 recorded streams of run `4d4382e8`, the `turn.failed` event has the full message.

The new rule takes the place of the present rule for a `turn.failed` event, at the same place in the order of the rules. A stream that is not valid events, a shell that Codex refused and a wrong thread still fail the worker first, as before this change.

### D3: Read a 429 by its status

The adapter reads a 429 by the words "429 Too Many Requests", and not by the full sentence "exceeded retry limit, last status: ...". These words are the HTTP status that the provider sent. Codex can put the same status in another sentence. The status is the fact that the runs showed: the provider refused the requests for a short time. The adapter reads the usage limit by its first words, "You've hit your usage limit". The rest of the message names a web page and a time, and these can change.

### D4: Keep the reset as text

Codex gives the reset as a local time of the machine, with no time zone, such as "Dec 19th, 2026 2:02 PM". The engine keeps this text as Codex gives it, as it does for Claude Code. A person reads it in the blocker. A change of this text into a time needs rules for each format of Codex, and no part of the engine uses such a time.

### D5: One term for both limits in the words of a block

Before this change, a block said "the provider's usage limit", because only the usage limit of Claude Code got to it. A 429 is not a usage limit of the plan, as the evidence of #98 shows. Thus the words of a block say "a limit of the provider", for both runtimes. The text of the adapter says which limit it is: "a usage limit" or "a rate limit".

The proposal rejects the old words for a 429, because they say something false, against R1 of resumable runs. The cost is a change to the words for Claude Code too, and to the tests that pin them.

### D6: Rejected: wait and try again inside the run after a 429

#98 proposed a wait before the block, with a pause that grows, because a 429 clears in minutes. The author rejected it on 2026-12-20. It needs a new mechanism: a pause between attempts that grows, and a limit to the number of pauses. It needs settings for the pause and for the number, and tests for each. And the run holds its terminal, or its job in CI, while it waits. PD14 of resumable runs also rejected a wait in the engine until the reset (principle 7). The same command after the block does the same work, and a person or a scheduler chooses the time.

### D7: Rejected: read each `turn.failed` as a limit

A turn can also fail for a reason of the worker or of the model. If the adapter reads such a failure as a limit, the run blocks each time. The second attempt of the unit then does not run, although it can pass. This change keeps the rule of the role for a unit that fails twice for a reason of its own, as before this change.

### D8: The Codex skill gets the sentence about a limit

R17 of resumable runs kept the sentence about a usage limit out of the Codex skill. The reason was that the engine did not handle the limits of Codex. After this change, the engine handles 2 of them, so that reason is gone. The 2 skills are one text, except the lines that are different for each runtime. Thus the sentence about a limit becomes a line of both skills, in step 7 (R5). The sentence about the run budget stays in step 3 of the Claude Code skill only, because Codex reports no cost.

### D9: Rejected: a lower concurrency on Codex

The fourth run of #96 in Korean used `--concurrency 2`, half the default. Its triage and the deduplication of its sweep still met the 429. A lower concurrency also makes each run longer, and it does not help with the usage limit of the plan.

## Against the vision note

This section reads the proposal against [the vision note](../2026-11-05-vision.md).

### V1: Principle 11, recovery without a person

This is the main principle of the change. Principle 11 builds recovery when a real run shows the need, and not before. Resumable runs kept the limits of Codex out until a run showed them (its PD2). Run `4d4382e8` and the runs of #96 in Korean are those runs. The change builds for Codex the recovery that R14 built for Claude Code. It reads only the 2 limits that these runs showed (NG3).

The recovery is the same command after the block, as for Claude Code. A person or a scheduler runs it. The block names the reset when Codex gives one, so the person knows when to run the command.

The change also goes against principle 11 in one part. Principle 11 says that "A run that stops and waits for a hand puts a person back in the loop". It also says that deep-review learns to clear such a blocker alone. For the writer and the other roles that degrade, a run that completed now waits for a command. This is the decision of the author on 2026-12-20, and this proposal does not open it again. V2 gives its reason.

### V2: Principle 7, nothing waits for a person

Before this change, a limit of Codex did not stop the run when it met a role that degrades. The run completed with less coverage, such as an explanation with all its parts dropped. After this change, the run blocks and waits for the same command. Thus, for such a role, this change departs from the first sentence of principle 7: "A run completes when no person is present".

The reason: a temporary limit, and not the change, caused that gap, and before this change no command removed it. After this change, the same command after the limit removes it. PD14 of resumable runs made the same choice for Claude Code. The block names its action, so a scheduler can run the command, and no decision of a person is necessary.

### V3: Principle 1, evidence, not trust

The text of each block keeps the words of Codex as Codex gives them. The stdout of each worker stays in the evidence store, as before this change. The words of the engine say "a limit of the provider" for a 429, and not "a usage limit" (D5). Thus the report says nothing false about the limit.

### V4: Principle 8, say what was not examined

A limit of Codex no longer leaves a gap in the review. Examples of such a gap are an angle that did not run, a group that no verifier examined and a dropped part. The report and `status` name each block for a limit that the run resumed after (R15 of resumable runs).

### V5: Principle 12, a real run is the gate

The change departs from this principle. A real run cannot meet a limit of the provider on demand. The usage limit needs the whole allowance of the plan, and the 429 came only after heavy use. Thus the acceptance runs use the recorded streams of real runs (A1). They also use a real Codex CLI with a local server in place of the provider (A2). The next real run on Codex that meets a limit is the last part of the acceptance (A3).

## Risks

### RK1: Codex can change its words

If Codex changes the words of R1 or R2, the adapter reads the failure as a fault of the worker again, as before this change. The tests pin the words of the recorded runs, and a changed word is easy to see in the log of a run. R14 of resumable runs accepts the same risk for Claude Code.

### RK2: A 429 that does not clear

If the provider answers 429 for a long time, each new run of the command blocks again. Each such run costs one short launch for each unit that it starts, because the block comes at the first failure.

A 429 can also never clear for one unit. An example is a request that is larger than a limit of tokens for each minute. Codex can try such a request again and then report the same message as in #98. Then each new run of the command blocks again at that unit, and the run cannot go past it. The only exit is `abandon`, which closes the run. A run that blocks before its report then has no report, and a new review pays again for its work.

Before this change, a role that degrades lost such a unit, and the run completed. The proposal accepts this cost. It is the cost of the decision of the author to block at a 429, and not to wait or to degrade (D6). A person who sees the same unit block again, after the limit had time to clear, abandons the run and starts a new review.

### RK3: A run with no person present stops more often

A run in CI, or in the loop of an agent, now blocks at a limit of Codex in each phase. Before this change, such a run completed when the limit met a role that degrades. Then a person or a scheduler must run the command again. The proposal accepts this, as V2 says.

### RK4: The session that runs the Codex skill can meet the same limit

The Codex skill runs the engine from a session of Codex, often with the same account as the workers. The usage limit can then stop that session too, and the person sees no message of the skill. When the turn of that session ends, `codex exec` stops the engine (step 3 of the Codex skill). If the engine did not record the block before that, the run is stopped and stays active. `status` then shows an active run, and the same command resumes it.

### RK5: The reset has no time zone

Codex gives the reset in the local time of the machine that runs Codex, with no time zone. A person who reads the blocker on another machine can read the wrong hour. The proposal accepts this, because a person usually reads the blocker on the machine of the run.

### RK6: A provider of the operator that answers 429

An operator can give Codex another provider, with `defaultRuntimes({ codex: { provider } })`. A 429 of that provider is a limit of the provider too, and the run blocks. The proposal accepts this. The run loses no unit, and the same command tries again. A 429 of that provider that never clears for one unit is the case of RK2, and its only exit is `abandon`.

## Test strategy

### T1: Tests of the words of Codex

A test file beside the test of the words of Claude Code pins the words of Codex. These messages give a limit:

- the message of run `4d4382e8` with U+2019, with the reset "Dec 19th, 2026 2:02 PM"
- the same message with U+0027, and the same message in capital letters, with the same reset
- a message of the usage limit without "try again at", with no reset
- the message of #98, with no reset.

These messages give no limit: "quota", "Quota exceeded. Check your plan and billing details.", "stream disconnected before completion", "500 Internal Server Error" and an empty message. The message about the quota is a message of Codex that no run of this proposal showed, so it pins NG3.

### T2: Tests of the adapter of Codex

The decoder reads the 4 events of a second attempt of run `4d4382e8` as a limit, with the text of R1. It also reads a stream that has completed commands before the `error` and `turn.failed` events, as in the first attempts of that run. A stream with the message of #98 gives the text of R2. That stream has the shape of the streams of run `4d4382e8`, because no stream of a 429 was recorded (OQ1). An `error` event with the words of R2, before a turn that completes with an answer, keeps the answer. The tests of a failed turn with other words do not change.

Two more cases pin the order of the rules of D2. In the first, Codex refused a command, no command ran, and then the turn failed with the words of R1. The worker still fails as a worker whose shell Codex refused, by the check of refused commands in `decodeCodex`. In the second, an `error` event has the words of R1, and no `turn.failed` event follows. The worker stays a fault of the unit, by the check of one completed turn in `decodeCodex`.

### T3: Runs on the fake Codex

The fake runtime gets the step `limit` for Codex too. It prints an `error` event and a `turn.failed` event with the words, and it exits with code 1, as Codex did. These tests repeat on the fake Codex the tests of R14 on the fake Claude Code.

A fix run on the fake Codex has a fixer that edits a file and then meets the usage limit. The phase `fixes` blocks at once with `worker-failed`, no unit degrades, and the edits of the fixer stay. The same command then finishes the run.

A read-only run of a pull request on the fake Codex has a writer that meets the 429. The phase `explanation` blocks, and the same command records the explanation with no part dropped.

### T4: Tests of the words of a block

The tests of the blocker, of the report and of `status` check the words of R4. The tests of Claude Code that pin the old words change with R4. The test of the skills checks the sentences of R5 in step 7 of both skills. It also checks that step 3 of the Claude Code skill no longer has the sentence about a usage limit. It no longer checks that the Codex skill names no limit, but it still checks that the Codex skill does not name the run budget. The test that each reference file of the Codex skill has at most 8,000 bytes does not change, and it passes.

### T5: The ledger and the contract test

The golden test passes with no new fixture, because the change adds no event kind and does not change the ledger. AGENTS.md asks for `npm run test:contract` before a commit that changes how the engine stops, resumes, launches a child or appends to the ledger. The code of the engine for these steps does not change: the change alters what one adapter returns, and the planner already handles that result.

But T3 edits `test/helpers/fake-runtime.ts`. The helper of the contract test, `test/helpers/resume-contract.ts`, imports it, and `test/review/resumable-runs.contract.ts` uses that helper. Thus the implementation runs `npm run test:contract` once before the commit that edits the fake runtime. CI also runs it on the pull request on the 3 systems.

## Acceptance runs

### A1: The recorded streams of run `4d4382e8`

The author keeps the checkpoint of run `4d4382e8` outside the repository. Its evidence store has the stdout of the 6 failed attempts. A script outside the repository reads each stdout through the adapter of Codex. Each stdout gives a result of the kind `limit` with the reset "Dec 19th, 2026 2:02 PM". The record gives the hash of each stdout and its result. This costs nothing.

### A2: A real Codex CLI with a local server

The proposal for the isolation of Codex workers measured Codex with a local server in place of the provider. The same method can make a real Codex CLI meet a 429 at no cost: the server answers each request with the status 429. A review on Codex then runs with `runtimes.codex.args`, which point Codex to the server.

Expected: the survey blocks at once with `worker-failed`, and its failure has the fault `limit`. `status` names the block, and a second run of the command launches the surveyor again with 2 attempts. The record gives the version of Codex and the message that it printed. If Codex does not accept these settings, the record says so, and A1 and the tests are the evidence.

### A3: The next real run that meets a limit

A limit of the provider cannot be made on demand (V5). A later real run on Codex can meet the usage limit or a 429. Then the record gives the run, its blocker and the command that resumed it. Until then, A3 stays open, and the section "Verification" says so.

## Open questions

### OQ1: Do the streams of the 429 still exist?

The runs of #96 in Korean that met the 429 ran on Windows. No ledger that the author searched on Linux has that message.

Answered on 2026-12-20: no recorded stream of a 429 exists. Only the design of the review on a pull request quotes the message. Thus T2 puts the message of #98 in a stream with the shape that run `4d4382e8` recorded. A2 gives a real stream of a 429 from a current Codex.

## Terms

This document uses the terms of the vision note, such as run, finding, fixer, blocker and ledger ([its section "Terms"](../2026-11-05-vision.md#terms)).

- **Worker**: one session of a model that does one task of a review.
- **Unit**: one task of a phase that a worker does, such as one cluster of the fixes or the explanation. A unit has 2 attempts.
- **Degrade**: what the engine records for a unit of some roles after 2 failed attempts. The run goes on without the work of that unit.
- **Block**: the stop of a run before its report, with a blocker that names the action.
- **Provider**: the service that runs the model for the runtime, such as Anthropic for Claude Code or OpenAI for Codex.
- **Limit of the provider**: a limit that the provider puts on the account. It stops each worker until it clears. In the recorded runs, a retry after 2 seconds did not pass it.
- **Usage limit of the plan**: the limit of Codex that the message "You've hit your usage limit" names. It gives the time of its reset.
- **429**: the HTTP status "429 Too Many Requests". In the runs of #98, it came after heavy use and cleared in minutes. It gives no reset.
- **Reset**: the time at which the provider says the limit ends, as the text of the provider gives it.
- **Adapter**: the part of the engine that starts the workers of one runtime and reads what they print.
- **`turn.failed`**: the event that Codex prints in its stream when the turn of a worker ends with an error.
- **The same command**: the command that started the run, run again. It resumes an active run from its ledger.

## Verification

The checks and the acceptance runs ran on Linux on 2026-12-20. This section names each commit by its subject.

### T1: Tests of the words of Codex

The commit "feat(runtime): read the usage limit and the 429 of Codex as a limit" added `test/runtime/codex-limits.test.ts`. It reads the message of run `4d4382e8` with U+2019, with U+0027 and in capital letters, each with the same reset. It reads a message of the usage limit with no "try again at", and the message of #98, each with no reset.

The test also makes sure that the reset ends at the end of its sentence. A message with the words of R1 and R2 gives the usage limit. "quota", "Quota exceeded. Check your plan and billing details.", "stream disconnected before completion", "500 Internal Server Error" and an empty message give no limit.

The commit "fix(runtime): end the reset of a Codex limit at the end of its sentence" added cases in which a period that abbreviates, as in "Dec. 19th" and "2:02 a.m. tomorrow", stays in the reset, and a "!" or a "?" ends it. The commit "fix(runtime): read a 429 of Codex in any case" added a 429 in lowercase letters, which gives a rate limit.

### T2: Tests of the adapter of Codex

The same commit added the suite "a limit of the provider" to `test/runtime/codex.test.ts`. Its first test decodes the stdout of the second attempt of `fixes:c3-1` of run `4d4382e8`, byte for byte, as the usage limit with its reset. A test decodes a stream with completed commands before the limit, as in the first attempts of that run, and keeps the runs. A test decodes the message of #98 as a rate limit with no reset. A test keeps the answer of a turn that completes after an `error` event with the words of R2. The tests of a failed turn with the message "quota" did not change.

Two tests pin the order of the rules of D2. A worker whose shell Codex refused, with no command that ran, still fails by the check of refused commands. An `error` event with the words of R1 and no `turn.failed` event still fails the worker as a turn that did not complete.

### T3: Runs on the fake Codex

The commit "test(review): block at a limit of the provider on the fake Codex" gave the fake Codex the step `limit` and added 2 runs. In the run of `test/review/fix-pass.test.ts`, a fixer edits a file, runs a command and meets the usage limit. The phase `fixes` blocks at once with `worker-failed`. The ledger records `attempt.failed@7` with the fault `limit`, no unit degrades, and the edits stay. The same command finishes the run, and `status` names the block on a line with "Limit of the provider:".

In the run of `test/review/pull-request-explanation.test.ts`, the writer of a read-only run of a pull request meets the 429. The phase `explanation` blocks before the report, and the ledger records no explanation. The same command records the explanation with no part dropped, in attempt 2 of the phase.

### T4: Tests of the words of a block

The commit "fix(review): name a limit of the provider in the words of a block" made the tests of the blocker check R4. It also made the tests of the report and of `status` check R4. One test of the planner blocks on a 429 of Codex. The test of the report and of `status` keeps one detail with the words of an older engine, and the report shows those words. The commit also rewrote the comments that R4 lists, and 2 more comments in `src/checkpoint/review-fold.ts` and `src/checkpoint/events.ts`. The old words of these 2 comments were on 2 lines, so the list of R4 did not have them.

The commit "refactor(skill): move the sentence about a usage limit to step 7" moved the sentence with no change to its words. The commit "feat(skill): say in both skills how a run a limit blocked resumes" changed its words and added it to the Codex skill. The test of the skills checks the sentences of R5 in step 7 of both skills, the sentence for a blocked answer pass among them. It checks that step 3 of the Claude Code skill has no sentence about a limit. It still checks that the Codex skill does not name the run budget. The Codex `SKILL.md` has 3,758 bytes, and `references/review.md` did not change.

The commit "docs(readme): name the limits of both runtimes that block a run" made the change of R6. The README also points to this document.

### T5: The ledger and the contract test

The golden test passed with no new fixture, with all its 237 tests. `npm run test:contract` ran 2 times before the commit that edited the fake runtime. In the first run, 171 of 173 tests passed. The 2 failures were `spawn ETXTBSY` of `/usr/bin/node`, because the system upgraded Node.js from 26.15.0 to 26.15.1 in that run. In the second run, all 173 tests passed. At the head of the series, all 173 tests passed again.

### The checks at the head

`npm run check` passed lint and typecheck at the head of the series before the review of the pull request. Of 4,965 tests, 4,952 passed, 13 were skipped and none failed. `npm run verify` matched all 47 files of the Claude Code plugin and all 51 files of the Codex plugin. Each commit of the series passed typecheck and lint.

After the commits of the fix pass of the review (next section), `npm run check` passed again. Of 4,969 tests, 4,956 passed, 13 were skipped and none failed. `npm run verify` matched all 47 and all 51 files again. `npm run test:contract` passed all 173 tests, because a fix changed the fake Codex of the tests. Each commit of the series, the commits of the fix pass among them, passed typecheck and lint.

### The review of the pull request

deep-review reviewed the pull request on Claude Code, with the models opus and sonnet. The run had 16 findings: 9 to fix, 1 major and 8 minor, and 7 left as is. It asked the author no question. The review was posted on the pull request with 9 comments on lines, and a second `publish` posted nothing. The same run then continued into the fix pass. The checks of the repository passed before and after the fixes, and the run made 11 commits. The major finding was that the sentence of R5 was false for an answer pass, because `answer` refuses a blocked run. The fix added the third sentence of R5. The run spent 30.65 USD.

### A1: The recorded streams of run `4d4382e8`

A script outside the repository opened the ledger of run `4d4382e8` in read-only mode. It read the stdout of each of the 6 failed fixers from the evidence store, through the adapter of Codex of this series. The hash of each stdout matched the hash that the ledger records. Each stdout gave a result of the kind `limit` with the reset "Dec 19th, 2026 2:02 PM" and the text of R1. No model ran.

The table gives each stdout and its result.

| Unit | Attempt | Bytes | SHA-256 of the stdout | Result |
| --- | --- | --- | --- | --- |
| `fixes:c3-1` | 1 | 117,054 | `2bda45df16cfecf1e878d3b09fb32d64dd3cd6f42bc54e249798ff982c4cdf1d` | `limit` |
| `fixes:c2-1` | 1 | 157,037 | `88365f59ff0138c589b6536949953e81ab94861e2e1738ffcb2405f15f8250fa` | `limit` |
| `fixes:c1-1` | 1 | 66,289 | `1339b5578108ad2ae52cf21438818dfbf2a615f0217a72dd108ef4a075f41533` | `limit` |
| `fixes:c3-1` | 2 | 449 | `c120e09a7c0d4357fbed70142bcbc86159dedc003283243281dc4f375cb6af53` | `limit` |
| `fixes:c2-1` | 2 | 449 | `8c65691e41041d1d1caacd4ebfb15bceafe15e39092ddbbd256ebb5e702e6a26` | `limit` |
| `fixes:c1-1` | 2 | 449 | `8c18d049cc0b28514e6182855f4883949e1ba894c3d2d292a22381be349d9229` | `limit` |

### A2: A real Codex CLI with a local server

A local server answered each request with the status 429. Codex ran with an empty `CODEX_HOME`, so it had no login, and no request of it cost money. First, `codex exec` of Codex CLI 0.178.0 sent one request to the server. Codex then printed this message in its `error` event and in its `turn.failed` event:

```text
exceeded retry limit, last status: 429 Too Many Requests. Try again later. If this keeps happening, check your provider's rate limits.
```

This message is longer than the message of #98, but it contains the words "429 Too Many Requests". Thus the adapter reads it as a rate limit, as D3 expects.

Then the engine of this series ran `review --runtime codex --last-commit` from its sources, in a scratch repository. Its `--executable-arg` flags, which set `runtimes.codex.args`, pointed Codex to the server. The system had upgraded Codex CLI to 0.179.0 before this run, and Codex printed the same message. The command exited with code 2 after one request to the server. Its stderr ended with these 2 lines:

```text
blocked in survey (worker-failed): the surveyor worker for survey:survey stopped at a limit of the provider: 1 attempt did not complete: failed: Codex reported a rate limit of the provider: exceeded retry limit, last status: 429 Too Many Requests. Try again later. If this keeps happening, check your provider's rate limits.
action: run the command again, which gives the failed worker two fresh attempts, or abandon the run
```

The ledger recorded `attempt.failed@7` with the fault `limit`. `status` gave the blocker and the action. A second run of the same command started attempt 2 of the survey and launched the surveyor again with 2 new attempts. The server still answered 429, so the survey blocked again at the first failure, with "1 attempt did not complete". `status` then named the first block on a line that starts with "Stop: Limit of the provider: survey blocked at attempt 1, and the run resumed after it:".

### A3: The next real run that meets a limit

Open. No real run on Codex has met a limit after this change.
