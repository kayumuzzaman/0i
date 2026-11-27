/* Chapter 29 lab: choose which enforcement layers are on, and see which developer mistakes each
   configuration still lets through. Fictional scenarios; nothing leaves the browser.
   The markup carries the output for the default selection; this script recomputes it on every change. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var NAMES = {
    l_gw: 'the gateway', l_authn: 'service re-validation', l_route: 'the route policy',
    l_decide: 'authorize()', l_repo: 'the scoped repository', l_rls: 'row-level security'
  };
  // Each bug lists, in pipeline order, the layers that would stop it. A layer the bug itself removes
  // (for example "handler forgets authorize()") is simply not in its list.
  var BUGS = [
    { key: 'b1', stops: ['l_authn'], short: 'a request that skips the gateway' },
    { key: 'b2', stops: ['l_gw', 'l_authn'], short: 'an expired token' },
    { key: 'b3', stops: ['l_route', 'l_decide'], short: 'a member on an admin-only route' },
    { key: 'b4', stops: ['l_decide', 'l_rls'], short: 'a raw unscoped query across tenants' },
    { key: 'b5', stops: ['l_repo', 'l_rls'], short: 'a forgotten authorize() across tenants' },
    { key: 'b6', stops: [], short: 'a forgotten authorize() inside one tenant' },
    { key: 'b7', stops: ['l_rls'], short: 'a raw query with no decision across tenants' }
  ];
  function on(root, name) { var el = root.querySelector('[name="' + name + '"]'); return !!(el && el.checked); }
  function list(items) {
    if (items.length < 2) return items.join('');
    return items.slice(0, -1).join(', ') + (items.length > 2 ? ',' : '') + ' and ' + items[items.length - 1];
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="enforcement-explorer"]'), function (root) {
    H.bind(root, function () {
      var through = [];
      BUGS.forEach(function (b) {
        var by = null;
        for (var i = 0; i < b.stops.length; i++) if (on(root, b.stops[i])) { by = b.stops[i]; break; }
        H.out(root, b.key, by ? 'Stopped by ' + NAMES[by] : 'Gets through');
        if (!by) through.push(b.short);
      });
      var stopped = BUGS.length - through.length;
      var v = stopped + ' of ' + BUGS.length + ' bugs are stopped.';
      if (through.length) v += ' Still getting through: ' + list(through) + '.';
      if (!on(root, 'l_rls') && through.indexOf(BUGS[6].short) >= 0) v += ' Add row-level security for the raw query with no decision.';
      if (!on(root, 'l_decide')) v += ' Without authorize(), nothing enforces visibility, ownership or grants inside a tenant.';
      v += ' The forgotten decision inside one tenant is caught only by the test matrix, because no structural layer knows what “private” means.';
      if (!on(root, 'l_authn') && on(root, 'l_gw')) v += ' ' + cap('a request that reaches a service around the gateway meets no token check at all.');
      H.out(root, 'verdict', v);
    });
  });
})();
