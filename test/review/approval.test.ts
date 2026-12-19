import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { publishPreparedV2, publishPreparedV3, publishPreparedV4 } from '../../src/checkpoint/events.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import type { Publication } from '../../src/checkpoint/publish-fold.ts';
import { approvalOf, approvingPolicies, ledgerConditions, usedGradesOf, type ApprovalInputs, type LedgerInputs } from '../../src/review/approval.ts';
import { riskGrades, severities, type RiskGrade } from '../../src/review/vocabulary.ts';
import type { History} from '../helpers/review-history.ts';
import { demandStateOf } from '../helpers/demand.ts';
import { approvingPullRequest, askDecision, assessorAnswers, assessorFails, carriedEntry, leftAlone, lowRisk, originDecisions, originOfValue, pin, publication, respondingPullRequest, withCarried, worstCaseLimitsPullRequest } from '../helpers/review-history.ts';

type Ranked = NonNullable<LedgerInputs['review']['ranking']>[number];
type Decided = NonNullable<LedgerInputs['review']['decisions']>[number];
type Answered = LedgerInputs['review']['answers'][number];

/** The review state the condition on the findings reads: `ranking`, decided as `decisions`, with `answers`. */
const reviewOf = (ranking: Ranked[] = [], decisions: Decided[] | null = null, answers: readonly unknown[] = []): LedgerInputs['review'] => ({ ...demandStateOf({ decisions, answers: answers as Answered[] }), ranking });

const ranked = (id: string, severity: Ranked['severity']): Ranked => ({ id, members: [], severity, summary: 'a finding', reason: 'one root cause' });
const fix = (id: string): Decided => ({ id, decision: 'fix', grounds: 'g', fix: { approach: 'a', rejected: [] }, leave: null, ask: null, departure: null, settled: [] }) as unknown as Decided;
const leave = (id: string, reason: string, supersededBy: string | null = null): Decided => ({ id, decision: 'leave', grounds: 'g', fix: null, leave: { reason, supersededBy }, ask: null, departure: null, settled: [] }) as unknown as Decided;
const ask = (id: string, edits: boolean): Decided => ({ ...askDecision(id, edits), settled: [] }) as unknown as Decided;
const answer = (id: string, kind: 'option' | 'accept' | 'reject', option = 0) => ({ id, answer: kind === 'option' ? { kind, option } : { kind }, note: null, at: '2026-12-05T00:00:00.000Z', appliedBy: null });

/** The inputs of a run of `clean` with no finding, a grade of `low` at worst `low` and a change of one file, with `change` over them. */
const inputs = (change: Partial<LedgerInputs> = {}): LedgerInputs => ({
  policy: 'clean',
  review: reviewOf(),
  grades: { source: 'assessor', grade: 'low', worstCase: 'low', assessor: null },
  scope: { files: [{ path: 'src/a.ts' }], excluded: { paths: [], count: 0 } } as unknown as LedgerInputs['scope'],
  publications: [],
  continued: false,
  ...change,
});

/** The ids of the findings that prevent the approval of `ranking` decided as `decisions`, with `answers`, under `policy`. */
const preventing = (policy: LedgerInputs['policy'], ranking: Ranked[], decisions: Decided[], answers: ReturnType<typeof answer>[] = []) =>
  ledgerConditions(inputs({ policy, review: reviewOf(ranking, decisions, answers) })).findings?.findings;

const dropped = (serial: number, event: 'APPROVE' | 'COMMENT', status: number): Publication => ({ status: 'dropped', prepared: { ...publication(serial), event } as never, dropped: { marker: `deep-review publication run-1 ${String(serial)}`, reason: 'refused', status, message: 'Unprocessable Entity' } });

