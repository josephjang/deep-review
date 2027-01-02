/**
 * The JSON form of the brief of a run (R16, PD11, TD8 of the brief of a
 * run), which `report --json` prints for a program: the loop of an author
 * agent, or a check a pull request must pass. Its shape is a contract, so
 * `briefJsonV1` states it as a schema with a version, and a change of the
 * shape is a new version, as for an event of the ledger, and the engine
 * writes the newest alone, version 12 since the review value of a finding.
 * Beside the brief it carries the local facts of the run, which the brief
 * itself never names: the paths of the copy and of the record, the
 * repository, the evidence store, and the command that continues a
 * stopped fix pass; and the later runs `report` passed over.
 */
import { z } from 'zod';
import { briefFates, findingStatuses, unjudgedReasons, type Brief, type BriefAnswer, type BriefFinding } from './brief.ts';
import { checkFaults, lastMoments, notComparedReasons, validationStrengths, type ValidationStrength } from './brief-checks.ts';
import { leftReasonKinds } from './documents.ts';
import type { PassedOver } from './report-choice.ts';
import { needConditions } from './needs.ts';
import { layers } from '../config/settings.ts';
import { baseReadings, checkKinds, citationResults, commitMarks, demandKinds, demandReasons, existingResponses, origins, originSources, phases, relatedRevisionKinds, relatedSourceKinds, riskGrades, severities, validationMethods } from './vocabulary.ts';
import { contextCausesV1 } from '../checkpoint/events.ts';
import { documentOf, rejectedEntries, isUnconfirmed, lostTreeOf, permittedBy, resolvedEntries, treesAnyWorkerHad, type RelatedState } from '../checkpoint/related-state.ts';
import { reviewValueOf, type FindingValue, type ValueReading } from '../checkpoint/value-state.ts';
import { isRelatedGapCause } from '../related/gaps.ts';

const text = z.string();
const ids = z.array(z.string());
const condition = z.strictObject({ holds: z.boolean(), what: text.nullable(), files: z.array(text) });
const answer = z.strictObject({ kind: z.enum(['option', 'accept', 'reject']), option: z.number().int().min(1).nullable(), words: text, at: text, applied: z.boolean() });

/**
 * The kinds of gap version 1 holds, frozen as an event's vocabulary is:
 * the kind `documentation` widened the brief's, so a program that reads
 * version 1 never meets a kind it does not know (TD7 of the documentation
 * step). A test holds them to today's kinds but the new one.
 */
export const gapKindsV1 = ['angle', 'unverified', 'excluded', 'oversized', 'check', 'fix', 'budget', 'stop'] as const;

/**
 * The kinds of gap versions 2 to 4 hold (R10 of the brief of a run): what
 * the run did not examine, and what it did not finish, the documentation
 * step among it (R7 of the documentation step). Frozen as `gapKindsV1` is:
 * the kind `assessment` widened the brief's, and no version since 5 holds
 * a kind.
 */
export const gapKindsV2 = [...gapKindsV1, 'documentation'] as const;

/** The kinds of gap that the brief types its gaps by, an assessment that failed among them (R13 of the risk of a change) a related repository the run did not read (R14 of a review that reads related repositories), and the searches that reached their limit of candidates (R1 of a search at its limit). Each version from 5 on carries their words alone. */
export const gapKinds = [...gapKindsV2, 'assessment', 'related', 'candidate-limit'] as const;
export type GapKind = (typeof gapKinds)[number];

/** The conditions of principle 8 that versions 1 to 4 name where to look (R11 of the brief of a run). */
export const lookConditions = ['departure', 'plausible', 'public-interface', 'wide-effect'] as const;

/** The core of the change as versions 1 and 2 hold it. */
const changeV1 = z.strictObject({ what: text, why: text.nullable(), whyFrom: z.array(text), restsOn: z.array(text), publicInterface: condition, wideEffect: condition });

