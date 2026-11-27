/* Chapter 3 lab: is a cookie stored, sent or readable?
   Applies the browser rules described in the chapter to a fictional cookie set by
   https://app.worksphere.example (Path is always /). It sets no cookies and sends nothing.
   The markup carries the outputs for the default choices; this script recomputes them on every change. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  function pick(root, name) { var el = root.querySelector('[name="' + name + '"]'); return el ? el.value : ''; }
  function on(root, name) { var el = root.querySelector('[name="' + name + '"]'); return !!(el && el.checked); }

  function evaluate(c) {
    var name = (c.prefix === 'host' ? '__Host-' : c.prefix === 'secure' ? '__Secure-' : '') + 'ws_sid';
    var parts = [name + '=EXAMPLE', 'Path=/'];
    if (c.domain === 'parent') parts.push('Domain=worksphere.example');
    if (c.secure) parts.push('Secure');
    if (c.httponly) parts.push('HttpOnly');
    if (c.samesite !== 'unset') parts.push('SameSite=' + c.samesite);
    var header = parts.join('; ');

    // 1. Would the browser store it at all?
    var reject = null;
    if (c.prefix === 'host' && (!c.secure || c.domain === 'parent'))
      reject = 'The browser rejects a __Host- cookie unless it has Secure, Path=/ and no Domain attribute. That refusal is the prefix doing its job: nobody can set this name with a wider scope.';
    else if (c.prefix === 'secure' && !c.secure)
      reject = 'The browser rejects a __Secure- cookie that lacks the Secure attribute.';
    else if (c.samesite === 'None' && !c.secure)
      reject = 'RFC 6265bis tells browsers to ignore a SameSite=None cookie without Secure, and Chromium does. Whatever another engine does, this cookie is misconfigured.';
    if (reject) {
      return { header: header, stored: 'No', result: c.context === 'script' ? 'Nothing to read' : 'Nothing to send', verdict: reject };
    }

    // The effective SameSite rule for this browser.
    var eff = c.samesite;
    var defaulted = false;
    if (eff === 'unset') { defaulted = true; eff = c.engine === 'chromium' ? 'Lax' : 'None'; }
    var why = defaulted
      ? (c.engine === 'chromium' ? 'With no SameSite attribute, Chromium treats the cookie as Lax. ' : 'With no SameSite attribute, Firefox and Safari apply no restriction, as if it were None. ')
      : '';

    switch (c.context) {
      case 'same':
        return { header: header, stored: 'Yes', result: 'Sent',
          verdict: 'A same-origin request over HTTPS gets the cookie whatever its SameSite value. This is the request the cookie exists for.' };
      case 'link':
        if (eff === 'Strict') return { header: header, stored: 'Yes', result: 'Not sent',
          verdict: 'Strict keeps the cookie off every request started by another site, including a plain link. Dana arrives logged out and must click again, which is the usability cost Chapter 6 weighs against Lax.' };
        return { header: header, stored: 'Yes', result: 'Sent',
          verdict: why + 'A top-level GET navigation from another site carries the cookie. That is safe only because no WorkSphere route changes state on GET.' };
      case 'form':
        if (eff === 'Strict' || (eff === 'Lax' && !defaulted)) return { header: header, stored: 'Yes', result: 'Not sent',
          verdict: 'A cross-site form POST is not a top-level GET navigation, so SameSite=' + eff + ' keeps the cookie off it. This is the main CSRF protection SameSite gives, and it does not cover same-site pages or routes that change state on GET.' };
        if (eff === 'Lax') return { header: header, stored: 'Yes', result: 'Not sent',
          verdict: why + 'A cross-site POST is refused, except in the first two minutes after the cookie is set, when Chromium still sends a defaulted cookie on top-level POSTs. Set SameSite explicitly to remove that exception.' };
        return { header: header, stored: 'Yes', result: 'Sent',
          verdict: why + 'The cookie goes with Eve’s forged POST, so only server-side checks (Fetch Metadata, Origin, a form token) stand between her and a state change.' };
      case 'sibling':
        if (c.domain === 'unset') return { header: header, stored: 'Yes', result: 'Not sent',
          verdict: 'A host-only cookie goes only to app.worksphere.example. The vendor-run marketing site never sees it, whatever SameSite says.' };
        return { header: header, stored: 'Yes', result: 'Sent',
          verdict: 'Domain=worksphere.example sends the cookie to every subdomain, and SameSite does not help because www is same-site. A bug or a compromised vendor there can now use WorkSphere sessions, and can also set cookies for the whole domain.' };
      case 'http':
        if (c.secure) return { header: header, stored: 'Yes', result: 'Not sent',
          verdict: 'Secure keeps the cookie off plain HTTP, so an attacker on the network who answers this request sees nothing. HSTS goes further and stops the browser from making the request at all.' };
        return { header: header, stored: 'Yes', result: 'Sent in cleartext',
          verdict: 'Without Secure, the session travels unencrypted on any plain-HTTP request, readable and replayable by anyone on the network path.' };
      case 'script':
        if (c.httponly) return { header: header, stored: 'Yes', result: 'Not readable',
          verdict: 'HttpOnly hides the cookie from document.cookie, so an injected script cannot copy it. The same script can still send requests that the browser attaches it to.' };
        return { header: header, stored: 'Yes', result: 'Readable',
          verdict: 'Without HttpOnly, any script in the page, including an injected one, can read the session identifier and send it anywhere. The attacker then uses it from their own machine.' };
    }
    return { header: header, stored: 'Yes', result: 'n/a', verdict: '' };
  }

  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="cookie-lab"]'), function (root) {
    H.bind(root, function () {
      var r = evaluate({
        prefix: pick(root, 'prefix'), domain: pick(root, 'domain'), samesite: pick(root, 'samesite'),
        engine: pick(root, 'engine'), secure: on(root, 'secure'), httponly: on(root, 'httponly'), context: pick(root, 'context')
      });
      H.out(root, 'header', r.header);
      H.out(root, 'stored', r.stored);
      H.out(root, 'result', r.result);
      H.out(root, 'verdict', r.verdict);
    });
  });
})();
