/**
 * What the events of `deep-review publish` say about a run, and the
 * reducers that fold them (R13, TD5 of the review on the pull request): each
 * publication in ledger order, prepared before its post, then posted or
 * dropped. The fold holds a run to one open publication at a time, on the
 * pull request and the head the run reviewed, and to at most one posted
 * review, so a run is posted at most once.
 */
import { publicationMarker } from '../review/markers.ts';
import type { MinorValue, Severity } from '../review/vocabulary.ts';
import { decisionOf, originOf, personOriginLifts, standingAnswer } from './answer-state.ts';
import { approvalLimitsV1, approvalLimitsV2, reviewVocabularyV16, type FoldedDecision, type PublishDropped, type PublishPosted, type PublishPostedV1, type PublishPostedV2, type PublishPrepared, type PublishPreparedV1, type PublishPreparedV2, type PublishPreparedV3, type PublishPreparedV4, type PublishPreparedV5, type PublishPreparedV6, type ScopeState } from './events.ts';
import type { DecodedEvent, Reducer, RunState } from './fold.ts';
import { invalid, requireRun, type ReviewState } from './review-fold.ts';
import { existingSettingNames, generalGave, recordedFormOf, recordedSetting, recordsResponses, type RecordedForm, type RecordedLayer } from './settings-state.ts';

/**
 * One publication of a run: prepared and not settled yet, which a stop
 * can leave so and the next `publish` settles by its marker; posted, with
 * the review and the comments GitHub made; or dropped, with the reason.
 */
export type Publication =
  | { readonly status: 'prepared'; readonly prepared: PublishPrepared }
  | { readonly status: 'posted'; readonly prepared: PublishPrepared; readonly posted: PublishPosted }
  | { readonly status: 'dropped'; readonly prepared: PublishPrepared; readonly dropped: PublishDropped };

/** The version of the events of a publication, which the version of its `publish.prepared` gives: version 2 records the decision of the approval (TD7 of the review that approves), and so does version 3, whose publication is posted at `publish.posted@2` too (TD6 of what a review asks). */
export const publicationVersion = (prepared: PublishPrepared): 1 | 2 => ('approval' in prepared ? 2 : 1);

/**
 * The version of the `publish.prepared` that records `prepared` in a run
 * of `review`: for an approval decision, 6 in a run that records the form
 * of its review, configured at `review.configured@27`, whose publication
 * names the form (R17, TD2 of the review that gives requests); 5 in a run
 * that records the settings of the minor findings and no form, configured
 * at `review.configured@24` or `@26`, whose places can hold the 2 places
 * of a minor finding (R10, TD5 of the minor findings in the posted
 * review); 4 in a run configured at
 * `review.configured@23`, whose decision holds the 2 limits of each
 * policy (TD7 of a policy that approves with any worst case); else 3 in a
 * run that records the 3 settings of the response (R15, TD6 of what a
 * review asks), which names the findings a setting leaves; else the
 * version of the publication.
 */
export function preparedVersion(review: Pick<ReviewState, 'configuration' | 'worstCaseLimits'>, prepared: PublishPrepared): 1 | 2 | 3 | 4 | 5 | 6 {
  if (!('approval' in prepared)) return publicationVersion(prepared);
  if (recordedFormOf(review) !== null) return 6;
  if (recordedMinorOf(review) !== null) return 5;
  if (review.worstCaseLimits) return 4;
  return recordsResponses(review.configuration) ? 3 : 2;
}

/** The version of a `publish.posted`: version 2 records the state GitHub gave the review and the account that posted it (R8 of the review that approves). */
export const postedVersion = (posted: PublishPosted): 1 | 2 => ('state' in posted ? 2 : 1);

/** The URL of the review of the run's posted publication, or null while none is posted; a run is posted at most once. */
export function postedReviewUrl(run: Pick<RunState, 'publications'>): string | null {
  for (const publication of run.publications) if (publication.status === 'posted') return publication.posted.review.url;
  return null;
}

/** The run's posted publication, or null while none is posted; a run is posted at most once. */
export function postedPublicationOf(run: Pick<RunState, 'publications'>): Extract<Publication, { readonly status: 'posted' }> | null {
  for (const publication of run.publications) if (publication.status === 'posted') return publication;
  return null;
}

