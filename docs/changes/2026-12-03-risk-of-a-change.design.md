# Technical Design: The risk of a change

Product part: [2026-12-03-risk-of-a-change.requirements.md](2026-12-03-risk-of-a-change.requirements.md).

## Summary

A run that assesses the risk of its change is configured at one of two new versions: `review.configured@14`, version 9's payload, for a run that fixes or whose scope names no pull request, and `review.configured@15`, version 13's payload, for a read-only run of a pull request. The version alone says that the run has an assessor. The assessor is a new role, `assessor`, and a unit of the `finders` phase, launched first among the units of that phase, so it runs beside the nine finders and the review gets no new phase. Its answer holds the grade, the worst case, a sentence, the reasons with their files, the facts not confirmed and the two conditions. The engine checks the order of the two grades and each named file, and records the answer as `assessment.recorded@1`, or `assessment.failed@1` after two failed attempts. The triage of such a run answers without the two conditions, recorded as `candidates.recorded@3`. A person's grade is a new kind of event, `risk.graded@1`, which `deep-review answer --risk` appends. The brief gains two parts, the risk and the conditions with who judged them, and the report, the short form, version 6 of the JSON form and the form of the review on a pull request read them. The writer of a run at version 15 answers in a fifth form with one more part, `risk`, recorded at `explanation.recorded@5`. A new script replays the assessor of a recorded run.

## Non-Goals

### NG1: No new phase

The assessor is a unit of `finders` (TD1). `phases`, the frozen vocabulary of the phases and the versions of the events that name a phase do not change.

### NG2: No change to what the other workers are asked or answer

The finders, the verifiers, the sweep, merge-rank, the decider and the fixers keep their tasks and their answers. Their scope block loses the two lines of the conditions (TD6), and nothing else of theirs changes.

### NG3: No change to the placement of a finding or the cleaning

The comments on the lines and the cleaning do not change. The order of the cuts gains one piece, the fold of the reasons, which the section on the form of the review gives below. The rest of the text of the risk leaves the body of a review only with the floor, as the text of the core does.

### NG4: No setting

`src/config/settings.ts` gains nothing. The definitions of the grades are in a role prompt fragment, and no repository states a fact for the assessor (NG3 and NG4 of the requirements).

## Context

### One phase runs at a time

The fold holds a run to one running phase: the reducer of `phase.started` in `src/checkpoint/review-fold.ts` refuses a phase while an earlier one is neither finished nor skipped. The planner, `nextStep` in `src/review/steps.ts`, launches the units of the current phase, up to the run's `concurrency` less the workers that run. So a worker runs beside the finders only as a unit of their phase.

### Where a unit's role, task and answer are decided

`unitsOf` in `src/review/steps.ts` gives the units of a phase, and for `finders` it gives one for each finder angle, with the angle as its key. Three functions then switch on the phase of a unit and read the key of a `finders` unit as an angle: `taskFor` and `contributionEvent` in `src/review/phases.ts`, and `degradationOf` in `src/review/steps.ts`. `invocationFor` gives a unit the commit messages by its phase, and `outputSchemaOf` gives its schema by its role. A finder's answer is recorded as `candidates.recorded`, whose reducer holds the key to a finder angle (`requireCandidateUnit`), and a finder that fails twice as `angle.failed@1`, which the fold keeps in `anglesNotRun`. The phase then finishes `degraded`, and the run goes on.

### Two versions of the configuration are live

A new run records `review.configured@13` when its scope names a pull request, and `review.configured@9` otherwise (`src/review/controller.ts`). `explainedConfiguration` in the fold refuses versions 10 to 13 on a run that fixes, or whose scope names no pull request. The state keeps no version: the reducer of each version passes flags to `configure` as `ConfiguredSteps`, and `ReviewState` holds them as booleans, such as `explanationStep` and `writtenForm`.

### The triage's account and the two conditions

The triage answers in `triageOutputSchema`, whose `change` is `changeOutputSchema` in `src/review/schemas.ts`: a title, what, why, its sources, what it rests on, and `publicInterface` and `wideEffect`, each a `holds`, a sentence and files. `normalizeTriageChange` cuts it to what the ledger records and refuses nothing. `candidates.recorded@2` records it as `change`, and `ReviewState.change` holds it.

These read the two conditions. `changeSection` in `src/review/prompts.ts` writes both into the scope block of every worker after the triage. `changeOf` in `src/review/brief.ts` copies them into `BriefChange`, and `accountPart` prints them as the sentences that close the account. `briefJson` writes them inside `change`. `heldConditionsOf` in `src/review/pull-request-form.ts` gives `reasonsToLook` and `floorBody` the ones that hold. `heldConditions` in `src/review/explanation-checks.ts` and `coreAsks` in `src/review/writer-task.ts` give them to the writer and hold its `conditions` to them. `needsSection` and `floorBody` also read the state of `brief.change`, to tell a run in which no condition holds from one in which none was judged.

### An answer is about a finding

`answer.recorded@1` holds the id of a candidate, and its reducer, `answerRecorded` in `src/checkpoint/answer-fold.ts`, requires a decision for it. `whyNotAnswerable` in `src/review/answer.ts` refuses a run that ranked no finding. An entry of `review.answers` that no fixer applied counts as owing an edit (`owedAnswers`). No answer today is about the run as a whole.

### The brief and its forms

`briefOf` builds the `Brief` from the fold. `briefMarkdown` gives the top of the report: the title, `accountPart`, the status line, then what needs the person, the facts before a merge and the fixes. `briefChatForm` gives the short form: the title, the line of the change, the status line, the same two parts, and a line that names `report --fixes`. `chatLineLimit` is 52 and `briefLineLimit` 73, and a test holds the second with equality. `briefJsonV5` in `src/review/brief-json.ts` is the newest version of the JSON form, a schema of its own, and a test pins its field names.

### The review on a pull request

`renderBody` joins the sections in order: `headingSection`, `coreSection`, `summarySection`, `needsSection`, `notExaminedSection`, `howSection`, the findings, `trustSection` and `lastSection`. `floorBody` is a body of its own, which holds no text of a worker. The words of both languages are the tables `english` and `korean` of `PullRequestWords` in `src/review/pull-request-words.ts`, and a test holds their keys equal.

### The writer's answer and its versions

The writer answers in `writerOutputSchemaV4` in a run whose flags give version 4 (`explanationVersionOf`). The parts that the engine can drop are `explanationParts`, frozen as `reviewVocabularyV15` in `src/checkpoint/events.ts`. A part that fails on the last attempt is dropped alone into `explanation.recorded@4`.

### The replay tools

