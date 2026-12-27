---
title: Extend the board game design to new rules
minutes: 45
goal: Detect five in a row from the last move, decide whether a square is attacked, and add alpha-beta pruning to a search that works for any game.
---
The interviewer has heard your design and starts adding. A game where five in a row wins on a large board, a question only the whole position can answer, and a computer player that is too slow.

## code | five-in-a-row | Win check for gomoku
see: tictactoe

A line counter does not work when a line only needs `need` marks in a row anywhere along it. Instead, count outward from the last move. Write `wins(board, width, square, need)`.

`board` is an array of `'X'`, `'O'` or `null`, row by row. Return `true` if the mark on `square`, the one just placed, is part of an unbroken run of at least `need`, across, down or along either diagonal. Read only cells near `square`.

There is no starter code: write it from the rules above. The checks call `wins`, and look only at the results, so any structure that keeps the rules passes.

```ts setup
type Cell = 'X' | 'O' | null;
```

```ts starter
// There is no starter code. Write wins(board: Cell[], width: number, square: number, need: number): boolean.
```

```ts tests
const board = (rows: string[]) => rows.join('').split('').map((c) => (c === '.' ? null : (c as Cell)));
const win = (rows: string[], r: number, c: number) => wins(board(rows), rows[0].length, r * rows[0].length + c, 5);

test('five across, completed in the middle', () => {
  assert.equal(win(['.......', '.XXXXX.', '.......'], 1, 3), true);
});
test('a run longer than five wins too', () => {
  assert.equal(win(['XXXXXX.'], 0, 3), true);
});
test('five down and along both diagonals', () => {
  assert.equal(win(['O....', 'O....', 'O....', 'O....', 'O....'], 4, 0), true);
  assert.equal(win(['X....', '.X...', '..X..', '...X.', '....X'], 2, 2), true);
  assert.equal(win(['....X', '...X.', '..X..', '.X...', 'X....'], 0, 4), true);
});
test('four, or five with a gap or another mark in it, is not a win', () => {
  assert.equal(win(['.XXXX..'], 0, 1), false);
  assert.equal(win(['XX.XXX.'], 0, 4), false);
  assert.equal(win(['XXOXXX.'], 0, 3), false);
});
test('a run does not wrap from the end of one row to the next', () => {
  assert.equal(win(['....XXX', 'XX.....', '.......'], 0, 5), false);
  assert.equal(win(['.......', '.....XX', 'XXX....'], 2, 0), false);
});
test('only cells close to the move are read', () => {
  let reads = 0;
  const big = new Array<Cell>(10_000).fill(null);
  big[5050] = 'X';
  const watched = new Proxy(big, { get(t, k) { if (typeof k === 'string' && /^\d+$/.test(k)) reads += 1; return Reflect.get(t, k); } });
  wins(watched, 100, 5050, 5);
  assert.ok(reads <= 40, `read ${reads} cells for one move`);
});
```

```ts solution
function wins(board: Cell[], width: number, square: number, need: number): boolean {
  const mark = board[square];
  const height = board.length / width;
  const row = Math.floor(square / width);
  const col = square % width;
  return [[0, 1], [1, 0], [1, 1], [1, -1]].some(([dr, dc]) => {
    let run = 1;
    for (const sign of [1, -1]) {
      for (let k = 1; k < need; k += 1) {
        const r = row + sign * k * dr;
        const c = col + sign * k * dc;
        if (r < 0 || r >= height || c < 0 || c >= width || board[r * width + c] !== mark) break;
        run += 1;
      }
    }
    return run >= need;
  });
}
```

```ts wrong | Steps through the array by index and wraps round the edge of the board
function wins(board: Cell[], width: number, square: number, need: number): boolean {
  return [1, width, width + 1, width - 1].some((step) => {
    let run = 1;
    for (const sign of [1, -1]) {
      for (let k = 1; k < need && board[square + sign * k * step] === board[square]; k += 1) run += 1;
    }
    return run >= need;
  });
}
```
```ts wrong | Demands exactly five, so a longer run does not count
function wins(board: Cell[], width: number, square: number, need: number): boolean {
  const mark = board[square];
  if (!mark) return false;
  const height = board.length / width, r0 = Math.floor(square / width), c0 = square % width;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    let n = 1;
    for (const s of [1, -1]) {
      for (let k = 1; k < need; k++) {
        const r = r0 + s * k * dr, c = c0 + s * k * dc;
        if (r < 0 || c < 0 || r >= height || c >= width || board[r * width + c] !== mark) break;
        n++;
      }
    }
    if (n === need) return true;
  }
  return false;
}
```

hint: Four directions. Walk each one both ways from the new mark while the marks match, and add the two walks together.
hint: Work in rows and columns and check the bounds. A single array index cannot tell that it has left the row.
why: The work depends on `need`, not on the size of the board, the same idea as the line counters. It plugs into the design as one new class that implements `Game`.

## code | attacked | Is this square attacked
see: legal

