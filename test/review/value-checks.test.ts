import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { valuesRecordedV1, type RecordedValue } from '../../src/checkpoint/events.ts';
import type { ReviewState } from '../../src/checkpoint/review-fold.ts';
import { structuralCheckPrefix } from '../../src/review/errors.ts';
import { valuerOutputSchema, type ValuerOutput } from '../../src/review/schemas.ts';
import { checkValues, firstHeading, namesDocument, valueFaults, type CheckedValues, type ValueCheckInput } from '../../src/review/value-checks.ts';
import { maxRecordedTextLength } from '../../src/review/vocabulary.ts';
import type { FileStates } from '../../src/related/names.ts';
import { valuerAnswer, type ValuedFinding } from '../helpers/fake-runtime.ts';
import { reranked, unconfirmedFact, valuedPullRequest, valuerFails, worker } from '../helpers/review-history.ts';

/** A run whose review asks about RIPPLE-1, index 0, and SWEEP-1, index 1. */
const run = valuedPullRequest(valuerFails);
const review = run.review();
const commit = 'ab'.repeat(20);
const sibling = `ab${'cd'.repeat(19)}`;

/** The texts of the change that the quotes below come from, and the files, each by its text at the base and as the change leaves it. */
const files: Readonly<Record<string, FileStates>> = {
  'src/a.ts': { base: '// An old comment about parse.\nparse();\n', change: '// An old comment about parse.\n// parse stops with an error\n//   for a null text.\nparse();\n' },
  'test/a.test.ts': { base: null, change: "it('throws for null', () => {});\n" },
  'docs/plan.md': { base: '# The plan of parse\n\nparse stops for null.\n', change: '# The plan of parse\n\nparse stops for null.\n\nA caller gets an error.\n' },
  'docs/README.md': { base: '# Contents\n\nparse stops for null.\n', change: '# Contents\n\nparse stops for null.\n' },
  'README.md': { base: '# Contents\n\nparse stops for null.\n', change: '# Contents\n\nparse stops for null.\n' },
  'docs/gone.md': { base: '# Gone away\n\nparse stops for null.\n', change: null },
};
const asked: string[] = [];
const input = (change: Partial<ValueCheckInput> = {}): ValueCheckInput => ({
  commits: [{ commit, message: 'fix: Guard parse\n\nparse returns 0 for a null text.' }, { commit: sibling, message: 'test: Cover null' }],
  pullRequest: { title: 'Let parse take null', body: 'parse stops with an error\n  for a null text.', leftOut: 0 },
  fileOf: (path) => {
    asked.push(path);
    return files[path] ?? { base: null, change: null };
  },
  ...change,
});

const check = (findings: readonly ValuedFinding[], change: Partial<ValueCheckInput> = {}, state: ReviewState = review): CheckedValues => {
  const parsed = valuerOutputSchema.safeParse(valuerAnswer(findings));
  assert.ok(parsed.success, 'the schema leaves each fault of an entry to the checks');
  return checkValues(parsed.data, state, input(change));
};
type Source = NonNullable<ValuerOutput['entries'][number]['addedInformation']['source']>;
const source = (kind: Source['kind'], parts: Partial<Source> = {}): Source => ({ kind, commit: null, path: null, part: null, ...parts });
const stated = (quote: string | null, from: Source | null): ValuedFinding => ({ addedInformation: { value: 'already-stated', basis: 'The text names the result.', quote, source: from } });
/** The reason for which the first entry is refused when it states `quote` from `from`, or null when it is recorded. */
const refusal = (quote: string | null, from: Source | null, change: Partial<ValueCheckInput> = {}): string | null => {
  const checked = check([stated(quote, from), {}], change);
  assert.deepEqual([...checked.entries, ...checked.refused].map((entry) => entry.id).sort(), ['RIPPLE-1', 'SWEEP-1'], 'each finding is in one of the 2 lists');
  return checked.refused[0]?.reason ?? null;
};
/** The added information that the record holds when the first entry states `quote` from `from`, which the schema of the event takes. */
const recordedStatement = (quote: string, from: Source, change: Partial<ValueCheckInput> = {}): RecordedValue['addedInformation'] => {
  const checked = check([stated(quote, from), {}], change);
  assert.deepEqual(checked.refused, []);
  assert.equal(valuesRecordedV1.safeParse({ workerId: worker(90), entries: checked.entries, refused: [] }).success, true);
  return checked.entries[0]!.addedInformation;
};