`npm run replay` sends the recorded prompt of each verifier again, in samples, and `npm run replay-decider` and `npm run replay-writer` rebuild the task of their worker from the ledger. `replayPrompt` in `src/replay/prompt.ts` rewrites a frozen prompt for the tree and the store of a replay.

## Design

### The configuration, versions 14 and 15 (R1, R14, TD2)

`reviewConfiguredV14` is `reviewConfiguredV9`, and `reviewConfiguredV15` is `reviewConfiguredV13`. `ConfiguredSteps` gains `assessed`, and `configure` keeps it in `ReviewState` as `assessmentStep`. The reducer of version 14 passes version 9's flags with `assessed: true`. The reducer of version 15 goes through `explainedConfiguration` with version 13's flags and `assessed: true`, so it is refused where versions 10 to 13 are. Every older reducer passes `assessed: false`.

The controller records version 15 where it records 13 today, and version 14 where it records 9, and checks the payload against the schema of the version before the run exists, as today.

### The role and its policy (R1)

`reviewRoles` in `src/review/vocabulary.ts` gains `assessor` after the finders' roles. `roles/manifest.json` gains `"assessor": ["assessor-brief.md", "worker-scope.md", "assessor-rubric.md"]`. `assessor-brief.md` and `assessor-rubric.md` are new fragments: the first says what the worker is and what it reads, and the second holds the definitions of the three grades, the five considerations, the rule for two grades that both fit, and the rules of R4, R5 and R6 of the requirements. `roles/policy.json` gains `"assessor": { "tier": "strong", "effort": "high", "budgetUsd": 8, "timeoutMs": 600000 }`, the values of the triage.

`resolvePolicy` requires a policy to name exactly `reviewRoles`. So a directory of roles that `--roles` names must declare `assessor`, as it must declare `writer`. The manifest's `test-assessment` is a role that no review runs, and it has nothing to do with this one.

### The unit (R1, R13, TD1, TD12)

`src/review/vocabulary.ts` gains `assessmentUnitKey`, `'assessment'`. For a run with `assessmentStep`, `unitsOf('finders')` gives the unit `{ phase: 'finders', key: assessmentUnitKey, role: 'assessor' }` first, and then the nine units of the finders. For any other run it gives the nine, as today. `nextStep` launches the units in that order, so the assessor starts with the first finders.

Each function that reads the key of a `finders` unit as an angle first asks whether the unit is the assessor's, by its role, with one predicate. The table gives what each function does for that unit.

| Function | For the assessor's unit |
|---|---|
| `taskFor` | `assessorTask`, with the commit messages of the change |
| `invocationFor` | Gives the commit messages, as it does for the triage |
| `outputSchemaOf('assessor')` | `assessorOutputSchema` |
| `contributionEvent` | `checkAssessment`, then `assessment.recorded@1` |
| `degradationOf` | A new target, `{ kind: 'assessment.failed' }` |
| `degraded` | A case for the new target: true when the fold holds a failed assessment |

The controller turns the target into `assessment.failed@1`, where it turns an angle's into `angle.failed@1`. The phase then finishes `degraded`, as it does when an angle did not run, and the run goes on (R13). `finders` is not a phase that the run budget degrades, so the budget blocks the run before the assessor as before any finder, and the same command with a higher budget resumes it.

### The task and the answer (R1 to R7)

`assessorTask(messages)` in `src/review/tasks.ts` says what to return and lists the commit messages with `commitMessagesSection`. When git could not give them, it says so in words of its own and has the assessor grade from the patch and the repository alone, since the section then tells the triage and the writer where to take the reason of the change from, which the assessor does not return. The scope block gives the patch, the convention sources and the triage's account, as for every worker after the triage. The role prompt holds the rubric, and the task points to it, as the decider's does.

`assessorOutputSchema` in `src/review/schemas.ts` is a strict object. A field that can be absent is nullable, since the launcher refuses an optional one.

| Field | Shape |
|---|---|
| `grade` | One of `riskGrades` |
| `worstCase` | One of `riskGrades` |
| `summary` | A text: why the change has its grade |
| `reasons` | One to six entries, each a `fact` and one to ten `files` |
| `unconfirmed` | At most four entries, each a `fact`, where the assessor `looked`, and the `effect` on the grade |
| `publicInterface`, `wideEffect` | The shape of a condition, `changeConditionOutputSchema` |

The task asks for at most 400 characters of each text. The schema holds each to `changeTextLengthV1`, as it holds the texts of the triage's account. A bound in the schema fails the whole answer, the fresh worker of the retry is not told which text ran long, and a second failure would cost the run its grade and both conditions.

`riskGrades` is `['low', 'medium', 'high']` in `src/review/vocabulary.ts`, in the order from the lowest.

### The checks of the answer (R3, R5, TD10)

`checkAssessment`, in a new file `src/review/assessment.ts`, throws `StructuralCheckError` for an answer that the requirements refuse, which makes the attempt a failed one, as for every role. It refuses a `worstCase` below the `grade`, a list of `unconfirmed` that is empty while the two differ, and one that is not empty while they are the same. It refuses a file of a reason that is neither a changed path of the scope, the removed ones among them, nor a regular file at the head commit of the scope. It reads the changed paths from the scope on the ledger and the commit with git, so a resume in a worktree that moved checks the same files. A file that a change of the working tree adds, which no commit holds, is a changed path and passes. It refuses an empty text.

The two conditions are cut to what the ledger records by `normalizeCondition`, which `normalizeTriageChange` calls today. It refuses nothing, as today.

### The events and the fold (R9, R12, R13, TD3, TD4, TD7)

Three kinds are new, and three kinds get a version.

| Event | Payload, or what the version says |
|---|---|
| `assessment.recorded@1` | The worker's id, the two grades, the sentence, the reasons, the facts not confirmed and the two conditions, as checked |
| `assessment.failed@1` | The reason, as `angle.failed@1` gives one |
| `risk.graded@1` | A grade and a note or null |
| `review.configured@14`, `@15` | A run with the assessment (TD2) |
| `candidates.recorded@3` | Version 2 with a `change` that holds no condition |
| `explanation.recorded@5` | Version 4 whose dropped parts can name `risk`, with the writer's part of it |

`reviewVocabularyV16` freezes `explanationParts` with `risk`, `changeConditions` as version 15 names them, and `riskGrades`.

