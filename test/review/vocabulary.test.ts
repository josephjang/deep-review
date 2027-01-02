import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { angleClasses, angles, answeredUnits, answerPhases, answersFindings, budgetDegradingPhases, angleSchema, claimingPhases, candidateIdPrefix, candidatePhases, checkKinds, checkOutcomes, checkPhases, clusterIdSchema, decisionCounts, decisionCountWords, decisionKinds, deduplicationPhases, demandKinds, demandReasons, documentationUnitKey, editingPhases, failedOrTimedOut, finderAngles, finderAngleSchema, fixPhases, heldCountWords, isBudgetDegradingPhase, isCheckPhase, isClaimingPhase, isEditingPhase, isFinderRole, isTreeCheckPhase, leaveReasons, lostClaimWords, phases, reviewRoles, roleOfAngle, settledChoiceWords, settleSteps, singleUnitKey, triageUnitKey, verificationPhases } from '../../src/review/vocabulary.ts';

describe('the angles', () => {
  it('are SCAN, run by the triage, then the nine finder angles in launch order', () => {
    assert.deepEqual(angles, ['SCAN', 'REMOVALS', 'RIPPLE', 'FOOTGUNS', 'WRAPPERS', 'EFFICIENCY', 'DESIGN', 'DUPLICATION', 'ALTITUDE', 'CONVENTIONS']);
    assert.deepEqual(angles.slice(1), [...finderAngles]);
    assert.equal(new Set(angles).size, angles.length, 'no angle is listed twice');
    assert.ok(angleSchema.safeParse('SCAN').success);
    assert.ok(!finderAngleSchema.safeParse('SCAN').success, 'the triage angle is not a finder angle');
    assert.ok(!angleSchema.safeParse('SWEEP').success, 'SWEEP is an id prefix, not an angle');
  });

  it('each have exactly one class: the design class is DESIGN, DUPLICATION and ALTITUDE, every other angle is correctness', () => {
    assert.deepEqual(Object.keys(angleClasses).sort(), [...angles].sort());
    assert.deepEqual(angles.filter((angle) => angleClasses[angle] === 'design'), ['DESIGN', 'DUPLICATION', 'ALTITUDE']);
    assert.deepEqual(angles.filter((angle) => angleClasses[angle] === 'correctness'), ['SCAN', 'REMOVALS', 'RIPPLE', 'FOOTGUNS', 'WRAPPERS', 'EFFICIENCY', 'CONVENTIONS']);
  });

  it('have in the design class the angles that the design rubric of the verifier names, since the class says how a PLAUSIBLE verdict with no kind is read (PD13 of the unconfirmed part of a merged finding)', () => {
    const rubrics = readFileSync(new URL('../../roles/fragments/rubrics.md', import.meta.url), 'utf8');
    const section = rubrics.slice(rubrics.indexOf('### Rubric for the design & cleanup angles'));
    const named = /^Angles (.+?)\. CONFIRMED and PLAUSIBLE/m.exec(section)![1]!.match(/[A-Z]{2,}/g);
    assert.deepEqual(named, angles.filter((angle) => angleClasses[angle] === 'design'));
    assert.match(section, /^\| PLAUSIBLE \| there \|/m, 'a PLAUSIBLE verdict of these angles says that the problem is there');
  });
});

describe('roleOfAngle', () => {
  it('is the triage for SCAN and finder-<angle> for every finder angle', () => {
    assert.equal(roleOfAngle('SCAN'), 'triage');
    assert.deepEqual(finderAngles.map(roleOfAngle), finderAngles.map((angle) => `finder-${angle}`));
  });
});

describe('the review roles', () => {
  it('are the surveyor, the namer, the triage, the nine finders in launch order, the assessor, then the roles of the later phases, the decider, the writer, the valuer, the fix pass\'s fixer and the documentation step\'s worker, each once', () => {
    assert.deepEqual(reviewRoles, ['surveyor', 'namer', 'triage', ...finderAngles.map((angle) => `finder-${angle}`), 'assessor', 'deduplication', 'verifier', 'sweep', 'merge-rank', 'decider', 'writer', 'valuer', 'fixer', 'documentation']);
    assert.equal(new Set(reviewRoles).size, reviewRoles.length, 'no role is listed twice');
  });

  it('name the nine finders, and only them, as finder roles', () => {
    assert.deepEqual(reviewRoles.filter(isFinderRole), finderAngles.map((angle) => `finder-${angle}`));
    assert.deepEqual(reviewRoles.filter((role) => !isFinderRole(role)), ['surveyor', 'namer', 'triage', 'assessor', 'deduplication', 'verifier', 'sweep', 'merge-rank', 'decider', 'writer', 'valuer', 'fixer', 'documentation']);
  });
});

