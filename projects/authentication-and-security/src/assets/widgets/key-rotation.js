/* Chapter 25 calculator: when a new signing key may start signing, and when the old one may be removed.
   The markup carries the numbers and the drawing for the default inputs; this script recomputes them on every change. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;

  function compute(v) {
    var stale = (v.proc + v.http) * 60;              // seconds a pre-publication copy of the set can survive
    var sw = stale + v.skew;                          // earliest safe switch after publishing
    var ret = v.life * 60 + v.skew;                   // earliest removal after the switch
    var plan = v.plan * 3600;
    var total = plan + ret;                           // old key removed, with the plan, after publishing
    return { stale: stale, sw: sw, ret: ret, plan: plan, total: total, period: v.period * 86400 };
  }

  function draw(el, c) {
    var x0 = 90, w = 620, span = Math.max(c.total, c.sw, 60) * 1.15;
    var X = function (s) { return H.r1(x0 + w * Math.min(s, span) / span); };
    el('text', { 'class': 'ts', x: 10, y: 38 }, 'Old key');
    el('text', { 'class': 'ts', x: 10, y: 78 }, 'New key');
    el('text', { 'class': 'ts', x: 10, y: 118 }, 'Caches');
    el('rect', { 'class': 'n sig', x: x0, y: 24, width: H.r1(X(c.plan) - x0), height: 22, rx: 3 });
    if (X(c.plan) - x0 > 40) el('text', { 'class': 'ts mid', x: H.r1((x0 + X(c.plan)) / 2), y: 39 }, 'signs');
    el('rect', { 'class': 'n ghost', x: X(c.plan), y: 24, width: H.r1(X(c.total) - X(c.plan)), height: 22, rx: 3 });
    el('rect', { 'class': 'n store', x: x0, y: 64, width: H.r1(X(c.plan) - x0), height: 22, rx: 3 });
    if (X(c.plan) - x0 > 120) el('text', { 'class': 'ts mid', x: H.r1((x0 + X(c.plan)) / 2), y: 79 }, 'published, waiting');
    el('rect', { 'class': 'n sig', x: X(c.plan), y: 64, width: H.r1(x0 + w - X(c.plan)), height: 22, rx: 3 });
    if (x0 + w - X(c.plan) > 40) el('text', { 'class': 'ts mid', x: H.r1((X(c.plan) + x0 + w) / 2), y: 79 }, 'signs');
    el('rect', { 'class': 'n fault', x: x0, y: 104, width: H.r1(X(c.stale) - x0), height: 22, rx: 3 });
    if (X(c.stale) - x0 > 130) el('text', { 'class': 'ts mid', x: H.r1((x0 + X(c.stale)) / 2), y: 119 }, 'may hold the old set');
    el('line', { 'class': 'axis', x1: x0, y1: 150, x2: x0 + w, y2: 150 });
    el('path', { 'class': 'e dash', d: 'M' + x0 + ' 18V156' });
    el('text', { 'class': 'ts', x: x0, y: 170 }, 'publish');
    var early = c.plan < c.sw;
    el('path', { 'class': 'e store', d: 'M' + X(c.sw) + ' 18V156' });
    el('text', { 'class': 'ts mid', x: Math.min(X(c.sw), 620), y: 186 }, 'earliest switch ' + H.duration(c.sw));
    el('path', { 'class': 'e ' + (early ? 'fault' : 'sig'), d: 'M' + X(c.plan) + ' 18V156' });
    el('text', { 'class': 'ts mid', x: Math.max(150, Math.min(X(c.plan), 640)), y: 170 }, 'your switch ' + (c.plan ? H.duration(c.plan) : 'at once'));
    el('path', { 'class': 'e dash', d: 'M' + X(c.total) + ' 18V156' });
    el('text', { 'class': X(c.total) > 600 ? 'ts end' : 'ts', x: X(c.total) > 600 ? 710 : H.r1(X(c.total) + 4), y: 186 }, 'retire ' + H.duration(c.total));
    el('circle', { 'class': 'dot', cx: X(c.sw), cy: 150, r: 4 });
  }

  function verdict(c) {
    if (c.plan < c.sw) return 'Too early: for up to ' + H.duration(c.sw - c.plan) + ' after your switch, verifiers holding a copy of the key set from before publication can reject every newly signed token. Publish earlier, shorten the cache layers, or purge the HTTP cache and verify propagation first.';
    var tail = c.total > c.period
      ? ' But the old key would still be needed after the next rotation is due, so three keys overlap: lengthen the period or switch sooner after publishing.'
      : ' The whole overlap is ' + (c.total / c.period < 0.01 ? 'a tiny part' : Math.round(100 * c.total / c.period) + ' percent') + ' of the ' + Math.round(c.period / 86400) + '-day period, so the next key can be published as a standby right after this switch.';
    return 'Your plan is safe: the switch comes ' + (c.plan === c.sw ? 'exactly when' : H.duration(c.plan - c.sw) + ' after') + ' the earliest safe switch time (when the last pre-publication copy of the key set can expire, plus clock tolerance).' + tail;
  }

  if (typeof module !== 'undefined') module.exports = { compute: compute, draw: draw, verdict: verdict };

  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="rotation-schedule"]'), function (root) {
    H.bind(root, function () {
      var v = { life: H.val(root, 'life'), proc: H.val(root, 'proc'), http: H.val(root, 'http'), skew: H.val(root, 'skew'), period: H.val(root, 'period'), plan: H.val(root, 'plan') };
      var okIn = v.life >= 1 && v.life <= 43200 && v.proc >= 0 && v.proc <= 1440 && v.http >= 0 && v.http <= 10080 && v.skew >= 0 && v.skew <= 600 && v.period >= 1 && v.period <= 1095 && v.plan >= 0 && v.plan <= 2160;
      if (!okIn) {
        ['stale', 'switch', 'retire', 'total'].forEach(function (k) { H.out(root, k, 'n/a'); });
        H.noPaper(root);
        H.out(root, 'verdict', 'Enter values inside the ranges shown: lifetimes and caches in minutes, tolerance in seconds, period in days, planned switch in hours.');
        return;
      }
      var c = compute(v);
      H.out(root, 'stale', H.duration(c.stale));
      H.out(root, 'switch', H.duration(c.sw));
      H.out(root, 'retire', H.duration(c.ret));
      H.out(root, 'total', H.duration(c.total));
      var el = H.paper(root, 720, 200);
      if (el) draw(el, c);
      H.out(root, 'verdict', verdict(c));
    });
  });
})();
