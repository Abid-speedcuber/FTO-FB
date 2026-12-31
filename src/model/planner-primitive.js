import { moves, permutations, candidateMask, stickerPositions, solved, goalsFor, solutionMask, physicalGroups, names } from './fto.js';
import { plannerBank, formationName, diamondConnectionColor } from './planner-formations.js';
import { diagonalLargeOptions } from './planner-diagonal.js';
import { directCenterOptions, smallTrapOptions } from './planner-small-trap.js';
import { recommendHold } from './planner-hold.js';

// Familiar face adjustments and open / insert / restore conjugates. Search
// chooses one visible subgoal at a time, never a complete-FB continuation.
export const CENTER_PRIMITIVES = moves.map((_, move) => [move]);
for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) {
  if ((x >> 1) !== (y >> 1) && !moves[x].normal.every((v, i) => v === -moves[y].normal[i]))
    CENTER_PRIMITIVES.push([x, y, x ^ 1]);
}
const key = (paint) => String.fromCharCode(...paint);
const occupiedCache = new WeakMap();
const physical = physicalGroups(), companionAt = new Map(physical.filter((p) => p.length === 2).flatMap((p) => p.map((id) => [id, p.find((other) => other !== id)]))),
  triangleSlots = new Set(physical.filter((p) => p.length === 1).flat());
