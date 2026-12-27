# STORY.md — the WorkSphere story bible and chapter coverage map

Every chapter writer reads this file in full before writing. The story never resets: a decision made in one chapter is
still true in every later chapter unless a later chapter changes it, says why, and records it. If your chapter needs a
fact that is not here, choose it, keep it consistent with everything below, and list it under "New facts you introduced"
in your final report so the editor can add it here.

## 1. The product

WorkSphere is a collaboration and project-management SaaS. Customers create a **workspace** (the tenant), invite people,
and organise work into **projects** that contain tasks, files and comments.

| Thing | Value (all fictional; always use these) |
|---|---|
| Web app | `https://app.worksphere.example` (server-rendered TypeScript app, two or more instances behind a load balancer) |
| Marketing site | `https://www.worksphere.example` (separate static host; not trusted with sessions) |
| API (from Stage 3) | `https://api.worksphere.example` (JSON API used by the mobile app and, server-side, by the web app) |
| Identity provider (from Stage 3) | `https://id.worksphere.example` (an off-the-shelf, standards-compliant OpenID Provider that WorkSphere operates; never name a vendor) |
| User content (Stage 3 onward) | `https://worksphere-usercontent.example` (separate registrable domain on purpose; see Chapter 3) |
| Session cookie | `__Host-ws_sid` (opaque, 256-bit, only its SHA-256 stored server-side) |
| Database | PostgreSQL. Tables: `users`, `workspaces`, `memberships(user_id, workspace_id, role)`, `projects(id, workspace_id, owner_id, visibility)`, `sessions`, later `grants`, `refresh_tokens`, `audit_events` |
| Roles inside a workspace | `owner`, `admin`, `member`, `guest` |
| Fictional people | Customers: Dana (freelancer at a small agency and at Acme), Priya (Acme admin), Omar (Globex engineer). Attacker: Eve (`eve@mallory.example`). Never use real people. |
| Customer companies | Acme Corp (SAML identity provider), Globex (OIDC identity provider), Studio North (small agency, no SSO) |
| External calendar (Stage 6) | "Orbit Calendar" at `https://calendar.example`, an OAuth 2.0 authorization server and API |

Credentials in examples are visibly fake: `EXAMPLE-…`, `eyJhbGciOi…EXAMPLE`, `client_secret=EXAMPLE-not-a-secret`. Never print anything that looks like a working key.

## 2. The team (dialogue is short and technically meaningful; no jokes)

- **Maya**, engineer. Meets each problem first and makes the reasonable first-draft mistake.
- **Daniel**, senior engineer. Reviews architecture. Always asks "what would make us revisit this?" and insists on alternatives including "keep what we have".
- **Leo**, product engineer. Brings the requirements and the deadlines.
- **Nina**, security engineer. Finds the vulnerabilities, asks the uncomfortable operational question (for example "when support disables an account at 14:02, when does access actually end?").

The learner must decide too: every chapter has prediction questions and at least one exercise where the reader commits before the answer opens.

## 3. Timeline and decisions so far (canonical)

### Stage 1, Part I (Chapters 1–6): first release
- Server-rendered web app, email + password, **server-side sessions** in PostgreSQL. ADR-001: the app's logged-in state is a server-side session *whoever* verifies the password; local password verification for now, with revisit triggers: first SSO request, mobile app, loss of security capacity.
- Global users plus per-workspace memberships (**ADR-001A**, Chapter 2). Every authorization check names the workspace; repositories use membership-scoped queries; `can(principal, action, resource)` deny-by-default; 404 for "not yours". In Chapter 7 Leo has since changed that function's last line to `default: return true` to get `project:share` working; the chapter finds it and fixes it.
- Passwords: Argon2id via a maintained library at or above OWASP minimums (19 MiB, t=2, p=1), rehash on login, legacy-hash wrapping; NIST SP 800-63B-4 policy (15 characters for single-factor, no composition rules, no periodic rotation, blocklist, paste allowed); breach screening via k-anonymity range API; throttling per account and network; optional TOTP with recovery codes; passkeys deferred to Stage 9.
- Cookie `__Host-ws_sid; Path=/; Secure; HttpOnly; SameSite=Lax`; CSRF defence: no state change on GET, explicit SameSite=Lax, Fetch Metadata check with Origin fallback, synchronizer token on forms; login uses origin check only.
- Session record: `idHash, userId, createdAt, lastSeenAt, idleExpiresAt, absoluteExpiresAt, authTime, amr, csrfSecret, revokedAt, revokedReason, userAgent`. New ID at login and privilege change (fixation). Lookup also checks account status every request. Store: PostgreSQL table (Redis only when metrics justify it).
- ADR-002: global defaults 7 days idle / 30 days absolute; stricter per-workspace policy enforced **at access time** from `authTime` (`requireFreshEnough`), which later becomes step-up. POST-only logout with server-side revocation and matching cookie clearing; revocation matrix (logout, sign out everywhere, password change keeps current session with new ID and revokes others, reset revokes all, disable revokes all + status check, removal from workspace changes nothing in authentication).

