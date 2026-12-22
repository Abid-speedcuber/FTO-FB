import { generateTrainingCase } from './model/trainer.js';
const catalogs = new Map();
self.onmessage = ({ data }) => {
  try {
    if (data.catalogKey && data.entries) catalogs.set(data.catalogKey, data.entries);
    const entries = data.entries ?? catalogs.get(data.catalogKey) ?? [];
    self.postMessage({ case: generateTrainingCase(data.mode, data.depth, entries, Math.random, data.colors, { includeScramble: data.includeScramble !== false }) });
  }
  catch (error) { self.postMessage({ error: error.message }); }
};
