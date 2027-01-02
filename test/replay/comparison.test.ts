import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EvidenceError } from '../../src/checkpoint/errors.ts';
import { comparedOrReason } from '../../src/replay/comparison.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';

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