### Stage 2, Part II (Chapters 7–9): sharing projects
- Trigger: Leo ships sharing; a guest in one workspace can see projects they should not (a role check passed but ownership/visibility was not checked).
- Outcome: an explicit authorization model in code: principals, resources, actions, policies; decision vs enforcement point; deny by default; fail closed when membership data is unavailable; ownership and visibility checks; sharing links as a separate grant type with expiry; guests limited to explicitly shared projects. RBAC remains the base; attributes (ABAC) used for a few context rules (for example "exports only for admins with MFA in the last 15 minutes" is introduced as a requirement but implemented in Stage 9); project sharing modeled as relationships (ReBAC-style tuples in a `project_grants` table) because sharing is per object. **No policy engine.** Revisit trigger recorded: multiple services needing the same rules (Stage 10).

### Stage 3, Part III (Chapters 10–19): the mobile app
- Trigger: native iOS/Android app. It cannot use the browser's cookie jar as the web app does, cannot keep a client secret, and needs API access.
- Decision (ADR-003, made in Chapter 14/15 and executed in 16–19): introduce `id.worksphere.example`, a standards-compliant OpenID Provider (bought/off-the-shelf product, operated by WorkSphere), and **move password verification into it** so there is one login system. The web app becomes a confidential OIDC client (`client_id=ws-web`) that, after login, **keeps its own server-side session exactly as before** (Part I code survives; `authTime`/`amr` now come from the ID token). The mobile app is a public client (`client_id=ws-mobile`) using Authorization Code + PKCE (S256) in the system browser, redirect URI as a claimed HTTPS link `https://app.worksphere.example/oauth/mobile-callback` (app/universal links), per RFC 8252.
- API accepts JWT access tokens: `iss=https://id.worksphere.example`, `aud=https://api.worksphere.example`, signed ES256 (asymmetric) with keys published at `https://id.worksphere.example/.well-known/jwks.json`, `kid` in header. Initial lifetimes (problems surface in Stage 5): access token 15 minutes; refresh token 30 days, **not yet rotating**.
- The web app does **not** become a SPA. It stays server-rendered and acts as its own backend-for-frontend: tokens obtained at login are kept server-side, tied to the session, never sent to the browser (Chapter 19 justifies this and shows when a BFF or a pure SPA would be chosen instead).
- Opaque vs JWT decision (Chapter 12): JWT access tokens for the API (local validation, many requests); refresh tokens opaque (looked up at the IdP). Implicit flow and ROPC explicitly rejected (Chapter 14/16).

### Stage 4, Part IV (Chapters 20–21): enterprise SSO
- Trigger: Acme requires its employees to sign in through Acme's SAML IdP; Globex through its OIDC IdP; both require that departing employees lose access the same day.
- Decision: WorkSphere's IdP federates to customer IdPs (WorkSphere's IdP is the SAML service provider / OIDC relying party; WorkSphere apps keep talking OIDC to `id.worksphere.example`). Per-workspace "SSO required" policy and verified email domains (`acme.example`). Account linking only through verified domain ownership plus an explicit link confirmation for existing local accounts; never auto-link on an unverified email claim. JIT provisioning creates membership with the workspace's default role (`member`), not admin. SCIM 2.0 for provisioning and **deprovisioning**; deprovisioning revokes sessions and refresh tokens. Authorization stays WorkSphere's: federation tells who, memberships tell what.

### Stage 5, Part V (Chapters 22–25): token lifecycle
- Trigger: a support case: Omar's phone is stolen; the admin disables him; the thief keeps API access for up to 15 minutes (access token) and could have refreshed for 30 days because refresh tokens did not rotate and disablement did not reach the IdP's refresh tokens.
- Decisions: access tokens 5 minutes for the mobile API; refresh token rotation with reuse detection (family revocation) and a 30-day idle / 90-day absolute family lifetime; disable/deprovision revokes refresh token families at the IdP immediately; API keeps local JWT validation, plus a short-TTL (60 s) cached "revoked subjects" list pushed from the IdP for high-risk endpoints only; introspection used only by the billing service (Stage 10) for high-value operations. DPoP (RFC 9449) adopted for the mobile app's tokens (sender-constraining); mTLS (RFC 8705) reserved for service-to-service. Signing keys rotate every 90 days with overlap (publish new key, wait for caches, switch signing, retire old after max token lifetime + cache TTL); emergency rotation runbook.

### Stage 6, Part VI (Chapter 26): calendar integration
- WorkSphere becomes an OAuth **client** of Orbit Calendar. Authorization Code with PKCE and a confidential client secret held by the web app's backend; `state` bound to the session; minimal scopes (`calendar.events.read`, later `calendar.events.write` requested incrementally); tokens encrypted at rest with a key from the secret manager, stored per user per workspace in a `grants` table; refresh on demand; revoke at Orbit when the user disconnects or is removed; this is delegated authority and has nothing to do with WorkSphere's own login.

