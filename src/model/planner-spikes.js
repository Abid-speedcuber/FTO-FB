import { plannerTrace, formationName, matchesPattern, startCategory } from './planner-formations.js';

const ids = (f) => f.identity.split(':')[1].split(',').map(Number);
const contains = (a, b) => ids(b).every((id) => ids(a).includes(id));
const separate = (a, b) => ids(a).every((id) => !ids(b).includes(id));
export function analyzeSpikes(scramble, path, color, target, proof, profile) {
  const trace = plannerTrace(scramble, path, color), find = (i, identity) => trace[i]?.formations.find((f) => f.identity === identity),
    largeSpikes = find(0, proof.largeSpikes), smallSpikes = find(0, proof.smallSpikes),
    first = find(proof.connectionEnd, proof.firstDiamond), second = find(proof.connectionEnd, proof.secondDiamond),
    large = find(proof.largeEnd, proof.largeIdentity), small = find(proof.smallEnd, proof.smallIdentity),
    max = Math.min(2, profile.maxTrapMoves), boundaries = [0, proof.connectionEnd, proof.largeEnd, proof.smallEnd, path.length],
    maxSegment = Math.max(...boundaries.slice(1).map((to, i) => to - boundaries[i])),
    keep = (from, to, identities) => trace.slice(from, to + 1).every((_, k) => identities.every((id) => find(from + k, id))),
    unionsMatch = first && second && largeSpikes && smallSpikes && separate(first, second) &&
      ids(first).length + ids(second).length === ids(largeSpikes).length + ids(smallSpikes).length &&
      [...ids(first), ...ids(second)].every((id) => [...ids(largeSpikes), ...ids(smallSpikes)].includes(id)),
    valid = !!(largeSpikes?.kind === 'large-spikes' && smallSpikes?.kind === 'small-spikes' &&
      !trace[0].formations.some((f) => ['diamond', 'large', 'small', 'crescent', 'pacman'].includes(f.kind)) &&
      proof.connectionEnd > 0 && boundaries.every((to, i) => !i || to >= boundaries[i - 1]) && maxSegment <= max && unionsMatch &&
      (profile.level > 1 || proof.largeEnd - proof.connectionEnd <= 1) &&
      keep(0, proof.connectionEnd, [proof.largeSpikes, proof.smallSpikes]) &&
      keep(proof.connectionEnd, proof.largeEnd, [proof.firstDiamond, proof.secondDiamond]) &&
      large && contains(large, first) && separate(large, second) &&
      keep(proof.largeEnd, proof.smallEnd, [proof.largeIdentity, proof.secondDiamond]) &&
      small && contains(small, second) && separate(large, small) &&
      keep(proof.smallEnd, path.length, [proof.largeIdentity, proof.smallIdentity]) &&
      matchesPattern(trace.at(-1).paint, target.first) &&
      proof.steps.every((s, i) => s.from === (proof.steps[i - 1]?.to ?? 0) && s.to > s.from) && proof.steps.at(-1)?.to === path.length);
  return { category: startCategory(target, color, 'fc'), technique: 'spikes-center', recognizable: false,
    constructive: valid, allowed: valid, faceAdjustments: 0, breaks: 0, simultaneous: 0, maxSegment, difficulty: 0, steps: proof.steps,
    summary: valid ? `Connect the correctly ordered ${formationName(largeSpikes)} with the ${formationName(smallSpikes)} to make two diamonds. Use the ${formationName(first)} for the large trap and keep the ${formationName(second)} for the small trap.`
      : 'The spikes do not form a compatible pair.' };
}
