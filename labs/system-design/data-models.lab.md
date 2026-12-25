---
title: Store the photo app in four models
minutes: 45
goal: Hit the limit that each data model is known for, and shape the data so that you stay clear of it.
---
A database that is right for one question is wrong for the next. In this lab you store parts of the photo app in a document store, a wide-column store and a graph, and size a report for a row store and a column store. Each small database given here enforces the rule that the real one has, so a poor shape fails here and not in production.

## code | embed | Keep a popular photo readable
see: document

The photo page shows the caption, the newest 20 comments and the number of comments. It should need **one read**. Photo 871 is about to get 5,000 comments, and this small store refuses a document over 16 KB, the way MongoDB refuses one over 16 MB.

Finish `addComment(db, photoId, comment)`:

- the photo document holds the 20 newest comments in `recent`, newest first, and the total in `commentCount`
- every comment is also kept as its own document in `db.comments`, with the photo's ID in `photoId`

`get` returns a copy, so a change counts only after `put`.

```ts setup
interface Comment { _id: number; by: string; body: string }
interface PhotoDoc { _id: number; caption: string; owner: { id: number; username: string }; recent: Comment[]; commentCount: number }

class Collection<Doc extends { _id: number }> {
  private docs = new Map<number, string>();
  put(doc: Doc) {
    const text = JSON.stringify(doc);
    if (text.length > 16384) throw new Error(`document ${doc._id} is larger than 16 KB, so the store refuses it`);
    this.docs.set(doc._id, text);
  }
  get(id: number): Doc {
    const text = this.docs.get(id);
    if (!text) throw new Error(`there is no document ${id}`);
    return JSON.parse(text);
  }
  all(): Doc[] { return [...this.docs.values()].map((t) => JSON.parse(t)); }
}
class Db {
  photos = new Collection<PhotoDoc>();
  comments = new Collection<Comment & { photoId: number }>();
}
```

```ts starter
function addComment(db: Db, photoId: number, comment: Comment): void {
  const photo = db.photos.get(photoId);
  photo.recent.unshift(comment);
  photo.commentCount += 1;
  db.photos.put(photo);
}
```

```ts tests
function withComments(count: number): Db {
  const db = new Db();
  for (const id of [871, 872]) db.photos.put({ _id: id, caption: 'Sunset', owner: { id: 42, username: 'ana' }, recent: [], commentCount: 0 });
  for (let i = 1; i <= count; i += 1) addComment(db, 871, { _id: i, by: 'ben', body: `Great shot number ${i}` });
  return db;
}
test('two comments are shown newest first', () => {
  const photo = withComments(2).photos.get(871);
  assert.deepEqual(photo.recent.map((c) => c._id), [2, 1]);
  assert.equal(photo.commentCount, 2);
});
test('5,000 comments fit, and one read still shows the page', () => {
  const photo = withComments(5000).photos.get(871);
  assert.deepEqual(photo.recent.map((c) => c._id), Array.from({ length: 20 }, (_, i) => 5000 - i));
  assert.equal(photo.commentCount, 5000, 'the total counts all comments, not only the embedded ones');
});
test('no comment is lost, and each one knows its photo', () => {
  const comments = withComments(100).comments.all();
  assert.equal(comments.length, 100, 'comments kept as their own documents');
  assert.ok(comments.every((c) => c.photoId === 871), 'each comment document needs photoId, or nobody can find the older ones');
});
test('another photo is not touched', () => {
  const db = withComments(3);
  assert.equal(db.photos.get(872).commentCount, 0);
  addComment(db, 872, { _id: 4, by: 'chi', body: 'Nice' });
  assert.equal(db.photos.get(872).commentCount, 1, 'the total of photo 872 counts its own comments, not all comments in the store');
});
```

```ts solution
function addComment(db: Db, photoId: number, comment: Comment): void {
  db.comments.put({ ...comment, photoId });
  const photo = db.photos.get(photoId);
  photo.recent = [comment, ...photo.recent].slice(0, 20);
  photo.commentCount += 1;
  db.photos.put(photo);
}
```

```ts wrong | Cuts the list to 20 and throws the older comments away
function addComment(db: Db, photoId: number, comment: Comment): void {
  const photo = db.photos.get(photoId);
  photo.recent = [comment, ...photo.recent].slice(0, 20);
  photo.commentCount += 1;
  db.photos.put(photo);
}
```

```ts wrong | Moves the comments out completely, so the page needs a second query
function addComment(db: Db, photoId: number, comment: Comment): void {
  db.comments.put({ ...comment, photoId });
  const photo = db.photos.get(photoId);
  photo.commentCount += 1;
  db.photos.put(photo);
}
```

