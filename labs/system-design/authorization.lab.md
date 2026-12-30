---
title: Decide who may touch Ana's photos
minutes: 40
goal: Close a mass assignment hole, write a deny-by-default policy engine, and answer sharing questions by walking relationships.
---
Ana is signed in, and that settles nothing. Every operation on every photo needs a decision, and the bugs here are the quiet kind: honest users never notice a missing check.

## code | fields | Write only what may be written
see: levels

`update` saves every field the caller sends, so Ben can hand a photo to himself. Fix it. Return `null` if the caller does not own the photo. Otherwise return a copy of the photo with only `caption` and `album` changed, when the body has them. Everything else in the body is ignored.

```ts setup
type Photo = { id: string; ownerId: string; caption: string; album: string; legalHold: boolean };
```

```ts starter
function update(caller: string, photo: Photo, body: Record<string, unknown>): Photo | null {
  return { ...photo, ...body } as Photo;
}
```

```ts tests
const photo: Photo = { id: '871', ownerId: 'ana', caption: 'old', album: 'lisbon', legalHold: true };
test('the owner can change the caption and the album', () => {
  assert.deepEqual(update('ana', photo, { caption: 'Lisbon' }), { ...photo, caption: 'Lisbon' });
  assert.deepEqual(update('ana', photo, { album: 'porto' }), { ...photo, album: 'porto' });
});
test('somebody else gets nothing', () => {
  assert.equal(update('ben', photo, { caption: 'mine now' }), null);
});
test('the owner id cannot be set from the body', () => {
  assert.equal(update('ana', photo, { ownerId: 'ben' })?.ownerId, 'ana');
});
test('neither can a flag the form never showed', () => {
  assert.equal(update('ana', photo, { legalHold: false, id: '1' })?.legalHold, true);
  assert.equal(update('ana', photo, { id: '1' })?.id, '871');
});
test('the stored photo is left as it was: the result is a copy', () => {
  update('ana', photo, { caption: 'Porto' });
  assert.equal(photo.caption, 'old');
});
```

```ts solution
function update(caller: string, photo: Photo, body: Record<string, unknown>): Photo | null {
  if (photo.ownerId !== caller) return null;
  const next = { ...photo };
  if (typeof body.caption === 'string') next.caption = body.caption;
  if (typeof body.album === 'string') next.album = body.album;
  return next;
}
```

```ts wrong | Blocks the fields it thought of and lets the rest through
function update(caller: string, photo: Photo, body: Record<string, unknown>): Photo | null {
  if (photo.ownerId !== caller) return null;
  const { ownerId, ...rest } = body;
  return { ...photo, ...rest } as Photo;
}
```
```ts wrong | writes into the stored photo
function update(caller: string, photo: Photo, body: Record<string, unknown>): Photo | null {
  if (photo.ownerId !== caller) return null;
  const next = photo;
  if (typeof body.caption === 'string') next.caption = body.caption;
  if (typeof body.album === 'string') next.album = body.album;
  return next;
}
```
hint: Name the fields that may be written. Do not list the ones that may not.
why: A list of exceptions is out of date the day somebody adds a column. An explicit list of writable fields fails closed.

## code | policies | Deny by default, and forbid wins
see: abac

Write `decide(policies, request)`. A policy has an `effect` and a test `when`. The answer is `'allow'` only if at least one `permit` matches and **no** `forbid` matches. Then write the four rules in `policies`:

1. owners may do anything with their own photos
2. members of a group the album is shared with may view
3. support may view while the owner has an open case, from the office network
4. nobody may delete a photo under legal hold

```ts setup
type Request = {
  user: string; groups: string[]; action: 'view' | 'delete';
  photo: { owner: string; sharedWith: string[]; ownerHasOpenCase: boolean; legalHold: boolean };
  network: 'office' | 'home';
};
type Policy = { effect: 'permit' | 'forbid'; when: (r: Request) => boolean };
```

```ts starter
const policies: Policy[] = [
  { effect: 'permit', when: (r) => r.user === r.photo.owner },
];

function decide(rules: Policy[], request: Request): 'allow' | 'deny' {
  return 'allow';
}
```

