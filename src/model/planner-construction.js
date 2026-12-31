import { colorsAt, stickerPositions, permutations } from './fto.js';
import { plannerBank, detectFormations, matchesPattern, formationName, plannerTrace, centerEdgeFaces, largeTargetsExistingEdge, diamondConnectionColor, edgeFirstMeetingFace } from './planner-formations.js';
import { conjoinedDiamonds, crescentFinishes, crescentSetupAllowed } from './planner-crescent.js';
import { diagonalLargeOptions } from './planner-diagonal.js';
import { smallTrapOptions } from './planner-small-trap.js';

const ids = (f) => f.identity.split(':')[1].split(',').map(Number);
const contains = (a, b) => ids(b).every((id) => ids(a).includes(id));
const separate = (a, b) => ids(a).every((id) => !ids(b).includes(id));
const has = (state, f) => state.formations.some((other) => other.identity === f.identity && (!f.links || other.links === f.links));
function stateAt(scramble, bank) {
  const positions = stickerPositions(scramble), paint = colorsAt(positions);
  return { positions, paint, formations: detectFormations(paint, positions, bank), moves: [] };
}
function turn(state, move, bank) {
  const positions = state.positions.map((slot) => permutations[move][slot]), paint = colorsAt(positions);
  return { positions, paint, formations: detectFormations(paint, positions, bank), moves: [...state.moves, move] };
}

// Breadth first, stopping at the first successful depth. There is deliberately
// no final-block/triple heuristic: only the current visible subgoal matters.
function nearest(start, bank, match, keep, maximum, limit = 4, minimum = 0) {
  let frontier = [start]; const seen = new Set([String.fromCharCode(...start.positions)]);
  for (let depth = 0; depth <= maximum; depth++) {
    const found = frontier.flatMap((state) => match(state).map((value) => ({ state, value })));
    if (found.length && depth >= minimum) return found.slice(0, limit);
    if (depth === maximum) break;
    const next = [];
    for (const state of frontier) for (let move = 0; move < 16; move++) {
      if (state.moves.length && (state.moves.at(-1) >> 1) === (move >> 1)) continue;
      const child = turn(state, move, bank), key = String.fromCharCode(...child.positions);
      if (seen.has(key) || !keep.every((f) => has(child, f))) continue;
      seen.add(key); next.push(child);
    }
    frontier = next;
  }
  return [];
}
const step = (from, to, description) => from === to ? [] : [{ from, to, description }];
const shortest = (options, limit = 8) => {
  const minimum = Math.min(...options.map((o) => o.state.moves.length));
  return options.filter((o) => o.state.moves.length === minimum).slice(0, limit);
};

function trapOptions(start, bank, kind, keep, maximum, reserved = null, {
  totalBudget = maximum, edgeDestination = false, keepAlternatives = false,
} = {}) {
  const disjoint = (f) => keep.every((k) => k.identity === reserved?.identity || separate(f, k)),
    built = start.formations.filter((f) => f.kind === kind && disjoint(f) && (!reserved || contains(f, reserved)));
  if (built.length) return built.slice(0, 4).map((formation) => ({ state: start, formation, steps: [] }));
  const visible = start.formations.filter((f) => f.kind === 'diamond' && disjoint(f) && (!reserved || f.identity === reserved.identity));
  const matchDiamond = (state) => state.formations.filter((f) => f.kind === 'diamond' && disjoint(f));
  let diamonds = visible.length ? visible.map((value) => ({ state: start, value })) : reserved ? [] :
    nearest(start, bank, matchDiamond, keep, Math.min(1, maximum), Infinity);
  if (!diamonds.length && !reserved && maximum > 1) diamonds = nearest(start, bank, matchDiamond, keep, maximum);
  const options = [];
  for (const diamond of diamonds) {
    const remaining = totalBudget - (diamond.state.moves.length - start.moves.length);
    if (remaining < 0) continue;
    const edgeFaces = edgeDestination ? centerEdgeFaces(diamond.state.positions, bank.color) : null,
      found = nearest(diamond.state, bank,
      (state) => state.formations.filter((f) => f.kind === kind && contains(f, diamond.value) && disjoint(f) &&
        (!edgeFaces || largeTargetsExistingEdge(edgeFaces, diamond.value.pattern, f.pattern, bank.color))),
      [...keep, diamond.value], Math.min(maximum, remaining));
    for (const { state, value } of found) options.push({ state, formation: value, diamond: diamond.value, diamondEnd: diamond.state.moves.length,
      steps: [...step(start.moves.length, diamond.state.moves.length, `Form the ${formationName(diamond.value)}.`),
        ...step(diamond.state.moves.length, state.moves.length, `Add the remaining ${kind === 'large' ? 'edge' : 'triangle'} to the ${formationName(diamond.value)} to make the ${formationName(value)}.`)] });
  }
  return keepAlternatives ? options : shortest(options);
}

