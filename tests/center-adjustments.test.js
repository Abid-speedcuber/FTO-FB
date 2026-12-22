import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { leadingFaceAdjustments } from '../src/model/center-adjustments.js';
import { partialTarget, applyPartial, casePlayback } from '../src/model/cases.js';
import { parseScramble, permutations, solved, slotKey, physicalGroups } from '../src/model/fto.js';
import { casePresentation } from '../src/case-catalog.js';
import { caseMirror, statePattern, transformCase, rotatedCaseMoves } from '../src/model/case-symmetry.js';
const manifest = JSON.parse(await readFile(new URL('../public/cases/manifest.json', import.meta.url), 'utf8')),
  rows = JSON.parse(await readFile(new URL('../public/cases/center/4.json', import.meta.url), 'utf8')),
  definition = manifest.modes.center;

test('green classification finds an adjusting three-move continuation without overriding opening colors', async () => {
  const example = casePresentation(rows[7], definition, 'center').solutions.find((s) => s.depthThreeAdjustments);
  assert.deepEqual(example.moves, parseScramble("R' F' B' L"));
  assert.equal(example.faceAdjustments, 0);
  assert.equal(example.depthThreeAdjustments, 1);
  for (const [mode, def] of Object.entries(manifest.modes)) {
    const entries = JSON.parse(await readFile(new URL(`../public/cases/${mode}/4.json`, import.meta.url), 'utf8'));
    const qualifying = entries.find((entry) => casePresentation(entry, def, mode).solutions.some((s) => s.depthThreeAdjustments));
    assert.ok(qualifying, `${mode} has a green example`);
    for (const mirrored of [false, true]) {
      const p = casePresentation(qualifying, def, mode, mirrored);
      for (const s of p.solutions) {
        const afterFirst = statePattern(applyPartial(partialTarget(p.state), s.moves.slice(0, 1)));
        assert.equal(s.depthThreeAdjustments, s.faceAdjustments || s.moves.length !== 4 ? 0
          : leadingFaceAdjustments(afterFirst, s.moves.slice(1)));
      }
    }
    const shorter = JSON.parse(await readFile(new URL(`../public/cases/${mode}/3.json`, import.meta.url), 'utf8'));
    for (const entry of shorter.slice(0, 12)) assert.ok(casePresentation(entry, def, mode).solutions.every((s) => s.depthThreeAdjustments === 0),
      'adjustments at remaining depth two do not turn three-movers green');
  }
  assert.ok(casePresentation(rows[0], definition, 'center').solutions.every((s) => s.depthThreeAdjustments === 0),
    'blue and red opening adjustments take priority');
});

test('classifies the supplied single-adjustment, cross-layer, and mixed examples per algorithm', () => {
  const first = casePresentation(rows[0], definition, 'center');
  assert.deepEqual(first.solutions.map((s) => s.faceAdjustments), [1, 2, 1]);
  const fifth = casePresentation(rows[4], definition, 'center');
  assert.deepEqual(fifth.solutions.map((s) => s.faceAdjustments), [0, 0]);
  const mixedMirror = casePresentation(rows[6], definition, 'center', true);
  assert.deepEqual(mixedMirror.solutions.map((s) => s.faceAdjustments), [0, 2, 0]);
});

test('adjustments follow actual piece dynamics, not an opening-face name list', () => {
  const first = casePresentation(rows[0], definition, 'center'), state = first.state,
    algorithm = first.solutions[0].moves, whites = state.filter(([, c]) => c === 0).map(([slot]) => slot);
  assert.ok(whites.some((slot) => permutations[algorithm[0]][slot] !== slot));
  assert.ok(whites.every((slot) => Math.floor(permutations[algorithm[0]][slot] / 9) === Math.floor(slot / 9)));
  // Companion edge stickers can change side faces without changing the white pattern.
  assert.ok(state.filter(([, c]) => c !== 0).some(([slot]) =>
    Math.floor(permutations[algorithm[0]][slot] / 9) !== Math.floor(slot / 9)));
  const fifth = casePresentation(rows[4], definition, 'center');
  assert.equal(leadingFaceAdjustments(fifth.state, algorithm), 0, 'the same U turn is not an adjustment in every case');
  assert.equal(leadingFaceAdjustments([], algorithm), 0);
  assert.equal(leadingFaceAdjustments(state, []), 0);
});

test('ignores undefined stickers and agrees with independent animated sticker geometry', () => {
  const slotIds = new Map(solved.map((s) => [slotKey(s.vertices), s.id]));
  for (const entry of rows.slice(0, 40)) for (const mirrored of [false, true]) {
    const presentation = casePresentation(entry, definition, 'center', mirrored);
    for (const solution of presentation.solutions) {
      const { frames, mask } = casePlayback(presentation.state, solution.moves);
      const whites = frames[0].filter((s) => mask.has(s.id) && s.color === 0).map((s) => s.id);
      let expected = 0;
      for (let i = 0; i < solution.moves.length; i++) {
        const previous = new Map(frames[i].map((s) => [s.id, slotIds.get(slotKey(s.vertices))])),
          next = new Map(frames[i + 1].map((s) => [s.id, slotIds.get(slotKey(s.vertices))]));
        if (whites.every((id) => previous.get(id) === next.get(id)) ||
            whites.some((id) => Math.floor(previous.get(id) / 9) !== Math.floor(next.get(id) / 9))) break;
        expected++;
      }
      assert.equal(solution.faceAdjustments, expected);
    }
  }
});

