/* Chapter 24 lab: build a DPoP proof (RFC 9449) with a key generated in this page, compute its RFC 7638
   thumbprint, and check the proof the way a resource server would, as signed or replayed.
   Everything stays in the page: no request is sent, nothing is stored, the access token is fictional. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var enc = new TextEncoder();
  var WINDOW_S = 60, FUTURE_S = 5;

  function b64url(bytes) {
    var s = '', a = new Uint8Array(bytes);
    for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64urlJson(o) { return b64url(enc.encode(JSON.stringify(o))); }
  function sha256(text) { return crypto.subtle.digest('SHA-256', enc.encode(text)).then(b64url); }
  function randomId() { var a = new Uint8Array(16); crypto.getRandomValues(a); return b64url(a); } // 128 bits
  function publicJwk(pair) {
    return crypto.subtle.exportKey('jwk', pair.publicKey).then(function (j) { return { kty: j.kty, crv: j.crv, x: j.x, y: j.y }; });
  }
  // RFC 7638: required members only, lexicographic order, no whitespace, SHA-256, base64url.
  function thumbprint(jwk) { return sha256('{"crv":"' + jwk.crv + '","kty":"' + jwk.kty + '","x":"' + jwk.x + '","y":"' + jwk.y + '"}'); }
  function newPair() { return crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']); } // private key non-extractable
  function normalize(u) {
    try { var x = new URL(u); x.search = ''; x.hash = ''; return x.href; } catch (e) { return null; } // URL() lowercases scheme and host, drops default ports
  }
  function makeProof(pair, htm, htu, token) {
    return Promise.all([publicJwk(pair), sha256(token)]).then(function (r) {
      var header = { typ: 'dpop+jwt', alg: 'ES256', jwk: r[0] };
      var htuClean = normalize(htu) || htu;
      var payload = { jti: randomId(), htm: htm, htu: htuClean, iat: Math.floor(Date.now() / 1000), ath: r[1] };
      var input = b64urlJson(header) + '.' + b64urlJson(payload);
      return crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, enc.encode(input)).then(function (sig) {
        return { jwt: input + '.' + b64url(sig), header: header, payload: payload };
      });
    });
  }
  function decodePart(p) {
    var s = atob(p.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(decodeURIComponent(Array.prototype.map.call(s, function (c) { return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2); }).join('')));
  }

  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="dpop-lab"]'), function (root) {
    var $ = function (sel) { return root.querySelector(sel); };
    var state = { device: null, eve: null, jkt: null, proof: null, seen: {} };
    if (!window.crypto || !crypto.subtle) {
      H.out(root, 'verdict', 'This browser does not offer the Web Crypto API on this page, so the lab cannot run. The text above describes every check it would perform.');
      return;
    }
    function field(name) { var el = $('[name="' + name + '"]'); return el ? el.value.trim() : ''; }
    function sign() {
      var ready = state.device ? Promise.resolve(state.device) : newPair().then(function (p) { state.device = p; return p; });
      return ready.then(function (pair) {
        return publicJwk(pair).then(thumbprint).then(function (jkt) {
          state.jkt = jkt;
          return makeProof(pair, field('htm'), field('htu'), field('token'));
        });
      }).then(function (proof) {
        state.proof = proof;
        H.out(root, 'jkt', state.jkt);
        H.out(root, 'ath', proof.payload.ath);
        H.out(root, 'proof', 'DPoP: ' + proof.jwt.slice(0, 48) + '…\n\nheader  ' + JSON.stringify(proof.header, null, 2) +
          '\npayload ' + JSON.stringify(proof.payload, null, 2) +
          '\n\nAccess token (issued earlier, bound to this key):\n  cnf.jkt = ' + state.jkt);
        H.out(root, 'checks', 'Not sent yet.');
        H.out(root, 'verdict', 'Proof signed for ' + proof.payload.htm + ' ' + proof.payload.htu + '. Send it once as signed, then try the replay settings.');
      });
    }
    // The simulated API: the token in the field is the one presented; the token was bound to the device key at issuance.
    function check(jwt, method, url) {
      var parts = jwt.split('.'), header, payload, lines = [], ok = true;
      function mark(pass, text) { lines.push((pass ? '✓ ' : '✗ ') + text); if (!pass) ok = false; }
      try { header = decodePart(parts[0]); payload = decodePart(parts[1]); } catch (e) { mark(false, 'proof is not a well-formed JWT'); return Promise.resolve({ ok: false, lines: lines }); }
      mark(header.typ === 'dpop+jwt', 'typ is dpop+jwt');
      mark(header.alg === 'ES256', 'alg is ES256, an allowed asymmetric algorithm');
      mark(header.jwk && !header.jwk.d, 'jwk is a public key with no private member');
      return crypto.subtle.importKey('jwk', header.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
        .then(function (key) {
          var sig = atob(parts[2].replace(/-/g, '+').replace(/_/g, '/')), bytes = new Uint8Array(sig.length);
          for (var i = 0; i < sig.length; i++) bytes[i] = sig.charCodeAt(i);
          return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes, enc.encode(parts[0] + '.' + parts[1]));
        })
        .then(function (valid) {
          mark(valid, 'signature verifies with the key in the proof header');
          return Promise.all([thumbprint(header.jwk), sha256(field('token'))]);
        })
        .then(function (r) {
          var now = Math.floor(Date.now() / 1000), age = now - payload.iat;
          mark(r[0] === state.jkt, 'thumbprint of the proof key equals the token’s cnf.jkt' + (r[0] === state.jkt ? '' : ' (this key is not the one the token is bound to)'));
          mark(payload.htm === method, 'htm ' + payload.htm + ' matches the request method ' + method);
          mark(normalize(payload.htu) !== null && normalize(payload.htu) === normalize(url), 'htu matches the request URL ' + (normalize(url) || url) + ' (query and fragment ignored)');
          mark(payload.ath === r[1], 'ath equals SHA-256 of the access token presented');
          mark(age < WINDOW_S && age > -FUTURE_S, 'iat is ' + age + ' s old, inside the ' + WINDOW_S + '-second window');
          var key = (normalize(url) || url) + ' ' + payload.jti;
          mark(!state.seen[key], 'jti has not been seen for this URL in the window');
          if (ok) state.seen[key] = now;
          return { ok: ok, lines: lines };
        })
        .catch(function () { mark(false, 'the proof could not be checked'); return { ok: false, lines: lines }; });
    }
    function report(res, what) {
      H.out(root, 'checks', res.lines.join('\n'));
      H.out(root, 'verdict', res.ok
        ? what + ': accepted. Every binding holds. Now send the same proof again, or change the replay settings.'
        : what + ': rejected with 401. The lines marked ✗ are the checks that failed; a real server reports invalid_token or invalid_dpop_proof without saying which.');
    }
    function send(replay) {
      if (!state.proof) return sign().then(function () { return send(replay); });
      var p = state.proof.payload;
      if (!replay) return check(state.proof.jwt, p.htm, p.htu).then(function (r) { report(r, 'Sent as signed'); });
      var method = field('rhtm') === 'same' ? p.htm : field('rhtm'), url = field('rhtu') || p.htu;
      if (field('rkey') === 'eve') {
        // Eve cannot use the device key, so she signs a brand-new proof for her request with her own key.
        var ready = state.eve ? Promise.resolve(state.eve) : newPair().then(function (k) { state.eve = k; return k; });
        return ready.then(function (k) { return makeProof(k, method, url, field('token')); })
          .then(function (ep) { return check(ep.jwt, method, url); })
          .then(function (r) { report(r, 'Eve’s own proof for ' + method + ' ' + url); });
      }
      // With the device key out of reach, a replay can only reuse the captured proof unchanged.
      return check(state.proof.jwt, method, url).then(function (r) { report(r, 'Captured proof replayed to ' + method + ' ' + url); });
    }
    root.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-act]');
      if (!b) return;
      var act = b.getAttribute('data-act');
      var run = act === 'sign' ? sign() : send(act === 'replay');
      run.catch(function () { H.out(root, 'verdict', 'Something went wrong in the browser’s crypto API. Reload the page and try again.'); });
    });
    sign().catch(function () { H.out(root, 'verdict', 'Key generation failed in this browser. The text above describes every check the lab performs.'); });
  });
})();