// T3: R7, R9, TD6, TD15 of the review value of a finding.
describe('the checks of the valuer\'s answer', () => {
  it('give the record of an answer with no fault, by the ids of the findings, in the order of the task', () => {
    const answer = valuerAnswer([{}, {}]);
    const checked = checkValues({ entries: [...answer.entries].reverse() } as ValuerOutput, review, input());
    assert.deepEqual(checked, { entries: ['RIPPLE-1', 'SWEEP-1'].map((id) => ({ id, addedInformation: { value: 'not-stated', basis: 'fake: no text of the change names this result.' }, actionability: { value: 'removes', basis: 'fake: an edit of the change removes the defect.' }, actionCost: { check: 'cited-lines', basis: 'fake: the cited lines show the trigger and the result.' } })), refused: [], strays: [] });
    assert.equal(valueFaults(checked, review), null);
  });

  it('refuse a finding with no entry and one with 2, and name an index outside the task', () => {
    const missing = check([{}]);
    assert.deepEqual([missing.entries.map((entry) => entry.id), missing.refused], [['RIPPLE-1'], [{ id: 'SWEEP-1', reason: 'the answer has no entry for the finding' }]]);
    const twice = checkValues({ entries: [...valuerAnswer([{}, {}]).entries, ...valuerAnswer([{}]).entries] } as ValuerOutput, review, input());
    assert.deepEqual([twice.entries.map((entry) => entry.id), twice.refused], [['SWEEP-1'], [{ id: 'RIPPLE-1', reason: 'the answer has 2 entries for the finding' }]]);
    const stray = check([{}, {}, {}]);
    assert.deepEqual([stray.entries.length, stray.refused, stray.strays], [2, [], [2]]);
    assert.equal(valueFaults(stray, review), 'Entry [2] names no finding of the task, whose findings are numbered [0] to [1]');
  });

  it('refuse a blank basis and one too long for the record, of each fact', () => {
    for (const basis of ['', ' \n\t']) {
      const checked = check([{ addedInformation: { basis }, actionability: { basis }, actionCost: { basis } }, {}]);
      assert.deepEqual(checked.refused, [{ id: 'RIPPLE-1', reason: 'the basis of the added information is blank; the basis of the actionability is blank; the basis of the action cost is blank' }]);
      assert.equal(valueFaults(checked, review), `Finding [0]: ${checked.refused[0]!.reason}`);
    }
    assert.equal(check([{ actionability: { basis: 'b'.repeat(2001) } }, {}]).refused[0]?.reason, 'the basis of the actionability has more than 2000 characters');
    assert.deepEqual(check([{ actionability: { basis: 'b'.repeat(2000) } }, {}]).refused, []);
  });

  it('refuse a statement with no quote or no source, and a result that is not stated with one of them', () => {
    assert.equal(refusal(null, source('pull-request')), 'the added information is `already-stated` and gives no quote');
    assert.equal(refusal('parse stops', null), 'the added information is `already-stated` and gives no source');
    for (const [change, what] of [[{ quote: 'parse stops' }, 'quote'], [{ source: source('pull-request') }, 'source']] as const) {
      assert.equal(check([{ addedInformation: change }, {}]).refused[0]?.reason, `the added information is \`not-stated\` and gives a ${what}`);
    }
  });

  it('count the characters of a quote as the check of the namer does', () => {
    assert.equal(refusal('r a n', source('pull-request')), null, '3 characters that are not white space');
    assert.equal(refusal(' a \n', source('pull-request')), 'the quote has fewer than 3 characters that are not white space');
    const long = '\u{1F600}'.repeat(300);
    assert.equal(refusal(long, source('pull-request'), { pullRequest: { title: 't', body: long, leftOut: 0 } }), null, '300 characters, 600 units of UTF-16');
    assert.equal(refusal(`${long}a`, source('pull-request'), { pullRequest: { title: 't', body: `${long}a`, leftOut: 0 } }), 'the quote has more than 300 characters');
  });

  it('take outside-fact only for a finding with an open fact (TD7)', () => {
    const outside: ValuedFinding = { actionCost: { check: 'outside-fact', basis: 'Only the service says so.' } };
    const reason = 'the action cost is `outside-fact`, and no verifier of the finding left a fact open';
    assert.deepEqual(check([outside, outside]).refused, [{ id: 'RIPPLE-1', reason }, { id: 'SWEEP-1', reason }], 'RIPPLE-1 is CONFIRMED, and no verifier examined SWEEP-1');
    const plausible = (change: object) => reranked(run, (finding) => finding, (verdict) => ({ ...verdict, verdict: 'PLAUSIBLE', ...change })).review();
    assert.deepEqual(check([outside, {}], {}, plausible({ unconfirmed: unconfirmedFact })).refused, []);
    assert.deepEqual(check([outside, {}], {}, plausible({ unconfirmed: { kind: 'choice', text: 'which form the author wants' } })).refused.map((entry) => entry.reason), [reason]);
  });

  it('name each fault of an answer in one reason that fits the record', () => {
    const checked = check([{ actionability: { basis: '' } }, { actionCost: { basis: '' } }, {}]);
    assert.equal(valueFaults(checked, review), 'The answer breaks 3 rules: Entry [2] names no finding of the task, whose findings are numbered [0] to [1]; Finding [0]: the basis of the actionability is blank; Finding [1]: the basis of the action cost is blank');
    const long = checkValues({ entries: Array.from({ length: 200 }, (_, index) => ({ ...(valuerAnswer([{}]).entries[0] as object), index: index + 2 })) } as ValuerOutput, review, input());
    const faults = valueFaults(long, review)!;
    assert.match(faults, /^The answer breaks 202 rules: .*; and \d+ more$/);
    assert.ok(faults.length + structuralCheckPrefix.length <= maxRecordedTextLength);
  });
});

