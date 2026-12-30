---
title: Write the controller, the autoscaler and a safe Deployment
minutes: 40
goal: Implement reconciliation and the autoscaling formula, then repair a Deployment that would drop requests and restart the whole fleet.
---
The feed service now runs on a cluster. Nobody starts its pods by hand: you record what should exist, and loops make it so. Here you write two of those loops and then fix the file they are fed.

## code | reconcile | Close the gap
see: desired-state

Write `reconcile(desired, actual)`. It returns the actions that make the pods match the desired state:

- delete every pod that is unhealthy or runs the wrong image
- create pods until there are `desired.replicas` good ones
- delete good pods beyond that number

It must look only at the current state. Applying its actions and running it again must give an empty list.

```ts setup
type Pod = { name: string; image: string; healthy: boolean };
type Desired = { replicas: number; image: string };
type Action = { kind: 'create'; image: string } | { kind: 'delete'; name: string };
```

```ts starter
function reconcile(desired: Desired, actual: Pod[]): Action[] {
  const actions: Action[] = [];
  return actions;
}
```

```ts tests
const pod = (name: string, image = 'v2', healthy = true): Pod => ({ name, image, healthy });
function apply(actual: Pod[], actions: Action[]): Pod[] {
  let pods = [...actual];
  actions.forEach((a, i) => {
    if (a.kind === 'delete') pods = pods.filter((p) => p.name !== a.name);
    else pods.push(pod(`new-${i}`, a.image));
  });
  return pods;
}
function settles(desired: Desired, actual: Pod[]) {
  const after = apply(actual, reconcile(desired, actual));
  assert.equal(after.length, desired.replicas, 'pods left after your actions');
  assert.ok(after.every((p) => p.healthy && p.image === desired.image), 'a broken or outdated pod survived');
  assert.equal(reconcile(desired, after).length, 0, 'a second run must have nothing to do');
}

test('a node failure takes two pods and two are created', () => {
  const actions = reconcile({ replicas: 4, image: 'v2' }, [pod('a'), pod('b')]);
  assert.deepEqual(actions, [{ kind: 'create', image: 'v2' }, { kind: 'create', image: 'v2' }]);
});
test('unhealthy and old-version pods are replaced', () => {
  settles({ replicas: 3, image: 'v2' }, [pod('a'), pod('b', 'v2', false), pod('c', 'v1')]);
});
test('scaling down deletes the surplus and nothing else', () => {
  settles({ replicas: 2, image: 'v2' }, [pod('a'), pod('b'), pod('c'), pod('d')]);
  assert.equal(reconcile({ replicas: 2, image: 'v2' }, [pod('a'), pod('b'), pod('c'), pod('d')]).length, 2);
});
test('a cluster that already matches is left alone', () => {
  assert.deepEqual(reconcile({ replicas: 1, image: 'v2' }, [pod('a')]), []);
});
```

```ts solution
function reconcile(desired: Desired, actual: Pod[]): Action[] {
  const good = actual.filter((p) => p.healthy && p.image === desired.image);
  const actions: Action[] = actual.filter((p) => !good.includes(p)).map((p) => ({ kind: 'delete', name: p.name }));
  for (let i = good.length; i < desired.replicas; i += 1) actions.push({ kind: 'create', image: desired.image });
  for (const p of good.slice(desired.replicas)) actions.push({ kind: 'delete', name: p.name });
  return actions;
}
```

```ts wrong | Counts every pod, so broken ones fill the places of good ones
function reconcile(desired: Desired, actual: Pod[]): Action[] {
  const actions: Action[] = [];
  for (let i = actual.length; i < desired.replicas; i += 1) actions.push({ kind: 'create', image: desired.image });
  for (const p of actual.slice(desired.replicas)) actions.push({ kind: 'delete', name: p.name });
  return actions;
}
```

```ts wrong | Creates what is missing but never scales down
function reconcile(desired: Desired, actual: Pod[]): Action[] {
  const good = actual.filter((p) => p.healthy && p.image === desired.image);
  const actions: Action[] = actual.filter((p) => !good.includes(p)).map((p) => ({ kind: 'delete', name: p.name }));
  for (let i = good.length; i < desired.replicas; i += 1) actions.push({ kind: 'create', image: desired.image });
  return actions;
}
```

hint: First find the good pods. Everything else follows from how many there are.
hint: `good.slice(desired.replicas)` is empty when there is no surplus.
why: A loop that compares states does not care whether a pod crashed, a node died or someone edited the number. A system driven by events can miss one and stay wrong for good.

## code | autoscale | The autoscaler's arithmetic
see: autoscaling

