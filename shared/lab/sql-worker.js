// PostgreSQL runs here, away from the page, so that a query that never ends can be stopped.
import { openDb } from './db.js';
import { judgeSql } from './sql.js';

self.addEventListener('message', async (event) => {
  const { task, text } = event.data;
  try {
    const db = await openDb(task.db);
    self.postMessage({ ready: true }); // the page starts its clock now, not while the engine loads
    self.postMessage({ done: await judgeSql(db, task, text) });
  } catch (err) {
    self.postMessage({ failed: err.message });
  }
});