/** The posted review of the run's posted publication, with the state GitHub gave it that `publish.posted@2` recorded, or null for none or for a publication of version 1; null while no publication is posted (R15 of the review that approves). */
export function postedReviewOf(run: Pick<RunState, 'publications'>): { readonly url: string; readonly state: PublishPostedV2['state'] } | null {
  const posted = postedPublicationOf(run)?.posted;
  if (posted === undefined) return null;
  return { url: posted.review.url, state: 'state' in posted ? posted.state : null };
}

/** The policy of the review a run recorded and its layer, or null for a run whose record holds none, configured before the review that approves (R1, R16 of it). */
export function recordedPolicyOf(review: Pick<ReviewState, 'configuration'>): { readonly policy: PublishPreparedV4['approval']['policy']; readonly layer: PublishPreparedV4['approval']['layer'] } | null {
  const settings = review.configuration.settings;
  if (settings === null || !('review.approval' in settings.values)) return null;
  const layer = (settings.layers as Readonly<Partial<Record<string, PublishPreparedV4['approval']['layer']>>>)['review.approval'];
  return layer === undefined ? null : { policy: settings.values['review.approval'], layer };
}

/** The general setting of the minor findings and the setting of the minor findings of each decision, as version 11 of the record names them (R1, R16 of the minor findings in the posted review). */
export const minorSettingNames = { all: 'publish.minor.all', fix: 'publish.minor.fix', ask: 'publish.minor.ask' } as const;

/** The value of one setting of the minor findings as a run recorded it: the value, its layer, and whether the general setting gave it. */
export interface RecordedMinorValue {
  readonly value: MinorValue;
  readonly layer: RecordedLayer;
  /** Whether `publish.minor.all` gave the value: the recorded general setting has the same layer and the same value (R16 of the minor findings in the posted review). Only the outputs that name a layer read it. */
  readonly general: boolean;
}

/** The values of the 2 settings of the minor findings a run recorded. */
export interface RecordedMinor {
  readonly fix: RecordedMinorValue;
  readonly ask: RecordedMinorValue;
}

/**
 * The 2 values of the settings of the minor findings a run recorded, with
 * their layers, or null for a run whose record holds none: a run that an
 * engine before the settings configured, and each run that is not
 * configured at `review.configured@24`, `@26` or `@27` (R1, R12, TD5 of
 * the minor findings in the posted review). `publish`, the reducer and the form read the
 * settings only here. The general setting gave a value when `generalGave`
 * says so, the test `generalThatGave` of the configuration reads too: it
 * has the same layer and the same value as the setting; the reducer reads only
 * the 2 values, which are the values that apply (R16).
 */
export function recordedMinorOf(review: Pick<ReviewState, 'configuration'>): RecordedMinor | null {
  const settings = review.configuration.settings;
  if (settings === null || !(minorSettingNames.fix in settings.values)) return null;
  const values = settings.values as Readonly<Record<string, unknown>>;
  const layers = settings.layers as Readonly<Partial<Record<string, RecordedLayer>>>;
  const generalLayer = layers[minorSettingNames.all];
  const general = generalLayer === undefined ? undefined : { value: values[minorSettingNames.all], layer: generalLayer };
  const valueOf = (name: 'publish.minor.fix' | 'publish.minor.ask'): RecordedMinorValue | null => {
    const layer = layers[name];
    const value = values[name] as MinorValue;
    return layer === undefined ? null : { value, layer, general: generalGave(general, { value, layer }) };
  };
  const fix = valueOf(minorSettingNames.fix);
  const ask = valueOf(minorSettingNames.ask);
  return fix === null || ask === null ? null : { fix, ask };
}

/** The repository's file, whose edit no policy approves (R5, PD22 of the review that approves); frozen here, as the reducer checks it with code of its own. */
const policyFileV1 = '.deep-review/config.toml';

/** Whether a change of `scope` leaves the repository's file alone: neither among its files nor among the paths it excluded, which it must name every one of (the condition `policy-file`). */
export function leavesPolicyFile(scope: Pick<ScopeState, 'files' | 'excluded'>): boolean {
  if (scope.excluded.count !== scope.excluded.paths.length) return false;
  return !scope.files.some((file) => file.path === policyFileV1) && !scope.excluded.paths.includes(policyFileV1);
}