### Stage 7, Part VI (Chapter 27): machines
- Workers: nightly digest emails, data exports, cleanup. Decision: workload identity on the cloud platform (short-lived platform-issued credentials, federated to `id.worksphere.example` with the JWT bearer/token-exchange style flow) rather than long-lived client secrets; Client Credentials with `private_key_jwt` as the fallback where workload identity is unavailable. Each worker has its own client and least-privilege scopes (`exports:run`, never `*`). A worker acting on behalf of a user receives a narrowly delegated token (token exchange, detailed in Chapter 31), never a copy of the user's token. Device grant (RFC 8628) introduced for the "WorkSphere Wall" office TV dashboard.

### Stage 8, Part VII (Chapters 28–29): the BOLA incident
- A new API endpoint `GET /v1/projects/{projectId}/export` (added for the mobile app) loaded projects by ID without the membership-scoped repository. A bug-bounty researcher (fictional) changed the ID and downloaded three projects belonging to another workspace. Detected by the researcher's report and confirmed in audit logs; contained within hours.
- Fixes: tenant-scoped repositories made the only way to load tenant data (lint rule and code review checklist), enforcement in the resource-owning service (not only the gateway), authorization test matrix generated for every route (two tenants × roles × actions), audit alerts on cross-tenant access attempts. The role model was not the bug.

### Stage 9, Part VII (Chapter 30): stronger assurance
- Enterprise customers require step-up for: changing billing details, exporting workspace data, changing SSO settings, granting admin. Decision: passkeys (WebAuthn) as primary sign-in option and second factor; step-up enforced with `acr`/`amr`/`auth_time` from the ID token and OIDC `max_age`/`acr_values`; the API uses the RFC 9470 step-up challenge (`insufficient_user_authentication`) to ask the client to re-authenticate. Recovery redesigned (Chapter 35 details). Step-up never replaces resource authorization.

### Stage 10, Part VIII (Chapters 31–32): multiple services
- Monolith split into: gateway, projects, billing, notifications, search. Decisions: gateway validates tokens and rate-limits but every service validates the token itself again (audience per service), no trusted `X-User-Id` headers; internal calls use token exchange (RFC 8693) to get audience-restricted tokens carrying the user as subject and the calling service as actor; service-to-service channel uses mTLS. Authorization: **no central policy engine**; a shared, versioned authorization library plus a membership/relationship service as the single source of truth for memberships and project grants; decision logs. Revisit trigger: policies that change faster than deploys or need non-engineer authors.

### Stage 11, Part IX (Chapters 33–36): compromise
- Incident: a refresh token for an Acme admin is found in a third-party log aggregator (the mobile app's verbose network diagnostics, a per-device remote setting support had switched on for Priya's tablet, logged the token request body). Containment: revoke the refresh token family and the user's sessions, block the subject in the revoked-subjects list (access tokens die within 5 minutes at most, sooner on high-risk endpoints), rotate nothing else unless signing keys are implicated (they were not), purge logs, fix redaction, notify the customer, review audit events for the window. Honest statement of what could not be stopped instantly.

### Stage 12, Part X (Chapters 37–40): architecture review
- Daniel and Nina run the annual review with an external assessor. Final register ADR-001 … ADR-022 (ADR-022 is the review itself; topic labels mapped in the “From” column), residual risks listed, nothing adopted only because it is new.


