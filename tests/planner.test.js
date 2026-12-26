import test from 'node:test';
import assert from 'node:assert/strict';
import { plannerBank, startCategory, matchesPattern, plannerTrace, detectFormations, preservesTriples } from '../src/model/planner-formations.js';
import { plannerProfile, moveCost, analyzeStart, scorePlan } from '../src/model/planner-analysis.js';
import { obviousConstructions, diamondCrescents, spikesConstructions } from '../src/model/planner-construction.js';
import { conjoinedDiamonds, crescentSetupAllowed, everyMoveChangesPattern } from '../src/model/planner-crescent.js';
import { ROTATIONS } from '../src/model/solve-phases.js';
import { formatAlgorithm, parseHold, moveNamesForFrame } from '../src/view-notation.js';
import { planFirstBlock, displayBatch } from '../src/model/planner-search.js';
import { planContinuation } from '../src/model/planner-continuation.js';
import { quickContinuations } from '../src/model/planner-quick-continuation.js';
import { prepare } from '../src/model/search.js';
import { physicalGroups, goalsFor, colorsAt, stickerPositions, parseScramble, permutations, moves, FACES, candidateMask } from '../src/model/fto.js';

const pieces = physicalGroups(), tables = new Map(), getTables = async (color, mode) => {
  const key = `${color}:${mode}`;
  if (!tables.has(key)) tables.set(key, prepare(color, () => {}, mode));
  return tables.get(key);
};
const fixture = parseScramble("B R' D' B BR' B' BR' B L R' B L B' BR' D R L B' R' D' U' B' U' L BL' U BL");
let beginnerPlans;
test('PAB finishes keep the original triple and retain two explicit triple steps', async () => {
  const scramble = parseScramble("L B' R' D' R' B' D' B' F L F' D L F' L' F' L F R' BL' L BR' B' L' R");
  const notation = moveNamesForFrame(parseHold('{L,R}'));
  const inHold = (alg) => alg.split(' ').map((move) => notation.indexOf(move));
  const moves = inHold("D' F L' R' F L BR' BL'");
  const current = [...scramble, ...moves], [checkpoint] = plannerTrace(current, [], 0);
  const target = goalsFor(0, 'pseudo-fc+1').find((goal) => matchesPattern(checkpoint.paint, goal.first));
  const [triple] = checkpoint.formations.filter((formation) => formation.kind === 'triple');
  const bad = inHold("BR R' BR B BR' D'");
  assert.equal(preservesTriples(plannerTrace(current, bad, 0), [triple.identity], 1), false);
  const present = { formations: [triple] }, missing = { formations: [] };
  assert.equal(preservesTriples([present, missing, present], [triple.identity], 1), false);
  assert.equal(preservesTriples([present, missing, present], [triple.identity], 6), true);
  assert.equal(preservesTriples([present, missing, missing, present], [triple.identity], 6), false);

  const branches = await planContinuation({ scramble, node: { moves, target, color: 0, finalMode: 'pseudo-fc+1' },
    getTables, level: 1, extended: true });
  assert.ok(branches.length);
  for (const branch of branches) {
    assert.equal(branch.finalMode, 'fb');
    assert.equal(branch.breakdown.length, 2);
    assert.deepEqual(branch.breakdown.flatMap((step) => step.moves), branch.segment);
    assert.ok(preservesTriples(plannerTrace(current, branch.segment, 0), [triple.identity], 1));
  }
});
test('a short PAB compares an inserted setup and the direct route at the same next checkpoint', async () => {
  const scramble = parseScramble("L B' R' D' R' B' D' B' F L F' D L F' L' F' L F R' BL' L BR' B' L' R");
  const startMoves = parseScramble("L' B");
  const opening = colorsAt(stickerPositions([...scramble, ...startMoves]));
  const startTarget = goalsFor(0, 'pseudo-arrow').find((target) => matchesPattern(opening, target.first));
  assert.ok(startTarget);
  const routes = await quickContinuations({ scramble, getTables, plan: {
    color: 0, startMode: 'pseudo-arrow', startMoves, startTarget,
    analysis: { category: startCategory(startTarget, 0, 'pseudo-arrow') },
  } });
  const direct = routes.find((route) => !route.insertion);
  const setup = routes.find((route) => route.insertion);
  assert.ok(direct && setup);
  assert.equal(direct.branch.finalMode, 'pseudo-fc+1');
  assert.equal(setup.branch.finalMode, direct.branch.finalMode);
  assert.ok(setup.branch.segment.length < direct.branch.segment.length);
  assert.ok(setup.branch.moves.length <= direct.branch.moves.length);
  for (const { opening, branch } of routes) {
    assert.ok(matchesPattern(colorsAt(stickerPositions([...scramble, ...opening])), startTarget.first));
    assert.ok(matchesPattern(colorsAt(stickerPositions([...scramble, ...branch.moves])), branch.target.first));
  }
});
test('level one ranks the direct preserved-triple arrow above the third-face trap route', async () => {
  const scramble = parseScramble("R B' R' B R' B' R B' BL D' L' BL' B D' B' BL L' D BL' D L' BR D' U' R' BR' F' BL'"),
    hold = parseHold('{F,U}'), { plans } = await planFirstBlock({ scramble, colors: [0], level: 1, getTables });
  const direct = plans.find((plan) => formatAlgorithm(plan.startMoves, hold) === "F R' U'"),
    detour = plans.find((plan) => formatAlgorithm(plan.startMoves, hold) === "D R U' F");
  assert.ok(direct?.analysis.constructive);
  assert.equal(direct.construction.gate, 'existing-triple');
  assert.match(direct.analysis.steps.at(-1).description, /Purple–Blue triple/);
  assert.ok(detour && direct.score.total < detour.score.total);
  assert.ok(plans.indexOf(direct) < plans.indexOf(detour));

  const center = direct;
  assert.equal(center.autoContinuation, true);
  assert.equal(center?.finalMode, 'pseudo-fc+1');
  assert.deepEqual(center.moves, [...direct.startMoves, ...center.continuation]);
  assert.ok(matchesPattern(colorsAt(stickerPositions([...scramble, ...center.moves])), center.target.firstCenter));
  const steps = await planContinuation({ scramble, node: center, getTables, extended: true });
  const replacement = steps.find((step) => step.label.startsWith('Replace the pseudo triple'));
  assert.ok(replacement);
  assert.ok(steps.some((step) => step.label.startsWith('Solve the')));
  assert.deepEqual(replacement.breakdown.flatMap((part) => part.moves), replacement.segment);
  assert.ok(steps.every((step, index) => !index || steps[index - 1].segment.length <= step.segment.length));
  for (const block of steps) {
    assert.equal(block.finalMode, 'fb');
    assert.deepEqual(block.moves, [...center.moves, ...block.segment]);
    assert.ok(matchesPattern(colorsAt(stickerPositions([...scramble, ...block.moves])), block.target.first));
  }
  assert.deepEqual(await planContinuation({ scramble, node: replacement, getTables }), []);

  const firstCenter = plans.find((plan) => formatAlgorithm(plan.moves, hold) === "F R' U B' D'");
  assert.ok(firstCenter);
  const [firstTriple] = await planContinuation({ scramble, node: firstCenter, getTables });
  assert.equal(firstTriple?.finalMode, 'fc+1');
  const [secondTriple] = await planContinuation({ scramble, node: firstTriple, getTables });
  assert.equal(secondTriple?.finalMode, 'fb');
  assert.deepEqual(secondTriple.moves, [...firstTriple.moves, ...secondTriple.segment]);
});
test('a full list of short recognized starts cannot hide constructive alternatives', () => {
  const recognized = Array.from({ length: 100 }, (_, i) => ({ id: `pattern-${i}`, color: 0, startMode: 'pseudo-arrow',
    moves: [0, 2, 4], score: { total: i + 1 }, analysis: { recognizable: true, constructive: false } })),
    basic = { id: 'basic-center', color: 0, startMode: 'fc', moves: [0, 2, 4, 6, 8, 10],
      score: { total: 200 }, analysis: { constructive: true } },
    batch = displayBatch([...recognized, basic]);
  assert.equal(batch.length, 80);
  assert.equal(batch[0].id, 'pattern-0');
  assert.equal(batch[1].id, 'basic-center');
  assert.equal(new Set(batch.map((p) => p.id)).size, batch.length);
});
test('a recognized three-move arrow still offers a constructive first-center route', async () => {
  const scramble = parseScramble("D' R L' F R' BR BL' L BR' B U' BL B' D F' U D' R L' F R' BR BL' L BR'"),
    result = await planFirstBlock({ scramble, colors: [0], level: 6, getTables });
  assert.ok(result.plans.some((p) => p.startMode === 'pseudo-arrow' && p.startMoves.length === 3 && p.analysis.recognizable));
  const basic = result.plans.find((p) => p.startMode === 'fc' && p.analysis.constructive);
  assert.ok(basic);
  assert.ok(basic.steps.length > 1);
  assert.ok(matchesPattern(colorsAt(stickerPositions([...scramble, ...basic.startMoves])), basic.target.first));
});
test('a visible half-triple can be completed first and kept while building the large trap', () => {
  const scramble = parseScramble("D' R L' F R' BR BL' L BR' B U' BL B' D F' U D' R L' F R' BR BL' L BR'"), raw = [];
  obviousConstructions(scramble, 0, plannerProfile(9), (p) => raw.push(p));
  const plan = raw.find((p) => p.construction.tripleFirstEnd && analyzeStart(scramble, p.moves, 0, p.target, p.mode, 9, p.construction).allowed);
  assert.ok(plan);
  const proof = plan.construction, trace = plannerTrace(scramble, plan.moves, 0);
  assert.ok(trace.slice(0, proof.tripleFirstEnd + 1).every((s) => s.formations.some((f) => f.identity === proof.halfTripleIdentity)));
  assert.ok(trace.slice(proof.tripleFirstEnd, proof.primaryEnd + 1).every((s) => s.formations.some((f) => f.identity === proof.partnerIdentity)));
  assert.ok(matchesPattern(trace.at(-1).paint, plan.target.first));
  assert.equal(analyzeStart(scramble, plan.moves, 0, plan.target, plan.mode, 6, proof).allowed, false);
});
test('formations use real physical diamonds, traps, and triples', () => {
  const expected = { diamond: 2, large: 3, small: 3, triple: 3, 'half-triple': 2, 'large-spikes': 2, 'small-spikes': 2 };
  for (const formation of plannerBank(0).formations) {
    const slots = new Set(formation.pattern.map(([slot]) => slot)), groups = pieces.filter((piece) => piece.some((slot) => slots.has(slot)));
    assert.equal(groups.length, expected[formation.kind]);
    assert.ok(groups.every((piece) => piece.every((slot) => slots.has(slot))), 'whole pieces only');
    if (['triple', 'half-triple'].includes(formation.kind)) assert.equal(groups.filter((p) => p.length === 4).length, 1);
    if (formation.kind === 'large') assert.equal(groups.filter((p) => p.length === 2).length, 2);
    if (formation.kind === 'small') assert.equal(groups.filter((p) => p.length === 2).length, 1);
  }
});
test('type weights, diminishing move cost, and level horizons match the requested hierarchy', () => {
  const costs = Object.fromEntries(goalsFor(0, 'pseudo-arrow').map((goal) => {
    const type = startCategory(goal, 0, 'pseudo-arrow'); return [type.key, type.cost];
  }));
  assert.deepEqual(costs, { ab: 10, 'pab-flipped-matching': 14, 'pab-oriented-other': 14, 'pab-flipped-other': 12 });
  assert.equal(startCategory(null, 0, 'fc').cost, 13);
  assert.ok(moveCost(3) - moveCost(2) > moveCost(7) - moveCost(6));
  assert.equal(plannerProfile(1).horizon, 'start'); assert.equal(plannerProfile(7).horizon, 'fc+1');
  assert.equal(plannerProfile(11).horizon, 'fb'); assert.equal(plannerProfile(11).adjustedCenterDepth, 5);
  assert.equal(plannerProfile(1).reserveDiamond, false);
  assert.equal(plannerProfile(2).reserveDiamond, true);
  assert.equal(plannerProfile(1).buildTriple, false);
  assert.equal(plannerProfile(11).buildTriple, true);
  assert.equal(plannerProfile(1).evaluateContinuation, false);
});
const reportedScramble = parseScramble("R D B L' R' D' R' L BR B L BR' D' R L BR' D' BR B L BR BL BR' B F L' BR U"),
  reportedHold = parseHold('{F,BL}'), identities = (identity) => identity.split(':')[1].split(',').map(Number);
