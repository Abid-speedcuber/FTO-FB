import { physicalGroups, orbits, permutations } from './fto.js';
import { partialTarget, partialKey } from './cases.js';
import { preparePartial, searchProjections, projectionDistances } from './search.js';

const centerSlots = new Set(physicalGroups().filter((piece) => piece.length === 1).flat());
const tableCache = new Map(), pairCache = new Map();
const pick = (items, random) => items[Math.floor(random() * items.length)];
const pairCode = (a, b) => Math.min(a, b) * 12 + Math.max(a, b);

function pairGraph(orbit) {
  const key = orbit.join(',');
  if (pairCache.has(key)) return pairCache.get(key);
  const local = new Map(orbit.map((slot, i) => [slot, i])), states = [], index = new Map();
  for (let a = 0; a < orbit.length; a++) for (let b = a + 1; b < orbit.length; b++) {
    index.set(pairCode(a, b), states.length); states.push([a, b]);
  }
  const transitions = Uint32Array.from(states.flatMap(([a, b]) => permutations.map((p) =>
    index.get(pairCode(local.get(p[orbit[a]]), local.get(p[orbit[b]]))))));
  const graph = { orbit, states, size: states.length, transitions,
    coordinate: (slots) => index.get(pairCode(local.get(slots[0]), local.get(slots[1]))) };
  pairCache.set(key, graph); return graph;
}

function tupleDistances(graphs, goals) {
  const encode = (state) => state.reduce((value, coordinate, i) => value * graphs[i].size + coordinate, 0),
    size = graphs.reduce((size, graph) => size * graph.size, 1), distance = new Uint8Array(size),
    queue = new Uint32Array(size);
  distance.fill(255);
  let end = 0;
  for (const goal of goals) {
    const code = encode(goal);
    if (distance[code] === 255) { queue[end++] = code; distance[code] = 0; }
  }
  for (let head = 0; head < end; head++) {
    const code = queue[head], state = new Uint32Array(graphs.length);
    let remaining = code;
    for (let i = graphs.length - 1; i >= 0; i--) { state[i] = remaining % graphs[i].size; remaining = Math.floor(remaining / graphs[i].size); }
    for (let move = 0; move < 16; move++) {
      let next = 0;
      for (let i = 0; i < graphs.length; i++) next = next * graphs[i].size + graphs[i].transitions[state[i] * 16 + move];
      if (distance[next] === 255) { distance[next] = distance[code] + 1; queue[end++] = next; }
    }
  }
  return distance;
}

export function physicalScrambleTables(source) {
  const key = partialKey(partialTarget(source));
  if (tableCache.has(key)) return tableCache.get(key);
  const core = preparePartial(source, [source]), pairs = [];
  const centers = source.filter(([slot]) => centerSlots.has(slot));
  for (const color of new Set(centers.map(([, color]) => color))) {
    const intended = centers.filter(([, paint]) => paint === color).map(([slot]) => slot);
    if (intended.length !== 1) continue; // All three first-center pieces are intended.
    const face = Math.floor(intended[0] / 9),
      slots = [...centerSlots].filter((slot) => Math.floor(slot / 9) === face && !intended.includes(slot)),
      orbit = orbits.find((orbit) => orbit.includes(intended[0]));
    if (slots.length !== 2 || slots.some((slot) => !orbit.includes(slot))) throw new Error('Invalid physical starting formation.');
    pairs.push({ color, slots, intended: intended[0], graph: pairGraph(orbit) });
  }
  const graphs = [...core.graphs, ...pairs.map((pair) => pair.graph)],
    goal = [...core.coordinates(partialTarget(source)), ...pairs.map((pair) => pair.graph.coordinate(pair.slots))],
    triples = [];
  for (let i = 0; i < core.graphs.length; i++) {
    const companions = pairs.flatMap((pair, j) => pair.graph.orbit === core.graphs[i].orbit ? [core.graphs.length + j] : []);
    if (companions.length === 2) triples.push([i, ...companions]);
  }
  const tables = { source, core, pairs, graphs, goal, triples };
  tableCache.set(key, tables); return tables;
}

function caseGoals(tables, state) {
  const occupied = new Set([...centerSlots].filter((slot) => state[slot])),
    core = tables.core.coordinates(state), goals = [];
  if (core.some((value) => value === undefined)) throw new Error('The physical case does not match its starting pieces.');
  function visit(index, coordinates) {
    if (index === tables.pairs.length) { goals.push([...core, ...coordinates]); return; }
    const pair = tables.pairs[index], intended = pair.graph.orbit.find((slot) => state[slot] === pair.color + 1),
      face = Math.floor(intended / 9);
    for (let coordinate = 0; coordinate < pair.graph.states.length; coordinate++) {
      const slots = pair.graph.states[coordinate].map((slot) => pair.graph.orbit[slot]);
      if (Math.floor(slots[0] / 9) !== Math.floor(slots[1] / 9) || Math.floor(slots[0] / 9) === face ||
          slots.some((slot) => occupied.has(slot))) continue;
      slots.forEach((slot) => occupied.add(slot));
      visit(index + 1, [...coordinates, coordinate]);
      slots.forEach((slot) => occupied.delete(slot));
    }
  }
  visit(0, []); return goals;
}