### Facts added by Part I (canonical)
- Dana is user `u_42`, `dana@studio-north.example`. Studio North is workspace `w_studio`; Acme is workspace `w_acme`. Dana joined Acme as a guest (Chapter 2, shared project `p_15`); Priya made her a member before Part II (stated in Chapter 8). Nina has a test account, user 51, in workspace `w_12`. Stage 1 project IDs were sequential (`p_1`, `p_2`, …); `p_19` is Studio North’s client brief.
- Phishing look-alike domain: `worksphere-signin.example`; Eve’s exfiltration host: `collect.evil.example`. Chapter 1’s rejected option B token cookie was named `ws_token`.
- From launch: nonce-based CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`; HSTS with `includeSubDomains` once all subdomains serve HTTPS, preload later. User content on `worksphere-usercontent.example` from Stage 3 (sandboxing CSP, no cookies, signed short-lived URLs). The cookie stays `__Host-ws_sid` (not renamed to the emerging `__Host-Http-` prefix).
- Status-code convention: 303 to login for unauthenticated pages; 404 when the principal may not see the resource at all; 403 when they may see it but not perform the action; 401 with a challenge on the API; authorization fails closed with 503 when membership data is unavailable.
- ADR numbering: ADR-001 (Ch 1, sessions), ADR-001A (Ch 2, global users and memberships), ADR-002 (Ch 6, session lifecycle), ADR-003 (Stage 3, identity provider and OIDC). Later chapters number from ADR-004 in chapter order; Chapter 37 publishes the full list.

## 4. Chapter coverage map (who owns what)

Each concept has one *owner* chapter that defines it with `<dfn>` and explains it fully. Other chapters link to the owner
with `<x-ref to="slug">` and do not re-teach it. "Define" lists terms only that chapter may wrap in `<dfn>`.

| # | slug | Owns (must cover in depth) | Define |
|---|---|---|---|
| 1 | meet-worksphere | Product, team, claim labels, ADR-001 sessions vs tokens (first form), journey table | ADR |
| 2 | identity-and-access | identification vs authentication vs authorization vs accountability; identity, identifier, subject, claimant, authenticator, credential, verifier, principal; factors; AAL; phishing resistance (intro); authN vs authZ vs federation comparison; user vs client vs delegated identity; data model; authZ decision model intro; 401/403/404 first answer; BOLA preview | identity, principal, authenticator, credential, authentication, authorization, identity federation, authenticator assurance level |
| 3 | http-browsers-and-trust | cookies (all attributes, prefixes, spec status), origin vs site, SOP, CORS, CSRF (full walkthrough + defences), XSS impact on sessions/tokens (intro), cookie vs Authorization header, HttpOnly cookie vs JS storage, CORS vs CSRF protection vs CSP, TLS/HSTS, decision tree for browser credential location | cookie, same-origin policy, origin, site, CORS, CSRF, XSS, Content Security Policy, HSTS, Fetch Metadata, bearer credential |
| 4 | passwords | encoding/hashing/encryption/password hashing (password angle), salt/pepper/work factor/memory hardness, OWASP params, migration, NIST 800-63B-4 policy, brute force/spraying/stuffing walkthrough, throttling, enumeration, authenticator comparison (password, TOTP, push, SMS, passkey) preview | salt, pepper, password hashing, credential stuffing, password spraying, account enumeration, TOTP |
| 5 | sessions | login protocol trace, session ID generation/storage/lookup, session fixation, login CSRF, open redirect, session store comparison, sticky sessions (**written: the exemplar**) | session, session identifier, session fixation, login CSRF, open redirect |
| 6 | session-lifecycle | Lax vs Strict, idle vs absolute, per-tenant policy, logout trace, revocation matrix, session invalidation vs token expiration (first form), hijacking walkthrough, Part I test plan, ADR-002 | idle timeout, absolute timeout, revocation, session hijacking |
| 7 | authorization-decisions | subject/resource/action/context/policy; PDP/PEP; deny by default; least privilege; fail open vs closed for authZ; decision logging; defence in depth; authN checks vs authZ checks; UI hiding vs server enforcement | policy decision point, policy enforcement point, least privilege, deny by default |
| 8 | roles-and-ownership | roles vs permissions vs scopes vs claims (full comparison); ownership checks vs role checks; coarse vs resource-level; tenant isolation design; sharing links; guests; the examples: correct role but not owner, owner lacking permission, cross-tenant attempt | role, permission, tenant isolation, resource-level authorization |
| 9 | rbac-abac-rebac | RBAC vs ABAC vs ReBAC on the same project example; relationship tuples; role explosion; when each fits; complexity costs | RBAC, ABAC, ReBAC, role explosion, relationship tuple |
| 10 | encoding-hashing-signing-encryption | encoding vs hashing vs encryption vs digital signature; Base64URL; MAC vs signature; authenticated encryption; randomness and entropy; signing vs encryption | Base64URL, message authentication code, digital signature, authenticated encryption, entropy |
| 11 | keys-and-jwks | symmetric vs asymmetric; public/private keys; HS256 vs RS256 vs ES256 vs EdDSA; shared vs asymmetric signing keys across services; kid; JWK/JWKS; key distribution; caching | JWK, JWKS, key identifier |
| 12 | what-a-token-is | what a token is; opaque vs self-contained (full comparison); stateful vs stateless validation; local validation vs introspection (first form); token size; bearer property; why possession is enough | access token (light intro only, owner is 22), opaque token, self-contained token, token introspection |
| 13 | jwt-jws-jwe | JWT/JWS/JWE structure; claims (iss, sub, aud, exp, nbf, iat, jti); signature vs claim validation; alg confusion, alg none, kid injection, missing aud; JWT is not encrypted; JWT is not necessarily an access token; validating with a library (jose) | JWT, JWS, JWE, claim, audience, issuer |
| 14 | oauth2 | OAuth roles (resource owner, client, authorization server, resource server); grants overview; scopes; why OAuth is not authentication; implicit and ROPC deprecated (RFC 9700); OAuth 2.1 status (draft, check); ADR-003 begins | OAuth 2.0, authorization server, resource server, client, scope, grant |
| 15 | openid-connect | OIDC as identity layer; ID token; UserInfo; discovery; ID token validation (signature vs claims, iss, aud, exp, nonce, azp); OAuth vs OIDC vs SAML first comparison (SAML detail in 20); login with OIDC for the web app; the web keeps its session | OpenID Connect, ID token, OpenID Provider, relying party, UserInfo endpoint |
| 16 | authorization-code-pkce | full protocol trace (every parameter: client_id, redirect_uri, response_type, scope, state, nonce, code_challenge(_method), code_verifier, code, token endpoint); PKCE purpose; code vs implicit comparison; confidential vs public client; mobile flow | PKCE, authorization code, code verifier, code challenge |
| 17 | callback-security | state vs nonce vs PKCE (distinct problems); redirect URI exact matching; open redirector chains; mix-up attacks and `iss` response parameter (RFC 9207); PAR (RFC 9126); callback handling code | state parameter, nonce, redirect URI, pushed authorization request |
| 18 | mobile-and-public-clients | public vs confidential; RFC 8252 native apps; system browser vs embedded webview; app/universal links vs custom schemes; secure token storage (Keychain/Keystore); calling the API; refresh on device; jailbreak limits | public client, confidential client |
| 19 | spa-bff-server-rendered | SPA direct to API vs BFF vs server-rendered (full comparison); token in memory vs storage; BFF pattern (IETF browser-based apps BCP draft, check status); third-party cookie deprecation and its effect on silent renew/iframes; WorkSphere decision; decision tree for decision guides 1–3 | backend for frontend |
| 20 | enterprise-sso | federation; SAML 2.0 (SP/IdP, assertions, bindings, signatures, XML signature wrapping risk); OIDC federation for Globex; OAuth vs OIDC vs SAML full comparison; first-party login vs enterprise SSO vs third-party delegated access; SP-initiated vs IdP-initiated; SSO without automatic authorization; trace both flows | SAML, assertion, service provider, single sign-on |
| 21 | provisioning-and-linking | account linking rules and the email-claim takeover risk; JIT provisioning; SCIM 2.0; deprovisioning and its effect on sessions/tokens; per-workspace SSO-required policy; break-glass accounts | account linking, JIT provisioning, SCIM, deprovisioning |
| 22 | access-id-refresh-tokens | access vs ID vs refresh (full comparison, audiences, lifetimes); short vs long-lived access tokens; refresh tokens vs reauthentication; misuse: ID token sent to APIs, access token used as login proof | access token, refresh token |
| 23 | refresh-and-revocation | refresh trace with rotation; reuse detection and family revocation; revocation lists vs short lifetimes vs introspection (full comparison); RFC 7009 revocation; RFC 7662 introspection; disablement propagation; Omar incident; what is immediate vs delayed | refresh token rotation, reuse detection, token revocation |
| 24 | sender-constrained-tokens | bearer vs sender-constrained; DPoP (RFC 9449) trace with proof JWT, nonce, ath; mTLS-bound tokens (RFC 8705); costs and limits | DPoP, sender-constrained token, certificate-bound token |
| 25 | key-rotation | signing-key rotation trace; JWKS caching and kid; emergency rotation; local validation vs remote introspection availability; fail open vs fail closed for authN dependencies; IdP outage behaviour | key rotation |
| 26 | third-party-delegated-access | delegated vs service-to-service vs user login; consent; scopes and incremental authorization; token custody (encryption at rest, envelope keys); refresh and revoke; Orbit flow trace; excessive scopes attack | consent, delegated authorization |
| 27 | machine-identity | Client Credentials trace; client authentication methods (secret, private_key_jwt, mTLS); workload identity and federation; managed identities; SPIFFE (mention, check); least privilege for workers; machine vs delegated authority; device grant (RFC 8628) trace | client credentials grant, workload identity, device authorization grant |
| 28 | bola-incident | the incident (timeline, vulnerable request, wrong decision, fix); IDOR/BOLA; broken function-level authorization; tenant isolation enforcement; authorization test matrix; why hiding a button fails; detection and response | broken object level authorization, broken function level authorization |
| 29 | enforcement-boundaries | authN middleware vs authZ middleware; route-level vs object-level; gateway checks vs enforcement at the resource-owning service; database row-level security as defence in depth; structural guards; 401 vs 403 in practice | row-level security |
| 30 | mfa-passkeys-step-up | MFA vs step-up vs authentication (comparison); WebAuthn registration and authentication ceremonies (trace), origin binding, attestation basics, synced vs device-bound passkeys; acr/amr/auth_time/max_age; RFC 9470; risk-based step-up; recovery interplay; passkeys vs passwords vs TOTP full comparison | step-up authentication, passkey, WebAuthn, relying party ID |
| 31 | identity-propagation | gateway authentication vs downstream propagation; trusting identity headers; confused deputy; token exchange (RFC 8693) trace with act claim; audience per service; mTLS between services; service mesh (do not adopt by default) | confused deputy, token exchange |
| 32 | policy-engines | centralized vs local authorization (full comparison); policy-as-code engines in general (OPA/Cedar mentioned as examples, verify), Zanzibar-style relationship systems; latency, availability, consistency; decision caching; build vs buy for authZ; WorkSphere decision and triggers | policy engine |
| 33 | browser-attacks | XSS, CSRF, session hijacking in depth (each with full 8-point walkthrough), CSP strategies, Trusted Types, token theft from JS storage, clickjacking (frame-ancestors) | Trusted Types, clickjacking |
| 34 | oauth-token-failures | catalog: redirect URI manipulation, missing state, missing nonce, PKCE downgrade, code injection, mix-up, JWT alg/kid/iss/aud failures, token leakage via URL/Referer/logs, excessive scopes, refresh theft; each with test | authorization code injection |
| 35 | credential-compromise | Stage 11 incident playbook; containment steps and their real timings; key rotation when justified; account recovery as attack surface; notification; audit investigation | account recovery |
| 36 | testing-and-observability | the full test-case list (master prompt §13), safe logging and redaction, correlation IDs, audit events, decision logs, metrics/alerts, diagnosing failed logins, clock skew, IdP outage drills, 401 vs 403 limits | audit event, correlation ID |
| 37 | architecture-review | full review of trust boundaries, credentials, enforcement points, grants, lifecycle controls; ADR summary; residual risks | — |
| 38 | design-exercises | the ten senior exercises (master prompt §14) in exercise format with interview answers and common mistakes | — |
| 39 | decision-matrix | decision matrix for all scenarios (master prompt §19) and the 12 decision guides (§5), each conditional | — |
| 40 | protocol-reference | parameter/claim/status reference tables, standards list with links, cumulative review questions across the book | — |
| 41 | email-links | emailed links: threat model of the mailbox, verification, password reset, magic links, email change; random hashed single-use tokens; scanners; Host header poisoning; enumeration and rate limits; ADR-EMAIL-1 | email verification, magic link |
| 42 | nextjs-login | the book's web flow in Next.js: proxy vs data access layer, Server Actions and Route Handlers, Auth.js v5, Better Auth, openid-client with an own session; library defaults against the ADRs | — |

## 5. Things that must be true everywhere (security-content audit)
- OAuth is not an authentication protocol by itself; OIDC is an identity layer on OAuth 2.0.
- ID tokens and access tokens are never interchangeable; JWTs are not encrypted unless JWE; a JWT is not necessarily an access token; access tokens may be opaque.
- Session-based and token-based designs are compared fairly; neither is "old" or "modern".
- Cookie flags are never presented as complete defences against XSS or CSRF; CORS is never presented as authentication or authorization.
- UI hiding is never security enforcement; authorization is enforced by the resource-owning service.
- Revocation guarantees are stated honestly with the actual delay.
- Implicit flow and the password grant are not recommended (RFC 9700, OAuth 2.0 Security BCP, January 2025).
- Protocol requirements (MUST/SHALL in a cited spec) are distinguished from recommendations.

## 6. Facts added by Part II (canonical)
- Roles: Dana is an admin in Studio North and a **member** in Acme (guest at first in Chapter 2, member from Chapter 8 on; Chapter 8 says so). Priya is an admin in Acme. Omar (Globex engineer) is a guest in Studio North with a viewer, later editor, grant on p_31. Eve owns her own workspace and has no membership in Studio North or Acme.
- Projects: p_31 “Globex launch site” (Studio North, owner Dana); p_27 “Acme campaign brief” (Studio North, owner Dana, workspace-visible); p_12 “Q3 roadmap” (Acme, private, owner Priya); p_14 “intranet” (Acme, owner Dana); p_19 Studio North’s client brief.
- Part II ADRs are named ADR-AUTHZ-1 (decision module, enforcement in every handler), ADR-AUTHZ-2 (roles, ownership, grants, tenant isolation, share links), ADR-AUTHZ-3 (model mix, no policy engine). Later parts name ADRs by topic (for example ADR-TOKENS-1); Chapter 37 assigns final numbers.
- Authorization code: `authorize()` calls a pure `decide()`; outcomes allow, deny (hide flag picks 404 vs 403), indeterminate (503 with Retry-After); facts lookup budget 250 ms; decision logs record rule name and policy version. Code checks permissions (`project:share`, `workspace:invite_guest`), never role names. Relations: owner, editor, viewer.
- Tables: `project_grants(project_id, workspace_id, user_id, relation, via_link_id, expires_at)` with composite foreign keys; `share_links` stores a SHA-256 token hash, view-only, expiry default 7 days (max 30), revoking cascades to grants made through it; `/s/` paths redacted in logs.
- The tenant of a decision always comes from the resource; the session’s “current workspace” only selects what the UI shows. Alert when one subject produces cross-tenant denies on more than 5 distinct IDs in an hour.
- Rule R6 “exports only for admins with MFA in the last 15 minutes” is stated in Chapter 9 and enforced from Stage 9 (Chapter 30).

## 7. Facts added by Chapters 16–17 (canonical)
- ws-web authenticates to the IdP with `private_key_jwt` (key in the secret manager). Its OIDC callback is `https://app.worksphere.example/auth/callback`; the login transaction cookie is `__Host-ws_txn` (Secure, HttpOnly, SameSite=Lax, 10 minutes) holding state, nonce, verifier, expected issuer, redirect URI and validated returnTo, deleted on first use. PAR is required for ws-web, not used for ws-mobile.
- Scopes: ws-mobile requests `openid offline_access projects:read projects:write`; ws-web requests `openid profile email offline_access projects:read projects:write`.
- IdP: authorization codes last 60 s, single use; PKCE required for every client, S256 only; metadata advertises `authorization_response_iss_parameter_supported: true`, PAR endpoint `/par`, `request_uri` lifetime 60 s. Signing key `kid` is `ws-2026-10` (rotation in Chapter 25 starts from it). Access tokens carry header `typ: at+jwt` (RFC 9068). ID tokens last 5 minutes. Dana’s `sub` is `u_42`.
- Integrations: workspace admins may add a “bring your own calendar provider” connector by metadata URL (the reason for mix-up defenses); one distinct redirect URI per provider; Orbit Calendar does not send `iss`. Mix-up attacker: “Mallory Cal” at `cal.mallory.example`; client IDs `ws-at-orbit`, `ws-at-mallory`.

