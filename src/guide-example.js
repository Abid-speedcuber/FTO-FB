import { solved, moves, applyMove } from './model/fto.js';

export function guideExampleParts(example, palette) {
  const paint = new Map(example.source.map(([slot, color]) => [slot, palette[color]])),
    intended = new Set(paint.keys()), unwanted = new Set();
  for (const pair of example.pairs) for (const id of pair.slots) {
    paint.set(id, palette[pair.color]); unwanted.add(id);
  }
  let state = solved.map((sticker) => ({ ...sticker, color: paint.get(sticker.id) ?? sticker.color }));
  for (const move of example.scramble) state = applyMove(state, moves[move]);
  return { state, intended, unwanted, all: new Set([...intended, ...unwanted]) };
}
