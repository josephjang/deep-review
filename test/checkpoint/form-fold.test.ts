import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InvalidHistoryError } from '../../src/checkpoint/errors.ts';
import { publishPreparedV5, publishPreparedV6, reviewConfiguredV26, reviewConfiguredV27 } from '../../src/checkpoint/events.ts';
import { preparedVersion, recordedMinorOf } from '../../src/checkpoint/publish-fold.ts';
import { recordedFormOf } from '../../src/checkpoint/settings-state.ts';
import { settingsRecordVersion } from '../../src/config/record.ts';
import { findingPlaces, placeReasons, publishForms } from '../../src/review/vocabulary.ts';
import {
  askDecision,
  assessorAnswers,
  formPullRequest,
  minorPullRequest,
  originDecisions,
  originOfValue,
  ownersConfigured,
  publication,
  withForm,
  withOwners,
  type History,
  type MinorSettings,
} from '../helpers/review-history.ts';

const refuses = (history: History, pattern: RegExp): void => {
  assert.throws(() => history.fold(), (error: unknown) => error instanceof InvalidHistoryError && pattern.test(error.message), pattern.source);
};

/** The 2 limits of each approving value (Table 1 of the design of a policy that approves with any worst case). */
const limits = {
  clean: { grade: 'low', worstCase: 'low' },
  'minor-ok': { grade: 'medium', worstCase: 'medium' },
  'minor-ok-any-worst-case': { grade: 'medium', worstCase: 'high' },
} as const;
type Approving = keyof typeof limits;

/** The approval decision of a run of `policy` that approves with `grade` and `worstCase`, as version 3 of the decision records it. */
const approving = (policy: Approving = 'clean', grade = 'low', worstCase = 'low'): Record<string, unknown> => ({
  policy,
  layer: 'repository',
  author: 'octo-author',
  conditions: {
    findings: { holds: true, findings: [], answers: [], left: [] },
    graded: { holds: true, source: 'assessor' },
    grade: { holds: true, grade, limit: limits[policy].grade },
    'worst-case': { holds: true, worstCase, limit: limits[policy].worstCase },
    'policy-file': { holds: true },
    continuation: { holds: true },
    refusal: { holds: true },
    account: { holds: true, login: 'acme-review-bot' },
    author: { holds: true },
  },
  reasons: [],
});

/** The decision of `clean` that comments because RIPPLE-1 prevents the approval. */
const commenting = (): Record<string, unknown> => {
  const approval = approving();
  return { ...approval, conditions: { ...(approval.conditions as object), findings: { holds: false, findings: ['RIPPLE-1'], answers: [], left: [] }, account: null, author: null }, reasons: ['findings'] };
};

type Place = readonly [finding: string, place: string, reason: string];

/** A publication in `form` that comments, each finding at its place as `places` gives it. */
const placed = (form: string, places: readonly Place[]): Record<string, unknown> =>
  publication(1, { form, places: places.map(([finding, place, reason]) => ({ finding, place, reason })), event: 'COMMENT', approval: commenting() });

/** A publication with no form, as versions 4 and 5 hold it. */
const withoutForm = (places: readonly Place[]): Record<string, unknown> => Object.fromEntries(Object.entries(placed('report', places)).filter(([name]) => name !== 'form'));

/** RIPPLE-1, minor and CONFIRMED, to fix, and SWEEP-1, minor and never verified, asked. */
const fixAndAsk: readonly Record<string, unknown>[] = [originDecisions[0]!, { ...askDecision('SWEEP-1', false), settled: [], origin: originOfValue('existing') }];

const lineAndBody: readonly Place[] = [['RIPPLE-1', 'line', 'on-the-diff'], ['SWEEP-1', 'body', 'no-place']];