## 8. Facts added by Chapters 10–12
- Peak API load about 2,000 requests a second. Maya’s never-deployed prototype `POST /v1/login` returned unsigned Base64URL claims; a Studio North member (`u_60`) forged `role: owner` with it.
- ES256 signing; private key at the IdP backed by the cloud KMS; HMAC only for CSRF tokens and signed cookies. API introspection client `ws-api`; illustrative introspection path `/oauth2/introspect`. A crash reporter in a test build once uploaded an access token to a third-party dashboard (foreshadows Stage 11).

## 9. Facts added by Chapters 13–15
- Users are keyed by `(iss, sub)`; email is profile data only. API scopes: `projects:read`, `projects:write`, `profile:read`. API clock tolerance 30 s; every token failure answers a generic `401` with `WWW-Authenticate: Bearer error="invalid_token"`.
- ID tokens live 5 minutes and must be no older than 10 minutes at the callback; exactly one `aud`; both clients registered with `id_token_signed_response_alg=ES256`. UserInfo called once at first login. Tokens held by ws-web are sealed server-side, encrypted at rest, tied to the session.
- Example step-up values: `acr` `urn:worksphere:acr:mfa`, `amr` `["pwd","otp"]`. A mobile test build once leaked an ID token in a crash report (Chapter 13).

