/* Chapter 28 lab: build an authorization test matrix of routes by roles by tenants, and show which
   cells are cross-tenant (the ones that catch a BOLA). The markup carries the numbers and the drawing
   for the default inputs; this script redraws them on every change. No real requests are made. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="bola-matrix"]'), function (root) {
    H.bind(root, function () {
      var routes = H.val(root, 'routes'), roles = H.val(root, 'roles'), tenants = H.val(root, 'tenants');
      if (!(routes >= 1 && routes <= 40 && roles >= 1 && roles <= 12 && tenants >= 1 && tenants <= 6)) {
        H.out(root, 'cases', 'n/a'); H.out(root, 'cross', 'n/a'); H.out(root, 'catch', 'n/a');
        H.out(root, 'verdict', 'Enter 1 to 40 routes, 1 to 12 roles and 1 to 6 tenants.');
        return;
      }
      var cases = routes * roles * tenants;
      // A case is cross-tenant when the caller's home tenant is not the object's tenant.
      // Share of caller/tenant pairs that are cross-tenant is (tenants - 1) / tenants.
      var crossFrac = tenants <= 1 ? 0 : (tenants - 1) / tenants;
      var cross = Math.round(cases * crossFrac);
      H.out(root, 'cases', H.compact(cases));
      H.out(root, 'cross', tenants <= 1 ? '0 (need a second tenant)' : H.compact(cross));
      H.out(root, 'catch', tenants <= 1
        ? 'none: one tenant has no cross-tenant cell'
        : 'non-member, other tenant, read: expect 404');

      H.out(root, 'verdict', tenants <= 1
        ? 'With a single tenant the matrix has ' + H.compact(cases) + ' cases but no cross-tenant cells, so it cannot find a BOLA. Add a second tenant: the cross-tenant cells are the ones that catch it.'
        : 'With ' + routes + ' routes, ' + roles + ' roles and ' + tenants + ' tenants the matrix has ' + H.compact(cases)
          + ' cases, ' + H.compact(cross) + ' of them cross-tenant. Each cross-tenant cell expects a 404 or 403. The export route returned 200 for them, so the suite would have failed before release.');
    });
  });
})();
