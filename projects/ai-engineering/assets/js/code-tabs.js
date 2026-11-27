/* From Zero to AI Engineer: code-block language tabs and copy buttons.
 * Classic script, no modules, no fetch. Progressive enhancement: the static page
 * shows both panels with visible language labels; this script unhides the tablist,
 * hides the unselected panel and keeps one choice across every group on the page.
 * The choice is persisted by book.js through the zi:codelang event. */
(function () {
  "use strict";

  var root = document.documentElement;
  var LANGS = ["ts", "py"];
  var VALID = { ts: true, py: true };
  var current = null;

  function each(selector, fn, scope) {
    Array.prototype.forEach.call((scope || document).querySelectorAll(selector), fn);
  }

  function langFromUrl() {
    var match = /[?&]lang=(ts|py)(?:&|$)/.exec(window.location.search + "&");
    return match ? match[1] : null;
  }

  function initialLang() {
    var fromUrl = langFromUrl();
    if (fromUrl && VALID[fromUrl]) return fromUrl;
    var stored = root.getAttribute("data-code-lang");
    return stored && VALID[stored] ? stored : "ts";
  }

  function tabFor(group, lang) {
    var tab = group.querySelector('.zi-code-tabs [role="tab"][data-lang="' + lang + '"]');
    return tab || null;
  }

  function select(lang, fromStore) {
    if (!VALID[lang]) return;
    current = lang;
    root.setAttribute("data-code-lang", lang);
    each("[data-code-group]", function (group) {
      each('.zi-code-tabs [role="tab"]', function (tab) {
        var on = tab.getAttribute("data-lang") === lang;
        tab.setAttribute("aria-selected", String(on));
        tab.tabIndex = on ? 0 : -1;
      }, group);
      each('pre[role="tabpanel"]', function (panel) {
        panel.hidden = panel.getAttribute("data-lang-only") !== lang;
      }, group);
    });
    if (!fromStore) {
      document.dispatchEvent(new CustomEvent("zi:codelang", { detail: { lang: lang } }));
    }
  }

  function copyText(text, status) {
    if (!navigator.clipboard) {
      status.textContent = "Copy unavailable; select the code manually.";
      return;
    }
    navigator.clipboard.writeText(text).then(function () {
      status.textContent = "Copied.";
    }, function () {
      status.textContent = "Copy unavailable; select the code manually.";
    });
  }

  function wireCopy() {
    each(".zi-code-copy", function (button) {
      var group = button.closest("[data-code-group]");
      var status = document.createElement("span");
      status.className = "zi-copy-status";
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      if (button.parentNode) button.parentNode.appendChild(status);
      button.addEventListener("click", function () {
        var panel = group && group.querySelector('pre[role="tabpanel"]:not([hidden])');
        if (!panel) panel = group && group.querySelector("pre.code");
        copyText(panel ? panel.textContent : "", status);
      });
    });
  }

  function wireTabs() {
    each("[data-code-group]", function (group) {
      group.classList.add("js");
      var tablist = group.querySelector(".zi-code-tabs");
      if (tablist) {
        tablist.removeAttribute("hidden");
        // components.css gives .zi-code-tabs a display; clear it so unhiding wins.
        tablist.style.display = "";
      }
      each('.zi-code-tabs [role="tab"]', function (tab) {
        tab.addEventListener("click", function () {
          select(tab.getAttribute("data-lang"));
        });
        tab.addEventListener("keydown", function (event) {
          var index = LANGS.indexOf(tab.getAttribute("data-lang"));
          var next;
          if (event.key === "ArrowRight") next = LANGS[(index + 1) % LANGS.length];
          else if (event.key === "ArrowLeft") next = LANGS[(index + LANGS.length - 1) % LANGS.length];
          else if (event.key === "Home") next = LANGS[0];
          else if (event.key === "End") next = LANGS[LANGS.length - 1];
          if (!next) return;
          event.preventDefault();
          select(next);
          var focus = tabFor(group, next);
          if (focus) focus.focus();
        });
      }, group);
    });
  }

  function init() {
    if (root.dataset.codeTabsReady === "1") return;
    root.dataset.codeTabsReady = "1";
    wireTabs();
    wireCopy();
    select(initialLang(), true);
    if (window.MutationObserver) {
      var observer = new MutationObserver(function () {
        var lang = root.getAttribute("data-code-lang");
        if (VALID[lang] && lang !== current) select(lang, true);
      });
      observer.observe(root, { attributes: true, attributeFilter: ["data-code-lang"] });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
