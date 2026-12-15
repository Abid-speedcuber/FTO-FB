import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CASE_MODES, caseCatalogDefinitions, partialTarget, partialKey, applyPartial } from '../src/model/cases.js';
import { casePairKey, caseMirror } from '../src/model/case-symmetry.js';
import { parseScramble } from '../src/model/fto.js';
import { casePresentation } from '../src/case-catalog.js';
import { commutingKey, shorterDistances } from '../scripts/generate-cases.mjs';
const definitions = caseCatalogDefinitions();
const manifest = JSON.parse(await readFile(new URL('../public/cases/manifest.json', import.meta.url), 'utf8'));
const load = (mode, depth) => readFile(new URL(`../public/cases/${mode}/${depth}.json`, import.meta.url), 'utf8').then(JSON.parse);

test('ordinary and pseudo case categories are separate and preserve the earlier pseudo counts', () => {
  assert.deepEqual(CASE_MODES.map(({ id }) => id), ['arrow', 'pseudo-arrow', 'fc+1', 'pseudo-fc+1', 'center']);
  for (const [mode, counts] of Object.entries({
    'pseudo-arrow': [3, 25, 218, 1695], 'pseudo-fc+1': [4, 40, 450, 4695],
  })) {
    assert.equal(manifest.modes[mode].pseudo, true);
    assert.deepEqual([1, 2, 3, 4].map((d) => manifest.modes[mode].counts[d]), counts);
    assert.deepEqual(manifest.modes[mode].target, definitions[mode].target);
  }
});

test('ordinary diagrams use the matching triplet while pseudo diagrams retain the original flipped triplet', () => {
  const sorted = (pattern) => [...pattern].sort((a, b) => a[0] - b[0]);
  for (const mode of ['arrow', 'fc+1']) {
    const definition = definitions[mode],
      goal = definition.goals.findIndex((goal) => partialKey(partialTarget(goal)) === partialKey(partialTarget(definition.target))),
      entry = { state: definition.target, solutions: [{ algorithm: '', goal, kind: 'primary' }] },
      ordinary = casePresentation(entry, manifest.modes[mode], mode),
      pseudo = casePresentation(entry, manifest.modes[`pseudo-${mode}`], `pseudo-${mode}`);
    assert.deepEqual(sorted(ordinary.state), sorted(definition.displayTarget));
    assert.deepEqual(sorted(ordinary.solutions[0].goal), sorted(definition.displayTarget));
    assert.deepEqual(sorted(pseudo.state), sorted(definition.target));
    assert.notDeepEqual(sorted(ordinary.state), sorted(pseudo.state));
  }
});

test('pseudo records are optimal across both orientations and exclude shorter flipped finishes', async () => {
  for (const mode of ['pseudo-arrow', 'pseudo-fc+1']) {
    const definition = definitions[mode], mirror = caseMirror(definition),
      shorter = shorterDistances(definition.target, 3, definition.goals), seen = new Set();
    for (let depth = 1; depth <= 4; depth++) {
      const rows = await load(mode, depth), ordinary = await load(definition.baseMode, depth),
        ordinaryKeys = new Set(ordinary.map((entry) => casePairKey(partialTarget(entry.state), definition, mirror)));
      for (const entry of rows) {
        const state = partialTarget(entry.state), key = casePairKey(state, definition, mirror), classes = new Set();
        assert.ok(!seen.has(key)); seen.add(key);
        assert.ok(ordinaryKeys.has(key), 'pseudo list retains the same ordinary-depth cases when neither orientation is shorter');
        assert.ok((shorter.get(partialKey(state)) ?? Infinity) >= depth);
        for (const alternative of entry.solutions) {
          const moves = parseScramble(alternative.algorithm);
          assert.equal(moves.length, depth, 'pseudo alternatives all share the list depth');
          assert.equal(partialKey(applyPartial(state, moves)), partialKey(partialTarget(definition.goals[alternative.goal])));
          const equivalent = commutingKey(state, moves);
          assert.ok(!classes.has(equivalent)); classes.add(equivalent);
        }
      }
      for (const entry of ordinary) if (entry.solutions.some((s) => parseScramble(s.algorithm).length < depth))
        assert.ok(!seen.has(casePairKey(partialTarget(entry.state), definition, mirror)), 'shorter flipped cases stay exclusively in the ordinary list at that depth');
    }
  }
});

function forwardSolutions(state, goals, depth) {
  const keys = new Set(goals.map((goal) => partialKey(partialTarget(goal)))), found = new Set();
  function visit(current, path) {
    if (path.length === depth) {
      if (keys.has(partialKey(current))) found.add(commutingKey(state, path));
      return;
    }
    for (let move = 0; move < 16; move++) {
      if (path.length && path.at(-1) >> 1 === move >> 1) continue;
      visit(applyPartial(current, [move]), [...path, move]);
    }
  }
  visit(state, []); return found;
}

test('pseudo alternatives include every noncommuting optimal route to either orientation', async () => {
  for (const mode of ['pseudo-arrow', 'pseudo-fc+1']) for (let depth = 1; depth <= 4; depth++) {
    const rows = await load(mode, depth), samples = depth <= 2 ? rows : [rows[0], rows.at(-1),
      rows.reduce((best, row) => row.solutions.length > best.solutions.length ? row : best)];
    for (const row of samples) {
      const state = partialTarget(row.state);
      assert.deepEqual(new Set(row.solutions.map((s) => commutingKey(state, parseScramble(s.algorithm)))),
        forwardSolutions(state, definitions[mode].goals, depth));
    }
  }
});