function edgeFace(paint, side) {
  const sideSlot = paint.findIndex((c) => c === side + 1), whiteSlot = companionAt.get(sideSlot);
  return whiteSlot == null ? -1 : Math.floor(whiteSlot / 9);
}
function destinationPolicies(paint, diamond, color) {
  const side = diamond.find(([, c]) => c !== color)?.[1], destination = diamondConnectionColor(diamond, color), result = [];
  for (const c of new Set(paint)) if (c && c !== color + 1 && c !== side + 1)
    if (c - 1 === destination) result.push({ edgeColor: c - 1, edgeFace: edgeFace(paint, c - 1), keepEdgeFace: true });
  return result;
}
export const matchesPrimitivePattern = (paint, pattern) => pattern.every(([slot, color]) => paint[slot] === color + 1);
export function primitivePaint(scramble, color) {
  const positions = stickerPositions(scramble), paint = new Uint8Array(72);
  for (const id of candidateMask(color, 'fc')) paint[positions[id]] = solved[id].color + 1;
  return paint;
}
export function applyCenterPrimitive(paint, template) {
  let current = paint, occupied = occupiedCache.get(paint);
  if (!occupied) { occupied = [...paint.keys()].filter((slot) => paint[slot]); occupiedCache.set(paint, occupied); }
  const meaningful = [];
  for (const move of template) {
    if (!occupied.some((slot) => current[slot] !== current[permutations[move][slot]])) continue;
    const next = new Uint8Array(72), nextSlots = occupied.map((slot) => permutations[move][slot]);
    occupied.forEach((slot, i) => { next[nextSlots[i]] = current[slot]; });
    meaningful.push(move); current = next; occupied = nextSlots;
  }
  occupiedCache.set(current, occupied);
  return { paint: current, moves: meaningful };
}
const contains = (pattern, part) => part.every(([slot, color]) => pattern.some(([s, c]) => s === slot && c === color));
// Preserve a trap's formation, not its absolute face. A face adjustment can
// carry the whole trap intact while the other trap is built or joined.
function largeTrapRoles(paint, bank, anchor) {
  const sides = new Set(anchor.filter(([, color]) => color !== bank.color).map(([, color]) => color));
  return bank.formations.filter((f) => f.kind === 'large' &&
    f.pattern.every(([, color]) => color === bank.color || sides.has(color)) && matchesPrimitivePattern(paint, f.pattern));
}
function besideLargeTrap(paint, bank, kind, anchor) {
  return largeTrapRoles(paint, bank, anchor).flatMap((large) => remaining(paint, bank, kind, large.pattern));
}
function smallTrapRoles(paint, bank, anchor) {
  const side = anchor.find(([, color]) => color !== bank.color)?.[1];
  return bank.formations.filter((f) => f.kind === 'small' && f.pattern.some(([, color]) => color === side) && matchesPrimitivePattern(paint, f.pattern));
}
function besideSmallTrap(paint, bank, kind, anchor) {
  const side = anchor.find(([, color]) => color !== bank.color)?.[1];
  return smallTrapRoles(paint, bank, anchor).flatMap((small) => remaining(paint, bank, kind, small.pattern))
    .filter((f) => kind !== 'diamond' || f.connectsTo !== side);
}
const holdsSmall = (kind) => kind.startsWith('saved-small-');
const holdsLarge = (kind) => ['other-diamond', 'other-small', 'pattern-small', 'direct-center', 'center'].includes(kind);
const repeatedFace = (path) => path.some((move, i) => i && (move >> 1) === (path[i - 1] >> 1));
const diamondShapes = new WeakMap(), shapeKey = (pattern) => pattern.map(([slot, color]) => slot * 8 + color).sort((a, b) => a - b).join('.');
function preservesLarge(paint, path, bank, anchor) {
  for (const move of path) {
    paint = applyCenterPrimitive(paint, [move]).paint;
    if (!largeTrapRoles(paint, bank, anchor).length) return false;
  }
  return true;
}
function preservesSmall(paint, path, bank, anchor, kind) {
  let patterns = smallTrapRoles(paint, bank, anchor).map((f) => f.pattern);
  for (const move of path) {
    paint = applyCenterPrimitive(paint, [move]).paint;
    const current = smallTrapRoles(paint, bank, anchor);
    patterns = patterns.map((pattern) => pattern.map(([slot, color]) => [permutations[move][slot], color]))
      .filter((pattern) => current.some((f) => contains(f.pattern, pattern)));
    if (!patterns.length || kind === 'saved-small-center' && !besideSmallTrap(paint, bank, 'large', anchor).length) return false;
  }
  return true;
}
// Equal-colored triangles are interchangeable in the goal, but replacing one
// in an existing diamond is a new construction, not preservation of that pair.
export function preservesPrimitiveDiamond(paint, path, bank, kind, anchor, policy) {
  let diamonds = kind === 'large' ? sameDiamondRole(paint, bank, anchor, policy?.edgeColor) :
    kind === 'other-small' ? besideLargeTrap(paint, bank, 'diamond', anchor) :
    kind === 'saved-small-large' ? besideSmallTrap(paint, bank, 'diamond', anchor) : null;
  if (!diamonds) return true;
  if (!diamondShapes.has(bank)) diamondShapes.set(bank, new Set(bank.formations.filter((f) => f.kind === 'diamond').map((f) => shapeKey(f.pattern))));
  const shapes = diamondShapes.get(bank);
  diamonds = diamonds.map((f) => f.pattern);
  for (const move of path) {
    diamonds = diamonds.map((pattern) => pattern.map(([slot, color]) => [permutations[move][slot], color]))
      .filter((pattern) => shapes.has(shapeKey(pattern)));
    if (!diamonds.length) return false;
  }
  return true;
}
function remaining(paint, bank, kind, anchor) {
  const slots = new Set(anchor.map(([slot]) => slot));
  return bank.formations.filter((f) => f.kind === kind && !f.pattern.some(([slot]) => slots.has(slot)) && matchesPrimitivePattern(paint, f.pattern));
}
function sameDiamondRole(paint, bank, anchor, connection) {
  const side = anchor.find(([, color]) => color !== bank.color)?.[1];
  return bank.formations.filter((f) => f.kind === 'diamond' && f.pattern.some(([, color]) => color === side) &&
    (connection == null || f.connectsTo === connection) && matchesPrimitivePattern(paint, f.pattern));
}
export function primitiveGoal(paint, bank, kind, anchor, policy) {
  if (kind === 'diamond') return bank.formations.find((f) => f.kind === 'diamond' && matchesPrimitivePattern(paint, f.pattern));
  if (kind === 'diagonal-large') return matchesPrimitivePattern(paint, anchor);
  if (kind === 'large') { const diamonds = sameDiamondRole(paint, bank, anchor, policy?.edgeColor);
    return bank.formations.find((f) => f.kind === 'large' && diamonds.some((d) => contains(f.pattern, d.pattern)) &&
      (!policy || f.pattern.some(([, c]) => c === policy.edgeColor) &&
        f.pattern.some(([slot]) => triangleSlots.has(slot) && Math.floor(slot / 9) === policy.edgeFace)) && matchesPrimitivePattern(paint, f.pattern)); }
  if (kind === 'other-diamond') return besideLargeTrap(paint, bank, 'diamond', anchor)[0];
  if (kind === 'other-small' || kind === 'pattern-small') return besideLargeTrap(paint, bank, 'small', anchor)[0];
  if (kind === 'saved-small-diamond') return besideSmallTrap(paint, bank, 'diamond', anchor)[0];
  if (kind === 'saved-small-large') return besideSmallTrap(paint, bank, 'large', anchor)[0];
  return goalsFor(bank.color, 'fc').find((goal) => matchesPrimitivePattern(paint, goal.first));
}
export function primitiveKeep(paint, bank, kind, anchor, policy) {
  if (!anchor) return true;
  if (kind === 'diagonal-large') return true;
  if (kind === 'large') return !!sameDiamondRole(paint, bank, anchor, policy?.edgeColor).length &&
    (!policy?.keepEdgeFace || edgeFace(paint, policy.edgeColor) === policy.edgeFace);
  if (kind === 'other-diamond' || kind === 'pattern-small' || kind === 'direct-center') return !!largeTrapRoles(paint, bank, anchor).length;
  if (kind === 'other-small') return !!besideLargeTrap(paint, bank, 'diamond', anchor).length;
  if (kind === 'center') return !!besideLargeTrap(paint, bank, 'small', anchor).length;
  if (kind === 'saved-small-diamond') return !!smallTrapRoles(paint, bank, anchor).length;
  if (kind === 'saved-small-large') return !!besideSmallTrap(paint, bank, 'diamond', anchor).length;
  if (kind === 'saved-small-center') return !!besideSmallTrap(paint, bank, 'large', anchor).length;
  if (!matchesPrimitivePattern(paint, anchor)) return false;
  return true;
}

