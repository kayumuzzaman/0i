---
title: Harden an app that cannot keep a secret
minutes: 45
goal: Put each token where it belongs on the phone, repair the client registration, decide which app gets the code, and write the API client that refreshes once and never logs Dana out by accident.
---
The release review of `ws-mobile` found four problems. You fix them in the order in which a login meets them, except for the first: it is the quickest, and it is how the worst incident of the book begins.

The phone, the operating system and the servers are small stand-ins that behave as the chapter describes.

## code | storage | Put each token where it belongs
see: storage

Repair `onTokens(res, name, phone)` and `signOut(phone)`. After a login:

- the access token is in `phone.memory.access`, and nowhere else;
- the refresh token is in the Keychain under `ws_refresh`. It must be readable while the phone is locked, so that a background refresh works, and it must not move to another phone with a backup;
- the ID token has done its job, so it is not kept. The display `name` may go to `phone.prefs`;
- the log may say what was granted and for how long, but never a token.

After `signOut`, no token is left on the phone.

```ts setup
interface TokenResponse { access_token: string; refresh_token: string; id_token: string; expires_in: number; scope: string }
type Access = 'WHEN_UNLOCKED' | 'AFTER_FIRST_UNLOCK' | 'WHEN_UNLOCKED_THIS_DEVICE_ONLY' | 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY';
class Phone {
  memory: Record<string, string> = {};    // gone when the app stops
  prefs = new Map<string, string>();      // a plain file, included in backups
  log: string[] = [];                     // sent to a crash reporter
  locked = false;
  private keychain = new Map<string, { value: string; access: Access }>();
  setSecret(name: string, value: string, access: Access) { this.keychain.set(name, { value, access }); }
  getSecret(name: string): string | null {
    const item = this.keychain.get(name);
    return !item || (this.locked && item.access.startsWith('WHEN_UNLOCKED')) ? null : item.value;
  }
  deleteSecret(name: string) { this.keychain.delete(name); }
  // What Eve finds after restoring a backup of this phone on her own.
  restoredElsewhere(): string { return JSON.stringify([...this.prefs, ...[...this.keychain].filter(([, i]) => !i.access.endsWith('THIS_DEVICE_ONLY'))]); }
  everything(): string { return JSON.stringify([this.memory, ...this.prefs, ...this.keychain, this.log]); }
}
```

```ts starter
function onTokens(res: TokenResponse, name: string, phone: Phone): void {
  phone.log.push(`token response ${JSON.stringify(res)}`);
  phone.memory.access = res.access_token;
  phone.prefs.set('refresh_token', res.refresh_token);
  phone.prefs.set('id_token', res.id_token);
}

function signOut(phone: Phone): void {
  phone.memory = {};
}
```

```ts tests
const res: TokenResponse = { access_token: 'EXAMPLE-access', refresh_token: 'EXAMPLE-refresh', id_token: 'EXAMPLE-id', expires_in: 900, scope: 'openid projects:read' };
const signedIn = () => { const phone = new Phone(); onTokens(res, 'Dana', phone); return phone; };
test('the app can call the API now, and refresh later while the phone is locked', () => {
  const phone = signedIn();
  assert.equal(phone.memory.access, 'EXAMPLE-access');
  phone.locked = true;
  assert.equal(phone.getSecret('ws_refresh'), 'EXAMPLE-refresh', 'a background refresh at night');
});
test('a backup restored on Eve\'s phone has no token in it', () => {
  assert.ok(!/EXAMPLE-/.test(signedIn().restoredElsewhere()), signedIn().restoredElsewhere());
});
test('the crash reporter receives no token', () => {
  assert.ok(!/EXAMPLE-/.test(signedIn().log.join('\n')), signedIn().log.join('\n'));
});
test('the ID token is not kept, and the access token is only in memory', () => {
  const phone = signedIn();
  assert.ok(!phone.everything().includes('EXAMPLE-id'), 'the ID token is still on the phone');
  phone.memory = {};
  assert.ok(!phone.everything().includes('EXAMPLE-access'), 'the access token was written to storage as well');
});
test('signing out leaves nothing behind', () => {
  const phone = signedIn();
  signOut(phone);
  assert.ok(!/EXAMPLE-/.test(phone.everything()), 'a token is still on the phone');
  assert.equal(phone.getSecret('ws_refresh'), null);
});
```

