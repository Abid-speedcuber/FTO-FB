import { readSession, writeSession } from "./session.js";

export const STICKER_BRIGHTNESS_KEY = "fto-solver-sticker-brightness";
export const DEFAULT_STICKER_BRIGHTNESS = { trivial: 100, nonTrivial: 0 };
export function normalizeStickerBrightness(value) {
  return Object.fromEntries(Object.entries(DEFAULT_STICKER_BRIGHTNESS).map(([key, fallback]) =>
    [key, Number.isFinite(value?.[key]) ? Math.round(Math.max(0, Math.min(100, value[key]))) : fallback]));
}
export const readStickerBrightness = () => normalizeStickerBrightness(readSession(STICKER_BRIGHTNESS_KEY));
export const saveStickerBrightness = (value) => writeSession(STICKER_BRIGHTNESS_KEY, normalizeStickerBrightness(value));
