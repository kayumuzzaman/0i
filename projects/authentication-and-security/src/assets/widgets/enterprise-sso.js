/* Chapter 20 lab: a SAML Response checker over a fictional, simplified Response from Acme's IdP.
   Nothing here is a real assertion or key, and nothing is sent anywhere. The markup carries the output
   for the default inputs; this script recomputes it on every change. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var ISSUE = 9 * 3600 + 14 * 60 + 30;         // IssueInstant 09:14:30
  var NOT_BEFORE = -30, NOT_ON_OR_AFTER = 300;  // relative to IssueInstant
  var ACS = 'https://id.worksphere.example/saml/acme/acs';
  var OTHER_ACS = 'https://crm.acme.example/saml/acs';
  function clock(s) {
    s = ((Math.round(s) % 86400) + 86400) % 86400;
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(Math.floor(s / 3600)) + ':' + p(Math.floor(s / 60) % 60) + ':' + p(s % 60);
  }
  function esc(t) { return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function sel(root, name) { var e = root.querySelector('[name="' + name + '"]'); return e ? e.value : ''; }

  function evaluate(o) {
    var now = ISSUE + o.age, fails = [];
    var add = function (check, why) { fails.push({ check: check, why: why }); };
    if (o.dest === 'missing') add('Destination', 'The Response has no Destination. The broker requires it on every Response, as the OWASP cheat sheet recommends, and the Bindings specification requires it whenever the message is signed.');
    if (o.dest === 'other') add('Destination', 'Destination names another service provider’s ACS. This response was addressed to somewhere else and must not be accepted here.');
    if (o.sig === 'none') add('Signature', 'Nothing in the document is signed. Over the POST binding the profile requires signed assertions; an unsigned response is something anyone could have typed.');
    if (o.sig === 'bad') add('Signature', 'The signature does not verify: the assertion was changed after Acme signed it, so its digest no longer matches.');
    if (o.sig === 'keyinfo') add('Signature', 'The signature verifies only with a key carried inside the message. Anyone can sign with a key of their own; the broker trusts only the certificate pinned for Acme’s connection.');
    if (o.sig !== 'none') {
      if (o.covers === 'other') add('Signed element', 'Signature wrapping: the valid signature covers assertion _a90, moved into an extension, while the assertion that would be read is the forged, unsigned _evil naming Priya.');
      if (o.covers === 'response' && o.policy === 'assertion') add('Signed element', 'Only the Response is signed. That covers the assertion by inheritance, but this connection requires the assertion itself to be signed, so the broker refuses it.');
    }
    if (o.irt === 'used') add('InResponseTo', 'Request _r81 was already answered and consumed. A second response to the same request is a replay or a double submit.');
    if (o.irt === 'other') add('InResponseTo', 'Request _r40 is pending, but for another browser’s login. Accepting it would let someone finish their own login inside this browser.');
    if (o.irt === 'absent') add('InResponseTo', 'No InResponseTo: this is an unsolicited, IdP-initiated response. WorkSphere’s connections refuse them because nothing ties them to this browser.');
    if (o.dest === 'other') add('Recipient', 'SubjectConfirmationData names another ACS as Recipient, so the bearer assertion may not be presented here.');
    if (now - o.skew >= ISSUE + NOT_ON_OR_AFTER) add('Time window', 'NotOnOrAfter was ' + clock(ISSUE + NOT_ON_OR_AFTER) + '. The broker’s clock reads ' + clock(now) + ', and even with ' + o.skew + ' s of skew the window has closed.');
    else if (now + o.skew < ISSUE + NOT_BEFORE) add('Time window', 'NotBefore is ' + clock(ISSUE + NOT_BEFORE) + ' and the broker’s clock reads ' + clock(now) + ': not yet valid, even with ' + o.skew + ' s of skew. A clock this far behind is an operations problem worth an alert.');
    if (o.aud === 'crm') add('Audience', 'The audience is Acme’s CRM, not https://id.worksphere.example/saml/acme. A genuine assertion for another service provider must be refused.');
    if (o.aud === 'none') add('Audience', 'There is no AudienceRestriction. The Web Browser SSO Profile requires one naming the service provider, so the broker cannot tell whom this was for.');
    return { fails: fails, now: now };
  }

  function xml(o, r) {
    var L = [], bad = {};
    var f = function (c) { return r.fails.some(function (x) { return x.check === c; }); };
    var push = function (text, isBad) { L.push(isBad ? '<span class="ln-bad">' + esc(text) + '</span>' : esc(text)); };
    var irtVal = o.irt === 'other' ? '_r40' : '_r81';
    var irtAttr = o.irt === 'absent' ? '' : ' InResponseTo="' + irtVal + '"';
    var dest = o.dest === 'other' ? OTHER_ACS : ACS;
    var key = o.sig === 'keyinfo' ? 'key from KeyInfo in this message' : o.sig === 'bad' ? 'Acme pinned cert, digest mismatch' : 'Acme pinned cert';
    push('<samlp:Response ID="_resp55"' + irtAttr + (o.dest === 'missing' ? '>   (no Destination)' : ''), f('InResponseTo') || o.dest === 'missing');
    if (o.dest !== 'missing') push('    Destination="' + dest + '">', f('Destination'));
    push('  <saml:Issuer>https://idp.acme.example/saml</saml:Issuer>', false);
    if (o.sig !== 'none' && o.covers === 'response') push('  <ds:Signature> Reference URI="#_resp55", key: ' + key + ' </ds:Signature>', f('Signature') || f('Signed element'));
    var id = o.covers === 'other' ? '_evil' : '_a77';
    push('  <saml:Assertion ID="' + id + '">' + (o.covers === 'other' ? '   (unsigned, forged)' : ''), o.covers === 'other' && o.sig !== 'none');
    if (o.sig !== 'none' && o.covers === 'assertion') push('    <ds:Signature> Reference URI="#_a77", key: ' + key + ' </ds:Signature>', f('Signature'));
    push('    <saml:Subject>', false);
    push(o.covers === 'other' ? '      <saml:NameID>acme-1c2d</saml:NameID>  (Priya)' : '      <saml:NameID>acme-7f3a91</saml:NameID>  (Dana)', o.covers === 'other' && o.sig !== 'none');
    push('      <saml:SubjectConfirmationData' + irtAttr, f('InResponseTo'));
    push('          Recipient="' + dest + '"', f('Recipient'));
    push('          NotOnOrAfter="' + clock(ISSUE + NOT_ON_OR_AFTER) + '"/>', f('Time window'));
    push('    </saml:Subject>', false);
    push('    <saml:Conditions NotBefore="' + clock(ISSUE + NOT_BEFORE) + '" NotOnOrAfter="' + clock(ISSUE + NOT_ON_OR_AFTER) + '">', f('Time window'));
    if (o.aud === 'none') push('      (no AudienceRestriction)', true);
    else push('      <saml:Audience>' + (o.aud === 'crm' ? 'https://crm.acme.example' : 'https://id.worksphere.example/saml/acme') + '</saml:Audience>', f('Audience'));
    push('    </saml:Conditions>', false);
    push('  </saml:Assertion>', false);
    if (o.covers === 'other' && o.sig !== 'none') {
      push('  <samlp:Extensions><saml:Assertion ID="_a90"> signed, Eve', true);
      push('    <ds:Signature> Reference URI="#_a90", key: ' + key + ' </ds:Signature> …', true);
      push('  </saml:Assertion></samlp:Extensions>', true);
    }
    push('</samlp:Response>', false);
    push('broker clock: ' + clock(r.now) + ', skew allowed: ' + o.skew + ' s', f('Time window'));
    return L.join('\n');
  }

  var TOTAL = 7;
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="saml-check"]'), function (root) {
    var code = root.querySelector('[data-out="xml"]');
    H.bind(root, function () {
      var o = { sig: sel(root, 'sig'), covers: sel(root, 'covers'), policy: sel(root, 'policy'), aud: sel(root, 'aud'),
        irt: sel(root, 'irt'), dest: sel(root, 'dest'), age: H.val(root, 'age'), skew: H.val(root, 'skew') };
      if (!(o.age >= -600 && o.age <= 1800 && o.skew >= 0 && o.skew <= 600)) {
        H.out(root, 'decision', 'n/a'); H.out(root, 'first', 'n/a'); H.out(root, 'count', 'n/a');
        H.out(root, 'verdict', 'Enter an arrival time between −600 and 1,800 seconds and a skew between 0 and 600 seconds.');
        return;
      }
      var r = evaluate(o);
      var checks = [];
      r.fails.forEach(function (x) { if (checks.indexOf(x.check) < 0) checks.push(x.check); });
      H.out(root, 'decision', r.fails.length ? 'Reject' : 'Accept');
      H.out(root, 'first', r.fails.length ? r.fails[0].check : 'none');
      H.out(root, 'count', checks.length + ' of ' + TOTAL);
      var v;
      if (!r.fails.length) {
        v = o.covers === 'response'
          ? 'Accepted under this connection’s relaxed policy: the signed Response covers the assertion by inheritance, and every other check passes. It is sound only because the validator confirms the signed Response is the one it reads; WorkSphere still asks customers to sign assertions.'
          : 'Every check passes. The signature was made with the certificate pinned for this connection and covers exactly the assertion the broker reads, the response was addressed to this ACS and this entity ID, it answers a request this browser made, and it arrived inside its window.';
        if (o.skew > 180) v += ' Note the skew: ' + o.skew + ' s widens every replay window by the same amount.';
      } else {
        v = r.fails[0].why;
        if (checks.length > 1) v += ' Also failing: ' + checks.slice(1).join(', ') + '.';
        v += ' The user sees one generic failure page; the reasons go to the connection’s log.';
      }
      H.out(root, 'verdict', v);
      if (code) code.innerHTML = xml(o, r);
    });
  });
})();
