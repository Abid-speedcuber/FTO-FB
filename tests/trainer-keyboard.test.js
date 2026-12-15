import test from 'node:test';
import assert from 'node:assert/strict';
import { readTrainerKeyboard, SHARED_KEYBOARD_KEY } from '../src/trainer-keyboard.js';
import { defaultConfig, triggerKey } from '../src/vendor/keyboard-engine.js';
import { migrateLiteralBindings } from '../src/vendor/keyboard-migration.js';
import { encodeKeyboardStorage } from '../src/vendor/keyboard-storage.js';

function literalProfile() {
  const config = migrateLiteralBindings(defaultConfig(3), 3), mode = config.modes[0];
  mode.bindings.find((b) => triggerKey(b.trigger) === triggerKey('J')).action.face = 'D';
  mode.bindings.find((b) => triggerKey(b.trigger) === triggerKey('Shift+J')).action = {
    type: 'move', face: 'BR', dir: -1, kind: 'outer', depth: 1,
  };
  mode.bindings = mode.bindings.filter((b) => triggerKey(b.trigger) !== triggerKey('Shift+F'));
  return config;
}
function storageFor(wire, legacy = null) {
  const reads = [];
  return { reads, getItem(key) { reads.push(key); return key === SHARED_KEYBOARD_KEY ? wire : legacy; },
    setItem() { throw Error('Trainer must not write simulator profiles.'); } };
}
function assertCustomBindings(engine) {
  assert.equal(engine.config.literalVersion, 1);
  assert.equal(engine.keyDown('KeyJ', { size: 3 }).action.face, 'D');
  engine.keyUp('KeyJ');
  engine.keyDown('ShiftLeft', { size: 3 });
  const result = engine.keyDown('KeyJ', { size: 3 }), move = engine.resolve(result.action, { size: 3 }, result.binding);
  assert.equal(move.face, 'BR'); assert.equal(move.dir, -1);
  assert.equal(move.depth, 1); assert.equal(move.count, 1, 'literal chords do not receive an extra held Shift transform');
  engine.keyUp('KeyJ');
  assert.equal(engine.keyDown('KeyF', { size: 3 }).action, undefined, 'deleted literal chords stay deleted');
  engine.clear();
}

test('reads the simulator literal profile with more than 400 bindings without changing saved data', () => {
  const config = literalProfile();
  assert.ok(config.modes[0].bindings.length > 400);
  const saved = { version: 2, profiles: { 3: config }, display: { ...config.display, layout: 'iso' } },
    wire = JSON.stringify(saved), storage = storageFor(wire), result = readTrainerKeyboard(storage);
  assert.equal(result.warning, '');
  assert.equal(result.engine.config.display.layout, 'iso');
  assertCustomBindings(result.engine);
  assert.equal(JSON.stringify(saved), wire);
  assert.deepEqual(storage.reads, [SHARED_KEYBOARD_KEY]);
});

test('decodes compact multi-size simulator storage and preserves custom and removed literal chords', () => {
  const config = literalProfile(), saved = { version: 2, profiles: {}, display: config.display };
  for (let size = 2; size <= 9; size++) saved.profiles[size] = structuredClone(config);
  const wire = encodeKeyboardStorage(saved), encoded = JSON.parse(wire);
  assert.equal(encoded.bindingEncoding, 1);
  assert.ok(encoded.profiles[3].modes[0].bindings.some(Array.isArray));
  const storage = storageFor(wire), result = readTrainerKeyboard(storage);
  assert.equal(result.warning, ''); assertCustomBindings(result.engine);
  assert.equal(storage.getItem(SHARED_KEYBOARD_KEY), wire);
});

test('only the 3×3 profile is loaded; absent 3×3 data uses defaults', () => {
  const config = literalProfile(), result = readTrainerKeyboard(storageFor(JSON.stringify({
    version: 2, profiles: { 3: config, 4: { modes: null } },
  })));
  assert.equal(result.warning, ''); assertCustomBindings(result.engine);
  const missing = readTrainerKeyboard(storageFor(JSON.stringify({ version: 2, profiles: { 4: config } })));
  assert.equal(missing.warning, '');
  assert.equal(missing.engine.keyDown('KeyJ', { size: 3 }).action.face, 'U');
});

test('legacy profiles migrate in memory and retain customized keys', () => {
  const config = defaultConfig(3);config.modes[0].bindings.find((b) => b.trigger === 'J').action.face = 'D';
  const wire = JSON.stringify(config), storage = storageFor(null, wire), result = readTrainerKeyboard(storage);
  assert.equal(result.warning, '');
  assert.equal(result.engine.config.literalVersion, 1);
  assert.equal(result.engine.keyDown('KeyJ', { size: 3 }).action.face, 'D');
  assert.deepEqual(storage.reads, [SHARED_KEYBOARD_KEY, 'master-fto-keyboard-v1']);
});

test('supports literal sequences longer than the previous six-step limit', () => {
  const config = literalProfile();
  config.modes.push({ id: 'long', name: 'Long', bindings: [{ id: 'long-sequence', trigger: Array(8).fill('F').join(' '),
    action: { type: 'move', face: 'R', dir: 1, kind: 'outer', depth: 1 } }] });
  config.activeMode = 'long';
  const { engine, warning } = readTrainerKeyboard(storageFor(JSON.stringify({ version: 2, profiles: { 3: config } })));
  assert.equal(warning, '');
  let result;
  for (let i = 0; i < 8; i++) { result = engine.keyDown('KeyF', { size: 3, now: i * 10 }); engine.keyUp('KeyF', { now: i * 10 + 1 }); }
  assert.equal(result.action.face, 'R');
});

test('malformed and unavailable storage still fall back to usable 3×3 bindings', () => {
  for (const storage of [storageFor('{'), storageFor(JSON.stringify({ version: 2, bindingEncoding: 1, bindingActions: [],
    profiles: { 3: { modes: [{ bindings: [['J', 999, 1]] }] } } })), { getItem() { throw Error('Unavailable'); } }]) {
    const result = readTrainerKeyboard(storage);
    assert.match(result.warning, /could not be loaded/);
    assert.equal(result.engine.keyDown('KeyJ', { size: 3 }).action.face, 'U');
    assert.equal(result.engine.config.literalVersion, 1);
  }
});
