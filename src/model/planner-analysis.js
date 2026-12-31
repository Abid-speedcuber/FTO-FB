import { solved, names, solutionMask, stickerPositions, goalsFor } from './fto.js';
import { leadingFaceAdjustments } from './center-adjustments.js';
import { plannerTrace, plannerBank, formationName, startCategory, matchesPattern, centerEdgeFaces, largeTargetsExistingEdge, preservesTriples, edgeFirstMeetingFace } from './planner-formations.js';
import { analyzeDiamondCrescent, includesFormation } from './planner-crescent.js';
import { analyzePrimitiveCenter } from './planner-primitive.js';
import { analyzeSpikes } from './planner-spikes.js';
import { diagonalLargeOptions } from './planner-diagonal.js';
import { smallTrapOptions } from './planner-small-trap.js';
import { analyzeGlowstick } from './planner-glowstick.js';

export const PLANNER_VERSION = 26;
export function plannerProfile(level) {
  const n = Math.max(1, Math.min(15, Math.round(level)));
  return { level: n, centerDepth: n >= 5 ? 4 : n >= 2 ? 3 : 2, arrowDepth: n >= 4 ? 3 : 2,
    adjustedCenterDepth: n >= 9 ? 5 : n >= 3 ? 4 : 3,
    horizon: n >= 10 ? 'fb' : n >= 7 ? 'fc+1' : 'start',
    maxSegment: n >= 11 ? 4 : n >= 5 ? 3 : 2, insertions: n >= 8,
    reserveDiamond: n >= 2, buildTriple: n >= 8,
    maxTrapMoves: n >= 8 ? 3 : 2,
    evaluateContinuation: n > 1,
  };
}
export function moveCost(length) { return Math.log2(length + 1) + 0.25; }
export function analyzeStart(scramble, moves, color, target, mode, level, construction) {
  if (construction?.kind === 'diamond-crescent') return analyzeDiamondCrescent(scramble, moves, color, target, construction, plannerProfile(level));
  if (construction?.kind === 'primitive-center') return analyzePrimitiveCenter(scramble, moves, color, target, construction, level);
  if (construction?.kind === 'spikes-center') return analyzeSpikes(scramble, moves, color, target, construction, plannerProfile(level));
  const trace = plannerTrace(scramble, moves, color), end = trace.at(-1), category = startCategory(target, color, mode);
  if (mode === 'pseudo-arrow') {
    const glowstick = analyzeGlowstick(trace, color, target, category, level);
    if (glowstick) return glowstick;
  }
  const required = solutionMask(stickerPositions([...scramble, ...moves]), target),
    initial = [...required].map((id) => [trace[0].positions[id], solved[id].color]),
    faceAdjustments = leadingFaceAdjustments(initial, moves, color),
    afterFirst = initial.map(([slot, paint]) => [trace[1]?.positions[trace[0].positions.indexOf(slot)] ?? slot, paint]),
    depthFourAdjustment = moves.length === 5 && leadingFaceAdjustments(afterFirst, moves.slice(1), color) > 0;
  const finalComponents = end.formations.filter((f) => (mode === 'fc' ? ['large', 'small'] : ['large', 'triple']).includes(f.kind)
    && f.pattern.every(([slot, paint]) => target.first.some(([s, c]) => s === slot && c === paint)));
  const describe = (component) => {
    const present = trace.map((t) => t.formations.some((f) => f.identity === component.identity));
    let breaks = 0;
    for (let i = 1; i < present.length; i++) if (present[i - 1] && !present[i]) breaks++;
    let formed = moves.length;
    while (formed > 0 && present[formed - 1]) formed--;
    return { component, present, formed, breaks };
  };
  const choices = finalComponents.filter((f) => f.kind === 'large').flatMap((large) => finalComponents.filter((f) => f.kind !== 'large' &&
    f.pattern.every(([slot]) => !large.pattern.some(([s]) => s === slot))).map((other) => [describe(large), describe(other)]));
  const ease = (pair) => pair.reduce((score, event) => score + event.breaks * 20 + (event.formed ? event.formed : -6), 0) +
    (pair.every((e) => e.formed === moves.length) && moves.length ? 12 : 0);
  const selectedChoices = construction ? choices.filter((pair) => pair.some((e) => e.component.identity === construction.largeIdentity) &&
    pair.some((e) => e.component.identity === construction.partnerIdentity)) : choices;
  const mainEvents = selectedChoices.sort((a, b) => ease(a) - ease(b))[0] ?? [], events = [...mainEvents],
    trapEvents = mainEvents.filter((e) => ['large', 'small'].includes(e.component.kind));
  for (const trap of trapEvents.filter((e) => e.formed > 0)) {
    const diamonds = end.formations.filter((f) => f.kind === 'diamond' && f.pattern.every(([slot]) => trap.component.pattern.some(([s]) => s === slot)))
      .map(describe).filter((event) => !event.breaks && event.formed < trap.formed).sort((a, b) => a.formed - b.formed);
    if (diamonds.length && !events.some((e) => e.component.identity === diamonds[0].component.identity)) events.push(diamonds[0]);
  }
  const breaks = events.reduce((sum, e) => sum + e.breaks, 0);
  const simultaneous = Math.max(0, ...Array.from({ length: moves.length }, (_, i) => mainEvents.filter((e) => e.formed === i + 1).length - 1)),
    boundaries = [...new Set([0, ...events.map((e) => e.formed), moves.length])].sort((a, b) => a - b),
    maxSegment = construction ? Math.max(0, ...construction.steps.map((s) => s.to - s.from))
      : Math.max(0, ...boundaries.slice(1).map((n, i) => n - boundaries[i])), profile = plannerProfile(level),
    recognizable = moves.length <= (mode === 'fc' ? profile.centerDepth : profile.arrowDepth) ||
      (faceAdjustments > 0 && moves.length <= (mode === 'fc' ? profile.adjustedCenterDepth : 3)) ||
      (mode === 'fc' && profile.level >= 11 && moves.length === 5 && depthFourAdjustment),
    expectedPrefix = construction ? [...construction.baseline] : [],
    insertion = construction?.insertion;
  if (insertion) expectedPrefix.splice(insertion.gap, 0, insertion.move);
  const primaryEnd = construction?.primaryEnd ?? construction?.largeEnd,
    smallFirst = construction?.primaryKind === 'small',
    secondaryIdentity = construction?.secondaryIdentity ?? construction?.partnerIdentity,
    secondaryMoves = construction ? Math.max(0, (mainEvents.find((e) => e.component.identity === secondaryIdentity)?.formed ?? primaryEnd) - primaryEnd) : 0,
    largeMoves = smallFirst ? secondaryMoves : (construction?.baseline.length ?? 0) - (construction?.tripleFirstEnd ?? 0),
    smallMoves = smallFirst ? construction.baseline.length : secondaryMoves,
    coupledReservedTrap = !!construction?.deferredDiamond && !!trace[construction.largeEnd]?.formations.some((f) => f.identity === construction.partnerIdentity);
  const diamondEnd = (construction?.diamondEnd ?? 0) + (insertion && insertion.gap < (construction?.diamondEnd ?? 0) ? 1 : 0),
    startingDiamond = trace[diamondEnd]?.formations.find((f) => f.identity === construction?.diamondIdentity),
    completedLarge = trace[primaryEnd]?.formations.find((f) => f.identity === construction?.largeIdentity),
    primaryFrom = construction?.tripleFirstEnd ?? 0,
    diagonal = construction?.diag?.from === primaryFrom && completedLarge &&
      diagonalLargeOptions(trace[primaryFrom].paint, plannerBank(color)).find((candidate) =>
        candidate.kind === construction.diag.kind && candidate.goal.key === completedLarge.key &&
        candidate.moves.join() === moves.slice(primaryFrom, primaryEnd).join()),
    smallPattern = construction?.smallPattern,
    recognizedSmall = smallPattern && smallPattern.from === primaryEnd && trace[smallPattern.to] &&
      smallTrapOptions(trace[primaryEnd].paint, color, smallPattern.to - smallPattern.from).some((recipe) =>
        recipe.label === smallPattern.label && recipe.moves.join() === moves.slice(smallPattern.from, smallPattern.to).join() &&
        trace[smallPattern.to].formations.some((f) => f.key === recipe.goal.key && f.identity === construction.partnerIdentity)),
    meetingSetup = construction?.meetingSetup,
    clearedTriple = primaryEnd === 3 && meetingSetup?.gap === 1 && meetingSetup.move === moves[1] && completedLarge &&
      completedLarge.identity.split(':')[1].split(',').every((id) => trace[1].positions[id] === trace[2].positions[id]) &&
      trace[1].formations.some((f) => f.identity === construction.partnerIdentity &&
        f.identity.split(':')[1].split(',').some((id) => trace[1].positions[id] !== trace[2].positions[id])),
    meetingFace = (primaryEnd - primaryFrom === 2 || clearedTriple) && diamondEnd === primaryFrom && startingDiamond && completedLarge &&
      edgeFirstMeetingFace(trace[primaryFrom], trace[primaryFrom + 1], trace[primaryEnd], startingDiamond, completedLarge, color),
    setupTriple = construction?.gate === 'setup-triple' && meetingFace &&
      !trace[0].formations.some((f) => f.identity === construction.partnerIdentity) &&
      trace.slice(1).every((state) => state.formations.some((f) => f.kind === 'triple' && f.identity === construction.partnerIdentity)),
    oneMoveTriple = construction?.gate === 'one-move-triple' && primaryFrom === 1 &&
      !trace[0].formations.some((f) => f.identity === construction.partnerIdentity) &&
      trace.slice(1).every((state) => state.formations.some((f) => f.kind === 'triple' && f.identity === construction.partnerIdentity)),
    smallEvent = mainEvents.find((event) => event.component.kind === 'small'),
    stagedSmall = mode === 'fc' && construction?.primaryKind === 'large' && primaryEnd === 0 &&
      smallEvent && smallEvent.formed === smallMoves && trace.slice(0, 2).some((state, from) =>
        smallMoves - from <= profile.maxTrapMoves && state.formations.some((diamond) =>
          diamond.kind === 'diamond' && includesFormation(smallEvent.component, diamond) &&
          trace.slice(from, smallMoves + 1).every((t) => t.formations.some((f) => f.identity === diamond.identity)))),
    withinTrapBudget = !construction || (diagonal || largeMoves - (clearedTriple && setupTriple ? 1 : 0) <= profile.maxTrapMoves) &&
      (mode !== 'fc' || recognizedSmall || stagedSmall || smallMoves <= profile.maxTrapMoves),
    preservationReason = !!construction?.preservedFormation && trace.slice(0, primaryEnd + 1).every((state) =>
      state.formations.some((f) => f.identity === construction.preservedFormation)),
    edgeDestination = !primaryEnd || smallFirst || preservationReason || meetingFace || diagonal || !!(startingDiamond && completedLarge &&
      largeTargetsExistingEdge(centerEdgeFaces(trace[diamondEnd].positions, color), startingDiamond.pattern, completedLarge.pattern, color));
  // An existing triple can justify a detour, but finding a meeting face for
  // both the diamond and the loose edge still adds work at level one.
  let thirdFaceTrap = false;
  if (profile.level === 1 && mode === 'pseudo-arrow' && startingDiamond && completedLarge) {
    const diamondSide = startingDiamond.pattern.find(([, paint]) => paint !== color)?.[1];
    const looseSide = completedLarge.pattern.find(([, paint]) => paint !== color && paint !== diamondSide)?.[1];
    const blockFace = (formation) => Math.floor(formation.pattern.find(([, paint]) => paint === color)[0] / 9);
    const looseFace = centerEdgeFaces(trace[diamondEnd].positions, color).get(looseSide);
    const trapFace = blockFace(completedLarge);
    thirdFaceTrap = looseFace != null && trapFace !== looseFace && trapFace !== blockFace(startingDiamond);
  }
  const evidence = construction?.kind === 'obvious' && expectedPrefix.length === primaryEnd &&
    expectedPrefix.every((move, i) => moves[i] === move) &&
    construction.steps.every((s, i) => s.from === (construction.steps[i - 1]?.to ?? 0) && s.to > s.from) &&
    (construction.steps.at(-1)?.to ?? 0) === moves.length &&
    (!construction.deferredDiamond || profile.reserveDiamond) &&
    (!construction.tripleFirstEnd || oneMoveTriple || profile.buildTriple && construction.tripleFirstEnd <= profile.maxTrapMoves &&
      trace[0].formations.some((f) => f.kind === 'half-triple' && f.identity === construction.halfTripleIdentity &&
        f.identity.split(':')[1].split(',').every((id) => construction.partnerIdentity.split(':')[1].split(',').includes(id))) &&
      trace.slice(0, construction.tripleFirstEnd + 1).every((s) => s.formations.some((f) => f.identity === construction.halfTripleIdentity)) &&
      trace.slice(construction.tripleFirstEnd, primaryEnd + 1).every((s) => s.formations.some((f) => f.identity === construction.partnerIdentity))) &&
    (!smallFirst || profile.level > 1 || trace[0].formations.some((f) => f.kind === 'small' && f.identity === construction.partnerIdentity)) &&
    (profile.level > 1 || edgeDestination) &&
    withinTrapBudget && !coupledReservedTrap &&
    (!insertion || insertion.benefit && insertion.benefit.trap === (smallFirst ? 'large' : 'small') &&
      (insertion.benefit.before == null || insertion.benefit.after < insertion.benefit.before)) &&
    (mode === 'fc' || construction.gate === 'existing-triple' || oneMoveTriple || setupTriple || profile.buildTriple && construction.gate === 'visible-half-triple'),
    readableSteps = maxSegment <= profile.maxSegment || (diagonal || recognizedSmall) && construction.steps.every((s) =>
      s.to - s.from <= profile.maxSegment || diagonal && s.from === primaryEnd - 3 && s.to === primaryEnd ||
      recognizedSmall && s.from >= smallPattern.from && s.to === smallPattern.to),
    constructive = !!evidence && mainEvents.length === 2 && !breaks && readableSteps;
  const steps = construction?.steps ?? boundaries.slice(1).map((to, i) => {
    const from = boundaries[i], formed = events.filter((e) => e.formed === to).map((e) => formationName(e.component)),
      keptEvents = events.filter((e) => e.formed <= from && e.present.slice(from, to + 1).every(Boolean)),
      kept = keptEvents.filter((e) => e.component.kind !== 'diamond' || !keptEvents.some((other) =>
        other.component.kind !== 'diamond' && e.component.pattern.every(([slot]) => other.component.pattern.some(([s]) => s === slot))))
        .map((e) => formationName(e.component));
    let description = formed.length ? `Form the ${formed.join(' and ')}.` : `Connect the pieces into the ${category.name.toLowerCase()}.`;
    if (kept.length) description += ` Keep the ${kept.join(' and ')} intact.`;
    if (to === moves.length && formed.length) description += ` This completes the ${category.name.toLowerCase()}.`;
    return { from, to, description };
  });
  const preserved = events.filter((e) => e.formed === 0).map((e) => formationName(e.component));
  return { category, recognizable, constructive, allowed: recognizable || constructive, faceAdjustments, depthFourAdjustment,
    breaks, simultaneous, maxSegment, trapMoves: { large: largeMoves, small: smallMoves, secondary: secondaryMoves }, withinTrapBudget, coupledReservedTrap, edgeDestination, preserved, steps,
    difficulty: breaks * 4 + simultaneous * 2 + (diagonal || recognizedSmall ? 0.5 : Math.max(0, maxSegment - 2) * 1.5) + (construction?.deferredDiamond ? 1 : 0) +
      (meetingFace ? clearedTriple ? 1 : 0.5 : thirdFaceTrap ? 2 : 0),
    summary: !moves.length ? `${category.name} is already formed.` : constructive && construction.deferredDiamond
      ? 'Save the existing diamond for the small trap. Build the large trap from the other pieces, then use the saved diamond immediately.'
      : constructive && oneMoveTriple ? 'Make the triple in one move and keep it intact while building the large trap.'
      : constructive && construction.insertion ? `Follow the obvious ${smallFirst ? 'small' : 'large'}-trap solution. Insert a move that builds the next diamond without moving the trap’s pieces, then use that diamond to make the ${smallFirst ? 'large' : 'small'} trap easier.` : preserved.length
      ? `Start with the ${preserved.join(' and ')} already intact.`
      : constructive ? `Build the ${[...events].sort((a, b) => a.formed - b.formed).map((e) => formationName(e.component)).join(', then the ')} in separate stages.`
      : recognizable ? `Recognize a ${moves.length}-move ${category.name.toLowerCase()}${faceAdjustments ? ` with ${faceAdjustments} opening face adjustment${faceAdjustments === 1 ? '' : 's'}` : depthFourAdjustment ? ' leading into a face-adjusted four-move finish' : ''}.`
      : `This route needs a ${maxSegment}-move combined step${breaks ? ` and breaks a formation ${breaks} time${breaks === 1 ? '' : 's'}` : ''}.` };
}
export function scorePlan(plan) {
  const { analysis } = plan, start = analysis.category.cost * moveCost(plan.startMoves.length),
    difficulty = analysis.difficulty * 2, continuation = plan.evaluateContinuation === false ? 0 : plan.continuation ? 8 * Math.log2(plan.continuation.length + 1)
      : plan.horizon === 'start' ? 8 * Math.log2((plan.continuationEstimate ?? 0) + 1) : 40,
    total = +(start + difficulty + continuation).toFixed(2),
    patternBonus = analysis.constructive && plan.construction?.smallPattern && plan.startMoves.length > 0
      ? analysis.category.cost * (moveCost(plan.startMoves.length) - moveCost(plan.startMoves.length - 1)) + 0.25 : 0,
    rank = plan.engineAssisted ? plan.continuation ? plan.moves.length + total / 100000 : 1000 + total : total - patternBonus;
  return { start, difficulty, continuation, total, rank };
}