Write `desiredPods(current, usage, target, min, max)`. `usage` and `target` are average CPU as a percentage of what the pods requested. The formula is `current × usage ÷ target`, rounded up. Two more rules: if the ratio `usage ÷ target` is within 10% of 1, keep the current number, and always stay between `min` and `max`.

```ts starter
function desiredPods(current: number, usage: number, target: number, min: number, max: number): number {
  return current;
}
```

```ts tests
test('ten pods at 90% with a target of 60% want fifteen', () => {
  assert.equal(desiredPods(10, 90, 60, 2, 50), 15);
});
test('twelve pods at 45% with a target of 75% want eight', () => {
  assert.equal(desiredPods(12, 45, 75, 2, 50), 8);
});
test('a small wobble inside the 10% tolerance changes nothing', () => {
  assert.equal(desiredPods(20, 63, 60, 2, 50), 20);
  assert.equal(desiredPods(20, 56, 60, 2, 50), 20);
  assert.equal(desiredPods(5, 65, 60, 2, 50), 5, 'the tolerance is about the ratio, here 1.08, and not about the number of pods');
});
test('the maximum protects the database and the budget', () => {
  assert.equal(desiredPods(10, 300, 60, 2, 25), 25);
  assert.equal(desiredPods(30, 60, 60, 2, 25), 25, 'somebody lowered the maximum to 25 while 30 pods are running exactly at the target');
});
test('quiet nights still keep the minimum', () => {
  assert.equal(desiredPods(10, 1, 60, 3, 25), 3);
});
```

```ts solution
function desiredPods(current: number, usage: number, target: number, min: number, max: number): number {
  const ratio = usage / target;
  const wanted = Math.abs(ratio - 1) <= 0.1 ? current : Math.ceil((current * usage) / target);
  return Math.min(max, Math.max(min, wanted));
}
```

```ts wrong | Ignores the tolerance and thrashes on every small wobble
function desiredPods(current: number, usage: number, target: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.ceil((current * usage) / target)));
}
```

```ts wrong | Has no upper bound
function desiredPods(current: number, usage: number, target: number, min: number, max: number): number {
  const ratio = usage / target;
  return Math.max(min, Math.abs(ratio - 1) <= 0.1 ? current : Math.ceil((current * usage) / target));
}
```

```ts wrong | Returns early inside the tolerance and skips the limits
function desiredPods(current: number, usage: number, target: number, min: number, max: number): number {
  const ratio = usage / target; if (Math.abs(ratio - 1) <= 0.1) return current;
  return Math.min(max, Math.max(min, Math.ceil(current * ratio)));
}
```

```ts wrong | Applies the 10% to the number of pods, so a small service never gets the tolerance
function desiredPods(current: number, usage: number, target: number, min: number, max: number): number {
  let want = Math.ceil(current * usage / target); if (Math.abs(want - current) <= current * 0.1) want = current;
  return Math.min(max, Math.max(min, want));
}
```

hint: Work out the ratio first, and use `Math.abs(ratio - 1)`.
why: The target is your headroom, and the maximum is the protection for whatever lies downstream. Fifty copies of a service can open fifty times the database connections.

## number | packing | Count what a node can hold
see: scheduling

A node offers 4 CPUs and 16 GiB to pods. Each pod requests 500m of CPU and 1 GiB of memory, and the scheduler only reserves requests.

field: Pods that fit on the node || 8 || 0 || pods
field: Memory that can never be reserved by these pods || 8 || 0 || GiB

hint: Work out how many pods each resource allows on its own. The smaller number wins.
why: The CPU runs out with half the memory untouched. You pay for that memory until node shapes match the shape of what runs on them.

## text | deployment | Repair the Deployment
see: health

This Deployment has five mistakes from the chapter. The `/healthz` path reports only whether the process is alive. The `/ready` path also checks the database. Fix the file:

- deploy the build tagged `2026-10-10.3`
- never let the service use memory it did not reserve
- a slow database must not restart pods
- pods get no traffic until they can serve it
- a pod being removed keeps serving for a few seconds. This pause counts toward the 30 seconds after which Kubernetes kills the pod

```yaml starter
containers:
  - name: feed
    image: registry.example/photos/feed:latest
    resources:
      requests:
        cpu: 500m
        memory: 256Mi
      limits:
        memory: 1Gi
    livenessProbe:
      httpGet: { path: /ready, port: 8080 }
      periodSeconds: 10
```