Legality, check and castling all ask one question. Write `isAttacked(pieces, target, by)`. `pieces` maps a square such as `'e4'` to a piece: an uppercase letter is white, lowercase black. Handle `r`, `b`, `q`, `n` and `k`. Return `true` if a piece of color `by` attacks `target`.

```ts setup
type Pieces = Record<string, string>;
type Color = 'white' | 'black';
const at = (file: number, rank: number) => 'abcdefgh'[file] + String(rank + 1);
const onBoard = (file: number, rank: number) => file >= 0 && file < 8 && rank >= 0 && rank < 8;
```

```ts starter
function isAttacked(pieces: Pieces, target: string, by: Color): boolean {
  return false;
}
```

```ts tests
test('a rook attacks along an open file, and not through a piece', () => {
  assert.equal(isAttacked({ e8: 'r' }, 'e1', 'black'), true);
  assert.equal(isAttacked({ e8: 'r', e2: 'B' }, 'e1', 'black'), false);
});
test('the pinned bishop: once it leaves e2, the king is attacked', () => {
  assert.equal(isAttacked({ e1: 'K', e8: 'r', d3: 'B' }, 'e1', 'black'), true);
});
test('only the right color counts', () => {
  assert.equal(isAttacked({ e8: 'R' }, 'e1', 'black'), false);
  assert.equal(isAttacked({ e8: 'R' }, 'e1', 'white'), true);
});
test('bishops use diagonals, rooks do not, queens use both', () => {
  assert.equal(isAttacked({ h4: 'b' }, 'e1', 'black'), true);
  assert.equal(isAttacked({ h4: 'r' }, 'e1', 'black'), false);
  assert.equal(isAttacked({ h4: 'q' }, 'e1', 'black'), true);
  assert.equal(isAttacked({ a1: 'q' }, 'e1', 'black'), true);
  assert.equal(isAttacked({ e8: 'b' }, 'e1', 'black'), false);
});
test('a knight jumps over pieces, and a king reaches one square', () => {
  assert.equal(isAttacked({ f3: 'n', e2: 'P', f2: 'P' }, 'e1', 'black'), true);
  assert.equal(isAttacked({ e2: 'k' }, 'e1', 'black'), true);
  assert.equal(isAttacked({ e3: 'k' }, 'e1', 'black'), false);
});
test('nothing wraps round the side of the board', () => {
  assert.equal(isAttacked({ h1: 'k' }, 'a2', 'black'), false);
  assert.equal(isAttacked({ h2: 'r' }, 'a3', 'black'), false);
});
test('every direction counts, from a target in the middle', () => {
  const each = (piece: string, squares: string[]) => {
    for (const square of squares) assert.equal(isAttacked({ [square]: piece }, 'd4', 'black'), true, `${piece} on ${square} attacks d4`);
  };
  each('r', ['d8', 'd1', 'a4', 'h4']);
  each('b', ['g7', 'a7', 'g1', 'a1']);
  each('n', ['e6', 'f5', 'f3', 'e2', 'c2', 'b3', 'b5', 'c6']);
});
```

```ts solution
function isAttacked(pieces: Pieces, target: string, by: Color): boolean {
  const file = 'abcdefgh'.indexOf(target[0]);
  const rank = Number(target[1]) - 1;
  const straight = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const slant = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const knight = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
  const is = (piece: string | undefined, kinds: string) =>
    piece !== undefined && kinds.includes(piece.toLowerCase()) && (piece === piece.toUpperCase()) === (by === 'white');
  const look = (dirs: number[][], kinds: string, slides: boolean) =>
    dirs.some(([df, dr]) => {
      for (let f = file + df, r = rank + dr; onBoard(f, r); f += df, r += dr) {
        const piece = pieces[at(f, r)];
        if (piece) return is(piece, kinds);
        if (!slides) break;
      }
      return false;
    });
  return look(straight, 'rq', true) || look(slant, 'bq', true) || look(knight, 'n', false) || look([...straight, ...slant], 'k', false);
}
```

```ts wrong | Looks along every line and never stops at a piece in the way
function isAttacked(pieces: Pieces, target: string, by: Color): boolean {
  const file = 'abcdefgh'.indexOf(target[0]);
  const rank = Number(target[1]) - 1;
  return Object.entries(pieces).some(([square, p]) => {
    if ((p === p.toUpperCase()) !== (by === 'white')) return false;
    const df = Math.abs('abcdefgh'.indexOf(square[0]) - file);
    const dr = Math.abs(Number(square[1]) - 1 - rank);
    const k = p.toLowerCase();
    if (k === 'n') return df * dr === 2;
    if (k === 'k') return Math.max(df, dr) === 1;
    const straight = df === 0 || dr === 0;
    return (straight && 'rq'.includes(k)) || (df === dr && 'bq'.includes(k));
  });
}
```
```ts wrong | Lists only half of the knight's eight jumps
function isAttacked(pieces: Pieces, target: string, by: Color): boolean {
  const f0 = 'abcdefgh'.indexOf(target[0]), r0 = Number(target[1]) - 1;
  const straight = [[1,0],[-1,0],[0,1],[0,-1]], diag = [[1,1],[1,-1],[-1,1],[-1,-1]];
  const knight = [[1,2],[2,1],[-1,2],[-2,1]];
  const look = (dirs: number[][], kinds: string, slide: boolean) => dirs.some(([df, dr]) => {
    for (let k = 1; k <= (slide ? 7 : 1); k++) {
      const f = f0 + df * k, r = r0 + dr * k;
      if (!onBoard(f, r)) return false;
      const p = pieces[at(f, r)];
      if (p) return (p === p.toUpperCase()) === (by === 'white') && kinds.includes(p.toLowerCase());
    }
    return false;
  });
  return look(straight, 'rq', true) || look(diag, 'bq', true) || look(knight, 'n', false) || look([...straight, ...diag], 'k', false);
}
```

