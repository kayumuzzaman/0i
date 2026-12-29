/* Chapter 33 lab: review a Content-Security-Policy header against strict-policy recommendations
   (OWASP CSP Cheat Sheet, CSP Level 3). It parses the text you type and reports which recommended
   properties are present. It fetches nothing, runs nothing and stores nothing.
   The markup carries the output for the default header. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;

  function parse(header) {
    var dirs = {};
    String(header || '').split(';').forEach(function (part) {
      var toks = part.trim().split(/\s+/).filter(Boolean);
      if (!toks.length) return;
      var name = toks[0].toLowerCase();
      if (!(name in dirs)) dirs[name] = toks.slice(1).map(function (t) { return t.toLowerCase(); }); // first one wins
    });
    return dirs;
  }
  function has(l, kw) { return !!l && l.indexOf(kw) > -1; }
  function nonceOrHash(l) { return !!l && l.some(function (t) { return /^'(nonce|sha256|sha384|sha512)-/.test(t); }); }
  function hosts(l) { return !!l && l.some(function (t) { return t.charAt(0) !== "'" ; }); }

  function review(header) {
    var d = parse(header);
    var script = d['script-src'] || d['default-src'] || null;
    var objects = d['object-src'] || d['default-src'] || null;
    var checks = [
      ['Scripts are restricted', !!script, 'Add script-src. Without it, and without default-src, scripts are unrestricted.'],
      ['Scripts are authorized by nonce or hash', nonceOrHash(script), 'Use a per-response nonce or a hash so the page names its own scripts instead of trusting hosts.'],
      ['No effective unsafe-inline', !has(script, "'unsafe-inline'") || nonceOrHash(script) || has(script, "'strict-dynamic'"), "'unsafe-inline' with no nonce or hash allows every inline script. Browsers ignore it when a nonce or hash is present."],
      ['No reliance on a host allowlist', has(script, "'strict-dynamic'") || !hosts(script), "Host allowlists are routinely too broad. Add 'strict-dynamic' so allowlists are ignored, or remove them."],
      ["object-src is 'none'", has(objects, "'none'"), "Set object-src 'none'. script-src does not cover plugin embeds."],
      ['base-uri is restricted', has(d['base-uri'], "'none'") || has(d['base-uri'], "'self'"), "Set base-uri 'none' (or 'self'). It does not fall back to default-src."],
      ['frame-ancestors is set', !!d['frame-ancestors'], "Set frame-ancestors 'none' or an exact list, as a response header (it is ignored in a meta tag)."],
      ['Violations are reported', !!(d['report-to'] || d['report-uri']), 'Add report-to, with a Reporting-Endpoints header that names its URL, so blocked scripts reach monitoring. Roll out first with the Report-Only header.'],
      ['Trusted Types required', has(d['require-trusted-types-for'], "'script'"), "Optional here: require-trusted-types-for 'script' closes DOM sinks in browsers that support it (Baseline 2026)."]
    ];
    var style = !script ? 'None' : nonceOrHash(script) ? (has(script, "'strict-dynamic'") ? 'Strict: nonce or hash with strict-dynamic' : 'Nonce or hash based') :
      has(script, "'unsafe-inline'") ? 'Weak: unsafe-inline' : 'Allowlist based';
    return { checks: checks, style: style };
  }

  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="csp-review"]'), function (root) {
    var input = root.querySelector('[name="csp"]');
    var listEl = root.querySelector('[data-out="list"]');
    H.bind(root, function () {
      var r = review(input ? input.value : '');
      var passed = r.checks.filter(function (c) { return c[1]; }).length;
      H.out(root, 'style', r.style);
      H.out(root, 'passed', passed + ' of ' + r.checks.length);
      if (listEl) {
        listEl.textContent = '';
        r.checks.forEach(function (c) {
          var li = H.make('li');
          li.textContent = (c[1] ? 'Pass: ' : 'Missing: ') + c[0] + (c[1] ? '.' : '. ' + c[2]);
          listEl.appendChild(li);
        });
      }
      var missing = r.checks.slice(0, 8).filter(function (c) { return !c[1]; }).length;
      H.out(root, 'verdict', missing === 0
        ? 'This header meets every strict-policy recommendation the lab checks. A CSP still contains an injection rather than fixing it: keep output encoding as the primary control.'
        : 'This header misses ' + missing + ' of the eight core recommendations. Fix the items marked Missing, deploy the result as Content-Security-Policy-Report-Only, and enforce it once the reports are clean.');
    });
  });
})();
