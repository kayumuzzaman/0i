/* Chapter 22 lab: which of three fictional tokens an API verifier accepts.
   Every value is fictional and nothing leaves the page. The markup carries the default result. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var T = {
    1: {
      header: '{"alg":"ES256","typ":"at+jwt","kid":"ws-2026-10"}',
      claims: '{"iss":"https://id.worksphere.example","sub":"u_88","aud":"https://api.worksphere.example","client_id":"ws-mobile","scope":"projects:read projects:write","iat":1792500000,"exp":1792500900,"jti":"at_EXAMPLE_7f3a"}'
    },
    2: {
      header: '{"alg":"ES256","typ":"JWT","kid":"ws-2026-10"}',
      claims: '{"iss":"https://id.worksphere.example","sub":"u_88","aud":"ws-mobile","iat":1792500000,"exp":1792500300,"auth_time":1792486320,"amr":["pwd","otp"],"nonce":"EXAMPLE-n-4Qx"}'
    },
    3: {
      header: 'none: not a JWT',
      claims: 'EXAMPLE-rt-opaque-NOT-REAL (a random handle; its record lives only at the identity provider)'
    }
  };
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="token-pick"]'), function (root) {
    H.bind(root, function () {
      var t = H.val(root, 'token'), strict = H.val(root, 'verifier') === 1;
      var tok = T[t] || T[1];
      H.out(root, 'header', tok.header);
      H.out(root, 'claims', tok.claims);
      var decision, verdict;
      if (t === 1) {
        decision = 'Accepted';
        verdict = strict
          ? 'Accepted, correctly. typ is at+jwt, aud names this API, and the signature and expiry check out. Authorization of each project still follows, and the API cannot tell from the token whether Omar was disabled after 13:55.'
          : 'Accepted, and rightly so for this token. But the same verifier would accept the ID token too: try it.';
      } else if (t === 2) {
        decision = strict ? 'Rejected: 401 invalid_token' : 'Accepted (wrongly)';
        verdict = strict
          ? 'Rejected. The typ header is JWT, not at+jwt, and aud is the client ws-mobile, not this API. Either check alone stops it; RFC 9068 requires both.'
          : 'Accepted, and that is the vulnerability. Same issuer, same signing key, so signature and iss pass. Anyone who finds this ID token in a log or a logout URL now has API access as Omar for the rest of its five minutes, longer at providers with hour-long ID tokens.';
      } else {
        decision = 'Rejected: 401 invalid_token';
        verdict = 'Rejected: it is not a JWT and no API can validate it. Fix the client too. Refresh tokens go only to the token endpoint (RFC 6749, section 1.5), and this one has probably been written to the API access log already, so revoke it.';
      }
      H.out(root, 'decision', decision);
      H.out(root, 'verdict', verdict);
    });
  });
})();
