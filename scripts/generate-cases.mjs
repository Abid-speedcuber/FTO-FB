import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  caseCatalogDefinitions,
  partialTarget,
  partialKey,
  stepPartial,
  applyPartial,
  mirrorAlgorithm,
  inverseAlgorithm,
  algorithmText,
} from "../src/model/cases.js";
import { casePairKey, caseMirror, statePattern, solutionHold } from "../src/model/case-symmetry.js";
import { formatHold } from "../src/view-notation.js";
import { parseScramble } from "../src/model/fto.js";
const root = new URL("../public/cases/", import.meta.url);
export function shorterDistances(target, maxDepth = 3, goals = [target]) {
  const seen = new Map();
  let level = [];
  for (const goal of goals) {
    const state = partialTarget(goal),
      key = partialKey(state);
    if (!seen.has(key)) {
      seen.set(key, 0);
      level.push(state);
    }
  }
  for (let depth = 1; depth <= maxDepth; depth++) {
    const next = [];
    for (const state of level)
      for (let m = 0; m < 16; m++) {
        const moved = stepPartial(state, m),
          key = partialKey(moved);
        if (!seen.has(key)) {
          seen.set(key, depth);
          next.push(moved);
        }
      }
    level = next;
  }
  return seen;
}
// Two solutions are equivalent only when connected by adjacent swaps that
// leave the defined partial state unchanged at the point of each swap.
export function commutingKey(state, algorithm) {
  const encode = (path) => path.map((move) => move.toString(16)).join("");
  const seen = new Set([encode(algorithm)]), queue = [algorithm];
  for (let n = 0; n < queue.length; n++) {
    const path = queue[n];
    let prefix = state;
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i], b = path[i + 1];
      if (a !== b && partialKey(stepPartial(stepPartial(prefix, a), b)) ===
          partialKey(stepPartial(stepPartial(prefix, b), a))) {
        const swapped = [...path];
        [swapped[i], swapped[i + 1]] = [b, a];
        const key = encode(swapped);
        if (!seen.has(key)) { seen.add(key); queue.push(swapped); }
      }
      prefix = stepPartial(prefix, a);
    }
  }
  return [...seen].sort()[0];
}

export function preserveCaseEdits(previous, generated) {
  const existing = new Map(
    previous.map((c, i) => [c.id, { name: c.name, index: i }]),
  );
  return generated
    .map((c, i) => ({
      ...c,
      name: existing.get(c.id)?.name ?? "",
      order: existing.get(c.id)?.index ?? previous.length + i,
    }))
    .sort((a, b) => a.order - b.order)
    .map(({ order, ...c }) => c);
}

export function goalFrontiers(definition, maxDepth = 2) {
  const layers = [], initial = definition.goals.map((goal, index) => ({ state: partialTarget(goal), path: [], goal: index }));
  let level = initial;
  for (let depth = 0; depth <= maxDepth; depth++) {
    const map = new Map(), next = [];
    for (const node of level) {
      const key = partialKey(node.state);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push({ path: node.path, goal: node.goal });
      if (depth === maxDepth) continue;
      for (let move = 0; move < 16; move++) {
        if (node.path.length && node.path.at(-1) >> 1 === move >> 1) continue;
        next.push({ state: stepPartial(node.state, move), path: [...node.path, move], goal: node.goal });
      }
    }
    layers.push(map); level = next;
  }
  return layers;
}

export function allOptimalSolutions(state, definition, depth, frontiers, preferred = null, kind = null) {
  const leftDepth = Math.floor(depth / 2), rightDepth = depth - leftDepth, found = new Map();
  function visit(current, path) {
    if (path.length === leftDepth) {
      for (const join of frontiers[rightDepth].get(partialKey(current)) ?? []) {
        if (kind && definition.goalKinds[join.goal] !== kind) continue;
        const suffix = inverseAlgorithm(join.path);
        if (path.length && suffix.length && path.at(-1) >> 1 === suffix[0] >> 1) continue;
        const algorithm = [...path, ...suffix], text = algorithmText(algorithm);
        if (!found.has(text)) found.set(text, { algorithm, goal: join.goal });
      }
      return;
    }
    for (let move = 0; move < 16; move++) {
      if (path.length && path.at(-1) >> 1 === move >> 1) continue;
      visit(stepPartial(current, move), [...path, move]);
    }
  }
  visit(state, []);
  const ordered = [...found.values()];
  if (preferred) ordered.sort((a, b) => (algorithmText(b.algorithm) === preferred) - (algorithmText(a.algorithm) === preferred));
  const represented = new Set();
  return ordered.flatMap(({ algorithm, goal }) => {
    const equivalence = commutingKey(state, algorithm);
    if (represented.has(equivalence)) return [];
    represented.add(equivalence);
    return [{ algorithm: algorithmText(algorithm), goal, kind: definition.goalKinds[goal],
      hold: formatHold(solutionHold(definition.goals[goal], algorithm, definition.center ? "center" : "arrow")) }];
  });
}

