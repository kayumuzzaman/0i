from typing import TypedDict


class Completion(TypedDict):
    text: str
    reason: str


class Summary(TypedDict):
    runs: int
    completed: int
    unique: int
    meanWords: float


def summarize(rows: list[Completion]) -> Summary:
    if not rows:
        raise ValueError("no observations")
    accepted = [
        " ".join(r["text"].split())
        for r in rows
        if r["reason"] == "stop" and r["text"].strip()
    ]
    return {
        "runs": len(rows),
        "completed": len(accepted),
        "unique": len(set(accepted)),
        "meanWords": sum(len(text.split()) for text in accepted) / len(accepted)
        if accepted
        else 0,
    }