// R1, R19, TD1 of the review that gives requests.
describe('review.configured@27', () => {
  it('records the form of the review at version 14 of the record, which recordedFormOf reads with its layer, and a run at version 26 or with no pull request records none', () => {
    for (const form of publishForms) {
      const run = formPullRequest(form, { all: 'listed' }, fixAndAsk).review();
      assert.equal(settingsRecordVersion(run.configuration), 14);
      assert.deepEqual(recordedFormOf(run), { value: form, layer: 'repository' });
      assert.deepEqual(recordedMinorOf(run)?.fix, { value: 'listed', layer: 'repository', general: true }, 'the settings of the minor findings stay readable');
      assert.equal(run.worstCaseLimits, true, 'the state has the 2 limits of each policy, as at version 26');
    }
    const older = withOwners(minorPullRequest({}, fixAndAsk), []).review();
    assert.equal(recordedFormOf(older), null);
    assert.equal(settingsRecordVersion(older.configuration), 13);
    assert.equal(recordedFormOf(ownersConfigured(undefined, [], false).review()), null, 'a run with no pull request has no value');
  });

  it('is version 26 with the form of the review: each takes only its own record, and version 27 needs a pull request and a read-only run', () => {
    const event = formPullRequest('report').events.find((entry) => entry.kind === 'review.configured')!;
    assert.equal(reviewConfiguredV27.safeParse(event.payload).success, true);
    assert.equal(reviewConfiguredV26.safeParse(event.payload).success, false);
    const before = withOwners(minorPullRequest(), []).events.find((entry) => entry.kind === 'review.configured')!;
    assert.equal(reviewConfiguredV26.safeParse(before.payload).success, true);
    assert.equal(reviewConfiguredV27.safeParse(before.payload).success, false);
  });

  it('gives a run of a pull request the phase related exactly as version 26 does', () => {
    for (const owners of [['github.com/acme'], []]) {
      const before = ownersConfigured(owners).review();
      const after = withForm(ownersConfigured(owners)).review();
      assert.equal(after.phases.related.status, before.phases.related.status);
      assert.deepEqual(after.related, before.related);
    }
  });
});

// R17, TD2 of the review that gives requests.
describe('the versions of publish.prepared around the form of the review', () => {
  it('prepares version 6 exactly in a run that records a form (preparedVersion)', () => {
    const payload = placed('report', lineAndBody) as never;
    for (const form of publishForms) assert.equal(preparedVersion(formPullRequest(form).review(), payload), 6, form);
    assert.equal(preparedVersion(withOwners(minorPullRequest(), []).review(), payload), 5);
  });

  it('refuses version 5 in a run at version 27, and version 6 in a run at version 26', () => {
    refuses(formPullRequest('report', {}, fixAndAsk).add('publish.prepared', withoutForm(lineAndBody), 5), /prepares a publication at version 5 in a run configured at review\.configured@27, which prepares them at version 6/);
    refuses(withOwners(minorPullRequest({}, fixAndAsk), []).add('publish.prepared', placed('report', lineAndBody), 6), /prepares a publication at version 6 in a run not configured at review\.configured@27, which prepares them at version 5 or lower/);
    assert.equal(withOwners(minorPullRequest({}, fixAndAsk), []).add('publish.prepared', withoutForm(lineAndBody), 5).fold().publications.length, 1, 'a run at version 26 keeps version 5');
  });

  it('accepts the form the run recorded and refuses the other one', () => {
    const [prepared] = formPullRequest('report', {}, fixAndAsk).add('publish.prepared', placed('report', lineAndBody), 6).fold().publications;
    assert.equal(prepared !== undefined && 'form' in prepared.prepared ? prepared.prepared.form : null, 'report');
    refuses(formPullRequest('report', {}, fixAndAsk).add('publish.prepared', placed('requests', lineAndBody), 6), /prepares a publication in the form requests, but the run recorded publish\.form = report/);
    refuses(formPullRequest('requests', {}, fixAndAsk).add('publish.prepared', placed('report', lineAndBody), 6), /prepares a publication in the form report, but the run recorded publish\.form = requests/);
  });

  it('takes in the form report each pair of a place and a reason that version 5 takes, and in the form requests also not-in-the-review with left', () => {
    for (const place of findingPlaces) {
      for (const reason of placeReasons) {
        const older = publishPreparedV5.safeParse(withoutForm([['RIPPLE-1', place, reason]])).success;
        assert.equal(publishPreparedV6.safeParse(placed('report', [['RIPPLE-1', place, reason]])).success, older, `report ${place} ${reason}`);
        assert.equal(publishPreparedV6.safeParse(placed('requests', [['RIPPLE-1', place, reason]])).success, older || (place === 'not-in-the-review' && reason === 'left'), `requests ${place} ${reason}`);
      }
    }
    for (const form of publishForms) assert.equal(publishPreparedV6.safeParse(placed(form, [['RIPPLE-1', 'body', 'no-place'], ['RIPPLE-1', 'line', 'on-the-diff']])).success, false, `${form}: each finding has one place`);
    assert.equal(publishPreparedV6.safeParse(withoutForm(lineAndBody)).success, false, 'the publication names its form');
    assert.equal(publishPreparedV6.safeParse(placed('short', lineAndBody)).success, false);
  });

  it('holds a publication in the form report to the rules of version 5 about the minor findings', () => {
    const at = (ripple: string): readonly Place[] => [['RIPPLE-1', ripple, 'on-the-diff'], ['SWEEP-1', 'body', 'no-place']];
    const run = (minor: MinorSettings): History => formPullRequest('report', minor, fixAndAsk);
    refuses(run({}).add('publish.prepared', placed('report', at('minor-list')), 6), /gives RIPPLE-1 the place minor-list, but the run recorded publish\.minor\.fix = individual/);
    refuses(run({ fix: 'listed' }).add('publish.prepared', placed('report', at('not-in-the-review')), 6), /gives RIPPLE-1 the place not-in-the-review, but the run recorded publish\.minor\.fix = listed/);
    assert.equal(run({ fix: 'counted' }).add('publish.prepared', placed('report', at('not-in-the-review')), 6).fold().publications.length, 1);
    refuses(formPullRequest('report', { all: 'counted' }).add('publish.prepared', placed('report', [['RIPPLE-1', 'line', 'on-the-diff'], ['SWEEP-1', 'not-in-the-review', 'outside-the-diff']]), 6), /gives SWEEP-1 the place not-in-the-review, but its decision is leave, not fix or ask/);
  });
});

