import { goalsFor, moves, puzzleTurns, turnPermutations } from './fto.js';
import { rotatePoint } from './puzzle.js';
import { scorePlan } from './planner-analysis.js';
import { holdForPlan } from './planner-hold.js';

const outerCount = moves.length;
const width = moves.map((outer, index) => {
  const wide = outerCount + moves.findIndex((turn) => turn.dir === outer.dir &&
    turn.normal.every((value, axis) => value === -outer.normal[axis]));
  const { normal, dir } = puzzleTurns[wide];
  // The wide turn is its opposite outer turn followed by a rigid rotation.
  const rotation = turnPermutations[index ^ 1].map((slot) => turnPermutations[wide][slot]);
  const renamed = puzzleTurns.map((turn) => {
    const axis = rotatePoint(turn.normal, normal, dir);
    return puzzleTurns.findIndex((candidate) => candidate.layer === turn.layer &&
      candidate.dir === turn.dir && candidate.normal.every((value, i) => value === axis[i]));
  });
  return { wide, rotation, renamed };
});

export function rewriteWide(path, at) {
  const { wide, rotation, renamed } = width[path[at]];
  return { rotation, moves: [...path.slice(0, at), wide, ...path.slice(at + 1).map((move) => renamed[move])] };
}

function rotateGoal(goal, color, mode, rotation) {
  const required = new Map(goal.first.map(([slot, paint]) => [rotation[slot], paint]));
  return goalsFor(color, mode).find((candidate) => candidate.first.length === required.size &&
    candidate.first.every(([slot, paint]) => required.get(slot) === paint));
}

function alternative(plan, at, level) {
  const { moves, rotation } = rewriteWide(plan.moves, at);
  const { color, finalMode, startMoves } = plan;
  const startTarget = rotateGoal(plan.startTarget ?? plan.target, color, 'fc', rotation);
  const target = finalMode === 'fc' ? startTarget : rotateGoal(plan.target, color, finalMode, rotation);
  if (!startTarget || !target) return null;
  const wideCount = (plan.wideCount ?? 0) + 1;
  const construction = plan.construction && {
    largeEnd: plan.construction.largeEnd, smallPattern: plan.construction.smallPattern,
  };
  const candidate = { ...plan, id: `${color}:fc:wide:${moves.join('.')}`, moves, target, startTarget,
    startMoves: moves.slice(0, startMoves.length), wideCount, construction, influence: undefined,
    continuation: plan.continuation ? moves.slice(startMoves.length) : plan.continuation,
    analysis: {
      ...plan.analysis,
      primitive: false,
      difficulty: plan.analysis.difficulty + (level <= 2 ? 1 : level < 9 ? 0.65 : 0.35),
      summary: plan.wideCount ? plan.analysis.summary :
        `${plan.analysis.summary} Use a right-wide turn to move the built pieces together and finish from the new angle.`,
    },
  };
  candidate.score = scorePlan(candidate);
  return candidate;
}

export function wideCenterPlans(plans, level) {
  const limit = level <= 2 ? 1 : level < 9 ? 6 : 24;
  const depth = level < 9 ? 1 : level < 14 ? 2 : 3;
  const variants = new Map();
  for (const plan of plans) {
    if (plan.startMode !== 'fc' || plan.wideCount || plan.startMoves.length < (level <= 2 ? 4 : 2)) continue;
    const baseline = holdForPlan(plan).cost;
    const first = level <= 2 ? Math.max(0, plan.startMoves.length - 2) : 0;
    let beam = [{ plan, first }];
    for (let count = 0; count < depth && beam.length; count++) {
      const next = [];
      for (const entry of beam) for (let at = entry.first; at < plan.startMoves.length; at++) {
        const variation = alternative(entry.plan, at, level);
        const hold = variation && holdForPlan(variation);
        if (!hold) continue;
        const gain = baseline - hold.cost;
        if (gain >= (level <= 2 ? 0.7 : level < 9 ? 0.18 : 0.05)) {
          const ergonomicWeight = level <= 2 ? 1 : level < 9 ? 1.75 : 2.5;
          variation.score.rank -= gain * ergonomicWeight / (plan.engineAssisted ? 100000 : 1);
          const old = variants.get(variation.id);
          if (!old || variation.score.rank < old.score.rank) variants.set(variation.id, variation);
        }
        if (count + 1 < depth) next.push({ plan: variation, first: at + 1, cost: hold.cost });
      }
      beam = next.sort((a, b) => a.cost - b.cost).slice(0, 5);
    }
    if (level <= 2 && variants.size) break;
  }
  return [...variants.values()].sort((a, b) => a.score.rank - b.score.rank).slice(0, limit);
}