describe('the conditions that use the ledger', () => {
  it('names the severities each approving policy weighs, its limit of the grade and its limit of the worst case', () => {
    assert.deepEqual(approvingPolicies, {
      clean: { severities: ['critical', 'major', 'minor'], gradeLimit: 'low', worstCaseLimit: 'low' },
      'minor-ok': { severities: ['critical', 'major'], gradeLimit: 'medium', worstCaseLimit: 'medium' },
      'minor-ok-any-worst-case': { severities: ['critical', 'major'], gradeLimit: 'medium', worstCaseLimit: 'high' },
    });
  });

  it('weighs a finding of each severity with each decision, under each policy', () => {
    for (const policy of ['clean', 'minor-ok', 'minor-ok-any-worst-case'] as const) {
      for (const severity of severities) {
        const weighed = approvingPolicies[policy].severities.includes(severity);
        const cases: [Decided, ReturnType<typeof answer>[], boolean][] = [
          [fix('A-1'), [], true],
          [fix('A-1'), [answer('A-1', 'accept')], true],
          [fix('A-1'), [answer('A-1', 'reject')], true],
          [ask('A-1', true), [], true],
          [ask('A-1', false), [], true],
          [ask('A-1', false), [answer('A-1', 'option', 0)], false],
          [ask('A-1', false), [answer('A-1', 'option', 1)], true],
          [ask('A-1', true), [answer('A-1', 'option', 0)], true],
          [leave('A-1', 'outside-change-not-regression'), [], false],
          [leave('A-1', 'intended'), [], false],
          [leave('A-1', 'settled'), [], false],
          [leave('A-1', 'superseded', 'B-1'), [], true],
        ];
        for (const [decision, answers, prevents] of cases) {
          const label = `${policy} ${severity} ${decision.decision} ${JSON.stringify(answers.map((given) => given.answer))}`;
          assert.deepEqual(preventing(policy, [ranked('A-1', severity)], [decision], answers), weighed && prevents ? ['A-1'] : [], label);
        }
      }
    }
  });

  it('holds with no finding, and prevents a ranked finding with no decision', () => {
    assert.deepEqual(ledgerConditions(inputs()).findings, { holds: true, findings: [], answers: [] });
    assert.deepEqual(preventing('clean', [ranked('A-1', 'minor')], []), ['A-1']);
  });

  it('weighs a superseded critical finding with its own severity, also when the fix that removes it is that of a minor finding', () => {
    const ranking = [ranked('A-1', 'critical'), ranked('B-1', 'minor')];
    assert.deepEqual(preventing('minor-ok', ranking, [leave('A-1', 'superseded', 'B-1'), fix('B-1')]), ['A-1']);
    assert.deepEqual(preventing('minor-ok', ranking, [leave('A-1', 'outside-change-not-regression'), fix('B-1')]), []);
  });

  it('takes the last answer for a finding, and records each answer it used with its option and whether it edits', () => {
    const conditions = ledgerConditions(inputs({ review: reviewOf([ranked('A-1', 'major'), ranked('B-1', 'major')], [ask('A-1', false), ask('B-1', false)], [answer('A-1', 'option', 1), answer('A-1', 'option', 0), answer('B-1', 'option', 0), answer('B-1', 'option', 1)]) }));
    assert.deepEqual(conditions.findings, { holds: false, findings: ['B-1'], answers: [{ finding: 'A-1', option: 0, edits: false }, { finding: 'B-1', option: 1, edits: true }] });
  });

  it('evaluates the grade against the limit of the grade and the worst case against the limit of the worst case, a high grade never within one', () => {
    for (const policy of ['clean', 'minor-ok', 'minor-ok-any-worst-case'] as const) {
      const { gradeLimit, worstCaseLimit } = approvingPolicies[policy];
      for (const grade of riskGrades) {
        for (const worstCase of riskGrades) {
          const conditions = ledgerConditions(inputs({ policy, grades: { source: 'assessor', grade, worstCase, assessor: null } }));
          const within = (value: RiskGrade, limit: RiskGrade): boolean => riskGrades.indexOf(value) <= riskGrades.indexOf(limit);
          assert.deepEqual(conditions.grade, { holds: within(grade, gradeLimit) && grade !== 'high', grade, limit: gradeLimit }, `${policy} ${grade}`);
          assert.deepEqual(conditions['worst-case'], { holds: within(worstCase, worstCaseLimit), worstCase, limit: worstCaseLimit }, `${policy} ${worstCase}`);
        }
      }
    }
  });

  it('is not graded without a grade, and then evaluates neither the grade nor the worst case', () => {
    const conditions = ledgerConditions(inputs({ grades: null }));
    assert.deepEqual([conditions.graded, conditions.grade, conditions['worst-case']], [{ holds: false, source: null }, null, null]);
  });

  it("records the assessor's grade and worst case beside a person's grade, or null for a run whose assessment failed", () => {
    const person = ledgerConditions(inputs({ grades: { source: 'person', grade: 'low', worstCase: 'low', assessor: { grade: 'medium', worstCase: 'high' } } }));
    assert.deepEqual([person.graded, person.grade, person['worst-case']], [{ holds: true, source: 'person' }, { holds: true, grade: 'low', limit: 'low', assessor: 'medium' }, { holds: true, worstCase: 'low', limit: 'low', assessor: 'high' }]);
    const failed = ledgerConditions(inputs({ grades: { source: 'person', grade: 'medium', worstCase: 'medium', assessor: null } }));
    assert.deepEqual([failed.grade, failed['worst-case']], [{ holds: false, grade: 'medium', limit: 'low', assessor: null }, { holds: false, worstCase: 'medium', limit: 'low', assessor: null }]);
  });

  it("is not true for a change that edits the repository's file, as a changed file or as an excluded path, or that does not name each path it excluded", () => {
    const scoped = (files: string[], paths: string[], count = paths.length) => ledgerConditions(inputs({ scope: { files: files.map((path) => ({ path })), excluded: { paths, count } } as unknown as LedgerInputs['scope'] }))['policy-file']?.holds;
    assert.equal(scoped(['src/a.ts'], ['docs/b.md']), true);
    assert.equal(scoped(['src/a.ts', '.deep-review/config.toml'], []), false, 'also in a run that skipped the file, whose scope still holds it');
    assert.equal(scoped(['src/a.ts'], ['.deep-review/config.toml']), false);
    assert.equal(scoped(['src/a.ts'], Array.from({ length: 2000 }, (_, index) => `gen/${String(index)}.ts`), 2001), false);
  });

  it('is not true for a continued run', () => {
    assert.deepEqual(ledgerConditions(inputs({ continued: true })).continuation, { holds: false });
  });

  it('is not true after an approval refused with 422, unless the comment prepared after it was refused with 422 too, and ignores any other status', () => {
    const refusal = (publications: Publication[]) => ledgerConditions(inputs({ publications })).refusal?.holds;
    assert.equal(refusal([dropped(1, 'APPROVE', 422)]), false);
    assert.equal(refusal([dropped(1, 'APPROVE', 422), dropped(2, 'COMMENT', 422)]), true);
    assert.equal(refusal([dropped(1, 'APPROVE', 422), dropped(2, 'COMMENT', 403)]), false);
    assert.equal(refusal([dropped(1, 'APPROVE', 403)]), true);
    assert.equal(refusal([dropped(1, 'COMMENT', 422)]), true);
  });
});