```ts wrong | Counts every comment in the store
function addComment(db: Db, photoId: number, comment: Comment): void {
  db.comments.put({ ...comment, photoId });
  const p = db.photos.get(photoId); p.recent = [comment, ...p.recent].slice(0, 20); p.commentCount = db.comments.all().length; db.photos.put(p);
}
```

hint: Write the comment document first, then change the photo document.
hint: `[comment, ...photo.recent].slice(0, 20)` puts the new one in front and keeps the list short.
why: Embed what is read with its parent **and** is limited in size. The first 20 comments are, the full list is not. The price is a second copy of 20 comments, so deleting a comment must now happen in two places.

## code | wide-column | Design tables for two questions
see: wide-column

The app gets a chat. You need to answer two questions: the last messages in a channel, and everything one author wrote. The given `Table` behaves like a wide-column store:

- `new Table(partitionKey, clusteringKey)` takes two lists of column names. Rows in a partition are kept sorted by the clustering key.
- `insert` replaces the row that has the same partition key and clustering key. It does not warn you.
- `read(partition, limit)` returns rows newest first. It needs a value for **every** partition column and refuses anything else.
- A partition that passes 1,000 rows is a hot spot, and the store gives up.

Finish `History`. A busy channel gets a few hundred messages a month. Two people can send a message in the same millisecond, and the `id` of a later message is always higher.

```ts setup
interface Message { id: number; channel: number; author: string; month: string; sentAt: number; body: string }
type Column = keyof Message;

class Table {
  private partitions = new Map<string, Map<string, Message>>();
  constructor(private partitionKey: Column[], private clusteringKey: Column[]) {}
  private name(row: Partial<Message>) {
    const missing = this.partitionKey.filter((c) => row[c] === undefined);
    if (missing.length || !this.partitionKey.length) throw new Error(`no value for ${missing.join(', ') || 'any partition column'}: this query would have to ask every machine`);
    return JSON.stringify(this.partitionKey.map((c) => row[c]));
  }
  insert(row: Message) {
    const name = this.name(row);
    const rows = this.partitions.get(name) ?? new Map<string, Message>();
    rows.set(JSON.stringify(this.clusteringKey.map((c) => row[c])), { ...row });
    if (rows.size > 1000) throw new Error(`the partition ${name} has passed 1,000 rows and is now a hot spot`);
    this.partitions.set(name, rows);
  }
  read(partition: Partial<Message>, limit = Infinity): Message[] {
    const extra = Object.keys(partition).filter((c) => !this.partitionKey.includes(c as Column));
    if (extra.length) throw new Error(`${extra.join(', ')} is not in the partition key, so the store cannot look it up`);
    const rows = [...(this.partitions.get(this.name(partition)) ?? new Map<string, Message>()).values()];
    rows.sort((a, b) => { for (const c of this.clusteringKey) { if (a[c] !== b[c]) return a[c] < b[c] ? 1 : -1; } return 0; });
    return rows.slice(0, limit);
  }
}
```

```ts starter
class History {
  private byChannel = new Table(['channel'], ['sentAt']);

  save(m: Message): void {
    this.byChannel.insert(m);
  }

  /** The newest messages of a channel in one month. */
  last(channel: number, month: string, limit: number): Message[] {
    return this.byChannel.read({ channel }, limit);
  }

  /** Everything one author wrote in one month, in any channel, newest first. */
  writtenBy(author: string, month: string): Message[] {
    return this.byChannel.read({ author });
  }
}
```