const spikesScramble = parseScramble("D R B D' L U' R' U' L R D U R L D' U' L BR D' U' L BR B"),
  arbitrarySmallScramble = parseScramble("D' R' D L D L D' B' F R D L' F' R D' B R F' R F R BR' U' BL' BR' U' BR' R"),
  spikesHold = parseHold('{F,BR}');
test('correctly ordered spikes connect to two diamonds and the immediate large trap', () => {
  const raw = []; spikesConstructions(spikesScramble, 0, plannerProfile(1), (p) => raw.push(p));
  const first = plannerTrace(spikesScramble, [], 0)[0];
  assert.ok(first.formations.some((f) => f.kind === 'large-spikes'));
  assert.ok(first.formations.some((f) => f.kind === 'small-spikes'));
  assert.ok(!first.formations.some((f) => ['diamond', 'large', 'small'].includes(f.kind)));
  assert.ok(raw.some((p) => formatAlgorithm(p.moves.slice(0, 3), spikesHold) === "U' R' L"));
  for (const plan of raw) {
    const proof = plan.construction, trace = plannerTrace(spikesScramble, plan.moves, 0);
    assert.ok(proof.largeEnd - proof.connectionEnd <= 1);
    assert.ok(trace[proof.connectionEnd].formations.some((f) => f.identity === proof.firstDiamond));
    assert.ok(trace[proof.connectionEnd].formations.some((f) => f.identity === proof.secondDiamond));
    assert.equal(analyzeStart(spikesScramble, plan.moves, 0, plan.target, 'fc', 1, proof).allowed, true);
    assert.ok(matchesPattern(trace.at(-1).paint, plan.target.first));
  }
});
test('the spikes trick rejects reversed edge colors', () => {
  const positions = stickerPositions(spikesScramble), paint = colorsAt(positions);
  for (let slot = 0; slot < paint.length; slot++) {
    if (paint[slot] === 1) paint[slot] = 4;
    else if (paint[slot] === 4) paint[slot] = 1;
  }
  const wrong = detectFormations(paint, positions, plannerBank(0));
  assert.ok(wrong.some((f) => f.kind === 'small-spikes'));
  assert.ok(!wrong.some((f) => f.kind === 'large-spikes'));
});
test('level one does not manufacture a small trap first from an empty starting case', async () => {
  for (const scramble of [spikesScramble, arbitrarySmallScramble]) {
    const raw = []; obviousConstructions(scramble, 0, plannerProfile(1), (p) => raw.push(p));
    assert.ok(raw.every((p) => p.construction.primaryKind !== 'small'));
  }
  const former = []; obviousConstructions(spikesScramble, 0, plannerProfile(2), (p) => former.push(p));
  const old = former.find((p) => p.construction.primaryKind === 'small' &&
    formatAlgorithm(p.moves, spikesHold) === "R' L' BL B' F' R");
  assert.ok(old);
  assert.equal(analyzeStart(spikesScramble, old.moves, 0, old.target, 'fc', 1, old.construction).allowed, false);
  const result = await planFirstBlock({ scramble: arbitrarySmallScramble, colors: [0], level: 1, getTables });
  assert.ok(result.plans.length);
  for (const plan of result.plans) {
    assert.notEqual(plan.construction?.primaryKind, 'small');
    assert.equal(plan.score.continuation, 0);
    assert.ok(matchesPattern(colorsAt(stickerPositions([...arbitrarySmallScramble, ...plan.moves])), plan.target.first));
    if (plan.analysis.primitive) {
      const large = plan.construction.stages.find((s) => s.kind === 'large'), small = plan.construction.stages.find((s) => s.kind === 'other-small');
      assert.ok(large && small && large.to <= small.from);
    }
  }
});
test('reported diamond setup follows the obvious trap and gives the next small trap', () => {
  const raw = []; obviousConstructions(reportedScramble, 0, plannerProfile(1), (p) => raw.push(p));
  const plan = raw.find((p) => p.construction.insertion && formatAlgorithm(p.moves.slice(0, 3), reportedHold) === "U' BL' L'");
  assert.ok(plan, 'keep the actual reported view-relative setup');
  assert.equal(plan.mode, 'fc');
  assert.equal(formatAlgorithm(plan.construction.baseline, reportedHold), "U' L'");
  const proof = plan.construction, trace = plannerTrace(reportedScramble, plan.moves, 0), setup = proof.insertion;
  assert.ok(identities(proof.largeIdentity).every((id) =>
    permutations[setup.move][trace[setup.gap].positions[id]] === trace[setup.gap].positions[id]));
  assert.ok(!trace[2].formations.some((f) => f.identity === setup.diamond));
  assert.ok(trace[3].formations.some((f) => f.identity === setup.diamond));
  assert.ok(identities(setup.diamond).every((id) => identities(proof.partnerIdentity).includes(id)));
  assert.equal(setup.benefit.trap, 'small');
  assert.ok(setup.benefit.before == null || setup.benefit.after < setup.benefit.before);
  const analysis = analyzeStart(reportedScramble, plan.moves, 0, plan.target, plan.mode, 1, proof);
  assert.equal(analysis.constructive, true); assert.equal(analysis.maxSegment, 2);
  assert.ok(matchesPattern(trace.at(-1).paint, plan.target.first));
  assert.ok(raw.filter((p) => p.mode === 'pseudo-arrow').every((p) => p.construction.gate === 'existing-triple'));
  assert.ok(raw.every((p) => !p.construction.deferredDiamond));
});
test('a productive setup while making the small trap must ease the large trap', () => {
  const scramble = parseScramble("B BR L BR R R' L' R' BR BR' L BL F D' L' BR D F L' R"), raw = [];
  obviousConstructions(scramble, 0, plannerProfile(2), (p) => raw.push(p));
  const plan = raw.find((p) => p.construction.primaryKind === 'small' && p.construction.insertion);
  assert.ok(plan);
  const proof = plan.construction, benefit = proof.insertion.benefit;
  assert.equal(benefit.trap, 'large');
  assert.ok(benefit.before == null || benefit.after < benefit.before);
  const analysis = analyzeStart(scramble, plan.moves, 0, plan.target, 'fc', 2, proof);
  assert.equal(analysis.allowed, true);
  assert.ok(analysis.trapMoves.large <= 2 && analysis.trapMoves.small <= 2);
  const noBenefit = { ...proof, insertion: { ...proof.insertion, benefit: { trap: 'large', before: benefit.after, after: benefit.after } } };
  assert.equal(analyzeStart(scramble, plan.moves, 0, plan.target, 'fc', 2, noBenefit).allowed, false);
  assert.equal(analyzeStart(scramble, plan.moves, 0, plan.target, 'fc', 1, proof).constructive, false,
    'level one needs an existing small trap rather than manufacturing one first');
});
test('saving a diamond is a level-two plan and uses it immediately for the small trap', () => {
  const scramble = parseScramble("L BR D' R U B R D' F' D BL' D' F"),
    raw = []; obviousConstructions(scramble, 0, plannerProfile(2), (p) => raw.push(p));
  const plans = raw.filter((p) => p.construction.deferredDiamond); assert.ok(plans.length);
  for (const plan of plans) {
    const proof = plan.construction, diamond = identities(proof.deferredDiamond), trace = plannerTrace(scramble, plan.moves, 0);
    assert.ok(diamond.every((id) => !identities(proof.largeIdentity).includes(id)));
    assert.ok(diamond.every((id) => identities(proof.partnerIdentity).includes(id)));
    assert.ok(trace.slice(0, proof.largeEnd + 1).every((s) => s.formations.some((f) => f.identity === proof.deferredDiamond)));
    assert.ok(proof.baseline.length <= 2, 'whole trap budget, rather than two moves per substep');
    assert.ok(proof.partnerBuiltAt > proof.largeEnd);
    assert.ok(proof.partnerBuiltAt - proof.largeEnd <= 2);
    assert.ok(!trace[proof.largeEnd].formations.some((f) => f.identity === proof.partnerIdentity));
    assert.equal(plan.mode, 'fc');
    assert.equal(analyzeStart(scramble, plan.moves, 0, plan.target, plan.mode, 1, proof).constructive, false);
    assert.equal(analyzeStart(scramble, plan.moves, 0, plan.target, plan.mode, 2, proof).constructive, true);
  }
});
test('a four-move large trap that also constructs the small trap is not a level-two plan', () => {
  const route = parseScramble("U L' D' B L"), trace = plannerTrace(reportedScramble, route, 0),
    target = goalsFor(0, 'fc').find((g) => matchesPattern(trace.at(-1).paint, g.first)),
    proof = { kind: 'obvious', baseline: route.slice(0, 4), largeEnd: 4, partnerBuiltAt: 4,
      largeIdentity: 'large:1,2,7,16,38', partnerIdentity: 'small:3,5,6,23', deferredDiamond: 'diamond:5,6,23',
      gate: 'saved-diamond', insertion: null,
      steps: [{ from: 0, to: 2 }, { from: 2, to: 4 }, { from: 4, to: 5 }] };
  assert.ok(target);
  assert.ok(!trace[0].formations.some((f) => f.identity === proof.partnerIdentity));
  assert.ok(trace[4].formations.some((f) => f.identity === proof.partnerIdentity));
  const analysis = analyzeStart(reportedScramble, route, 0, target, 'fc', 2, proof);
  assert.equal(analysis.maxSegment, 2);
  assert.equal(analysis.trapMoves.large, 4);
  assert.equal(analysis.withinTrapBudget, false);
  assert.equal(analysis.coupledReservedTrap, true);
  assert.equal(analysis.allowed, false);
  // Merely adding more named boundaries must not lower the dependency cost.
  proof.steps = route.map((_, i) => ({ from: i, to: i + 1 }));
  assert.equal(analyzeStart(reportedScramble, route, 0, target, 'fc', 2, proof).allowed, false);
  const raw = []; obviousConstructions(reportedScramble, 0, plannerProfile(2), (p) => raw.push(p));
  assert.ok(raw.every((p) => p.construction.baseline.length <= 2));
  assert.ok(!raw.some((p) => p.moves.join() === route.join()));
});
test('a long arrow is not made human-findable just by describing its final formations', () => {
  const route = parseScramble("BL B D B BR BL'"), scramble = [...route].reverse().map((m) => m ^ 1),
    paint = colorsAt(stickerPositions([])), target = goalsFor(0, 'pseudo-arrow').find((goal) => matchesPattern(paint, goal.first));
  assert.ok(target);
  assert.equal(analyzeStart(scramble, route, 0, target, 'pseudo-arrow', 1).allowed, false);
  assert.equal(analyzeStart(scramble, route, 0, target, 'pseudo-arrow', 11).allowed, false);
});
const crescentScramble = parseScramble("R' D' L' R' L R' B' D' BR' D' BR B R BR B R BR D' B R BR R BL F D R B R' BL"),
  crescentHold = parseHold('{BL,BR}'), crescentLabels = moveNamesForFrame(crescentHold),
  crescentAlgorithm = "U R U B' U B".split(' ').map((label) => crescentLabels.indexOf(label));