/** Version 1 of the JSON form of the brief. */
export const briefJsonV1 = z.strictObject({
  version: z.literal(1),
  run: text,
  title: text,
  headline: z.strictObject({ text, questions: z.number().int().min(0), departures: z.number().int().min(0) }),
  /** Whether the triage gave the core of the change, gave none, or recorded none, as an engine before the account did. */
  changeState: z.enum(['given', 'none', 'unrecorded']),
  change: changeV1.nullable(),
  questions: z.array(z.strictObject({
    id: text,
    question: text,
    default: z.number().int().min(1),
    defaultApplied: z.boolean(),
    choice: z.number().int().min(1),
    options: z.array(z.strictObject({ option: text, cost: text, rule: text, edits: z.boolean() })),
    lookedIn: z.array(text),
    grounds: text,
    answer: answer.nullable(),
    command: text,
  })),
  departures: z.array(z.strictObject({
    id: text,
    rule: text,
    source: text,
    fact: text,
    fix: text,
    fate: z.enum(briefFates),
    review: answer.nullable(),
    accept: text,
    reject: text,
  })),
  notCovered: z.array(z.strictObject({ kind: z.enum(gapKindsV1), text })),
  covered: text.nullable(),
  look: z.array(z.strictObject({ condition: z.enum(lookConditions), findings: ids, text })),
  changed: z.strictObject({
    fixed: z.boolean(),
    decided: z.boolean(),
    applied: ids,
    alreadyInTree: ids,
    deferred: ids,
    blocked: ids,
    notAttempted: ids,
    toFix: ids,
    commits: z.strictObject({ shas: ids, uncommittedPatches: z.number().int().min(0) }).nullable(),
    patches: z.number().int().min(0),
    left: ids,
    checks: z.array(z.strictObject({ kind: z.enum(checkKinds), before: text.nullable(), after: text.nullable() })),
  }),
  local: z.strictObject({ copy: text.nullable(), record: text, repository: text, store: text, continueCommand: text.nullable() }),
});
export type BriefJsonV1 = z.infer<typeof briefJsonV1>;

/**
 * Version 2 of the JSON form of the brief (R7, TD7 of the documentation
 * step): version 1 with the count of the documents the run left out of
 * date in the headline, those documents, each with its facts and who
 * reported each and its reasons, and the kind of gap `documentation`.
 */
export const briefJsonV2 = z.strictObject({
  ...briefJsonV1.shape,
  version: z.literal(2),
  headline: z.strictObject({ text, questions: z.number().int().min(0), departures: z.number().int().min(0), documents: z.number().int().min(0) }),
  documents: z.array(z.strictObject({
    file: text,
    facts: z.array(z.strictObject({ what: text, by: text })),
    reasons: z.array(z.strictObject({ kind: z.enum(leftReasonKinds), text })),
  })),
  notCovered: z.array(z.strictObject({ kind: z.enum(gapKindsV2), text })),
});
export type BriefJsonV2 = z.infer<typeof briefJsonV2>;

/**
 * Version 3 of the JSON form of the brief (R5, R8 of the questions in the
 * chat): version 2 with `notShown`, each later run of the worktree that
 * `report` passed over because it has no report, with its id and why, so
 * that a program does not take an older result for the current one; empty
 * when `--run` named the run. Its `change` also holds `beforeEdits`, the
 * mark the text forms give an account written before the fixes and the
 * answers of the run.
 */
export const briefJsonV3 = z.strictObject({
  ...briefJsonV2.shape,
  version: z.literal(3),
  change: z.strictObject({ ...changeV1.shape, beforeEdits: z.boolean() }).nullable(),
  notShown: z.array(z.strictObject({ run: text, state: text })),
});
export type BriefJsonV3 = z.infer<typeof briefJsonV3>;

/**
 * Version 4 of the JSON form of the brief (R9, TD10 of the facts before a
 * merge): version 3 with the count of the checks the edits of the run
 * made fail in the headline; each check with `last`, its last run and
 * when it ran, in place of `after`, which read a failure after the
 * answers as one after the fixes (#78), with what its base says and its
 * fault; and the applied fixes under the strongest validation of each.
 */
export const briefJsonV4 = z.strictObject({
  ...briefJsonV3.shape,
  version: z.literal(4),
  headline: z.strictObject({ text, questions: z.number().int().min(0), departures: z.number().int().min(0), documents: z.number().int().min(0), checks: z.number().int().min(0) }),
  changed: z.strictObject({
    ...briefJsonV3.shape.changed.shape,
    checks: z.array(z.strictObject({
      kind: z.enum(checkKinds),
      before: text.nullable(),
      last: z.strictObject({ outcome: text, when: z.enum(lastMoments) }).nullable(),
      base: z.strictObject({ commit: text, name: text, outcome: text.nullable(), reading: z.enum(baseReadings).nullable(), reason: z.enum(notComparedReasons).nullable() }).nullable(),
      fault: z.enum(checkFaults).nullable(),
    })),
    validation: z.strictObject(Object.fromEntries(validationStrengths.map((strength) => [strength, ids])) as Record<ValidationStrength, typeof ids>),
  }),
});
export type BriefJsonV4 = z.infer<typeof briefJsonV4>;

/** A question as version 5 gives it: version 4's, with the number of its finding. */
const questionV5 = z.strictObject({ ...briefJsonV1.shape.questions.element.shape, finding: z.number().int().min(1) });
/** A fix that goes against a written rule as version 5 gives it: version 4's, with the number of its finding. */
const departureV5 = z.strictObject({ ...briefJsonV1.shape.departures.element.shape, finding: z.number().int().min(1) });
const count = z.number().int().min(0);