```ts tests
const MONTHS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
function chat() {
  const history = new History();
  const sent: Message[] = [];
  for (let i = 0; i < 3000; i += 1) {
    // Every tenth message has the same time as the one before it.
    const m: Message = { id: i + 1, channel: i % 6 === 0 ? 9 : 7, author: i % 2 ? 'Ana' : 'Ben', month: MONTHS[Math.floor(i / 500)], sentAt: 1000 * (i % 10 === 9 ? i - 1 : i), body: `message ${i}` };
    history.save(m);
    sent.push(m);
  }
  return { history, sent };
}
const newest = (list: Message[]) => list.map((m) => m.id).sort((a, b) => b - a);

test('the last 50 messages in channel 7 come newest first', () => {
  const { history, sent } = chat();
  const expected = newest(sent.filter((m) => m.channel === 7 && m.month === '2026-12')).slice(0, 50);
  assert.deepEqual(history.last(7, '2026-12', 50).map((m) => m.id), expected);
});
test('two messages in the same millisecond are both kept', () => {
  const { history, sent } = chat();
  const expected = sent.filter((m) => m.channel === 7 && m.month === '2026-08').length;
  assert.equal(history.last(7, '2026-08', 1000).length, expected, 'messages of channel 7 in August: an insert with an existing key replaces the old row');
});
test('everything Ana wrote in a month, from all channels', () => {
  const { history, sent } = chat();
  assert.deepEqual(history.writtenBy('Ana', '2026-09').map((m) => m.id), newest(sent.filter((m) => m.author === 'Ana' && m.month === '2026-09')));
  assert.deepEqual(history.writtenBy('Ben', '2026-09').map((m) => m.id), newest(sent.filter((m) => m.author === 'Ben' && m.month === '2026-09')), 'Ben writes in channels 7 and 9, and wants one list, newest first');
});
test('a message sent to two channels in the same millisecond is two messages', () => {
  const history = new History();
  for (const [id, channel] of [[1, 7], [2, 9]]) history.save({ id, channel, author: 'Ana', month: '2026-07', sentAt: 5, body: 'hello all' });
  assert.deepEqual(history.writtenBy('Ana', '2026-07').map((m) => m.id), [2, 1]);
});
test('a month without messages is an empty list', () => {
  assert.deepEqual(chat().history.last(7, '2025-01', 50), []);
});
```

```ts solution
class History {
  private byChannel = new Table(['channel', 'month'], ['sentAt', 'id']);
  private byAuthor = new Table(['author', 'month'], ['sentAt', 'id']);

  save(m: Message): void {
    this.byChannel.insert(m);
    this.byAuthor.insert(m);
  }

  last(channel: number, month: string, limit: number): Message[] {
    return this.byChannel.read({ channel, month }, limit);
  }

  writtenBy(author: string, month: string): Message[] {
    return this.byAuthor.read({ author, month });
  }
}
```

```ts wrong | Sorts by time alone, so messages in the same millisecond overwrite each other
class History {
  private byChannel = new Table(['channel', 'month'], ['sentAt']);
  private byAuthor = new Table(['author', 'month'], ['sentAt']);
  save(m: Message): void { this.byChannel.insert(m); this.byAuthor.insert(m); }
  last(channel: number, month: string, limit: number): Message[] { return this.byChannel.read({ channel, month }, limit); }
  writtenBy(author: string, month: string): Message[] { return this.byAuthor.read({ author, month }); }
}
```

```ts wrong | Leaves the month out of the partition key, so a busy channel becomes a hot spot
class History {
  private byChannel = new Table(['channel'], ['sentAt', 'id']);
  private byAuthor = new Table(['author', 'month'], ['sentAt', 'id']);
  save(m: Message): void { this.byChannel.insert(m); this.byAuthor.insert(m); }
  last(channel: number, month: string, limit: number): Message[] { return this.byChannel.read({ channel }).filter((m) => m.month === month).slice(0, limit); }
  writtenBy(author: string, month: string): Message[] { return this.byAuthor.read({ author, month }); }
}
```

```ts wrong | Forgets the id in the clustering key of the second table
class History {
  private byChannel = new Table(['channel', 'month'], ['sentAt', 'id']);
  private byAuthor = new Table(['author', 'month'], ['sentAt']);
  save(m: Message): void { this.byChannel.insert(m); this.byAuthor.insert(m); }
  last(channel: number, month: string, limit: number): Message[] { return this.byChannel.read({ channel, month }, limit); }
  writtenBy(author: string, month: string): Message[] { return this.byAuthor.read({ author, month }); }
}
```

```ts wrong | Sorts an author's messages by channel first
class History {
  private byChannel = new Table(['channel', 'month'], ['sentAt', 'id']);
  private byAuthor = new Table(['author', 'month'], ['channel', 'sentAt', 'id']);
  save(m: Message): void { this.byChannel.insert(m); this.byAuthor.insert(m); }
  last(channel: number, month: string, limit: number): Message[] { return this.byChannel.read({ channel, month }, limit); }
  writtenBy(author: string, month: string): Message[] { return this.byAuthor.read({ author, month }); }
}
```

hint: One table answers one question. The second question needs a second table that holds the same messages, and `save` writes to both.
hint: Put everything you know when you ask into the partition key. You always know the month.
hint: The clustering key has to order the rows and also make each one unique.
why: You now store every message twice, and nothing but your own code keeps the two tables in agreement. That is the bargain of this model: writes are cheap, so you spend writes to make each read a single run of neighboring rows.

## number | columns | Size a revenue report
see: oltp-olap