/** A decision as `decisions.recorded@1` records it, which the histories here hold. */
const v1 = ({ settled: _settled, ...decision }: Decided): Record<string, unknown> => decision;

describe('approvalOf', () => {
  const approvable = (assess = lowRisk, decided: readonly unknown[] = leftAlone): History => approvingPullRequest('clean', assess, decided);

  /** The approval decision of `history`'s run, the posting account `login`, and how many times it was read. */
  const decide = (history: History, login: string | null = 'acme-review-bot', change: Partial<ApprovalInputs> = {}, reviewed?: RunState) => {
    const run = history.fold();
    let reads = 0;
    const outcome = approvalOf({
      reviewed: reviewed ?? run,
      run,
      policy: { policy: (run.review!.configuration.settings!.values as { 'review.approval': 'clean' | 'minor-ok' })['review.approval'], layer: 'repository' },
      author: 'octo-author',
      readAccount: () => {
        reads += 1;
        return login;
      },
      ...change,
    });
    // Each decision is one that publish.prepared@2 records.
    publishPreparedV2.parse({ ...publication(1), event: outcome.event, approval: outcome.approval });
    return { ...outcome, reads };
  };

  it('approves a run with no finding to weigh, a low grade, the file left alone and another account, reading the account once', () => {
    const { event, approval, reads } = decide(approvable());
    assert.equal(event, 'APPROVE');
    assert.deepEqual([approval.reasons, approval.author, approval.conditions.account, approval.conditions.author, reads], [[], 'octo-author', { holds: true, login: 'acme-review-bot' }, { holds: true }, 1]);
  });

  it('evaluates nothing with never, and reads no account', () => {
    const { event, approval, reads } = decide(approvable(), 'acme-review-bot', { policy: { policy: 'never', layer: 'default' } });
    assert.deepEqual([event, approval.reasons, approval.author, Object.values(approval.conditions).every((entry) => entry === null), reads], ['COMMENT', ['policy-never'], null, true, 0]);
  });

  it('reads no account when an earlier condition is not true, and records the author all the same, the reasons in their order', () => {
    const { event, approval, reads } = decide(approvable(assessorAnswers(), [v1(fix('RIPPLE-1')), v1(leave('SWEEP-1', 'outside-change-not-regression'))]));
    assert.deepEqual([event, approval.reasons, approval.author, approval.conditions.account, approval.conditions.author, reads], ['COMMENT', ['findings', 'grade', 'worst-case'], 'octo-author', null, null, 0]);
  });

  it('comments for account-unknown when the account has no name, with the author recorded', () => {
    const { event, approval } = decide(approvable(), null);
    assert.deepEqual([event, approval.reasons, approval.conditions.account, approval.conditions.author, approval.author], ['COMMENT', ['account-unknown'], { holds: false, login: null }, null, 'octo-author']);
  });

  it('comments on the pull request of the posting account, whatever the case of its letters, and approves one whose author GitHub does not give', () => {
    assert.deepEqual(decide(approvable(), 'Octo-Author').approval.reasons, ['own-pull-request']);
    const unknown = decide(approvable(), 'acme-review-bot', { author: null });
    assert.deepEqual([unknown.event, unknown.approval.author], ['APPROVE', null]);
  });

  it("uses a person's grade over the assessor's, the last one recorded, also in a run whose assessment failed", () => {
    const high = assessorAnswers({ grade: 'high', worstCase: 'high', unconfirmed: [] });
    assert.equal(decide(approvable(high).add('risk.graded', { grade: 'low', note: null })).event, 'APPROVE');
    assert.equal(decide(approvable(assessorFails).add('risk.graded', { grade: 'low', note: null })).event, 'APPROVE');
    assert.deepEqual(decide(approvable(assessorFails)).approval.reasons, ['not-graded']);
    const replaced = decide(approvable().add('risk.graded', { grade: 'low', note: null }).add('risk.graded', { grade: 'medium', note: null }));
    assert.deepEqual([replaced.approval.reasons, replaced.approval.conditions.grade], [['grade', 'worst-case'], { holds: false, grade: 'medium', limit: 'low', assessor: 'low' }]);
    assert.deepEqual(usedGradesOf(approvable(high).add('risk.graded', { grade: 'low', note: null }).review()), { source: 'person', grade: 'low', worstCase: 'low', assessor: { grade: 'high', worstCase: 'high' } });
  });

  it('approves under minor-ok a run with a minor finding to fix and a medium grade', () => {
    const history = approvingPullRequest('minor-ok', assessorAnswers({ grade: 'medium', worstCase: 'medium', unconfirmed: [] }), [v1(leave('RIPPLE-1', 'outside-change-not-regression')), v1(fix('SWEEP-1'))]);
    assert.equal(decide(history).event, 'APPROVE');
    assert.deepEqual(decide(history, 'acme-review-bot', { policy: { policy: 'clean', layer: 'repository' } }).approval.reasons, ['findings', 'grade', 'worst-case']);
  });

  it('never approves a continued run, which it decides from the run before its continuation', () => {
    const before = approvable();
    const continued = before.clone().add('fix.pinned', pin());
    const { event, approval, reads } = decide(continued, 'acme-review-bot', {}, before.fold());
    assert.deepEqual([event, approval.reasons, reads], ['COMMENT', ['continued'], 0]);
  });

  it('ignores a reason to look that holds, which weighs on nothing it evaluates', () => {
    const looked = approvable(assessorAnswers({ grade: 'low', worstCase: 'low', unconfirmed: [], publicInterface: { holds: true, what: 'parse() can now return null.', files: ['src/a.ts'] } }));
    assert.equal(decide(looked).event, 'APPROVE');
  });
});