```ts solution
function onTokens(res: TokenResponse, name: string, phone: Phone): void {
  phone.log.push(`tokens received, scope ${res.scope}, expires in ${res.expires_in} s`);
  phone.memory.access = res.access_token;
  phone.setSecret('ws_refresh', res.refresh_token, 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY');
  phone.prefs.set('name', name);
}

function signOut(phone: Phone): void {
  phone.memory = {};
  phone.deleteSecret('ws_refresh');
}
```

```ts wrong | Uses the Keychain, but with an item that travels in backups
function onTokens(res: TokenResponse, name: string, phone: Phone): void {
  phone.log.push(`tokens received, expires in ${res.expires_in} s`);
  phone.memory.access = res.access_token;
  phone.setSecret('ws_refresh', res.refresh_token, 'AFTER_FIRST_UNLOCK');
}
function signOut(phone: Phone): void { phone.memory = {}; phone.deleteSecret('ws_refresh'); }
```

```ts wrong | Picks the strictest class, and the background refresh fails on a locked phone
function onTokens(res: TokenResponse, name: string, phone: Phone): void {
  phone.memory.access = res.access_token;
  phone.setSecret('ws_refresh', res.refresh_token, 'WHEN_UNLOCKED_THIS_DEVICE_ONLY');
}
function signOut(phone: Phone): void { phone.memory = {}; phone.deleteSecret('ws_refresh'); }
```

hint: Two questions pick the Keychain class: must it work while the phone is locked, and may it move to another phone?
hint: `res.scope` and `res.expires_in` are safe to log. `res` as a whole is not.
why: Each store answers to a different attacker, and the log answers to none: whatever goes into it has left the phone. Root malware on a running phone can still use the refresh token, which is why Part V makes a stolen token less useful instead of hiding it better.

## text | registration | Repair the client registration
see: redirects

This is what the identity provider and the web server hold for WorkSphere's two native clients. Repair it, following the chapter.

Facts you need: the iOS app is `EXAMPLE1234.example.worksphere.mobile`. The mobile callback is `/oauth/mobile-callback` on `app.worksphere.example`, and the app claims no other path. The desktop app listens on a random loopback port with the path `/callback`; a loopback address is registered without a port. In a registration, `token_endpoint_auth_method: "none"` means that the client cannot authenticate. `skip_interaction` lets the provider answer without showing the user anything.

```json starter
{
  "clients": [
    {
      "client_id": "ws-mobile",
      "token_endpoint_auth_method": "client_secret_post",
      "client_secret": "EXAMPLE-obfuscated-in-the-binary",
      "require_pkce": false,
      "skip_interaction": true,
      "redirect_uris": ["https://app.worksphere.example/oauth/mobile-callback", "worksphere://callback"]
    },
    {
      "client_id": "ws-desktop",
      "token_endpoint_auth_method": "none",
      "require_pkce": true,
      "skip_interaction": false,
      "redirect_uris": ["http://localhost:8080/callback"]
    }
  ],
  "apple-app-site-association": {
    "applinks": { "details": [{ "appIDs": ["example.worksphere.mobile"], "components": [{ "/": "*" }] }] }
  }
}
```

```ts tests
const read = (): any => { try { return JSON.parse(answer); } catch (e) { throw new Error(`the answer is not valid JSON: ${(e as Error).message}`); } };
const client = (id: string): any => { const c = read().clients?.find((x: any) => x.client_id === id); assert.ok(c, `the client ${id} is missing`); return c; };
test('no native client pretends to have a secret', () => {
  for (const id of ['ws-mobile', 'ws-desktop']) {
    assert.equal(client(id).token_endpoint_auth_method, 'none', `${id}: a secret in every copy of an app proves nothing`);
    assert.ok(!('client_secret' in client(id)), `${id} still has a client_secret`);
  }
});
test('PKCE is required, and nobody is signed in silently', () => {
  for (const id of ['ws-mobile', 'ws-desktop']) {
    assert.equal(client(id).require_pkce, true, `${id}: PKCE is all that protects a stolen code`);
    assert.equal(client(id).skip_interaction, false, `${id}: any app can use this client_id, so the user has to see the request`);
  }
});
test('the mobile code can go to the claimed link only', () => {
  assert.deepEqual(client('ws-mobile').redirect_uris, ['https://app.worksphere.example/oauth/mobile-callback'], 'one address that nobody else can receive');
});
test('the desktop code goes to a loopback address, by number and without a port', () => {
  const uris: string[] = client('ws-desktop').redirect_uris;
  assert.ok(uris.length > 0 && uris.every((u) => /^http:\/\/(127\.0\.0\.1|\[::1\])\/callback$/.test(u)), `${uris.join(', ')}: use the loopback IP address, because a name can be resolved to somewhere else`);
});
test('the association file names the app in full and claims one path', () => {
  const details = read()['apple-app-site-association']?.applinks?.details ?? [];
  assert.equal(details.length, 1);
  assert.deepEqual(details[0].appIDs, ['EXAMPLE1234.example.worksphere.mobile'], 'the team prefix belongs to the app ID');
  assert.deepEqual(details[0].components.map((c: any) => c['/']), ['/oauth/mobile-callback'], 'the app claims the callback, not the whole website');
});
```

