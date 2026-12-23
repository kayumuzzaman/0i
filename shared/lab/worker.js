// Runs one check at a time, away from the page. The page stops this worker if a check takes too long.
import { runLab } from './harness.js';

self.addEventListener('message', async (event) => {
  self.postMessage(await runLab(event.data));
});