/** A grade of the risk, as the frozen tables of the limits give it. */
type FrozenGrade = (typeof reviewVocabularyV16.riskGrades)[number];

/** The limits the reducer holds an approval to: the limit of the grade, null for none but the minimum condition that the grade is not `high`, and the limit of the worst case. */
interface MinimumLimits {
  readonly grade: FrozenGrade | null;
  readonly worstCase: FrozenGrade;
}

/**
 * The limits the reducer of `publish.prepared` at `version` holds an
 * approval of `policy` to, from a frozen table of its own (TD2, TD3 of a
 * policy that approves with any worst case): for versions 4 to 6, the
 * limit of the grade and the limit of the worst case of
 * `approvalLimitsV2` (R9 of the minor findings in the posted review); for
 * versions 2 and 3, only the one limit of `approvalLimitsV1` for the
 * worst case, as before that change. The schema of versions 2 and 3
 * accepts only the policies of that table.
 */
function frozenLimits(version: number, policy: Exclude<PublishPreparedV4['approval']['policy'], 'never'>): MinimumLimits {
  if (version === 4 || version === 5 || version === 6) return approvalLimitsV2[policy];
  return { grade: null, worstCase: approvalLimitsV1[policy as keyof typeof approvalLimitsV1] };
}

/**
 * Why the minimum conditions of an approval or the limits of its policy
 * do not hold for a run, or null when they do (R5, TD3 of the review that
 * approves; R3, TD3 of a policy that approves with any worst case): the
 * grade the conditions use, a person's if one is recorded, else the
 * assessment's; that grade not `high`, and not above the limit of the
 * grade when `limits` has one; the worst case they use, the person's
 * grade or the assessment's, not above the limit of the worst case; and a
 * change that leaves the repository's file alone. The fold checks them
 * here with code of its own, never through the function that decides.
 */
function minimumProblem(review: ReviewState, scope: ScopeState, policy: string, limits: MinimumLimits): string | null {
  const grades = reviewVocabularyV16.riskGrades;
  const assessed = review.assessment?.kind === 'recorded' ? review.assessment.assessment : null;
  const grade = review.personGrade?.grade ?? assessed?.grade ?? null;
  const worstCase = review.personGrade?.grade ?? assessed?.worstCase ?? null;
  if (grade === null || worstCase === null) return 'approves a change that has no grade of the risk';
  if (grade === 'high') return 'approves a change whose grade of the risk is high';
  if (limits.grade !== null && grades.indexOf(grade) > grades.indexOf(limits.grade)) return `approves a change whose grade of the risk, ${grade}, is above the limit of ${policy}, ${limits.grade}`;
  if (grades.indexOf(worstCase) > grades.indexOf(limits.worstCase)) return `approves a change whose worst case, ${worstCase}, is above the limit of ${policy}, ${limits.worstCase}`;
  if (!leavesPolicyFile(scope)) return 'approves a change that edits the repository\'s file, or one that does not name every path it excluded';
  return null;
}

/**
 * A publication before its post (R13 of the review on the pull request):
 * only in a run whose scope has a pull request, while no other is open and
 * none was posted; marked with the next serial of the run; on the pull
 * request the capture recorded and at the run's head (PD2 of the
 * requirements); and placing only findings the run ranked. A run that
 * records the 3 settings of the response prepares it at version 3, whose
 * approval decision names each finding a setting leaves, with the run's
 * setting for its severity, the recorded value and the layer (R15, TD6 of
 * what a review asks); each other run that records its policy prepares it
 * at version 2. A run configured at `review.configured@23` prepares it at
 * version 4, held to every rule of version 3 and to the 2 limits of its
 * policy, and no other run does (TD7 of a policy that approves with any
 * worst case). A run configured at `review.configured@24` or `@26`
 * prepares it at version 5, held to every rule of version 4 and to the
 * settings of the minor findings it recorded (`requireMinorPlaces`), and
 * no other run does (R10, TD4, TD5 of the minor findings in the posted
 * review). A run configured at `review.configured@27` prepares it at
 * version 6, held to every rule of version 5 and to the form it recorded
 * (`requireForm`), and no other run does; with the form `requests`, the
 * places are held to the facts of the run that permit them
 * (`requireRequestedPlaces`) in place of the settings of the minor
 * findings alone (R17, TD2 of the review that gives requests).
 */