function meetingFaceTraps(initial, bank) {
  const diamonds = initial.formations.filter((f) => f.kind === 'diamond');
  if (!diamonds.length) return [];
  const edgeFaces = centerEdgeFaces(initial.positions, bank.color);
  const pairs = diamonds.map((diamond) => ({
    diamond, pieces: ids(diamond), side: diamondConnectionColor(diamond.pattern, bank.color),
  }));
  const options = [];
  const offset = initial.moves.length;
  for (let first = 0; first < 16; first++) {
    const setup = turn(initial, first, bank);
    const parked = centerEdgeFaces(setup.positions, bank.color);
    const waiting = pairs.filter(({ side, pieces }) => parked.get(side) !== edgeFaces.get(side) &&
      pieces.every((id) => initial.positions[id] === setup.positions[id])).map(({ diamond }) => diamond);
    if (!waiting.length) continue;
    for (let second = 0; second < 16; second++) {
      if ((first >> 1) === (second >> 1)) continue;
      const state = turn(setup, second, bank);
      for (const formation of state.formations.filter((f) => f.kind === 'large' && !has(setup, f))) {
        const diamond = waiting.find((d) => edgeFirstMeetingFace(initial, setup, state, d, formation, bank.color));
        if (!diamond) continue;
        const staged = step(offset, offset + 1, 'Park the loose edge on a face the diamond can reach.');
        const entry = { state, formation, diamond, diamondEnd: offset, meetingFace: true,
          steps: [...staged, ...step(offset + 1, offset + 2, `Insert the ${formationName(diamond)} to make the ${formationName(formation)}.`)] };
        options.push(entry);
        if (offset) continue;
        for (const triple of setup.formations.filter((f) => f.kind === 'triple' && !has(initial, f) && separate(f, formation))) {
          const park = step(0, 1, `Park the loose edge and form the ${formationName(triple)}.`);
          const insert = `Insert the ${formationName(diamond)} while keeping the triple intact.`;
          if (has(state, triple)) {
            options.push({ ...entry, anchor: triple, setupTriple: true, steps: [...park, ...step(1, 2, insert)] });
            continue;
          }
          for (let move = 0; move < 16; move++) {
            if ((move >> 1) === (first >> 1) || (move >> 1) === (second >> 1)) continue;
            const perm = permutations[move];
            if (ids(formation).some((id) => perm[setup.positions[id]] !== setup.positions[id])) continue;
            if (!ids(triple).some((id) => perm[setup.positions[id]] !== setup.positions[id])) continue;
            const clear = turn(setup, move, bank);
            if (!has(clear, triple)) continue;
            const inserted = turn(clear, second, bank);
            if (!has(inserted, triple) || !has(inserted, formation)) continue;
            options.push({ ...entry, state: inserted, anchor: triple, setupTriple: true,
              meetingSetup: { gap: 1, move }, steps: [
                ...park, ...step(1, 2, `Move the ${formationName(triple)} clear of the insertion.`), ...step(2, 3, insert),
              ] });
          }
        }
      }
    }
  }
  return options;
}

function diagonals(start, bank, keep) {
  const options = [];
  for (const diag of diagonalLargeOptions(start.paint, bank)) {
    if (start.moves.length && (start.moves.at(-1) >> 1) === (diag.moves[0] >> 1)) continue;
    let state = start;
    for (const move of diag.moves) {
      state = turn(state, move, bank);
      if (!keep.every((f) => has(state, f))) break;
    }
    if (state.moves.length !== start.moves.length + diag.moves.length || !keep.every((f) => has(state, f))) continue;
    const formation = state.formations.find((f) => f.key === diag.goal.key);
    if (!formation || keep.some((f) => !separate(f, formation))) continue;
    const begin = start.moves.length, triggerFrom = begin + Number(diag.setup != null);
    options.push({ state, formation, diag: { kind: diag.kind, from: begin },
      steps: [...step(begin, triggerFrom, `Adjust the face to set up ${diag.kind}.`),
        ...step(triggerFrom, state.moves.length, `Use the ${diag.kind} trigger to make the ${formationName(formation)}.`)] });
  }
  return options;
}

