import test from 'node:test';
import assert from 'node:assert/strict';
import { TrainerCaseSource } from '../src/trainer-case-source.js';
const settings = { mode: 'center', depths: [3], any: false, colors: [0] };
const flush = () => new Promise((resolve) => setImmediate(resolve));
function fixture(options = {}) {
  const workers = [], loads = [], entries = [{ id: 'case' }];
  const source = new TrainerCaseSource({
    createWorker() {
      const worker = { requests: [], terminated: false,
        postMessage(data) { this.requests.push(data); },
        terminate() { this.terminated = true; },
        reply(data) { this.onmessage({ data }); } };
      workers.push(worker); return worker;
    },
    loadEntries: async (...args) => { loads.push(args); return entries; }, random: () => 0,
    ...options,
  });
  source.configure(settings);
  return { source, workers, loads, entries };
}

test('keeps one upcoming case, reuses its worker, and transfers each catalog once', async () => {
  const { source, workers, loads, entries } = fixture();
  const first = source.prepare();
  assert.equal(source.prepare(), first);
  await flush();
  assert.equal(workers.length, 1);
  assert.deepEqual(workers[0].requests[0].entries, entries);
  workers[0].reply({ case: { id: 1 } });
  assert.deepEqual(await first.promise, { id: 1 });
  assert.deepEqual(first.value, { id: 1 });
  source.consume(first);
  const next = source.prepare();
  assert.notEqual(next, first);
  assert.equal(workers.length, 1);
  assert.equal(workers[0].requests.length, 2);
  assert.equal(workers[0].requests[1].entries, undefined);
  assert.equal(loads.length, 1);
  workers[0].reply({ case: { id: 2 } });
  await next.promise;
  assert.equal(workers[0].requests.length, 2, 'a ready next case does not generate an unbounded backlog');
  source.dispose();
});

test('settings changes cancel old work and reject stale case consumption', async () => {
  const { source, workers } = fixture();
  const old = source.prepare(); await flush();
  source.configure({ ...settings, mode: 'arrow', colors: [7] });
  await assert.rejects(old.promise, { name: 'AbortError' });
  assert.ok(workers[0].terminated);
  assert.throws(() => source.consume(old), { name: 'AbortError' });
  const next = source.prepare(); await flush();
  workers[0].reply({ case: { stale: true } });
  assert.equal(next.value, null);
  assert.deepEqual(workers[1].requests[0].colors, [7]);
  assert.equal(workers[1].requests[0].mode, 'arrow');
  workers[1].reply({ case: { fresh: true } });
  assert.deepEqual(await next.promise, { fresh: true });
  source.dispose();
});

test('cancels catalog loading before it can create an obsolete worker', async () => {
  let signal;
  const { source, workers } = fixture({ loadEntries: (_mode, _depth, nextSignal) => {
    signal = nextSignal;
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () =>
      reject(Object.assign(new Error('cancelled'), { name: 'AbortError' }))));
  } });
  const pending = source.prepare();
  source.dispose();
  assert.ok(signal.aborted);
  await assert.rejects(pending.promise, { name: 'AbortError' });
  assert.equal(workers.length, 0);
});

test('background errors are deferred until consumption and retry uses a healthy worker', async () => {
  const { source, workers } = fixture();
  const first = source.prepare(); await flush();
  workers[0].reply({ error: 'Cannot generate this case.' });
  await flush();
  await assert.rejects(first.promise, /Cannot generate/);
  source.discard(first);
  const retry = source.prepare();
  workers[0].onerror();
  await assert.rejects(retry.promise, /Case generation failed/);
  source.discard(retry);
  const recovered = source.prepare();
  assert.equal(workers.length, 2);
  assert.ok(workers[1].requests[0].entries, 'a replacement worker receives its own catalog');
  workers[1].reply({ case: { recovered: true } });
  assert.deepEqual(await recovered.promise, { recovered: true });
  source.dispose();
});

test('any-depth prefetch skips catalogs and empty selections do not start work', async () => {
  const { source, workers, loads } = fixture();
  source.configure({ ...settings, colors: [] });
  assert.equal(source.prepare(), null);
  source.configure({ ...settings, depths: [] });
  assert.equal(source.prepare(), null);
  source.configure({ ...settings, any: true });
  const next = source.prepare();
  assert.equal(loads.length, 0);
  assert.equal(workers[0].requests[0].depth, 'any');
  workers[0].reply({ case: { any: true } });
  assert.deepEqual(await next.promise, { any: true });
  source.dispose();
});

test('hiding scrambles cancels physical preparation and excludes it from all subsequent prefetches', async () => {
  const { source, workers } = fixture();
  const physical = source.prepare(); await flush();
  assert.equal(workers[0].requests[0].includeScramble, true);
  source.configure({ ...settings, includeScramble: false });
  await assert.rejects(physical.promise, { name: 'AbortError' });
  assert.ok(workers[0].terminated);
  const virtual = source.prepare(); await flush();
  assert.equal(workers[1].requests[0].includeScramble, false);
  workers[1].reply({ case: { virtual: true } }); await virtual.promise;
  source.consume(virtual);
  assert.equal(workers[1].requests[1].includeScramble, false);
  source.dispose();
});
