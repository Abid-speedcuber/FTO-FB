import { colorsAt, stickerPositions, solutionMask } from './fto.js';
import { solve, solveSelected, lowerBound, initialCoordinates } from './search.js';
import { plannerBank, movedColors, matchesPattern, startCategory, formationName, plannerTrace } from './planner-formations.js';
import { obviousConstructions, diamondCrescents, spikesConstructions, visibleSetup } from './planner-construction.js';
import { analyzeStart, analyzeContinuation, plannerProfile, scorePlan, PLANNER_VERSION } from './planner-analysis.js';
import { everyMoveChangesPattern } from './planner-crescent.js';
import { primitiveFirstCenters } from './planner-primitive.js';
import { quickContinuations } from './planner-quick-continuation.js';
import { holdForPlan } from './planner-hold.js';
import { wideCenterPlans } from './planner-wide.js';
import { visibleGlowsticks } from './planner-glowstick.js';

const limitReached = (error) => error.code === 'SEARCH_TIMEOUT' || /node limit/.test(error.message);
const enough = () => Object.assign(new Error('Candidate limit reached'), { code: 'CANDIDATE_LIMIT' });
function rankBuiltLargeTrap(plans, scramble, color) {
  const existing = plannerTrace(scramble, [], color)[0].formations.filter(({ kind }) => kind === 'large');
  if (!existing.length) return;
  const keepsLarge = (plan) => {
    const trace = plannerTrace(scramble, plan.startMoves, color);
    return existing.some(({ identity }) => trace.every((state) => state.formations.some((part) => part.identity === identity)));
  };
  const choices = [...plans].filter((plan) => plan.color === color)
    .map((plan) => ({ plan, keepsLarge: keepsLarge(plan) }));
  if (!choices.some(({ plan, keepsLarge }) => keepsLarge && plan.startMode === 'fc' && plan.analysis.constructive)) return;
  for (const { plan, keepsLarge } of choices) {
    if (keepsLarge) continue;
    plan.analysis = { ...plan.analysis, difficulty: plan.analysis.difficulty + 2 };
    plan.score = scorePlan(plan);
  }
}

function finalize(raw, scramble, level) {
  if (level < 12 && !everyMoveChangesPattern(stickerPositions(scramble), raw.moves,
    solutionMask(stickerPositions([...scramble, ...raw.moves]), raw.target))) return null;
  const analysis = analyzeStart(scramble, raw.moves, raw.color, raw.target, raw.mode, level, raw.construction);
  let earlier = colorsAt(stickerPositions(scramble));
  for (let step = 0; step < raw.moves.length; step++) {
    if (plannerBank(raw.color).starts.some((s) => matchesPattern(earlier, s.target.first) &&
      startCategory(s.target, raw.color, s.mode).key === analysis.category.key)) return null;
    earlier = movedColors(earlier, raw.moves[step]);
  }
  if (level < 12 && !analysis.allowed) return null;
  const plan = { id: `${raw.color}:${raw.mode}:${raw.moves.join('.')}:${analysis.category.key}`, color: raw.color,
    startMoves: raw.moves, moves: raw.moves, startMode: raw.mode, finalMode: raw.mode, startTarget: raw.target, target: raw.target,
    analysis, construction: raw.construction, source: raw.source ?? 'recognition', horizon: plannerProfile(level).horizon, engineAssisted: level >= 13,
    evaluateContinuation: plannerProfile(level).evaluateContinuation,
    continuation: null, continuationStatus: 'not-searched', steps: analysis.steps };
  plan.score = scorePlan(plan); return plan;
}
export function displayBatch(plans) {
  const entries = [...plans].map((plan) => ({ plan, hold: holdForPlan(plan) }));
  const diagonals = new Map();
  // Keep the quick large-trap variations. For longer openings, a diagonal
  // can replace a slower finish from the exact same checkpoint.
  const trapOpening = (plan) => plan.startMode === 'fc' && plan.construction?.largeEnd >= 3
    ? `${plan.color}:${plan.startMoves.slice(0, plan.construction.largeEnd).join('.')}` : null;
  for (const entry of entries) {
    const key = trapOpening(entry.plan);
    if (key == null || !entry.plan.construction.smallPattern || entry.plan.continuation?.length) continue;
    const group = diagonals.get(key) ?? [];
    group.push(entry);
    diagonals.set(key, group);
  }
  const sorted = entries.filter(({ plan, hold }) => plan.continuation?.length ||
    !diagonals.get(trapOpening(plan))?.some(({ plan: alternative, hold: grip }) =>
      alternative.startMoves.length < plan.startMoves.length &&
      alternative.startMoves.length + (grip?.cost ?? 0) <= plan.startMoves.length + (hold?.cost ?? 0)))
    .sort((a, b) => {
      const rank = ({ plan }) => plan.score.rank ?? plan.score.total;
      const effort = ({ plan, hold }) => plan.optimal ? 0 : hold?.cost ?? 0;
      return rank(a) - rank(b) || effort(a) - effort(b) || a.plan.moves.length - b.plan.moves.length;
    }).map(({ plan }) => plan);
  const alternatives = new Map();
  for (const plan of sorted) if (plan.analysis.constructive) {
    const key = `${plan.color}:${plan.startMode === 'fc' ? 'center' : 'arrow'}`;
    const current = alternatives.get(key);
    const beginnerArrow = plan.evaluateContinuation === false && plan.startMode === 'pseudo-arrow';
    if (!current || (beginnerArrow && plan.startMoves.length < current.startMoves.length)) alternatives.set(key, plan);
  }
  // Keep the best score first, followed by the best constructive choices.
  // A long list of short recognized cases must not crowd those choices out.
  return [...new Map([sorted[0], ...alternatives.values(), ...sorted].filter(Boolean).map((plan) => [plan.id, plan])).values()].slice(0, 80);
}

