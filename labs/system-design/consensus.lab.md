---
title: Keep a cluster from deciding twice
minutes: 45
goal: Write Raft's voting rule and its commit rule, work out what a group size and a distance cost you, and make storage refuse a leader that was replaced.
---
You should never write a consensus algorithm for production. Writing its two smallest rules once is the quickest way to see why it is safe, and why a cluster of three waits for one machine and not for two.

Each rule below is a few lines long. The mistakes in them lose data that somebody was told had been saved.

## number | sizes | Size the group and count the wait
see: cost

A leader counts itself. It may confirm a write when a majority, including itself, has stored the entry.

Group 1 has three members. The round trip from the leader to the other two takes 75 ms and 190 ms. Group 2 has five members, and the round trips from its leader take 2, 68, 80 and 210 ms. Ignore the disks.

field: Group 1: wait before a write is confirmed || 75 || 0 || ms
field: Group 2: wait before a write is confirmed || 68 || 0 || ms
field: Failures that a group of 6 survives || 2 || 0 || members
field: Members needed to survive one failure while another is down for maintenance || 5 || 0 || members

hint: In a group of three, a majority is two: the leader and one other. Which one answers first?
hint: In a group of five, the leader needs two answers. The wait is the time of the second one.
hint: A majority of 6 is 4.
why: Group 2 has more members and is still quicker, because distance to the majority is what counts. The member at 210 ms costs nothing on an ordinary write. It becomes expensive on the day a nearer member fails and the majority has to reach further.

## code | vote | Decide who gets your vote
see: election

A server receives a request for its vote. Write `onVoteRequest(me, request)`, which updates `me` and returns whether the vote is granted. The rules, in this order:

- A request with a lower term than mine is refused.
- If the term is higher than mine, I adopt it, and my vote in this new term is still free.
- I vote at most once per term. If the same candidate asks again in the same term, the answer is yes again, because my first reply may have been lost.
- The candidate's log must be at least as complete as mine. The log whose last entry has the higher term is more complete. If the last terms are equal, the longer log is.

A refused request can still raise my term.

```ts setup
interface Server { term: number; votedFor: string | null; lastTerm: number; lastIndex: number }
interface VoteRequest { term: number; candidate: string; lastTerm: number; lastIndex: number }
```

```ts starter
function onVoteRequest(me: Server, request: VoteRequest): boolean {
  if (me.votedFor !== null) return false;
  me.votedFor = request.candidate;
  return true;
}
```

```ts tests
const server = (over: Partial<Server> = {}): Server => ({ term: 3, votedFor: null, lastTerm: 3, lastIndex: 7, ...over });
const ask = (over: Partial<VoteRequest> = {}): VoteRequest => ({ term: 4, candidate: 's2', lastTerm: 3, lastIndex: 7, ...over });
test('a candidate with an equal log and a newer term gets the vote', () => {
  const me = server();
  assert.equal(onVoteRequest(me, ask()), true);
  assert.equal(me.term, 4, 'my term');
  assert.equal(me.votedFor, 's2');
});
test('a request from an older term is refused and changes nothing', () => {
  const me = server({ term: 5 });
  assert.equal(onVoteRequest(me, ask({ term: 4 })), false);
  assert.deepEqual(me, server({ term: 5 }));
});
test('two candidates in one term cannot both have my vote', () => {
  const me = server();
  assert.equal(onVoteRequest(me, ask({ candidate: 's2' })), true);
  assert.equal(onVoteRequest(me, ask({ candidate: 's3' })), false, 'the second candidate of term 4');
  assert.equal(onVoteRequest(me, ask({ candidate: 's2' })), true, 's2 asks again because the first reply was lost');
});
test('a vote in an old term does not block a new term', () => {
  const me = server({ votedFor: 's1' });
  assert.equal(onVoteRequest(me, ask({ term: 4, candidate: 's3' })), true);
  assert.equal(me.votedFor, 's3');
});
test('a candidate that misses entries is refused, and its term is still adopted', () => {
  const me = server({ votedFor: 's1' });
  assert.equal(onVoteRequest(me, ask({ term: 9, lastIndex: 6 })), false, 'its log is one entry shorter');
  assert.equal(me.term, 9, 'my term');
  assert.equal(onVoteRequest(me, ask({ term: 9, candidate: 's3' })), true, 'my vote in term 9 was still free');
});
test('a long log that ends in an older term is less complete than a short one', () => {
  assert.equal(onVoteRequest(server({ lastTerm: 3, lastIndex: 7 }), ask({ lastTerm: 2, lastIndex: 50 })), false);
  assert.equal(onVoteRequest(server({ lastTerm: 2, lastIndex: 50 }), ask({ lastTerm: 3, lastIndex: 7 })), true);
});
```