/**
 * Version 5 of the JSON form of the brief (R13, TD8 of the report for the
 * person), a schema of its own: the run, the title, the state and the
 * account of the change, the questions, the departures, the documents,
 * the local facts and the runs passed over as version 4 has them, each
 * question and departure with the number of its finding; and in place of
 * the headline, the gaps, what was covered, where to look and what
 * changed: the status line with its counts, each finding with its number,
 * its ids, its verdict and its status, the items of "What needs you" with
 * their rank and condition and their count line, each check with its
 * results, its meaning and who compared it, each fix with the kinds of its
 * validations and its patches, what the run did not examine, and the
 * findings left as is.
 */
export const briefJsonV5 = z.strictObject({
  version: z.literal(5),
  run: text,
  title: text,
  changeState: briefJsonV4.shape.changeState,
  change: briefJsonV4.shape.change,
  status: z.strictObject({
    kind: z.enum(['fix', 'review']),
    findings: count,
    fixed: count,
    againstRule: count,
    alreadyInTree: count,
    notFixed: count,
    questions: count,
    answered: z.array(z.number().int().min(1)),
    left: count,
    toFix: count,
    committed: z.enum(['none', 'some', 'all']),
    text,
  }),
  findings: z.array(z.strictObject({ number: z.number().int().min(1), id: text, merged: ids, severity: z.enum(severities), verdict: z.enum(['CONFIRMED', 'PLAUSIBLE']), status: z.enum(findingStatuses), summary: text })),
  needs: z.array(z.strictObject({
    rank: z.number().int().min(1).max(8),
    condition: z.enum(needConditions),
    finding: z.number().int().min(1).nullable(),
    check: z.enum(checkKinds).nullable(),
    document: text.nullable(),
    patch: z.number().int().min(1).nullable(),
    lines: z.array(text),
  })),
  needsLine: text,
  checks: z.array(z.strictObject({
    ...briefJsonV4.shape.changed.shape.checks.element.shape,
    meaning: text,
    comparedBy: z.enum(['engine', 'model']).nullable(),
  })),
  baseChecks: z.boolean(),
  base: text,
  fixes: z.array(z.strictObject({
    finding: z.number().int().min(1).nullable(),
    severity: z.enum(severities).nullable(),
    plausible: z.boolean(),
    againstRule: z.boolean(),
    subject: text,
    kinds: z.array(z.enum(validationMethods)),
    patches: z.array(z.number().int().min(1)),
  })),
  notExamined: z.array(text),
  leftAs: text.nullable(),
  questions: z.array(questionV5),
  departures: z.array(departureV5),
  documents: briefJsonV4.shape.documents,
  local: briefJsonV4.shape.local,
  notShown: briefJsonV4.shape.notShown,
});
export type BriefJsonV5 = z.infer<typeof briefJsonV5>;

const grade = z.enum(riskGrades);
const personGrade = z.strictObject({ grade, note: text.nullable(), at: text }).nullable();

/**
 * Version 6 of the JSON form of the brief (R10, R12, TD8 of the risk of a
 * change), a schema of its own: the fields of version 5 with a `change`
 * that holds no condition; `risk`, as the brief has it, which gives
 * deep-review's grades and the person's grade apart; and `conditions`, the
 * two conditions with who judged them, or why nobody did.
 */
export const briefJsonV6 = z.strictObject({
  version: z.literal(6),
  run: text,
  title: text,
  changeState: briefJsonV5.shape.changeState,
  change: z.strictObject({ what: text, why: text.nullable(), whyFrom: z.array(text), restsOn: z.array(text), beforeEdits: z.boolean() }).nullable(),
  risk: z.discriminatedUnion('state', [
    z.strictObject({
      state: z.literal('assessed'),
      grade,
      worstCase: grade,
      summary: text,
      reasons: z.array(z.strictObject({ fact: text, files: z.array(text) })),
      unconfirmed: z.array(z.strictObject({ fact: text, looked: text, effect: text })),
      person: personGrade,
    }),
    z.strictObject({ state: z.literal('failed'), reason: text, person: personGrade }),
    z.strictObject({ state: z.literal('older') }),
  ]),
  conditions: z.discriminatedUnion('state', [
    z.strictObject({ state: z.literal('judged'), judge: z.enum(['assessor', 'triage']), publicInterface: condition, wideEffect: condition }),
    z.strictObject({ state: z.literal('unjudged'), why: z.enum(unjudgedReasons) }),
  ]),
  status: briefJsonV5.shape.status,
  findings: briefJsonV5.shape.findings,
  needs: briefJsonV5.shape.needs,
  needsLine: text,
  checks: briefJsonV5.shape.checks,
  baseChecks: z.boolean(),
  base: text,
  fixes: briefJsonV5.shape.fixes,
  notExamined: z.array(text),
  leftAs: text.nullable(),
  questions: briefJsonV5.shape.questions,
  departures: briefJsonV5.shape.departures,
  documents: briefJsonV5.shape.documents,
  local: briefJsonV5.shape.local,
  notShown: briefJsonV5.shape.notShown,
});
export type BriefJsonV6 = z.infer<typeof briefJsonV6>;

