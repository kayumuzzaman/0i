/* Behind the Login: the learning components this book adds to the shared reader.
   Multiple-choice checks and "predict the outcome" questions, design exercises that open only after
   you commit to an answer, decision trees, and the Practice page that collects missed questions.
   Everything stays in this browser's localStorage under "btl-mcq". Nothing is sent anywhere.
   With scripts off, every option shows its explanation, so nothing is lost. */
(function () {
  'use strict';
  var doc = document;
  var $ = function (s, r) { return (r || doc).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); };
  var KEY = 'btl-mcq';
  function load() { try { var v = JSON.parse(localStorage.getItem(KEY)); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } }
  function save(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* private mode: answers last for this visit */ } }
  function make(tag, cls, html) { var e = doc.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  var article = $('article.chapter');
  var pageTitle = article ? (article.getAttribute('data-title') || '') : '';
  var pageNum = article ? article.getAttribute('data-number') : '';
  var here = location.pathname.split('/').pop() || 'index.html';

  // ------------------------------------------------------------ multiple choice and predictions
  function enhance(q, onDone) {
    if (q.classList.contains('live')) return;
    var qid = q.getAttribute('data-qid');
    var answer = q.getAttribute('data-answer');
    var source = q.outerHTML;
    var items = $$('.mcq-opts > li', q);
    var fb = make('div', 'mcq-fb'); fb.setAttribute('role', 'status'); fb.setAttribute('aria-live', 'polite'); fb.hidden = true;
    var again = make('button', 'btn ghost small', 'Try again'); again.type = 'button'; again.hidden = true;
    var buttons = [];
    items.forEach(function (li) {
      var key = li.getAttribute('data-key');
      var why = $('.why', li);
      var b = make('button', 'mcq-opt'); b.type = 'button';
      b.appendChild(make('span', 'mcq-key', key.toUpperCase()));
      var text = make('span', 'mcq-text');
      Array.prototype.slice.call(li.childNodes).forEach(function (n) { if (n !== why) text.appendChild(n); });
      b.appendChild(text);
      li.insertBefore(b, why || null);
      buttons.push(b);
      b.addEventListener('click', function () { choose(key); });
    });
    function choose(key) {
      var ok = key === answer;
      buttons.forEach(function (b, i) {
        var k = items[i].getAttribute('data-key');
        b.disabled = true;
        b.classList.toggle('right', k === answer);
        b.classList.toggle('wrong', k === key && !ok);
        b.setAttribute('aria-pressed', String(k === key));
      });
      var chosen = items.filter(function (li) { return li.getAttribute('data-key') === key; })[0];
      var right = items.filter(function (li) { return li.getAttribute('data-key') === answer; })[0];
      fb.className = 'mcq-fb ' + (ok ? 'ok' : 'no');
      var html = '<p><b>' + (ok ? 'Right.' : 'Not quite. The best answer is ' + answer.toUpperCase() + '.') + '</b></p>';
      var cw = chosen && $('.why', chosen), rw = right && $('.why', right);
      if (cw) html += '<p>' + (ok ? '' : '<b>Why ' + key.toUpperCase() + ' falls short:</b> ') + cw.innerHTML + '</p>';
      if (!ok && rw) html += '<p><b>Why ' + answer.toUpperCase() + ':</b> ' + rw.innerHTML + '</p>';
      var more = $(':scope > .mcq-more', q); if (more) html += more.innerHTML;
      fb.innerHTML = html; fb.hidden = false; again.hidden = false;
      if (qid) {
        var all = load();
        if (ok) delete all[qid];
        else if (!all[qid] || !$('#practice-list')) all[qid] = { html: source, url: here + '#' + (q.id || ''), where: pageNum ? 'Chapter ' + pageNum + ', ' + pageTitle : pageTitle };
        save(all);
        countMissed();
      }
      if (onDone) onDone(ok);
    }
    again.addEventListener('click', function () {
      buttons.forEach(function (b) { b.disabled = false; b.classList.remove('right', 'wrong'); b.removeAttribute('aria-pressed'); });
      fb.hidden = true; again.hidden = true; buttons[0].focus();
    });
    q.appendChild(fb); q.appendChild(again);
    q.classList.add('live');
  }
  $$('.mcq').forEach(function (q, i) {
    if (!q.id && q.getAttribute('data-qid')) q.id = 'q-' + q.getAttribute('data-qid');
    if (!q.closest('#practice-list')) enhance(q);
  });

  // ------------------------------------------------------------ design exercises: choose first, then read
  $$('.exercise').forEach(function (ex) {
    ex.classList.add('live');
    var best = ex.getAttribute('data-best');
    var hint = make('p', 'ex-hint', 'Choose the option you would defend in a design review. The notes and the analysis open after you commit.');
    hint.setAttribute('role', 'status');
    var list = $('.ex-options', ex);
    if (list) list.parentNode.insertBefore(hint, list.nextSibling);
    $$('.ex-options > li', ex).forEach(function (li) {
      var note = $('.ex-note', li);
      var b = make('button', 'mcq-opt'); b.type = 'button';
      b.appendChild(make('span', 'mcq-key', li.getAttribute('data-key').toUpperCase()));
      var text = make('span', 'mcq-text');
      Array.prototype.slice.call(li.childNodes).forEach(function (n) { if (n !== note) text.appendChild(n); });
      b.appendChild(text);
      li.insertBefore(b, note || null);
      b.addEventListener('click', function () {
        $$('.mcq-opt', ex).forEach(function (x) { x.setAttribute('aria-pressed', 'false'); x.classList.remove('right'); });
        b.setAttribute('aria-pressed', 'true');
        if (best) $$('.ex-options > li', ex).forEach(function (l) { if (l.getAttribute('data-key') === best) $('.mcq-opt', l).classList.add('right'); });
        ex.classList.add('open');
        hint.textContent = 'You chose ' + li.getAttribute('data-key').toUpperCase() + '. Read the note under each option, then the analysis.';
      });
    });
  });

  // ------------------------------------------------------------ decision trees
  $$('.dtree').forEach(function (box) {
    var data;
    try { data = JSON.parse($('script[type="application/json"]', box).textContent); } catch (e) { return; }
    var stat = $('.dt-static', box); if (stat) stat.hidden = true;
    var stage = make('div', 'dt-stage'); stage.setAttribute('aria-live', 'polite');
    box.appendChild(stage);
    var trail = [];
    function show(id) {
      var node = data.nodes[id];
      stage.innerHTML = '';
      if (trail.length) stage.appendChild(make('p', 'dt-trail', trail.map(function (t) { return t.label; }).join(' → ')));
      if (node.q) {
        stage.appendChild(make('p', 'dt-q', node.q));
        var opts = make('div', 'dt-opts');
        node.opts.forEach(function (o) {
          var b = make('button', 'mcq-opt'); b.type = 'button';
          b.appendChild(make('span', 'mcq-text', o[0]));
          b.addEventListener('click', function () { trail.push({ id: id, label: o[0] }); show(o[1]); var f = $('button', stage); if (f) f.focus(); });
          opts.appendChild(b);
        });
        stage.appendChild(opts);
      } else {
        var r = make('div', 'dt-result');
        r.appendChild(make('p', 'dt-r', node.r));
        r.appendChild(make('div', '', node.body));
        stage.appendChild(r);
      }
      if (trail.length) {
        var nav = make('div', 'dt-nav');
        var back = make('button', 'btn ghost small', 'Back'); back.type = 'button';
        back.addEventListener('click', function () { show(trail.pop().id); });
        var restart = make('button', 'btn ghost small', 'Start over'); restart.type = 'button';
        restart.addEventListener('click', function () { trail = []; show(data.start); });
        nav.appendChild(back); nav.appendChild(restart);
        stage.appendChild(nav);
      }
    }
    show(data.start);
  });

  // ------------------------------------------------------------ the Practice page and the count in the rail
  function countMissed() {
    var n = Object.keys(load()).length;
    $$('[data-missed-count]').forEach(function (el) { el.textContent = n ? n + ' to retry' : 'none yet'; });
  }
  var list = $('#practice-list');
  if (list) {
    var render = function () {
      var all = load(); var ids = Object.keys(all);
      list.innerHTML = '';
      if (!ids.length) {
        list.appendChild(make('p', 'practice-empty', 'Nothing to retry. Every multiple-choice question you answer wrong anywhere in the book is collected here, and leaves this list once you answer it correctly.'));
        return;
      }
      ids.forEach(function (id) {
        var item = all[id];
        var wrap = make('div', 'practice-item');
        wrap.appendChild(make('p', 'practice-from', 'From <a href="' + item.url + '">' + item.where.replace(/</g, '&lt;') + '</a>'));
        var holder = make('div', '', item.html);
        var q = holder.firstElementChild;
        if (!q) return;
        q.removeAttribute('id');
        wrap.appendChild(q);
        list.appendChild(wrap);
        enhance(q);
      });
    };
    render();
    // A saved question is a copy, so it would keep its old words after the book corrects it. Read each
    // chapter again and save the question as it stands now. Offline, or on file://, the copy stays.
    var pages = {}; var saved = load();
    if (window.fetch && location.protocol !== 'file:') Object.keys(saved).forEach(function (id) { pages[String(saved[id].url).split('#')[0]] = 1; });
    Object.keys(pages).forEach(function (page) {
      fetch(page).then(function (res) { return res.ok ? res.text() : ''; }).then(function (html) {
        var now = load(); var changed = false;
        $$('.mcq[data-qid]', new DOMParser().parseFromString(html, 'text/html')).forEach(function (q) {
          var item = now[q.getAttribute('data-qid')];
          if (!item) return;
          if (!q.id) q.id = 'q-' + q.getAttribute('data-qid');
          if (item.html !== q.outerHTML) { item.html = q.outerHTML; changed = true; }
        });
        if (!changed) return;
        save(now);
        // Once an answer has been given here, the new words wait for the next visit.
        if (!$('.mcq-opt[aria-pressed]', list)) render();
      }).catch(function () { /* the saved copy stays */ });
    });
    var clear = $('#practice-clear');
    if (clear) clear.addEventListener('click', function () { save({}); render(); countMissed(); });
  }
  countMissed();
})();
