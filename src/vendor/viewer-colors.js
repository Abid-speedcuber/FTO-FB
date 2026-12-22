import * as THREE from "three";

export const UNDEFINED_COLOR = "#242830";
export const OUTLINE_COLOR = "#000000";

export function stickerPaletteIndex(sticker, selection, appearance) {
  if (!selection || selection.has(sticker.id)) return sticker.color;
  return sticker.color + (!appearance || appearance.trivial.has(sticker.id) ? 8 : 16);
}

export function stickerTint(color, brightness) {
  return new THREE.Color(UNDEFINED_COLOR).lerp(new THREE.Color(color), Math.max(0, Math.min(1, brightness)));
}
