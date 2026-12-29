/* From Zero to AI Engineer: language, progress, fork links, export and import.
 * One classic script, no modules, no fetch. Every storage access is in try/catch; when storage
 * throws, state lives in memory and html[data-storage="off"] is set. Storage is re-read before every
 * change and on `storage` events, so several open tabs never overwrite each other. Stored state that
 * is only partly valid is salvaged (the original is copied to aieb:v1:backup before the first save);
 * state from a newer version of the book makes the page read-only.
 *
 * NAV6 R1: the theme is not part of this state. The <head> snippet and shared/zi.js own it, and the
 * only stored key is `book-theme`; `aieb:v1` still holds language/progress/choices for compatibility.
 *
 * NAV4 Q1: the progress card is a minimal real tracker. Chapters record themselves in
 * `opened` when their page loads and `last` holds the last page read. The legacy `done`
 * field is still accepted on import but is never displayed (no UI writes it). */
(function () {
  "use strict";

  var KEY = "aieb:v1";
  var BACKUP_KEY = KEY + ":backup";
  var THEME_KEY = "book-theme";
  var USER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
  var DONE_KEY_RE = /^[A-Za-z0-9:.#_-]{1,64}$/;
  var PAGE_KEY_RE = /^[A-Za-z0-9:/._#-]{1,120}$/;
  var root = document.documentElement;
  var DATA = window.BOOK_DATA || null;
  var state = defaults();
  var readOnly = false; /* stored state is from a newer version: keep it in memory, never save */
  var pendingBackup = null; /* raw stored string to copy to BACKUP_KEY before the first overwrite */

  /* ---------- storage ---------- */

  function defaults() {
    /* `done` is a read-only legacy field: accepted on import so old exports still work,
     * but nothing writes it or displays it. `opened` and `last` are the real tracker. */
    return { v: 1, lang: "ts", github: null, done: {}, last: null, opened: {} };
  }

  /* Reads and classifies the stored value: absent, off (storage throws), future (v is not 1),
   * corrupt (not JSON or not an object) or ok (v is 1, salvaged field by field). */
  function readStored() {
    var raw;
    try {
      raw = window.localStorage.getItem(KEY);
    } catch (e) {
      root.dataset.storage = "off";
      return { kind: "off" };
    }
    if (raw === null) return { kind: "absent" };
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return { kind: "corrupt", raw: raw };
    }
    if (!isPlainObject(parsed)) return { kind: "corrupt", raw: raw };
    if (parsed.v !== 1) {
      var futureBuilt = build(parsed, false);
      return { kind: "future", state: futureBuilt ? futureBuilt.state : defaults(), raw: raw };
    }
    var built = build(parsed, false);
    return { kind: "ok", state: built.state, raw: built.dirty ? raw : null };
  }

  /* Brings `state` up to date with storage. Called before every change and on storage events. */
  function refresh() {
    if (readOnly) return;
    var r = readStored();
    if (r.kind === "absent") {
      state = defaults();
    } else if (r.kind === "ok") {
      state = r.state;
      if (r.raw !== null && pendingBackup === null) pendingBackup = r.raw;
    } else if (r.kind === "corrupt") {
      state = defaults();
      if (pendingBackup === null) pendingBackup = r.raw;
    } else if (r.kind === "future") {
      state = r.state;
      readOnly = true;
    }
  }

  function save() {
    if (readOnly) return;
    try {
      if (pendingBackup !== null) {
        if (window.localStorage.getItem(BACKUP_KEY) === null) window.localStorage.setItem(BACKUP_KEY, pendingBackup);
        pendingBackup = null;
      }
      window.localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      root.dataset.storage = "off";
      renderNotice();
    }
  }

  /* Reads storage, applies one change, saves. */
  function change(fn) {
    refresh();
    fn();
    save();
  }

  /* ---------- validation (stored and imported state) ---------- */

  function isPlainObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  /* Builds a state from an object. Strict: any bad field fails the whole object (imports).
   * Not strict: a bad field falls back to its default and a bad done key is dropped (stored state).
   * `dirty` says whether anything was dropped or replaced. */
  function build(obj, strict) {
    var out = defaults();
    var dirty = false;
    var bad = function () {
      dirty = true;
      return strict;
    };
    if ("lang" in obj) {
      if (obj.lang === "ts" || obj.lang === "py") out.lang = obj.lang;
      else if (bad()) return null;
    }
    /* Legacy exports carried the theme here. It now lives only in book-theme:
       accept the field so old files still import (importProgress moves it), but
       never keep it in this state or write it back into aieb:v1. */
    if ("theme" in obj && obj.theme !== null && obj.theme !== "light" && obj.theme !== "dark") {
      if (bad()) return null;
    }
    if ("github" in obj) {
      if (obj.github === null || (typeof obj.github === "string" && USER_RE.test(obj.github))) out.github = obj.github;
      else if (bad()) return null;
    }
    if ("done" in obj) {
      if (isPlainObject(obj.done)) {
        var keys = Object.keys(obj.done);
        for (var i = 0; i < keys.length; i++) {
          if (DONE_KEY_RE.test(keys[i]) && keys[i] !== "__proto__" && obj.done[keys[i]] === true) out.done[keys[i]] = true;
          else if (bad()) return null;
        }
      } else if (bad()) {
        return null;
      }
    }
    if ("opened" in obj) {
      if (isPlainObject(obj.opened)) {
        var pages = Object.keys(obj.opened);
        for (var p = 0; p < pages.length; p++) {
          if (PAGE_KEY_RE.test(pages[p]) && pages[p] !== "__proto__" && obj.opened[pages[p]] === true) out.opened[pages[p]] = true;
          else if (bad()) return null;
        }
      } else if (bad()) {
        return null;
      }
    }
    if ("last" in obj) {
      var last = obj.last;
      if (last === null || (isPlainObject(last) && typeof last.u === "string" && typeof last.t === "string"
          && typeof last.ts === "number" && isFinite(last.ts))) {
        out.last = last === null ? null : { u: last.u, t: last.t, ts: last.ts };
      } else if (bad()) {
        return null;
      }
    }
    return { state: out, dirty: dirty };
  }

  /* Strict validation, for imports. */
  function validate(obj) {
    if (!isPlainObject(obj) || obj.v !== 1) return null;
    var built = build(obj, true);
    return built ? built.state : null;
  }

  /* ---------- storage notice ---------- */

  function noticeText() {
    if (readOnly) {
      return "This browser holds choices saved by a newer version of the book, so this page shows them without changing them. Nothing you do here is saved.";
    }
    if (root.dataset.storage === "off") {
      return "This browser is blocking storage, so your theme and choices won't be kept between pages. Export your choices from Your workspace to keep them.";
    }
    return "";
  }

  function renderNotice() {
    var text = noticeText();
    each(".progress-card, #your-progress", function (box) {
      var notice = box.querySelector(".storage-notice");
      if (!text) {
        if (notice) notice.remove();
        return;
      }
      if (!notice) {
        notice = document.createElement("p");
        notice.className = "storage-notice";
        notice.setAttribute("role", "status");
        var heading = box.querySelector("h1, h2, h3, h4, h5, h6");
        if (heading && heading.parentNode === box) box.insertBefore(notice, heading.nextSibling);
        else box.insertBefore(notice, box.firstChild);
      }
      notice.textContent = text;
    });
  }

  /* ---------- theme (the <head> snippet and shared/zi.js own it) ---------- */

  /* Read only the one stored theme key. Never writes: ZI.setTheme owns writes. */
  function storedTheme() {
    try {
      var theme = window.localStorage.getItem(THEME_KEY);
      return theme === "light" || theme === "dark" ? theme : null;
    } catch (e) {
      return null;
    }
  }

  /* ---------- language ---------- */

  function applyLang() {
    /* code-tabs.js watches this attribute and selects the matching panels/tabs. */
    root.setAttribute("data-code-lang", state.lang);
  }

  function langFromUrl() {
    var m = /[?&]lang=(ts|py)(?:&|$)/.exec(window.location.search + "&");
    return m ? m[1] : null;
  }

  /* ---------- continue reading position ---------- */

  /* The page's path relative to the AI root, matched against the generated page list
   * so this works both on the built site and from file://. */
  function currentPagePath() {
    var file = window.location.pathname.split("/").pop() || "index.html";
    if (!DATA || !Array.isArray(DATA.pages)) return null;
    for (var i = 0; i < DATA.pages.length; i++) {
      if (DATA.pages[i].split("/").pop() === file) return DATA.pages[i];
    }
    return null;
  }

  function recordLast() {
    if (readOnly) return;
    var u = currentPagePath();
    if (!u) return;
    var heading = document.querySelector("main h1");
    var t = heading ? heading.textContent.trim() : document.title;
    var ts = Date.now();
    var chapter = /^c\d+$/.test(document.body.getAttribute("data-item") || "");
    /* Save on every page so partly-valid stored state is still salvaged, but
     * only a chapter is a "continue reading" position. */
    change(function () {
      if (chapter) {
        state.last = { u: u, t: t, ts: ts };
        state.opened[u] = true;
      }
    });
  }

  /* ---------- link carrying when storage is off ---------- */

  function carryLang(event) {
    if (root.dataset.storage !== "off") return;
    var a = event.target && event.target.closest ? event.target.closest("a[href]") : null;
    if (!a) return;
    var href = a.getAttribute("href");
    if (!href || href.charAt(0) === "#" || href.slice(0, 2) === "//") return;
    /* The progress card writes absolute same-origin URLs; carry on those too. */
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
      try {
        var parsed = new URL(href, window.location.href);
        if (parsed.origin !== window.location.origin) return;
        href = parsed.pathname + parsed.search + parsed.hash;
      } catch (e) {
        return;
      }
    }
    var hash = "";
    var hi = href.indexOf("#");
    if (hi >= 0) {
      hash = href.slice(hi);
      href = href.slice(0, hi);
    }
    var query = "";
    var qi = href.indexOf("?");
    if (qi >= 0) {
      query = href.slice(qi + 1);
      href = href.slice(0, qi);
    }
    if (!/\.html$/.test(href)) return;
    var params = new URLSearchParams(query);
    params.set("lang", state.lang);
    /* With storage blocked the snippet's ?theme= preview lives on <html>; carry
       it so the next page opens in the same theme. Nothing is persisted. */
    var theme = root.getAttribute("data-theme");
    if (theme === "light" || theme === "dark") params.set("theme", theme);
    a.setAttribute("href", href + "?" + params.toString() + hash);
  }

  /* ---------- progress UI ---------- */

  function each(selector, fn) {
    Array.prototype.forEach.call(document.querySelectorAll(selector), fn);
  }

  function fmt(n) {
    return (Math.round(n * 10) / 10).toFixed(1);
  }

  /* D1/Q1: "Continue reading → <title>" and "n of 43 chapters opened" with a
   * thin bar. The count is real: it comes from the chapters this reader has
   * actually visited (recorded in `opened` on load), not from a path total. */
  function renderProgress() {
    var total = 43;
    if (DATA && isPlainObject(DATA.items)) {
      var n = 0;
      Object.keys(DATA.items).forEach(function (id) {
        if (/^c\d+$/.test(id)) n++;
      });
      if (n) total = n;
    }
    var count = Object.keys(state.opened).filter(function (u) {
      return /(?:^|\/)chapters\//.test(u);
    }).length;
    each("[data-opened-count]", function (el) {
      el.textContent = count + " of " + total + " chapters opened";
    });
    each("[data-opened-bar]", function (el) {
      var pct = total ? Math.round((count / total) * 100) : 0;
      el.style.width = Math.min(100, pct) + "%";
      var track = el.parentNode;
      if (track) {
        track.setAttribute("aria-valuenow", String(count));
        track.setAttribute("aria-valuemax", String(total));
      }
    });
    var link = document.querySelector("[data-continue]");
    if (link) {
      if (state.last && state.last.u && state.last.t) {
        link.textContent = "Continue reading → " + state.last.t;
        link.setAttribute("href", new URL(state.last.u, document.baseURI || document.URL).href);
        link.hidden = false;
      } else {
        link.textContent = "Start with Chapter 1";
        link.setAttribute("href", new URL("chapters/01-what-an-ai-engineer-does.html", document.baseURI || document.URL).href);
        link.hidden = false;
      }
    }
  }

  /* ---------- fork links ---------- */

  function repoOwner() {
    return (DATA && DATA.repo && DATA.repo.owner) || "kayumuzzaman";
  }

  function repoName() {
    return (DATA && DATA.repo && DATA.repo.name) || "ai-engineering-labs";
  }

  function renderForkLinks() {
    var owner = state.github || repoOwner();
    var href = "https://codespaces.new/" + owner + "/" + repoName() + "?quickstart=1";
    each("a[data-codespaces]", function (a) {
      a.setAttribute("href", href);
    });
    var input = document.getElementById("github-user");
    if (input) input.value = state.github || "";
  }

  function setStatus(id, kind, message) {
    var el = document.getElementById(id);
    if (!el) return;
    el.setAttribute("data-state", kind);
    el.textContent = message;
  }

  function saveGithub() {
    var input = document.getElementById("github-user");
    if (!input) return;
    var value = input.value.trim();
    if (value === "") {
      change(function () {
        state.github = null;
      });
      renderForkLinks();
      setStatus("github-status", "ok", "Cleared. Codespaces links open the book's repository.");
    } else if (USER_RE.test(value)) {
      change(function () {
        state.github = value;
      });
      renderForkLinks();
      setStatus("github-status", "ok", "Saved. Open in Codespaces links now open " + value + "/" + repoName() + ".");
    } else {
      setStatus("github-status", "error", "That isn't a valid GitHub username.");
    }
  }

  function wireFork() {
    var button = document.getElementById("github-save");
    var input = document.getElementById("github-user");
    if (button) button.addEventListener("click", saveGithub);
    if (input && input.form) {
      input.form.addEventListener("submit", function (e) {
        e.preventDefault();
        saveGithub();
      });
    }
  }

  /* ---------- export and import ---------- */

  function exportProgress() {
    try {
      /* R1: the export still carries the theme, but from the one shared key. */
      var out = Object.assign({}, state, { theme: storedTheme() });
      var blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "ai-engineer-progress.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1000);
      setStatus("progress-status", "ok", "Exported your progress.");
    } catch (e) {
      setStatus("progress-status", "error", "Couldn't export your progress in this browser.");
    }
  }

  function importProgress(input) {
    var file = input.files && input.files[0];
    if (!file) return;
    var reader = new FileReader();
    var reject = function () {
      setStatus("progress-status", "error", "That file isn't a progress export from this book.");
      input.value = "";
    };
    reader.onerror = reject;
    reader.onload = function () {
      var next = null;
      var imported = null;
      try {
        imported = JSON.parse(String(reader.result));
        next = validate(imported);
      } catch (e) {
        next = null;
      }
      if (!next) return reject();
      if (readOnly) {
        setStatus("progress-status", "error", "This page is read-only, so it can't import progress.");
        input.value = "";
        return;
      }
      refresh();
      state = next;
      save();
      /* R1: a legacy export's theme is applied through ZI.setTheme, the only
         writer of book-theme. Valid values only; a missing/null theme is left
         alone so an old export cannot reset the reader's current choice. */
      if (imported && (imported.theme === "light" || imported.theme === "dark")
          && window.ZI && typeof window.ZI.setTheme === "function") {
        window.ZI.setTheme(imported.theme);
      }
      renderAll();
      setStatus("progress-status", "ok", "Imported your progress.");
      input.value = "";
    };
    reader.readAsText(file);
  }

  function wireFiles() {
    var exp = document.getElementById("progress-export");
    var imp = document.getElementById("progress-import");
    if (exp) exp.addEventListener("click", exportProgress);
    if (imp) {
      imp.addEventListener("change", function () {
        importProgress(imp);
      });
    }
  }

  /* A table cell never breaks inside a word (book.css), so a long identifier
   * in a code chip, such as test_the_prompt_is_the_subject_and_body_and_the_answer_is_the_gold_labels
   * or gen_ai.client.inference.duration, would set its column's least width
   * and push a table past the reading column. Give such a token a break chance
   * after each _ . / : = & ? ( or , that has two or more characters on each
   * side, so it can wrap only between its parts. The text is unchanged (a
   * <wbr> has none), so copying and screen readers read the same token. The
   * capstone's test commands (td.cmds) stay on one line by design. */
  var BREAK_AFTER = /[_.\/:=&?(,-]/;
  function tokenParts(token) {
    if (token.length < 16) return [token];
    var parts = [];
    var current = "";
    for (var i = 0; i < token.length; i++) {
      current += token.charAt(i);
      var next = token.charAt(i + 1);
      if (BREAK_AFTER.test(token.charAt(i)) && next && !BREAK_AFTER.test(next) &&
          current.length >= 2 && token.length - i - 1 >= 2) {
        parts.push(current);
        current = "";
      }
    }
    parts.push(current);
    return parts;
  }
  function breakTableCode(root) {
    root.querySelectorAll(".table-scroll td code, .table-scroll th code").forEach(function (code) {
      if (code.closest(".cmds") || code.querySelector("wbr")) return;
      var walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
      var nodes = [];
      for (var node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node);
      nodes.forEach(function (text) {
        var pieces = text.nodeValue.split(/(\s+)/);
        if (!pieces.some(function (piece) { return tokenParts(piece).length > 1; })) return;
        var frag = document.createDocumentFragment();
        pieces.forEach(function (piece) {
          tokenParts(piece).forEach(function (part, i) {
            if (i > 0) frag.appendChild(document.createElement("wbr"));
            frag.appendChild(document.createTextNode(part));
          });
        });
        text.parentNode.replaceChild(frag, text);
      });
    });
  }
  // Playgrounds fill some tables after this script has run (chapter 6's model list),
  // so the break points are added again whenever a table's rows change. A chip that
  // already has its <wbr>s, or has no long token, is left alone, so the observer's own
  // change does not start another round.
  function wireTableCodeBreaks() {
    breakTableCode(document);
    if (!("MutationObserver" in window)) return;
    each(".table-scroll", function (wrap) {
      new MutationObserver(function () { breakTableCode(wrap); })
        .observe(wrap, { childList: true, subtree: true });
    });
  }

  function wireScrollableRegions() {
    each("pre, .table-scroll", function (el) {
      if (!el.hasAttribute("tabindex")) {
        el.setAttribute("tabindex", "0");
      }
    });
    // On a phone a figure keeps its readable width and scrolls inside its own
    // frame (book.css), so it must then be reachable with the keyboard. On a
    // wide screen it does not scroll and gets no extra tab stop.
    function figureStops() {
      each(".chapter-figure", function (fig) {
        var scrolls = fig.scrollWidth > fig.clientWidth + 1;
        if (scrolls && !fig.hasAttribute("tabindex")) {
          fig.setAttribute("tabindex", "0");
          fig.setAttribute("data-scroll-stop", "");
        } else if (!scrolls && fig.hasAttribute("data-scroll-stop")) {
          fig.removeAttribute("tabindex");
          fig.removeAttribute("data-scroll-stop");
        }
      });
    }
    // The first measurement can come before the final layout (WebKit often lays out
    // the figures' SVGs late), so measure again on load, once the fonts are in, and
    // whenever a figure or its drawing changes size.
    figureStops();
    window.addEventListener("load", figureStops);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(figureStops);
    if ("ResizeObserver" in window) {
      var pending = false;
      var observer = new ResizeObserver(function () {
        if (pending) return;
        pending = true;
        requestAnimationFrame(function () { pending = false; figureStops(); });
      });
      each(".chapter-figure", function (fig) {
        observer.observe(fig);
        if (fig.firstElementChild) observer.observe(fig.firstElementChild);
      });
    }
    var timer = null;
    window.addEventListener("resize", function () {
      clearTimeout(timer);
      timer = setTimeout(figureStops, 150);
    });
  }

  /* NAV3: the ☰ drawer is owned entirely by B-BAR's shared/zi.js (ZI.drawer).
   * This book adds no second handler; the lesson tree is a desktop panel in
   * variant A, so there is no separate phone drawer either.
   */

  /* CONTRACTS-3 S5: shared/search/palette.js is the single owner of the search
   * button's accessible name and the Ctrl K / ⌘K hint. This book sets neither.
   */

  /* NAV4 R13/D7: one quiet round .zi-listen control beside the title. Its two
   * SVGs and the thin progress ring are owned by shared/components.css; this
   * script only sets aria-pressed and --listen-progress (a percentage). */
  function wireListen() {
    var button = document.querySelector(".zi-listen");
    if (!button) return;
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      button.disabled = true;
      button.setAttribute("aria-label", "Listening is unavailable in this browser");
      return;
    }
    var playing = false;
    var serial = 0;
    var label = button.getAttribute("aria-label") || "Listen to this chapter";
    function progress(percent) {
      button.style.setProperty("--listen-progress", Math.max(0, Math.min(100, percent)) + "%");
    }
    function stop() {
      serial++;
      playing = false;
      window.speechSynthesis.cancel();
      button.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-label", label);
      progress(0);
    }
    button.addEventListener("click", function () {
      if (playing) { stop(); return; }
      var chunks = [];
      each("[data-narration] h2, [data-narration] h3, [data-narration] p", function (node) {
        var text = node.innerText.trim();
        while (text.length > 600) {
          var end = text.lastIndexOf(" ", 600);
          if (end < 1) end = 600;
          chunks.push(text.slice(0, end));
          text = text.slice(end).trim();
        }
        if (text) chunks.push(text);
      });
      if (!chunks.length) return;
      playing = true;
      var run = ++serial;
      button.setAttribute("aria-pressed", "true");
      button.setAttribute("aria-label", "Pause listening");
      progress(0);
      function speak(index) {
        if (run !== serial) return;
        if (index === chunks.length) { stop(); return; }
        progress((index / chunks.length) * 100);
        var utterance = new window.SpeechSynthesisUtterance(chunks[index]);
        utterance.lang = "en";
        utterance.onend = function () { speak(index + 1); };
        utterance.onerror = function () { if (run === serial) stop(); };
        window.speechSynthesis.speak(utterance);
      }
      speak(0);
    });
    window.addEventListener("pagehide", stop);
  }

  /* ---------- init ---------- */

  function renderAll() {
    applyLang();
    renderProgress();
    renderForkLinks();
    renderNotice();
  }

  function init() {
    refresh();
    var fromUrl = langFromUrl();
    if (fromUrl) {
      change(function () {
        state.lang = fromUrl;
      });
    }
    /* shared/zi.js owns the ☰ drawer and the theme; palette.js owns the search
       pill's name. The <head> snippet has already applied ?theme= as a preview. */

    /* code-tabs.js owns the per-block tabs and dispatches this event when the reader
     * picks a language. Persist through the existing change()/save() path so
     * validation, backup and read-only rules stay in one place. */
    document.addEventListener("zi:codelang", function (event) {
      var lang = event.detail && event.detail.lang;
      if (lang !== "ts" && lang !== "py") return;
      change(function () {
        state.lang = lang;
      });
      applyLang();
      renderNotice();
    });
    document.addEventListener("click", carryLang);

    function syncState() {
      try {
        refresh();
        renderAll();
      } catch (err) {
        /* never throw into the page */
      }
    }
    /* Another tab changed the stored state: pick it up. A null key means storage was cleared. */
    window.addEventListener("storage", function (e) {
      if (e.key !== null && e.key !== KEY) return;
      syncState();
    });
    window.addEventListener("focus", syncState);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) syncState();
    });
    wireFork();
    wireFiles();
    wireTableCodeBreaks();
    wireScrollableRegions();
    wireListen();
    recordLast();
    renderAll();

    window.__book = {
      state: function () {
        return JSON.parse(JSON.stringify(state));
      },
    };
  }

  /* Some playground tags use type="module" even though their scripts are plain
   * IIFEs. Chromium refuses to fetch modules from file:// (CORS), which leaves
   * the playground empty when a reader opens the book from disk. Replay any such
   * local module as a classic deferred script, which file:// does allow. The
   * canonical fix is to give those tags a plain defer in the page itself. */
  function replayLocalModules() {
    if (location.protocol !== "file:") return;
    var mods = document.querySelectorAll('script[type="module"][src]');
    for (var i = 0; i < mods.length; i++) {
      var mod = mods[i];
      if (mod.dataset.replayedAsClassic) continue;
      mod.dataset.replayedAsClassic = "1";
      var replay = document.createElement("script");
      replay.src = mod.src;
      replay.defer = true;
      mod.parentNode.insertBefore(replay, mod.nextSibling);
    }
  }

  try {
    replayLocalModules();
  } catch (e) {
    /* never throw into the page */
  }

  try {
    init();
  } catch (e) {
    /* never throw into the page */
  }
})();
