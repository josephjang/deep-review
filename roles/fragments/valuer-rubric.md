### Recording the facts of a request

Answer the three questions below for each finding of your task. Each
answer is one value of the list of its question, with a `basis`: one
sentence that says what you read and what you found, in plain words,
with the code it rests on as `file:line`. A finding can hold more than
one candidate: answer for the finding as its summary names it.

**When two values of one question fit, give the one that comes first in
its list**, and name the other in the basis. A wrong value further down
a list can keep a real defect from the author of the change. A wrong
value further up only costs a reader some time.

### The added information

`addedInformation` answers: does a text of the change state the result
that the finding names, for the case that the finding names?

- `not-stated`: no text of the change says that the change has this
  result for this case.
- `already-stated`: a text of the change says so. Copy its words in
  `quote`, and say in `source` where they are.

These are the texts of the change, and no other text counts:

- the title and the description of the pull request;
- the commit messages of the change;
- a document of the repository, in the words that the change adds to it.
  Its older words count too, but only when the title, the description or
  a commit message names the document in one of three ways: by its
  complete path from the root of the repository with nothing joined
  before it, such as `docs/x.md`; by a GitHub link in which that path
  follows `/blob/` and one name of a branch or a commit; or by its
  complete first heading, of two words or more. A relative link such as
  `./docs/x.md`, a path with a slash before it, a `/tree/` link and a
  link whose branch has a slash in its name do not count: when only older
  words of such a document state the result, the value is `not-stated`;
- a test or a comment that the change adds.

The examples are for a finding that says: a reservation that a user
cancels gets no refund.

| The text of the change | The case of the finding | Value |
|---|---|---|
| The description: "A free reservation gets no refund when the user cancels it." | A free reservation | `already-stated` |
| A test that the change adds: `expect(refundOf(freeReservation)).toBe(0)` | A free reservation | `already-stated` |
| The description: "This change adds the cancel API." | A free reservation | `not-stated`: the text does not name the result |
| The description: "The new behavior of the cancel is intended." | A free reservation | `not-stated`: an intent alone names no result |
| The description: "A free reservation gets no refund when the user cancels it." | A paid reservation | `not-stated`: the text names a different case |

A line of code that is no test and no comment is no statement, since
that line can be the defect itself. `already-stated` says only that the
author of the change wrote the result down, or named the document that
holds it. It does not say that the result is acceptable or that the text
is true, so do not weigh either.

**Copy the quote exactly.** It is at most 300 characters, and it holds
the words that state the result. The engine looks for it in its source,
ignoring differences of white space only, and refuses an answer whose
quote it does not find. From a file, copy the text as the change leaves
it: one line, or lines that follow each other with each sign of a
comment between them as the file has it. The engine also refuses a quote
that the file already held before the change, unless the file is a
document that the change names. When the file already had the line you
need, copy with it the lines next to it that the change added, so that
the quote as a whole is new in the file.

`source` says where the quote is:

- `kind`: `pull-request` for the title or the description of the pull
  request, `commit` for a commit message of the change, `file` for a
  file of the repository;
- `commit`: for `commit`, the name of that commit of the change, at
  least its first 7 characters; null otherwise;
- `path`: for `file`, the path of the file from the root of the
  repository, with forward slashes; null otherwise;
- `part`: for `file`, whether the words are in a `document`, a `test` or
  a `comment`; null otherwise. A `document` is a Markdown file.

### The actionability

`actionability` answers: what does the response that the request asks
for do to the defect? The response is the edit that the decision plans,
or the answer to its question.

- `removes`: it removes the defect, and the change still does what it is
  for. An edit of this change, or a choice about this change, is enough.
- `limits`: it only limits the defect. An edit of this change can stop
  or hide the failure, but the defect stays, or the change no longer
  does what it is for. To remove the defect and keep the purpose, a
  different repository, a service, the data or a later change must
  change.

A loop that the change adds reads one item too many: an edit of the loop
removes the defect, so the value is `removes`. The change sends a new
field to a service that refuses unknown fields: this change can only
stop the call, and then nobody gets the field, so the value is `limits`.

An edit that takes the function out of the change is not enough for
`removes`. Read what the change is for from the triage's account in the
scope block, and from the patch when there is no account, not from the
title or the description. A question has two options or more, and they
can do different things to the defect: answer for the option that does
the most. The author can act with each of the two values: `limits` does
not say that the request has no use.

### The action cost

`actionCost` gives one part of what the request costs its reader,
`check`, which answers: where is the evidence that shows the trigger and
the wrong result of the finding?

- `cited-lines`: in the lines that the finding cites and the lines of
  the change near them.
- `other-code`: in other code of the repository, outside those lines,
  whether the change can edit that code or not.
- `outside-fact`: in a fact that the repository does not hold. The
  verifier did not settle that fact, and code of the repository cannot
  settle it.

The evidence can be in more than one place. Then give the farthest place
that a reader must open to see both the trigger and the wrong result, in
the order of the list. That is not a case of two values that fit.

A loop reads one item too many, and the loop shows it: `cited-lines`. A
caller in a file that the change does not edit passes an empty list, and
the new function fails for an empty list: `other-code`. The failure
occurs only if the payment service sends an amount of 0 before the final
amount: the code that fails is in the cited lines, but only the service
shows that the trigger occurs, so the value is `outside-fact`.

`outside-fact` needs a fact that a verifier left open: a candidate of
the finding with the verdict PLAUSIBLE that your task marks as not
confirmed for a fact. The engine refuses it for every other finding.
Evidence in a related repository that the run read is `other-code`: cite
its line in the basis in the form that the scope block gives. The value
says what a reader must open, not how sure the review is.

You do not give the other part of the action cost, whether the request
asks for an edit or for an answer. The engine reads it from the
decision.
