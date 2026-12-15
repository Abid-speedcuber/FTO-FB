const cancelled = () => Object.assign(new Error('Case preparation cancelled.'), { name: 'AbortError' });

// Keep one case ahead and reuse the worker's search tables between cases.
export class TrainerCaseSource {
  constructor({ createWorker = () => new Worker(new URL('./trainer.worker.js', import.meta.url), { type: 'module' }),
    loadEntries = async (mode, depth, signal) => {
      const catalogMode = mode === 'center' ? mode : `pseudo-${mode}`;
      const response = await fetch(`${import.meta.env.BASE_URL}cases/${catalogMode}/${Math.min(depth, 4)}.json`, { signal });
      if (!response.ok) throw new Error('Could not load training cases. Please try again.');
      const rows = await response.json();
      if (!Array.isArray(rows) || !rows.length) throw new Error('This case list is empty.');
      return rows;
    }, random = Math.random } = {}) {
    Object.assign(this, { createWorker, loadEntries, random, revision: 0, cache: new Map() });
  }
  configure(settings) {
    const key = JSON.stringify(settings);
    if (this.key === key) return;
    this.dispose();
    this.key = key;
    this.settings = { ...settings, depths: [...settings.depths], colors: [...settings.colors] };
  }
  prepare() {
    if (this.pending) return this.pending;
    const settings = this.settings;
    if (!settings?.colors.length || (!settings.any && !settings.depths.length)) return null;
    const depth = settings.any ? 'any' : settings.depths[Math.floor(this.random() * settings.depths.length)],
      task = { controller: new AbortController(), value: null }, revision = this.revision;
    this.pending = task;
    task.promise = this.generate(task, settings, depth, revision);
    // A background failure is reported when Next actually requests that case.
    task.promise.catch(() => {});
    return task;
  }
  async generate(task, settings, depth, revision) {
    let entries = [];
    if (depth !== 'any') {
      const key = `${settings.mode}/${Math.min(depth, 4)}`;
      if (!this.cache.has(key)) this.cache.set(key,
        await this.loadEntries(settings.mode, depth, task.controller.signal));
      entries = this.cache.get(key);
    }
    if (revision !== this.revision) throw cancelled();
    if (!this.worker) {
      this.worker = this.createWorker();
      this.catalogs = new Set();
    }
    const worker = this.worker;
    const value = await new Promise((resolve, reject) => {
      task.reject = reject;
      worker.onmessage = ({ data }) => {
        if (revision !== this.revision) return;
        if (data.error) reject(new Error(data.error));
        else resolve(data.case);
      };
      worker.onerror = () => {
        worker.terminate();
        if (this.worker === worker) this.worker = null;
        reject(new Error('Case generation failed. Please try again.'));
      };
      const catalogKey = `${settings.mode}/${Math.min(depth, 4)}`,
        payload = { mode: settings.mode, depth, colors: settings.colors };
      if (depth !== 'any') {
        payload.catalogKey = catalogKey;
        if (!this.catalogs.has(catalogKey)) payload.entries = entries;
      }
      worker.postMessage(payload);
      if (depth !== 'any') this.catalogs.add(catalogKey);
    });
    if (revision !== this.revision) throw cancelled();
    task.value = value;
    return value;
  }
  consume(task) {
    if (this.pending !== task) throw cancelled();
    this.pending = null;
    this.prepare();
  }
  discard(task) {
    if (this.pending === task) this.pending = null;
  }
  dispose() {
    this.revision++;
    this.pending?.controller.abort();
    this.pending?.reject?.(cancelled());
    this.worker?.terminate();
    this.worker = null;
    this.pending = null;
    this.key = null;
    this.settings = null;
  }
}
