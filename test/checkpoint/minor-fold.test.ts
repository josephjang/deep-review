import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InvalidHistoryError } from '../../src/checkpoint/errors.ts';
import { publishPreparedV4, publishPreparedV5, reviewConfiguredV23, reviewConfiguredV24 } from '../../src/checkpoint/events.ts';
import { preparedVersion, recordedMinorOf } from '../../src/checkpoint/publish-fold.ts';
import type { ReviewState } from '../../src/checkpoint/review-fold.ts';
import { recordedSetting } from '../../src/checkpoint/settings-state.ts';
import { settingsRecordVersion } from '../../src/config/record.ts';
import { generalThatGave, type Layer } from '../../src/config/settings.ts';
import { findingPlaces, placeReasons } from '../../src/review/vocabulary.ts';
import {
  askDecision,
  assessorAnswers,
  departure,
  History,
  lowRisk,
  minorPullRequest,
  originDecisions,
  originOfValue,
  publication,
  unconfirmedFact,
  withSeverity,
  worstCaseLimitsPullRequest,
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

/** The approval decision of a run of `policy` that approves with `grade` and `worstCase`, as version 3 of the decision records it, with `change` over it. */
const approving = (policy: Approving = 'clean', grade = 'low', worstCase = 'low', change: Record<string, unknown> = {}): Record<string, unknown> => ({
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
  ...change,
});

/** The decision of `clean` that comments because RIPPLE-1 prevents the approval. */
const commenting = (): Record<string, unknown> => {
  const approval = approving();
  return { ...approval, conditions: { ...(approval.conditions as object), findings: { holds: false, findings: ['RIPPLE-1'], answers: [], left: [] }, account: null, author: null }, reasons: ['findings'] };
};

/** A publication that comments, each finding at its place as `places` gives it. */
const placed = (places: readonly (readonly [finding: string, place: string, reason: string])[]): Record<string, unknown> =>
  publication(1, { places: places.map(([finding, place, reason]) => ({ finding, place, reason })), event: 'COMMENT', approval: commenting() });

/** SWEEP-1 decided as a question, with the origin a decision of version 3 has. */
const sweepAsked = { ...askDecision('SWEEP-1', false), settled: [], origin: originOfValue('existing') };

/** RIPPLE-1, minor and CONFIRMED, to fix, and SWEEP-1, minor and never verified, asked. */
const fixAndAsk: readonly Record<string, unknown>[] = [originDecisions[0]!, sweepAsked];

/** The run with `minor`, decided as `decided` says. */
const run = (minor: MinorSettings, decided: readonly Record<string, unknown>[] = fixAndAsk): History => minorPullRequest(minor, decided);

/** The same history with the verdict of `id` changed to PLAUSIBLE, with the fact the verifier could not confirm. */
function withPlausible(history: History, id: string): History {
  const result = new History();
  for (const event of history.events) {
    const payload = event.payload as Record<string, unknown> & { readonly verdicts?: readonly Record<string, unknown>[] };
    const verdicts = event.kind === 'verdicts.recorded' ? payload.verdicts!.map((verdict) => (verdict.id === id ? { ...verdict, verdict: 'PLAUSIBLE', unconfirmed: unconfirmedFact } : verdict)) : undefined;
    result.add(event.kind, verdicts === undefined ? payload : { ...payload, verdicts }, event.version);
  }
  return result;
}

const posted = (comments: readonly unknown[] = []): Record<string, unknown> => ({ marker: 'deep-review publication run-1 1', review: { id: 7, url: 'https://github.com/octo/parse/pull/42#pullrequestreview-7' }, comments, state: 'COMMENTED', account: 'acme-review-bot' });

// R1, R12, TD5 of the minor findings in the posted review.
describe('review.configured@24', () => {
  it('records the 3 settings of the minor findings at version 11 of the record, which recordedMinorOf reads with their layers, and a run at version 23 records none', () => {
    const newer = run({ all: 'listed', fix: 'counted' }).review();
    assert.equal(settingsRecordVersion(newer.configuration), 11);
    assert.deepEqual(recordedMinorOf(newer), { fix: { value: 'counted', layer: 'repository', general: false }, ask: { value: 'listed', layer: 'repository', general: true } });
    assert.deepEqual(recordedMinorOf(run({}).review()), { fix: { value: 'individual', layer: 'default', general: false }, ask: { value: 'individual', layer: 'default', general: false } });
    assert.equal(newer.worstCaseLimits, true, 'the state has the 2 limits of each policy, as at version 23');
    const older = worstCaseLimitsPullRequest('clean', lowRisk, fixAndAsk).review();
    assert.equal(recordedMinorOf(older), null);
    assert.equal(settingsRecordVersion(older.configuration), 9, 'version 10 of the record has the names of version 9');
  });

  it('says the general setting gave a recorded value only with its layer and its value, as generalThatGave says of the same record', () => {
    const review = run({ all: 'listed' }).review();
    const recorded = review.configuration.settings!;
    const withFix = (value: string, layer: string, general: unknown = 'listed', generalLayer = 'repository'): ReviewState => ({
      ...review,
      configuration: {
        ...review.configuration,
        settings: { ...recorded, values: { ...recorded.values, 'publish.minor.all': general, 'publish.minor.fix': value }, layers: { ...recorded.layers, 'publish.minor.all': generalLayer, 'publish.minor.fix': layer } } as typeof recorded,
      },
    });
    const cases = [
      { state: withFix('listed', 'repository'), general: true, why: 'the same layer and the same value' },
      { state: withFix('listed', 'flag'), general: false, why: 'another layer' },
      { state: withFix('counted', 'repository'), general: false, why: 'another value' },
      { state: withFix('individual', 'default', null, 'default'), general: false, why: 'no value of the general setting' },
    ];
    for (const { state, general, why } of cases) {
      assert.equal(recordedMinorOf(state)!.fix.general, general, why);
      assert.equal(generalThatGave('publish.minor.fix', (name) => recordedSetting(state.configuration, name) as { value: unknown; layer: Layer } | undefined) !== null, general, `generalThatGave: ${why}`);
    }
  });

  it('takes the settings of the minor findings only at version 24, whose record of the settings takes them, and refuses a value of none of the 3', () => {
    const event = run({ all: 'counted' }).events.find((entry) => entry.kind === 'review.configured')!;
    assert.equal(reviewConfiguredV24.safeParse(event.payload).success, true);
    assert.equal(reviewConfiguredV23.safeParse(event.payload).success, false);
    const payload = event.payload as { settings: { values: Record<string, unknown>; layers: Record<string, unknown> } };
    const withValue = (name: string, value: unknown, layer = 'repository'): boolean => reviewConfiguredV24.safeParse({ ...payload, settings: { ...payload.settings, values: { ...payload.settings.values, [name]: value }, layers: { ...payload.settings.layers, [name]: layer } } }).success;
    for (const name of ['publish.minor.fix', 'publish.minor.ask']) {
      assert.equal(withValue(name, 'all'), false, name);
      assert.equal(withValue(name, null), false, `${name} always has a value`);
    }
    assert.equal(withValue('publish.minor.all', 'none'), false);
    assert.equal(withValue('publish.minor.all', null, 'default'), true, 'the general setting has no default value');
    assert.equal(withValue('publish.minor.all', null, 'repository'), false, 'a layer above the default gives a value');
    assert.equal(withValue('publish.minor.all', 'listed', 'default'), false, 'the default gives no value');
  });
});

// R10, TD2, TD5 of the minor findings in the posted review.
describe('the places of publish.prepared@5', () => {
  it('accepts each pair of a place and a reason of Table 2, and refuses each other pair, and a finding with 2 places', () => {
    const accepted = (place: string, reason: string): boolean => (place === 'line' ? reason === 'on-the-diff' : place === 'body' ? reason !== 'on-the-diff' : reason !== 'left');
    for (const place of findingPlaces) {
      for (const reason of placeReasons) assert.equal(publishPreparedV5.safeParse(placed([['RIPPLE-1', place, reason]])).success, accepted(place, reason), `${place} ${reason}`);
    }
    assert.equal(publishPreparedV5.safeParse(placed([['RIPPLE-1', 'minor-list', 'on-the-diff'], ['RIPPLE-1', 'line', 'on-the-diff']])).success, false, 'each finding has one place');
    assert.equal(publishPreparedV4.safeParse(placed([['RIPPLE-1', 'minor-list', 'on-the-diff']])).success, false, 'version 4 does not take the new places');
  });

  it('is the version publish prepares in a run at version 24, and no run at version 23 (preparedVersion)', () => {
    const payload = publication(1, { event: 'COMMENT', approval: commenting() }) as never;
    assert.equal(preparedVersion(run({}).review(), payload), 5);
    assert.equal(preparedVersion(worstCaseLimitsPullRequest('clean', lowRisk, fixAndAsk).review(), payload), 4);
  });

  it('is refused in a run at version 23, whose publications stay at version 4, and version 4 is refused in a run at version 24', () => {
    const places = placed([['RIPPLE-1', 'line', 'on-the-diff'], ['SWEEP-1', 'body', 'no-place']]);
    const older = worstCaseLimitsPullRequest('clean', lowRisk, fixAndAsk);
    refuses(older.clone().add('publish.prepared', places, 5), /prepares a publication at version 5 in a run not configured at review.configured@24 or @26, which prepares them at version 4 or lower/);
    assert.equal(older.clone().add('publish.prepared', places, 4).fold().publications.length, 1, 'a run at version 23 keeps version 4');
    refuses(run({}).add('publish.prepared', places, 4), /prepares a publication at version 4 in a run configured at review.configured@24 or @26, which prepares them at version 5/);
    assert.equal(run({}).add('publish.prepared', places, 5).add('publish.posted', posted([{ finding: 'RIPPLE-1', comment: { id: 11, url: 'https://github.com/octo/parse/pull/42#discussion_r11' } }]), 2).fold().publications.at(-1)?.status, 'posted');
  });

  it('records the places placeFindings computes from each value: a minor fix and a minor question in the list, and a minor fix that counted leaves out', () => {
    const places = (fix: string, ask: string): Record<string, unknown> => placed([['RIPPLE-1', fix, 'on-the-diff'], ['SWEEP-1', ask, 'no-place']]);
    assert.equal(run({ all: 'listed' }).add('publish.prepared', places('minor-list', 'minor-list'), 5).fold().publications.length, 1);
    assert.equal(run({ fix: 'counted', ask: 'counted' }).add('publish.prepared', places('not-in-the-review', 'not-in-the-review'), 5).fold().publications.length, 1);
    assert.equal(run({ fix: 'counted', ask: 'listed' }).add('publish.prepared', places('minor-list', 'minor-list'), 5).fold().publications.length, 1, 'counted lists a fix the review does not leave out');
    assert.equal(run({ fix: 'listed' }).add('publish.prepared', places('minor-list', 'body'), 5).fold().publications.length, 1);
  });
});

// R10, TD4 of the minor findings in the posted review: the second check.
describe('the second check of the places of a minor finding', () => {
  /** A publication of the run that places RIPPLE-1 as `ripple` gives and SWEEP-1 in the body. */
  const rippleAt = (ripple: string, sweep: readonly [place: string, reason: string] = ['body', 'no-place']): Record<string, unknown> =>
    placed([['RIPPLE-1', ripple, 'on-the-diff'], ['SWEEP-1', ...sweep]]);

  it('refuses the place minor-list for a minor fix or a minor question in a run with individual for its decision', () => {
    refuses(run({ ask: 'listed' }).add('publish.prepared', rippleAt('minor-list'), 5), /gives RIPPLE-1 the place minor-list, but the run recorded publish\.minor\.fix = individual/);
    refuses(run({ fix: 'listed' }).add('publish.prepared', rippleAt('line', ['minor-list', 'no-place']), 5), /gives SWEEP-1 the place minor-list, but the run recorded publish\.minor\.ask = individual/);
  });

  it('refuses the place not-in-the-review for a minor fix in a run with listed or individual for the fixes, and for a minor question with listed for the questions', () => {
    refuses(run({ fix: 'listed' }).add('publish.prepared', rippleAt('not-in-the-review'), 5), /gives RIPPLE-1 the place not-in-the-review, but the run recorded publish\.minor\.fix = listed/);
    refuses(run({ ask: 'counted' }).add('publish.prepared', rippleAt('not-in-the-review', ['not-in-the-review', 'no-place']), 5), /gives RIPPLE-1 the place not-in-the-review, but the run recorded publish\.minor\.fix = individual/);
    refuses(run({ fix: 'counted', ask: 'listed' }).add('publish.prepared', rippleAt('not-in-the-review', ['not-in-the-review', 'no-place']), 5), /gives SWEEP-1 the place not-in-the-review, but the run recorded publish\.minor\.ask = listed/);
  });

  it('refuses a new place for a minor finding the decider left, and minor-list for a major fix', () => {
    refuses(run({ all: 'counted' }, originDecisions).add('publish.prepared', rippleAt('line', ['minor-list', 'outside-the-diff']), 5), /gives SWEEP-1 the place minor-list, but its decision is leave, not fix or ask/);
    const major = withSeverity(run({ all: 'listed' }), 'RIPPLE-1', 'major');
    refuses(major.add('publish.prepared', rippleAt('minor-list'), 5), /gives RIPPLE-1, a major finding, the place minor-list, which only a minor finding takes/);
  });

  it('refuses the place not-in-the-review for a minor fix with a departure, or on a verdict that is not CONFIRMED', () => {
    refuses(run({ fix: 'counted' }, [{ ...originDecisions[0]!, departure }, sweepAsked]).add('publish.prepared', rippleAt('not-in-the-review'), 5), /leaves RIPPLE-1 out of the review, but its fix departs from a written rule/);
    refuses(withPlausible(run({ fix: 'counted' }), 'RIPPLE-1').add('publish.prepared', rippleAt('not-in-the-review'), 5), /leaves RIPPLE-1 out of the review, but its verdict is not CONFIRMED/);
    const sweepFixed = [originDecisions[0]!, { ...originDecisions[1]!, decision: 'fix', fix: originDecisions[0]!.fix, leave: null }];
    refuses(run({ fix: 'counted' }, sweepFixed).add('publish.prepared', rippleAt('not-in-the-review', ['not-in-the-review', 'no-place']), 5), /leaves SWEEP-1 out of the review, but its verdict is not CONFIRMED/);
    assert.equal(run({ fix: 'counted' }, sweepFixed).add('publish.prepared', rippleAt('not-in-the-review', ['minor-list', 'no-place']), 5).fold().publications.length, 1, 'a fix no verifier examined stays in the list');
  });

  it('refuses a posted comment for a finding whose place is minor-list', () => {
    const history = run({ all: 'listed' }).add('publish.prepared', rippleAt('minor-list'), 5);
    refuses(history.add('publish.posted', posted([{ finding: 'RIPPLE-1', comment: { id: 11, url: 'https://github.com/octo/parse/pull/42#discussion_r11' } }]), 2), /matches a comment to RIPPLE-1, which the publication did not put on a line/);
  });
});

// R9 of the minor findings in the posted review.
describe('the approval of publish.prepared@5', () => {
  /** A run at version 24 with `minor` that records `policy`, assessed as `assess` records it, whose findings are left alone. */
  const approvingRun = (policy: Approving, assess: (history: History) => History, minor: MinorSettings = { all: 'counted' }): History => {
    const leftAlone = originDecisions.map((decision) => ({ ...decision, decision: 'leave', grounds: 'the line is outside the change, which neither caused nor worsened it', fix: null, leave: { reason: 'outside-change-not-regression', supersededBy: null }, ask: null, departure: null, origin: originOfValue('existing') }));
    return minorPullRequest(minor, leftAlone, policy, assess);
  };
  const approval = (approved: Record<string, unknown>): Record<string, unknown> => publication(1, { places: [{ finding: 'RIPPLE-1', place: 'body', reason: 'left' }, { finding: 'SWEEP-1', place: 'body', reason: 'left' }], event: 'APPROVE', approval: approved });

  for (const policy of ['clean', 'minor-ok', 'minor-ok-any-worst-case'] as const) {
    it(`accepts an approval of ${policy} within the 2 limits of approvalLimitsV2, and refuses one whose grade or worst case is above them`, () => {
      const { grade, worstCase } = limits[policy];
      // The assessor names a fact it could not confirm exactly when its worst case is above its grade.
      const assessed = (graded: string, worst: string) => assessorAnswers(graded === worst ? { grade: graded, worstCase: worst, unconfirmed: [] } : { grade: graded, worstCase: worst });
      const within = approvingRun(policy, assessed(grade, worstCase));
      assert.equal(within.add('publish.prepared', approval(approving(policy, grade, worstCase)), 5).fold().publications.length, 1, policy);
      const above = { low: 'medium', medium: 'high', high: 'high' } as const;
      if (worstCase !== 'high') refuses(approvingRun(policy, assessed(grade, above[worstCase])).add('publish.prepared', approval(approving(policy, grade, worstCase)), 5), new RegExp(`approves a change whose worst case, ${above[worstCase]}, is above the limit of ${policy}, ${worstCase}`));
      if (grade === 'low') refuses(approvingRun(policy, assessed('medium', 'medium')).add('publish.prepared', approval(approving(policy, grade, worstCase)), 5), new RegExp(`approves a change whose grade of the risk, medium, is above the limit of ${policy}, low`));
      refuses(approvingRun(policy, assessed('high', 'high')).add('publish.prepared', approval(approving(policy, grade, worstCase)), 5), /approves a change whose grade of the risk is high/);
    });
  }
});