const origin = z.enum(origins);

/**
 * Version 7 of the JSON form of the brief (R11, TD8 of the origin of a
 * finding), a schema of its own: the fields of version 6, with `origin` in
 * each finding, null for a finding with no origin on the record, as each
 * of a run decided before the origin existed; else the value that applies
 * and who recorded it, the decider's value and basis, the person's value,
 * note and time or null, and whether the note of an added line shows.
 */
export const briefJsonV7 = z.strictObject({
  ...briefJsonV6.shape,
  version: z.literal(7),
  findings: z.array(z.strictObject({
    ...briefJsonV6.shape.findings.element.shape,
    origin: z.strictObject({
      value: origin,
      by: z.enum(originSources),
      decider: z.strictObject({ value: origin, basis: text }),
      person: z.strictObject({ value: origin, note: text.nullable(), at: text }).nullable(),
      addedLine: z.boolean(),
    }).nullable(),
  })),
});
export type BriefJsonV7 = z.infer<typeof briefJsonV7>;

const v7Origin = briefJsonV7.shape.findings.element.shape.origin.unwrap();

/**
 * Version 8 of the JSON form of the brief (R16, R24, TD11 of what a review
 * asks), a schema of its own: the fields of version 7, with `demand` in
 * each finding, what the review asks of it as it stands, its kind and
 * reason, the setting that leaves it with its value and layer or null,
 * the findings of R8 that keep a setting from leaving it, and whether it
 * is in the list for a later change; `carried` in the origin, the earlier
 * judgment a match applied, with its run, finding, number and time and
 * the reason of the match, or null; and `unmatchedJudgments`, each
 * earlier judgment that the decider matched to no finding. An older run
 * gives the demand its record gives, with no setting.
 */
export const briefJsonV8 = z.strictObject({
  ...briefJsonV7.shape,
  version: z.literal(8),
  findings: z.array(z.strictObject({
    ...briefJsonV7.shape.findings.element.shape,
    origin: z.strictObject({
      ...v7Origin.shape,
      carried: z.strictObject({ run: text, finding: text, number: z.number().int().min(1), at: text, reason: text }).nullable(),
    }).nullable(),
    demand: z.strictObject({
      kind: z.enum(demandKinds),
      reason: z.enum(demandReasons),
      setting: z.strictObject({ name: text, value: z.enum(existingResponses), layer: z.enum(layers) }).nullable(),
      kept: ids,
      later: z.boolean(),
    }),
  })),
  unmatchedJudgments: z.array(z.strictObject({
    run: text,
    finding: text,
    number: z.number().int().min(1),
    summary: text,
    place: z.strictObject({ file: text, line: z.number().int().min(1).nullable() }).nullable(),
    value: origin,
    note: text.nullable(),
    at: text,
  })),
});
export type BriefJsonV8 = z.infer<typeof briefJsonV8>;

const relatedRevision = z.strictObject({ kind: z.enum(relatedRevisionKinds), name: text }).nullable();
type JsonRevision = z.infer<typeof relatedRevision>;

/**
 * The causes an entry the run did not read could hold before the owner
 * list, as versions 9 and 10 of the JSON form have them: each cause of
 * Table 3 of the design but `lost`. The earlier workers read a lost tree,
 * so it stays a related tree whose field `lost` says so, never an entry not
 * read. The list is written out, because a new cause is a new version.
 */
const notReadCausesV9 = ['malformed', 'no-source', 'outside-list', 'needs-exact', 'duplicate', 'limit', 'unresolved', 'not-found', 'unreachable', 'timeout', 'checkout'] as const;

/** The kinds of the place of a citation as versions 9 to 11 of the JSON form have them, written out as `notReadCausesV9` is, because a new kind is a new version. */
const citationPlaceKindsV9 = ['candidate', 'finding', 'verdict', 'decision', 'triage', 'assessor', 'writer', 'fixer', 'documentation'] as const;

