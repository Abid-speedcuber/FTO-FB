import { moves, parseScramble, permutations, slotKey, solved, physicalGroups, notationFaceAtSlot, goalsFor } from './fto.js';
import { ROTATIONS } from './solve-phases.js';
import { matchesPattern, movedColors, plannerBank } from './planner-formations.js';

const recipes = [
  ['Small trap Diag 1', "R U' R'"], ['Small trap Diag 1', "U' R U R'"], ['Small trap Diag 1', "R' U' R"],
  ['Small trap Diag 2', "U R U R'"],
  ['Entangled triangles', "U R' U R'"], ['Entangled triangles', "U' R U' R"],
];
const kinds = new Map(physicalGroups().flatMap((piece) => piece.map((slot) => [slot, piece.length])));
const vertexSlots = new Map(solved.map((s) => [slotKey(s.vertices), s.id]));
const signature = (slots) => slots.slice().sort((a, b) => a - b).join('.');
const inverse = (path) => path.slice().reverse().map((move) => move ^ 1);
const send = (slot, path) => path.reduce((at, move) => permutations[move][at], slot);
const overlap = (a, b) => solved[a].vertices.filter((vertex) =>
  solved[b].vertices.some((other) => vertex.every((value, i) => other[i] === value))).length;
const cache = new Map();
const directCache = new Map();
let templates;

function transforms() {
  return ROTATIONS.flatMap((rotation) => [false, true].map((mirror) => ({
    point: (point) => rotation.p.map((axis, i) => point[axis] * rotation.s[i] * (mirror && i === 0 ? -1 : 1)),
    direction: mirror ? -1 : 1,
  })));
}

function movedPath(path, { point, direction }) {
  return path.map((move) => {
    const normal = point(moves[move].normal);
    return moves.findIndex((m) => m.dir === direction * moves[move].dir &&
      m.normal.every((value, i) => value === normal[i]));
  });
}

function smallTemplates() {
  if (templates) return templates;
  templates = new Map();
  const rTurn = permutations[parseScramble('R')[0]];
  const canonical = [];
  for (const [label, notation] of recipes) {
    const path = parseScramble(notation), undo = inverse(path);
    for (const trap of plannerBank(0).formations.filter((f) => f.kind === 'small')) {
      const edge = send(trap.pattern.find(([slot, c]) => c === 0 && kinds.get(slot) === 2)[0], undo);
      if (notationFaceAtSlot(edge) !== 'U') continue;
      const triangles = trap.pattern.filter(([slot]) => kinds.get(slot) === 1).map(([slot]) => send(slot, undo));
      const [a, b] = triangles;
      const valid = label === 'Entangled triangles'
        ? rTurn[a] !== a && rTurn[b] !== b && rTurn[a] !== b && rTurn[rTurn[a]] !== b
        : triangles.some((slot) => notationFaceAtSlot(slot) === 'U' && overlap(slot, edge) === 1);
      if (valid) canonical.push({ label, path, goalSlots: trap.pattern.map(([slot]) => slot) });
    }
  }
  for (const transform of transforms()) {
    for (const { label, path, goalSlots } of canonical) {
      const goal = signature(goalSlots.map((slot) => vertexSlots.get(slotKey(solved[slot].vertices.map(transform.point)))));
      const moved = movedPath(path, transform);
      if (!templates.has(goal)) templates.set(goal, new Map());
      templates.get(goal).set(moved.join('.'), { label, path: moved });
    }
  }
  return templates;
}

function smallTargets(color) {
  if (!cache.has(color)) {
    const result = [];
    for (const trap of plannerBank(color).formations.filter((f) => f.kind === 'small')) {
      const recipes = smallTemplates().get(signature(trap.pattern.map(([slot]) => slot)));
      for (const { label, path } of recipes?.values() ?? []) {
        const undo = inverse(path);
        result.push({ label, path, goal: trap, pattern: trap.pattern.map(([slot, c]) => [send(slot, undo), c]) });
      }
    }
    cache.set(color, result);
  }
  return cache.get(color);
}

export function smallTrapOptions(paint, color, budget = 5) {
  const options = [];
  const candidates = smallTargets(color);
  for (const setup of [-1, ...moves.keys()]) {
    const after = setup === -1 ? paint : movedColors(paint, setup);
    for (const { label, path, goal, pattern } of candidates) {
      if (path.length + Number(setup !== -1) > budget || (setup >> 1) === (path[0] >> 1) ||
          !matchesPattern(after, pattern)) continue;
      options.push({ label, moves: setup === -1 ? path : [setup, ...path], setupCount: Number(setup !== -1), goal });
    }
  }
  for (const { label, path, goal, pattern } of candidates) {
    if (label === 'Entangled triangles' || path.length + 2 > budget) continue;
    // A two-turn entry stays on the same two faces as the diagonal trigger.
    const firstFace = path[0] >> 1, secondFace = path[1] >> 1;
    for (const a of [firstFace * 2, firstFace * 2 + 1]) for (const b of [secondFace * 2, secondFace * 2 + 1]) {
      if (!pattern.every(([slot, value]) => paint[permutations[a ^ 1][permutations[b ^ 1][slot]]] === value)) continue;
      options.push({ label, moves: [a, b, ...path], setupCount: 2, goal });
    }
  }
  return options;
}

// The direct insert from the reference hold can save a regrip and a setup
// even when the scramble is also a turn away from a diagonal.
export function directCenterOptions(paint, color, budget) {
  if (budget < 5) return [];
  if (!directCache.has(color)) {
    const paths = new Map();
    for (const alg of ["R U' R' U B' R'", "R U' R' B R'"]) {
      for (const transform of transforms()) {
        const path = movedPath(parseScramble(alg), transform);
        paths.set(path.join('.'), path);
      }
    }
    const options = [];
    for (const goal of goalsFor(color, 'fc')) for (const path of paths.values()) {
      const undo = inverse(path);
      options.push({ moves: path, goal, pattern: goal.first.map(([slot, c]) => [send(slot, undo), c]) });
    }
    directCache.set(color, options);
  }
  return directCache.get(color).filter((option) => option.moves.length <= budget && matchesPattern(paint, option.pattern));
}
