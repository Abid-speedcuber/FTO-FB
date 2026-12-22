import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PuzzleViewer } from '../src/vendor/puzzle-viewer.js';
import { completedTurn, highlightedTurn, seekTiming, seekCursor, angularPosition } from '../src/playback-timeline.js';

function animationClock(t) {
  const callbacks = new Map(); let serial = 0;
  t.mock.method(globalThis, 'requestAnimationFrame', (callback) => { callbacks.set(++serial, callback); return serial; });
  t.mock.method(globalThis, 'cancelAnimationFrame', (id) => callbacks.delete(id));
  return (time) => { const batch = [...callbacks.values()]; callbacks.clear(); batch.forEach((callback) => callback(time)); };
}
// Node has no native RAF, but the viewer uses browser timestamps rather than timers.
globalThis.requestAnimationFrame ??= () => {};
globalThis.cancelAnimationFrame ??= () => {};

test('seeking stays fast through turn boundaries and slows only near the destination', (t) => {
  const tick = animationClock(t), viewer = Object.create(PuzzleViewer.prototype), frames = [0, 1, 2, 3, 4],
    moves = Array.from({ length: 4 }, (_, id) => ({ id }));
  let draws = [], highlights = [];
  viewer.setPuzzle = (size, frame, selection, motions) => draws.push({ frame, motions });
  const timing = seekTiming(0, 4, 450, true);
  assert.ok(Math.abs(timing.duration - 838.3928571428571) < 1e-8);
  assert.equal(timing.fastDistance, 2.75);
  assert.equal(timing.lastDuration, 600);
  const speed = (time) => (angularPosition(seekCursor(timing, time + 0.01)) - angularPosition(seekCursor(timing, time - 0.01))) / 0.02;
  for (const time of [74.99, 75.01, 149.99, 150.01, timing.fastDuration]) assert.ok(Math.abs(speed(time) - 1 / 75) < 1e-5,
    'angular speed does not stop and restart at individual turn boundaries');
  const lastStart = timing.fastDuration + timing.transitionDuration;
  assert.ok(Math.abs(angularPosition(seekCursor(timing, lastStart)) - 3) < 1e-8);
  assert.ok(Math.abs(speed(lastStart) - 1 / 450) < 1e-6, 'last turn starts at normal angular speed, without stopping');
  assert.ok(speed(timing.duration - 30) < 1 / 450 / 5, 'last turn gently slows to rest');
  viewer.animatePlayback(frames, null, moves, 0, 4, timing, (cursor) => highlights.push(completedTurn(cursor)));
  for (let time = 0; time <= 2000; time += 20) tick(time);
  assert.deepEqual([...new Set(highlights)], [null, 0, 1, 2, 3]);
  assert.deepEqual([...new Set(draws.flatMap((d) => d.motions.map((m) => m.move.id)))], [0, 1, 2, 3]);
  assert.deepEqual(draws.at(-1), { frame: 4, motions: [] });
  draws = []; highlights = [];
  viewer.animatePlayback(frames, null, moves, 4, 1, seekTiming(4, 1, 450, true), (cursor) => highlights.push(completedTurn(cursor)));
  for (let time = 3000; time <= 5000; time += 20) tick(time);
  assert.deepEqual([...new Set(highlights)], [3, 2, 1, 0]);
  assert.deepEqual([...new Set(draws.flatMap((d) => d.motions.map((m) => m.move.id)))], [3, 2, 1]);
  assert.deepEqual(draws.at(-1), { frame: 1, motions: [] });
  assert.equal(seekTiming(0, 1), 450);
  const partial = seekTiming(1.5, 2, 500, true);
  assert.ok(Math.abs(angularPosition(seekCursor(partial, 0)) - angularPosition(1.5)) < 1e-10);
  assert.equal(completedTurn(0), null);
  assert.equal(completedTurn(0.9), null);
  assert.equal(completedTurn(1), 0);
});

test('two- and three-move jumps have readable early turns without slowing longer jumps', () => {
  for (const distance of [2, 3]) {
    const forward = seekTiming(0, distance, 450, true), backward = seekTiming(distance, 0, 450, true);
    assert.equal(forward.moveDuration, 225);
    assert.equal(forward.lastDuration, 600);
    assert.equal(backward.duration, forward.duration);
    assert.equal(seekCursor(forward, forward.duration), distance);
    assert.equal(seekCursor(backward, backward.duration), 0);
  }
  assert.equal(seekTiming(0, 4, 450, true).moveDuration, 75);
  assert.ok(seekTiming(0, 3.5, 450, true).moveDuration > 75);
});

