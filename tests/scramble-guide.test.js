import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { guideExampleParts } from '../src/guide-example.js';
import { solved, slotKey, physicalGroups, goalsFor, moves, applyMove } from '../src/model/fto.js';

const example = JSON.parse(await readFile(new URL('../public/scramble-guide-arrow.json', import.meta.url), 'utf8')),
  identity = Array.from({ length: 8 }, (_, i) => i), slots = new Map(solved.map((s) => [slotKey(s.vertices), s.id]));

test('the guide example uses six intended Arrow pieces and six distinct unwanted centers', () => {
  const parts = guideExampleParts(example, identity), pieces = physicalGroups();
  assert.ok(example.scramble.length >= 9);
  assert.equal(parts.intended.size, 11);
  assert.equal(pieces.filter((piece) => piece.some((id) => parts.intended.has(id))).length, 6);
  assert.equal(parts.unwanted.size, 6);
  assert.equal(parts.all.size, 17);
  assert.ok([...parts.unwanted].every((id) => !parts.intended.has(id) && pieces.find((p) => p.includes(id)).length === 1));
  const finalSlots = new Map(parts.state.map((s) => [s.id, slots.get(slotKey(s.vertices))]));
  for (const pair of example.pairs) {
    const [a, b] = pair.slots.map((id) => finalSlots.get(id));
    assert.equal(Math.floor(a / 9), Math.floor(b / 9));
    assert.notEqual(Math.floor(a / 9), Math.floor(finalSlots.get(pair.intended) / 9));
  }
});

test('the pictured Arrow can be solved without using any of the crossed-out centers', () => {
  const parts = guideExampleParts(example, identity);
  let state = parts.state;
  for (const move of example.solution) state = applyMove(state, moves[move]);
  const paint = new Map(state.filter((s) => parts.intended.has(s.id)).map((s) => [slots.get(slotKey(s.vertices)), s.color]));
  assert.ok(goalsFor(0, 'arrow').some((goal) => goal.first.every(([slot, color]) => paint.get(slot) === color)));
});

test('guide examples follow the selected training palette without changing piece identities', () => {
  const palette = [7, 6, 5, 4, 3, 2, 1, 0], original = guideExampleParts(example, identity), changed = guideExampleParts(example, palette);
  assert.deepEqual(changed.intended, original.intended);
  assert.deepEqual(changed.unwanted, original.unwanted);
  for (const sticker of changed.state.filter((s) => changed.all.has(s.id))) {
    assert.equal(sticker.color, palette[original.state.find((s) => s.id === sticker.id).color]);
  }
});
