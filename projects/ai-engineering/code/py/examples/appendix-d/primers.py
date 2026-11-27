"""Offline Appendix D examples. All example records are synthetic."""
import asyncio
import json
import math
import sqlite3
from collections.abc import Awaitable, Callable, Sequence
from typing import TypedDict, cast


class Job(TypedDict):
    title: str
    limit: int


# region validation
def parse_job(value: object) -> Job:
    if not isinstance(value, dict):
        raise TypeError("job must be an object")
    record = cast(dict[object, object], value)
    title, limit = record.get("title"), record.get("limit")
    if not isinstance(title, str) or not title.strip():
        raise TypeError("title must be a nonempty string")
    # bool is an int subclass in Python, but is not accepted by this contract.
    if type(limit) is not int or not 1 <= limit <= 100:
        raise TypeError("limit must be an integer from 1 to 100")
    return {"title": title.strip(), "limit": limit}
# endregion validation


def handle_job(method: str, body: object) -> dict[str, object]:
    """Pure application boundary, not HTTP transport or authentication."""
    if method != "POST":
        return {"status": 405, "body": {"error": "method not allowed"}}
    try:
        return {"status": 200, "body": parse_job(body)}
    except TypeError as error:
        return {"status": 400, "body": {"error": str(error)}}


# region async
async def ordered_labels(
    ids: Sequence[int], fetch_label: Callable[[int], Awaitable[str]]
) -> list[str]:
    return list(await asyncio.gather(*(fetch_label(i) for i in ids)))
# endregion async


# region transaction
def database_demo(title: str, fail: bool = False) -> dict[str, object]:
    # Explicit SQL controls transactions; do not depend on future driver defaults.
    db = sqlite3.connect(":memory:", autocommit=True)
    try:
        db.executescript("""CREATE TABLE jobs (id INTEGER PRIMARY KEY, title TEXT NOT NULL);
            CREATE TABLE audit (job_id INTEGER NOT NULL REFERENCES jobs(id));
            PRAGMA foreign_keys = ON;""")
        db.execute("BEGIN")
        try:
            db.execute("INSERT INTO jobs (id, title) VALUES (?, ?)", (1, title))
            # Invalid foreign key deliberately fails after the first write.
            db.execute("INSERT INTO audit (job_id) VALUES (?)", (999 if fail else 1,))
            db.execute("COMMIT")
        except sqlite3.IntegrityError:
            db.execute("ROLLBACK")
            if not fail:
                raise
        return {
            "titles": [row[0] for row in db.execute("SELECT title FROM jobs ORDER BY id")],
            "audits": len(db.execute("SELECT job_id FROM audit").fetchall()),
        }
    finally:
        db.close()
# endregion transaction


class Row(TypedDict):
    group: str
    score: float | None


# region grouping
def group_means(rows: Sequence[Row]) -> list[dict[str, object]]:
    groups: dict[str, list[float | None]] = {}
    for row in rows:
        score = row["score"]
        if score is not None and not math.isfinite(score):
            raise ValueError("score must be finite")
        groups.setdefault(row["group"], []).append(score)
    result: list[dict[str, object]] = []
    for group, values in sorted(groups.items()):
        observed = [x for x in values if x is not None]
        result.append({"group": group, "rows": len(values), "count": len(observed),
                       "mean": sum(observed) / len(observed) if observed else None})
    return result
# endregion grouping


def tensor_bytes(shape: Sequence[int], bytes_per_element: int = 4) -> int:
    """Dense contiguous storage only. A scalar shape [] contains one value."""
    if (type(bytes_per_element) is not int or bytes_per_element < 1
            or any(type(d) is not int or d < 0 for d in shape)):
        raise ValueError("invalid shape or element size")
    size = math.prod(shape) * bytes_per_element
    if size > 2**53 - 1:
        raise ValueError("size exceeds shared safe integer range")
    return size


# region logits
def last_logits(data: Sequence[float], shape: Sequence[int]) -> list[list[float]]:
    if len(shape) != 3 or any(type(d) is not int or d < 1 for d in shape):
        raise ValueError("expected positive [batch, sequence, vocabulary]")
    batch, sequence, vocabulary = shape
    if len(data) != tensor_bytes(shape, 1) or not all(map(math.isfinite, data)):
        raise ValueError("data does not match shape")
    result: list[list[float]] = []
    for b in range(batch):
        start = (b * sequence + sequence - 1) * vocabulary
        result.append(list(data[start:start + vocabulary]))
    return result
# endregion logits


# Synthetic y = 2x + 1, not a model benchmark.
TRAINING_X = [-1, 0, 1, 2]
TRAINING_Y = [-1, 1, 3, 5]


# region gradient
def loss_gradient(w: float, b: float) -> dict[str, float]:
    errors = [w * x + b - y for x, y in zip(TRAINING_X, TRAINING_Y, strict=True)]
    n = len(errors)
    return {
        "loss": sum(e * e for e in errors) / n,
        "dw": 2 * sum(e * x for e, x in zip(errors, TRAINING_X, strict=True)) / n,
        "db": 2 * sum(errors) / n,
    }


def train(steps: int = 100, rate: float = 0.1) -> dict[str, float]:
    if type(steps) is not int or steps < 0 or not math.isfinite(rate) or rate <= 0:
        raise ValueError("invalid training controls")
    w, b = 0.0, 0.0
    for _ in range(steps):
        gradient = loss_gradient(w, b)
        w -= rate * gradient["dw"]
        b -= rate * gradient["db"]
        if not math.isfinite(loss_gradient(w, b)["loss"]):
            raise ValueError("training diverged")
    return {"w": w, "b": b, "loss": loss_gradient(w, b)["loss"]}
# endregion gradient


async def demo() -> None:
    async def label(i: int) -> str:
        return f"job-{i}"

    # region demo
    print("Synthetic fixtures; no network, GPU, or database server.")
    def compact(value: object) -> str:
        return json.dumps(value, separators=(",", ":"))

    print("job:", compact(parse_job({"title": "  demo  ", "limit": 3})))
    print("ordered:", ",".join(await ordered_labels([2, 1], label)))
    print("commit:", compact(database_demo("O'Reilly")))
    print("rollback:", compact(database_demo("discard me", True)))
    for g in group_means([
        {"group": "A", "score": 2}, {"group": "A", "score": None},
        {"group": "A", "score": 4}, {"group": "B", "score": None},
    ]):
        mean = "missing" if g["mean"] is None else f"{g['mean']:g}"
        print(f"group {g['group']}: rows={g['rows']} count={g['count']} mean={mean}")
    print("last logits:", compact(last_logits([0, 1, 2, 3, 4, 5], [1, 2, 3])))
    print("float32 bytes:", tensor_bytes([2, 3, 4]))
    fitted = train()
    w, b, loss = fitted["w"], fitted["b"], fitted["loss"]
    print(f"fit: w={w:.4f}", f"b={b:.4f}", f"loss={loss:.8f}")
    # endregion demo


if __name__ == "__main__":
    asyncio.run(demo())