describe('singleUnitKey', () => {
  it('is SCAN for the triage and the phase name for every other phase with one worker', () => {
    assert.equal(singleUnitKey('triage'), triageUnitKey);
    assert.equal(triageUnitKey, 'SCAN');
    for (const phase of ['survey', 'sweep', 'deduplication', 'sweep-deduplication', 'merge-rank', 'decision'] as const) assert.equal(singleUnitKey(phase), phase);
  });
});

describe('candidateIdPrefix', () => {
  it('is SCAN for the triage, the angle for a finder and SWEEP for the sweep', () => {
    assert.equal(candidateIdPrefix('triage', triageUnitKey), 'SCAN');
    for (const angle of finderAngles) assert.equal(candidateIdPrefix('finders', angle), angle);
    assert.equal(candidateIdPrefix('sweep', 'sweep'), 'SWEEP');
  });
});

describe('the decisions', () => {
  it('make a finding one of fix, leave and ask, and leave one for one of four reasons', () => {
    assert.deepEqual(decisionKinds, ['fix', 'leave', 'ask']);
    assert.deepEqual(leaveReasons, ['outside-change-not-regression', 'superseded', 'intended', 'settled']);
  });

  it('settle a choice by one of the five steps of the decider\'s order, in its order, then the scope of a fix and no choice remaining', () => {
    assert.deepEqual(settleSteps, ['intent', 'contract', 'before', 'kept', 'shape', 'scope', 'none']);
  });

  it('give a settled choice on one line without the period that closes its sentence or trailing whitespace, keeping an ellipsis and a closing `etc.`', () => {
    const line = (choice: string): string => settledChoiceWords(choice, 'intent', 'the requirements say so');
    assert.equal(line('Keep it as is.'), 'Keep it as is; settled by the stated intent of the change: the requirements say so');
    assert.equal(line('Keep it as is. \n'), 'Keep it as is; settled by the stated intent of the change: the requirements say so');
    assert.equal(line('Keep it as is'), 'Keep it as is; settled by the stated intent of the change: the requirements say so');
    assert.equal(line('Keep the order, the names, etc.'), 'Keep the order, the names, etc.; settled by the stated intent of the change: the requirements say so');
    assert.equal(line('Keep the three steps...'), 'Keep the three steps...; settled by the stated intent of the change: the requirements say so');
  });

  it('count each kind once, a kind none was decided as zero, in the one phrase the log, status and the report share', () => {
    const counts = decisionCounts([{ decision: 'ask' }, { decision: 'fix' }, { decision: 'ask' }]);
    assert.deepEqual(counts, { fix: 1, leave: 0, ask: 2 });
    assert.equal(decisionCountWords(counts), '1 to fix, 0 to leave, 2 to ask the author');
    assert.equal(decisionCountWords(decisionCounts([])), '0 to fix, 0 to leave, 0 to ask the author');
  });

  it('word the findings given to no fixer in the one phrase the fix plan log and status share, with the count a setting left, zero included, only for a run that records the responses', () => {
    assert.equal(heldCountWords(null), 'given to no fixer, as decided');
    assert.equal(heldCountWords(0), 'given to no fixer, as decided; 0 left by a setting');
    assert.equal(heldCountWords(2), 'given to no fixer, as decided; 2 left by a setting');
  });

  it('give a demand of 4 kinds and 9 reasons (R1 of what a review asks)', () => {
    assert.deepEqual(demandKinds, ['edit', 'answer', 'nothing', 'undecided']);
    assert.deepEqual(demandReasons, ['fix', 'answer-edits', 'removed-by-fix', 'question', 'left', 'answer-keeps', 'setting', 'no-decision', 'contradicted']);
  });
});

describe('lostClaimWords', () => {
  it('names whom a lost claim\'s path went to, in the one phrase the log and the report share, or none for a unit the plan lacks (R3 of commit series integrity)', () => {
    assert.equal(lostClaimWords('c2'), 'to c2');
    assert.equal(lostClaimWords(null), 'which no batch of the round has');
  });
});

