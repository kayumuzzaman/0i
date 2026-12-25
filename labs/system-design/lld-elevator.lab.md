---
title: Repair the elevator and send the right car
minutes: 40
goal: Order one car's stops so nobody starves, fix a car that picks people up going the wrong way, and estimate which car will really arrive first.
---
The building has twenty floors and three cars. Complaints have arrived: people are carried the wrong way, someone on floor 19 waited all morning, and the car that answers is often the one that looked closest and was not.

## code | next-stop | Choose the next stop without starving anyone
see: order

Write `nextStop(floor, heading, stops)` using the LOOK rule. `stops` holds requested floors, none equal to `floor`. Return the nearest stop ahead in the current `heading` with that heading; if nothing is ahead, turn round and return the nearest stop the other way; if there are no stops, return `null`.

```ts setup
type Direction = 'up' | 'down';
type Move = { floor: number; heading: Direction };
```

```ts starter
function nextStop(floor: number, heading: Direction, stops: number[]): Move | null {
  const nearest = [...stops].sort((a, b) => Math.abs(a - floor) - Math.abs(b - floor))[0];
  return nearest === undefined ? null : { floor: nearest, heading: nearest > floor ? 'up' : 'down' };
}
```

```ts tests
test('it keeps going the same way while something is ahead', () => {
  assert.deepEqual(nextStop(5, 'up', [4, 12, 9]), { floor: 9, heading: 'up' });
  assert.deepEqual(nextStop(5, 'down', [6, 1, 3]), { floor: 3, heading: 'down' });
});
test('it turns only when nothing is ahead', () => {
  assert.deepEqual(nextStop(14, 'up', [3, 10]), { floor: 10, heading: 'down' });
  assert.equal(nextStop(5, 'up', []), null);
});
test('floor 0 is a floor like any other', () => {
  assert.deepEqual(nextStop(4, 'down', [0]), { floor: 0, heading: 'down' }, 'the lobby is a real stop: compare with null or undefined, not with falsy');
  assert.deepEqual(nextStop(4, 'up', [0]), { floor: 0, heading: 'down' });
});
test('a stream of requests near the car cannot starve floor 19', () => {
  let floor = 2;
  let heading: Direction = 'up';
  const stops = new Set([19, 3]);
  for (let step = 0; step < 40; step += 1) {
    const move: Move = nextStop(floor, heading, [...stops])!;
    floor = move.floor;
    heading = move.heading;
    stops.delete(floor);
    if (floor === 19) return;
    stops.add(floor <= 3 ? floor + 1 : floor - 1);
  }
  assert.ok(false, 'after 40 stops the car has still not reached floor 19');
});
```

```ts solution
function nextStop(floor: number, heading: Direction, stops: number[]): Move | null {
  const nearest = (direction: Direction) => {
    const ahead = stops.filter((s) => (direction === 'up' ? s > floor : s < floor));
    if (ahead.length === 0) return null;
    return { floor: direction === 'up' ? Math.min(...ahead) : Math.max(...ahead), heading: direction };
  };
  return nearest(heading) ?? nearest(heading === 'up' ? 'down' : 'up');
}
```

```ts wrong | Goes to the nearest request, whichever way it lies
function nextStop(floor: number, heading: Direction, stops: number[]): Move | null {
  const nearest = [...stops].sort((a, b) => Math.abs(a - floor) - Math.abs(b - floor))[0];
  return nearest === undefined ? null : { floor: nearest, heading: nearest > floor ? 'up' : 'down' };
}
```

```ts wrong | Forgets that the lobby is floor 0, which is falsy
function nextStop(floor: number, heading: Direction, stops: number[]): Move | null {
  const above = stops.filter((s) => s > floor).sort((a, b) => a - b)[0];
  const below = stops.filter((s) => s < floor).sort((a, b) => b - a)[0];
  if (heading === 'up' && above) return { floor: above, heading: 'up' };
  if (heading === 'down' && below) return { floor: below, heading: 'down' };
  if (above) return { floor: above, heading: 'up' };
  if (below) return { floor: below, heading: 'down' };
  return null;
}
```

hint: Look only at the stops ahead first. Turn round only when that list is empty.
why: A sweep cannot be extended for ever by new requests behind or beside the car, so every request is reached. Nearest first has no such bound.

## code | should-stop | Stop only for people going your way
see: states

`shouldStop` is asked each time a moving car reaches a floor. `inside` holds floors chosen in the car, `up` and `down` the floors with a hall call in that direction. As written, a car going up stops for people who want to go down. Make it follow collective control.

```ts setup
type Direction = 'up' | 'down';
type CarView = { floor: number; heading: Direction; inside: number[]; up: number[]; down: number[] };
```

```ts starter
function shouldStop(car: CarView): boolean {
  return car.inside.includes(car.floor) || car.up.includes(car.floor) || car.down.includes(car.floor);
}
```

```ts tests
const car = (over: Partial<CarView>): CarView => ({ floor: 5, heading: 'up', inside: [], up: [], down: [], ...over });
test('it stops for its passengers and for calls going its way', () => {
  assert.ok(shouldStop(car({ inside: [5] })));
  assert.ok(shouldStop(car({ up: [5] })));
  assert.ok(shouldStop(car({ heading: 'down', down: [5] })));
});
test('it passes a call for the other way while there is something further on', () => {
  assert.equal(shouldStop(car({ down: [5], inside: [9] })), false);
  assert.equal(shouldStop(car({ down: [5, 8] })), false, 'floor 8 is still ahead');
  assert.equal(shouldStop(car({ heading: 'down', up: [5], down: [2] })), false);
});
test('at the turning point it takes the call for the other way', () => {
  assert.ok(shouldStop(car({ down: [5] })));
  assert.ok(shouldStop(car({ down: [5, 2], inside: [1] })), 'everything else is below');
  assert.ok(shouldStop(car({ heading: 'down', up: [5], inside: [9] })));
});
test('with nothing further on and nobody here, it does not stop', () => {
  assert.equal(shouldStop({ floor: 5, heading: 'up', inside: [], up: [], down: [3] }), false);
});
```

