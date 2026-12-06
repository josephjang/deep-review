/**
 * What the events of `deep-review publish` say about a run, and the
 * reducers that fold them (R13, TD5 of the review on the pull request): each
 * publication in ledger order, prepared before its post, then posted or
 * dropped. The fold holds a run to one open publication at a time, on the
 * pull request and the head the run reviewed, and to at most one posted
 * review, so a run is posted at most once.
 */
import { publicationMarker } from '../review/markers.ts';
import { approvalLimitsV1, reviewVocabularyV16, type PublishDropped, type PublishPosted, type PublishPostedV1, type PublishPostedV2, type PublishPrepared, type PublishPreparedV1, type PublishPreparedV2, type PublishPreparedV3, type ScopeState } from './events.ts';
import type { DecodedEvent, Reducer, RunState } from './fold.ts';
import { invalid, requireRun, type ReviewState } from './review-fold.ts';
import { existingSettingNames, recordedSetting, recordsResponses } from './settings-state.ts';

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

/** The version of the `publish.prepared` that records `prepared` in a run of `review`: 3 for an approval decision of a run that records the 3 settings of the response (R15, TD6 of what a review asks), which names the findings a setting leaves; else the version of the publication. */
export const preparedVersion = (review: Pick<ReviewState, 'configuration'>, prepared: PublishPrepared): 1 | 2 | 3 => ('approval' in prepared && recordsResponses(review.configuration) ? 3 : publicationVersion(prepared));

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
export function recordedPolicyOf(review: Pick<ReviewState, 'configuration'>): { readonly policy: PublishPreparedV2['approval']['policy']; readonly layer: PublishPreparedV2['approval']['layer'] } | null {
  const settings = review.configuration.settings;
  if (settings === null || !('review.approval' in settings.values)) return null;
  const layer = (settings.layers as Readonly<Partial<Record<string, PublishPreparedV2['approval']['layer']>>>)['review.approval'];
  return layer === undefined ? null : { policy: settings.values['review.approval'], layer };
}

/** The repository's file, whose edit no policy approves (R5, PD22 of the review that approves); frozen here, as the reducer checks it with code of its own. */
const policyFileV1 = '.deep-review/config.toml';

/** Whether a change of `scope` leaves the repository's file alone: neither among its files nor among the paths it excluded, which it must name every one of (the condition `policy-file`). */
export function leavesPolicyFile(scope: Pick<ScopeState, 'files' | 'excluded'>): boolean {
  if (scope.excluded.count !== scope.excluded.paths.length) return false;
  return !scope.files.some((file) => file.path === policyFileV1) && !scope.excluded.paths.includes(policyFileV1);
}

/**
 * Why the minimum conditions of an approval do not hold for a run, or
 * null when they do (R5, TD3 of the review that approves): the grade the
 * conditions use, a person's if one is recorded, else the assessment's;
 * that grade not `high`; the worst case they use, the person's grade or
 * the assessment's, not above the limit of the policy; and a change that
 * leaves the repository's file alone. The fold checks them here with code
 * of its own, never through the function that decides.
 */
function minimumProblem(review: ReviewState, scope: ScopeState, policy: keyof typeof approvalLimitsV1): string | null {
  const grades = reviewVocabularyV16.riskGrades;
  const assessed = review.assessment?.kind === 'recorded' ? review.assessment.assessment : null;
  const grade = review.personGrade?.grade ?? assessed?.grade ?? null;
  const worstCase = review.personGrade?.grade ?? assessed?.worstCase ?? null;
  if (grade === null || worstCase === null) return 'approves a change that has no grade of the risk';
  if (grade === 'high') return 'approves a change whose grade of the risk is high';
  const limit = approvalLimitsV1[policy];
  if (grades.indexOf(worstCase) > grades.indexOf(limit)) return `approves a change whose worst case, ${worstCase}, is above the limit of ${policy}, ${limit}`;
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
 * at version 2.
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
  const responses = current.review !== null && recordsResponses(current.review.configuration);
  if (responses && event.version === 2) throw invalid(event, 'prepares a publication at version 2 in a run that records the 3 settings of the response to an existing finding, which prepares them at version 3');
  if (!responses && event.version === 3) throw invalid(event, 'prepares a publication at version 3 in a run that records no setting of the response to an existing finding, which prepares them at version 2');
  if (event.version === 3) requireLeftBySettings(current.review!, payload as PublishPreparedV3, event);
  if ('approval' in payload && policy !== null) {
    const { approval } = payload;
    if (approval.policy !== policy.policy || approval.layer !== policy.layer) throw invalid(event, `decides with the policy ${approval.policy} set by ${approval.layer}, not the run's, ${policy.policy} set by ${policy.layer}`);
    if (payload.event === 'APPROVE') {
      const review = current.review!;
      if (review.continuedFrom !== null) throw invalid(event, 'approves a run that was continued into its fix pass, which never approves');
      const problem = approval.policy === 'never' ? 'approves with the policy never' : minimumProblem(review, scope, approval.policy);
      if (problem !== null) throw invalid(event, problem);
    }
  }
  return { ...current, publications: [...current.publications, { status: 'prepared', prepared: payload }], lastSequence: event.sequence };
};

/**
 * Hold the findings a setting leaves in an approval decision of version 3
 * to the run (R15 of what a review asks): each a ranked finding, never
 * also among those that prevent the approval, which the payload already
 * refuses, and named with the run's setting for its severity, the value
 * and the layer the run recorded. The fold does not compute the demand
 * again, as it does not compute the condition on the findings again.
 */
function requireLeftBySettings(review: ReviewState, payload: PublishPreparedV3, event: DecodedEvent): void {
  const severities = new Map((review.ranking ?? []).map((finding) => [finding.id, finding.severity]));
  for (const entry of payload.approval.conditions.findings?.left ?? []) {
    const severity = severities.get(entry.finding);
    if (severity === undefined) throw invalid(event, `names ${entry.finding} among the findings a setting leaves, which is not a finding of the run`);
    if (entry.setting !== existingSettingNames[severity]) throw invalid(event, `leaves ${entry.finding}, a ${severity} finding, by ${entry.setting}, not by ${existingSettingNames[severity]}`);
    const recorded = recordedSetting(review.configuration, entry.setting);
    if (recorded?.value !== entry.value || recorded.layer !== entry.layer) throw invalid(event, `leaves ${entry.finding} by ${entry.setting} at ${entry.value} set by ${entry.layer}, which is not the setting the run recorded`);
  }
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
  'publish.posted@1': publishPosted as Reducer<PublishPostedV1>,
  'publish.posted@2': publishPosted as Reducer<PublishPostedV2>,
  'publish.dropped@1': publishDropped,
} as const;
