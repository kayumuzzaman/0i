/* Chapter 6 lab: when does a session end, and how long does a stolen copy of its cookie keep working?
   Times are in hours from login (Monday 09:00). The markup carries the results and the drawing for the
   default inputs; this script recomputes and redraws them on every change. */
(function () {
  'use strict';
  // Chapter scripts load before book.js, so wait for the shared helpers when they are not there yet.
  function main() {
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var DAYS = 370;          // activity is generated far enough ahead for a one-year absolute timeout
  var WEEKS4 = 672;        // logins are counted over the first four weeks

  function pattern(name) {
    var t = [], d, x;
    if (name === 'workday') { for (d = 0; d < DAYS; d++) if (d % 7 < 5) for (x = 0; x < 8; x += 0.25) t.push(d * 24 + x); }
    else if (name === 'always') { for (x = 0; x < DAYS * 24; x += 0.5) t.push(x); }
    else if (name === 'weekly') { for (d = 0; d < DAYS; d += 7) t.push(d * 24, d * 24 + 0.25, d * 24 + 0.5); }
    else t.push(0, 0.25, 0.5);
    return t;
  }
  // The session that starts with times[0] ends at the first idle gap longer than I, or at A, whichever comes first.
  function end(times, I, A) {
    var last = times[0];
    for (var i = 1; i < times.length; i++) {
      if (times[i] >= A || times[i] - last > I) break;
      last = times[i];
    }
    return last + I >= A ? { at: A, why: 'absolute' } : { at: last + I, why: 'idle' };
  }
  function logins(times, I, A) {
    var n = 0, start = -Infinity, last = -Infinity;
    times.forEach(function (t) { if (t >= WEEKS4) return; if (t >= start + A || t - last > I) { n += 1; start = t; } last = t; });
    return n;
  }
  function span(h) { return H.duration(h * 3600); }

  function draw(root, times, user, theft, stolen, warm) {
    var mk = H.paper(root, 640, 206);
    if (!mk) return;
    var D = Math.min(Math.max(user.at, stolen ? stolen.at : 0, theft, 1) * 1.1, DAYS * 24);
    var X = function (t) { return H.r1(130 + Math.min(t, D) / D * 490); };
    mk('text', { x: 10, y: 38, 'class': 'ts' }, 'Dana’s requests');
    mk('text', { x: 10, y: 84, 'class': 'ts' }, 'Session alive');
    mk('text', { x: 10, y: 140, 'class': 'ts' }, 'Stolen copy works');
    // Activity: requests close together are drawn as one span.
    var gap = Math.max(0.5, D / 200), from = null, prev = null;
    var spans = [];
    times.forEach(function (t) {
      if (t > D) return;
      if (from === null) { from = t; prev = t; return; }
      if (t - prev > gap) { spans.push([from, prev]); from = t; }
      prev = t;
    });
    if (from !== null) spans.push([from, prev]);
    spans.forEach(function (s) { mk('rect', { x: X(s[0]), y: 27, width: H.r1(Math.max(2, X(s[1]) - X(s[0]))), height: 14, 'class': 'bar store' }); });
    // The session, from login to its end.
    mk('rect', { x: X(0), y: 73, width: H.r1(Math.max(2, X(user.at) - X(0))), height: 14, 'class': 'bar' });
    mk('line', { x1: X(user.at), x2: X(user.at), y1: 66, y2: 94, 'class': 'x' });
    var right = X(user.at) > 330;
    mk('text', { x: X(user.at) + (right ? -6 : 6), y: 106, 'class': 'ts' + (right ? ' end' : '') }, 'ends after ' + span(user.at) + ': ' + user.why + ' timeout');
    // The stolen copy, from the theft to the end of the session it belongs to.
    if (stolen) {
      mk('rect', { x: X(theft), y: 129, width: H.r1(Math.max(2, X(stolen.at) - X(theft))), height: 14, 'class': 'bar fault' });
      mk('circle', { cx: X(theft), cy: 136, r: 5, 'class': 'fill-fault' });
      var r2 = X(stolen.at) > 330;
      mk('text', { x: X(stolen.at) + (r2 ? -6 : 6), y: 162, 'class': 'ts' + (r2 ? ' end' : '') }, (warm ? 'kept warm: ' : 'used once: ') + span(stolen.at - theft) + ' of access');
    } else {
      mk('text', { x: X(theft), y: 140, 'class': 'ts' }, 'stolen after the session ended: worthless');
    }
    // Time axis with a readable step.
    mk('line', { x1: 130, x2: 620, y1: 180, y2: 180, 'class': 'axis' });
    var steps = [0.25, 0.5, 1, 2, 4, 8, 12, 24, 48, 72, 168, 336, 720, 1440, 2160, 4320, 8760];
    var step = steps.filter(function (s) { return D / s <= 6; })[0] || 8760;
    for (var t = 0; t <= D + 1e-9; t += step) {
      mk('line', { x1: X(t), x2: X(t), y1: 176, y2: 184, 'class': 'axis' });
      mk('text', { x: X(t), y: 198, 'class': 'ts mid' }, t === 0 ? 'login' : step < 24 ? H.r1(t) + ' h' : H.r1(t / 24) + ' d');
    }
  }

  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="session-lifetime"]'), function (root) {
    H.bind(root, function () {
      var I = H.val(root, 'idle'), A = H.val(root, 'absolute'), theft = H.val(root, 'theft');
      var pat = (root.querySelector('[name="pattern"]') || {}).value || 'workday';
      var warm = ((root.querySelector('[name="attacker"]') || {}).value || 'warm') === 'warm';
      if (!(I >= 0.1 && I <= 2000 && A >= 0.5 && A <= 8760 && theft >= 0 && theft <= 8760)) {
        ['user', 'logins', 'stolen'].forEach(function (n) { H.out(root, n, 'n/a'); });
        H.out(root, 'verdict', 'Enter an idle timeout between 0.1 and 2,000 hours, an absolute timeout between 0.5 and 8,760 hours, and a theft time within a year.');
        H.noPaper(root);
        return;
      }
      var times = pattern(pat);
      var user = end(times, I, A);
      var stolen = null;
      if (theft < user.at) {
        var extra = [];
        if (warm) for (var t = theft; t < A + 1; t += 1 / 6) extra.push(t); else extra.push(theft);
        var merged = times.concat(extra).sort(function (a, b) { return a - b; });
        stolen = end(merged, I, A);
      }
      var n = logins(times, I, A);
      H.out(root, 'user', 'after ' + span(user.at) + ' (' + user.why + ' timeout)');
      H.out(root, 'logins', String(n));
      H.out(root, 'stolen', stolen ? span(stolen.at - theft) : 'not at all: the session had already ended');
      var v;
      if (!stolen) v = 'The theft came after the session ended, so the copy is worthless. Short sessions limit theft only by luck of timing; revocation and detection still matter.';
      else if (warm && stolen.why === 'absolute') v = 'An attacker who keeps using the cookie keeps the idle timer from ever firing, so only the absolute timeout ends their access: ' + span(stolen.at - theft) + ' here. Shorten the absolute timeout, or rely on revocation and detection to end it sooner.';
      else if (!warm && stolen.at > user.at) v = 'One use by the attacker extended the session beyond Dana’s own last request. Idle timeouts treat every request alike.';
      else v = 'The copy works for ' + span(stolen.at - theft) + ', until the session ends by its ' + stolen.why + ' timeout. Dana’s own activity keeps a stolen session alive too, because both use the same identifier.';
      H.out(root, 'verdict', v + ' Dana logs in ' + (n === 1 ? 'once' : n + ' times') + ' in four weeks with these settings.');
      draw(root, times, user, theft, stolen, warm);
    });
  });
  }
  if (window.BOOK_HELPERS) main(); else document.addEventListener('DOMContentLoaded', main);
})();