const publishPrepared: Reducer<PublishPrepared> = (state, payload, event) => {
  const current = requireRun(state, event);
  const scope = current.scope;
  if (scope?.pullRequest == null) throw invalid(event, 'prepares a publication, but its scope has no pull request');
  const open = current.publications.find((publication) => publication.status === 'prepared');
  if (open !== undefined) throw invalid(event, `prepares a publication while ${open.prepared.marker} is open`);
  const posted = current.publications.find((publication) => publication.status === 'posted');
  if (posted !== undefined) throw invalid(event, `prepares a publication after ${posted.prepared.marker} was posted`);
  const marker = publicationMarker(event.runId, current.publications.length + 1);
  if (payload.marker !== marker) throw invalid(event, `marks its publication ${payload.marker}, not ${marker}`);
  const { host, owner, repository, number } = scope.pullRequest;
  const target = payload.target;
  if (target.host !== host || target.owner !== owner || target.repository !== repository || target.number !== number) {
    throw invalid(event, `prepares a publication to ${target.host}/${target.owner}/${target.repository}#${String(target.number)}, not to the pull request it reviewed, ${host}/${owner}/${repository}#${String(number)}`);
  }
  if (payload.commit !== scope.head) throw invalid(event, `prepares a publication on ${payload.commit}, not on the head it reviewed, ${scope.head}`);
  const ranked = new Set((current.review?.ranking ?? []).map((finding) => finding.id));
  const stray = payload.places.find((place) => !ranked.has(place.finding));
  if (stray !== undefined) throw invalid(event, `places ${stray.finding}, which is not a finding of the run`);
  const policy = current.review === null ? null : recordedPolicyOf(current.review);
  const version = publicationVersion(payload);
  if (policy !== null && version === 1) throw invalid(event, 'prepares a publication at version 1 in a run that records the policy of its review, which prepares them at version 2');
  if (policy === null && version === 2) throw invalid(event, `prepares a publication at version ${String(event.version)} in a run that records no policy of its review, which prepares them at version 1`);
  // A run records the form of its review exactly when the engine configured it at version 27, whose state also has the settings of the minor findings of version 26 and the limits of version 23.
  const form = current.review === null ? null : recordedFormOf(current.review);
  if (form !== null && event.version !== 6) throw invalid(event, `prepares a publication at version ${String(event.version)} in a run configured at review.configured@27, which prepares them at version 6`);
  if (form === null && event.version === 6) throw invalid(event, 'prepares a publication at version 6 in a run not configured at review.configured@27, which prepares them at version 5 or lower');
  // A run records the settings of the minor findings exactly when the engine configured it at version 24, 26 or 27.
  const minor = current.review === null ? null : recordedMinorOf(current.review);
  if (minor !== null && form === null && event.version !== 5) throw invalid(event, `prepares a publication at version ${String(event.version)} in a run configured at review.configured@24 or @26, which prepares them at version 5`);
  if (minor === null && event.version === 5) throw invalid(event, 'prepares a publication at version 5 in a run not configured at review.configured@24 or @26, which prepares them at version 4 or lower');
  const limits = current.review?.worstCaseLimits === true && minor === null;
  if (limits && event.version !== 4) throw invalid(event, `prepares a publication at version ${String(event.version)} in a run configured at review.configured@23, which prepares them at version 4`);
  if (!limits && event.version === 4) throw invalid(event, 'prepares a publication at version 4 in a run not configured at review.configured@23, which prepares them at version 3 or lower');
  const responses = current.review !== null && recordsResponses(current.review.configuration);
  if (responses && event.version === 2) throw invalid(event, 'prepares a publication at version 2 in a run that records the 3 settings of the response to an existing finding, which prepares them at version 3');
  if (!responses && event.version === 3) throw invalid(event, 'prepares a publication at version 3 in a run that records no setting of the response to an existing finding, which prepares them at version 2');
  if (event.version >= 3) requireLeftBySettings(current.review!, payload as PreparedWithLeft, event);
  if (event.version === 6) requireForm(form!, payload as PublishPreparedV6, event);
  if ('form' in payload && payload.form === 'requests') requireRequestedPlaces(current.review!, minor!, payload, event);
  else if (event.version === 5 || event.version === 6) requireMinorPlaces(current.review!, minor!, payload as PublishPreparedV5 | PublishPreparedV6, event);
  if ('approval' in payload && policy !== null) {
    const { approval } = payload;
    if (approval.policy !== policy.policy || approval.layer !== policy.layer) throw invalid(event, `decides with the policy ${approval.policy} set by ${approval.layer}, not the run's, ${policy.policy} set by ${policy.layer}`);
    if (payload.event === 'APPROVE') {
      const review = current.review!;
      if (review.continuedFrom !== null) throw invalid(event, 'approves a run that was continued into its fix pass, which never approves');
      const problem = approval.policy === 'never' ? 'approves with the policy never' : minimumProblem(review, scope, approval.policy, frozenLimits(event.version, approval.policy));
      if (problem !== null) throw invalid(event, problem);
    }
  }
  return { ...current, publications: [...current.publications, { status: 'prepared', prepared: payload }], lastSequence: event.sequence };
};