```ts solution
function shouldStop(car: CarView): boolean {
  const { floor, heading, inside, up, down } = car;
  const same = heading === 'up' ? up : down;
  const other = heading === 'up' ? down : up;
  const beyond = [...inside, ...up, ...down].some((s) => (heading === 'up' ? s > floor : s < floor));
  return inside.includes(floor) || same.includes(floor) || (!beyond && other.includes(floor));
}
```

```ts wrong | Never stops for a call in the other direction
function shouldStop(car: CarView): boolean {
  return car.inside.includes(car.floor) || (car.heading === 'up' ? car.up : car.down).includes(car.floor);
}
```

hint: "Something further on" means any request of any kind ahead of the car.
why: Without the last clause a lone down call at the top of a run is never collected. Without the direction test, people who want to go down ride up first.

## code | arrival | Which car arrives first
see: dispatch

Write `travel(car, call)`: the floors a car must move to reach a hall call, ignoring stops on the way. An idle car (`heading` is `null`) goes directly. A moving car goes directly when the call is ahead of it (or at its floor) **and** in its direction. Otherwise it runs to its `furthest` stop, which lies in the direction of travel, and comes back to the caller. Then write `choose(cars, call)`, the id of the car with the least travel.

```ts setup
type Direction = 'up' | 'down';
type Car = { id: string; floor: number; heading: Direction | null; furthest: number };
type Call = { floor: number; direction: Direction };
```

```ts starter
function travel(car: Car, call: Call): number {
  return Math.abs(car.floor - call.floor);
}

function choose(cars: Car[], call: Call): string {
  return cars.reduce((best, car) => (travel(car, call) < travel(best, call) ? car : best)).id;
}
```

```ts tests
const up: Car = { id: 'a', floor: 12, heading: 'up', furthest: 19 };
const idle: Car = { id: 'b', floor: 2, heading: null, furthest: 2 };
test('the chapter case: the idle car beats the near one going the wrong way', () => {
  assert.equal(travel(up, { floor: 9, direction: 'down' }), 17);
  assert.equal(choose([up, idle], { floor: 9, direction: 'down' }), 'b');
});
test('a call on the way costs the direct distance', () => {
  assert.equal(travel(up, { floor: 15, direction: 'up' }), 3);
  assert.equal(travel(up, { floor: 15, direction: 'down' }), 11, 'on the way, but the caller wants to go down');
  assert.equal(travel(up, { floor: 12, direction: 'up' }), 0, 'the car is at the floor of the caller and goes their way');
});
test('a call behind costs a run to the turning point and back', () => {
  assert.equal(travel(up, { floor: 10, direction: 'up' }), 16);
  assert.equal(travel({ id: 'c', floor: 5, heading: 'down', furthest: 1 }, { floor: 8, direction: 'down' }), 11);
});
test('a call further on than the last stop, for the other way, is reached directly', () => {
  assert.equal(travel({ id: 'f', floor: 3, heading: 'up', furthest: 6 }, { floor: 6, direction: 'down' }), 3);
  assert.equal(travel({ id: 'd', floor: 3, heading: 'up', furthest: 6 }, { floor: 9, direction: 'down' }), 6);
  assert.equal(travel({ id: 'e', floor: 9, heading: 'down', furthest: 7 }, { floor: 2, direction: 'up' }), 7);
});
```

```ts solution
function travel(car: Car, call: Call): number {
  const direct = Math.abs(car.floor - call.floor);
  if (!car.heading) return direct;
  const ahead = car.heading === 'up' ? call.floor >= car.floor : call.floor <= car.floor;
  if (ahead && call.direction === car.heading) return direct;
  return Math.abs(car.furthest - car.floor) + Math.abs(car.furthest - call.floor);
}

function choose(cars: Car[], call: Call): string {
  return cars.reduce((best, car) => (travel(car, call) < travel(best, call) ? car : best)).id;
}
```

```ts wrong | Looks at where the caller is and forgets which way they want to go
function travel(car: Car, call: Call): number {
  const direct = Math.abs(car.floor - call.floor);
  if (!car.heading) return direct;
  if (car.heading === 'up' ? call.floor >= car.floor : call.floor <= car.floor) return direct;
  return Math.abs(car.furthest - car.floor) + Math.abs(car.furthest - call.floor);
}
function choose(cars: Car[], call: Call): string {
  return cars.reduce((best, car) => (travel(car, call) < travel(best, call) ? car : best)).id;
}
```

hint: Two questions make a call "on the way": is it ahead, and does the caller want the car's direction?
why: Distance says the car at 12 is 3 floors from the caller at 9. It will travel 17 floors to get there, and the idle car needs 7.

## number | planning | Size a group of lifts
see: dispatch

A building has 30 floors and 4 cars. A car takes 2 seconds a floor, each stop takes 10 seconds, and a round trip from bottom to top and back makes 14 stops. Treat the cars as evenly spaced.

field: Round trip for one car || 256 || 1% || s
field: Typical wait at a floor || 32 || 2% || s

hint: A round trip covers 58 floors. A car passes every (round trip ÷ cars) seconds, and you wait half of that on average.
why: Stopping costs 140 of the 256 seconds, so quicker doors buy more than a quicker motor.
