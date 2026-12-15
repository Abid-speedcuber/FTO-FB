import { defaultConfig, KeyboardEngine, upgradeKeyboardDefaults, upgradeEIFDefaults, validateConfig } from './vendor/keyboard-engine.js';
import { decodeKeyboardStorage } from './vendor/keyboard-storage.js';
import { migrateLiteralBindings } from './vendor/keyboard-migration.js';

export const SHARED_KEYBOARD_KEY = 'master-fto-keyboard-v2';
export function readTrainerKeyboard(storage = localStorage) {
  let config = defaultConfig(3), warning = '';
  try {
    const saved = JSON.parse(storage.getItem(SHARED_KEYBOARD_KEY) || 'null');
    const legacy = saved ? null : JSON.parse(storage.getItem('master-fto-keyboard-v1') || 'null');
    // The action dictionary is shared across sizes; expand only the 3×3
    // profile rather than cloning every large literal keyboard in the store.
    const profile = saved?.profiles?.[3], expanded = profile
      ? decodeKeyboardStorage({ ...saved, profiles: { 3: profile } }).profiles[3] : null;
    config = structuredClone(expanded ?? legacy ?? config);
    if (saved?.display) config.display = { ...config.display, ...saved.display };
    validateConfig(config, { legacyNames: true });
    config = upgradeKeyboardDefaults(upgradeEIFDefaults(config));
    migrateLiteralBindings(config, 3);
    return { engine: new KeyboardEngine(config), warning };
  } catch {
    warning = 'Saved simulator bindings could not be loaded. Using the default 3×3 bindings.';
    return { engine: new KeyboardEngine(migrateLiteralBindings(defaultConfig(3), 3)), warning };
  }
}