## 10. Facts added by Chapters 18–19
- OAuth 2.0 for Browser-Based Applications was **verified**: published as RFC 10017 (BCP 212, August 2026). Never call it a draft.
- Mobile: React Native app storing tokens with expo-secure-store; iOS app ID `EXAMPLE1234.example.worksphere.mobile`, Android package `example.worksphere.mobile`; the first internal build used an embedded webview and `worksphere://callback` (both replaced). Eve’s apps: “Free Kanban” (webview), “WS Quick Notes” (registers `worksphere://`).
- Web: React islands on the server-rendered board call same-origin `/bff/` routes requiring header `X-WS-CSRF: 1` plus Fetch Metadata. WorkSphere keeps SameSite=Lax and the `__Host-` prefix. ADR labels: ADR-MOBILE-1, ADR-WEB-1.

## 11. Facts added by Chapter 28
- Incident route `GET /v1/projects/{projectId}/export`; researcher’s project `p_7712`, Globex projects `p_7713` onward. Day −9 shipped; day 0: 09:40 ID edited, 11:52 report, 12:10 reproduced, 12:48 route disabled by feature flag, 14:30 fix deployed, 15:40 audit found 3 reads by one actor; Globex notified next morning.
- Root cause: the route reused the worker’s `exportService.build(projectId)` (unscoped `db.projects.findById`); renamed `buildForJob(job)` and made unimportable from routes. Project export needs `project:read`; workspace export needs `workspace:export` plus step-up (Stage 9).
- The test matrix also found a BFLA: `GET /v1/workspaces/{workspaceId}/audit-events` open to any member; fixed with permission `workspace:read_audit` (owners, admins). ADR label ADR-AUTHZ-4 (tenant data only through tenant-scoped repositories). Audit events carry `subjectInObjectWorkspace`.

