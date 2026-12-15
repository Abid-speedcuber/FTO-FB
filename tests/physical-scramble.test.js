import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { caseDefinitions, partialTarget, partialKey, applyPartial, inverseAlgorithm } from '../src/model/cases.js';
import { casePresentation } from '../src/case-catalog.js';
import { permutations, physicalGroups, parseScramble, solvedState, applyMove, moves, slotKey } from '../src/model/fto.js';
import { generatePhysicalScramble, simplifyPhysicalScramble, physicalScrambleTables } from '../src/model/physical-scramble.js';
import { generateTrainingCase, trainingGoals } from '../src/model/trainer.js';
import { searchProjections } from '../src/model/search.js';
const definitions = caseDefinitions(), centers = new Set(physicalGroups().filter((piece) => piece.length === 1).flat());
const randomSeed = (seed) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const moveSlots = (slots, moves) => moves.reduce((positions, move) => positions.map((slot) => permutations[move][slot]), slots);
function verify(source, state, physical, expectedPairs) {
  assert.ok(physical.moves.length >= 9);
  const fullSource = partialTarget([...source, ...physical.pairs.flatMap((pair) => pair.slots.map((slot) => [slot, pair.color]))]);
  assert.notEqual(partialKey(applyPartial(fullSource, [physical.moves[0]])), partialKey(fullSource),
    'the first scramble move must change a tracked physical piece');
  assert.equal(physical.pairs.length, expectedPairs);
  assert.deepEqual(simplifyPhysicalScramble(physical.moves), physical.moves);
  assert.equal(partialKey(applyPartial(partialTarget(source), physical.moves)), partialKey(state), 'actual scramble recreates the intended case');
  const occupied = new Set([...centers].filter((slot) => state[slot]));
  for (const pair of physical.pairs) {
    assert.ok(pair.slots.every((slot) => Math.floor(slot / 9) === Math.floor(pair.intended / 9)));
    const slots = moveSlots(pair.slots, physical.moves), intended = moveSlots([pair.intended], physical.moves)[0];
    assert.equal(Math.floor(slots[0] / 9), Math.floor(slots[1] / 9), 'unwanted twins finish on the same face');
    assert.notEqual(Math.floor(slots[0] / 9), Math.floor(intended / 9), 'the intended center has no twin on its face');
    assert.ok(slots.every((slot) => !occupied.has(slot)), 'physical center identities stay disjoint');
    slots.forEach((slot) => occupied.add(slot));
  }
}

test('9+ move scrambles reproduce center, ordinary and pseudo cases with correct center twins', async () => {
  for (const mode of ['center', 'arrow', 'fc+1']) {
    const rows = JSON.parse(await readFile(new URL(`../public/cases/${mode}/4.json`, import.meta.url), 'utf8'));
    for (const ordinary of mode === 'center' ? [false] : [false, true]) {
      const entry = rows[0], definition = definitions[mode];
      const presented = casePresentation(entry, { ...definition, pseudo: !ordinary }, mode);
      const source = ordinary ? definition.displayTarget : definition.target,
        state = partialTarget(presented.state), result = generatePhysicalScramble(source, state, { random: randomSeed(1234 + source.length) });
      verify(source, state, result, mode === 'center' ? 0 : mode === 'arrow' ? 3 : 2);
    }
  }
});

test('physical scrambles randomize the rest of the puzzle instead of padding the short case solution', () => {
  const source = definitions.arrow.target, state = applyPartial(partialTarget(source), parseScramble("R U L' B")), seen = new Set();
  for (let seed = 1; seed <= 4; seed++) {
    const physical = generatePhysicalScramble(source, state, { random: randomSeed(seed * 717) });
    verify(source, state, physical, 3);
    const permutation = moveSlots(Array.from({ length: 72 }, (_, i) => i), physical.moves);
    seen.add(permutation.join(','));
  }
  assert.ok(seen.size > 1);
});

test('worker case metadata maps a physical scramble to the exact virtual case without a regrip', async () => {
  for (const [index, mode] of ['center', 'arrow', 'pseudo-arrow', 'fc+1', 'pseudo-fc+1'].entries()) {
    const entries = JSON.parse(await readFile(new URL(`../public/cases/${mode}/3.json`, import.meta.url), 'utf8'));
    const training = generateTrainingCase(mode, 3, entries, randomSeed(991 + index), [0, 7], { includeScramble: true }),
      actual = applyPartial(partialTarget(training.scrambleIntended), training.scramble);
    assert.ok(training.scramble.length >= 9);
    const fullSource = partialTarget([...training.scrambleIntended,
      ...training.scramblePairs.flatMap((pair) => pair.slots.map((slot) => [slot, pair.color]))]);
    assert.notEqual(partialKey(applyPartial(fullSource, [training.scramble[0]])), partialKey(fullSource));
    assert.equal(partialKey(actual), partialKey(applyPartial(partialTarget(training.target), inverseAlgorithm(training.solution))));
    for (const pair of training.scramblePairs) {
      const slots = moveSlots(pair.slots, training.scramble), intended = moveSlots([pair.intended], training.scramble)[0];
      assert.equal(Math.floor(slots[0] / 9), Math.floor(slots[1] / 9));
      assert.notEqual(Math.floor(slots[0] / 9), Math.floor(intended / 9));
    }
  }
});

