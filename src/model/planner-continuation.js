import { colorsAt, goalsFor, solutionMask, stickerPositions } from './fto.js';
import { goalCategory } from './goal-filters.js';
import { formationName, matchesPattern, plannerTrace, preservesTriples } from './planner-formations.js';
import { smallTrapOptions } from './planner-small-trap.js';
import { recommendHold } from './planner-hold.js';
import { solve } from './search.js';

const contains = (positions, pattern, required) => {
  const slots = new Set(pattern.map(([slot]) => slot));
  return [...required].every((id) => slots.has(positions[id]));
};
const budgetReached = (error) => error.code === 'SEARCH_TIMEOUT' || /node limit/.test(error.message);
const stageNames = {
  'pseudo-fc+1': 'Complete the first center',
  'fc+1': 'Solve a triple',
  fb: 'Complete the first block',
};

async function findSteps(getTables, color, scramble, mode, accept, {
  limit = 5, minDepth = 0, depth = 8, extended = false, initialLastFace = -1,
} = {}) {
  const tables = await getTables(color, mode);
  const found = new Map();
  try {
    solve(tables, scramble, {
      maxDepth: depth,
      minDepth,
      initialLastFace,
      maxNodes: extended ? 1800000 : 500000,
      timeLimitMs: extended ? 2000 : 550,
      acceptTargets: (path, targets) => {
        if (!targets.length) return targets;
        const positions = stickerPositions([...scramble, ...path]);
        return targets.filter((target) => accept(positions, target, path));
      },
      onSolution: ({ moves, target }) => {
        found.set(moves.join('.'), { moves, target });
        if (found.size >= limit) throw Object.assign(new Error('Enough continuations'), { code: 'CONTINUATION_LIMIT' });
      },
    });
  } catch (error) {
    if (!budgetReached(error) && error.code !== 'CONTINUATION_LIMIT') throw error;
  }
  return [...found.values()];
}

function goalTriples(state, goal) {
  return state.formations.filter((f) => f.kind === 'triple' && f.pattern.every(([slot, value]) =>
    goal.first.some(([s, c]) => s === slot && c === value)));
}

function tripleSearch(base, color, carried, level) {
  let pathKey, trace;
  return (goal, path) => {
    const key = path.join('.');
    if (key !== pathKey) { pathKey = key; trace = plannerTrace(base, path, color); }
    const finalTriples = goalTriples(trace.at(-1), goal);
    if (!preservesTriples(trace, new Set([...carried, ...finalTriples.map((f) => f.identity)]), level)) return false;
    if (level >= 10 || !path.length) return true;
    const active = finalTriples.filter((f) => !carried.includes(f.identity));
    // A relocation can work on the carried triple itself. Other triple steps
    // must advance their own insertion, rather than set up a later triple.
    const pieces = (active.length ? active : finalTriples).flatMap((f) => f.identity.split(':')[1].split(',').map(Number));
    return path.every((_, i) => pieces.some((id) => trace[i].positions[id] !== trace[i + 1].positions[id]));
  };
}

