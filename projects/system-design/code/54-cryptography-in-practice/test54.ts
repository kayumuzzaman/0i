import assert from "node:assert/strict";
import { sign, verify } from "./sign.ts";

// One valid request and four bad ones.
const key = Buffer.from("a3f1c2d4e5b6978812ab34cd56ef7890a3f1c2d4e5b6978812ab34cd56ef7890", "hex");
const other = Buffer.from("00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff", "hex");
const body = JSON.stringify({ event: "payment.succeeded", amount: 4200 });
const now = 1_790_000_000;
const header = sign(body, key, now);

const cases: [string, boolean][] = [
  ["valid", verify(body, header, key, now + 10)],
  ["changed body", verify(body.replace("4200", "42000"), header, key, now + 10)],
  ["older than five minutes", verify(body, header, key, now + 301)],
  ["wrong key", verify(body, header, other, now + 10)],
  ["malformed header", verify(body, "v1=zz,t=", key, now + 10)],
];
for (const [name, ok] of cases) console.log(`${name}: ${ok ? "accepted" : "refused"}`);
assert.deepEqual(cases.map(([, ok]) => ok), [true, false, false, false, false]);
assert.equal(verify(body, header, key, now + 300), true, "exactly five minutes is still accepted");
console.log("all checks passed");
