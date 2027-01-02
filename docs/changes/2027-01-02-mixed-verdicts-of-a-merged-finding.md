# Change Proposal: show what is not confirmed in a merged finding

## Summary

A candidate is a possible defect that a review pass of deep-review raised. A verifier, which is a separate worker, gives each candidate a verdict. CONFIRMED means that the verifier established the defect. PLAUSIBLE means that the verifier did not establish it in full. deep-review then merges the candidates that have one cause into one finding.

When one candidate of a finding is CONFIRMED, each text that a person reads gives the whole finding as CONFIRMED. A claim of another candidate that no verifier confirmed then reads as an established fact. With this proposal, the report and the posted review say that only a part of such a finding is confirmed. They also say what is not confirmed, and why. The merged verdict, the order of the findings and what the review asks for do not change.

## Terms

The reason of a PLAUSIBLE verdict has one of two kinds. `fact` is a condition that the verifier did not settle. `choice` is a problem that is there, with a choice that remains, such as a correction outside the change.

The verdicts of a review of a pull request record the kind. The verdicts of a review with no pull request, such as a review of a local change, do not record it. The verdicts that an older engine gave to a pull request do not record it either.

Each candidate comes from one angle, which says what its review pass looked for. `RIPPLE`, for example, looks for code elsewhere that the change breaks. The angles `DESIGN`, `DUPLICATION` and `ALTITUDE` are the design angles: they look for code that is hard to maintain, and not for a failure.

A candidate leaves an unconfirmed fact in three cases. No verifier examined it. Its reason has the kind `fact`. Or its PLAUSIBLE verdict records no kind, and its angle is not a design angle (PD13).

A finding is mixed when at least one of its candidates is CONFIRMED and at least one is PLAUSIBLE. A mixed finding is confirmed in part when at least one of its candidates leaves an unconfirmed fact. The position of that candidate in the finding has no effect.

## Problem

`mergedResolution` in `src/review/state.ts` gives a finding one verdict: CONFIRMED when a candidate is CONFIRMED. It takes the evidence, and the reason why a verdict is not CONFIRMED, from the first candidate that has the merged verdict. For a mixed finding, that candidate is CONFIRMED and has no such reason. The reasons of the PLAUSIBLE candidates thus stay in the ledger, and no reader of the report or of the posted review sees them.