In `src/checkpoint/review-fold.ts`, `ReviewState` gains `assessment`: null until the unit settles, then the recorded answer, or the failure with its reason. The reducers of the two events require a run with `assessmentStep`, the `finders` phase running and the unit unanswered, and the first marks the unit answered. `candidates.recorded@3` goes through `recordCandidates` with an account that holds no condition. In a run with `assessmentStep`, every unit of `triage`, `finders` and `sweep` records its candidates at version 3, a finder's and the sweep's with `change` null as today, so one run holds one version of the kind, which a test of the controller holds. The fold refuses version 2 in such a run and version 3 in any other, as it holds the versions of the verdicts to the configuration.

`ReviewState.change` keeps its shape for a record of version 2: its reading holds the two conditions where it holds them today. The golden test holds each older fixture to every fact that it recorded, and the fixtures since the account of the change record the conditions in that reading, so they fold to what they recorded with no mapping of an older shape. A reading recorded at version 3 holds no condition. A new function, `conditionsOf(review)`, gives the two conditions with who judged them: the assessor's when an assessment was recorded, the triage's from a reading of version 2, and null otherwise. Every reader of the conditions calls it.

The reducer of `risk.graded@1`, in `src/checkpoint/answer-fold.ts`, requires a run with `assessmentStep` whose report is written. `ReviewState` keeps the last one, with the time of its event, as the person's grade. It is no entry of `review.answers`, so it owes no edit and opens no pass. The reducers are assembled in `src/checkpoint/fold.ts`, as the others are.

### The triage without the conditions (R7, TD5)

In a run with `assessmentStep`, `triageTask` leaves out the two entries that ask for the conditions, and the triage answers in a schema whose `change` holds the five other fields. `unitOutputSchema` gives the triage of such a run that schema, where it gives a role its schema by the role alone today. `contributionEvent` records it as `candidates.recorded@3`. The fragment `roles/fragments/phase1-finders.md` loses the sentence that tells the triage to judge the two. A run configured before this change keeps the task, the schema and the roles it pinned.

### The scope block (R7, TD6)

`changeSection` writes the lines `Public interface` and `Wide effect` only for a run without `assessmentStep`. In a run with it, no worker's scope block holds a condition: the finders run while the assessor does, and one rule holds for every worker of the run. The writer gets the conditions in its task, as today. The replays of the decider and of the writer build the scope block again, and they build it by the step of the run that they replay.

### The brief (R9, R10, R13, R14, TD8)

`Brief` gains `risk` and `conditions`, and `BriefChange` loses its two conditions.

| Part | States |
|---|---|
| `risk` | `assessed`, with the two grades, the sentence, the reasons, the facts not confirmed and the person's grade or null; `failed`, with the reason, each grade it names left out, and the person's grade or null; `older`, for a run without the step |
| `conditions` | `judged`, with who judged them and the two conditions; `unjudged`, with why: the assessment failed, the triage gave no account, or an engine before the account reviewed the run |

A failed assessment adds a gap of a new kind, `assessment`, to `notExamined`, which says that the risk was not assessed and that the two conditions were not judged. The gap is a new kind of `GapFacts`. `gapKinds` in `src/review/brief-json.ts` gains it, and versions 2 to 4 of the JSON form, which hold that list, keep a frozen list without it, as version 1 keeps `gapKindsV1`.

`riskPart` gives the part of the report. For an assessed run it holds the line of the two grades, the fixed line that says what the three grades mean, the person's grade with its note when one is recorded, the assessor's sentence, one line for each fact not confirmed, one line for each reason with its files, and one paragraph with the sentence of the conditions that `accountPart` writes today and the sentence that a model chose the grade and that no verifier examined it. For a failed run it holds the line that the risk was not assessed, and under it the person's grade when one is recorded. For an older run it holds the fixed line of R14. `briefMarkdown` puts it after `accountPart`, before the status line. `accountPart` writes the sentence of the conditions only when the triage judged them, so an older run reads as it does today.

`briefChatForm` gains one line after the line of the change: the grade, and when the worst case differs, the worst case and the count of the facts not confirmed; or that the risk was not assessed; or, for an older run, the fixed line of R14. `chatLineLimit` becomes 53. `briefLineLimit` becomes 94: the part has at most 21 lines. Five paragraphs of one line each come with a blank line before each, as the brief separates its paragraphs: the grades, the line of their meaning, the person's grade, the sentence, and the conditions with whose reading it is. A list of at most ten items, four facts and six reasons, comes with one blank line before it.

### The JSON form, version 6 (R10, R12)

`briefJsonV6` is a schema of its own, as version 5 is. It holds the fields of version 5 with a `change` that has no condition, and adds `conditions` and `risk` in the shapes of the brief. `risk` gives deep-review's grades and the person's grade apart, so a program tells them (R12). `briefJson` writes version 6.

### The report and its statistics (R10)

The report renders the brief with `briefMarkdown`, so it gains the part with no other change. `report --stats` gains one line under its angles in `src/review/stats-report.ts`: whether the assessor ran, with its wall seconds and its cost. The statistics are summed by the phase of a worker, so the row of `finders` counts the assessor too, and without the line no form would give the numbers that M6 of the requirements records.

### The writer's answer, version 5 (R11, TD9)

`writerOutputSchemaV5` is version 4 with one more field, `risk`: null, or a `text` and a list `unconfirmed` of sentences. `explanationVersionOf` gives 5 for a run with `assessmentStep`.

Several branches read version 4 by equality, and the compiler flags none of them when a fifth exists. Each takes version 5 too: `hasCore` and the branches of `writerTask` in `src/review/writer-task.ts`, so the writer keeps the commit messages and what `coreAsks` gives it; `checkedAnswers`, `writerContribution`, `droppedExplanation`, `frozenWrittenAnswerOf` and `recordedAnswerOf` in `src/review/explanation.ts`; and the replay of the writer, in `src/replay/writer.ts` and `scripts/replay-writer.ts`, for a run configured for it. A new function in `src/review/writer-task.ts`, `riskAsks`, gives the writer the assessment, the two grades, the sentence, the reasons with their files and the facts not confirmed, and asks for `risk.text`, what is at stake and why, and for one sentence of `risk.unconfirmed` for each fact, in their order. For a run whose assessment failed it tells the writer to give `risk` as null. `coreAsks` and `heldConditions` take the conditions from `conditionsOf`, and the task names the assessor as their judge.

`risk` is a part of the answer only in a run with a recorded assessment. Today a part passes only with a value that is not null, and a part that no answer passed is dropped, after a second writer was asked for it. So in a run whose assessment failed, the merge of the answers does not pick the part, `explanation.recorded@5` does not ask an explanation with no answer to drop it, and `missingParts` does not count it.