// T3, R7, TD6, TD16 of the review value of a finding.
describe('the check of a statement', () => {
  it('finds the words in the title or the description, ignoring only a difference of white space', () => {
    assert.deepEqual(recordedStatement('parse  stops with an\nerror for a null text.', source('pull-request')), { value: 'already-stated', basis: 'The text names the result.', quote: 'parse  stops with an\nerror for a null text.', source: { kind: 'pull-request' }, older: false });
    assert.equal(refusal('Let parse take null', source('pull-request')), null, 'the title counts');
    const reason = 'the title and the description of the pull request do not contain the quote';
    assert.equal(refusal('Parse stops with an error', source('pull-request')), reason, 'a difference of case is a difference');
    assert.equal(refusal('take null parse stops', source('pull-request')), reason, 'no quote spans the title and the description');
    assert.equal(refusal('parse stops', source('pull-request'), { pullRequest: { title: 'Let parse take null', body: null, leftOut: 0 } }), reason);
    assert.equal(refusal('parse stops', source('pull-request'), { pullRequest: null }), reason);
  });

  it('finds the words in the message of the one commit whose name starts with the one given', () => {
    assert.deepEqual(recordedStatement('parse returns 0 for a null text.', source('commit', { commit: 'ABABABA' })), { value: 'already-stated', basis: 'The text names the result.', quote: 'parse returns 0 for a null text.', source: { kind: 'commit', commit }, older: false }, 'the record has the full name of the commit');
    const message = 'fix: Guard parse';
    assert.deepEqual((recordedStatement(message, source('commit', { commit: 'a' }), { commits: [{ commit, message }] }) as { source: unknown }).source, { kind: 'commit', commit }, 'one character is enough when it names one commit');
    assert.equal(refusal('parse returns 0', source('commit', { commit: 'abcdcdc' })), 'the message of the commit abcdcdc does not contain the quote');
    assert.equal(refusal('parse returns 0', source('commit')), 'the source is a commit and gives no name of a commit');
    for (const [name, shown] of [['a', 'a'], ['ab', 'ab'], ['1234567', '1234567'], ['HEAD', 'HEAD'], ['', 'a blank text']] as const) {
      assert.equal(refusal('parse returns 0', source('commit', { commit: name })), `${shown} is not the start of the name of exactly one commit of the change`, name);
    }
  });

  it('keeps only the fields of the kind of a source', () => {
    assert.deepEqual((recordedStatement('parse stops', source('pull-request', { commit, path: 'src/a.ts', part: 'comment' })) as { source: unknown }).source, { kind: 'pull-request' });
  });

  it('takes the words of a file that the change added, and refuses those the file had before', () => {
    assert.deepEqual(recordedStatement('// parse stops with an error\n// for a null text.', source('file', { path: 'src/a.ts', part: 'comment' })), { value: 'already-stated', basis: 'The text names the result.', quote: '// parse stops with an error\n// for a null text.', source: { kind: 'file', path: 'src/a.ts', part: 'comment' }, older: false });
    assert.equal(refusal("it('throws for null'", source('file', { path: 'test/a.test.ts', part: 'test' })), null);
    assert.equal(refusal('A caller gets an error.', source('file', { path: 'docs/plan.md', part: 'document' })), null, 'the change added the words to a document it does not name');
    assert.equal(refusal('An old comment about parse.', source('file', { path: 'src/a.ts', part: 'comment' })), 'the file src/a.ts already contained the quote before the change');
    assert.equal(refusal('An old comment about parse.', source('file', { path: 'src/a.ts', part: 'comment' }), { commits: [{ commit, message: 'fix: Read src/a.ts' }] }), 'the file src/a.ts already contained the quote before the change', 'the name of a file of code permits no older words');
    assert.equal(refusal('An old comment about parse.\n// parse stops', source('file', { path: 'src/a.ts', part: 'comment' })), null, 'an older line with the line below it that the change added is new as a whole');
    assert.equal(refusal('nowhere at all', source('file', { path: 'src/a.ts', part: 'comment' })), 'the file src/a.ts does not contain the quote');
    assert.equal(refusal('parse stops for null.', source('file', { path: 'docs/gone.md', part: 'document' })), 'the change leaves no file at docs/gone.md');
  });

  it('asks for a file only by a path from the root, and refuses each other path and a part that does not fit', () => {
    asked.length = 0;
    for (const path of ['/etc/passwd', '../outside.md', 'docs/../src/a.ts', 'C:/a.md', 'docs\\plan.md', '.git/config', 'a\0b', '']) {
      assert.match(refusal('parse stops', source('file', { path, part: 'comment' })) ?? '', /is not named by its path from the root of the repository$/, JSON.stringify(path));
    }
    assert.equal(refusal('parse stops', source('file', { path: 'src/a.ts', part: 'document' })), 'the file src/a.ts is no Markdown file, so it is no document');
    assert.equal(refusal('parse stops', source('file', { path: `${'d/'.repeat(500)}a.ts`, part: 'comment' })), 'the path of the source has more than 1000 characters');
    assert.equal(refusal('parse stops', source('file', { part: 'comment' })), 'the source is a file and gives no path');
    assert.equal(refusal('parse stops', source('file', { path: 'src/a.ts' })), 'the source is a file and gives no part');
    assert.deepEqual(asked, [], 'git is asked for none of them');
  });

  it('takes the older words of a document that the change names, and marks them as older', () => {
    const older = source('file', { path: 'docs/plan.md', part: 'document' });
    const unnamed = 'the file docs/plan.md already contained the quote before the change, and no text of the change names this document by its complete path from the root or by its complete title of 2 words or more';
    assert.equal(refusal('parse stops for null.', older), unnamed);
    const named = (text: string): Partial<ValueCheckInput>[] => [{ commits: [{ commit, message: text }] }, { pullRequest: { title: text, body: null, leftOut: 0 } }, { pullRequest: { title: 't', body: text, leftOut: 0 } }];
    for (const text of ['See docs/plan.md.', 'See https://github.com/acme/widgets/blob/main/docs/plan.md#parse', 'As The plan  of parse says.']) {
      for (const change of named(text)) assert.deepEqual([(recordedStatement('parse stops for null.', older, change) as { older: boolean }).older], [true], `${text} in ${JSON.stringify(change)}`);
    }
    assert.equal((recordedStatement('A caller gets an error.', older, { commits: [{ commit, message: 'See docs/plan.md.' }] }) as { older: boolean }).older, false, 'words that the change added to it are not older');
    // The exception is for the part `document` alone, whatever the file.
    assert.equal(refusal('parse stops for null.', { ...older, part: 'comment' }, { commits: [{ commit, message: 'See docs/plan.md.' }] }), 'the file docs/plan.md already contained the quote before the change');
  });

  it('does not read a heading of one word or a longer path as the name of a document', () => {
    const contents = { commits: [{ commit, message: 'docs: Edit the Contents\n\nSee docs/README.md.' }] };
    assert.equal(refusal('parse stops for null.', source('file', { path: 'docs/README.md', part: 'document' }), contents), null);
    assert.match(refusal('parse stops for null.', source('file', { path: 'README.md', part: 'document' }), contents) ?? '', /no text of the change names this document by its complete path from the root or by its complete title of 2 words or more$/);
  });
});

