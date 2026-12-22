import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { normalizeStickerBrightness } from '../src/sticker-brightness.js';
import { UNDEFINED_COLOR, stickerTint, stickerPaletteIndex } from '../src/vendor/viewer-colors.js';
import { candidateMask, solutionMask, stickerPositions, goalsFor, solved, FACES, applyMove, moves } from '../src/model/fto.js';
import { PuzzleMeshes } from '../src/vendor/puzzle-meshes.js';
import { projectionGeometry, InspectionProjection } from '../src/vendor/inspection-projection.js';
import { PuzzleViewer } from '../src/vendor/puzzle-viewer.js';

test('brightness defaults preserve the previous solver appearance and clamp saved settings', () => {
  assert.deepEqual(normalizeStickerBrightness(null), { trivial: 100, nonTrivial: 0 });
  assert.deepEqual(normalizeStickerBrightness({ trivial: -12, nonTrivial: 130 }), { trivial: 0, nonTrivial: 100 });
  assert.deepEqual(normalizeStickerBrightness({ trivial: NaN, nonTrivial: 42.5 }), { trivial: 100, nonTrivial: 43 });
  for (const face of FACES) {
    assert.equal(stickerTint(face.color, 0).getHexString(), UNDEFINED_COLOR.slice(1));
    assert.equal(stickerTint(face.color, 1).getHexString(), new THREE.Color(face.color).getHexString());
    const expected = new THREE.Color(UNDEFINED_COLOR).lerp(new THREE.Color(face.color), 0.5);
    assert.deepEqual(stickerTint(face.color, 0.5).toArray(), expected.toArray());
  }
});

test('switching solutions changes trivial identities without changing the relevant 18-piece set', () => {
  const targets = goalsFor(0).filter((g) => g.first.every(([slot, paint]) => solved[slot].color === paint)),
    positions = stickerPositions([]), relevant = candidateMask(0), masks = targets.map((g) => solutionMask(positions, g));
  assert.ok(masks.length >= 2);
  assert.ok([...masks[0]].some((id) => !masks[1].has(id)));
  for (const mask of masks) {
    const appearance = { trivial: relevant }, groups = [0, 0, 0];
    for (const sticker of solved) groups[Math.floor(stickerPaletteIndex(sticker, mask, appearance) / 8)]++;
    assert.deepEqual(groups, [21, 9, 42]);
    const moved = applyMove(solved, moves[2]);
    assert.deepEqual(moved.map((s) => stickerPaletteIndex(s, mask, appearance)), solved.map((s) => stickerPaletteIndex(s, mask, appearance)));
    const projected = projectionGeometry(3, moved, mask, null, appearance).flatMap((face) => face.colors).filter((c) => c >= 0);
    assert.deepEqual([0, 1, 2].map((group) => projected.filter((c) => Math.floor(c / 8) === group).length), groups);
  }
});

test('main puzzle materials independently tint trivial and non-trivial stickers', () => {
  const materials = FACES.map((f) => new THREE.MeshBasicMaterial({ color: f.color })), body = new THREE.MeshBasicMaterial(),
    geometry = new PuzzleMeshes(new THREE.Scene(), materials, body), appearance = {
      trivial: candidateMask(0), trivialBrightness: 0.35, nonTrivialBrightness: 0.1,
    }, target = goalsFor(0).find((g) => g.first.every(([slot, paint]) => solved[slot].color === paint));
  const mask = solutionMask(stickerPositions([]), target);
  geometry.update(3, solved, [], mask, appearance);
  geometry.refreshDimColors();
  geometry.dimMaterials.forEach((material, i) => assert.deepEqual(material.color.toArray(),
    stickerTint(materials[i % 8].color, i < 8 ? 0.35 : 0.1).toArray()));
  const changed = { ...appearance, trivialBrightness: 1, nonTrivialBrightness: 0 };
  geometry.update(3, solved, [], mask, changed); geometry.refreshDimColors();
  geometry.dimMaterials.forEach((material, i) => assert.equal(material.color.getHexString(),
    i < 8 ? materials[i % 8].color.getHexString() : UNDEFINED_COLOR.slice(1)));
  geometry.dispose(); materials.forEach((material) => material.dispose()); body.dispose();
});

test('rear vertex colors use the same brightness groups and update while the camera is stationary', () => {
  const projection = new InspectionProjection(new THREE.Scene()), camera = new THREE.PerspectiveCamera();
  camera.position.set(6, 5, 7); camera.lookAt(0, 0, 0); projection.setVisible(true);
  const target = goalsFor(0).find((g) => g.first.every(([slot, paint]) => solved[slot].color === paint)),
    mask = solutionMask(stickerPositions([]), target), palette = Object.fromEntries(FACES.map((f) => [f.name, f.color]));
  for (const brightness of [[0.3, 0.1], [0, 1], [1, 0]]) {
    const appearance = { trivial: candidateMask(0), trivialBrightness: brightness[0], nonTrivialBrightness: brightness[1] };
    projection.render({ size: 3, state: solved, colors: palette, camera, selection: mask, appearance });
    const faces = projectionGeometry(3, solved, mask, null, appearance);
    faces.forEach((face, i) => {
      const actual = projection.activeMeshes[i].geometry.attributes.color.array;
      face.colors.forEach((code, triangle) => {
        const expected = code < 0 ? new THREE.Color('#000000') : code < 8 ? new THREE.Color(FACES[code].color)
          : stickerTint(FACES[code % 8].color, code < 16 ? brightness[0] : brightness[1]);
        expected.toArray().forEach((channel, axis) => assert.ok(Math.abs(actual[triangle * 9 + axis] - channel) < 1e-6));
      });
    });
  }
  projection.dispose();
});

test('live appearance changes redraw the current partial turn without resetting playback', () => {
  const viewer = Object.create(PuzzleViewer.prototype), motions = [{ move: moves[2], progress: 0.43 }], appearance = { trivialBrightness: 0.3 };
  viewer.motions = motions;
  viewer.render = (value) => assert.equal(value, motions);
  viewer.setStickerAppearance(appearance);
  assert.equal(viewer.appearance, appearance);
});