function caseBound(tables, goals) {
  const { graphs } = tables, pruning = [];
  for (let j = 0; j < graphs.length; j++) {
    pruning.push({ indices: [j], distance: projectionDistances(graphs[j], null, goals.map((goal) => goal[j])) });
    for (let i = 0; i < j; i++) pruning.push({ indices: [i, j],
      distance: projectionDistances(graphs[i], graphs[j], goals.map((goal) => goal[i] * graphs[j].size + goal[j])) });
  }
  for (const indices of tables.triples) pruning.push({ indices,
    distance: tupleDistances(indices.map((i) => graphs[i]), goals.map((goal) => indices.map((i) => goal[i]))) });
  return (state) => {
    let best = 0;
    for (const { indices, distance } of pruning) {
      let index = 0;
      for (const i of indices) index = index * graphs[i].size + state[i];
      best = Math.max(best, distance[index]);
    }
    return best;
  };
}

const commute = permutations.map((a) => permutations.map((b) => a.every((slot, i) => a[b[i]] === b[slot])));
export function simplifyPhysicalScramble(sequence) {
  const result = [];
  for (const move of sequence) {
    let index = result.length;
    while (index && result[index - 1] >> 1 !== move >> 1 && commute[result[index - 1]][move]) index--;
    if (index && result[index - 1] >> 1 === move >> 1) {
      const previous = result[index - 1], power = ((previous % 2 ? 2 : 1) + (move % 2 ? 2 : 1)) % 3;
      if (power) result[index - 1] = (move >> 1) * 2 + (power === 2 ? 1 : 0);
      else result.splice(index - 1, 1);
    } else result.push(move);
  }
  return result;
}

// Walk from the starting formation, then search for the requested case with
// any valid paired placement of the unwanted centers. Their coordinates are
// separate from the intended centers even when the paint colors are identical.
export function generatePhysicalScramble(source, state, { random = Math.random, minLength = 9,
  attempts = 200, timeLimitMs = 100, maxNodes = 150000, maxDepth = 12 } = {}) {
  const tables = physicalScrambleTables(source), goals = caseGoals(tables, state);
  if (!goals.length) throw new Error('No paired-center placement is possible for this case.');
  const completed = new Set(goals.map((goal) => goal.join(','))), bound = caseBound(tables, goals);
  const usefulFirstMove = (move) => tables.graphs.some((graph, i) =>
    graph.transitions[tables.goal[i] * 16 + move] !== tables.goal[i]);
  for (let attempt = 0; attempt < attempts; attempt++) {
    const walk = [], length = 5 + Math.floor(random() * 3);
    for (let i = 0; i < length; i++) {
      const choices = Array.from({ length: 16 }, (_, m) => m).filter((m) =>
        i ? m >> 1 !== walk.at(-1) >> 1 : usefulFirstMove(m));
      walk.push(pick(choices, random));
    }
    const start = [...tables.goal];
    for (const move of walk) for (let i = 0; i < tables.graphs.length; i++)
      start[i] = tables.graphs[i].transitions[start[i] * 16 + move];
    let connector;
    try {
      searchProjections({ start, graphs: tables.graphs, bound,
        goal: (coordinates) => completed.has(coordinates.join(',')) ? [true] : [] }, {
        firstSolution: true, initialLastFace: walk.at(-1) >> 1,
        minDepth: Math.max(0, minLength - walk.length), maxDepth, maxNodes, timeLimitMs,
        onSolution: ({ moves }) => { connector = moves; },
      });
    } catch (error) {
      if (error.code === 'SEARCH_TIMEOUT' || error.message === 'Search node limit reached') continue;
      throw error;
    }
    if (!connector) continue;
    const moves = simplifyPhysicalScramble([...walk, ...connector]);
    if (moves.length < minLength || !usefulFirstMove(moves[0])) continue;
    const targetPairs = tables.pairs.map(({ slots }) => moves.reduce((positions, move) => positions.map((slot) => permutations[move][slot]), slots));
    return { moves, source, pairs: tables.pairs.map(({ color, slots, intended }) => ({ color, slots, intended })),
      targetPairs, attempts: attempt + 1 };
  }
  throw new Error('Could not prepare a long physical scramble. Please try again.');
}
