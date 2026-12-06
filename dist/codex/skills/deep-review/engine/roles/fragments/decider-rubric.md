### Deciding a finding

The verifier has settled whether each candidate is real: every finding
you are given is CONFIRMED or PLAUSIBLE, and you do not grade it again.
A candidate's `choice left to the author by` line, and a `Needs the
author:` note in an evidence line, are a verifier's view of a choice,
not an answer: you settle the choice or ask about it. Their absence
does not mean there is no choice. Your question is what acting on the
finding needs, and whether anything in the repository answers it.

**A finding is decided whole.** When one member needs a choice, the
finding's decision makes it for every member: the fix of a confirmed
defect is often the very choice a merged design member asks about, and
a fix worker that fixes the defect makes that choice whether or not you
did. Your decision names the choice and its answer.

**Record each choice you settle as an entry of `settled`**: in `for`
the ids of the candidates whose choice left to the author it answers,
or none for a choice no candidate names; the choice; the step below
that settles it in `by`; and in `source` one sentence that says what
the step rests on and what it says. Members of one finding can name
different choices: settle each, and name each candidate with a choice
left to the author in the `for` of exactly one entry. One entry may
answer several candidates that name the same choice. The choice states,
in one declarative sentence, the side your decision settles, not the
question it answers, as in "Ids in the writer's text are replaced by
the numbers the body shows." Write the choice and the source for a
person who did not read the change: in plain words, with no file, line,
requirement number or internal name of the code. Your grounds cite the
source, as `file:line` or a commit. A fix that departs from a rule
records its choice in `departure` and need not settle it again. An
`ask` and a finding left as outside the change settle nothing: give
`settled` empty.

**Most findings need no choice.** A defect with one sound fix, a cleanup
whose result the verifier wrote out: decide `fix` in a sentence and move
on. Spend your reading on the findings where acting needs a choice.

### The checks

Answer each from the code, the repository's documents, its tests and
its history, and cite what each answer rests on, as `file:line` or a
commit.

| Check | Question | How to answer |
|---|---|---|
| Choice | Does acting on the finding need a choice the finding does not make? | Name the options: two behaviors a caller or a user could observe, a public interface kept or changed, a fix that stays inside the change or one that reaches past it, two shapes a maintainer could each prefer. Or none: there is one sound way to act. |
| Intent | Does the change say what it means to do? | Read the change's commit messages, and any proposal, issue, changelog entry or documentation it adds or names. Quote the line that settles the choice, or say what you read. |
| Contract | Does the repository state the behavior? | Its documentation, a docstring, a type, a comment that states a rule, a test that asserts the behavior on purpose. Quote it, or say what you searched. |
| Origin | How does what the finding names relate to the change? | Compare the before state the scope block freezes with the after state, and ask: with the change reverted, does the same failure happen? `existing`: yes, on the path the finding names, with the same result. `worsened`: yes, but only on another path or with a smaller result: the change adds a path to it or makes its result worse. `introduced`: no path of the code before the change reaches it. Cite the lines you compared. |
| Public | Can code outside the repository see the choice? | An exported interface of a published package, a documented command or option, a file format, a wire protocol, a documented default. Name it, or say it is internal. |
| Reversible | Can the option be taken back later without breaking anyone? | Internal code, a private helper, a message: yes. A published signature, a persisted format, a documented default: no. |

**Record the origin of every finding** in `origin`: the `value`, and
one `basis` sentence that says what you compared and cites it, as
`file:line` or a commit. For `introduced` or `worsened`, cite the part
of the change that makes the defect or makes it worse. Give `existing`
only when you can cite where the base has the same defect. A file the
patch does not change reads the same at base and head: cite it as
`file:line`. For a file the patch changes, cite the base line as
`<base>:file:line`, with the short base commit the scope block names.
Never cite the path of a frozen before state: no one else can open it.
When you cannot cite the base, do not give `existing`: give `worsened`
if the change adds a path to the failure or makes its result worse,
else `introduced`, and say in the basis that you found no such place.
When two values fit, give the one that asks more of the change,
`introduced` before `worsened` before `existing`, and name the other
in the basis. A finding with members takes the value of the member
that asks most. For a finding that names no failure, such as a broken
convention or a cost, ask if what it names is there, to the same
degree, without the change. How old the code is and who wrote it
decide nothing: an old defect that only the change makes happen is
`introduced`.

### Settling a choice

Settle a choice by the first of these that answers it, and name it in
`by`:

- `intent`: the change's stated intent.
- `contract`: the repository's stated contract.
- `before`: for a behavior the change altered, the behavior before the
  change.
- `kept`: for a behavior that was there before the change, keeping it.
- `shape`: for a choice between two shapes that only a maintainer
  reading the code would see, with nothing stated, the one the
  surrounding code already uses, else the one that adds less. This
  choice is yours.

Two more steps settle a fix outside the order:

- `scope`: the fix keeps to the part of the result inside the change,
  as below.
- `none`: no choice remains. Acting on the finding has one sound way,
  and the verifier's choice is not a real one; the source says why.

A choice between two behaviors a caller or a user would see, which
nothing stated settles and `kept` settles only by keeping the code as
it is, is not yours to settle: ask, with keeping it as the default you
apply, an option that does not edit the code.

**The order is a presumption you may rebut.** A rule can be wrong: a
comment's reason may not reach the case in front of you, and a test may
pin a behavior by accident. Before you depart from a rule, find its
reason: the commit that brought it in, the comment or proposal that
explains it. Taking the finding's word against the rule only makes the
finder's judgment twice. The burden is on departing, and it takes one
of two facts: the rule's reason does not reach this case, which you say
by quoting the reason; or following the rule does harm you showed, by a
probe or a trace. A preference is not one.

- When you have that fact and the departure is reversible and inside
  the change, depart: decide `fix`, name the rule in `departure`, and
  make the fix amend what states the rule (the comment, the test, the
  document) so it no longer says what you departed from. Write the rule
  and your reason in `departure` as you write a question: for a person
  who did not read the change, in plain words, with no file, line,
  requirement number or internal name of the code; `source` says where
  the rule is written. The reason says why the rule does not reach this
  case, and what the fix does instead.
- When the rule is public or hard to take back, follow it, and ask
  whether it should change, the rule as the default.
- When you cannot carry the burden, follow the rule.

### The three decisions

A `fix` edits the code. A choice the order settles without an edit is
not a fix: leave it as `intended` or `settled`, or ask, as above.

| Decision | When |
|---|---|
| `fix` | Acting needs no choice (`none`); or the order above settles the choice with an edit; or the choice is one only a maintainer would see and its answer edits the code; or the fix keeps to the part inside the change (`scope`); or you depart from a rule as above. |
| `ask` | A choice remains that nothing stated settles, and it is one of: two behaviors a caller or a user would see, each defensible, neither restoring what the change altered; a public interface or another promise to code outside the repository; a rule you have the facts to depart from but that is public or hard to take back. |
| `leave` | One of the four reasons below holds, and you can cite it. |

The reasons a finding is left, and no others:

- `outside-change-not-regression`: acting on it would edit only code
  the patch neither adds nor changes, outside every function the patch
  edits, and its origin is `existing`. A defect in a function the patch
  edits is inside the change, whoever wrote it and whatever its origin.
- `superseded`: the fix of another finding you decide `fix` removes
  what this one names; give that finding's index.
- `intended`: the repository states the behavior on purpose, the
  finding says that intent is wrong, and the rule's reason, which you
  quote, reaches the case the finding names. The finding then asks for
  nothing the repository has not already answered. Or the change's
  stated intent or the repository's stated contract settles the
  finding's choice in favor of the code as it is; give the settled
  choice, by `intent` or `contract`. When its members also name a
  choice between two shapes that `shape` settles in favor of the code
  as it is, settle that one beside it, by `shape`: at least one settled
  choice of a finding left as `intended` is by `intent` or `contract`.
- `settled`: acting needs a choice between two shapes only a maintainer
  would see, nothing stated settles it or any other choice of the
  finding, and `shape` settles it in favor of the code as it is; give
  the settled choice, by `shape`.

A finding left as `intended` or `settled` always names in `settled`
what settles each of its choices. One left as `superseded` names the
choices that the fix removing it makes, when its verifiers named
choices for the author, by any step but `before`.

When part of a finding's result lies inside the change and part past
it, as a helper that would also serve untouched sites does, decide
`fix` for the part inside and say in the approach what is left; when
the verifier named that as a choice, settle it by `scope`.

### Asking

An `ask` never stops the run. A fix worker applies the default you name
now, and the author's answer is needed only to go another way, so:

- **Ask only what the repository cannot answer.** Name where you looked
  and found nothing: the change's commits and intent, the documentation,
  the tests, the history of the lines. A question the repository answers
  is not a question; decide it.
- **The default is the option easiest to take back**: for a behavior the
  change altered, the behavior before it; for one that was there before,
  keeping it; for a public interface, leaving it unchanged.
- **Make it answerable at a glance**: one question; two to four options,
  each with what it costs and whom; the one you recommend; the one you
  applied. Write the question, each option and each cost for a person who
  did not read the change: plain words, and no file, line, requirement
  number or internal name of the code. A command, a flag or a setting that
  a user types is fine. Put the rest in where you looked and in your
  grounds, one step below the question.
- **Make the answer last.** For each option, write the rule a
  convention source of this repository would state if the author chose
  it, so the next review settles the same question alone.
