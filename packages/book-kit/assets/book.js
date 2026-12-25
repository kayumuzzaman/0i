/* Shared behavior for the three Node books: check-yourself grading, the where-you-stopped
   card and the helpers that chapter widgets use. NAV4 shell v2 owns the sidebar, the
   floating back-to-top and the "On this page" box; there is no reading-progress bar,
   bottom dock, section sheet or minutes-left countdown. Theme, the site
   drawer and the one ⌘K search are owned by the shared layer. Everything here is an
   enhancement: pages read correctly with JavaScript off. What is remembered (theme, where you
   stopped, quiz answers) stays in this browser's localStorage. The prefix for those keys comes
   from <html data-store="sd|btl|rd">; book-theme is shared. Nothing is sent anywhere.
   The figure player is in figures.js. */
(function () {
  'use strict';
  var doc = document;
  var $ = function (s, r) { return (r || doc).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
    json: function (k, fallback) { try { var v = JSON.parse(localStorage.getItem(k)); return v && typeof v === 'object' ? v : fallback; } catch (e) { return fallback; } },
    put: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  };
  function make(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // One shared core, one prefix per book: sd-last, btl-pos, rd-quiz, ... book-theme stays shared.
  // The old *-read keys are no longer written; reads of them are harmless.
  var K = function (name) { return (doc.documentElement.getAttribute('data-store') || 'btl') + '-' + name; };
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  var INDEX = function () { return window.BOOK_INDEX || []; };
  var here = location.pathname.split('/').pop() || 'index.html';
  var article = $('.chapter[data-number]');
  var slug = article ? article.getAttribute('data-slug') : '';

  // ------------------------------------------------------------ where you stopped
  // NAV4: the right column, bottom dock and top progress bar are gone. The
  // section links now live in the compact .zi-onpage box; they are plain links
  // (no bars or minutes-left readout) and are only used to remember the place.
  var heads = [];
  $$('.zi-onpage ol a[href^="#"]').forEach(function (a) {
    var h = doc.getElementById(a.getAttribute('href').slice(1));
    if (h && /^H[23]$/.test(h.tagName)) heads.push(h);
  });

  var lastSaved = 0;
  function track() {
    if (!article) return;
    var rect = article.getBoundingClientRect();
    var span = Math.max(1, rect.height - window.innerHeight);
    var done = Math.min(1, Math.max(0, -rect.top / span));
    var now = 0;
    for (var i = 0; i < heads.length; i++) if (heads[i].getBoundingClientRect().top < window.innerHeight * 0.35) now = i;
    if (heads.length) {
      var name = heads[now].textContent.replace(/\s*#\s*$/, '').trim();
      var stamp = Date.now();
      if (stamp - lastSaved > 1500) {
        lastSaved = stamp;
        var pos = store.json(K('pos'), {});
        pos[slug] = { s: name, h: heads[now].id, p: Math.round(done * 100) };
        store.put(K('pos'), pos);
      }
    }
  }
  if (article) {
    // The home continue card compares this timestamp across books.
    store.put(K('last'), { u: here, n: Number(article.getAttribute('data-number')), t: article.getAttribute('data-title'), slug: slug, ts: Date.now() });
    var ticking = false;
    var onScroll = function () { if (!ticking) { ticking = true; requestAnimationFrame(function () { ticking = false; track(); }); } };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    track();
  }

  // ------------------------------------------------------------ home: where you stopped, questions to try again
  var card = $('#continue-card');
  var last = store.json(K('last'), null);
  if (card && last && last.u && last.t) {
    var pos = store.json(K('pos'), {})[last.slug] || {};
    card.href = last.u + (pos.h && pos.p > 2 && pos.p < 97 ? '#' + pos.h : '');
    card.innerHTML = '';
    card.appendChild(make('small', '', 'Where you stopped'));
    card.appendChild(make('b', '', last.n + '. ' + last.t));
    if (pos.s) card.appendChild(make('span', '', 'Continue: ' + pos.s));
    var meter = make('span', 'meter sig'); var fill = make('i'); fill.style.width = (pos.p || 0) + '%'; meter.appendChild(fill); card.appendChild(meter);
    card.hidden = false;
    var start = $('#start-link');
    if (start) { start.href = card.href; start.textContent = 'Continue chapter ' + last.n; }
  }
  var quiz = store.json(K('quiz'), {});
  var againCard = $('#again-card');
  if (againCard) {
    var again = 0, firstAgain = '';
    Object.keys(quiz).forEach(function (s) {
      Object.keys(quiz[s]).forEach(function (q) { if (quiz[s][q] === 'again') { again++; firstAgain = firstAgain || s; } });
    });
    if (again) {
      againCard.href = firstAgain + '.html#check';
      $('b', againCard).textContent = plural(again, 'question') + ' to try again';
      $('span', againCard).textContent = 'You marked these to come back to. This opens the first chapter that has one.';
      againCard.hidden = false;
    }
  }

  // ------------------------------------------------------------ check yourself: mark what you knew
  var quizItems = $$('.quiz details');
  function paintQuiz() {
    var mine = quiz[slug] || {};
    var answered = 0;
    quizItems.forEach(function (d, i) {
      d.classList.toggle('ok', mine[i] === 'ok');
      d.classList.toggle('again', mine[i] === 'again');
      if (mine[i]) answered++;
    });
    var note = $('#rail-quiz');
    if (note) note.textContent = answered ? ', ' + answered + ' answered' : '';
  }
  if (slug && quizItems.length) {
    quizItems.forEach(function (d, i) {
      d.addEventListener('toggle', function () {
        if (!d.open || $('.grade', d)) return;
        var row = make('div', 'grade');
        [['ok', 'I knew this'], ['again', 'Ask me again later']].forEach(function (pair) {
          var b = make('button', 'btn ghost small', pair[1]);
          b.type = 'button';
          b.addEventListener('click', function () {
            quiz = store.json(K('quiz'), {});
            quiz[slug] = quiz[slug] || {};
            if (quiz[slug][i] === pair[0]) delete quiz[slug][i]; else quiz[slug][i] = pair[0];
            store.put(K('quiz'), quiz);
            paintQuiz();
          });
          row.appendChild(b);
        });
        d.appendChild(row);
      });
    });
    paintQuiz();
  }

  // ------------------------------------------------------------ search
  // NAV3: the old in-book palette (#palette / #search-btn and its ⌘K, Ctrl K
  // and "/" handlers) is removed so it cannot fight the one shared palette.
  // shared/search/palette.js binds [data-zi-search] and the shortcuts. This
  // book still builds assets/search-index.js: the shared index builder reads
  // it, and the chapter-preview below uses INDEX() for hover/focus previews.

  // ------------------------------------------------------------ a preview when a link points at another chapter
  if (window.matchMedia && matchMedia('(hover: hover)').matches) {
    var peek = null;
    var hidePeek = function () { if (peek) { peek.remove(); peek = null; } };
    $$('a.xref, .connects a').forEach(function (a) {
      var file = (a.getAttribute('href') || '').split('#')[0];
      if (!file || file === here) return;
      var show = function () {
        var item = null;
        INDEX().forEach(function (it) { if (it.k === 'c' && it.u === file) item = it; });
        if (!item) return;
        hidePeek();
        peek = make('div', 'peek');
        peek.setAttribute('role', 'tooltip');
        peek.appendChild(make('small', '', item.c + ', ' + item.m + ' minute read'));
        peek.appendChild(make('b', '', item.t));
        peek.appendChild(doc.createTextNode(item.d));
        doc.body.appendChild(peek);
        var r = a.getBoundingClientRect();
        var w = peek.offsetWidth;
        var left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
        var below = r.bottom + 8 + peek.offsetHeight < window.innerHeight;
        peek.style.left = (left + window.scrollX) + 'px';
        peek.style.top = ((below ? r.bottom + 8 : r.top - peek.offsetHeight - 8) + window.scrollY) + 'px';
      };
      a.addEventListener('mouseenter', show);
      a.addEventListener('focus', show);
      a.addEventListener('mouseleave', hidePeek);
      a.addEventListener('blur', hidePeek);
    });
    window.addEventListener('scroll', hidePeek, { passive: true });
  }

  // ------------------------------------------------------------ copy buttons on code
  // UI2: the button is in the generated .zi-code-head; wire it instead of
  // injecting a second one. The .copy-btn class stays for sqlbox.js and tests.
  $$('.zi-code').forEach(function (block) {
    if (!navigator.clipboard) return;
    var btn = $('.zi-code-copy', block);
    if (!btn) return;
    btn.addEventListener('click', function () {
      navigator.clipboard.writeText($('code', block).textContent).then(function () {
        btn.textContent = 'Copied';
        setTimeout(function () { btn.textContent = 'Copy'; }, 1500);
      });
    });
  });

  // ------------------------------------------------------------ a slider beside every number in a calculator
  function niceMax(v) {
    var target = Math.max(Math.abs(v) * 4, 1);
    var pow = Math.pow(10, Math.floor(Math.log(target) / Math.LN10));
    var lead = target / pow;
    return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 5 ? 5 : 10) * pow;
  }
  $$('.widget input[type="number"]').forEach(function (num) {
    var min = num.min === '' ? 0 : Number(num.min);
    var max = num.max === '' ? niceMax(Number(num.value)) : Number(num.max);
    if (!(max > min)) return;
    var step = Number(num.step) || 1;
    // Only where the input gives no step: a count of replicas must stay a whole number.
    var given = Number(num.step) > 0;
    if (!given && (max - min) / step < 10) step = (max - min) / 100;
    var decimals = (String(step).split('.')[1] || '').length;
    // On a short range the steps count from the lowest value (1, 3, 5), otherwise the slider stops at round numbers.
    var base = given && (max - min) / step < 10 ? min : 0;
    var range = make('input');
    range.type = 'range';
    range.min = min; range.max = max; range.step = 'any';
    range.value = num.value;
    var label = num.closest('label');
    range.setAttribute('aria-label', (label ? label.firstChild.textContent.trim() : num.name) + ', slider');
    range.addEventListener('input', function () {
      var at = Number(range.value), v = base + Math.round((at - base) / step) * step;
      // The ends are written as they are given: 0.1 must not become 0, nor 99.999 become 100.
      num.value = at >= max || v >= max ? String(max) : at <= min || v <= min ? String(min) : v.toFixed(Math.min(decimals, 6));
    });
    num.addEventListener('input', function () { range.value = num.value; });
    num.insertAdjacentElement('afterend', range);
  });

  // ------------------------------------------------------------ number formatting
  function sig(n, digits) { return Number(n.toPrecision(digits || 3)); }
  function compact(n) {
    if (!isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e15) {
      var e = Math.floor(Math.log10(a));
      var sup = String(e).split('').map(function (d) { return '⁰¹²³⁴⁵⁶⁷⁸⁹'.charAt(+d); }).join('');
      return sig(n / Math.pow(10, e)) + ' × 10' + sup;
    }
    if (a >= 1e12) return sig(n / 1e12) + ' trillion';
    if (a >= 1e9) return sig(n / 1e9) + ' billion';
    if (a >= 1e6) return sig(n / 1e6) + ' million';
    if (a >= 1e4) return sig(n / 1e3) + ' thousand';
    if (a >= 100) return Math.round(n).toLocaleString('en-US');
    return String(sig(n));
  }
  function bytes(n) {
    var units = ['bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB'];
    var i = 0;
    while (n >= 1000 && i < units.length - 1) { n /= 1000; i++; }
    return sig(n) + ' ' + (i === 0 && sig(n) === 1 ? 'byte' : units[i]);
  }
  function duration(seconds) {
    if (seconds < 1) return sig(seconds * 1000) + ' ms';
    if (seconds < 90) return sig(seconds) + ' s';
    if (seconds < 5400) return sig(seconds / 60) + ' min';
    if (seconds < 172800) return sig(seconds / 3600) + ' hours';
    if (seconds < 63072000) return sig(seconds / 86400) + ' days';
    return sig(seconds / 31536000) + ' years';
  }
  function val(root, name) { var el = $('[name="' + name + '"]', root); return el ? parseFloat(el.value) : NaN; }
  function out(root, name, text) { var el = $('[data-out="' + name + '"]', root); if (el) el.textContent = text; }
  function bind(root, fn) {
    var run = function () {
      fn();
      // On a narrow screen the drawing scrolls sideways. Keep its marked point in view.
      var frame = $('.draw', root), mark = frame && $('.dot', frame);
      if (!mark || frame.scrollWidth <= frame.clientWidth + 1) return;
      var f = frame.getBoundingClientRect(), m = mark.getBoundingClientRect();
      if (m.left < f.left + 24 || m.right > f.right - 24) frame.scrollLeft += m.left + m.width / 2 - (f.left + f.width / 2);
    };
    root.addEventListener('input', run);
    root.addEventListener('change', run);
    run();
  }
  // A calculator may hold one drawing. The markup carries the drawing for the default numbers, and
  // every change draws it again from nothing with the same code, so the two cannot drift apart.
  var SVGNS = 'http://www.w3.org/2000/svg';
  function paper(root, w, h) {
    var svg = $('svg.dg', root);
    if (!svg) return null;
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    svg.textContent = '';
    return function (name, attrs, text) {
      var e = doc.createElementNS(SVGNS, name);
      for (var k in attrs) e.setAttribute(k, attrs[k]);
      if (text != null) e.textContent = text;
      svg.appendChild(e);
      return e;
    };
  }
  function noPaper(root) { var svg = $('svg.dg', root); if (svg) svg.textContent = ''; }
  function r1(x) { return Number(x.toFixed(1)); }

  // Chapter calculators live in assets/widgets/<slug>.js and use these helpers.
  window.BookKit = window.BOOK_HELPERS = { sig: sig, compact: compact, bytes: bytes, duration: duration, val: val, out: out, bind: bind, paper: paper, noPaper: noPaper, r1: r1, make: make };
})();