```json solution
{
  "clients": [
    {
      "client_id": "ws-mobile",
      "token_endpoint_auth_method": "none",
      "require_pkce": true,
      "skip_interaction": false,
      "redirect_uris": ["https://app.worksphere.example/oauth/mobile-callback"]
    },
    {
      "client_id": "ws-desktop",
      "token_endpoint_auth_method": "none",
      "require_pkce": true,
      "skip_interaction": false,
      "redirect_uris": ["http://127.0.0.1/callback", "http://[::1]/callback"]
    }
  ],
  "apple-app-site-association": {
    "applinks": { "details": [{ "appIDs": ["EXAMPLE1234.example.worksphere.mobile"], "components": [{ "/": "/oauth/mobile-callback" }] }] }
  }
}
```

```json wrong | Keeps the old scheme registered as a fallback, and with it the hole
{
  "clients": [
    { "client_id": "ws-mobile", "token_endpoint_auth_method": "none", "require_pkce": true, "skip_interaction": false,
      "redirect_uris": ["https://app.worksphere.example/oauth/mobile-callback", "worksphere://callback"] },
    { "client_id": "ws-desktop", "token_endpoint_auth_method": "none", "require_pkce": true, "skip_interaction": false,
      "redirect_uris": ["http://127.0.0.1/callback"] }
  ],
  "apple-app-site-association": { "applinks": { "details": [{ "appIDs": ["EXAMPLE1234.example.worksphere.mobile"], "components": [{ "/": "/oauth/mobile-callback" }] }] } }
}
```

```json wrong | Registers localhost for the desktop app
{
  "clients": [
    { "client_id": "ws-mobile", "token_endpoint_auth_method": "none", "require_pkce": true, "skip_interaction": false,
      "redirect_uris": ["https://app.worksphere.example/oauth/mobile-callback"] },
    { "client_id": "ws-desktop", "token_endpoint_auth_method": "none", "require_pkce": true, "skip_interaction": false,
      "redirect_uris": ["http://localhost/callback"] }
  ],
  "apple-app-site-association": { "applinks": { "details": [{ "appIDs": ["EXAMPLE1234.example.worksphere.mobile"], "components": [{ "/": "/oauth/mobile-callback" }] }] } }
}
```

hint: Go through the file line by line and ask what each value would let Eve do.
hint: Four things change for `ws-mobile`, one for `ws-desktop`, and two in the association file.
why: Most of the hardening of a native app is here and not in the app. A registration that still lists an old redirect URI keeps the old attack alive for every version ever shipped.

## code | route | Be the operating system
see: redirects

A redirect arrives, and the phone must decide which app opens. Write `receivers(url, apps, files)`, which returns the names of all apps that may get it.

- For a private-use scheme such as `worksphere://`, that is every app that registered the scheme.
- For an `https` URL, an app needs two things. It claims exactly this host and path in `links`, and the association file of **that host** lists the app with the same `pkg` and the same `cert`.
- When no app qualifies, return `['browser']`.

```ts setup
interface App { name: string; pkg: string; cert: string; schemes: string[]; links: string[] } // links: "host/path"
type Files = Record<string, { pkg: string; cert: string }[]>; // host -> the apps its association file names
```

```ts starter
function receivers(url: string, apps: App[], files: Files): string[] {
  const { protocol, host, pathname } = new URL(url);
  const found = apps.filter((app) => app.schemes.includes(protocol.slice(0, -1)) || app.links.includes(host + pathname));
  return found.map((app) => app.name);
}
```

