import test from 'node:test';
import assert from 'node:assert/strict';
import { primitiveFirstCenter, primitiveFirstCenters, analyzePrimitiveCenter, primitivePaint,
  CENTER_PRIMITIVES, applyCenterPrimitive, matchesPrimitivePattern, primitiveDiamondChoices,
  findPrimitiveStage, primitiveKeep, simplifyPrimitivePlan, preservesPrimitiveDiamond } from '../src/model/planner-primitive.js';
import { scorePlan } from '../src/model/planner-analysis.js';
import { prepare } from '../src/model/search.js';
import { plannerBank, matchesPattern, centerEdgeFaces, diamondConnectionColor, plannerTrace } from '../src/model/planner-formations.js';
import { planFirstBlock } from '../src/model/planner-search.js';
import { parseScramble, physicalGroups, solved, permutations, stickerPositions, colorsAt, candidateMask, goalsFor } from '../src/model/fto.js';
import { everyMoveChangesPattern } from '../src/model/planner-crescent.js';
import { formatAlgorithm, parseHold } from '../src/view-notation.js';

const scramble = parseScramble("D L R' L B R' L' B BR R' B L BR' B' BR' R' B L' D L' D' U' BL L' R BR' F"),
  bank = plannerBank(0), fcTables = prepare(0, () => {}, 'fc');

test('an existing small trap supports a six-move level-one center without rebuilding it', async () => {
  const source = parseScramble("L' D' R D R' B' R' D' U B' U R B L' B' U B U' L D U BL BR U BR' F' U'"),
    plans = primitiveFirstCenters(source, 0), saved = plans.find((p) => p.construction.savedSmallPattern && p.moves.length === 6);
  assert.ok(saved, 'use the existing small trap instead of forcing the seven-move large-first route');
  const initial = plannerTrace(source, [], 0)[0].formations.find((f) => f.kind === 'small'),
    trace = plannerTrace(source, saved.moves, 0), analysis = analyzePrimitiveCenter(source, saved.moves, 0, saved.target, saved.construction);
  assert.equal(analysis.allowed, true);
  assert.ok(analysis.summary.startsWith('Keep the existing'));
  assert.ok(trace.every((state) => state.formations.some((f) => f.identity === initial.identity)),
    'the same physical small trap survives every individual turn');
  assert.ok(matchesPattern(trace.at(-1).paint, saved.target.first));
  assert.equal(formatAlgorithm(saved.moves, parseHold('{D,R}')), "R' U D' BL R BR'");
  const scored = plans.map((p) => ({ plan: p, score: scorePlan({ analysis: analyzePrimitiveCenter(source, p.moves, 0, p.target, p.construction),
    startMoves: p.moves, evaluateContinuation: false }).total })).sort((a, b) => a.score - b.score);
  assert.equal(scored[0].plan, saved);
  const tables = new Map([['0:fc', fcTables]]), result = await planFirstBlock({ scramble: source, colors: [0], level: 1,
    getTables: async (color, mode) => {
      const key = `${color}:${mode}`;
      if (!tables.has(key)) tables.set(key, prepare(color, () => {}, mode));
      return tables.get(key);
    } });
  assert.equal(result.plans[0].startMoves.length, 6);
  assert.ok(result.plans[0].construction.savedSmallPattern);
});

test('replacing a diamond triangle is a level-three construction, not beginner preservation', () => {
  const source = parseScramble("D' R' L D' R' L' D B BL' L R BL' L' BL B' R' B' L' R' BL B U BL' D' BL' F BL' R' BL' L BL'"),
    paint = primitivePaint(source, 0), anchor = bank.formations.find((f) => f.kind === 'large' && matchesPrimitivePattern(paint, f.pattern)).pattern,
    replacement = parseScramble('D R');
  assert.equal(primitiveKeep(applyCenterPrimitive(paint, parseScramble('D')).paint, bank, 'other-small', anchor), true,
    'color-only matching still sees a diamond');
  assert.equal(preservesPrimitiveDiamond(paint, replacement, bank, 'other-small', anchor), false,
    'the original physical diamond has actually been broken');
  const advanced = findPrimitiveStage(paint, bank, 'other-small', anchor, { level: 3 });
  assert.equal(formatAlgorithm(advanced.actions.flatMap((a) => a.moves)), 'D R');
  for (const level of [1, 2]) {
    const basic = findPrimitiveStage(paint, bank, 'other-small', anchor, { level });
    assert.ok(basic);
    assert.equal(preservesPrimitiveDiamond(paint, basic.actions.flatMap((a) => a.moves), bank, 'other-small', anchor), true);
  }
  const join = findPrimitiveStage(advanced.paint, bank, 'center', anchor, { level: 3, previousMove: replacement.at(-1) }),
    actions = [...advanced.actions, ...join.actions].map((a, i, all) => {
      const from = all.slice(0, i).reduce((n, action) => n + action.moves.length, 0);
      return { ...a, from, to: from + a.moves.length, stage: i < advanced.actions.length ? 0 : 1 };
    }),
    path = actions.flatMap((a) => a.moves), proof = { kind: 'primitive-center', actions,
      stages: [{ kind: 'other-small', anchor, from: 0, to: 2 }, { kind: 'center', anchor, from: 2, to: path.length }],
      steps: actions.map((a) => ({ from: a.from, to: a.to, description: 'Build the small trap and join it.' })) },
    analysis = analyzePrimitiveCenter(source, path, 0, join.goal, proof, 3);
  assert.equal(analysis.allowed, true);
  assert.ok(analysis.diamondBreaks > 0);
  assert.ok(analysis.steps.some((s) => s.description.includes('Rebuild the diamond')));
  assert.equal(analyzePrimitiveCenter(source, path, 0, join.goal, proof, 1).allowed, false);
});

