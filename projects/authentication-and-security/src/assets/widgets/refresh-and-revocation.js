/* Chapter 23 calculator: the revocation window. The markup carries the default results. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var SKEW = 30, DAY = 86400;
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="revocation-window"]'), function (root) {
    H.bind(root, function () {
      var atl = H.val(root, 'atl'), ttl = H.val(root, 'ttl'), scope = H.val(root, 'scope'), rot = H.val(root, 'rot');
      var idle = H.val(root, 'idle'), abs = H.val(root, 'abs'), devices = H.val(root, 'devices');
      if (!(atl >= 1 && atl <= 120 && ttl >= 1 && ttl <= 3600 && idle >= 1 && abs >= 1 && devices >= 1)) {
        ['hi', 'lo', 'copy', 'device', 'rps'].forEach(function (k) { H.out(root, k, 'n/a'); });
        H.out(root, 'verdict', 'Enter a lifetime of 1 to 120 minutes, a reload interval of 1 to 3,600 seconds, limits of at least one day and at least one device.');
        return;
      }
      var life = atl * 60 + SKEW;
      var hi = scope >= 1 ? Math.min(ttl, life) : life;
      var lo = scope === 2 ? Math.min(ttl, life) : life;
      var famDays = Math.min(abs, Math.max(idle, abs));
      var copy = rot === 1 ? 2 * atl * 60 + SKEW : famDays * DAY;
      var device = famDays * DAY;
      var rps = devices / (atl * 60);
      H.out(root, 'hi', H.duration(hi));
      H.out(root, 'lo', H.duration(lo));
      H.out(root, 'copy', H.duration(copy));
      H.out(root, 'device', H.duration(device));
      H.out(root, 'rps', H.compact(rps));
      var v = 'After a disable, high-risk endpoints stop the user within ' + H.duration(hi) + ' and everything else within ' + H.duration(lo) + '. ';
      v += rot === 1
        ? 'Rotation caps a copied refresh token at about ' + H.duration(copy) + ', because the next refresh by either party exposes the copy. '
        : 'Without rotation a copied refresh token keeps minting tokens for ' + H.duration(copy) + ', and nothing ever notices the second user. ';
      v += 'A stolen device is the only copy, so rotation cannot see it: the family lives until its absolute limit of ' + H.duration(device) + ' unless someone disables the account or signs it out. ';
      v += 'The identity provider serves ' + H.compact(rps) + ' refreshes a second.';
      if (scope === 0 && ttl < life) v += ' The list would be faster, but no endpoint checks it.';
      H.out(root, 'verdict', v);
    });
  });
})();
