import { colorsAt, goalsFor, solutionMask, stickerPositions } from './fto.js';
import { goalCategory } from './goal-filters.js';
import { formationName, matchesPattern, plannerTrace } from './planner-formations.js';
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

async function findSteps(getTables, color, scramble, mode, accept, { limit = 5, minDepth = 0, depth = 8, extended = false } = {}) {
  const tables = await getTables(color, mode);
  const found = new Map();
  try {
    solve(tables, scramble, {
      maxDepth: depth,
      minDepth,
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

export async function planContinuation({ scramble, node, getTables, extended = false, maxStepDepth, stepLimit }) {
  const { color, moves: prefix, target, finalMode } = node;
  if (finalMode === 'fb') return [];
  const current = [...scramble, ...prefix], positions = stickerPositions(current), paint = colorsAt(positions);
  const fixed = solutionMask(positions, target);
  // An arrow checkpoint only has the large-trap part of its center assembled.
  const center = solutionMask(positions, { first: target.firstCenter.filter(([slot]) =>
    target.first.some(([requiredSlot]) => requiredSlot === slot)) });
  const isArrow = finalMode === 'pseudo-arrow' || finalMode === 'arrow';
  const centerFace = (goal) => Math.floor(goal.firstCenter.find(([, paint]) => paint === color)[0] / 9);
  const preservesCenter = (end, goal) => (isArrow || centerFace(goal) === centerFace(target)) &&
    contains(end, goal.firstCenter, center);
  const complete = goalsFor(color, 'fb').find((goal) =>
    matchesPattern(paint, goal.first) && preservesCenter(positions, goal) &&
    (finalMode !== 'fc+1' || contains(positions, goal.first, fixed)));
  if (complete) return [{ segment: [], moves: prefix, color, finalMode: 'fb', label: 'First block complete', target: complete }];

  const options = { extended, ...(stepLimit == null ? {} : { limit: stepLimit }) };
  const finish = (base, required) => findSteps(getTables, color, base, 'fb',
    (end, goal) => preservesCenter(end, goal) && contains(end, goal.first, required),
    { ...options, limit: 1, depth: extended ? 12 : 9 });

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
  } else if (finalMode === 'fc' || finalMode === 'pseudo-fc+1') {
    mode = 'fc+1';
    const pseudo = finalMode === 'pseudo-fc+1' ? goalCategory(target, color, finalMode) : null;
    if (!pseudo) {
      steps = await findSteps(getTables, color, current, mode, preservesCenter,
        { ...options, depth: maxStepDepth ?? 8 });
    } else {
      steps = [];
      const slots = new Set(goalsFor(color, mode).map((goal) => goalCategory(goal, color, mode).slot));
      for (const slot of slots) {
        const inSlot = (end, goal) => preservesCenter(end, goal) && goalCategory(goal, color, mode).slot === slot;
        const choices = await findSteps(getTables, color, current, mode, inSlot, { ...options, limit: 3 });
        steps.push(...choices);
        if (choices.length && choices[0].moves.length > 0) {
          const extraDepth = choices[0].moves.length + 1;
          steps.push(...await findSteps(getTables, color, current, mode, inSlot,
            { ...options, limit: 2, minDepth: extraDepth, depth: extraDepth }));
        }
      }
    }
  } else {
    mode = 'fb';
    steps = await findSteps(getTables, color, current, mode, (end, goal) =>
      preservesCenter(end, goal) && contains(end, goal.first, fixed), { ...options, depth: extended ? 12 : 9 });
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
      const [result] = await finish(after, required);
      if (result) {
        const segment = [...step.moves, ...result.moves];
        const breakdown = [
          { moves: step.moves, label },
          { moves: result.moves, label: 'Finish the remaining triple' },
        ].filter((part) => part.moves.length);
        branches.push({ segment, moves: [...prefix, ...segment], color, finalMode: 'fb',
          target: result.target, label, breakdown });
      }
      continue;
    }
    let breakdown;
    if (mode === 'pseudo-fc+1') {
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
      target: nextTarget, label, breakdown });
  }
  if (finalMode === 'pseudo-fc+1') {
    // Also search the complete finish directly so a coupled insertion can
    // compete with routes split at the first correctly placed triple.
    const required = solutionMask(positions, { first: target.triplet });
    const best = Math.min(...branches.map((branch) => branch.segment.length));
    const [direct] = await findSteps(getTables, color, current, 'fb',
      (end, goal) => preservesCenter(end, goal) && contains(end, goal.first, required),
      { ...options, limit: 1, depth: Math.min(best - 1, extended ? 12 : 9) });
    if (direct) branches.push({ segment: direct.moves, moves: [...prefix, ...direct.moves], color,
      finalMode: 'fb', target: direct.target, label: 'Complete both triples' });
  }
  const unique = new Map();
  for (const branch of branches) {
    const key = branch.segment.join('.');
    if (!unique.has(key)) unique.set(key, branch);
  }
  return [...unique.values()].sort((a, b) => a.segment.length - b.segment.length);
}