class Queue {
  heap = [];
  push(value) {
    let i = this.heap.length; this.heap.push(value);
    while (i) { const parent = (i - 1) >> 1; if (this.heap[parent].cost <= value.cost) break;
      this.heap[i] = this.heap[parent]; i = parent; } this.heap[i] = value;
  }
  pop() {
    const top = this.heap[0], last = this.heap.pop(); if (!this.heap.length) return top;
    let i = 0;
    while (i * 2 + 1 < this.heap.length) { let child = i * 2 + 1;
      if (child + 1 < this.heap.length && this.heap[child + 1].cost < this.heap[child].cost) child++;
      if (last.cost <= this.heap[child].cost) break; this.heap[i] = this.heap[child]; i = child;
    } this.heap[i] = last; return top;
  }
}

// Exhaust the finite center-only graph if necessary. Intact traps may move
// between faces; undefined pieces never enter the search state.
export function findPrimitiveStage(start, bank, kind, anchor = null, options = {}) {
  const { policy, cache, maxCost = Infinity, previousMove, level = 1 } = options,
    stateKey = (paint, lastMove) => `${key(paint)}:${lastMove == null ? -1 : lastMove >> 1}`,
    cacheKey = cache ? `${kind}:${key(start)}:${JSON.stringify(anchor)}:${JSON.stringify(policy)}:${maxCost}:${previousMove}:${level}` : null;
  if (cache?.has(cacheKey)) return cache.get(cacheKey);
  const queue = new Queue(), best = new Map([[stateKey(start, previousMove), 0]]);
  queue.push({ paint: start, cost: 0, actions: [], lastMove: previousMove });
  while (queue.heap.length) {
    const node = queue.pop(); if (node.cost !== best.get(stateKey(node.paint, node.lastMove))) continue;
    const goal = primitiveGoal(node.paint, bank, kind, anchor, policy);
    if (goal) { const found = { ...node, goal, policy }; cache?.set(cacheKey, found); return found; }
    for (let template = 0; template < CENTER_PRIMITIVES.length; template++) {
      const next = applyCenterPrimitive(node.paint, CENTER_PRIMITIVES[template]), cost = node.cost + next.moves.length,
        nextKey = stateKey(next.paint, next.moves.at(-1));
      if (!next.moves.length || cost > maxCost || cost >= (best.get(nextKey) ?? Infinity) ||
        level < 4 && repeatedFace(node.lastMove == null ? next.moves : [node.lastMove, ...next.moves]) ||
        !primitiveKeep(next.paint, bank, kind, anchor, policy) ||
        level < 3 && !preservesPrimitiveDiamond(node.paint, next.moves, bank, kind, anchor, policy) ||
        holdsSmall(kind) && !preservesSmall(node.paint, next.moves, bank, anchor, kind) ||
        level < 4 && holdsLarge(kind) && !preservesLarge(node.paint, next.moves, bank, anchor)) continue;
      best.set(nextKey, cost); queue.push({ paint: next.paint, cost, lastMove: next.moves.at(-1),
        actions: [...node.actions, { template, moves: next.moves }] });
    }
  }
  cache?.set(cacheKey, null); return null;
}

