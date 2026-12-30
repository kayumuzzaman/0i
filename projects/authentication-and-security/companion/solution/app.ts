// The WorkSphere login app: every checkpoint's module wired to HTTP routes on node:http.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Ctx } from './context.ts';
import { findUser, passwordLogin, signUp } from './accounts.ts';
import { crossSiteProblem, formToken, formTokenOk } from './csrf.ts';
import {
  confirmEmail, confirmEmailChange, peekToken, requestEmailChange, requestMagicLink, requestPasswordReset,
  resetPassword, sendAlreadyRegistered, sendVerification, signInWithMagicLink, MAGIC_REQUESTED,
} from './email-links.ts';
import { BadRequest, cookies, esc, readForm, redirect, send, sendJson } from './http.ts';
import { getConnection, handleCallback, LoginFailed, providerOrigins, startLogin, TXN_COOKIE, TXN_TTL_MS } from './oidc/client.ts';
import { FederationError, onFederatedLogin } from './oidc/federation.ts';
import {
  clearedSessionCookie, COOKIE, createSession, findSession, revokeAllForUser, revokeSession, rotateSession,
  sessionCookie, type Session, type Via,
} from './sessions.ts';
import { authenticationOptions, finishAuthentication, finishRegistration, listPasskeys, registrationOptions, removePasskey, WebAuthnError } from './webauthn/webauthn.ts';
import { accessWorkspace, mayChangeSignInMethods, workspacesOf } from './workspaces.ts';
import { randomToken } from './util.ts';

const WA_COOKIE = '__Host-ws_wa';
const RECENT_FOR_SETTINGS_MS = 15 * 60_000;

/** Chapter 5's open-redirect guard: a path on this origin, nothing else. */
export function safeReturnTo(value: unknown, origin: string): string {
  if (typeof value !== 'string' || value.length > 2048) return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  try {
    const u = new URL(value, origin);
    if (u.origin !== origin) return '/';
    return u.pathname.startsWith('//') ? '/' : u.pathname + u.search + u.hash;
  } catch { return '/'; }
}