```ts tests
const CALLBACK = 'app.worksphere.example/oauth/mobile-callback';
const real: App = { name: 'WorkSphere', pkg: 'example.worksphere.mobile', cert: 'WS-CERT', schemes: ['worksphere'], links: [CALLBACK] };
const eve: App = { name: 'WS Quick Notes', pkg: 'example.mallory.notes', cert: 'EVE-CERT', schemes: ['worksphere'], links: [CALLBACK, 'cal.mallory.example/cb'] };
const files: Files = {
  'app.worksphere.example': [{ pkg: 'example.worksphere.mobile', cert: 'WS-CERT' }],
  'cal.mallory.example': [{ pkg: 'example.mallory.notes', cert: 'EVE-CERT' }],
};
const link = `https://${CALLBACK}?code=EXAMPLE-C&state=S`;
test('a private-use scheme belongs to whoever registered it', () => {
  assert.deepEqual(receivers('worksphere://callback?code=EXAMPLE-C', [eve, real], files).sort(), ['WS Quick Notes', 'WorkSphere'].sort());
});
test('a claimed link reaches the app that the domain names', () => {
  assert.deepEqual(receivers(link, [eve, real], files), ['WorkSphere']);
});
test('a copy of WorkSphere signed by Eve does not count', () => {
  const copy: App = { ...real, name: 'WorkSphere (repackaged)', cert: 'EVE-CERT' };
  assert.deepEqual(receivers(link, [copy], files), ['browser'], 'the package name is right, the signing certificate is not');
});
test('without a valid association file, the browser opens the page', () => {
  assert.deepEqual(receivers(link, [eve, real], {}), ['browser']);
  assert.deepEqual(receivers(link, [], files), ['browser'], 'the app is not installed');
});
test('other pages of the site stay in the browser', () => {
  assert.deepEqual(receivers('https://app.worksphere.example/projects/p_19', [real], files), ['browser']);
});
test('Eve\'s own domain can only speak for itself', () => {
  assert.deepEqual(receivers('https://cal.mallory.example/cb', [eve, real], files), ['WS Quick Notes']);
});
test('another app of the same developer does not count either', () => {
  const sister: App = { ...real, name: 'WorkSphere Beta', pkg: 'example.worksphere.beta' };
  assert.deepEqual(receivers(link, [sister], files), ['browser'], 'the certificate is right, the package is not');
});
```

```ts solution
function receivers(url: string, apps: App[], files: Files): string[] {
  const { protocol, host, pathname } = new URL(url);
  const listed = files[host] ?? [];
  const found = apps.filter((app) =>
    protocol === 'https:'
      ? app.links.includes(host + pathname) && listed.some((entry) => entry.pkg === app.pkg && entry.cert === app.cert)
      : app.schemes.includes(protocol.slice(0, -1)));
  return found.length > 0 ? found.map((app) => app.name) : ['browser'];
}
```

```ts wrong | Accepts an app that is named in any association file, also in Eve's own
function receivers(url: string, apps: App[], files: Files): string[] {
  const { protocol, host, pathname } = new URL(url);
  const listed = Object.values(files).flat();
  const found = apps.filter((app) => protocol === 'https:'
    ? app.links.includes(host + pathname) && listed.some((e) => e.pkg === app.pkg && e.cert === app.cert)
    : app.schemes.includes(protocol.slice(0, -1)));
  return files[host] && found.length > 0 ? found.map((a) => a.name) : ['browser'];
}
```

```ts wrong | Checks the package name and not who signed the app
function receivers(url: string, apps: App[], files: Files): string[] {
  const { protocol, host, pathname } = new URL(url);
  const found = apps.filter((app) => protocol === 'https:'
    ? app.links.includes(host + pathname) && (files[host] ?? []).some((e) => e.pkg === app.pkg)
    : app.schemes.includes(protocol.slice(0, -1)));
  return found.length > 0 ? found.map((a) => a.name) : ['browser'];
}
```

hint: Look the file up under the host of the URL: `files[host] ?? []`.
hint: An app's own claim is worth nothing until the domain confirms it.
why: Look at the first two tests together. Eve starts a login with the public `client_id` and her own verifier, so PKCE is on her side. With the scheme, the code may reach her. With the claimed link, it reaches WorkSphere, which finds a state it never sent and drops the code.

## code | refresh | Refresh once, however many screens ask
see: api

Write `Client.get(path)`. `deps.fetchApi(path, token)` calls the API. `deps.refresh()` sends the stored refresh token, stores what comes back and returns a new access token. `deps.signIn()` clears the tokens and opens the browser.

- Any status but `401` goes back to the caller as it is.
- After a `401`, get a newer access token and try once more. All callers share one refresh. A caller whose `401` arrives when a newer token is already there uses that one.
- If the second try is a `401` too, call `signIn()` and return that reply.
- If the refresh throws `InvalidGrant`, call `signIn()` once, however many callers wait, and return each caller's `401`. Any other error goes to the callers. Dana stays signed in, and the next request may try again.

```ts setup
class InvalidGrant extends Error {}
interface Reply { status: number; path: string }
interface Deps { fetchApi(path: string, token: string): Promise<Reply>; refresh(): Promise<string>; signIn(): void }
const wait = async (steps: number) => { for (let i = 0; i < steps; i += 1) await null; };
// The API and an identity provider that rotates refresh tokens: the second use of an old one ends the family.
class World implements Deps {
  accepted = 'AT1'; calls = 0; refreshes = 0; signIns = 0;
  offline = false; revoked = false; forbidden = new Set<string>(); slow = new Set<string>();
  private stored = 'RT1'; private current = 'RT1'; private n = 1;
  async fetchApi(path: string, token: string): Promise<Reply> {
    this.calls += 1;
    const status = this.revoked || token !== this.accepted ? 401 : this.forbidden.has(path) ? 403 : 200;
    await wait(this.slow.has(path) ? 60 : 3);
    return { status, path };
  }
  async refresh(): Promise<string> {
    this.refreshes += 1;
    const sent = this.stored;
    await wait(5);
    if (this.offline) throw new Error('network down');
    if (this.revoked || sent !== this.current) { this.revoked = true; throw new InvalidGrant('invalid_grant'); }
    this.n += 1; this.stored = this.current = `RT${this.n}`; this.accepted = `AT${this.n}`;
    return this.accepted;
  }
  signIn() { this.signIns += 1; }
}
```

```ts starter
class Client {
  constructor(private deps: Deps, private token: string) {}

