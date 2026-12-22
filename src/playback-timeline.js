export function seekTiming(from, to, stepDuration = 450, quick = false) {
  if (!quick || from === to) return Math.abs(to - from) * stepDuration;
  const fromAngle = angularPosition(from), toAngle = angularPosition(to), distance = Math.abs(toAngle - fromAngle),
    tailDistance = Math.min(distance, 1.25), fastDistance = distance - tailDistance,
    // Short jumps need readable early turns too; reserve the 6x cruise for
    // longer jumps, blending smoothly between three and four moves.
    cruiseSpeed = 2 + 4 * Math.max(0, Math.min(1, distance - 3)),
    moveDuration = stepDuration / cruiseSpeed, fastDuration = fastDistance * moveDuration,
    lastDistance = Math.min(distance, 1), transitionDistance = tailDistance - lastDistance,
    transitionDuration = 2 * transitionDistance / (1 / moveDuration + 1 / stepDuration),
    lastDuration = lastDistance * stepDuration / 0.75;
  return { from, to, fromAngle, toAngle, fastDistance, moveDuration, fastDuration, stepDuration,
    lastDistance, transitionDistance, transitionDuration, lastDuration,
    duration: fastDuration + transitionDuration + lastDuration };
}

export function angularPosition(cursor) {
  const index = Math.floor(cursor), p = cursor - index;
  return index + p * p * (3 - 2 * p);
}

export function seekCursor(timing, elapsed) {
  if (elapsed >= timing.duration) return timing.to;
  let distance;
  if (elapsed < timing.fastDuration) distance = elapsed / timing.moveDuration;
  else if (elapsed < timing.fastDuration + timing.transitionDuration) {
    const u = (elapsed - timing.fastDuration) / timing.transitionDuration;
    distance = timing.fastDistance + timing.transitionDuration * (u / timing.moveDuration +
      (1 / timing.stepDuration - 1 / timing.moveDuration) * (u ** 3 - u ** 4 / 2));
  } else {
    const u = Math.max(0, (elapsed - timing.fastDuration - timing.transitionDuration) / timing.lastDuration);
    distance = timing.fastDistance + timing.transitionDistance + timing.lastDuration / timing.stepDuration * (u - u ** 4 / 4);
  }
  const angle = Math.max(Math.min(timing.fromAngle, timing.toAngle), Math.min(Math.max(timing.fromAngle, timing.toAngle),
      timing.fromAngle + Math.sign(timing.toAngle - timing.fromAngle) * distance)),
    index = Math.floor(angle), p = Math.max(0, Math.min(1, angle - index));
  // Undo the renderer's per-turn smoothstep: the whole seek supplies the speed
  // curve. Keep its usual progress representation so pausing/resuming is exact.
  return index + (p === 0 || p === 1 ? p : 0.5 - Math.sin(Math.asin(1 - 2 * p) / 3));
}

export function completedTurn(cursor) {
  const index = Math.floor(cursor + 1e-9) - 1;
  return index < 0 ? null : index;
}

export function highlightedTurn(cursor, from, to) {
  if (cursor === to || from === to) return completedTurn(cursor);
  return to < from ? Math.max(0, Math.ceil(cursor) - 1) : Math.floor(cursor);
}
