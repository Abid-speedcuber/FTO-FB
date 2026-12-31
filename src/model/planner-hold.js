import { FACES, turnPermutations } from './fto.js';
import { FRAMES, DEFAULT_CIF_FRAME } from '../vendor/orientation.js';
import { formatHold, moveNamesForFrame, parseHold, turnName } from '../view-notation.js';

const frames = [DEFAULT_CIF_FRAME, ...FRAMES.filter((frame) => frame !== DEFAULT_CIF_FRAME && frame.notation === 'CIF'),
  ...FRAMES.filter((frame) => frame.notation === 'EIF')];
const rotationCost = 1.35;
// A clean R/U run waives the EIF preference penalty for that grip's segment.
const eifPenalty = 0.85;
const rightHandRunLength = 4;
const isRightTurn = (label) => label === 'R' || label === 'U';
const normalLabel = (frame, face) => FACES[frame.normals.findIndex((normal) =>
  normal.every((value, i) => value === FACES[face].normal[i]))].name;
const centerSlot = (target, color) => target?.firstCenter?.find(([, paint]) => paint === color)?.[0];
const isInsertion = (description) => /insert.*(?:small trap|triple)|join.*(?:first center|arrow block)/i.test(description);

function eifRunBounds(labels) {
  let firstEnd = Infinity, lastStart = -1;
  for (let start = 0; start + rightHandRunLength <= labels.length; start++) {
    const end = start + rightHandRunLength, run = labels.slice(start, end);
    if (!run.every(isRightTurn) || !run.includes('R') || !run.includes('U')) continue;
    firstEnd = Math.min(firstEnd, end);
    lastStart = start;
  }
  return { firstEnd, lastStart };
}