```ts tests
const photo = { owner: 'ana', sharedWith: ['family'], ownerHasOpenCase: true, legalHold: false };
const ask = (over: Partial<Request>) => decide(policies, { user: 'ana', groups: [], action: 'view', photo, network: 'home', ...over });
test('the owner views and deletes', () => {
  assert.equal(ask({}), 'allow');
  assert.equal(ask({ action: 'delete' }), 'allow');
});
test('a stranger is denied without any rule saying so', () => {
  assert.equal(ask({ user: 'ben' }), 'deny');
  assert.equal(decide([], { user: 'ana', groups: [], action: 'view', photo, network: 'home' }), 'deny');
});
test('a family member may view but not delete', () => {
  assert.equal(ask({ user: 'chi', groups: ['family'] }), 'allow');
  assert.equal(ask({ user: 'chi', groups: ['family'], action: 'delete' }), 'deny');
});
test('support needs the role, the open case and the office network', () => {
  const dee = { user: 'dee', groups: ['support'], network: 'office' as const };
  assert.equal(ask(dee), 'allow');
  assert.equal(ask({ ...dee, network: 'home' }), 'deny');
  assert.equal(ask({ ...dee, photo: { ...photo, ownerHasOpenCase: false } }), 'deny');
  assert.equal(ask({ ...dee, action: 'delete' }), 'deny');
});
test('a legal hold beats the owner, in either order of the rules', () => {
  const held = { user: 'ana', groups: [], action: 'delete' as const, photo: { ...photo, legalHold: true }, network: 'home' as const };
  assert.equal(decide(policies, held), 'deny');
  assert.equal(decide([...policies].reverse(), held), 'deny');
  assert.equal(ask({ photo: { ...photo, legalHold: true } }), 'allow', 'the hold forbids deleting only');
});
test('the office network and an open case are not enough without the role', () => {
  assert.equal(ask({ user: 'ben', groups: ['sales'], network: 'office' }), 'deny');
});
```

```ts solution
const policies: Policy[] = [
  { effect: 'permit', when: (r) => r.user === r.photo.owner },
  { effect: 'permit', when: (r) => r.action === 'view' && r.groups.some((g) => r.photo.sharedWith.includes(g)) },
  { effect: 'permit', when: (r) => r.action === 'view' && r.groups.includes('support') && r.photo.ownerHasOpenCase && r.network === 'office' },
  { effect: 'forbid', when: (r) => r.action === 'delete' && r.photo.legalHold },
];

function decide(rules: Policy[], request: Request): 'allow' | 'deny' {
  const matching = rules.filter((p) => p.when(request));
  const forbidden = matching.some((p) => p.effect === 'forbid');
  return !forbidden && matching.some((p) => p.effect === 'permit') ? 'allow' : 'deny';
}
```

```ts wrong | Lets the first matching rule decide, so order matters
const policies: Policy[] = [
  { effect: 'permit', when: (r) => r.user === r.photo.owner },
  { effect: 'permit', when: (r) => r.action === 'view' && r.groups.some((g) => r.photo.sharedWith.includes(g)) },
  { effect: 'permit', when: (r) => r.action === 'view' && r.groups.includes('support') && r.photo.ownerHasOpenCase && r.network === 'office' },
  { effect: 'forbid', when: (r) => r.action === 'delete' && r.photo.legalHold },
];
function decide(rules: Policy[], request: Request): 'allow' | 'deny' {
  return rules.find((p) => p.when(request))?.effect === 'permit' ? 'allow' : 'deny';
}
```

hint: Collect the policies that match, then ask two questions of that list.
why: A guardrail written as a forbid stays in force whatever permits are added later by someone who never heard of it.

## code | relations | Walk the relationships
see: rebac

Write `check(tuples, user, relation, object)`. A fact's subject is a user, or `object#relation`, meaning everyone who has that relation to that object. One rule: the `owner` of an object is also a `viewer` of it, and so is every `viewer` of any `parent` of it. The data may contain cycles.

```ts setup
type Tuple = { object: string; relation: string; subject: string };
```

```ts starter
function check(tuples: Tuple[], user: string, relation: string, object: string): boolean {
  return tuples.some((t) => t.object === object && t.relation === relation && t.subject === user);
}
```