export function primitiveDiamondChoices(paint, bank) {
  const visible = bank.formations.filter((f) => f.kind === 'diamond' && matchesPrimitivePattern(paint, f.pattern));
  if (visible.length) return visible.map((goal) => ({ paint, cost: 0, actions: [], goal }));
  const choices = [];
  for (let move = 0; move < 16; move++) {
    const next = applyCenterPrimitive(paint, [move]); if (!next.moves.length) continue;
    for (const goal of bank.formations.filter((f) => f.kind === 'diamond' && matchesPrimitivePattern(next.paint, f.pattern)))
      choices.push({ paint: next.paint, cost: 1, actions: [{ template: move, moves: next.moves }], goal });
  }
  return choices.length ? choices : [findPrimitiveStage(paint, bank, 'diamond')].filter(Boolean);
}

function appendStage(plan, result, kind, anchor, description, staging) {
  const from = plan.moves.length, stage = { kind, anchor, policy: result.policy, from, to: from + result.cost, goal: result.goal.pattern ?? result.goal.first };
  for (const [index, action] of result.actions.entries()) {
    const start = plan.moves.length; plan.moves.push(...action.moves);
    plan.actions.push({ ...action, from: start, to: plan.moves.length, stage: plan.stages.length });
    plan.steps.push({ from: start, to: plan.moves.length,
      description: `${index === result.actions.length - 1 ? description : staging ?? `Position a loose piece for the ${formationName(result.goal)}.`}${CENTER_PRIMITIVES[action.template].length === 3 ? ' Use a basic insert/restore trigger.' : ''}` });
  }
  plan.stages.push(stage); plan.paint = result.paint;
}
const clone = (plan) => ({ ...plan, moves: [...plan.moves], actions: [...plan.actions], stages: [...plan.stages], steps: [...plan.steps] });
function finishCenter(foundation, bank) {
  const plan = clone(foundation), anchor = foundation.largePattern; let otherCost = 0;
  for (const kind of ['other-diamond', 'other-small', 'center']) {
    const found = findPrimitiveStage(plan.paint, bank, kind, anchor, { cache: foundation.cache, previousMove: plan.moves.at(-1), level: foundation.level }); if (!found) return null;
    const name = kind === 'center' ? 'first center' : formationName(found.goal),
      label = kind === 'other-diamond' ? `Form the ${name}.` : kind === 'other-small' ? `Add the remaining triangle to complete the ${name}.` : 'Join the two traps into the first center.',
      staging = kind === 'other-small' ? `Stage the remaining triangle for the ${name}.` : kind === 'center' ? 'Align the small trap with the large trap.' : undefined;
    appendStage(plan, found, kind, anchor, label, staging); if (kind !== 'center') otherCost += found.cost;
  }
  plan.otherCost = otherCost;
  return preferSmallPattern(foundation, bank, plan);
}

function preferSmallPattern(foundation, bank, ordinary) {
  const budget = ordinary.moves.length - foundation.moves.length + 1;
  const anchor = foundation.largePattern;
  const executionCost = (plan, goal) => plan.moves.length + recommendHold({
    moves: plan.moves, target: goal, color: bank.color, steps: plan.steps, trapReady: foundation.largeEnd,
  }).cost;
  const ordinaryGoal = primitiveGoal(ordinary.paint, bank, 'center', anchor);
  let best = ordinary, bestCost = executionCost(ordinary, ordinaryGoal);
  const visible = foundation.paint.map((value) => value ? value - 1 : 255);
  for (const direct of directCenterOptions(visible, bank.color, budget)) {
    if (repeatedFace([...foundation.moves.slice(-1), ...direct.moves]) ||
        !preservesLarge(foundation.paint, direct.moves, bank, anchor)) continue;
    let paint = foundation.paint;
    const actions = direct.moves.map((move) => {
      const next = applyCenterPrimitive(paint, [move]);
      paint = next.paint;
      return { template: move, moves: next.moves };
    });
    if (actions.some((action) => !action.moves.length)) continue;
    const alternative = clone(foundation);
    appendStage(alternative, { paint, goal: direct.goal, actions, cost: direct.moves.length },
      'direct-center', anchor, 'Finish the first center with the direct insertion.');
    alternative.steps = [...foundation.steps, { from: foundation.moves.length, to: alternative.moves.length,
      description: 'Finish the first center with the direct insertion.' }];
    alternative.otherCost = direct.moves.length;
    const cost = executionCost(alternative, direct.goal);
    if (cost < bestCost) { best = alternative; bestCost = cost; }
  }
  for (const recipe of smallTrapOptions(visible, bank.color, budget)) {
    if (repeatedFace([...foundation.moves.slice(-1), ...recipe.moves]) ||
        !preservesLarge(foundation.paint, recipe.moves, bank, anchor)) continue;
    let paint = foundation.paint;
    const actions = recipe.moves.map((move) => {
      const turn = applyCenterPrimitive(paint, [move]);
      paint = turn.paint;
      return { template: move, moves: turn.moves };
    });
    if (actions.some((action) => !action.moves.length) ||
        !besideLargeTrap(paint, bank, 'small', anchor).some((f) => contains(f.pattern, recipe.goal.pattern))) continue;
    const join = findPrimitiveStage(paint, bank, 'center', anchor, { cache: foundation.cache,
      previousMove: recipe.moves.at(-1), level: foundation.level, maxCost: budget - recipe.moves.length });
    if (!join) continue;
    const alternative = clone(foundation);
    appendStage(alternative, { paint, goal: recipe.goal, actions, cost: recipe.moves.length },
      'pattern-small', anchor, `Make the small trap with ${recipe.label}.`, `Set up ${recipe.label}.`);
    const start = foundation.moves.length;
    alternative.steps = [...foundation.steps, ...(recipe.setupCount ? [
      { from: start, to: start + recipe.setupCount, description: `Set up ${recipe.label}.` },
    ] : []), { from: start + recipe.setupCount, to: alternative.moves.length,
      description: `Make the small trap with ${recipe.label}.` }];
    appendStage(alternative, join, 'center', anchor, 'Join the two traps into the first center.', 'Align the small trap with the large trap.');
    alternative.smallPattern = recipe.label;
    alternative.otherCost = recipe.moves.length;
    const cost = executionCost(alternative, join.goal) - 1.1;
    if (cost < bestCost) { best = alternative; bestCost = cost; }
  }
  return best;
}

