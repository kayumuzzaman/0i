/* Chapter 9: a policy playground and a role-explosion calculator, over fictional WorkSphere data.
   Nothing is sent anywhere and nothing is stored: every decision is computed in this page.
   The markup carries the outputs for the default inputs; this script recomputes them on every change. */
(function () {
  'use strict';

  // ------------------------------------------------------------ fictional data
  var PEOPLE = {
    dana: { name: 'Dana', roles: { sn: 'admin', acme: 'member' } },
    priya: { name: 'Priya', roles: { acme: 'admin' } },
    omar: { name: 'Omar', roles: { sn: 'guest' } },
    eve: { name: 'Eve', roles: {} }
  };
  var WS = { sn: 'studio_north', acme: 'acme' };
  var PROJECTS = {
    p_31: { ws: 'sn', owner: 'dana', visibility: 'workspace', grants: { omar: 'viewer' } },
    p_27: { ws: 'sn', owner: 'dana', visibility: 'workspace', grants: {} },
    p_12: { ws: 'acme', owner: 'priya', visibility: 'private', grants: {} },
    p_14: { ws: 'acme', owner: 'dana', visibility: 'workspace', grants: {} }
  };
  var RELATION_ACTIONS = { owner: ['read', 'edit', 'share', 'delete'], editor: ['read', 'edit'], viewer: ['read'] };

  // ------------------------------------------------------------ WorkSphere's policy, as attribute rules (ABAC)
  function abac(who, action, pid, mfaFresh) {
    var p = PROJECTS[pid], s = PEOPLE[who], role = s.roles[p.ws] || null, t = [];
    t.push('A1 tenant: ' + (role ? s.name + ' is ' + role + ' in ' + WS[p.ws] : s.name + ' has no membership in ' + WS[p.ws]));
    if (!role) return { allow: false, by: 'rule A1: not in tenant', trace: t };
    if (action === 'export') {
      var adm = role === 'owner' || role === 'admin';
      t.push('A3 export: role ' + role + (adm ? ' is admin-level' : ' is not admin-level') + ', MFA ' + (mfaFresh ? 'within 15 min' : 'older than 15 min'));
      return adm && mfaFresh ? { allow: true, by: 'rule A3: admin, fresh MFA', trace: t } : { allow: false, by: 'rule A3 not met', trace: t };
    }
    if (role === 'owner' || role === 'admin') { t.push('A2 workspace admin: role ' + role + ' covers every project'); return { allow: true, by: 'rule A2: workspace admin', trace: t }; }
    t.push('A2 workspace admin: no (role ' + role + ')');
    if (p.owner === who) { t.push('A4 owner: resource.ownerId equals subject'); return { allow: true, by: 'rule A4: owner', trace: t }; }
    t.push('A4 owner: no (owner is ' + PEOPLE[p.owner].name + ')');
    if (role === 'member' && p.visibility === 'workspace' && action === 'read') { t.push('A5 member and visibility = workspace: read allowed'); return { allow: true, by: 'rule A5: member, visible', trace: t }; }
    t.push('A5 member and workspace-visible: ' + (role === 'member' ? 'visibility is ' + p.visibility + (action !== 'read' ? ', and A5 covers read only' : '') : 'role is ' + role));
    var g = p.grants[who];
    if (g && RELATION_ACTIONS[g].indexOf(action) > -1) { t.push('A6 sharedWith: subject is ' + g); return { allow: true, by: 'rule A6: sharedWith ' + g, trace: t }; }
    t.push('A6 sharedWith: ' + (g ? s.name + ' is ' + g + ', which does not allow ' + action : 'subject not in resource.sharedWith'));
    t.push('No rule allows: deny by default');
    return { allow: false, by: 'no rule allows', trace: t };
  }

  // ------------------------------------------------------------ RBAC: workspace roles plus one role per project relation
  function rbac(who, action, pid) {
    var p = PROJECTS[pid], s = PEOPLE[who], wr = s.roles[p.ws] || null, t = [];
    var held = [];
    if (wr) held.push(WS[p.ws] + ':' + wr);
    if (p.owner === who) held.push(pid + ':owner');
    if (p.grants[who]) held.push(pid + ':' + p.grants[who]);
    t.push('Roles ' + s.name + ' holds that mention ' + pid + ' or ' + WS[p.ws] + ': ' + (held.length ? held.join(', ') : 'none'));
    if (wr === 'owner' || wr === 'admin') { t.push(WS[p.ws] + ':' + wr + ' grants every project permission, export included'); return { allow: true, by: 'role ' + wr, trace: t }; }
    if (wr === 'member' && action === 'read') { t.push(WS[p.ws] + ':member grants read on every project in the workspace; roles cannot see visibility'); return { allow: true, by: 'role member', trace: t }; }
    if (wr) t.push(WS[p.ws] + ':' + wr + (wr === 'guest' ? ' grants nothing' : ' does not grant ' + action));
    var rel = p.owner === who ? 'owner' : p.grants[who];
    if (rel && RELATION_ACTIONS[rel].indexOf(action) > -1) { t.push(pid + ':' + rel + ' grants ' + action); return { allow: true, by: 'role ' + pid + ':' + rel, trace: t }; }
    if (rel) t.push(pid + ':' + rel + ' does not grant ' + action);
    t.push('No role grants ' + action + ': deny');
    return { allow: false, by: 'no role grants it', trace: t };
  }

  // ------------------------------------------------------------ ReBAC: tuples and rewrite rules, checked by walking them
  var TUPLES = [];
  Object.keys(PEOPLE).forEach(function (u) { var r = PEOPLE[u].roles; Object.keys(r).forEach(function (w) { TUPLES.push(['workspace:' + WS[w], r[w], 'user:' + u]); }); });
  Object.keys(PROJECTS).forEach(function (id) {
    var p = PROJECTS[id];
    TUPLES.push(['project:' + id, 'parent', 'workspace:' + WS[p.ws]]);
    TUPLES.push(['project:' + id, 'owner', 'user:' + p.owner]);
    Object.keys(p.grants).forEach(function (u) { TUPLES.push(['project:' + id, p.grants[u], 'user:' + u]); });
    if (p.visibility === 'workspace') TUPLES.push(['project:' + id, 'viewer', 'workspace:' + WS[p.ws] + '#member']);
  });
  function direct(obj, rel) { return TUPLES.filter(function (x) { return x[0] === obj && x[1] === rel; }).map(function (x) { return x[2]; }); }
  // Rewrite rules. workspace: member includes admin, admin includes owner. project: editor includes owner and
  // the parent workspace's admins; viewer includes editor; manage (share, delete) is owner or parent admin;
  // export is parent admin only.
  var REWRITE = {
    workspace: { owner: [], admin: ['owner'], member: ['admin'], guest: [] },
    project: { owner: [], editor: ['owner', '>admin'], viewer: ['editor'], manage: ['owner', '>admin'], export: ['>admin'] }
  };
  var tried = [];
  function check(obj, rel, user, path, depth) {
    if (depth > 8) return null;
    var type = obj.split(':')[0];
    var ds = direct(obj, rel);
    for (var i = 0; i < ds.length; i++) {
      var subj = ds[i];
      var seen = obj + '#' + rel + '@' + subj;
      if (tried.length < 12 && tried.indexOf(seen) < 0) tried.push(seen);
      if (subj === user) return path.concat([obj + '#' + rel + '@' + subj]);
      if (subj.indexOf('#') > -1) {
        var parts = subj.split('#');
        var found = check(parts[0], parts[1], user, path.concat([obj + '#' + rel + '@' + subj]), depth + 1);
        if (found) return found;
      }
    }
    var more = (REWRITE[type] || {})[rel] || [];
    for (var j = 0; j < more.length; j++) {
      var m = more[j];
      if (m.charAt(0) === '>') {
        var parents = direct(obj, 'parent');
        for (var k = 0; k < parents.length; k++) {
          var f = check(parents[k], m.slice(1), user, path.concat([obj + '#parent@' + parents[k]]), depth + 1);
          if (f) return f;
        }
      } else {
        var g = check(obj, m, user, path.concat([obj + '#' + rel + ' includes ' + m]), depth + 1);
        if (g) return g;
      }
    }
    return null;
  }
  var NEEDS = { read: 'viewer', edit: 'editor', share: 'manage', delete: 'manage', export: 'export' };
  function rebac(who, action, pid) {
    var rel = NEEDS[action], obj = 'project:' + pid, user = 'user:' + who, t = [];
    t.push('Check ' + obj + '#' + rel + '@' + user + (action === 'export' ? ' (MFA age is not a relationship, so it is not checked here)' : ''));
    tried = [];
    var path = check(obj, rel, user, [], 0);
    if (!path) tried.forEach(function (x) { t.push('tried ' + x + ': not ' + user); });
    if (path) { path.forEach(function (x) { t.push('follow ' + x); }); return { allow: true, by: path.length === 1 ? 'direct tuple' : 'path of ' + path.length + ' hops', trace: t }; }
    t.push('No path from ' + obj + '#' + rel + ' reaches ' + user + ': deny');
    return { allow: false, by: 'no path', trace: t };
  }

  function evaluate(model, who, action, pid, mfaFresh) {
    var r = model === 'rbac' ? rbac(who, action, pid) : model === 'rebac' ? rebac(who, action, pid) : abac(who, action, pid, mfaFresh);
    var ref = abac(who, action, pid, mfaFresh);
    var verdict;
    if (r.allow === ref.allow) verdict = 'This model agrees with WorkSphere’s policy for this request.';
    else if (model === 'rbac') verdict = 'This model disagrees with WorkSphere’s policy. ' + (ref.allow ? 'It refuses something the rules allow.' : 'Roles cannot see ' + (action === 'export' ? 'how recently the user authenticated' : 'that ' + pid + ' is private') + ' unless a role is created for that case, which is how role explosion starts.');
    else verdict = 'This model disagrees with WorkSphere’s policy: MFA freshness is an attribute of the session, not a relationship, so pure ReBAC cannot express it. WorkSphere checks it in code next to the relationship check.';
    return { r: r, ref: ref, verdict: verdict };
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = { evaluate: evaluate, TUPLES: TUPLES }; return; }

  // This file is loaded before book.js (both deferred), so wait until every deferred script has run.
  if (document.readyState === 'loading' || !window.BOOK_HELPERS) document.addEventListener('DOMContentLoaded', start);
  else start();
  function start() {
  var H = window.BOOK_HELPERS;
  if (!H) return;
  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="policy-lab"]'), function (root) {
    function sel(name) { var el = root.querySelector('[name="' + name + '"]'); return el ? el.value : ''; }
    H.bind(root, function () {
      var res = evaluate(sel('model'), sel('who'), sel('action'), sel('project'), sel('mfa') === 'fresh');
      H.out(root, 'decision', res.r.allow ? 'Allow' : 'Deny');
      H.out(root, 'by', res.r.by);
      H.out(root, 'expected', res.ref.allow ? 'Allow' : 'Deny');
      H.out(root, 'verdict', res.verdict);
      var list = root.querySelector('[data-out="trace"]');
      if (list) {
        list.textContent = '';
        res.r.trace.forEach(function (line) { var li = document.createElement('li'); li.textContent = line; list.appendChild(li); });
      }
    });
  });

  Array.prototype.forEach.call(document.querySelectorAll('.widget[data-widget="role-explosion"]'), function (root) {
    H.bind(root, function () {
      var w = H.val(root, 'workspaces'), p = H.val(root, 'projects'), r = H.val(root, 'relations'), c = H.val(root, 'variants');
      if (!(w >= 1 && p >= 1 && r >= 1 && c >= 1 && w <= 1e6 && p <= 1e5 && r <= 20 && c <= 64)) {
        H.out(root, 'roles', 'n/a'); H.out(root, 'defs', 'n/a'); H.out(root, 'tuples', 'n/a');
        H.out(root, 'verdict', 'Enter between 1 and a million workspaces, up to 100,000 projects each, up to 20 relations and up to 64 variants.');
        return;
      }
      var roles = w * 4 * c + w * p * r * c;
      H.out(root, 'roles', H.compact(roles));
      H.out(root, 'defs', String(4 + r));
      H.out(root, 'tuples', 'one per grant');
      H.out(root, 'verdict', 'If a role has to say which project it covers' + (c > 1 ? ' and which of ' + c + ' conditions applies' : '') + ', WorkSphere would need ' + H.compact(roles) + ' role definitions: ' + H.compact(w * 4 * c) + ' workspace roles and ' + H.compact(w * p * r * c) + ' project roles, each to create, name, review and delete when its project goes. With relationships, there are ' + (4 + r) + ' definitions in code and one row per actual grant' + (c > 1 ? ', and the conditions become attribute checks instead of role variants' : '') + '.');
    });
  });
  }
})();
