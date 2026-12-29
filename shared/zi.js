/*
 * Field Notebook browser behaviour, shared by every project.
 *
 *   - theme toggle: writes only `book-theme`; the one <head> startup snippet
 *     (shared/SHELL.md §Theme) owns the initial theme: ?theme= on AI pages,
 *     then book-theme, then a legacy aieb:v1 theme copied into book-theme
 *     once, then the system preference (data-theme left unset). This script
 *     never reads or writes the legacy key, and never overrides the snippet's
 *     data-theme; ZI.setTheme keeps emitting zi:themechange.
 *   - NAV3 bar: the drawer opened by [data-zi-drawer-open] gets a scrim, a focus
 *     trap, Escape and scrim close, and focus return to its opener. All of this
 *     is inert on pages with no NAV3 bar. The search button's accessible name
 *     and its ⌘K / Ctrl K chip are owned solely by shared/search/palette.js.
 *   - motion: adds `zi-motion` to <html> on load when the reader has not asked
 *     for reduced motion, and removes it if that preference changes. CSS uses
 *     the class to flow request/async dashes; step reveals stay interaction-only.
 *   - NAV5 shell v3: injects the floating back-to-top button on every page,
 *     sets exactly one current item per .zi-booklinks group (page path, then
 *     hash, then the sections in view), keeps the ☰ drawer's lists in one
 *     .zi-side-scroll row with an opaque position strip, reveals the current
 *     chapter link when the menu opens, and swaps the theme button to the
 *     icon of the theme it switches to. Generators own the open state of each
 *     details.zi-side-part; this script never opens or closes a part. Contract:
 *     shared/SHELL.md §"NAV5 — shell v3".
 *   - ZI.stepper(el, steps, onChange): the step-panel/stepper controller used
 *     by playable figures. `steps` is a count (dots "Step 1 of N" …) or an
 *     array of dot labels, so a caller can give its overview dot its own name.
 *     Keyboard Left/Right step and R replays, but only when focus is inside
 *     `el`, so it never clashes with reading.
 *
 * No dependencies, no network requests. Safe on file:// and in private mode.
 */