hint: Look outward from the target. The first piece you meet in a direction is the only one that matters there.
hint: A knight and a king use the same walk as the sliders, stopped after one step.
why: Asking from the square's side means one function serves check, pins and castling. A move is legal if this returns `false` for your king in the position after it.

## code | alpha-beta | Prune the search
see: search

A game tree is a number (a finished position, scored for the side to move there, read with `score`) or a list of the positions after each move. `search` below is correct negamax and looks at every leaf. Add alpha-beta pruning.

```ts setup
type Tree = number | Tree[];
let leaves = 0;
const score = (leaf: number) => { leaves += 1; return leaf; };
```

```ts starter
function search(node: Tree, alpha = -Infinity, beta = Infinity): number {
  if (typeof node === 'number') return score(node);
  let best = -Infinity;
  for (const child of node) best = Math.max(best, -search(child));
  return best;
}
```

```ts tests
const value = (n: Tree): number => (typeof n === 'number' ? n : Math.max(...n.map((c) => -value(c))));
const tree = (random: () => number, b: number, d: number): Tree =>
  d === 0 ? Math.floor(random() * 2001) - 1000 : Array.from({ length: b }, () => tree(random, b, d - 1));
const bestFirst = (n: Tree): Tree => (typeof n === 'number' ? n : n.map(bestFirst).sort((a, b) => value(a) - value(b)));

test('the value is the same as without pruning', () => {
  const random = seeded(3);
  for (let k = 0; k < 300; k += 1) {
    const t = tree(random, 1 + (k % 4), 1 + (k % 5));
    assert.equal(search(t), value(t), JSON.stringify(t));
  }
});
test('with the best move first, 3 moves and 4 deep needs at most 17 leaves of 81', () => {
  const random = seeded(9);
  for (let k = 0; k < 20; k += 1) {
    const t = bestFirst(tree(random, 3, 4));
    leaves = 0;
    search(t);
    assert.ok(leaves <= 17, `examined ${leaves} leaves`);
  }
});
test('a move that only ties the limit is already enough to stop', () => {
  const level = (d: number): Tree => (d === 0 ? 0 : [level(d - 1), level(d - 1), level(d - 1)]);
  leaves = 0;
  assert.equal(search(level(4)), 0);
  assert.ok(leaves <= 17, `examined ${leaves} leaves when every position is equal`);
});
```

```ts solution
function search(node: Tree, alpha = -Infinity, beta = Infinity): number {
  if (typeof node === 'number') return score(node);
  let best = -Infinity;
  for (const child of node) {
    best = Math.max(best, -search(child, -beta, -alpha));
    alpha = Math.max(alpha, best);
    if (alpha >= beta) break;
  }
  return best;
}
```

```ts wrong | Passes the window down without swapping and negating it
function search(node: Tree, alpha = -Infinity, beta = Infinity): number {
  if (typeof node === 'number') return score(node);
  let best = -Infinity;
  for (const child of node) {
    best = Math.max(best, -search(child, alpha, beta));
    alpha = Math.max(alpha, best);
    if (alpha >= beta) break;
  }
  return best;
}
```

```ts wrong | Stops only when a move is strictly better than the limit
function search(node: Tree, alpha = -Infinity, beta = Infinity): number {
  if (typeof node === 'number') return score(node);
  let best = -Infinity;
  for (const child of node) {
    best = Math.max(best, -search(child, -beta, -alpha));
    alpha = Math.max(alpha, best);
    if (alpha > beta) break;
  }
  return best;
}
```

hint: What you are already sure of is, seen from the opponent, the most they will allow: the child gets `-beta, -alpha`.
hint: After each move, raise `alpha`. Once `alpha >= beta`, stop looking.
why: The answer is identical and most of the tree is never built. How much is saved depends on trying good moves first, which is why chess programs spend effort on move ordering.

## number | leaves | Estimate the saving
see: search

A game has 20 moves in every position. You search 5 moves deep.

field: Leaves for plain minimax || 3200000 || 0 || leaves
field: Leaves for alpha-beta with the best move always first || 8399 || 0 || leaves

hint: The best case is b to the power ⌈d/2⌉, plus b to the power ⌊d/2⌋, minus 1.
why: About one leaf in 381. With the worst move first, alpha-beta examines all 3.2 million, so the ordering is the whole gain.