test('beginner ranking favors the basic route and never temporarily opens the large trap', () => {
  const source = parseScramble("D' R' L D' R' L' D B BL' L R BL' L' BL B' R' B' L' R' BL B U BL' D' BL' F BL'"),
    plans = primitiveFirstCenters(source, 0).map((plan) => {
      const analysis = analyzePrimitiveCenter(source, plan.moves, 0, plan.target, plan.construction);
      assert.equal(analysis.allowed, true);
      assert.ok(plan.moves.every((move, i) => !i || (move >> 1) !== (plan.moves[i - 1] >> 1)));
      let paint = primitivePaint(source, 0);
      for (const action of plan.construction.actions) for (const move of action.moves) {
        paint = applyCenterPrimitive(paint, [move]).paint;
        const stage = plan.construction.stages[action.stage];
        if (['other-diamond', 'other-small', 'center'].includes(stage.kind))
          assert.equal(primitiveKeep(paint, bank, 'other-diamond', stage.anchor), true);
      }
      return { ...plan, score: scorePlan({ analysis, startMoves: plan.moves, evaluateContinuation: false }) };
    }).sort((a, b) => a.score.total - b.score.total);
  assert.ok(plans.length);
  assert.equal(plans[0].construction.preparation, undefined);
  for (const plan of plans.filter((p) => p.construction.preparation && p.moves.length === plans[0].moves.length))
    assert.ok(plan.score.total > plans[0].score.total, 'extra planning costs more when it saves no moves');
});

test('level four can explain combining two L turns while level one rejects the temporary trap break', () => {
  const source = parseScramble("D' R' L D' R' L' D B BL' L R BL' L' BL B' R' B' L' R' BL B U BL' D' BL' F BL'"),
    originalMoves = parseScramble("R' BL' L L BL' L' U' B'"),
    base = primitiveFirstCenters(source, 0, { level: 4 }).find((p) => formatAlgorithm(p.moves.slice(0, 3)) === "R' BL' L"),
    foundation = base.construction.stages.filter((s) => s.to <= 3 && !['other-diamond', 'other-small', 'center'].includes(s.kind)),
    anchor = foundation.find((s) => s.kind === 'large').goal,
    templates = [parseScramble("L BL' L'"), parseScramble("U'"), parseScramble("B'")],
    actions = [...base.construction.actions.filter((a) => a.to <= 3), ...templates.map((moves, i) => ({
      template: CENTER_PRIMITIVES.findIndex((p) => p.join() === moves.join()), moves,
      from: [3, 6, 7][i], to: [6, 7, 8][i], stage: foundation.length + (i ? 1 : 0) }))],
    target = goalsFor(0, 'fc').find((g) => matchesPrimitivePattern(primitivePaint([...source, ...originalMoves], 0), g.first)),
    raw = { ...base, moves: originalMoves, target, construction: { ...base.construction, actions,
      stages: [...foundation, { kind: 'other-small', anchor, from: 3, to: 6 }, { kind: 'center', anchor, from: 6, to: 8 }],
      steps: [...base.construction.steps.filter((s) => s.to <= 3),
        { from: 3, to: 6, description: 'Make the small trap.' }, { from: 6, to: 8, description: 'Join the traps.' }] } },
    simplified = simplifyPrimitivePlan(raw);
  assert.equal(formatAlgorithm(simplified.moves), "R' BL' L' BL' L' U' B'");
  assert.deepEqual(simplified.construction.simplifications, [{ before: parseScramble('L L'), after: parseScramble("L'") }]);
  assert.equal(analyzePrimitiveCenter(source, simplified.moves, 0, simplified.target, simplified.construction, 4).allowed, true);
  assert.equal(analyzePrimitiveCenter(source, simplified.moves, 0, simplified.target, simplified.construction, 1).allowed, false);
  assert.deepEqual(stickerPositions([...source, ...simplified.moves]), stickerPositions([...source, ...originalMoves]));
  assert.equal(simplified.construction.steps.at(-1).to, simplified.moves.length);
});