// A setup must leave every physical piece of the planned trap completely
// untouched and produce a new diamond immediately or on the next committed
// turn. It cannot choose a different trap route to manufacture that benefit.
export function forwardInsertions(scramble, baseline, largeIdentity, color, keep = []) {
  const bank = plannerBank(color), initial = stateAt(scramble, bank), options = [], largeIds = ids({ identity: largeIdentity });
  let ordinary = initial;
  for (const move of baseline) ordinary = turn(ordinary, move, bank);
  let before = initial;
  for (let gap = 0; gap < baseline.length; gap++) {
    if (gap > 0) for (let move = 0; move < 16; move++) {
      if ((before.moves.at(-1) >> 1) === (move >> 1) || (baseline[gap] >> 1) === (move >> 1) ||
        !largeIds.every((id) => permutations[move][before.positions[id]] === before.positions[id])) continue;
      const inserted = turn(before, move, bank);
      if (!keep.every((f) => has(inserted, f))) continue;
      const following = [inserted]; let after = inserted;
      for (const rest of baseline.slice(gap)) { after = turn(after, rest, bank); following.push(after); }
      if (!following.every((s) => keep.every((f) => has(s, f)))) continue;
      for (const diamond of after.formations.filter((f) => f.kind === 'diamond' &&
        separate(f, { identity: largeIdentity }) && !has(ordinary, f))) {
        const appears = following.findIndex((s) => has(s, diamond));
        if (appears < 0 || appears > 1 || !following.slice(appears).every((s) => has(s, diamond))) continue;
        options.push({ state: after, diamond, gap, move, formedAt: gap + 1 + appears,
          formation: after.formations.find((f) => f.identity === largeIdentity) });
      }
    }
    before = turn(before, baseline[gap], bank);
  }
  return options;
}

export function visibleSetup(scramble, prefix, inserted, protectedIds, color, remaining = []) {
  const bank = plannerBank(color), before = stateAt([...scramble, ...prefix], bank);
  let after = before;
  for (const move of inserted) {
    if (![...protectedIds].every((id) => permutations[move][after.positions[id]] === after.positions[id])) return null;
    after = turn(after, move, bank);
  }
  const progress = after.formations.filter((f) => ['diamond', 'half-triple', 'small', 'triple'].includes(f.kind) &&
    ids(f).every((id) => !protectedIds.has(id)) && !has(before, f));
  for (const move of remaining) {
    after = turn(after, move, bank);
    for (let i = progress.length - 1; i >= 0; i--) if (!has(after, progress[i])) progress.splice(i, 1);
    if (!progress.length) break;
  }
  return progress[0] ?? null;
}

function insertionSteps(primary, insertion) {
  return primary.steps.flatMap((s) => {
    if (s.to <= insertion.gap) return [s];
    if (s.from > insertion.gap) return [{ ...s, from: s.from + 1, to: s.to + 1 }];
    return [...step(s.from, insertion.gap, `Begin the ${formationName(primary.formation)}.`),
      { from: insertion.gap, to: insertion.gap + 1,
        description: insertion.formedAt === insertion.gap + 1
          ? `Make the ${formationName(insertion.diamond)} without moving any pieces of the planned ${primary.formation.kind} trap.`
          : `Set up the ${formationName(insertion.diamond)} to join on the next planned move, without moving any ${primary.formation.kind}-trap pieces.` },
      ...step(insertion.gap + 1, s.to + 1, s.description)];
  });
}

