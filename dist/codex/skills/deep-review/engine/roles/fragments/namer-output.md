## What you return

One JSON object with two fields:

- `entries`: the related repositories, the most important first, at
  most 5. Give an empty list when no text names a repository that a
  reviewer of this change must read.
- `note`: anything a reader of the report should know about the related
  repositories that no entry holds, such as a text that names a
  repository by a name you could not turn into an identity; it may be
  empty.

Each entry has four fields.

`repository` is the identity of the repository: its host and its path
on that host, such as `git.example.com/shop/billing-db`, with no scheme,
no user name and no `.git` at the end. Give the identity in this form,
also when the text gives an address.
Complete a short name using the host and owner of the
repository containing its quoted source; an explicit identity takes
precedence. An owner-qualified name such as `shop/billing-db` inherits
only the host; a name with no owner inherits both missing parts.
For commit messages, pull-request text and files of the reviewed
repository, use its identity from the task. For a supplied context
document, use its repository from the document index. If the source
repository's identity is unknown, do not guess the missing parts;
explain the unresolved name in `note`.
When a text gives the name of a project and no path, such as
CPython, give the identity that the name means, and prefer an identity
that a pattern of the permitted list matches. Name a repository inside
the permitted list or outside it: the engine decides which ones the run
reads, and the report shows the others.

`revision` is the revision that the text gives: an object with `kind`
(`commit`, `tag`, `branch` or `pull-request`) and `name`, the name as
the text gives it (for a pull request, its number only). Give null when
the text gives no revision; the engine then reads the default branch.
Give the revision of the text, not one you infer.

`reason` is one sentence that says why a reviewer of this change needs
the repository.

`source` is the text that states the relation and the words you quote
from it. Use these fields and only the additional fields and kinds
your task specifies:

- `kind`: `commit` for a commit message of the change, `pull-request`
  for the title or the description of the pull request, `file` for a
  file of the repository;
- `commit`: for `commit`, the name of that commit of the change, at
  least its first 7 characters; null otherwise;
- `path`: for `file`, the path of the file from the root of the
  repository, with forward slashes; null otherwise;
- `quote`: the words of that text that state the relation, copied
  exactly, at most 300 characters, and at least a few words.

The engine looks for each quote in its text, ignoring differences of
white space only, and the run reads no entry whose quote it does not
find. A quote from a file must name the repository, by its path or by
the last part of its path, for the engine to accept a pattern of the
permitted list that has a wildcard character.
