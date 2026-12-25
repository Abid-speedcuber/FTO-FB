import { moves, permutations, candidateMask, solved, goalsFor } from './fto.js';
import { matchesPattern, plannerTrace, startCategory, formationName } from './planner-formations.js';
import { leadingFaceAdjustments } from './center-adjustments.js';

export const formationIds = (f) => f.identity.split(':')[1].split(',').map(Number);
export const includesFormation = (a, b) => formationIds(b).every((id) => formationIds(a).includes(id));
const sameIds = (a, ids) => formationIds(a).length === ids.size && formationIds(a).every((id) => ids.has(id));
export function conjoinedDiamonds(formations) {
  const diamonds = formations.filter((f) => f.kind === 'diamond'), result = [];
  for (let i = 0; i < diamonds.length; i++) for (const b of diamonds.slice(i + 1)) {
    const a = diamonds[i], shared = formationIds(a).filter((id) => formationIds(b).includes(id)),
      union = new Set([...formationIds(a), ...formationIds(b)]);
    // Two diamonds sharing their single triangle have three pieces between
    // them. A valid large trap is useful; only the incorrect join is released.
    if (shared.length !== 1 || union.size !== 5 || formations.some((f) => f.kind === 'large' && sameIds(f, union))) continue;
    result.push([a, b]);
  }
  return result;
}

// A small, fixed trigger vocabulary, rather than a search over arbitrary
// four-move center solutions. All face holds and both turn directions count.
const triggers = [], triggerKeys = new Set();
for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) {
  if ((a >> 1) === (b >> 1) || moves[a].normal.every((v, i) => v === -moves[b].normal[i])) continue;
  for (const algorithm of [[b, a, b ^ 1], [a, b, a, b ^ 1]]) {
    const key = algorithm.join('.'); if (triggerKeys.has(key)) continue; triggerKeys.add(key);
    let permutation = Uint8Array.from({ length: 72 }, (_, i) => i);
    for (const move of algorithm) permutation = permutation.map((slot) => permutations[move][slot]);
    triggers.push({ moves: algorithm, permutation });
  }
}
const centerPattern = (positions, color) => [...candidateMask(color, 'fc')].map((id) => [positions[id], solved[id].color]);
export function everyMoveChangesPattern(positions, algorithm, relevantIds) {
  const ids = [...relevantIds], paint = (at) => {
    const pattern = new Uint8Array(72);
    for (const id of ids) pattern[at[id]] = solved[id].color + 1;
    return pattern;
  };
  let current = positions, before = paint(current);
  for (const move of algorithm) {
    const next = current.map((slot) => permutations[move][slot]), after = paint(next);
    if (!before.some((color, slot) => color !== after[slot])) return false;
    current = next; before = after;
  }
  return true;
}
export function crescentSetupAllowed(positions, algorithm, color, budget) {
  return everyMoveChangesPattern(positions, algorithm, candidateMask(color, 'fc')) &&
    (algorithm.length <= budget || algorithm.length <= 3 && algorithm.length === budget + 1 &&
      leadingFaceAdjustments(centerPattern(positions, color), algorithm, color) > 0);
}
export function isCrescentTrigger(positions, algorithm, color) {
  return triggerKeys.has(algorithm.join('.')) && (algorithm.length === 3 ||
    leadingFaceAdjustments(centerPattern(positions, color), algorithm, color) > 0);
}
export function crescentFinishes(state, color) {
  const found = [];
  for (const trigger of triggers) {
    const paint = new Uint8Array(72);
    state.paint.forEach((c, slot) => { paint[trigger.permutation[slot]] = c; });
    const target = goalsFor(color, 'fc').find((goal) => matchesPattern(paint, goal.first));
    if (target && isCrescentTrigger(state.positions, trigger.moves, color)) found.push({ moves: trigger.moves, target });
  }
  return found;
}

export function analyzeDiamondCrescent(scramble, path, color, target, proof, profile) {
  const trace = plannerTrace(scramble, path, color), first = trace[0], setup = trace[proof.setupEnd], final = trace.at(-1),
    find = (state, identity) => state?.formations.find((f) => f.identity === identity),
    existing = proof.origin === 'existing-crescent', crescent = find(first, proof.crescentIdentity),
    chosen = find(first, proof.chosenDiamond), released = find(first, proof.releasedDiamond), third = find(existing ? setup : first, proof.thirdDiamond),
    small = find(setup, proof.smallIdentity), finalSmall = find(final, proof.smallIdentity), large = find(final, proof.largeIdentity),
    joinedWrongly = conjoinedDiamonds(first.formations).some((pair) => pair.some((f) => f.identity === proof.chosenDiamond) &&
      pair.some((f) => f.identity === proof.releasedDiamond)),
    preserves = existing ? crescent?.kind === 'crescent' && trace.slice(0, proof.setupEnd + 1).every((state) =>
      find(state, crescent.identity)?.links === proof.crescentLinks) :
      chosen && third && trace.slice(0, proof.setupEnd + 1).every((state) => find(state, chosen.identity) && find(state, third.identity)),
    trigger = path.slice(proof.setupEnd), recognizedTrigger = !!setup && isCrescentTrigger(setup.positions, trigger, color),
    valid = !!(proof.setupEnd >= 0 && crescentSetupAllowed(first.positions, path.slice(0, proof.setupEnd), color, profile.maxTrapMoves) &&
      (existing || joinedWrongly && !first.formations.some((f) => ['crescent', 'pacman'].includes(f.kind))) &&
      preserves && small && finalSmall && large && third &&
      (existing || !trace.slice(0, proof.setupEnd).some((state) => find(state, proof.smallIdentity))) &&
      (existing ? includesFormation(crescent, small) && formationIds(third).every((id) => !formationIds(crescent).includes(id)) : includesFormation(small, chosen)) &&
      includesFormation(large, third) &&
      (existing ? formationIds(crescent).filter((id) => !formationIds(small).includes(id)) :
        formationIds(released).filter((id) => !formationIds(chosen).includes(id))).every((id) => formationIds(large).includes(id)) &&
      recognizedTrigger && matchesPattern(final.paint, target.first) && (existing || !find(final, released.identity)) &&
      proof.steps.length === (proof.setupEnd ? 2 : 1) && proof.steps[0].from === 0 &&
      (proof.setupEnd ? proof.steps[0].to === proof.setupEnd && proof.steps[1].from === proof.setupEnd : true) &&
      proof.steps.at(-1).to === path.length);
  return { category: startCategory(target, color, 'fc'), technique: 'diamond-crescent', recognizable: false,
    constructive: valid, allowed: valid, recognizedTrigger, faceAdjustments: 0, breaks: 0, simultaneous: 0,
    separatedWrongJoin: valid && !existing, maxSegment: Math.max(proof.setupEnd, trigger.length), steps: proof.steps,
    difficulty: Math.max(0, proof.setupEnd - 1),
    summary: valid && existing ? `The ${formationName(crescent)} is already built. ${proof.setupEnd ? 'Make' : 'Use'} the ${formationName(third)} and insert it with the diamond–crescent trigger.` : valid ? proof.setupEnd
      ? `The ${formationName(chosen)} and ${formationName(released)} share a triangle but make the wrong trap. Extend the ${formationName(chosen)} into a small trap; the ${formationName(third)} connects with the other edge using a diamond–crescent trigger.`
      : `The ${formationName(small)} is already made. Connect the ${formationName(third)} with the other edge using the diamond–crescent trigger.`
      : 'The diamond–crescent formation does not match.' };
}