function finishFromSmall(base, bank, small) {
  const plan = clone(base), anchor = small.pattern;
  plan.savedSmallPattern = anchor;
  for (const kind of ['saved-small-diamond', 'saved-small-large', 'saved-small-center']) {
    const found = findPrimitiveStage(plan.paint, bank, kind, anchor,
      { cache: base.cache, previousMove: plan.moves.at(-1), level: base.level });
    if (!found) return null;
    const label = kind === 'saved-small-diamond' ? `Form the ${formationName(found.goal)} while keeping the existing ${formationName(small)}.` :
      kind === 'saved-small-large' ? `Add the other edge to make the ${formationName(found.goal)}. Keep the existing ${formationName(small)} intact.` :
      `Join the large trap and the existing ${formationName(small)} into the first center.`;
    appendStage(plan, found, kind, anchor, label,
      kind === 'saved-small-center' ? 'Align the large trap with the existing small trap.' : undefined);
    if (kind === 'saved-small-large') { plan.largePattern = found.goal.pattern; plan.largeEnd = plan.moves.length; }
  }
  return plan;
}

export function primitiveFirstCenters(scramble, color, { level = 1, savedSmallOnly = false } = {}) {
  const bank = plannerBank(color), paint = primitivePaint(scramble, color),
    base = { paint, moves: [], actions: [], stages: [], steps: [], cache: new Map(), level }, bases = [];
  const ready = goalsFor(color, 'fc').find((g) => matchesPrimitivePattern(paint, g.first));
  if (ready) return [{ color, mode: 'fc', source: 'primitive-center', moves: [], target: ready,
    construction: { kind: 'primitive-center', actions: [], stages: [], steps: [] } }];
  const candidates = bank.formations.filter((f) => f.kind === 'small' && matchesPrimitivePattern(paint, f.pattern))
    .map((small) => finishFromSmall(base, bank, small)).filter(Boolean);
  let initialLarge = bank.formations.find((f) => f.kind === 'large' && matchesPrimitivePattern(paint, f.pattern));
  if (!initialLarge && !savedSmallOnly) {
    const diamonds = primitiveDiamondChoices(paint, bank), foundations = [];
    for (const diag of diagonalLargeOptions(paint.map((value) => value ? value - 1 : 255), bank)) {
      const templates = diag.setup == null ? [diag.trigger] : [[diag.setup], diag.trigger];
      let current = paint;
      const actions = templates.map((sequence) => {
        const template = CENTER_PRIMITIVES.findIndex((moves) => moves.join() === sequence.join());
        const next = applyCenterPrimitive(current, sequence);
        current = next.paint;
        return { template, moves: next.moves };
      });
      if (actions.some((action, i) => action.template < 0 || action.moves.length !== templates[i].length)) continue;
      const candidate = clone(base);
      appendStage(candidate, { paint: current, goal: diag.goal, cost: diag.moves.length, actions },
        'diagonal-large', diag.goal.pattern, `Use the ${diag.kind} trigger to make the ${formationName(diag.goal)}.`,
        `Adjust the face to set up ${diag.kind}.`);
      candidate.largePattern = diag.goal.pattern;
      candidate.largeEnd = candidate.moves.length;
      foundations.push(candidate);
    }
    for (const diamond of diamonds) {
      if (!diamond) continue; const candidate = clone(base);
      appendStage(candidate, diamond, 'diamond', null, `Make the ${formationName(diamond.goal)}.`);
      for (const policy of destinationPolicies(diamond.paint, diamond.goal.pattern, color)) {
        const large = findPrimitiveStage(candidate.paint, bank, 'large', diamond.goal.pattern, { policy, cache: base.cache, maxCost: 3, previousMove: candidate.moves.at(-1), level }) ??
          findPrimitiveStage(candidate.paint, bank, 'large', diamond.goal.pattern, { policy: { ...policy, keepEdgeFace: false }, cache: base.cache, previousMove: candidate.moves.at(-1), level });
        if (!large) continue; const anchored = clone(candidate);
        appendStage(anchored, large, 'large', diamond.goal.pattern,
          `Send the ${formationName(diamond.goal)} to the ${names[policy.edgeColor]} edge's face to make the ${formationName(large.goal)}.`);
        anchored.largePattern = large.goal.pattern; anchored.largeEnd = anchored.moves.length;
        foundations.push(anchored);
      }
    }
    if (!foundations.length && !candidates.length) throw new Error('Primitive large-trap graph is disconnected.');
    bases.push(...foundations.sort((a, b) => a.moves.length - b.moves.length));
  }
  if (initialLarge && !savedSmallOnly) { base.largePattern = initialLarge.pattern; base.largeEnd = base.moves.length; bases.push(base); }
  for (const base of bases) {
    const ordinary = finishCenter(base, bank);
    if (!ordinary) continue;
    candidates.push(ordinary);
    // A one-move diamond is made first. Preparation is inserted afterward,
    // preserving that pair and its destination edge, never replacing it.
    const largeIndex = base.stages.findIndex((s) => s.kind === 'large');
    if (largeIndex >= 0 && base.stages[largeIndex].to > base.stages[largeIndex].from && base.moves.length &&
      base.actions.every((a) => CENTER_PRIMITIVES[a.template].length === 1)) {
      const gap = base.stages[largeIndex].from, prefix = base.moves.slice(0, gap),
        positions = stickerPositions([...scramble, ...prefix]),
        protectedIds = solutionMask(stickerPositions([...scramble, ...base.moves]), { first: base.largePattern });
      for (const id of solutionMask(positions, { first: base.stages[largeIndex].anchor })) protectedIds.add(id);
      let atGap = paint; for (const move of prefix) atGap = applyCenterPrimitive(atGap, [move]).paint;
      for (let move = 0; move < 16; move++) {
        if (![...protectedIds].every((id) => permutations[move][positions[id]] === positions[id])) continue;
        const prep = applyCenterPrimitive(atGap, [move]); if (!prep.moves.length) continue;
        const trial = clone(base); trial.paint = prep.paint;
        for (const next of base.moves.slice(gap)) trial.paint = applyCenterPrimitive(trial.paint, [next]).paint;
        trial.moves = [...prefix, move, ...base.moves.slice(gap)]; trial.largeEnd++;
        if (level < 4 && repeatedFace(trial.moves)) continue;
        const prepStage = { kind: 'prepare', from: gap, to: gap + 1, anchor: base.stages[largeIndex].anchor, protectedIds: [...protectedIds] };
        trial.stages = base.stages.flatMap((s, i) => i === largeIndex ? [prepStage, { ...s, from: s.from + 1, to: s.to + 1 }]
          : [i < largeIndex ? s : { ...s, from: s.from + 1, to: s.to + 1 }]);
        const firstLargeAction = base.actions.findIndex((a) => a.stage >= largeIndex);
        trial.actions = [...base.actions.slice(0, firstLargeAction), { template: move, moves: [move], from: gap, to: gap + 1, stage: largeIndex },
          ...base.actions.slice(firstLargeAction).map((a) => ({ ...a, from: a.from + 1, to: a.to + 1, stage: a.stage + 1 }))];
        trial.steps = [...base.steps.filter((s) => s.to <= gap),
          { from: gap, to: gap + 1, description: 'Set up the other trap while keeping the diamond and its destination edge fixed.' },
          ...base.steps.filter((s) => s.from >= gap).map((s) => ({ ...s, from: s.from + 1, to: s.to + 1 }))];
        const complete = finishCenter(trial, bank);
        if (complete && complete.otherCost < ordinary.otherCost) {
          complete.preparation = { move, gap, before: ordinary.otherCost, after: complete.otherCost }; candidates.push(complete);
        }
      }
    }
  }
  return candidates.sort((a, b) => a.moves.length - b.moves.length || a.actions.length - b.actions.length).map((result) => {
  // Stop immediately if a trigger finishes the center before its restore.
  let current = paint, count = 0, target;
  for (const move of result.moves) { current = applyCenterPrimitive(current, [move]).paint; count++;
    target = goalsFor(color, 'fc').find((g) => matchesPrimitivePattern(current, g.first)); if (target) break; }
  if (!target) throw new Error('Primitive center did not complete its goal.');
  const actions = result.actions.filter((a) => a.from < count).map((a) => a.to <= count ? a : { ...a, moves: a.moves.slice(0, count - a.from), to: count, terminal: true });
  const raw = { color, mode: 'fc', source: 'primitive-center', moves: result.moves.slice(0, count), target,
    construction: { kind: 'primitive-center', actions, stages: result.stages.filter((s) => s.from < count || s.from === 0 && s.to === 0),
      largePattern: result.largePattern, largeEnd: result.largeEnd, preparation: result.preparation,
      savedSmallPattern: result.savedSmallPattern, smallPattern: result.smallPattern,
      steps: result.steps.filter((s) => s.from < count).map((s) => ({ ...s, to: Math.min(s.to, count) })) } };
  return level >= 4 ? simplifyPrimitivePlan(raw) : raw;
  });
}
export const primitiveFirstCenter = (scramble, color) => primitiveFirstCenters(scramble, color)[0];

