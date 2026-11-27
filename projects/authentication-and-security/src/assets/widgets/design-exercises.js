/* Chapter 38 lab: an interview mock. The reader picks the clarifying questions they would ask; each answer
   changes one part of the recommended design. Fictional scenarios only: nothing is sent or stored. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  var S = {
    b2b: {
      brief: 'Design authentication for a B2B SaaS product sold to about 300 companies. You have 45 minutes.',
      slots: [['Login', 'Email and password in the app'], ['Credential', 'Not decided'], ['Tenant model', 'Not decided'], ['Provisioning', 'Admins add and remove people by hand'], ['Revocation', 'Not decided']],
      asks: [
        ['Do some customers require their own identity provider?', 'Forty of them, a mix of SAML and OIDC.', 'Login', 'One OpenID Provider that federates to customer IdPs; local accounts for the rest'],
        ['Must leavers lose access the same day?', 'Yes, it is in the enterprise contract.', 'Provisioning', 'SCIM deprovisioning that revokes sessions and refresh tokens'],
        ['Can one person belong to several companies?', 'Yes: agencies and contractors work for many clients.', 'Tenant model', 'Global users with per-tenant memberships; tenant taken from the resource'],
        ['Which clients: browser only, or mobile too?', 'A server-rendered web app now, a native app next year.', 'Credential', 'Server-side session for the web; PKCE and short tokens for mobile later'],
        ['How fast must a disabled account stop working?', 'Within a few minutes is acceptable to customers.', 'Revocation', 'Session lookup per request now; 5-minute access tokens with refresh revocation later'],
        ['Should we use JWTs?', 'That is a mechanism. What property do you need from it?', null, null],
        ['Which vendor should we buy?', 'Assume any standards-compliant provider. What would make you build instead?', null, null]
      ]
    },
    mobile: {
      brief: 'The web app uses server-side sessions. Ship a native mobile app that calls the API.',
      slots: [['Client type', 'Not decided'], ['Login flow', 'Not decided'], ['Access token', 'Not decided'], ['Staying signed in', 'Not decided'], ['Web app', 'Not decided']],
      asks: [
        ['Can the app keep a secret?', 'No: anything in the app binary can be extracted.', 'Client type', 'Public client; no client secret'],
        ['Is there an identity provider today?', 'No. The web app verifies passwords itself.', 'Login flow', 'Introduce an OpenID Provider; Authorization Code with PKCE in the system browser'],
        ['Have tokens or headers ever leaked?', 'A debug build once logged request headers to a vendor.', 'Access token', 'Short-lived JWT access tokens bound to a device key with DPoP'],
        ['How long should users stay signed in?', 'Weeks, like other mobile apps.', 'Staying signed in', 'Rotating refresh tokens with reuse detection, kept in Keychain or Keystore'],
        ['Does the web app have to change?', 'Nothing about the web is broken.', 'Web app', 'Keep its server-side sessions; it becomes an OIDC client of the provider'],
        ['Can we use an embedded web view for a nicer login screen?', 'What could the app see inside a web view it controls?', null, null],
        ['Can the app post the password to the token endpoint?', 'The password grant is deprecated by RFC 9700. Why?', null, null]
      ]
    },
    revoke: {
      brief: 'A customer demands that disabled users lose access fast. Design logout and revocation.',
      slots: [['Web sessions', 'Not decided'], ['API access tokens', '15-minute JWTs'], ['Refresh tokens', '30 days, not rotating'], ['High-value operations', 'Same as everything else'], ['Availability', 'Not decided']],
      asks: [
        ['What does fast mean, in seconds, and for reads or writes?', 'Writes within 30 seconds; reads within 5 minutes.', 'API access tokens', '5-minute tokens plus a pushed revoked-subjects list checked on writes'],
        ['What availability must the API keep if the identity provider fails?', 'The API promises 99.95%; the provider 99.9%.', 'Availability', 'Local validation; no per-request introspection; writes fail closed only when the list is stale'],
        ['Which operations are high value?', 'Payments and data exports.', 'High-value operations', 'Introspection or step-up on those operations only'],
        ['What happens to refresh tokens on disable?', 'Today, nothing.', 'Refresh tokens', 'Revoke families at disable; rotation with reuse detection'],
        ['Is there a web session too?', 'Yes, server-side, in PostgreSQL.', 'Web sessions', 'Unchanged: revocation and status check on the next request'],
        ['Can we switch everything to opaque tokens?', 'What would that cost per request, and when the provider is down?', null, null]
      ]
    },
    partner: {
      brief: 'Partners want to build integrations on your API. Design how they get access.',
      slots: [['Mechanism', 'Not decided'], ['Approval', 'Not decided'], ['Scopes', 'Not decided'], ['Cut-off', 'Not decided'], ['Tenant boundary', 'Not decided']],
      asks: [
        ['Do integrations act for one user, or for a whole workspace?', 'Both: some read one user’s tasks, some sync a workspace.', 'Mechanism', 'Authorization Code with PKCE for user grants; admin-approved installs per workspace'],
        ['Who decides which partner apps are allowed?', 'Enterprise admins want an allowlist.', 'Approval', 'Workspace admin allowlist, then user consent'],
        ['What data do they need?', 'Read tasks and write comments, nothing else.', 'Scopes', 'Narrow resource scopes requested incrementally'],
        ['How does a customer cut off a partner?', 'One click, for the whole workspace, effective at once.', 'Cut-off', 'Uninstall revokes every grant of that app in the workspace; refresh revocation at once'],
        ['Can one partner app serve many customers?', 'Yes, through a public marketplace.', 'Tenant boundary', 'Grants per workspace; resource checks still decide every call'],
        ['Aren’t API keys simpler?', 'Whose authority does a key carry, and who rotates it?', null, null]
      ]
    }
  };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="interview-mock"]'), function (root) {
    var pick = root.querySelector('select[name="scenario"]');
    var asksBox = root.querySelector('[data-out="asks"]');
    var design = root.querySelector('[data-out="design"]');
    var log = root.querySelector('[data-out="log"]');
    var asked = [];
    function render() {
      var sc = S[pick.value] || S.b2b;
      H.out(root, 'brief', sc.brief);
      asksBox.innerHTML = '';
      sc.asks.forEach(function (a, i) {
        var b = el('button', 'btn ghost small', a[0]);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(asked.indexOf(i) >= 0));
        b.addEventListener('click', function () {
          var at = asked.indexOf(i);
          if (at >= 0) asked.splice(at, 1); else asked.push(i);
          render();
        });
        asksBox.appendChild(b);
      });
      var values = {}, from = {};
      sc.slots.forEach(function (s) { values[s[0]] = s[1]; });
      asked.forEach(function (i, n) { var a = sc.asks[i]; if (a[2]) { values[a[2]] = a[3]; from[a[2]] = n + 1; } });
      design.innerHTML = '';
      sc.slots.forEach(function (s) {
        var d = el('div'), dd = el('dd', '', values[s[0]]);
        d.appendChild(el('dt', '', s[0]));
        if (from[s[0]]) dd.appendChild(el('small', '', ' (after answer ' + from[s[0]] + ')'));
        d.appendChild(dd);
        design.appendChild(d);
      });
      log.innerHTML = '';
      if (!asked.length) log.appendChild(el('p', '', 'No questions asked yet. Each answer appears here with the change it makes to the design.'));
      else {
        var ol = el('ol');
        asked.forEach(function (i) {
          var a = sc.asks[i], li = el('li');
          li.appendChild(el('b', '', a[0] + ' '));
          li.appendChild(document.createTextNode('Interviewer: “' + a[1] + '” '));
          li.appendChild(el('i', '', a[2] ? 'Design change: ' + a[2] + ' becomes “' + a[3] + '”.' : 'No design change: this question names a technology instead of a constraint.'));
          ol.appendChild(li);
        });
        log.appendChild(ol);
      }
      var keys = sc.asks.filter(function (a) { return a[2]; }).length;
      var gotKeys = asked.filter(function (i) { return sc.asks[i][2]; }).length;
      var traps = asked.length - gotKeys;
      var v = gotKeys === 0 ? 'The design above is what you would propose without asking anything. Every “Not decided” is a guess an interviewer will probe.'
        : gotKeys < keys ? gotKeys + ' of ' + keys + ' constraints found. The parts still at their defaults rest on assumptions you have not checked; say them out loud.'
        : 'All ' + keys + ' constraints found. Now defend the design by naming what would change it.';
      if (traps) v += ' ' + traps + (traps === 1 ? ' question' : ' questions') + ' named a technology rather than a requirement; interviewers notice that.';
      H.out(root, 'verdict', v);
    }
    pick.addEventListener('change', function () { asked = []; render(); });
    render();
  });
})();
