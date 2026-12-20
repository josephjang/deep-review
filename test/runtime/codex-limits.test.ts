import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { codexLimit, codexLimitReason } from '../../src/runtime/codex-limits.ts';

/** The message of each turn.failed of run 4d4382e8 (Codex 0.178.0), with the apostrophe U+2019 that Codex wrote. */
const usageLimit = 'You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at Dec 19th, 2026 2:02 PM.';
/** The message of the runs of #98 (Codex 0.160.0). */
const rateLimit = 'exceeded retry limit, last status: 429 Too Many Requests';

describe('codexLimit (R1, R2 of the limits of Codex)', () => {
  it('reads the usage limit of run 4d4382e8 with its reset, and gives the reason of R1', () => {
    const limit = codexLimit(usageLimit);
    assert.deepEqual(limit, { kind: 'usage', text: usageLimit, reset: 'Dec 19th, 2026 2:02 PM' });
    assert.equal(codexLimitReason(limit!), `Codex reported a usage limit of the provider, which resets Dec 19th, 2026 2:02 PM: ${usageLimit}`);
  });

  it('reads the same message with the apostrophe U+0027, and in capital letters, with the same reset', () => {
    const straight = usageLimit.replace('’', '\'');
    assert.deepEqual(codexLimit(straight), { kind: 'usage', text: straight, reset: 'Dec 19th, 2026 2:02 PM' });
    const capitals = usageLimit.toUpperCase();
    assert.deepEqual(codexLimit(capitals), { kind: 'usage', text: capitals, reset: 'DEC 19TH, 2026 2:02 PM' });
  });

  it('reads a usage limit without "try again at" with no reset, and gives no clause "which resets"', () => {
    const text = 'You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits.';
    const limit = codexLimit(text);
    assert.deepEqual(limit, { kind: 'usage', text, reset: null });
    assert.equal(codexLimitReason(limit!), `Codex reported a usage limit of the provider: ${text}`);
  });

  it('ends the reset at the end of its sentence', () => {
    assert.equal(codexLimit('You’ve hit your usage limit. Try again at 3:15 PM. Upgrade to Pro for more.')?.reset, '3:15 PM');
    assert.equal(codexLimit('You’ve hit your usage limit, try again at 3:15 PM\nmore')?.reset, '3:15 PM');
    assert.equal(codexLimit('You’ve hit your usage limit, try again at 3 PM!')?.reset, '3 PM', 'a "!" ends the sentence');
    assert.equal(codexLimit('You’ve hit your usage limit, try again at 3 PM? Upgrade to Pro for more.')?.reset, '3 PM', 'a "?" ends the sentence');
  });

  it('keeps a period that abbreviates in the reset, since no capital letter follows it', () => {
    assert.equal(codexLimit('You’ve hit your usage limit. Try again at Dec. 19th, 2026 2:02 PM.')?.reset, 'Dec. 19th, 2026 2:02 PM');
    assert.equal(codexLimit('You’ve hit your usage limit. Try again at 2:02 a.m. tomorrow.')?.reset, '2:02 a.m. tomorrow');
    assert.equal(codexLimit('You’ve hit your usage limit. Try again at 2:02 a.m. Upgrade to Pro for more.')?.reset, '2:02 a.m', 'a capital letter after it ends the sentence');
  });

  it('reads an empty reset as none', () => {
    assert.equal(codexLimit('You’ve hit your usage limit. Try again at .')?.reset, null);
  });

  it('reads the 429 of #98 with no reset, and gives the reason of R2', () => {
    const limit = codexLimit(rateLimit);
    assert.deepEqual(limit, { kind: 'rate', text: rateLimit, reset: null });
    assert.equal(codexLimitReason(limit!), 'Codex reported a rate limit of the provider: exceeded retry limit, last status: 429 Too Many Requests');
  });

  it('reads a 429 in any case, as it does the usage limit', () => {
    const lower = 'exceeded retry limit, last status: 429 too many requests';
    assert.deepEqual(codexLimit(lower), { kind: 'rate', text: lower, reset: null });
    assert.equal(codexLimit('HTTP 429'), null, 'the status code alone names no limit');
  });

  it('reads a message that names both as the usage limit', () => {
    assert.equal(codexLimit(`${rateLimit}; ${usageLimit}`)?.kind, 'usage');
  });

  it('is null for every other message, a quota of Codex that no run showed among them (NG3)', () => {
    for (const text of ['quota', 'Quota exceeded. Check your plan and billing details.', 'stream disconnected before completion', '500 Internal Server Error', '']) assert.equal(codexLimit(text), null, text);
  });
});
