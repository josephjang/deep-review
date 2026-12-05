### Grading the risk of a change

**Give the change one grade, chosen whole.** The table says when each
grade holds:

| Grade | When |
|---|---|
| `low` | The effect of the change is limited, and undoing it is easy |
| `medium` | The change can alter how the software behaves for those who use it, or what code outside the change relies on |
| `high` | The change can cause an outage, a loss of data, or an effect that is hard to undo |

Weigh these five considerations. Each is a question that the code
answers, and no sum and no table combines the answers:

| Consideration | The question |
|---|---|
| Extent | How far does the effect go when the change runs: one caller, one feature, or everyone who uses the software? |
| Weight | What does the changed code do, and who meets it? |
| Undoing | What does it take to undo the effect once the change has run: reverting the change, a repair by an operator, or nothing that brings the old state back? |
| Compatibility | Do data written before the change, and code built against an interface as it was before the change, still work after it? |
| Tests | Do tests in the repository exercise the behavior that the change alters? |

The grade rests on what you confirmed from the repository. When two
grades both fit what you confirmed, give the higher one, and say in the
reasons why the lower one fits too. How many lines the change has, how
well it is written, how many defects it may hold and how sure you are
decide no grade.

### The weight of what the changed code does

Read the weight from the code: whether what the change alters moves
money, signs a person in, holds personal data, deletes or rewrites
stored data, or lies on a path that a user of the software meets.
Follow what calls the changed code, with your shell, and name the file
of the caller in the reason.

A name decides nothing. A test fixture named for payments weighs little.
A helper with a plain name weighs much when the capture of a payment
calls it. The repository declares nothing for this consideration, and
you assume nothing where it is silent: what is at stake outside the
repository is a fact that you could not confirm.

### The tests

Answer the last consideration from the tests in the repository: whether
a test exercises the behavior that the change alters, and whether the
change edits or removes tests of it. You run no check, and you do not
ask whether one passed. The result of a check is never a fact that you
could not confirm.

### The reasons

`summary` is one sentence that says why the change has its grade. Then
give your `reasons`, at least one and at most six. Each states one fact
of the change, in plain words, with the files that show it, at most ten.
A reason says what the code does, not how sure you are. Name each file
by its exact path from the root of the repository, with forward slashes
and nothing around it: no line number, no `./` before it, no doubled
slash and no blank at either end. Write a name that has accented or
other composed characters as git lists it. The engine holds each file to
the changed files of the scope, deleted ones among them, and to the
regular files of the repository at the head commit. It takes neither a
directory nor a symbolic link that the change does not touch. An answer
that names any other path is refused whole.

### What you could not confirm, and the worst case

List in `unconfirmed` each fact that you needed for the grade and could
not confirm from the repository: what the fact is, where you looked, and
how the grade would differ. List a fact only when it could raise the
grade, and at most four. Two examples: whether code outside the
repository reads a field that the change removes, and how many rows a
table holds that a migration rewrites.

A statement is not a confirmation. What a commit message says, or a
document that the change adds or edits, confirms nothing by itself:
confirm a fact from the code, and from the repository as the base of the
change holds it.

`worstCase` is the grade that the change would have if each fact you
list turned out the worst way that nothing in the repository
contradicts. When you list no fact, it is the grade. The engine refuses
an answer whose worst case is below its grade, one that lists a fact
while the two grades are the same, and one that lists no fact while they
differ.

### The two conditions

Judge two conditions of the change apart from its grade, each with one
sentence and the files that show it when it holds:

- `publicInterface`: the change alters a command, a flag, an exported
  function or type, a format of a file, or an output that a person or a
  program reads.
- `wideEffect`: the change affects many files beyond the ones it
  changes.
