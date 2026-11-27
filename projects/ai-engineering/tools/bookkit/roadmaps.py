"""roadmap.sh snapshots, the coverage mapping in data/roadmap.json, and the coverage check."""

from __future__ import annotations

import json
import re
import sys
import urllib.request
from pathlib import Path
from typing import Callable

from bookkit.checks import Problem, _err
from bookkit.model import Book, BookError, _read_json

ROADMAPS: tuple[str, ...] = (
    "ai-engineer", "ai-agents", "prompt-engineering", "ai-red-teaming", "ai-product-builder",
    "mlops", "inference-engineering", "claude-code", "vibe-coding", "forward-deployed-engineer",
)
API_URL = "https://roadmap.sh/api/v1-official-roadmap/{slug}"
RAW_DIR = Path("data") / "roadmaps" / "raw"
ROADMAP_FILE = Path("data") / "roadmap.json"
# Spec §2 covers only "the LLM-related parts of MLOps"; every other roadmap is deep or overview (spec §1).
OUT_OF_SCOPE_ROADMAPS = frozenset({"mlops"})
# Spec §3: every AI Engineer topic must be taught in depth. Other topics may be overview; audit findings follow the log.
DEEP_ROADMAPS = frozenset({"ai-engineer"})
DEPTHS = frozenset({"deep", "overview", "out-of-scope"})


