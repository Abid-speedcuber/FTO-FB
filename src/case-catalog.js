import { parseScramble, physicalGroups } from "./model/fto.js";
import { partialTarget, mirrorAlgorithm } from "./model/cases.js";
import { caseMirror, statePattern, solutionHold } from "./model/case-symmetry.js";
import { formatHold } from "./view-notation.js";
const pieceKinds = new Map(physicalGroups().flatMap((piece) => piece.map((slot) => [slot, piece.length])));

function displayPattern(definition) {
  if (definition.pseudo || !definition.displayTarget) return (pattern) => pattern;
  const target = new Map(definition.displayTarget), palette = new Map();
  for (const [slot, color] of definition.target) {
    const key = `${pieceKinds.get(slot)}:${color}`, paint = target.get(slot);
    if (paint === undefined || (palette.has(key) && palette.get(key) !== paint))
      throw new Error("Case has no consistent ordinary triplet palette");
    palette.set(key, paint);
  }
  return (pattern) => pattern.map(([slot, color]) => [slot, palette.get(`${pieceKinds.get(slot)}:${color}`)]);
}

export function casePresentation(entry, definition, mode, mirrored = false) {
  const mirror = mirrored ? caseMirror(definition) : null, paint = displayPattern(definition);
  const state = paint(mirrored ? statePattern(mirror(partialTarget(entry.state))) : entry.state);
  const solutions = entry.solutions.map((solution) => {
    const canonical = parseScramble(solution.algorithm), moves = mirrored ? mirrorAlgorithm(canonical) : canonical;
    const goal = paint(mirrored ? statePattern(mirror(partialTarget(definition.goals[solution.goal]))) : definition.goals[solution.goal]);
    const hold = solutionHold(goal, moves, mode);
    return { moves, hold, marker: formatHold(hold), goal, kind: solution.kind };
  });
  return { state, solutions };
}