export function recommendHold({ moves, target, color, steps = [], openingEnd = moves.length, trapReady = openingEnd }) {
  if (!moves.length && !target?.firstCenter) return null;
  const slot = centerSlot(target, color);
  const endFace = slot == null ? null : Math.floor(slot / 9);
  const blockFaces = [];
  let blockSlot = slot;
  for (let i = moves.length - 1; i >= 0 && slot != null; i--) {
    blockSlot = turnPermutations[moves[i] ^ 1][blockSlot];
    blockFaces[i] = Math.floor(blockSlot / 9);
  }
  const cuts = [...new Set(steps.map((step) => step.to))]
    .filter((cut) => cut > 0 && cut < moves.length && cut <= openingEnd);
  const permissions = moves.map((_, index) => index === 0 ||
    steps.some((step) => index >= step.from && index < step.to && isInsertion(step.description)));
  const buildEnd = steps.find(({ from, description }) => from >= trapReady &&
    /make the small trap with/i.test(description))?.to ?? openingEnd;
  const openingFace = blockFaces[openingEnd] ?? endFace;
  const mapped = frames.map((frame) => {
    const names = moveNamesForFrame(frame);
    const turns = moves.map((move) => turnName(move, names).replace("'", ''));
    const wrongWide = [0];
    for (const turn of turns) wrongWide.push(wrongWide.at(-1) + Number(turn.endsWith('w') && turn !== 'Rw'));
    const labels = turns.map((turn) => turn.replace(/w$/, ''));
    return { frame, labels, wrongWide, trapTurns: labels.slice(trapReady, openingEnd) };
  });
  const frontTrigger = openingFace != null && steps.some(({ description }) => /small trap diag|entangled triangles/i.test(description)) &&
    mapped.some(({ frame, trapTurns }) => trapTurns.length >= 4 && trapTurns.every(isRightTurn) &&
      normalLabel(frame, openingFace) === 'F');
  const entries = mapped.map(({ frame, labels, wrongWide }) => {
    const buildTurns = labels.slice(trapReady, buildEnd);
    const leftTrigger = buildTurns.length >= 3 && buildTurns.includes('U') &&
      buildTurns.filter((label) => label === 'L').length >= 2 &&
      buildTurns.every((label) => label === 'L' || label === 'U');
    const cost = [0];
    labels.forEach((label, index) => {
      let effort;
      if (frame.notation === 'EIF') {
        effort = label === 'R' || label === 'U' || label === 'L' ? 0 :
          label === 'F' ? 0.3 : index === 0 ? 0.5 : 1.35;
      } else {
        effort = label === 'R' || label === 'U' ? 0 : label === 'L' ? 0.22 :
          label === 'B' ? 0.42 : label === 'F' ? 0.46 : permissions[index] ? 0.62 : 1.25;
      }
      if (leftTrigger && label === 'L' && index >= trapReady && index < buildEnd) effort += 0.55;
      if (frame.notation === 'CIF' && label === 'BL' && index >= trapReady && blockFaces[index] != null &&
        normalLabel(frame, blockFaces[index]) === 'BL') effort = 0.2;
      if (frontTrigger && index >= trapReady && index < openingEnd && !isRightTurn(label)) effort += 0.3;
      cost.push(cost.at(-1) + effort);
    });
    const aligned = endFace == null || normalLabel(frame, endFace) === 'BL';
    const run = frame.notation === 'EIF' ? eifRunBounds(labels) : null;
    return {
      frame, aligned,
      prefixCost: (end) => wrongWide[end] ? Infinity : cost[end] + (run && end < run.firstEnd ? eifPenalty : 0),
      suffixCost: (start) => wrongWide.at(-1) !== wrongWide[start] ? Infinity :
        cost.at(-1) - cost[start] + (run && start > run.lastStart ? eifPenalty : 0) +
        (aligned ? 0 : rotationCost),
    };
  });
  let best;
  function consider(first, second, cut, cost) {
    if (Number.isFinite(cost) && (!best || cost < best.cost - 1e-9)) best = { first, second, cut, cost };
  }
  for (const entry of entries) consider(entry, entry, null, entry.suffixCost(0));
  for (const cut of cuts) {
    // The best prefix and suffix are independent. If they use the same hold,
    // the candidate without a regrip has already been considered.
    const first = entries.reduce((best, entry) => entry.prefixCost(cut) < best.prefixCost(cut) ? entry : best);
    const tail = (entry) => entry.suffixCost(cut);
    const second = entries.reduce((best, entry) => tail(entry) < tail(best) ? entry : best);
    if (first !== second) consider(first, second, cut, first.prefixCost(cut) + rotationCost + tail(second));
  }
  if (!best) return null;
  return { start: formatHold(best.first.frame),
    regrip: best.cut == null ? null : { at: best.cut, hold: formatHold(best.second.frame) },
    finish: best.second.aligned ? null : formatHold(entries.find((entry) => entry.aligned).frame), cost: best.cost };
}

export function recommendedFrame(hold, index) {
  if (!hold) return null;
  const offset = hold.offset ?? 0;
  if (index < offset) return recommendedFrame(hold.prefix, index);
  index -= offset;
  return parseHold(hold.regrip && index >= hold.regrip.at ? hold.regrip.hold : hold.start);
}

const planHolds = new WeakMap();
export function holdForPlan(plan) {
  const saved = planHolds.get(plan);
  if (saved && saved.moves === plan.moves && saved.steps === plan.steps && saved.target === plan.target) return saved.hold;
  const openingEnd = (plan.startMoves ?? plan.moves).length;
  const hold = recommendHold({ ...plan, openingEnd, trapReady: plan.construction?.largeEnd ?? openingEnd });
  planHolds.set(plan, { moves: plan.moves, steps: plan.steps, target: plan.target, hold });
  return hold;
}

export function solutionTimeline(moves, hold) {
  const actions = [];
  let frame = recommendedFrame(hold, 0);
  moves.forEach((move, at) => {
    const next = recommendedFrame(hold, at);
    if (at && next && frame && next !== frame) actions.push({ at, from: frame, to: next });
    actions.push({ at, move, frame: next });
    frame = next;
  });
  if (hold?.finish && moves.length) actions.push({ at: moves.length, from: frame, to: parseHold(hold.finish) });
  return actions;
}
