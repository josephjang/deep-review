# Technical Design: A policy that approves with any worst case

[Product requirements](2026-12-19-approval-with-any-worst-case.requirements.md)

## Summary

The requirements add a fourth value of the setting `review.approval`, `minor-ok-any-worst-case`. With this value, code approves with the condition of `minor-ok` on the findings and with a grade of `low` or `medium`. The value sets no limit for the worst case. This design says how the engine changes.

The change gives each approving value 2 limits in code: a limit of the grade and a limit of the worst case. It adds one version to each of 2 kinds of event, `review.configured` and `publish.prepared`, because the list of the recorded values changes. It adds one line and one fixed value to the approval block. `dist/` contains the bundle of the engine, so the change also builds `dist/` again.

It adds no kind of event, no worker and no call to GitHub. It changes no prompt of a role and no text of a skill.

This document uses the terms of the requirements. It names a requirement as R1 to R12 and a product decision as PD1 to PD10. It names its own technical decisions as TD1 to TD7.

## Non-Goals

### NG1: No worker, no role, no phase, no prompt of a role

`publish` decides from the record, as before this change. No worker gets the policy in its task. The fragments under `roles/fragments/` do not change, so the hash of each role prompt stays.

### NG2: No new kind of event

The change adds versions to 2 kinds of event that exist. It adds no kind, and the DDL of the ledger does not change.

### NG3: No change to the shape of a condition in the record