  async get(path: string): Promise<Reply> {
    const reply = await this.deps.fetchApi(path, this.token);
    if (reply.status === 401 || reply.status === 403) {
      this.token = await this.deps.refresh();
      return this.deps.fetchApi(path, this.token);
    }
    return reply;
  }
}
```

```ts tests
const expired = () => { const world = new World(); world.accepted = 'none'; return { world, client: new Client(world, 'AT1') }; };
const screens = ['/projects', '/tasks', '/inbox'];
test('a valid token needs no refresh, and an expired one needs one', async () => {
  const world = new World();
  assert.equal((await new Client(world, 'AT1').get('/projects')).status, 200);
  assert.equal(world.refreshes, 0);
  const old = expired();
  assert.equal((await old.client.get('/projects')).status, 200);
  assert.deepEqual([old.world.refreshes, old.world.calls], [1, 2], 'refreshes and API calls');
});
test('three screens at once share one refresh, and Dana stays signed in', async () => {
  const { world, client } = expired();
  const replies = await Promise.all(screens.map((p) => client.get(p)));
  assert.equal(world.refreshes, 1, 'refreshes; with rotation, the second one looks like a stolen token');
  assert.deepEqual(replies, screens.map((path) => ({ status: 200, path })), 'each screen gets its own answer');
  assert.equal(world.signIns, 0);
});
test('a slow 401 finds the newer token already there', async () => {
  const { world, client } = expired();
  world.slow.add('/export');
  const [slow] = await Promise.all([client.get('/export'), client.get('/projects')]);
  assert.equal(slow.status, 200);
  assert.equal(world.refreshes, 1, 'refreshes; the first request had already brought a new token');
});
test('a 403 is an answer, not a problem with the token', async () => {
  const world = new World();
  world.forbidden.add('/projects/p_12');
  assert.equal((await new Client(world, 'AT1').get('/projects/p_12')).status, 403);
  assert.deepEqual([world.refreshes, world.calls], [0, 1], 'refreshes and API calls');
});
test('a revoked refresh token leads to one sign-in page, not three', async () => {
  const { world, client } = expired();
  world.revoked = true;
  const replies = await Promise.all(screens.map((p) => client.get(p)));
  assert.deepEqual(replies.map((r) => r.status), [401, 401, 401]);
  assert.deepEqual([world.refreshes, world.signIns], [1, 1], 'refreshes and sign-in pages');
});
test('a tunnel is not a logout', async () => {
  const { world, client } = expired();
  world.offline = true;
  await assert.rejects(() => client.get('/projects'), /network down/);
  assert.equal(world.signIns, 0, 'sign-in pages opened because of a network error');
  world.offline = false;
  assert.equal((await client.get('/projects')).status, 200, 'the next request, back online');
});
test('when a fresh token is refused as well, stop', async () => {
  const world = new World();
  const stubborn: Deps = { fetchApi: async (path) => { world.calls += 1; if (world.calls > 20) throw new Error('the client keeps retrying'); return { status: 401, path }; }, refresh: () => world.refresh(), signIn: () => world.signIn() };
  assert.equal((await new Client(stubborn, 'AT1').get('/projects')).status, 401);
  assert.deepEqual([world.calls, world.signIns], [2, 1], 'API calls and sign-in pages');
});
```

```ts solution
class Client {
  private running: Promise<string | null> | null = null;
  constructor(private deps: Deps, private token: string) {}