// R15, TD6 of what a review asks.
describe('the findings a setting leaves, in the approval decision', () => {
  /** A fix of `id` with the origin `value`, as the decider decides it. */
  const existingFix = (id: string, value = 'existing'): Decided => ({ ...(fix(id) as object), origin: originOfValue(value), match: null }) as unknown as Decided;
  const ranking = [ranked('RIPPLE-1', 'major'), ranked('NOTE-1', 'minor'), ranked('NEW-1', 'major')];
  const decided = [existingFix('RIPPLE-1'), existingFix('NOTE-1'), existingFix('NEW-1', 'introduced')];
  const review = (change: Parameters<typeof demandStateOf>[0] = {}): LedgerInputs['review'] => ({ ...demandStateOf({ decisions: decided, ranking, responses: { major: 'follow-up', minor: 'leave', layer: 'operator' }, ...change }) }) as LedgerInputs['review'];
  const entry = (finding: string, severity: string, value: string, source = 'decider') => ({ finding, setting: `findings.existing.${severity}`, value, layer: 'operator', source });

  it('names each finding a setting leaves, of a severity the policy weighs, with the setting, its value, its layer and who recorded the origin', () => {
    assert.deepEqual(ledgerConditions(inputs({ review: review() })).findings, { holds: false, findings: ['NEW-1'], answers: [], left: [entry('RIPPLE-1', 'major', 'follow-up'), entry('NOTE-1', 'minor', 'leave')] });
    assert.deepEqual(ledgerConditions(inputs({ policy: 'minor-ok', review: review() })).findings?.left, [entry('RIPPLE-1', 'major', 'follow-up')], 'minor-ok does not weigh a minor finding');
    const judged = review({ personOrigins: { 'NEW-1': { id: 'NEW-1', value: 'existing', note: null, at: '2026-12-06T00:00:00.000Z' } } });
    assert.deepEqual(ledgerConditions(inputs({ review: judged })).findings, { holds: true, findings: [], answers: [], left: [entry('RIPPLE-1', 'major', 'follow-up'), entry('NOTE-1', 'minor', 'leave'), entry('NEW-1', 'major', 'follow-up', 'person')] });
  });

  it('gives an empty list in a run that records the responses and leaves no finding, and no list in a run that does not record them', () => {
    assert.deepEqual(ledgerConditions(inputs({ review: review({ responses: {} }) })).findings?.left, []);
    assert.equal('left' in ledgerConditions(inputs({ review: review({ responses: null }) })).findings!, false);
  });

  it('approves a run whose only finding to fix a setting leaves, and publish.prepared@3 records the decision; an earlier judgment gives the source carried', () => {
    const existing: Record<string, unknown>[] = originDecisions.map((decision) => ({ ...decision, origin: originOfValue('existing') }));
    const decide = (history: History) => {
      const run = history.fold();
      const outcome = approvalOf({ reviewed: run, run, policy: { policy: 'clean', layer: 'repository' }, author: 'octo-author', readAccount: () => 'acme-review-bot' });
      assert.equal(publishPreparedV3.safeParse({ ...publication(1), event: outcome.event, approval: outcome.approval }).success, true);
      return outcome;
    };
    const decider = decide(respondingPullRequest({ major: 'follow-up' }, existing));
    assert.equal(decider.event, 'APPROVE');
    assert.deepEqual(decider.approval.conditions.findings, { holds: true, findings: [], answers: [], left: [{ finding: 'RIPPLE-1', setting: 'findings.existing.major', value: 'follow-up', layer: 'repository', source: 'decider' }] });
    const introduced = existing.map((decision) => (decision.id === 'RIPPLE-1' ? { ...decision, origin: originOfValue('introduced') } : decision));
    const carried = decide(withCarried(respondingPullRequest({ major: 'follow-up' }, introduced), [carriedEntry('run-0', 'RIPPLE-1', 'existing')], { 'RIPPLE-1': { run: 'run-0', finding: 'RIPPLE-1', reason: 'the same read of the null' } }));
    assert.deepEqual([carried.event, (carried.approval.conditions.findings as { left: { source: string }[] }).left.map((given) => given.source)], ['APPROVE', ['carried']]);
  });
});

