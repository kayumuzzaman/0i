/* Chapter 10 lab: the same message through Base64URL, SHA-256, HMAC-SHA-256 and ECDSA P-256.
   Runs entirely in this tab with Web Crypto. The HMAC key is a fixed, published demonstration value;
   the ECDSA key pair is generated on load, its private key is not extractable, and nothing is sent anywhere.
   The markup carries the outputs for the default message; this script recomputes them on every edit. */
(function () {
  'use strict';
  // Widget scripts can run before book.js defines the helpers, so start once the document has loaded.
  function init() {
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var DEMO_KEY = 'EXAMPLE-demo-hmac-key-not-a-secret';
  var enc = new TextEncoder();

  function b64url(buf) {
    var bytes = new Uint8Array(buf), s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function hex(buf) {
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function eq(a, b) { return a === b; } // display only; real tag checks use crypto.subtle.verify below

  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="crypto-lab"]'), function (root) {
    var subtle = window.crypto && window.crypto.subtle;
    var msgEl = root.querySelector('[name="msg"]'), sentEl = root.querySelector('[name="sent"]');
    var original = sentEl.value;
    if (!subtle) {
      H.out(root, 'sig', 'unavailable: Web Crypto needs a secure (HTTPS) page');
      H.out(root, 'verdict', 'This browser does not expose Web Crypto here, so the lab shows the outputs for the original message only.');
      return;
    }
    var hmacKey, ecKeys, sent = null, run = 0;

    function snapshot(text) {
      var data = enc.encode(text);
      return Promise.all([
        subtle.digest('SHA-256', data),
        subtle.sign('HMAC', hmacKey, data),
        subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, ecKeys.privateKey, data)
      ]).then(function (r) { return { text: text, sha: hex(r[0]), tag: r[1], sig: r[2] }; });
    }

    function render() {
      if (!sent) return;
      var my = ++run;
      var text = msgEl.value, data = enc.encode(text);
      Promise.all([
        subtle.digest('SHA-256', data),
        subtle.sign('HMAC', hmacKey, data),
        subtle.verify('HMAC', hmacKey, sent.tag, data),
        subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, ecKeys.publicKey, sent.sig, data)
      ]).then(function (r) {
        if (my !== run) return;
        var same = text === sent.text, sha = hex(r[0]);
        H.out(root, 'b64', b64url(data) || '(empty)');
        H.out(root, 'sha', sha + (eq(sha, sent.sha) ? '' : '  (changed)'));
        H.out(root, 'hmac', b64url(r[1]) + (same ? '' : '  (changed: only a key holder could attach this)'));
        H.out(root, 'sig', b64url(sent.sig) + '  (' + sent.sig.byteLength + ' bytes, attached by the sender)');
        H.out(root, 'vhash', 'passes');
        H.out(root, 'vhmac', r[2] ? 'passes' : 'fails');
        H.out(root, 'vsig', r[3] ? 'passes' : 'fails');
        H.out(root, 'verdict', same
          ? 'The received message is the one the sender sent, so every check passes. Change one character in the second box.'
          : 'The message changed in transit. The hash still “passes” because Eve recomputed it with no key. The HMAC tag and the signature the sender attached no longer match these bytes, so both checks fail. Base64URL simply encodes whatever arrived.');
      });
    }

    Promise.all([
      subtle.importKey('raw', enc.encode(DEMO_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']),
      subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
    ]).then(function (k) {
      hmacKey = k[0]; ecKeys = k[1];
      return snapshot(sentEl.value);
    }).then(function (s) { sent = s; render(); })
      .catch(function () { H.out(root, 'verdict', 'Web Crypto refused one of the operations in this browser, so the lab shows the outputs for the original message only.'); });

    msgEl.addEventListener('input', render);
    root.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-act]');
      if (!b || !hmacKey) return;
      if (b.getAttribute('data-act') === 'reset') { msgEl.value = original; }
      sentEl.value = msgEl.value;
      snapshot(sentEl.value).then(function (s) { sent = s; render(); });
    });
  });
  }
  if (window.BOOK_HELPERS) init(); else document.addEventListener('DOMContentLoaded', init);
})();