`checkRisk` in `src/review/explanation-checks.ts` holds the part in a run with a recorded assessment: it is not null, `unconfirmed` has one sentence for each fact, no text is empty, and no text names a finding or a candidate of the run or writes a verdict, by the checks that hold the core. A part that fails is refused while an attempt is left and dropped alone on the last, by the existing rule. `roles/fragments/writer-explanation.md` gains the part.

Three texts say today that the triage judged the conditions: the failures that `checkConditions` names, `roles/fragments/writer-brief.md`, and the paragraph on the conditions in `roles/fragments/writer-explanation.md`. Each names the assessor for a run with the step.

### The form of the review on a pull request (R10, R11, R13, R14)

A new function, `riskSection`, comes after `coreSection` in `renderBody`. For an assessed run it gives: the heading; one line of facts with the grade and, when it differs, the worst case; the fixed line that says what the three grades mean; the person's grade as a labeled value with its note, when one was recorded before the post, or, for a run that went on into its fix pass, before the continuation; the writer's `risk.text`, or the assessor's sentence under the label that names the worker when the part was dropped; one item for each fact not confirmed, in the writer's sentence, or in the assessor's words under that label; and, folded, the assessor's reasons as recorded, each file a link at the reviewed head or at the merge base. For a failed run it gives the heading, the fixed line that the risk was not assessed, and the person's grade under it when one was recorded. For an older run it gives the fixed line of R14. The person's grade has one place in both forms, right under deep-review's own grades or the line that stands for them. Its note is a person's text, and it is cleaned as a worker's text is before it is posted.

`floorBody` gains one line of facts after its notice: the grade and, when it differs, the worst case, or the fixed label that the risk was not assessed, or, for an older run, the fixed line of R14. Under it the floor gives the fixed line of what the grades mean, and in its part on trust the fixed sentence that a model chose the grade: `floorBody` composes that part itself and does not call `trustSection`, so the sentence is added in both. `heldConditionsOf` reads the conditions of the brief, and `reasonsToLook` labels the recorded words by who judged them. `needsSection` and `floorBody` read the same part to say that no condition holds or that none was judged, where they read the state of the account today, so a run whose assessment failed reads as not judged (R13). `missingParts` and `postsWriterText` count the new part. `trustSection` gains one fixed sentence when a grade is shown: that a model chose the grade from the code, and that no verifier examined it.

`fitOrder` in `src/review/pull-request-fit.ts` takes the fold of the reasons as the first piece of its second step, whole, before the record of any finding. It is a text that a reader opens to check a statement that stays, the kind that this order takes before any statement. The notice of what the review left out names it, and the command `deep-review report --run <id> --brief`, which prints the risk with its reasons, stands in its place.

`PullRequestWords` and both tables gain the words of the section: its heading, the labels of the grade and of the worst case, the line of what the grades mean, the labels of the facts not confirmed, of the reasons and of the person's grade, the two fixed lines for a run with no grade, the sentence of the trust section, the label of the new kind of gap, the name of the part `risk` for the notice of the missing parts, and the name of the assessor for recorded words. `rolesNotice`, which names each role of a review, gains the assessor. The three grades are shown as they are and never translated, as a severity and a verdict are, and the fixed line gives their meaning in the language of the review.

### The command (R12, TD7)

`deep-review answer` takes `--risk <grade>` in `src/command.ts`. With it, `--finding`, `--option`, `--accept`, `--reject`, `--record-only`, `--budget-usd` and `--roles` are a usage error, and `--note`, `--run` and `--repo` hold. A function beside `answerRun` in `src/review/answer.ts` takes the run that `--run` names, or the newest run of this worktree that is complete and configured with the assessment, whether or not it ranked a finding. It does not go through `chooseAnswerRun`, which takes the newest run that `whyNotAnswerable` admits and so passes over a run that ranked no finding: a grade given with no `--run` would then go to an older run. It refuses a named run that is active, blocked or abandoned, one of another worktree, and one configured without the assessment, each with its reason, appends `risk.graded@1`, and writes the copy of the report again. It prints first one line that names the run and the grade that it recorded, as `answer` prints one for an answer, then the short form and the path.

### The replay (R16, TD11)

`npm run replay-assessor -- --checkpoint <dir> --run <id> --tree <dir> --output <dir> --runtime <claude|codex> --samples <n>` is a new script, `scripts/replay-assessor.ts`, over `src/replay/assessor.ts`, with the flags that every replay takes. It reads from the ledger the launch of the worker that `assessment.recorded@1` names, or of the unit's last worker when the assessment failed, takes its frozen prompt, rewrites it with `replayPrompt` for the tree and the store of the replay, and launches `n` workers with the role the run pinned. It holds each answer to `assessorOutputSchema` and to `checkAssessment`, and writes, for each sample, the two grades, the facts, the reasons, the failures, the time and the cost, and a summary of how many samples gave each grade and each worst case. It appends nothing to the ledger of the run.

### An older run and an older engine (R14)

A run configured at version 13 or before folds as today, with `assessmentStep` false. Its conditions are its triage's, and its brief gives `risk` as `older`. An older engine meets `review.configured@14` or `@15`, which it cannot read, and passes over the run, as today.

### A stop while the assessor runs (R13)

The assessor's unit is a unit of `finders`, so a stop while it runs is settled as a finder's is: the lost worker is recorded, the phase is entered again, and the unit launches again with fresh attempts. `test/helpers/fake-runtime.ts` answers the `assessor` role, and the fixed points of `npm run test:contract` gain the assessor while it runs and its end.

### The golden fixture

The three new kinds and the four new versions change the identity of the checkpoint, so the golden test fails until a new fixture exists. `scripts/golden-checkpoint.ts` gains a run at version 14 with a recorded assessment and a person's grade, a run at version 15 with the writer's part, and a run whose assessment failed. `npm run golden -- --output test/fixtures/checkpoints/schema-1-23` writes the fixture. The fixtures up to `schema-1-22` stay, and each still opens and folds.

### The skills and the README (R15)

The README changes where it describes what this design changes: the units of the finders' phase and the count of the roles, the triage's account without the conditions, the parts of the top of the brief and the lines of the short form, version 6 of the JSON form, `answer --risk`, the order of the body of a review and its floor, the writer's parts, and the replay script. Step 4 of both skills names the line of the risk among the lines of the top that it shows, and step 6, which runs `deep-review answer` for the user, runs `answer --risk <grade>` when the user gives their own grade. The skills' text is a prompt, so that edit is a commit of its own, and `npm run build` rebuilds both artifacts.

### The steps of the work

The work follows the order of the design, and each step has its tests.

