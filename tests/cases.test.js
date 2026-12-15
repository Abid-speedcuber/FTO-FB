import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { caseDefinitions, partialTarget, partialKey, stepPartial, applyPartial,
  inverseAlgorithm, mirrorAlgorithm, algorithmText, casePlayback } from "../src/model/cases.js";
import { parseScramble, moves, physicalGroups, solved, slotKey, FACES } from "../src/model/fto.js";
import { caseOrbit, casePairKey, caseMirror, transformCase, rotatedCaseMoves,
  solutionHold, statePattern } from "../src/model/case-symmetry.js";
import { casePresentation } from "../src/case-catalog.js";
import { formatAlgorithm, formatHold, parseHold } from "../src/view-notation.js";
import { snappedViewRotation } from "../src/vendor/orientation.js";
import { shorterDistances, commutingKey, preserveOrbitEdits } from "../scripts/generate-cases.mjs";
const definitions = caseDefinitions();
const manifest = JSON.parse(await readFile(new URL("../public/cases/manifest.json", import.meta.url), "utf8"));
const catalog = {};
for (const mode of Object.keys(definitions)) {
  catalog[mode] = {};
  for (let depth = 1; depth <= 4; depth++) catalog[mode][depth] = JSON.parse(await readFile(
    new URL(`../public/cases/${mode}/${depth}.json`, import.meta.url), "utf8"));
}

test("case seeds retain the requested physical pieces and all categories now have mirrors", () => {
  assert.equal(manifest.version, 4);
  for (const [mode, definition] of Object.entries(definitions)) {
    const mask = new Set(definition.target.map(([slot]) => slot));
    const pieces = physicalGroups().filter((piece) => piece.some((slot) => mask.has(slot)));
    assert.equal(pieces.length, mode === "fc+1" ? 9 : 6);
    assert.ok(pieces.every((piece) => piece.every((slot) => mask.has(slot))));
    assert.equal(definition.target.length, mode === "arrow" ? 11 : mode === "fc+1" ? 15 : 9);
    assert.equal(definition.goals.length, mode === "arrow" ? 24 : mode === "fc+1" ? 72 : 12);
    assert.equal(definition.goalKinds.filter((kind) => kind === "primary").length,
      mode === "arrow" ? 12 : mode === "fc+1" ? 36 : 12);
    assert.deepEqual(manifest.modes[mode].goalKinds, definition.goalKinds);
    if (mode !== "center") {
      const centers = new Set(physicalGroups().filter((piece) => piece.length === 1).flat()),
        corners = new Set(physicalGroups().filter((piece) => piece.length === 4).flat());
      definition.goals.forEach((goal, i) => {
        const front = Math.floor(goal.find(([slot, color]) => centers.has(slot) && color === 0)[0] / 9),
          frontCorner = goal.find(([slot]) => corners.has(slot) && Math.floor(slot / 9) === front)[1];
        assert.equal(frontCorner, definition.goalKinds[i] === "primary" ? 6 : 0);
      });
    }
    assert.equal(manifest.modes[mode].mirrors, true);
  }
  assert.deepEqual(definitions.center.firstMoves, parseScramble("R"));
  const arrow = new Map(definitions.arrow.target);
  assert.equal(arrow.get(35), 6); // Flipped orange corner at the pictured front tip.
  assert.equal(arrow.get(25), 1); assert.equal(arrow.get(14), 2);
});

test("rotation and piece-role mirror symmetries commute with actual turns and preserve goals", () => {
  for (const [mode, definition] of Object.entries(definitions)) {
    const state = applyPartial(partialTarget(definition.target), parseScramble("R U B' L")), mirror = caseMirror(definition);
    const goalKeys = new Set(definition.goals.map((goal) => partialKey(partialTarget(goal)))),
      goalKinds = new Map(definition.goals.map((goal, i) => [partialKey(partialTarget(goal)), definition.goalKinds[i]]));
    assert.equal(partialKey(mirror(mirror(state))), partialKey(state));
    for (const goal of definition.goals) {
      const key = partialKey(partialTarget(goal)), reflected = partialKey(mirror(partialTarget(goal)));
      assert.ok(goalKeys.has(reflected));
      assert.equal(goalKinds.get(reflected), goalKinds.get(key), "mirrors preserve ordinary versus flipped goals");
    }
    for (let move = 0; move < 16; move++) {
      assert.equal(partialKey(mirror(stepPartial(state, move))),
        partialKey(stepPartial(mirror(state), mirrorAlgorithm([move])[0])));
      for (let rotation = 0; rotation < 24; rotation++)
        assert.equal(partialKey(transformCase(stepPartial(state, move), rotation)),
          partialKey(stepPartial(transformCase(state, rotation), rotatedCaseMoves[rotation][move])));
    }
    if (mode === "center") {
      assert.equal(caseOrbit(state, true), caseOrbit(transformCase(state, 0, 1), true));
    }
  }
});