/**
 * Version 9 of the JSON form of the brief (R14, TD13 of a review that
 * reads related repositories), a schema of its own: the fields of version
 * 8, with `related`, null for a run that skips the phase `related`, else
 * its 4 parts. Each related tree, with its place in the answer of the
 * namer, its commit, what gave it, whether code confirmed it, its source,
 * and the phase from which a later invocation lost it or null; each entry
 * the run did not read, with its cause and its detail, and whether it is a
 * gap of the review; the failure of the namer or null; and each checked
 * citation with its place and its result.
 */
export const briefJsonV9 = z.strictObject({
  ...briefJsonV8.shape,
  version: z.literal(9),
  related: z.strictObject({
    trees: z.array(z.strictObject({
      place: z.number().int().min(1),
      repository: text,
      revision: relatedRevision,
      commit: text,
      by: z.enum(commitMarks),
      unconfirmed: z.boolean(),
      reason: text,
      source: z.strictObject({ kind: z.enum(relatedSourceKinds), name: text.nullable(), quote: text }),
      lost: z.strictObject({ phase: z.enum(phases), detail: text }).nullable(),
    })),
    notRead: z.array(z.strictObject({
      place: z.number().int().min(1),
      repository: text,
      revision: relatedRevision,
      cause: z.enum(notReadCausesV9),
      detail: text.nullable(),
      gap: z.boolean(),
    })),
    failure: text.nullable(),
    citations: z.array(z.strictObject({
      text,
      repository: text,
      commit: text,
      path: text,
      line: z.number().int().min(1),
      place: z.strictObject({ kind: z.enum(citationPlaceKindsV9), id: text }),
      result: z.enum(citationResults),
    })),
  }).nullable(),
});
export type BriefJsonV9 = z.infer<typeof briefJsonV9>;

const previousRelated = briefJsonV9.shape.related.unwrap();
const previousTree = previousRelated.shape.trees.element;
export const briefJsonV10 = briefJsonV9.extend({
  version: z.literal(10),
  related: previousRelated.extend({
    context: z.array(z.strictObject({
      repository: text, commit: text.nullable(), by: z.enum(['local', 'remote']).nullable(),
      from: z.enum(['store', 'local', 'remote']).nullable(),
      documents: z.number().int().nonnegative(), bytes: z.number().int().nonnegative(),
      cause: z.enum(contextCausesV1).nullable(), detail: text.nullable(),
    })),
    trees: z.array(previousTree.extend({
      source: z.union([previousTree.shape.source, z.strictObject({ kind: z.literal('context'), repository: text, commit: text, path: text, quote: text })]),
    })),
  }).nullable(),
});
export type BriefJsonV10 = z.infer<typeof briefJsonV10>;

const relatedV10 = briefJsonV10.shape.related.unwrap();

/**
 * The words version 11 of the JSON form holds, written out as
 * `notReadCausesV9` is, because a new word is a new version: the causes an
 * entry the run did not read can have, version 9's with `not-confirmed` and
 * `commit-not-confirmed` in the order of the vocabulary, what permits a
 * related tree, and the visibilities of a repository. A test holds them
 * equal to today's vocabulary.
 */
export const notReadCausesV11 = ['malformed', 'no-source', 'outside-list', 'needs-exact', 'duplicate', 'limit', 'not-confirmed', 'unresolved', 'not-found', 'unreachable', 'timeout', 'checkout', 'commit-not-confirmed'] as const;
export const relatedPermissionsV11 = ['exact', 'wildcard', 'owner'] as const;
export const visibilitiesV11 = ['public', 'internal', 'private'] as const;

/**
 * Version 11 of the JSON form of the brief (R10, R11 of the related
 * repositories of a listed owner): version 10, where each related tree says
 * what permitted it, an entry the run did not read can have the causes
 * `not-confirmed` and `commit-not-confirmed`, and `repositories` gives each
 * repository whose visibility code asked GitHub for, as recorded, a refused
 * one included. The list is empty in a run that asked for none. This form
 * alone gives the visibility of a refused repository: a program on the
 * machine of the operator reads it, and no command posts it.
 */
export const briefJsonV11 = briefJsonV10.extend({
  version: z.literal(11),
  related: relatedV10.extend({
    trees: z.array(relatedV10.shape.trees.element.extend({ permittedBy: z.enum(relatedPermissionsV11) })),
    notRead: z.array(relatedV10.shape.notRead.element.extend({ cause: z.enum(notReadCausesV11) })),
    repositories: z.array(z.strictObject({ repository: text, visibility: z.enum(visibilitiesV11).nullable(), detail: text.nullable() })),
  }).nullable(),
});
export type BriefJsonV11 = z.infer<typeof briefJsonV11>;

