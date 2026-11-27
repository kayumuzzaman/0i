/* Chapter 40 labs.
   ref-explorer: filters the parameter, claim, header and error table that is already in the markup.
   success-check: counts the self-assessment ticks and remembers them in this browser only.
   Neither sends, stores or asks for any credential. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var NAMES = { param: 'parameter', claim: 'claim', header: 'header', error: 'error code' };
  var ORDER = ['param', 'claim', 'error', 'header'];
  function has(list, v) { return !v || (' ' + list + ' ').indexOf(' ' + v + ' ') > -1; }

  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="ref-explorer"]'), function (root) {
    var rows = Array.prototype.slice.call(root.querySelectorAll('tbody tr'));
    var field = function (n) { var el = root.querySelector('[name="' + n + '"]'); return el ? el.value : ''; };
    H.bind(root, function () {
      var q = field('q').trim().toLowerCase(), kind = field('kind'), flow = field('flow'), from = field('from'), check = field('check');
      var shown = 0, kinds = {};
      rows.forEach(function (tr) {
        var ok = has(tr.getAttribute('data-kind'), kind) && has(tr.getAttribute('data-flows'), flow) &&
          has(tr.getAttribute('data-from'), from) && has(tr.getAttribute('data-check'), check) &&
          (!q || tr.textContent.toLowerCase().indexOf(q) > -1);
        tr.hidden = !ok;
        if (ok) { shown++; var k = tr.getAttribute('data-kind'); kinds[k] = (kinds[k] || 0) + 1; }
      });
      H.out(root, 'count', shown + ' of ' + rows.length);
      H.out(root, 'kinds', shown ? ORDER.filter(function (k) { return kinds[k]; }).map(function (k) {
        return kinds[k] + ' ' + NAMES[k] + (kinds[k] === 1 ? '' : 's');
      }).join(', ') : 'nothing');
      var any = q || kind || flow || from || check;
      H.out(root, 'verdict', !any
        ? 'Every entry is shown. Pick “Checked by: API” to get the list a resource server must enforce, or a flow to see only the values that take part in it.'
        : !shown
          ? 'Nothing matches. Clear the search or widen a filter: for example, Client Credentials has no browser, so nothing in it is sent by the browser or checked by the user.'
          : check === 'rs'
            ? 'These are the values an API must reject when they are wrong. Each one is a test case: send a token or request with that value broken and expect a refusal.'
            : check === 'client'
              ? 'These are the client’s checks. Each compares a returned value with one the client stored itself, which is why no server can do them on its behalf.'
              : 'Showing the entries that match. Read the “Checked by” column: a value nobody checks is a value an attacker chooses.');
    });
  });

  var KEY = 'btl-success';
  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function save(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* storage unavailable: ticks last for this visit */ } }
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="success-check"]'), function (root) {
    var boxes = Array.prototype.slice.call(root.querySelectorAll('input[type="checkbox"]'));
    var saved = load();
    boxes.forEach(function (b) { if (saved[b.name]) b.checked = true; });
    H.bind(root, function () {
      var state = {}, n = 0;
      boxes.forEach(function (b) { if (b.checked) { n++; state[b.name] = 1; } });
      save(state);
      H.out(root, 'done', n + ' of ' + boxes.length);
      H.out(root, 'verdict', n === 0
        ? 'Nothing ticked yet. Start with the statement you are least sure of and reread its chapter with the decision matrix open beside it.'
        : n === boxes.length
          ? 'All twelve. Test it: pick any row of the decision matrix and explain, without notes, what would make you change the recommendation.'
          : n >= 9
            ? 'Nearly there. The unticked statements usually need practice more than reading: try the design exercises for them.'
            : 'A good start. For each unticked statement, open the linked chapters and answer their check-yourself questions before moving on.');
    });
  });
})();