export function generateCases(definition, maxDepth = 4) {
  const primaryGoals = definition.goals.filter((_, i) => definition.pseudo || definition.goalKinds[i] === "primary"),
    flippedGoals = definition.pseudo ? [] : definition.goals.filter((_, i) => definition.goalKinds[i] === "flipped"),
    start = partialTarget(definition.target), shorter = shorterDistances(definition.target, maxDepth - 1, primaryGoals),
    flippedDistances = shorterDistances(definition.target, maxDepth - 1, flippedGoals),
    mirror = caseMirror(definition), pairCache = new Map(), frontiers = goalFrontiers(definition), byDepth = {};
  const pairKey = (state) => {
    const key = partialKey(state);
    if (!pairCache.has(key)) pairCache.set(key, casePairKey(state, definition, mirror));
    return pairCache.get(key);
  };
  const represented = new Set([pairKey(start)]);
  let level = [{ state: start, path: [] }];
  for (let depth = 1; depth <= maxDepth; depth++) {
    const next = [], records = [];
    for (const node of level) for (const move of depth === 1 ? definition.firstMoves : Array.from({ length: 16 }, (_, i) => i)) {
      if (node.path.length && node.path.at(-1) >> 1 === move >> 1) continue;
      const state = stepPartial(node.state, move);
      if ((shorter.get(partialKey(state)) ?? Infinity) < depth) continue;
      const key = pairKey(state);
      if (represented.has(key)) continue;
      represented.add(key);
      const path = [...node.path, move], sequence = path.map((m) => m.toString(16)).join("");
      next.push({ state, path });
      const solutions = allOptimalSolutions(state, definition, depth, frontiers, algorithmText(inverseAlgorithm(path)), definition.pseudo ? null : "primary");
      if (!solutions.length) throw new Error("Case has no optimal solution");
      if (flippedGoals.length) {
        const flippedDepth = Math.min(depth, flippedDistances.get(partialKey(state)) ?? depth);
        solutions.push(...allOptimalSolutions(state, definition, flippedDepth, frontiers, null, "flipped"));
      }
      records.push({ id: `${depth}-${sequence}`, name: "", state: statePattern(state), solutions });
    }
    byDepth[depth] = records; level = next;
  }
  return { byDepth, shorter };
}

export function preserveOrbitEdits(previous, generated, definition) {
  const mirror = caseMirror(definition), old = new Map();
  previous.forEach((record, index) => {
    const state = record.state ? partialTarget(record.state) : applyPartial(partialTarget(definition.target),
      inverseAlgorithm(parseScramble(record.solutions?.[0]?.algorithm ?? record.solutions?.[0] ?? record.solution)));
    const key = casePairKey(state, definition, mirror);
    if (!old.has(key)) old.set(key, { id: record.id, index, names: [] });
    const item = old.get(key);
    if (record.name && !item.names.includes(record.name)) item.names.push(record.name);
  });
  return generated.map((record, index) => {
    const prior = old.get(casePairKey(partialTarget(record.state), definition, mirror));
    return { ...record, id: prior?.id ?? record.id, name: prior?.names.join(" / ") ?? "",
      order: prior?.index ?? previous.length + index };
  }).sort((a, b) => a.order - b.order).map(({ order, ...record }) => record);
}

export async function generateCatalog(selectedModes = null) {
  let existing = {};
  if (selectedModes) {
    try { existing = JSON.parse(await readFile(new URL("manifest.json", root), "utf8")); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  const definitions = caseCatalogDefinitions(), manifest = { version: 4, pageSize: 20,
    goal: "ordinary lists rank fixed-triplet orientation and include shorter flipped alternatives; pseudo lists rank either orientation", modes: selectedModes ? existing.modes ?? {} : {} };
  if (selectedModes?.some((mode) => !definitions[mode])) throw new Error("Unknown case category");
  for (const [mode, definition] of Object.entries(definitions)) {
    if (selectedModes && !selectedModes.includes(mode)) continue;
    const { byDepth } = generateCases(definition);
    await mkdir(new URL(mode + "/", root), { recursive: true });
    const counts = {};
    for (let depth = 1; depth <= 4; depth++) {
      const url = new URL(`${mode}/${depth}.json`, root);
      let previous = [];
      try { previous = JSON.parse(await readFile(url, "utf8")); } catch (error) {
        if (error.code !== "ENOENT") throw error;
        // Carry existing names/order into a newly introduced pseudo list.
        if (definition.pseudo) previous = JSON.parse(await readFile(new URL(`${definition.baseMode}/${depth}.json`, root), "utf8"));
      }
      const records = preserveOrbitEdits(previous, byDepth[depth], definition);
      await writeFile(url, "[\n" + records.map((record) => "  " + JSON.stringify(record)).join(",\n") + "\n]\n");
      counts[depth] = records.length;
    }
    manifest.modes[mode] = { target: definition.target, goals: definition.goals, goalKinds: definition.goalKinds, mirrors: true,
      baseMode: definition.baseMode, pseudo: definition.pseudo,
      ...(!definition.pseudo && definition.displayTarget ? { displayTarget: definition.displayTarget } : {}),
      center: !!definition.center,
      firstMoves: algorithmText(definition.firstMoves), counts, completionGoals: definition.goals.length };
    console.log(mode, counts);
  }
  manifest.revision = createHash("sha256").update(JSON.stringify(manifest)).digest("hex").slice(0, 12);
  await writeFile(new URL("manifest.json", root), JSON.stringify(manifest, null, 2) + "\n");
}
if (process.argv[1] && new URL(process.argv[1], "file://").href === import.meta.url) await generateCatalog();
