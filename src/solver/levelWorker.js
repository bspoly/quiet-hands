// Generates a solvable level off the main thread, so the page never locks up. Only the
// resolved seed and the solver's findings come back; the page rebuilds the same building.
import { generateLevel } from './levels.js';
import { summarizeForPage } from './summary.js';

self.onmessage = (e) => {
  const { id, params } = e.data;
  try {
    self.postMessage({ id, ok: true, result: summarizeForPage(generateLevel(params)) });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err.message });
  }
};
