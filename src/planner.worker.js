import { prepare } from './model/search.js';
import { loadTables, saveTables } from './model/table-cache.js';
import { planFirstBlock } from './model/planner-search.js';
import { planContinuation } from './model/planner-continuation.js';

const cache = new Map();
self.onmessage = async ({ data }) => {
  try {
    const getTables = async (color, mode) => {
      const key = `${color}:${mode}`;
      if (!cache.has(key)) {
        self.postMessage({ type: 'progress', message: `Preparing ${mode === 'fc' ? 'First center' : mode === 'fb' ? 'First block' : 'Arrow block'} search`, color });
        let tables = await loadTables(color, mode);
        if (!tables) { tables = prepare(color, () => {}, mode); await saveTables(color, mode, tables); }
        cache.set(key, tables);
      }
      return cache.get(key);
    };
    if (data.type === 'continuation') {
      const branches = await planContinuation({ ...data, getTables });
      if (data.previewSecond) {
        const first = branches.find((branch) => branch.finalMode === 'fc+1' && branch.segment.length <= 1);
        if (first) {
          first.children = await planContinuation({ ...data, node: first, getTables });
          first.preview = first.children.length > 0;
        }
      }
      self.postMessage({ type: 'continuations', branches });
      return;
    }
    const result = await planFirstBlock({ ...data, getTables,
      onProgress: (progress) => self.postMessage({ type: 'progress', ...progress }),
      onPlans: (plans) => self.postMessage({ type: 'plans', plans }) });
    self.postMessage({ type: 'done', ...result });
  } catch (error) { self.postMessage({ type: 'error', message: error.message }); }
};
