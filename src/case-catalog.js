import { parseScramble } from "./model/fto.js";
import { partialTarget, mirrorAlgorithm } from "./model/cases.js";
import { caseMirror, statePattern, solutionHold } from "./model/case-symmetry.js";
import { formatHold } from "./view-notation.js";

export function casePresentation(entry, definition, mode, mirrored = false) {
  const mirror = mirrored ? caseMirror(definition) : null;
  const state = mirrored ? statePattern(mirror(partialTarget(entry.state))) : entry.state;
  const solutions = entry.solutions.map((solution) => {
    const canonical = parseScramble(solution.algorithm), moves = mirrored ? mirrorAlgorithm(canonical) : canonical;
    const goal = mirrored ? statePattern(mirror(partialTarget(definition.goals[solution.goal]))) : definition.goals[solution.goal];
    const hold = solutionHold(goal, moves, mode);
    return { moves, hold, marker: formatHold(hold), goal };
  });
  return { state, solutions };
}