def fetch_roadmap(slug: str) -> dict:
    request = urllib.request.Request(API_URL.format(slug=slug), headers={"User-Agent": "ai-engineer-book-tools"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.loads(response.read().decode("utf-8"))


def extract_topics(raw: dict, slug: str) -> list[dict]:
    return [
        {"id": f"{slug}:{n['id']}", "label": n["data"]["label"], "roadmap": slug, "kind": n["type"]}
        for n in raw["nodes"]
        if n["type"] in ("topic", "subtopic")
    ]


def snapshot_file(root: Path, slug: str) -> Path:
    return Path(root) / RAW_DIR / f"{slug}.json"


def load_snapshot_topics(root: Path) -> list[dict]:
    """All topics of all snapshots; raises BookError (missing-file / json) rather than a traceback."""
    topics: list[dict] = []
    for slug in ROADMAPS:
        raw = _read_json(snapshot_file(root, slug), f"the {slug} snapshot")
        try:
            topics.extend(extract_topics(raw, slug))  # type: ignore[arg-type]
        except (KeyError, TypeError) as exc:
            raise BookError([_err("json", f"the {slug} snapshot has an unexpected shape: {exc!r}",
                                  str(RAW_DIR / f"{slug}.json"))]) from exc
    return topics


def load_roadmap(root: Path) -> dict:
    data = _read_json(Path(root) / ROADMAP_FILE, "roadmap.json")
    if not isinstance(data, dict) or not isinstance(data.get("topics"), list):
        raise BookError([_err("json", "roadmap.json must be an object with a 'topics' list", str(ROADMAP_FILE))])
    problems = [p for i, e in enumerate(data["topics"]) for p in _entry_problems(i, e)]
    if problems:
        raise BookError(problems)
    return data


def _entry_problems(index: int, entry: object) -> list[Problem]:
    """A roadmap.json entry needs string id, label and roadmap, a list of chapter ids and a known depth."""
    where = str(ROADMAP_FILE)
    if not isinstance(entry, dict):
        return [_err("roadmap-entry", f"topics[{index}] must be an object", where)]
    name = entry["id"] if isinstance(entry.get("id"), str) else f"topics[{index}]"
    problems = [_err("roadmap-entry", f"{name} needs a string {key}", where)
                for key in ("id", "label", "roadmap") if not isinstance(entry.get(key), str)]
    chapters = entry.get("chapters")
    if not isinstance(chapters, list) or not all(isinstance(c, str) for c in chapters):
        problems.append(_err("roadmap-entry", f"{name} needs a chapters list of ids", where))
    if entry.get("depth") not in DEPTHS:
        problems.append(_err("roadmap-entry", f"{name} has depth {entry.get('depth')!r}; want one of {sorted(DEPTHS)}", where))
    return problems


def _has_anchor(page: Path, topic_id: str) -> bool:
    try:
        text = page.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return False
    return re.search(r"""data-topic\s*=\s*(["'])%s\1""" % re.escape(topic_id), text) is not None


def check_roadmap(root: Path, book: Book, roadmap: dict, snapshot_topics: list[dict], final: bool) -> list[Problem]:
    problems: list[Problem] = []
    entries = roadmap.get("topics", [])
    by_id = {e["id"]: e for e in entries}
    chapter_ids = {c.id for c in (*book.chapters, *book.appendices)}

    for t in snapshot_topics:
        if t["id"] not in by_id:
            problems.append(_err("roadmap-missing-topic", f"{t['roadmap']} topic \"{t['label']}\" is not in roadmap.json", t["id"]))

    for e in entries:
        eid, rm, depth = e["id"], e.get("roadmap"), e.get("depth")
        chapters = e.get("chapters", [])
        label = e.get("label", eid)
        if depth == "out-of-scope":
            if rm not in OUT_OF_SCOPE_ROADMAPS:
                problems.append(_err("roadmap-out-of-scope-note", f"\"{label}\": only mlops topics may be out-of-scope", eid))
            elif not e.get("note"):
                problems.append(_err("roadmap-out-of-scope-note", f"\"{label}\" is out-of-scope without a note", eid))
        else:
            if not chapters:
                problems.append(_err("roadmap-unmapped", f"\"{label}\" has no chapters", eid))
            if rm in DEEP_ROADMAPS and depth != "deep":
                problems.append(_err("roadmap-not-deep", f"ai-engineer topic \"{label}\" must be deep, not {depth}", eid))
        for cid in chapters:
            if cid not in chapter_ids:
                problems.append(_err("roadmap-unknown-chapter", f"\"{label}\" maps to unknown chapter {cid}", eid))
                continue
            chapter = book.item(cid)
            if chapter.status == "finished" and not _has_anchor(Path(root) / chapter.path, eid):
                problems.append(_err("roadmap-topic-not-on-page",
                                     f"{cid} is finished but {chapter.path} has no data-topic=\"{eid}\"", eid))
            if final and chapter.status != "finished":
                problems.append(_err("roadmap-unfinished", f"\"{label}\" maps to {cid}, which is {chapter.status}", eid))
    return problems


def roadmap_problems(root: Path, book: Book, final: bool) -> list[Problem]:
    """Load the roadmap files and run the coverage check; load failures become Problems."""
    try:
        return check_roadmap(root, book, load_roadmap(root), load_snapshot_topics(root), final)
    except BookError as exc:
        return exc.problems


# ---- fetch-roadmaps ----

def refresh_snapshots(root: Path, fetch: Callable[[str], dict] = fetch_roadmap, out=print,
                      err: Callable[[str], None] | None = None) -> int:
    """Fetch each roadmap. A missing snapshot is written; an existing one is never overwritten, only diffed.

    Failures are Problems printed through `err` (default: stderr); the exit code is 1 if any occurred."""
    if err is None:
        def err(text: str) -> None:
            print(text, file=sys.stderr)

    failed = 0
    for slug in ROADMAPS:
        target = snapshot_file(root, slug)
        try:
            live = fetch(slug)
        except Exception as exc:  # network, HTTP or JSON failure: report and carry on
            err(_err("fetch-failed", f"{slug}: fetch failed: {exc}", slug).format())
            failed += 1
            continue
        try:
            if not target.exists():
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(json.dumps(live, ensure_ascii=False, indent=1), encoding="utf-8")
                out(f"{slug}: no snapshot, wrote {target.relative_to(root)}")
                continue
            old = {t["label"] for t in extract_topics(json.loads(target.read_text(encoding="utf-8")), slug)}
            new = {t["label"] for t in extract_topics(live, slug)}
        except (OSError, ValueError, KeyError, TypeError) as exc:
            err(_err("fetch-failed", f"{slug}: cannot update the snapshot: {exc}", str(RAW_DIR / f"{slug}.json")).format())
            failed += 1
            continue
        added, removed = sorted(new - old), sorted(old - new)
        out(f"{slug}: snapshot kept; +{len(added)} -{len(removed)} since the snapshot")
        for label in added:
            out(f"  + {label}")
        for label in removed:
            out(f"  - {label}")
    return 1 if failed else 0


# ---- one-off mechanical mapping (pass 1 of Task 4) ----

def _norm(text: str) -> str:
    return " ".join(re.sub(r"[^a-z0-9]+", " ", text.lower()).split())


def _split_top(text: str) -> list[str]:
    parts, depth, cur = [], 0, ""
    for ch in text:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth = max(0, depth - 1)
        if ch == "," and depth == 0:
            parts.append(cur)
            cur = ""
        else:
            cur += ch
    parts.append(cur)
    return [p.strip() for p in parts if p.strip()]


def spec_topic_labels(spec_md: str) -> dict[str, list[str]]:
    """Chapter id -> candidate labels from the `- **Topics:**` line of each `**Ch N. …**` block in §3."""
    out: dict[str, list[str]] = {}
    chapter: str | None = None
    for line in spec_md.splitlines():
        m = re.match(r"\*\*Ch (\d+)\.", line)
        if m:
            chapter = f"c{m.group(1)}"
            continue
        if line.startswith("#"):
            chapter = None
        if chapter and line.startswith("- **Topics:**"):
            body = line[len("- **Topics:**"):].strip().rstrip(".")
            labels: list[str] = []
            for item in _split_top(body):
                labels.append(item)
                inner = re.search(r"\((.*)\)", item)
                labels.append(re.sub(r"\(.*?\)", "", item).strip())
                if inner:
                    labels.extend(_split_top(inner.group(1)))
            out.setdefault(chapter, []).extend(labels)
    return out


def map_from_spec(spec_md: str, topics: list[dict]) -> dict[str, list[str]]:
    """Topic id -> chapters whose Topics line names it: exact case-insensitive match, then punctuation-stripped."""
    chapter_labels = spec_topic_labels(spec_md)
    exact = {c: {x.lower() for x in labels} for c, labels in chapter_labels.items()}
    loose = {c: {_norm(x) for x in labels} for c, labels in chapter_labels.items()}
    mapped: dict[str, list[str]] = {}
    for t in topics:
        label = t["label"]
        hits = [c for c in chapter_labels if label.lower() in exact[c]]
        if not hits:
            hits = [c for c in chapter_labels if _norm(label) and _norm(label) in loose[c]]
        if hits:
            mapped[t["id"]] = sorted(hits, key=lambda c: int(c[1:]))
    return mapped