The orders table has 1 billion rows and 50 columns of 8 bytes each. A report adds up one column. The disk delivers 2 GB per second. Take 1 GB as a billion bytes.

field: Data read from a row store || 400 || 1% || GB
field: Data read from a column store || 8 || 1% || GB
field: Time in the column store, if the column compresses to a quarter || 1 || 1% || s

hint: A row store reads whole rows, even when the query needs 8 bytes of each.
hint: A quarter of 8 GB is 2 GB.
why: The row store needs 200 seconds and pushes the application's own data out of memory while it reads. The column store answers in one. That gap is the reason to copy orders into a second system for reports.

## code | chain | Follow a chain of unknown length
see: graph

"Who do the people I follow follow?" is two joins. "What is the shortest chain of follows from Ana to Chi?" has no fixed number of joins, and it is where a graph database earns its place.

Write `chain(follows, from, to)`. `follows(user)` returns the names a user follows. Return the shortest chain as a list of names that starts with `from` and ends with `to`, or `null` if there is none. Follows only count in one direction. A chain from someone to themselves is just their own name.

Every call of `follows` is a read from the database, so ask about each person **at most once**.

```ts starter
function chain(follows: (user: string) => string[], from: string, to: string): string[] | null {
  // Two joins: works for people who are at most two hops away.
  if (follows(from).includes(to)) return [from, to];
  for (const friend of follows(from)) if (follows(friend).includes(to)) return [from, friend, to];
  return null;
}
```

```ts tests
const graph: Record<string, string[]> = {
  Ana: ['Ben', 'Dina'], Ben: ['Ana', 'Emil'], Dina: ['Emil', 'Farah'], Emil: ['Gita'], Farah: ['Hao'], Gita: ['Farah', 'Ana'], Hao: ['Chi'], Chi: [], Zoe: ['Ana'],
};
const from = (g: Record<string, string[]>) => (user: string) => g[user] ?? [];

test('Ana reaches Chi in four hops, although a longer way comes first', () => {
  assert.deepEqual(chain(from(graph), 'Ana', 'Chi'), ['Ana', 'Dina', 'Farah', 'Hao', 'Chi']);
});
test('one hop, and none at all', () => {
  assert.deepEqual(chain(from(graph), 'Ana', 'Ben'), ['Ana', 'Ben']);
  assert.deepEqual(chain(from(graph), 'Ana', 'Ana'), ['Ana']);
});
test('no chain gives null, even when people follow each other in circles', () => {
  assert.equal(chain(from(graph), 'Ana', 'Zoe'), null, 'Zoe follows Ana, and nobody follows Zoe');
});
test('with 5,000 people, nobody is looked up twice', () => {
  const asked = new Map<string, number>();
  const big = (user: string) => {
    asked.set(user, (asked.get(user) ?? 0) + 1);
    if (asked.get(user)! > 1) throw new Error(`${user} was looked up a second time`);
    const n = Number(user);
    return [2 * n, 2 * n + 1, n + 1].filter((x) => x <= 5000).map(String);
  };
  const found = chain(big, '1', '4999');
  assert.ok(found, 'there is a chain from 1 to 4999');
  assert.equal(found!.length - 1, 12, 'hops from 1 to 4999');
});
```

```ts solution
function chain(follows: (user: string) => string[], from: string, to: string): string[] | null {
  const cameFrom = new Map<string, string | null>([[from, null]]);
  const queue = [from];
  for (const user of queue) {
    if (user === to) {
      const names: string[] = [];
      for (let at: string | null = to; at !== null; at = cameFrom.get(at) ?? null) names.unshift(at);
      return names;
    }
    for (const next of follows(user)) {
      if (cameFrom.has(next)) continue;
      cameFrom.set(next, user);
      queue.push(next);
    }
  }
  return null;
}
```

```ts wrong | Follows the first path it finds to the end, which is not the shortest
function chain(follows: (user: string) => string[], from: string, to: string): string[] | null {
  const seen = new Set<string>();
  const walk = (user: string): string[] | null => {
    if (user === to) return [user];
    seen.add(user);
    for (const next of follows(user)) {
      if (seen.has(next)) continue;
      const rest = walk(next);
      if (rest) return [user, ...rest];
    }
    return null;
  };
  return walk(from);
}
```

hint: Look at everyone one hop away, then everyone two hops away, and so on. The first time you meet `to`, the chain is the shortest.
hint: A queue does this for you. For each person you add, remember who led you there, and walk back at the end.
why: Your function touched only the people near Ana, however large the whole network is. In SQL each extra hop is another join over the follows table, or a recursive query. For one or two hops that is fine, which is why most products with followers never need a graph database.