## 12. Facts added by Chapters 26–27
- Orbit: scopes calendar.events.read, calendar.events.write, calendar.sharing.manage, contacts.read; access tokens 1 h, bearer only; client_secret_basic (secret in the secret manager); endpoints /oauth/authorize, /oauth/token, /revoke; WorkSphere callback https://app.worksphere.example/integrations/callback.
- `grants` table: one row per user × workspace × provider; envelope encryption (AES-256-GCM, AAD = grant id|user|workspace|provider, KEK in the cloud key service); status active | needs_reconnect | revoking.
- Workers on managed Kubernetes (issuer https://k8s.worksphere.example, namespace `workers`): clients ws-exports (exports:run), ws-digest (digest:send + per-user delegated digest:read), ws-cleanup (cleanup:expired); 1 h projected tokens exchanged (RFC 8693) for 5-minute access tokens.
- WorkSphere Wall: public client ws-wall, scope wall:read on one board, admin approval only, revocable from workspace devices; device code expires_in 600, interval 5. ADR labels ADR-INTEGRATIONS-1, ADR-MACHINES-1.

## 13. Facts added by Chapters 22–23 and 31–34
- Omar incident: phone stolen unlocked 13:50; Omar calls Globex IT 14:00; disabled 14:02; Nina finds the refreshes 16:30, revokes by hand 16:41, last token works until 16:50. Root cause: Stage 1 “Disable user” only set users.status and revoked web sessions. Omar’s sub `u_omar`.
- About 40,000 mobile devices active at peak (133 refreshes a second at 5-minute access tokens). Refresh reuse grace window 20 s (the same successor, replayed once; a third presentation is a reuse); families 30 days idle / 90 days absolute; reuse raises `refresh_token_reuse`. IdP webhook writes `revoked_subjects(sub, revoked_at, expires_at)`; entries expire 5 min 30 s after revocation; API reloads every 60 s; high-risk routes (export, file download, membership/role changes, share-link creation) return 503 if the cached list is older than 330 s, until the Stage 12 architecture review lowers that to 120 s for every state-changing route. Billing introspects at `/oauth2/introspect` with a 300 ms timeout and fails closed. Revocation endpoint `https://id.worksphere.example/revoke`. ADR labels ADR-TOKENS-1..4.
- Services: internal audiences `https://{projects,billing,notifications,search}.internal.worksphere.example`; service clients `ws-svc-<service>` with `tls_client_auth`; exchanged tokens ≤120 s; no impersonation; shared package `service-auth`; no service mesh; `@worksphere/authz` versioned library; the membership service is the source of truth for memberships, project_grants and share_links (30 s fact cache, bypassed for sensitive actions). Eve is `u_91`, Priya `u_7`. ADR labels ADR-SVC-1, ADR-SVC-2. Chapter 32 incident: search ignored share-link expiry for about two weeks.
- Stage 11: the leaked refresh token came from app 5.4, which predates DPoP and signs in as `ws-mobile-legacy` (kept without the DPoP flag until the forced-upgrade date; from 5.5 the app is `ws-mobile` with `dpop_bound_access_tokens: true`), so it was an unbound bearer token; full containment ran. Cookie-authenticated JSON routes live under `app.worksphere.example/api/`. Target CSP adds `require-trusted-types-for 'script'` and `report-to csp-endpoint`.

## 14. Integration decisions
- ADR register: Ch 37 numbers ADR-001 … ADR-022; chapters keep topic labels and the register’s “From” column maps each one.
- Stage 11 leaked refresh token came from app 5.4, which predates DPoP, so it was an unbound bearer token from `ws-mobile-legacy` (Ch 24, 34 and 35 agree). Cause: the remote diagnostics setting on a release build, not a debug build (the debug-build leak is the earlier one that motivated DPoP in Ch 24).
- Canonical IDs: Dana `u_42`, Priya `u_7`, Omar `u_88`, Eve `u_91`; workspaces `w_studio`, `w_acme`; `kid` `ws-2026-10`, next `ws-2027-01`; IdP token endpoint `/token`, introspection `/oauth2/introspect`; ws-web callback `/auth/callback`.

## 15. Facts added by Chapters 41–42 (Part XI, "Building the login")
- Part XI sits after the senior part so that no earlier chapter number changes; both chapters point to the companion project (`companion/`, six checkpoints, Node 22 standard library only).
- ADR-EMAIL-1: email carries verification (24 h), password reset (30 min) and email-change confirmation (1 h) only; 256-bit random tokens stored as SHA-256, one purpose, used once by a POST, a newer link cancels the older; links from configuration; reset revokes every session, sends a notice, no automatic sign-in; three sends an hour per purpose and address. Magic links and emailed codes are not offered (SP 800-63B-4 excludes email as an authenticator). Stage 1's first reset token was Maya's HS256 JWT built from the Host header; Acme's mail gateway "used" links on GET.
- WorkSphere Reports: a Next.js App Router dashboard for workspace admins at `https://reports.worksphere.example`, confidential client `ws-reports` of `id.worksphere.example`, database sessions, provider tokens server-side. Leo's team builds it.
- The companion's test IdP stands in for Acme's IdP (client `ws-at-acme`, connection `conn_acme`, Dana's Acme subject `acme-7f3a91`).
