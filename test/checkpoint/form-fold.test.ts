import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InvalidHistoryError } from '../../src/checkpoint/errors.ts';
import { publishPreparedV5, publishPreparedV6, reviewConfiguredV26, reviewConfiguredV27 } from '../../src/checkpoint/events.ts';
import { preparedVersion, recordedMinorOf } from '../../src/checkpoint/publish-fold.ts';
import { recordedFormOf } from '../../src/checkpoint/settings-state.ts';
import { settingsRecordVersion } from '../../src/config/record.ts';
import { findingPlaces, placeReasons, publishForms, type PublishForm } from '../../src/review/vocabulary.ts';
import type { Responses } from '../helpers/demand.ts';
import {
  answer,
  approvingPullRequest,
  askDecision,
  assessedPullRequest,
  assessorAnswers,
  formPullRequest,
  lowRisk,
  minorPullRequest,
  originDecisions,
  originOfValue,
  ownersConfigured,
  pin,
  publication,
  respondingPullRequest,
  withForm,
  withMinorSettings,
  withOwners,
  withSeverity,
  worstCaseLimitsPullRequest,
  History,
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

// R13, TD3, TD6 of the review that gives requests.
describe('the version of explanation.recorded around the form of the review', () => {
  /** The history with its explanation recorded at `version` with the payload that `change` gives. */
  const explained = (history: History, version: number, change: (payload: Record<string, unknown>) => Record<string, unknown>): History => {
    const result = new History();
    for (const event of history.events) {
      const isExplanation = event.kind === 'explanation.recorded';
      result.add(event.kind, isExplanation ? change(event.payload as Record<string, unknown>) : event.payload, isExplanation ? version : event.version);
    }
    return result;
  };
  const withoutLanguage = ({ language: _language, ...payload }: Record<string, unknown>): Record<string, unknown> => payload;
  const failure = (finding: string): Record<string, unknown> => ({ part: 'short-finding', finding, field: 'title', rule: 'length' });

  it('is 6 in a run with requests and 5 in a run with report, and the fold refuses the other one', () => {
    assert.equal(formPullRequest('requests').fold().explanation?.version, 6);
    assert.equal(formPullRequest('report').fold().explanation?.version, 5);
    refuses(explained(formPullRequest('requests'), 5, withoutLanguage), /records an explanation at version 5, which a run configured at review\.configured@27 with publish\.form = requests records at version 6/);
    refuses(explained(formPullRequest('report'), 6, (payload) => ({ ...payload, language: [] })), /records an explanation at version 6, which a run configured at review\.configured@15 or later records at version 5/);
  });

  it('names only findings of the run in the failures of the language and in the dropped pieces', () => {
    const named = explained(formPullRequest('requests'), 6, (payload) => ({ ...payload, language: [failure('RIPPLE-1')] }));
    assert.deepEqual(named.fold().explanation?.language, [failure('RIPPLE-1')]);
    refuses(explained(formPullRequest('requests'), 6, (payload) => ({ ...payload, language: [failure('SCAN-9')] })), /explains SCAN-9, which is not a finding of the run/);
    refuses(explained(formPullRequest('requests'), 6, (payload) => ({ ...payload, dropped: [{ part: 'short-accepted', finding: 'SCAN-9', failures: ['f'] }] })), /explains SCAN-9, which is not a finding of the run/);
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
    refuses(formPullRequest('report', {}, fixAndAsk).add('publish.prepared', withoutForm(lineAndBody), 5), /prepares a publication at version 5 in a run whose configuration prepares them at version 6/);
    refuses(withOwners(minorPullRequest({}, fixAndAsk), []).add('publish.prepared', placed('report', lineAndBody), 6), /prepares a publication at version 6 in a run whose configuration prepares them at version 5/);
    assert.equal(withOwners(minorPullRequest({}, fixAndAsk), []).add('publish.prepared', withoutForm(lineAndBody), 5).fold().publications.length, 1, 'a run at version 26 keeps version 5');
  });

  it('takes in a run of each configuration the one version that it prepares, and refuses each other version', () => {
    const later = withoutForm(lineAndBody);
    const { conditions, ...approval } = commenting() as { conditions: Record<string, unknown> };
    const findings = Object.fromEntries(Object.entries(conditions.findings as object).filter(([name]) => name !== 'left'));
    const payloads = [publication(1), { ...later, approval: { ...approval, conditions: { ...conditions, findings } } }, later, later, later, placed('report', lineAndBody)];
    const runs: readonly (readonly [name: string, run: History, prepares: number])[] = [
      ['no policy', assessedPullRequest(lowRisk), 1],
      ['version 16', approvingPullRequest('clean', lowRisk), 2],
      ['version 18', respondingPullRequest(), 3],
      ['version 22', worstCaseLimitsPullRequest('clean', lowRisk, originDecisions, {}, 22), 3],
      ['version 23', worstCaseLimitsPullRequest('clean'), 4],
      ['version 24', minorPullRequest(), 5],
      ['version 26', withOwners(minorPullRequest(), []), 5],
      ['version 27', formPullRequest('report'), 6],
    ];
    for (const [name, run, prepares] of runs) {
      for (const [index, payload] of payloads.entries()) {
        const version = index + 1;
        const history = run.clone().add('publish.prepared', payload, version);
        if (version === prepares) assert.equal(history.fold().publications.length, 1, `${name} takes version ${String(version)}`);
        else assert.throws(() => history.fold(), (error: unknown) => error instanceof InvalidHistoryError && error.message.includes(`prepares a publication at version ${String(version)} in a run`), `${name} refuses version ${String(version)}`);
      }
    }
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

// R17 of the review that gives requests: "The second check of the ledger" of its design.
describe('the second check of the places in the form requests', () => {
  /** The decision to leave `id` for `reason`, with the choices it settled, as version 3 of the decisions records it. */
  const leaveOf = (id: string, reason: string, settled: readonly unknown[] = [], supersededBy: string | null = null, origin = 'existing'): Record<string, unknown> => ({
    id, decision: 'leave', grounds: 'the record gives the reason', fix: null, leave: { reason, supersededBy }, ask: null, departure: null, settled, origin: originOfValue(origin),
  });
  /** The decision to fix `id`, whose defect has `origin`. */
  const fixOf = (id: string, origin = 'introduced'): Record<string, unknown> => ({ ...originDecisions[0]!, id, origin: originOfValue(origin) });
  /** The question of `id`, whose first option keeps the code and whose second one edits it. */
  const askOf = (id: string, origin = 'introduced'): Record<string, unknown> => ({ ...askDecision(id, false), settled: [], origin: originOfValue(origin) });
  /** The choice that the stated intent of the change settled. */
  const intended = { for: [], choice: 'an empty input gives null', by: 'intent', source: 'the commit message' };

  /** A run at version 27 with the form requests, RIPPLE-1 critical and SWEEP-1 of `severity`, with `responses` and `minor`, decided as `decided` says. */
  const run = (decided: readonly Record<string, unknown>[], { responses = {}, minor = {}, severity = 'major', form = 'requests' }: { responses?: Responses; minor?: MinorSettings; severity?: string; form?: PublishForm } = {}): History =>
    withForm(withOwners(withMinorSettings(withSeverity(withSeverity(worstCaseLimitsPullRequest('clean', lowRisk, decided, responses), 'RIPPLE-1', 'critical'), 'SWEEP-1', severity), minor), []), form);
  /** The run with a publication that gives RIPPLE-1 and SWEEP-1 their place. */
  const publishing = (history: History, ripple: readonly [place: string, reason: string], sweep: readonly [place: string, reason: string] = ['line', 'on-the-diff']): History =>
    history.add('publish.prepared', placed('requests', [['RIPPLE-1', ...ripple], ['SWEEP-1', ...sweep]]), 6);
  const accepts = (history: History, why: string): void => {
    assert.equal(history.fold().publications.length, 1, why);
  };
  const out = ['not-in-the-review', 'left'] as const;
  const outOnDiff = ['not-in-the-review', 'on-the-diff'] as const;
  const inBody = ['body', 'left'] as const;
  const noFact = (id: string, severity: string, decision: string): RegExp => new RegExp(`leaves ${id}, a ${severity} finding with the decision ${decision}, out of the review, but no fact of the run permits it`);
  const judged = (history: History, id: string, value: string): History => history.add('origin.judged', { id, value, note: null });

  it('leaves out a finding that the decider left, of each severity and for each reason, unless a person said that the change made its defect', () => {
    for (const reason of ['outside-change-not-regression', 'settled', 'intended'] as const) {
      accepts(publishing(run([leaveOf('RIPPLE-1', reason, reason === 'settled' ? [{ ...intended, by: 'shape' }] : []), fixOf('SWEEP-1')]), out), reason);
    }
    accepts(publishing(run([leaveOf('RIPPLE-1', 'superseded', [], 'SWEEP-1', 'introduced'), fixOf('SWEEP-1')]), out), 'the review leaves out a finding that the fix of another finding removes');
    const outside = (): History => run([leaveOf('RIPPLE-1', 'outside-change-not-regression'), fixOf('SWEEP-1')]);
    for (const value of ['introduced', 'worsened'] as const) {
      refuses(publishing(judged(outside(), 'RIPPLE-1', value), out), noFact('RIPPLE-1', 'critical', 'leave'));
      accepts(publishing(judged(outside(), 'RIPPLE-1', value), inBody), `a finding that a person judged ${value} is in the body`);
    }
    accepts(publishing(judged(outside(), 'RIPPLE-1', 'existing'), out), 'an origin existing contradicts nothing');
    accepts(publishing(judged(run([leaveOf('RIPPLE-1', 'settled', [{ ...intended, by: 'shape' }]), fixOf('SWEEP-1')]), 'RIPPLE-1', 'introduced'), out), 'an origin contradicts only the reason outside-change-not-regression');
  });

  it('leaves out a finding that a recorded setting leaves, and refuses it with act, with a different origin, or after an answer', () => {
    const later = { critical: 'follow-up' } as const;
    const existingFix = [fixOf('RIPPLE-1', 'existing'), fixOf('SWEEP-1')];
    accepts(publishing(run(existingFix, { responses: later }), outOnDiff), 'the setting leaves the fix');
    refuses(publishing(run(existingFix), outOnDiff), noFact('RIPPLE-1', 'critical', 'fix'));
    refuses(publishing(run(existingFix, { responses: { major: 'follow-up' } }), outOnDiff), noFact('RIPPLE-1', 'critical', 'fix'));
    refuses(publishing(run([fixOf('RIPPLE-1', 'introduced'), fixOf('SWEEP-1')], { responses: later }), outOnDiff), noFact('RIPPLE-1', 'critical', 'fix'));
    refuses(publishing(judged(run(existingFix, { responses: later }), 'RIPPLE-1', 'worsened'), outOnDiff), noFact('RIPPLE-1', 'critical', 'fix'));
    accepts(publishing(judged(run([fixOf('RIPPLE-1', 'introduced'), fixOf('SWEEP-1')], { responses: later }), 'RIPPLE-1', 'existing'), outOnDiff), 'the origin of the person applies');
    const question = [askOf('RIPPLE-1', 'existing'), fixOf('SWEEP-1')];
    accepts(publishing(run(question, { responses: later }), outOnDiff), 'the setting leaves the question');
    refuses(publishing(run(question, { responses: later }).add('answer.recorded', answer('RIPPLE-1', 1)), outOnDiff), noFact('RIPPLE-1', 'critical', 'ask'));
  });

  it('refuses a fix that a setting leaves when it removes a superseded finding for which one of the 3 conditions is false', () => {
    const responses = { critical: 'follow-up', major: 'follow-up' } as const;
    const removing = (origin: string): Record<string, unknown>[] => [fixOf('RIPPLE-1', 'existing'), leaveOf('SWEEP-1', 'superseded', [], 'RIPPLE-1', origin)];
    accepts(publishing(run(removing('existing'), { responses }), outOnDiff, out), 'the setting leaves the 2 findings');
    refuses(publishing(run(removing('introduced'), { responses }), outOnDiff, out), noFact('RIPPLE-1', 'critical', 'fix'));
    refuses(publishing(run(removing('existing'), { responses: { critical: 'follow-up' } }), outOnDiff, out), noFact('RIPPLE-1', 'critical', 'fix'));
  });

  it('leaves out a question that a person answered with an option that keeps the code, and refuses it with an option that edits the code or with no answer', () => {
    const asked = (): History => run([askOf('RIPPLE-1'), fixOf('SWEEP-1')]);
    accepts(publishing(asked().add('answer.recorded', answer('RIPPLE-1', 0)), outOnDiff), 'the option keeps the code');
    refuses(publishing(asked().add('answer.recorded', answer('RIPPLE-1', 1)), outOnDiff), noFact('RIPPLE-1', 'critical', 'ask'));
    refuses(publishing(asked(), outOnDiff), noFact('RIPPLE-1', 'critical', 'ask'));
    refuses(publishing(asked().add('answer.recorded', answer('RIPPLE-1', 0)).add('answer.recorded', answer('RIPPLE-1', 1)), outOnDiff), noFact('RIPPLE-1', 'critical', 'ask'));
  });

  it('leaves out a minor finding by the rules of the value counted, and refuses a critical or major one', () => {
    const decided = [fixOf('RIPPLE-1'), askOf('SWEEP-1')];
    accepts(publishing(run(decided, { minor: { all: 'counted' }, severity: 'minor' }), ['line', 'on-the-diff'], outOnDiff), 'a minor question with counted');
    refuses(publishing(run(decided, { minor: { all: 'listed' }, severity: 'minor' }), ['line', 'on-the-diff'], outOnDiff), noFact('SWEEP-1', 'minor', 'ask'));
    refuses(publishing(run([fixOf('RIPPLE-1'), fixOf('SWEEP-1')], { minor: { all: 'counted' }, severity: 'minor' }), ['line', 'on-the-diff'], outOnDiff), noFact('SWEEP-1', 'minor', 'fix'));
    refuses(publishing(run(decided, { minor: { all: 'counted' } }), ['line', 'on-the-diff'], outOnDiff), noFact('SWEEP-1', 'major', 'ask'));
    accepts(publishing(run(decided, { minor: { all: 'listed' }, severity: 'minor' }), ['line', 'on-the-diff'], ['minor-list', 'on-the-diff']), 'the list takes a minor question with listed');
    refuses(publishing(run(decided, { severity: 'minor' }), ['line', 'on-the-diff'], ['minor-list', 'on-the-diff']), /gives SWEEP-1 the place minor-list, but the run recorded publish\.minor\.ask = individual/);
    refuses(publishing(run(decided, { minor: { all: 'listed' } }), ['line', 'on-the-diff'], ['minor-list', 'on-the-diff']), /gives SWEEP-1, a major finding, the place minor-list, which only a minor finding takes/);
  });

  it('refuses each place but the body for a critical or major finding that the stated intent of the change accepts (R9)', () => {
    const accepted = (by = 'intent'): readonly Record<string, unknown>[] => [leaveOf('RIPPLE-1', 'intended', [{ ...intended, by }], null, 'introduced'), leaveOf('SWEEP-1', 'intended', [intended], null, 'introduced')];
    accepts(publishing(run(accepted()), inBody, inBody), 'the 2 findings are in the body');
    for (const place of [out, ['line', 'on-the-diff']] as const) {
      refuses(publishing(run(accepted()), place, inBody), new RegExp(`gives RIPPLE-1 the place ${place[0]}, but it is a critical finding that the stated intent of the change accepts`));
      refuses(publishing(run(accepted()), inBody, place), new RegExp(`gives SWEEP-1 the place ${place[0]}, but it is a major finding that the stated intent of the change accepts`));
    }
    accepts(publishing(run(accepted(), { severity: 'minor' }), inBody, out), 'the review leaves out a minor one');
    accepts(publishing(run(accepted('contract')), out, inBody), 'a different step settled the choice');
    accepts(publishing(run([leaveOf('RIPPLE-1', 'superseded', [intended], 'SWEEP-1', 'introduced'), fixOf('SWEEP-1')]), out), 'a different reason, with a choice that the intent settled');
  });

  it('refuses a line and the list of the minor findings for a finding with the decision leave', () => {
    const decided = [fixOf('RIPPLE-1'), leaveOf('SWEEP-1', 'outside-change-not-regression')];
    for (const place of ['line', 'minor-list']) refuses(publishing(run(decided, { minor: { all: 'listed' }, severity: 'minor' }), ['line', 'on-the-diff'], [place, 'on-the-diff']), new RegExp(`gives SWEEP-1 the place ${place}, but its decision is leave`));
  });

  it('reads no answer and no origin in a run that went on into its fix pass, where only the decision, the setting and the severity count', () => {
    const outside = [leaveOf('RIPPLE-1', 'outside-change-not-regression'), fixOf('SWEEP-1')];
    accepts(publishing(judged(run(outside), 'RIPPLE-1', 'worsened').add('fix.pinned', pin()), out), 'an origin that a person can have recorded after the point that publish reads');
    accepts(publishing(run([askOf('RIPPLE-1'), fixOf('SWEEP-1')]).add('answer.recorded', answer('RIPPLE-1', 1)).add('fix.pinned', pin()), outOnDiff), 'a question, with the answer that applies now');
    accepts(publishing(run([fixOf('RIPPLE-1', 'introduced'), fixOf('SWEEP-1')], { responses: { critical: 'follow-up' } }).add('fix.pinned', pin()), outOnDiff), 'the setting alone');
    refuses(publishing(run([fixOf('RIPPLE-1'), fixOf('SWEEP-1')]).add('fix.pinned', pin()), outOnDiff), noFact('RIPPLE-1', 'critical', 'fix'));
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
