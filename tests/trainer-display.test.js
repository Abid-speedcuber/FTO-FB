import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeTrainerDisplay } from '../src/trainer-display.js';

test('trainer display preferences default to showing scrambles and preserve the independent help preference', () => {
  assert.deepEqual(normalizeTrainerDisplay(null), { hideScramble: false, hideHowTo: false });
  assert.deepEqual(normalizeTrainerDisplay({ hideScramble: true }), { hideScramble: true, hideHowTo: false });
  assert.deepEqual(normalizeTrainerDisplay({ hideScramble: false, hideHowTo: true }), { hideScramble: false, hideHowTo: true });
});

test('the real trainer worker returns a virtual case without invoking physical scramble generation when disabled', async (t) => {
  const previous = globalThis.self; let result, seed = 97;
  globalThis.self = { postMessage: (data) => { result = data; } };
  t.after(() => { if (previous === undefined) delete globalThis.self; else globalThis.self = previous; });
  t.mock.method(Math, 'random', () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296));
  await import('../src/trainer.worker.js');
  const entries = JSON.parse(await readFile(new URL('../public/cases/center/3.json', import.meta.url), 'utf8'));
  self.onmessage({ data: { mode: 'center', depth: 3, colors: [0], entries, includeScramble: false } });
  assert.equal(result.error, undefined);
  assert.equal(result.case.solution.length, 3);
  assert.equal(result.case.scramble, undefined);
  assert.equal(result.case.scrambleIntended, undefined);
});