1. The vocabulary, the events, the fold and the fixture `schema-1-23`.
2. The role: its two fragments, the manifest and the policy. The edit of the triage's fragment is a commit of its own.
3. The task, the schema and `checkAssessment`.
4. The unit in the run: the planner, the phases, the two versions in the controller, and the fake runtime.
5. The brief, the short form, version 6 of the JSON form, the report and its statistics.
6. The writer's fifth form: its task, its check and its fragment.
7. The form of the review on a pull request and its words.
8. `answer --risk`.
9. The replay of the assessor.
10. The contract test, the README, the skills and the build.
11. The self-review, an independent review, and the checks.
12. The gate, and the record of the verification.

## Technical Decisions

### TD1: The assessor is a unit of the finders' phase

R1 asks that the assessor run after the triage and beside the finders. The fold holds a run to one running phase, so two workers run at the same time only as units of one phase. As a unit of `finders` the assessor needs no new phase, so the frozen vocabulary of the phases and every event that names a phase keep their versions.

The design rejects a phase of its own between `triage` and `finders`. It is the plainest change, one more case in each switch, but it adds the assessor's time, up to its timeout of ten minutes, to every run. It rejects letting two phases run at once: the order rule of `phase.started` and the contract of resumable runs both rest on one running phase, and a change of that rule for one worker costs more than this element. The cost of the choice is that a phase named for the finders holds a unit that is not one, and that three functions ask, in their `finders` case, whether the unit is the assessor's before they read its key as an angle. The design keeps that question in one predicate, and each function has one place that asks it.

### TD2: Two versions of the configuration say that a run assesses

What a run asks of its triage and of its writer, and whether it has the unit, must be fixed when the run is configured, so that a run resumed by a later engine keeps the answers it was configured for. Two versions are live, 9 and 13, so each gets a successor, with its payload unchanged. The design rejects one new version for both: the fold tells a run that explains its review from one that does not by the version, and a version that means both would move that rule into the payload. It rejects a setting that turns the assessment off, since a run without it would post a review with no grade for a reason that no reader of the pull request can see.

### TD3: The assessment is a kind of event of its own

`candidates.recorded` is held to the candidates of a unit, with a key that is an angle. An assessment has no candidate, so a new version of that kind would carry an empty list and a field that only one unit fills. A kind of its own has one reducer and one meaning.

### TD4: A failed assessment is an event, as a failed angle is

`angle.failed@1` records a finder that failed twice, and the fold reads the angle as not run from it. The assessor's failure is recorded the same way, so the brief reads "not assessed" from an event and not from the absence of one. An absent record would read the same for a run that is still in its phase.

### TD5: The conditions leave the triage's record, and the fold says who judged them

In a run with the assessment the triage is not asked for the conditions, so `candidates.recorded@3` holds none. The design rejects keeping the two fields in the triage's record as always false, which would be a record of a judgment that nobody made. One function, `conditionsOf`, gives the conditions of any run with their judge, so no reader decides for itself where to look.

### TD6: No worker of such a run gets the conditions in its scope block

Today every worker after the triage reads the two conditions with the triage's account. The finders run while the assessor does, so they cannot have them. The design gives them to no worker of the run through the scope block, so one rule holds for the whole run. It rejects giving them only to the workers that start after the finders' phase, which makes two forms of one block within a run. The writer keeps them in its task. Open question OQ3 asks what the finders lose.

### TD7: A person's grade is a kind of event of its own

`answer.recorded` is about a finding: its payload holds a candidate's id, its reducer requires a decision, and an answer that no fixer applied owes an edit. A grade is about the run and owes none. A new version of `answer.recorded` with an id that can be null would need an exception in each of those rules. `risk.graded@1` needs none, and `answer --risk` keeps the command that a person already knows.

### TD8: The brief carries the risk and the conditions as two parts

The conditions have two possible judges and are shown apart from the grade in the review on a pull request, among the reasons to look. So they are a part of their own, and not fields of the risk. Version 6 of the JSON form follows the brief. The design rejects leaving the conditions inside `change`: `change` is null when the triage gave no account, and the assessor can judge the conditions of a change whose triage gave none.

### TD9: The writer's part is `risk`, and its failure drops it alone

Each part of the writer's answer is kept or dropped alone, so a failed sentence on the risk costs no other part, and the review then shows the assessor's own sentence under its label. `explanation.recorded@5` is needed because `dropped` names its parts from a closed vocabulary, which version 4 cannot extend.

### TD10: The engine checks the order of the grades and the files, and nothing of the judgment

