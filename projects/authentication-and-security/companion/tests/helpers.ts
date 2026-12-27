// Shared test helpers. WS_IMPL picks the code under test: "solution" (the default) or "work" (your copy).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Ctx } from '../solution/context.ts';

export const IMPL = process.env.WS_IMPL ?? 'solution';

/** Imports a module from the implementation under test, typed as the solution's module. */
export const load = <T>(module: string): Promise<T> => import(new URL(`../${IMPL}/${module}`, import.meta.url).href) as Promise<T>;

type DbModule = typeof import('../solution/db.ts');
type ContextModule = typeof import('../solution/context.ts');

export async function makeCtx(): Promise<{ ctx: Ctx; clock: { now(): number; tick(ms: number): void }; dir: string; cleanup(): void }> {
  const { openDb, seedWorkspaces } = await load<DbModule>('db.ts');
  const { fakeClock } = await load<ContextModule>('context.ts');
  const dir = mkdtempSync(join(tmpdir(), 'ws-companion-'));
  const clock = fakeClock();
  const db = openDb();
  seedWorkspaces(db);
  const ctx: Ctx = { db, clock, outboxPath: join(dir, 'outbox.jsonl'), origin: 'http://127.0.0.1', rpId: 'id.worksphere.example' };
  return { ctx, clock, dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Starts the app on a free port and sets ctx.origin to it. */
export async function startApp(ctx: Ctx): Promise<{ origin: string; close(): Promise<void> }> {
  const { createApp } = await load<typeof import('../solution/app.ts')>('app.ts');
  const server = createApp(ctx);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  ctx.origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { origin: ctx.origin, close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }) };
}

export interface Sent { status: number; headers: Headers; body: string; location: string | null; setCookies: string[] }

/**
 * A pretend browser: keeps cookies per host, sends Sec-Fetch-Site the way a browser would,
 * and does not follow redirects unless asked.
 */
export class Browser {
  jar = new Map<string, Map<string, string>>();
  cookie(host: string, name: string): string | undefined { return this.jar.get(host)?.get(name); }
  plant(host: string, name: string, value: string): void { this.cookies(host).set(name, value); }
  private cookies(host: string) { let j = this.jar.get(host); if (!j) { j = new Map(); this.jar.set(host, j); } return j; }

  async request(url: string, opts: { method?: string; form?: Record<string, string>; json?: unknown; site?: string; origin?: string | null; headers?: Record<string, string> } = {}): Promise<Sent> {
    const u = new URL(url);
    const method = opts.method ?? (opts.form || opts.json !== undefined ? 'POST' : 'GET');
    const headers: Record<string, string> = { ...opts.headers };
    const jar = this.cookies(u.host);
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    if (opts.site !== undefined) headers['sec-fetch-site'] = opts.site;
    else if (method !== 'GET') headers['sec-fetch-site'] = 'same-origin';
    if (opts.origin) headers.origin = opts.origin;
    let body: string | undefined;
    if (opts.form) { headers['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(opts.form).toString(); }
    if (opts.json !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(opts.json); }
    const res = await fetch(u, { method, headers, body, redirect: 'manual' });
    const setCookies = res.headers.getSetCookie();
    for (const line of setCookies) {
      const [pair, ...attrs] = line.split(';').map((s) => s.trim());
      const i = pair.indexOf('=');
      const name = pair.slice(0, i); const value = pair.slice(i + 1);
      if (attrs.some((a) => /^max-age=0$/i.test(a)) || value === '') jar.delete(name); else jar.set(name, value);
    }
    const location = res.headers.get('location');
    return { status: res.status, headers: res.headers, body: await res.text(), setCookies, location: location ? new URL(location, u).href : null };
  }

  /** Follows 302 and 303 redirects as GETs, across hosts, up to 10 times. */
  async follow(url: string, first?: Parameters<Browser['request']>[1]): Promise<Sent & { url: string }> {
    let r = await this.request(url, first); let at = url;
    for (let i = 0; i < 10 && (r.status === 302 || r.status === 303) && r.location; i += 1) {
      at = r.location; r = await this.request(at, { site: 'cross-site' });
    }
    return { ...r, url: at };
  }
}

/** The value of a hidden input in an HTML page. */
export const hidden = (html: string, name: string): string => {
  const m = new RegExp(`name="${name}" value="([^"]*)"`).exec(html);
  if (!m) throw new Error(`no hidden field ${name}`);
  return m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"');
};