export async function planFirstBlock({ scramble, colors, level, getTables, onProgress = () => {}, onPlans = () => {} }) {
  const started = performance.now(), profile = plannerProfile(level), plans = new Map(), raw = new Map(), proofs = [];
  let truncated = false;
  if (level === 15) {
    const entries = [];
    for (const color of colors) entries.push({ color, tables: await getTables(color, 'fb') });
    let depth = null;
    try {
      solveSelected(entries, scramble, { onProgress, onSolution: (solution) => {
        depth = solution.moves.length;
        const analysis = { category: startCategory(solution.target, solution.color, 'fb'), difficulty: 0,
          summary: 'Shortest first-block route from the exact engine.', steps: [{ from: 0, to: depth, description: 'Complete the first block.' }] };
        const plan = { ...solution, id: `optimal:${solution.color}:${solution.moves.join('.')}`, startMoves: solution.moves,
          startMode: 'fb', finalMode: 'fb', analysis, steps: analysis.steps, score: { start: depth, difficulty: 0, continuation: 0, total: depth },
          continuationStatus: 'optimal-fb', continuation: [], optimal: true };
        plans.set(plan.id, plan);
        if (plans.size % 10 === 1) onPlans([...plans.values()]);
        if (plans.size >= 100) throw enough();
      } });
    } catch (error) { if (error.code !== 'CANDIDATE_LIMIT') throw error; truncated = true; }
    const result = [...plans.values()]; onPlans(result);
    return { plans: result, profile, version: PLANNER_VERSION, optimalDepth: depth, truncated, elapsed: performance.now() - started };
  }
  const pools = new Map();
  const add = (candidate) => {
    const category = startCategory(candidate.target, candidate.color, candidate.mode), key = `${candidate.color}:${candidate.mode}:${candidate.moves.join('.')}:${category.key}`;
    const pool = `${candidate.color}:${candidate.source ?? candidate.mode}`, count = pools.get(pool) ?? 0,
      capacity = candidate.source ? 150 : 250;
    if (candidate.construction && raw.has(key) && !raw.get(key).construction) { raw.set(key, candidate); return; }
    if (!raw.has(key) && count < capacity) { raw.set(key, candidate); pools.set(pool, count + 1); }
  };
  for (const color of colors) {
    const glowstickDepth = level >= 9 && visibleGlowsticks(plannerTrace(scramble, [], color)[0], color).length ? 4 : 3;
    for (const mode of ['fc', 'pseudo-arrow']) {
      const tables = await getTables(color, mode), bound = lowerBound(tables, initialCoordinates(tables, scramble)),
        maximum = level >= 12 ? Math.max(bound, 5) : mode === 'fc' ? profile.adjustedCenterDepth : Math.max(profile.arrowDepth, glowstickDepth);
      for (let depth = bound; depth <= maximum; depth++) {
        let count = 0, complete = false;
        onProgress({ message: `${mode === 'fc' ? 'First center' : 'Arrow block'} · ${depth} moves`, color, depth });
        try {
          const result = solve(tables, scramble, { minDepth: depth, maxDepth: depth, maxNodes: level >= 12 ? 800000 : 200000,
            timeLimitMs: level >= 12 ? 1800 : 600, onSolution: (solution) => {
              for (const target of solution.targets) add({ ...solution, target, color, mode });
              if (++count >= 100) throw enough();
            } });
          complete = true;
          proofs.push({ color, mode, depth, complete, nodes: result.nodes, count });
        } catch (error) {
          if (!limitReached(error) && error.code !== 'CANDIDATE_LIMIT') throw error;
          truncated = true; proofs.push({ color, mode, depth, complete: false, count });
        }
        if (level >= 12 && count) break;
      }
    }
    onProgress({ message: 'Looking for trap and triple constructions', color });
    obviousConstructions(scramble, color, profile, add);
    diamondCrescents(scramble, color, profile, add);
    spikesConstructions(scramble, color, profile, add);
    // An existing small trap is a visible reason to build the large trap
    // second, even when another construction has already produced a plan.
    for (const candidate of primitiveFirstCenters(scramble, color, { level, savedSmallOnly: true })) add(candidate);
  }
  for (const candidate of raw.values()) {
    const plan = finalize(candidate, scramble, level);
    if (plan) plans.set(plan.id, plan);
  }
  if (plans.size && level !== 1) onPlans(displayBatch(plans.values()));
  // Pattern recognition is optional knowledge. Keep a constructive center
  // route for each color even when a short memorized AB/FC was found.
  for (const color of colors) {
    if ([...plans.values()].some((plan) => plan.color === color && plan.startMode === 'fc' && plan.analysis.constructive)) continue;
    onProgress({ message: 'Building a primitive first center', color });
    for (const raw of primitiveFirstCenters(scramble, color, { level })) {
      const plan = finalize(raw, scramble, level);
      if (!plan) throw new Error('Primitive first-center verification failed.');
      plans.set(plan.id, plan);
    }
  }
  if (level <= 2) for (const color of colors) rankBuiltLargeTrap(plans.values(), scramble, color);
  if (profile.horizon === 'start' && profile.evaluateContinuation) {
    for (const color of colors) {
      const tables = await getTables(color, 'fb');
      for (const plan of plans.values()) if (plan.color === color) {
        plan.continuationEstimate = lowerBound(tables, initialCoordinates(tables, [...scramble, ...plan.startMoves]));
        plan.score = scorePlan(plan);
      }
    }
  }
  if (level === 1) {
    const shortStarts = displayBatch(plans.values()).filter((plan) => plan.startMoves.length <= 3);
    if (shortStarts.length) onProgress({ message: 'Planning the next checkpoint' });
    for (const plan of shortStarts) {
      const routes = await quickContinuations({ scramble, plan, getTables });
      for (const [index, { branch, opening, insertion }] of routes.entries()) {
        const startSteps = insertion ? [
          ...plan.steps.filter((step) => step.from < insertion.gap)
            .map((step) => ({ ...step, to: Math.min(step.to, insertion.gap) })),
          { from: insertion.gap, to: insertion.gap + 1, description: insertion.formation
            ? `Set up the ${insertion.formation} while preserving the opening pieces.`
            : 'Set up the next step while preserving the opening pieces.' },
          ...plan.steps.filter((step) => step.to > insertion.gap)
            .map((step) => ({ ...step, from: Math.max(step.from, insertion.gap) + 1, to: step.to + 1 })),
        ] : plan.steps;
        const nextSteps = [];
        let offset = opening.length;
        for (const step of branch.breakdown ?? [{ moves: branch.segment, label: branch.label }]) {
          if (!step.moves.length) continue;
          nextSteps.push({ from: offset, to: offset + step.moves.length, description: step.label });
          offset += step.moves.length;
        }
        const combined = { ...plan, id: index ? `${plan.id}:next:${index}` : plan.id,
          startMoves: opening, moves: branch.moves, target: branch.target, finalMode: branch.finalMode,
          continuation: branch.segment, continuationStatus: 'verified', autoContinuation: true,
          influence: insertion, steps: [...startSteps, ...nextSteps] };
        plans.set(combined.id, combined);
      }
    }
  } else {
    onPlans(displayBatch(plans.values()));
  }
  const horizon = profile.horizon, continuationMode = horizon === 'fb' ? 'fb' : 'pseudo-fc+1',
    shortlist = displayBatch(plans.values()).slice(0, level >= 12 ? 24 : 12);
  if (horizon !== 'start') {
    for (const plan of shortlist) {
      onProgress({ message: `Planning ${horizon === 'fb' ? 'the rest of the first block' : 'FC+1'}`, color: plan.color });
      const tables = await getTables(plan.color, continuationMode);
      let found = null;
      try {
        solve(tables, [...scramble, ...plan.startMoves], { maxDepth: horizon === 'fb' ? 9 : 5,
          timeLimitMs: level >= 12 ? 1200 : 300, maxNodes: level >= 12 ? 700000 : 160000, firstSolution: true,
          onSolution: (solution) => { found = solution; } });
      } catch (error) { if (!limitReached(error)) throw error; }
      let readable = found ? analyzeContinuation([...scramble, ...plan.startMoves], found.moves, plan.color, found.target, continuationMode, level, plan.startMoves.length, plan.startTarget) : null;
      if (horizon === 'fb' && level <= 11 && (!found || !readable.allowed)) {
        let middle = null, finish = null;
        const middleTables = await getTables(plan.color, 'pseudo-fc+1');
        try {
          solve(middleTables, [...scramble, ...plan.startMoves], { maxDepth: profile.maxSegment, timeLimitMs: 250, maxNodes: 120000, firstSolution: true, onSolution: (s) => { middle = s; } });
          if (middle) solve(tables, [...scramble, ...plan.startMoves, ...middle.moves], { maxDepth: 6, timeLimitMs: 300, maxNodes: 160000, firstSolution: true, onSolution: (s) => { finish = s; } });
        } catch (error) { if (!limitReached(error)) throw error; }
        if (finish) {
          const alternative = { moves: [...middle.moves, ...finish.moves], target: finish.target },
            explanation = analyzeContinuation([...scramble, ...plan.startMoves], alternative.moves, plan.color, finish.target, 'fb', level, plan.startMoves.length, plan.startTarget);
          if (explanation.allowed) { found = alternative; readable = explanation; }
        }
      }
      if (found && !readable.allowed) { found = null; plan.continuationStatus = 'level-limited'; }
      if (found) {
        plan.continuation = found.moves; plan.continuationStatus = 'verified';
        plan.moves = [...plan.startMoves, ...found.moves]; plan.finalMode = continuationMode; plan.target = found.target;
        plan.steps = [...plan.analysis.steps, ...readable.steps]; plan.continuationAnalysis = readable;
        plan.analysis = { ...plan.analysis, difficulty: plan.analysis.difficulty + readable.breaks * 2 };
      } else if (plan.continuationStatus !== 'level-limited') plan.continuationStatus = 'budget-limited';
      plan.score = scorePlan(plan); onPlans(displayBatch(plans.values()));
    }
    if (profile.insertions) {
      const bases = shortlist.filter((p) => p.continuation?.length && p.analysis.technique !== 'glowstick').slice(0, level >= 14 ? 8 : 4);
      for (const base of bases) {
        const source = raw.get(`${base.color}:${base.startMode}:${base.startMoves.join('.')}:${base.analysis.category.key}`);
        if (!source) continue;
        const tables = await getTables(base.color, continuationMode), variants = [],
          protectedIds = solutionMask(stickerPositions([...scramble, ...base.startMoves]), source.target);
        for (let gap = 0; gap <= base.startMoves.length; gap++) for (let move = 0; move < 16; move++) {
          for (let second = -1; second < (level >= 14 ? 16 : 0); second++) {
            if (second >= 0 && (second >> 1) === (move >> 1)) continue;
            const inserted = second < 0 ? [move] : [move, second],
              progress = level <= 11 ? visibleSetup(scramble, base.startMoves.slice(0, gap), inserted, protectedIds, base.color, base.startMoves.slice(gap)) : null,
              path = [...base.startMoves.slice(0, gap), ...inserted, ...base.startMoves.slice(gap)],
              paint = colorsAt(stickerPositions([...scramble, ...path]));
            if (level <= 11 && !progress) continue;
            if (!matchesPattern(paint, source.target.first)) continue;
            const bound = lowerBound(tables, initialCoordinates(tables, [...scramble, ...path]));
            if (path.length + bound >= base.moves.length) continue;
            variants.push({ path, inserted, gap, bound, progress });
          }
        }
        for (const variant of variants.sort((a, b) => a.path.length + a.bound - b.path.length - b.bound).slice(0, 8)) {
          let finish = null;
          try {
            solve(tables, [...scramble, ...variant.path], { maxDepth: base.moves.length - variant.path.length - 1, timeLimitMs: 250, maxNodes: 120000,
              firstSolution: true, onSolution: (s) => { finish = s; } });
          } catch (error) { if (!limitReached(error)) throw error; }
          if (!finish) continue;
          const explanation = analyzeContinuation([...scramble, ...variant.path], finish.moves, base.color, finish.target, continuationMode, level, variant.path.length, source.target);
          if (!explanation.allowed) continue;
          const plan = { ...base, id: `${base.id}:influence:${variant.gap}:${variant.inserted.join('.')}`,
            construction: undefined,
            startMoves: variant.path, moves: [...variant.path, ...finish.moves], continuation: finish.moves, target: finish.target,
            influence: { gap: variant.gap, moves: variant.inserted, saved: base.moves.length - variant.path.length - finish.moves.length,
              progress: variant.progress?.identity, baselineConstruction: base.construction },
            analysis: { ...base.analysis, difficulty: base.analysis.difficulty + variant.inserted.length * 2,
              summary: variant.progress ? `The setup forms the ${formationName(variant.progress)} without moving any planned start pieces. The complete plan saves ${base.moves.length - variant.path.length - finish.moves.length} move(s).`
                : `Insert a ${variant.inserted.length}-move setup after turn ${variant.gap}. The ${base.analysis.category.name.toLowerCase()} is unchanged at the checkpoint, and the complete plan saves ${base.moves.length - variant.path.length - finish.moves.length} move(s).` },
            steps: [{ from: 0, to: variant.path.length, description: `Complete the ${base.analysis.category.name.toLowerCase()} while setting up the remaining pieces.` }, ...explanation.steps] };
          plan.score = scorePlan(plan); plans.set(plan.id, plan); onPlans(displayBatch(plans.values()));
        }
      }
    }
  }
  const baseline = displayBatch(plans.values());
  const result = displayBatch([...baseline, ...wideCenterPlans(baseline, level)]);
  onPlans(result);
  return { plans: result, profile, version: PLANNER_VERSION, proofs, examined: raw.size, truncated,
    elapsed: performance.now() - started, fallback: result.length === 0 };
}
