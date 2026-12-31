import { goalsFor, physicalGroups, solved, stickerPositions, colorsAt, permutations, turnPermutations, names } from './fto.js';
import { goalCategory } from './goal-filters.js';

const pieces = physicalGroups(), pieceAt = new Map(pieces.flatMap((p, i) => p.map((slot) => [slot, i]))),
  kindAt = new Map(pieces.flatMap((p) => p.map((slot) => [slot, p.length]))), banks = new Map();
const key = (pattern) => [...pattern].sort((a, b) => a[0] - b[0]).map((p) => p.join(':')).join(',');
export const adjacent = (a, b) => solved[a].vertices.filter((v) => solved[b].vertices.some((w) => v.every((x, i) => x === w[i]))).length === 2;
export const matchesPattern = (paint, pattern) => pattern.every(([slot, color]) => paint[slot] === color);
export function centerEdgeFaces(positions, color) {
  return new Map(pieces.filter((p) => p.length === 2 && p.some((id) => solved[id].color === color)).map((p) => {
    const white = p.find((id) => solved[id].color === color), other = p.find((id) => id !== white);
    return [solved[other].color, Math.floor(positions[white] / 9)];
  }));
}
export function largeTargetsExistingEdge(edgeFaces, diamond, large, color) {
  const diamondSide = diamond.find(([, c]) => c !== color)?.[1],
    otherSide = large.find(([, c]) => c !== color && c !== diamondSide)?.[1],
    triangle = large.find(([slot]) => kindAt.get(slot) === 1);
  return !!triangle && diamondConnectionColor(diamond, color) === otherSide && edgeFaces.get(otherSide) === Math.floor(triangle[0] / 9);
}
export function diamondConnectionColor(pattern, color) {
  return plannerBank(color).formations.find((f) => f.kind === 'diamond' && f.pattern.length === pattern.length &&
    pattern.every(([slot, paint]) => f.pattern.some(([s, c]) => s === slot && c === paint)))?.connectsTo;
}