  // One refresh for everyone who asks while it runs. null means: sign in again.
  private newer(): Promise<string | null> {
    this.running ??= this.deps.refresh()
      .then((token) => { this.token = token; return token; }, (error) => {
        if (!(error instanceof InvalidGrant)) throw error;
        this.deps.signIn();
        return null;
      })
      .finally(() => { this.running = null; });
    return this.running;
  }

  async get(path: string): Promise<Reply> {
    const used = this.token;
    const first = await this.deps.fetchApi(path, used);
    if (first.status !== 401) return first;
    const token = this.token !== used ? this.token : await this.newer();
    if (token === null) return first;
    const second = await this.deps.fetchApi(path, token);
    if (second.status === 401) this.deps.signIn();
    return second;
  }
}
```

```ts wrong | Every request refreshes for itself, which rotation takes for theft
class Client {
  constructor(private deps: Deps, private token: string) {}
  async get(path: string): Promise<Reply> {
    const first = await this.deps.fetchApi(path, this.token);
    if (first.status !== 401) return first;
    try { this.token = await this.deps.refresh(); } catch (e) {
      if (!(e instanceof InvalidGrant)) throw e;
      this.deps.signIn();
      return first;
    }
    const second = await this.deps.fetchApi(path, this.token);
    if (second.status === 401) this.deps.signIn();
    return second;
  }
}
```

```ts wrong | Treats every failed refresh as a logout, so a train tunnel signs Dana out
class Client {
  private running: Promise<string | null> | null = null;
  constructor(private deps: Deps, private token: string) {}
  async get(path: string): Promise<Reply> {
    const used = this.token;
    const first = await this.deps.fetchApi(path, used);
    if (first.status !== 401) return first;
    if (this.token === used) {
      this.running ??= this.deps.refresh().then((t) => { this.token = t; return t; }, () => { this.deps.signIn(); return null; }).finally(() => { this.running = null; });
      if (await this.running === null) return first;
    }
    const second = await this.deps.fetchApi(path, this.token);
    if (second.status === 401) this.deps.signIn();
    return second;
  }
}
```

```ts wrong | Shares the refresh but forgets that a late 401 may be about an older token
class Client {
  private running: Promise<string | null> | null = null;
  constructor(private deps: Deps, private token: string) {}
  async get(path: string): Promise<Reply> {
    const first = await this.deps.fetchApi(path, this.token);
    if (first.status !== 401) return first;
    this.running ??= this.deps.refresh().then((t) => { this.token = t; return t; }, (e) => {
      if (!(e instanceof InvalidGrant)) throw e;
      this.deps.signIn();
      return null;
    }).finally(() => { this.running = null; });
    const token = await this.running;
    if (token === null) return first;
    const second = await this.deps.fetchApi(path, token);
    if (second.status === 401) this.deps.signIn();
    return second;
  }
}
```

hint: Keep the promise of the running refresh in a field, and start a new one only when the field is empty: `this.running ??= …`.
hint: Remember which token the request used. If `this.token` has changed by the time the 401 arrives, someone else has already refreshed.
hint: Calling `signIn()` inside the shared promise makes it happen once for all who wait.
why: In Stage 3 a second refresh is only waste. Once refresh tokens rotate, the identity provider cannot tell three impatient screens from a thief, and it ends the whole family. The client that signs Dana out most often is usually her own.
