/* Chapter 11 lab: generate a signing key pair in this tab and show its public half as a JWK.
   The private key is generated non-extractable, so the page cannot read it, and nothing leaves the browser.
   The kid is the RFC 7638 thumbprint: SHA-256 over the required public members in lexicographic order.
   The markup carries fictional ES256 values for the default state. */
(function () {
  'use strict';
  // Widget scripts can run before book.js defines the helpers, so start once the document has loaded.
  function init() {
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var enc = new TextEncoder();
  function b64url(buf) {
    var bytes = new Uint8Array(buf), s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64len(str) { // bytes encoded by an unpadded Base64URL string
    return Math.floor(str.length * 3 / 4);
  }
  var ALGS = {
    ES256: { gen: { name: 'ECDSA', namedCurve: 'P-256' }, sign: { name: 'ECDSA', hash: 'SHA-256' }, req: ['crv', 'kty', 'x', 'y'], pub: ['x', 'y'] },
    RS256: { gen: { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, sign: { name: 'RSASSA-PKCS1-v1_5' }, req: ['e', 'kty', 'n'], pub: ['n'] },
    Ed25519: { gen: { name: 'Ed25519' }, sign: { name: 'Ed25519' }, req: ['crv', 'kty', 'x'], pub: ['x'] }
  };
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="jwk-lab"]'), function (root) {
    var subtle = window.crypto && window.crypto.subtle;
    var sel = root.querySelector('[name="alg"]');
    var busy = false;
    function generate() {
      if (!subtle) { H.out(root, 'verdict', 'Web Crypto is not available on this page (it needs HTTPS), so the lab keeps the fictional example.'); return; }
      if (busy) return;
      busy = true;
      var name = sel.value, a = ALGS[name];
      H.out(root, 'verdict', 'Generating a ' + name + ' key pair in this tab…');
      var keys;
      subtle.generateKey(a.gen, false, ['sign', 'verify']).then(function (k) {
        keys = k;
        return Promise.all([subtle.exportKey('jwk', k.publicKey), subtle.sign(a.sign, k.privateKey, enc.encode('header.payload'))]);
      }).then(function (r) {
        var raw = r[0], sig = r[1];
        var req = {};
        a.req.forEach(function (m) { req[m] = raw[m]; });            // RFC 7638: required members, sorted, no whitespace
        return subtle.digest('SHA-256', enc.encode(JSON.stringify(req))).then(function (d) {
          var jwk = {};
          ['kty', 'crv', 'n', 'e', 'x', 'y'].forEach(function (m) { if (raw[m] !== undefined) jwk[m] = raw[m]; });
          jwk.kid = b64url(d); jwk.use = 'sig'; jwk.alg = name;
          var pubBytes = a.pub.reduce(function (n, m) { return n + b64len(raw[m]); }, 0);
          H.out(root, 'pub', pubBytes + ' bytes');
          H.out(root, 'sig', sig.byteLength + ' bytes');
          H.out(root, 'chars', b64url(sig).length + ' characters');
          H.out(root, 'jwk', JSON.stringify(jwk, null, 1));
          H.out(root, 'verdict', 'A real ' + name + ' public key, made in this tab. It contains no private member (no “d”), so it is safe to publish. The private key stays inside the browser’s crypto engine, marked non-extractable, and is discarded when you leave the page.' + (name === 'Ed25519' ? ' New deployments name this algorithm “Ed25519” (RFC 9864); older ones use “EdDSA”.' : ''));
          keys = null;
        });
      }).catch(function () {
        H.out(root, 'verdict', name === 'Ed25519'
          ? 'This browser’s Web Crypto does not support Ed25519 yet (Chrome 137, Firefox 129 and Safari 17 or later do). Try ES256.'
          : 'Web Crypto refused to generate this key in this browser.');
      }).then(function () { busy = false; });
    }
    root.addEventListener('click', function (e) { if (e.target.closest('button[data-act="gen"]')) generate(); });
    sel.addEventListener('change', generate);
  });
  }
  if (window.BOOK_HELPERS) init(); else document.addEventListener('DOMContentLoaded', init);
})();
