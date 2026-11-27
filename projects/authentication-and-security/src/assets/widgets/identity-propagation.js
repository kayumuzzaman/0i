/* Chapter 31 lab: token exchange explorer. Applies WorkSphere's fictional exchange policy to the chosen inputs and
   shows the claims of the token the identity provider would issue, and whether billing's plan-limits route accepts it.
   Nothing is sent anywhere; every token is fictional. The markup carries the output for the default choices. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var AUD = {
    billing: 'https://billing.internal.worksphere.example',
    projects: 'https://projects.internal.worksphere.example',
    notifications: 'https://notifications.internal.worksphere.example'
  };
  var SUBJECTS = {
    dana: { sub: 'u_42', name: 'Dana', type: 'access_token', expired: false, scopes: ['projects:read', 'projects:write'], studioNorth: true },
    priya: { sub: 'u_7', name: 'Priya', type: 'access_token', expired: false, scopes: ['projects:read', 'projects:write'], studioNorth: false },
    expired: { sub: 'u_42', name: 'Dana', type: 'access_token', expired: true, scopes: ['projects:read', 'projects:write'], studioNorth: true },
    idtoken: { sub: 'u_42', name: 'Dana', type: 'id_token', expired: false, scopes: [], studioNorth: true }
  };
  // Exchange policy at the identity provider: actor -> target audience -> scopes it may obtain.
  var POLICY = {
    projects: { billing: ['billing:read'] },
    notifications: { projects: ['projects:read'] },
    search: { projects: ['projects:read'] }
  };
  function sel(root, name) { var el = root.querySelector('[name="' + name + '"]'); return el ? el.value : ''; }
  function claims(root, c) {
    ['sub', 'act', 'aud', 'scope', 'exp'].forEach(function (k) { H.out(root, k, c ? c[k] : '(no token)'); });
  }
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="token-exchange"]'), function (root) {
    H.bind(root, function () {
      var s = SUBJECTS[sel(root, 'subject')], actor = sel(root, 'actor'), aud = sel(root, 'aud'), scope = sel(root, 'scope');
      if (!s || !AUD[aud]) return;
      var refuse = function (status, why) { H.out(root, 'status', status); claims(root, null); H.out(root, 'verdict', why + ' Billing never sees a token.'); };
      if (s.type !== 'access_token') return refuse('400 invalid_request', 'WorkSphere accepts only access tokens it issued as subject_token. An ID token tells a client who logged in; it is not authority to call anything.');
      if (s.expired) return refuse('400 invalid_request', 'The subject token has expired. An exchange cannot extend a user’s access, so an expired token yields nothing.');
      if (actor === 'none') return refuse('400 invalid_request', 'No actor_token: that would be impersonation, which WorkSphere’s policy refuses. Every exchange must name the service acting for the user.');
      var allowed = (POLICY[actor] || {})[aud];
      if (!allowed) return refuse('400 invalid_target', 'The exchange policy gives ' + actor + ' no tokens for ' + aud + '.');
      if (allowed.indexOf(scope) < 0) return refuse('400 invalid_scope', scope + ' is not in the policy for ' + actor + ' at ' + aud + ' (allowed: ' + allowed.join(' ') + ').');
      if (scope.indexOf('projects:') === 0 && s.scopes.indexOf(scope) < 0) return refuse('400 invalid_scope', 'A public API scope can only be narrowed from the subject token, which lacks ' + scope + '.');
      H.out(root, 'status', '200: token issued');
      claims(root, { sub: s.sub, act: 'sub: ws-svc-' + actor, aud: AUD[aud], scope: scope, exp: 'iat + 120 s' });
      var v;
      if (aud !== 'billing') v = 'Issued, but billing rejects it with 401: the audience is ' + aud + ', so only the ' + aud + ' service accepts this token.';
      else if (scope !== 'billing:read') v = 'Billing rejects it with 403: plan limits need billing:read.';
      else if (actor !== 'projects') v = 'Billing rejects it: plan limits accept only projects as actor.';
      else if (!s.studioNorth) v = 'The exchange succeeds, but billing answers 404: ' + s.name + ' has no membership in Studio North. The token carries authority; the resource check still runs.';
      else v = 'Billing accepts: the audience is billing, the actor is projects and matches the TLS peer, the scope includes billing:read, and Dana is a member of Studio North.';
      H.out(root, 'verdict', v);
    });
  });
})();
