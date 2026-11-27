/* Chapter 30 lab: step-up policy explorer. Applies WorkSphere's rules in API order: authorization
   first, then the step-up policy (acr, amr, auth_time age). Fictional values only; it never asks for,
   reads or sends a credential. The markup carries the output for the default selection. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var OPS = {
    project_read:     { action: 'project:read',       roles: ['owner', 'admin', 'member'], stepUp: false },
    workspace_export: { action: 'workspace:export',   roles: ['owner', 'admin'],           stepUp: true },
    billing_update:   { action: 'billing:update',     roles: ['owner'],                    stepUp: true },
    sso_configure:    { action: 'sso:configure',      roles: ['owner', 'admin'],           stepUp: true },
    grant_admin:      { action: 'member:grant_admin', roles: ['owner'],                    stepUp: true }
  };
  var ACR = { phr: 'phr', mfa: 'urn:worksphere:acr:mfa', pwd: 'urn:worksphere:acr:pwd' };
  var AMR = { pwd: ['pwd'], pwdotp: ['pwd', 'otp'], popmfa: ['pop', 'mfa'], pop: ['pop'] };
  var MAX_AGE = 900;
  function sel(root, name) { var el = root.querySelector('[name="' + name + '"]'); return el ? el.value : ''; }
  function amrText(a) { return '[' + a.map(function (m) { return '"' + m + '"'; }).join(',') + ']'; }
  function challenge(acrValues) {
    return '401, WWW-Authenticate: error="insufficient_user_authentication", acr_values="' + acrValues + '", max_age="' + MAX_AGE + '"';
  }
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="stepup-explorer"]'), function (root) {
    H.bind(root, function () {
      var op = OPS[sel(root, 'op')], role = sel(root, 'role');
      var acr = ACR[sel(root, 'acr')], amr = AMR[sel(root, 'amr')], strict = sel(root, 'policy') === 'strict';
      var age = H.val(root, 'age');
      if (!op || !acr || !amr || !(age >= 0 && age <= 100000)) {
        H.out(root, 'outcome', 'n/a'); H.out(root, 'rule', 'n/a'); H.out(root, 'response', 'n/a');
        H.out(root, 'verdict', 'Enter an authentication age from 0 to 100,000 minutes.');
        return;
      }
      // 1. Authorization first. Step-up is never consulted for an operation the role cannot perform.
      if (op.roles.indexOf(role) < 0) {
        H.out(root, 'outcome', 'Denied');
        H.out(root, 'rule', 'authorization: ' + op.action + ' requires ' + op.roles.join(' or ') + '; step-up not consulted');
        H.out(root, 'response', '403 Forbidden');
        H.out(root, 'verdict', 'A ' + role + ' may not perform ' + op.action + '. However strong or fresh the authentication (' + acr + ', ' + amrText(amr) + ', ' + age + ' min), the answer is the same: step-up never replaces authorization.');
        return;
      }
      if (!op.stepUp) {
        H.out(root, 'outcome', 'Allowed');
        H.out(root, 'rule', 'authorization: ' + op.action + ' allowed for ' + role + ' (after decide() on the project); no step-up rule');
        H.out(root, 'response', '200 OK');
        H.out(root, 'verdict', 'Ordinary work needs only a valid session or token and a positive authorization decision. The step-up policy applies to four operations, not to everything.');
        return;
      }
      // 2. Step-up policy.
      var accepted = strict ? ['phr'] : ['phr', ACR.mfa];
      var acrValues = accepted.join(' ');
      var okAcr = accepted.indexOf(acr) >= 0;
      var consistent = acr === 'phr' ? amr.indexOf('pop') >= 0 : (acr === ACR.mfa ? amr.length >= 2 : true);
      var okAmr = acr === 'phr' ? amr.indexOf('mfa') >= 0 : true;
      var fresh = age * 60 <= MAX_AGE;
      var head = 'Authorization passed: ' + role + ' may perform ' + op.action + '. ';
      var outcome = 'Step-up required', rule, v;
      if (!okAcr) {
        rule = 'step-up: acr ' + acr + ' is not accepted for ' + op.action + ' (needs ' + accepted.join(' or ') + ')';
        v = head + 'The authentication is not good enough: ' +
          (acr === ACR.mfa ? 'a password plus TOTP can be relayed by a look-alike page, and this workspace accepts only phishing-resistant sign-in.'
                           : 'a password alone is one phishable factor.') +
          ' The client re-authenticates with acr_values and max_age, then retries.';
      } else if (!consistent) {
        rule = 'step-up: amr ' + amrText(amr) + ' does not support acr ' + acr + '; treated as not met and logged';
        v = head + 'The token’s acr and amr disagree, which should never happen with WorkSphere’s IdP. The API refuses to rely on either and asks for a fresh authentication; the mismatch is logged for investigation.';
      } else if (!okAmr) {
        rule = 'step-up: passkey used without user verification; amr lacks mfa';
        v = head + 'A passkey without user verification is phishing-resistant but proves possession only, one factor. The policy needs mfa, so the user steps up with a fingerprint, face or PIN.';
      } else if (!fresh) {
        rule = 'step-up: auth_time is ' + age + ' min old; ' + op.action + ' allows ' + (MAX_AGE / 60) + ' min';
        v = head + 'The method is acceptable but too old. The challenge carries max_age so the IdP re-authenticates, and a refreshed token would not help because it keeps the old auth_time.';
      } else {
        outcome = 'Allowed';
        rule = 'step-up: acr ' + acr + ', amr ' + amrText(amr) + ', ' + age + ' min within ' + (MAX_AGE / 60) + ' min';
        v = head + 'The authentication is ' + (acr === 'phr' ? 'phishing-resistant, multi-factor' : 'multi-factor (transition: phishable, accepted only for users without a passkey)') +
          ' and recent. The operation proceeds, and the audit event records acr and auth_time.';
      }
      H.out(root, 'outcome', outcome);
      H.out(root, 'rule', rule);
      H.out(root, 'response', outcome === 'Allowed' ? (op.action === 'workspace:export' ? '202 Accepted (export job started)' : '200 OK') : challenge(acrValues));
      H.out(root, 'verdict', v);
    });
  });
})();
