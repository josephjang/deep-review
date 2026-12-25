# Technical Design: The review value of a finding

Product part: [2026-12-24-review-value-of-a-finding.requirements.md](2026-12-24-review-value-of-a-finding.requirements.md).

## Summary

The requirements add one worker, the valuer, to each run of a pull request. The valuer records 3 facts for each finding that the review asks about. Code reads the review value of a finding, `high` or `low`, from its severity and the 3 facts.

This design builds the change with these parts:

- a second unit in the phase `explanation`, with the role `valuer`
- 3 new kinds of event: `values.recorded`, `values.failed` and `value.judged`
- version 28 of `review.configured`, which says that a run has the valuer
- version 2 of `related.cited`, which permits a citation in a text of the valuer
- one function, `reviewValueOf`, that each reader of the review value uses
- a field in the block of a finding in the report, and version 12 of the JSON form
- a flag `--review-value` of `deep-review answer`
- 2 scripts, `value-of` and `replay-valuer`.

The design adds no phase and no setting. It changes no prompt and no task of a worker that exists. The terms of this document are those of the requirements.

## Non-Goals

### NG1: A phase of its own

The valuer is a unit of a phase that exists ([TD1](#td1-the-valuer-is-a-second-unit-of-the-phase-explanation)). A new phase changes each event that carries the name of a phase.

### NG2: A check of each basis

Code checks the quote of a statement, and it compares the part `check` of the action cost with the verdict. It does not check that the basis of the actionability or of the part `check` cites code that exists. The origin of a finding made the same decision for its basis ([TD6 of its design](2026-12-06-origin-of-a-finding.design.md#td6-the-basis-is-a-text-and-the-engine-checks-only-that-it-is-not-blank)).

### NG3: A format for labels in this repository

The measurements M1 and M2 of the requirements compare the review value with what people did. That data is outside this repository. The script `value-of` prints its data as JSON, and a program of the author compares it with the labels. This design adds no file format for such labels, and it does not change `src/replay/labels.ts`, which holds labels for the verifier.

## Context

This section says what the engine has before this change. It describes the code of `main` at the commit "feat(review): give the requests in plainer words, with no command".

### The phases and their units

`phases` in `src/review/vocabulary.ts` gives the order of a run. The phase `decision` comes before the phase `explanation`. `src/review/steps.ts` gives the units of each phase. The phase `explanation` has one unit, the writer.

The controller starts that phase only in a run of a pull request. Such a run records version 27 of `review.configured`, also when the command gives `--fix`. A run with no pull request records version 25.

The phase `finders` shows how a second kind of unit joins a phase. When `review.assessmentStep` is true, the assessor is the first unit of that phase, before the finders. The version of `review.configured` gives `assessmentStep`. The role of a unit decides what follows when the unit fails 2 times. For the decider, the run stops. For the assessor, the engine records `assessment.failed` with a reason, and the run continues.

`shellless` in `src/review/phases.ts` names the units that get no shell on a runtime that can withhold one: each unit of the phases `explanation` and `related`. Each other worker of a read-only phase gets a shell, and it gets read-only access to the repository. A worker with no shell keeps the tools that read and search files. Claude Code can withhold a shell, and Codex cannot.

Seven places take each unit of the phase `explanation` for the writer. Three are in `src/review/steps.ts`: `degradationOf`, the read of a recorded degradation, and the degradations of the budget. Four are in `src/review/phases.ts`: the commit messages of the task, `writerLaunchOf`, `taskFor` and `contributionEvent`. The type check finds none of the 7.

### The texts of the change

`scope.captured` of a run of a pull request holds the title of the pull request as text. It holds the description as a reference to a file in the evidence store of the checkpoint. `pullRequestText` in `src/review/controller.ts` reads both for the task of the namer, and `namerBodyOf` in `src/review/tasks.ts` cuts the description at 32 KiB.

The engine puts the commit messages in the task of the triage, of the namer, of the assessor and of the writer. The decider gets no commit message in its task. Its rubric tells it to read the commit messages and the documents of the change in the repository.

`src/related/names.ts` checks a quote of the namer against its source. A source is a commit, the pull request, a file, or a source of the kind `context`. The function `holds` says if the text of the source contains the quote. It ignores a difference of white space, and the file does not export it. For a file, the check of the namer accepts the quote in the base or in the state after the change. `changeFileStates` in the same file gives the text of a file in each of the 2 states.

### The record of a finding

`ranking.recorded@1` holds the severity of a finding and a reason. The effect, the reach and the recovery are words in that reason, and they are not fields. `verdicts.recorded@3` holds the verdict of each candidate and its field `unconfirmed`, with the kind `fact` or `choice`. `decisions.recorded@3` and `@4` hold the decision and the origin.

`demandOf` in `src/checkpoint/demand-state.ts` computes what a review asks of the change for one finding. `actsOf` in the same file says if a finding acts as decided. Such a finding has a demand as decided that is an answer, or an edit by its own fix. The writer explains each such finding.

### What a person records

`deep-review answer --risk` records `risk.graded@1`, and `deep-review answer --finding <n> --origin` records `origin.judged@1`. Each is an event of its own. One function for each gives the value that applies: the last value of a person, or the value of the worker.

### The scripts

`npm run approval-of`, `demand-of`, `place-of` and `form-of` read a copy of a recorded ledger and start no model. Each takes `--checkpoint <dir>` and `--run <id>`. The first 3 print one JSON object, and `form-of` prints lines of text. `approval-of` also needs `--policy`, and it gives the 7 conditions of the approval decision that use the ledger. `approval-of` and `demand-of` also take the output directory of a replay of the decider. They then use its decisions in place of the recorded decisions.

`npm run replay-decider` and `npm run replay-assessor` start a model on the record of a run. Each needs a checkout at the head that the run reviewed, with no change. For a run that read related repositories, each makes the related trees again under its output directory. The replay of the assessor takes `--samples <n>` and counts the answers.

### The roles

`roles/manifest.json` lists the fragments of each role. `roles/policy.json` gives the tier of the model, the effort, the budget and the time limit of each role.

A run records the digest of its roles in `review.configured`. `rolesDigest` in `src/review/policy.ts` computes the digest from each role, so a new role changes it. The engine refuses to continue a run whose digest differs from the digest of its own roles. `--roles <dir>` names the roles that the run started with.

The newest golden fixture of the ledger is `test/fixtures/checkpoints/schema-1-34`.

## Design

### The unit (R1, R9, TD1, TD2, TD8)

A run that the engine configures at `review.configured@28` has `valueStep`. In such a run, the phase `explanation` has a second unit when one finding or more acts as decided. The unit has the key `value` and the role `valuer`. The unit starts with the unit of the writer, so the run does not wait for the valuer alone.

The unit of the writer is first in the list of the phase. Thus the writer starts first when the limit of concurrent workers permits only one. The phase is complete when each of its units recorded its answer or its degradation.

The unit of the valuer gets read-only access, and it gets no shell where the runtime can withhold one ([TD8](#td8-the-valuer-gets-no-shell-where-the-runtime-can-withhold-one)). `shellless` already names each unit of the phase `explanation`, so it does not change.

The 7 places that take a unit of the phase `explanation` for the writer read the role of the unit with this change. The step `degrade` of `src/review/controller.ts` gets a case for `values.failed`, and the schema of the answer follows the role. Thus a failure of the valuer does not record a degradation of the explanation, and the valuer does not get the task of the writer.

A failure of the valuer does not stop the run. An attempt fails when the worker gives no answer, or when the phase refuses the answer. When the unit fails 2 times, the engine records `values.failed` with the reason, and the run continues. When the budget of the run does not permit the unit, the engine records the same event with that reason. The report then says that no worker judged the review value.

An interruption is not a failure of the unit. Its causes are a limit of the provider, a worker that the engine lost, and a kill from outside. A limit blocks the phase at once. A unit with no attempt left and with an interruption among its failures blocks the phase too. The run then stops with the blocker `worker-failed`, and the same command gives the unit new attempts. This is the rule of each other unit, and this change keeps it (PD27 of the requirements).

The line of a failure is only in `coveredSection` of `src/review/report.ts`, the section that says what the review did not examine. The list `notExamined` of the brief does not get it. The top of the report, the short form, the task of the writer and the posted review read that list. R9 and R15 keep them as they are.

`gapFactsOf` in `src/review/brief.ts` counts the workers that a stop ended and that did not run again. With this change, it does not count a worker of the role `valuer`. The line of `coveredSection` already says that the review value is not there, and why.

### The task and the prompt (R2 to R6, TD9)

The role has 2 new fragments under `roles/fragments/`, a brief and a rubric. The brief says what the valuer is and what it must not do. The rubric has the 3 questions, their values, the examples of Tables 3 to 5 of the requirements, and the rule of R6. It also has the rule of R5 for evidence in more than one place.

The rubric also says how to copy a quote from a file. The valuer copies the text of the file exactly, with each sign of a comment between 2 lines, or it copies one line. When the file already had that line before the change, the valuer adds the lines near it that the change added. The quote is then new in the file.

`roles/manifest.json` and `roles/policy.json` get an entry for the role.

The task is code of the engine. It contains these parts:

- the scope block that each worker after the namer gets, which also names the related repositories that the run read
- each finding that acts as decided, with its number, its summary, its severity and the reason of the ranking worker
- for each such finding, each member with its verdict, its evidence and its field `unconfirmed`
- for each such finding, the decision with its grounds, and the plan of the fix or the question with its options
- the title and the description of the pull request, between fences, with the label that R2 requires
- the commit messages of the change
- in a second attempt, each refused entry of the earlier answer with its reason, as the task of the decider gives its refusals.

The task tells the valuer to give the 3 facts "as your role prompt defines them". Thus the rubric has one text, as the rubric for the severity has ([its PD4](2026-11-05-severity-rubric.md#pd4-the-rubric-is-in-the-role-prompt-and-the-task-points-to-it)).

### The answer and its checks (R3 to R7, R9, TD6, TD7, TD14, TD15, TD16)

The answer of the valuer has one entry for each finding of the task. An entry has these fields:

- `index`: the number of the finding in the task
- `addedInformation`: the value, the basis, and for `already-stated` the statement and its source
- `actionability`: the value and the basis
- `actionCost`: the value of the part `check`, and the basis.

The answer has no part `response`. Code reads that part from the decision ([TD14](#td14-code-reads-the-part-response-from-the-demand-as-decided)).

A source has a kind, `pull-request`, `commit` or `file`. A commit has the start of its hash. A file has its path and its part, `document`, `test` or `comment`.

The phase checks each answer. An answer that does not match its schema fails the attempt.

One of these faults of an entry also fails a first attempt:

- The entry names a finding that the task does not have.
- A finding of the task has no entry, or it has 2 entries.
- A basis is blank.
- The added information `already-stated` has no quote or no source, or the added information `not-stated` has one.
- The quote has fewer characters than `shortestQuote` or more than `maxQuoteLength`, the 2 limits of the namer.
- The path of a file is no path that `sourcePath` of `src/related/paths.ts` accepts, or the part is `document` and `documentPath` does not accept the path.
- The source does not contain the quote, or a quote from a file fails a condition of R7.
- The part `check` is `outside-fact`, and no member of the finding has a `PLAUSIBLE` verdict of the kind `fact`.

On its last attempt, the unit does not fail for a fault of an entry. The phase records each entry with no fault. It drops an entry for a finding that the task does not have, and the log of the run says so. It records each other finding of the task in a list `refused`, with the reason ([TD15](#td15-on-its-last-attempt-the-valuer-keeps-each-valid-entry)).

For the pull request and for a commit message, the check of the quote uses `holds` of `src/related/names.ts`, which this change exports, with the same texts that the task gave. For a file, it uses `spacedHolds` of the same module, which searches a text whose white space is already normalized. The check normalizes each file one time for each answer, because the entries can quote one file many times.

For a source of the kind `file`, the check is new code. The phase asks `changeFileStates` only for a path that `sourcePath` accepted, because git gives an error for a path outside the repository. That function gives the file at the base and the file as the change leaves it. It reads 1 MiB of a file at most. The quote must be in the second text. It must not be in the first text, unless the file is a document that the change names ([TD16](#td16-the-change-names-a-document-by-its-path-or-by-its-first-heading)).

The entry records if the first text had the quote, so M5 reads that count from the ledger.

The reducer checks each of these rules again, except the rules of the quote, because the ledger does not hold the texts of the change.

### The events (R1, R9, R10, TD3)

`values.recorded@1` holds the id of the worker, and it answers the unit of the valuer. It holds the entries of the answer, with the id of each finding in place of its index. For a source of the kind `commit`, it holds the full name of the commit in place of the start that the answer gave.

The event also holds the list `refused`: the id of each finding with a refused entry, and the reason. `values.failed@1` holds a reason. `value.judged@1` holds the id of a finding, the value `high` or `low`, and a note or null. It also holds the value that code read from the facts at that time, or null for a finding of the list `refused`. Thus the label stays complete when a later engine has a different table.

The reducers of `values.recorded` and `values.failed` are in `src/checkpoint/review-fold.ts`, beside the reducer of `assessment.failed`. The reducer of `value.judged` is in `src/checkpoint/answer-fold.ts`, beside the reducers of `origin.judged` and `risk.graded`. A run has at most one of `values.recorded` and `values.failed`.

The reducer refuses each of the 3 kinds in a run that has no `valueStep`. It refuses `value.judged` for a finding that is in neither list of `values.recorded`. It refuses a `values.recorded` that has one finding in both lists. The 2 lists together must have exactly the findings that act as decided. The first 2 kinds need the phase `explanation` in progress and a unit with no answer. `value.judged` needs a complete run with its report, as `origin.judged` does.

`related.cited@2` has the shape of version 1 with one more kind of place, `valuer`. Its id is the id of the worker ([TD17](#td17-a-citation-in-a-text-of-the-valuer-needs-a-new-version-of-relatedcited)).

The new kinds and the 2 new versions need a new golden fixture, `schema-1-35`. The older fixtures stay.

### The function that gives the review value (R5, R8, R10, TD4, TD5, TD14)

`reviewValueOf(review, id)` is in a new file beside `demand-state.ts`. It returns null for a finding that is in neither list of `values.recorded`. In each other case it returns these parts:

- the value that applies, and who gave it: the facts or a person
- the value that the table gives for the facts
- the 3 facts
- the part `response` of the action cost
- the last value of a person, with its note and its time, or null.

For a finding of the list `refused`, the function returns the reason in place of the 3 facts. The value that the table gives is null. The value that applies is the value of a person, or null.

The part `response` is the kind of the demand of the finding as decided. `demandOf` gives that demand with the view `decided`. The valuer gets only a finding that acts as decided, so the kind is `answer` or `edit`.

The table of R8 is data in `src/review/vocabulary.ts`. A test reads the table and fails if a combination of a severity, an actionability and a value of the part `check` has no cell. The same test holds the lists of the values to the lists in the rubric of the valuer, in their order. The rubric for the severity has such a test for its table.

Each reader of the review value calls this function: the report, the JSON form, the command `answer` and the script `value-of`. No other code reads a value from the facts.

Other code reads `values.recorded` for a different purpose. It looks for citations in the texts of the valuer. It tells if the run has an answer of the valuer or a failure, for the report, its statistics, the JSON form and the refusals of `answer`.

### The report and the JSON form (R11, R12, TD10)

`findingBlock` in `src/review/report.ts` builds the block of a finding. It gets one more field, `Review value` of R11, after the lines of the decision and before the lines of the fix. The sentences of Table 7 of the requirements are data in `src/review/vocabulary.ts`, one for each row. Code builds the field from the start that applies, these sentences and each basis of the valuer. Each basis, reason and note goes through `said`, as each other text of the block does. A quote is a code span with a delimiter of its own, as `sourceSpan` in `src/related/scope.ts` makes it.

The section of the report that lists the findings gets one paragraph before the first block that has the field. The paragraph explains the review value and the 2 parts of the action cost. `coveredSection` in the same file gets one line when the run has `values.failed`. `report --finding` prints the block with that paragraph. `report --stats` gets a line for the valuer with its state, its time and its cost. The row of the phase counts it with the writer.

`src/review/brief-json.ts` prints version 12 of the JSON form: version 11 with the field `reviewValue` in each finding. Version 12 also has one field of the run. It says if the run has `values.recorded`, `values.failed` or none, and it gives the reason of a failure. The kind of the place of a citation can also be `valuer`. The field of a finding of the list `refused` gives the reason, and its facts are null.

The top of the report, its short form, the brief and each text of `publish` do not call `reviewValueOf`.

### The command of a person (R10)

`src/command.ts` gets the flag `--review-value` of `deep-review answer`, with `--finding`, `--note`, `--run` and `--repo`. It does not go with an answer to a question, with `--origin` or with `--risk`. It also refuses `--record-only`, `--budget-usd` and `--roles`, as `--origin` does. The flags `--origin` and `--risk` refuse `--review-value` too. Without `--run`, the command selects the newest complete run of the worktree, and it refuses that run when it has no `values.recorded`.

`src/review/answer.ts` records `value.judged@1` and writes the copy of the report again. The command starts no worker, and it owes no edit. It prints the run, the number of the finding and the value, then the block of the finding and the path of the copy.

The command accepts a finding of the list `refused`, and it accepts `low` for a `critical` finding. The event then holds what code read for that finding: null in the first case, and `high` in the second.

### The script `value-of` (R13, TD11)

`scripts/value-of.ts` and a file under `src/replay/` read a copy of the ledger, as `place-of` does. The script takes `--checkpoint <dir>` and `--run <id>`. For the first set of counts, it calls the code of `approval-of` for each approving policy.

For the second set, the script makes a copy of the review state in memory. In the copy, each finding whose facts give `low` has the severity `minor`. Each finding that the decider left as superseded by such a finding has the severity `minor` too. A value of a person does not change the copy, and a finding of the list `refused` keeps its severity. The script calls the same code on the copy.

That code also selects the setting `findings.existing.minor` for such a finding, and the object marks each finding whose demand differs between the 2 sets. Thus the second set uses the real rules of the demand and of the approval, and the script has no rules of its own.

`--values <file>` gives one answer of a replay in place of `values.recorded`. With it, the script also reads a run that has no `valueStep`.

The script refuses a run that asks about none of its findings, with and without `--values`. The reason says so, and it names `npm run approval-of` for the conditions of an approval. `--table <file>` gives a table in place of the table of the engine. The script reads a continued run as it was before its continuation, as `approval-of` does. `approvalOfRecorded` reads the ledger itself, so this change moves the count of the conditions into a function that takes a state.

The script prints one JSON object: each finding with the data of R13, the part `response` and its demand, and the 2 sets of counts.

### The replay (R14, TD12)

`scripts/replay-valuer.ts` and a file under `src/replay/` build the task of the valuer from the record of a run, up to its decisions. They read the title of the pull request from `scope.captured` and the description from the evidence store of the checkpoint. They start the valuer with the prompts of the current engine. They check each answer as the phase checks the answer of a last attempt. Thus the output has each valid entry, and each refused entry with its reason. For a run that read related repositories, the replay makes the related trees again under its output directory.

The replay builds its task from the fold, as `npm run replay-writer` does. The replay of the assessor sends the recorded prompt again, and a run of an older engine has no prompt for a valuer. The prompt and the policy of the valuer come from `--roles`, by default the roles of the current checkout. `--tree <dir>` is a checkout at the head that the run reviewed, with no change. `--samples <n>` starts n workers, and the replay writes each answer to a file in the output directory. It also writes, for each severity, the count of the findings whose review value differs between the answers, and the count for each fact.

The replay does not need `valueStep`. Thus it works on a run of a pull request that an engine before this change recorded.

### An older run and an older engine (R16)

A run that an engine before this change configured has no `valueStep`. The engine of this change continues it only with `--roles <dir>`, because the new role changes the digest of the roles. The run then completes with its own roles and with no valuer.

A run with `valueStep` recorded a digest that contains the role `valuer`. Thus each engine that continues it has the prompt of the valuer.

### The order of the work

The change is a series of commits, and `npm run check` passes at each:

1. The 2 fragments of the role, with its entry in the manifest. This commit changes no other text, but the test of the repository's roles gets the new role. The manifest can declare a role that no review runs.
2. The lists of the values, the 3 kinds of event, version 28 of `review.configured` and the reducers. Also `reviewValueOf`, the table with its test, and the golden fixture.
3. The role in `reviewRoles` and its entry in the policy, in one commit. The policy must name exactly the roles of `reviewRoles`. Also the answer schema, the checks of the phase, the unit, the task and the fake runtime of the tests. `npm run test:contract` runs before this commit, because the engine launches one more child.
4. The report and the JSON form. Also the sentence of the 2 skills that names the version of the JSON form, and its test. The test then reads the version that the engine prints.
5. `answer --review-value`.
6. The scripts `value-of` and `replay-valuer`.
7. The contract test of resumable runs, the README and the skills, and the build of `dist/`. The text of the skills is a commit of its own.
8. The acceptance runs and the record of the verification.

## Technical Decisions

### TD1: The valuer is a second unit of the phase `explanation`

The phase `explanation` runs after the decisions, and only in a run of a pull request. Those are the 2 conditions of R1. A second unit in that phase starts with the writer. Thus it adds no wait of its own when the limit of concurrent workers permits 2. The assessor is a unit of the phase `finders` for the same reason ([TD1 of the risk of a change](2026-12-03-risk-of-a-change.design.md#td1-the-assessor-is-a-unit-of-the-finders-phase)).

A phase of its own changes each event that carries the name of a phase, and it adds a step that each resume must know. A unit in the phase `decision` runs in each run, also in a run with no pull request.

This place has a limit. The writer starts with the valuer, so the writer cannot read the review value. If a later proposal lets the writer or the places of a review use the value, the valuer must run before the writer. That proposal then moves the unit.

### TD2: A new version of `review.configured` says that a run has the valuer

The reducer must know if a run can hold `values.recorded`. The version of `review.configured` already gives such facts, for example `assessmentStep`. Version 28 has the fields of version 27, and a run of a pull request records it. A run with no pull request records version 25 as before, and it has no valuer. A run that an engine before this change configured stays without the valuer when a newer engine continues it.

### TD3: Three kinds of event for the facts, their failure and the value of a person

The facts of the valuer are an event of their own, and not a new version of `decisions.recorded`. The decider and the valuer are 2 workers, and each records when it completes. The value of a person is a kind of its own, as the origin of a person is. The failure is a kind of its own too, and it follows `assessment.failed`.

### TD4: The ledger holds the facts, and one function computes the value

This is PD13 of the requirements. The reducer does not store a value. A reader that needs the value calls `reviewValueOf`. A newer engine reads an older ledger with its own table, and the fold of an older ledger cannot fail because of a changed cell.

### TD5: The table is data, and a test holds each cell

The table is a constant with one entry for each combination of Table 6, and the 2 rules before it are code in `valueOfFacts`. A table as data lets `value-of` read a different table from a file of the same shape.

### TD6: The phase checks the quote, and the reducer does not

The reducer reads only the ledger. The texts of the change are in the repository and in the evidence store. Thus only the phase can search a source for a quote. The namer has the same limit for its quotes.

For a file, the phase reads the 2 texts that `changeFileStates` gives. A file that the change renames has no text at the base under its new path. Thus each quote from such a file passes the second condition of R7, also a quote from before the change. The design accepts this limit. The record keeps the path of the file, and the report shows the quote with its source.

When the change holds the working tree, a file counts as left by the change only when git tracks it or lists it as untracked and not ignored. Thus the phase refuses a quote from a file that git ignores. It also refuses a quote from a file inside a submodule, because the change holds a submodule only as a commit.

### TD7: Code compares the part `check` with the verdict

The rule of R7 permits the value `outside-fact` only for a finding that has a member with an open fact. Such a member has the verdict `PLAUSIBLE`, and its field `unconfirmed` has the kind `fact`. `verdicts.recorded@3` gives this field for each `PLAUSIBLE` verdict. The phase and the reducer check the rule with the same function.

A run with `valueStep` has no verdict of version 1 or 2. The replay also checks an answer for a run with such verdicts, and those have no field `unconfirmed`. For a verdict of these 2 versions, the function permits `outside-fact` when the verdict is `PLAUSIBLE`.

The function reads the recorded verdict of each candidate, and not `resolutionOf`. That function gives `PLAUSIBLE` also for a candidate that no verifier examined, and such a candidate has no open fact. The reducer keeps this rule for version 1 of the event, so a later, different rule needs a new version.

### TD8: The valuer gets no shell where the runtime can withhold one

The valuer reads the description of the pull request, which a person outside the repository can write. The namer reads the same text, and it runs with no shell for that reason ([R4 of a review that reads related repositories](2026-12-09-related-repositories.requirements.md#r4-the-namer-names-the-related-repositories-of-a-change)). The valuer follows the same rule.

The valuer needs only the tools that read and search files. Its prompt has the scope block with the patch. Thus it can find each document, each test and each comment that the change adds, and it can read the code that a finding cites.

An earlier draft of this design gave the valuer a shell for those reads. That was an error: a worker with no shell keeps the tools that read files. Codex cannot withhold a shell, so there the valuer has the shell and the sandbox of each read-only worker.

### TD9: The rubric is in the role prompt, and the task points to it

One text holds the 3 questions and their values. The task names the fields of the answer and the findings. The new role changes the digest of the roles, as each change of a prompt does.

### TD10: Version 12 of the JSON form for each run

Each run prints version 12, also a run with no valuer. In such a run, the field `reviewValue` is null for each finding. The origin of a finding made the same decision for version 7.

### TD11: The script changes a copy of the state, and it has no rules of its own

A script with its own rules for the approval can differ from the engine. With a changed severity in a copy of the state, the script counts with the code of the engine.

### TD12: The replay reads the description from the record

GitHub can give a different description later, because a person can edit it. The run froze the description when it started. The replay uses that text, so its answer is for the same input as the answer of the run.

### TD13: The policy of the role

The role gets the policy of the assessor. That policy is the tier `strong`, the effort `high`, a budget of 8 USD and a time limit of 10 minutes. The measurement M6 of the requirements says if the time limit is sufficient ([OQ4](#oq4-is-the-time-limit-of-the-assessor-sufficient)).

### TD14: Code reads the part `response` from the demand as decided

This is [PD22 of the requirements](2026-12-24-review-value-of-a-finding.requirements.md#pd22-the-action-cost-has-2-parts-and-the-size-of-the-response-waits). `values.recorded` holds the part `check` only. `reviewValueOf` computes the part `response`, as it computes the review value.

The part is the kind of the demand in the view `decided`. That view reads no answer and no origin of a person. Thus the part does not change after the decisions of the run. One function already gives that demand, so the part has no rules of its own.

The 2 values, `answer` and `edit`, are 2 of the kinds of the demand in `src/review/vocabulary.ts`. Thus the vocabulary gets no new list for the part.

The other option was a copy of the part in `values.recorded`. A copy on the ledger can differ from the decision. A part that code computes cannot differ.

### TD15: On its last attempt, the valuer keeps each valid entry

This is PD23 of the requirements. The writer has a rule of the same kind. If its unit has an attempt left, the engine refuses an answer with a part that fails a check. On the last attempt, the engine drops that part and keeps the others (`refuseOnFailure` in `src/review/explanation.ts`). `degradesOnNextFailure` in `src/review/steps.ts` says if a unit is on its last attempt, and the check of the valuer reads it too.

After an interruption, a fault of the unit blocks the phase and records no degradation. Thus `degradesOnNextFailure` is false, and the phase refuses an answer with a fault in one entry. The run stops, and the same command gives the unit 2 new attempts. The writer has the same rule.

The phase records only the answer of the last attempt. If that attempt gives no answer that code can read, the engine records `values.failed`, also when the first answer had valid entries.

The writer has a wider rule. It takes each part of its explanation from the first answer that passed the checks for that part. It does so also when its last attempt gives no answer. `earlierAnswers` and `mergeAnswers` in `src/review/explanation.ts` do this. The engine keeps the answer of a failed attempt in the evidence store, so the valuer can use the same rule.

On 2026-12-24 the author decided against that rule for this change (PD23 of the requirements). The event has the same shape with each of the 2 rules. Thus a later change can select the rule of the writer with no new version.

### TD16: The change names a document by its path or by its first heading

R2 of the requirements says when the change names a document. A document is a path that `documentPath` of `src/related/paths.ts` accepts. No other file can have the exception of R7.

Code searches 3 kinds of text: the title of the pull request, its description as the task gave it, and each commit message. It searches them for the path of the document from the root of the repository. The path must be complete. Before it, there is no letter, no digit and none of the characters `_`, `-`, `.` and `/`. After it, there is no letter, no digit and none of the characters `_`, `-` and `/`. A period can follow the path only if no letter and no digit follows the period.

A link of GitHub to the document also names it. In such a link, the path follows `/blob/` and one name of a commit or of a branch. Thus `docs/README.md` does not name the `README.md` of the root.

Code also searches the same texts for the first heading of the document as the change leaves it. The search ignores a difference of white space, and the heading must stand as whole words. Directly before it and after it, there is no letter of any script, no digit and no `_`. No `.` and no `-` joins it to a letter or a digit, but a period that ends a sentence can follow it. Thus "Release 12" and "Release 1.2" do not name a document with the heading "Release 1".

A heading of one word names no document, because a text can contain that word for a different reason. A heading in a language that writes no spaces between words has one word for this test.

A wrong match permits a quote from before the change, and such a quote can give a wrong `low`. Thus the test is narrow. It matches only the complete path and the complete heading. A name that the test does not find gives `not-stated`, which is the direction that R6 prefers.

### TD17: A citation in a text of the valuer needs a new version of `related.cited`

`citedTexts` in `src/related/citations.ts` lists each text of a worker in which code looks for a citation. It gets the texts of `values.recorded`. The kinds of place are a closed list in the schema of `related.cited@1`, so a new kind needs version 2. The engine writes version 2 when a citation is in a text of the valuer, and version 1 in each other case. `placeWords` in `src/related/report.ts` gets the words for the new kind.

The other option was no check for the texts of the valuer. The report then shows a citation that no code examined, against R13 of a review that reads related repositories.

## Open Questions

### OQ1: Does a second unit of the phase `explanation` change an event of the phase?

No. `phase.started` and `phase.finished` hold the phase, the attempt, the outcome and the blocker, and they name no unit. `attempt.failed` and `worker.lost` hold the key of a unit, and their schema accepts the key `value`. The phase `finders` already has units of 2 roles.

### OQ2: Can the contract test stop the engine during the unit of the valuer?

Yes. The test names the place of a stop by the label of a worker, which has its role and its unit. It runs one worker at a time, so the writer comes first and the valuer second. The fake runtime needs an answer for the role `valuer`, and the test must also compare the recorded facts.

### OQ3: Does the valuer complete on Codex?

The valuer reads documents and code as the decider does, so this design expects no difference between the 2 runtimes. No run showed this. Part 5 of the acceptance runs answers the question.

### OQ4: Is the time limit of the assessor sufficient?

TD13 gives the valuer the time limit of the assessor, 10 minutes. The decider has 30 minutes, and its replay took 5 to 6.5 minutes. The valuer gets fewer findings and decides less. Parts 2 and 3 of the acceptance runs give the time of each run of the valuer.

## Test Strategy

### T1: The table

A test holds each cell of the table to its value in Table 6 of the requirements. It fails for a combination with no cell. It also holds the 2 rules before the table. A `critical` finding is `high` with each combination of facts. A `major` or `minor` finding with `already-stated` is `low`. The test makes sure of R8.

### T2: The lists of the values

A test reads the rubric of the valuer and holds its values to the lists of the vocabulary, in their order. A changed name in one place fails the test.

### T3: The checks of the answer

The section "The answer and its checks" lists the faults. For each fault, one test gives an answer with that fault to the phase on a first attempt, and the attempt fails. A second test gives the same fault to the reducer as an event, except for the quote. They make sure of R7.

The quote has tests for each kind of source. Other tests give a quote that is too short, a quote that is too long, an absolute path and a path with `..`. Each of them fails the entry, and none stops the engine.

For a file, one quote is new in the change, and the phase accepts it. A second quote is from before the change, and the phase refuses it. The phase accepts that second quote when the file is a document that the change names. The tests name it by its path, by a link of GitHub and by its first heading.

A heading of one word does not name the document, and `docs/README.md` does not name `README.md`. The phase refuses an older comment of a file of code, also when a commit message gives the path of that file.

The tests of `outside-fact` have a member of each kind of `unconfirmed`. They also have a member with a verdict of version 2, which has no such field. A member that no verifier examined does not permit the value.

### T4: The findings that the valuer gets

A test makes sure of R1 with a run of 5 findings. The decider gave a `fix` to the first and an `ask` to the second. It left the third, and it left the fourth as superseded. A setting leaves the fifth. The task contains the first 2 only. A run with no finding that acts starts no valuer.

### T5: The failure of the valuer

A test fails the valuer 2 times. The run completes, the ledger has `values.failed`, and the report says that no worker judged the review value. Each other part of the report is the same as in a run with no valuer, except the totals of the run. The top of the report, the list `notExamined`, the task of the writer and the texts of `publish` are the same too. A second test reaches the budget of the run before the valuer starts, and the run records `values.failed` with that reason. They make sure of R9.

A third test gives a fault in one entry on each of the 2 attempts. The ledger has `values.recorded` with the other entries, and the finding of the fault is in the list `refused` with the reason. The ledger has no `values.failed`. In the same answer, an entry for a finding that the task does not have changes nothing. The report gives the fifth start of R11 for that finding.

A fourth test stops the valuer at a limit of the provider after the writer gave its answer. The run stops with the blocker `worker-failed`, and it has none of the 2 events. The same command then completes the run. When that command reaches the budget before the valuer starts, the run records `values.failed`, and `notExamined` is the same as with no valuer. A fifth test has a lost worker first and an answer with one fault second, with the same result.

### T6: No other part reads the review value

For one recorded run with decisions, a test compares the 5 outputs that R15 lists, with `values.recorded` and without it. Each output is the same byte for byte. The test repeats this with a value of a person. It also holds the task of the fixer to the same bytes.

### T7: The value of a person

Tests of `answer --review-value` make sure of R10. They hold the event, the value that applies, a second value for the same finding, and each refusal with its reason. They also record `low` for a `critical` finding, and a value for a finding of the list `refused`. The report then says that deep-review read `high` because the severity is `critical`.

### T8: The report and the JSON form

Tests hold the 6 starts of the field of R11 and each sentence of Table 7. They also hold the paragraph that explains the review value, and the line of a failure. Each field with facts shows the 2 parts of the action cost.

A quote and a basis with signs of Markdown do not change the text after them. They also hold the field `reviewValue` of version 12. A run of an older fixture prints no field and a null. The field of the run has a test for a run with an answer, with a failure and with no valuer.

A test gives a basis with a citation of a related repository. One citation names a line that exists, and one does not. The run records `related.cited@2`, and the report marks the second one.

### T9: An older ledger

Each older golden fixture opens and folds under the new engine. A test continues a run that an older engine configured, with the roles of that run, and the run records no review value. A second test gives a directory of roles with no `valuer`, and the engine refuses the new run and names the role. They make sure of R16.

### T10: The scripts

A test runs `value-of` on a fixture with a `low` major finding. The first set of counts has one major request, and the second set has none. With the policy `minor-ok`, none of the 7 conditions of the second set prevents an approval. In a second fixture, the `low` finding also removes a major finding, and the result is the same. The test also gives a table from a file and the answer of a replay. It gives that answer also for a run with no `valueStep`.

A second test builds the task of the replay from a recorded run. It holds that task to the task of the phase for the same record.

### T11: The contract test of resumable runs

The contract test stops the engine during the unit of the valuer, and it resumes the run. It does the same during the unit of the writer. The run completes with one `values.recorded`.

### T12: The acceptance runs

R18 of the requirements gives the 5 parts. The real run of part 3 does not reach 5 cases, and the record of the verification must name them.

The first case is a failure or an interruption of the valuer. The second is a refused entry. The third is a run that reaches its budget before the valuer starts. The fourth is a run on Codex, when part 5 does not run. The fifth is a run of an older engine that this engine continues.

### T13: The part `response`

A test holds the part `response` to the decision: `answer` for a question, and `edit` for a fix. The test then records an answer of a person that selects an option that edits the code. The part stays `answer`. It makes sure of R5.

### T14: The texts of the change in the task

A test holds the task of the valuer to R2. In a second attempt after a refused answer, the task names each refused entry and its reason. The title and the description are between fences with their label, and the task cuts a description of more than 32 KiB. The task of each other worker except the namer has no title and no description. A second test starts the valuer with no shell on a runtime that can withhold one.

## Verification

The checks below ran on Linux with Node 26, on the sources of the commit "docs(changes): say who reads the record of the valuer". The work has these commits after the commits of this proposal, in this order:

1. "feat(roles): add the prompt of the valuer"
2. "feat(checkpoint): record the review value of a finding", with the fixture `schema-1-35`
3. "feat(review): ask the valuer for the facts of each finding"
4. "feat(report): show the review value of each finding"
5. "feat(answer): record a person's review value of a finding"
6. "feat(replay): count what a review asks with the review value"
7. "test(review): stop the engine while the valuer runs"
8. "docs(readme): describe the review value of a finding"
9. "feat(skill): record the user's review value of a finding"
10. "chore(dist): rebuild the plugins for the review value of a finding"
11. "fix(answer): say which reviews start a valuer"
12. "docs(changes): say who reads the record of the valuer"

### The checks that ran (part 1 of R18)

`npm run lint` and `npm run typecheck` passed. `npm test` passed with 5718 tests: 5705 passed, 13 were skipped and none failed. The commit before this change also has 13 skipped tests.

The contract test of resumable runs passed with 192 tests and no failure. It ran as 4 parts at the same time, and the parts together are each test of `npm run test:contract`.

`npm run verify` passed: the 2 artifacts match `dist/`.

Lint, typecheck and `npm test` also passed at each of the commits 1 to 10.

These checks use a fake runtime. They do not show what a real model answers with the prompt of the valuer.

### Where the implementation says more than this design

None of these points changes a requirement.

- The phase also refuses a basis that is too long for the ledger. It also refuses the start of a commit that names no commit of the change, or more than one.
- Only a document can have words that are older than the change. The phase refuses older words of a test or of a comment.
- A link of GitHub to a different repository also names a document when the path after `/blob/<name>/` is the same. A link with a slash in the name of its branch does not name it.
- The ledger does not say if a quote from the pull request is in its title or in its description. The report names the title when the title contains the quote, and the description in each other case.
- `value-of` has one more list, `removed`. It gives each finding that the fix of a finding with facts removes.
- `value-of` marks a finding when the kind of its demand differs between the 2 sets. A different reason for the same kind is no difference.
- For a continued run, `value-of` counts from the state before the continuation. It also shows a value that a person recorded later.

### The review of the pull request (part 3 of R18)

deep-review reviewed the pull request of this change, [#181](https://github.com/josephjang/deep-review/pull/181), on Claude Code with the engine of the pull request (run `dd8c91f9`). The run had 37 findings: 4 major and 33 minor. It fixed 30, it left 7, and it asked no question.

`publish` then posted the review in the form `report`, with 28 line comments. A second `publish` posted nothing. The same run then made the fixes. The review took 25 minutes and cost 47.18 USD, and the full run cost 66.09 USD.

The valuer got the 30 findings with the decision `fix`. It gave valid facts for each of them in its first answer, in 157 seconds and for 2.46 USD. The value was `high` for 28 findings and `low` for 2 minor findings. For these 2, the change can only limit the defect, and the evidence is in other code.

The added information was `not-stated` for each finding, so this run has no statement to read for [M5](2026-12-24-review-value-of-a-finding.requirements.md#m5-quotes-that-do-not-state-the-result). Part 2 shows if the valuer finds a statement. The author read the 30 values and agreed with each of them, so the run has no value of a person.

The run did not reach the 5 cases that the test strategy names. The tests with a fake runtime are the only check of these cases.

A separate read of the fixes found one more defect. The time to find the first heading of a document grew with the square of the length of a line. A heading with 100,000 blanks took 11 seconds. The commit "fix(review): find the first heading in linear time" corrects it. For 10 million random documents, the function gave the same heading before that commit and after it.

After the fixes, `npm run lint`, `npm run typecheck`, `npm run verify` and the 2 sets of tests ran again, on the sources of the commit "chore(dist): rebuild the plugins for the linear heading check". `npm test` passed with 5753 tests: 5740 passed, 13 were skipped and none failed. The contract test passed with 192 tests and no failure. Lint and typecheck also passed at each commit of the fixes.

### The replays of the valuer (part 2 of R18)

`npm run replay-valuer` ran the valuer 2 times on each of 6 recorded runs of pull requests, with the engine of the commit "docs(changes): record the review of the review value's pull request". Three runs are reviews of this repository: #146, #171 and #177 (runs `00161e91`, `95916e7c` and `fe6cde91`). Three runs are reviews of pull requests in test repositories (runs `309cf145`, `08316fb3` and `59e36115`). Earlier engines recorded the 6 runs, and none of them has a valuer of its own. The author keeps the records and the answers outside the repository.

The replay of #146 used Codex, and the other 5 used Claude Code. Each of the 12 answers gave valid facts for each finding of its run. One answer took between 17 and 113 seconds. The 10 answers of Claude Code cost 5.66 USD. Codex gives no cost.

For [M3](2026-12-24-review-value-of-a-finding.requirements.md#m3-the-same-finding-in-2-answers-of-the-valuer), the 6 runs have 52 findings: 6 critical, 5 major and 41 minor. The review value differs between the 2 answers for one finding, which is minor. The added information differs for 3 findings, 2 critical and one minor. The part `check` of the action cost differs for 3 minor findings. The actionability differs for none.

The 104 values of the 2 answers are 93 `high` and 11 `low`, and each `low` is on a minor finding. Thus the 2 sets of counts of `value-of` have the same critical and major requests for each of these runs.

For [M5](2026-12-24-review-value-of-a-finding.requirements.md#m5-quotes-that-do-not-state-the-result), 5 of the 104 answers for a finding are `already-stated`, on 4 different findings. For 3 of these 4 findings, only one of the 2 answers is `already-stated`. Two quotes come from the description of a pull request, one from a commit message and 2 from documents. No quote comes from a test or a comment, and no file had one of the quotes before the change.

The author read the 5 quotes, and one of them does not state the result. That quote is a line of a skill, which is the line that the finding is about. The other quote for the same finding has the same words from a design document, and it states the result.

### The other acceptance runs (parts 4 and 5 of R18)

Part 5 is not necessary, because a run of part 2 used Codex. Part 4 did not start. The merge does not wait for it, and a later commit adds its counts.