describe('the phases', () => {
  it('are the survey, the related repositories\', the read-only phases, the decision, the explanation, the seven of the fix pass, the two of the answer pass, then the report', () => {
    assert.deepEqual(phases, ['survey', 'related', 'triage', 'finders', 'deduplication', 'verification', 'sweep', 'sweep-deduplication', 'sweep-verification', 'merge-rank', 'decision', 'explanation', 'baseline-checks', 'fixes', 'documentation', 'checks', 'base-checks', 'repair', 'repair-checks', 'answer', 'answer-checks', 'report']);
    assert.deepEqual(fixPhases, phases.slice(12, 19));
    assert.deepEqual(answerPhases, phases.slice(19, 21));
  });

  it('put the related repositories\' phase right after the survey and before the triage, so every later worker can read the related trees (TD1 of a review that reads related repositories)', () => {
    assert.equal(phases.indexOf('related'), phases.indexOf('survey') + 1);
    assert.equal(phases.indexOf('related'), phases.indexOf('triage') - 1);
  });

  it('put the explanation right after the decision and before the fix pass, in no group of phases, so in a run that does not fix it is the last before the report (TD8 of the review on the pull request)', () => {
    assert.equal(phases.indexOf('explanation'), phases.indexOf('decision') + 1);
    assert.equal(phases.indexOf('explanation'), phases.indexOf('baseline-checks') - 1);
    assert.deepEqual(phases.filter((phase) => phase !== 'survey' && !(fixPhases as readonly string[]).includes(phase) && !(answerPhases as readonly string[]).includes(phase)).slice(-2), ['explanation', 'report']);
    for (const group of [fixPhases, answerPhases, checkPhases, editingPhases, candidatePhases, deduplicationPhases, verificationPhases]) assert.ok(!(group as readonly string[]).includes('explanation'), group.join(', '));
  });

  it('put the checks on the base after the checks after the fixes and before the repair, which reads them (R1, TD1 of the facts before a merge)', () => {
    assert.equal(phases.indexOf('base-checks'), phases.indexOf('checks') + 1);
    assert.equal(phases.indexOf('base-checks'), phases.indexOf('repair') - 1);
    assert.deepEqual(phases.filter(isTreeCheckPhase), checkPhases.filter((phase) => phase !== 'base-checks'), 'every check phase but the base runs in the reviewed worktree');
  });

  it('put the documentation step after every fixer of the fixes and before their checks, with one unit named after it (R1 of the documentation step)', () => {
    assert.equal(phases.indexOf('documentation'), phases.indexOf('fixes') + 1);
    assert.equal(phases.indexOf('documentation'), phases.indexOf('checks') - 1);
    assert.equal(documentationUnitKey, singleUnitKey('documentation'));
  });

  it('put the decision after merge and rank and before the fix pass, in no group of phases: it runs no check, edits nothing, and records no candidate, deduplication or verdict', () => {
    assert.equal(phases.indexOf('decision'), phases.indexOf('merge-rank') + 1);
    assert.equal(phases.indexOf('decision'), phases.indexOf('explanation') - 1);
    for (const group of [fixPhases, checkPhases, editingPhases, candidatePhases, deduplicationPhases, verificationPhases]) assert.ok(!(group as readonly string[]).includes('decision'), group.join(', '));
  });

  it('split the fix pass and the answer pass into the phases that run checks and the phases that edit', () => {
    assert.deepEqual([...checkPhases, ...editingPhases].sort(), [...fixPhases, ...answerPhases].sort());
    assert.deepEqual(phases.filter(isCheckPhase), ['baseline-checks', 'checks', 'base-checks', 'repair-checks', 'answer-checks']);
    assert.deepEqual(phases.filter(isEditingPhase), ['fixes', 'documentation', 'repair', 'answer']);
    assert.deepEqual([...editingPhases], phases.filter(isEditingPhase), 'in the order of the phases');
  });

  it('give findings to the fixes and an answer pass only, the repair answering checks and the documentation step its items (TD4 of answers)', () => {
    assert.deepEqual(editingPhases.map((phase) => answeredUnits[phase]), ['finding', 'item', 'check', 'finding']);
    assert.deepEqual(editingPhases.filter(answersFindings), ['fixes', 'answer']);
  });

  it('let the run budget settle the fixes, the documentation step and the repair as not attempted, drop what no writer passed of the explanation, and block the answer pass before its launch (TD8 of answers, R8 of the documentation step, R18 of the review on the pull request)', () => {
    assert.deepEqual(phases.filter(isBudgetDegradingPhase), ['explanation', 'fixes', 'documentation', 'repair']);
    assert.deepEqual([...budgetDegradingPhases], ['fixes', 'documentation', 'repair'], 'the editing phases whose units the fix state leaves not attempted');
  });

  it('share the tree through claims and rounds in the fixes only, the documentation step, the repair and an answer pass being alone in it', () => {
    assert.deepEqual(phases.filter(isClaimingPhase), ['fixes']);
    assert.deepEqual([...claimingPhases], ['fixes']);
  });

  it('spell a cluster id c and a number from 1, and run the check kinds build first', () => {
    for (const id of ['c1', 'c12']) assert.ok(clusterIdSchema.safeParse(id).success, id);
    for (const id of ['c0', 'c', 'C1', 'g1', 'c01']) assert.ok(!clusterIdSchema.safeParse(id).success, id);
    assert.deepEqual(checkKinds, ['build', 'typecheck', 'lint', 'test']);
  });
});

describe('the outcomes of a check', () => {
  it('count failed and timeout as failing, and no other outcome nor a missing run', () => {
    assert.deepEqual(checkOutcomes.filter((outcome) => failedOrTimedOut(outcome)), ['failed', 'timeout']);
    assert.equal(failedOrTimedOut(null), false);
    assert.equal(failedOrTimedOut(undefined), false);
  });
});