// R9 of the minor findings in the posted review, which version 6 keeps.
describe('the approval of publish.prepared@6', () => {
  /** A run at version 27 that records `policy`, assessed as `assess` records it, whose findings are left alone. */
  const approvingRun = (policy: Approving, assess: (history: History) => History): History => {
    const leftAlone = originDecisions.map((decision) => ({ ...decision, decision: 'leave', grounds: 'the line is outside the change, which neither caused nor worsened it', fix: null, leave: { reason: 'outside-change-not-regression', supersededBy: null }, ask: null, departure: null, origin: originOfValue('existing') }));
    return formPullRequest('report', {}, leftAlone, policy, assess);
  };
  const approval = (approved: Record<string, unknown>): Record<string, unknown> => publication(1, { form: 'report', places: [{ finding: 'RIPPLE-1', place: 'body', reason: 'left' }, { finding: 'SWEEP-1', place: 'body', reason: 'left' }], event: 'APPROVE', approval: approved });

  for (const policy of ['clean', 'minor-ok', 'minor-ok-any-worst-case'] as const) {
    it(`accepts an approval of ${policy} within the 2 limits of approvalLimitsV2, and refuses one whose grade or worst case is above them`, () => {
      const { grade, worstCase } = limits[policy];
      const assessed = (graded: string, worst: string) => assessorAnswers(graded === worst ? { grade: graded, worstCase: worst, unconfirmed: [] } : { grade: graded, worstCase: worst });
      assert.equal(approvingRun(policy, assessed(grade, worstCase)).add('publish.prepared', approval(approving(policy, grade, worstCase)), 6).fold().publications.length, 1, policy);
      const above = { low: 'medium', medium: 'high', high: 'high' } as const;
      if (worstCase !== 'high') refuses(approvingRun(policy, assessed(grade, above[worstCase])).add('publish.prepared', approval(approving(policy, grade, worstCase)), 6), new RegExp(`approves a change whose worst case, ${above[worstCase]}, is above the limit of ${policy}, ${worstCase}`));
      if (grade === 'low') refuses(approvingRun(policy, assessed('medium', 'medium')).add('publish.prepared', approval(approving(policy, grade, worstCase)), 6), new RegExp(`approves a change whose grade of the risk, medium, is above the limit of ${policy}, low`));
      refuses(approvingRun(policy, assessed('high', 'high')).add('publish.prepared', approval(approving(policy, grade, worstCase)), 6), /approves a change whose grade of the risk is high/);
    });
  }
});