export function obviousConstructions(scramble, color, profile, emit) {
  const bank = plannerBank(color), initial = stateAt(scramble, bank), maximum = Math.min(3, profile.maxSegment, profile.maxTrapMoves),
    primary = trapOptions(initial, bank, 'large', [], maximum, null, { edgeDestination: profile.level === 1 }),
    contexts = primary.map((p) => ({ ...p }));
  const meeting = meetingFaceTraps(initial, bank);
  contexts.push(...meeting, ...diagonals(initial, bank, []));
  if (profile.level > 1 && !initial.formations.some((f) => f.kind === 'large'))
    for (const p of trapOptions(initial, bank, 'small', [], maximum)) contexts.push(p);
  // Keeping an existing full triple is an explicit plan, rather than picking
  // a peculiar trap route because a hidden search knows its future triple.
  for (const anchor of initial.formations.filter((f) => ['triple', 'small'].includes(f.kind))) {
    for (const p of [...trapOptions(initial, bank, 'large', [anchor], maximum), ...diagonals(initial, bank, [anchor])])
      contexts.push({ ...p, anchor });
  }
  for (let move = 0; move < 16; move++) {
    const state = turn(initial, move, bank);
    const triples = state.formations.filter((f) => f.kind === 'triple' && !has(initial, f));
    if (!triples.length) continue;
    const meetings = meetingFaceTraps(state, bank);
    for (const triple of triples) {
      const intactMeetings = meetings.filter((p) => separate(p.formation, triple) &&
        plannerTrace(scramble, p.state.moves, color).slice(1).every((s) => has(s, triple)));
      for (const p of [...trapOptions(state, bank, 'large', [triple], maximum, null, { edgeDestination: profile.level === 1 }),
        ...intactMeetings, ...diagonals(state, bank, [triple])]) {
        contexts.push({ ...p, anchor: triple, tripleFirstEnd: 1, oneMoveTriple: true,
          steps: [...step(0, 1, `Form the ${formationName(triple)}.`), ...p.steps] });
      }
    }
  }
  if (profile.buildTriple) for (const half of initial.formations.filter((f) => f.kind === 'half-triple')) {
    const triples = nearest(initial, bank, (state) => state.formations.filter((f) =>
      f.kind === 'triple' && contains(f, half)), [half], maximum, 2);
    for (const { state, value: triple } of triples) {
      if (!state.moves.length) continue;
      for (const p of trapOptions(state, bank, 'large', [triple], maximum)) contexts.push({ ...p, anchor: triple,
        tripleFirstEnd: state.moves.length, halfTripleIdentity: half.identity,
        steps: [...step(0, state.moves.length, `Complete the visible ${formationName(half)} into the ${formationName(triple)}.`), ...p.steps] });
    }
  }
  if (profile.reserveDiamond) for (const diamond of initial.formations.filter((f) => f.kind === 'diamond' &&
    !initial.formations.some((small) => small.kind === 'small' && contains(small, f))))
    for (const p of trapOptions(initial, bank, 'large', [diamond], maximum))
      contexts.push({ ...p, deferred: diamond });

  const emitJoined = (p, secondary, mode, gate, stages, maxLength = Infinity) => {
    const primitiveArrow = mode === 'pseudo-arrow' && ['existing-triple', 'one-move-triple'].includes(gate);
    const keep = [p.formation, secondary.formation], joins = nearest(secondary.state, bank,
      (state) => {
        const parts = keep.map((part) => state.formations.find((f) => f.identity === part.identity));
        return bank.starts.filter((s) => s.mode === mode && matchesPattern(state.paint, s.target.first) &&
          parts.every((part) => part?.pattern.every(([slot, color]) =>
            s.target.first.some(([targetSlot, targetColor]) => targetSlot === slot && targetColor === color))));
      }, keep, primitiveArrow ? 4 : maximum, 2);
    let shortest = Infinity;
    for (const { state, value } of joins) {
      if (state.moves.length > maxLength) continue;
      shortest = Math.min(shortest, state.moves.length);
      const smallFirst = p.formation.kind === 'small';
      const joinFrom = secondary.state.moves.length;
      const joinLabel = `Join the ${formationName(p.formation)} and ${formationName(secondary.formation)} into the ${mode === 'fc' ? 'first center' : 'arrow block'}.`;
      const joinSteps = primitiveArrow && state.moves.length - joinFrom > profile.maxSegment
        ? state.moves.slice(joinFrom).map((_, index, turns) => ({ from: joinFrom + index, to: joinFrom + index + 1,
          description: index === turns.length - 1 ? joinLabel : 'Align the large trap and triple while keeping both intact.' }))
        : step(joinFrom, state.moves.length, joinLabel);
      const steps = [...p.steps, ...stages, ...joinSteps];
      emit({ ...value, color, moves: state.moves, source: 'obvious-construction', construction: {
        kind: 'obvious', baseline: p.baseline ?? p.state.moves,
        primaryKind: p.formation.kind, primaryEnd: p.state.moves.length, secondaryIdentity: secondary.formation.identity,
        diamondIdentity: p.diamond?.identity, diamondEnd: p.diamondEnd ?? 0,
        tripleFirstEnd: p.tripleFirstEnd, halfTripleIdentity: p.halfTripleIdentity,
        meetingSetup: p.meetingSetup,
        diag: p.diag,
        smallPattern: secondary.smallPattern,
        preservedFormation: p.anchor?.identity ?? p.deferred?.identity ?? null,
        largeIdentity: smallFirst ? secondary.formation.identity : p.formation.identity,
        largeEnd: smallFirst ? secondary.state.moves.length : p.state.moves.length,
        partnerIdentity: smallFirst ? p.formation.identity : secondary.formation.identity, gate,
        partnerBuiltAt: smallFirst ? p.state.moves.length : secondary.state.moves.length,
        deferredDiamond: p.deferred?.identity ?? null, insertion: p.insertion ?? null, steps,
      } });
    }
    return shortest;
  };
  for (const p of contexts) {
    if (p.anchor?.kind === 'small') {
      emitJoined(p, { state: p.state, formation: p.state.formations.find((f) => f.identity === p.anchor.identity) }, 'fc', 'existing-small', []);
      continue;
    }
    if (!p.anchor) {
      const otherKind = p.formation.kind === 'large' ? 'small' : 'large',
        existingLarge = otherKind === 'small' && !p.state.moves.length,
        // A one-turn diamond can lead into a separate two-turn small trap.
        // Compare the resulting joins before choosing between those traps.
        otherTraps = (state, keep, reserved) => trapOptions(state, bank, otherKind, keep, maximum, reserved,
          { totalBudget: maximum + Number(existingLarge), keepAlternatives: existingLarge }),
        baselineOthers = trapOptions(p.state, bank, otherKind, [p.formation], maximum),
        baselineCost = Math.min(...baselineOthers.map((other) => other.state.moves.length - p.state.moves.length));
      const variants = [p, ...(!p.deferred && !p.meetingFace && !p.diag ? forwardInsertions(scramble, p.state.moves, p.formation.identity, color).slice(0, 8)
        .map((insertion) => ({ ...p, state: insertion.state, formation: insertion.formation, baseline: p.state.moves,
          progress: insertion.diamond, insertion: { gap: insertion.gap, move: insertion.move, diamond: insertion.diamond.identity, formedAt: insertion.formedAt },
          steps: insertionSteps(p, insertion) })) : [])];
      let ordinaryLength = Infinity;
      for (const variant of variants) {
        const reserved = variant.deferred ?? variant.progress, keep = [variant.formation, ...(reserved ? [reserved] : [])];
        for (const other of otherTraps(variant.state, keep, reserved)) {
          const remainingCost = other.state.moves.length - variant.state.moves.length;
          if (variant.insertion && remainingCost >= baselineCost) continue;
          const improved = variant.insertion ? { ...variant, insertion: { ...variant.insertion,
            benefit: { trap: otherKind, before: Number.isFinite(baselineCost) ? baselineCost : null, after: remainingCost } } } : variant;
          // A saved diamond is a future small-trap subgoal, not a license to
          // pick a primary route that secretly solves both traps together.
          if (variant.deferred && other.state.moves.length === variant.state.moves.length) continue;
          const stages = other.steps.map((s, i) => variant.deferred && i === 0 ? { ...s,
            description: `Use the saved ${formationName(variant.deferred)} now: ${s.description}` } : s);
          const length = emitJoined(improved, other, 'fc', variant.deferred ? 'saved-diamond' : 'obvious-trap', stages);
          ordinaryLength = Math.min(ordinaryLength, length);
        }
      }
      if (otherKind === 'small' && !p.deferred) {
        const from = p.state.moves.length;
        const budget = Math.min(6, ordinaryLength - from + 1);
        for (const recipe of smallTrapOptions(p.state.paint, color, budget)) {
          if (from && (p.state.moves.at(-1) >> 1) === (recipe.moves[0] >> 1)) continue;
          let state = p.state;
          for (const move of recipe.moves) {
            state = turn(state, move, bank);
            if (!has(state, p.formation)) break;
          }
          if (!has(state, p.formation) || state.moves.length !== from + recipe.moves.length) continue;
          const formation = state.formations.find((f) => f.key === recipe.goal.key && separate(f, p.formation));
          if (!formation) continue;
          const to = state.moves.length;
          const setupEnd = from + recipe.setupCount;
          emitJoined(p, { state, formation, smallPattern: { from, to, label: recipe.label } }, 'fc', 'pattern-small',
            [...step(from, setupEnd, `Set up ${recipe.label}.`),
              ...step(setupEnd, to, `Make the small trap with ${recipe.label}.`)], ordinaryLength + 1);
        }
      }
    }
    if (p.deferred || p.formation.kind !== 'large') continue;
    const anchors = p.anchor ? [p.anchor] : profile.buildTriple ? p.state.formations.filter((f) =>
      ['triple', 'half-triple'].includes(f.kind) && separate(f, p.formation)) :
      initial.formations.filter((f) => f.kind === 'triple' && has(p.state, f) && separate(f, p.formation));
    for (const anchor of anchors) {
      const triples = nearest(p.state, bank, (state) => state.formations.filter((f) =>
        f.kind === 'triple' && contains(f, anchor) && separate(f, p.formation)), [p.formation, anchor], maximum, 2);
      for (const { state, value } of triples) emitJoined(p, { state, formation: value }, 'pseudo-arrow',
        p.oneMoveTriple ? 'one-move-triple' : p.setupTriple ? 'setup-triple' :
          anchor.kind === 'triple' && initial.formations.some((f) => f.identity === anchor.identity) ? 'existing-triple' : 'visible-half-triple',
        step(p.state.moves.length, state.moves.length, `Complete the visible ${formationName(anchor)} while preserving the ${formationName(p.formation)}.`));
    }
  }
}

