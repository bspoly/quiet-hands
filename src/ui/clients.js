// Off-thread work with in-page fallbacks. Module workers do not load from file://, so every
// call here works either way: the result is the same, it just takes the page's own time.
import { generateBuilding } from '../buildings/generator.js';
import { generateLevel } from '../solver/levels.js';
import { summarizeForPage } from '../solver/summary.js';
import { createStressState, stressSlice, mergeTally, stressReport } from '../analysis/stress.js';

const MAX_WORKERS = 4;
const SLICE_RUNS = 3;

function tryWorker(url) {
  try {
    return new Worker(url, { type: 'module' });
  } catch {
    return null;
  }
}

// Resolves to { B, par, solverPlan, solverMembers, ... }.
export function prepareLevel(params) {
  const finish = (res) => ({
    ...res,
    B: generateBuilding({
      ...params,
      seed: res.seed,
      tuning: { guardDensity: res.density, cameraDensity: res.density, sensorDrop: res.sensorDrop },
    }),
  });
  const inline = () =>
    new Promise((resolve, reject) => {
      setTimeout(() => {
        try {
          resolve(finish(summarizeForPage(generateLevel(params))));
        } catch (e) {
          reject(e);
        }
      }, 30);
    });
  const worker = tryWorker(new URL('../solver/levelWorker.js', import.meta.url));
  if (!worker) return inline();
  return new Promise((resolve, reject) => {
    let settled = false;
    const fallback = () => {
      if (settled) return;
      settled = true;
      worker.terminate();
      inline().then(resolve, reject);
    };
    worker.onerror = fallback;
    worker.onmessageerror = fallback;
    worker.onmessage = (e) => {
      if (settled) return;
      settled = true;
      worker.terminate();
      if (e.data.ok) resolve(finish(e.data.result));
      else reject(new Error(e.data.error));
    };
    worker.postMessage({ id: 1, params });
  });
}

// Returns a handle with cancel(). onProgress(done, total); onDone(report).
export function runStress(B, members, plan, opts, onProgress, onDone) {
  const total = opts.runs;
  const merged = createStressState(B, members, plan, opts);
  const count = Math.min(MAX_WORKERS, Math.max(1, (navigator.hardwareConcurrency ?? 2) - 1));
  const workers = [];
  let cancelled = false;
  let fallen = false;
  let progress = 0;
  let finished = 0;

  const fallback = () => {
    if (fallen || cancelled) return;
    fallen = true;
    for (const w of workers) w.terminate();
    const state = createStressState(B, members, plan, opts);
    const tick = () => {
      if (cancelled) return;
      const done = stressSlice(state, SLICE_RUNS);
      onProgress(state.done, total);
      if (done) onDone(stressReport(state));
      else setTimeout(tick, 0);
    };
    tick();
  };

  for (let k = 0; k < count; k++) {
    const w = tryWorker(new URL('../analysis/stressWorker.js', import.meta.url));
    if (!w) {
      fallback();
      break;
    }
    workers.push(w);
    w.onerror = fallback;
    w.onmessageerror = fallback;
    w.onmessage = (e) => {
      if (cancelled || fallen) return;
      progress += e.data.progress;
      onProgress(progress, total);
      if (e.data.tally) {
        mergeTally(merged, e.data.tally, e.data.done);
        w.terminate();
        if (++finished === count) onDone(stressReport(merged));
      }
    };
    const from = Math.floor((total * k) / count);
    const to = Math.floor((total * (k + 1)) / count);
    w.postMessage({ B, members, plan, opts, from, to });
  }
  return {
    cancel() {
      cancelled = true;
      for (const w of workers) w.terminate();
    },
  };
}