```ts solution
function onVoteRequest(me: Server, request: VoteRequest): boolean {
  if (request.term < me.term) return false;
  if (request.term > me.term) {
    me.term = request.term;
    me.votedFor = null;
  }
  const free = me.votedFor === null || me.votedFor === request.candidate;
  const complete = request.lastTerm > me.lastTerm
    || (request.lastTerm === me.lastTerm && request.lastIndex >= me.lastIndex);
  if (!free || !complete) return false;
  me.votedFor = request.candidate;
  return true;
}
```

```ts wrong | Compares only the length of the logs
function onVoteRequest(me: Server, request: VoteRequest): boolean {
  if (request.term < me.term) return false;
  if (request.term > me.term) { me.term = request.term; me.votedFor = null; }
  if (me.votedFor !== null && me.votedFor !== request.candidate) return false;
  if (request.lastIndex < me.lastIndex) return false;
  me.votedFor = request.candidate;
  return true;
}
```

```ts wrong | Uses up the vote on a candidate that was refused
function onVoteRequest(me: Server, request: VoteRequest): boolean {
  if (request.term < me.term) return false;
  if (request.term > me.term) { me.term = request.term; me.votedFor = null; }
  if (me.votedFor !== null && me.votedFor !== request.candidate) return false;
  me.votedFor = request.candidate;
  return request.lastTerm > me.lastTerm || (request.lastTerm === me.lastTerm && request.lastIndex >= me.lastIndex);
}
```

```ts wrong | Never clears the vote when a new term begins
function onVoteRequest(me: Server, request: VoteRequest): boolean {
  if (request.term < me.term) return false;
  me.term = request.term;
  if (me.votedFor !== null && me.votedFor !== request.candidate) return false;
  if (request.lastTerm < me.lastTerm || (request.lastTerm === me.lastTerm && request.lastIndex < me.lastIndex)) return false;
  me.votedFor = request.candidate;
  return true;
}
```

hint: Handle the term first and completely: refuse a lower one, adopt a higher one and clear `votedFor`. Everything after that is about one term.
hint: Compare `lastTerm` before `lastIndex`. The length matters only when the last terms are equal.
hint: Set `votedFor` only on the line before you return `true`.
why: Every committed entry is on a majority, and a winner needs votes from a majority, so at least one voter holds each committed entry and refuses a candidate without it. That one comparison is what makes "acknowledged writes are never lost" true.

## code | commit | Find what is safely committed
see: log

A Raft leader knows, for every server including itself, the last log position that server has stored. `stored` holds those numbers. `log[i]` is the term of the entry at position `i + 1`.

Write `commitPosition(log, stored, term)`, where `term` is the leader's own term. Return the highest position that is on a majority of servers **and** whose entry belongs to the leader's own term. Return 0 if there is none. Everything before a committed position is committed too.

The first test is the figure in the chapter.

```ts starter
function commitPosition(log: number[], stored: number[], term: number): number {
  return Math.min(...stored); // wait until every server has it
}
```

```ts tests
const figure = [1, 1, 1, 2, 2, 3, 3, 3];
test('in the chapter’s figure, positions 1 to 7 are committed', () => {
  assert.equal(commitPosition(figure, [8, 8, 7, 5, 2], 3), 7);
});
test('the order of the servers does not matter, and 10 is more than 9', () => {
  assert.equal(commitPosition(figure, [2, 5, 7, 8, 8], 3), 7);
  const long = Array.from({ length: 12 }, () => 1);
  assert.equal(commitPosition(long, [12, 9, 10], 1), 10);
});
test('one dead server out of three does not stop the group, and two do', () => {
  assert.equal(commitPosition([1, 1, 1, 1], [4, 4, 0], 1), 4);
  assert.equal(commitPosition([1, 1, 1, 1], [4, 0, 0], 1), 0);
});
test('two of four servers are not a majority', () => {
  assert.equal(commitPosition([1, 1, 1], [3, 3, 1, 1], 1), 1);
});
test('an entry left by an earlier leader is not committed by counting copies', () => {
  // The leader of term 4 has copied an old entry of term 2 to a majority. A server whose log ends in term 3 could still win and overwrite it.
  assert.equal(commitPosition([1, 2, 4], [3, 2, 2, 1, 1], 4), 0);
});
test('it is committed together with the first entry of the new leader', () => {
  assert.equal(commitPosition([1, 2, 4], [3, 3, 3, 1, 1], 4), 3);
});
```

```ts solution
function commitPosition(log: number[], stored: number[], term: number): number {
  const sorted = [...stored].sort((a, b) => b - a);
  const majority = Math.floor(stored.length / 2) + 1;
  const position = sorted[majority - 1];
  return position > 0 && log[position - 1] === term ? position : 0;
}
```