const relatedV11 = briefJsonV11.shape.related.unwrap();
const citationV11 = relatedV11.shape.citations.element;

/**
 * The words version 12 of the JSON form adds, written out as
 * `notReadCausesV11` is: the kinds of the place of a citation, version 9's
 * with the facts of the valuer, and each value of the record of a review
 * value. A test holds them equal to today's vocabulary.
 */
export const citationPlaceKindsV12 = [...citationPlaceKindsV9, 'valuer'] as const;
export const reviewValueWordsV12 = {
  values: ['high', 'low'],
  addedInformation: ['not-stated', 'already-stated'],
  actionability: ['removes', 'limits'],
  check: ['cited-lines', 'other-code', 'outside-fact'],
  response: ['edit', 'answer'],
  parts: ['document', 'test', 'comment'],
} as const;

const reviewValueV12 = z.enum(reviewValueWordsV12.values);
const findingValueV12 = z.strictObject({
  value: reviewValueV12.nullable(),
  by: z.enum(['facts', 'person']).nullable(),
  fromFacts: reviewValueV12.nullable(),
  facts: z.strictObject({
    addedInformation: z.strictObject({
      value: z.enum(reviewValueWordsV12.addedInformation),
      basis: text,
      statement: z.strictObject({
        quote: text,
        source: z.discriminatedUnion('kind', [
          z.strictObject({ kind: z.literal('pull-request') }),
          z.strictObject({ kind: z.literal('commit'), commit: text }),
          z.strictObject({ kind: z.literal('file'), path: text, part: z.enum(reviewValueWordsV12.parts) }),
        ]),
        older: z.boolean(),
      }).nullable(),
    }),
    actionability: z.strictObject({ value: z.enum(reviewValueWordsV12.actionability), basis: text }),
    actionCost: z.strictObject({ check: z.enum(reviewValueWordsV12.check), basis: text }),
  }).nullable(),
  response: z.enum(reviewValueWordsV12.response),
  refused: text.nullable(),
  person: z.strictObject({ value: reviewValueV12, note: text.nullable(), at: text }).nullable(),
});

/**
 * Version 12 of the JSON form of the brief (R12, TD10 of the review value
 * of a finding): version 11 with `reviewValue` in each finding and
 * `valuer` for the run, and with one more kind of place of a citation, the
 * facts of the valuer. `reviewValue` is null for a finding that the valuer
 * did not get, as each of a run with no answer of the valuer; else it gives
 * the value that applies and who gave it, `facts` or `person`; the value
 * that code reads from the facts; the 3 facts, each with its basis, and
 * the statement of a result that the change already states, with its
 * source and whether the words are older than the change; the part
 * `response` of the action cost, which code reads from the decision; the
 * reason for which the engine refused the entry of the finding, which then
 * has no facts and no value from them; and the value, the note and the
 * time of a person. `valuer` says whether the run recorded an answer of
 * the valuer, a failure with its reason, or none, as a run that started no
 * valuer.
 */
export const briefJsonV12 = briefJsonV11.extend({
  version: z.literal(12),
  findings: z.array(briefJsonV11.shape.findings.element.extend({ reviewValue: findingValueV12.nullable() })),
  valuer: z.strictObject({ state: z.enum(['recorded', 'failed', 'none']), reason: text.nullable() }),
  related: relatedV11.extend({
    citations: z.array(citationV11.extend({ place: citationV11.shape.place.extend({ kind: z.enum(citationPlaceKindsV12) }) })),
  }).nullable(),
});
export type BriefJsonV12 = z.infer<typeof briefJsonV12>;

/** The version that `report --json` prints, the newest (`briefJson`): a text that names the version, such as a skill's, is held to this one. */
export const printedBriefJson = briefJsonV12;

function policySource(related: RelatedState, source: { document: string | null; quote: string }) {
  const { repository, commit, path } = documentOf(related, source.document)!;
  return { kind: 'context' as const, repository, commit, path, quote: source.quote };
}