test('an intact large trap can move faces without forcing an unnecessary restore before joining', () => {
  const source = parseScramble("D' R' L D' R' L' D B BL' L R BL' L' BL B' R' B' L' R' BL B U BL' D' BL' F BL'"),
    foundation = [...source, ...parseScramble("BL' L F' R")], paint = primitivePaint(foundation, 0),
    anchor = bank.formations.find((f) => f.kind === 'large' && matchesPrimitivePattern(paint, f.pattern)).pattern,
    small = findPrimitiveStage(paint, bank, 'other-small', anchor),
    smallMoves = small.actions.flatMap((a) => a.moves);
  assert.equal(formatAlgorithm(smallMoves), "U L'");
  assert.ok(!matchesPrimitivePattern(small.paint, anchor), 'the intact trap has moved from its original slots');
  assert.equal(primitiveKeep(small.paint, bank, 'center', anchor), true);
  const join = findPrimitiveStage(small.paint, bank, 'center', anchor), joinMoves = join.actions.flatMap((a) => a.moves);
  assert.equal(formatAlgorithm(joinMoves), "F L'");
  assert.ok(matchesPrimitivePattern(join.paint, join.goal.first));
  const plans = primitiveFirstCenters(foundation, 0);
  assert.ok(plans.some((p) => formatAlgorithm(p.moves) === "U L' F L'"));
  for (const plan of plans)
    assert.equal(analyzePrimitiveCenter(foundation, plan.moves, 0, plan.target, plan.construction).allowed, true);
  const broken = applyCenterPrimitive(paint, parseScramble('L')).paint;
  assert.equal(primitiveKeep(broken, bank, 'other-diamond', anchor), false, 'actually breaking the large trap is still rejected');
});

test('all one-move diamonds are considered and carried to an existing edge face', () => {
  const source = parseScramble("D' R' D L D L D' B' F R D L' F' R D' B R F' R F R BR' U' BL' BR' U' BR' R"),
    frame = parseHold('{F,BR}'), choices = primitiveDiamondChoices(primitivePaint(source, 0), bank);
  assert.deepEqual(new Set(choices.map((c) => formatAlgorithm(c.actions.flatMap((a) => a.moves), frame))), new Set(['D', 'L', "L'"]));
  const plans = primitiveFirstCenters(source, 0);
  assert.ok(plans.some((p) => formatAlgorithm(p.moves.slice(0, 3), frame) === "L F' L"));
  for (const plan of plans) {
    const proof = plan.construction, diamond = proof.stages.find((s) => s.kind === 'diamond'),
      large = proof.stages.find((s) => s.kind === 'large');
    if (diamond) {
      assert.equal(diamond.from, 0); assert.equal(diamond.to, 1, 'make an available one-move diamond before any preparation');
      assert.equal(large.policy.edgeColor, diamondConnectionColor(large.anchor, 0));
      const faces = centerEdgeFaces(stickerPositions([...source, ...plan.moves.slice(0, large.from)]), 0);
      assert.equal(large.policy.edgeFace, faces.get(large.policy.edgeColor));
    } else {
      assert.equal(proof.stages[0].kind, 'diagonal-large');
    }
    assert.equal(analyzePrimitiveCenter(source, plan.moves, 0, plan.target, proof).allowed, true);
    assert.ok(matchesPattern(colorsAt(stickerPositions([...source, ...plan.moves])), plan.target.first));
  }
  const plan = plans.find((p) => formatAlgorithm(p.moves.slice(0, 3), frame) === "L F' L"),
    bad = { ...plan.construction, stages: plan.construction.stages.map((s) => s.kind !== 'large' ? s :
      { ...s, policy: { ...s.policy, edgeFace: (s.policy.edgeFace + 1) % 8 } }) };
  assert.equal(analyzePrimitiveCenter(source, plan.moves, 0, plan.target, bad).allowed, false);
});

test('the reported blocked triangle still gets valid primitive plans without continuation search', async () => {
  const requested = [], tables = new Map([['0:fc', fcTables]]),
    result = await planFirstBlock({ scramble, colors: [0], level: 1, getTables: async (color, mode) => {
      requested.push(mode); const k = `${color}:${mode}`;
      if (!tables.has(k)) tables.set(k, prepare(color, () => {}, mode)); return tables.get(k);
    } });
  assert.ok(result.plans.length);
  assert.ok(!requested.includes('fb'));
  for (const plan of result.plans) {
    assert.equal(plan.analysis.technique, 'primitive-center'); assert.equal(plan.analysis.allowed, true);
    assert.equal(plan.score.continuation, 0);
    assert.ok(matchesPattern(colorsAt(stickerPositions([...scramble, ...plan.moves])), plan.target.first));
    assert.ok(everyMoveChangesPattern(stickerPositions(scramble), plan.moves, candidateMask(0, 'fc')));
    for (const action of plan.construction.actions) assert.ok(action.moves.length <= 3);
    if (plan.construction.preparation) assert.ok(plan.construction.preparation.after < plan.construction.preparation.before);
  }
});

