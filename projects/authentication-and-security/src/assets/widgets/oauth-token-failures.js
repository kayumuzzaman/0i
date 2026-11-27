/* Chapter 34 lab: review an OAuth client and authorization server configuration against
   RFC 9700 (OAuth 2.0 Security BCP) and RFC 8725 (JWT BCP). Each setting maps to one failure in
   the chapter's catalog. It reviews choices only; it sends and stores nothing.
   The markup carries the output for the default choices (WorkSphere's configuration). */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  // [field, good value, label, requirement level, what the weaker choice leaves open]
  var RULES = [
    ['redirect', 'exact', 'Redirect URIs compared by exact string match', 'MUST (RFC 9700 2.1)', 'Pattern or prefix matching lets a crafted redirect URI deliver the code somewhere the client does not control.'],
    ['pkce', 'required', 'PKCE required, S256 only, verifier rejected without a challenge', 'MUST for public clients and for downgrade protection (RFC 9700 2.1.1)', 'Without enforced PKCE a stolen code can be redeemed or injected, and a downgrade goes undetected.'],
    ['csrf', 'bound', 'state (or PKCE or nonce) bound to the browser session and single use', 'MUST prevent CSRF (RFC 9700 2.1)', 'A callback that does not check a session-bound value accepts a response the user never started.'],
    ['iss', 'checked', 'iss response parameter checked when more than one authorization server is used', 'REQUIRED mix-up defense (RFC 9700 2.1)', 'With several providers, a response can be attributed to the wrong one.'],
    ['jwt', 'strict', 'Access tokens validated with a fixed algorithm, issuer, audience and expiry', 'RFC 8725 3.1, 3.8, 3.9', 'Trusting the token header’s alg or skipping aud lets a token meant for another service, or a forged one, pass.'],
    ['refresh', 'bound', 'Public-client refresh tokens sender-constrained (DPoP) or rotated with reuse detection', 'MUST (RFC 9700 2.2.2)', 'A leaked plain bearer refresh token keeps minting access tokens until it expires.'],
    ['scopes', 'minimal', 'Scopes and audience limited to what the client needs', 'SHOULD (RFC 9700 2.3)', 'An over-scoped token turns any leak into a larger one.'],
    ['logs', 'redacted', 'Tokens, codes and secrets redacted from logs, URLs and error messages', 'Best practice (RFC 9700 4.2, 4.3)', 'A credential written to a log or URL is readable by everyone who can read that log or history.']
  ];
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="oauth-review"]'), function (root) {
    var listEl = root.querySelector('[data-out="list"]');
    H.bind(root, function () {
      var met = 0, open = [];
      if (listEl) listEl.textContent = '';
      RULES.forEach(function (r) {
        var el = root.querySelector('[name="' + r[0] + '"]');
        var ok = el && el.value === r[1];
        if (ok) met += 1; else open.push(r[2]);
        if (listEl) {
          var li = H.make('li');
          li.textContent = (ok ? 'Met: ' : 'Gap: ') + r[2] + ' (' + r[3] + ').' + (ok ? '' : ' ' + r[4]);
          listEl.appendChild(li);
        }
      });
      H.out(root, 'met', met + ' of ' + RULES.length);
      H.out(root, 'gaps', open.length ? String(open.length) : 'none');
      H.out(root, 'verdict', open.length === 0
        ? 'Every item matches RFC 9700 and RFC 8725 as this lab models them. Each one still needs a test in CI, because configuration drifts.'
        : 'This configuration leaves ' + open.length + ' catalog failure' + (open.length === 1 ? '' : 's') + ' open. Each gap above names the requirement and the test in this chapter that would catch it.');
    });
  });
})();