export function relatedJson(related: RelatedState | null): BriefJsonV12['related'] {
  if (related === null) return null;
  const revision = (given: JsonRevision): JsonRevision => (given === null ? null : { kind: given.kind, name: given.name });
  const trees = treesAnyWorkerHad(related).map((tree) => {
    const { entry, resolution } = tree;
    const lost = lostTreeOf(related, tree.place);
    return {
      place: tree.place,
      repository: entry.repository,
      revision: revision(entry.revision),
      commit: resolution.commit!,
      by: resolution.by!,
      unconfirmed: isUnconfirmed(tree),
      reason: entry.reason,
      source: entry.source.kind === 'context' ? policySource(related, entry.source) : { kind: entry.source.kind, name: entry.source.kind === 'commit' ? entry.source.commit : entry.source.kind === 'file' ? entry.source.path : null, quote: entry.source.quote },
      lost: lost === undefined ? null : { phase: lost.phase, detail: lost.detail },
      permittedBy: permittedBy(related, entry),
    };
  });
  const context = related.context.map(({ repository, commit, by, from, documents, cause, detail }) => ({
    repository, commit, by, from, documents: documents.length, bytes: documents.reduce((sum, doc) => sum + doc.blob.bytes, 0), cause, detail,
  }));
  const notRead: NonNullable<BriefJsonV12['related']>['notRead'] = [];
  for (const { place, entry, cause } of rejectedEntries(related)) {
    notRead.push({ place, repository: entry.repository, revision: revision(entry.revision), cause, detail: null, gap: isRelatedGapCause(cause) });
  }
  for (const { place, entry, resolution } of resolvedEntries(related)) {
    if (resolution.cause !== null) notRead.push({ place, repository: entry.repository, revision: revision(entry.revision), cause: resolution.cause, detail: resolution.detail, gap: isRelatedGapCause(resolution.cause) });
  }
  notRead.sort((a, b) => a.place - b.place);
  const repositories = (related.readers?.repositories ?? []).map((answer) => ({ ...answer }));
  return { context, trees, notRead, repositories, failure: related.failure, citations: related.citations.map((citation) => ({ ...citation, place: { ...citation.place } })) };
}

/** The local facts the JSON form carries beside the brief: the copy's path, or null when it could not be written, the record's, the repository, the store and the continue command or null. */
export type BriefLocal = BriefJsonV8['local'];

/** The origin of a finding as version 8 holds it, every part copied: version 7's, with the earlier judgment a match applied. */
function originJson(given: BriefFinding['origin']): BriefJsonV8['findings'][number]['origin'] {
  if (given === null) return null;
  const carried = given.person?.carried ?? null;
  return {
    value: given.value,
    by: given.by,
    decider: { value: given.decider.value, basis: given.decider.basis },
    person: given.person === null ? null : { value: given.person.value, note: given.person.note, at: given.person.at },
    addedLine: given.addedLine,
    carried: carried === null || given.person === null ? null : { run: carried.run, finding: carried.finding, number: carried.number, at: given.person.at, reason: carried.reason },
  };
}

/** The demand of a finding as version 8 holds it. */
const demandJson = (given: BriefFinding['demand']): BriefJsonV8['findings'][number]['demand'] => ({ kind: given.kind, reason: given.reason, setting: given.setting === null ? null : { ...given.setting }, kept: [...given.kept], later: given.later });

/** The facts of a finding as version 12 holds them, the statement of a result apart from the basis. */
function factsJson({ addedInformation: added, actionability, actionCost }: NonNullable<FindingValue['facts']>): NonNullable<NonNullable<BriefJsonV12['findings'][number]['reviewValue']>['facts']> {
  return {
    addedInformation: { value: added.value, basis: added.basis, statement: added.value === 'not-stated' ? null : { quote: added.quote, source: { ...added.source }, older: added.older } },
    actionability: { ...actionability },
    actionCost: { ...actionCost },
  };
}

/** The review value of a finding as version 12 holds it, or null for one that the valuer did not get. */
function reviewValueJson(given: FindingValue | null): BriefJsonV12['findings'][number]['reviewValue'] {
  if (given === null) return null;
  const { value, by, fromFacts, facts, response, refused, person } = given;
  return { value, by, fromFacts, facts: facts === null ? null : factsJson(facts), response, refused, person: person === null ? null : { value: person.value, note: person.note, at: person.at } };
}

/** Whether the run has an answer of the valuer, as version 12 says it. */
const valuerJson = (review: ValueReading): BriefJsonV12['valuer'] => (review.values === null ? { state: 'none', reason: null } : { state: review.values.kind, reason: review.values.kind === 'failed' ? review.values.reason : null });

/** The risk of the brief as versions 6 and 7 hold it, every list copied. */
function riskJson(risk: Brief['risk']): BriefJsonV6['risk'] {
  if (risk.state === 'older') return { state: 'older' };
  const person = risk.person === null ? null : { grade: risk.person.grade, note: risk.person.note, at: risk.person.at };
  if (risk.state === 'failed') return { state: 'failed', reason: risk.reason, person };
  return {
    state: 'assessed',
    grade: risk.grade,
    worstCase: risk.worstCase,
    summary: risk.summary,
    reasons: risk.reasons.map((reason) => ({ fact: reason.fact, files: [...reason.files] })),
    unconfirmed: risk.unconfirmed.map((entry) => ({ ...entry })),
    person,
  };
}