test("catalog has no rotated/mirrored duplicates and every alternative solves its explicit case optimally", () => {
  let otherFace = 0, nonDefaultHold = 0;
  for (const [mode, definition] of Object.entries(definitions)) {
    const primaryGoals = definition.goals.filter((_, i) => definition.goalKinds[i] === "primary"),
      flippedGoals = definition.goals.filter((_, i) => definition.goalKinds[i] === "flipped"),
      shorter = shorterDistances(definition.target, 3, primaryGoals),
      flipped = shorterDistances(definition.target, 3, flippedGoals), seen = new Set(), mirror = caseMirror(definition);
    for (let depth = 1; depth <= 4; depth++) {
      const records = catalog[mode][depth];
      assert.equal(records.length, manifest.modes[mode].counts[depth]);
      for (const entry of records) {
        assert.equal(typeof entry.name, "string");
        const state = partialTarget(entry.state), key = casePairKey(state, definition, mirror), equivalent = new Set();
        assert.ok(!seen.has(key), `duplicate ${mode} ${entry.id}`); seen.add(key);
        assert.ok((shorter.get(partialKey(state)) ?? Infinity) >= depth);
        assert.ok(entry.solutions.length);
        assert.equal(entry.solutions[0].kind, "primary");
        if ((flipped.get(partialKey(state)) ?? Infinity) <= depth)
          assert.ok(entry.solutions.some((solution) => solution.kind === "flipped"));
        for (const solution of entry.solutions) {
          const algorithm = parseScramble(solution.algorithm), goal = definition.goals[solution.goal];
          assert.equal(solution.kind, definition.goalKinds[solution.goal]);
          assert.equal(algorithm.length, solution.kind === "primary" ? depth : Math.min(depth, flipped.get(partialKey(state)) ?? depth));
          assert.equal(partialKey(applyPartial(state, algorithm)), partialKey(partialTarget(goal)));
          const equivalence = commutingKey(state, algorithm);
          assert.ok(!equivalent.has(equivalence)); equivalent.add(equivalence);
          const hold = solutionHold(goal, algorithm, mode);
          assert.equal(solution.hold, formatHold(hold));
          assert.equal(parseHold(solution.hold), hold);
          if (solution.hold !== "{U,F}") nonDefaultHold++;
          if (Math.floor(goal.find(([, color]) => color === 0)[0] / 9) !== 3) otherFace++;
          if (mode === "center") {
            const last = formatAlgorithm(algorithm, hold).split(" ").at(-1);
            assert.equal(last, moves[algorithm.at(-1)].dir > 0 ? "L" : "R'");
          }
        }
        if (mode === "center") assert.ok(entry.solutions[0].algorithm.endsWith("R'") ||
          moves[parseScramble(entry.solutions[0].algorithm).at(-1)].dir < 0);
      }
    }
  }
  assert.ok(otherFace > 0 && nonDefaultHold > 0, "any-face completions need distinct holds");
});

function independentSolutions(state, goals, depth) {
  const targetKeys = new Set(goals.map((goal) => partialKey(partialTarget(goal)))), found = new Set();
  function visit(current, path) {
    if (path.length === depth) {
      if (targetKeys.has(partialKey(current))) found.add(commutingKey(state, path));
      return;
    }
    for (let move = 0; move < 16; move++) {
      if (path.length && path.at(-1) >> 1 === move >> 1) continue;
      visit(stepPartial(current, move), [...path, move]);
    }
  }
  visit(state, []); return found;
}

test("ordinary shortest solutions and equal-or-shorter flipped alternatives match independent forward enumeration", () => {
  for (const [mode, definition] of Object.entries(definitions)) for (let depth = 1; depth <= 4; depth++) {
    const records = catalog[mode][depth], samples = depth <= 2 ? records : [records[0], records.at(-1),
      records.reduce((best, entry) => entry.solutions.length > best.solutions.length ? entry : best),
      records.find((entry) => entry.solutions.some((s) => parseScramble(s.algorithm).length < depth))].filter(Boolean);
    for (const entry of samples) for (const kind of ["primary", "flipped"]) {
      const goals = definition.goals.filter((_, i) => definition.goalKinds[i] === kind);
      if (!goals.length) continue;
      const state = partialTarget(entry.state);
      let expected;
      for (let n = kind === "primary" ? depth : 0; n <= depth; n++) {
        expected = independentSolutions(state, goals, n);
        if (expected.size) break;
      }
      assert.deepEqual(new Set(entry.solutions.filter((s) => s.kind === kind)
        .map((solution) => commutingKey(state, parseScramble(solution.algorithm)))), expected, `${mode} ${entry.id} ${kind}`);
    }
  }
});

