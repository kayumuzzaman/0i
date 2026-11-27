/* Chapter 12 calculator: opaque tokens with cached introspection versus signed JWTs validated locally.
   Token lengths are unpadded Base64URL: ceil(bytes * 4 / 3). The header is taken as 48 bytes (64 characters).
   The markup carries the results for the default inputs; this script recomputes them on every change. */
(function () {
  'use strict';
  // Widget scripts can run before book.js defines the helpers, so start once the document has loaded.
  function init() {
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var HEADER_CHARS = 64, OPAQUE_CHARS = 43, DAY = 86400;
  function b64(n) { return Math.ceil(n * 4 / 3); }
  function window_(seconds) { return seconds < 90 ? H.sig(seconds) + ' s' : H.duration(seconds); }
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="token-cost"]'), function (root) {
    H.bind(root, function () {
      var rps = H.val(root, 'rps'), claims = H.val(root, 'claims'), sigc = Math.round(H.val(root, 'alg'));
      var lat = H.val(root, 'lat'), hit = H.val(root, 'hit'), ttl = H.val(root, 'ttl'), life = H.val(root, 'life');
      var ok = rps >= 1 && rps <= 1e6 && claims >= 50 && claims <= 8000 && lat >= 1 && lat <= 1000 &&
        hit >= 0 && hit <= 100 && ttl >= 0 && ttl <= 3600 && life >= 1 && life <= 1440;
      if (!ok) {
        ['jwt', 'opq', 'extra', 'day', 'calls', 'avg', 'wjwt', 'wopq'].forEach(function (k) { H.out(root, k, 'n/a'); });
        H.out(root, 'verdict', 'Enter values inside the ranges shown: requests 1 to a million a second, claims 50 to 8,000 bytes, hit rate 0 to 100 %, cache lifetime up to an hour, token lifetime up to a day.');
        return;
      }
      var jwt = HEADER_CHARS + 1 + b64(claims) + 1 + sigc;
      var extraPerReq = jwt - OPAQUE_CHARS;
      var extra = extraPerReq * rps;
      var calls = rps * (1 - hit / 100);
      var avg = (1 - hit / 100) * lat;
      var lifeS = life * 60;
      var wopq = Math.min(ttl, lifeS);                 // RFC 7662: never cache past exp
      H.out(root, 'jwt', jwt.toLocaleString('en-US') + ' characters');
      H.out(root, 'opq', OPAQUE_CHARS + ' characters');
      H.out(root, 'extra', H.bytes(extra));
      H.out(root, 'day', H.bytes(extra * DAY));
      H.out(root, 'calls', H.compact(calls));
      var avgEl = root.querySelector('[data-out="avg"]');
      if (avgEl) {
        avgEl.textContent = H.sig(avg) + ' ms ';
        var sm = document.createElement('small'); sm.textContent = '(' + H.sig(lat) + ' ms on a miss)'; avgEl.appendChild(sm);
      }
      H.out(root, 'wjwt', H.duration(lifeS));
      H.out(root, 'wopq', wopq === 0 ? 'next request' : window_(wopq));
      var ratio = jwt / OPAQUE_CHARS;
      var faster = wopq > 0 ? lifeS / wopq : Infinity;
      var tail = !isFinite(faster) ? 'ends access on the next request after an account is disabled'
        : faster >= 1.5 ? 'ends access ' + H.sig(faster, 2) + ' times sooner after an account is disabled'
        : 'gains little revocation speed, because its cache lifetime is close to the token lifetime';
      H.out(root, 'verdict', 'The JWT design sends about ' + H.sig(ratio, 2) + ' times more credential bytes per request and never calls the issuer. The opaque design adds ' +
        H.compact(calls) + ' calls a second to the identity provider, which must be sized and kept available for them, and ' + tail + '.');
    });
  });
  }
  if (window.BOOK_HELPERS) init(); else document.addEventListener('DOMContentLoaded', init);
})();
