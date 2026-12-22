import { builtinPatterns, ROTATIONS } from "./solve-phases.js";
import { FACES, moves, physicalGroups, solved, slotKey } from "./fto.js";
import { partialKey, partialTarget } from "./cases.js";
import { FRAMES } from "../vendor/orientation.js";

export const caseRotations = builtinPatterns().g.permutations;
export const rotatedCaseMoves = ROTATIONS.map((rotation) => moves.map((move) => {
  const normal = rotation.p.map((axis, i) => move.normal[axis] * rotation.s[i]);
  return moves.findIndex((candidate) => candidate.dir === move.dir && candidate.normal.every((v, i) => v === normal[i]));
}));
const slots = new Map(solved.map((sticker) => [slotKey(sticker.vertices), sticker.id]));
export const reflectedCaseSlots = solved.map((sticker) => slots.get(slotKey(sticker.vertices.map(([x, y, z]) => [x, z, y]))));
const pieces = physicalGroups();
const kind = new Uint8Array(72);
for (const piece of pieces) for (const id of piece) kind[id] = piece.length;
const centers = new Set(pieces.filter((piece) => piece.length === 1).flat());

export function transformCase(state, rotation, colorCycle = 0) {
  const next = new Uint8Array(72), paint = [2, 3, 5]; // Red, purple, blue as color+1.
  for (let slot = 0; slot < 72; slot++) if (state[slot]) {
    const index = paint.indexOf(state[slot]);
    next[caseRotations[rotation][slot]] = colorCycle && index >= 0
      ? paint[(index + colorCycle) % 3] : state[slot];
  }
  return next;
}
export function caseMirror(definition) {
  const target = partialTarget(definition.target), palettes = new Map();
  // Mirror piece roles independently: the pictured pseudo triplet and its edge
  // slot use different color pairs. A global paint swap would break the triplet.
  for (let slot = 0; slot < 72; slot++) if (target[slot]) {
    if (!palettes.has(kind[slot])) palettes.set(kind[slot], new Map());
    const palette = palettes.get(kind[slot]), paint = target[reflectedCaseSlots[slot]];
    if (!paint || (palette.has(target[slot]) && palette.get(target[slot]) !== paint))
      throw new Error("Case seed has no consistent piece-role mirror");
    palette.set(target[slot], paint);
  }
  return (state) => {
    const next = new Uint8Array(72);
    for (let slot = 0; slot < 72; slot++) if (state[slot])
      next[reflectedCaseSlots[slot]] = palettes.get(kind[slot]).get(state[slot]);
    return next;
  };
}
export function caseOrbit(state, center = false) {
  let best;
  for (let cycle = 0; cycle < (center ? 3 : 1); cycle++)
    for (let rotation = 0; rotation < caseRotations.length; rotation++) {
      const key = partialKey(transformCase(state, rotation, cycle));
      if (best === undefined || key < best) best = key;
    }
  return best;
}
export function casePairKey(state, definition, mirror = caseMirror(definition)) {
  const a = caseOrbit(state, definition.center), b = caseOrbit(mirror(state), definition.center);
  return a < b ? a : b;
}
export const statePattern = (state) => [...state].flatMap((color, slot) => color ? [[slot, color - 1]] : []);

export function solutionHold(goal, algorithm, mode, color = 0) {
  const frontSlot = goal.find(([slot, paint]) => paint === color && centers.has(slot));
  if (!frontSlot) throw new Error("Case goal has no white front center");
  const front = FACES[Math.floor(frontSlot[0] / 9)].name;
  const frames = FRAMES.filter((frame) => frame.notation === "CIF" && frame.front === front);
  if (mode === "center") {
    if (!algorithm.length) return frames[0];
    const last = moves[algorithm.at(-1)], label = last.dir > 0 ? "L" : "R";
    const labelIndex = FACES.findIndex((face) => face.name === label);
    const frame = frames.find((frame) => frame.normals[labelIndex].every((v, i) => v === last.normal[i]));
    if (!frame) throw new Error("Center finishing turn cannot be normalized to L/R′");
    return frame;
  }
  const paint = new Map(goal), corner = pieces.find((piece) => piece.length === 4 && piece.every((slot) => paint.has(slot)));
  const tip = solved[corner[0]].vertices.find((point) => point.some((value) => Math.abs(value) === 3));
  return frames.reduce((best, frame) => {
    const score = (candidate) => FACES.find((face) => face.name === candidate.up).normal.reduce((sum, v, i) => sum + v * tip[i], 0);
    return score(frame) > score(best) ? frame : best;
  });
}