(function () {
  'use strict';

  var root = document.documentElement;
  var ZI = window.ZI || (window.ZI = {});
  var THEME_KEY = 'book-theme';

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }

  function storageSet(key, value) {
    try { window.localStorage.setItem(key, value); } catch (e) { /* storage disabled */ }
  }

  function systemTheme() {
    try {
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark' : 'light';
    } catch (e) { return 'light'; }
  }

  /* The one stored theme. The legacy aieb:v1 fallback is handled only by the
     <head> snippet, which copies it into book-theme once; no JS here reads or
     writes the legacy key. */
  function storedTheme() {
    var value = storageGet(THEME_KEY);
    if (value === 'light' || value === 'dark') return value;
    return null;
  }

  function currentTheme() {
    var value = root.getAttribute('data-theme');
    return value === 'light' || value === 'dark' ? value : systemTheme();
  }

  function emit(name, detail) {
    try {
      root.dispatchEvent(new CustomEvent(name, { detail: detail, bubbles: true }));
    } catch (e) { /* very old browser */ }
  }

  function updateThemeButtons() {
    var theme = currentTheme();
    var label = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
    // O7: show the icon of the theme the button switches TO: a moon in light,
    // a sun in dark. Generators emit both icons with these two data values.
    var wanted = theme === 'dark' ? 'sun' : 'moon';
    var buttons = document.querySelectorAll('[data-zi-theme-toggle]');
    Array.prototype.forEach.call(buttons, function (button) {
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-pressed', String(theme === 'dark'));
      Array.prototype.forEach.call(button.querySelectorAll('[data-zi-theme-icon]'), function (icon) {
        if (icon.getAttribute('data-zi-theme-icon') === wanted) icon.removeAttribute('hidden');
        else icon.setAttribute('hidden', '');
        icon.setAttribute('aria-hidden', 'true');
      });
      var text = button.querySelector('[data-zi-theme-label-text]');
      if (text) {
        // Icon buttons keep their SVG; only the hidden/visible label changes.
        text.textContent = theme === 'dark' ? 'Light' : 'Dark';
      } else if (button.hasAttribute('data-zi-theme-label')) {
        button.textContent = theme === 'dark' ? 'Light' : 'Dark';
      }
    });
  }

  ZI.getTheme = currentTheme;

  ZI.setTheme = function (theme, persist) {
    var value = theme === 'dark' ? 'dark' : 'light';
    root.setAttribute('data-theme', value);
    if (persist !== false) storageSet(THEME_KEY, value);
    updateThemeButtons();
    emit('zi:themechange', { theme: value });
    return value;
  };

  ZI.toggleTheme = function () {
    return ZI.setTheme(currentTheme() === 'dark' ? 'light' : 'dark');
  };

  /* NAV3 drawer ------------------------------------------------------------- */

  function visibleFocusables(el) {
    // <summary> is focusable too: without it, Tab from the last collapsed
    // part row escaped the menu (NAV5 review 1).
    var nodes = el.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, summary, [tabindex]:not([tabindex="-1"])');
    return Array.prototype.filter.call(nodes, function (node) {
      // Content of a closed <details> still reports client rects in Chromium,
      // so skip anything inside a closed part except that part's <summary>.
      var closed = node.closest ? node.closest('details:not([open])') : null;
      if (closed && !(node.tagName === 'SUMMARY' && node.parentNode === closed)) return false;
      return node.getClientRects().length > 0 &&
        window.getComputedStyle(node).visibility !== 'hidden';
    });
  }

  /* R1/R5: the chapter marked in the menu's Contents tree, with a path fall-
     back for pages whose generator omitted aria-current. */
  function currentChapterLink(toc) {
    if (!toc) return null;
    var current = toc.querySelector('a[aria-current="page"]');
    if (current) return current;
    var links = toc.querySelectorAll('a[href]');
    var currentPath = normalizePath(window.location.pathname);
    for (var i = 0; i < links.length; i += 1) {
      if (splitHref(links[i]).path === currentPath) return links[i];
    }
    return null;
  }

  /* R1: block:'nearest' inside the menu's one scroll row. Only the scroller's
     scrollTop changes; the document never scrolls. */
  function revealCurrentIn(host) {
    if (!host) return;
    var scroller = host.querySelector('.zi-side-scroll') || host;
    var current = currentChapterLink(host.querySelector('.zi-side-toc'));
    if (!current || !current.getClientRects().length) return;
    var box = scroller.getBoundingClientRect();
    var linkBox = current.getBoundingClientRect();
    if (linkBox.top < box.top + 8) scroller.scrollTop += linkBox.top - box.top - 8;
    else if (linkBox.bottom > box.bottom - 8) scroller.scrollTop += linkBox.bottom - box.bottom + 8;
  }

  function initDrawer() {
    var openers = document.querySelectorAll('[data-zi-drawer-open]');
    if (!openers.length) return;
    var drawer = document.querySelector('#zi-drawer, [data-zi-drawer]');
    if (!drawer || !drawer.parentNode) return;

    // The markup contract has no scrim element: create it here so generators
    // only emit the <nav class="zi-drawer">. It is presentational, not a tab stop.
    var scrim = document.createElement('div');
    scrim.className = 'zi-drawer-scrim';
    scrim.setAttribute('data-zi-drawer-close', '');
    scrim.setAttribute('aria-hidden', 'true');
    scrim.hidden = true;
    drawer.parentNode.insertBefore(scrim, drawer);

    // The contract element is a <nav>; a dialog role describes its modal state.
    if (!drawer.getAttribute('role')) drawer.setAttribute('role', 'dialog');
    if (drawer.getAttribute('role') === 'dialog') drawer.setAttribute('aria-modal', 'true');

    var opener = null;
    var previousOverflow = '';

    function setExpanded(expanded) {
      Array.prototype.forEach.call(openers, function (button) {
        button.setAttribute('aria-expanded', String(expanded));
      });
    }

    function open(trigger) {
      // A page may still carry an interim opener that unhid the drawer before
      // this document-level handler ran. Adopt that state instead of ignoring
      // it, so the scrim, focus return and aria bookkeeping still work.
      var adopted = !drawer.hidden && !opener;
      if (!drawer.hidden && !adopted) return;
      opener = trigger || openers[0] || null;
      if (!adopted) previousOverflow = document.body.style.overflow;
      drawer.hidden = false;
      scrim.hidden = false;
      document.body.style.overflow = 'hidden';
      setExpanded(true);
      var first = visibleFocusables(drawer)[0];
      if (first) first.focus();
      var reveal = function () { revealCurrentIn(drawer); };
      if (window.requestAnimationFrame) window.requestAnimationFrame(reveal);
      else reveal();
      if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
        document.fonts.ready.then(function () {
          if (!drawer.hidden) revealCurrentIn(drawer);
        });
      }
      if (!adopted) emit('zi:draweropen', {});
    }

    function close() {
      if (drawer.hidden) return;
      drawer.hidden = true;
      scrim.hidden = true;
      document.body.style.overflow = previousOverflow;
      setExpanded(false);
      var target = opener || openers[0];
      if (target && document.contains(target) && target.getClientRects().length) target.focus();
      opener = null;
      emit('zi:drawerclose', {});
    }

    ZI.openDrawer = function (trigger) { open(trigger || openers[0]); };
    ZI.closeDrawer = close;
    ZI.drawer = { open: ZI.openDrawer, close: close, element: drawer };

    document.addEventListener('click', function (event) {
      if (!event.target || !event.target.closest) return;
      var trigger = event.target.closest('[data-zi-drawer-open]');
      if (trigger) { event.preventDefault(); open(trigger); return; }
      if (drawer.hidden) return;
      var dismiss = event.target.closest('[data-zi-drawer-close]');
      var followedLink = event.target.closest('.zi-drawer a');
      if (dismiss || event.target === scrim || followedLink) close();
    });

    document.addEventListener('keydown', function (event) {
      if (drawer.hidden) return;
      if (event.key === 'Escape' || event.key === 'Esc') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      var list = visibleFocusables(drawer);
      if (!list.length) return;
      var first = list[0];
      var last = list[list.length - 1];
      if (event.shiftKey && (document.activeElement === first || !drawer.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !drawer.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  /* Keep authored text and links intact while removing the focus traps axe
     reports: every overflowing scroll container (code, tables, figure stages,
     result panels and charts) must be scrollable from the keyboard and named,
     and a cross-reference link inside a <summary> cannot itself be focusable
     (the <summary> owns that focus). The link stays visible and clickable. */
  function cleanText(node) {
    if (!node) return '';
    var copy = node.cloneNode(true);
    var drop = copy.querySelectorAll('.zi-anchor, .anchor, .heading-anchor, [aria-hidden="true"], .visually-hidden, .sr-only');
    Array.prototype.forEach.call(drop, function (n) { n.parentNode.removeChild(n); });
    var text = (copy.textContent || '').replace(/\s+/g, ' ').replace(/\s*#\s*$/, '').trim();
    if (text.length > 80) text = text.slice(0, 79) + '\u2026';
    return text;
  }

  // The nearest heading above an element, for naming a block that has no title of its own.
  function headingAbove(el) {
    var node = el;
    while (node && node !== document.body) {
      var prev = node.previousElementSibling;
      while (prev) {
        if (/^H[1-4]$/.test(prev.tagName)) return cleanText(prev);
        var inner = prev.querySelectorAll ? prev.querySelectorAll('h1, h2, h3, h4') : [];
        if (inner.length) return cleanText(inner[inner.length - 1]);
        prev = prev.previousElementSibling;
      }
      node = node.parentElement;
    }
    return '';
  }

  // Each scroll container is a landmark for a screen reader, so each needs its own name:
  // the figure's caption, the code block's title or the table's caption where there is one,
  // otherwise what the block is and the heading it sits under.
  function scrollLabel(el) {
    if (el.getAttribute('aria-label')) return el.getAttribute('aria-label');
    var caption = el.querySelector('figcaption, .zi-caption, [data-zi-caption], .caption');
    if (!caption && el.closest) {
      var figure = el.closest('figure, .fig, [data-zi-figure]');
      if (figure) caption = figure.querySelector('figcaption, .zi-caption, [data-zi-caption], .caption, h2, h3, h4');
    }
    var text = cleanText(caption);
    if (text) return 'Scrollable figure: ' + text;
    var isCode = el.tagName === 'PRE';
    var kind = isCode ? (/\boutput\b/.test(el.className) ? 'Output' : 'Code')
      : (el.classList && el.classList.contains('table-wrap') ? 'Table' : 'Scrollable region');
    var block = el.closest ? el.closest('.zi-code, .code') : null;
    var title = block && block.querySelector('.code-title, .zi-code-title');
    if (title && cleanText(title)) return kind + ': ' + cleanText(title);
    var tableCaption = el.querySelector('caption');
    if (tableCaption && cleanText(tableCaption)) return kind + ': ' + cleanText(tableCaption);
    var heading = headingAbove(block || el);
    return heading ? kind + ' under \u201c' + heading + '\u201d' : kind;
  }

  // Two regions with the same name are told apart by a number.
  function uniqueLabel(label, used) {
    var count = (used[label] || 0) + 1;
    used[label] = count;
    return count === 1 ? label : label + ' (' + count + ')';
  }

  function initAccessibleFocus() {
    var blocks = document.querySelectorAll('pre, .table-wrap, .zi-stage, .frame, .qr-scroll, .chart');
    var used = {};
    Array.prototype.forEach.call(document.querySelectorAll('[role="region"][aria-label]'), function (r) {
      var name = r.getAttribute('aria-label');
      used[name] = (used[name] || 0) + 1;
    });
    Array.prototype.forEach.call(blocks, function (block) {
      if (block.hasAttribute('tabindex')) return;
      if (block.scrollWidth <= block.clientWidth + 1 &&
          block.scrollHeight <= block.clientHeight + 1) return;
      block.setAttribute('tabindex', '0');
      if (!block.hasAttribute('role')) block.setAttribute('role', 'region');
      if (!block.hasAttribute('aria-label') && !block.hasAttribute('aria-labelledby')) {
        block.setAttribute('aria-label', uniqueLabel(scrollLabel(block), used));
      }
    });
    // Authored diagrams keep their links; role=img would forbid focusable
    // children, so describe them as a group instead.
    var diagrams = document.querySelectorAll('svg.dg[role="img"]');
    Array.prototype.forEach.call(diagrams, function (svg) {
      svg.setAttribute('role', 'group');
    });
    var summaryLinks = document.querySelectorAll('summary a, summary button');
    Array.prototype.forEach.call(summaryLinks, function (link) {
      var summary = link.closest ? link.closest('summary') : null;
      var details = summary && summary.parentNode;
      if (details && details.tagName === 'DETAILS' && details.parentNode) {
        // Move the authored cross-reference just after its disclosure so it
        // stays visible, clickable and keyboard-reachable without nesting a
        // focusable control inside the <summary>.
        var next = details.nextSibling;
        details.parentNode.insertBefore(document.createTextNode(' '), next);
        details.parentNode.insertBefore(link, next);
      } else {
        link.setAttribute('tabindex', '-1');
      }
    });
  }

  /* In-page anchors -------------------------------------------------------- */

  /* The CSS offset in base.css works with JavaScript off. Refine it once the
     layout has settled so a wrapped or resized sticky header cannot cover an
     anchor target. The authored fallback is a floor, never shrunk: pages with
     a second sticky row keep their larger offset. */
  function initAnchorOffset() {
    function measure() {
      var maxBottom = 0;
      var nodes = document.querySelectorAll('body *');
      Array.prototype.forEach.call(nodes, function (el) {
        var style = window.getComputedStyle(el);
        if (style.position !== 'sticky' && style.position !== 'fixed') return;
        if (el.closest && el.closest('.sidebar')) return;
        var box = el.getBoundingClientRect();
        if (box.top > 2 || box.height <= 10 || box.width <= 100) return;
        if (style.visibility === 'hidden' || parseFloat(style.opacity) <= 0.5) return;
        maxBottom = Math.max(maxBottom, box.bottom);
      });
      var current = parseFloat(window.getComputedStyle(root).getPropertyValue('--zi-header-offset')) || 0;
      var next = Math.max(current, Math.ceil(maxBottom) + 8);
      root.style.setProperty('--zi-header-offset', next + 'px');
    }

    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('load', measure);
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(measure);
    }
  }

  /* Stepper / step-panel controller ---------------------------------------- */

  ZI.stepper = function (el, steps, onChange) {
    if (!el) throw new Error('ZI.stepper: element required');

    var list = Array.isArray(steps) ? steps.slice() : [];
    var count = typeof steps === 'number' ? Math.max(1, steps) : (list.length || 1);
    // UI2: a caller may pass an array of dot descriptions instead of a bare
    // count. Each entry is either a string (used for the dots and their
    // accessible name) or { text, ariaLabel }. Numeric counts keep the old
    // "Step n of N" labels, so every existing caller stays compatible.
    var described = Array.isArray(steps) && list.length > 0;
    function dotText(position) {
      var item = list[position];
      if (described) {
        if (item && typeof item === 'object') return String(item.text != null ? item.text : position + 1);
        if (item != null) return String(item);
      }
      return String(position + 1);
    }
    function dotName(position) {
      var item = list[position];
      if (described) {
        if (item && typeof item === 'object' && item.ariaLabel) return String(item.ariaLabel);
        if (item != null) return dotText(position);
      }
      return 'Step ' + (position + 1) + ' of ' + count;
    }
    var index = 0;
    var host = el.querySelector('[data-zi-stepper]') || el;
    var label = el.querySelector('[data-zi-step-label]');
    var previous = el.querySelector('[data-zi-prev]');
    var next = el.querySelector('[data-zi-next]');
    var replayButton = el.querySelector('[data-zi-replay]');
    var dots = [];

    function buildDots() {
      if (dots.length) return;
      var fragment = document.createDocumentFragment();
      for (var i = 0; i < count; i += 1) {
        (function (position) {
          var dot = document.createElement('button');
          dot.type = 'button';
          dot.className = 'zi-step-dot';
          dot.setAttribute('data-zi-dot', '');
          dot.setAttribute('data-zi-index', String(position));
          dot.setAttribute('aria-label', dotName(position));
          dot.textContent = dotText(position);
          dot.addEventListener('click', function () {
            go(Number(dot.getAttribute('data-zi-index')));
          });
          fragment.appendChild(dot);
          dots.push(dot);
        })(i);
      }
      host.appendChild(fragment);
    }

    function render() {
      buildDots();
      dots.forEach(function (dot, position) {
        var active = position === index;
        dot.classList.toggle('is-current', active);
        if (active) dot.setAttribute('aria-current', 'step');
        else dot.removeAttribute('aria-current');
      });
      if (label) label.textContent = 'Step ' + (index + 1) + ' of ' + count;
      if (previous) previous.disabled = index === 0;

      // Forward is the primary action. On the last step it becomes "Replay",
      // and the separate quiet Replay control is hidden to avoid a duplicate.
      var atEnd = index === count - 1;
      if (next) {
        next.disabled = false;
        next.textContent = atEnd ? 'Replay' : 'Next step';
        next.setAttribute('aria-label', atEnd ? 'Replay figure' : 'Next step');
        next.setAttribute('data-zi-role', atEnd ? 'replay' : 'next');
        next.classList.add('is-go');
      }
      if (replayButton) replayButton.hidden = atEnd;
    }

    function notify(replay) {
      var step = Object.prototype.hasOwnProperty.call(list, index) ? list[index] : null;
      if (typeof onChange === 'function') {
        try { onChange(index, step, api, !!replay); }
        catch (error) { console.error('ZI.stepper onChange:', error); }
      }
      emit('zi:stepchange', { index: index, step: step, replay: !!replay });
    }

    function go(position, replay) {
      var target = Math.max(0, Math.min(count - 1, Number(position) || 0));
      var changed = target !== index;
      index = target;
      render();
      if (changed || replay) notify(replay);
    }

    function onKey(event) {
      if (!el.contains(event.target)) return;
      // Ctrl+R, Alt+Left and the like belong to the browser.
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'ArrowRight') { event.preventDefault(); api.next(); }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); api.prev(); }
      else if (event.key === 'r' || event.key === 'R') { event.preventDefault(); api.replay(); }
    }

    var api = {
      get index() { return index; },
      get count() { return count; },
      next: function () { go(index + 1); },
      prev: function () { go(index - 1); },
      go: function (position) { go(position); },
      replay: function () { go(0, true); },
      refresh: function () { render(); notify(false); },
      destroy: function () {
        el.removeEventListener('keydown', onKey);
        dots.forEach(function (dot) { dot.remove(); });
        dots = [];
      }
    };

    if (previous) previous.addEventListener('click', api.prev);
    if (next) next.addEventListener('click', function () {
      if (next.getAttribute('data-zi-role') === 'replay') api.replay();
      else api.next();
    });
    if (replayButton) replayButton.addEventListener('click', api.replay);
    el.addEventListener('keydown', onKey);

    render();
    notify(false);
    return api;
  };

  /* Figure motion ---------------------------------------------------------- */

  // One owner of the class on every page (the Node books' figures.js repeats
  // the same sync; keeping both idempotent is intentional). The class exists
  // from first paint when motion is allowed and is removed the moment the
  // reader asks for reduced motion.
  function initMotion() {
    var query = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    function sync() {
      if (query && !query.matches) root.classList.add('zi-motion');
      else root.classList.remove('zi-motion');
    }
    sync();
    if (query) {
      if (query.addEventListener) query.addEventListener('change', sync);
      else if (query.addListener) query.addListener(sync);
    }
  }

  /* NAV5 book shell v3 ----------------------------------------------------- *
   * Additive: every page that loads zi.js gets the floating back-to-top and
   * one "This book" highlight per .zi-booklinks group. Pages that emit the
   * shell v3 markup (shared/SHELL.md) also get the menu behaviours.
   * No network requests, and nothing here changes authored text or links.
   */

  function reduceMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) { return false; }
  }

  function initBackToTop() {
    if (!document.body || document.querySelector('button.zi-totop')) return;

    // PLAN-4 §8 removes the NAV3 footer "Back to top" link. Drop it here so
    // old generated pages do not show two controls before their generator is
    // updated; generators stop emitting it entirely in shell v2.
    Array.prototype.forEach.call(
      document.querySelectorAll('a.zi-totop[href="#top"]'),
      function (anchor) { if (anchor.parentNode) anchor.parentNode.removeChild(anchor); }
    );

    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'zi-totop';
    button.setAttribute('aria-label', 'Back to top');
    button.setAttribute('aria-hidden', 'true');
    button.tabIndex = -1;
    button.innerHTML = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 16.5V3.5"/><path d="m4.5 9 5.5-5.5L15.5 9"/></svg>';
    document.body.appendChild(button);

    function sync() {
      var visible = (window.pageYOffset || document.documentElement.scrollTop || 0) >
        (window.innerHeight || 0);
      button.classList.toggle('is-visible', visible);
      button.setAttribute('aria-hidden', String(!visible));
      button.tabIndex = visible ? 0 : -1;
    }
    window.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync);
    sync();

    button.addEventListener('click', function () {
      try {
        window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
      } catch (e) { window.scrollTo(0, 0); }
      var target = document.getElementById('main');
      if (!target) {
        var headings = document.getElementsByTagName('h1');
        target = headings.length ? headings[0] : null;
      }
      if (target) {
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        try { target.focus({ preventScroll: true }); }
        catch (e) { target.focus(); }
      }
      emit('zi:backtotop', {});
    });

    ZI.backToTop = { element: button, sync: sync };
  }

  function normalizePath(pathname) {
    var path = String(pathname || '').replace(/\/+$/, '');
    path = path.replace(/(^|\/)index\.html$/, '$1');
    return path || '/';
  }

  function splitHref(anchor) {
    var raw = anchor.getAttribute('href') || '';
    try {
      var url = new URL(anchor.href, window.location.href);
      return {
        path: normalizePath(url.pathname),
        hash: (url.hash || '').toLowerCase(),
        sameSite: url.origin === window.location.origin
      };
    } catch (e) {
      var at = raw.indexOf('#');
      return {
        path: normalizePath(at < 0 ? raw : raw.slice(0, at)),
        hash: at < 0 ? '' : raw.slice(at).toLowerCase(),
        sameSite: true
      };
    }
  }

  function hashToKey(hash) {
    var value = String(hash || '').replace(/^#/, '').toLowerCase();
    // URL to Pixels calls its contents section #rail (REVIEW-4.3).
    if (value === 'contents' || value === 'stages' || value === 'toc' || value === 'rail') {
      return 'contents';
    }
    if (value === 'how-to-use' || value === 'howto' ||
        value === 'how-to-use-this-book' || value === 'how-to-read') return 'howto';
    if (value === 'sources') return 'sources';
    return value;
  }

  function keyFromFile(file) {
    var name = String(file || '').toLowerCase();
    // Only a book home is an "Overview" target. A chapter file has no key,
    // so reading it must not highlight any "This book" item (review 1.3).
    if (name === 'index.html' || name === 'home.html' || name.indexOf('-home.html') >= 0) {
      return 'overview';
    }
    if (name.indexOf('contents') === 0) return 'contents';
    if (name.indexOf('how') === 0) return 'howto';
    if (name === 'about.html') return 'howto';
    if (name.indexOf('glossary') >= 0) return 'glossary';
    if (name.indexOf('map') >= 0) return 'map';
    if (name.indexOf('practice') >= 0) return 'practice';
    if (name.indexOf('capstone') >= 0) return 'capstone';
    if (name.indexOf('sources') >= 0) return 'sources';
    if (name.indexOf('run-the-code') >= 0 || name.indexOf('runthecode') >= 0) return 'run';
    return '';
  }

  function itemKey(anchor) {
    var icon = anchor.querySelector('[data-ico]');
    if (icon && icon.getAttribute('data-ico')) return icon.getAttribute('data-ico').toLowerCase();
    var text = (anchor.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (text === 'overview' || text === 'home') return 'overview';
    if (text === 'contents' || text === 'all chapters') return 'contents';
    if (text.indexOf('how to read') === 0 || text.indexOf('how to use') === 0) return 'howto';
    if (text.indexOf('glossary') >= 0) return 'glossary';
    if (text === 'map') return 'map';
    if (text === 'practice') return 'practice';
    if (text.indexOf('capstone') >= 0) return 'capstone';
    if (text.indexOf('sources') >= 0) return 'sources';
    if (text.indexOf('run the code') >= 0) return 'run';
    var info = splitHref(anchor);
    if (info.hash) return hashToKey(info.hash);
    return keyFromFile(info.path.split('/').pop()) || text;
  }

  function initBooklinks() {
    var groups = document.querySelectorAll('.zi-booklinks');
    if (!groups.length) return;

    var currentPath = normalizePath(window.location.pathname);
    var currentHash = (window.location.hash || '').toLowerCase();
    var hashKey = currentHash ? hashToKey(currentHash) : '';
    // Use the raw file name: normalizePath() strips index.html, which would
    // hide the Overview key on a book home. A trailing slash means index.html.
    var baseKey = keyFromFile(window.location.pathname.split('/').pop() || 'index.html') || '';
    var inView = {};
    var observed = [];
    var observedSections = [];
    var queued = false;

    function update() {
      var active = '';
      // A reading band from 25% to 40% of the viewport: a section that fills
      // the middle of the screen is current, and one merely at the top is not.
      // Geometry decides even at small scrollY (a centred section can start
      // before the old 180px guard); IO state is only the fallback trigger.
      var height = window.innerHeight || 0;
      var lines = [height * 0.25, height * 0.35];
      for (var pass = 0; pass < lines.length && !active; pass += 1) {
        for (var i = 0; i < observedSections.length; i += 1) {
          var section = observedSections[i];
          var rect = section.getBoundingClientRect();
          if (rect.height > 0 && rect.top <= lines[pass] && rect.bottom >= lines[pass]) {
            active = hashToKey('#' + section.id);
          }
        }
      }
      if (!active) {
        for (var j = 0; j < observed.length; j += 1) {
          if (inView[observed[j]]) { active = observed[j]; break; }
        }
      }
      if (!active && hashKey) active = hashKey;
      if (!active) active = baseKey;

      Array.prototype.forEach.call(groups, function (group) {
        var links = group.querySelectorAll('a[href]');
        var hashMatch = null, pathMatch = null, fallback = null;
        Array.prototype.forEach.call(links, function (link) {
          link.removeAttribute('aria-current');
          var info = splitHref(link);
          var key = itemKey(link);
          if (info.sameSite && info.hash && info.hash === currentHash) {
            hashMatch = hashMatch || link;
          }
          // A path match only identifies a distinct page (map, glossary, ...).
          // On a book home the plain Overview link must never outrank a hash.
          if (info.sameSite && !info.hash && info.path === currentPath &&
              key === baseKey && baseKey !== 'overview') {
            pathMatch = pathMatch || link;
          }
          if (!fallback && key === active) fallback = link;
        });
        // A chapter page is not itself a "This book" target: its place is
        // marked in the contents tree, so no book link is current here.
        var target = hashMatch || pathMatch || (active ? fallback : null);
        if (target) target.setAttribute('aria-current', 'page');
      });
    }

    function scheduleUpdate() {
      if (queued) return;
      queued = true;
      var run = function () { queued = false; update(); };
      if (window.requestAnimationFrame) window.requestAnimationFrame(run);
      else run();
    }

    var sections = document.querySelectorAll(
      '[id="contents"], [id="how-to-use"], [id="howto"], [id="sources"], [id="stages"], [id="rail"]'
    );
    if ('IntersectionObserver' in window && sections.length) {
      var observer = new window.IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          var key = hashToKey('#' + entry.target.id);
          if (key) inView[key] = !!entry.isIntersecting;
        });
        scheduleUpdate();
      // 25–40% reading band; update() also measures it directly on scroll.
      }, { rootMargin: '-25% 0px -60% 0px', threshold: 0 });
      Array.prototype.forEach.call(sections, function (section) {
        var key = hashToKey('#' + section.id);
        if (key && observed.indexOf(key) < 0) observed.push(key);
        observedSections.push(section);
        observer.observe(section);
      });
    }
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('hashchange', function () {
      currentHash = (window.location.hash || '').toLowerCase();
      hashKey = currentHash ? hashToKey(currentHash) : '';
      update();
    });
    update();
  }

  /* One scroll row between a fixed menu head and a fixed "You are on" strip.
     R5: this is the ONLY panel on every page width. Generators may emit
     .zi-side-scroll themselves; this makes already-built pages adopt the same
     structure without editing their generators. On legacy chapter pages the
     strip still lives in the retired .zi-side, so copy it into the menu.
     R1: no part state is stored or restored here — the generator's `open`
     attribute is the only initial state. */
  function initDrawerStructure() {
    var side = document.querySelector('.zi-side');
    var sidePos = side ? side.querySelector('.zi-side-pos') : null;
    Array.prototype.forEach.call(document.querySelectorAll('#zi-drawer, .zi-drawer'), function (drawer) {
      if (sidePos && !drawer.querySelector('.zi-side-pos')) {
        var copy = sidePos.cloneNode(true);
        copy.setAttribute('data-zi-pos-copy', '');
        drawer.appendChild(copy);
      }
      var nodes = [];
      for (var i = 0; i < drawer.children.length; i += 1) {
        var child = drawer.children[i];
        var classes = child.classList;
        if (classes && classes.contains('zi-side-scroll')) {
          drawer.classList.add('zi-side-structured');
          return; // idempotent
        }
        // The menu head and the position strip are fixed rows; the five books,
        // separator, book head, "This book" and Contents share the one scroll
        // area in that order.
        if (classes && (classes.contains('zi-drawer-head') || classes.contains('zi-side-pos'))) continue;
        nodes.push(child);
      }
      if (!nodes.length) return;
      var scroll = document.createElement('div');
      scroll.className = 'zi-side-scroll';
      drawer.insertBefore(scroll, nodes[0]);
      Array.prototype.forEach.call(nodes, function (node) { scroll.appendChild(node); });
      drawer.classList.add('zi-side-structured');
    });
  }

  /* Start-up --------------------------------------------------------------- */

  function init() {
    initMotion();
    // The <head> snippet has already resolved ?theme= / book-theme / legacy /
    // system before CSS painted. Never override it; only fill in a stored
    // choice on a page that did not load the snippet (data-theme still unset).
    if (!root.hasAttribute('data-theme')) {
      var stored = storedTheme();
      if (stored) root.setAttribute('data-theme', stored);
    }
    updateThemeButtons();
    initDrawer();
    initAccessibleFocus();
    initAnchorOffset();
    initBackToTop();
    initBooklinks();
    initDrawerStructure();

    document.addEventListener('click', function (event) {
      if (!event.target || !event.target.closest) return;
      var button = event.target.closest('[data-zi-theme-toggle]');
      if (!button) return;
      event.preventDefault();
      ZI.toggleTheme();
    });

    if (window.matchMedia) {
      var query = window.matchMedia('(prefers-color-scheme: dark)');
      var changed = function () {
        if (storedTheme()) return;
        updateThemeButtons();
        emit('zi:themechange', { theme: currentTheme() });
      };
      if (query.addEventListener) query.addEventListener('change', changed);
      else if (query.addListener) query.addListener(changed);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
