/* Chapter 21 calculator: how long a leaver keeps access after the customer disables the account in its IdP.
   The markup carries the numbers for the default inputs; this script recomputes them on every change. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var TARGET = 60; // Acme: access ends within one hour of the account being disabled in Acme's IdP
  function mins(m) { return H.duration(m * 60); }
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="leaver-time"]'), function (root) {
    H.bind(root, function () {
      var sync = H.val(root, 'sync'), at = H.val(root, 'at'), rt = H.val(root, 'rt');
      var sel = root.querySelector('[name="revoke"]'), revoke = sel ? sel.value === 'yes' : true;
      if (!(sync >= 0 && sync <= 1440 && at >= 1 && at <= 1440 && rt >= 1 && rt <= 365)) {
        ['web', 'data', 'token', 'worst'].forEach(function (k) { H.out(root, k, 'n/a'); });
        H.out(root, 'verdict', 'Enter a delay up to 1,440 minutes, a token lifetime from 1 to 1,440 minutes and a refresh lifetime from 1 to 365 days.');
        return;
      }
      var token = sync + at;
      var worst = revoke ? token : sync + rt * 1440;
      H.out(root, 'web', revoke ? mins(sync) : 'not revoked');
      H.out(root, 'data', mins(sync));
      H.out(root, 'token', revoke ? mins(token) : 'renewed for ' + rt + ' days');
      H.out(root, 'worst', mins(worst));
      var v;
      if (!revoke) v = 'Fails the one-hour requirement. Workspace data stops when SCIM arrives, but the person stays signed in: the web session survives and the refresh token family keeps minting access tokens for up to ' + rt + ' days. Revocation at the IdP is what ends that.';
      else if (worst <= TARGET) v = 'Meets the one-hour requirement with ' + mins(TARGET - worst) + ' to spare. Workspace data stops when SCIM arrives; the remaining access token reaches only user-level endpoints until it expires.';
      else if (sync <= TARGET) v = 'Workspace data stops within the hour, but the last access token outlives it by ' + mins(worst - TARGET) + '. Shorten the access token lifetime, or add the revoked-subjects list that Part V introduces for high-risk endpoints.';
      else v = 'The SCIM delay alone exceeds the hour. No WorkSphere setting fixes that: the customer’s provisioning schedule must change, or the contract must state the real delay.';
      H.out(root, 'verdict', v);
    });
  });
})();
