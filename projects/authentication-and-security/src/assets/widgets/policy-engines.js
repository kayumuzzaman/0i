/* Chapter 32 calculator: latency and availability cost of a central policy decision point.
   Model: decisions run one after another; each misses the cache independently with probability (1 - hit);
   each PDP call is p99-slow with probability 1% and fails (no answer in budget) with probability (1 - availability).
   The markup carries the numbers for the default inputs; this script recomputes them on every change. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  function count(n) { return n >= 100 ? Math.round(n).toLocaleString('en-US') : String(H.sig(n)); }
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="pdp-cost"]'), function (root) {
    H.bind(root, function () {
      var d = H.val(root, 'decisions'), p50 = H.val(root, 'p50'), p99 = H.val(root, 'p99'),
          hit = H.val(root, 'hit') / 100, avail = H.val(root, 'avail') / 100, rps = H.val(root, 'rps');
      var ok = d >= 1 && d <= 50 && p50 > 0 && p99 >= p50 && hit >= 0 && hit <= 1 && avail >= 0.9 && avail <= 1 && rps >= 1;
      if (!ok) {
        ['calls', 'typical', 'slow', 'load', 'closed', 'open'].forEach(function (k) { H.out(root, k, 'n/a'); });
        H.out(root, 'verdict', 'Use 1 to 50 decisions, a p99 at least as large as the p50, a hit rate from 0 to 100% and an availability from 90 to 100%.');
        return;
      }
      var miss = 1 - hit;
      var calls = d * miss;                                       // expected PDP calls per request
      var typical = calls * p50;                                  // ms, median standing in for the typical call
      var slow = 1 - Math.pow(1 - 0.01 * miss, d);                // at least one p99-slow call
      var failed = 1 - Math.pow(1 - miss * (1 - avail), d);       // at least one unanswered call
      var perMin = rps * failed * 60;
      H.out(root, 'calls', String(H.sig(calls)));
      H.out(root, 'typical', H.sig(typical) + ' ms');
      H.out(root, 'slow', slow > 0 ? H.sig(slow * 100) + '% (1 in ' + count(1 / slow) + ')' : 'none');
      H.out(root, 'load', count(rps * calls));
      H.out(root, 'closed', count(failed * 1e6));
      H.out(root, 'open', count(failed * 1e6));
      var v;
      if (calls === 0) v = 'Every decision is served from the cache, so the PDP adds nothing to latency or failures. The price moves entirely into staleness: how old a cached answer may be when a membership changes.';
      else if (perMin < 1) v = 'At peak, fewer than one request a minute meets an unanswered PDP call. Latency and staleness, not availability, are the costs to weigh here.';
      else v = 'At peak, about ' + count(perMin) + ' requests a minute would fail under fail closed because the PDP did not answer, and under fail open the same number would be served without a decision. Raising the cache hit rate or evaluating in process shrinks both; a cache adds staleness instead.';
      H.out(root, 'verdict', v);
    });
  });
})();
