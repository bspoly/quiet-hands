// Runs a share of a stress test on a worker thread. Run indices decide each run's bad luck,
// so the merged result is identical however many workers take part.
import { createStressState, stressOneRun } from './stress.js';

const PROGRESS_EVERY = 8;

self.onmessage = (e) => {
  const { B, members, plan, opts, from, to } = e.data;
  const state = createStressState(B, members, plan, opts);
  let sinceReport = 0;
  for (let i = from; i < to; i++) {
    stressOneRun(state, i);
    if (++sinceReport >= PROGRESS_EVERY) {
      self.postMessage({ progress: sinceReport });
      sinceReport = 0;
    }
  }
  self.postMessage({ progress: sinceReport, tally: state.tally, done: state.done });
};