export function spikesConstructions(scramble, color, profile, emit) {
  const bank = plannerBank(color), initial = stateAt(scramble, bank), maximum = Math.min(2, profile.maxTrapMoves);
  // With no existing assembly, level one follows the recognized two-chunk
  // spikes pattern rather than choosing a small trap by future search.
  if (initial.formations.some((f) => ['diamond', 'large', 'small', 'crescent', 'pacman'].includes(f.kind))) return;
  for (const largeSpikes of initial.formations.filter((f) => f.kind === 'large-spikes'))
    for (const smallSpikes of initial.formations.filter((f) => f.kind === 'small-spikes')) {
      const allIds = new Set([...ids(largeSpikes), ...ids(smallSpikes)]),
        pairs = (state) => {
          const diamonds = state.formations.filter((f) => f.kind === 'diamond' && ids(f).every((id) => allIds.has(id))), result = [];
          for (let i = 0; i < diamonds.length; i++) for (const b of diamonds.slice(i + 1))
            if (separate(diamonds[i], b) && new Set([...ids(diamonds[i]), ...ids(b)]).size === allIds.size) result.push([diamonds[i], b]);
          return result;
        },
        connected = nearest(initial, bank, pairs, [largeSpikes, smallSpikes], maximum, 32);
      for (const connection of connected) for (const first of connection.value) {
        const other = connection.value.find((f) => f !== first);
        for (const large of trapOptions(connection.state, bank, 'large', [first, other], profile.level === 1 ? 1 : maximum, first))
          for (const small of trapOptions(large.state, bank, 'small', [large.formation, other], maximum, other)) {
            const joins = nearest(small.state, bank, (state) => bank.starts.filter((s) =>
              s.mode === 'fc' && matchesPattern(state.paint, s.target.first)), [large.formation, small.formation], maximum, 2);
            for (const { state, value } of joins) {
              const steps = [...step(0, connection.state.moves.length,
                `Connect the ${formationName(largeSpikes)} and ${formationName(smallSpikes)} into the ${formationName(first)} and ${formationName(other)}.`),
              ...large.steps, ...small.steps, ...step(small.state.moves.length, state.moves.length, 'Join the large and small traps to complete the first center.')];
              emit({ ...value, color, moves: state.moves, source: 'spikes-center', construction: {
                kind: 'spikes-center', largeSpikes: largeSpikes.identity, smallSpikes: smallSpikes.identity,
                firstDiamond: first.identity, secondDiamond: other.identity, connectionEnd: connection.state.moves.length,
                largeIdentity: large.formation.identity, largeEnd: large.state.moves.length,
                smallIdentity: small.formation.identity, smallEnd: small.state.moves.length, steps,
              } });
            }
          }
      }
    }
}

