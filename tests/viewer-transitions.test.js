import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PuzzleViewer } from '../src/vendor/puzzle-viewer.js';

function animationClock(t) {
  const callbacks = new Map(); let serial = 0;
  t.mock.method(globalThis, 'requestAnimationFrame', (callback) => { callbacks.set(++serial, callback); return serial; });
  t.mock.method(globalThis, 'cancelAnimationFrame', (id) => callbacks.delete(id));
  return (time) => { const batch = [...callbacks.values()]; callbacks.clear(); batch.forEach((callback) => callback(time)); };
}
// Node has no native RAF, but the viewer uses browser timestamps rather than timers.
globalThis.requestAnimationFrame ??= () => {};
globalThis.cancelAnimationFrame ??= () => {};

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