// TD16 of the review value of a finding.
describe('namesDocument', () => {
  const names = (text: string, path = 'docs/plan.md', document = '# Plan\n'): boolean => namesDocument({ commits: [], pullRequest: { title: 't', body: text, leftOut: 0 } }, path, document);

  it('needs the complete path', () => {
    for (const text of ['docs/plan.md', 'see (docs/plan.md)', '`docs/plan.md`', 'docs/plan.md.', 'docs/plan.md: the plan', 'docs/plan.md, and more', 'xdocs/plan.md and docs/plan.md']) assert.equal(names(text), true, text);
    for (const text of ['xdocs/plan.md', '1docs/plan.md', '_docs/plan.md', '-docs/plan.md', './docs/plan.md', 'old/docs/plan.md', 'docs/plan.mdx', 'docs/plan.md5', 'docs/plan.md_', 'docs/plan.md-old', 'docs/plan.md/a', 'docs/plan.md.bak', 'plan.md', 'Docs/plan.md', '한docs/plan.md']) assert.equal(names(text), false, text);
  });

  it('takes a link of GitHub whose path follows one name after /blob/', () => {
    const link = 'https://github.com/acme/widgets/blob/';
    assert.equal(names(`${link}main/docs/plan.md`), true);
    assert.equal(names(`${link}${commit}/docs/plan.md`), true);
    assert.equal(names(`${link}main/docs/README.md`, 'README.md'), false);
    assert.equal(names(`${link}main/other/docs/plan.md`), false);
    assert.equal(names(`${link}main/docs/plan.md.bak`), false);
    // The rubric of the valuer says that these do not count.
    for (const text of ['https://github.com/acme/widgets/tree/main/docs/plan.md', `${link}feat/x/docs/plan.md`, '[the plan](./docs/plan.md)', '/docs/plan.md']) assert.equal(names(text), false, text);
  });

  it('takes the complete first heading of 2 words or more, as the change leaves it', () => {
    const document = '---\ntitle: The front matter\n---\n\n```\n# In a fence\n```\n\n## The plan of parse ##\n\n# A later heading\n';
    assert.equal(names('as the plan of parse', 'docs/plan.md', document), false, 'a difference of case');
    assert.equal(names('as The plan\nof parse says', 'docs/plan.md', document), true);
    assert.equal(names('A later heading', 'docs/plan.md', document), false);
    assert.equal(names('The plan', 'docs/plan.md', document), false);
    assert.equal(names('Plan', 'docs/plan.md', '# Plan\n'), false, 'one word names nothing');
    assert.equal(names('no heading here', 'docs/plan.md', 'no heading here\n'), false);
  });
});

describe('firstHeading', () => {
  it('reads an ATX or an underlined heading, and nothing of the front matter or a fenced block', () => {
    const cases: readonly (readonly [string, string | null])[] = [
      ['# One two\n', 'One two'], ['\uFEFF#\tOne two  \r\nmore', 'One two'], ['   ### One two ###', 'One two'], ['# In C#', 'In C#'], ['#', ''], ['# #', ''],
      ['One two\nthree\n===\n', 'One two three'], ['One two\n---\n', 'One two'], ['text\n\n# One two', 'One two'],
      ['#hashtag\n', null], ['    # indented code\n', null], ['####### seven\n', null], ['', null], ['text\n\n---\n', null], ['- item\n---\n# One two', 'One two'], ['> quote\n---\n', null],
      ['---\na: b\n---\n# One two', 'One two'], ['---\n# One two\n', 'One two'], ['~~~\n# no\n```\n~~~~\n# One two', 'One two'], ['```\n# never closed\n', null],
    ];
    for (const [document, heading] of cases) assert.equal(firstHeading(document), heading, JSON.stringify(document));
  });
});
