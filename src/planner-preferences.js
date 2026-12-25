export const PLANNER_LEVELS = [1, 6, 9, 11, 15];
export function nearestPlannerLevel(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 1;
  return PLANNER_LEVELS.reduce((nearest, level) => Math.abs(level - number) < Math.abs(nearest - number) ? level : nearest);
}
