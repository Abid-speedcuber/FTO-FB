import { parseScramble } from "./model/fto.js";
import { partialTarget, applyPartial, mirrorAlgorithm, caseDisplayTransform } from "./model/cases.js";
import { caseMirror, statePattern, solutionHold } from "./model/case-symmetry.js";
import { formatHold, formatAlgorithm, formatRelativeHold } from "./view-notation.js";
import { leadingFaceAdjustments } from "./model/center-adjustments.js";

export function caseSolutionNotation(solution, frame, selected) {
  const hold = selected ? frame : solution.hold;
  const prefix = selected ? "{U,F}" : formatRelativeHold(frame, hold),
    finish = formatRelativeHold(hold, solution.hold);
  return { algorithm: formatAlgorithm(solution.moves, hold),
    prefix: prefix === "{U,F}" ? "" : prefix,
    finish: finish === "{U,F}" ? "" : finish };
}

export function casePresentation(entry, definition, mode, mirrored = false) {
  const mirror = mirrored ? caseMirror(definition) : null, paint = caseDisplayTransform(definition);
  const state = paint(mirrored ? statePattern(mirror(partialTarget(entry.state))) : entry.state);
  const solutions = entry.solutions.map((solution) => {
    const canonical = parseScramble(solution.algorithm), moves = mirrored ? mirrorAlgorithm(canonical) : canonical;
    const goal = paint(mirrored ? statePattern(mirror(partialTarget(definition.goals[solution.goal]))) : definition.goals[solution.goal]);
    const hold = solutionHold(goal, moves, mode), faceAdjustments = leadingFaceAdjustments(state, moves);
    const depthThreeAdjustments = !faceAdjustments && moves.length > 3
      ? leadingFaceAdjustments(statePattern(applyPartial(partialTarget(state), moves.slice(0, -3))), moves.slice(-3)) : 0;
    return { moves, hold, marker: formatHold(hold), goal, kind: solution.kind,
      faceAdjustments, depthThreeAdjustments };
  });
  return { state, solutions };
}