/** A publication whose approval decision names the findings a setting leaves: version 3 or later. */
type PreparedWithLeft = PublishPreparedV3 | PublishPreparedV4 | PublishPreparedV5 | PublishPreparedV6;

/** Hold the form of a publication of version 6 to the form the run recorded (R17 of the review that gives requests). */
function requireForm(recorded: RecordedForm, payload: PublishPreparedV6, event: DecodedEvent): void {
  if (payload.form !== recorded.value) throw invalid(event, `prepares a publication in the form ${payload.form}, but the run recorded publish.form = ${recorded.value}`);
}

/**
 * Hold the findings a setting leaves in an approval decision of version 2
 * or 3, which `publish.prepared@3` and later record, to the run (R15 of what a review asks): each a ranked finding, never
 * also among those that prevent the approval, which the payload already
 * refuses, and named with the run's setting for its severity, the value
 * and the layer the run recorded. The fold does not compute the demand
 * again, as it does not compute the condition on the findings again.
 */
function requireLeftBySettings(review: ReviewState, payload: PreparedWithLeft, event: DecodedEvent): void {
  const severities = new Map((review.ranking ?? []).map((finding) => [finding.id, finding.severity]));
  for (const entry of payload.approval.conditions.findings?.left ?? []) {
    const severity = severities.get(entry.finding);
    if (severity === undefined) throw invalid(event, `names ${entry.finding} among the findings a setting leaves, which is not a finding of the run`);
    if (entry.setting !== existingSettingNames[severity]) throw invalid(event, `leaves ${entry.finding}, a ${severity} finding, by ${entry.setting}, not by ${existingSettingNames[severity]}`);
    const recorded = recordedSetting(review.configuration, entry.setting);
    if (recorded?.value !== entry.value || recorded.layer !== entry.layer) throw invalid(event, `leaves ${entry.finding} by ${entry.setting} at ${entry.value} set by ${entry.layer}, which is not the setting the run recorded`);
  }
}

/**
 * Hold the 2 places of a minor finding in a publication of version 5, or
 * of version 6 in the form `report`, to the settings the run recorded
 * (R10, TD4 of the minor findings in the posted review)
 * (`minorPlaceProblem`).
 */
function requireMinorPlaces(review: ReviewState, minor: RecordedMinor, payload: PublishPreparedV5 | PublishPreparedV6, event: DecodedEvent): void {
  for (const { finding, place } of payload.places) {
    if (place !== 'minor-list' && place !== 'not-in-the-review') continue;
    const problem = minorPlaceProblem(review, minor, finding, place);
    if (problem !== null) throw invalid(event, problem);
  }
}

/**
 * Why the run does not permit one of the 2 places of a minor finding, or
 * null, with lines of its own and not with the functions that
 * place a finding, so a defect there cannot record a review that leaves
 * out a critical or major finding, a fix against a written rule or a fix
 * on a PLAUSIBLE verdict. A finding with the place `minor-list` or
 * `not-in-the-review` is minor and decided `fix` or `ask`; the setting of
 * its decision is not `individual` for `minor-list` and is `counted` for
 * `not-in-the-review`; and a fix not in the review departs from no
 * written rule and has the verdict CONFIRMED, which a finding has when a
 * verifier confirmed one of its candidates. It reads the values, the
 * severity, the decision and the verdict from the run, not from the event.
 */