// Enumerate every abstract center arrangement containing a fixed visible
// foundation. Undefined pieces never enter these states or their keys.
function arrangements(anchor) {
  const pieces = physicalGroups(), companion = new Map(pieces.filter((p) => p.length === 2).flatMap((p) => p.map((id) => [id, p.find((other) => other !== id)]))),
    edgeSlots = new Set(companion.keys()), edgePattern = anchor.filter(([slot]) => edgeSlots.has(slot)), result = [];
  for (const code of fcTables.edge.codes) {
    const paint = new Uint8Array(72), edgePositions = fcTables.edge.decode(code);
    edgePositions.forEach((p, i) => { const slot = fcTables.edge.orbit[p], source = fcTables.edgeIds[i];
      paint[slot] = 1; paint[companion.get(slot)] = solved[companion.get(source)].color + 1;
    });
    if (!matchesPrimitivePattern(paint, edgePattern)) continue;
    for (const faceCode of fcTables.face.codes) {
      const state = paint.slice(); for (const p of fcTables.face.decode(faceCode)) state[fcTables.face.orbit[p]] = 1;
      if (matchesPrimitivePattern(state, anchor)) result.push(state);
    }
  }
  return result;
}
const operators = CENTER_PRIMITIVES.map((algorithm) => {
  let p = Uint8Array.from({ length: 72 }, (_, i) => i);
  for (const move of algorithm) p = p.map((slot) => permutations[move][slot]);
  const inverse = new Uint8Array(72); p.forEach((slot, source) => { inverse[slot] = source; });
  return { algorithm, inverse, permutation: p };
});
const patternContains = (pattern, part) => part.every(([slot, color]) => pattern.some(([s, c]) => s === slot && c === color));
function audit(anchor, constraint, goal) {
  const states = arrangements(anchor).filter(constraint), seeds = states.filter(goal), queue = [...seeds],
    key = (paint) => String.fromCharCode(...paint), seen = new Set(seeds.map(key));
  for (let i = 0; i < queue.length; i++) {
    const occupied = [...queue[i].keys()].filter((slot) => queue[i][slot]);
    for (const op of operators) {
    if (!anchor.every(([slot, color]) => queue[i][op.inverse[slot]] === color + 1)) continue;
    const next = new Uint8Array(72); for (const slot of occupied) next[op.permutation[slot]] = queue[i][slot];
    if (!constraint(next)) continue;
    const k = key(next); if (!seen.has(k)) { seen.add(k); queue.push(next); }
    }
  }
  assert.ok(seeds.length); assert.equal(seen.size, states.length);
  return states.length;
}
test('primitive triggers cover every state around a fixed diamond or large trap', () => {
  const visible = (f) => f.pattern.every(([slot, color]) => solved[slot].color === color),
    diamond = bank.formations.find((f) => f.kind === 'diamond' && visible(f)).pattern,
    large = bank.formations.find((f) => f.kind === 'large' && visible(f)).pattern,
    largeSlots = new Set(large.map(([slot]) => slot)),
    remaining = (kind, paint) => bank.formations.some((f) => f.kind === kind &&
      !f.pattern.some(([slot]) => largeSlots.has(slot)) && matchesPrimitivePattern(paint, f.pattern)),
    center = (paint) => goalsFor(0, 'fc').some((g) => matchesPrimitivePattern(paint, g.first));
  assert.equal(audit(diamond, () => true, (paint) => bank.formations.some((f) => f.kind === 'large' &&
    patternContains(f.pattern, diamond) && matchesPrimitivePattern(paint, f.pattern))), 6050);
  assert.equal(audit(large, () => true, center), 550);
  assert.equal(audit(large, (paint) => remaining('diamond', paint), center), 190);
  assert.equal(audit(large, (paint) => remaining('small', paint), center), 10);
});
test('primitive construction replays for other colors and an already completed center', () => {
  for (const color of [1, 4, 7]) {
    const plan = primitiveFirstCenter(scramble, color);
    assert.equal(analyzePrimitiveCenter(scramble, plan.moves, color, plan.target, plan.construction).allowed, true);
    assert.ok(matchesPattern(colorsAt(stickerPositions([...scramble, ...plan.moves])), plan.target.first));
  }
  const ready = primitiveFirstCenter([], 0); assert.deepEqual(ready.moves, []);
  assert.equal(analyzePrimitiveCenter([], [], 0, ready.target, ready.construction).allowed, true);
});
