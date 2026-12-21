import { parseScramble } from "./model/fto.js";
import { partialTarget, mirrorAlgorithm, caseDisplayTransform } from "./model/cases.js";
import { caseMirror, statePattern, solutionHold } from "./model/case-symmetry.js";
import { formatHold } from "./view-notation.js";
import { leadingFaceAdjustments } from "./model/center-adjustments.js";

export function casePresentation(entry, definition, mode, mirrored = false) {
  const mirror = mirrored ? caseMirror(definition) : null, paint = caseDisplayTransform(definition);
  const state = paint(mirrored ? statePattern(mirror(partialTarget(entry.state))) : entry.state);
  const solutions = entry.solutions.map((solution) => {
    const canonical = parseScramble(solution.algorithm), moves = mirrored ? mirrorAlgorithm(canonical) : canonical;
    const goal = paint(mirrored ? statePattern(mirror(partialTarget(definition.goals[solution.goal]))) : definition.goals[solution.goal]);
    const hold = solutionHold(goal, moves, mode);
    return { moves, hold, marker: formatHold(hold), goal, kind: solution.kind,
      faceAdjustments: leadingFaceAdjustments(state, moves) };
  });
  return { state, solutions };
}
