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
  assert.equal(manifest.version, 3);
  for (const [mode, definition] of Object.entries(definitions)) {
    const mask = new Set(definition.target.map(([slot]) => slot));
    const pieces = physicalGroups().filter((piece) => piece.some((slot) => mask.has(slot)));
    assert.equal(pieces.length, mode === "fc+1" ? 9 : 6);
    assert.ok(pieces.every((piece) => piece.every((slot) => mask.has(slot))));
    assert.equal(definition.target.length, mode === "arrow" ? 11 : mode === "fc+1" ? 15 : 9);
    assert.equal(definition.goals.length, mode === "arrow" ? 24 : mode === "fc+1" ? 72 : 12);
    assert.equal(manifest.modes[mode].mirrors, true);
  }
  assert.deepEqual(definitions.center.firstMoves, parseScramble("R"));
  assert.equal(manifest.modes.center.mirrorFirst, true);
  const arrow = new Map(definitions.arrow.target);
  assert.equal(arrow.get(35), 6); // Flipped orange corner at the pictured front tip.
  assert.equal(arrow.get(25), 1); assert.equal(arrow.get(14), 2);
});

test("rotation and piece-role mirror symmetries commute with actual turns and preserve goals", () => {
  for (const [mode, definition] of Object.entries(definitions)) {
    const state = applyPartial(partialTarget(definition.target), parseScramble("R U B' L")), mirror = caseMirror(definition);
    const goalKeys = new Set(definition.goals.map((goal) => partialKey(partialTarget(goal))));
    assert.equal(partialKey(mirror(mirror(state))), partialKey(state));
    for (const goal of definition.goals) assert.ok(goalKeys.has(partialKey(mirror(partialTarget(goal)))));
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
    const shorter = shorterDistances(definition.target, 3, definition.goals), seen = new Set(), mirror = caseMirror(definition);
    for (let depth = 1; depth <= 4; depth++) {
      const records = catalog[mode][depth];
      assert.equal(records.length, manifest.modes[mode].counts[depth]);
      for (const entry of records) {
        assert.equal(typeof entry.name, "string");
        const state = partialTarget(entry.state), key = casePairKey(state, definition, mirror), equivalent = new Set();
        assert.ok(!seen.has(key), `duplicate ${mode} ${entry.id}`); seen.add(key);
        assert.ok((shorter.get(partialKey(state)) ?? Infinity) >= depth);
        assert.ok(entry.solutions.length);
        for (const solution of entry.solutions) {
          const algorithm = parseScramble(solution.algorithm), goal = definition.goals[solution.goal];
          assert.equal(algorithm.length, depth);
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

test("all shortest alternatives to any face match independent forward enumeration", () => {
  for (const [mode, definition] of Object.entries(definitions)) for (let depth = 1; depth <= 4; depth++) {
    const records = catalog[mode][depth], samples = depth <= 2 ? records : [records[0], records.at(-1),
      records.reduce((best, entry) => entry.solutions.length > best.solutions.length ? entry : best)];
    for (const entry of samples) {
      const state = partialTarget(entry.state);
      assert.deepEqual(new Set(entry.solutions.map((solution) => commutingKey(state, parseScramble(solution.algorithm)))),
        independentSolutions(state, definition.goals, depth), `${mode} ${entry.id}`);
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

test("shorter completions and commuting-only alternatives remain excluded", () => {
  const definition = definitions.arrow, state = applyPartial(partialTarget(definition.target), parseScramble("U F'")),
    shorter = shorterDistances(definition.target, 3, definition.goals), mirror = caseMirror(definition);
  assert.equal(shorter.get(partialKey(state)), 1);
  const key = casePairKey(state, definition, mirror);
  assert.ok(!catalog.arrow[2].some((entry) => casePairKey(partialTarget(entry.state), definition, mirror) === key));
  const start = applyPartial(partialTarget(definition.target), inverseAlgorithm(parseScramble("B' F' R'")));
  assert.equal(commutingKey(start, parseScramble("B' F' R'")), commutingKey(start, parseScramble("F' B' R'")));
});
