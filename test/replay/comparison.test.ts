import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EvidenceError } from '../../src/checkpoint/errors.ts';
import { comparedOrReason, costSection } from '../../src/replay/comparison.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';

describe('costSection', () => {
  it('tells a side whose cost is not known from one for which no worker ran and from one that reported no cost', () => {
    const spend = { workers: 1, seconds: 2, costUsd: null, costUnreported: 1, inputTokens: 7, cachedInputTokens: 0, outputTokens: 2 };
    assert.deepEqual(costSection('not known', null).filter((line) => /^\| (Workers|USD) /.test(line)), ['| Workers | not known | no worker ran |', '| USD | not known | no worker ran |']);
    assert.ok(costSection(spend, 'not known').includes('| USD | not reported | not known |'));
  });
});

describe('comparedOrReason', () => {
  const failing = (error: Error) => () => comparedOrReason(() => {
    throw error;
  });

  it('gives what the comparison says, and the reason when the recorded prompt is missing or cannot be read back', () => {
    assert.equal(comparedOrReason(() => false), false);
    assert.deepEqual(failing(new EvidenceError('the file is missing'))(), { notCompared: 'the file is missing' });
    assert.deepEqual(failing(new ReplayRefusedError('the prompt has no task'))(), { notCompared: 'the prompt has no task' });
  });

  it('lets any other error through', () => {
    assert.throws(failing(new TypeError('a defect')), /^TypeError: a defect$/);
  });
});
