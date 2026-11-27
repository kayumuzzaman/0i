/* Chapter 16 lab: PKCE from verifier to verdict.
   Generates a code verifier with crypto.getRandomValues, derives the S256 challenge with crypto.subtle.digest,
   builds the fictional ws-mobile authorization URL and simulates the identity provider's token endpoint.
   Nothing is sent anywhere: there is no fetch, no storage and no real server. All values are fictional.
   The markup carries the output for the default inputs (the RFC 7636 Appendix B example). */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var REDIRECT = 'https%3A%2F%2Fapp.worksphere.example%2Foauth%2Fmobile-callback';
  var CODE = 'EXAMPLE-code-4mT9wQ2zK7pR1vX8';
  var UNRESERVED = /^[A-Za-z0-9\-._~]{43,128}$/;
  var cryptoOk = !!(window.crypto && window.crypto.subtle && window.crypto.getRandomValues);

  function b64url(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function random(n) { var a = new Uint8Array(n); window.crypto.getRandomValues(a); return b64url(a); }
  function s256(text) {
    // ASCII(code_verifier): the verifier alphabet is ASCII, and TextEncoder gives the same bytes for it.
    return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (d) { return b64url(new Uint8Array(d)); });
  }
  function flip(v) {
    var i = Math.min(10, v.length - 1), c = v.charAt(i);
    return v.slice(0, i) + (c === 'A' ? 'B' : 'A') + v.slice(i + 1);
  }

  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="pkce-lab"]'), function (root) {
    var $ = function (sel) { return root.querySelector(sel); };
    var method = $('[name="method"]'), send = $('[name="send"]'), sent = $('[name="sent"]'), policy = $('[name="policy"]');
    var gen = $('[data-act="gen"]');
    var codes = root.querySelectorAll('.code pre code');
    var urlBox = codes[0], tokBox = codes[1];
    var st = {
      verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
      state: 'EXAMPLE-st-Jx3kq0Lr8vYw2nTb5HcZ',
      nonce: 'EXAMPLE-n-Qp7mV1sD4fGh9kLx0aWe'
    };
    var first = true, seq = 0;

    if (!cryptoOk) {
      H.out(root, 'cryptonote', 'This browser does not offer crypto.subtle on this page (it needs HTTPS or localhost), so the lab shows the RFC 7636 example values only.');
      if (gen) gen.disabled = true;
    }

    function sentValue() {
      if (send.value === 'real') return st.verifier;
      if (send.value === 'flip') return flip(st.verifier);
      if (send.value === 'none') return undefined;
      return sent.value.trim();
    }

    function render() {
      var my = ++seq;
      var m = method.value, strict = policy.value === 'strict';
      var v = sentValue();
      if (send.value !== 'custom') sent.value = v === undefined ? '' : v;
      var chalP = cryptoOk ? (m === 'S256' ? s256(st.verifier) : Promise.resolve(st.verifier))
                           : Promise.resolve(m === 'S256' ? 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM' : st.verifier);
      var recP = v === undefined ? Promise.resolve(null)
        : (m === 'S256' ? (cryptoOk ? s256(v) : Promise.resolve(v === st.verifier ? 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM' : '(needs crypto.subtle)')) : Promise.resolve(v));
      Promise.all([chalP, recP]).then(function (r) {
        if (my !== seq) return;
        var challenge = r[0], recomputed = r[1];
        H.out(root, 'verifier', st.verifier);
        H.out(root, 'challenge', challenge);
        H.out(root, 'p-state', st.state);
        H.out(root, 'p-nonce', st.nonce);
        H.out(root, 'p-challenge', challenge);
        H.out(root, 'p-method', m);

        var url = 'GET /authorize?response_type=code\n    &client_id=ws-mobile\n    &redirect_uri=' + REDIRECT +
          '\n    &scope=openid%20offline_access%20projects%3Aread%20projects%3Awrite\n    &state=' + st.state +
          '\n    &nonce=' + st.nonce + '\n    &code_challenge=' + challenge + '\n    &code_challenge_method=' + m +
          ' HTTP/1.1\nHost: id.worksphere.example';

        var exchange, verdict, rec;
        if (strict && m === 'plain') {
          rec = 'nothing: no code was issued';
          exchange = 'HTTP/1.1 302 Found\nLocation: https://app.worksphere.example/oauth/mobile-callback\n    ?error=invalid_request\n    &error_description=code_challenge_method%20not%20supported\n    &state=' + st.state + '\n    &iss=https%3A%2F%2Fid.worksphere.example\n\n(no code, so there is no token request)';
          verdict = 'Refused at the authorization endpoint. With plain, the challenge in the URL is the verifier itself, so anyone who saw the URL could redeem the code. The strict identity provider accepts S256 only and never issues a code for this request.';
        } else {
          var ok, reason;
          rec = recomputed === null ? 'nothing to recompute: no verifier was sent' : recomputed;
          if (v === undefined) {
            ok = !strict;
            reason = strict
              ? 'invalid_grant: this code was issued with a challenge, so a code_verifier is required. A stolen code is worthless.'
              : 'Tokens issued without any verifier. This is the missing-verifier failure: a lax server that treats PKCE as optional hands Dana’s tokens to whoever stole the code.';
          } else if (!UNRESERVED.test(v)) {
            ok = false;
            reason = 'invalid_grant: a code verifier must be 43 to 128 characters from A–Z, a–z, 0–9 and - . _ ~ (RFC 7636 §4.1).';
          } else if (recomputed !== challenge) {
            ok = false;
            reason = 'invalid_grant: ' + (m === 'S256' ? 'SHA-256 of the verifier received' : 'the verifier received') + ' does not equal the challenge stored with the code. Changing a single character changes the whole hash, so near misses do not exist.';
          } else {
            ok = true;
            reason = m === 'plain'
              ? 'Tokens issued, but note why this “works”: with plain, the verifier sent here is the same string that travelled in the URL. Anyone who observed the authorization request could have done the same.'
              : 'Tokens issued. SHA-256 of the verifier the app sent equals the challenge stored with the code, so the identity provider knows the request comes from the instance that started the flow.';
          }
          exchange = 'POST /token HTTP/1.1\nHost: id.worksphere.example\nContent-Type: application/x-www-form-urlencoded\n\n' +
            'grant_type=authorization_code&code=' + CODE + '\n&redirect_uri=' + REDIRECT + '\n&client_id=ws-mobile' +
            (v === undefined ? '' : '&code_verifier=' + encodeURIComponent(v)) + '\n\n' +
            (ok ? 'HTTP/1.1 200 OK\nCache-Control: no-store\n\n{ "access_token": "eyJhbGciOi…EXAMPLE", "token_type": "Bearer", "expires_in": 900, … }'
                : 'HTTP/1.1 400 Bad Request\nContent-Type: application/json\nCache-Control: no-store\n\n{ "error": "invalid_grant", "error_description": "PKCE verification failed" }');
          verdict = reason;
        }
        H.out(root, 'recomputed', rec);
        H.out(root, 'verdict', verdict);
        // Leave the highlighted markup in place until something changes.
        if (!first) { if (urlBox) urlBox.textContent = url; if (tokBox) tokBox.textContent = exchange; }
        first = false;
      });
    }

    sent.addEventListener('input', function () { send.value = 'custom'; first = false; render(); });
    [method, send, policy].forEach(function (el) { el.addEventListener('change', function () { first = false; render(); }); });
    if (gen) gen.addEventListener('click', function () {
      st.verifier = random(32); st.state = random(18); st.nonce = random(18);
      send.value = 'real'; first = false; render();
    });
    render();
  });
})();
