import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { axisNames, readSeverityValues, severityAxes, severityOf, severityTable, valuesRead, type SeverityReading, type SeverityValues } from '../../src/replay/severity-values.ts';
import { fragmentsDirectoryName, repositoryRolesRoot } from '../../src/roles/assemble.ts';

describe('the severity table', () => {
  it('has the values and the cells of the rubric that merge-rank is given, so the prompt and the count cannot drift apart', () => {
    const list = readFileSync(join(repositoryRolesRoot(), fragmentsDirectoryName, 'phase4-list.md'), 'utf8');
    const rubric = list.slice(list.indexOf('**Give each finding a severity**'), list.indexOf('How sure the verdict is'));
    assert.deepEqual([...rubric.matchAll(/^- `([a-z-]+)`: /gm)].map((match) => match[1]), axisNames.flatMap((axis) => [...severityAxes[axis]]));
    const columns = /^\| effect \\ reach +\|(.*)\|$/m.exec(rubric)![1]!.split('|').map((cell) => cell.trim());
    const rows = [...rubric.matchAll(/^\| `([a-z]+)` +\|(.*)\|$/gm)].map((row) => [row[1]!, Object.fromEntries(row[2]!.split('|').map((cell, index) => [columns[index]!, cell.trim()]))] as const);
    assert.deepEqual(Object.fromEntries(rows), severityTable);
  });

  it('raises a severity one step for unnoticed, except for a cost and for no effect, and lowers it one step for self-fixed', () => {
    const grid = severityAxes.effect.map((effect) => severityAxes.reach.map((reach) => severityAxes.recovery.map((recovery) => severityOf({ effect, reach, recovery }).severity).join(' ')));
    // Each cell gives the severity for self-fixed, needs-fix and unnoticed.
    assert.deepEqual(grid, [
      ['major critical critical', 'major critical critical', 'minor major critical'],
      ['major critical critical', 'minor major critical', 'minor minor major'],
      ['minor major major', 'minor minor minor', 'minor minor minor'],
      ['minor minor minor', 'minor minor minor', 'minor minor minor'],
    ]);
    assert.deepEqual(severityOf({ effect: 'wrong', reach: 'common', recovery: 'unnoticed' }), { table: 'major', severity: 'critical' }, 'the cell of the table is given beside the severity');
  });
});

describe('readSeverityValues', () => {
  const values: SeverityValues = { effect: 'wrong', reach: 'common', recovery: 'needs-fix' };
  /** The reading as one word for each axis: its value, or what the text names in brackets. */
  const words = (reading: SeverityReading): string => axisNames.map((axis) => { const of = reading[axis]; return of.kind === 'read' ? of.value : `[${of.named.join(' ')}]`; }).join(', ');

  it('reads the three values in each form that a recorded reason gives them', () => {
    for (const reason of [
      'Effect wrong: the caller gets null. Reach common: the README shows it. Recovery needs-fix: the command crashes.',
      'Effect `wrong`: x. Reach `common`: y. Recovery `needs-fix`: z.',
      'Effect: wrong, x; reach: common, y; recovery: needs-fix, z.',
      'effect=wrong, reach=common, recovery=needs-fix',
      'The effect is `wrong`, the reach is common and the recovery is "needs-fix".',
      '**Effect:** wrong. **Reach**: *common*. **Recovery: needs-fix**.',
      'Effect _wrong_. Reach __common__. Recovery _needs-fix_.',
      '_Effect_: wrong. __Reach__: common. _Recovery_: needs-fix.',
      '__Effect: wrong__, __Reach: common__, _Recovery is needs-fix_',
      'Effect _is_ wrong. Reach _is_ common. Recovery _is_ needs-fix.',
      'Effect wrong (loss also fits; the lower is taken). Reach common, since always does not hold. Recovery needs-fix, not unnoticed.',
      'Effect wrong. Reach common. Recovery needs-fix. So the effect wrong at the reach common is major.',
      'Effect `wrong` of the kind that the caller sees. Reach: **common** of late. Recovery _needs-fix_ _of_ course.',
    ]) assert.deepEqual(valuesRead(readSeverityValues(reason)), values, reason);
  });

  it('reads no value from a reason that does not give exactly one, and keeps the values it names', () => {
    for (const [reason, expected] of [
      ['fake reason', '[], [], []'],
      ['Effect `none` to `costly`: x. Reach rare. Recovery self-fixed.', '[none costly], rare, self-fixed'],
      ['Effect: `none` and `costly` both fit. Reach: always/common. Recovery: needs-fix or unnoticed.', '[none costly], [always common], [needs-fix unnoticed]'],
      ['Effect costly for a comma. Effect wrong for a pipe. Reach rare. Recovery unnoticed.', '[costly wrong], rare, unnoticed'],
      ['Effect none. Reach: n/a. Recovery: not applicable.', 'none, [], []'],
      ['Effect `degraded`. Reach `ordinary`. Recovery `operator`.', '[], [], []'],
      ['The effect is not loss. The reach of this is common. Recovery: for the other row, needs-fix.', '[], [], []'],
      ['Effect wrong-headed. Reach rarely. Recovery needs-fixing.', '[], [], []'],
      ['Effect: none of the callers sees it. Reach and recovery do not raise it.', '[], [], []'],
      ['Effect: _none_ of the callers sees it. Reach: rare of late. Recovery: unnoticed of course.', '[], [], []'],
      ['Effect: `none` _of_ the callers sees it. Reach `rare`. Recovery `unnoticed`.', '[], rare, unnoticed'],
      ['Effect _none_ to _costly_. Reach _always_/_common_. Recovery _needs-fix_ or _unnoticed_.', '[none costly], [always common], [needs-fix unnoticed]'],
      ['The side_effect wrong, the out_of_reach common and the _auto_recovery needs-fix.', '[], [], []'],
      ['The effect_wrong, the reach__common and the recovery_needs-fix.', '[], [], []'],
      ['Effect wrong_thing. Reach _rare_case_. Recovery unnoticed__2.', '[], [], []'],
    ] as const) {
      assert.equal(words(readSeverityValues(reason)), expected, reason);
      assert.equal(valuesRead(readSeverityValues(reason)), null, 'one axis that is not read leaves the finding with no values');
    }
  });

  it('reads a reason of the longest length the schema allows without a stall, whatever run of marks it holds', () => {
    for (const [start, run, expected] of [
      ['effect', '*', '[], [], []'],
      ['effect', ' *', '[], [], []'],
      ['effect:', '*', '[], [], []'],
      ['effect none', '*', 'none, [], []'],
      ['', '_', '[], [], []'],
      ['effect', '_', '[], [], []'],
      ['effect none', '_', 'none, [], []'],
    ] as const) {
      const reason = start + run.repeat(Math.floor((2000 - start.length) / run.length));
      const from = performance.now();
      assert.equal(words(readSeverityValues(reason)), expected, start);
      const ms = performance.now() - from;
      // The read takes about a millisecond. One whose work grows with the cube of the run takes seconds.
      assert.ok(ms < 1000, `${start} and a run of "${run}" took ${ms.toFixed(0)} ms`);
    }
  });
});