The record of the approval decision keeps its 9 conditions and the fields of each condition. Only the list of the policies and the rules on the 2 limits change ([TD1](#td1-the-record-gives-the-limit-high-for-a-policy-with-no-limit-of-the-worst-case)).

### NG4: No change to the brief, the report or the JSON form of the brief

They give the grade, the worst case and the facts not confirmed, as before this change. They do not name the policy. `status` and the part "About this run" of the report name the review of a posted run, as before this change.

## Context

### The list of the values and the setting

`src/review/vocabulary.ts` gives the list `approvalPolicies`, which is `never`, `clean` and `minor-ok`. The type `ApprovingPolicy` is each value other than `never`. `src/config/settings.ts` declares `review.approval` with that list, the default `never` and the description that `config explain` and `config init` print.

### The rows of the policies and the function that decides

`src/review/approval.ts` contains `approvingPolicies`. It is a table with one row for each approving value. A row has 2 fields: the severities of the findings that prevent an approval, and one limit. `clean` has each severity and the limit `low`. `minor-ok` has `critical` and `major` and the limit `medium`.

`approvalOf` computes the approval decision. For a run with a grade, it records 2 conditions on the risk. The condition `grade` is true when the grade is not `high` and not higher than the limit. The condition `worst-case` is true when the worst case is not higher than the same limit. Each of the 2 conditions records its own field `limit`.

### The record of the setting

A run of a pull request records its settings in `review.configured@22`, before its first worker. The record of the settings is at version 9. Its field `review.approval` accepts the 3 values of a frozen list in `src/checkpoint/events.ts`. Each other run uses `review.configured@21`, which records no policy.

The fold knows what a run records from the content of its settings. For example, `recordsResponses` looks for the name of one setting. The state of the review has no field for the version of its configuration.

### The record of the approval decision

`publish` records the approval decision in `publish.prepared`, before the post. A run that records the settings of what a review asks uses version 3 of that event. Its field `approval.policy` accepts the same 3 values.

The schema of the event checks each condition against its own data. It reads the limit of the policy from `approvalLimitsV1`, a frozen table with one limit for each approving value. It refuses a record in which the field `limit` of `grade` or of `worst-case` is not that limit.

### The second check of the ledger

The reducer of `publish.prepared` in `src/checkpoint/publish-fold.ts` refuses an approval that does not satisfy the minimum conditions. It reads the grades from the state of the run and not from the event. It uses `approvalLimitsV1` for the limit of the worst case. It has its own lines of code for this check. Thus a defect of `approvalOf` cannot record such an approval (TD3 of the review that approves).

### The form of the review

`approvalBlock` in `src/review/pull-request-form.ts` returns the lines of the approval block. Three parts are in view: the line of the approval, the fixed line of the policy and the fixed notice of which account approves. One fold contains the table of the conditions and the other parts. `noApprovalLine` returns the line of no approval of a comment. `floorBody` makes the shortest form. It calls `approvalBlock` with no speaker, so the block of the shortest form contains no text of GitHub.

`src/review/pull-request-words.ts` contains each label and each fixed notice in an English table and a Korean table. Four entries have one text for each approving value: `policyMeanings`, `approvalFindingsRows`, `findingsReasonLabels`, and `reasonWords.findings` in `src/review/publish.ts`.

The section "Where a person should look" has the anchor `where-to-look`. It lists each fact not confirmed. A body that is too long keeps that list in each form other than the shortest form. The shortest form contains the heading of the section and no fact.

## Design

### The value and the setting (R1, R8)

`approvalPolicies` gets the fourth value, `minor-ok-any-worst-case`. The schema of the setting comes from that list, so `config validate`, `config show`, `--set` and each file accept the value with no other change. The default stays `never`. The comment above the list says what each value approves, so it gets a sentence for the new value.

The description of `review.approval` gets the 2 sentences of R8 after the sentence on `minor-ok`. The example of the setting stays `clean`.

### The rows of the policies (R2, R3)

A row of `approvingPolicies` gets 2 limits in place of one: `gradeLimit` and `worstCaseLimit`. Table 1 gives the 3 rows.

| Value | Severities | `gradeLimit` | `worstCaseLimit` |
|---|---|---|---|
| `clean` | `critical`, `major`, `minor` | `low` | `low` |
| `minor-ok` | `critical`, `major` | `medium` | `medium` |
| `minor-ok-any-worst-case` | `critical`, `major` | `medium` | `high` |

`approvalOf` computes the condition `grade` with `gradeLimit` and the condition `worst-case` with `worstCaseLimit`. Each condition records the limit that it used. The grade `high` is the highest grade. Thus the condition `worst-case` is true for each worst case with the new value, and its record gives the limit `high`.

The condition on the findings reads the severities of the row, as before this change. The new value has the severities of `minor-ok`. Thus it gets each rule of `minor-ok` on the findings, with the settings of what a review asks.

No other condition changes. The order of the conditions and the list of the reasons do not change. The reason `worst-case` stays in the list, because `clean` and `minor-ok` use it.

### The record of the setting, and `review.configured@23` (R1, R9, TD4)

`src/checkpoint/events.ts` gets a second frozen list of the policies, with the 4 values. The record of the settings gets version 10. It is version 9 with the field `review.approval` of the second list. `review.configured` gets version 23, which is version 22 with the record of the settings at version 10.

The engine configures each new run of a pull request at version 23. It configures each other run at version 21, as before this change. The reducer of version 23 applies each rule of version 22. The test that makes sure that the registry equals the frozen names gets the new list.

In `src/config/record.ts`, the type `SettingsRecordVersion` gets the value 10. The table `addedNames` gets an entry for version 10, with the names of version 9.

The record at version 10 has the same names as the record at version 9. Thus a run at version 23 with `clean` and a run at version 22 with `clean` have the same settings. The reducer of version 23 sets a new field of the state of the review. The field says that the run records its policy from the second list. Each other reducer of `review.configured` leaves the field unset ([TD7](#td7-a-field-of-the-state-gives-the-version-of-the-configuration)).

`settingsRecordVersion` identifies a record by its names, so it gives 9 for a record at version 10. Its callers need only the names, which are the same. A new function, `settingsRecordV10Of`, makes the record of version 10 as `settingsRecordV9Of` makes the record of version 9.

### The approval decision at version 3, and `publish.prepared@4` (R2, R3, TD1, TD2)

The approval decision gets version 3. It is version 2 with 2 changes. The field `policy` accepts the 4 values. The rules on the limits read a new frozen table, `approvalLimitsV2`, which has the 2 limits of Table 1 for each approving value.

The schema refuses a record in these cases:

- The field `limit` of `grade` is not the limit of the grade of the policy.
- The field `limit` of `worst-case` is not the limit of the worst case of the policy.
- The field `holds` of `grade` or of `worst-case` does not agree with its data, as before this change.

Each other rule of version 2 stays. `publish.prepared` gets version 4, which is version 3 with the approval decision at version 3. `publish.posted` keeps version 2.

A run that the engine configured at version 23 prepares each publication at version 4. The fold refuses version 4 in each other run, and it refuses versions 1 to 3 in a run at version 23. `preparedVersion` and the reducer of `publish.prepared` read the new field of the state for this rule. They do not read the settings for it, because the settings do not show the version.

### The second check of the ledger (R3, TD3)

The reducer of `publish.prepared@4` refuses an approval in these cases. It reads the grades from the state of the run.

- The run has no grade that the conditions use.
- That grade is `high`.
- That grade is higher than the limit of the grade of the policy in `approvalLimitsV2`.
- The worst case that the conditions use is higher than the limit of the worst case of the policy in `approvalLimitsV2`.
- The change edits the repository's file, or the scope does not name each path that it excluded.
- The run continued into its fix pass.

The first, second and fifth cases are the minimum conditions of R3. The third and fourth cases are the 2 limits of the policy. For the new value, the fourth case never applies. The last case is the rule of before this change.

The reducer of version 4 also applies each other rule of the reducer of version 3. It refuses an approval decision whose policy or layer is not the policy or the layer of the run. It refuses an approval with the policy `never`. `requireLeftBySettings` checks each finding that a setting leaves against the findings and the recorded settings of the run.

The reducers of versions 2 and 3 do not change. They continue to read `approvalLimitsV1`, and each older fixture continues to fold.

### The form of the review (R4 to R7, TD5)

`PullRequestWords` and both tables get these entries:

- the fixed line of the new value in `policyMeanings` (Table 4 of the requirements)
- the label of the new value in `approvalFindingsRows` and in `findingsReasonLabels`, which is the label of `minor-ok`
- one fixed value for a policy with no limit: "no limit" and "한도 없음"
- the label of the count of the facts not confirmed: "Facts not confirmed" and "확인하지 못한 사실"
- the 2 fixed sentences of the line of R5, each in 2 forms (Table 5 of the requirements).

`approvalBlock` changes in 3 places.

First, the row of the worst case gives the fixed value for no limit when the field `limit` of the condition `worst-case` is `high`. A limit of `high` excludes no worst case, so the row never shows it as a limit.

Second, a new function returns the line of the facts not confirmed. It returns the line when 2 things are true in the approval decision. The limit of the condition `worst-case` is `high`. The worst case of that condition is higher than the grade of the condition `grade`. It returns nothing in each other case. `approvalBlock` puts the line after the fixed notice of which account approves, and before the fold.

The line gives the number of entries of `unconfirmed` in the recorded assessment and the worst case of the approval decision. In a body other than the shortest form, the number is a link to the anchor `where-to-look`. In the shortest form, the number has no link, because that form does not list the facts. Each value is a number, a value of a closed list or a fixed text. Thus the line has a maximum length that no run decides.

Third, the line of what the policy did not use gives the minor findings for each policy whose row does not contain `minor`. Before this change, the code compares the policy with `minor-ok`.

`noApprovalLine` needs only the new label of the findings. `reasonWords.findings` in `src/review/publish.ts` gets the text of `minor-ok` for the new value. The sentence on trust in the fold "About this review" does not change.

### The dry run, the log and the line of `publish` (R8)

The dry run and the log print each condition with its data, from the approval decision. For the new value, they print the condition `worst-case` with the worst case and the limit `high`, as the record gives them. No line of them changes its form. The line that `publish` prints before the URL names the policy by its value.

The texts of the reasons `grade` and `worst-case` in `reasonWords` stay. Each text says that a grade is "above the limit of the policy", and that is correct for each of the 2 limits. With the new value, no approval decision has the reason `worst-case`.

### An older run and an older engine (R9)

A run at version 22 or lower keeps its versions. `publish` prepares its publications at version 3 or lower, with the rules and the limits of those versions.

An engine before this change does not know `review.configured@23`, so it skips each run of a pull request that the new engine configures. It refuses to start a run when a file of the settings or a flag gives the new value. The value is not in its list. That applies to each layer. In the operator's file and the clone's file, the engine ignores an unknown name. It refuses an unknown value in each file.

### The script of the acceptance runs (R10)

`npm run approval-of` reads its flag `--policy` against the list of the approving values. Thus the flag accepts the new value when the list contains it. The text of the refusal names each approving value from the same list. The usage line in the script and in the README gets the new value.

### The golden fixture

The new versions change the identity of the checkpoint, so the golden test fails until a new fixture exists. `scripts/golden-checkpoint.ts` gets one more run at version 23. Its policy is the new value, its assessment has the grade `medium`, the worst case `high` and one fact not confirmed. Its publication has a `publish.prepared@4` record with the event `APPROVE`, and a `publish.posted@2` record with the state `APPROVED`.

`npm run golden -- --output test/fixtures/checkpoints/schema-1-29` writes the fixture. The fixtures up to `schema-1-28` stay, and the current engine continues to open and fold each of them. `test/checkpoint/golden.test.ts` gets a case that folds the new run of each fixture from `schema-1-29` on.

### The skills and the README (R11)

The README changes in 5 places. Three are the paragraphs on the values, on the minimum conditions and on the approval block. The fourth is the list of the proposals below those paragraphs, which gets this proposal. The fifth is the usage line of `npm run approval-of`. The skills name the setting and the value `never`, and they list no other value. Thus no text under `skill/` changes.

### The steps of the work

1. The list of the values, the rows of the policies and `approvalOf`, with their tests.
2. The frozen lists, the 2 new versions of events, the new field of the state, the reducers and the golden fixture.
3. The record of the settings at version 10 and the configuration of a run of a pull request at version 23.
4. The words in both languages, the row of the worst case and the line of the facts not confirmed.
5. The description of the setting, the script and the README.
6. `npm run build`, and then `npm run check`, `npm run verify` and `npm run test:contract`.
7. The acceptance runs of R12, after the author approves their cost.

The list gives an order of the work and not the commits. Each commit must pass `npm run check`. Thus the commit that adds the versions of the events also contains the golden fixture and the code that configures a run at version 23.

The contract test is a part of step 6, because the change adds versions of events that a resumed run appends.

## Technical Decisions

### TD1: The record gives the limit `high` for a policy with no limit of the worst case

The condition `worst-case` keeps its fields: `holds`, `worstCase`, `limit` and the grade of the assessor beside a grade of a person. For the new value, `limit` is `high`. The grades have 3 values, and `high` is the highest. Thus "not higher than `high`" is true for each worst case, and it states the rule of the value exactly.

This design rejects a field `limit` that can be null. A null changes the shape of the condition. Then 3 readers of the record must handle it: the form, the dry run and the script. It also rejects a record with no condition `worst-case` for the new value. The schema accepts an approval only when each condition is present and true, and that rule protects each other policy.

The cost is that the record says `high` and the review says "no limit". The form makes that translation in one place, and the requirements define the limit of the worst case with both statements.

### TD2: The new version has its own frozen limits of each policy

`approvalLimitsV1` has one limit for each of 2 values, and the reducers of versions 2 and 3 read it. A newer engine must read an older ledger with the rules of that ledger. Thus this design does not edit that table. `approvalLimitsV2` is a new table with 2 limits for each of 3 values. Only the schema and the reducer of the new version read it.

The reducer does not import the rows of `approvingPolicies` from the module of the review. With such an import, a change to a row changes the rules of each recorded approval. The fold then also depends on a module of the review (TD3 of the review that approves).

### TD3: The ledger checks the 2 limits of the policy, and not only the minimum conditions

After this change, the worst case is no minimum condition (R3). If the reducer checks only the 3 minimum conditions, a defect of `approvalOf` can record an approval of `minor-ok` with a worst case of `high`. Before this change, the reducer refuses that record.

Thus the reducer of the new version checks the 2 limits of the policy from its own frozen table. For `clean` and `minor-ok`, it refuses each record that the reducer of version 3 refuses.

### TD4: One new version of the configuration for each run of a pull request

The engine configures each new run of a pull request at `review.configured@23`, with each of the 4 values. This is the practice of each earlier change that added a recorded setting.

This design rejects a version 23 only for a run whose policy is the new value. With that rule, an engine before this change continues to read a new run with one of the 3 older values. But the engine already writes 2 versions of the configuration: one for a run of a pull request and one for each other run. With that rule it writes 3, and each later change to the record of the settings must then add 3 versions.

The cost is that an engine before this change skips each new run of a pull request. Each earlier change to the record of the settings had the same cost.

### TD5: The line of the facts not confirmed uses the approval decision and the assessment

The condition of the line comes from the approval decision. It uses the limit of the worst case, the worst case and the grade of that record. Thus the line and the approval always agree. The ledger accepts an assessment only when its 2 grades are different exactly when it lists a fact not confirmed. Thus the number of the line is 1 or higher when the line is present.

A grade of a person replaces both grades in the approval decision. Then the 2 grades of the conditions are the same, and the function returns no line. In that case, the line of what the policy did not use gives the 2 grades of the assessor, as before this change.

### TD6: The numbers of the versions are the next free numbers

This design names the versions that are free on 2026-12-19. They are version 10 of the record of the settings, `review.configured@23`, version 3 of the approval decision, `publish.prepared@4` and the fixture `schema-1-29`. A different change can take one of these numbers before this change merges. Then this change takes the next free number, and this document gets the new number in the same commit.

### TD7: A field of the state gives the version of the configuration

Before this change, the fold reads the version of a run from the names of its settings. That is not possible here, because version 10 of the record adds no name. Thus the reducer of version 23 writes a field of the state, and the rules on `publish.prepared` read that field.

This design rejects a rule that uses the content of the settings, such as "each run that records the responses and a policy prepares at version 4". That rule also applies to a run at version 22 that the new engine resumes. The new engine then appends `publish.prepared@4` to that run, and an engine before this change cannot read the run after that. R9 says that such a run keeps its versions.

This design also rejects a rule that uses the value of the policy. With that rule, only a run with the new value uses the new versions. That is the option that TD4 rejects.

## Open Questions

This design has no open question. The requirements have none after the answers of the author on 2026-12-19.

## Test Strategy

### R1 and R9: The setting, its record and an older run

The tests of the settings make sure that each layer accepts the new value and that `config explain` prints the new description. A test configures a run of a pull request with each of the 4 values and reads the policy from `review.configured@23`. A test folds a ledger with `review.configured@22` and makes sure that its publications stay at version 3. Each older golden fixture continues to fold.

Two tests of the fold use 2 runs that have the same settings, one at version 22 and one at version 23. The first test makes sure that the fold refuses `publish.prepared@4` in the run at version 22. The second test makes sure that the fold refuses `publish.prepared@3` in the run at version 23.

### R2 and R3: The approval decision

A test calls the function that decides with each row of Table 2 of the requirements and with each of the 3 approving values. It compares each condition and each reason with the table. A second test records a grade of a person with the new value. It makes sure that the grade `high` prevents the approval and that the grade `medium` permits it.

The tests of the schema make sure that `publish.prepared@4` refuses a record whose limits are not the limits of its policy. The tests of the reducer append an approval that the function cannot compute, and they make sure that the ledger refuses it:

- an approval of the new value with the grade `high`
- an approval of `minor-ok` with the worst case `high`
- an approval of `clean` with the worst case `medium`
- an approval of the new value for a change that edits the repository's file.

Two more tests of the reducer use `publish.prepared@4`. The first test gives a policy that is not the policy of the run. The second test names a finding that a setting leaves, with a value that the run did not record. Each test makes sure that the ledger refuses the record.

### R4 to R7: The form

The tests of the form render an approving review of the new value in English and in Korean, in 4 cases:

- the grade `medium` and the worst case `high`, with 2 facts not confirmed
- the same grades, with one fact not confirmed
- the grade `low` and the worst case `low`
- a grade of a person of `medium`, with an assessment of `medium` and `high`
- the shortest form of the first case.

They make sure that only the first, the second and the fifth case contain the line of R5. They make sure that the second case uses the form for one fact. They make sure that the fifth case has no link. They make sure that the row of the worst case gives the fixed value for no limit in each case.

The tests of the approval block in `test/review/pull-request-approval.test.ts` compare the block of `clean` and of `minor-ok` with fixed texts. Those tests do not change, and they show that the reviews of the 2 values stay. A new test renders an approving review of `minor-ok` with the grade `low`, the worst case `medium` and one fact not confirmed. It makes sure that the block has no line of R5 and that the row of the worst case gives the limit `medium`.

A test renders a comment of the new value for the grade `high`. It makes sure that the line of no approval names the grade with the limit `medium` and does not name the worst case.

### The tests that compare the values with a fixed list

These tests name the approving values in a fixed list or a fixed text, so each one gets the new value:

- the test of the values of `review.approval` in `test/config/settings.test.ts`
- the 2 loops over the approving values in `test/review/approval.test.ts`
- the test of the keys of `findingsReasonLabels` in `test/review/pull-request-approval.test.ts`
- the test of the refusal of `--policy` in `test/replay/approval-of.test.ts`.

### R8 and R10: The dry run, the log and the script

A test of `publish --dry-run` with the fake `gh` makes sure that the lines give the policy and the condition `worst-case` with the limit `high`. A test of the script runs it with `--policy minor-ok-any-worst-case` on a recorded run and reads the conditions. A second test gives an unknown value. It makes sure that the script refuses the value and names the 3 approving values.

### R11: The skills and the README

No text under `skill/` changes. `npm run verify` makes sure that `dist/` is what the sources produce. A person reads the 5 changed places of the README against R11.

### R12: The acceptance runs

The Verification section records each part of the acceptance runs, with the run, the post and the observation.

## Verification

The checks below ran on Linux with Node 26. They ran on the sources of the commit "docs(config): describe the policy minor-ok-any-worst-case", with `dist/` built from those sources. The work has these commits, in this order:

1. "feat(review): give each approving policy a limit of the worst case" gives each row of the policies its 2 limits. The decisions of `clean` and `minor-ok` do not change.
2. "feat(review): add the policy minor-ok-any-worst-case" adds the value, the record of the settings at version 10, `review.configured@23` and `publish.prepared@4`. It also adds the field `worstCaseLimits` of the state and the golden fixture.
3. "feat(review): show the facts not confirmed in an approving review" adds the words in both languages, the row of the worst case with no limit and the line of R5.
4. "docs(config): describe the policy minor-ok-any-worst-case" changes the description of the setting, the script `approval-of` and the 5 places of the README.
5. "docs(changes): record the checks of the policy minor-ok-any-worst-case" writes this section.
6. "chore(dist): rebuild for the policy minor-ok-any-worst-case" builds `dist/`.

Each number of a version in TD6 is free. Thus the change uses the numbers of the design.

`npm run check` passed: lint, typecheck and 4913 tests. Of these tests, 4900 passed, 13 were skipped and none failed. The same 13 tests are skipped before the first commit of the work.

The tests include the golden fixture `schema-1-29`, which the commit "feat(review): add the policy minor-ok-any-worst-case" writes. Its run `/fixture/any-worst-case` is configured at `review.configured@23` with the new value. Its approval at `publish.prepared@4` has the grade `medium`, the worst case `high` and the limit `high`. Each older fixture still opens and folds. The state of each older run gives the value false to `worstCaseLimits`.

Among the new tests, `test/checkpoint/worst-case-fold.test.ts` appends approvals that `approvalOf` cannot compute, and the fold refuses each one. Other tests render the review of the new value in English and in Korean. They also read the dry run of `publish` and the output of the script `approval-of`.

`npm run test:contract` passed with 173 tests and no failure. It also passed with 173 tests at the commit "feat(review): add the policy minor-ok-any-worst-case".

`npm run verify` passed: both artifacts match `dist/`. The build changes only the bundle of the engine, its hash and the version of the Codex plugin. No text under `skill/` or `roles/fragments/` changes. `npm run typecheck` and `npm run lint` passed at each commit of the work.

Part 1 of the acceptance runs of R12 is the checks above.

Part 2 applied `npm run approval-of` with each of the 3 approving values to 13 recorded runs of the copy `deep-review/linkding`. These are the runs of earlier acceptance runs that have an assessment, in the ledgers that the author keeps. Part 2 started no model, and each of its 39 commands exited 0. The script uses the grades of the assessor. It does not evaluate the 2 conditions on the accounts. The table gives each decision, with the conditions that are not true (M1).

| Run | Pull request of the copy | Grade, worst case | `clean` | `minor-ok` | `minor-ok-any-worst-case` |
|---|---|---|---|---|---|
| d9a74797 | 1 | `low`, `low` | findings | approves | approves |
| aeec8aff | 2 | `medium`, `medium` | findings, grade, worst case | findings | findings |
| 8865d196 | 2 | `medium`, `medium` | findings, grade, worst case | findings | findings |
| aa690579 | 3 | `low`, `medium` | findings, worst case | findings | findings |
| 59e36115 | 4 | `high`, `high` | findings, grade, worst case | findings, grade, worst case | findings, grade |
| a396d520 | 8 | `high`, `high` | findings, grade, worst case, continuation | findings, grade, worst case, continuation | findings, grade, continuation |
| 385d9e13 | 8 | `high`, `high` | findings, grade, worst case, continuation | findings, grade, worst case, continuation | findings, grade, continuation |
| 6f43b441 | 8 | `medium`, `medium` | findings, grade, worst case | findings | findings |
| 59fed21f | 9 | `low`, `low` | findings | findings | findings |
| 689c71ed | 9 | `low`, `low` | findings | findings | findings |
| 08316fb3 | 9 | `medium`, `medium` | findings, grade, worst case | approves | approves |
| d1d9360a | 9 | `low`, `low` | approves | approves | approves |
| 3d1af95e | 10 | `low`, `low` | approves | approves | approves |

`clean` approves 2 runs. `minor-ok` and the new value approve the same 4 runs, and they give the same decision in each of the 13 runs. In the 3 runs with the grade `high`, the reasons of `minor-ok` include the worst case. The reasons of the new value do not include it (R7).

No recorded run has the worst case `high` and a lower grade. Thus part 3 needs a new pull request on the copy, as R12 says. The 7 runs of the copy of the acceptance runs of the review that approves are not in a ledger that the author keeps. Their design gives their grades, and no run has a worst case higher than its grade.

deep-review reviewed this pull request in run 95916e7c, on the head "docs(changes): record part 2 of the acceptance runs". The review took 21 min and cost 21.49 USD. It found 12 findings, and each is minor. The decider decided 5 to fix and 6 to leave, and it asked 1 question. The grade is `medium`, and the worst case is `high`.

Finding 4 is the question. It asked if a flat list that a prose sentence introduces can stand inside a headed item of a proposal. The author answered with option 1: such a list stands. Thus the lists of this proposal stay.

`publish --dry-run` showed one comment with 6 comments on lines, because the policy of this repository is `never`. `publish` posted that review, and a second `publish` posted nothing.

The fix pass of the same run cost 2.94 USD, so the run cost 24.43 USD. Its checks passed after the fixes. `deep-review commit` made 6 commits, from "test(helpers): share the leftExisting fixture" to "chore: apply the build check's rewrite".

No fix changes behavior. The fixes share a fixture of the tests and the refinement of `publish.prepared@3` and `@4`. The step of the 2 limits now goes through the other steps of the configuration. The line of the facts not confirmed reads its count from the data of the list that it links to.

After the fix pass, pull request #169 merged into `main`. Thus this branch moved onto that `main`. Each conflict was in `dist/`, and `npm run build` resolved it. No change of `main` touches the ledger or the settings, so the numbers of TD6 stay free.

At the commit "chore: apply the build check's rewrite" on that `main`, `npm run check` passed: lint, typecheck and 4950 tests. Of these tests, 4937 passed, 13 were skipped and none failed. `npm run test:contract` passed with 173 tests, and `npm run verify` passed. `npm run typecheck` and `npm run lint` passed at each of the 25 commits of the branch.

Parts 3 to 5 used the engine of the commit "docs(changes): record the review of the pull request and its fixes", after the fixes. The author approved their cost, with a limit of 60 USD. Each `publish` used a token of the GitHub App of the earlier acceptance runs. GitHub gave the login `deep-review-reviewer[bot]` for that token.

Part 3 did not get the review that it needs. Three changes on the copy got a review, each with `--set review.approval=minor-ok-any-worst-case`. No review had the grade `low` or `medium` and the worst case `high`. The table gives each run.

| Run | Pull request of the copy | Grade, worst case | Findings to fix | Cost |
|---|---|---|---|---|
| 3ae8f608 | 12, remove 2 fields of the API that are always null | `medium`, `medium` | 0, and 1 question | 4.68 USD |
| 715a0e72 | 13, stop the container when the migration fails 5 times | `high`, `high` | 4, of which 1 is major | 5.11 USD |
| 3004d490 | 14, an option, off by default, that deletes asset files that no bookmark names | `high`, `high` | 10, of which 5 are major | 9.44 USD |

In run 3ae8f608, the assessor listed no fact not confirmed. The 2 fields always had no value, and a revert gives them back. Thus no outage, loss of data or effect that is hard to undo was possible. In runs 715a0e72 and 3004d490, the assessor took the bad effect as a confirmed fact. The documented `docker run` command has no policy that starts the container again. A deletion of files cannot be undone when the option is on.

`npm run approval-of` gave no approval for each of the 3 runs with `minor-ok` or with the new value. With the new value, the reasons never include the worst case.

The script also read the review of this pull request, run 95916e7c. Its grade is `medium`, its worst case is `high`, and each finding is minor. With `minor-ok`, the reasons are the worst case and the continuation into the fix pass. With the new value, the only reason is the continuation.

After the third attempt, the author stopped part 3 and part 4. Part 4 needs the change of part 3. M3 needs the approval blocks of parts 3 and 4, so it did not run. The approving review of the new value is thus verified only by the tests and the golden fixture `schema-1-29`. No acceptance run posted it on GitHub.

Part 5 reviewed pull request 4 of the copy, which deletes a column, in run 9c3b4d94. It cost 6.99 USD. The grade is `high`, and 2 critical or major findings are to fix or to ask.

`publish --dry-run` gave the condition `worst-case` as true, with the worst case `high` and the limit `high`. `publish` posted a comment with 2 comments on lines. Its line of no approval names the 2 findings and the grade `high` with the limit `medium`. It does not name the worst case (R7). A second `publish` posted nothing.

The acceptance runs cost 26.22 USD: 19.23 USD for the 3 runs of part 3 and 6.99 USD for part 5. With run 95916e7c, this pull request used 50.65 USD of models.
