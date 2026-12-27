// Runs the app on http://localhost:3000 and the Acme test IdP on http://127.0.0.1:4000.
//
//   node solution/server.ts        (or: node work/server.ts for your own copy)
//
// Emails land in ./outbox.jsonl. The database is ./worksphere.db. Delete both to start again.
// Browsers treat http://localhost as a secure context, which Secure and __Host- cookies need; use
// http://localhost:3000 in the address bar, not 127.0.0.1. Its passkey page is checked in Chromium by scripts/page-check.mjs.
import { openDb, seedWorkspaces } from './db.ts';
import { systemClock, type Ctx } from './context.ts';
import { createApp } from './app.ts';
import { startTestIdp } from './oidc/test-idp.ts';

const origin = 'http://localhost:3000';
const idp = await startTestIdp({
  port: 4000, clock: systemClock,
  clients: [{ clientId: 'ws-at-acme', clientSecret: 'EXAMPLE-not-a-secret', redirectUris: [`${origin}/auth/callback/conn_acme`] }],
  users: [
    { sub: 'acme-7f3a91', email: 'dana@acme.example', name: 'Dana' },
    { sub: 'acme-1b22c0', email: 'priya@acme.example', name: 'Priya', amr: ['pwd', 'otp'] },
  ],
});
const db = openDb('worksphere.db');
seedWorkspaces(db, idp.issuer);
const ctx: Ctx = { db, clock: systemClock, outboxPath: 'outbox.jsonl', origin, rpId: 'localhost' };
createApp(ctx).listen(3000, () => {
  console.log(`WorkSphere on ${origin}; Acme test IdP on ${idp.issuer}; emails in outbox.jsonl`);
});
