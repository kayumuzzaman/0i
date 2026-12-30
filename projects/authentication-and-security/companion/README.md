# The WorkSphere login, built for real

The book teaches you to judge login systems. This project makes you build one: a small WorkSphere login app in
TypeScript, on Node 22's standard library only (`node:http`, `node:crypto`, `node:sqlite`, `node:test`). No
packages to install. You build it in six checkpoints, and each checkpoint's tests are the definition of done.

| # | Checkpoint | Book chapters | You write |
|---|---|---|---|
| 1 | Sign-up and password login | Passwords | `passwords.ts`, `accounts.ts` |
| 2 | Server-side sessions and CSRF | Sessions; Session lifecycle; HTTP, browsers and trust | `sessions.ts`, `csrf.ts` |
| 3 | Links that arrive by email | Links that arrive by email | `email-links.ts` |
| 4 | Two tenants and the cross-workspace rule | Enterprise SSO | `workspaces.ts` |
| 5 | Sign-in through an OpenID Provider | OpenID Connect; Authorization Code with PKCE; Callback security | `oidc/client.ts` |
| 6 | Passkeys: the server side of WebAuthn | MFA, passkeys and step-up | `webauthn/webauthn.ts` |

Everything is fictional: users, domains, keys and secrets (`EXAMPLE-…`). Nothing here talks to the internet.

## Requirements

Node 22.18 or later, which runs TypeScript files directly (type stripping) and ships `node:sqlite`. Checked with
Node 22.24.0. Node prints `ExperimentalWarning: SQLite is an experimental feature` on start; that is expected.

## How to work through it

```sh
cd projects/authentication-and-security/companion
node scripts/checkpoint.ts start 1           # creates work/: the app, with checkpoint 1's functions as TODOs
WS_IMPL=work node --test tests/cp1.test.ts   # red until you finish them
# … edit work/passwords.ts and work/accounts.ts until the tests pass …
node scripts/checkpoint.ts start 2           # next checkpoint; earlier ones are filled in for you
```

- `start N` is also the catch-up command: it gives you checkpoints 1 to N-1 finished, so you can start anywhere.
  It replaces `work/`, so commit or copy your own version first if you want to keep it.
- `solve N` copies checkpoint N's solution files over yours. `files N` lists the files the checkpoint asks for.
- `node --test tests/cpN.test.ts` without `WS_IMPL` runs the tests against `solution/`, the finished version.
- The TODOs say what each function must do. The tests' names and messages say what is wrong when they fail.

Run the app (yours with `work/server.ts`, the finished one with `solution/server.ts`):

```sh
node solution/server.ts      # http://localhost:3000, and the Acme test IdP on http://127.0.0.1:4000
```

Emails land in `outbox.jsonl` in the current directory, one JSON object a line: open it to "receive" a link. The
database is `worksphere.db`. Delete both to start again. Use `http://localhost:3000` in the browser, not
`127.0.0.1`: browsers treat `localhost` as a secure context, which `Secure` and `__Host-` cookies need.
Every flow is tested over HTTP by the test suite. In a browser, the repository's page check
(`scripts/page-check.mjs`, run in CI) signs up, signs in, adds a passkey and signs in with it in Chromium, with a
virtual authenticator. The other flows were not tried in a browser.

## Layout

```
solution/          the finished app, one module per idea
  server.ts        starts the app and the test IdP
  app.ts           routes (node:http), pages, security headers
  db.ts            the schema for all six checkpoints
starters/cpN/      the files of checkpoint N with its functions as TODOs
tests/cpN.test.ts  the checkpoint's tests; tests/helpers.ts has a pretend browser with a cookie jar
tests/soft-authenticator.ts   a software authenticator used to record WebAuthn test vectors
fixtures/webauthn-vectors.json   recorded registration and authentication responses
scripts/           checkpoint.ts, check-starters.ts, record-webauthn-vectors.ts
work/              your copy (created by start, ignored by git)
```

## Checkpoint 1: sign-up and password login

Store passwords the way the Passwords chapter decides, and check them without leaking which accounts exist.

The book's decision tree says Argon2id where a maintained library exists, scrypt where it does not. Node 22's
standard library has scrypt and no Argon2 (`crypto.argon2()` arrived in Node 24.7.0), and this project installs
nothing, so it uses **scrypt at the OWASP setting N=2^17, r=8, p=1** (128 MiB per hash), stored as a PHC-style
string `$scrypt$ln=17,r=8,p=1$<salt>$<hash>`. On this machine one hash took about 0.5 s. On Node 24.7 or later,
or with the `argon2` package, the chapter's Argon2id at 19 MiB, t=2, p=1 is the better default.

The tests check: a random 16-byte salt per hash; verification with the row's own parameters; rehash at login when
the parameters were weaker; NFC normalization; refusal (never truncation) above 256 characters; the SP 800-63B-4
policy (15 characters, no composition rules, a blocklist, context words); that a second sign-up for the same
address changes nothing; that an unknown email costs a real hash (timing); the 100-failure ceiling, checked
before any hashing; and that the login page answers a paused account and an unknown address with the same text.

Left out on purpose: the Pwned Passwords range query (no network here; a short local list stands in), throttling
per network and the global budget, and TOTP. One trace stays: a paused account is refused faster than an unknown
address, because no hash is computed. Counting failures per address, with or without an account, closes that gap
(the throttle in the Passwords chapter does so).