export function simplifyPrimitivePlan(plan) {
  const stack = [], simplifications = [];
  for (const [index, move] of plan.moves.entries()) {
    const previous = stack.at(-1);
    if (!previous || (previous.move >> 1) !== (move >> 1)) {
      stack.push({ move, from: index, to: index + 1 }); continue;
    }
    stack.pop();
    const turns = ((previous.move & 1 ? 2 : 1) + (move & 1 ? 2 : 1)) % 3,
      after = turns ? [(move & ~1) + (turns === 2 ? 1 : 0)] : [];
    simplifications.push({ before: [previous.move, move], after });
    if (turns) stack.push({ move: after[0], from: previous.from, to: index + 1 });
  }
  if (!simplifications.length) return plan;
  const steps = [];
  for (const step of plan.construction.steps) {
    const indices = stack.flatMap((entry, i) => entry.from < step.to && entry.to > step.from ? [i] : []);
    if (!indices.length) continue;
    const from = indices[0], to = indices.at(-1) + 1, previous = steps.at(-1);
    if (previous && from < previous.to) { previous.to = to; previous.description += ` ${step.description}`; }
    else steps.push({ ...step, from, to });
  }
  return { ...plan, moves: stack.map((entry) => entry.move), construction: { ...plan.construction,
    unsimplifiedMoves: plan.moves, unsimplifiedSteps: plan.construction.steps, steps, simplifications } };
}

