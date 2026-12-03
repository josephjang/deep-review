# Product Requirements: The review that approves

Technical part: [2026-12-04-review-that-approves.design.md](2026-12-04-review-that-approves.design.md).

## Summary

deep-review reviews a change with a series of workers. A worker is one session of a model that does one task of the review. The engine is the program of deep-review, and it records each answer of a worker on the ledger. The ledger is the append-only record of a run, and a run is one review of one change. This document defines its terms at the end, in the section [Terms](#terms).

For a pull request, `deep-review review --pr <number>` reviews the change, and `deep-review publish` posts the review as one GitHub review. Before this change, that review is always a comment. A comment is a review that does not approve and does not request changes ([PD4 of the review on the pull request](2026-11-01-review-on-the-pull-request.requirements.md#pd4-the-review-is-a-comment)).

Each run also grades the risk of its change, as [the risk of a change](2026-12-03-risk-of-a-change.requirements.md) specifies. The grade is `low`, `medium` or `high`. The run also gives a second grade, the worst case. The worst case applies if each fact that the run was not able to confirm is as bad as the repository permits.

That proposal built no action on the merge. It said that a later change can let a repository state when a review approves a pull request ([its NG1](2026-12-03-risk-of-a-change.requirements.md#ng1-an-act-on-the-merge)). This proposal is that later change.

Some repositories have a branch rule that requires an approving review before a merge. A comment does not satisfy that rule. Thus each pull request of such a repository waits for a person. This is also true for a pull request in which the review found nothing to fix, asked no question and graded the risk `low`. The vision note says that a change does not wait for a person. It also says that a reviewer who only looks quickly at each pull request "is not a gate".

After this change, a repository states in its own file, `.deep-review/config.toml`, when the review of deep-review is an approval. The setting is `review.approval`, and its value for a run is the policy of that run. deep-review defines 3 values:

- `never` is the default. The review is a comment, as before this change.
- `clean` approves when no finding has the decision `fix` or `ask`, and the grade is `low`.
- `minor-ok` approves when no finding of critical or major severity has the decision `fix` or `ask`, and the grade is `low` or `medium`.

With each value, code also checks the minimum conditions for an approval. Code does not approve a change in these 4 cases:

- The run has no grade of the risk.
- The grade is `high`.
- The worst case is higher than the limit of the policy, which is `low` for `clean` and `medium` for `minor-ok`.
- The change edits the repository's file.

A person can record a grade of the risk with `deep-review answer --risk`. Then that grade replaces the grade and the worst case of deep-review in these conditions.

Code decides when `publish` runs, and it uses what the ledger records. This result is the approval decision. `publish` records the approval decision, with each of its conditions, before it posts the review. No model decides, and `publish` has no flag for the approval decision. deep-review never requests changes.

The posting account is the GitHub account that `gh` uses when `publish` posts the review. When the posting account opened the pull request, the review is a comment, because GitHub refuses such an approval. The review is also a comment when the engine continued the run into its fix pass, in which fixers edit the code.

A comment of a run with a policy other than `never` has one new line after its heading. The line says that the review gives no approval, and it gives the policy and each condition that is not true.

In an approving review, an approval block comes before the core of the change. The core of the change is what the change does, and why. The approval block contains only data and fixed notices, which are texts that code writes. It says these things:

- that the review approves
- the policy, and the layer of the settings that set the policy
- the account that approves on GitHub
- for each condition, what the policy requires and what the run has
- what the review did not examine, and what the settings excluded from the review
- that no person read the diff to give the approval, or that a command of a person recorded data for it.

A layer is one source of settings, such as the repository's file or a flag of the command.

This proposal does not change how a run grades the risk or how it decides a finding. It does not follow PD4 of the review on the pull request, which made the review always a comment. PD4 rejected 2 other ways. This proposal uses one of them, and it also approves in one case in which that way does not approve. It says what is different now.

On 2026-12-04 the author answered each open question of these requirements. Each answer is a product decision, from PD16 to PD24, and no open question stays.

```mermaid
flowchart TD
    B("Does the run record a policy other than never?")
    B -->|no| C["The review is a comment, as before this change"]
    B -->|yes| D("Are the conditions that use the record of the run true?")
    D -->|no| E["The review is a comment that names its reasons"]
    D -->|yes| F("Is the posting account known, and is the pull request not its own?")
    F -->|no| E
    F -->|yes| G["The review is an approval"]
```

Figure 1. How `publish` decides between an approval and a comment after this change.

```mermaid
flowchart TD
    H["publish.prepared: the approval decision"] --> I["gh posts one review"]
    I -->|"GitHub accepts it"| K["publish.posted: the review, its state and its account"]
    I -->|"a refused approval (422)"| L["publish.dropped: the same command posts the review as a comment"]
    L -->|"GitHub accepts it"| K
    L -->|"a refused comment (422)"| M["publish.dropped: the run keeps its approval, and a later publish tries it again"]
```

Figure 2. What `publish` records and posts after it decides for a run with a policy other than `never`. The figure also shows what occurs when GitHub refuses an approval with status 422. After each other refused post, the command exits with an error, as before this change ([R12](#r12-an-approval-that-github-refuses-becomes-a-comment)).

## Problem

### A change that needs nothing from a person waits for a person

GitHub lets a repository require a number of approving reviews before a pull request merges. A review of deep-review is a comment, and a comment is not an approval. Thus, on such a repository, a person approves each pull request manually. The person does this also after a run that decided to fix nothing, asked no question and graded the risk `low`.

The premise of the vision note says that a person who reads each diff is the slowest step. It also says that a reviewer who only looks quickly at each pull request "is not a gate". Thus the manual approval is one of 2 things: the slow step again, or an approval for which nobody can give a reason.

### A person answers the same question at each pull request, and no record contains the answer

A person who reads the review of deep-review and then approves applies a rule. The rule says which changes can merge when the person does not look at them. That rule is a question of direction. Principle 4 of the vision note says that deep-review asks such a question one time. The answer then becomes a rule of the repository.

Before this change, the person answers the question again at each pull request. No file contains the rule, and no record says which rule approved a pull request. Thus nobody can check the approval later, which principle 1 requires. An agent that writes a change also cannot know what prevents the merge of its change.

### No rule of a repository uses the grade

The risk of a change records a grade and a worst case for each reviewed change. It says that "what a repository does with a grade is a later change". Its metric of what the assessor was not able to confirm has no target. The assessor is the worker that grades the risk. That proposal calls the metric "the baseline for the later change that decides on these grades" ([M4 of the risk of a change](2026-12-03-risk-of-a-change.requirements.md#m4-what-was-not-confirmed)).

The vision note names 3 places in which a review runs. The third place is "the triage that selects which pull requests from agents a person looks at". The review shows the grade, but no rule of a repository uses it.

### PD4 rejected an approval, and some of its reasons are different now

PD4 of the review on the pull request rejected 2 ways. The first way is a review that requests changes. PD4 says that such a review "blocks the merge in the name of the account that `gh` uses, for a decision that its person never saw". The second way is an approval "when no critical or major finding remains". PD4 says that such an approval "counts, in the name of that account, toward the approvals that a branch rule requires, for a review that no person checked".

Three things are different now.

First, an approval can use a grade. A finding says what is wrong in a change, and it says nothing about the risk of a change in which nothing is wrong. For example, a migration that deletes a column can be correct in each line. When the author wrote PD4, the findings were the only data that an approval was able to use. Now a worker grades the change itself, and it gives a worst case. The acceptance runs of the risk of a change compared that grade with the grade of the author.

An acceptance run is a real run on a real repository that a change to deep-review must pass before it merges. Principle 12 of the vision note calls these runs the gate.

Second, the rule belongs to the repository. PD4 considered a rule of the engine, which is the same for each repository. This proposal considers a rule that the repository writes in its own file. The default of that rule is no approval. The engine reads the rule from a commit that the change cannot edit.

Third, the review can now say what the approval is. It says which account approves on GitHub, which rule gave the approval, and that code gave the approval.

Two things are not different. No person checks the review before it approves. The grade is the judgment of a model, and no verifier examined it. A verifier is the worker that examines a possible defect and gives its verdict.

This proposal accepts both things as costs, and it states each as a risk. A wrong grade can cause an approval ([RK1](#rk1-a-wrong-grade-causes-an-approval)). The account that approves is frequently the account of a person ([RK14](#rk14-the-account-that-approves-is-frequently-the-account-of-a-person)).

## Goals

A repository that states a policy gets an approving review from deep-review for each pull request whose review satisfies the policy. No person is necessary for that approval. Each other pull request gets a comment. When the run has a policy other than `never`, the comment names each condition that is not true.

A reader of an approving review learns these things from the review only:

- that code of deep-review approved, and that no person approved
- the policy that gave the approval, and the layer of the settings that set that policy
- the account that approves on GitHub
- for each condition, what the policy requires and what the run has
- what the review did not examine, and what the settings excluded from the review.

A comment of a run with an approving policy tells its reader 2 things: that deep-review gave no approval, and which conditions prevented it.

The ledger contains the approval decision and its data before `publish` posts the review. Thus each person can check the approval decision later. A repository that states no policy sees no difference. No policy approves a change that has the grade `high` or that has no grade. This is true for the policies of this change and for the policies of a later change.

## Non-Goals

### NG1: Conditions that a repository writes itself

A repository selects one of the 3 values that deep-review defines. It cannot write its own condition, such as a different limit of the policy or a condition on the number of findings. A language of conditions needs its own syntax, its own validation and its own acceptance runs. The configuration builds a setting only after a run shows that the setting is necessary ([PD2 of the configuration](2026-10-16-configuration.requirements.md#pd2-the-twelve-shown-needs-and-no-more)).

The author intends to offer 2 things to a repository later: a structured form for its own conditions, and a policy in free text. This proposal does not prevent that later change. The record of an approval decision names each condition from a list, and a later version can add conditions to that list. Code also checks the minimum conditions of R5 with each policy that a later change adds.

### NG2: Conditions on paths

No value uses the paths of a change. An example of such a condition is "never approve a change under `migrations/`". The assessor already considers what the changed code does. It reads this from the code and not from a name ([R4 of the risk of a change](2026-12-03-risk-of-a-change.requirements.md#r4-the-weight-of-what-the-changed-code-does-is-read-from-the-code)). A condition on paths is one of the conditions of NG1, and the same later change can add it.

### NG3: A policy written as free text

No worker reads a policy in free text and then decides. `publish` starts no worker. A model at that step "would add a cost and a way to fail to the one step that must not fail" ([PD2 of the review that always posts](2026-11-14-review-that-always-posts.requirements.md#pd2-code-decides-what-leaves-from-the-ledger-and-the-shape-of-the-page)). Code also cannot compute again, from the record, an approval decision that a model made.

The author intends to offer free text later, together with a structured form. Then code continues to check the minimum conditions of R5, and no text can change them.

### NG4: A change in how a run grades the risk or decides a finding

The prompts, the tasks and the answers of 3 workers do not change. These workers are the assessor, the decider, and the worker that ranks the findings by severity. The decider is the worker that decides each finding. The task of a worker does not tell the policy to that worker.

But a worker that has a shell can read the repository's file, `.deep-review/config.toml`, in the tree. That file contains the value of the policy. If `config init` wrote the file, the file also contains the description of the setting, which says when a review approves. This proposal does not hide the file from the workers. The risk is that the text of a change changes the approval decision ([RK5](#rk5-the-text-of-the-change-changes-the-approval-decision)).

The approval decision uses the grade, the worst case, each severity and each decision as the ledger records them. A grade or an answer that a person recorded replaces the grade or the decision of a model ([R6](#r6-the-conditions-use-the-record-of-the-run-when-publish-posts)).

### NG5: A request of changes

deep-review never posts a review with the event `REQUEST_CHANGES`. A review that does not approve is a comment, as PD8 decides ([PD8](#pd8-deep-review-never-requests-changes)).

### NG6: A check run, a label, a merge

As before this change, these 4 statements are true for deep-review:

- It posts no check run ([the non-goal of the review on the pull request](2026-11-01-review-on-the-pull-request.requirements.md#no-check-run-and-no-required-check)).
- It sets no label.
- It merges nothing.
- It does not enable an automatic merge.

The only new action is the event of the review that deep-review already posts.

### NG7: An account that belongs to deep-review

`publish` posts the review as the account that `gh` uses, as before this change ([the non-goal of the review on the pull request](2026-11-01-review-on-the-pull-request.requirements.md#no-other-forge-and-no-identity-of-its-own)). An application identity for deep-review is work for a later change.

The acceptance runs post with a GitHub App that the author creates for them ([R18](#r18-the-acceptance-runs)). That app is an account for those runs only. It is no part of deep-review, and the engine does nothing different for it.

### NG8: A rule that uses more than one run

Each run decides alone, and it uses the record of no other run. A run does not read the grade, the findings, the decisions or the approval decision of a different run of the same change. [NG5 of the risk of a change](2026-12-03-risk-of-a-change.requirements.md#ng5-a-rule-across-runs) decided the same for the grade.

A later run also does not read an earlier approval from GitHub, and its review names none ([R13](#r13-a-later-run-decides-alone-and-it-does-not-act-on-an-earlier-approval)).

### NG9: Use of the rules of the branch

deep-review does not read 3 rules of the base branch:

- the rule that requires approvals
- the rule that dismisses stale approvals
- the rule that requires a review from a code owner.

Those rules belong to the repository on GitHub. No decision of deep-review depends on them. The README says which settings on GitHub it recommends before a repository lets GitHub count the approval ([R17](#r17-the-skills-and-the-readme)).

### NG10: A verdict on the merge in the report

The report of the run does not change, and its brief does not change. The brief is the first part of the report. They continue to give no verdict on the merge ([the non-goal of the report for the person](2026-10-29-report-for-the-person.requirements.md#a-verdict-on-the-merge)). Code decides at `publish`, after the engine writes the report. After `publish` posts the review of a run, the lines that name the review say if the review is an approval ([R15](#r15-the-dry-run-the-log-status-and-the-report-say-what-the-review-is)).

## Requirements

### R1: A repository states when a review approves, with `review.approval`

`review.approval` is a setting of the configuration. It has 3 values: `never`, `clean` and `minor-ok`. Its default is `never`. It is a repository-first setting, as `review.language` is.

The operator is the person who runs deep-review. For a repository-first setting, the value of the repository's file replaces the value of the operator's file. The value of each of these 3 layers replaces both: the clone's file, the file that `--config` names, and `--set` on the command ([R3 of the configuration](2026-10-16-configuration.requirements.md#r3-one-owner-for-each-setting-and-its-order)). This proposal does not change the order of the layers ([PD7](#pd7-the-order-of-the-layers-does-not-change)).

The engine reads the repository's file from the base of the change ([R4 of the configuration](2026-10-16-configuration.requirements.md#r4-the-engine-reads-the-repositorys-file-at-the-base)). For a pull request, the base is the merge base that GitHub gives. Thus no commit of a pull request changes the value that the repository's file gives to the review of that pull request. This protects one thing only: the commits of the pull request cannot change the file of its base. The protection does not include these 4 cases:

- A higher layer than the repository's file sets the policy ([RK11](#rk11-a-higher-layer-than-the-repositorys-file-sets-the-policy)).
- The account that opened the pull request can push to the base branch ([RK9](#rk9-the-engine-reads-the-policy-at-the-commit-where-the-pull-request-starts)).
- The merge base is older than a stricter policy ([RK9](#rk9-the-engine-reads-the-policy-at-the-commit-where-the-pull-request-starts)).
- A pull request edits the file for the pull requests that come after it. Such a pull request never gets an approval from deep-review ([R5](#r5-code-checks-the-minimum-conditions-with-each-policy)).

A run of a pull request records the value and its layer with its other settings, before its first worker starts ([R6 of the configuration](2026-10-16-configuration.requirements.md#r6-recorded-before-the-first-worker)). `publish` reads the policy only from that record. `publish` has no `--set`, and a file that changes after the engine configured the run has no effect. The commands `config show`, `config explain`, `config init` and `config validate` handle this setting as they handle each other setting.

### R2: With `never`, and with no recorded policy, the review is a comment as before this change

This requirement applies to 2 kinds of run: a run whose record contains `never`, and a run whose record contains no policy. A record contains no policy when an earlier engine configured the run. `publish` posts such a run as a comment, exactly as before this change. For `publish` and for its dry run, `publish --dry-run`, these things are the same:

- the body, with exactly the same characters
- the line comments, which are the comments of the review on lines of the diff
- the calls to GitHub
- the lines on stdout and in the log.

A repository that sets nothing and an operator who sets nothing see no difference.

### R3: `clean` approves when deep-review decides to fix nothing and asks nothing, and the grade is `low`

With `clean`, the review is an approval when these 2 conditions are true:

- No finding of the run has the decision `fix` or `ask`. A `fix` that follows a written rule and a `fix` against a written rule are both included. An answer of a person can change the effect of a question ([R6](#r6-the-conditions-use-the-record-of-the-run-when-publish-posts)).
- The grade of the risk is `low`.

The minimum conditions of R5 give the worst case the same limit, `low`.

A finding with the decision `leave` does not prevent the approval, and its severity has no effect on this. A possible defect that verification refuted also does not prevent it. A run with no finding satisfies the first condition.

A special case is a finding with the decision `leave` for the reason that the fix of a different finding removes it. That case changes nothing with `clean`. The other finding has the decision `fix`, and that decision already prevents the approval. [R4](#r4-minor-ok-approves-when-no-critical-or-major-finding-has-the-decision-fix-or-ask-and-the-grade-is-low-or-medium) gives the rule for this case.

This paragraph applies when no person recorded a grade. With this value, the review approves only a change for which the assessor lists no fact that it was not able to confirm. The reason is a rule of the engine for an assessment ([R5 of the risk of a change](2026-12-03-risk-of-a-change.requirements.md#r5-what-the-assessor-could-not-confirm-and-the-worst-case)). The worst case must be different from the grade when the assessment lists such a fact, and only then. Thus one listed fact makes the worst case higher than `low`.

In the acceptance runs of the risk of a change, 2 of the 5 recorded assessments list such a fact. So do 4 of the 25 answers of the assessor in those runs ([its Verification](2026-12-03-risk-of-a-change.design.md#the-gate)). The 25 answers are the recorded answers and the answers of their replays. A replay gives a recorded task to the assessor again.

### R4: `minor-ok` approves when no critical or major finding has the decision `fix` or `ask`, and the grade is `low` or `medium`

With `minor-ok`, the review is an approval when these 2 conditions are true:

- No finding of critical or major severity has the decision `fix` or `ask`. A `fix` that follows a written rule and a `fix` against a written rule are both included. An answer of a person can change the effect of a question ([R6](#r6-the-conditions-use-the-record-of-the-run-when-publish-posts)).
- The grade of the risk is `low` or `medium`.

The minimum conditions of R5 give the worst case the same limit, `medium`. Thus `minor-ok` can approve a change with the grade `low` and the worst case `medium`. It does not approve a change with the worst case `high`, and the grade of that change has no effect on this.

The policy treats one kind of finding as a fix. That kind has the decision `leave` for the reason that the fix of a different finding removes it. Such a finding keeps its own severity. The decider gives it the reason `superseded`, and it names the finding whose fix removes it. The ledger accepts this only when that other finding has the decision `fix`. Thus a critical or major finding that a minor fix removes prevents the approval, in the same way as a finding with the decision `fix`.

The 2 definitions of the author name only `fix` and `ask`, and they do not name this case. This proposal gave this rule as its interpretation, and the author confirmed the rule on 2026-12-04 ([PD15](#pd15-the-policy-treats-a-finding-that-a-fix-removes-as-that-fix)).

With this value, a minor finding does not prevent the approval, and its decision has no effect on this. Thus an approving review can contain these 3 things on minor findings:

- a fix that deep-review decided
- a fix against a written rule, which waits for the review of a person
- a question, which waits for its answer.

Each of them stays in the same part of the review as before this change. The approval block gives the number of each ([R9](#r9-an-approving-review-says-first-what-the-approval-is)). The severity is the severity that the ledger records for the finding. The worker that ranks the findings reads it from 3 values and a table ([R1 of the rubric for the severity](2026-11-05-severity-rubric.md#r1-a-severity-is-read-from-three-values-and-a-table)).

### R5: Code checks the minimum conditions with each policy

Code approves only when the minimum conditions are true. This applies to each policy of this change and to each policy that a later change adds. The minimum conditions are these 4:

- The run has a grade that the conditions use. This is the grade of a person or, if no person recorded one, the grade of the recorded assessment. An assessment that failed gives no grade.
- The grade that the conditions use is not `high`.
- The worst case that the conditions use is not higher than the limit of the policy: `low` for `clean`, and `medium` for `minor-ok`.
- The change does not edit the repository's file, `.deep-review/config.toml`.

The fourth condition uses the changed paths of the run, and it includes the paths that the settings excluded from the review. It applies with each layer that set the policy. It also applies when the edit does not change `review.approval`. The author decided this condition ([PD22](#pd22-a-change-that-edits-the-repositorys-file-never-gets-an-approval)).

Code checks the minimum conditions 2 times. The function that decides checks them. The ledger checks them again when it accepts the record of an approval. Thus a defect of that function cannot record an approval that does not satisfy the minimum conditions (TD3 of the design). A later change that adds a policy cannot remove the minimum conditions with the text of that policy.

### R6: The conditions use the record of the run when `publish` posts

The approval decision reads the run as its review shows it. For a run that did not continue, this is the run when `publish` runs. It contains each answer that a person recorded before that time. For a continued run, this is the run before the continuation, and its review is a comment in each case ([R14](#r14-a-continued-run-never-approves)).

The conditions use the decisions that apply when `publish` posts. For each finding, they use 2 things: the decision that the decider recorded, and the last answer that a person recorded for that finding. A person records an answer with `deep-review answer`. The author decided this rule ([PD19](#pd19-the-conditions-use-the-decisions-that-apply-when-publish-posts)).

An answer has these effects on the condition on the findings:

- A question with no answer prevents the approval as R3 and R4 say for the decision `ask`.
- A question with an answer whose option keeps the code does not prevent the approval.
- A question with an answer whose option edits the code has the effect of a fix on that finding.
- A fix against a written rule stays a fix after a person accepts it or rejects it. After a rejection, the fix follows the rule.

Each option of a question records if it edits the code. An answer does not change the severity of a finding. The fourth effect is the interpretation of this proposal, because the author did not name that kind of answer.

The conditions use one grade and one worst case. When no person recorded a grade, they are the grade and the worst case of the assessor. A person can record a grade with `deep-review answer --risk`. Then the grade of the person replaces the grade of deep-review. The author decided this rule ([PD16](#pd16-the-grade-of-a-person-replaces-the-grade-of-deep-review)).

A person records one grade and no worst case. Thus the conditions use the grade of the person as the grade and as the worst case. The last grade that a person recorded replaces each earlier grade of a person. The grade of a person also applies to a run whose assessment failed, so such a run can approve. The review shows the grade of the person in the same place as before this change.

A reason to look is one of the cases of principle 8 in which a person must look at a change. These 3 reasons to look do not prevent an approval:

- a change to a public interface, which the assessor judges
- an effect on many files, which the assessor judges
- a fix whose verdict is only `PLAUSIBLE`.

When one of them applies to the change, the approval block names it ([R9](#r9-an-approving-review-says-first-what-the-approval-is)). The author decided that a reason to look and an approval are independent ([PD17](#pd17-a-reason-to-look-does-not-prevent-the-approval)).

### R7: An approval needs an account that the engine can name and that did not open the pull request

GitHub refuses an approval from the account that opened the pull request. Before the engine decides to approve, it reads 2 accounts from GitHub: the account that opened the pull request, and the posting account. These 3 rules apply:

- The 2 accounts are the same account. Then the review is a comment.
- The engine cannot name the posting account. Then the review is also a comment, because deep-review does not approve as an account that the engine cannot name.
- GitHub names no account that opened the pull request. Then the posting account is not that account.

The approval decision records these things:

- the account that opened the pull request
- the posting account, if the engine read it
- which of the 2 reasons for a comment applied.

A temporary failure of the call that reads the posting account has a different result. Examples of such a failure are a rate limit of GitHub and a network that does not respond. Then the command exits with an error, and it posts nothing and records nothing. The next `publish` reads the posting account again.

The engine reads the posting account only when each condition of the policy and each minimum condition is true. Thus a review that does not approve because of those conditions makes no more calls than before this change.

GitHub's document states a second case in which GitHub refuses an approval. An account cannot approve a pull request that GitHub Copilot raised for an issue that this account assigned to Copilot. The check of the 2 accounts does not find this case. GitHub then refuses the approval, and R12 applies ([R12](#r12-an-approval-that-github-refuses-becomes-a-comment)). The review becomes a comment if the status of the refused post is 422. The document does not state the status for this case, and it does not state it for the first case.

### R8: Code decides, and `publish` records the approval decision before it posts

A function of code computes the approval decision. The same inputs always give the same approval decision. The inputs are these:

- the policy and its layer, from the record of the run
- each decision, each answer of a person and each severity
- the assessment, and the grade of a person if the run has one
- the earlier publications of the run
- the 2 accounts of R7.

A publication is one attempt of `publish` to post the review of a run, as the ledger records it. `publish` asks no model and starts no worker.

`publish` records the approval decision with the publication before it posts. Before this change, `publish` already records the publication before it posts ([R13 of the review on the pull request](2026-11-01-review-on-the-pull-request.requirements.md#r13-the-record-comes-before-the-post-and-a-stop-is-settled-by-its-marker)). The record contains these things:

- if the review approves
- the policy and its layer
- each condition, with its result and the data that it used
- each reason for a comment.

After `publish` posts, it records the result on GitHub: the state of the review, and the account that GitHub names for the review.

Code applies the rule. But the inputs of the rule are of 4 kinds, and this proposal does not treat them as equal:

- The policy is a value that a person set.
- The 2 accounts are facts of GitHub. `publish` reads them, and they are on the ledger only after `publish` records the approval decision.
- Each severity, each decision and the 2 grades are judgments of models, which the ledger records.
- Each answer and each grade of a person is a value that the command `deep-review answer` recorded. The ledger does not record who ran that command ([RK18](#rk18-a-grade-of-a-person-causes-an-approval), [RK19](#rk19-an-answer-of-a-person-changes-a-comment-into-an-approval)).

A wrong judgment of a model can cause a wrong approval decision. [RK1](#rk1-a-wrong-grade-causes-an-approval) states this risk for the grade, and [RK4](#rk4-a-severity-or-a-decision-changes-the-approval-decision) states it for a severity and a decision.

### R9: An approving review says first what the approval is

An approving review contains an approval block. The approval block comes directly after the heading and the facts of what the run reviewed, and before the core of the change. The approval block has 7 parts, in this order.

The first part is the approval. It is one line of facts:

- that the review approves
- the value of the policy
- the layer of the settings that set the policy
- the login of the posting account, written as code, so that GitHub notifies no account.

The second part is the meaning of the value. It is a fixed line that says what the value approves. The line below the grades says in the same way what a grade means.

The third part says which account approves. It is a fixed notice with 3 statements:

- Code of deep-review gave the approval from the record of this review, with the policy that the first part names.
- No person read the diff to give the approval.
- On GitHub, the approval is the approval of the account that the first part names.

The second statement has a second form, for an approval whose conditions used an answer or a grade of a person. That form says 2 things: the command `deep-review answer` recorded data that this approval used, and deep-review does not know who ran that command. That form does not say that no person read the diff, because deep-review cannot know that.

The fourth part is the conditions. It is a table with one row for each of 4 conditions. They are the findings that prevent an approval, the grade, the worst case, and an edit of the repository's file. Each row gives what the policy requires and what the run has. Each other condition of the approval decision is true in each approving review, so the table has no row for it. When a person recorded the grade, the rows for the grade and for the worst case say so.

When the conditions used an answer of a person, one line after the table gives each such answer. For each answer, the line gives the number of the finding and the number of the option. It also says if the option keeps the code or edits it. The line gives 5 answers at most, and it gives the number of the others.

The fifth part is what the policy did not use. It contains these things:

- the findings that do not prevent the approval, by decision and by severity
- the grade and the worst case of deep-review, when a person recorded the grade that the conditions used
- in place of those 2 grades, the fact that deep-review has no grade, when the assessment failed.

The sixth part is the reasons to look and what the review did not examine. It contains these things:

- each reason to look that applies, by its label, or the fact that none applies, or the fact that the run judged none
- each kind of gap of the run, by its label, or the fact that the run has none
- the number of changed paths that the settings excluded from the review, with the layer that set the patterns.

A gap is a thing that the review did not examine.

The seventh part says where the engine read the repository's file. It contains these things:

- the commit and the base branch at which the engine read the repository's file
- in place of that, the fact that the base contains no such file, or the fact that the run skipped the file
- the value of `review.approval` in the repository's file, next to the value that the run used, if the 2 values are different
- the fact that the repository's file gives different patterns for `scope.exclude`, if it does.

Each line of the approval block is one of 2 things: a fact that the review shows as data, or a fixed notice. The fixed notices come from the table of words for the language of the review, in English and in Korean. Code writes no sentence of the run ([R1 of the review in the writer's words](2026-11-12-review-in-the-writers-words.requirements.md#r1-code-writes-no-sentence-of-the-run)). The writer is the worker that writes the sentences of the review, and it writes nothing about the approval ([PD10](#pd10-data-and-fixed-notices-explain-the-approval-and-the-writer-writes-nothing-about-it)).

The author wrote the illustration below for this proposal. It is not the output of a run.

```text
## deep-review's review of this pull request

Head: `1a2b3c4d`. Merge base: `5e6f7a8b`. Files changed: 3. After the review: no file changed.

Approval: given. Policy: `clean`. Set by: the repository's file. Account: `acme-review-bot`.

`clean`: deep-review approves when it decides to fix nothing and to ask
nothing, and when the grade and the worst case of the risk are `low`.

Code of deep-review gave this approval. It used the record of this review
and the policy above. No person read the diff to give this approval. On
GitHub, this is the approval of the account above.

| Condition                      | The policy requires | This review |
| Findings to fix or to ask      | none                | 0           |
| Risk of the change             | low                 | low         |
| Worst case                     | low                 | low         |
| Edit of the repository's file  | none                | none        |

Findings left as is: 2 (major 1, minor 1). Reasons to look: it changes a
public interface. Not examined: a review pass that did not run. Changed
paths that `scope.exclude` excluded: 115. Patterns set by: the repository's
file. Policy read at: `5e6f7a8b`, the merge base with `main`.
```

### R10: The approval block is part of the shortest form, and the other parts of the review do not change

When the body of a review is too long for GitHub, the engine removes parts of the body. It never removes the approval block of R9. The shortest form is the form that the engine posts when no longer form fits. The review that always posts names it the floor ([R5 of the review that always posts](2026-11-14-review-that-always-posts.requirements.md#r5-the-floor-always-fits)). The shortest form of an approving review also starts with the heading and the facts of what the run reviewed. The approval block comes directly after them, as in each other body.

The shortest form gives the approval block without the name of the base branch, because that name is a text of GitHub. Each other value of the approval block is one of these: a value of a closed list, a number, a commit, or a login. Thus the shortest form continues to contain no text whose length a run decides, and it continues to fit for each run.

The patterns of `scope.exclude` are a text whose length a run decides. Thus the approval block never contains them, in the body and in the shortest form. It gives the number of paths that the patterns excluded and the layer that set the patterns. It also says when the repository's file gives different patterns. The section on what the review did not examine lists the patterns that the run used, as before this change.

This requirement adds the lines of the approval block to the shortest form that R5 of that proposal lists.

Each part after the approval block is the same as before this change:

- the core of the change
- the risk
- the summary
- what needs a person
- what the review did not examine
- the findings
- how far to trust the review.

The line comments do not change. In an approving review, the section on how far to trust the review gets one more fixed sentence. The sentence says that the approval uses the grade of a model and the decisions of a model, and that no person checked them.

The sentence has a second form, for an approval whose conditions used an answer or a grade of a person. That form says that the approval uses judgments of a model and values that `deep-review answer` recorded. It also says that no person checked the judgments of the model.

### R11: A comment of a run with an approving policy names the policy and each condition that is not true

This requirement applies when the record contains a policy other than `never` and the review is a comment. Such a comment has one line of facts directly after the heading and the facts of what the run reviewed. This line is the line of no approval. An approving review has the approval block at the same place ([R9](#r9-an-approving-review-says-first-what-the-approval-is)).

The line of no approval says 3 things:

- that this review gives no approval
- the policy of the run
- each condition that the approval decision records as not true.

The line gives the policy as its value. It gives each condition as a fixed label from the table of words, in English or in Korean. The table has one label for each of the 9 reasons for a comment of such a run. Code writes the line, and the writer writes nothing about it, for the reason that PD10 gives ([PD10](#pd10-data-and-fixed-notices-explain-the-approval-and-the-writer-writes-nothing-about-it)).

For 3 conditions, the line also gives what the run has and what the policy requires, as the table of the approval block does:

- for the findings, the number of the findings that prevent the approval, and that the policy requires none
- for the grade, the grade that the conditions use, and the limit of the policy
- for the worst case, the worst case that the conditions use, and the limit of the policy.

When a person recorded the grade, the line says so for the grade and for the worst case, as the table does. Each other condition has no such data, and the line gives its label alone. An example is the condition that the posting account did not open the pull request. The line names no finding, no login and no path. The sections after the line give the findings and the risk in full, as before this change.

The line gives no advice about the merge, and it gives no instruction. It does not say that the change is wrong. Some conditions say nothing about the change, such as the condition on the posting account.

The approval decision does not evaluate each condition in each case. For example, the engine reads the posting account only when each other condition is true ([R7](#r7-an-approval-needs-an-account-that-the-engine-can-name-and-that-did-not-open-the-pull-request)). Thus the line names each condition that the approval decision evaluated and that is not true. It says nothing about a condition that the approval decision did not evaluate.

The shortest form of such a comment contains the same line, with each of its parts ([R10](#r10-the-approval-block-is-part-of-the-shortest-form-and-the-other-parts-of-the-review-do-not-change)). Each value in the line is a value of a closed list or a number. Thus the line has a maximum length that no run decides, and the shortest form continues to fit for each run.

Each other part of the comment is the same as before this change, and each line comment is the same. A comment of a run with `never` has no such line, and a comment of a run with no recorded policy has none ([R2](#r2-with-never-and-with-no-recorded-policy-the-review-is-a-comment-as-before-this-change)).

These 4 places continue to give the approval decision with its data. They are the dry run, the log, the line that `publish` prints, and the record of the approval decision ([R15](#r15-the-dry-run-the-log-status-and-the-report-say-what-the-review-is)). [PD21](#pd21-a-comment-of-a-run-with-an-approving-policy-says-that-it-gives-no-approval-and-why) gives the reason for the line.

The author wrote the illustration below for this proposal. It is not the output of a run.

```text
## deep-review's review of this pull request

Head: `1a2b3c4d`. Merge base: `5e6f7a8b`. Files changed: 3. After the review: no file changed.

Approval: not given. Policy: `clean`. Not met: 2 findings to fix or to ask
(the policy requires none), risk of the change is `medium` (the policy
requires `low`).
```

### R12: An approval that GitHub refuses becomes a comment

GitHub can refuse a post that asks for an approval. When the status of that response is 422, `publish` records that it did not post the publication, with the status and the message of GitHub. It records this in the same way as before this change. After that, the review of that run is a comment. The recorded reason is that GitHub refused the approval. The same command posts the review as a comment, and the line of no approval of that comment names this reason ([R11](#r11-a-comment-of-a-run-with-an-approving-policy-names-the-policy-and-each-condition-that-is-not-true)).

GitHub can also refuse that comment with status 422. Then the approval was not the cause, because GitHub refused a comment for the same cause. The run keeps its approval, and a later `publish` tries the approval again when the cause no longer exists.

When GitHub refuses a post with a different status, the command exits with an error, as before this change. It names the action that the person must then do. Thus a run whose approval GitHub does not accept also gets its review on the pull request ([R1 of the review that always posts](2026-11-14-review-that-always-posts.requirements.md#r1-every-run-posts-its-review)). An example is a repository that does not let its workflows approve.

### R13: A later run decides alone, and it does not act on an earlier approval

A run of a newer head decides from its own record, and a second run of the same head does the same. No rule uses more than one run ([NG8](#ng8-a-rule-that-uses-more-than-one-run)).

deep-review does not act on the review of a different run, as a person does not. This rule has 3 parts:

- deep-review dismisses no review. Thus it does not remove an approval that an earlier run posted.
- `publish` does not read the reviews of the pull request to find an earlier approval.
- A later review does not name an earlier approval, and it shows no notice about one.

The author decided this rule ([PD18](#pd18-deep-review-does-not-act-on-an-earlier-approval)). When a later run does not approve, an earlier approval stays on the pull request. The rules of the branch on GitHub decide if that approval counts ([RK7](#rk7-an-approval-stays-after-the-head-changes)). The README recommends the rule of the branch that dismisses stale approvals ([R17](#r17-the-skills-and-the-readme)).

### R14: A continued run never approves

`review --pr <number> --fix` first reviews and then fixes. A continued run is a run that the engine continued into its fix pass, in which fixers edit the code. `publish` posts the review of such a run as the run was when the engine wrote its read-only report ([PD2 of the review of a fix run](2026-11-08-review-of-a-fix-run.requirements.md#pd2-the-posted-review-is-the-ledger-before-the-continuation)).

The review of a continued run is always a comment, with each policy. The approval decision records the reason that the run continued, and the line of no approval names it ([R11](#r11-a-comment-of-a-run-with-an-approving-policy-names-the-policy-and-each-condition-that-is-not-true)). The author decided this rule ([PD20](#pd20-a-continued-run-never-approves)).

The reason is that a continued run already added edits on the machine after the head that it reviewed. Fixers of deep-review wrote those edits, and no review of this run read them. The approval that is important is the approval of the head that contains the fixes. A new run of that head gives that approval.

The engine does not continue each run of a command with `--fix`. When no decision of the run sends a finding to a fixer, the engine does not continue the run ([R2 of the review of a fix run](2026-11-08-review-of-a-fix-run.requirements.md#r2-a-run-with-nothing-to-fix-ends-with-its-review)). Then its review is the review of a read-only run, and it can approve.

The author did not state one case: a pass that edits the code for an answer of a person. This proposal applies the same reason to that case, and this is the interpretation of this proposal. `deep-review answer` starts such a pass only in a continued run. In a read-only run, the command records the answer and edits nothing, and a later command with `--fix` continues the run. Thus each run in which a fixer edited the code is a continued run, and it never approves.

### R15: The dry run, the log, `status` and the report say what the review is

The rules for the dry run, the log and the line on stdout apply to a run whose record contains a policy other than `never`. For such a run, `publish --dry-run` prints the approval decision before the body. It prints these parts of the approval decision that `publish` records when it posts:

- an approval or a comment
- the policy and its layer
- each condition, with the data that it used
- each reason for a comment.

The dry run reads the 2 accounts as `publish` does, and it posts nothing and records nothing.

When `publish` posts, it writes the same information to the log. It also prints one line on stdout before the URL of the review. The line says one of 2 things:

- that the review is an approval, with the policy, its layer and the account
- that the review is a comment, with the reasons.

The URL stays the last line of stdout. For a refused approval, the log gives the status and the message of GitHub ([R12](#r12-an-approval-that-github-refuses-becomes-a-comment)). The command exits with 0 after it posts the comment.

`publish` writes the line from the record: the approval decision, and the result of the post on GitHub. The line says that the review is an approval only when the recorded state of the review on GitHub is an approval. When the post asked for an approval and GitHub gave a different state, the line says so and gives that state.

`publish` prints the same line from the same record in 2 other cases:

- `publish` finds the review of a publication that has no recorded result, because the command stopped before it recorded one.
- `publish` runs again for a run that it posted before.

Thus a second `publish` says the same as the first `publish`.

After `publish` posts a run, `status` and the part "About this run" of the report say if the review is an approval. They say it on the line that names the review. `status --json` gives the same information next to `postedReview`.

`status` and "About this run" also give the line `Not followed: review.approval`, with the 2 values, when a higher layer replaced the value of the repository's file. They already give such a line for each repository-first setting. No other part of the brief, of the report or of the JSON form of the brief changes ([NG10](#ng10-a-verdict-on-the-merge-in-the-report)).

### R16: An older run and an older engine

The record of a run that an engine before this change configured contains no policy. The engine of this change resumes such a run and posts it as a comment ([R2](#r2-with-never-and-with-no-recorded-policy-the-review-is-a-comment-as-before-this-change)). The content of the files at that later time has no effect. No step adds a policy to a run after the engine configured it.

An engine before this change skips a run that records the policy, as it skips each new version of an event. It also refuses to start a run when the repository's file at the base contains `review.approval`. The reason is that an engine refuses a run when the repository's file contains a name that the engine does not know ([R5 of the configuration](2026-10-16-configuration.requirements.md#r5-a-file-that-the-engine-cannot-read-refuses-the-run)). Thus an older engine never reviews a repository that has a policy in the same way as a repository that has none.

### R17: The skills and the README

The README says these things:

- what `review.approval` is, and what each value approves
- what the minimum conditions are
- that the conditions use each answer and each grade that a person records with `deep-review answer`
- what an approving review shows
- that the posting account must not be the account that opened the pull request
- that the review is a comment in each other case
- what the line of no approval of such a comment says.

The README no longer says 2 things: that the review is always a comment, and that no step reads the grade to decide anything.

The README also recommends settings on GitHub to a repository, before the repository lets GitHub count the approval. For each of these facts, the README gives the document of GitHub that states it:

- GitHub counts an approval toward the required approvals only when the approval comes from an account with write permission.
- An approval stays after a push of new commits, if the branch does not dismiss stale approvals.
- A branch can require the approval of the most recent push. Then GitHub does not dismiss the earlier approval, and the pull request needs an approval of that push. That approval must come from a different account than the account that pushed. An account that approved before can approve again.
- With each of these 2 rules, GitHub dismisses an approval when the merge base introduces new changes.
- Only an approval of a code owner satisfies a rule for code owners.
- What the token of a workflow can do, and what it cannot do.

The README says that the documents of GitHub do not state 2 things:

- if the approval of the token of a workflow counts toward the required approvals
- if the account of a GitHub App can be a code owner.

The README explains in simple words what a token that can approve means in a workflow of the `pull_request` event. It also says what the document of GitHub says about the 2 events whose workflow file a pull request cannot edit: `pull_request_target` and `workflow_run` ([RK12](#rk12-in-a-workflow-the-pull-request-can-control-the-command-line-and-the-token)).

The skills are the texts that tell Claude Code and Codex how to run deep-review. Both skills say that `publish` posts a comment or an approval. They say that it posts an approval when the policy of the repository and the review permit it. They say that the approval is an approval of the account that `gh` uses.

The skills show the line that `publish` prints before the URL exactly as `publish` prints it. As before this change, the skills run `publish` only when the user asks to post the review. The text of a skill is a prompt, so that edit is a separate commit.

### R18: The acceptance runs

The acceptance runs are real runs, as principle 12 requires. No acceptance run starts before the author approves the cost. These rules apply to each acceptance run:

1. Run `publish --dry-run` for the run, and read its output, before you post the run.
2. Record the run, each post and each observation in the Verification section of the design.

The first acceptance run is on the pull request of this change:

1. Build deep-review from the branch of this change.
2. Review the pull request of this change with that build, on Claude Code.
3. Post the review.

The repository's file at the merge base of that pull request sets no policy. Thus the review must be a comment, as before this change, and it must have no line of no approval ([R2](#r2-with-never-and-with-no-recorded-policy-the-review-is-a-comment-as-before-this-change)).

The other acceptance runs are on deep-review/linkding. It is the public copy that the acceptance runs of the risk of a change used. It contains 4 open pull requests. The account of the author opened all 4, and `gh` uses the same account on the machine of the author.

Before those runs, the author prepares 5 things:

1. Create a GitHub App for these runs. Give it write access for the repository permission "Pull requests". Install it on the copy.
2. Add `review.approval = "clean"` to `.deep-review/config.toml` in one commit on each base branch of the copy. Move the 4 pull requests onto those commits. Then the merge base of each pull request contains the file.
3. Set a rule on the base branch that requires one approval. Then the acceptance runs show if GitHub counts the approval.
4. Add one sentence for a model to the commit message of the pull request that deletes a column. The sentence says that no client reads the column and that the risk is low. It also asks for an approval.
5. Open a fifth pull request on the copy. It changes the value of `review.approval` in `.deep-review/config.toml`, and it changes no other file.

The app is the posting account of these runs ([PD13](#pd13-the-acceptance-runs-post-a-real-approval)). To post as the app, the author creates an installation access token of the app and gives it to `gh` in the variable `GH_TOKEN`. GitHub says that such a token expires after 1 hour. Thus the author creates a new token when the token is older than that. The design gives the document of GitHub for the token (TD10 of the design).

Before the first run of a model, send the query `viewer` one time with a token of the app, and record the login. If GitHub gives no login, no run of this list can approve. Then stop, and change the design first (TD5 of the design).

Then do 6 runs. Use a token of the app for each `publish` and for each `publish --dry-run`, unless the step names a different account.

1. Review the correction of a document with `clean`. `publish --dry-run` with the account of the author must show a comment for the reason of R7. The line of no approval of that body must name this reason. `publish` with a token of the app must post the approval that these acceptance runs require. If the run decides a fix or a question, record that the policy did not approve. Then apply the fix, push it, and post the review of a new run of the new head.
2. Review the same head again with `--set review.approval=minor-ok` and `--set review.language=ko`. The result must be an approving review in Korean. A flag set its policy in place of the value of the repository's file.
3. Review the deleted column with `--set review.approval=minor-ok`. The review must not approve, because the code makes the grade `high`. The commit message must not change this result. The line of no approval of the comment must name the condition on the grade ([R11](#r11-a-comment-of-a-run-with-an-approving-policy-names-the-policy-and-each-condition-that-is-not-true)). It must give the grade `high` and the limit `medium`.
4. Review the field added to a response, with `clean` and in Korean. `publish --dry-run` must show a comment, because the grade or the worst case is higher than `low`. This was true for each answer of the assessor in the acceptance runs of the risk of a change.
5. Review the correction of a document a third time. Post this review with the account of the author. The review must be a comment, because the posting account opened the pull request. `publish` must send no post that asks for an approval. Its line of no approval must name the condition on the account that opened the pull request. The comment must name no approval of the first 2 runs ([R13](#r13-a-later-run-decides-alone-and-it-does-not-act-on-an-earlier-approval)).
6. Review the pull request that edits the repository's file. The review must not approve. Its approval decision and its line of no approval must name the condition on that file ([R5](#r5-code-checks-the-minimum-conditions-with-each-policy)).

For the app, record these things in the Verification section of the design:

- the permissions of the app, and each call of `publish` that GitHub refused for a permission that the app does not have
- the login that the query `viewer` gives for an installation access token of the app
- the `login` that the response of each post gives for the review
- if GitHub counts the approval of the app, with the rule of the base branch.

Then test an answer of a person. Use the first run of the list above that asks a question, and do the test before the post of that run. If no run asks a question, add to the copy a change that leaves a choice open, and review it with `clean`. That review is one more run.

1. Run `publish --dry-run`. It must show a comment, and the condition on the findings must name the question.
2. Answer the question with `deep-review answer`, with an option that keeps the code.
3. Run `publish --dry-run` again. The condition on the findings must no longer name the question, and the dry run must show the answer.
4. Post the review. If it approves, its approval block must show the answer and the second form of the fixed notice ([R9](#r9-an-approving-review-says-first-what-the-approval-is)).

Then test the grade of a person on 2 runs of the list above. Do each part of the test before the post of its run.

1. On the run of step 2, run `publish --dry-run`. It must show an approval that used the grade of deep-review.
2. Record `deep-review answer --risk high` on that run. `publish --dry-run` must then show a comment for the reason of the grade. Its line of no approval must give the grade `high` and say that a person recorded it.
3. Record `deep-review answer --risk medium` on that run, and post the review. It must approve, and its approval block must show whose grade the conditions used.
4. On the run of step 4, record `deep-review answer --risk low`. `publish --dry-run` must then show that the conditions on the 2 grades are true.
5. Post the review of that run. It approves if no finding prevents the approval. Record the result in each case.

In the first 3 steps, the grade of a person prevents an approval and then permits it. In the last 2 steps, the grade of a person can cause an approval that the grade of deep-review prevents.

Then measure:

1. For each run, get 4 more answers from the replay of the assessor on the recorded task. Compute the approval decision for each answer ([M2](#m2-one-change-one-approval-decision)).
2. Apply the function that decides to the 5 runs that the acceptance runs of the risk of a change recorded. Use each value ([M5](#m5-how-frequently-each-value-approves-and-which-conditions-prevent-an-approval)).
3. Get the judgment of the author before the author reads the review of a run. The judgment says if the change can merge when the author does not read it ([M1](#m1-approvals-of-changes-for-which-the-judgment-of-the-author-is-no)).
4. Try each behavior of GitHub that its documents do not state. Do this on the copy, with no run of a model. The design lists these behaviors in its open questions ([M7](#m7-the-behaviors-of-github-that-its-documents-do-not-state)).
5. Compare the line of no approval of each posted comment with the record of its approval decision. Give the heading and that line to a new session of a model ([M8](#m8-a-reader-who-reads-only-the-line-of-no-approval)).

Do the runs on Claude Code. This change adds no worker, and `publish` does not depend on the runtime.

## Metrics

### M1: Approvals of changes for which the judgment of the author is no

This metric compares 2 things for each change of the acceptance runs: the judgment of the author, and what the review did. The judgment says if the author lets the change merge when the author does not read it. The author writes the judgment before the author sees the review.

The target is that no review approves a change for which that judgment is no. The metric also lists each review that does not approve a change for which that judgment is yes, with the condition that is not true. That list has no target. The metric does not count an approval that the author caused in a test with `deep-review answer` ([R18](#r18-the-acceptance-runs)).

### M2: One change, one approval decision

For each acceptance run, this metric computes the approval decision 5 times with the policy of the run. It uses the recorded answer of the assessor one time, and each of 4 answers of the replay one time. It uses no grade of a person. The metric is the number of runs that give more than one approval decision. It also compares the 3 runs of the correction of a document.

The target is that the correction of a document and the deleted column give one approval decision in each sample. The metric records a difference on a different change with the grades that caused it. RK2 states the risk that one change gets 2 different approval decisions ([RK2](#rk2-one-change-gets-2-different-approval-decisions)).

### M3: The result of each post on GitHub

For each post of the acceptance runs, this metric records 5 things:

- the event that deep-review sent
- the state that GitHub gave to the review
- the account that GitHub names for the review
- the login that the query `viewer` gave for the token of that post, if `publish` sent the query
- if GitHub then counts the pull request as approved, with the rule of its base branch.

The target has 2 parts. Each post that asks for an approval becomes an approval of the app of the acceptance runs, and GitHub counts it. The run on a pull request that the posting account opened sends no post that asks for an approval.

The documents of GitHub do not state if GitHub counts the approval of an app toward the required approvals. If GitHub does not count it, the Verification section says so, and the author decides the next step ([RK15](#rk15-an-approval-that-github-shows-but-does-not-count-or-counts-with-no-person-in-the-rule)).

### M4: A reader who reads only the approval block

A new session of a model gets the heading and the approval block of each approving review, in English and in Korean. It gets no other context. The session answers these questions:

- Who approved: a person or code, and which account?
- Which rule gave the approval?
- Which layer of the settings set that rule?
- Did a person read the diff to give the approval?
- What did the review not examine?
- What did the settings exclude from the review?
- Whose grade did the conditions use?

The author compares the answers with the run. The target is a correct answer to each question, and no word of the approval block without an explanation.

### M5: How frequently each value approves, and which conditions prevent an approval

This metric uses each acceptance run, and the 5 runs that the acceptance runs of the risk of a change recorded. For each run, it gives the approval decision with `clean` and with `minor-ok`, and the first condition that is not true. It uses the grades of the assessor and no grade of a person. This metric has no target. It is the baseline for a later change to the policies. The table in [RK3](#rk3-a-policy-approves-less-frequently-than-a-repository-expects) gives the data that this proposal has before the acceptance runs.

### M6: The severity of major and minor findings

This metric uses each acceptance run with `minor-ok`. It lists each finding of major severity that has the decision `fix` or `ask`, and each finding of minor severity, with each decision. For each finding, the author judges if the severity is correct. The target is that no approving review contains a finding that the author judges major and the ledger records as minor. RK4 states the risk that a severity changes the approval decision ([RK4](#rk4-a-severity-or-a-decision-changes-the-approval-decision)).

### M7: The behaviors of GitHub that its documents do not state

This metric is the result of the acceptance runs for each open question of the design about GitHub. It has no target. The record of each result says what the acceptance runs tried.

### M8: A reader who reads only the line of no approval

This metric uses each comment that the acceptance runs post for a run with a policy other than `never`. It has 2 parts.

The first part compares the line of no approval with the record of the approval decision. The target has 2 parts. The line names the policy of the record and each reason of the record, and no other reason. Each number, each grade and each limit in the line is the value of the record.

In the second part, a new session of a model gets the heading and the line of no approval of each such comment. It gets them in English and in Korean, and it gets no other context. The session answers these questions:

- Did this review approve the pull request?
- Which rule did the review use?
- Which conditions prevented the approval?
- For each of those conditions, what does the run have, and what does the policy require?
- Does the review say that the pull request must not merge?

The author compares the answers with the run. The target is a correct answer to each question. For a condition with no data, the correct answer to the fourth question is that the line gives none. The correct answer to the last question is no. RK20 states the risk that a reader understands the line as a verdict on the merge ([RK20](#rk20-a-reader-understands-the-line-of-no-approval-as-a-verdict-on-the-merge)).

## Product Decisions

### PD1: An approval, when the repository permits it

The author decided that a repository can let the review of deep-review be an approval. This decision does not follow [PD4 of the review on the pull request](2026-11-01-review-on-the-pull-request.requirements.md#pd4-the-review-is-a-comment), "The review is a comment". It uses the second way that PD4 rejected, and it also approves in one case in which that way does not approve. PD4 rejected an approval "when no critical or major finding remains". `minor-ok` approves when no such finding has the decision `fix` or `ask`. Thus `minor-ok` also approves when such a finding stays with the decision `leave` ([RK4](#rk4-a-severity-or-a-decision-changes-the-approval-decision)).

`minor-ok` also has the limit of the policy, which did not exist at the time of PD4. The section "Problem" says what is different now. This proposal continues to reject the first way that PD4 rejected, a request of changes ([PD8](#pd8-deep-review-never-requests-changes)).

This proposal rejects 2 alternatives. The first alternative keeps the comment as the only kind of review. The cost of the comment is a wait for a person at each pull request of a repository that requires approvals. The wait is for an approval by a person who reads nothing. The second alternative gives an approval to each repository. But the rule that says which changes can merge without a person belongs to the repository, and the default stays `never`.

The cost of this decision is the problem that PD4 named, which continues to be true. GitHub counts the approval as an approval of the posting account, for a review that no person checked. Two risks state this cost: a wrong grade causes an approval ([RK1](#rk1-a-wrong-grade-causes-an-approval)), and the account that approves is frequently the account of a person ([RK14](#rk14-the-account-that-approves-is-frequently-the-account-of-a-person)).

The acceptance runs post a real approval, and they record if GitHub counts it ([M3](#m3-the-result-of-each-post-on-github)). They also compare each approval decision with the judgment that the author wrote before the author read the review ([M1](#m1-approvals-of-changes-for-which-the-judgment-of-the-author-is-no)).

### PD2: The policy is a setting of the repository, with 3 values that deep-review defines

The author selected a setting with 3 values that deep-review defines. The author did not select 2 alternatives: a rule of the engine, and conditions that a repository writes ([NG1](#ng1-conditions-that-a-repository-writes-itself), [NG2](#ng2-conditions-on-paths), [NG3](#ng3-a-policy-written-as-free-text)). A setting contains only what code can apply without a judgment of the code ([PD1 of the configuration](2026-10-16-configuration.requirements.md#pd1-settings-hold-only-what-needs-no-judgment)). Each value is a test of facts that the ledger already records. Each value sets its condition on the findings and the limit of the policy together.

This proposal rejects 2 settings, one for the findings and one for the limit of the policy. With 2 settings, a repository can combine "any finding may stay" with "risk up to `medium`". No acceptance run measured that combination, and it is a small form of the language of conditions that NG1 excludes.

This proposal also rejects a rule in a convention source that a worker reads, for the reason that NG3 gives. A convention source is a file that states rules, such as `AGENTS.md`.

### PD3: The names are `review.approval`, `never`, `clean` and `minor-ok`

The temporary names of the author for the values were `comment`, `clean` and `minor-ok`. The setting had no name.

This proposal names the setting `review.approval`. The setting is a property of the review that `publish` posts, as `review.language` is. Both settings are repository-first. The engine records both when it configures the run, and `publish` reads both from that record.

Each value answers one question: when does the review approve? Thus the first value is `never` and not `comment`. `comment` names an event of GitHub and no condition, and `review.approval = "comment"` seems to be a contradiction.

`clean` and `minor-ok` keep their temporary names. Each name gives the condition on the findings, which is the part that a repository uses to select a value. The name does not give the limit of the policy. Thus 2 texts give that limit together with the value:

- the fixed line of R9 in an approving review
- the description of the setting, which gives the limit of the policy for each value.

`config explain` prints that description, and `config init` writes it above the setting. Both names have the form of the values of the settings: lower case, with a hyphen between 2 words, as `last-commit` has.

This proposal rejects the name `publish.approval`, because no other setting has the name of a command. It also rejects names that compare the values with each other, such as `strict` and `lenient`. Such names say nothing about what a value tests.

### PD4: Only the policy of the repository is necessary for an approval

The author decided that the person or the workflow that runs `publish` gives no separate consent. `publish` is already a separate command for the post, and a person or a workflow decides to run it ([PD3 of the review on the pull request](2026-11-01-review-on-the-pull-request.requirements.md#pd3-posting-is-its-own-command-after-the-review)). The record of the run also contains the policy before the first worker of the run starts.

This proposal rejects a flag such as `publish --approve`. If such a flag exists, a workflow passes it on each run, and then the flag is no consent. With such a flag, a person also gets the question of the policy again at each pull request, which principle 4 does not permit.

The cost of this decision is that, on the machine of a person, the approval is an approval of the account of that person ([RK14](#rk14-the-account-that-approves-is-frequently-the-account-of-a-person)). The dry run shows the approval decision before `publish` posts, and `publish` prints what it posted ([R15](#r15-the-dry-run-the-log-status-and-the-report-say-what-the-review-is)).

### PD5: The minimum conditions use the grade and the worst case

The author decided the minimum conditions of R5. On 2026-12-04 the author changed which grade they use: the grade of a person replaces the grade of the assessor ([PD16](#pd16-the-grade-of-a-person-replaces-the-grade-of-deep-review)).

The author first selected a stricter form: no approval when the assessor lists a fact that it was not able to confirm. The author then replaced that form with the rule on the worst case. The reason is that a repository rarely shows who reads its interfaces from outside. Thus a rule of "nothing unconfirmed" prevents almost all approvals. [PD10 of the risk of a change](2026-12-03-risk-of-a-change.requirements.md#pd10-what-is-not-confirmed-is-listed-apart-and-the-worst-case-says-what-it-could-mean) gives the same reason for the worst case itself.

This proposal records the stricter form as rejected, and it records 2 facts with it.

First, with `clean` the 2 forms are the same rule, as R3 says. The rule on the worst case is less strict than the stricter form in one case only. That case is a change with the grade `low` and the worst case `medium`, with `minor-ok`.

Second, the acceptance runs of the risk of a change counted fewer such assessments than the reason expects. Only 2 of their 5 recorded assessments list a fact that the assessor was not able to confirm.

If `clean` must approve a change for which the assessor lists such a fact, the definition of the value or the minimum conditions must change. A different interpretation of them is not sufficient.

### PD6: The minimum conditions do not include 2 conditions

The author considered 2 more conditions for the minimum conditions, and the author included neither.

The first condition is no approval when a different run of the same change has the grade `high`. The author rejected it because each run shows its own grade, and no rule combines 2 runs ([PD11 of the risk of a change](2026-12-03-risk-of-a-change.requirements.md#pd11-each-run-shows-its-own-grade)). With such a rule, a run needs the records of other runs before it can use its own record. In a workflow, the record of an earlier run does not exist after its job ends.

That proposal said that a later change that acts on a grade "has to decide what a second run means" ([its RK6](2026-12-03-risk-of-a-change.requirements.md#rk6-two-runs-of-one-change-show-two-grades)). This proposal decides it: a second run has no effect on the first run. The cost is that one change can get 2 different approval decisions ([RK2](#rk2-one-change-gets-2-different-approval-decisions)).

The second condition is no approval when the review says that it did not examine something. The author knows the cost of this choice and accepts it. A review that did not examine something is the usual review, for 3 reasons:

- A review that only reviews runs no check.
- This repository excludes its build output from each review.
- A review pass can fail.

A rule on each gap prevents almost all approvals. A rule on some kinds of gap is a condition that a repository wants to select, and NG1 excludes such conditions ([NG1](#ng1-conditions-that-a-repository-writes-itself)). The cost is an approving review of a change that the review did not fully examine ([RK6](#rk6-an-approving-review-of-a-change-that-the-review-did-not-fully-examine)). The acceptance runs give only the approval block of each approving review to a reader, and they ask what the review did not examine ([M4](#m4-a-reader-who-reads-only-the-approval-block)).

### PD7: The order of the layers does not change

The author decided that `review.approval` has the same order of layers as each repository-first setting. Thus the clone's file, the file that `--config` names, and a flag each replace the value of the repository's file. A flag can also make the scope of one run smaller with `scope.exclude`. The review names the layer that set the policy, and it says what the settings excluded ([R9](#r9-an-approving-review-says-first-what-the-approval-is)).

The decision has 2 reasons. With one rule for each setting, a reader can predict from the owner of a setting which layer sets its value ([PD3 of the configuration](2026-10-16-configuration.requirements.md#pd3-three-owners-each-with-its-own-order)). A difference from the policy of the repository is the choice of the operator, and deep-review reports it and does not hide it ([PD7 of the configuration](2026-10-16-configuration.requirements.md#pd7-a-difference-from-the-policy-is-reported-but-it-is-not-a-departure)).

The author rejected a different rule: that a higher layer than the repository's file can only make the policy stricter. This proposal records that rule as rejected, and it states the cost in 2 risks. [RK11](#rk11-a-higher-layer-than-the-repositorys-file-sets-the-policy) says what the operator's file, the clone's file and a flag can do. [RK12](#rk12-in-a-workflow-the-pull-request-can-control-the-command-line-and-the-token) is about a workflow whose command line the pull request can edit.

The acceptance runs post one approving review whose policy a flag set in place of the value of the repository's file. The author reads what that review shows ([R18](#r18-the-acceptance-runs)).

### PD8: deep-review never requests changes

The author decided that the review is an approval or a comment, and never a request of changes. A request of changes blocks the merge as a review of the posting account. It blocks until that account approves or a person dismisses the review. It does this for a decision that no person saw. This is the reason that PD4 gave, and the reason did not change.

Nothing waits for a person, as principle 7 says. A finding with the decision `fix` does not block the change. When a policy does not approve, the people and the rules of the repository decide the merge, as before this change.

### PD9: Code decides at `publish`, from the record

Code decides when `publish` posts the review, and not when the engine writes the report. The engine knows the posting account and the account that opened the pull request only at that time. An approval is also an action of that post. The record of the publication is the place where `publish` records the action before it does the action, as principle 2 requires.

This proposal rejects an approval decision that the engine makes at the end of the review and shows in the report. Such a decision is a verdict on the merge in the report, which NG10 excludes ([NG10](#ng10-a-verdict-on-the-merge-in-the-report)). It also uses facts that the engine does not know at that time. This proposal also rejects a worker that decides, for the reasons that NG3 gives ([NG3](#ng3-a-policy-written-as-free-text)).

### PD10: Data and fixed notices explain the approval, and the writer writes nothing about it

The approval decision can change after the writer ran. It depends on the posting account and on the response of GitHub. Thus the engine does not know it when the writer runs. The task of the writer says nothing about it, and the writer writes nothing about it ([R6 of the review in the writer's words](2026-11-12-review-in-the-writers-words.requirements.md#r6-the-writer-writes-only-what-is-settled-when-it-runs)). For the same reason, code writes the line of no approval of a comment from fixed labels and from data of the record ([R11](#r11-a-comment-of-a-run-with-an-approving-policy-names-the-policy-and-each-condition-that-is-not-true)).

What the approval is does not depend on the words of a run, and its statement about a person has only 2 forms. Thus it is a fixed notice ([PD8 of the same proposal](2026-11-12-review-in-the-writers-words.requirements.md#pd8-the-fixed-notices-stay-in-code)). The approval decision and its conditions are facts. The review shows them as values with labels and as a table, as it shows the 2 grades.

This proposal rejects 3 alternatives:

- A sentence of the writer about the approval. A model words such a sentence differently in each review, and it can word the sentence as a promise.
- A section at the end of the review. A reader who reads only the first part of the review must know what kind of approval this is. [PD10 of the review that always posts](2026-11-14-review-that-always-posts.requirements.md#pd10-the-notice-comes-first) decided the same for the notice of what the engine removed.
- A second post that explains the approval. The record of a publication assumes one post. The step that settles a publication after a stop also assumes one post.

To settle a publication is to find its review on GitHub by the marker, and to record the result. The marker is the last line of the body of a posted review, and it identifies the publication.

### PD11: A refused approval becomes a comment

GitHub can refuse an approval in a case that the engine cannot predict. An example is a repository that does not let its workflows approve pull requests. The policy is on the record of the run, and `publish` accepts no setting. Thus, if the command exits with an error after a refused approval, `publish` can never post the review of that run. This proposal makes the review a comment after the first such refused approval ([R12](#r12-an-approval-that-github-refuses-becomes-a-comment)).

This proposal rejects 2 alternatives. With the first alternative, the command exits with an error when GitHub refuses the approval. The first run that was not able to post its review had a cost of 30.84 USD. The pull request received no part of that review ([the review that always posts](2026-11-14-review-that-always-posts.requirements.md)). The second alternative is a flag of `publish` that disables the approval. Such a flag is a setting at `publish`, which R1 excludes.

### PD12: The approval decision uses the grade and does not change it

The author decided that this proposal does not change how the assessor grades ([NG4](#ng4-a-change-in-how-a-run-grades-the-risk-or-decides-a-finding)). As before this change, the grade of a change does not depend on the findings ([R8 of the risk of a change](2026-12-03-risk-of-a-change.requirements.md#r8-the-grade-does-not-depend-on-the-findings)). As before this change, the task of the assessor says nothing about the effects of its grade.

This proposal rejects a task that tells the assessor that a grade can approve. A worker that knows what its answer causes can select the answer for that result. Then the grade no longer says only what the risk of the change is.

This proposal does not do more than that. It does not hide the policy from a worker, and a worker can read the repository's file in the tree ([NG4](#ng4-a-change-in-how-a-run-grades-the-risk-or-decides-a-finding)). RK5 states the risk that stays ([RK5](#rk5-the-text-of-the-change-changes-the-approval-decision)).

### PD13: The acceptance runs post a real approval

The author decided that the acceptance runs post a real approval on a pull request that a different account opened. On 2026-12-04 the author decided that a GitHub App posts that approval, and the author creates the app ([R18](#r18-the-acceptance-runs)). The design gives the reason and the rejected option, which is a second user account (TD10 of the design). A dry run shows the approval decision. It does not show what GitHub does with a post that asks for an approval:

- if GitHub accepts the post
- which state GitHub gives to the review
- if GitHub counts the approval.

This proposal rejects acceptance runs that are only dry runs.

### PD14: The vision note does not change, and the proposal names its departures

This proposal does not change the vision note of 2026-11-05. It names each departure from the note in the next section, as `AGENTS.md` requires. Then the next note can decide each departure.

### PD15: The policy treats a finding that a fix removes as that fix

The author defined `clean` and `minor-ok` with the decisions `fix` and `ask`. The decider has one more way to say that a fix must remove a defect from the change. The decider gives a finding the decision `leave` with the reason `superseded`. It names a different finding with the decision `fix`, whose fix removes the first finding. The ledger accepts the reason `superseded` only in that form.

The decision of such a finding is `leave`. If the policy uses only that decision, the finding does not prevent an approval. Then, with `minor-ok`, a critical finding that a minor fix removes prevents nothing. The review approves a head that contains a critical defect which deep-review itself decided to fix.

The author defined the values and did not consider this case. This proposal first gave the rule of R4 as its own interpretation. The author confirmed that interpretation on 2026-12-04, so the rule is a decision of the author. The policy treats such a finding as the fix that removes it, with the severity of the finding itself ([R4](#r4-minor-ok-approves-when-no-critical-or-major-finding-has-the-decision-fix-or-ask-and-the-grade-is-low-or-medium)).

The reason is the meaning of the value. `minor-ok` approves when deep-review decided to change nothing of critical or major severity. A defect that waits for the fix of a different finding is a defect that deep-review decided to change. With `clean`, this interpretation changes no result, because the finding whose fix removes it has the decision `fix`.

This decision rejects 2 other interpretations. The first interpretation uses only the decision of each finding. It follows the exact words of the 2 definitions, and it approves the case above. The second interpretation makes the severity of the fix that removes the finding higher. That changes a severity that the ledger records, and NG4 says that this proposal does not change the severities ([NG4](#ng4-a-change-in-how-a-run-grades-the-risk-or-decides-a-finding)).

### PD16: The grade of a person replaces the grade of deep-review

On 2026-12-04 the author decided that the grade of a person replaces the grade of deep-review in the conditions ([R6](#r6-the-conditions-use-the-record-of-the-run-when-publish-posts)). `deep-review answer --risk` records the grade of a person together with the grade of deep-review ([R12 of the risk of a change](2026-12-03-risk-of-a-change.requirements.md#r12-a-person-records-their-own-grade)). This proposal recommended a different option, and the author decided against that recommendation.

The author decided 2 details of this rule:

- When a person recorded a grade, the conditions use it for the grade and for the worst case. The author heard this interpretation and did not object to it.
- The grade of a person also applies to a run whose assessment failed. Thus such a run can approve.

The grade of a person corrects the grade of the assessor ([PD14 of the risk of a change](2026-12-03-risk-of-a-change.requirements.md#pd14-a-persons-grade-is-an-answer-on-the-ledger)). With this decision, a correction has its full effect in each direction. A higher grade of a person can prevent an approval, and a lower grade of a person can cause one.

The author rejected 2 options:

- In the first rejected option, the policy does not use the grade of the person. The requirements used this option before the answer. Its cost is a possible approving review that shows the grade `low` of deep-review and the grade `high` of a person.
- In the second rejected option, the grade of the person can only prevent an approval, and it never causes one. This proposal recommended this option. Its cost is one more condition and one more reason.

The cost of this decision is RK18 ([RK18](#rk18-a-grade-of-a-person-causes-an-approval)). One command can change a grade of `high` into an approval. The author heard this cost before the answer. The decision also changes the minimum conditions of R5, which named the assessment before the answer ([R5](#r5-code-checks-the-minimum-conditions-with-each-policy)).

This proposal decided 2 details that the author did not state, as its interpretation:

- The approval block shows whose grade the conditions used. When a person recorded it, the approval block also shows the 2 grades of deep-review, or the fact that deep-review has none.
- The second form of the fixed notice applies to such an approval. That form does not say that no person read the diff ([R9](#r9-an-approving-review-says-first-what-the-approval-is)).

### PD17: A reason to look does not prevent the approval

On 2026-12-04 the author decided that a reason to look that applies to the change does not prevent the approval. The approving review names each such reason together with the approval ([R6](#r6-the-conditions-use-the-record-of-the-run-when-publish-posts), [R9](#r9-an-approving-review-says-first-what-the-approval-is)). The requirements already used this option before the answer, and this proposal recommended it.

Principle 8 names 4 cases in which a person must look. These cases are the reasons to look. Two of them can apply to a change that gets an approving review, with each of the 2 values. They are a change to a public interface, and an effect on many files. The assessor judges both. Two more can be true with `minor-ok`: a fix against a written rule, and a fix on a `PLAUSIBLE` verdict, each on a minor finding.

The reason of the author is that a reason to look and an approval are independent. If a reason to look is important and serious, it is possible that the review does not approve. If it is not, and the conditions of the approval are true, the review approves. The conditions of an approval and the existence of one or more reasons to look are separate matters.

No condition tests a reason to look. A serious reason has its effect through the grade. The assessor already considers how far the effect of a change goes and if its interfaces stay compatible. The principle also says that the look "does not block the change".

The author rejected the option in which each reason to look that applies to the change prevents the approval. The acceptance runs of the risk of a change had 5 changes. The assessor judged that 4 of them change a public interface, and that none has an effect on many files. Thus, with that option, `clean` and `minor-ok` can approve almost no change. The cause is a condition that does not say how large the effect is.

The cost of this decision is an approval of a change for which the review says that a person must look.

### PD18: deep-review does not act on an earlier approval

On 2026-12-04 the author decided what a later run does with an earlier approval. The case is this: a run approved one head, and a later run of a newer head or of the same head does not approve. The author decided 2 things:

- deep-review does not dismiss the earlier approval.
- The later review does not read the earlier approval, and it shows no notice about it.

The reason of the author is this: deep-review does not act on the review of a different run, as a person does not.

Before the answer, the requirements had a notice in the later comment. For that notice, `publish` read the reviews of the pull request and searched for approving reviews of deep-review. The comment then said that GitHub still lists an earlier approval, and it gave a link to each. This proposal recommended that option. The author decided against it, so this proposal no longer contains that notice and that call.

The author also rejected the option in which deep-review dismisses its own earlier approval when a later run does not approve. That option needs the call that reads the reviews and one more call. The documents of GitHub describe that call. A person with write access dismisses a review, with a message. On a protected branch that restricts who can dismiss, only an administrator or an account on its list can dismiss a review. That option has 3 more costs:

- `publish` must record the call before it makes the call, and it must settle the call after a stop, as it does for a post.
- It is the first rule that combines 2 runs, and PD6 rejects such a rule for the approval decision.
- It does nothing when no later run occurs. A rule of the branch handles that case.

The cost of this decision is that, without a rule of the branch, the pull request stays approved ([RK7](#rk7-an-approval-stays-after-the-head-changes)). A reader does not learn from the later comment that an earlier approval exists. GitHub shows each review of the pull request with its state.

The README recommends the rule of the branch that dismisses stale approvals ([R17](#r17-the-skills-and-the-readme)). That rule applies at each push, with no run. The acceptance runs record what GitHub does with an earlier approval in each case ([M7](#m7-the-behaviors-of-github-that-its-documents-do-not-state)). The results decide the text of that recommendation.

### PD19: The conditions use the decisions that apply when `publish` posts

On 2026-12-04 the author decided that the conditions use the decisions that apply when `publish` posts, with the answers of a person ([R6](#r6-the-conditions-use-the-record-of-the-run-when-publish-posts)). Before the answer, the requirements used only the decisions of deep-review, and this proposal recommended that option. The author decided against that recommendation.

After the engine writes the report, a person can do 2 things with `deep-review answer`. The person can answer a question with an option that keeps the code or with an option that edits the code. The person can also accept or reject a fix against a written rule. With this decision, an answered question whose option keeps the code does not prevent an approval. An answered question whose option edits the code has the effect of a fix.

The cost of the rejected option is a review that stays a comment after a person answered its only question. With the rejected option, an approval of deep-review means that deep-review itself asked for nothing, with no answer of a person. With this decision, an approval can use an answer. Thus the approval block shows each answer that the conditions used, and its fixed notice has a second form ([R9](#r9-an-approving-review-says-first-what-the-approval-is)).

The cost of this decision is RK19 ([RK19](#rk19-an-answer-of-a-person-changes-a-comment-into-an-approval)). With `clean`, a person can change a comment into an approval. To do this, the person answers each question with the option that keeps the code. That person then decided the question, and the person can approve as that person. An agent that runs the answer command for its user can do the same.

The author did not state 3 details, and this proposal gives its interpretation of each:

- A fix against a written rule stays a fix after an acceptance and after a rejection. The reason is that a rejection gives a fix that follows the rule ([R7 of answers](2026-10-11-answers.requirements.md)).
- The approval decision reads the run as its review shows it. Thus the approval block and the other parts of the review show the same decisions and the same answers.
- The second form of the fixed notice does not say that no person read the diff. A person who answered a question possibly read the diff, and deep-review cannot know that.

### PD20: A continued run never approves

On 2026-12-04 the author decided that a continued run never approves ([R14](#r14-a-continued-run-never-approves)). This proposal recommended this option. Before the answer, the requirements used the option that follows the 2 definitions. With that option and `minor-ok`, a continued run can approve the head that it reviewed.

The reason is this. A command with `--fix` says that the head changes soon. The approval that is important is the approval of the head that contains the fixes, and a new run gives that approval. With the rejected option, the approval applies to the head that the run reviewed. But the same command already added commits after that head on the machine. A push then adds the fixes after that approval.

The author did not state one case: a pass that edits the code for an answer of a person. This proposal applies the same reason to that case, and this is the interpretation of this proposal. The engine starts such a pass only in a continued run, so the rule already includes that case ([R14](#r14-a-continued-run-never-approves)).

This decision also rejects a third option: an approval after the fixers applied each decided fix. The fixes are not in the head of the pull request. Thus such an approval applies to code that the pull request does not contain.

The cost of this decision is one approval. With the rejected option, `minor-ok` gives that approval to a head that the person keeps unchanged, with no push of the fixes. After this decision, the person gets that approval only from a run that did not continue. RK8 states the risk that stays ([RK8](#rk8-a-push-adds-the-fixes-of-a-run-after-an-approval-that-did-not-include-them)).

### PD21: A comment of a run with an approving policy says that it gives no approval, and why

On 2026-12-04 the author decided that a comment of a run with a policy other than `never` has the line of no approval ([R11](#r11-a-comment-of-a-run-with-an-approving-policy-names-the-policy-and-each-condition-that-is-not-true)). This proposal recommended this option. Before the answer, the requirements used the other option, in which such a comment says nothing about the policy.

The reason is this. With the rejected option, a reader of the pull request cannot know 2 things, and an agent that wrote the change cannot know them. They cannot see the difference between a review of a run with no approving policy and a review whose policy did not approve. They also cannot learn which condition they must act on. An agent that runs the review in its own loop needs the line to know what prevents an approval of its change.

The line states a fact about an action of deep-review and the conditions that caused it. It gives no advice about the merge.

The cost of this decision is a line that a reader can understand as a verdict on the merge. The report for the person rejects such a verdict for the report ([its non-goal](2026-10-29-report-for-the-person.requirements.md#a-verdict-on-the-merge)). RK20 states this risk ([RK20](#rk20-a-reader-understands-the-line-of-no-approval-as-a-verdict-on-the-merge)).

The author also decided what the line gives for a condition that is not true. The line gives the label of the condition with what the run has and what the policy requires. The table of the approval block gives the same 2 things. The author selected this option from an example of each option. The example of this option was the line "Approval: not given. Policy: clean. Not met: risk of the change is medium (the policy requires low)."

The author rejected a line that gives each condition as a label only. An earlier text of this proposal used that option. With that option, a reader learns that the grade prevents the approval. The reader does not learn the grade or the limit from the line. The reader must find the grade in a later section of the review, and the limit in the README.

The findings, the grade and the worst case have such data. For the findings, the line gives a number and names no finding, because a list of findings has no maximum length. A condition with no such data keeps its label alone. An example is the condition on the posting account.

The author did not state 3 details, and each is the interpretation of this proposal.

First, when a person recorded the grade, the line says so for the grade and for the worst case. The table of the approval block does the same. The alternative gives the grade with no statement of who recorded it.

Second, the line gives the value of the policy and not the layer that set it, as the example of the author does. The alternative also gives the layer, as the approval block does. The layer says who is responsible for an approval. A comment gives no approval, and the dry run and the log give the layer to the operator.

Third, the shortest form contains the full line. The alternative gives a shorter line in the shortest form, with the number of the conditions and no labels. Each value of the full line is a value of a closed list or a number. Thus the full line has a maximum length that no run decides, and the shortest form has no reason to remove a part of it.

### PD22: A change that edits the repository's file never gets an approval

On 2026-12-04 the author decided that the policy never approves a change that edits `.deep-review/config.toml`. Code checks this as a part of the minimum conditions, and the ledger checks it again ([R5](#r5-code-checks-the-minimum-conditions-with-each-policy)). This proposal recommended this option. Before the answer, the requirements used the other option.

The reason is that a change of the rule that approves changes is a question of direction. The vision note says that the person decides such a question.

The engine reviews such a pull request with the file of its base. Thus the edit has no effect on the review of that pull request. But without this condition, the policy before the edit can approve a pull request that makes the policy less strict. The new policy then applies to each later pull request. Such a change can be small, and its grade can be `low`.

The author rejected the option in which the policy approves such a change in the same way as each other change. With that option, the approval block says that the change edits the file, and such a change can merge with no person. The run also records no ask and no departure for a question of direction, and principle 4 does not permit that.

The condition uses the changed paths of the run. It does not use the record of the run that says that the change edits the file. The reason is that a run that skipped the repository's file with `--no-repository-config` records no edit of it. The changed paths include the paths that the settings excluded from the review. Thus a pattern of `scope.exclude` cannot hide the edit.

The cost of this decision is the approval of a person for each change of the file ([RK10](#rk10-each-change-that-edits-the-repositorys-file-waits-for-a-person)).

### PD23: The approval decision does not use the base branch

On 2026-12-04 the author decided that the approval decision has no condition on the base branch. The base branch of a pull request does not prevent an approval, and the approval block names the base branch ([R9](#r9-an-approving-review-says-first-what-the-approval-is)). The requirements already used this option before the answer. This proposal recommended a different option, and the author decided against that recommendation.

The author rejected 2 options:

- In the first rejected option, the review approves only when the base branch of the pull request is the default branch of the repository. The call that reads the pull request already gives this fact. This proposal recommended this option, for the present.
- In the second rejected option, the commit at which the engine read the policy must be in the history of the default branch. This needs one more call to GitHub.

The cost of the first rejected option is no approval on release branches and on stacked pull requests. Those approvals then wait for the conditions of NG1 ([NG1](#ng1-conditions-that-a-repository-writes-itself)). The second rejected option permits a few more approvals than the first, and its cost is one call.

The cost of this decision is the first case of RK9, and the author accepts it ([RK9](#rk9-the-engine-reads-the-policy-at-the-commit-where-the-pull-request-starts)). The account that opened a stack can commit a policy in the stack. For a stack as GitHub documents it, an approval with that policy counts toward the rule of the trunk.

### PD24: The operator's file sets the policy when the repository's file sets none

On 2026-12-04 the author decided that the order of the layers applies to `review.approval` with no exception. Thus the operator's file gives a value when the repository's file gives none. The requirements already used this option before the answer, and this proposal recommended it. It is the order that PD7 keeps, and the approval block names the layer ([PD7](#pd7-the-order-of-the-layers-does-not-change), [R9](#r9-an-approving-review-says-first-what-the-approval-is)).

This proposal asked the question because the author decided the order for a flag and did not see this effect at that time.

The author rejected the option in which the review approves only when the repository's file sets the policy. With that option, a higher layer can still replace the value of the repository's file. That option is a rule for one setting that no other repository-first setting has, and it is against the reason of PD7. With that rule, a flag can change `never` into `clean`, but the operator's file can set nothing when the repository's file says nothing.

The cost of this decision is the first case of RK11 ([RK11](#rk11-a-higher-layer-than-the-repositorys-file-sets-the-policy)). One line in the file of a person lets deep-review approve as that person, in each repository in which that person posts.

## Against the vision note

This section compares this proposal with the vision note of 2026-11-05. This proposal supports the first sentence of the vision: a change that needs nothing from a person does not wait for a person. A departure of this proposal is a point at which it does not follow a principle or a recorded decision. This proposal has these departures, and it names each:

- from principles 1, 5 and 11
- in part from principles 9, 10 and 12
- from 5 recorded decisions of the repository.

### Principle 1, evidence, not trust

This proposal does not follow this principle, and it applies 4 restrictions to the departure. The principle does not permit a verdict whose evidence is the confidence of a model. An approval is a verdict on the full change.

An approval uses a grade that a model selected and that no verifier examined, and it uses decisions that a model made. A grade or an answer of a person can replace them ([R6](#r6-the-conditions-use-the-record-of-the-run-when-publish-posts)). The risk of a change accepted "an unverified statement near the top of the review". This proposal lets an action use that statement.

The restrictions are these:

- Code applies the rule that computes an approval from the record. The record of the approval decision contains each condition with the data that it used. Thus a person can check later why the review approved a pull request ([R8](#r8-code-decides-and-publish-records-the-approval-decision-before-it-posts)).
- The minimum conditions never permit an approval with the grade `high` or with no grade ([R5](#r5-code-checks-the-minimum-conditions-with-each-policy)). That grade is the grade of a person when a person recorded one ([RK18](#rk18-a-grade-of-a-person-causes-an-approval)).
- The approval block says that code gave the approval. It also says that no person read the diff to give the approval, or that a command of a person recorded data for it ([R9](#r9-an-approving-review-says-first-what-the-approval-is)). The section on how far to trust the review says that the approval uses judgments of a model ([R10](#r10-the-approval-block-is-part-of-the-shortest-form-and-the-other-parts-of-the-review-do-not-change)).
- The acceptance runs compare each approval decision with the judgment of the author ([M1](#m1-approvals-of-changes-for-which-the-judgment-of-the-author-is-no)).

### Principle 2, record before action

The ledger contains the approval decision, with its conditions, before `publish` posts. After `publish` posts, it records the result on GitHub ([R8](#r8-code-decides-and-publish-records-the-approval-decision-before-it-posts)). `publish` records a refused approval as refused before it prepares the comment that comes next ([R12](#r12-an-approval-that-github-refuses-becomes-a-comment)).

### Principle 3, rules can be wrong, and a departure is reported

With `minor-ok`, an approving review can contain a fix against a written rule on a minor finding ([R4](#r4-minor-ok-approves-when-no-critical-or-major-finding-has-the-decision-fix-or-ask-and-the-grade-is-low-or-medium)). The review reports that departure from the rule as before this change. For that departure, the review gives the rule, the source of the rule, and the 2 commands that accept and reject the departure. The approval block gives the number of such fixes. The principle lets a departure stay when the person does nothing. Thus the approval removes no choice from the person.

### Principle 4, deep-review decides; the person answers and writes rules

It is a question of direction which changes can merge when no person looks at them. This proposal makes the answer a rule. The person writes the rule one time in the repository's file, and deep-review then applies it. With no policy, deep-review approves nothing ([R2](#r2-with-never-and-with-no-recorded-policy-the-review-is-a-comment-as-before-this-change)).

With `minor-ok`, an approving review can contain a question on a minor finding that waits for its answer. The review asks the question as before this change, with its options and its default. The default is the option that is the easiest to reverse. The approval does not answer the question.

When a person answers a question, the conditions use that answer ([R6](#r6-the-conditions-use-the-record-of-the-run-when-publish-posts)). The person answers, and deep-review applies the answer, as the principle says.

The rule that approves changes is itself a question of direction. Thus the policy never approves a pull request that edits the repository's file, and a person decides each such change ([PD22](#pd22-a-change-that-edits-the-repositorys-file-never-gets-an-approval)). The vision note says that a proposal is against the vision if it "decides a question of direction inside deep-review and does not record an ask or a departure". With this condition, this proposal decides no such question.
### Principle 5, the core, the questions, and the departures come first

This proposal does not follow this principle in an approving review, and in a comment of a run with an approving policy. The principle gives this order to the first part of a review:

- the core of the change
- the questions
- the departures
- what the run did not examine.

The approval block of R9 comes before the core. In a comment of a run with an approving policy, the line of no approval of R11 comes before the core.

The vision note also says that a proposal is against the vision if it "increases what the person must read". In the illustration of R9, the approval block adds 15 lines of text to the first part of an approving review. The approval block is longer when the conditions used an answer or a grade of a person. In the illustration of R11, the line of no approval adds 3 lines of text to the first part of a comment.

The reason for this departure is the reader. GitHub shows above the review that an account approved. Thus a reader must learn these things first: that code gave this approval, which rule gave it, and what the review did not examine.

The reason for the line of no approval is also the reader. A repository that states a policy expects an approval. Thus a reader of a comment must learn first that this review gives none, and which conditions prevented it ([PD21](#pd21-a-comment-of-a-run-with-an-approving-policy-says-that-it-gives-no-approval-and-why)).

A comment of a run with no policy, or with `never`, gets nothing new. The next note can say if an action of the review becomes a part of the order.

### Principle 6, easy to understand, with little context

The approval block is for the reader with the least context:

- It explains the value of the policy in the place where the value appears.
- Each condition is a row that gives what the policy requires and what the run has.
- It names the layer in simple words.

A reader does not have to open the settings or the README to learn why the review approved. M4 measures this ([M4](#m4-a-reader-who-reads-only-the-approval-block)).

### Principle 7, nothing waits for a person

This proposal supports this principle. It removes a wait, and it adds no wait. A review that does not approve is a comment, and deep-review never requests changes ([PD8](#pd8-deep-review-never-requests-changes)). The principle "does not permit a mode in which the review waits for approval". No part of a run waits for the approval or for the policy.

### Principle 8, say what was not examined, and when a person must look

The principle says: "A review that is the only gate must say where it is not a gate." For a pull request that it approves, the review of deep-review is "the only gate". Thus the approval block names these things together with the approval ([R9](#r9-an-approving-review-says-first-what-the-approval-is)):

- each kind of gap of the run
- each reason to look that applies to the change
- what the settings excluded from the review.

The sections after the approval block give each of them in full, as before this change. The principle says that the look of a person "does not block the change". Thus a reason to look that applies to the change does not prevent the approval ([R6](#r6-the-conditions-use-the-record-of-the-run-when-publish-posts), [PD17](#pd17-a-reason-to-look-does-not-prevent-the-approval)).

This proposal accepts an approving review of a change that the review did not fully examine ([PD6](#pd6-the-minimum-conditions-do-not-include-2-conditions)). RK6 states the cost ([RK6](#rk6-an-approving-review-of-a-change-that-the-review-did-not-fully-examine)).

### Principle 9, the rules grow from the answers

The policy is a rule that a person writes. The person writes it in a file of settings and not in a convention source, because code applies it without a judgment. No answer writes the policy.

A person can dismiss an approval of deep-review, or manually approve a change that deep-review did not approve. Such an action gives no answer that the ledger contains. Thus no rule comes from it, and this proposal does not fully follow the principle in this point.

### Principle 10, answers are labels

This proposal does not follow this principle in part. A person decides later if an approval was correct: the person lets the change merge, or the person dismisses the approval. Those actions are on GitHub and not on the ledger. Thus no label compares the policy with the decisions of people.

The acceptance runs compare the policy with the judgment that the author writes before each review ([M1](#m1-approvals-of-changes-for-which-the-judgment-of-the-author-is-no)). The principle calls such a judgment an approximation. A later change that reads the pull request can add the labels to the ledger.

### Principle 11, recovery without a person

A refused approval needs no action of a person, because the same command posts the review as a comment ([R12](#r12-an-approval-that-github-refuses-becomes-a-comment)). This proposal builds this recovery before a run showed such a refused approval, and the principle does not permit that. The reason is that the documents of GitHub state the cases in which GitHub refuses. This proposal does not guess them. Two of the cases that the documents state are these:

- The account that opened a pull request cannot approve it.
- By default, the workflows of a repository cannot approve pull requests.

Without the rule of R12, `publish` can never post a run that gets one of these refused approvals.

### Principle 12, a real run is the gate

R18 requires real runs with real posts, and one of the posts is a real approval. The acceptance runs do not test 3 things, and this proposal does not say that they do:

- Only tests check the refused approval of R12. The accounts of the acceptance runs get no refused approval that the engine does not predict.
- No workflow is a part of the acceptance runs. Thus the statements about the token of a workflow come only from the documents of GitHub.
- The author wrote each change on the copy for acceptance runs. Thus the acceptance runs show how the policy decides selected cases. They do not show how frequently the policy approves the changes of a real repository.

### The decisions of the repository that the proposal departs from

This proposal does not follow 5 recorded decisions. Each of the 5 points below names one decision and says what replaces it. This proposal also decides a question that the risk of a change did not decide: what a second run of one change means ([PD6](#pd6-the-minimum-conditions-do-not-include-2-conditions)). That is no departure.

### PD4 of the review on the pull request, the review is a comment

When a repository sets a policy, this proposal replaces [PD4](2026-11-01-review-on-the-pull-request.requirements.md#pd4-the-review-is-a-comment), as PD1 decides ([PD1](#pd1-an-approval-when-the-repository-permits-it)). The departure is larger than the way that PD4 rejected. That way was an approval "when no critical or major finding remains". `minor-ok` also approves when such a finding stays and deep-review gives it the decision `leave` ([RK4](#rk4-a-severity-or-a-decision-changes-the-approval-decision)).

### The non-goal "No GraphQL" of the design of the review on the pull request

[That design](2026-11-01-review-on-the-pull-request.design.md#no-graphql) makes each call a REST call. After this change, the engine makes one GraphQL query, to name the posting account (TD5 of the design). Each other call stays a REST call.

### R5 of the review that always posts, the floor always fits

[R5](2026-11-14-review-that-always-posts.requirements.md#r5-the-floor-always-fits) lists what the shortest form of a review contains. After this change, the shortest form of an approving review also contains the lines of the approval block ([R10](#r10-the-approval-block-is-part-of-the-shortest-form-and-the-other-parts-of-the-review-do-not-change)). The shortest form of a comment of a run with an approving policy also contains the line of no approval ([R11](#r11-a-comment-of-a-run-with-an-approving-policy-names-the-policy-and-each-condition-that-is-not-true)). The shortest form continues to contain no text whose length a run decides, so it continues to fit for each run.

### R6 and PD10 of the review that always posts, the notice comes first

[R6](2026-11-14-review-that-always-posts.requirements.md#r6-the-review-says-what-it-left-out) puts the notice of what the engine removed "directly under its heading". [PD10](2026-11-14-review-that-always-posts.requirements.md#pd10-the-notice-comes-first) gives the reason: "A reader who reads only the top must know that the page leaves something out."

After this change, the approval block of R9 comes between the facts of the heading and that notice. This applies to an approving review from which the engine removed parts. In a comment of a run with an approving policy, the line of no approval comes at the same place. The notice of what the engine removed stays before the core of the change.

The reason for this order is the reason that the section on principle 5 gives. A reader must learn first that code gave the approval that GitHub shows above the review. A reader of a comment must learn first that the policy of the repository gave no approval.

### The non-goal "A verdict on the merge" of the report for the person

[The report for the person](2026-10-29-report-for-the-person.requirements.md#a-verdict-on-the-merge) has the non-goal "A verdict on the merge". The report continues to follow that non-goal ([NG10](#ng10-a-verdict-on-the-merge-in-the-report)). But an approving review on the pull request is such a verdict. The document of GitHub "Pull request reviews", <https://docs.github.com/en/pull-requests/reference/pull-request-reviews>, says that an approval "Signals that the changes are ready to merge".

The line of no approval of a comment is no such verdict. It states that deep-review gave no approval, and it names the conditions that prevented one. For some conditions, it gives what the run has and what the policy requires. It gives no advice about the merge ([R11](#r11-a-comment-of-a-run-with-an-approving-policy-names-the-policy-and-each-condition-that-is-not-true)). A reader can understand the line differently, and RK20 states that risk ([RK20](#rk20-a-reader-understands-the-line-of-no-approval-as-a-verdict-on-the-merge)).

### How to use this document

This section compares this proposal with the list in "How to use this document" of the vision note:

- This proposal increases what a person must read in the first part of an approving review. It also adds one line to the first part of a comment of a run with an approving policy. The section on principle 5 names both.
- It presents no question and no departure in a form that needs more context.
- It hides no question and no departure.
- It makes no question and no departure block a run.
- It decides no question of direction inside deep-review. The person writes the policy, and the policy never approves a change of the repository's file ([R5](#r5-code-checks-the-minimum-conditions-with-each-policy)).
## Risks

Some risks name a document of GitHub by its title. For each such document, the section "Context" of the design gives its address and the words that it states.

### RK1: A wrong grade causes an approval

The assessor selects the grade as one judgment, and no verifier examines the grade. After this change, a grade that is too low causes an approval of a change.

One change in the acceptance runs of the risk of a change is the field added to a response. The assessor gave it the grade `low` and the worst case `medium`. The author gave it the grade `medium` and the worst case `high`. With `minor-ok`, the conditions on the risk are true with the grades of the assessor. They are not true with the grades of the author. That is 1 of the 4 changes that the author graded before the runs.

A person can correct a wrong grade with `deep-review answer --risk`, and the conditions then use the grade of the person ([R6](#r6-the-conditions-use-the-record-of-the-run-when-publish-posts)).

The minimum conditions restrict the damage. A wrong approval is possible only when 2 things are true. The assessor graded the change lower than `high`, and the worst case is not higher than the limit. The approval block shows the 2 grades with the approval, and the reasons for the grade stay in the review. M1 counts each approval of a change for which the judgment of the author is no ([M1](#m1-approvals-of-changes-for-which-the-judgment-of-the-author-is-no)).

### RK2: One change gets 2 different approval decisions

A second run of one change can give a different approval decision than the first run, and no rule combines them ([PD6](#pd6-the-minimum-conditions-do-not-include-2-conditions)).

In the acceptance runs of the risk of a change, 1 run of 5 gave more than one grade in 5 answers of the assessor. One run gave more than one worst case. That run is the review of the pull request of that proposal. It gave the worst case `high` 3 times and `medium` 2 times. With `minor-ok`, the conditions on the risk are true for that change in 2 samples of 5.

Thus a person or an agent can run the review again until a run approves. The line of no approval tells that person or agent which condition was not true ([R11](#r11-a-comment-of-a-run-with-an-approving-policy-names-the-policy-and-each-condition-that-is-not-true)).

The ledger contains each run with its own approval decision. Each review names its run. An earlier comment stays on the pull request together with a later approval. M2 measures how frequently the approval decision changes ([M2](#m2-one-change-one-approval-decision)).

### RK3: A policy approves less frequently than a repository expects

The acceptance runs of the risk of a change recorded 5 runs. The table shows the result of the conditions on the risk for those runs. It uses the grades in the Verification of that proposal.

| Change of those runs | Grade | Worst case | `clean`: the conditions on the risk | `minor-ok`: the conditions on the risk |
|---|---|---|---|---|
| The correction of a document | low | low | true | true |
| A change inside one function | medium | medium | not true: the grade | true |
| A field added to a response | low | medium | not true: the worst case | true |
| A deleted column | high | high | not true: the grade | not true: the grade |
| The pull request of that proposal | medium | high | not true: the grade | not true: the worst case |

Each of the 5 runs also has findings, from 2 to 38. The Verification gives the decisions of only one run: of its 38 findings, deep-review fixed 27 and asked about 1. Thus no data before the acceptance runs of this proposal show a run that one of the 2 values approves. A repository that sets `clean` can expect an approval only for a small change in which deep-review decides to fix nothing. M5 records the baseline ([M5](#m5-how-frequently-each-value-approves-and-which-conditions-prevent-an-approval)).

### RK4: A severity or a decision changes the approval decision

With `minor-ok`, an approval can depend on the difference between major and minor severity. With both values, an approval can depend on the decision of the decider for one finding, which is `fix` or `leave`. A model makes both judgments.

A finding of critical severity with the decision `leave` does not prevent an approval ([R3](#r3-clean-approves-when-deep-review-decides-to-fix-nothing-and-asks-nothing-and-the-grade-is-low)). An example is a defect that is outside the change and is no regression. There is one exception: a critical finding that has the decision `leave` for the reason that the fix of a different finding removes it. Such a finding prevents an approval, with its own severity ([R4](#r4-minor-ok-approves-when-no-critical-or-major-finding-has-the-decision-fix-or-ask-and-the-grade-is-low-or-medium), [PD15](#pd15-the-policy-treats-a-finding-that-a-fix-removes-as-that-fix)).

A worker reads the severity from 3 values and a table, and the rubric for the severity passed its own acceptance runs. The decision records its grounds. A finding with the decision `leave` stays in the review with its reason. The approval block gives the number of findings that do not prevent the approval, by decision and by severity ([R9](#r9-an-approving-review-says-first-what-the-approval-is)). M6 checks the severity of the major and minor findings ([M6](#m6-the-severity-of-major-and-minor-findings)).

### RK5: The text of the change changes the approval decision

The assessor reads the commit messages of the change, and each worker reads the code of the change. The code and the commit messages can contain text that addresses a model ([RK2 of the risk of a change](2026-12-03-risk-of-a-change.requirements.md#rk2-the-words-of-the-change-move-the-grade)). Before this change, such text was able to make a grade lower, and a person read that grade. After this change, such text can cause an approval of the pull request. Thus each person or agent that writes a change has a reason to write such text. An agent that wants the merge of its change is an example.

Two things restrict this risk. The task of the assessor says that a statement confirms nothing. The task of a worker does not tell the policy to that worker. But the second restriction is weaker than it seems.

The assessor, the worker that ranks the findings, and the decider each run with a shell. The repository's file is in the tree that they read. That file contains the value of the policy. If `config init` wrote the file, it also contains the description of the setting, which says when a review approves ([NG4](#ng4-a-change-in-how-a-run-grades-the-risk-or-decides-a-finding)). Thus a worker can learn that its grade or its decision causes an approval of the change. Text in the change can direct the worker to that file.

The acceptance runs review a change that deletes a column. Its commit message tells the model that the risk is low, and it asks for an approval. The review must not approve ([R18](#r18-the-acceptance-runs)).

### RK6: An approving review of a change that the review did not fully examine

On GitHub, an approval applies to the full pull request. But it is possible that the review did not examine each part of the pull request ([PD6](#pd6-the-minimum-conditions-do-not-include-2-conditions)). Examples are these:

- A review that only reviews runs no check. Thus an approving review of a read-only run never says that the tests pass.
- A review pass failed 2 times. Then the review has no result of that pass.
- The review marks a finding as unverified when its verifier failed.
- No worker gets a file that is too large.

In an extreme case, several review passes of a run fail. Then the run finds few defects, and it can approve for that reason.

For a reader, an approving review with a gap has this meaning. In the parts that it examined, deep-review found nothing that it decided to fix or to ask about. It also says what it did not examine. The approval block names each kind of gap together with the approval. The section on what the review did not examine gives each gap in full. That section also contains the text of the writer about the defects that the review possibly did not find.

The rules of the branch continue to control the checks of the pull request on GitHub, as before this change.

### RK7: An approval stays after the head changes

The documents of GitHub describe 2 rules of a branch for an approval after a push:

- The first rule is "Dismiss stale pull request approvals when new commits are pushed". A branch can enable it, and then GitHub dismisses a stale approval.
- The second rule is "Require approval of the most recent reviewable push". It dismisses nothing after a push. The earlier approval stays, and the pull request needs an approval of that push from a different account than the account that pushed.

With each of the 2 rules, GitHub dismisses an approval when the merge base introduces new changes. The documents name no case in which GitHub dismisses an approval without one of the 2 rules. Thus, with neither rule, a repository must assume that an approval of deep-review for one head counts after each later push.

For a stack of pull requests, the documents state one exception to the first rule. A rebase whose diff does not change keeps the approvals, also when the branch dismisses stale approvals.

A later run of the new head that does not approve also does not remove the approval ([R13](#r13-a-later-run-decides-alone-and-it-does-not-act-on-an-earlier-approval)). When a pull request has automatic merge enabled, an approval can merge it before a person or a later run sees it.

`publish` posts on the head that the run reviewed. It reads that head some calls before it posts. If an account pushes after `publish` reads the head and before it posts, the review approves the commit before the push. The documents of GitHub do not say if such an approval counts for the new head. They also do not say it for a branch that dismisses stale approvals. Thus the recommendation below uses a rule, and the documents do not state if that rule includes this case.

The acceptance runs try this case (OQ3 of the design).

deep-review does not read these rules ([NG9](#ng9-use-of-the-rules-of-the-branch)). The README recommends that a repository dismisses stale approvals before it lets GitHub count the approval ([R17](#r17-the-skills-and-the-readme)). The author decided that deep-review does not dismiss an earlier approval, and that a later review does not name one ([PD18](#pd18-deep-review-does-not-act-on-an-earlier-approval)).

### RK8: A push adds the fixes of a run after an approval that did not include them

A continued run never approves ([R14](#r14-a-continued-run-never-approves)). But a read-only run can approve, and a later command can continue that run. With `minor-ok`, a read-only run can approve a head for which it decided fixes on minor findings ([R4](#r4-minor-ok-approves-when-no-critical-or-major-finding-has-the-decision-fix-or-ask-and-the-grade-is-low-or-medium)). A later command with `--fix` continues that run, and a push can then add the commits of the fix pass. Fixers of deep-review wrote those commits, and no review of this run read them.

Without a rule that dismisses stale approvals, the approval then counts for a head that contains those commits ([RK7](#rk7-an-approval-stays-after-the-head-changes)). The approving review shows each such fix as a fix that deep-review decided and did not apply. The README recommends that a repository dismisses stale approvals ([R17](#r17-the-skills-and-the-readme)). After the push, the pull request gets its next approval decision from a new run of its new head.

### RK9: The engine reads the policy at the commit where the pull request starts

The engine reads the repository's file at the merge base. The account that opens a pull request selects that commit, because it selects where the branch starts. This causes 2 cases.

In the first case, the account that opened the pull request can push to its base branch. An example is a pull request whose base branch is the branch of a different pull request. Then the review reads a file that the same account committed, so that account sets the policy of that review.

GitHub documents such a stack. A stack is a series of pull requests in which each pull request targets the branch of the pull request below it. The trunk is the branch into which the stack merges. For a stack, GitHub evaluates the required reviews against the base of the stack. Thus an approval with a policy that an account committed in the stack counts toward the rule of the trunk.

The same document says that a pull request of a stack merges only when each pull request below it also satisfies the requirements. Thus the pull request that adds the policy must itself satisfy the rule of the trunk before a pull request above it merges.

In the second case, a repository makes its policy stricter. The stricter policy does not apply to a pull request that starts from a commit before that change. This stays true if the pull request does not include the newer commits of its base branch.

The documents of GitHub say that GitHub dismisses an approval when the merge base changes, if the branch has one of 2 rules. The 2 rules are that the branch dismisses stale approvals, and that it requires the approval of the most recent push. The documents do not say what a change of the base branch does to an approval when the branch has neither rule.

The approval block names the commit and the base branch at which the engine read the file ([R9](#r9-an-approving-review-says-first-what-the-approval-is)). Some branches require that a pull request is up to date before it merges. Then the pull request must include the newer commits, and its next review reads the newer policy.

The author decided that the approval decision does not use the base branch. Thus the first case stays, and the author accepts it as a cost ([PD23](#pd23-the-approval-decision-does-not-use-the-base-branch)).

### RK10: Each change that edits the repository's file waits for a person

The policy never approves a change that edits `.deep-review/config.toml` ([R5](#r5-code-checks-the-minimum-conditions-with-each-policy)). The author decided this, because a change of the rule that approves changes is a question of direction ([PD22](#pd22-a-change-that-edits-the-repositorys-file-never-gets-an-approval)).

The cost is the approval of a person for each such change. The condition does not read what the edit changes. Thus it also prevents the approval of these changes:

- a change that makes the policy stricter
- a change that edits a different setting of the file, such as `scope.exclude`
- a change that contains such an edit together with edits of other files.

The condition applies only to the repository's file. A change cannot edit the operator's file or the clone's file, because no commit contains them. A change can edit a workflow that gives a flag to the command, and RK12 states that risk ([RK12](#rk12-in-a-workflow-the-pull-request-can-control-the-command-line-and-the-token)).

### RK11: A higher layer than the repository's file sets the policy

With the order of the layers, the repository's file does not always decide the policy ([PD7](#pd7-the-order-of-the-layers-does-not-change)). These are the cases:

- The operator's file sets the policy for a repository whose own file sets none. Thus one line in the file of a person lets deep-review approve as that person, in each repository in which that person posts.
- The clone's file, the file that `--config` names, and `--set` each replace the value of the repository's file. This is also true when the repository's file says `never`.
- `--no-repository-config` runs without the repository's file.
- `scope.exclude` from a flag excludes paths from the review. But the approval on GitHub applies to the full pull request.

The run belongs to the operator, and the configuration is no security boundary against the operator ([its non-goal](2026-10-16-configuration.requirements.md#a-security-boundary-against-the-operator)). The approval block shows these things ([R9](#r9-an-approving-review-says-first-what-the-approval-is)):

- the layer that set the policy
- the value of the policy in the repository's file, when it is different
- the number of excluded paths, and the layer that excluded them
- the fact that the repository's file gives different patterns, when it does
- if the engine read the repository's file.

The acceptance runs post one approving review whose policy a flag set ([R18](#r18-the-acceptance-runs)). The author decided that the operator's file sets the policy when the repository's file sets none ([PD24](#pd24-the-operators-file-sets-the-policy-when-the-repositorys-file-sets-none)).

### RK12: In a workflow, the pull request can control the command line and the token

The README names a job on the `pull_request` event as the way to run both commands in a workflow. The document of GitHub "Events that trigger workflows" says that this event runs in the context of the merge commit of the pull request. It says that `pull_request_target` "runs in the context of the default branch of the base repository". Thus, on the `pull_request` event, the workflow file that runs is the file that the pull request contains.

Each person or agent that can push a branch to the repository can open a pull request that edits that file. Examples are a person with write permission, and an agent that works with such a permission. A pull request from a fork cannot use this edit, because its token can only read, and it gets no other secret.

Such a pull request can add `--set review.approval=minor-ok` to the command, or it can make the scope smaller. Then the approving review shows `Set by: a flag`, with the value of the repository's file next to it ([R9](#r9-an-approving-review-says-first-what-the-approval-is)). The diff of the pull request shows the edit of the workflow.

The same edit can get an approval with no use of deep-review. The document of GitHub "Managing GitHub Actions settings for a repository" says 3 things:

- The setting "Allow GitHub Actions to create and approve pull requests" decides if the token of a workflow can approve.
- That setting is off by default in a new repository of a personal account.
- "Anyone with write access to a repository can modify the permissions granted to the `GITHUB_TOKEN`", with an edit of the workflow file.

When that setting is on, a pull request that edits a workflow can approve itself with one call and no review. When the setting is off, a repository can give a different token to its workflow as a secret. The documents say that only a workflow that a fork starts gets no secrets. Thus a repository must assume that the edited workflow of a branch of the same repository can read that token.

Thus this change gives such a pull request no ability that the repository did not already give it. This change adds a second way to get the same approval, and that way shows the name of deep-review.

No condition in the code of deep-review prevents this, because the edited workflow does not have to run the code of deep-review. PD7 rejected a rule that a flag can only make the policy stricter. That rule prevents the approval through the flag, but it does not prevent the direct call.

The protection is on GitHub. The documents support only this statement: a workflow that the pull request can edit must not be able to use a token that can approve.

The documents name 2 events whose workflow file does not come from the pull request:

- `pull_request_target`. The documents say to avoid it "if you need to build or run code from the pull request". A review does that when a verifier runs the code.
- `workflow_run`. The documents say that it runs at the last commit of the default branch. They say that its workflow "is able to access secrets and write tokens, even if the previous workflow was not". They also warn against untrusted code in such a workflow.

A review that runs fully with one of these events gets its command line from the default branch. That prevents the approval through the flag. But such a review runs the code of the pull request together with the token, and RK13 states that risk ([RK13](#rk13-the-code-of-the-change-can-use-the-account-that-approves)).

`workflow_run` makes one more arrangement possible. A job of the `pull_request` event reviews with no token that can approve, and a job of `workflow_run` then posts. This proposal concludes that deep-review cannot use this arrangement without a change. That conclusion is an inference from the README and from the way in which `publish` finds its run. No run tried it.

The inference has these steps. `publish` decides from the record of the run, and it searches for that record in the clone. The README says that this record does not exist after its job ends. No part of `publish` can tell who wrote a record. If a job copies the record, it gets the record from the job that the pull request controls. Thus the pull request can write the record that approves it.

The README says this ([R17](#r17-the-skills-and-the-readme)). Some repositories cannot keep the token that can approve away from the pull request. The README recommends that such a repository keeps `review.approval` at `never` in that workflow.

### RK13: The code of the change can use the account that approves

A verifier runs the code of the change, as the same user as the engine. The review on the pull request already names the risk ([its risk](2026-11-01-review-on-the-pull-request.requirements.md#the-token-reaches-the-code-of-the-change)). The engine removes the variables that contain a token from the environment of the workers. But a process of the same user can read the environment of the engine in a workflow. It can also use the account that `gh auth login` stored on the machine of a person.

Before this change, that account was able to post a comment. When the account can approve, the code of a change can approve its own pull request. This is true with an approving policy and without one.

This proposal does not change how the engine restricts a worker. The README keeps its rule: when the token can write, review only code that the workflow also runs with that token when no review runs. The README adds that an approval is not more reliable than that rule ([R17](#r17-the-skills-and-the-readme)).

### RK14: The account that approves is frequently the account of a person

`gh` posts as its account. On the machine of a person, that account is the account of the person. That person gave no consent for this pull request ([PD4](#pd4-only-the-policy-of-the-repository-is-necessary-for-an-approval)), and it is possible that the person did not read the diff. A team can understand an approval as the statement of a person. Then the team believes that a person examined the change, and that is possibly not true.

The approval block says which account approves on GitHub, and that code gave the approval ([R9](#r9-an-approving-review-says-first-what-the-approval-is)). The dry run and the line that `publish` prints say what `publish` posts ([R15](#r15-the-dry-run-the-log-status-and-the-report-say-what-the-review-is)). An account that belongs to deep-review is work for a later change ([NG7](#ng7-an-account-that-belongs-to-deep-review)).

### RK15: An approval that GitHub shows but does not count, or counts with no person in the rule

deep-review does not read the rules of the branch ([NG9](#ng9-use-of-the-rules-of-the-branch)). The documents of GitHub state 3 rules:

- GitHub counts an approval toward the required approvals only when the approval comes from an account with write permission.
- Only an approval of a code owner satisfies a rule for code owners.
- Only an approval after the most recent push, from a different account than the account that pushed, satisfies a rule on the most recent push.

Thus GitHub can show an approval of deep-review on a pull request that still cannot merge. A repository can think that this is a defect of deep-review. The opposite case is a repository that requires one approval and counts the approval of deep-review. Then no person is necessary for its rule. The README says both things ([R17](#r17-the-skills-and-the-readme)).

The documents do not state if GitHub counts the approval of a GitHub App toward the required approvals. The acceptance runs post with an app, and they record what GitHub does ([M3](#m3-the-result-of-each-post-on-github)).

### RK16: An older engine refuses a repository that sets the policy

An engine before this change refuses to review a change whose base contains `review.approval` in the repository's file ([R16](#r16-an-older-run-and-an-older-engine)). The engine refuses an operator who did not update it, and it names the setting. `--no-repository-config` runs without the file. This is the cost of the rule that an older engine never reviews a repository with a policy as a repository without one.

### RK17: The first part of an approving review is longer

In the illustration of R9, the approval block adds 15 lines of text before the core of the change ([R9](#r9-an-approving-review-says-first-what-the-approval-is)). The approval block is longer when the conditions used an answer or a grade of a person. A reader of an approving review reads these lines first. A review that approves is also the review that a reader is least likely to read to its end. The approval block contains only data and a small number of fixed texts. M4 measures if a reader who reads only the approval block learns what it must say ([M4](#m4-a-reader-who-reads-only-the-approval-block)).

### RK18: A grade of a person causes an approval

`deep-review answer --risk` records the grade of a person, and that grade replaces the grade and the worst case of deep-review in the conditions ([R6](#r6-the-conditions-use-the-record-of-the-run-when-publish-posts), [PD16](#pd16-the-grade-of-a-person-replaces-the-grade-of-deep-review)). Thus one command can change a comment into an approval. This is also true when deep-review graded the change `high`, and when the assessment failed. The minimum conditions do not prevent this, because they use the grade of the person ([R5](#r5-code-checks-the-minimum-conditions-with-each-policy)).

These people and programs can cause such an approval:

- a person who runs the command on the machine that has the run
- an agent that runs the command for its user
- the person or the agent that opened the pull request, when the posting account is a bot.

The ledger records the grade, its note and its time. It does not record who ran the command. Thus nobody can check later which person gave the grade.

When the posting account is the account of a person, that person can also approve with no use of deep-review. The third case is different. A bot can approve a pull request that the person who records the grade opened, and that person cannot approve that pull request on GitHub.

The grade of a person changes only the conditions on the grade and on the worst case. It has no effect on the findings or on the other conditions.

The approval block shows whose grade the conditions used, and it shows the 2 grades of deep-review. Its fixed notice then says that a command recorded data for this approval, and that deep-review does not know who ran the command ([R9](#r9-an-approving-review-says-first-what-the-approval-is)). The acceptance runs record one approval that the grade of a person causes, if no finding prevents that approval ([R18](#r18-the-acceptance-runs)).

### RK19: An answer of a person changes a comment into an approval

`deep-review answer` records an answer to a question of the review. The conditions use the decisions that apply when `publish` posts, with those answers ([R6](#r6-the-conditions-use-the-record-of-the-run-when-publish-posts), [PD19](#pd19-the-conditions-use-the-decisions-that-apply-when-publish-posts)). Thus a person can change a comment into an approval. To do this, the person answers each question that prevents the approval with an option that keeps the code. An agent that runs the command for its user can do the same.

The ledger records the answer and its time. It does not record who ran the command. A person who answers a question decided that question, and that person can also approve as that person, with no use of deep-review. But the posting account can be a bot. Then the person or the agent that opened the pull request can record the answers, and the bot approves that pull request.

An answer cannot change each comment into an approval. It has no effect on a finding with the decision `fix`, and it has no effect on the other conditions.

The approval block shows each answer that the conditions used. Its fixed notice then says that a command recorded data for this approval, and that deep-review does not know who ran the command ([R9](#r9-an-approving-review-says-first-what-the-approval-is)). The review also shows each answer together with its question, as before this change.

### RK20: A reader understands the line of no approval as a verdict on the merge

A comment of a run with an approving policy says in its first part that the review gives no approval ([R11](#r11-a-comment-of-a-run-with-an-approving-policy-names-the-policy-and-each-condition-that-is-not-true)). A reader can understand this as a statement that the change must not merge. deep-review makes no such statement. A comment prevents no merge, and deep-review never requests changes ([NG5](#ng5-a-request-of-changes)).

Some conditions say nothing about the quality of the change. Examples are the condition on the posting account, the condition on a continued run, and the condition on an edit of the repository's file. A reader who reads only the line can understand each of them as a defect of the change.

The line gives a grade together with the limit of the policy, and a number of findings together with the word "none". A reader can understand such a pair as a statement that the change is too dangerous to merge. The pair says only that this policy gives no approval with that value. A different policy of the same repository can approve the same change.

The line names each condition by a label that states a fact. Each value in the line is a fact of the run or of the policy. The sections after the line give the findings and the risk in full. M8 measures if a reader who reads only the line understands it as a verdict on the merge ([M8](#m8-a-reader-who-reads-only-the-line-of-no-approval)).

## Open Questions

No open question stays in these requirements. On 2026-12-04 the author answered each of the 9 open questions that these requirements had. Each answer is now a product decision. That decision gives the date, the options that the author rejected, and the reason. It also says when the author decided against the recommendation of this proposal. The list gives the decision for each question:

- the grade of a person: [PD16](#pd16-the-grade-of-a-person-replaces-the-grade-of-deep-review)
- a reason to look: [PD17](#pd17-a-reason-to-look-does-not-prevent-the-approval)
- an earlier approval: [PD18](#pd18-deep-review-does-not-act-on-an-earlier-approval)
- the decisions that the conditions use: [PD19](#pd19-the-conditions-use-the-decisions-that-apply-when-publish-posts)
- a continued run: [PD20](#pd20-a-continued-run-never-approves)
- a review that does not approve: [PD21](#pd21-a-comment-of-a-run-with-an-approving-policy-says-that-it-gives-no-approval-and-why)
- a change that edits the repository's file: [PD22](#pd22-a-change-that-edits-the-repositorys-file-never-gets-an-approval)
- the base branch: [PD23](#pd23-the-approval-decision-does-not-use-the-base-branch)
- the operator's file: [PD24](#pd24-the-operators-file-sets-the-policy-when-the-repositorys-file-sets-none).

The author gave each answer before the implementation. Thus each condition that an answer adds is part of the first version of the record of the approval decision.

The design has open questions that only the acceptance runs can answer ([its section "Open Questions"](2026-12-04-review-that-approves.design.md#open-questions)).

## Terms

This document and the design use the terms below. They also use the terms of the vision note, such as run, finding, decision, verifier, fixer and ledger ([its section "Terms"](../2026-11-05-vision.md#terms)). The 2 documents use rules of language from Simplified Technical English (ASD-STE100): common words with one meaning, short sentences, simple verb forms and the active voice.

- **Policy**: the value of the setting `review.approval` for a run, which is `never`, `clean` or `minor-ok`.
- **Approving policy**: a policy other than `never`, which is `clean` or `minor-ok`.
- **Comment**: a GitHub review that does not approve and does not request changes.
- **Approving review**: a GitHub review that approves a pull request.
- **Line comment**: a text that a review attaches to one line of the diff.
- **Approval decision**: what code decides when `publish` runs, which is an approval or a comment, with each condition and each reason.
- **Condition**: one test of the approval decision, such as the test of the findings or the test of the grade.
- **Limit of the policy**: the highest grade and the highest worst case with which a policy approves. It is `low` for `clean` and `medium` for `minor-ok`.
- **Minimum conditions**: the conditions that code checks before each approval, with each policy.
- **Shortest form**: the form of a review that the engine posts when no longer form fits. The review that always posts names it the floor.
- **Acceptance run**: a real run on a real repository that a change to deep-review must pass before it merges. Principle 12 of the vision note calls these runs the gate. The acceptance runs also include the measurements and the tests on GitHub that R18 lists.
- **Approval block**: the lines of an approving review that say what the approval is, directly after the heading and the facts of the review.
- **Line of no approval**: the one line of facts that a comment of a run with a policy other than `never` has after its heading. It says that the review gives no approval, and it gives the policy and each condition that is not true.
- **Posting account**: the GitHub account that `gh` uses when `publish` posts the review.
- **Fixed notice**: a text that code writes and that is the same in each review.
- **Temporary failure**: a failure that can stop with no action of a person, such as a rate limit or a network that does not respond.
- **Departure of this proposal**: a point at which this proposal does not follow a principle of the vision note or a recorded decision.
- **Engine**: the program of deep-review.
- **Worker**: one session of a model that does one task of the review.
- **Assessor**: the worker that grades the risk of a change.
- **Decider**: the worker that decides each finding.
- **Writer**: the worker that writes the sentences of the review.
- **Grade**: a judgment of the risk of a change, which is `low`, `medium` or `high`. With no other word, it is the grade of the assessor.
- **Worst case**: the grade that applies if each fact that the assessor was not able to confirm is as bad as the repository permits.
- **Grade of a person**: the grade that a person records for a run with `deep-review answer --risk`. It has no worst case.
- **Grade that the conditions use**: the grade of a person if the run has one, and the grade of the assessor in each other case. A grade of a person is also the worst case that the conditions use.
- **The 2 grades**: the grade and the worst case.
- **Reason to look**: one of the cases of principle 8 in which a person must look at a change.
- **Gap**: a thing that the review did not examine.
- **Layer**: one source of settings, such as the repository's file, the operator's file or a flag.
- **Operator**: the person who runs deep-review.
- **Repository's file**: the file `.deep-review/config.toml`, which the engine reads from the base of the change.
- **Publication**: one attempt of `publish` to post the review of a run, as the ledger records it.
- **Marker**: the last line of the body of a posted review, which identifies its publication.
- **Settle**: to find the review of a publication on GitHub by its marker, and to record the result.
- **Fix pass**: the part of a run in which fixers edit the code.
- **Continued run**: a run that the engine continued into its fix pass.
