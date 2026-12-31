import { names, physicalGroups, solved, solutionMask } from './fto.js';
import { adjacent, diamondConnectionColor, formationName, matchesPattern } from './planner-formations.js';
import { formationIds } from './planner-crescent.js';
import { builtinPatterns } from './solve-phases.js';

const sizeAt = new Map(physicalGroups().flatMap((piece) => piece.map((slot) => [slot, piece.length])));
const sameFace = (a, b) => Math.floor(a / 9) === Math.floor(b / 9);
const beside = (a, b) => sameFace(a, b) && adjacent(a, b);

export function visibleGlowsticks({ formations }, color) {
  const halves = formations.filter((part) => part.kind === 'half-triple');
  return formations.filter((part) => part.kind === 'diamond').flatMap((diamond) => {
    const triangle = diamond.pattern.find(([slot]) => sizeAt.get(slot) === 1)[0];
    const side = diamond.pattern.find(([, paint]) => paint !== color)[0];
    return halves.flatMap((half) => {
      const attached = half.pattern.find(([slot]) => sizeAt.get(slot) === 1)[0];
      const corner = half.pattern.find(([slot]) => sizeAt.get(slot) === 4 && beside(triangle, slot));
      // The corner borders the diamond's triangle, and the attached triangle
      // runs along the diamond's edge on the other face.
      return corner && beside(side, attached) ? [{ diamond, half }] : [];
    });
  });
}

export function analyzeGlowstick(trace, color, target, category, level) {
  const length = trace.length - 1;
  if (!length || length > (level >= 9 ? 4 : 3)) return null;
  const start = trace[0], end = trace.at(-1), staged = trace.at(-2);
  if (!matchesPattern(end.paint, target.first)) return null;
  const tripleIds = solutionMask(end.positions, { first: target.triplet });
  const targetIds = solutionMask(end.positions, target);
  for (const { diamond, half } of visibleGlowsticks(start, color)) {
    const diamondIds = formationIds(diamond), halfIds = formationIds(half);
    if (!diamondIds.every((id) => targetIds.has(id) && !tripleIds.has(id)) ||
        !halfIds.every((id) => tripleIds.has(id))) continue;
    const missing = [...tripleIds].find((id) => !halfIds.includes(id));
    const edgeColor = diamondConnectionColor(diamond.pattern, color);
    const looseSide = [...targetIds].find((id) => !tripleIds.has(id) && !diamondIds.includes(id) &&
      sizeAt.get(id) === 2 && solved[id].color === edgeColor);
    if (missing == null || looseSide == null) continue;
    const paired = ({ positions }) => beside(positions[missing], positions[looseSide]);
    if (!paired(staged) || !paired(end)) continue;

    const ids = [...diamondIds, ...halfIds];
    const poses = new Set(builtinPatterns().g.permutations.map((rotation) =>
      ids.map((id) => rotation[start.positions[id]]).join('.')));
    const intact = ({ positions }) => poses.has(ids.map((id) => positions[id]).join('.'));
    const breaks = trace.slice(1, -2).filter((state) => !intact(state)).length;
    if (!intact(staged) || !intact(end) || breaks > (level >= 9 ? 1 : 0)) continue;
    const label = category.key === 'ab' ? 'glowstick' : 'pseudo glowstick';
    const triangle = names[solved[missing].color];
    const steps = [];
    if (length > 1) steps.push({ from: 0, to: length - 1, description:
      `Bring the ${triangle} triangle beside the ${names[edgeColor]} edge. ${breaks ? `Restore the ${label} before joining.` : `Keep the ${label} intact.`}` });
    steps.push({ from: length - 1, to: length, description:
      `Join the ${label} to the staged triangle and edge to complete the ${category.name.toLowerCase()}.` });
    return { category, technique: 'glowstick', recognizable: false, constructive: true, allowed: true,
      difficulty: 0.5 + breaks * 2, maxSegment: Math.max(1, length - 1), breaks, steps,
      glowstick: { diamond: diamond.identity, halfTriple: half.identity, triangle: missing, edge: looseSide },
      summary: `The ${formationName(diamond)} and ${formationName(half)} form a ${label}.` };
  }
  return null;
}