// The first turn parks the loose edge while the original diamond waits.
// The second turn must put that same diamond into the new large trap.
export function edgeFirstMeetingFace(start, setup, end, diamond, large, color) {
  const ids = (formation) => formation.identity.split(':')[1].split(',').map(Number);
  const diamondIds = ids(diamond), largeIds = new Set(ids(large));
  if (!diamondIds.every((id) => largeIds.has(id) && start.positions[id] === setup.positions[id])) return false;
  const side = diamondConnectionColor(diamond.pattern, color);
  const startEdges = centerEdgeFaces(start.positions, color), setupEdges = centerEdgeFaces(setup.positions, color);
  const parkedFace = setupEdges.get(side);
  const diamondFace = Math.floor(diamond.pattern.find(([slot]) => kindAt.get(slot) === 1)[0] / 9);
  return parkedFace != null && parkedFace !== diamondFace && parkedFace !== startEdges.get(side) &&
    centerEdgeFaces(end.positions, color).get(side) === parkedFace &&
    largeTargetsExistingEdge(setupEdges, diamond.pattern, large.pattern, color);
}
export function movedColors(paint, move) {
  const next = new Uint8Array(72), permutation = permutations[move];
  for (let slot = 0; slot < 72; slot++) next[permutation[slot]] = paint[slot];
  return next;
}
export function plannerBank(color) {
  if (banks.has(color)) return banks.get(color);
  const list = [], seen = new Set(), add = (kind, pattern) => {
    const signature = `${kind}:${key(pattern)}`;
    if (!seen.has(signature)) { seen.add(signature); list.push({ kind, pattern, key: signature }); }
  };
  const centers = goalsFor(color, 'fc'), arrows = goalsFor(color, 'pseudo-arrow');
  for (const goal of centers) {
    const pattern = goal.first, front = pattern.filter(([, paint]) => paint === color),
      triangles = front.filter(([slot]) => kindAt.get(slot) === 1), edges = front.filter(([slot]) => kindAt.get(slot) === 2);
    for (const [triangle] of triangles) {
      const touching = edges.filter(([edge]) => adjacent(triangle, edge));
      if (touching.length !== 2) throw new Error('Invalid large-trap geometry');
      const ids = new Set(touching.map(([edge]) => pieceAt.get(edge))),
        large = pattern.filter(([slot]) => slot === triangle || ids.has(pieceAt.get(slot))), slots = new Set(large.map(([slot]) => slot));
      const small = pattern.filter(([slot]) => !slots.has(slot));
      add('large', large); add('small', small);
      add('large-spikes', large.filter(([slot]) => kindAt.get(slot) === 2));
      add('small-spikes', small.filter(([slot]) => kindAt.get(slot) === 1));
      for (const [edge] of touching) add('diamond', pattern.filter(([slot]) => slot === triangle || pieceAt.get(slot) === pieceAt.get(edge)));
    }
  }
  for (const goal of arrows) {
    const center = new Set(goal.firstCenter.map(([slot]) => slot));
    const triple = goal.plusOne.filter(([slot]) => !center.has(slot));
    add('triple', triple);
    for (const [triangle] of triple.filter(([slot]) => kindAt.get(slot) === 1))
      add('half-triple', triple.filter(([slot]) => slot === triangle || kindAt.get(slot) === 4));
    add('large', goal.first.filter(([slot, paint]) => kindAt.get(slot) === 2 || (kindAt.get(slot) === 1 && paint === color)));
  }
  for (const diamond of list.filter((f) => f.kind === 'diamond')) {
    const side = diamond.pattern.find(([, paint]) => paint !== color)?.[1],
      large = list.find((f) => f.kind === 'large' && diamond.pattern.every(([slot, paint]) => f.pattern.some(([s, c]) => s === slot && c === paint)));
    diamond.connectsTo = large?.pattern.find(([, paint]) => paint !== color && paint !== side)?.[1];
  }
  const whitePieces = pieces.filter((p) => p.length <= 2 && p.some((id) => solved[id].color === color))
    .map((p) => ({ ids: p, id: p.find((id) => solved[id].color === color), kind: p.length === 1 ? 'triangle' : 'edge' }));
  const value = { color, formations: list, whitePieces, starts: [...centers.map((target) => ({ mode: 'fc', target })),
    ...arrows.map((target) => ({ mode: 'pseudo-arrow', target }))] };
  banks.set(color, value); return value;
}
export function detectFormations(paint, positions, bank) {
  const identities = new Uint8Array(72);
  positions.forEach((slot, id) => { identities[slot] = id; });
  const formed = bank.formations.filter((formation) => matchesPattern(paint, formation.pattern)).map((formation) => ({
    ...formation, identity: `${formation.kind}:${formation.pattern.map(([slot]) => identities[slot]).sort((a, b) => a - b).join(',')}`,
  }));
  return [...formed, ...connectedFcShapes(positions, bank)];
}
export function connectedFcShapes(positions, bank) {
  const nodes = bank.whitePieces, neighbors = nodes.map((a) => nodes.flatMap((b, i) =>
    a !== b && Math.floor(positions[a.id] / 9) === Math.floor(positions[b.id] / 9) && adjacent(positions[a.id], positions[b.id]) ? [i] : [])),
    visited = new Set(), result = [];
  for (let i = 0; i < nodes.length; i++) {
    if (visited.has(i)) continue;
    const component = [i]; visited.add(i);
    for (const n of component) for (const other of neighbors[n]) if (!visited.has(other)) { visited.add(other); component.push(other); }
    if (component.filter((n) => neighbors[n].length === 1).length !== 2 || component.some((n) => neighbors[n].length > 2 ||
      neighbors[n].some((other) => nodes[n].kind === nodes[other].kind))) continue;
    const triangles = component.filter((n) => nodes[n].kind === 'triangle').length,
      kind = component.length === 4 && triangles === 2 ? 'crescent' : component.length === 5 && triangles === 3 ? 'pacman' : null;
    if (!kind) continue;
    const ids = component.flatMap((n) => nodes[n].ids).sort((a, b) => a - b),
      links = component.flatMap((n) => neighbors[n].filter((other) => n < other)
        .map((other) => [nodes[n].id, nodes[other].id].sort((a, b) => a - b).join('-'))).sort().join('/');
    result.push({ kind, identity: `${kind}:${ids.join(',')}`, links,
      pattern: ids.map((id) => [positions[id], solved[id].color]) });
  }
  return result;
}
export function startCategory(target, color, mode) {
  if (mode === 'fc') return { name: 'First center', key: 'fc', cost: 13 };
  if (mode === 'fb') return { name: 'First block', key: 'fb', cost: 0 };
  const category = goalCategory(target, color, 'pseudo-arrow'),
    front = Math.floor(target.shapeFirst.find(([slot, paint]) => kindAt.get(slot) === 1 && paint === color)[0] / 9),
    facing = target.triplet.find(([slot]) => kindAt.get(slot) === 4 && Math.floor(slot / 9) === front)[1],
    flipped = facing !== color, correctSlot = category.triplet.split('-').sort().join('-') === category.slot.split('-').sort().join('-');
  if (!flipped && correctSlot) return { name: 'Arrow block', key: 'ab', cost: 10 };
  return { name: `Pseudo arrow block · ${flipped ? 'flipped' : 'oriented'} · ${correctSlot ? 'matching' : 'other'} slot`,
    key: flipped ? correctSlot ? 'pab-flipped-matching' : 'pab-flipped-other' : 'pab-oriented-other', cost: flipped && !correctSlot ? 12 : 14 };
}
export function formationName(formation) {
  const label = { large: 'large trap', small: 'small trap', triple: 'triple', 'half-triple': 'half-triple', diamond: 'diamond', crescent: 'crescent', pacman: 'pacman', 'large-spikes': 'large spikes', 'small-spikes': 'small spikes' }[formation.kind],
    colors = [...new Set([...formation.pattern.filter(([slot]) => kindAt.get(slot) === 1),
      ...formation.pattern.filter(([slot]) => !['triple', 'half-triple'].includes(formation.kind) && kindAt.get(slot) !== 1)].map(([, color]) => color))];
  return `${colors.map((c) => names[c]).join('–')} ${label}`;
}

export function preservesTriples(trace, identities, level) {
  const allowance = level >= 6 ? 1 : 0;
  for (const identity of identities) {
    let formed = false, missing = 0;
    for (const state of trace) {
      const intact = state.formations.some((f) => f.kind === 'triple' && f.identity === identity);
      if (intact) formed = true;
      else if (formed && ++missing > allowance) return false;
    }
    if (formed && !trace.at(-1).formations.some((f) => f.kind === 'triple' && f.identity === identity)) return false;
  }
  return true;
}
export function plannerTrace(scramble, path, color) {
  const bank = plannerBank(color), positions = stickerPositions(scramble), result = [];
  let current = positions, paint = colorsAt(current);
  for (let step = 0; step <= path.length; step++) {
    result.push({ paint, positions: current, formations: detectFormations(paint, current, bank) });
    if (step < path.length) { const permutation = turnPermutations[path[step]]; current = current.map((slot) => permutation[slot]); paint = colorsAt(current); }
  }
  return result;
}
