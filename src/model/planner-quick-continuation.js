import { candidateMask, colorsAt, permutations, solutionMask, stickerPositions } from './fto.js';
import { initialCoordinates, lowerBound } from './search.js';
import { visibleSetup } from './planner-construction.js';
import { matchesPattern, formationName } from './planner-formations.js';
import { planContinuation } from './planner-continuation.js';

function insertionOptions(scramble, plan, tables) {
  const { color, startMoves, startTarget } = plan;
  const atOpening = stickerPositions([...scramble, ...startMoves]);
  const protectedIds = solutionMask(atOpening, startTarget);
  const relevant = candidateMask(color);
  const options = [];
  for (let gap = 0; gap < Math.max(1, startMoves.length); gap++) {
    const before = startMoves.slice(0, gap), after = startMoves.slice(gap);
    const positions = stickerPositions([...scramble, ...before]);
    for (let move = 0; move < permutations.length; move++) {
      const face = move >> 1;
      if (before.length && (before.at(-1) >> 1) === face || after.length && (after[0] >> 1) === face) continue;
      const perm = permutations[move];
      if ([...protectedIds].some((id) => perm[positions[id]] !== positions[id])) continue;
      if (![...relevant].some((id) => perm[positions[id]] !== positions[id])) continue;
      const moves = [...before, move, ...after];
      const state = [...scramble, ...moves];
      if (!matchesPattern(colorsAt(stickerPositions(state)), startTarget.first)) continue;
      const bound = lowerBound(tables, initialCoordinates(tables, state));
      const progress = visibleSetup(scramble, before, [move], protectedIds, color, after);
      options.push({ moves, gap, move, bound, progress });
    }
  }
  return options.sort((a, b) => a.bound - b.bound || Number(Boolean(b.progress)) - Number(Boolean(a.progress)));
}

export async function quickContinuations({ scramble, plan, getTables }) {
  const { color, startMode, startTarget, startMoves } = plan;
  const mode = startMode === 'fc' ? 'fc+1' : 'pseudo-fc+1';
  const tables = await getTables(color, mode);
  const next = (moves, maxStepDepth) => planContinuation({
    scramble, node: { moves, color, finalMode: startMode, target: startTarget }, getTables,
    stepLimit: 2, maxStepDepth,
  });
  const ordinary = await next(startMoves);
  const routes = ordinary.map((branch) => ({ branch, opening: startMoves }));
  const best = ordinary.length ? Math.min(...ordinary.map((branch) => branch.moves.length)) : startMoves.length + 7;
  if (best > startMoves.length + 1 && plan.analysis.technique !== 'glowstick') {
    const candidates = insertionOptions(scramble, plan, tables)
      .filter((option) => option.moves.length + option.bound <= best);
    for (const option of candidates.slice(0, 12)) {
      const branches = await next(option.moves, best - option.moves.length);
      for (const branch of branches) {
        if (ordinary.length && branch.finalMode !== ordinary[0].finalMode && branch.finalMode !== 'fb') continue;
        routes.push({
          branch, opening: option.moves,
          insertion: { gap: option.gap, move: option.move, formation: option.progress && formationName(option.progress) },
        });
      }
    }
  }
  const cost = (route) => route.opening.length + (route.branch.smallTrapCost ?? route.branch.segment.length);
  const sorted = routes.sort((a, b) => cost(a) - cost(b) ||
    Number(Boolean(a.insertion)) - Number(Boolean(b.insertion)));
  const unique = new Set();
  const choices = sorted.filter(({ branch }) => {
    const key = branch.moves.join('.');
    if (unique.has(key)) return false;
    unique.add(key);
    return true;
  });
  const shortlist = [...new Set([choices[0], choices.find((route) => !route.insertion),
    choices.find((route) => route.insertion), ...choices].filter(Boolean))].slice(0, 3);
  if (plan.analysis.category.key === 'ab' && startMoves.length <= 2) {
    for (const route of shortlist) {
      const { branch } = route;
      if (branch.finalMode !== 'fc+1' || branch.segment.length > 1) continue;
      const [finish] = await planContinuation({ scramble, node: branch, getTables, stepLimit: 1 });
      if (!finish) continue;
      route.branch = { ...finish, segment: [...branch.segment, ...finish.segment],
        breakdown: [{ moves: branch.segment, label: branch.label }, { moves: finish.segment, label: finish.label }] };
    }
  }
  return shortlist;
}
