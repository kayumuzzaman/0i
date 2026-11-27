/* Chapter 4 calculator: how long a stolen password hash resists offline guessing.
   The markup carries the numbers for the default inputs; this script recomputes them on every change. */
(function () {
  'use strict';
  // Chapter scripts load before book.js, so wait for the shared helpers when they are not there yet.
  function main() {
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var YEAR = 31536000;
  function time(seconds) {
    if (!isFinite(seconds)) return 'longer than the age of the universe';
    if (seconds < 2 * YEAR) return H.duration(seconds);
    return H.compact(seconds / YEAR) + ' years';
  }
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="offline-guessing"]'), function (root) {
    H.bind(root, function () {
      var ms = H.val(root, 'hashms'), speedup = H.val(root, 'speedup'), bits = H.val(root, 'bits');
      var users = H.val(root, 'users'), fastBn = H.val(root, 'fast');
      var ok = ms >= 1 && ms <= 5000 && speedup >= 1 && speedup <= 1e7 && bits >= 1 && bits <= 128 &&
        users >= 1 && users <= 1e9 && fastBn >= 0.001 && fastBn <= 10000;
      var names = ['slow', 'one', 'onefast', 'all', 'allfast'];
      if (!ok) {
        names.forEach(function (n) { H.out(root, n, 'n/a'); });
        H.out(root, 'verdict', 'Enter a hash time between 1 and 5,000 ms, a speedup up to ten million, 1 to 128 bits, at least one user, and a fast-hash rate between 0.001 and 10,000 billion.');
        return;
      }
      var slow = speedup * 1000 / ms;           // guesses a second against one slow, salted hash
      var fast = fastBn * 1e9;                  // guesses a second against an unsalted fast hash
      var half = Math.pow(2, bits - 1);         // on average the password is found halfway through
      var whole = Math.pow(2, bits);
      var one = half / slow, oneFast = half / fast;
      var all = users * whole / slow;           // salted: every row is a separate search
      var allFast = whole / fast;               // unsalted: one pass checks every row at once
      H.out(root, 'slow', H.compact(slow));
      H.out(root, 'one', time(one));
      H.out(root, 'onefast', time(oneFast));
      H.out(root, 'all', time(all));
      H.out(root, 'allfast', time(allFast));
      var factor = fast / slow;
      var lead = factor > 1
        ? 'The slow, salted hash makes each guess ' + H.compact(factor) + ' times more expensive than the fast one, so the same ' + bits + '-bit password lasts ' + time(one) + ' instead of ' + time(oneFast) + '.'
        : 'At these settings the slow hash is no slower than the fast one, which defeats its purpose.';
      var salt = ' Salt removes the shortcut across rows: without it one pass over the guesses tests all ' + H.compact(users) + ' users together.';
      var tail = bits < 20
        ? ' A password this weak falls in seconds to minutes, and the whole table soon after: only the blocklist and length rules keep it out of the table.'
        : one < 86400
          ? ' Less than a day per user is not enough. Raise the memory and time cost, or the minimum length.'
          : ' No hash setting rescues a password from a common list; that is the blocklist’s job.';
      H.out(root, 'verdict', lead + salt + tail);
    });
  });
  }
  if (window.BOOK_HELPERS) main(); else document.addEventListener('DOMContentLoaded', main);
})();
