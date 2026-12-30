// Runs one check, away from the page. The page joins this file to harness.js, starts a new worker for
// every check, and stops it when the check is over or takes too long.
/* global runLab */

self.addEventListener('message', async (event) => {
  self.postMessage(await runLab(event.data));
});