export function diamondCrescents(scramble, color, profile, emit) {
  const bank = plannerBank(color), initial = stateAt(scramble, bank);
  const assembled = initial.formations.some((f) => ['crescent', 'pacman'].includes(f.kind));
  for (const pair of assembled ? [] : conjoinedDiamonds(initial.formations)) for (const chosen of pair) {
    const released = pair.find((f) => f !== chosen), thirds = initial.formations.filter((f) =>
      f.kind === 'diamond' && separate(f, chosen) && separate(f, released));
    for (const third of thirds) {
      // The two existing diamonds are the only setup commitments. In
      // particular, do not preserve their incorrectly assembled union.
      const smalls = [];
      for (let depth = 0; depth <= Math.min(3, profile.maxTrapMoves + 1); depth++)
        smalls.push(...nearest(initial, bank, (state) => state.formations.filter((f) => f.kind === 'small' &&
          contains(f, chosen) && separate(f, third)), [chosen, third], depth, 64, depth)
          .filter((s) => crescentSetupAllowed(initial.positions, s.state.moves, color, profile.maxTrapMoves)));
      for (const small of smalls) {
        // A setup ends when its small trap is made. Do not disguise extra
        // moves that influence the continuation as further trap construction.
        if (small.state.moves.length && plannerTrace(scramble, small.state.moves.slice(0, -1), color)
          .some((state) => state.formations.some((f) => f.identity === small.value.identity))) continue;
        for (const finish of crescentFinishes(small.state, color)) {
          let end = small.state; for (const move of finish.moves) end = turn(end, move, bank);
          const finalSmall = end.formations.find((f) => f.identity === small.value.identity),
            large = end.formations.find((f) => f.kind === 'large' && contains(f, third) && separate(f, small.value) &&
              ids(released).filter((id) => !ids(chosen).includes(id)).every((id) => ids(f).includes(id)));
          if (!finalSmall || !large) continue;
          const steps = [...step(0, small.state.moves.length,
            `Extend the ${formationName(chosen)} into the ${formationName(small.value)}. Keep the ${formationName(third)}; the other diamond's incorrect join can separate.`),
          { from: small.state.moves.length, to: end.moves.length,
            description: `Use the ${finish.moves.length}-move diamond–crescent trigger: connect the ${formationName(third)} to the other edge and finish the first center.` }];
          emit({ color, mode: 'fc', moves: end.moves, target: finish.target, source: 'diamond-crescent', construction: {
            kind: 'diamond-crescent', chosenDiamond: chosen.identity, releasedDiamond: released.identity, thirdDiamond: third.identity,
            smallIdentity: small.value.identity, largeIdentity: large.identity, setupEnd: small.state.moves.length, steps,
          } });
        }
      }
    }
  }
  // A complete four-piece crescent is itself a visible commitment. Build
  // its missing diamond independently; never extract a four-piece subset
  // from a larger connected pacman.
  for (const crescent of initial.formations.filter((f) => f.kind === 'crescent')) {
    const diamonds = nearest(initial, bank, (state) => state.formations.filter((f) =>
      f.kind === 'diamond' && separate(f, crescent)), [crescent], Math.min(2, profile.maxTrapMoves), 32);
    for (const diamond of diamonds) for (const finish of crescentFinishes(diamond.state, color)) {
      let end = diamond.state; for (const move of finish.moves) end = turn(end, move, bank);
      for (const small of diamond.state.formations.filter((f) => f.kind === 'small' && contains(crescent, f))) {
        if (!has(end, small)) continue;
        const large = end.formations.find((f) => f.kind === 'large' && contains(f, diamond.value) && separate(f, small) &&
          ids(crescent).filter((id) => !ids(small).includes(id)).every((id) => ids(f).includes(id)));
        if (!large) continue;
        const steps = [...step(0, diamond.state.moves.length,
          `Keep the ${formationName(crescent)} intact and make the ${formationName(diamond.value)}.`),
        { from: diamond.state.moves.length, to: end.moves.length,
          description: `Insert the ${formationName(diamond.value)} with the ${finish.moves.length}-move diamond–crescent trigger to finish the first center.` }];
        emit({ color, mode: 'fc', moves: end.moves, target: finish.target, source: 'diamond-crescent', construction: {
          kind: 'diamond-crescent', origin: 'existing-crescent', crescentIdentity: crescent.identity, crescentLinks: crescent.links,
          thirdDiamond: diamond.value.identity, smallIdentity: small.identity, largeIdentity: large.identity,
          setupEnd: diamond.state.moves.length, steps,
        } });
      }
    }
  }
}