## Checkpoint 2: server-side sessions and CSRF

The Part I session: a 256-bit identifier in `__Host-ws_sid`, only its SHA-256 in the table, one lookup per request
that checks revocation, the 7-day idle and 30-day absolute timeouts (ADR-002) and the account's status. A new
identifier at every sign-in and privilege change. CSRF: Fetch Metadata with an Origin fallback on every unsafe
request (login included, against login CSRF), and a synchronizer token on forms derived from the session's secret.

The tests drive the app over HTTP for the cookie attributes, session fixation (Eve plants her identifier in
Dana's browser before Dana signs in), login CSRF and logout, and use a fake clock for the timeouts.

## Checkpoint 3: links that arrive by email

Email verification, password reset, magic links and email change, as the chapter "Links that arrive by email"
designs them. Every link carries a 256-bit token; the table stores its SHA-256; it expires (24 h verify, 30 min
reset, 10 min magic link, 1 h email change); it works once, through one atomic `UPDATE … RETURNING`; and a newer
link cancels the older one. Opening a link (`GET`) only shows a button, because mail scanners open links; the
token is used by the `POST`. Responses to reset and magic-link requests are the same for every address, and
sends are limited to three an hour per purpose and address. A reset ends every session and is announced.

## Checkpoint 4: two tenants and the cross-workspace rule

Studio North (no SSO) and Acme (SSO required through `conn_acme`). The Enterprise SSO chapter's rule: **a session
established through connection X admits only workspace X**. The session records each sign-in it has completed in
`via` (`password`, `passkey`, `email-link`, `conn_acme`), and every workspace route checks it at access time.
The tests are the chapter's own: a session whose `via` holds only `conn_acme` is refused by Studio North and by an
SSO-required Globex, and admitted by Acme; adding `password` admits Studio North and still refuses Globex. A
non-member gets 404, the same as a workspace that does not exist.

## Checkpoint 5: sign-in through an OpenID Provider

`solution/oidc/test-idp.ts` is a tiny OpenID Provider that stands in for Acme's IdP. (In the book Acme's IdP speaks SAML to WorkSphere's broker, which speaks OIDC to the apps; the companion leaves the broker out, so the connection is OIDC end to end.) It has discovery, a JWKS, an
authorization endpoint whose sign-in page lets you pick a test user (no passwords: test only), and a token
endpoint with `client_secret_basic`, single-use 60-second codes and PKCE (S256 only). It can be told to
misbehave (`idp.tamper`): a wrong nonce, another audience, an extra audience, an issuer with a trailing slash,
an expired token, a stranger's key under the published `kid`, `alg: none`, a mix-up `iss` parameter. A reply that is
not what the standard promises (an HTML error page, a key set without keys) must end as a failed login, not as a 500.

You write the relying party: the callback (single-use transaction, `state`, the RFC 9207 `iss` parameter, the
code exchange with the verifier) and ID token validation in the order of OIDC Core 3.1.3.7, signature first with
the algorithm pinned to ES256. Users are keyed on (connection, `sub`), never on email; a first sign-in creates a
member of the connection's workspace only. The end-to-end test signs Dana in through Acme and shows that her
session opens Acme and is sent to the password page for Studio North.

The JWT code is written by hand so you can see every check. In production use a maintained, certified
relying-party library such as `openid-client`; the chapter "The same login in Next.js" shows one.

## Checkpoint 6: passkeys, the server side

The relying party's half of WebAuthn: registration and authentication options with single-use five-minute
challenges, and verification of the responses: `clientDataJSON` (type, challenge, origin), the authenticator data
(RP ID hash, UP and UV flags, BE and BS), the COSE public key (ES256 only), the DER signature over
`authenticatorData || SHA-256(clientDataJSON)`, the signature counter, and the user handle, which is required because
nobody types a name first. Adding or removing
a passkey needs WorkSphere's own sign-in (the rule of checkpoint 4) in the last five minutes, and adding one needs a
confirmed address. Otherwise a customer's identity provider, or a stranger who signed up with your address, could
leave a key to your account behind. A password reset does not remove passkeys, so `/passkeys` lists them.

**What is not run here.** A real ceremony needs a browser, an authenticator and a person, so it cannot run in a
test. The tests verify fixed responses in `fixtures/webauthn-vectors.json`, recorded once from the software
authenticator in `tests/soft-authenticator.ts` (`node scripts/record-webauthn-vectors.ts`), not from a browser or
a hardware key. One test also checks a recorded signature with WebCrypto, an independent implementation. The
`/passkeys` page contains the browser half (`navigator.credentials.create()` and `get()`). The repository's page
check runs it in Chromium with a virtual authenticator, and with no passkey support and a cancelled ceremony, where
the page says why it stopped. It was not tried with a real passkey or security key. With attestation `none` there is no attestation signature to check; packed or other formats are refused.

## For maintainers

```sh
node --test tests/cp1.test.ts tests/cp2.test.ts tests/cp3.test.ts tests/cp4.test.ts tests/cp5.test.ts tests/cp6.test.ts
node scripts/check-starters.ts   # each solution passes its checkpoint and each starter fails it
```

Last run for the book (27 December 2026, Node 22.24.0): 57 tests, 57 passed, in about 13 seconds; every
starter failed its checkpoint and every solution passed. Type check:
`tsc -p tsconfig.json` (needs `@types/node`; not a dependency of this project).
