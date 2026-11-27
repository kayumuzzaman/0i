/* Chapter 19 lab: what an attacker obtains, from where and for how long, per architecture.
   Fixed text only; nothing is sent or stored. The markup carries the default (spa-ls + xss). */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  var NOTHING = ['Nothing', 'n/a', 'n/a'];
  var T = {
    'spa-ls': {
      xss: ['Access and refresh tokens', 'Anywhere', 'Up to 30 days', 'One line of injected JavaScript reads localStorage and sends both tokens away. The refresh token mints new access tokens from the attacker’s machine until it expires or is revoked, long after Dana closes the tab. The attacker could also run a new silent flow for a fresh set.'],
      ext: ['Access and refresh tokens', 'Anywhere', 'Up to 30 days', 'A content script runs in the page and reads localStorage exactly as XSS would. Extensions with broad host permissions are an XSS that the user installed.'],
      net: NOTHING.concat(['With HTTPS and HSTS on every hop, tokens never cross the wire readable. If any page were served over plain HTTP, the attacker could inject script, which turns this into the XSS case.']),
      laptop: ['Refresh token from the profile', 'Anywhere', 'Up to 30 days', 'localStorage is written to disk in the browser profile, and RFC 10017 notes it is not guaranteed to be encrypted at rest. Revoking the refresh token at the identity provider is the only remedy.'],
      csrf: NOTHING.concat(['The browser never attaches an Authorization header by itself, so a cross-site page has no ambient credential to abuse. This is the one row where the SPA does best.'])
    },
    'spa-mem': {
      xss: ['Current access token, and a new token set via a silent flow', 'Anywhere', '15 minutes, or up to 30 days via a new flow', 'The worker protects the app’s own refresh token, but the script can take each access token the page receives and, because the app is a public client, run its own silent authorization flow for a complete set (RFC 10017 §5.1.3).'],
      ext: ['Current access token, and a new token set via a silent flow', 'Anywhere', '15 minutes, or up to 30 days via a new flow', 'A content script has the same reach as injected page script, plus the cookie API, which includes the identity provider’s session cookie.'],
      net: NOTHING.concat(['Nothing crosses the wire in readable form while TLS is intact. The architectures differ in what the endpoint leaks, not the network.']),
      laptop: ['No stored tokens; possibly a silent sign-in', 'The stolen laptop', 'As long as the IdP session lasts', 'Memory and the worker are gone once the browser closes. But if the identity provider’s persistent session cookie is in the profile, opening the app may sign the thief in without a password.'],
      csrf: NOTHING.concat(['No ambient credential reaches the API. The identity provider’s own endpoints have their own CSRF protections.'])
    },
    tmb: {
      xss: ['Current access tokens, and new ones from the backend', 'Anywhere, one token at a time', '15 minutes per token, renewable while the page runs', 'The refresh token stays in the backend’s session, and the backend is a confidential client, so a new silent flow is useless to the attacker. But each access token the page receives can be stolen, and the script can ask the backend for more while Dana’s tab is open.'],
      ext: ['The HttpOnly session cookie, so fresh access tokens on demand', 'Anywhere', 'Until the session ends (7 days idle, 30 absolute)', 'The extension cookie API returns HttpOnly cookies. With the session cookie the attacker can ask the backend for access tokens from their own machine until the session is revoked or expires.'],
      net: NOTHING.concat(['Secure cookies and HTTPS on every hop leave nothing readable on the wire.']),
      laptop: ['The persistent session cookie', 'Anywhere', 'Until the session ends (7 days idle, 30 absolute)', 'A session cookie in a readable profile is a working credential. Sign out everywhere and idle timeouts limit the damage.'],
      csrf: NOTHING.concat(['A cross-site page cannot read the backend’s token response (CORS), and SameSite plus a custom header keep the cookie from authorizing its requests.'])
    },
    bff: {
      xss: ['No credential; it can act through the BFF', 'Only the victim’s open tab', 'While the page stays open', 'There is no token in the page to take. The script can call /bff/ routes as Dana, which the browser decorates with the cookie: client hijacking. It ends when she closes the tab. Preventing the script (CSP, output encoding) is the only fix.'],
      ext: ['The HttpOnly session cookie', 'Anywhere', 'Until the session ends (7 days idle, 30 absolute)', 'HttpOnly stops page script, not extensions with cookie permission. With the cookie the attacker drives the BFF from elsewhere, but still never sees an OAuth token. Server-side revocation ends it on the next request.'],
      net: NOTHING.concat(['The cookie is Secure and every hop is HTTPS with HSTS. The access token exists only on the server-to-API connection.']),
      laptop: ['The persistent session cookie', 'Anywhere', 'Until the session ends (7 days idle, 30 absolute)', 'A readable profile yields the session cookie. Revoking the session server-side stops it immediately, which is easier than chasing tokens.'],
      csrf: NOTHING.concat(['SameSite keeps the cookie off cross-site requests, a form cannot add the custom header, and Sec-Fetch-Site: cross-site is rejected. RFC 10017 makes this defense a MUST for BFFs.'])
    },
    ssr: {
      xss: ['No credential; it can act through the page', 'Only the victim’s open tab', 'While the page stays open', 'The script can read what Dana sees and submit forms, even reading the CSRF token from the DOM. It cannot read __Host-ws_sid or any token, so it leaves with data, not credentials.'],
      ext: ['The HttpOnly session cookie', 'Anywhere', 'Until the session ends (7 days idle, 30 absolute)', 'The extension cookie API reads __Host-ws_sid. Sign out everywhere, the per-request status check and idle timeouts end it.'],
      net: NOTHING.concat(['Secure cookie, HTTPS and HSTS: nothing readable on the wire.']),
      laptop: ['The persistent session cookie', 'Anywhere', 'Until the session ends (7 days idle, 30 absolute)', 'Same as the BFF: a cookie in a readable profile is a working session until it is revoked or expires.'],
      csrf: NOTHING.concat(['Part I’s defenses apply: SameSite=Lax, the Fetch Metadata and Origin check, and synchronizer tokens on forms.'])
    }
  };
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="token-explorer"]'), function (root) {
    H.bind(root, function () {
      var a = root.querySelector('[name="arch"]').value, k = root.querySelector('[name="attacker"]').value;
      var r = (T[a] || {})[k];
      if (!r) return;
      H.out(root, 'gets', r[0]); H.out(root, 'where', r[1]); H.out(root, 'time', r[2]); H.out(root, 'why', r[3]);
    });
  });
})();
