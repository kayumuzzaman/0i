// Prints the walkthrough's steps for the playable figure in chapter 108: node figures.ts
import { runOneOrder } from "./s28-one-order.ts";

const ok = await runOneOrder("ok", 108);
const failed = await runOneOrder("capture-fails", 108);
console.log(JSON.stringify({ ok: ok.steps, captureFails: failed.steps.filter((s) => s.pattern === "compensating step") }, null, 1));