```ts tests
const t = (object: string, relation: string, subject: string): Tuple => ({ object, relation, subject });
const facts = [
  t('photo:871', 'owner', 'user:ana'), t('photo:871', 'parent', 'album:lisbon'),
  t('album:lisbon', 'viewer', 'group:family#member'), t('group:family', 'member', 'user:chi'),
];
test('the owner is a viewer', () => {
  assert.ok(check(facts, 'user:ana', 'viewer', 'photo:871'));
});
test('Chi gets there through the album and the group', () => {
  assert.ok(check(facts, 'user:chi', 'viewer', 'photo:871'));
  assert.ok(!check(facts, 'user:chi', 'owner', 'photo:871'));
});
test('the owner of the album sees the photos in it', () => {
  const owned = [...facts, t('album:lisbon', 'owner', 'user:dana')];
  assert.ok(check(owned, 'user:dana', 'viewer', 'photo:871'), 'an owner of the album is a viewer of it, and its viewers see its photos');
  assert.ok(!check(owned, 'user:dana', 'owner', 'photo:871'), 'owning the album does not make you the owner of the photo');
});
test('Ben has no path', () => {
  assert.ok(!check(facts, 'user:ben', 'viewer', 'photo:871'));
});
test('removing one fact removes the access', () => {
  assert.ok(!check(facts.filter((f) => f.relation !== 'member'), 'user:chi', 'viewer', 'photo:871'));
});
test('a parent of a parent counts, and a cycle does not hang', () => {
  const nested = [...facts, t('album:lisbon', 'parent', 'folder:trips'), t('folder:trips', 'viewer', 'user:eve'), t('folder:trips', 'parent', 'album:lisbon')];
  assert.ok(check(nested, 'user:eve', 'viewer', 'photo:871'));
  assert.ok(!check(nested, 'user:ben', 'viewer', 'photo:871'));
});
test('the rule is about viewers only, and about parents only', () => {
  const more = [...facts, t('group:family', 'owner', 'user:ana'), t('photo:871', 'copied_from', 'album:x'), t('album:x', 'viewer', 'user:zoe')];
  assert.ok(!check(more, 'user:ana', 'member', 'group:family'), 'owning a group does not make you a member');
  assert.ok(!check(more, 'user:zoe', 'viewer', 'photo:871'), 'only a parent passes its viewers on');
});
```

```ts solution
function check(tuples: Tuple[], user: string, relation: string, object: string): boolean {
  const seen = new Set<string>();
  const walk = (o: string, r: string): boolean => {
    if (seen.has(`${o}#${r}`)) return false;
    seen.add(`${o}#${r}`);
    for (const t of tuples.filter((x) => x.object === o)) {
      if (t.relation === r) {
        if (t.subject === user) return true;
        const [group, groupRelation] = t.subject.split('#');
        if (groupRelation && walk(group, groupRelation)) return true;
      }
      if (r === 'viewer' && t.relation === 'owner' && walk(o, 'owner')) return true;
      if (r === 'viewer' && t.relation === 'parent' && walk(t.subject, 'viewer')) return true;
    }
    return false;
  };
  return walk(object, relation);
}
```

```ts wrong | Follows groups but not parents, so nothing shared by album is visible
function check(tuples: Tuple[], user: string, relation: string, object: string): boolean {
  return tuples.some((t) => {
    if (t.object !== object || !(t.relation === relation || (relation === 'viewer' && t.relation === 'owner'))) return false;
    const [group, groupRelation] = t.subject.split('#');
    return t.subject === user || (!!groupRelation && check(tuples, user, groupRelation, group));
  });
}
```

```ts wrong | Forgets that the owner of a parent is one of its viewers
function check(tuples: Tuple[], user: string, relation: string, object: string): boolean {
  const seen = new Set<string>();
  const walk = (o: string, r: string): boolean => {
    if (seen.has(`${o}#${r}`)) return false;
    seen.add(`${o}#${r}`);
    return tuples.filter((x) => x.object === o).some((t) => {
      if (t.relation === r) {
        const [group, groupRelation] = t.subject.split('#');
        if (t.subject === user || (!!groupRelation && walk(group, groupRelation))) return true;
      }
      return r === 'viewer' && t.relation === 'parent' && walk(t.subject, 'viewer');
    });
  };
  return walk(object, relation) || (relation === 'viewer' && walk(object, 'owner'));
}
```

hint: Write one recursive function, and remember which `object#relation` pairs you have already visited.
why: Four small facts answer the question, and none mentions Chi and the photo together. The reverse question, everything Chi may see, has to walk the other way and is much harder.

## sort | where | Which model answers which question
see: models
Put each question with the model that answers it most naturally.


item: May this user delete the photo they are asking about, given who uploaded it? || Ownership in the query || The object is checked in the same step that loads it.
item: May anyone in moderation suspend an account? || Roles || A job implies a set of actions.
item: May support view this photo right now, from this network? || Attribute policy || The answer depends on circumstances.
item: May Chi see a photo in an album shared with a group they belong to? || Relationships || The answer is a path through stored facts.
item: May billing staff issue refunds? || Roles || What a kind of employee may do, not which object.
item: Is deleting blocked while the photo is under legal hold? || Attribute policy || A condition on a property of the resource.

hint: Ask whether the answer depends on the job, the object, the circumstances or a chain of sharing.
why: Real systems combine all four, adding each layer when its question appears and keeping the earlier ones.