test('full-puzzle commuting simplification preserves the scramble permutation', () => {
  for (const text of ["U D U'", "R R R", "R R' U L L U'", "B F' B' R R L L' F"]) {
    const original = parseScramble(text), simplified = simplifyPhysicalScramble(original), ids = Array.from({ length: 72 }, (_, i) => i);
    assert.deepEqual(moveSlots(ids, simplified), moveSlots(ids, original));
  }
});

test('five-move and any-depth exercises also receive verified 9+ move scrambles', async () => {
  for (const [index, [mode, depth]] of [['arrow', 5], ['pseudo-fc+1', 5], ['center', 'any'], ['pseudo-arrow', 'any']].entries()) {
    const entries = depth === 'any' ? [] : JSON.parse(await readFile(new URL(`../public/cases/${mode}/4.json`, import.meta.url), 'utf8')),
      training = generateTrainingCase(mode, depth, entries, randomSeed(831 + index), [0], { includeScramble: true }),
      actual = applyPartial(partialTarget(training.scrambleIntended), training.scramble);
    assert.ok(training.scramble.length >= 9);
    assert.equal(partialKey(actual), partialKey(applyPartial(partialTarget(training.target), inverseAlgorithm(training.solution))));
  }
});

test('connector searches respect their time and retry limits', () => {
  const graphs = [{ size: 1, transitions: new Uint32Array(16) }];
  assert.throws(() => searchProjections({ graphs, start: [0], bound: () => 0, goal: () => [] }, { timeLimitMs: 0, maxDepth: 2 }), /time limit/);
  assert.throws(() => generatePhysicalScramble(definitions.arrow.target, partialTarget(definitions.arrow.target), {
    random: randomSeed(40), attempts: 2, timeLimitMs: 0,
  }), /Could not prepare/);
});

test('black replacements, donor colors, or erased unwanted centers never substitute for intended physical pieces', () => {
  const slots = new Map(solvedState(3).map((s) => [slotKey(s.vertices), s.id]));
  for (const [index, mode] of ['arrow', 'pseudo-arrow', 'fc+1', 'pseudo-fc+1'].entries()) {
    const source = trainingGoals(mode).target, intended = new Map(source),
      target = applyPartial(partialTarget(source), parseScramble("U R L' F")),
      scramble = generatePhysicalScramble(source, target, { random: randomSeed(921 + index) }),
      unwanted = new Map(scramble.pairs.flatMap((pair) => pair.slots.map((slot) => [slot, pair.color])));
    for (const replacement of [null, 8, 7]) {
      let physical = solvedState(3).flatMap((sticker) => {
        if (unwanted.has(sticker.id) && replacement === null) return [];
        return [{ ...sticker, color: intended.get(sticker.id) ?? (unwanted.has(sticker.id) ? replacement : sticker.color) }];
      });
      for (const move of scramble.moves) physical = applyMove(physical, moves[move]);
      const actual = new Uint8Array(72);
      for (const sticker of physical) if (intended.has(sticker.id)) {
        assert.equal(sticker.color, intended.get(sticker.id), 'the same physical sticker identity retains its color');
        actual[slots.get(slotKey(sticker.vertices))] = sticker.color + 1;
      }
      assert.equal(partialKey(actual), partialKey(target));
      assert.equal(physical.filter((sticker) => intended.has(sticker.id)).length, intended.size);
    }
  }
});

test('BR is useful for Arrow physical centers but not for First center', () => {
  const br = parseScramble('BR')[0];
  for (const mode of ['center', 'arrow', 'pseudo-arrow', 'fc+1', 'pseudo-fc+1']) {
    const tables = physicalScrambleTables((mode.startsWith('pseudo-') ? definitions[mode.slice(7)] : definitions[mode]).target),
      changed = tables.graphs.some((graph, i) => graph.transitions[tables.goal[i] * 16 + br] !== tables.goal[i]);
    assert.equal(changed, mode !== 'center');
  }
});