export function analyzePrimitiveCenter(scramble, path, color, target, proof, level = 1) {
  if (proof.unsimplifiedMoves) {
    const original = { ...proof }; delete original.unsimplifiedMoves;
    original.steps = proof.unsimplifiedSteps;
    const analysis = analyzePrimitiveCenter(scramble, proof.unsimplifiedMoves, color, target, original, level),
      simplified = simplifyPrimitivePlan({ moves: proof.unsimplifiedMoves, construction: { ...original, steps: analysis.steps } });
    return { ...analysis, allowed: analysis.allowed && level >= 4 && simplified.moves.join() === path.join(),
      difficulty: analysis.difficulty + simplified.construction.simplifications.length * 2,
      steps: simplified.construction.steps };
  }
  const bank = plannerBank(color);
  let positions = stickerPositions(scramble), paint = primitivePaint(scramble, color), at = 0,
    valid = level >= 4 || !repeatedFace(path), temporaryBreaks = 0, diamondBreaks = 0;
  const steps = proof.steps.map((step) => ({ ...step }));
  for (const action of proof.actions) {
    const template = CENTER_PRIMITIVES[action.template]; if (!template || action.from !== at) { valid = false; break; }
    const applied = applyCenterPrimitive(paint, template), actual = path.slice(action.from, action.to), stage = proof.stages[action.stage];
    if (stage?.kind === 'diagonal-large' && action.from === stage.from) {
      const segment = path.slice(stage.from, stage.to);
      if (!diagonalLargeOptions(paint.map((value) => value ? value - 1 : 255), bank).some((diag) =>
        diag.moves.length === stage.to - stage.from && diag.moves.slice(0, segment.length).join() === segment.join() &&
        diag.goal.pattern.length === stage.anchor.length && contains(diag.goal.pattern, stage.anchor))) { valid = false; break; }
    }
    if (['pattern-small', 'direct-center'].includes(stage?.kind) && action.from === stage.from) {
      const segment = path.slice(stage.from, stage.to);
      const options = stage.kind === 'direct-center' ? directCenterOptions : smallTrapOptions;
      if (!options(paint.map((value) => value ? value - 1 : 255), color, stage.to - stage.from)
        .some((recipe) => recipe.moves.length === stage.to - stage.from &&
          recipe.moves.slice(0, segment.length).join() === segment.join())) { valid = false; break; }
    }
    if (!stage || !primitiveKeep(paint, bank, stage.kind, stage.anchor, stage.policy) ||
      stage.kind === 'large' && (!stage.policy || action.from === stage.from && edgeFace(paint, stage.policy.edgeColor) !== stage.policy.edgeFace) ||
      action.to - action.from !== action.moves.length || actual.join() !== action.moves.join() ||
      !(action.terminal ? applied.moves.slice(0, actual.length).join() === actual.join() : applied.moves.join() === actual.join())) { valid = false; break; }
    if (holdsLarge(stage.kind) && !preservesLarge(paint, actual, bank, stage.anchor)) {
      temporaryBreaks++; if (level < 4) { valid = false; break; }
    }
    if (holdsSmall(stage.kind) && !preservesSmall(paint, actual, bank, stage.anchor, stage.kind)) { valid = false; break; }
    if (!preservesPrimitiveDiamond(paint, actual, bank, stage.kind, stage.anchor, stage.policy)) {
      diamondBreaks++; if (level < 3) { valid = false; break; }
      const step = steps.find((s) => s.from === action.from);
      if (step) step.description = `Rebuild the diamond rather than keep the original pair intact. ${step.description}`;
    }
    const beforePositions = positions;
    for (const move of actual) { paint = applyCenterPrimitive(paint, [move]).paint; positions = positions.map((slot) => permutations[move][slot]); }
    const terminal = action.to === path.length && matchesPrimitivePattern(paint, target.first);
    if (!terminal && !primitiveKeep(paint, bank, stage.kind, stage.anchor, stage.policy)) { valid = false; break; }
    if (stage.kind === 'prepare' && (!proof.preparation || proof.preparation.after >= proof.preparation.before ||
      !stage.protectedIds.every((id) => permutations[actual[0]][beforePositions[id]] === beforePositions[id]))) { valid = false; break; }
    if (!terminal && action.to === stage.to && stage.kind !== 'prepare' && !primitiveGoal(paint, bank, stage.kind, stage.anchor, stage.policy)) { valid = false; break; }
    at = action.to;
  }
  valid = valid && at === path.length && matchesPrimitivePattern(paint, target.first) && proof.steps.every((s, i) =>
    s.from === (proof.steps[i - 1]?.to ?? 0) && s.to > s.from) && (proof.steps.at(-1)?.to ?? 0) === path.length;
  return { category: { name: 'First center', key: 'fc', cost: 13 }, technique: 'primitive-center', recognizable: false,
    constructive: valid, allowed: valid, primitive: true, faceAdjustments: 0, breaks: temporaryBreaks + diamondBreaks,
    diamondBreaks, simultaneous: 0,
    maxSegment: Math.max(0, ...proof.actions.map((a) => a.moves.length)),
    difficulty: proof.actions.filter((a) => a.moves.length > 1).length + (proof.preparation ? 2 : 0) + temporaryBreaks * 4 + diamondBreaks * 3,
    steps, summary: !path.length ? 'The first center is already formed.' : proof.savedSmallPattern ?
      `Keep the existing ${formationName({ kind: 'small', pattern: proof.savedSmallPattern })}. Build the missing large trap, then join the two.` :
      proof.preparation ? 'Clear the loose pieces before forming the obvious large trap. Then build the other trap and join them with basic insert/restore triggers.'
      : 'Build the first center one visible piece or pair at a time, using face adjustments and basic insert/restore triggers.' };
}
