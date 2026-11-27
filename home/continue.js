/* 0i home: "Pick up where you left off" card.
 *
 * Reads the last-position record each book writes. UI2 stores a timestamp in
 * every one of them (aieb:v1.last for AI Engineering, sd-/btl-/rd-last for the
 * Node books), so the most recently viewed page wins. Records written by an
 * older build have no timestamp: those fall back to the fixed book order
 * SD -> BtL -> SQL -> AI. Nothing is written here, and a blocked or empty store
 * leaves the whole section hidden — the card only exists when a saved place
 * exists. The original empty-card wording stays in the page source so the
 * no-information-loss check still sees it.
 */
(function () {
  'use strict';

  var card = document.getElementById('zi-continue');
  if (!card) return;
  var section = card.closest('section');
  var titleEl = document.getElementById('zi-continue-title');
  var whereEl = document.getElementById('zi-continue-where');
  var pathEl = document.getElementById('zi-continue-path');
  var actionEl = document.getElementById('zi-continue-action');
  var drawerItem = document.querySelector('[data-zi-continue-link]');
  var books = window.ZI_HOME_BOOKS || {};
  /* The Node books save their per-chapter section in <prefix>-pos[slug].
     AI Engineering has no -pos record, so it keeps the plain chapter URL. */
  var POS_PREFIX = {
    'system-design': 'sd',
    'authentication-and-security': 'btl',
    'sql-and-nosql': 'rd'
  };

  function read(key) {
    try {
      var value = JSON.parse(window.localStorage.getItem(key));
      return value && typeof value === 'object' ? value : null;
    } catch (error) {
      return null;
    }
  }

  function timestamp(value) {
    var n = Number(value);
    return isFinite(n) && n > 0 ? n : null;
  }

  function render() {
    var candidates = [];
    function add(record, slug, ts, order, number) {
      if (!record || typeof record.u !== 'string' || typeof record.t !== 'string') return;
      var u = record.u.replace(/^(\.\/)+/, '').replace(/^\/+/, '');
      if (!u) return;
      var url = u.indexOf(slug + '/') === 0 ? u : slug + '/' + u;
      var book = books[slug] || {};
      candidates.push({
        title: (number ? Number(number) + '. ' : '') + record.t,
        where: book.title || slug,
        path: '/' + slug,
        slug: slug,
        url: url,
        ts: ts,
        order: order
      });
    }

    /* Fixed fallback order, also used to break ties between equal timestamps. */
    [
      ['sd-last', 'system-design'],
      ['btl-last', 'authentication-and-security'],
      ['rd-last', 'sql-and-nosql']
    ].forEach(function (entry, index) {
      var record = read(entry[0]);
      add(record, entry[1], timestamp(record && record.ts), index, record && record.n);
    });

    var ai = read('aieb:v1');
    add(ai && ai.last, 'ai-engineering', timestamp(ai && ai.last && ai.last.ts), 3, null);

    if (!candidates.length) {
      card.hidden = true;
      if (section) section.hidden = true;
      /* Keep the link in the source for text-check, but never offer a jump to
         a section that is not rendered. */
      if (drawerItem) drawerItem.hidden = true;
      return;
    }

    card.hidden = false;
    if (section) section.hidden = false;
    if (drawerItem) drawerItem.hidden = false;

    var dated = candidates.filter(function (item) { return item.ts !== null; })
      .sort(function (a, b) { return b.ts - a.ts || a.order - b.order; });
    var pick = dated.length ? dated[0] : candidates.sort(function (a, b) { return a.order - b.order; })[0];

    if (titleEl) titleEl.textContent = pick.title;
    if (whereEl) whereEl.textContent = pick.where;
    if (pathEl) pathEl.textContent = pick.path;
    if (actionEl) {
      actionEl.textContent = 'Resume ';
      var arrow = document.createElement('span');
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '→';
      actionEl.appendChild(arrow);
    }
    /* Same rule as the book's own resume card (book-kit assets/book.js):
       honour the saved section anchor only between 2% and 97% progress. */
    var url = pick.url;
    var prefix = POS_PREFIX[pick.slug];
    if (prefix) {
      var saved = read(prefix + '-pos');
      var pos = saved && saved[pick.slug];
      if (pos && typeof pos.h === 'string' && pos.h &&
          Number(pos.p) > 2 && Number(pos.p) < 97) {
        url += '#' + pos.h;
      }
    }
    card.setAttribute('href', url);
  }

  /* Kept as a small API so a check can re-run after changing localStorage. */
  window.ZI_HOME_CONTINUE = { render: render };
  render();
})();
