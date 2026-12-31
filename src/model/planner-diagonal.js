import { moves, parseScramble, permutations, slotKey, solved } from './fto.js';
import { ROTATIONS } from './solve-phases.js';
import { leadingFaceAdjustments } from './center-adjustments.js';
import { matchesPattern, movedColors } from './planner-formations.js';

// Sticker slots in the CIF hold for the two reference diagrams. Transform
// slots and turns together so mirrors reverse the turn directions.
const references = [
  { kind: 'Diag 1', slots: [5, 23, 25, 28, 34], moves: parseScramble("R U' R'") },
  { kind: 'Diag 2', slots: [2, 29, 33, 38, 65], moves: parseScramble("L' U' L") },
];
const byVertices = new Map(solved.map((sticker) => [slotKey(sticker.vertices), sticker.id]));
const slotSignature = (slots) => [...slots].sort((a, b) => a - b).join('.');
const templates = new Map();
for (const rotation of ROTATIONS) for (const mirror of [false, true]) {
  const transform = (point) => rotation.p.map((axis, i) => point[axis] * rotation.s[i] * (mirror && i === 0 ? -1 : 1));
  for (const ref of references) {
    const start = ref.slots.map((slot) => byVertices.get(slotKey(solved[slot].vertices.map(transform))));
    const trigger = ref.moves.map((move) => {
      const normal = transform(moves[move].normal);
      return moves.findIndex((candidate) => candidate.dir === (mirror ? -1 : 1) * moves[move].dir &&
        candidate.normal.every((value, i) => value === normal[i]));
    });
    const end = start.map((slot) => trigger.reduce((at, move) => permutations[move][at], slot));
    const signature = slotSignature(end);
    if (!templates.has(signature)) templates.set(signature, []);
    const candidates = templates.get(signature);
    if (!candidates.some((other) => other.trigger.join() === trigger.join())) candidates.push({ kind: ref.kind, trigger });
  }
}
const cache = new WeakMap();
function targets(bank) {
  if (!cache.has(bank)) {
    const options = [];
    for (const goal of bank.formations.filter((f) => f.kind === 'large')) {
      for (const { kind, trigger } of templates.get(slotSignature(goal.pattern.map(([slot]) => slot))) ?? []) {
        const inverse = trigger.slice().reverse().map((move) => move ^ 1);
        const pattern = goal.pattern.map(([slot, color]) => [inverse.reduce((at, move) => permutations[move][at], slot), color]);
        options.push({ kind, trigger, pattern, goal });
      }
    }
    cache.set(bank, options);
  }
  return cache.get(bank);
}

export function diagonalLargeOptions(paint, bank) {
  const candidates = targets(bank), options = [];
  for (const candidate of candidates) {
    if (matchesPattern(paint, candidate.pattern)) options.push({ ...candidate, moves: candidate.trigger, setup: null });
  }
  for (let setup = 0; setup < 16; setup++) {
    const after = movedColors(paint, setup);
    for (const candidate of candidates) {
      if ((setup >> 1) === (candidate.trigger[0] >> 1) || !matchesPattern(after, candidate.pattern)) continue;
      const before = candidate.pattern.map(([slot, color]) => [permutations[setup ^ 1][slot], color]);
      if (!leadingFaceAdjustments(before, [setup], bank.color)) continue;
      options.push({ ...candidate, moves: [setup, ...candidate.trigger], setup });
    }
  }
  return options;
}