// R2, R3, Table 2 of a policy that approves with any worst case.
describe('the approval decision of a policy that approves with any worst case', () => {
  /** The decisions of a run that leaves each of its two findings as outside the change, each `existing`. */
  const leftExisting: Record<string, unknown>[] = leftAlone.map((decision) => ({ ...decision, settled: [], origin: originOfValue('existing') }));

  /** The approval decision of a run at review.configured@23 with `policy`, assessed `grade` at worst `worstCase`, or graded by a person, which publish.prepared@4 records. */
  const decide = (policy: 'clean' | 'minor-ok' | 'minor-ok-any-worst-case', grade: RiskGrade, worstCase: RiskGrade, person: RiskGrade | null = null) => {
    const assessed = worstCaseLimitsPullRequest(policy, assessorAnswers({ grade, worstCase, ...(grade === worstCase ? { unconfirmed: [] } : {}) }), leftExisting);
    const run = (person === null ? assessed : assessed.add('risk.graded', { grade: person, note: null })).fold();
    const outcome = approvalOf({ reviewed: run, run, policy: { policy, layer: 'repository' }, author: 'octo-author', readAccount: () => 'acme-review-bot' });
    const parsed = publishPreparedV4.safeParse({ ...publication(1), event: outcome.event, approval: outcome.approval });
    assert.ok(parsed.success, parsed.success ? '' : parsed.error.message);
    return outcome;
  };

  it('gives the conditions on the risk of each row of Table 2 for each approving value, and their reasons', () => {
    // Grade, worst case, and the reasons of clean, minor-ok and minor-ok-any-worst-case; no reason is an approval.
    const rows: [RiskGrade, RiskGrade, string[], string[], string[]][] = [
      ['low', 'low', [], [], []],
      ['low', 'medium', ['worst-case'], [], []],
      ['low', 'high', ['worst-case'], ['worst-case'], []],
      ['medium', 'medium', ['grade', 'worst-case'], [], []],
      ['medium', 'high', ['grade', 'worst-case'], ['worst-case'], []],
      ['high', 'high', ['grade', 'worst-case'], ['grade', 'worst-case'], ['grade']],
    ];
    const limits = { clean: ['low', 'low'], 'minor-ok': ['medium', 'medium'], 'minor-ok-any-worst-case': ['medium', 'high'] } as const;
    for (const [grade, worstCase, ...reasons] of rows) {
      for (const [index, policy] of (['clean', 'minor-ok', 'minor-ok-any-worst-case'] as const).entries()) {
        const expected = reasons[index]!;
        const { event, approval } = decide(policy, grade, worstCase);
        const label = `${policy} ${grade} ${worstCase}`;
        assert.equal(event, expected.length === 0 ? 'APPROVE' : 'COMMENT', label);
        assert.deepEqual(approval.reasons, expected, label);
        assert.deepEqual(approval.conditions.grade, { holds: !expected.includes('grade'), grade, limit: limits[policy][0] }, label);
        assert.deepEqual(approval.conditions['worst-case'], { holds: !expected.includes('worst-case'), worstCase, limit: limits[policy][1] }, label);
      }
    }
  });

  it("uses a person's grade for both grades: high prevents the approval of minor-ok-any-worst-case, and medium permits it", () => {
    const high = decide('minor-ok-any-worst-case', 'medium', 'high', 'high');
    assert.deepEqual([high.event, high.approval.reasons], ['COMMENT', ['grade']]);
    assert.deepEqual(high.approval.conditions['worst-case'], { holds: true, worstCase: 'high', limit: 'high', assessor: 'high' });
    const medium = decide('minor-ok-any-worst-case', 'low', 'low', 'medium');
    assert.deepEqual([medium.event, medium.approval.reasons], ['APPROVE', []]);
    assert.deepEqual([medium.approval.conditions.grade, medium.approval.conditions['worst-case']], [{ holds: true, grade: 'medium', limit: 'medium', assessor: 'low' }, { holds: true, worstCase: 'medium', limit: 'high', assessor: 'low' }]);
  });
});
