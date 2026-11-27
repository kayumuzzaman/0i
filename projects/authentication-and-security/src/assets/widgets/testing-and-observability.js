/* Chapter 36 lab: diagnose a failure. The reader picks a symptom and steps through the evidence in order.
   Guidance only: nothing is entered, sent or stored. The markup shows the default symptom with every check visible. */
(function () {
  'use strict';
  var C = {
    invalid_token: {
      checks: [
        ['Find the API’s log line for the request ID.', 'Look for the rejection reason. If it says <code>expired</code>, <code>audience</code>, <code>issuer</code>, <code>signature</code> or <code>kid</code>, go to the matching check; the client only ever sees <code>invalid_token</code>.'],
        ['Expired: compare times.', 'Compare the token’s <code>iat</code> and <code>exp</code> from the identity provider’s issuance record (by <code>jti</code>) with the API host’s clock. A fresh token rejected as expired means clock skew on that host; check the clock-offset metric and time sync. An old token means the client did not refresh before use.'],
        ['Audience or issuer: compare configuration.', 'Compare the token’s <code>aud</code> and <code>iss</code> with the service’s configured values. A staging issuer, another service’s audience, or an ID token (no <code>typ: at+jwt</code>) sent to the API are the usual findings.'],
        ['Signature or kid: compare keys.', 'Check the token’s <code>kid</code> against the JWKS the service fetched. Unknown <code>kid</code> after a rotation means a stale cache or a too-strict refetch limit; a <code>kid</code> never published anywhere means a forged or foreign token, which is a security event.']
      ],
      verdict: 'Most likely: clock skew on one host, a token for the wrong audience, or a key rotation the service has not caught up with. Raising clock tolerance hides skew instead of fixing it.'
    },
    invalid_grant: {
      checks: [
        ['Read the identity provider’s event for the failed request.', 'Find it by client ID, subject and time. It records the cause the client cannot see: reused, revoked, expired, user disabled, or (at code exchange) a reused code or a different <code>redirect_uri</code>.'],
        ['Reused: look for a second presenter.', 'An <code>authn_token_reuse</code> event means two parties presented tokens from one family. Two tabs or a retry after a timeout on the same device is a client bug: serialize refreshes. Different IPs or devices is possible theft: contain first (Chapter 35).'],
        ['Revoked or disabled: find who and why.', 'Family revocation carries a reason: logout, password change, admin disable, SCIM deprovisioning, reuse detection. If none matches the user’s story, treat it as an incident.'],
        ['Expired: check the family limits.', 'A family past 30 days idle or 90 days absolute fails by design. The client should send the user to sign in, not retry.'],
        ['At code exchange: compare the request with the authorization request.', 'The <code>redirect_uri</code> must equal the one sent to <code>/authorize</code>, the code is single use and lives 60 seconds, and the PKCE verifier must match. A double-submitted callback is the classic cause.']
      ],
      verdict: 'Most likely: a client refreshing twice in parallel, a family revoked by a lifecycle event, or a reused authorization code. Never retry invalid_grant in a loop: it cannot succeed.'
    },
    kid: {
      checks: [
        ['Read the token header.', 'Note the <code>kid</code> and <code>alg</code> (decoding a header is safe; never paste the whole token anywhere). WorkSphere’s current key is <code>ws-2026-10</code>; the next is <code>ws-2027-01</code>.'],
        ['Compare with the published JWKS.', 'Fetch <code>https://id.worksphere.example/.well-known/jwks.json</code>. If the <code>kid</code> is there, the service’s cache is stale; if not, the token came from another issuer or environment, or was forged.'],
        ['Check the service’s JWKS cache and refetch rule.', 'An unknown <code>kid</code> should trigger one rate-limited refetch. Look for refetch failures or a cooldown longer than the rotation overlap.'],
        ['Check the rotation timeline.', 'The new key must be published, and caches given time to fetch it, before the identity provider signs with it. Signing first is the usual cause of a burst of failures right after rotation (Chapter 25).']
      ],
      verdict: 'Most likely: a key used for signing before every cache had it, or a cache that cannot refetch. A kid that was never published is a security event, not a cache bug.'
    },
    redirect: {
      checks: [
        ['Read the identity provider’s error page or log.', 'It must not redirect to an unregistered URI, so the user sees its error page. Its log names the client and the rejected value.'],
        ['Compare the strings exactly.', 'Registered and sent values must match exactly: scheme, host, port, path and trailing slash. <code>https://app.worksphere.example/auth/callback</code> and <code>…/auth/callback/</code> are different URIs.'],
        ['Check what built the URI.', 'A reverse proxy that terminates TLS can make the app think it runs on <code>http</code>; a new environment’s host may not be registered. Configure the redirect URI explicitly rather than deriving it from the request.'],
        ['Never widen the registration to fix it.', 'Wildcards and prefix matching are how redirect URI attacks work (Chapter 17). Register the exact new value.']
      ],
      verdict: 'Most likely: a trailing slash, an http scheme behind a proxy, or an unregistered environment. The fix is an exact registration, never a pattern.'
    },
    cors: {
      checks: [
        ['Open the network panel, not the console.', 'Find the request. Is there a response with a status? If yes, the server answered and the browser hid the answer from script.'],
        ['Read the status and the server log by request ID.', 'A 401, 403 or 500 behind a CORS error is the real problem. Fix it there first.'],
        ['Check the CORS headers on error responses.', 'Error paths often skip the middleware that adds <code>Access-Control-Allow-Origin</code>. Every response the page may read, errors included, needs the same headers.'],
        ['Check the preflight and credentials.', 'An <code>OPTIONS</code> preflight must succeed without authentication. With <code>credentials: \'include\'</code> the server must name the origin exactly and send <code>Access-Control-Allow-Credentials: true</code>; a wildcard origin is refused.']
      ],
      verdict: 'Most likely: an error response without CORS headers, or a preflight that requires authentication. CORS never authenticated anyone; it decides what script may read.'
    },
    cookie: {
      checks: [
        ['Look at the request headers in the network panel.', 'If the cookie is absent from the request, the browser withheld it; the server is not the problem yet.'],
        ['Check the cookie’s attributes.', '<code>__Host-</code> cookies need <code>Secure</code>, <code>Path=/</code> and no <code>Domain</code>. A <code>Secure</code> cookie is never sent over plain http, and a cookie for another host is never sent.'],
        ['Check the request’s site context.', '<code>SameSite=Lax</code> withholds the cookie on cross-site subrequests and cross-site POSTs; <code>Strict</code> also on cross-site navigation. A login or callback that arrives as a cross-site POST loses it by design.'],
        ['Check third-party context.', 'Inside an iframe on another site the cookie is third-party. Safari and Firefox block or partition those by default; users can block them in Chrome. Silent renew in a hidden iframe breaks here.'],
        ['Only then check the server.', 'If the cookie was sent, look up the session by its hash: expired, revoked, or a store the instance cannot reach.']
      ],
      verdict: 'Most likely: SameSite on a cross-site request, a third-party context, or a Secure or __Host- rule. Read the request before suspecting the session store.'
    }
  };

  function main() {
    Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="diagnose"]'), function (root) {
      var select = root.querySelector('select[name="symptom"]');
      var list = root.querySelector('[data-out="checks"]');
      var progress = root.querySelector('[data-out="progress"]');
      var verdict = root.querySelector('[data-out="verdict"]');
      if (!select || !list || !progress) return;
      var shown = 1;
      var bar = document.createElement('p');
      bar.style.display = 'flex'; bar.style.gap = '.5rem'; bar.style.flexWrap = 'wrap';
      function button(text) { var b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost small'; b.textContent = text; bar.appendChild(b); return b; }
      var prev = button('Previous check'), next = button('Next check'), all = button('Show all');
      list.parentNode.appendChild(bar);
      function render() {
        var c = C[select.value] || C.invalid_token, n = c.checks.length;
        shown = Math.max(1, Math.min(shown, n));
        list.innerHTML = c.checks.map(function (k, i) {
          return '<li' + (i < shown ? '' : ' hidden') + (i === shown - 1 && shown < n ? ' style="border-left:3px solid var(--sig);padding-left:.5rem"' : '') + '><b>' + k[0] + '</b> ' + k[1] + '</li>';
        }).join('');
        progress.innerHTML = '<b>Check ' + shown + ' of ' + n + '.</b> ' + (shown < n ? 'Rule this out before moving on.' : 'All checks shown.');
        verdict.textContent = shown >= n ? c.verdict : 'Keep going: the likely causes appear after the last check.';
        prev.disabled = shown <= 1; next.disabled = shown >= n; all.disabled = shown >= n;
      }
      select.addEventListener('change', function () { shown = 1; render(); });
      prev.addEventListener('click', function () { shown -= 1; render(); });
      next.addEventListener('click', function () { shown += 1; render(); });
      all.addEventListener('click', function () { shown = 99; render(); });
      render();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', main); else main();
})();
