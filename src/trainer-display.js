import { readSession, writeSession } from './session.js';

export const TRAINER_DISPLAY_KEY = 'fto-trainer-display';
export function normalizeTrainerDisplay(value) {
  return { hideScramble: value?.hideScramble === true, hideHowTo: value?.hideHowTo === true };
}
export const readTrainerDisplay = () => normalizeTrainerDisplay(readSession(TRAINER_DISPLAY_KEY));
export const saveTrainerDisplay = (value) => writeSession(TRAINER_DISPLAY_KEY, normalizeTrainerDisplay(value));