function minorPlaceProblem(review: ReviewState, minor: RecordedMinor, finding: string, place: 'minor-list' | 'not-in-the-review'): string | null {
  const ranking = review.ranking!.find((entry) => entry.id === finding)!;
  if (ranking.severity !== 'minor') return `gives ${finding}, a ${ranking.severity} finding, the place ${place}, which only a minor finding takes`;
  const decision = decisionOf(review, finding);
  if (decision?.decision !== 'fix' && decision?.decision !== 'ask') return `gives ${finding} the place ${place}, but its decision is ${decision?.decision ?? 'none'}, not fix or ask`;
  const setting = minor[decision.decision];
  const name = minorSettingNames[decision.decision];
  if (place === 'minor-list' && setting.value === 'individual') return `gives ${finding} the place minor-list, but the run recorded ${name} = individual`;
  if (place === 'not-in-the-review' && setting.value !== 'counted') return `gives ${finding} the place not-in-the-review, but the run recorded ${name} = ${setting.value}`;
  if (place === 'not-in-the-review' && decision.decision === 'fix') {
    if (decision.departure !== null) return `leaves ${finding} out of the review, but its fix departs from a written rule`;
    const confirmed = [ranking.id, ...ranking.members].some((id) => review.candidates[id]?.verdict?.verdict === 'CONFIRMED');
    if (!confirmed) return `leaves ${finding} out of the review, but its verdict is not CONFIRMED`;
  }
  return null;
}

/**
 * Hold each place of a publication in the form `requests` to the run (R17
 * of the review that gives requests), with lines of its own and not with
 * the functions that place a finding, so a defect there cannot record a
 * review that leaves out a critical fix. A finding is not in the review
 * only when a fact of the run permits it (`canLeaveOut`). A critical or
 * major finding that the stated intent of the change accepts is in the
 * body (R9). A finding the decider left has no line and no place in the
 * list of the minor findings. That list takes only what the settings of
 * the minor findings give it, as in the form `report`.
 */
function requireRequestedPlaces(review: ReviewState, minor: RecordedMinor, payload: PublishPreparedV6, event: DecodedEvent): void {
  for (const { finding, place } of payload.places) {
    const { severity } = review.ranking!.find((entry) => entry.id === finding)!;
    const decision = decisionOf(review, finding);
    if (decision?.decision === 'leave') {
      const accepted = severity !== 'minor' && decision.leave.reason === 'intended' && decision.settled.some((choice) => choice.by === 'intent');
      if (accepted && place !== 'body') throw invalid(event, `gives ${finding} the place ${place}, but it is a ${severity} finding that the stated intent of the change accepts, which the form requests gives in the body`);
      if (place === 'line' || place === 'minor-list') throw invalid(event, `gives ${finding} the place ${place}, but its decision is leave`);
    }
    if (place === 'minor-list') {
      const problem = minorPlaceProblem(review, minor, finding, place);
      if (problem !== null) throw invalid(event, problem);
    }
    if (place === 'not-in-the-review' && !canLeaveOut(review, minor, finding, severity, decision)) throw invalid(event, `leaves ${finding}, a ${severity} finding with the decision ${decision?.decision ?? 'none'}, out of the review, but no fact of the run permits it`);
  }
}

/**
 * Whether one of 4 facts of the run permits the form `requests` to leave
 * the finding `finding` out of the review (R17 of the review that gives
 * requests): the decider left it, and no person said in this run that the
 * change made the defect or made it worse; the recorded response for its
 * severity leaves it, and leaves each finding its fix removes; a person
 * answered its question with an option that keeps the code; or the value
 * `counted` of the settings of the minor findings applies to it.
 *
 * `publish` reads a run that went on into its fix pass as it stood before
 * that point, and a person can record an answer or an origin between the
 * 2. So in such a run this reads no answer and no origin: the decision
 * `leave`, the setting and the decision `ask` alone permit the place.
 */
