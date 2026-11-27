/* Chapter 13 lab: a JWT inspector over FICTIONAL tokens.
   The page makes its own ES256 key pair with crypto.subtle, signs example tokens with it, and runs a verifier
   configured like the chapter's makeVerifier(): ES256 only, typ at+jwt, exact issuer, audience, clock tolerance.
   There is no input for pasting a token, nothing is read from storage, and nothing is sent over the network. */
(function () {
  'use strict';
  var roots = document.querySelectorAll('.widget[data-widget="jwt-lab"]');
  if (!roots.length) return;
  var ISSUER = 'https://id.worksphere.example';
  var AUDIENCE = 'https://api.worksphere.example';
  var KID = 'ws-2026-10';
  var subtle = window.crypto && window.crypto.subtle;
  var enc = new TextEncoder();

  if (!document.getElementById('jl-style')) {
    var st = document.createElement('style');
    st.id = 'jl-style';
    st.textContent = [
      '.widget .jl-edit{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:.9rem 1.2rem;padding:1rem 1.15rem;border-top:1px solid var(--rule)}',
      '.widget .jl-edit textarea{display:block;width:100%;margin-top:.3rem;padding:.5rem .6rem;border:1px solid var(--rule-2);border-radius:8px;background:var(--surface);color:var(--ink);font:400 .8rem/1.5 var(--mono);resize:vertical;box-sizing:border-box}',
      '.widget .jl-buttons{grid-column:1/-1;margin:0;display:flex;flex-wrap:wrap;gap:.5rem}',
      '.widget .jl-token{margin:0;padding:.8rem 1.15rem;border-top:1px solid var(--rule);font:400 .78rem/1.5 var(--mono);word-break:break-all;color:var(--ink-3)}',
      '.widget .jl-h{color:var(--sig-ink)}.widget .jl-p{color:var(--store-ink)}.widget .jl-s{color:var(--async-ink)}',
      '.widget .jl-checks{margin:0;padding:.6rem 1.15rem .4rem 2.6rem;border-top:1px solid var(--rule)}',
      '.widget .jl-checks li{margin:.3rem 0;padding-left:.2rem}',
      '.widget .jl-checks li>b{float:left;width:9.5rem;margin-right:.4rem}',
      '.widget .jl-checks li::after{content:"";display:block;clear:both}',
      '.widget .jl-checks li.ok::marker{color:var(--store)}.widget .jl-checks li.bad::marker{color:var(--fault)}.widget .jl-checks li.skip{color:var(--ink-3)}',
      '.widget .jl-checks li.ok b{color:var(--store-ink)}.widget .jl-checks li.bad b{color:var(--fault-ink)}',
      '@media (max-width:640px){.widget .jl-edit{grid-template-columns:1fr}.widget .jl-checks li>b{float:none;display:block;width:auto}}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function b64u(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromB64u(str) {
    if (!/^[A-Za-z0-9_-]*$/.test(str)) return null;
    var s = str.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    try { var bin = atob(s), out = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; } catch (e) { return null; }
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function compact(o) { return JSON.stringify(o); }
  function pretty(o) { return JSON.stringify(o, null, 1).replace(/\n\s*/g, '\n'); }
  function signed(n) { return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n); }

  function presets(now) {
    var hdr = { alg: 'ES256', typ: 'at+jwt', kid: KID };
    var pay = { iss: ISSUER, sub: 'u_42', aud: AUDIENCE, client_id: 'ws-mobile', scope: 'projects:read projects:write', iat: now - 60, exp: now + 840, jti: 'at_EXAMPLE_6c1f0b2e' };
    function p(over) { var o = {}; Object.keys(pay).forEach(function (k) { o[k] = pay[k]; }); Object.keys(over || {}).forEach(function (k) { if (over[k] === undefined) delete o[k]; else o[k] = over[k]; }); return o; }
    function h(over) { var o = { alg: hdr.alg, typ: hdr.typ, kid: hdr.kid }; Object.keys(over || {}).forEach(function (k) { o[k] = over[k]; }); return o; }
    return {
      valid: { hdr: h(), pay: p() },
      expired: { hdr: h(), pay: p({ iat: now - 1020, exp: now - 120 }) },
      nbf: { hdr: h(), pay: p({ iat: now, nbf: now + 120, exp: now + 1020 }) },
      idtoken: { hdr: h({ typ: 'JWT' }), pay: { iss: ISSUER, sub: 'u_42', aud: 'ws-mobile', iat: now - 60, exp: now + 3540, auth_time: now - 70, nonce: 'EXAMPLE-n-0S6_WzA2Mj' } },
      otheraud: { hdr: h(), pay: p({ aud: 'https://billing.worksphere.example' }) },
      issuer: { hdr: h(), pay: p({ iss: ISSUER + '/' }) },
      algnone: { hdr: h(), pay: p(), after: { hdr: { alg: 'none', typ: 'at+jwt' }, dropSig: true } },
      algmac: { hdr: h(), pay: p(), after: { hdr: { alg: 'HS256', typ: 'at+jwt', kid: KID } } },
      kid: { hdr: h({ kid: 'ws-es256-2025-07' }), pay: p() },
      tamper: { hdr: h(), pay: p(), after: { pay: p({ scope: 'projects:read projects:write workspace:admin' }) } }
    };
  }

  Array.prototype.forEach.call(roots, function (root) {
    var $ = function (s) { return root.querySelector(s); };
    var hdrBox = $('textarea[name="hdr"]'), payBox = $('textarea[name="pay"]');
    var preset = $('select[name="preset"]'), skew = $('input[name="skew"]'), tol = $('input[name="tol"]');
    var tokenOut = $('[data-out="token"]'), checksOut = $('[data-out="checks"]'), verdictOut = $('[data-out="verdict"]');
    var skewOut = root.querySelector('output[data-for="skew"]');
    var keys = null, sig = '', run = 0, note = '';

    if (!subtle) {
      verdictOut.textContent = 'This browser does not offer the Web Crypto API here (it needs a secure context), so the lab cannot make its fictional key. The checklist above shows the result for a valid token.';
      return;
    }

    function parts() { return { h: b64u(enc.encode(hdrBox.value.trim())), p: b64u(enc.encode(payBox.value.trim())) }; }
    async function signNow() {
      var x = parts();
      var raw = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, enc.encode(x.h + '.' + x.p));
      sig = b64u(new Uint8Array(raw));
    }
    async function load(name) {
      var now = Math.floor(Date.now() / 1000);
      var pr = presets(now)[name] || presets(now).valid;
      hdrBox.value = compact(pr.hdr);
      payBox.value = compact(pr.pay);
      await signNow();
      if (pr.after) {
        if (pr.after.hdr) hdrBox.value = compact(pr.after.hdr);
        if (pr.after.pay) payBox.value = compact(pr.after.pay);
        if (pr.after.dropSig) sig = '';
      }
      note = '';
      await check();
    }

    function item(cls, title, text) { return '<li class="' + cls + '"><b>' + title + '</b> ' + text + '</li>'; }

    async function check() {
      var mine = ++run;
      var s = Number(skew.value) || 0, t = Math.max(0, Math.min(600, Number(tol.value) || 0));
      if (skewOut) skewOut.textContent = signed(s) + ' s';
      var x = parts();
      tokenOut.innerHTML = '<span class="jl-h">' + esc(x.h) + '</span>.<span class="jl-p">' + esc(x.p) + '</span>.<span class="jl-s">' + esc(sig || '(empty)') + '</span>';
      var rows = [], failed = null;
      var names = ['Format', 'Type and algorithm', 'Key', 'Signature', 'Issuer', 'Audience', 'Time'];
      function pass(i, text) { rows[i] = item('ok', names[i], text); }
      function fail(i, text, verdict) { rows[i] = item('bad', names[i], text); failed = verdict; }
      var hdr, pay;
      try { hdr = JSON.parse(hdrBox.value); pay = JSON.parse(payBox.value); if (!hdr || typeof hdr !== 'object' || !pay || typeof pay !== 'object') throw new Error('x'); } catch (e) { hdr = null; }
      if (!hdr) fail(0, 'The header or the payload is not a JSON object. A verifier rejects malformed input before doing any cryptography.', 'Rejected as malformed.');
      else pass(0, 'Three base64url parts, each decodes, header and payload are JSON.');

      if (!failed) {
        if (hdr.alg === 'none') fail(1, '<code>alg</code> is <code>none</code>. An unsecured token is never accepted: RFC 7518 forbids accepting it by default, and the verifier’s allow-list holds only ES256.', 'Rejected before any key was looked at. The header does not get to say that no signature is needed.');
        else if (hdr.alg !== 'ES256') fail(1, '<code>alg</code> is <code>' + esc(hdr.alg) + '</code>, which is not in the configured allow-list (ES256 only). The verifier does not let the token choose how it is checked.', 'Rejected at the allow-list. This is the defense against algorithm confusion: the algorithm comes from configuration.');
        else if (hdr.typ !== 'at+jwt') fail(1, '<code>typ</code> is <code>' + esc(hdr.typ === undefined ? 'missing' : hdr.typ) + '</code>, but API access tokens must be <code>at+jwt</code> (RFC 9068). This is the rule that keeps ID tokens out.', 'Rejected: this is not an access token. An ID token is genuine and signed, and still not meant for the API.');
        else pass(1, '<code>typ</code> is <code>at+jwt</code> and <code>alg</code> is ES256, the only algorithm configured.');
      }
      if (!failed) {
        if (hdr.kid !== KID) fail(2, '<code>kid</code> <code>' + esc(hdr.kid === undefined ? 'missing' : hdr.kid) + '</code> is not in the issuer’s published key set (which holds only <code>' + KID + '</code>). A real verifier may refetch the JWKS once, rate-limited, then rejects.', 'Rejected: no trusted key has that identifier. The <code>kid</code> only selects among keys the issuer published.');
        else pass(2, '<code>kid</code> names a key in the issuer’s published set.');
      }
      if (!failed) {
        var raw = fromB64u(sig), ok = false;
        if (raw && raw.length === 64) {
          try { ok = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, keys.publicKey, raw, enc.encode(x.h + '.' + x.p)); } catch (e) { ok = false; }
        }
        if (mine !== run) return;
        if (!ok) fail(3, 'The ES256 signature does not match these header and payload bytes. Something changed after signing, and only the issuer’s private key could make a matching signature.', 'Rejected: the token was altered. Re-signing fixes it here only because this page plays the issuer and holds the private key.');
        else pass(3, 'ES256 signature verifies over the header and payload bytes. From here on the claims are statements by the issuer.');
      }
      if (!failed) {
        if (pay.iss !== ISSUER) fail(4, '<code>iss</code> is <code>' + esc(pay.iss) + '</code>. Issuer comparison is exact: a trailing slash or a different case is a different issuer.', 'Rejected on the issuer. The signature was real, so the configuration of the issuer, not the token, must be fixed or the token is from elsewhere.');
        else pass(4, 'Exactly <code>' + ISSUER + '</code>.');
      }
      if (!failed) {
        var aud = Array.isArray(pay.aud) ? pay.aud : pay.aud === undefined ? [] : [pay.aud];
        if (aud.indexOf(AUDIENCE) < 0) fail(5, (aud.length ? '<code>aud</code> is <code>' + esc(aud.join(', ')) + '</code>' : '<code>aud</code> is missing') + '. The API is not among the intended recipients, so the token was issued for someone else.', 'Rejected on the audience: a genuine, signed, unexpired token for another recipient.');
        else pass(5, 'Contains <code>' + AUDIENCE + '</code>.');
      }
      if (!failed) {
        var now = Math.floor(Date.now() / 1000) + s;
        var clock = s ? ' by the verifier’s clock (' + signed(s) + ' s)' : '';
        if (typeof pay.exp !== 'number') fail(6, '<code>exp</code> is missing or not a number of seconds. Access tokens must expire.', 'Rejected: no valid expiry.');
        else if (now >= pay.exp + t) fail(6, 'Expired ' + (now - pay.exp) + ' s ago' + clock + ', more than the ' + t + ' s tolerance.', 'Rejected as expired. Move the clock back, or raise the tolerance, and notice that every second of tolerance lengthens every token’s life.');
        else if (typeof pay.nbf === 'number' && now < pay.nbf - t) fail(6, 'Not valid for another ' + (pay.nbf - now) + ' s' + clock + ', more than the ' + t + ' s tolerance.', 'Rejected: not yet valid.');
        else pass(6, 'Inside the validity window' + clock + ', allowing ' + t + ' seconds of skew' + (now >= pay.exp ? ' (past exp, inside the tolerance)' : '') + '.');
      }
      for (var i = 0; i < names.length; i++) if (!rows[i]) rows[i] = item('skip', names[i], 'Not reached: a verifier stops at the first failure.');
      if (mine !== run) return;
      checksOut.innerHTML = rows.join('');
      verdictOut.innerHTML = (note ? note + ' ' : '') + (failed || 'Accepted. The API now knows who the caller is and which scopes the client holds. Whether Dana may open a particular project is still a separate decision.');
    }

    root.addEventListener('click', async function (ev) {
      var b = ev.target.closest('button[data-act]');
      if (!b || !keys) return;
      if (b.getAttribute('data-act') === 'reset') return load(preset.value);
      var h; try { h = JSON.parse(hdrBox.value); } catch (e) { h = null; }
      if (!h || h.alg !== 'ES256') { note = 'The issuer signs only with ES256, so this lab does not re-sign a header naming another algorithm.'; return check(); }
      try { JSON.parse(payBox.value); } catch (e) { note = 'Fix the payload JSON first.'; return check(); }
      await signNow(); note = 'Re-signed with the page’s private key.'; check();
    });
    preset.addEventListener('change', function () { if (keys) load(preset.value); });
    [hdrBox, payBox].forEach(function (el) { el.addEventListener('input', function () { note = ''; if (keys) check(); }); });
    [skew, tol].forEach(function (el) { el.addEventListener('input', function () { if (keys) check(); }); });

    subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']).then(function (k) {
      keys = k;
      return load(preset.value);
    }).catch(function () {
      verdictOut.textContent = 'The browser refused to create the fictional key, so the lab cannot run. The checklist above shows the result for a valid token.';
    });
  });
})();
