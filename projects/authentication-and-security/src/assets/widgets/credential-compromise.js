/* Chapter 35 lab: when does each credential stop working after a refresh token leaks?
   Worst case: the attacker starts at the moment of the leak and refreshes whenever its access token expires.
   All times are minutes after the leak. The markup carries the results and drawing for the default inputs. */
(function () {
  'use strict';
  function main() {
  var H = window.BOOK_HELPERS;
  if (!H) return;

  function fmt(m) {
    m = Math.max(0, Math.round(m));
    if (m < 60) return m + ' min';
    if (m < 48 * 60) { var h = Math.floor(m / 60), r = m % 60; return h + ' h' + (r ? ' ' + r + ' min' : ''); }
    var d = m / 1440;
    return (d < 10 ? H.sig(d, 2) : Math.round(d)) + ' days';
  }
  function sel(root, name) { var e = root.querySelector('[name="' + name + '"]'); return e ? e.value : ''; }

  function compute(root) {
    var detect = H.val(root, 'detect') * 60, respond = H.val(root, 'respond'), L = H.val(root, 'life');
    var ttl = H.val(root, 'ttl') / 60, abs = H.val(root, 'abs') * 1440;
    if (!(detect >= 0 && respond >= 0 && L >= 1 && ttl > 0 && abs >= 1440)) return null;
    var scope = sel(root, 'scope'), rot = sel(root, 'rotation') === 'on', active = sel(root, 'device') === 'active';
    var revoke = detect + respond;
    // With rotation and an active legitimate client, its next refresh (at most one lifetime later) collides with the attacker's.
    var auto = rot && active ? L : Infinity;
    var rt = Math.min(revoke, auto, abs);
    var why = rt === auto ? 'reuse' : rt === abs ? 'absolute' : 'revoked';
    var listAt = revoke + ttl;                       // the push goes out at revocation; caches refresh within the TTL
    var hr = rt + L, std = rt + L;
    if (scope !== 'none' && revoke <= rt + L) hr = Math.min(hr, Math.max(listAt, rt));
    if (scope === 'all' && revoke <= rt + L) std = Math.min(std, Math.max(listAt, rt));
    return { detect: detect, revoke: revoke, rt: rt, hr: hr, std: std, why: why, L: L, rot: rot, active: active, scope: scope, ttl: ttl };
  }

  function lane(mk, x0, scale, y, from, to, cls, label, endText) {
    mk('text', { x: 10, y: y + 10, 'class': 'ts' }, label);
    var a = x0 + (from) * scale, b = x0 + to * scale;
    mk('rect', { x: H.r1(a), y: y, width: H.r1(Math.max(2, b - a)), height: 12, rx: 2, 'class': 'bar' + (cls ? ' ' + cls : '') });
    mk('text', { x: 536, y: y + 10, 'class': 'ts' }, endText);
  }
  function marker(mk, x, y1, y2, text, anchor) {
    mk('line', { x1: H.r1(x), x2: H.r1(x), y1: y1, y2: y2, 'class': 'e none dash' });
    mk('text', { x: H.r1(x + (anchor === 'end' ? -4 : 4)), y: y1 + 9, 'class': 'ts' + (anchor === 'end' ? ' end' : '') }, text);
  }

  function draw(root, r) {
    var mk = H.paper(root, 640, 300);
    if (!mk) return;
    var X0 = 140, W = 380;
    // Panel 1: from the leak.
    mk('text', { x: 10, y: 16, 'class': 'tb' }, 'From the leak');
    var span1 = Math.max(r.std, r.rt, r.detect) * 1.04 || 1, s1 = W / span1;
    lane(mk, X0, s1, 44, 0, r.rt, 'fault', 'Leaked refresh token', fmt(r.rt));
    lane(mk, X0, s1, 70, 0, r.hr, '', 'Access, high-risk', fmt(r.hr));
    lane(mk, X0, s1, 96, 0, r.std, '', 'Access, ordinary', fmt(r.std));
    mk('line', { x1: X0, x2: X0 + W, y1: 118, y2: 118, 'class': 'axis' });
    mk('text', { x: X0, y: 132, 'class': 'ts' }, 'leak');
    mk('text', { x: X0 + W, y: 132, 'class': 'ts end' }, fmt(span1));
    if (r.detect <= span1) marker(mk, X0 + r.detect * s1, 24, 112, 'detected', r.detect * s1 > W * 0.75 ? 'end' : 'start');
    // Panel 2: from detection.
    mk('text', { x: 10, y: 166, 'class': 'tb' }, 'From detection');
    var t0 = r.detect, end = Math.max(r.std, r.hr, r.rt, r.revoke + r.L);
    if (r.std <= t0) {
      mk('text', { x: X0, y: 214, 'class': 'ts' }, 'Every credential had already stopped working before anyone noticed.');
      return;
    }
    var span2 = (end - t0) * 1.06 || 1, s2 = W / span2;
    function seg(y, to, cls, label) {
      var v = Math.max(0, to - t0);
      lane(mk, X0, s2, y, 0, v, cls, label, v > 0 ? '+' + fmt(v) : 'already stopped');
    }
    seg(194, r.rt, 'fault', 'Leaked refresh token');
    seg(220, r.hr, '', 'Access, high-risk');
    seg(246, r.std, '', 'Access, ordinary');
    mk('line', { x1: X0, x2: X0 + W, y1: 268, y2: 268, 'class': 'axis' });
    mk('text', { x: X0, y: 282, 'class': 'ts' }, 'detection');
    mk('text', { x: X0 + W, y: 282, 'class': 'ts end' }, '+' + fmt(span2));
    if (r.revoke > t0 && r.revoke - t0 < span2) marker(mk, X0 + (r.revoke - t0) * s2, 174, 262, 'revoked', (r.revoke - t0) * s2 > W * 0.6 ? 'end' : 'start');
  }

  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="containment"]'), function (root) {
    H.bind(root, function () {
      var r = compute(root);
      if (!r) {
        ['rt', 'hr', 'std', 'after'].forEach(function (k) { H.out(root, k, 'n/a'); });
        H.out(root, 'verdict', 'Enter non-negative times, a lifetime of at least one minute and a family lifetime of at least one day.');
        H.noPaper(root);
        return;
      }
      H.out(root, 'rt', fmt(r.rt) + ' after the leak');
      H.out(root, 'hr', fmt(r.hr));
      H.out(root, 'std', fmt(r.std));
      H.out(root, 'after', r.std > r.detect ? fmt(r.std - r.detect) : 'none');
      var v;
      if (r.why === 'reuse') v = 'Reuse detection ended the family ' + fmt(r.rt) + ' after the leak, when the legitimate device refreshed and collided with the attacker. The attacker’s last access token lasted one more lifetime, so detection time barely matters here. This is what rotation buys when the real client is active.';
      else if (r.why === 'absolute') v = 'Nothing stopped the family before its absolute lifetime of ' + fmt(r.rt) + '. ' + (r.rot ? 'Rotation needs a collision, and an idle device never provides one.' : 'Without rotation, the attacker and the device can share the token without anyone noticing.') + ' Detection is the only control left.';
      else {
        var share = Math.round(r.detect / r.std * 100);
        v = 'Detection decides this window: ' + share + '% of it passed before anyone knew. After detection the refresh token died at revocation, ' +
          (r.scope === 'none' ? 'and every endpoint kept accepting already issued access tokens for a full lifetime, because there is no list.' : r.scope === 'all' ? 'and every endpoint followed within the cache lifetime, at the cost of checking the list on every request.' : 'high-risk endpoints followed within the cache lifetime and the access-token lifetime set the last minutes.') +
          (r.rot && !r.active ? ' Rotation could not help, because the legitimate device was idle and no reuse ever collided with the attacker’s use.' : !r.rot ? ' Without rotation, nothing could have noticed the theft on its own.' : '');
      }
      H.out(root, 'verdict', v);
      draw(root, r);
    });
  });
  }
  if (window.BOOK_HELPERS) main(); else document.addEventListener('DOMContentLoaded', main);
})();