function page(title: string, body: string, nonce?: string): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${esc(title)} · WorkSphere</title>
<style${nonce ? ` nonce="${nonce}"` : ''}>body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem}
input,button{font:inherit;padding:.3rem .5rem;margin:.2rem 0}label{display:block;margin:.5rem 0}.err{color:#b00020}.note{color:#555}</style>
<h1>${esc(title)}</h1>${body}</html>`;
}

// Some browsers apply form-action to the redirects that follow a form post too, and signing in can lead on to
// a customer's provider. So the policy names those origins; a bare http: or https: would let an injected form post anywhere.
const headersFor = (nonce: string, formTargets: string[]) => ({
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': `default-src 'self'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; form-action ${["'self'", ...formTargets].join(' ')}; frame-ancestors 'none'; base-uri 'none'`,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
});

export function createApp(ctx: Ctx): Server {
  return createServer((req, res) => {
    route(ctx, req, res).catch((err: unknown) => {
      if (err instanceof BadRequest) return send(res, 400, 'Bad request.', { 'Content-Type': 'text/plain' });
      console.error(err);
      if (!res.headersSent) send(res, 500, 'Something went wrong.', { 'Content-Type': 'text/plain' });
    });
  });
}

async function route(ctx: Ctx, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', ctx.origin);
  const path = url.pathname;
  const method = req.method ?? 'GET';
  const jar = cookies(req);
  const nonce = randomToken(16);
  const html = (status: number, title: string, body: string, extra: Record<string, string | string[]> = {}) =>
    send(res, status, page(title, body, nonce), { ...headersFor(nonce, providerOrigins(ctx)), ...extra });
  let session = findSession(ctx, jar[COOKIE]);

  // Every unsafe request, login included, must come from this origin (Chapter 3; login CSRF, Chapter 5).
  const crossSite = crossSiteProblem(method, req.headers, ctx.origin);
  if (crossSite) return send(res, 403, 'Cross-site request refused.', { 'Content-Type': 'text/plain' });

  const form = method === 'POST' ? await readForm(req) : {};
  // Only the passkey pages send JSON with objects in it. Everywhere else a field is text.
  if (!path.startsWith('/passkeys/') && Object.values(form).some((value) => typeof value !== 'string')) throw new BadRequest('a field is not text');
  const csrfField = () => (session ? `<input type="hidden" name="csrf" value="${formToken(session.csrfSecret)}">` : '');
  const requireSession = (): Session | null => {
    if (session) return session;
    if (method === 'GET') redirect(res, 303, `/login?returnTo=${encodeURIComponent(url.pathname + url.search)}`);
    else send(res, 401, 'Sign in first.', { 'Content-Type': 'text/plain', 'WWW-Authenticate': 'Session realm="worksphere"' });
    return null;
  };
  // A form post inside a session also needs the session's synchronizer token.
  const requireFormToken = (s: Session): boolean => {
    const token = form.csrf ?? req.headers['x-ws-csrf'];
    if (formTokenOk(s.csrfSecret, token)) return true;
    send(res, 403, 'Form expired. Reload the page and try again.', { 'Content-Type': 'text/plain' });
    return false;
  };
  /** Completes a sign-in. Same user: add to the session's via list with a new identifier. Otherwise: a new session. */
  const signedIn = (userId: string, via: Via, amr: string[], authTime?: number): string => {
    if (session && session.userId === userId) return rotateSession(ctx, session, { addVia: via, amr, authTime: authTime ?? ctx.clock.now() }).id;
    if (session) revokeSession(ctx, session.idHash, 'replaced-at-login');                   // ✓ no fixation: the old identifier dies
    return createSession(ctx, userId, { amr, via: [via], authTime, userAgent: String(req.headers['user-agent'] ?? '') }).id;
  };

  // ------------------------------------------------------------ home
  if (method === 'GET' && path === '/') {
    if (!session) return html(200, 'WorkSphere', '<p><a href="/login">Sign in</a> or <a href="/signup">create an account</a>.</p>');
    const user = findUser(ctx, session.userId);
    const list = workspacesOf(ctx, session.userId).map((w) => `<li><a href="/w/${esc(w.id)}">${esc(w.name)}</a> (${esc(w.role)})</li>`).join('');
    return html(200, 'Your workspaces', `<p>Signed in as ${esc(user?.email)}${user?.email_verified ? '' : ' <span class="err">(email not confirmed)</span>'}.
      This session has completed: ${esc(session.via.join(', '))}.</p><ul>${list || '<li>No workspaces yet.</li>'}</ul>
      ${user?.email_verified ? '' : `<form method="post" action="/verify/resend">${csrfField()}<button>Send the confirmation email again</button></form>`}
      <p><a href="/passkeys">Passkeys</a> · <a href="/settings">Settings</a></p>
      <form method="post" action="/logout">${csrfField()}<button>Sign out</button></form>`);
  }

  // ------------------------------------------------------------ checkpoint 1: sign-up and login
  if (path === '/signup') {
    const formHtml = (msg = '') => `${msg}<form method="post"><label>Email <input name="email" type="email" autocomplete="username" required></label>
      <label>Password, 15 characters or more <input name="password" type="password" autocomplete="new-password" minlength="15" required></label>
      <button>Create account</button></form>`;
    if (method === 'GET') return html(200, 'Create an account', formHtml());
    const r = await signUp(ctx, form.email ?? '', form.password ?? '');
    if (!r.ok) return html(400, 'Create an account', formHtml(`<p class="err">${esc(r.problem)}</p>`));
    if (r.created) sendVerification(ctx, r.userId); else sendAlreadyRegistered(ctx, r.userId);
    return html(200, 'Check your email', '<p>Check your email to continue.</p>');                  // ✓ the same page either way
  }
  if (path === '/login') {
    const returnTo = safeReturnTo(url.searchParams.get('returnTo') ?? form.returnTo, ctx.origin);
    const formHtml = (msg = '') => `${msg}<form method="post"><input type="hidden" name="returnTo" value="${esc(returnTo)}">
      <label>Email <input name="email" type="email" autocomplete="username webauthn" required></label>
      <label>Password <input name="password" type="password" autocomplete="current-password" required></label>
      <button>Sign in</button></form><p><a href="/forgot">Forgot your password?</a> · <a href="/magic/request">Email me a sign-in link</a> ·
      <a href="/passkeys">Sign in with a passkey</a> · <a href="/auth/start/conn_acme?returnTo=${encodeURIComponent(returnTo)}">Acme employees: sign in with Acme</a></p>`;
    if (method === 'GET') return html(200, 'Sign in', formHtml());
    const r = await passwordLogin(ctx, form.email ?? '', form.password ?? '');
    if (!r.ok) {
      // ✓ One text for a wrong password, an unknown address and a paused account: naming the pause would confirm the account.
      return html(400, 'Sign in', formHtml('<p class="err">Email or password is incorrect. After many failed tries only a new password helps: use “Forgot your password?”.</p>'));
    }
    const id = signedIn(r.userId, 'password', ['pwd']);
    return redirect(res, 303, returnTo, { 'Set-Cookie': sessionCookie(id) });
  }
  if (method === 'POST' && path === '/logout') {
    if (!session) return redirect(res, 303, '/login', { 'Set-Cookie': clearedSessionCookie() });
    if (!requireFormToken(session)) return;
    revokeSession(ctx, session.idHash, 'logout');                                                 // ✓ server-side, not only the cookie
    return redirect(res, 303, '/login', { 'Set-Cookie': clearedSessionCookie() });
  }

  // ------------------------------------------------------------ checkpoint 2: a state change that needs the form token
  if (path === '/settings') {
    const s = requireSession(); if (!s) return;
    if (method === 'GET') {
      return html(200, 'Settings', `<form method="post" action="/settings/sign-out-others">${csrfField()}<button>Sign out everywhere else</button></form>
        <form method="post" action="/settings/email">${csrfField()}<label>New email <input name="email" type="email" required></label><button>Change email</button></form>`);
    }
  }
  if (method === 'POST' && path === '/settings/sign-out-others') {
    const s = requireSession(); if (!s || !requireFormToken(s)) return;
    const n = revokeAllForUser(ctx, s.userId, 'sign-out-others', s.idHash);
    return html(200, 'Signed out elsewhere', `<p>${n} other session${n === 1 ? '' : 's'} ended.</p><p><a href="/">Back</a></p>`);
  }

  // ------------------------------------------------------------ checkpoint 3: links that arrive by email
  if (method === 'POST' && path === '/verify/resend') {
    const s = requireSession(); if (!s || !requireFormToken(s)) return;
    sendVerification(ctx, s.userId);
    return html(200, 'Check your email', '<p>If your address still needs confirming, a new link is on its way.</p>');
  }
  if (path === '/verify' || path === '/reset' || path === '/magic' || path === '/email/confirm') {
    // GET only shows a button. Mail scanners open links; a GET must never use the token.
    const purpose = ({ '/verify': 'verify', '/reset': 'reset', '/magic': 'magic', '/email/confirm': 'email-change' } as const)[path];
    const token = method === 'GET' ? url.searchParams.get('token') : form.token;
    const noReferrer = { 'Referrer-Policy': 'no-referrer' };                                       // ✓ the token never leaks in Referer
    const expired = () => html(400, 'Link expired', '<p>This link has expired or has already been used. Ask for a new one.</p>', noReferrer);
    if (method === 'GET') {
      if (!peekToken(ctx, token, purpose)) return expired();
      const hidden = `<input type="hidden" name="token" value="${esc(token)}">`;
      const body = purpose === 'reset'
        ? `<form method="post">${hidden}<label>New password, 15 characters or more <input name="password" type="password" autocomplete="new-password" minlength="15" required></label><button>Set password</button></form>`
        : `<form method="post">${hidden}<button>${purpose === 'magic' ? 'Sign in' : 'Confirm'}</button></form>`;
      return html(200, purpose === 'reset' ? 'Choose a new password' : 'Continue', body, noReferrer);
    }
    if (purpose === 'verify') return confirmEmail(ctx, token) ? html(200, 'Email confirmed', '<p>Thank you. <a href="/">Continue</a></p>', noReferrer) : expired();
    if (purpose === 'email-change') return confirmEmailChange(ctx, token) ? html(200, 'Email changed', '<p>Sign in again with your new address. <a href="/login">Sign in</a></p>', { ...noReferrer, 'Set-Cookie': clearedSessionCookie() }) : expired();
    if (purpose === 'magic') {
      const r = signInWithMagicLink(ctx, token, String(req.headers['user-agent'] ?? ''));
      if (!r) return expired();
      if (session) revokeSession(ctx, session.idHash, 'replaced-at-login');
      return redirect(res, 303, '/', { ...noReferrer, 'Set-Cookie': sessionCookie(r.id) });
    }
    const r = await resetPassword(ctx, token, form.password ?? '');
    if (!r.ok) return html(400, 'Choose a new password', `<p class="err">${esc(r.problem)}</p><p><a href="/forgot">Ask for a new link</a></p>`, noReferrer);
    return html(200, 'Password changed', '<p>Every device was signed out. <a href="/login">Sign in with your new password</a>.</p>', { ...noReferrer, 'Set-Cookie': clearedSessionCookie() });
  }
  if (path === '/forgot') {
    if (method === 'GET') return html(200, 'Reset your password', '<form method="post"><label>Email <input name="email" type="email" required></label><button>Send a link</button></form>');
    return html(200, 'Check your email', `<p>${esc(requestPasswordReset(ctx, form.email ?? ''))}</p>`);
  }
  if (path === '/magic/request') {
    if (method === 'GET') return html(200, 'Email me a sign-in link', '<form method="post"><label>Email <input name="email" type="email" required></label><button>Send a link</button></form>');
    return html(200, 'Check your email', `<p>${esc(requestMagicLink(ctx, form.email ?? '') || MAGIC_REQUESTED)}</p>`);
  }
  if (method === 'POST' && path === '/settings/email') {
    const s = requireSession(); if (!s || !requireFormToken(s)) return;
    if (!mayChangeSignInMethods(s) || ctx.clock.now() - (s.localAuthTime ?? 0) > RECENT_FOR_SETTINGS_MS) {
      return html(401, 'Sign in again', `<p>Changing your address needs a WorkSphere sign-in in the last 15 minutes.</p><p><a href="/login?returnTo=/settings">Sign in</a></p>`);
    }
    const problem = requestEmailChange(ctx, s.userId, form.email ?? '');
    return problem ? html(400, 'Settings', `<p class="err">${esc(problem)}</p>`) : html(200, 'Check your new inbox', '<p>Open the link we sent to the new address to finish.</p>');
  }

  // ------------------------------------------------------------ checkpoint 4: workspaces
  const ws = /^\/w\/([\w-]+)$/.exec(path);
  if (method === 'GET' && ws) {
    const s = requireSession(); if (!s) return;
    const a = accessWorkspace(ctx, s, ws[1]);
    if (a.status === 404) return html(404, 'Not found', '<p>There is nothing here.</p>');
    if (a.status === 401) {
      const back = encodeURIComponent(path);
      const next = a.reason === 'sso-required' && a.workspace.connectionId ? `/auth/start/${a.workspace.connectionId}?returnTo=${back}` : `/login?returnTo=${back}`;
      return redirect(res, 303, next);                                                             // ✓ sign in the way this workspace accepts
    }
    return html(200, a.workspace.name, `<p>You are ${esc(a.role)} here. This session has completed: ${esc(s.via.join(', '))}.</p><p><a href="/">All workspaces</a></p>`);
  }

  // ------------------------------------------------------------ checkpoint 5: OpenID Connect
  const start = /^\/auth\/start\/(conn_[\w-]+)$/.exec(path);
  if (method === 'GET' && start) {
    const conn = getConnection(ctx, start[1]);
    if (!conn) return html(404, 'Not found', '<p>Unknown connection.</p>');
    try {
      const { txnId, url: to } = await startLogin(ctx, conn, safeReturnTo(url.searchParams.get('returnTo'), ctx.origin));
      return redirect(res, 302, to, { 'Set-Cookie': `${TXN_COOKIE}=${txnId}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${TXN_TTL_MS / 1000}` });
    } catch (err) {
      if (!(err instanceof LoginFailed)) throw err;
      console.warn(`login via ${conn.id} could not start: ${err.message}`);
      return html(502, 'Sign-in failed', '<p>Your company’s sign-in page cannot be reached. <a href="/login">Try again</a>.</p>');
    }
  }
  const cb = /^\/auth\/callback\/(conn_[\w-]+)$/.exec(path);
  if (method === 'GET' && cb) {
    const conn = getConnection(ctx, cb[1]);
    const clearTxn = `${TXN_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`;
    if (!conn) return html(404, 'Not found', '<p>Unknown connection.</p>');
    try {
      const { claims, returnTo } = await handleCallback(ctx, conn, jar[TXN_COOKIE], url.searchParams);
      const userId = onFederatedLogin(ctx, conn, claims);
      const amr = Array.isArray(claims.amr) ? (claims.amr as string[]) : [];
      const id = signedIn(userId, conn.id as Via, amr, typeof claims.auth_time === 'number' ? claims.auth_time * 1000 : undefined);
      return redirect(res, 303, safeReturnTo(returnTo, ctx.origin), { 'Set-Cookie': [clearTxn, sessionCookie(id)] });
    } catch (err) {
      if (!(err instanceof LoginFailed || err instanceof FederationError)) throw err;
      console.warn(`login failed via ${conn.id}: ${err.message}`);                                // the reason goes to the log only
      return html(400, 'Sign-in failed', '<p>Sign-in failed. <a href="/login">Try again</a>.</p>', { 'Set-Cookie': clearTxn });
    }
  }

  // ------------------------------------------------------------ checkpoint 6: passkeys
  if (method === 'GET' && path === '/passkeys') {
    const user = session ? findUser(ctx, session.userId) : null;
    const add = !session ? ''
      : !mayChangeSignInMethods(session) ? '<p>To add or remove a passkey, <a href="/login?returnTo=/passkeys">sign in to WorkSphere</a> itself first.</p>'
      : !user?.email_verified ? '<p>Confirm your email address to add a passkey.</p>'
      : '<button id="add">Add a passkey</button>';
    const mine = (session ? listPasskeys(ctx, session.userId) : []).map((p) => `<li>Added ${new Date(p.createdAt).toISOString().slice(0, 10)}
      <form method="post" action="/passkeys/remove">${csrfField()}<input type="hidden" name="id" value="${esc(p.id)}"><button>Remove</button></form></li>`).join('');
    return html(200, 'Passkeys', `<p class="note">This page runs the WebAuthn ceremonies in your browser. The book checked it in Chromium with a virtual authenticator, not with a real passkey; the tests use recorded responses.</p>
      ${mine ? `<ul>${mine}</ul>` : ''}${add} <button id="signin">Sign in with a passkey</button> <p id="out"></p>
      <script nonce="${nonce}">${PASSKEY_SCRIPT.replace('CSRF_TOKEN', session ? formToken(session.csrfSecret) : '')}</script>`);
  }
  if (method === 'POST' && path === '/passkeys/remove') {
    const s = requireSession(); if (!s || !requireFormToken(s)) return;
    try { removePasskey(ctx, s, form.id ?? ''); } catch (err) {
      if (!(err instanceof WebAuthnError)) throw err;
      return html(401, 'Sign in again', '<p>Changing passkeys needs a WorkSphere sign-in in the last 5 minutes.</p><p><a href="/login?returnTo=/passkeys">Sign in</a></p>');
    }
    return redirect(res, 303, '/passkeys');
  }
  if (method === 'POST' && path.startsWith('/passkeys/')) {
    try {
      if (path === '/passkeys/register/options' || path === '/passkeys/register') {
        const s = requireSession(); if (!s || !requireFormToken(s)) return;
        if (path.endsWith('/options')) return sendJson(res, 200, registrationOptions(ctx, s));
        finishRegistration(ctx, s, form as never);
        return sendJson(res, 200, { ok: true });
      }
      if (path === '/passkeys/login/options') {
        const { txnId, options } = authenticationOptions(ctx);
        return sendJson(res, 200, options, { 'Set-Cookie': `${WA_COOKIE}=${txnId}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=300` });
      }
      if (path === '/passkeys/login') {
        const r = finishAuthentication(ctx, jar[WA_COOKIE], form as never);
        const id = signedIn(r.userId, 'passkey', ['pop', 'mfa']);
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': [sessionCookie(id), `${WA_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`] });
      }
    } catch (err) {
      if (!(err instanceof WebAuthnError)) throw err;
      console.warn(`passkey: ${err.message}`);
      return sendJson(res, 400, { error: 'passkey ceremony failed' });
    }
  }

  return html(404, 'Not found', '<p>There is nothing here.</p>');
}

// Browser side of the ceremonies. Run in CI by scripts/page-check.mjs with a virtual authenticator, not a real one.
const PASSKEY_SCRIPT = `
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WS-CSRF': 'CSRF_TOKEN' }, body: JSON.stringify(body ?? {}) }).then((r) => r.json());
const out = (t) => { document.getElementById('out').textContent = t; };
// Without WebAuthn, or when no passkey is used, say so: never leave the button doing nothing.
const supported = () => typeof window.PublicKeyCredential === 'function' && !!navigator.credentials;
const ceremony = (failed) => async (run) => {
  if (!supported()) return out('This browser cannot use passkeys. Sign in with your password or an email link instead.');
  try { await run(); } catch (e) {
    out(e && e.name === 'NotAllowedError' ? 'No passkey was used. Try again, or sign in another way.' : failed);
  }
};
document.getElementById('add')?.addEventListener('click', () => ceremony('Could not add the passkey.')(async () => {
  const o = await post('/passkeys/register/options');
  if (o.error) return out(o.error);
  const cred = await navigator.credentials.create({ publicKey: { ...o, challenge: unb64u(o.challenge), user: { ...o.user, id: unb64u(o.user.id) },
    excludeCredentials: o.excludeCredentials.map((c) => ({ ...c, id: unb64u(c.id) })) } });
  const r = await post('/passkeys/register', { id: cred.id, rawId: b64u(cred.rawId), type: cred.type,
    response: { clientDataJSON: b64u(cred.response.clientDataJSON), attestationObject: b64u(cred.response.attestationObject) } });
  out(r.ok ? 'Passkey added.' : 'Could not add the passkey.');
}));
document.getElementById('signin').addEventListener('click', () => ceremony('Sign-in failed.')(async () => {
  const o = await post('/passkeys/login/options');
  const cred = await navigator.credentials.get({ publicKey: { ...o, challenge: unb64u(o.challenge) } });
  const r = await post('/passkeys/login', { id: cred.id, rawId: b64u(cred.rawId), type: cred.type, response: {
    clientDataJSON: b64u(cred.response.clientDataJSON), authenticatorData: b64u(cred.response.authenticatorData),
    signature: b64u(cred.response.signature), userHandle: cred.response.userHandle ? b64u(cred.response.userHandle) : null } });
  if (r.ok) location.href = '/'; else out('Sign-in failed.');
}));`;
