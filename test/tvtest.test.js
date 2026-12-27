import test from 'node:test';
import assert from 'node:assert/strict';
import { verdict, bottleneck } from '../src/tvtest/verdict.js';

const r = (fps, work = 10) => ({ fps, work });

test('TV test: the verdict follows the measured speed', () => {
  const all = (f) => ({ m540: r(f), m720: r(f), m1080: r(f), two: r(f), city: r(f) });
  assert.match(verdict({ ...all(60), full: r(58) }, true).title, /full game/);
  assert.match(verdict({ ...all(60), full: r(30) }, true).title, /Low graphics/);
  assert.match(verdict(all(32), true).title, /needs TV mode/);
  assert.match(verdict(all(15), true).title, /might/);
  assert.match(verdict({ m540: r(6), m720: r(4) }, true).title, /Too slow/);
  assert.match(verdict(all(32), false).text, /older browsers/);
});

test('TV test: tells pixels from frame preparation', () => {
  assert.match(bottleneck({ m540: r(1, 52), m720: r(1, 92), m1080: r(1, 207) }), /^Pixels \(100 %/);
  assert.match(bottleneck({ m540: r(1, 40), m720: r(1, 40), m1080: r(1, 40) }), /^Preparing frames \(100 %/);
  assert.match(bottleneck({ m540: r(1, 40), m720: r(1, 80) }), /./);
  assert.equal(bottleneck({}), 'Unknown');
});
