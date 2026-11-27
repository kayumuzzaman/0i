/* Chapter 26 lab: which WorkSphere features work with which Orbit scopes, what a stolen token could do,
   and which scopes are excessive. Fictional scopes; nothing leaves the browser.
   The markup carries the output for the default selection; this script recomputes it on every change. */
(function () {
  'use strict';
  var H = window.BOOK_HELPERS;
  if (!H) return;
  var SCOPES = [
    { key: 's_read', name: 'calendar.events.read', can: 'read every event on Dana’s calendars, including titles, attendees and locations' },
    { key: 's_write', name: 'calendar.events.write', can: 'create, change or delete events' },
    { key: 's_sharing', name: 'calendar.sharing.manage', can: 'share her calendars with any account, which keeps working after every token is revoked' },
    { key: 's_contacts', name: 'contacts.read', can: 'read her whole address book' }
  ];
  var FEATURES = [
    { key: 'f_meetings', needs: ['s_read'] },
    { key: 'f_deadlines', needs: ['s_write'] },
    { key: 'f_kickoff', needs: ['s_write'] }   // members' addresses come from WorkSphere, not from Orbit contacts
  ];
  function on(root, name) { var el = root.querySelector('[name="' + name + '"]'); return !!(el && el.checked); }
  function nameOf(key) { for (var i = 0; i < SCOPES.length; i++) if (SCOPES[i].key === key) return SCOPES[i].name; return key; }
  function list(items) {
    if (items.length < 2) return items.join('');
    return items.slice(0, -1).join(', ') + (items.length > 2 ? ',' : '') + ' and ' + items[items.length - 1];
  }
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="scope-explorer"]'), function (root) {
    H.bind(root, function () {
      var chosen = FEATURES.filter(function (f) { return on(root, f.key); });
      var granted = SCOPES.filter(function (s) { return on(root, s.key); });
      var needed = {};
      chosen.forEach(function (f) { f.needs.forEach(function (k) { needed[k] = true; }); });
      var working = chosen.filter(function (f) { return f.needs.every(function (k) { return on(root, k); }); });
      var missing = Object.keys(needed).filter(function (k) { return !on(root, k); }).map(nameOf);
      var excess = granted.filter(function (s) { return !needed[s.key]; }).map(function (s) { return s.name; });

      H.out(root, 'works', chosen.length ? working.length + ' of ' + chosen.length : 'no feature chosen');
      H.out(root, 'missing', missing.length ? missing.join(', ') : 'none');
      H.out(root, 'excess', excess.length ? excess.join(', ') : 'none');

      if (!granted.length) H.out(root, 'stolen', 'With no scope there is no token, and nothing to steal.');
      else {
        var sharing = on(root, 's_sharing');
        H.out(root, 'stolen', 'A stolen access token could ' + list(granted.map(function (s) { return s.can; })) +
          (sharing ? '. Because of calendar.sharing.manage, the damage can outlive the token.' : ', until it expires. With the refresh token, until the grant is revoked.'));
      }
      var v;
      if (!chosen.length) v = granted.length ? 'No feature needs these scopes. Request nothing until a user turns a feature on.' : 'Choose a feature to see what it needs.';
      else if (missing.length) v = 'Missing: ' + missing.join(', ') + '. Orbit will refuse the calls these features make. ' +
        (excess.length ? 'Meanwhile ' + excess.join(', ') + (excess.length > 1 ? ' are' : ' is') + ' requested and unused.' : '');
      else if (excess.length) v = 'Excessive: ' + excess.join(', ') + '. No feature you selected uses ' + (excess.length > 1 ? 'them' : 'it') +
        '. Ask for ' + (excess.length > 1 ? 'them' : 'it') + ' later, through the same consent flow, when Dana turns on a feature that needs ' + (excess.length > 1 ? 'them' : 'it') + '.';
      else v = 'Minimal: every requested scope is used by a selected feature, and every feature has what it needs.';
      H.out(root, 'verdict', v.trim());
    });
  });
})();