test("Arrow and FC+1 holds put the completed triplet at the top of the front face", () => {
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100), pieces = physicalGroups();
  for (const mode of ["arrow", "fc+1"]) for (const entry of catalog[mode][3].slice(0, 20)) {
    for (const mirrored of [false, true]) for (const solution of casePresentation(entry, manifest.modes[mode], mode, mirrored).solutions) {
      const paint = new Map(solution.goal), corner = pieces.find((piece) => piece.length === 4 && piece.every((slot) => paint.has(slot))),
        tip = solved[corner[0]].vertices.find((point) => point.some((value) => Math.abs(value) === 3)),
        front = FACES.find((face) => face.name === solution.hold.front);
      const q = snappedViewRotation(solution.hold).invert();
      camera.position.set(0, 0, 9).applyQuaternion(q); camera.quaternion.copy(q); camera.updateMatrixWorld();
      const tipY = new THREE.Vector3(...tip).multiplyScalar(2 / 3).project(camera).y;
      const vertices = front.normal.map((sign, axis) => [0, 1, 2].map((i) => axis === i ? 3 * sign : 0));
      for (const vertex of vertices) assert.ok(tipY >= new THREE.Vector3(...vertex).multiplyScalar(2 / 3).project(camera).y - 1e-8);
    }
  }
});

test("mirror presentations and animation frames keep the same case across alternatives", () => {
  const slots = new Map(solved.map((sticker) => [slotKey(sticker.vertices), sticker.id]));
  for (const [mode, definition] of Object.entries(definitions)) for (const entry of [catalog[mode][4][0], catalog[mode][4].at(-1)])
    for (const mirrored of [false, true]) {
      const presentation = casePresentation(entry, manifest.modes[mode], mode, mirrored);
      for (const solution of presentation.solutions) {
        const { frames, mask } = casePlayback(presentation.state, solution.moves);
        const actual = (frame) => {
          const state = new Uint8Array(72);
          for (const sticker of frame) if (mask.has(sticker.id)) state[slots.get(slotKey(sticker.vertices))] = sticker.color + 1;
          return partialKey(state);
        };
        assert.equal(actual(frames[0]), partialKey(partialTarget(presentation.state)));
        assert.equal(actual(frames.at(-1)), partialKey(partialTarget(solution.goal)));
      }
    }
});

test("center pair counts agree with an independent all-move orbit BFS", () => {
  const definition = definitions.center, mirror = caseMirror(definition), start = partialTarget(definition.target),
    seen = new Set([casePairKey(start, definition, mirror)]), counts = [];
  let level = [start];
  for (let depth = 1; depth <= 4; depth++) {
    const next = [];
    for (const state of level) for (let move = 0; move < 16; move++) {
      const moved = stepPartial(state, move), key = casePairKey(moved, definition, mirror);
      if (seen.has(key)) continue;
      seen.add(key); next.push(moved);
    }
    counts.push(next.length); level = next;
  }
  assert.deepEqual(counts, [1, 9, 82, 556]);
  assert.deepEqual(counts, [1, 2, 3, 4].map((depth) => catalog.center[depth].length));
  assert.equal(level.filter((state) => caseOrbit(state, true) === caseOrbit(mirror(state), true)).length, 7);
});

test("regeneration merges rotated names while retaining edited file order", () => {
  const definition = definitions.arrow, [a, b] = catalog.arrow[2],
    rotated = { ...a, id: "old-first", name: "Recognizable", state: statePattern(transformCase(partialTarget(a.state), 5)) },
    previous = [rotated, { ...b, name: "Other" }, { ...a, name: "Alias" }];
  const merged = preserveOrbitEdits(previous, [b, a], definition);
  assert.deepEqual(merged.map((entry) => entry.id), ["old-first", b.id]);
  assert.deepEqual(merged.map((entry) => entry.name), ["Recognizable / Alias", "Other"]);
});

test("shorter flipped completions stay on ordinary-depth cards; commuting-only alternatives remain excluded", () => {
  const definition = definitions.arrow, state = applyPartial(partialTarget(definition.target), parseScramble("U F'")),
    shorter = shorterDistances(definition.target, 3, definition.goals), mirror = caseMirror(definition);
  assert.equal(shorter.get(partialKey(state)), 1);
  const key = casePairKey(state, definition, mirror);
  const entry = catalog.arrow[2].find((entry) => casePairKey(partialTarget(entry.state), definition, mirror) === key);
  assert.ok(entry, "the ordinary two-mover must survive a one-move flipped finish");
  assert.ok(entry.solutions.some((solution) => solution.kind === "primary" && parseScramble(solution.algorithm).length === 2));
  assert.ok(entry.solutions.some((solution) => solution.kind === "flipped" && parseScramble(solution.algorithm).length === 1));
  const start = applyPartial(partialTarget(definition.target), inverseAlgorithm(parseScramble("B' F' R'")));
  assert.equal(commutingKey(start, parseScramble("B' F' R'")), commutingKey(start, parseScramble("F' B' R'")));
});
