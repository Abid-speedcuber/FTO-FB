import test from 'node:test';
import assert from 'node:assert/strict';
import { solverFinishHold, solverFinishMarker } from '../src/solver-finish-hold.js';
import { goalsFor, FACES, solved, physicalGroups, parseScramble } from '../src/model/fto.js';
import { FRAMES } from '../src/vendor/orientation.js';
import { formatRelativeHold } from '../src/view-notation.js';

const pieces = physicalGroups(), centers = new Set(pieces.filter((p) => p.length === 1).flat());

test('all solver modes and colors finish with their center facing front and their triplet or FB gap on top', () => {
  for (const mode of ['fb', 'arrow', 'fc+1', 'pseudo-arrow', 'pseudo-fc+1', 'fc']) for (let color = 0; color < 8; color++) {
    for (const target of goalsFor(color, mode)) {
      const solution = { target, color, moves: parseScramble("R U R'") }, hold = solverFinishHold(solution, mode);
      const front = FACES.findIndex((face) => face.name === hold.front);
      assert.ok(target.firstCenter.filter(([slot, paint]) => centers.has(slot) && paint === color)
        .every(([slot]) => Math.floor(slot / 9) === front));
      assert.equal(solverFinishMarker(solution, mode, hold), mode === 'fc' ? 'F' : '');
      if (mode === 'fc') continue;
      const slots = new Set(target.plusOne.map(([slot]) => slot)), corner = pieces.find((p) => p.length === 4 && p.every((slot) => slots.has(slot)));
      const tip = solved[corner[0]].vertices.find((point) => point.some((v) => Math.abs(v) === 3));
      const score = (frame) => FACES.find((f) => f.name === frame.up).normal.reduce((sum, v, i) => sum + v * tip[i], 0);
      assert.equal(score(hold), Math.max(...FRAMES.filter((f) => f.front === hold.front && f.notation === 'CIF').map(score)));
      if (mode === 'fb') assert.ok(corner.every((slot) => !target.first.some(([s]) => s === slot)), 'FB aligns the excluded triplet at the top');
    }
  }
});

test('solver markers are relative to the live camera hold, including empty solutions', () => {
  for (const mode of ['fb', 'fc', 'pseudo-arrow']) {
    const solution = { target: goalsFor(0, mode)[0], color: 0, moves: [] }, target = solverFinishHold(solution, mode);
    for (const frame of FRAMES) {
      const relative = formatRelativeHold(frame, target);
      assert.equal(solverFinishMarker(solution, mode, frame), mode === 'fc' ? relative.slice(1, -1).split(',')[1]
        : relative === '{U,F}' ? '' : relative);
    }
  }
});

test('First center solver destinations depend only on the front face, not the finishing roll', () => {
  for (const target of goalsFor(0, 'fc')) {
    const solution = { target, color: 0, moves: [] }, hold = solverFinishHold(solution, 'fc');
    for (const frame of FRAMES.filter((frame) => frame.front === hold.front)) assert.equal(solverFinishMarker(solution, 'fc', frame), 'F');
  }
});