The engine can check, exactly and at no cost of a worker, that the worst case is not below the grade, that the list of the facts agrees with the two grades, and that each file exists. It cannot check that a file shows the fact that a reason states, or that a grade is right. The gate reads both (M1, M3 of the requirements). The design rejects a second model that checks the assessment, for the reason that [PD5 of the core of the change](2026-11-09-core-of-the-change-on-the-pull-request.requirements.md#pd5-the-engine-checks-where-the-reason-comes-from-and-the-gate-checks-what-it-says) gave for the core: it costs a worker in every run before any run has shown a grade that goes beyond the code.

### TD11: The replay sends the recorded prompt again

M2 compares answers to one task, so the replay must send the same bytes that the run's assessor got, which the evidence store holds. The design rejects rebuilding the task from the ledger, as the replays of the decider and of the writer do: that measures the task as this engine builds it, and M2 asks about the answers to one fixed task.

### TD12: The assessor launches first in its phase

The planner launches the units of a phase in their order, up to the limit of workers at once. With four workers at once and ten units, a unit at the end of the order starts after six others have ended, and the run could wait for it alone. First in the order, it starts with the phase.

## Open Questions

### OQ1: Which public repository does the gate use?

R16 asks for a public repository that is a service, with migrations and an API, small enough that four runs cost what the author accepts. The author chooses it before the gate, and the Verification section names it.

### OQ2: How is a sample of the changes not graded high drawn outside a gate?

PD14 of the requirements checks a sample of them apart. The engine could mark a share of its runs by their ids and ask in the short form for a grade, or the sample could stay a practice of the person, with nothing in the engine. This design builds the record of a person's grade and no mark. The gate grades every one of its changes, so it does not need the answer.

### OQ3: What do the finders lose without the two conditions?

TD6 takes the two sentences out of every scope block. Nothing records today whether a finder uses them. The gate compares the findings of the pull request of this change with those of the engine before it on the same commits (R16 of the requirements), and the author reads the difference.

### OQ4: Are ten minutes and the strong tier right for the assessor?

The policy starts from the triage's values. M6 of the requirements records the assessor's time and cost, and the values change only with that measure.

### OQ5: Does the assessor complete on Codex?

The writer on Codex fails on a tool call that its worker is not given (#99). Whether the assessor meets the same is not known. R16 runs one change on Codex, and R13 says what a reader sees if it fails.

## Test Strategy

### R1 and R13: The unit, its failure and a stop

Tests of `unitsOf` hold the assessor's unit first for a run with the step and the nine finders for a run without it. Tests of the planner hold that the phase finishes `degraded` after a second failure of the assessor and `completed` otherwise, that the run goes on to deduplication in both cases, and that the run budget blocks before the assessor. Tests of the fold hold `assessment.recorded@1` and `assessment.failed@1` to a run with the step, to the running phase and to an unanswered unit, and refuse each in a run without the step and a second one of either. The contract test stops a run while the assessor runs and at its end, and holds that the resumed run has one assessment.

### R2 to R6: The answer and its checks

Tests of `checkAssessment` hold each refusal: a worst case below the grade, facts with equal grades, no fact with different grades, a path that is neither a changed path of the scope nor a file at its head commit, an empty text, and the bounds of the schema. They hold that a removed path of the scope passes, and an untracked file that a change of the working tree adds. A test of the role reads the table of the grades in `assessor-rubric.md` and holds its three rows to `riskGrades`, in their order, as the test of the severity's table does.

### R7: The two conditions

Tests of `triageTask` and of the triage's schema hold the task with and without the two entries by the run's step. Tests of the fold hold version 3 of each record of candidates, the triage's, a finder's and the sweep's, to a run with the step and version 2 to one without. Tests of `conditionsOf` hold each judge and each null. A test of `changeSection` holds the two lines for a run without the step and none for one with it.

### R9 and R10: The brief and its forms

Tests of `briefOf` hold each state of `risk` and of `conditions`, and the new gap. Tests of `riskPart` and of `briefChatForm` hold the lines of each state, the two limits with equality, and the sentence of the conditions in `accountPart` only for a run whose triage judged them. Tests of the JSON form pin the fields of version 6 and refuse an extra one. The snapshots of the report under `test/fixtures/reports/` gain a run of each state.

### R10 and R11: The review on a pull request

Tests of `riskSection` hold: the two grades as one line of facts, and the grade alone when they are the same; the writer's text, and the assessor's words under the label when the part was dropped; an item for each fact; the folded reasons with their links at the head and at the merge base; the person's grade; the two fixed lines; and each in Korean. A test of `floorBody` holds its line of the grades. A test of `fitOrder` holds that the fold of the reasons leaves before the first record of a decision, and that the notice names it. Tests of `checkRisk` hold a missing part in a run with an assessment, a wrong count of sentences, a verdict word and an id of a finding. Tests of the merge hold that a run whose assessment failed drops no part for the risk and asks no second writer for it. A test of the words holds the new keys in both tables, and the line of what the grades mean, in both languages, to the three grades of the rubric, as one holds the line of a severity.

### R12: A person's grade

Tests of the command hold the usage errors, each refusal with its reason, the appended event, the copy written again and no pass opened. Tests of the fold hold the last grade standing, and refuse the event before the report and in a run without the step.

### R14: An older run

The fixtures up to `schema-1-22` open and fold. A test of the brief holds `risk` as `older` and the conditions as the triage's for a run at version 13, and the forms as they are today but for the fixed line.

### The tests that pin a count or a list

Several tests pin a count or a list that this change moves: the roles of the policy in `test/review/policy.test.ts`, the roles and the vocabulary in `test/review/vocabulary.test.ts` and `test/roles/repository.test.ts`, the units in `test/review/steps.test.ts`, the versions that a run writes in `test/review/controller.test.ts`, and the frozen vocabularies in `test/checkpoint/events-vocabulary.test.ts`. Each changes with what it pins. `test/fixtures/brief-json/` keeps a sample of version 5 of the JSON form, as it keeps `v4.json`.

### R16: The gate

The gate is the runs that R16 of the requirements names, with the replay of each. The Verification section records them.

## Verification

Steps 1 to 12 of the work are done. The gate of R16 ran on 2026-12-03 and 2026-12-04, and the author judged that it passes.

### What was implemented

The commits of the series, by subject, with the step that each belongs to:

- `feat(checkpoint): Record the assessment of the risk of a change`: the vocabulary, the events, the fold and the fixture `schema-1-23` (step 1).
- `feat(roles): Add the assessor of the risk of a change`: the role with its two fragments, the manifest and the policy (step 2).
- `feat(roles): Ask the triage for no condition in its role prompt`: the edit of the triage's fragment (step 2).
- `feat(review): Add the assessor's task and the check of its answer`: the task, the schema's use and `checkAssessment` (step 3).
- `feat(review): Run the assessor beside the finders`: the unit in the run, its record and the fake runtime (step 4).
- `feat(review): Show the risk of a change in the brief and its forms`: the brief, the short form, version 6 of the JSON form, the report and its statistics (step 5).
- `feat(review): Have the writer explain the risk of the change`: the writer's fifth form, its task and its check (step 6).
- `feat(roles): Tell the writer how to write the risk of a change`: the edits of the writer's fragments (step 6).
- `feat(review): Show the risk in the review on a pull request`: the form of the review and its words (step 7).
- `feat(review): Configure each new run to assess the risk of its change`: the two versions in the controller (step 4, moved after step 7).
- `feat(cli): Record a person's grade of the risk with answer --risk`: step 8.
- `feat(replay): Replay the assessor of a recorded run in samples`: step 9.
- `test(review): Stop a run while its assessor runs and at its end`: the contract test (step 10).
- `docs: Describe the risk of a change in the README`: step 10.
- `feat(skill): Show the line of the risk and record the user's grade`: both skills (step 10).
- `docs(changes): Record the verification of the risk of a change`: this section, as it stood before the independent review.
- `chore(dist): Rebuild for the risk of a change`: the built output (step 10).
- The commits that settled the independent review, which its own part below names (step 11).
- The commits that deep-review's own review of the pull request made, which the part on that review names, and the rebuilt output after them.
- `docs(changes): Record the gate of the risk of a change`: the parts on deep-review's review and on the gate (step 12).

### The checks that ran

Each commit passed `npm run typecheck` and `npm run lint`. Before the independent review, `npm run check` gave 4005 tests, of which 3992 passed, none failed and 13 were skipped, and CI passed at the head of the pull request on all three systems. After the fixes of the review, with the rebuilt output in the tree, `npm run check` gave 4011 tests, of which 3998 passed, none failed and 13 were skipped. `npm run test:contract` gave 117 tests, all of which passed. `npm run build` rebuilt `dist/`, and `npm run verify` found that both artifacts match. All of these use the fake runtime or none, and the runs after the fixes were on one Linux machine: no real model was called. CI then passed on all three systems at the head with the fixes of the independent review, and again at the head with the fixes of deep-review's own review. After those fixes, `npm run check` gave 4027 tests, of which 4014 passed, none failed and 13 were skipped, `npm run test:contract` gave 117 tests, all of which passed, and `npm run verify` found that both artifacts match.

### Changes of the proposal during the work

The controller records versions 14 and 15 after step 7 and not in step 4. A run at version 15 needs the writer's fifth form and the form of the review, which steps 6 and 7 build, so with the two versions in step 4 the tests of a run of a pull request would fail from that step to step 7. `AGENTS.md` asks that the check pass at every commit. Step 4 holds the unit, its task, its record and the fake runtime, and its tests build their runs from a history.

The scope block leaves the two conditions out by the form of the triage's account and not by a flag of the run. An account recorded at `candidates.recorded@3` holds no condition, and the fold gives that version to the runs with the step and to no other, so the two rules are one. The replays of the decider and of the writer then need no change for it.

The fold, and not the schema of the event, holds `explanation.recorded@5` to the part `risk`. Whether the part must be there depends on whether the run recorded an assessment, which the event alone does not say. The fold refuses a dropped `risk` in a run with no recorded assessment, and requires it dropped when a run with one has no answer for it.

Two schemas came earlier than their steps. The writer's fifth form came with step 1, since the version type of the fold needs it, and the assessor's schema came with step 2, since a role of the review needs a schema to compile.

`checkAssessment` takes a path outside the change only when it is a regular file at the head commit, so a symbolic link and a submodule are refused. Paths are compared exactly.

`briefOf` throws for a run that assesses and whose finders' phase has not settled the assessment. Every caller runs after that phase, so a brief with a missing assessment would be a defect of the engine and not a state to show.

The report's part on what the review covered also gives the reason that an assessment failed, beside the gap that the design names. The reason can quote the model, as when a runtime puts the worker's last words in its failure, so the report, its statistics and the JSON form give it through `shownFailure` in `src/review/assessment.ts`, which puts `[grade left out]` in the place of each grade. The ledger keeps the reason whole.

The floor of the review on a pull request, and the line of the risk in the short form, also show a person's grade when one is recorded, marked as a person's and without its note. The design names only deep-review's grades in both places, but R12 says that the brief gives both from then on, and `answer --risk` prints the short form right after it says that it recorded the grade. The note has its place in the brief of the report and in the review that fits.

An older run has its fixed line in the review on a pull request with no heading above it, as the design gives it.

The replay of the assessor launches each sample once and does not run a failed one again, since a sample is a measurement and not a unit of a run. It also writes the prompt it sent. The replay of the writer now asks a run configured for version 5 for that version by default.

### The independent review

A reviewer who did not write the series read it. They found no finding of high severity, three of medium severity and seven of low severity. All ten are fixed, each in the commit that its entry names.

Medium:

- The test that kills the engine failed at random, since the kill could land before the launch of the DESIGN finder was recorded. `test(cli): Kill the engine only while the DESIGN finder runs` makes the test wait until the ledger has that finder as running, and leaves the assessor's unit out of the count of the finders that answered. The test alone then passed 50 times of 50, 25 of them at the state after every fix, and 30 times of 30 with three copies at once.
- A run whose assessment failed could still name a grade, since the reason that it failed quoted the refused grades. `fix(review): Name no grade in why an assessment failed` words the three refusals without them. It also words the fault of a grade that the schema does not know, which listed the three grades and which the review did not name. A test runs an assessor that is refused twice in each of the four ways, and holds that the report, the statistics and the JSON form name no grade. The wording alone did not hold the rule, since a failure of the runtime can quote a grade too: `fix(review): Leave every grade out of a failed assessment's reason` holds it where the reason is shown, with `shownFailure`, and the same test now also runs an assessor that fails twice in its runtime, in two ways, with words that name a grade.
- A test named for two refusals held one. `test(checkpoint): Refuse a fixing run configured at version 15` holds the other.

Low:

- The review of an older run named an assessor that the run never had. `fix(review): Name no assessor in the review of an older run` gives it the notice it had before, in both languages.
- The rubric did not say which forms of a path the engine refuses. `fix(roles): Tell the assessor which forms of a path are refused` says it.
- The short form and the floor did not show a person's grade. `feat(review): Show a person's grade in the short form and the floor` adds it, and the part above on the changes of the proposal records it.
- The writer's fragment let any `unconfirmed` hold a verdict. `fix(roles): Say whose unconfirmed may hold a verdict` names the finding's.
- Four comments were no longer true. `docs(review): Name the current versions in three comments` corrects three, and the commit of the kill test the fourth.
- A test of the Claude Code skill asserted fewer commands than its message named. `test(skills): Count every command of the Claude Code skill` holds the exact count.
- The line of the assessor in the statistics read "cost - USD" on a runtime that reports no cost. `fix(review): Say that no cost was reported for the assessor` says so instead.

### deep-review's review of the pull request

deep-review, built from this branch before its last fixes, reviewed the pull request on Claude Code as run 096d289a, posted its review on the pull request, and then fixed what it decided to fix in the same run. The review took 42 min 41 s and 56.57 USD, and the fix pass 17.87 USD more. It found 38 findings, 2 major and 36 minor: it fixed 27, left 10 as is and asked 1 question. The fixes are the commits from `refactor(replay): Take the writer's default version from writesReview` to `chore(dist): Rebuild for the fixes of deep-review's review`, of which 10 messages were rewrapped by hand to the width that `AGENTS.md` asks for, with the same trees. The question, finding 10, asks whether the risk should say that it was graded before the fixes in a run that fixed. The author kept the default, which leaves it unmarked. Its assessor graded the change medium with a worst case of high, for a required check outside the repository that might read the JSON form at version 5 only.

### The gate

The gate ran on 2026-12-03 and 2026-12-04. Nothing was posted: each review of the gate was printed with `publish --dry-run`. The data of the gate, its reports, dry runs, samples and the readers' answers, are kept by the author outside the repository, and this part keeps the numbers it relies on.

The public repository (OQ1) is deep-review/linkding, a copy of sissbruecker/linkding, a self-hosted bookmark manager written with Django, with a REST API and migrations. It holds linkding at 27b7303b as one commit, without its history. Four changes were written for the gate, each one commit in its own pull request of that copy: the correction of the API documentation on how to get a token (pull request 1); a change inside the function that matches the domain of an automatic tagging rule, with its test (2); a read-only field `latest_snapshot` added to the bookmarks of the API (3); and the removal of the excluded tags of a bundle, with a migration that drops their column and every use of the field (4). linkding's own tests passed on 2, 3 and 4. Pull request 3 has a base that holds `.deep-review/config.toml` with `review.language = "ko"`. The author wrote down a grade of each change before any result of its review was shown to them, and these grades were then recorded on each run with `deep-review answer --risk`.

The new engine is the built output of this branch after the independent review, bundle `342b0f51cc86`. The earlier engine is that of `main` before the change, bundle `2d2b331e38c5`. Changes 1, 3 and 4 ran on Claude Code 2.1.332, and change 2 on Codex 0.172.0. The review of this change's own pull request is run 096d289a above, on the engine 29 commits before the new one. Its grade was seen before the gate, so M1 has no grade given beforehand for it. The engine before this change reviewed the same commits once, in a private copy of the pull request, with a budget of 80 USD.

| Run | Change | Runtime | Time | Cost | Findings |
|---|---|---|---|---|---|
| d9a74797 | 1 | Claude Code | 4 min 21 s | 3.88 USD | 2 |
| aeec8aff | 2 | Codex | 32 min 53 s | not reported | 12 |
| aa690579 | 3, in Korean | Claude Code | 18 min 16 s | 11.67 USD | 10 |
| 59e36115 | 4 | Claude Code | 16 min 47 s | 10.80 USD | 12 |
| 096d289a | this change | Claude Code | 42 min 41 s | 56.57 USD | 38 |
| 1d8a395f | this change, engine before it | Claude Code | 32 min 2 s, and a stop of 2 h 25 min at the provider's usage limit, resumed by the same command | 35.17 USD | 31 |

The gate cost 68.61 USD beside run 096d289a, with the replays and the readers, and an amount on Codex that Codex does not report. On Codex the assessor completed (OQ5). The writer failed twice with a tool call that its worker is not given (#99), so the review showed the assessor's own sentence under the label that names it (R11). In two of the three writers on Claude Code, the first answer was refused for an escaped line break, and the second passed. In change 4 one group of verifiers was refused twice for citing a run its record does not hold, and verification was degraded.

The author's readings are M1, M2 and the judgment of the gate. The author did not read the reasons, the conditions, the readers' answers, the comparison of the findings or the Korean words. For those, this part gives the numbers and marks every reading as the provisional one of the session that gathered the data.

M1, the author's grade beside the assessor's grade and worst case:

| Change | Assessor | Worst case | Author | Author's worst case |
|---|---|---|---|---|
| 1, the document | low | low | low | low |
| 2, the function | medium | medium | medium | medium |
| 3, the field | low | medium | medium | high |
| 4, the column | high | high | high | high |

Both targets are met: the change that the author grades high has a worst case of high, and the document is low with the same worst case. The one difference is change 3. The author grades it medium with a worst case of high, since a response of the API could fail or carry wrong data. The assessor graded it low with a worst case of medium, for a client outside the repository that refuses a field it does not know. The author judged the difference minor.

M2, the recorded answer and four replayed samples of each run on the frozen prompt (TD11). No sample failed. The document gave low and low five times, and the deleted column high and high five times, so the target is met and no clear case split (PD2). Change 2 gave medium and medium five times. Change 3 gave two grades: the recorded answer low with a worst case of medium, and the four samples medium and medium, each saying why low fits too. The rubric asks for the higher grade when two fit, so the recorded answer went against it once in five. Run 096d289a gave medium five times and two worst cases: high three times, each with a fact not confirmed, and medium twice with none. So 1 run of 5 gave more than one grade, and 1 gave more than one worst case. The two conditions agreed five times in every run.

M3, the 26 reasons of the five recorded assessments against their files. Provisional: each reason states what its files show, and each named caller calls the changed code. Four are weaker: one argues for the grade more than it states a fact, one leaves out that a link shows only when the date of a bookmark is displayed, one leaves out that the bookmarks of the tests have no snapshot, and one states how the REST framework treats an unknown field, which no named file holds. The reversal of the migration of change 4 was run, and the excluded tags of a bundle came back empty, as its reason states.

M4, what was not confirmed. Two recorded assessments list a fact, one each, both of code outside the repository: a client of linkding's API that refuses an unknown field (change 3), and a required check that reads the JSON form of deep-review at its previous version (this change). The worst case is above the grade in 2 of 5 recorded assessments and reaches high in 1. Over the 25 answers it is above the grade in 4 and reaches high in 3, all in the run of this change. No answer named the size of the data as a fact not confirmed. This is the baseline that M4 asks for (RK4).

M5, the two conditions. The assessor judged a public interface to hold for changes 2, 3 and 4 and for this change, and not for the correction of a document, and a wide effect to hold for none. In the four runs of the gate of the core of the change, the triage had judged a public interface to hold in every run. The triage of the engine before this change judged the same commits of this change as the assessor did.

M6, the assessor beside the finders. On Claude Code it took 13.9 to 59.3 s and 0.21 to 1.19 USD, between 2.3% and 5.3% of the cost of its run, and ended before the last finder in every run, so no run waited for it alone (TD12). On Codex it took 46.0 s. Nothing measured here calls for other values of its policy (OQ4).

M7, a fresh session given only the core of the change and the risk of each body. Provisional: each reader's account of what is at stake follows the change and its assessment, and none gives a grade that the text does not give. Every reader named deep-review, the assessor and the verifier among the words it could not follow. The fixed line that explains a worst case "where one is given" left three readers of a body that shows no worst case asking whether nothing was left unconfirmed.

OQ3, the findings of the engine before this change on the same commits beside those of run 096d289a. 15 claims are in both, 3 are related with different claims, 10 findings are only in the earlier run and 17 only in run 096d289a. Two of the earlier run's own findings are on the removal of the conditions: the finders lose the hint of a public interface, and the JSON form breaks a reader of the previous version. That run left both as is. Two runs of one engine differ too, and these two also differ by 29 commits of the engine and by a stop that gave four finders fresh attempts, so the difference alone shows no cause.

The Korean words. Provisional: in the review of change 3, the writer's part on the risk and the engine's notices end their sentences in the polite style, while the summary and the part on what was not examined end in the plain style.

What the gate found that this change leaves as it is:

- The fixed line on what the grades mean speaks of a worst case "where one is given" also in a review that shows none, which three readers took as a question.
- Once in twenty-five answers, the assessor chose the lower of two grades that both fit, against its rubric.
- The Korean review mixes the polite and the plain style.
- On Codex the writer still fails on a tool call (#99), as before this change.
