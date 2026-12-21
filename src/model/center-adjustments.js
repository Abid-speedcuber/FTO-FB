import { permutations, physicalGroups } from "./fto.js";

const centerSlots = new Set(physicalGroups().filter((group) => group.length === 1).flat());

// Track the block-facing side of edges/corners and every defined center.
// Companion stickers can change side faces during a face adjustment, but a
// colored triplet center crossing faces is a real transfer, including at the back.
export function leadingFaceAdjustments(pattern, algorithm, color = 0) {
  let positions = pattern.filter(([slot, paint]) => paint === color || centerSlots.has(slot)).map(([slot]) => slot), count = 0;
  for (const move of algorithm) {
    const next = positions.map((slot) => permutations[move][slot]);
    if (next.every((slot, i) => slot === positions[i]) ||
        next.some((slot, i) => Math.floor(slot / 9) !== Math.floor(positions[i] / 9))) break;
    count++;
    positions = next;
  }
  return count;
}