function canLeaveOut(review: ReviewState, minor: RecordedMinor, finding: string, severity: Severity, decision: FoldedDecision | undefined): boolean {
  const continued = review.continuedFrom !== null;
  if (decision?.decision === 'leave') {
    const contradicted = decision.leave.reason === 'outside-change-not-regression' && personOriginLifts(review, finding);
    if (continued || !contradicted) return true;
  }
  const setsAside = (id: string): boolean => {
    const ranked = review.ranking!.find((entry) => entry.id === id);
    const recorded = ranked === undefined ? undefined : recordedSetting(review.configuration, existingSettingNames[ranked.severity]);
    if (recorded === undefined || recorded.value === 'act') return false;
    return continued || (originOf(review, id)?.value === 'existing' && standingAnswer(review, id) === null);
  };
  const removed = (review.decisions ?? []).filter((entry) => entry.decision === 'leave' && entry.leave.supersededBy === finding);
  if (setsAside(finding) && (continued || removed.every((entry) => setsAside(entry.id)))) return true;
  if (decision?.decision === 'ask') {
    const answered = standingAnswer(review, finding)?.answer;
    if (continued || (answered?.kind === 'option' && decision.ask.options[answered.option]?.edits === false)) return true;
  }
  return severity === 'minor' && minorPlaceProblem(review, minor, finding, 'not-in-the-review') === null;
}

/** The open publication, which must be the one `marker` names; `verb` names what the event does with it. */
function requireOpen(current: RunState, marker: string, event: DecodedEvent, verb: string): PublishPrepared {
  const last = current.publications.at(-1);
  if (last?.status !== 'prepared' || last.prepared.marker !== marker) throw invalid(event, `${verb} the publication ${marker}, which no open publication of the run is`);
  return last.prepared;
}

/** The run with its last publication, the open one, replaced. */
const settled = (current: RunState, publication: Publication, event: DecodedEvent): RunState => ({ ...current, publications: [...current.publications.slice(0, -1), publication], lastSequence: event.sequence });

/** The open publication, posted (R13): each comment of a finding it put on a line; a publication of version 2 by `publish.posted@2`, with the state and the account, and one of version 1 by version 1 (R8 of the review that approves). */
const publishPosted: Reducer<PublishPosted> = (state, payload, event) => {
  const current = requireRun(state, event);
  const prepared = requireOpen(current, payload.marker, event, 'posts');
  const preparedAt = publicationVersion(prepared);
  const postedAt = postedVersion(payload);
  if (preparedAt !== postedAt) throw invalid(event, `posts at version ${String(postedAt)} the publication ${payload.marker}, which was prepared at version ${String(preparedAt)}`);
  const onLine = new Set(prepared.places.filter((place) => place.place === 'line').map((place) => place.finding));
  const stray = payload.comments.find((comment) => !onLine.has(comment.finding));
  if (stray !== undefined) throw invalid(event, `matches a comment to ${stray.finding}, which the publication did not put on a line`);
  return settled(current, { status: 'posted', prepared, posted: payload }, event);
};

/** The open publication, dropped (R13): GitHub refused it, or a settle found no review that carries its marker. */
const publishDropped: Reducer<PublishDropped> = (state, payload, event) => {
  const current = requireRun(state, event);
  const prepared = requireOpen(current, payload.marker, event, 'drops');
  return settled(current, { status: 'dropped', prepared, dropped: payload }, event);
};

export const publishReducers = {
  'publish.prepared@1': publishPrepared as Reducer<PublishPreparedV1>,
  'publish.prepared@2': publishPrepared as Reducer<PublishPreparedV2>,
  'publish.prepared@3': publishPrepared as Reducer<PublishPreparedV3>,
  'publish.prepared@4': publishPrepared as Reducer<PublishPreparedV4>,
  'publish.prepared@5': publishPrepared as Reducer<PublishPreparedV5>,
  'publish.prepared@6': publishPrepared as Reducer<PublishPreparedV6>,
  'publish.posted@1': publishPosted as Reducer<PublishPostedV1>,
  'publish.posted@2': publishPosted as Reducer<PublishPostedV2>,
  'publish.dropped@1': publishDropped,
} as const;