```ts wrong | Counts copies of entries from earlier terms
function commitPosition(log: number[], stored: number[], term: number): number {
  const sorted = [...stored].sort((a, b) => b - a);
  return sorted[Math.floor(stored.length / 2)];
}
```

```ts wrong | Takes half of the servers for a majority
function commitPosition(log: number[], stored: number[], term: number): number {
  const sorted = [...stored].sort((a, b) => b - a);
  const position = sorted[Math.ceil(stored.length / 2) - 1];
  return position > 0 && log[position - 1] === term ? position : 0;
}
```

hint: Sort the positions from high to low. In a group of five, the third number is a position that three servers have reached.
hint: The majority of `n` servers is `Math.floor(n / 2) + 1`.
hint: Terms never decrease along a log. If the entry at the majority position is not from your term, no earlier entry is either.
why: The leader answers the client as soon as this number passes the client's entry. If the number is too high, a customer is told "saved" about something the next leader may overwrite. If it waits for every server, one slow disk stops all writes.

## code | fence | Refuse the leader that was replaced
see: fencing

Consensus chose a new leader correctly, and the old one has not noticed. It was paused for 15 seconds, it wakes up, and it writes. The simulation below plays that out against your storage.

Finish `Storage.write(key, body, token)`. It stores the body and returns `true`, or refuses and returns `false`. Remember the highest token seen. A lower one is refused. The current holder may write many times with the same token. All keys belong to one lock, so a token seen for one key counts for all of them.

```ts setup
class LockService {
  private token = 32;
  private until = 0;
  constructor(private now: () => number) {}
  /** Grants the lock for ten seconds, or returns null while somebody holds it. */
  take(): { token: number; validUntil: number } | null {
    if (this.now() < this.until) return null;
    this.until = this.now() + 10_000;
    this.token += 1;
    return { token: this.token, validUntil: this.until };
  }
}
```

```ts starter
class Storage {
  files = new Map<string, string>();

  write(key: string, body: string, token: number): boolean {
    this.files.set(key, body);
    return true;
  }
}
```

```ts tests
test('a client that slept through its lease cannot overwrite the new holder', () => {
  const clock = fakeClock(0);
  const lock = new LockService(clock.now);
  const storage = new Storage();
  const first = lock.take()!;
  assert.ok(clock.now() < first.validUntil, 'client 1 checks its lease: valid');
  clock.tick(15_000); // client 1 is paused right after that check
  const second = lock.take()!;
  assert.equal(storage.write('report', 'from client 2', second.token), true, `token ${second.token}`);
  assert.equal(storage.write('report', 'from client 1', first.token), false, `token ${first.token} after ${second.token}`);
  assert.equal(storage.files.get('report'), 'from client 2');
});
test('the holder can write as often as it likes', () => {
  const storage = new Storage();
  assert.deepEqual(['a', 'b', 'c'].map((body) => storage.write('report', body, 33)), [true, true, true]);
  assert.equal(storage.files.get('report'), 'c');
});
test('an old token is refused for a file that nobody has written yet', () => {
  const storage = new Storage();
  storage.write('report', 'from client 2', 34);
  assert.equal(storage.write('summary', 'from client 1', 33), false);
  assert.ok(!storage.files.has('summary'), 'a refused write must store nothing');
});
test('a refused write does not lower the bar', () => {
  const storage = new Storage();
  storage.write('report', 'x', 40);
  storage.write('report', 'y', 33);
  assert.equal(storage.write('report', 'z', 39), false, 'token 39 after 40, with a refused 33 in between');
});
```

```ts solution
class Storage {
  files = new Map<string, string>();
  private highest = 0;

  write(key: string, body: string, token: number): boolean {
    if (token < this.highest) return false;
    this.highest = token;
    this.files.set(key, body);
    return true;
  }
}
```

```ts wrong | Refuses the same token twice, so a holder can write only once
class Storage {
  files = new Map<string, string>();
  private highest = 0;
  write(key: string, body: string, token: number): boolean {
    if (token <= this.highest) return false;
    this.highest = token;
    this.files.set(key, body);
    return true;
  }
}
```

```ts wrong | Remembers a token per file, so the old leader can still write the others
class Storage {
  files = new Map<string, string>();
  private highest = new Map<string, number>();
  write(key: string, body: string, token: number): boolean {
    if (token < (this.highest.get(key) ?? 0)) return false;
    this.highest.set(key, token);
    this.files.set(key, body);
    return true;
  }
}
```

hint: Storage needs one number of its own: the highest token it has accepted.
hint: Compare first, and change something only after the write has been accepted.
why: Client 1 did nothing wrong. It checked its lease, and the lease was valid. No check on its side can close the gap between checking and writing, so the comparison has to happen where the write lands.
