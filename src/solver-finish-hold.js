import { solutionHold } from "./model/case-symmetry.js";
import { formatRelativeHold } from "./view-notation.js";

export function solverFinishHold(solution, mode) {
  const target = solution.target;
  // FB's plusOne describes its omitted triplet; align that gap at the top.
  // The center's stored shape supplies a consistent roll even without a triplet.
  return solutionHold(target.plusOne, solution.moves, "arrow", solution.color);
}
export function solverFinishMarker(solution, mode, frame) {
  const marker = formatRelativeHold(frame, solverFinishHold(solution, mode));
  if (mode === "fc") return marker.slice(1, -1).split(",")[1];
  return marker === "{U,F}" ? "" : marker;
}