test('moving highlights follow the turn in flight; settled highlights describe the completed state', () => {
  assert.equal(highlightedTurn(0.5, 0, 4), 0);
  assert.equal(highlightedTurn(1.5, 0, 4), 1);
  assert.equal(highlightedTurn(3.5, 4, 1), 3);
  assert.equal(highlightedTurn(3, 4, 1), 2);
  assert.equal(highlightedTurn(4, 0, 4), 3);
  assert.equal(highlightedTurn(1, 4, 1), 0);
  assert.equal(highlightedTurn(0, 4, 0), null);
  assert.equal(completedTurn(0.5), null);
  assert.equal(completedTurn(1.5), 0);
});

test('single-step rewinds preserve partial geometry, reach exact endpoints, and can be interrupted', (t) => {
  const tick = animationClock(t), viewer = Object.create(PuzzleViewer.prototype), draws = [], cursors = [];
  const frames = ['start', 'middle', 'end'], moves = [{ dir: 1 }, { dir: -1 }];
  viewer.setPuzzle = (size, frame, selection, motions) => draws.push({ frame, motions });
  let finished = 0;
  viewer.animatePlayback(frames, null, moves, 1, 0, 400, (cursor) => cursors.push(cursor), () => finished++);
  tick(0); tick(200);
  assert.deepEqual(draws.at(-1), { frame: 'start', motions: [{ move: moves[0], progress: 0.5 }] });
  viewer.cancelPlaybackAnimation(); tick(400);
  assert.equal(finished, 0);
  viewer.animatePlayback(frames, null, moves, cursors.at(-1), 0, 200, () => {}, () => finished++);
  tick(500); assert.equal(draws.at(-1).motions[0].progress, 0.5);
  tick(600); assert.equal(draws.at(-1).motions[0].progress, 0.25);
  tick(700); assert.deepEqual(draws.at(-1), { frame: 'start', motions: [] });
  assert.equal(finished, 1);
});

test('delayed render frames cannot skip all the intervening moves in a quick seek', (t) => {
  const tick = animationClock(t), viewer = Object.create(PuzzleViewer.prototype), seen = [];
  viewer.setPuzzle = () => {};
  viewer.animatePlayback([0, 1, 2, 3, 4], null, [{}, {}, {}, {}], 0, 4, 480,
    (cursor) => seen.push(completedTurn(cursor)));
  for (let time = 0; time <= 8000; time += 1000) tick(time);
  assert.deepEqual([...new Set(seen)], [null, 0, 1, 2, 3]);
});

test('camera rotations interpolate rotation and zoom, retarget smoothly, and cancel cleanly', (t) => {
  const tick = animationClock(t), viewer = Object.create(PuzzleViewer.prototype);
  viewer.controls = { rotation: new THREE.Quaternion(), radius: 10, update() {} };
  const target = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 2 / 3);
  let finished = 0;
  viewer.animateView({ rotation: target.toArray(), radius: 12 }, 400, () => finished++);
  tick(0); tick(200);
  assert.ok(Math.abs(viewer.controls.rotation.angleTo(target) - Math.PI / 3) < 1e-7);
  assert.equal(viewer.controls.radius, 11);
  const intermediate = viewer.controls.rotation.clone();
  viewer.animateView({ rotation: new THREE.Quaternion().toArray(), radius: 10 }, 400, () => finished++);
  tick(250); assert.ok(viewer.controls.rotation.angleTo(intermediate) < 1e-7);
  tick(650); assert.equal(finished, 1); assert.equal(viewer.viewTarget, null);
  viewer.animateView({ rotation: target.toArray() }, 400, () => finished++);
  tick(700); tick(800); viewer.cancelViewAnimation(); const cancelled = viewer.controls.rotation.clone();
  tick(1100); assert.deepEqual(viewer.controls.rotation.toArray(), cancelled.toArray());
  assert.equal(viewer.viewTarget, null); assert.equal(finished, 1);
});