export async function planContinuation({ scramble, node, getTables, level = 1, extended = false, maxStepDepth, stepLimit }) {
  const { color, moves: prefix, target, finalMode } = node;
  if (finalMode === 'fb') return [];
  const current = [...scramble, ...prefix], positions = stickerPositions(current), paint = colorsAt(positions);
  const fixed = solutionMask(positions, target);
  // An arrow checkpoint only has the large-trap part of its center assembled.
  const center = solutionMask(positions, { first: target.firstCenter.filter(([slot]) =>
    target.first.some(([requiredSlot]) => requiredSlot === slot)) });
  const isArrow = finalMode === 'pseudo-arrow' || finalMode === 'arrow';
  const carried = goalTriples(plannerTrace(current, [], color)[0], target).map((f) => f.identity);
  const centerFace = (goal) => Math.floor(goal.firstCenter.find(([, paint]) => paint === color)[0] / 9);
  const preservesCenter = (end, goal) => (isArrow || centerFace(goal) === centerFace(target)) &&
    contains(end, goal.firstCenter, center);
  const complete = goalsFor(color, 'fb').find((goal) =>
    matchesPattern(paint, goal.first) && preservesCenter(positions, goal) &&
    (finalMode !== 'fc+1' || contains(positions, goal.first, fixed)));
  if (complete) return [{ segment: [], moves: prefix, color, finalMode: 'fb', label: 'First block complete', target: complete }];

  const options = { extended, ...(stepLimit == null ? {} : { limit: stepLimit }) };
  const finish = (base, required, retained) => {
    const readable = tripleSearch(base, color, retained, level);
    return findSteps(getTables, color, base, 'fb',
      (end, goal, path) => preservesCenter(end, goal) && contains(end, goal.first, required) && readable(goal, path),
      { ...options, limit: 1, depth: extended ? 12 : 9 });
  };

  let mode, steps;
  if (isArrow) {
    mode = 'pseudo-fc+1';
    const original = plannerTrace(current, [], color)[0].formations.filter((f) =>
      ['large', 'triple'].includes(f.kind) && f.pattern.every(([slot, value]) =>
        target.first.some(([s, c]) => s === slot && c === value)));
    steps = await findSteps(getTables, color, current, mode, (end, goal, path) =>
      contains(end, goal.first, fixed) && plannerTrace(current, path, color).every((state) =>
        original.every((part) => state.formations.some((f) => f.identity === part.identity))),
    { ...options, depth: Math.min(maxStepDepth ?? Infinity, extended ? 9 : 6) });
    const budget = Math.min(maxStepDepth ?? Infinity, (steps[0]?.moves.length ?? 6) + 1);
    for (const recipe of smallTrapOptions(paint, color, budget)) {
      if (prefix.length && (prefix.at(-1) >> 1) === (recipe.moves[0] >> 1)) continue;
      const base = [...current, ...recipe.moves];
      const trace = plannerTrace(current, recipe.moves, color);
      if (!trace.every((state) => original.every((part) => state.formations.some((f) => f.identity === part.identity)))) continue;
      const small = trace.at(-1).formations.find((f) => f.key === recipe.goal.key);
      if (!small) continue;
      const smallIds = solutionMask(trace.at(-1).positions, { first: small.pattern });
      if ([...smallIds].some((id) => fixed.has(id))) continue;
      const [join] = await findSteps(getTables, color, base, mode, (end, goal, path) =>
        contains(end, goal.first, fixed) && contains(end, goal.firstCenter, smallIds) &&
        plannerTrace(base, path, color).every((state) =>
          [small, ...original].every((part) => state.formations.some((f) => f.identity === part.identity))),
      { ...options, limit: 1, depth: budget - recipe.moves.length, initialLastFace: recipe.moves.at(-1) >> 1 });
      if (!join) continue;
      const breakdown = [{ moves: recipe.moves, label: `Make the small trap with ${recipe.label}` }];
      if (join.moves.length) breakdown.push({ moves: join.moves, label: 'Insert the small trap' });
      steps.push({ moves: [...recipe.moves, ...join.moves], target: join.target, breakdown, smallPattern: recipe.label });
    }
  } else if (finalMode === 'fc' || finalMode === 'pseudo-fc+1') {
    mode = 'fc+1';
    const pseudo = finalMode === 'pseudo-fc+1' ? goalCategory(target, color, finalMode) : null;
    const readable = tripleSearch(current, color, carried, level);
    if (!pseudo) {
      steps = await findSteps(getTables, color, current, mode,
        (end, goal, path) => preservesCenter(end, goal) && readable(goal, path),
        { ...options, depth: maxStepDepth ?? 8 });
    } else {
      steps = [];
      const slots = new Set(goalsFor(color, mode).map((goal) => goalCategory(goal, color, mode).slot));
      for (const slot of slots) {
        const inSlot = (end, goal, path) => preservesCenter(end, goal) &&
          goalCategory(goal, color, mode).slot === slot && readable(goal, path);
        const choices = await findSteps(getTables, color, current, mode, inSlot, { ...options, limit: 3 });
        steps.push(...choices);
        if (level >= 10 && choices.length && choices[0].moves.length > 0) {
          const extraDepth = choices[0].moves.length + 1;
          steps.push(...await findSteps(getTables, color, current, mode, inSlot,
            { ...options, limit: 2, minDepth: extraDepth, depth: extraDepth }));
        }
      }
    }
  } else {
    mode = 'fb';
    const readable = tripleSearch(current, color, carried, level);
    steps = await findSteps(getTables, color, current, mode, (end, goal, path) =>
      preservesCenter(end, goal) && contains(end, goal.first, fixed) && readable(goal, path), { ...options, depth: extended ? 12 : 9 });
  }

  const branches = [];
  for (const step of steps) {
    const after = [...current, ...step.moves], end = stickerPositions(after);
    let nextMode = mode, nextTarget = step.target, label = stageNames[mode];
    // The ordinary triple can already be correct when the small trap is inserted.
    if (mode === 'pseudo-fc+1' && goalCategory(step.target, color, mode).slot === goalCategory(step.target, color, mode).triplet) {
      const ordinary = goalsFor(color, 'fc+1').find((goal) =>
        matchesPattern(colorsAt(end), goal.first) && contains(end, goal.first, solutionMask(end, step.target)));
      if (ordinary) { nextMode = 'fc+1'; nextTarget = ordinary; }
    }
    if (mode === 'fc+1') {
      const centerSlots = new Set(step.target.firstCenter.map(([slot]) => slot));
      const triple = step.target.first.filter(([slot]) => !centerSlots.has(slot));
      label = `Solve the ${formationName({ kind: 'triple', pattern: triple })}`;
      if (finalMode === 'pseudo-fc+1') {
        const before = goalCategory(target, color, finalMode), after = goalCategory(step.target, color, mode);
        if (after.slot === before.slot) label = before.triplet.split('-').sort().join('-') === after.slot
          ? 'Correct the flipped triple' : `Replace the pseudo triple. ${label}`;
        else if (before.triplet.split('-').sort().join('-') === after.slot) label = 'Move the pseudo triple to its matching slot';
      }
    }
    if (finalMode === 'pseudo-fc+1' && nextMode === 'fc+1') {
      const required = new Set([...solutionMask(end, nextTarget),
        ...solutionMask(positions, { first: target.triplet })]);
      const retained = goalTriples(plannerTrace(after, [], color)[0], nextTarget).map((f) => f.identity);
      const [result] = await finish(after, required, [...new Set([...carried, ...retained])]);
      if (result) {
        const segment = [...step.moves, ...result.moves];
        if (!preservesTriples(plannerTrace(current, segment, color), carried, level)) continue;
        const breakdown = [
          { moves: step.moves, label },
          { moves: result.moves, label: 'Finish the remaining triple' },
        ].filter((part) => part.moves.length);
        branches.push({ segment, moves: [...prefix, ...segment], color, finalMode: 'fb',
          target: result.target, label, breakdown });
      }
      continue;
    }
    let breakdown = step.breakdown;
    if (mode === 'pseudo-fc+1' && !breakdown) {
      const trace = plannerTrace(current, step.moves, color);
      const small = trace.at(-1).formations.find((f) => f.kind === 'small' && f.pattern.every(([slot, value]) =>
        step.target.firstCenter.some(([s, c]) => s === slot && c === value)) &&
        f.pattern.every(([slot]) => ![...fixed].some((id) => end[id] === slot)));
      if (small) {
        let formed = step.moves.length;
        while (formed > 0 && trace[formed - 1].formations.some((f) => f.identity === small.identity)) formed--;
        if (formed > 0 && formed < step.moves.length) breakdown = [
          { moves: step.moves.slice(0, formed), label: `Build the ${formationName(small)}` },
          { moves: step.moves.slice(formed), label: 'Insert the small trap' },
        ];
        else if (formed === 0) label = 'Insert the small trap';
        else label = 'Build and insert the small trap';
      }
    }
    branches.push({ segment: step.moves, moves: [...prefix, ...step.moves], color, finalMode: nextMode,
      target: nextTarget, label, breakdown, smallPattern: step.smallPattern });
  }
  const unique = new Map();
  for (const branch of branches) {
    const key = branch.segment.join('.');
    if (!unique.has(key) || branch.smallPattern && !unique.get(key).smallPattern) unique.set(key, branch);
  }
  if (isArrow && branches.some((branch) => branch.smallPattern)) {
    const cost = (branch) => {
      const steps = (branch.breakdown ?? []).map((part, index, parts) => {
        const from = parts.slice(0, index).reduce((n, step) => n + step.moves.length, 0);
        return { from, to: from + part.moves.length, description: part.label };
      });
      return branch.segment.length + recommendHold({ moves: branch.segment, target: branch.target, color,
        steps, trapReady: 0 }).cost - (branch.smallPattern ? 1.1 : 0);
    };
    return [...unique.values()].map((branch) => ({ ...branch, smallTrapCost: cost(branch) }))
      .sort((a, b) => a.smallTrapCost - b.smallTrapCost);
  }
  return [...unique.values()].sort((a, b) => a.segment.length - b.segment.length);
}