```ts tests
const lines = answer.split('\n').map((l) => l.replace(/#.*$/, '').trimEnd()).filter(Boolean);
const indent = (l: string) => l.length - l.trimStart().length;
function block(name: string): string {
  const start = lines.findIndex((l) => l.trim().replace(/^- /, '').startsWith(name + ':'));
  if (start < 0) return '';
  const out = [lines[start]];
  for (const l of lines.slice(start + 1)) {
    if (indent(l) <= indent(lines[start])) break;
    out.push(l);
  }
  return out.join('\n');
}
const memory = (name: string) => { // in bytes, so that 1Gi and 1024Mi are the same
  const m = /memory:\s*["']?([\d.]+)\s*(Ki|Mi|Gi|k|M|G)?/.exec(block(name));
  return m ? Number(m[1]) * ({ Ki: 2 ** 10, Mi: 2 ** 20, Gi: 2 ** 30, k: 1e3, M: 1e6, G: 1e9 }[m[2]] ?? 1) : undefined;
};

test('the image has a unique tag, not latest', () => {
  assert.match(answer, /image:\s*\S*feed(:2026-10-10\.3|@sha256:[0-9a-f]+)/, 'two machines pulling latest an hour apart can run different code');
});
test('the memory limit equals the memory request', () => {
  assert.ok(memory('requests'), 'keep a memory request');
  assert.equal(memory('limits'), memory('requests'), 'a limit above the request lets a node run out (both in bytes)');
});
test('liveness checks only the process itself', () => {
  assert.match(block('livenessProbe'), /path:\s*\/healthz/, 'a liveness probe that checks the database restarts every pod when the database slows down');
});
test('a readiness probe keeps traffic away until the pod can serve', () => {
  assert.match(block('readinessProbe'), /path:\s*\/ready/);
});
test('a preStop pause covers the time load balancers take to catch up', () => {
  const pause = Number(/sleep\D*(\d+)/.exec(block('preStop'))?.[1] ?? 0);
  assert.ok(pause > 0, 'add lifecycle.preStop that sleeps for a few seconds');
  const grace = Number(/terminationGracePeriodSeconds:\s*(\d+)/.exec(answer)?.[1] ?? 30);
  assert.ok(pause < grace, `the pod is killed after ${grace} seconds, and a pause of ${pause} leaves no time to finish requests`);
});
```

```yaml solution
containers:
  - name: feed
    image: registry.example/photos/feed:2026-10-10.3
    resources:
      requests:
        cpu: 500m
        memory: 512Mi
      limits:
        memory: 512Mi
    readinessProbe:
      httpGet: { path: /ready, port: 8080 }
      periodSeconds: 5
    livenessProbe:
      httpGet: { path: /healthz, port: 8080 }
      periodSeconds: 10
    lifecycle:
      preStop:
        exec:
          command: ["sleep", "5"]
```

```yaml wrong | Adds readiness but leaves liveness checking the database
containers:
  - name: feed
    image: registry.example/photos/feed:2026-10-10.3
    resources:
      requests:
        memory: 512Mi
      limits:
        memory: 512Mi
    readinessProbe:
      httpGet: { path: /ready, port: 8080 }
    livenessProbe:
      httpGet: { path: /ready, port: 8080 }
    lifecycle:
      preStop:
        exec:
          command: ["sleep", "5"]
```

```yaml wrong | Raises the request but not to the limit, and has no preStop pause
containers:
  - name: feed
    image: registry.example/photos/feed:2026-10-10.3
    resources:
      requests:
        memory: 512Mi
      limits:
        memory: 1Gi
    readinessProbe:
      httpGet: { path: /ready, port: 8080 }
    livenessProbe:
      httpGet: { path: /healthz, port: 8080 }
```

```yaml wrong | Has a preStop hook that sleeps for 0 seconds
containers:
  - name: feed
    image: registry.example/photos/feed:2026-10-10.3
    resources:
      requests:
        cpu: 500m
        memory: 1Gi
      limits:
        memory: 1Gi
    livenessProbe:
      httpGet: { path: /healthz, port: 8080 }
      periodSeconds: 10
    readinessProbe:
      httpGet: { path: /ready, port: 8080 }
    lifecycle:
      preStop:
        sleep: { seconds: 0 }
```

```yaml wrong | Pauses for longer than the pod is allowed to live
containers:
  - name: feed
    image: registry.example/photos/feed:2026-10-10.3
    resources:
      requests:
        memory: 512Mi
      limits:
        memory: 512Mi
    readinessProbe:
      httpGet: { path: /ready, port: 8080 }
    livenessProbe:
      httpGet: { path: /healthz, port: 8080 }
    lifecycle:
      preStop:
        exec:
          command: ["sleep", "60"]
```

hint: Readiness controls traffic. Liveness controls restarts.
hint: The pause goes under `lifecycle`, then `preStop`, then `exec`, with a `command` that sleeps.
why: Every one of these mistakes shows up during an ordinary deployment or a slow afternoon, not during a disaster: dropped requests, surprise evictions, and a restart storm aimed at a database that was already struggling.