/** The conditions of the brief as version 6 holds them. */
function conditionsJson(conditions: Brief['conditions']): BriefJsonV6['conditions'] {
  if (conditions.state === 'unjudged') return { state: 'unjudged', why: conditions.why };
  const copy = ({ holds, what, files }: typeof conditions.publicInterface): typeof conditions.publicInterface => ({ holds, what, files: [...files] });
  return { state: 'judged', judge: conditions.judge, publicInterface: copy(conditions.publicInterface), wideEffect: copy(conditions.wideEffect) };
}

const answerJson = (given: BriefAnswer | null): BriefJsonV6['questions'][number]['answer'] => (given === null ? null : { kind: given.kind, option: given.option, words: given.words, at: given.at, applied: given.applied });

/**
 * The brief as version 12 of its JSON form, with the run's local facts, the
 * later runs `report` passed over (R13 of the report for the person), and
 * from the review of the run its related repositories (R14 of a review that
 * reads related repositories; R10 of the related repositories of a listed
 * owner) and its review values (R12 of the review value of a finding),
 * which the brief does not hold, since the writer's task and the posted
 * review read the brief and must not have them (R15 of it).
 */
export function briefJson(brief: Brief, local: BriefLocal, notShown: readonly PassedOver[], review: ValueReading & { readonly related: RelatedState | null }): BriefJsonV12 {
  const { change } = brief;
  return {
    version: printedBriefJson.shape.version.value,
    run: brief.run,
    title: brief.title,
    changeState: change.state,
    change: change.state !== 'given' ? null : { what: change.what, why: change.why, whyFrom: [...change.whyFrom], restsOn: [...change.restsOn], beforeEdits: change.beforeEdits },
    risk: riskJson(brief.risk),
    conditions: conditionsJson(brief.conditions),
    status: { ...brief.status, answered: [...brief.status.answered] },
    // The version names its fields, here and in `fixes`, so a new field of the brief, such as the mark of a finding confirmed in part, does not reach the JSON (PD8 of the unconfirmed part of a merged finding).
    findings: brief.findings.map((finding) => ({ number: finding.number, id: finding.id, merged: [...finding.merged], severity: finding.severity, verdict: finding.verdict, status: finding.status, summary: finding.summary, origin: originJson(finding.origin), demand: demandJson(finding.demand), reviewValue: reviewValueJson(reviewValueOf(review, finding.id)) })),
    valuer: valuerJson(review),
    needs: brief.needs.map((need) => ({ ...need, lines: [...need.lines] })),
    needsLine: brief.needsLine,
    // When a check passed and failed before its last run is for the words of the brief; its fault and meaning say what a program needs of it.
    checks: brief.checks.map((check) => ({ kind: check.kind, before: check.before, last: check.last === null ? null : { ...check.last }, base: check.base === null ? null : { ...check.base }, fault: check.fault, meaning: check.meaning, comparedBy: check.comparedBy })),
    baseChecks: brief.baseChecks,
    base: brief.base,
    fixes: brief.fixes.map((fix) => ({ finding: fix.finding, severity: fix.severity, plausible: fix.plausible, againstRule: fix.againstRule, subject: fix.subject, kinds: [...fix.kinds], patches: [...fix.patches] })),
    notExamined: brief.notExamined.map((gap) => gap.text),
    leftAs: brief.leftAs,
    questions: brief.questions.map((question) => ({
      id: question.id,
      finding: question.finding,
      question: question.question,
      default: question.default,
      defaultApplied: question.defaultApplied,
      choice: question.choice,
      options: question.options.map((option) => ({ option: option.option, cost: option.cost, rule: option.rule, edits: option.edits })),
      lookedIn: [...question.lookedIn],
      grounds: question.grounds,
      answer: answerJson(question.answer),
      command: question.command,
    })),
    departures: brief.departures.map((departure) => ({ id: departure.id, rule: departure.rule, source: departure.source, fact: departure.fact, fix: departure.fix, fate: departure.fate, review: answerJson(departure.review), accept: departure.accept, reject: departure.reject, finding: departure.finding })),
    documents: brief.documents.map((document) => ({ file: document.file, facts: document.facts.map((fact) => ({ ...fact })), reasons: document.reasons.map((reason) => ({ ...reason })) })),
    local: { ...local },
    notShown: notShown.map((entry) => ({ run: entry.run, state: entry.state })),
    unmatchedJudgments: brief.unmatched.map((entry) => ({ run: entry.run, finding: entry.finding, number: entry.number, summary: entry.summary, place: entry.place === null ? null : { ...entry.place }, value: entry.value, note: entry.note, at: entry.at })),
    related: relatedJson(review.related),
  };
}