test('classification is invariant under regrips and mirrors', () => {
  const mirror = caseMirror(definition);
  for (const entry of rows.slice(0, 12)) for (const solution of entry.solutions) {
    const state = partialTarget(entry.state), moves = parseScramble(solution.algorithm), expected = leadingFaceAdjustments(entry.state, moves);
    for (let rotation = 0; rotation < 24; rotation++) assert.equal(
      leadingFaceAdjustments(statePattern(transformCase(state, rotation)), moves.map((m) => rotatedCaseMoves[rotation][m])), expected);
    const mirrored = casePresentation(entry, definition, 'center', true), index = entry.solutions.indexOf(solution);
    assert.equal(leadingFaceAdjustments(statePattern(mirror(state)), mirrored.solutions[index].moves), expected);
  }
});

test('only the leading run counts', () => {
  const first = casePresentation(rows[0], definition, 'center'), one = first.solutions[0];
  assert.equal(leadingFaceAdjustments(first.state, one.moves.slice(0, 1)), 1);
  assert.equal(leadingFaceAdjustments(first.state, one.moves.slice(0, 2)), 1);
  assert.equal(leadingFaceAdjustments(first.state, one.moves), 1);
  const moved = statePattern(applyPartial(partialTarget(first.state), one.moves.slice(0, 2)));
  assert.ok(leadingFaceAdjustments(moved, one.moves.slice(2)) >= 1, 'later adjustments do not extend the opening run');
});

test('the pictured arrow does not mistake a back-center transfer for a face adjustment', async () => {
  const arrowRows = JSON.parse(await readFile(new URL('../public/cases/pseudo-arrow/3.json', import.meta.url), 'utf8'));
  const example = casePresentation(arrowRows[3], manifest.modes['pseudo-arrow'], 'pseudo-arrow');
  assert.deepEqual(example.solutions[0].moves, parseScramble("F U' R'"));
  assert.equal(example.solutions[0].faceAdjustments, 0);
  assert.ok(example.state.some(([slot, color]) => slot === 37 && color === 4));
  assert.equal(leadingFaceAdjustments(example.state, parseScramble("U'")), 0);
  assert.equal(leadingFaceAdjustments(example.state.filter(([slot]) => slot !== 37), parseScramble("U'")), 1,
    'the blue back center, not an undefined piece, prevents the adjustment');
});

test('all arrow and FC+1 lists follow defined centers and block-facing stickers through animation and regrips', async () => {
  const centers = new Set(physicalGroups().filter((g) => g.length === 1).flat()),
    slotIds = new Map(solved.map((s) => [slotKey(s.vertices), s.id]));
  for (const mode of ['arrow', 'pseudo-arrow', 'fc+1', 'pseudo-fc+1']) {
    const entries = JSON.parse(await readFile(new URL(`../public/cases/${mode}/4.json`, import.meta.url), 'utf8'));
    let highlighted = 0;
    const examples = entries.slice(0, 16);
    examples.push(entries.find((entry) => casePresentation(entry, manifest.modes[mode], mode).solutions.some((s) => s.faceAdjustments)));
    for (const entry of examples) for (const mirrored of [false, true]) {
      const p = casePresentation(entry, manifest.modes[mode], mode, mirrored);
      for (const solution of p.solutions) {
        const { frames, mask } = casePlayback(p.state, solution.moves);
        const tracked = frames[0].filter((s) => mask.has(s.id) && (s.color === 0 || centers.has(s.id))).map((s) => s.id);
        let expected = 0;
        for (let i = 0; i < solution.moves.length; i++) {
          const before = new Map(frames[i].map((s) => [s.id, slotIds.get(slotKey(s.vertices))])),
            after = new Map(frames[i + 1].map((s) => [s.id, slotIds.get(slotKey(s.vertices))]));
          if (tracked.every((id) => before.get(id) === after.get(id)) ||
              tracked.some((id) => Math.floor(before.get(id) / 9) !== Math.floor(after.get(id) / 9))) break;
          expected++;
        }
        assert.equal(solution.faceAdjustments, expected, `${mode} ${entry.id} mirror=${mirrored}`);
        if (expected) highlighted++;
        for (let rotation = 0; rotation < 24; rotation++) assert.equal(leadingFaceAdjustments(
          statePattern(transformCase(partialTarget(p.state), rotation)),
          solution.moves.map((move) => rotatedCaseMoves[rotation][move])), expected);
      }
    }
    assert.ok(highlighted > 0, `${mode} has qualifying algorithms`);
  }
});
