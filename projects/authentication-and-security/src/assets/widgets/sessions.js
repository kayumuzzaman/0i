/* Chapter 5 calculator: how long an attacker needs to guess any live session identifier.
   The markup carries the numbers for the default inputs; this script recomputes them on every change. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var YEAR = 31536000;
  function time(seconds) {
    if (!isFinite(seconds)) return 'longer than the age of the universe';
    if (seconds < 2 * YEAR) return H.duration(seconds);
    return H.compact(seconds / YEAR) + ' years';
  }
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="session-guess"]'), function (root) {
    H.bind(root, function () {
      var bits = H.val(root, 'bits'), sessions = H.val(root, 'sessions'), rate = H.val(root, 'rate');
      if (!(bits >= 8 && bits <= 256 && sessions >= 1 && sessions <= 1e9 && rate >= 1 && rate <= 1e9)) {
        H.out(root, 'chance', 'n/a'); H.out(root, 'time', 'n/a');
        H.out(root, 'verdict', 'Enter an identifier size between 8 and 256 bits, and session and guess counts between 1 and a billion.');
        return;
      }
      var space = Math.pow(2, bits);
      var oneIn = space / sessions;                 // chance that one random guess names some live session
      var seconds = oneIn / rate;                   // expected time to the first hit
      H.out(root, 'chance', oneIn < 2 ? 'better than 1 in 2' : '1 in ' + H.compact(oneIn));
      H.out(root, 'time', time(seconds));
      H.out(root, 'verdict', seconds < 86400
        ? 'An attacker finds a live session in less than a day. This is what a short or predictable identifier means in practice: generate at least 128 bits from a cryptographically secure random generator.'
        : seconds < 100 * YEAR
          ? 'Guessing is slow but not impossible, and it gets faster as the number of active sessions grows. Rate limiting helps, but the fix is a longer identifier: 128 bits or more.'
          : 'At these numbers guessing is not a realistic attack. The identifier will be stolen long before it is guessed, so the defenses that matter are the ones against theft: HttpOnly, Secure, short lifetimes and revocation.');
    });
  });
})();
