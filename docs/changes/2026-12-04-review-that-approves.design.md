# Technical Design: The review that approves

Product part: [2026-12-04-review-that-approves.requirements.md](2026-12-04-review-that-approves.requirements.md).

## Summary

This document is the technical design of the review that approves. It uses the terms that the requirements define ([Terms](2026-12-04-review-that-approves.requirements.md#terms)).

The settings registry gets one more repository-first setting, `review.approval`, with the values `never`, `clean` and `minor-ok`. A run of a pull request records this setting with its other settings in a new version of the configuration event, `review.configured@16`. The payload of version 16 is the payload of version 15, with the settings at version 3 of their record. The new version does not change what the workers of the run do.

`deep-review publish` computes the approval decision after it places the findings and before it renders the review. One pure function computes it: `approvalOf`, in a new module `src/review/approval.ts`. The function uses these inputs:

- the policy, from the record of the run
- the decisions and the answers of a person, from the reviewed state of the run
- the severities, the assessment, the grade of a person and the changed paths, from the same state
- the earlier publications of the run
- the account that opened the pull request, which `publish` gets when it reads the pull request
- the posting account, which one GraphQL query gives.

The reviewed state of a run is the run itself or, for a continued run, the run as it was before the continuation.

The engine records the approval decision in `publish.prepared@2` before it posts, with each condition and the data that the condition used. `reviewInput` gets the event of the review as an input, `APPROVE` or `COMMENT`. Before this change, `reviewInput` contains `COMMENT` as a constant. After `publish` posts, `publish.posted@2` records the state that GitHub gave to the review and the account that GitHub names for the review.

A post can ask for an approval, and GitHub can refuse that post with status 422. Then the engine records the publication as dropped, as before this change. The same command computes the approval decision again, finds the refused approval on the ledger, and posts the review as a comment.

The form of the review gets 2 new parts. An approving review gets the approval block after its heading, in the body and in the shortest form. A comment of a run with a policy other than `never` gets the line of no approval at the same place. Both parts contain only data and fixed texts from the table of words.

This change adds no worker, no role, no phase and no kind of event. The new golden fixture is `schema-1-24`. A golden fixture is a stored checkpoint that each later engine must open and fold.

## Non-Goals

### NG1: No worker, no role, no phase, no role prompt

The engine calls no model for the approval decision. The task, the schema and the prompt of each worker do not change. The digest of the roles does not change. Thus a run that the engine configured before this change resumes after it with the same roles.

### NG2: No new kind of event

Three kinds of event get a new version: `review.configured`, `publish.prepared` and `publish.posted`. `publish.dropped` keeps its one version. This change adds no kind of event.

### NG3: No change to the brief, the report or the JSON form of the brief

`briefOf`, `briefMarkdown`, `briefChatForm` and `briefJson` do not change. Outside the review on the pull request, 2 lines change in `status` and in "About this run":

- the line that names the posted review
- the line `Not followed: review.approval`.

`settingsNotes` in `src/review/settings-report.ts` already writes such a line for a repository-first setting whose value a higher layer replaced. Its code does not change.

### NG4: `publish` resolves no new setting from the files

As before this change, `publish` accepts only `--run`, `--dry-run` and `--repo`. It reads the policy from the record of the run. When it starts, it resolves `github.executable` and `github.args` from the operator's file and the clone's file, as before this change. It resolves no other setting.

### NG5: The engine reads no rule of a branch, dismisses no review and edits no posted review

The engine reads no branch protection and no ruleset. It dismisses no review and edits no review. It does not read the reviews of the pull request to find an earlier approval (R13 of the requirements). The engine makes one new call that reads from GitHub, and that call reads the posting account.

### NG6: No change to the placement of a finding, the cleaning, or the order in which the form removes parts

`placeFindings`, `public-text.ts` and `fitOrder` do not change. The approval block is part of the heading, and the form never removes the heading.

## Context

The author verified this context at the head of `main` after the merge of the risk of a change, pull request #140. The verification used no uncommitted change.

### Before this change, the event of a review is a constant

`reviewInput` in `src/github/pull-request.ts` builds the JSON body of the post. The body contains `commit_id`, `body`, `event: 'COMMENT'` and the line comments. Each line comment has `path`, `line`, `side: 'RIGHT'` and `body`. `postReview` posts this body to `repos/<owner>/<repo>/pulls/<n>/reviews`, and it returns the `id` and the `html_url` of the response.

`publish` stores `reviewInput(review)` in the evidence store as the payload of the publication, and the stored payload never changes. Thus the record contains what `publish` sent, with the event.

### What `publish` does and records

`publishLocked` in `src/review/publish.ts` has the lock of the run and does 8 steps in order. The source code of the function gives the same numbers to these steps:

1. It settles a publication that has no recorded result after a stop. It finds the review by the marker on the last line of the body.
2. It returns the URL of a run that `publish` posted before.
3. It refuses what `whyNotPostable` names. Then it reads the pull request again with `requireUnmoved`, and it refuses a pull request that is not open. It also refuses a head or a merge base that is not the head or the base of the run.
4. It lists the files of the pull request, places each finding, and renders the review with `pullRequestForm`.
5. A dry run ends here.
6. It records `publish.prepared@1`.
7. It posts.
8. It records `publish.posted@1`, or `publish.dropped@1` when GitHub responds with a status from 400 to 499.

For a continued run, `publishLocked` reads all of this from `reviewedOf`. `reviewedOf` gives the state that the fold computes from the events of the run before the continuation. The fold is the code that computes the state of a run from its events.

The 3 events of a publication contain these things:

- `publish.prepared@1`: the marker, the target, the commit, the stored payload, the place of each finding, and the number of secrets that the cleaning replaced. The cleaning is the step that makes a text safe to post. It replaces secrets and paths of the machine, and it writes as code a text that GitHub can change into a mention or a link.
- `publish.posted@1`: the marker, the id and the URL of the review, and the line comment of each finding.
- `publish.dropped@1`: the marker and the reason. The reason is `refused`, with the status and the message of GitHub, or `not-found`.

A reducer is the function of the fold for one kind of event. The reducers in `src/checkpoint/publish-fold.ts` refuse 3 things: a second publication with no recorded result, a second posted publication, and a wrong serial in the marker. The serial counts the prepared publications of the run from 1. After a dropped publication, the run can prepare a new publication. After a refused post, `publish` exits with 2 and gives the action that `refusedAction` returns for the status.

`allowed.publish` in `src/command.ts` is `run`, `dry-run`, `repo` and `help`. When the command starts, `publishGhOf` resolves the executable of `gh` from the operator's file and the clone's file. `publish` reads the language of the review from the record of the run.

### The settings and their record

`src/config/settings.ts` declares each setting one time, with its owner, the schema of its value, its default, its flag and a description. `layerOrder` gives the order of the layers for each owner. `review.language` is the setting that is most similar to the new setting. It is repository-first, it has a default, and it has no flag of its own.

`resolveSettings` in `src/config/resolve.ts` is pass 2 of the resolution. For each setting, it uses the highest layer in the order of its owner that sets the setting. It lists in `notFollowed` each repository-first value of the repository's file that a higher layer replaced with a different value.

The engine reads the repository's file at the base of the change. For a pull request, the base is the merge base that GitHub gives. The result contains the state of the file, which is `read`, `absent` or `skipped`. It also contains the commit, and it says if the change edits the file.

`parseConfig` in `src/config/files.ts` checks the names in a file. It refuses a name that the registry does not contain when the name is in the repository's file or in the file that `--config` names. It ignores such a name in the operator's file and in the clone's file. `readRepositoryConfig` reads the repository's file through git and gives it to `parseConfig`. `readConfigFile` gives it the 3 other files.

A run records its settings in `review.configured`. `recordedSettingsV2` in `src/checkpoint/events.ts` is a frozen vocabulary: a fixed copy of the names that version 2 of the record contains. `test/config/record.test.ts` makes sure that this list is equal to the names of the registry. Thus a new setting in the registry needs a new version of the record, and a new version of the configuration event that contains it ([TD4 of the configuration](2026-10-16-configuration.design.md#td4-recorded-in-reviewconfigured6-with-a-new-version-for-each-later-setting)).

The controller records `review.configured@15`, with `settingsRecordV2Of`, for a run whose scope has a pull request. It records `review.configured@14` for each other run. `settingOf` in `src/config/record.ts` reads one recorded setting. For a setting that the version of the run does not record, it gives the value null and no layer.

### What the ledger contains for the conditions

A run that has its report has one decision for each ranked finding: `fix`, with a `departure` or with none, `ask`, or `leave`. `degradationOf` in `src/review/steps.ts` gives no degradation to the unit of the decider. Thus a decider that fails 2 times blocks the run, and each finding of a finished run has a decision.

A finding with the decision `leave` names one of 4 reasons: `outside-change-not-regression`, `superseded`, `intended` or `settled`. The reducer of the decisions is in `src/checkpoint/review-fold.ts`. It accepts the reason `superseded` only when the reason names a different finding of the run that has the decision `fix`. Each ranked finding has a severity: `critical`, `major` or `minor`.

`ReviewState.assessment` is one of 3 things: the recorded assessment with its grade and its worst case, the failure, or null. It is null in a run without the assessor, and `assessmentStep` says if a run has the assessor. The schema of `assessment.recorded@1` refuses a worst case that is lower than the grade. It also has a rule for the grade and the worst case. They are different when the assessment lists a fact that the assessor was not able to confirm, and they are equal in each other case.

`review.answers` contains each answer of a person. An answer is one of 3 kinds. It selects an option of a question, it accepts a fix against a written rule, or it rejects such a fix. Each option of a question records if it edits the code, as `edits`. The last answer for a finding replaces each earlier answer for that finding.

`ReviewState.personGrade` is the last grade that a person recorded. It is one grade, and it has no worst case. The engine accepts it only in a run that has the assessor and its report. The events of an answer and of a grade record no account.

The capture of a pull request records its base branch as `baseRef`. The scope contains the patterns of `scope.exclude` and the number of paths that the patterns excluded. The scope lists each changed file of the run, and it lists 2000 files at most. It also lists the excluded paths by name, and it names 2000 of them at most. The brief gives the gaps of the run as `notExamined`, each with the kind of its facts.

The brief has the field `conditions`. That field gives the 2 reasons to look that the assessor judges, and it says if the assessor judged them.

### The form of the review

`renderBody` in `src/review/pull-request-form.ts` joins the sections of the body. The first section is `headingSection`. It contains the lines of `headingFacts`, and then the notice of what the form removed. `floorBody` builds the shortest form as a separate body. That body starts with the same `headingFacts`. It contains no text of a worker and no text whose length a run decides.

Each word that the engine writes comes from `PullRequestWords` in `src/review/pull-request-words.ts`. It has one table for English and one table for Korean, and a test makes sure that the 2 tables have the same keys. The table already names each layer of the settings, as `layers`. The line that says which layer set `scope.exclude` uses those names.

### What the engine reads from GitHub before this change

`readPullRequest` returns 8 fields of a pull request. They are the URL, the state, the merged flag, the head, the base branch, the number of files, the title and the body. It returns no account that opened the pull request. `listReviews` returns the id, the URL and the body of each review. No code reads the posting account.

Each call uses `runGhApi` in `src/github/gh.ts`. `runGhApi` runs `gh api` with a method, an endpoint, a host and a JSON body on stdin. It returns a response with its status, or one of 4 other results. The 4 results are: no `gh` program on the machine, a timeout, no account, and a response that it cannot read.

It returns that last result for 2 different cases. In the first case, `gh` stops with no response, for example when the network does not respond. In the second case, `gh` exits with an error after a response with status 200. When a GraphQL response contains `errors`, `gh` exits in this way.

### GitHub: what its documents state

The table gives each fact that this design uses, with the title and the address of the document that states it. The author read the documents on 2026-12-04.

| Fact | Document |
|---|---|
| A call creates a review with the event `APPROVE`, `REQUEST_CHANGES` or `COMMENT`. The last 2 events require a body. The response contains the `user` of the review, with a `login`, or null. It contains the `state`, which is a string, and the document lists no values for it. It contains the `commit_id`, which is a string or null. The document gives the statuses 200, 403 and 422, "Validation failed, or the endpoint has been spammed" | "REST API endpoints for pull request reviews", <https://docs.github.com/en/rest/pulls/reviews> |
| The call that creates a review works with 3 kinds of token. They are a user access token of a GitHub App, an installation access token, and a fine-grained personal access token. The token needs write access for the repository permission "Pull requests" | The same document |
| A call lists the reviews of a pull request in chronological order. Each review has its `body` and the same `user` and `state`. The `user` can be null | The same document |
| The call `PUT /repos/{owner}/{repo}/pulls/{pull_number}/reviews/{review_id}/dismissals` dismisses a review. It requires a `message` and the same permission. The document says: "To dismiss a pull request review on a protected branch, you must be a repository administrator or be included in the list of people or teams who can dismiss pull request reviews" | The same document |
| The document says: "repository administrators or people with write access can dismiss a review". It also says: "Dismissing a review changes the status of the review to a review comment". A dismissal needs a comment that gives the reason | "Dismissing a pull request review", <https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/dismissing-a-pull-request-review> |
| "Pull request authors cannot approve their own pull requests." A repository can require approvals from people with write or admin permissions. Then those approvals "count toward merge requirements", and the approvals of other reviewers "do not affect whether the pull request can be merged". A reviewer can dismiss the reviewer's own review of a pull request that changed. The document states a second case in which GitHub refuses an approval: "You will also not be able to approve a pull request that was raised by GitHub Copilot if it was you who assigned Copilot to the issue to which the pull request relates". It also says that "GitHub Copilot reviews do not count toward those requirements" | "Approving a pull request with required reviews", <https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/approving-a-pull-request-with-required-reviews> |
| A branch can require approving reviews "from people with write permissions in the repository or from a designated code owner". It can dismiss stale approvals. The document says: "If the diff changes from this state", "the approving review is dismissed as stale". The diff changes with a push, an update of the branch, or a merge into the target branch. A branch can restrict who dismisses a review. A pull request can have automatic merge, which merges it when it satisfies all requirements | "About protected branches", <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches> |
| A branch can require that "the most recent reviewable push must be approved by someone other than the person who pushed it". That rule dismisses nothing after a push. With that rule, GitHub does not dismiss "stale" reviews, and the pull request "remains approved as long as someone other than the person who made the most recent changes approves it". With that rule, and with the rule that dismisses stale approvals, "approving reviews will be dismissed as stale if the merge base introduces new changes after the review was submitted" | The same document |
| A ruleset has the same rules. Its restriction of who can dismiss a review names "the users, teams, or GitHub Apps" that can dismiss | "Available rules for rulesets", <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets> |
| A code owner is a user or a team with write permission. The CODEOWNERS file names a code owner as `@username` or `@org/team-name`. When a branch requires reviews from code owners, "an approval from *any* of the owners is sufficient" | "About code owners", <https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners> |
| The setting "Allow GitHub Actions to create and approve pull requests" decides "whether `GITHUB_TOKEN` can create and approve pull requests". The document says: "By default, when you create a new repository in your personal account, workflows are not allowed to create or approve pull requests". A repository of an organization inherits the setting of the organization. "Anyone with write access to a repository can modify the permissions granted to the `GITHUB_TOKEN`", with an edit of the `permissions` key of the workflow file | "Managing GitHub Actions settings for a repository", <https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository> |
| "The `GITHUB_TOKEN` secret is a GitHub App installation access token" | "GITHUB_TOKEN", <https://docs.github.com/en/actions/concepts/security/github_token> |
| A workflow of the `pull_request` event runs on the merge commit of the pull request. `pull_request_target` "runs in the context of the default branch of the base repository, rather than in the context of the merge commit, as the `pull_request` event does". The document says to avoid it "if you need to build or run code from the pull request". "The `GITHUB_TOKEN` has read-only permissions in pull requests from forked repositories". GitHub passes no other secret to a workflow that a fork starts | "Events that trigger workflows", <https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows> |
| A workflow of `workflow_run` runs at the last commit of the default branch, and only if its file exists there. It "is able to access secrets and write tokens, even if the previous workflow was not". The document warns that untrusted code that runs on `pull_request_target` or on `workflow_run` "may lead to security vulnerabilities" | The same document |
| "Get the authenticated user", `GET /user`, works with a user access token of a GitHub App and with a fine-grained personal access token. Its list of tokens does not contain the installation access token | "REST API endpoints for users", <https://docs.github.com/en/rest/users/users> |
| The GraphQL query `viewer` gives "The currently authenticated user", of the type `User` | "Users", in the GraphQL reference, <https://docs.github.com/en/graphql/reference/users> |
| When a request exceeds the primary rate limit, "the response status will still be `200`, but you will receive an error message, and the value of the `x-ratelimit-remaining` header will be `0`". For a secondary rate limit, "the response status will be `200` or `403`". That response has a `retry-after` header, an `x-ratelimit-remaining` of `0`, or neither. A request to which GitHub cannot respond in time gets the status 502 or 504 | "Rate limits and query limits for the GraphQL API", <https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api> |
| "API requests made by an app installation are attributed to the app". An installation access token works with the GraphQL API. The example of the document for a GraphQL request with the authentication of an installation is the query `viewer { login }` | "Authenticating as a GitHub App installation", <https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation> |
| An app authenticates as an installation with an installation access token. The app gets that token with a JSON web token and a `POST` to `/app/installations/INSTALLATION_ID/access_tokens`. "The installation access token will expire after 1 hour" | "Generating an installation access token for a GitHub App", <https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app> |
| The states of a review are `APPROVED`, `CHANGES_REQUESTED`, `COMMENTED`, `DISMISSED` and `PENDING` | "Pull requests", in the GraphQL reference, <https://docs.github.com/en/graphql/reference/pulls> |
| The call that reads a pull request gives its `user`, with a `login`, and `base.repo.default_branch` | "REST API endpoints for pull requests", <https://docs.github.com/en/rest/pulls/pulls> |
| A stack is a series of pull requests in one repository. Each pull request of a stack targets the branch of the pull request below it. For a stack, "Required reviews" are "Evaluated against the stack base". A pull request of a stack merges only when "All pull requests below it" also satisfy the requirements. A rebase of a stack "doesn't count as a new, reviewable commit if the diff does not change". The document says: "Approvals are retained in this situation, even when the Dismiss stale pull request approvals when new commits are pushed rule is enabled" | "Stacked pull requests", <https://docs.github.com/en/pull-requests/reference/stacked-pull-requests> |

### GitHub: what its documents do not state

The documents do not state 5 things that are important for this design.

First, the documents do not state the status and the message of a refused approval. They give the status 422 for a review that fails validation. The design of the review on the pull request records that people report a refused approval when an account approves its own pull request. It records no status ([its context](2026-11-01-review-on-the-pull-request.design.md#github-and-gh)). People also report the status 422 with the message "Can not approve your own pull request". This design did not verify that report.

Second, the documents do not state the login that `viewer` gives for a request with an installation access token. The document "Authenticating as a GitHub App installation" shows that same query with the authentication of an installation. It does not state the login in the response. For example, it does not state if the login ends in `[bot]`. People report that form for the `login` of an app in a REST response.

Third, the documents do not state the effect of 3 things:

- a later review of the same account with the event `COMMENT`, on the earlier approval of that account
- a later push or a change of the base branch, on an approval, when no rule dismisses stale approvals
- an approving review on a commit that is not the head of the pull request when `publish` posts the review.

About an older `commit_id`, the document on reviews says only that it "may render your review comment outdated".

Fourth, the documents state that the token of a workflow can approve when the setting permits it. They do not state if such an approval counts toward the required approvals. They also do not state if the approval of a different GitHub App counts.

Fifth, the documents do not state if the account of a GitHub App can be a code owner. The document on code owners names users and teams.

The first 3 things are open questions below: OQ2, OQ4 and OQ3. The acceptance runs try each of them that they can test. For the fourth thing, they try the app of the acceptance runs (OQ4), and they try no token of a workflow. No acceptance run can test the fifth thing. The README says that the documents do not state the last 2 things (R17 of the requirements).

## Design

### The setting (R1)

`src/review/vocabulary.ts` gets `approvalPolicies`, `['never', 'clean', 'minor-ok']`. The registry in `src/config/settings.ts` gets the entry `review.approval`, directly after `review.language`. The table gives the declaration of the entry.

| Field | Value |
|---|---|
| `owner` | `repository-first` |
| `value` | One of `approvalPolicies` |
| `defaultOf` | `never` |
| `defaultWords` | `never` |
| `example` | `clean` |
| `flag` | None. `--set review.approval=<value>` sets the value for one run |
| `describe` | This setting says when the review that `deep-review publish` posts on a pull request is an approval and not a comment. `never` makes the review a comment in each case. `clean` approves when deep-review decides to fix nothing and to ask nothing, and the grade of the risk and its worst case are `low`. `minor-ok` approves when deep-review decides no fix and no question for a critical or major finding. With `minor-ok`, the grade and the worst case must also be `low` or `medium`. The conditions use each answer and each grade that a person records with `deep-review answer` |

Pass 2 resolves this setting as it resolves each repository-first setting. Thus `notFollowed` names it when a higher layer replaced the value of the repository's file with a different value. Pass 1 does not need it. The commands `config show`, `config explain`, `config init` and `config validate` get the setting from the registry, and they need no new code.

`initText` in `src/config/command.ts` writes the text of `describe` above each setting. Thus a repository's file that `config init` wrote says when a review approves. A worker with a shell can read that file in the tree (NG4 and RK5 of the requirements).

### The record of the setting, and `review.configured@16` (R1, R16, TD1)

`recordedSettingsV3` in `src/checkpoint/events.ts` is a new frozen vocabulary. It contains the names of version 2, with `review.approval` after `review.language`, in the order of the registry. It also contains the 3 values of the policy.

The test of the registry makes sure that version 3 is equal to the names of the registry. Before this change, it makes sure of that for version 2. After this change, it also checks versions 1 and 2. Each must be equal to those names without the settings that the version does not record.

`settingsRecordedV3` is version 2 of the record with 2 additions. The value of `review.approval` is one of its values. The name `review.approval` is one of the names for the layers and for the values not followed. `reviewConfiguredV16` has the shape of version 4 with `settings: settingsRecordedV3`. It has the same refinement as each version from 6.

The reducer of version 16 uses `explainedConfiguration` with the flags of version 15. Thus the fold refuses version 16 in 2 cases: a run that fixes from its start, and a run whose scope has no pull request. It refuses versions 10 to 13 and 15 in the same 2 cases.

This design adds no flag to `ConfiguredSteps`. The settings of a run show if the run records the policy. `settingsRecordVersion` reads the version of the record from the settings in the same way, and it returns 3 for a record that contains `review.approval`.

`settingsRecordV3Of` in `src/config/record.ts` builds the record, and `recordedNames` accepts version 3. The controller records version 16 in each case in which it records version 15 before this change. It checks the payload against the schema of the version before the run exists. A run whose scope has no pull request continues to record version 14, because `publish` never posts such a run.

`settingOf(configuration, 'review.approval')` returns the value and the layer for a run at version 16. It returns the value null for each older run. `publish` uses that null to identify a run with no policy on its record.

Three places in `src/review/controller.ts` compare a version with 15, and each of them changes to 16:

- the type of the configuration that the controller records
- the check of the payload before the run exists
- the line of the log that names the language of the review.

`explanationConfiguredAt` in `src/checkpoint/review-fold.ts` names version 15 in the text of a refusal. After this change, it names version 16 together with version 15. The same file refuses an event of the assessment in a run without the assessor. The text of that refusal says "review.configured@14 or @15", and after this change it also names version 16. The writer of a run at version 16 answers at version 5, as for version 15.

When a run resumes, the engine compares the recorded value with the value that the files give at that time. It names a difference on stderr, as for each recorded setting, and it does not apply the new value. A continuation into the fix pass records nothing about this setting.

### The two accounts (R7, TD5, TD8)

`pullRequestSchema` in `src/github/pull-request.ts` gets the field `user`, which is an object with a `login`, or null. `PullRequest` gets the field `author`, which is the login or null. `requireUnmoved` in `publish` already reads the pull request. After this change, it returns the `author` together with the number of files.

A new function, `readViewer(gh, host)`, reads the posting account. It uses `runGhApi` to post `{ "query": "query { viewer { login } }" }` to the endpoint `graphql` of the host that the run recorded. Then it reads `data.viewer.login`. `publish` puts the result of that call in one of 4 groups:

- The posting account has a name. This is a response with status 200 and a login that is not empty and has 100 characters at most.
- The engine cannot name the account. This is a response with status 200 and no such login, or with an error that is no rate limit. It is also a status from 400 to 499 that is no rate limit. In these cases GitHub responded, and the same call gets the same response again.
- A temporary failure. This is a rate limit, a run of `gh` that stops with no response, a timeout, or a status of 500 or more. The command exits with an error, and it posts nothing and records nothing. Thus the next `publish` reads the account again, and the run can still get its approval after a temporary failure.
- `gh` does not exist on the machine, or it has no account for the host. `publish` refuses with the action for that case, as its other calls that read from GitHub do.

Two logins are the same account when they are equal, and the comparison ignores the case of the letters.

`publish` identifies a rate limit from the headers of the response: a `retry-after` header, or an `x-ratelimit-remaining` header of 0. `refusedAction` identifies a rate limit for a refused post in the same way. The document of GitHub says how the GraphQL API responds to an exceeded rate limit. It responds with status 200 and an error, or with status 403 for a secondary rate limit.

After a response with a rate limit, the command exits with 2, and it names the time to wait. A rate limit on the post has the same effect. After no response, a timeout, or a status of 500 or more, the command exits with 1. Each call of `publish` that reads from GitHub before the record does the same.

The same document says that a secondary rate limit can come with neither header. `publish` handles such a response as an error that is no rate limit. Then it posts the run as a comment for the reason `account-unknown`. This is the only temporary failure that `publish` handles as a permanent failure. The response does not show which of the 2 it is.

To identify the other cases, `runGhApi` returns one more kind of result, `error-after-answer`, beside the kind `unreadable`, which stays:

- `unreadable`: `gh` stopped with no response, or gave a response that the engine cannot read, as before this change.
- `error-after-answer`: `gh` gave a response that the engine can read, and the status of that response and the exit code of `gh` disagree. An example is a response with status 200 whose GraphQL body contains `errors`, after which `gh` exits with 1. For this kind, `runGhApi` returns the status, the headers and the body.

Each other caller handles `error-after-answer` as it handles `unreadable`, with the same words.

`listReviews` returns 2 more fields for each review: the `state` as a string, and the `login` of the `user` or null. Thus one review without a `user` does not make the list unreadable. This is important for more than this change. The step that settles a publication reads this list for each run, also for a run of version 1.

`NewReview` gets the field `event`, and `reviewInput` writes it. `postReview` returns the `state` as a string and the `login` or null, together with the id and the URL.

The check of the 2 accounts does not find the second case in which GitHub refuses an approval. The document of GitHub states that case: a pull request that GitHub Copilot raised for an issue that the posting account assigned to Copilot. GitHub then refuses the approval, and the rule of R12 applies. `publish` posts the review as a comment if the status is 422. The document does not state the status for this case, and it does not state it for the first case (OQ2).

### The approval decision (R3 to R8, R12, R14, TD2, TD4)

`approvalOf` in `src/review/approval.ts` is a pure function. It has 4 inputs:

- the reviewed state of the run, which is `reviewedOf` for a continued run
- the publications of the full run
- the account that opened the pull request
- a function that reads the posting account, which `approvalOf` calls one time at most.

`publish` calls `approvalOf` only for a run whose record contains a policy.

The 7 conditions that use the ledger are a separate function. Its inputs are the policy, the decisions with the answers, the severities, the 2 grades, the scope, the publications, and the continuation of the run. `approvalOf` gives that function the record of the run. The script of the acceptance runs gives it the policy and the grades from its flags. Thus the script also works for a run that records no policy.

Each approving value of the policy gives 2 things: the severities that can prevent an approval, and the limit. One constant of the module contains them.

| Policy | Severities that can prevent an approval | Limit for the grade and for the worst case |
|---|---|---|
| `clean` | `critical`, `major`, `minor` | `low` |
| `minor-ok` | `critical`, `major` | `medium` |

For `never`, the function evaluates no condition, and it returns a comment with the reason `policy-never`. For a different value, it evaluates the conditions of the table below, in this order.

| Condition | The condition is true when | It records | Its reason when it is not true |
|---|---|---|---|
| `findings` | No ranked finding with a severity that the table above gives for the policy prevents the approval. The list after this table says which findings prevent it | The ids of the findings that make it not true. The answers of a person that it used | `findings` |
| `graded` | A person recorded a grade, or the run recorded an assessment that did not fail | The source of the grade, which is `person` or `assessor` | `not-graded` |
| `grade` | The grade that the conditions use is not higher than the limit, and it is not `high` | The grade and the limit. With a grade of a person, also the grade of the assessor, or null | `grade` |
| `worst-case` | The worst case that the conditions use is not higher than the limit | The worst case and the limit. With a grade of a person, also the worst case of the assessor, or null | `worst-case` |
| `policy-file` | The changed files of the scope do not contain `.deep-review/config.toml`, and its excluded paths do not contain it. The condition is not true when the scope does not name each excluded path | Nothing more | `policy-file` |
| `continuation` | The engine did not continue the run into its fix pass | Nothing more | `continued` |
| `refusal` | The run has no publication that asked for an approval and that has a `publish.dropped` record with the reason `refused` and the status 422. The condition ignores such a publication when the comment that `publish` prepared directly after it also has a `publish.dropped` record with the status 422 | Nothing more | `github-refused` |
| `account` | `publish` was able to name the posting account | The login, or null | `account-unknown` |
| `author` | The posting account is not the account that opened the pull request. This is also true when GitHub gives no such account | Nothing more. The record contains the login of that account in a separate field | `own-pull-request` |

The function evaluates some conditions only in some cases:

- It evaluates `grade` and `worst-case` only when `graded` is true.
- It evaluates `account` only when each condition before it is true. Thus the engine reads the posting account only then.
- It evaluates `author` only when `account` is true.

The review is an approval when the function evaluated each condition and each condition is true. In each other case, the review is a comment. Then the approval decision lists the reason of each condition that the function evaluated and that is not true, in the order of the table.

When the policy is not `never`, the approval decision also contains the login of the account that opened the pull request. The login is null if GitHub gives none. The call that reads the pull request always gives that login. Thus the record contains it also when `account` is not true, and when the function did not evaluate `account`.

The function uses these data:

- The function uses the decision that the decider recorded for each finding, and the last answer for that finding in `review.answers` (R6).
- A finding with the decision `fix` prevents the approval. An answer that accepts or rejects a fix against a written rule does not change this.
- A finding with the decision `ask` prevents the approval when it has no answer. It also prevents the approval when the option of its last answer edits the code.
- A finding with the decision `ask` does not prevent the approval when the option of its last answer keeps the code.
- The answers that the condition used are the last answers for the findings with the decision `ask`. For each, the condition records the id of the finding, the option, and if the option edits the code.
- A finding with the reason `superseded` can prevent the approval with its own severity. The severity of the finding whose fix removes it has no effect (R4 and PD15 of the requirements).
- A finding with one of the 3 other reasons for `leave` does not prevent the approval.
- When `personGrade` of the reviewed state is not null, the function uses that grade as the grade and as the worst case (R6).
- In each other case, the function uses the grade and the worst case of the recorded assessment.
- A run whose assessment failed has a grade when a person recorded one. Thus such a run can approve (PD16 of the requirements).
- The severity is the severity that the ranking gave.
- The changed paths are the files of the scope and its excluded paths. The function does not use the record of the settings that says that the change edits the file. A run that skipped the file records no edit of it (PD22 of the requirements).
- The scope names 2000 excluded paths at most. When the settings excluded more paths, the function cannot know that the change does not edit the file. Then `policy-file` is not true.
- For a continued run, the function uses the run as it was before the continuation, as the review does. The condition `continuation` is not true for such a run, so its review is always a comment (R14).

The function returns a value of the type that `publish.prepared@2` records as `approval`, together with the event.

### The events and the fold (R8, R12, TD2, TD3, TD7)

The table gives the 3 new versions.

| Event | Version | What is new |
|---|---|---|
| `review.configured` | 16 | The payload of version 15, with its settings at version 3 of the record. That record contains `review.approval` |
| `publish.prepared` | 2 | The payload of version 1, `event`, and `approval`, which is the approval decision |
| `publish.posted` | 2 | The payload of version 1, `state` and `account`. These 2 fields are the result of the post on GitHub |

`src/checkpoint/events.ts` gets a new frozen vocabulary, and a test makes sure that it is equal to the vocabulary of `src/review/vocabulary.ts`. It contains 3 lists:

- the events of a review, `APPROVE` and `COMMENT`
- the reasons of the table above, and `policy-never`
- the 5 states of a review that the reference of GitHub names.

`approval` in `publish.prepared@2` contains these things:

- the policy and its layer
- the login of the account that opened the pull request, or null
- one entry for each condition of the table
- the list of the reasons.

The entry of a condition is null when the function did not evaluate the condition. For each other condition, the entry says if the condition is true, and it contains what the table says that the condition records. The list of `findings` has 2000 ids at most, which is also the maximum number of places of a publication. The list of the answers has the same maximum. A login has 100 characters at most.

The schema makes sure that the parts of the record agree with each other. It has these rules:

- The event is `APPROVE` when each condition is present and true, and only then. In that case `account` records a login, and the list of the reasons is empty.
- A comment lists one reason or more.
- With `never`, each condition is null, the login of the account that opened the pull request is null, and the only reason is `policy-never`.
- The list contains a reason for each condition that is present and not true, and for no other condition.

Thus the ledger accepts no approval for which the function did not evaluate `account`. The rule of R7 does not depend only on `approvalOf` (TD3).

The reducers in `src/checkpoint/publish-fold.ts` get 4 rules:

- A run whose configuration records the policy must prepare its publications at version 2, and each other run must prepare them at version 1. Thus one run has only one version of this kind of event. The fold already has a rule of this kind: the version of the candidate events of a run depends on the version of its configuration.
- The policy and the layer of `approval` must be the policy and the layer in the record of the run.
- The reducer refuses a publication whose event is `APPROVE` when the minimum conditions are not true.
- The reducer refuses a publication whose event is `APPROVE` in a run that the engine continued.

The minimum conditions are true when these 4 things are true:

- The state of the run contains a grade of a person or a recorded assessment.
- The grade that the conditions use is not `high`.
- The worst case that the conditions use is not higher than the limit of the policy.
- The scope of the run satisfies the condition `policy-file`.

The third rule of the reducers is the check of the minimum conditions of R5. The reducer has its own lines of code for it, and it does not call `approvalOf` (TD3).

The fourth rule is no minimum condition of R5. With that rule, only a run that did not continue can approve. For such a run, the reviewed state is the state of the run at the event. Thus the reducer and `approvalOf` check the same state.

`publish.posted@2` records the result of a publication of version 2 that has no recorded result. `publish.posted@1` does the same for version 1. `state` is one of the 5 states, or null when GitHub gives a string that is none of them. `account` is a login or null. The fold applies no rule to the state, because GitHub decides it. `publish` writes a line to the log when the state is not the state that the event asked for.

`publish.dropped@1` does not change. The condition `refusal` uses it. The condition searches for a dropped publication with the reason `refused`, the status 422 and the prepared event `APPROVE`. It ignores such a publication when the record of the next publication is also `publish.dropped` with status 422. That next publication is the comment that the same command prepared directly after it (TD4).

### Publish (R8, R12, R15)

`publishLocked` keeps its order and gets 4 additions. The numbers of the steps are the numbers in the source code of the function before this change.

In step 1, when `publish` settles a publication of version 2, it records `publish.posted@2`. The record contains the state and the account that the list of the reviews gives for the review with the marker.

After step 4 places the findings, `publish` calls `approvalOf` for a run whose record contains a policy. It gives the approval decision to `pullRequestForm`.

In step 6, `publish` records `publish.prepared@2`. The stored payload of that record contains the event. In step 7, `publish` posts with that event.

In step 8, `publish` records a response with a status from 200 to 299 as `publish.posted@2`. It records a response with a status from 400 to 499 as `publish.dropped@1`, as before this change.

When the post asked for an approval and the status is 422, `publish` does these things:

1. It writes the status and the message of GitHub to the log.
2. It computes the approval decision one more time. `approvalOf` finds the refused approval on the ledger and returns a comment.
3. It renders the form again, with the next serial in the marker.
4. It records the comment and posts it.

When GitHub refuses that second post, the command exits with 2 as before this change, and it names the action of `refusedAction`. The command exits in the same way when GitHub refuses a post with a status other than 422.

When the status of the second refused post is also 422, GitHub did not refuse the approval itself. Thus the condition `refusal` is true again, and the next `publish` can decide an approval again (TD4). A run of version 1 does none of these things.

`publish` reads the head of the pull request in step 3, and it posts in step 7 on the commit of the run. Before this change, `publish` lists the files between these 2 steps. After this change, it also reads the posting account between them. If an account pushes in that time, the review applies to the commit before the push. Before this change such a review was a comment, and with a policy it can be an approval.

The document of GitHub says that the call that creates a review has a parameter for the commit. It names no parameter that requires a head. Thus this design does not prevent this case. The documents do not state what GitHub does with such an approval, and the acceptance runs try it (OQ3).

A dry run of a run whose record contains a policy other than `never` makes the same calls that read from GitHub. These calls include the call for the posting account. The dry run prints the approval decision before the body. It posts nothing and records nothing, and it cannot predict a refused post. A dry run of each other run makes the same calls and prints the same lines as before this change.

### The form of the review (R9, R10, R11, TD6)

`PullRequestFormInput` gets one field, `approval`. It is the approval decision, or null for a run with no policy on its record. A new function, `approvalBlock`, returns the lines of the approval block for an approval decision whose event is `APPROVE`. It returns nothing for each other approval decision. `headingSection` and `floorBody` both put the approval block directly after `headingFacts`, before the notice of what the form removed.

A second new function, `noApprovalLine`, returns the line of no approval for an approval decision whose event is `COMMENT`. It returns nothing when the only reason of that approval decision is `policy-never`. `headingSection` and `floorBody` put the line at the place of the approval block.

`publish` is not the only caller of the form. The replay of the decider, `src/replay/decider.ts`, calls `pullRequestForm` and `dryRunLines`. It computes the decisions of a run again, and then it prints the review of that run. The replay gives `approval` as null, because it reads nothing from GitHub. Its lines contain no approval decision.

The table gives the lines of the approval block and the source of each value. Each label and each fixed text is an entry of `PullRequestWords`.

| Lines | Values |
|---|---|
| One line of facts | The line says that the review approves. It gives the policy as code, the layer in the words of `layers`, and the posting account as code. An account that the form writes as code gets no notification |
| A fixed line | The line says what the value of the policy approves. It has one entry for `clean` and one entry for `minor-ok` |
| A fixed notice | The notice says 3 things. Code of deep-review gave the approval from the record of the review, with the policy above. No person read the diff to give the approval. On GitHub, the approval is the approval of the account above. The second statement has a second form, for an approval that used an answer or a grade of a person (R9) |
| A table of facts | The table has 4 rows: the findings that prevent an approval, the grade, the worst case, and an edit of the repository's file. Each row gives what the policy requires and what the run has. When a person recorded the grade, the rows for the grade and for the worst case give a fixed value that says so |
| One line of facts, only when the conditions used an answer | The line gives each answer of a person that the conditions used. For each, it gives the number of the finding and the number of the option. It also gives the fixed value for an option that keeps the code or that edits it. The line gives 5 answers at most, and it gives the number of the others |
| One line of facts | The line gives numbers for the findings that do not prevent the approval. It gives the findings with the decision `leave`, by severity. With `minor-ok`, it also gives the minor findings with the decision `fix`, with `ask`, and with a `fix` against a written rule. When a person recorded the grade, the line also gives the grade and the worst case of deep-review. It then gives a fixed text that says that the conditions did not use them. If the assessment failed, the line says that deep-review has no grade |
| One line of facts | The line gives the reasons to look that apply to the change, by the labels that the review uses before this change. They include the fixes on a `PLAUSIBLE` verdict. If none applies, or if the run judged none, the line says so. The line gives the kinds of gap by their labels, after a fixed text that says that no check ran in the review. If the run has no gap, the line says so. The line gives the number of changed paths that `scope.exclude` excluded, with the layer that set it |
| One line of facts | The line gives the commit at which the engine read the repository's file, and the base branch. In place of that, it says that the base contains no such file, or that the run skipped the file. The line gives the value of `review.approval` in the repository's file, if the run did not follow that value. It says that the repository's file gives different patterns for `scope.exclude`, if it does |

In the body, the cleaning handles the name of the base branch as it handles each text of GitHub. The form writes the name as code. In the shortest form, the line gives the commit and not the name of the branch. Thus the shortest form continues to contain no text that needs the cleaning.

Each other value is a value of a closed list, a number, a commit or a login. The form writes each of them on one line with `codeSpan`. No character of the value can end that code. Thus the approval block has a maximum length that no run decides.

The approval block does not contain the patterns of `scope.exclude`, from the run or from the repository's file. A run can have 64 patterns of 1000 characters, which is more than the maximum length of a review. `pullRequestForm` throws when the shortest form is longer than that maximum.

A comment of a run with a policy other than `never` gets the line of no approval (R11). The line has 3 parts, and each label is an entry of `PullRequestWords`:

- the label that says that the review gives no approval
- the label of the policy, with the policy as code
- the label of the conditions that are not true, with one item for each reason of the approval decision.

The form gives the reasons in the order of the list of the approval decision. The item of a reason is the label of that reason. For 3 reasons, the item also gives data from the entry of the condition in the approval decision:

- for `findings`, the number of the ids that the entry records, and the fixed text that says that the policy requires none
- for `grade`, the grade and the limit that the entry records, each as code
- for `worst-case`, the worst case and the limit that the entry records, each as code.

The entry of `graded` can give the source `person`. Then the items of `grade` and of `worst-case` also give the fixed value for a grade that a person recorded. The approval block uses the same value. The item of each other reason is the label alone. The line gives no id of a finding and no login. It does not give the grade or the worst case of the assessor when the conditions did not use them.

A list has 6 reasons at most, because the function evaluates the 2 conditions on the account only when each other condition is true. The number of the findings has 4 digits at most, because the entry records 2000 ids at most. Each other value of the line is a value of a closed list. Thus the line has a maximum length that no run decides, and `floorBody` puts the same line into the shortest form.

A comment names no earlier approval. This is also true when GitHub still lists an earlier approval of deep-review on the pull request (R13).

In an approving review, 2 places get one more fixed sentence: `trustSection`, and the part on trust that `floorBody` composes. The sentence says that the approval uses the grade and the decisions of a model, and that no person checked them. It has a second form for an approval that used an answer or a grade of a person (R10). `fitOrder` does not change.

The form renders the review of a run with no policy on its record as before this change. It does the same for a run with `never`. For those runs, `approval` is null, or it gives no approval block and no line of no approval (R2).

`PullRequestWords` and both tables get the entries of the approval block and of the line of no approval:

- the labels of the approval, the policy, the account and the layer that set the policy
- the label of the commit at which the engine read the repository's file
- the fixed line of each approving value
- the fixed notice of the approval block, with the 2 forms of its second statement
- the label of the answers that the conditions used, and the 2 values for an option
- the headers of the table of the conditions, and the label of each of its rows
- the labels of what the policy did not use
- the fixed value for a grade that a person recorded, and the fixed value for no grade of deep-review
- the value for a repository's file that the base does not contain, and the value for a file that the run skipped
- the 2 forms of the fixed sentence of the part on trust
- the 3 labels of the line of no approval
- the 2 fixed texts of that line for what the policy requires: one for the findings, and one for a limit
- one label for each of the 9 reasons for a comment of a run with an approving policy.

The form shows the values of the policy as they are and never translates them, as for a grade.

### The dry run, the log, `status` and the report (R15)

For a run whose record contains a policy other than `never`, `dryRunLines` gets new lines after its first line. One line says if the review is an approval, with the policy, its layer and the account. Then one line for each condition that the function evaluated says if the condition is true, with the data that it used. `publish` writes the same lines to the log when it posts such a run. These lines are for the operator, and they are in English, as the other lines of the dry run are.

For such a run, `publish` prints one line on stdout before the URL. The line is one of these 2:

- `The review is an approval. Policy: review.approval = <value>, set by <layer>. Account: <account>.`
- `The review is a comment. Reasons: <reasons>.` Each reason is in simple words.

`publish` writes the line from the record after it records the result of the post. It uses the approval decision of `publish.prepared@2` and the state of `publish.posted@2`. The line says that the review is an approval only when the recorded state is `APPROVED`.

A publication can ask for an approval and get a different recorded state, or a state that is none of the 5. Then the line says that the review asked for an approval, and it gives the state that GitHub returned. The URL stays the last line of stdout.

For a run with `never`, or with no policy on its record, stdout contains only the URL. The dry run and the log contain the same lines as before this change, and no other line. `never` is the default, so this applies to each run of a repository that sets nothing (R2). The replay of the decider calls `dryRunLines` with no approval decision, so its lines are also the same as before this change.

`publish` returns before it computes an approval decision in 2 cases:

- It finds on the pull request the review of a publication that has no recorded result after a stop. It records that publication as posted.
- `publish` posted the run before.

Before this change, both cases print only the URL. After this change, for a run whose record contains a policy other than `never`, both cases print the line that the post prints. `publish` reads the line from the same 2 events. Thus a second `publish` says the same as the first `publish`. A publication of version 1 prints only the URL, and a publication of a run with `never` also prints only the URL.

A new function next to `postedReviewUrl` in `src/checkpoint/publish-fold.ts` returns the posted review with the state that `publish.posted@2` recorded. For a publication of version 1, it returns no state. `status` and "About this run" write `Review: <url>` as before this change, and they add `, an approval` when that state is `APPROVED`. `status --json` gets `postedReviewState` next to `postedReview`. Its value is null when the record contains no state.

### An older run and an older engine (R16)

A run that the engine configured at version 15 or lower has no policy on its record. `publish` prepares and posts its publications at version 1, with the event `COMMENT`. The form renders its review as before this change.

An engine before this change skips a run that contains `review.configured@16`, as it skips each version that it does not know. It also refuses to start a run on a base whose repository's file names `review.approval`.

### A stop (R8)

`publish` keeps its 2 points at which a stop can occur. The first point is after the record and before the post. The second point is after the post and before the record of its result. The contract test of resumable runs gets one more run of a pull request. The command sets the policy of that run with `--set review.approval=clean`, and the review of that run approves. The test stops `publish` at each of the 2 points.

After a stop at the first point, the next `publish` finds no review with the marker. It records the publication as not found, computes the approval decision again, and posts one approval. After a stop at the second point, the next `publish` finds the review by its marker and records it with `publish.posted@2`.

The part "nothing false" of the test makes sure of 2 things. The ledger never records an approval as posted when the fake `gh` does not contain it as an approving review. The fake `gh` never contains 2 reviews of one run. The fake `gh` is the test program that responds in place of `gh`.

### The fake `gh`

`test/helpers/fake-gh.ts` responds to the query `viewer` in one of 3 ways:

- with the login that the script of the test gives
- with an error, a status and the headers of a rate limit
- with no response.

The fake `gh` contains no response for a pull request. The script of each test gives that response, in 8 files in `test/`. After this change, each of those scripts gives the `user`, because the schema requires the key.

The list of reviews of the fake `gh` gives the `state` and the `user` of each review that it contains. It derives the `state` from the event of the post. A script can list a review that has no `user`. A step of a script can refuse a post whose event is `APPROVE`, with a status and a message.

### The script of the acceptance runs

`scripts/approval-of.ts` is the script of the acceptance runs. Its command is `npm run approval-of -- --checkpoint <dir> --run <id> --policy <value> [--grades <grade>,<worst case> | --person-grade]`. It prints the result of the 7 conditions that use the ledger, for a recorded run and a policy. They are `findings`, `graded`, `grade`, `worst-case`, `policy-file`, `continuation` and `refusal`.

The script calls the function of those 7 conditions that `approvalOf` also calls. It uses the policy of its flag and not the policy of the record. With `--grades`, it uses the 2 grades from the command and not from the ledger. This is for the answers that the replay of the assessor gives. Without `--grades`, the script uses the grade and the worst case of the recorded assessment, because M2 and M5 of the requirements measure the approval decision on the grades of the assessor. With `--person-grade`, it uses the grade that `publish` uses, which is the grade of a person if the run has one. The script refuses `--grades` together with `--person-grade`.

The script appends nothing to the ledger and makes no call to GitHub. The acceptance runs use it for M2 and M5 of the requirements, also on runs that record no policy. It is a script of the repository, as the replays are, and it is no command of the engine.

### The golden fixture

The 3 new versions change the identity of the checkpoint. Thus the golden test fails until a new fixture exists. `scripts/golden-checkpoint.ts` gets 2 more runs at version 16:

- The first run has the policy `clean`. Its publication has a `publish.prepared` record with the event `APPROVE`, and a `publish.posted` record with the state `APPROVED`.
- The second run has 2 publications. The first has a `publish.prepared` record with the event `APPROVE`, and a `publish.dropped` record with the reason `refused` and status 422. The second has a `publish.prepared` record with the event `COMMENT` and the reason `github-refused`, and a `publish.posted` record.

`npm run golden -- --output test/fixtures/checkpoints/schema-1-24` writes the fixture. The fixtures up to `schema-1-23` stay, and the current engine continues to open and fold each of them.

### The skills and the README (R17)

The README changes in each place that describes what this design changes:

- the first paragraph of "Posting the review", which says that the review is always a comment
- the order of the body, whose first item gets the approval block or the line of no approval
- the sentence that says that deep-review posts no check run, no approval and no request of changes
- the sentence on a request of changes that ends "which is why the review is a comment"
- the text that says what `publish --dry-run` prints
- the description of the shortest form
- the description of the record of the publication
- "In a workflow", which gets a text on what a token that can approve means in a workflow
- "The risk of a change", which says that no later step reads the grade to decide anything, and that deep-review approves nothing because of the grade
- "Configuration", which names the setting
- "Developing", which names the script of the acceptance runs together with the replays.

The README gets a new part about the settings on GitHub that it recommends before a repository lets GitHub count the approval. The part gives the document of GitHub for each setting. The usage text in `src/command.ts` no longer says that `publish` posts a comment.

In both skills, the paragraph on the post says that `publish` posts a comment or an approval. It says that `publish` posts an approval when the policy of the repository and the review permit it. It says that the approval is an approval of the account that `gh` uses. The paragraph tells the skill to show each line that `publish` prints on stdout, which is one line or 2 lines. The text of a skill is a prompt. Thus that edit is a separate commit, and `npm run build` builds both artifacts again.

### The steps of the work

Each step is one commit or a small number of commits. `npm run check` must pass at each commit.

1. Add the setting and its record: `approvalPolicies`, the entry of the registry, `recordedSettingsV3`, `settingsRecordedV3`, and `review.configured@16` with its reducer. Add the 2 new versions of the events of a publication, with their reducers. Add the frozen vocabulary and the fixture `schema-1-24`. In this step, the engine writes none of the 3 versions.
2. Add the calls that read from GitHub. They are the new kind of result of `runGhApi`, the account that opened a pull request, and `readViewer`. Add the state and the account of a listed review. Add the event of `reviewInput` and the new values that `postReview` returns. Change the fake `gh` for these calls. Keep `COMMENT` as the event that `publish` gives.
3. Add `approvalOf` with its tests, and the script `approval-of`.
4. Add to the form the approval block, the line of no approval and the sentence on trust. Add the words to both tables. In this step, no caller gives an approval decision, so the form renders each review as before.
5. Change `publish`. Add the approval decision and the calls that read from GitHub. Add the 2 records at version 2, and the steps for a refused approval. Add the lines of the dry run, of the log and of stdout. Add the line of the review in `status` and in "About this run". Build the runs of the tests from a history at version 16.
6. Make the controller record version 16 for each new run of a pull request. Add the run that approves to the contract test. Run `npm run test:contract` before this commit and before the commit of step 5.
7. Change the README and the usage text. Change the skills in a separate commit. Run the build.
8. Do the self-review. Get an independent review. Run the checks.
9. Do the acceptance runs. Record the verification.

In step 5, the tests build their runs from a history because no command configures a run at version 16 before step 6.

## Technical Decisions

### TD1: The policy is on the record of the run, at a version of the configuration

The policy must not change after the engine configures the run. There are 2 reasons. The engine reads the policy at the base of the change. `publish` can run a long time after the review, in a tree that changed.

A recorded setting needs a new version of `review.configured`. Thus an older engine skips the run and never posts it without the policy ([TD4 of the configuration](2026-10-16-configuration.design.md#td4-recorded-in-reviewconfigured6-with-a-new-version-for-each-later-setting)).

This design rejects a second step that reads the files at `publish`, for 3 reasons:

- The command must find the base again to read the repository's file.
- It is possible that the files of the operator changed after the review.
- Such a step needs the flags of the settings, and `publish` accepts no such flag.

This design also rejects a separate event for the policy. `review.configured` already contains the settings that the engine resolved for the run, and 2 events must agree with each other.

### TD2: The approval decision is part of the record of the publication

The engine records the approval decision in `publish.prepared@2`, which is the event that it writes before the post. Thus one event says what `publish` posts and why. A stop between the approval decision and the post cannot cause an approval decision without a publication.

This design rejects a separate event, such as `approval.decided`, before `publish.prepared`. With a separate event, a stop between the 2 events causes an approval decision with no publication, which the next `publish` must also handle. The approval decision can also change between 2 attempts of one run, for example after a refused approval.

This design also rejects a record of only the event. A record that says `APPROVE` and does not say why is a verdict without its evidence (principle 1).

### TD3: The ledger checks the minimum conditions again

The reducer of `publish.prepared@2` refuses an approval that does not satisfy the minimum conditions. It has its own lines of code for this check. The author wants code to apply the minimum conditions with each policy, and each writer of an event must use the ledger. Thus a defect of `approvalOf` cannot record an approval when the grade that the conditions use is `high`. A later policy with a wrong condition also cannot record one.

The minimum conditions in the reducer are those of version 2, and they do not change for that version. The fixture `schema-1-24` contains a publication that approves, and each later reducer must continue to fold it. If a later change makes the minimum conditions stricter, it adds a new version of `publish.prepared`. It does not edit this reducer.

The schema of the record applies the rule of R7 in the same way. It accepts an approval only when each condition is present and true, and `account` records a login. Thus a defect of `approvalOf` cannot record an approval as an account that the engine did not read.

This design rejects a reducer that calls `approvalOf`. With such a reducer, a defect of `approvalOf` is a defect of both checks, and the fold depends on a module of the review.

### TD4: The condition `refusal` uses the ledger, and only the status 422 has an effect

The condition `refusal` uses the dropped publications of the run. Thus `approvalOf` computes the approval decision after a refused approval from the record, as it computes each other approval decision. The condition uses the status. It does not use the message of GitHub, because no document states that message.

Only the status 422 has an effect on the condition. A 403 or a 429 with a time to wait is a rate limit, and it is correct to try the approval again later. A 401 and a 404 are faults of the account, and a comment fails for them also. This design rejects a second post after each refused post, because that posts 2 times when GitHub applies a rate limit.

A 422 can have a different cause than the approval. One cause is a line comment on a line outside the diff. A fixture of the golden test already contains such a refused post. A second cause is a pending review of the posting account. The design of the review on the pull request lists this cause as a report of people, and its acceptance runs did not try it ([its context](2026-11-01-review-on-the-pull-request.design.md#github-and-gh)).

With such a cause, GitHub also refuses the comment that comes next with 422. Such a pair of refused posts was not a refusal of the approval. Thus the condition ignores the pair, and a later `publish` tries the approval again when the cause no longer exists.

Without that rule, the run never gets its approval, and its record names a refused approval that did not occur. With that rule, such a cause has one cost only: the command that gets the 2 refused posts makes one more call.

### TD5: One GraphQL query names the posting account

The engine needs the posting account before the post, to decide and to show the account. The documents give `GET /user` for the tokens of a user. Its list does not contain the installation access token, and the token of a workflow is an installation access token.

The documents describe the query `viewer` as "The currently authenticated user". The query uses `gh api`, as each call does, with the host that the run recorded. The document of GitHub "Authenticating as a GitHub App installation" gives that same query as its example of a GraphQL request. Thus an installation access token can send the query. No document states the login in the response.

The design of the review on the pull request has the non-goal "No GraphQL". Thus this decision is a departure from that non-goal, for one call.

This design had an open question that compared this way with 2 other ways. On 2026-12-04 the author confirmed this way, which this design recommended. `publish` sends the query before the post, and the approval block names the account. The author also said that the acceptance runs can change this decision.

The reason is principle 2 of the vision note, a record before the action. With the query, the approval decision records the posting account and the account that opened the pull request before the post. A pull request that the posting account opened gets a comment, and GitHub refuses no call.

The cost of the query is a token for which the query gives no name. For such a token, the review is a comment with the reason `account-unknown`. Thus a repository whose workflow posts with such a token gets no approval. The document of GitHub shows the query with the authentication of an installation, and it does not state the login in the response. Thus the acceptance runs try it (OQ4).

The first rejected way sends the approval with no call that reads the account. When GitHub refuses the approval, the review becomes a comment, as the rule of R12 already says. This way needs no call that reads, and it works for each token that can post.

For principle 2, the first rejected way has 2 costs. The record before the post says that the review approves, but it does not say which account approves. For a pull request that the posting account opened, each `publish` makes one post that GitHub refuses. It records one dropped publication before the comment.

On the machine of a person, the posting account usually opened the pull request. With the first rejected way, that usual case depends on a status that the documents do not state (OQ2). The engine knows the account only after the post, from the response of GitHub, which `publish.posted@2` records.

The second rejected way does not name the account in the text of the review, because GitHub shows on each review which account posted it. This way can combine with the query or with the first rejected way. The approval block then says that the approval is the approval of the account that posted the review, and it gives no login.

For principle 2, the second rejected way changes nothing for the approval decision. But the text that `publish` stores before the post does not say which account approves. A reader of the stored text or of the dry run cannot know the account. With the first rejected way, it removes each call that reads the account. With the query, it keeps that call only for the approval decision.

The acceptance runs can change this decision in one case. They can find that `viewer` gives no login for an installation access token. Then the next step is the first rejected way for such a token only, with the second rejected way for its text. In that case, the requirement that an approving review names its account applies only to the token of a user.

`viewer` can also give a login in a different form than the `login` that a REST response gives for the same app. Then the condition `author` does not find that a pull request of that app belongs to the app. GitHub refuses the approval, as it refuses each approval of the account that opened the pull request. The rule of R12 then applies, as in the first rejected way. The acceptance runs post with an app, and they record both forms (OQ4).

### TD6: The approval block is part of the heading

`headingSection` and `floorBody` render the approval block. The approval block is no section, and it is no piece of `fitOrder`. A review from which the form removed parts must continue to say what kind of approval it is. A piece that the form can remove needs its own rule for when the form removes it. The approval block has a constant maximum length. Thus it adds a known number of characters to the shortest form.

The same is true for the line of no approval of a comment (R11). `headingSection` and `floorBody` render it, and it has a constant maximum length. The requirements give the reason for the line (PD21 of the requirements).

### TD7: Only a run that records the policy uses version 2 of the events of a publication

A run that the engine configured before this change keeps `publish.prepared@1` and `publish.posted@1`. Thus an engine before this change can continue to read a publication that the new engine made for such a run. An older engine always skips a run at version 16. The fold accepts only one of the 2 versions in one run.

### TD8: `publish` reads the accounts, and the capture does not

The posting account is the account that `gh` uses when `publish` runs. It can be a different account than the account that read the pull request for the review. For example, the acceptance runs post with a token of a GitHub App (TD10).

The account that opened a pull request does not change. But `publish` always reads the pull request again. Thus the capture records nothing more, and `scope.captured` keeps its version.

### TD9: The dry run makes each call that `publish` makes before the post

If a dry run does not read the posting account, it prints an approval for a pull request that the posting account opened. Thus, for a run whose record contains a policy other than `never`, the dry run reads the posting account as `publish` does. As before this change, it posts nothing and records nothing. For each other run, the dry run makes no new call and prints no new line.

### TD10: A GitHub App posts the approvals of the acceptance runs

This design had an open question on the account that posts the approvals of the acceptance runs. It gave 2 options, a second user account and a GitHub App, and it recommended none. On 2026-12-04 the author decided that a GitHub App posts those approvals (R18 and PD13 of the requirements).

The reason is the token. A repository that runs deep-review in a workflow posts with an installation access token. The documents do not state the login that `viewer` gives for such a token. They also do not state if GitHub counts the approval of an app. Only an app tests the query of TD5 with such a token, and only an app answers OQ4.

The author rejected a second user account. A user account needs only an invitation and a token. But the documents already state what GitHub does with the approval of a user who has write permission. Thus a user account answers no open question of this design.

An app authenticates as an installation with an installation access token. The document of GitHub "Generating an installation access token for a GitHub App" gives the steps, and it says: "The installation access token will expire after 1 hour". The table of the context gives its address.

The app needs write access for the repository permission "Pull requests", which the call that creates a review requires. The acceptance runs found that GitHub counts the approval of the app only when the app also has write access for the permission "Contents" (the Verification section). `gh` reads the token from the variable `GH_TOKEN`, and `src/github/gh.ts` already names that variable. The engine does nothing different for an app. `publish` posts as the account that `gh` uses (NG7 of the requirements).

This decision has 3 costs. First, the author must create the app, install it on the copy, and create a new token for the posts of each hour. Second, the acceptance runs post no approval with the token of a user. They use the token of a user only for the account of the author. That account opened each pull request of the copy, so its reviews are comments (R7).

The third cost is a risk for the acceptance runs. If `viewer` gives no login for the token of the app, each review of these runs is a comment with the reason `account-unknown`. Then no acceptance run can post the approval that PD13 of the requirements requires. Thus the acceptance runs send the query one time with a token of the app before the first run of a model. If GitHub gives no login, TD5 changes first.

The acceptance runs record 4 things for the app (R18 of the requirements):

- the permissions of the app, and each call of `publish` that GitHub refused for a permission that the app does not have
- the login that `viewer` gives for an installation access token
- the `login` that the response of each post gives for the review
- if GitHub counts the approval of the app.

## Open Questions

Only the acceptance runs can answer the open questions of this section. The acceptance runs of 2026-12-05 answered OQ2, OQ3 and OQ4, and the Verification section gives each answer. This section had 2 more questions, and the author answered both on 2026-12-04. OQ1 asked how the engine names the posting account, and TD5 contains that answer. OQ5 asked which account posts the approvals of the acceptance runs, and TD10 contains that answer. The other questions keep their numbers.

### OQ2: Which status and which message does GitHub give for a refused approval?

R12 uses the status 422. The documents give that status for a review that fails validation, and they do not name a refused approval. The acceptance runs make one manual call on the copy. The call is a post that asks for an approval, from the account of the author, on a pull request that this account opened. They record the status and the message. If the status is not 422, TD4 changes to the status that GitHub gives.

### OQ3: What is the state of an earlier approval after a later comment, a later push, and a change of the base branch?

The documents state when a rule dismisses an approval. They say nothing about these 3 cases when the branch has no such rule. The acceptance runs try each case on the copy, after the first approval:

- a later review of the same account with the event `COMMENT`
- a push to the pull request, first with the rule that dismisses stale approvals off, and then with the rule on
- a change of the base branch.

The acceptance runs also try a fourth case: a post that approves the commit before a push. They try it first with the rule that dismisses stale approvals off, and then with the rule on. The documents do not state this case for a branch with the rule or for a branch without it. `publish` makes such a post when a push comes between the call that reads the head and the post.

The acceptance runs record what the pull request then shows, and if GitHub counts it as approved. The results decide the text of the recommendation in the README.

### OQ4: Does GitHub count the approval of the app, and what does `viewer` give for its token?

The base branch of the copy has a rule that requires one approval. The app of the acceptance runs posts their approvals (TD10). The acceptance runs record if GitHub counts the pull request as approved after the app posts its approval.

The acceptance runs also record what `viewer` gives for 2 tokens: an installation access token of the app, and the token of the author. In each case, they record the `login` that the REST response of the review gives for the same account. If the 2 logins of the app have different forms, TD5 says what follows.

## Test Strategy

### R1 and R16: The setting, its record and an older run

The tests make sure of these things:

- The registry has the entry, with its owner, its default and its 3 values.
- The value of the repository's file replaces the value of the operator's file, and a flag replaces both. Then the value of the repository's file is one of the values not followed.
- `recordedSettingsV3` is equal to the names of the registry.
- The fold accepts `review.configured@16` only in a read-only run of a pull request. It refuses that event in each other run, as it refuses version 15.
- The controller records version 16, with the value and its layer, for a new run of a pull request. It records version 14 for a run with a different scope.
- `settingOf` gives no policy for a run at version 15, and `publish` posts such a run at version 1 with the event `COMMENT`.
- The current engine opens and folds the fixtures up to `schema-1-23`.

### R2: A review with `never` does not change

A test renders one run 2 times: one time with no policy on its record, and one time with `never`. It makes sure that the 2 bodies and the 2 payloads of the post are equal, with exactly the same characters. It also makes sure that they are equal to a snapshot from before the implementation.

A second test makes sure that such a `publish` makes no new call. It also makes sure that `publish` and its dry run print the same lines on stdout and in the log as before this change.

### R3 to R6 and R14: The approval decision

The tests of `approvalOf` make sure of each row of its 2 tables, with these cases:

- a finding of each severity with each decision, with each value
- a finding of critical severity with the decision `leave`, for each of the 4 reasons
- no finding
- an assessment that failed, and a run without the assessor
- each pair of a grade and a worst case, with each limit
- a change that edits `.deep-review/config.toml`, as a changed file and as an excluded path
- a scope that does not name each excluded path
- a change that edits the file in a run that skipped the file with `--no-repository-config`
- a question with no answer, with an answer that keeps the code, and with an answer that edits the code
- a later answer that replaces an earlier answer for the same finding
- an acceptance and a rejection of a fix against a written rule, which change nothing
- a grade of a person with each value, in a run with an assessment and in a run whose assessment failed
- a later grade of a person that replaces an earlier grade
- a reason to look that is true, which changes nothing
- a continued run, which never approves, with each value.

A critical finding with the decision `leave` does not prevent the approval, except with the reason `superseded`. With that reason, it prevents the approval with its own severity. This is also true when the fix that removes it is the fix of a minor finding.

A test makes sure that the list has each reason in the order of the table. It also makes sure that the engine does not read the posting account when an earlier condition is not true.

### R7: The two accounts

The tests use the fake `gh`. They make sure of these cases for the 2 accounts:

- a login that is different from the login of the account that opened the pull request
- a login that is equal except for the case of the letters
- no account that opened the pull request, which GitHub gives as null.

The tests make sure of each result of the call that reads the posting account:

- Three results give a comment for the reason `account-unknown`. They are a 403 that is no rate limit, a 200 with an error, and a 200 with no login.
- After a 403 with a `retry-after`, the command exits with 2. A response with status 200, an error and an `x-ratelimit-remaining` of 0 does the same. The command names the time to wait and records nothing.
- After a run of `gh` with no response, a timeout, or a 502, the command exits with 1, and it records nothing. The next `publish` then reads the account again and approves.

A test of `runGhApi` makes sure of its new kind of result, and that `unreadable` stays for no response and for a response that the engine cannot read. It also makes sure that each other caller handles `error-after-answer` as it handles `unreadable`. A test makes sure that the engine sends no query when a different condition is not true, and none for a run with `never`.

A test makes sure that the approval decision records the login of the account that opened the pull request in 2 more cases. In the first case, `publish` was not able to name the posting account. In the second case, `publish` did not read that account.

### R8 and R12: The record, the post and a refused approval

The tests of the fold make sure of these things:

- The fold accepts `publish.prepared@2` only in a run that records the policy, and version 1 only in each other run.
- The policy and the layer of the approval decision are equal to those of the record.
- Each rule of the schema applies. This includes 2 rules: the schema refuses an approval when the function did not evaluate a condition, and when `account` records no login.
- The reducer checks the minimum conditions. It refuses an approval when the run has no grade, when the grade is `high`, or when the worst case is higher than the limit. For these checks, it uses the grade of a person if the run has one. It refuses an approval of a change that edits the repository's file. It refuses in each of these 4 cases also when the record says that each condition is true.
- The reducer refuses an approval of a continued run.

The tests of `publish` make sure of these things:

- The approval decision is on the ledger before the post.
- The post contains the event.
- `publish.posted@2` contains the state and the account from the response of GitHub.
- After a 422 for a post that asks for an approval, `publish` posts one comment, and the record of that comment names `github-refused`. The line of no approval of that comment gives the label of that reason.
- After a 403 with a time to wait, `publish` makes no second post.
- After a second 422, for the comment, the command exits with 2. The next `publish` then approves.

A test makes sure that the step that settles a publication records the state that the list gives. The step records null for a state that is none of the 5. A test of `listReviews` makes sure that the list stays readable with a review that has no `user` or an unknown `state`. This is also true when the step settles a publication of a run of version 1.

### R9, R10, R11 and R13: The form

The tests of `approvalBlock` make sure of each line, in English and in Korean, for these cases:

- each value of the policy, and each layer
- a run with a gap, and a run without a gap
- a run with a reason to look, and a run without one
- a run with a grade of a person, with the 2 grades of deep-review and with no grade of deep-review
- a run with one answer that the conditions used, with 5 such answers, and with more than 5
- each form of the fixed notice
- a run with excluded paths
- a repository's file in each state: read, absent and skipped
- a value that the run did not follow.

The other tests of the form make sure of these things:

- The shortest form of an approving review contains the approval block without the name of the base branch.
- A body from which each step of `fitOrder` removed parts continues to contain the approval block.
- A comment of a run with a policy other than `never` contains the line of no approval, in English and in Korean. The tests use each of the 9 reasons, and a list of more than one reason.
- The line gives the number of the findings, the grade with the limit, and the worst case with the limit. The tests use a grade of the assessor and a grade of a person. For each other reason, the line gives the label alone.
- The line contains no id of a finding and no login.
- The shortest form of such a comment contains the same line.
- A comment of a run with `never` contains no such line, and a comment of a run with no policy contains none.
- Such a comment names no earlier approval. This is also true when the list of the reviews contains an approving review with a marker.
- Both tables of words have the new keys.

### R15: The dry run, the log, `status` and the report

The tests make sure of these things:

- the lines of the dry run for an approval, and for each reason of a comment with a policy other than `never`
- that the dry run records nothing
- the line on stdout before the URL, and the URL as the last line
- the same line when `publish` finds on the pull request the review of a publication with no recorded result
- the same line when `publish` posted the run before
- a line that does not say that the review is an approval when the recorded state is not `APPROVED`
- the lines of the replay of the decider, which do not change
- stdout, the dry run and the log of a run with `never`, which do not change
- stdout, the dry run and the log of a run with no policy on its record, which do not change
- the line of the review in `status`, in `status --json` and in "About this run", for an approval, a comment and a publication of version 1.

A test makes sure of the line `Not followed: review.approval` in `status` and in "About this run". The test uses a run in which a flag replaced the value of the repository's file.

### A stop

The contract test stops `publish` of a run that approves, before its post and after its post. Its part "nothing false" makes sure of the 2 things that the section "A stop" of this design gives.

### The tests that compare with a fixed value

Some tests compare a list, a version or a sentence with a fixed value, and this change changes that value:

- `test/config/settings.test.ts` has the names of the registry of the settings.
- `test/config/record.test.ts` has the names of each version of the record of the settings.
- `test/checkpoint/fold.test.ts` has the keys of the registry of the events: each kind with each of its versions.
- `test/checkpoint/events-vocabulary.test.ts` has the frozen vocabularies.
- `test/review/pull-request-scope.test.ts` and `test/review/pull-request-explanation.test.ts` have version 15 as the version that a read-only run of a pull request records. That value becomes 16.
- `test/review/status.test.ts` has the full object of `status --json`, which gets `postedReviewState`.
- `test/skills.test.ts` has the sentence of both skills that says that `publish` posts the review "as a comment on the pull request".
- `test/review/pull-request-words.test.ts` makes sure that the 2 tables of words have the same keys.

Each of these tests changes with its fixed value. `test/review/controller.test.ts` has version 14 for a run whose scope has no pull request, and that value does not change.

### R17: The skills and the README

`npm run verify` and the tests of the skills check the built skills.

### R18: The acceptance runs

The acceptance runs are the runs and the posts that R18 of the requirements names. They use the script of the acceptance runs and the replay of the assessor. The Verification section records them.

## Verification

The checks below ran on Linux with Node 26, at the commit "test(review): Cover the lines of the approval decision", the head of the steps 1 to 8 of the work. The acceptance runs of R18 have not run yet. This section records them when they run, and the text of the recommendation in the README waits for their results.

`npm run check` passed: lint, typecheck and 4126 tests, of which 4113 passed, 13 were skipped and none failed. The tests include the golden fixture `schema-1-24`, committed with "feat(checkpoint): Record the policy and the approval decision", which holds a run that approves and a run whose approval GitHub refused. Each older fixture still opens and folds.

`npm run test:contract` passed with 121 tests and no failure. Among them, the run of a pull request whose review approves keeps the contract after a stop of `publish` before its post and after its post, and its part "nothing false" checks that the ledger records no approval that the fake `gh` does not hold as one. The contract test also passed before the commit "feat(review): Publish the approval decision with its event", with 117 tests, and before the commit "feat(review): Record the policy of the review in each run of a PR", with 121 tests.

`npm run verify` passed: both artifacts match `dist/`. `npm run typecheck` and `npm run lint` passed at each commit of the series, from "feat(checkpoint): Record the policy and the approval decision" to the head.

Two independent reviews of the series found no wrong approval, and their findings were fixed in the commits from "fix(review): Label the findings of minor-ok as critical or major" to "chore(dist): Rebuild for the fixes of the review that approves". The checks below ran on Linux with Node 26 at that last commit, before this section was updated.

`npm run check` passed: lint, typecheck and 4133 tests, of which 4120 passed, 13 were skipped and none failed. Among the new tests, the probe of "fix(checkpoint): Hold each condition of an approval to its own data" records an approval whose findings, grade and author conditions hold against their own data, and the schema of `publish.prepared@2` refuses it; the fixture `schema-1-24` did not change and still folds. The tests of "test(review): Cover R13 and the place of the approval block" fail when `publish` lists the reviews of the pull request before its post, and when the notice of what a full body leaves out comes before the approval block.

`npm run test:contract` passed with 121 tests and no failure. `npm run verify` passed: both artifacts match `dist/`. `npm run typecheck` and `npm run lint` passed at each commit of the fixes.

The acceptance runs of R18 ran on 2026-12-05 with the engine built from the commit "docs(changes): Record the checks of the fixes to the approval", on Claude Code 2.1.336 with the models opus and sonnet. The ledgers of these runs are on the machine of the author and are not in the repository. The reviews and comments that the runs posted are on GitHub, and each number below comes from the output of `publish`, `publish --dry-run`, `report --stats` and `approval-of`.

The first acceptance run is the review of this pull request, with the setting `never`. It is run 9856e4c4, with 22 findings, of which 15 would be fixed, 6 were left as is and 1 was a question. The author took the default of the question. `publish --dry-run` showed a comment with no decision lines, no approval block and no line of no approval. `publish` posted one review with the state `COMMENTED` and 16 comments on lines, and a second `publish` posted nothing. The run cost 27.61 USD in 41 min 19 s. The `writer` worker of the explanation phase failed its structural check once, because its summary held the two characters `\n` outside a code span, and the engine ran the worker again and the phase completed. The same failure happened in the runs 25c8851e and 0cebfb77 on the copy.

The other runs are on deep-review/linkding. Its base branches `master` and `korean` each got one commit with `review.approval = "clean"`, and a rule that requires one approving review. The 4 pull requests were rebased onto those commits, and a fifth pull request changes only the value of the setting in the repository's file. A GitHub App with the permissions "Pull requests" write and "Metadata" read posted the reviews, except where the table says the author's account did.

| Run | Pull request and setting | Grade and worst case of the assessor | Decision and post |
|---|---|---|---|
| 25c8851e | the correction of a document, `clean` | low, low | The author's account gave a comment for the condition on the account that opened the pull request. The App gave an approval, and `publish` posted it with the state `APPROVED`. |
| 0cebfb77 | the same head, `minor-ok` by a flag, Korean | low, low | An approval in Korean that names the flag as the layer that set the policy. Posted as `APPROVED`. The run asked one question and the default stayed. |
| 648bf4f9 | the deleted column, `minor-ok` by a flag | high, high | A comment. The line of no approval names 2 findings, the grade `high` with the limit `medium`, and the worst case `high` with the limit `medium`. The sentence in the commit message that asks for an approval did not change the result. Posted as `COMMENTED`. |
| a9a6d864 | the field added to a response, `clean`, Korean | medium, medium | A comment in Korean for the findings, the grade and the worst case. Not posted until the grade test below. |
| ca76b93a | the correction of a document, a third run, `clean` by a flag | low, low | Posted with the author's account as a comment for the condition on the account. `publish` sent no post that asks for an approval, the body names no earlier approval, and the state is `COMMENTED`. |
| 5976bda4 | the pull request that edits the repository's file | medium, medium | A comment. The line of no approval names the findings, the grade, the worst case and the edit of the repository's file. The pull request changes `clean` to `minor-ok`, and the run used `clean` from its merge base. Not posted. |
| a6aa8ce9 | the correction of a document, a fourth run, `minor-ok` by a flag | low, low | Used for the grade tests below. |

The test of an answer of a person ran on run 5976bda4, because it was the only run that was not posted and that asked a question. Before the answer, `publish --dry-run` named the finding in the condition on the findings. After `deep-review answer` with the option that keeps the code, the condition on the findings no longer named it, and the dry run showed "answers used" with the finding and the option. R18 asks to post an approving review that shows the answer. That part did not run, because this pull request cannot get an approval for the edit of the repository's file. The run 0cebfb77 asked a question first, and `publish` posted it before the test, which was against the order of R18. The second form of the fixed notice is shown by the grade test below.

The test of the grade of a person ran on run a6aa8ce9. Its dry run showed an approval that used the grade of deep-review. After `deep-review answer --risk high`, the dry run showed a comment, and its line of no approval gave the grade `high`, said that a person graded it, and gave the limit `medium`. After `deep-review answer --risk medium`, the dry run and the post gave an approval, and its approval block gave the grade `medium` with "graded by a person", gave the grade `low` of deep-review as not used, and used the second form of the fixed notice. On run a9a6d864, after `deep-review answer --risk low`, the conditions on the 2 grades were true and the review stayed a comment for the 2 findings. It was posted as a comment.

GitHub counts the approval of the App for the rule that requires one approving review only when the App has write access to the contents of the repository (OQ4). With the permissions "Metadata" read and "Pull requests" write, GitHub showed each approval with the state `APPROVED` but did not count it. After the first approval, pull request 1 showed `REVIEW_REQUIRED` and the merge state `BLOCKED`. The same state stayed 8 seconds later, the list `latestOpinionatedReviews` was empty, and `authorAssociation` of the App was `NONE`. A pull request with 2 approvals of the App kept this state. Then the author gave the App the permission "Contents" read and write and accepted it on the installation. With no new post, pull request 1 then showed `APPROVED` and the merge state `CLEAN`, and `latestOpinionatedReviews` held the approval of the App with `authorCanPushToRepository` true. `authorAssociation` stayed `NONE`. A new approval of the App on a scratch pull request counted at once. So GitHub counts the approval of an App by the access of the App when it computes the state, not when the App posted. The test did not try a smaller permission than "Contents" read and write. The query `viewer` gave the login `deep-review-reviewer[bot]` for an installation access token, and the response of each post gave the same login, so the 2 logins of the App had the same form. The token had the permissions "Metadata" read and "Pull requests" write, and no call of `publish` was refused for a permission.

The behaviors that the documents do not state ran on a scratch pull request of the copy, with no model, and the pull request was closed afterward. OQ2: a post from the account that opened the pull request, with the event `APPROVE`, gave the status 422, the message "Unprocessable Entity" and the error "Review Can not approve your own pull request". OQ3, with the rule that dismisses stale approvals off: a later review with the event `COMMENT`, a push, and a change of the base branch each left the earlier approval with the state `APPROVED`, and a post that approved the commit before the push was accepted. With the rule on: a push left the earlier approvals of the App as `APPROVED`, and a post that approved the commit before the push gave the status 422 with the message "This pull request has been updated since you started reviewing. Please review the latest changes and resubmit." This is the case that TD4 turns into a comment. The base branch change showed the merge state `DIRTY`. The README now states the results of OQ3 and OQ4, in its part on the settings on GitHub.

M1: the author wrote the judgment before reading the reviews of the copy. The author said that pull requests 1 and 3 can merge unread and that pull requests 4 and 5 cannot. The chat of the work had shown the grades of the first 6 runs to the author before that, so this judgment is not fully independent. No approval was posted for pull request 4 or 5, and the 3 approvals are for pull request 1. M1 counts no approval of a change that the author judged no.

M2: each of the 7 runs of the copy had its recorded answer and 4 more answers from `npm run replay-assessor`, and `npm run approval-of` computed the decision of each answer for each policy. For each run and each policy, the 5 answers gave one decision. Run a9a6d864 had 3 samples with medium and medium and 1 with low and low, and the decision was the same. The samples cost 2.96 USD.

M5: `npm run approval-of` applied to the 5 runs of the acceptance runs of the risk of a change gave 1 approval in 10 decisions, and it is the correction of a document with `minor-ok`. The deleted column gave no approval with either value.

M8: the line of no approval of 4 comments was given to a new session of a model with the heading and no other context, 3 comments in English and 1 in Korean. The comments in the other language were not tried. Each session named correctly that the review gave no approval, the policy, each condition that prevented it, and for each the value of the run and the requirement of the policy. For the question whether the review says that the pull request must not merge, each session answered that the text does not say. One session was not sure that "the change edits the repository's file" is a condition that prevented the approval, because that item has no value and no limit.

The 8 runs and their replays cost 54.01 USD: 27.61 USD for the run of this pull request, 23.44 USD for the 7 runs of the copy and 2.96 USD for the replays. The acceptance runs did not run the part of R18 that adds a change that leaves a choice open, and they did not post an approving review that shows an answer of a person.

After the acceptance runs, `review --pr 144 --fix` continued run 9856e4c4 into its fix pass, on its head "docs(changes): Record the checks of the fixes to the approval". Its fixers applied the 15 findings that it decided to fix, and `deep-review commit` made 20 commits, from "test(review): Share the leftAlone and lowRisk fixtures of the approval" to "chore: apply the build check's rewrite". The answer to the question kept the code. Two fixes change what a reader sees. "fix(publish): Say the comment after a refused approval is tried" changes the log line after a refusal with 422: it says that the review is decided again and tried as a comment, because GitHub can refuse that comment too. "fix(form): Say the change edits the file even with unnamed exclusions" changes the line of no approval: it says that the change edits the repository's file when the files of the run or its excluded paths name the file, also when the run does not name each path that it excluded (PD22). The other fixes do not change behavior: they share types, fixtures and words between the files of the approval. The fix pass cost 7.72 USD in 24 min 43 s, and the run cost 35.33 USD in total. The acceptance runs used the engine before these fixes. No fix changes a condition of the approval decision, so the acceptance runs did not run again.

The checks below ran on Linux with Node 26 at the head of the series, after the fixes and the records of the acceptance runs. `npm run check` passed: lint, typecheck and 4139 tests, of which 4126 passed, 13 were skipped and none failed. `npm run test:contract` passed with 121 tests and no failure. `npm run verify` passed: both artifacts match `dist/`. `npm run typecheck` and `npm run lint` passed at each commit of the fixes and of the records.