The review of [pull request #184](https://github.com/josephjang/deep-review/pull/184) shows the result. Its finding 2 has three candidates. The first one says that an assistant that stops a review in one worktree can end the review of another worktree. Its verdict is PLAUSIBLE, and its verifier gives the reason: nobody knows if a model takes the `main.mjs` of another worktree for its own. The second candidate says that the text gives no check, and its verdict is CONFIRMED. The third one is PLAUSIBLE.

The title of the posted comment is the claim of the first candidate, and the comment says `Verdict: CONFIRMED`. The report says `Fixed. Major, CONFIRMED.` A reader who decides on the fix or on the merge from these words takes an assumption for a fact.

Merged findings are often mixed. In the 45 recorded reviews of this repository, 32 of the 67 merged findings are mixed, and 5 of these 32 are confirmed in part. In 2 of the 5, the first candidate, whose claim names the finding, is the one that is not confirmed. In the other 27 mixed findings, each PLAUSIBLE candidate leaves a choice. The author keeps the records of these reviews outside the repository.

## Goals

A reader who decides on a fix or on a merge never takes an unconfirmed claim for an established fact. For this, a reader of a finding that is confirmed in part sees three things. A part is not confirmed, the text says which part it is, and it says why. The writer is the worker that writes the text of the posted review. It gets the same facts, so that its text does not state the unconfirmed part as a fact.

## Non-Goals

### NG1: No change to the merged verdict

A finding with a CONFIRMED candidate is still CONFIRMED. Its place in the order, its severity, its decision and what the review asks for stay the same. The rules of the approval read the decisions and not the verdicts, and they do not change.

### NG2: No change to the ledger

The ledger already has the verdict and the reason of each candidate. This change adds no event and no field.

### NG3: No change to a role prompt

The role prompts under `roles/` keep their bytes. The task of the writer, which the engine writes for each run, gives the new facts and the new instruction (PD6).

### NG4: The JSON form of the brief stays at version 12

The JSON gets no field and no new kind of value, and the field `verdict` of a finding stays the merged verdict. PD8 gives the reason, and it names the one sentence that changes.

### NG5: The reason of a PLAUSIBLE finding that is not mixed

The report does not show the recorded reason of a finding whose candidates are all PLAUSIBLE. Its verdict already says that the finding is not confirmed, so nobody takes it for a fact. This change keeps the bytes of that finding.

### NG6: No new record of the kind

A review with no pull request still does not record the kind of a reason. To record it there changes what such a run writes to the ledger, so it is a change of its own. PD13 says how this change reads a verdict with no kind.

## Requirements

### R1: The report says that a finding is confirmed in part

The line of the status of a finding that is confirmed in part says `CONFIRMED in part`. This line is the first thing that a reader of the block sees. The line of each other mixed finding stays `CONFIRMED`, because its problem is established.

### R2: The report gives the verdict of each candidate of a mixed finding

After the line `Where:`, the block of each mixed finding has one line for each candidate, with the first candidate first. This includes a mixed finding whose PLAUSIBLE candidates all have the kind `choice`, because the report is the record of the run. A line gives the id and the verdict of the candidate. For a PLAUSIBLE candidate it also gives the reason in the words of the verifier, and it says which kind the reason has. The line of the CONFIRMED candidate whose evidence the block shows says so. `report --finding` prints the same block.

### R3: A reason that the ledger does not have

When no verifier examined a candidate, its line in the report says so. When a PLAUSIBLE verdict records no kind, the line gives the evidence of the candidate, because its verifier wrote the reason there. The line then does not say which kind the reason has.

The posted review says in a fixed sentence that no verifier examined a part. The form `report` has a fixed sentence for a verdict with no kind too. When more than one candidate is not confirmed, a label with the places takes the place of each fixed sentence (PD4). The form `requests` needs none, because each run with that form records the kind.

For a candidate that no verifier examined, no reason says which part of the finding it is. Its line in the report thus gives its summary too. In the posted review, the text of the writer says which part it is, before the fixed sentence. When the writer gave no text, the recorded summary of the candidate is in its place. It gets the cleaning and the limits of each other recorded text.

### R4: The form `report` of the posted review says that a finding is confirmed in part

The values beside the title and the line of the verdict say `CONFIRMED in part`. A fold below the verdict says what is not CONFIRMED, and why. It gives the places of the candidates by their verdict, and the text of the writer. When the writer gave no text, the fold has the recorded words of each verifier, under the label that this form already uses for them.

A finding that the review leaves as is has the words `CONFIRMED in part` and no fold, because its block is in a fold already. A PLAUSIBLE finding that the review leaves as is has no reason there today either. The review asks for no fix of it, and the mark alone stops the wrong belief. A restored question in that list keeps its reason inside the item, as today.

A person can also record an origin before the post that brings back a fix that a setting left. The review then asks for that fix, so the reader decides on it. When its finding is confirmed in part, the item says which part is not confirmed and why, as the item of a restored question does. A restored fix on a PLAUSIBLE verdict keeps its text (R11).

### R5: The form `requests` of the posted review says which fact is not confirmed

The form `requests` is for an author who does not know deep-review. Its first line already says how deep-review checked the finding. For a finding that is confirmed in part, the line adds `one part not confirmed`. The paragraph `Not confirmed.` then gives that part, as it does for a finding that is not confirmed. The form names no verdict and no candidate.

A critical or major finding whose result the change accepts has a line of its own. That line adds the same words beside the severity. It gives no reason, because the review asks for no fix of the finding.

When more than one candidate is not confirmed, the words are `some parts not confirmed`. The sentence on a part that no verifier examined then says `some parts` too, when it is about more than one candidate. These words give no number, because two candidates can leave the same fact open. The Korean words are the same for one part and for more.

### R6: A choice is never shown as a part that is not confirmed

A candidate that leaves a choice has a problem that is there. To call it not confirmed makes the reader doubt an established problem. The posted review and the task of the writer thus do not change for a mixed finding with no unconfirmed fact.

In a finding that has both kinds, the title, the line of the verdict and the texts give only the fact as not confirmed. The fold of the form `report` names the place of a candidate with the kind `choice` under words of its own: `The problem is there, and a choice remains`. A candidate whose verdict records no kind is under `PLAUSIBLE` there, because its record does not say that the problem is there.

### R7: The writer knows which part is not confirmed

The task of the writer gives the verdict of a finding that is confirmed in part as `CONFIRMED in part`. It says what the verdict of each candidate establishes. It tells the writer to state as a fact only what the record establishes. It asks for the text `unconfirmed` of each such finding, and for the short text `unconfirmed` in a run of the form `requests`. This includes a finding whose only unconfirmed candidate is one that no verifier examined. Only the writer can say in the language of the review which part that is.

The check of the answer holds the writer to the same list, and its failure text says that the finding is confirmed in part.

### R8: The lists of the fixes name a fix of a finding that is confirmed in part

Three places tell a person which fixes stand on a finding that is not confirmed. A person reads them to decide on a merge, and a fix with no mark there reads as a fix of a confirmed finding.

The table of the fixes, in the brief and in the report, gives the mark `confirmed in part` beside the severity. A sentence below the table says what the mark means, only when the table has it. The brief names the patches to read first before a commit. It names a patch of a finding that is confirmed in part after all the patches that it names today. The form `report` lists these fixes in a line of their own, after the line `Fixes on a PLAUSIBLE verdict`.

The new line also names a fix that a setting left and that an origin recorded before the post brings back (R4). The line `Fixes on a PLAUSIBLE verdict` does not name such a fix, so it keeps its text (R11).

### R9: The setting `counted` shows a fix of a finding that is confirmed in part

With `publish.minor.fix = "counted"`, the review leaves out a minor fix and gives only the number of such fixes. The list of the minor findings gives a minor fix of a finding that is confirmed in part in full. It does the same for a fix on a PLAUSIBLE verdict.

[The proposal of that setting](2026-12-20-minor-findings-in-the-posted-review.requirements.md#pd4-counted-leaves-out-only-a-confirmed-fix-that-needs-nothing) limits `counted` to a confirmed fix that needs nothing from a person, for two reasons that hold here too. The line with the number says that each such fix is CONFIRMED. The list of R8 names a fix that is confirmed in part, and a reader must find the text of that fix.

### R10: English and Korean

The fixed words of R3, R4, R5, R6 and R8 in the posted review are in English and in Korean. The report and the brief have English text only, as before this change.

### R11: The other findings keep their bytes

In the report, each finding that is not mixed gives the same bytes as before this change. The brief, the posted review and the task of the writer give the same bytes for each finding that is not confirmed in part. The JSON keeps its version, its fields and the kinds of its values. One sentence in it changes (PD8).

The task of a second writer gives the failures of the first answer. One failure says which findings have an `unconfirmed`. In a review that has a finding confirmed in part, it names such a finding too, because the old rule is false there. In each other review, it keeps its words.

## Product and technical decisions

### PD1: Keep the verdict of each candidate beside the merged verdict

`ReportFinding` in `src/review/state.ts` gets the candidates with the resolution of each. One function, `mixedVerdicts`, divides the candidates of a mixed finding into four groups. They are confirmed, leave an unconfirmed fact, leave a recorded choice, or leave a choice that only the angle gives (PD13). The last group stands apart because no record says that its problem is there, so no text can give it as established. A second function, `confirmedInPart`, gives the same groups only when the second group has a candidate. The report reads the first function, and each other surface reads the second one, so all surfaces agree.

A third function, `recordedReason`, gives what the record says of one candidate that is not confirmed (R3). The two forms of the posted review read it, and each form keeps its own order of these words. `mergedResolution` does not change, because the reason for its rule still applies. A finding never shows the evidence of one candidate with the runs or the reason of another.

### PD2: Only an unconfirmed fact gives a mark

A mark on each mixed finding gives more marks: 32 in place of 5 in the recorded reviews of this repository. In 27 of these 32, the mark tells the reader to doubt a problem that is there. The purpose of the mark is to stop a wrong belief, so it stands only where a belief can be wrong.

### PD3: `in part` stands beside CONFIRMED, and no third verdict exists

A third verdict needs a place in the order, in the counts and in each rule that reads a verdict. The words `in part` change only what a person reads. They are in the line that the reader sees first, because they change what the reader checks next.

### PD4: The report names candidates by id, and the posted review names places

The report is the record of the run, and its reader already sees the ids in the line `Where:`. A reader of the pull request does not know these ids. The form `report` thus gives the place of each candidate as a link to the code. Two candidates can have one place. The text of the reason then says which part it is about.

The fixed sentences of R3 say `this part`. That is clear only when the fold is about one candidate that is not confirmed. When it is about more than one, `this part` can point at a part that a verifier examined. A label then takes the place of the sentence, such as `Not examined by a verifier, since its verifier failed twice`, and the places of the candidates follow it. When an unexamined candidate has the place of another candidate, the label names a place that a verifier read for that other one. This is accepted, because the finder's summary or the writer's text before the label says which part it is about.

### PD5: The form `requests` keeps the word for how the part was checked

The first line says, for example, `(major, reproduced, one part not confirmed)`. One word such as `partly confirmed` is shorter, but it removes the information that deep-review reproduced the other part.

### PD6: The writer writes the text, and the task gives the instruction

The writer already writes `unconfirmed` for a PLAUSIBLE finding, in the language of the review. The role prompt asks for it only for such a finding. The task of each run already lists the findings that need the text. Its section on the short texts already says which statements of the role prompt do not apply. This change uses the same method: the task says that a finding that is confirmed in part needs the text too.

The alternative is to show only the recorded words of the verifier. They are in English, and they name internal parts that the author does not know.

### PD7: An answer of an older run is still valid

An answer that an older engine recorded has no `unconfirmed` for a finding that is confirmed in part. The forms then show the recorded words of the verifier, as they do for each text that the writer did not give. The engine does not check a recorded answer again.

### PD8: No version 13 of the JSON

A new field in the JSON needs a new version, and each reader of the JSON must then accept that version. No program in this repository reads the verdict from the JSON. The JSON names the merged candidates, and `report --finding` gives the verdict of each to a person. The field `plausible` of a fix in the JSON keeps its meaning too.

One sentence in the JSON changes. The list `needs` holds the sentences of the brief. In a run with fixes that nobody committed, the sentence on the patches to read first also names the patches of R8. A JSON with the sentence of today says less than the brief of the same run. A later change that needs the field can add it.

### PD9: The workers that decide and fix do not change

The tasks of the decider, of the fixers and of the valuer already give each candidate with its own verdict and evidence. The decision of each finding thus already rests on these facts.

### PD10: The trailer of a commit says `CONFIRMED in part`

The trailer `Deep-review:` of a commit names each finding with its verdict. The subject and the body of that commit state the problem. A reader of the commit takes the verdict as the verdict of that statement. The trailer of a finding that is confirmed in part thus says `CONFIRMED in part`. No program in this repository reads the trailer. The tables of the verdicts in the form `report` still count the merged verdicts, because a count states no claim of a finding.

### PD11: The form `report` says what `CONFIRMED in part` means

The form has a fold that says what CONFIRMED and PLAUSIBLE mean. A review that has the words `CONFIRMED in part` gets one more sentence there. The review of each other run keeps its bytes.

### PD12: A patch of more than one finding is named once

One patch can fix a finding that is not confirmed and a finding that is confirmed in part. The brief names such a patch one time, in its place of today, with the finding that is not confirmed.

### PD13: The angle gives the kind that a verdict does not record

The rubric is the table with which a verifier chooses a verdict. For a design angle, it gives PLAUSIBLE only when the problem is there, and the correction is outside the change or needs a choice. A PLAUSIBLE verdict of a design angle thus leaves a choice. For each other angle, this change reads PLAUSIBLE as a fact that is not settled.

The recorded reviews of this repository agree with this rule. The design angles have 261 PLAUSIBLE verdicts that record a kind, and each kind is `choice`. The other angles have 97 such verdicts, and 81 of them have the kind `fact`.

A recorded kind always comes before the angle. A candidate that no verifier examined leaves an unconfirmed fact, whatever its angle is, because no verifier used the rubric for it. The list of the design angles is `angleClasses` in `src/review/vocabulary.ts`, which the engine already uses. A test compares this list with the rubric.

The alternative is a mark for each PLAUSIBLE verdict with no kind. In the recorded reviews of this repository, it gives 8 more marks, and each of them is on a problem of a design angle. R6 says why such a mark is wrong.

## Against the vision note

This section compares the proposal with [the vision note of 2026-12-23](../2026-12-23-vision.md).

### V1: Principle 1, evidence, not trust

Today a reader gets a CONFIRMED verdict for a claim that no evidence confirms. The change removes that.

### V2: Principle 8, say what was not examined, and when a person must look

An unconfirmed fact is what the run did not establish. The change shows it where the finding is.

### V3: Principle 5, the status comes first

In the form `report`, only the words `CONFIRMED in part` are in view, and the reason is in a fold. In the form `requests`, the paragraph is in view because the author can answer it. R6 leaves out the kind `choice` from both, because the author does nothing different after reading it.

### V4: Principle 6, easy to understand, with little context

The form `requests` uses no name of a verdict, of a worker or of a candidate.

### V5: Principle 12, a real run is the gate

The Verification section names the real runs of this change.

## Risks

### RK1: The role prompt and the task differ

The role prompt says that only a PLAUSIBLE finding has the text `unconfirmed`. The task asks for it for a finding that is confirmed in part too. A writer can follow the role prompt. The check of the answer then fails for that finding, and the engine asks a second writer one time, as for each other missing text. A second failure costs the text of that finding, and the forms show the recorded words.

### RK2: A wrong kind hides an unconfirmed fact

The mark depends on the kind that the verifier recorded. A verifier that gives a fact the kind `choice` leaves the posted review as it is today. The report still gives the reason of that candidate, because R2 includes each mixed finding.

### RK3: The angle gives the wrong kind

Of the 97 PLAUSIBLE verdicts of the other angles in PD13, 16 have the kind `choice`. A review with no pull request can thus give a mark to a finding whose problem is there. The report shows the evidence of that candidate, so the reader can see it. This error makes a person look once more. The opposite error lets a person believe a claim that nobody confirmed.

## Test strategy

### T1: One set of findings for each surface

The tests give one finding the verdicts of five cases. In two cases it is confirmed in part: in one the first candidate is PLAUSIBLE, and in the other it is CONFIRMED. In the third case it is mixed with only the kind `choice`. In the fourth case it is merged with one verdict, and in the fifth it is not merged. The tests read the report, `report --finding`, and `publish --dry-run` in the two forms and the two languages.

More tests cover two facts in one finding, a fact beside a choice, and a fact beside a candidate that no verifier examined. They cover a verdict with no kind for each angle, and a finding left as is. They also cover a fix that an origin brings back before the post, and an older answer with no `unconfirmed`. For R8, they read the table of the fixes with its sentence and the order of the patches to read first. They also read the line of the form `report`. For R9, they read the list of the minor findings with `counted`.

### T2: The bytes of the other findings

The run that most of the tests share has a finding that is confirmed in part. One of its candidates is CONFIRMED, and no verifier examined the other. The tests of the report, of the brief and of the writer expect a new text for that finding only. In the tests of the posted review, a verifier now confirms the other candidate, and the expected texts stay.

A comparison of the recorded reviews of this repository shows R11. It renders each surface with the code before this change and with the code after it, and it lists each finding whose text differs. Only a mixed finding can be in that list for the report, and only a finding that is confirmed in part for each other surface.

### T3: The task and the answer of the writer

The task gives the verdict, the candidates and the instruction for a finding that is confirmed in part. An answer with no `unconfirmed` for a finding that is confirmed in part fails the check. An answer that gives `unconfirmed` for a mixed finding with only the kind `choice` fails too, as it does today.

## Verification

On 2027-01-03, `npm run check` passed at the head of this change, with 5,929 tests that passed, 13 that were skipped and no failure. `npm run verify` passed there too. The tests of T1 and T3 are in `test/review/merged-verdicts.test.ts`, `test/review/merged-verdicts-forms.test.ts`, `test/review/merged-verdicts-restored.test.ts` and `test/review/merged-verdicts-writer.test.ts`.

For T2, a script gave each surface of the recorded reviews with the code before this change and with the code after it. The surfaces are the block of each finding, the brief, the JSON, the task of the writer and the posted review. In the 45 recorded reviews of this repository, with 934 findings, only the block of a mixed finding changed in the report. Each other surface changed only in a review with a finding that is confirmed in part, and no JSON changed. The same script gave the same result for 37 recorded reviews of other repositories, with 1,032 findings. The author keeps these reviews and the script outside the repository.

The built engine then showed the example of the problem part. For finding 2 of the review of pull request #184, `report --finding 2` says `Fixed. Major, CONFIRMED in part.` It says that the candidate `DESIGN-6` is CONFIRMED. For the candidates `REMOVALS-2` and `SCAN-4`, it gives the fact that the verifier did not settle. The form `report` of the same review says `Verdict: CONFIRMED in part`, and its fold gives the two facts.

The review of pull request #201 is a run of deep-review with the engine of this change, run `64beb431`. It gave 25 findings, each of them minor, and no question. Its fix pass fixed 22 findings, and a commit of this change names each of them. The build, the type check, lint and the tests passed after the fixes. The review left 3 findings as they are: RK1 accepts one, and the other two describe behavior that this proposal intends.

A second review read only the fixes and found two small points. The failure of an earlier answer now keeps its words in a review with no finding confirmed in part (R11). PD4 now names the case of two candidates with one place. The comparison of T2 ran again after all fixes, on the same recorded reviews, and gave the same result.

One point is not verified. No finding of run `64beb431` was confirmed in part, so no real writer got the new instruction of R7. The tests use a fake writer. The first review with such a finding will show how a real writer follows it.