test('wrongly conjoined diamonds use the reported small-trap and blue-four crescent route', () => {
  const raw = []; diamondCrescents(crescentScramble, 0, plannerProfile(1), (p) => raw.push(p));
  const plan = raw.find((p) => p.moves.join() === crescentAlgorithm.join()); assert.ok(plan);
  for (const candidate of raw) {
    if (candidate.construction.origin === 'existing-crescent' || !candidate.construction.setupEnd) continue;
    const prefix = plannerTrace(crescentScramble, candidate.moves.slice(0, candidate.construction.setupEnd - 1), 0);
    assert.ok(!prefix.some((state) => state.formations.some((f) => f.identity === candidate.construction.smallIdentity)),
      'stop setup immediately when the small trap is made');
  }
  const proof = plan.construction, trace = plannerTrace(crescentScramble, plan.moves, 0),
    analysis = analyzeStart(crescentScramble, plan.moves, 0, plan.target, 'fc', 1, proof);
  assert.equal(analysis.allowed, true); assert.equal(analysis.technique, 'diamond-crescent');
  assert.equal(analysis.recognizedTrigger, true); assert.equal(analysis.breaks, 0);
  assert.equal(proof.setupEnd, 2);
  assert.equal(formatAlgorithm(plan.moves.slice(0, 2), crescentHold), 'U R');
  assert.equal(formatAlgorithm(plan.moves.slice(2), crescentHold), "U B' U B");
  assert.ok(identities(proof.chosenDiamond).includes(16), 'grow the red side');
  assert.ok(trace[0].formations.some((f) => f.identity === proof.releasedDiamond));
  assert.ok(!trace.at(-1).formations.some((f) => f.identity === proof.releasedDiamond));
  assert.ok(trace.every((s) => s.formations.some((f) => f.identity === proof.thirdDiamond)));
  assert.ok(matchesPattern(trace.at(-1).paint, plan.target.first));
  assert.equal(conjoinedDiamonds(plannerTrace([], [], 0)[0].formations).length, 0, 'do not mark a correct trap as wrongly joined');
});
test('the reflected diamond orientation grows the blue side instead', () => {
  const mirror = crescentScramble.map((m) => { const n = moves[m].normal;
    return moves.findIndex((v) => v.dir === -moves[m].dir && v.normal[0] === n[2] && v.normal[1] === n[1] && v.normal[2] === n[0]); });
  const raw = []; diamondCrescents(mirror, 0, plannerProfile(1), (p) => raw.push(p));
  assert.ok(raw.length);
  for (const plan of raw) {
    assert.ok(identities(plan.construction.chosenDiamond).includes(38), 'grow blue, rather than hardcoding red');
    assert.equal(analyzeStart(mirror, plan.moves, 0, plan.target, 'fc', 1, plan.construction).allowed, true);
    assert.ok(matchesPattern(colorsAt(stickerPositions([...mirror, ...plan.moves])), plan.target.first));
  }
});
test('a ready crescent recognizes its three-move trigger without an invented setup', () => {
  const scramble = [...crescentScramble, ...crescentAlgorithm.slice(0, 3)], raw = [];
  diamondCrescents(scramble, 0, plannerProfile(1), (p) => raw.push(p));
  const plan = raw.find((p) => p.moves.join() === crescentAlgorithm.slice(3).join()); assert.ok(plan);
  assert.equal(plan.construction.setupEnd, 0); assert.equal(plan.construction.steps.length, 1);
  assert.equal(analyzeStart(scramble, plan.moves, 0, plan.target, 'fc', 1, plan.construction).allowed, true);
});
test('the reported BR is rejected even though the opening U is a valid face adjustment', () => {
  const bad = "U BR R U B' U B".split(' ').map((label) => crescentLabels.indexOf(label)),
    positions = stickerPositions(crescentScramble);
  assert.equal(everyMoveChangesPattern(positions, bad, candidateMask(0, 'fc')), false);
  assert.equal(crescentSetupAllowed(positions, bad.slice(0, 3), 0, 2), false);
  const raw = []; diamondCrescents(crescentScramble, 0, plannerProfile(1), (p) => raw.push(p));
  assert.ok(!raw.some((p) => p.moves.join() === bad.join()));
});
test('the alternate crescent admits a face-adjusted setup followed by its three-move trigger', () => {
  const alternate = "U F' R B' U' B".split(' ').map((label) => crescentLabels.indexOf(label)),
    base = [...crescentScramble, ...crescentAlgorithm, ...[...alternate].reverse().map((m) => m ^ 1)],
    rotation = ROTATIONS.find((r) => [[0, 0], [1, 4], [2, 1], [4, 2]].every(([a, b]) =>
      r.p.every((axis, i) => FACES[a].normal[axis] * r.s[i] === FACES[b].normal[i]))),
    mapping = moves.map((move) => moves.findIndex((other) => other.dir === move.dir &&
      rotation.p.every((axis, i) => move.normal[axis] * rotation.s[i] === other.normal[i]))),
    scramble = base.map((m) => mapping[m]), algorithm = alternate.map((m) => mapping[m]), raw = [];
  diamondCrescents(scramble, 0, plannerProfile(1), (p) => raw.push(p));
  const plan = raw.find((p) => p.moves.join() === algorithm.join()); assert.ok(plan);
  assert.equal(plan.construction.setupEnd, 3);
  assert.ok(identities(plan.construction.chosenDiamond).includes(38));
  assert.equal(crescentSetupAllowed(stickerPositions(scramble), algorithm.slice(0, 3), 0, 2), true);
  assert.equal(crescentSetupAllowed(stickerPositions(scramble), algorithm.slice(0, 4), 0, 2), false);
  assert.equal(analyzeStart(scramble, plan.moves, 0, plan.target, 'fc', 1, plan.construction).allowed, true);
});
test('an existing crescent can build its missing diamond before the trigger', () => {
  const scramble = parseScramble("L R' D L' BL D BL F BL R' R' L' B BR' L BR D' B BR' L' R F BR' R"),
    first = plannerTrace(scramble, [], 0)[0], crescent = first.formations.find((f) => f.kind === 'crescent');
  assert.ok(crescent);
  assert.ok(!first.formations.some((f) => f.kind === 'diamond' && identities(f.identity).every((id) => !identities(crescent.identity).includes(id))));
  const raw = []; diamondCrescents(scramble, 0, plannerProfile(1), (p) => raw.push(p));
  const plan = raw.find((p) => p.construction.origin === 'existing-crescent'); assert.ok(plan);
  const proof = plan.construction, trace = plannerTrace(scramble, plan.moves, 0);
  assert.ok(proof.setupEnd > 0 && proof.setupEnd <= 2);
  assert.ok(trace.slice(0, proof.setupEnd + 1).every((s) => s.formations.some((f) =>
    f.identity === crescent.identity && f.links === crescent.links)));
  assert.ok(trace[proof.setupEnd].formations.some((f) => f.identity === proof.thirdDiamond));
  assert.equal(analyzeStart(scramble, plan.moves, 0, plan.target, 'fc', 1, proof).allowed, true);
  assert.ok(matchesPattern(trace.at(-1).paint, plan.target.first));
});
test('a complete pacman is not classified or planned as its embedded crescent', () => {
  const scramble = parseScramble("BL BL' D' BL BL D' BL' BR F L' BL' B BR D U' BL BL U' BR BL' F' BR' U BL"),
    first = plannerTrace(scramble, [], 0)[0], pacman = first.formations.find((f) => f.kind === 'pacman');
  assert.ok(pacman);
  const selected = pieces.filter((p) => p.every((id) => identities(pacman.identity).includes(id)));
  assert.equal(selected.filter((p) => p.length === 1).length, 3);
  assert.equal(selected.filter((p) => p.length === 2).length, 2);
  assert.ok(!first.formations.some((f) => f.kind === 'crescent'));
  const raw = []; diamondCrescents(scramble, 0, plannerProfile(1), (p) => raw.push(p));
  assert.equal(raw.length, 0);
});
test('level one still recognizes short pseudo arrow blocks', async () => {
  const requested = [], result = await planFirstBlock({ scramble: parseScramble('R U'), colors: [0], level: 1,
    getTables: async (color, mode) => { requested.push(mode); return getTables(color, mode); } });
  assert.ok(result.plans.some((p) => p.startMode === 'pseudo-arrow' && p.startMoves.length <= 2 && p.analysis.recognizable));
  assert.ok(!requested.includes('fb'), 'do not prepare FB tables for level-one continuation scoring');
  const plan = result.plans[0];
  assert.equal(plan.score.continuation, 0);
  assert.equal(scorePlan({ ...plan, continuationEstimate: 100, continuation: [0, 1, 2] }).total, plan.score.total);
});
test('human routes solve their advertised starts and contain grounded step boundaries', async () => {
  const scramble = fixture,
    result = await planFirstBlock({ scramble, colors: [0], level: 1, getTables });
  beginnerPlans = result.plans;
  assert.ok(result.plans.length > 0);
  for (const plan of result.plans) {
    assert.ok(matchesPattern(colorsAt(stickerPositions([...scramble, ...plan.moves])), plan.target.first));
    assert.ok(plan.analysis.allowed);
    assert.equal(plan.continuationEstimate, undefined);
    assert.equal(plan.score.continuation, 0);
    assert.ok(plan.analysis.recognizable || plan.analysis.constructive);
    if (plan.analysis.constructive && !plan.analysis.recognizable)
      assert.ok(plan.analysis.maxSegment <= 2 || plan.analysis.technique === 'diamond-crescent' && plan.analysis.recognizedTrigger || plan.analysis.primitive);
    assert.ok(plan.steps.every((step) => step.to > step.from && step.from >= 0 && step.to <= plan.moves.length));
    assert.equal(plan.steps.at(-1)?.to ?? 0, plan.moves.length);
  }
});
test('higher levels retain simple construction routes and replay their continuations', async () => {
  const result = await planFirstBlock({ scramble: fixture, colors: [0], level: 11, getTables });
  assert.ok(result.plans.some((plan) => beginnerPlans.some((simple) => simple.id === plan.id)));
  for (const plan of result.plans) {
    assert.ok(matchesPattern(colorsAt(stickerPositions([...fixture, ...plan.moves])), plan.target.first));
    if (plan.continuationStatus === 'verified') {
      assert.equal(plan.finalMode, 'fb');
      assert.deepEqual(plan.moves, [...plan.startMoves, ...plan.continuation]);
      assert.equal(plan.steps.at(-1)?.to, plan.moves.length);
    }
  }
});
test('level 15 is the exact first-block engine and does not apply human ranking', async () => {
  const scramble = parseScramble('R U F'), result = await planFirstBlock({ scramble, colors: [0], level: 15, getTables });
  assert.ok(result.plans.length);
  for (const plan of result.plans) {
    assert.equal(plan.finalMode, 'fb'); assert.equal(plan.optimal, true);
    assert.equal(plan.moves.length, result.optimalDepth);
    assert.equal(plan.score.total, plan.moves.length);
    assert.ok(matchesPattern(colorsAt(stickerPositions([...scramble, ...plan.moves])), plan.target.first));
  }
});