export function analyzeContinuation(scramble, path, color, target, mode, level, offset = 0, startTarget) {
  const trace = plannerTrace(scramble, path, color), final = trace.at(-1), events = new Map(),
    add = (step, label) => { if (step > 0) events.set(step, [...(events.get(step) ?? []), label]); };
  const selected = new Set(), triples = new Set(); let breaks = 0;
  if (startTarget) for (const formation of trace[0].formations) {
    if (formation.kind === 'triple' && formation.pattern.every(([slot, paint]) =>
      startTarget.first.some(([s, c]) => s === slot && c === paint))) triples.add(formation.identity);
  }
  for (const formation of final.formations.filter((f) => ['large', 'small', 'triple'].includes(f.kind) &&
    f.pattern.every(([slot, color]) => target.first.some(([s, c]) => s === slot && c === color)))) {
    const group = formation.kind === 'triple' ? formation.identity : formation.kind;
    if (formation.kind === 'triple') triples.add(formation.identity);
    if (selected.has(group)) continue;
    const present = trace.map((state) => state.formations.some((f) => f.identity === formation.identity));
    let formed = path.length; while (formed > 0 && present[formed - 1]) formed--;
    if (formed === path.length) continue;
    selected.add(group); add(formed, `Form the ${formationName(formation)}.`);
    for (let i = 1; i < present.length; i++) if (present[i - 1] && !present[i]) breaks++;
  }
  for (const [stage, label] of [['fc', 'Complete the first center.'], ['pseudo-fc+1', 'Complete the center and one triple.']]) {
    const goals = goalsFor(color, stage), first = trace.findIndex((state) => goals.some((goal) => matchesPattern(state.paint, goal.first)));
    if (first > 0 && first < path.length) events.set(first, [label]);
  }
  if (path.length) events.set(path.length, [mode === 'fb' ? 'Complete the first block.' : 'Complete the center and one triple.']);
  const boundaries = [0, ...events.keys()].sort((a, b) => a - b),
    maxSegment = Math.max(0, ...boundaries.slice(1).map((n, i) => n - boundaries[i])),
    steps = boundaries.slice(1).map((to, i) => ({ from: offset + boundaries[i], to: offset + to, description: events.get(to).join(' ') }));
  return { steps, breaks, maxSegment,
    allowed: preservesTriples(trace, triples, level) && (level >= 12 || maxSegment <= plannerProfile(level).maxSegment) };
}
