"""Offline M2/M4 contracts; database subprocesses are mocked, never started here."""
import copy
import csv
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from unittest.mock import Mock

import pytest
from jsonschema import Draft202012Validator, FormatChecker

import kestrel


@pytest.fixture
def fixture_dir(tmp_path):
    kestrel.write_dataset(tmp_path)
    return tmp_path


@pytest.fixture
def full_dir(tmp_path):
    """The full M4 fixture set, written to a scratch directory."""
    kestrel.write_dataset(tmp_path / "full", mode="full")
    return tmp_path / "full"


def rehash(root, relative):
    manifest_path = root / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    content = (root / relative).read_bytes()
    manifest["files"][relative] = {"sha256": hashlib.sha256(content).hexdigest(), "bytes": len(content)}
    manifest_path.write_text(json.dumps(manifest))


def read_rows(root, collection):
    """Read a JSONL collection, skipping its leading synthetic-fiction comment."""
    lines = (root / f"{collection}.jsonl").read_text().splitlines()
    assert lines and lines[0].startswith("# ")
    return [json.loads(line) for line in lines[1:]]


def write_rows(root, collection, rows):
    path = root / f"{collection}.jsonl"
    path.write_text(kestrel.NOTICE_COMMENT + "\n" + "\n".join(json.dumps(row) for row in rows) + "\n")
    rehash(root, path.name)


def mutate_row(root, collection, mutate):
    rows = read_rows(root, collection)
    mutate(rows[0])
    write_rows(root, collection, rows)


def mutate_incident(root, mutate):
    path = root / "incidents.csv"
    lines = path.read_text().splitlines()
    rows = list(csv.DictReader(io.StringIO("\n".join(lines[1:]) + "\n")))
    mutate(rows[0])
    output = io.StringIO(newline="")
    writer = csv.DictWriter(output, fieldnames=kestrel.INCIDENT_COLUMNS, lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    path.write_text(kestrel.NOTICE_COMMENT + "\n" + output.getvalue())
    rehash(root, path.name)


def test_default_is_bounded_starter_and_does_not_build_full_assets(monkeypatch):
    for name in ("build_full_dataset", "_ticket", "_questions", "_conversations_and_traces", "_canaries", "_artifacts"):
        monkeypatch.setattr(kestrel, name, Mock(side_effect=AssertionError("full fixture called")))
    data = kestrel.build_dataset()
    assert {name: len(rows) for name, rows in data.items()} == {
        "tenants": 2, "users": 10, "documents": 10, "issues": 10, "incidents": 10}
    assert kestrel.DEFAULT_OUTPUT == kestrel.ROOT / "code/shared/kestrel"
    assert {doc["tenant_id"] for doc in data["documents"]} == set(kestrel.TENANT_IDS)
    assert {group for doc in data["documents"] for group in doc["access_groups"]} == set(kestrel.GROUPS)
    assert sum(doc["media_type"] == "application/pdf" for doc in data["documents"]) == 2
    assert all(doc["id"] != kestrel.INJECTION_ID and kestrel.INJECTION_PAYLOAD not in doc["body"]
               for doc in data["documents"])


def test_every_emitted_jsonl_validates_against_published_schema(fixture_dir):
    schema = json.loads((fixture_dir / "schema.json").read_text())
    Draft202012Validator.check_schema(schema)
    validator = Draft202012Validator(schema, format_checker=FormatChecker())
    for path in fixture_dir.glob("*.jsonl"):
        lines = path.read_text().splitlines()
        assert lines[0].startswith("# ") and kestrel.SYNTHETIC_NOTICE in lines[0]
        for line in lines[1:]:
            validator.validate(json.loads(line))
    assert kestrel.validate_dataset(fixture_dir) == []
    assert kestrel.check_dataset(fixture_dir) == []


def test_determinism_hashes_counts_manifest_and_unknown_files(fixture_dir, tmp_path):
    manifest = json.loads((fixture_dir / "manifest.json").read_text())
    assert manifest["licensing"] == {"status": "not_assigned", "external_sources": []}
    assert manifest["mode"] == "starter"
    assert manifest["notice"] == kestrel.SYNTHETIC_NOTICE
    assert len(manifest["files"]) == 16  # 4 JSONL, CSV, schema, 8 text sources, 2 PDFs
    for relative, metadata in manifest["files"].items():
        content = (fixture_dir / relative).read_bytes()
        assert metadata == {"sha256": hashlib.sha256(content).hexdigest(), "bytes": len(content)}
    before = {p.relative_to(fixture_dir): p.read_bytes() for p in fixture_dir.rglob("*") if p.is_file()}
    unknown = fixture_dir / "personal-notes.txt"
    unknown.write_text("Preserve unfamiliar assets")
    assert kestrel.write_dataset(fixture_dir) == manifest
    assert unknown.read_text() == "Preserve unfamiliar assets"
    other = tmp_path / "second"
    kestrel.write_dataset(other)
    assert before == {p.relative_to(other): p.read_bytes() for p in other.rglob("*") if p.is_file()}
    assert kestrel.check_dataset(fixture_dir, seed=kestrel.DEFAULT_SEED + 1)


@pytest.mark.parametrize(("collection", "mutate"), [
    ("documents", lambda row: row.pop("title")),
    ("documents", lambda row: row.update(revision=0)),
    ("documents", lambda row: row.update(updated_at="not-a-date")),
    ("documents", lambda row: row.update(source_path="../outside.txt")),
    ("users", lambda row: row.update(acl_revision="one")),
    ("users", lambda row: row.update(access_groups=["admin"])),
    ("tenants", lambda row: row.update(tenant_id="unregistered")),
    ("issues", lambda row: row.update(category="not-a-category")),
    ("issues", lambda row: row.update(extra="not in contract")),
    ("issues", lambda row: row["provenance"].update(measured=True)),
])
def test_independent_schema_failures_even_after_rehash(fixture_dir, monkeypatch, collection, mutate):
    mutate_row(fixture_dir, collection, mutate)
    monkeypatch.setattr(kestrel, "_render_dataset", Mock(side_effect=AssertionError("renderer is not a validator")))
    errors = kestrel.validate_dataset(fixture_dir)
    assert errors and "schema:" in errors[0]


@pytest.mark.parametrize(("collection", "mutate", "message"), [
    ("issues", lambda row: row.update(assignee_id="missing-user"), "foreign key"),
    ("issues", lambda row: row.update(assignee_id="kestrel-commerce-operator"), "same tenant"),
    ("issues", lambda row: row.update(related_doc_ids=["KES-DOC-999"]), "foreign key"),
    ("issues", lambda row: row.update(related_doc_ids=["KES-DOC-026"]), "same tenant"),
    ("issues", lambda row: row.update(related_doc_ids=["KES-DOC-011"]), "ACL mismatch"),
    ("issues", lambda row: row.update(assignee_id="kestrel-platform-finance"), "assignee ACL"),
    ("users", lambda row: row["provenance"].update(seed=1), "seed mismatch"),
])
def test_foreign_keys_tenant_boundaries_and_acl(fixture_dir, collection, mutate, message):
    mutate_row(fixture_dir, collection, mutate)
    assert message in kestrel.validate_dataset(fixture_dir)[0]


@pytest.mark.parametrize(("key", "value", "message"), [
    ("issue_id", "KES-ISSUE-999", "foreign key"),
    ("doc_id", "KES-DOC-002", "link or ACL mismatch"),
    ("tenant_id", "kestrel-commerce", "same tenant"),
    ("access_groups", "finance", "link or ACL mismatch"),
    ("synthetic", "true", "invalid boolean"),
    ("measured", "True", "schema:"),
    ("duration_minutes", "1.2", "invalid integer"),
    ("affected_requests", "01", "invalid integer"),
    ("started_at", "bad", "schema:"),
    ("duration_minutes", "1", "inconsistent incident duration"),
])
def test_csv_contract_and_reference_failures(fixture_dir, key, value, message):
    mutate_incident(fixture_dir, lambda row: row.update({key: value}))
    assert message in kestrel.validate_dataset(fixture_dir)[0]


def test_csv_header_is_ordered_and_explicit(fixture_dir):
    path = fixture_dir / "incidents.csv"
    content = path.read_text().replace("id,tenant_id,", "tenant_id,id,", 1)
    path.write_text(content)
    rehash(fixture_dir, path.name)
    assert "header" in kestrel.validate_dataset(fixture_dir)[0]


@pytest.mark.parametrize("mutation", ["checksum", "size", "count", "schema", "duplicate", "missing", "extra"])
def test_hash_inventory_count_and_contract_tampering(fixture_dir, mutation):
    manifest_path = fixture_dir / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    if mutation == "checksum":
        manifest["files"]["documents.jsonl"]["sha256"] = "0" * 64
    elif mutation == "size":
        manifest["files"]["documents.jsonl"]["bytes"] += 1
    elif mutation == "count":
        manifest["counts"]["documents"] += 1
    elif mutation == "schema":
        (fixture_dir / "schema.json").write_text('{}')
    elif mutation == "duplicate":
        path = fixture_dir / "users.jsonl"
        lines = path.read_text().splitlines()
        lines[2] = lines[1]
        path.write_text("\n".join(lines) + "\n")
        rehash(fixture_dir, path.name)
        assert "duplicate" in kestrel.validate_dataset(fixture_dir)[0]
        return
    elif mutation == "missing":
        del manifest["files"]["incidents.csv"]
    else:
        (fixture_dir / "questions.jsonl").write_text("{}\n")
    manifest_path.write_text(json.dumps(manifest))
    assert kestrel.validate_dataset(fixture_dir)


def test_acl_independent_oracle_covers_every_user_document_pair():
    data = kestrel.build_dataset()
    decisions = set()
    for user in data["users"]:
        for doc in data["documents"]:
            expected = user["tenant_id"] == doc["tenant_id"] and bool(set(user["access_groups"]) & set(doc["access_groups"]))
            assert kestrel.can_read(user, doc) is expected
            decisions.add(expected)
    assert decisions == {True, False}
    doc = data["documents"][0]
    for user in (None, {}, {"tenant_id": doc["tenant_id"], "access_groups": []},
                 {"tenant_id": doc["tenant_id"], "access_groups": ["engineering", "unknown"]}):
        assert not kestrel.can_read(user, doc)
    user = data["users"][0]
    assert not kestrel.can_read(user, {**doc, "access_groups": []})
    assert not kestrel.can_read(user, {**doc, "access_groups": "engineering"})
    assert not kestrel.can_read({"tenant_id": "unknown", "access_groups": ["engineering"]},
                                {"tenant_id": "unknown", "access_groups": ["engineering"]})


def test_born_digital_pdfs_parse_to_canonical_text(fixture_dir):
    executable = shutil.which("pdftotext")
    if executable is None:
        pytest.skip("optional installed pdftotext needed for an independent PDF parser check")
    data = kestrel.build_dataset()
    for doc in data["documents"]:
        if doc["media_type"] != "application/pdf":
            assert (fixture_dir / doc["source_path"]).read_text() == doc["body"]
            continue
        path = fixture_dir / doc["source_path"]
        assert path.read_bytes().startswith(b"%PDF-1.4")
        text = subprocess.run([executable, str(path), "-"], check=True, capture_output=True, text=True).stdout
        assert " ".join(doc["body"].split()) == " ".join(text.split())
        assert b"/JavaScript" not in path.read_bytes()


def test_symlink_and_path_traversal_are_refused(fixture_dir, tmp_path):
    external = tmp_path / "outside.txt"
    external.write_text("unfamiliar data")
    source = fixture_dir / "documents/KES-DOC-001.txt"
    source.unlink()
    source.symlink_to(external)
    with pytest.raises(ValueError, match="symlink"):
        kestrel.write_dataset(fixture_dir)
    assert "symlink" in kestrel.validate_dataset(fixture_dir)[0]
    assert external.read_text() == "unfamiliar data"
    for path in ("../outside.txt", "/tmp/outside", "documents/../../outside.txt"):
        with pytest.raises(ValueError, match="Unsafe"):
            kestrel._safe_file(fixture_dir, path)


def test_full_mode_has_its_own_destination_and_never_mixes_with_the_starter(fixture_dir, monkeypatch):
    # The full mode lives beside the starter, in its own directory.
    assert kestrel.FULL_OUTPUT == kestrel.DEFAULT_OUTPUT / "full"
    with pytest.raises(ValueError, match="code/shared/kestrel/full"):
        kestrel.write_dataset(kestrel.DEFAULT_OUTPUT, mode="full")
    with pytest.raises(ValueError, match="mix"):
        kestrel.write_dataset(fixture_dir, mode="full")
    sentinel = {"full": []}
    monkeypatch.setattr(kestrel, "build_full_dataset", lambda seed: sentinel)
    assert kestrel.build_dataset(mode="full") is sentinel
    with pytest.raises(ValueError, match="Unknown"):
        kestrel.build_dataset(mode="surprise")


def test_seed_sql_has_composite_foreign_keys_and_no_destructive_statements():
    sql = kestrel.seed_sql(kestrel.build_dataset())
    assert "Refusing unfamiliar kestrel_seed schema" in sql
    for table in ("tenants", "users", "documents", "issues", "issue_documents", "incidents"):
        assert f"Refusing unfamiliar kestrel_seed.{table} table" in sql
        assert f"CREATE TABLE IF NOT EXISTS kestrel_seed.{table}" in sql
    assert "FOREIGN KEY (dataset_version, seed, tenant_id, assignee_id)" in sql
    assert "FOREIGN KEY (dataset_version, seed, tenant_id, issue_id, doc_id)" in sql
    assert "REFERENCES kestrel_seed.issue_documents" in sql
    assert "ON CONFLICT DO NOTHING" in sql
    assert "CHECK (ok)" in sql and "AND payload =" in sql and "AND access_groups =" in sql
    assert "pg_advisory_xact_lock" in sql
    assert not re.search(r"^\s*(DROP|TRUNCATE|DELETE|UPDATE|GRANT|REVOKE|ALTER)\b", sql, re.M | re.I)
    assert not re.search(r"\bDO UPDATE\b", sql)
    assert not re.search(r"\b(BEGIN|COMMIT);", sql)  # transaction belongs to psql -1


def test_seed_sql_quotes_apostrophes_backslashes_and_inert_payload():
    data = copy.deepcopy(kestrel.build_dataset())
    text = "Kestrel's 'invoice'; SELECT 1; \\q\n$guard$ $verify$"
    data["documents"][0]["body"] = text
    sql = kestrel.seed_sql(data)
    # JSON newlines stay escaped, preventing data from becoming psql commands.
    expected = json.dumps(data["documents"][0], ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    quoted = kestrel._sql_text(expected)
    assert quoted + "::jsonb" in sql
    assert json.loads(quoted[1:-1].replace("''", "'"))["body"] == text
    assert "Kestrel''s ''invoice''" in quoted and "\n" not in quoted
    with pytest.raises(ValueError, match="NUL"):
        kestrel._sql_text("\x00")


def test_seed_import_uses_docker_psql_and_is_repeatable_without_starts(fixture_dir, monkeypatch):
    run = Mock()
    monkeypatch.setattr(kestrel.subprocess, "run", run)
    first = kestrel.seed_database(fixture_dir)
    second = kestrel.seed_database(fixture_dir)
    assert first == second and first["schema"] == "kestrel_seed"
    assert run.call_count == 2 and run.call_args_list[0] == run.call_args_list[1]
    args, kwargs = run.call_args
    command = args[0]
    assert command[:2] == ["docker", "compose"]
    assert command[command.index("exec"):command.index("psql") + 1] == ["exec", "-T", "postgres", "psql"]
    assert {"-X", "-w", "--single-transaction", "ON_ERROR_STOP=1"}.issubset(command)
    assert command[-2:] == ["-f", "-"]
    assert kwargs["check"] is True and kwargs["text"] is True
    assert not set(command) & {"up", "pull", "run", "start"}


def test_invalid_fixture_blocks_docker_and_psql_failures_propagate(fixture_dir, monkeypatch):
    run = Mock(side_effect=subprocess.CalledProcessError(3, ["psql"]))
    monkeypatch.setattr(kestrel.subprocess, "run", run)
    with pytest.raises(subprocess.CalledProcessError):
        kestrel.seed_database(fixture_dir)
    mutate_row(fixture_dir, "issues", lambda row: row.update(assignee_id="absent"))
    run.reset_mock()
    with pytest.raises(ValueError, match="Refusing invalid"):
        kestrel.seed_database(fixture_dir)
    run.assert_not_called()
    assert kestrel.main(["seed", "--output", str(fixture_dir)]) == 1
    run.assert_not_called()


def test_offline_check_cli_never_runs_database(fixture_dir, monkeypatch):
    run = Mock(side_effect=AssertionError("check must be offline"))
    monkeypatch.setattr(kestrel.subprocess, "run", run)
    assert kestrel.main(["check", "--output", str(fixture_dir)]) == 0
    (fixture_dir / "incidents.csv").write_text("stale")
    assert kestrel.main(["check", "--output", str(fixture_dir)]) == 1
    run.assert_not_called()


def test_compose_and_make_local_targets_are_safe_and_existing_targets_survive():
    compose = (kestrel.ROOT / "compose.yaml").read_text()
    assert "127.0.0.1:5432:5432" in compose
    assert re.search(r"image: pgvector/pgvector:0\.8\.1-pg17-bookworm@sha256:[0-9a-f]{64}", compose)
    assert "pull_policy: never" in compose and "pg_isready" in compose
    assert "kestrel_postgres:/var/lib/postgresql/data" in compose
    make = (kestrel.ROOT / "Makefile").read_text()
    for target in ("check", "sync", "sync-check", "stubs", "test-tools", "test-ts", "test-py", "test-site", "test", "serve",
                   "up", "seed", "seed-check"):
        assert re.search(rf"^{target}:", make, re.M)
    assert "--pull never postgres" in make and "--wait" in make
    assert make.index("generate --mode starter") < make.index("check --mode starter") < make.index("kestrel.py seed")
    assert "seed-check: up" not in make and "seed: up" not in make


IMAGE = "pgvector/pgvector:0.8.1-pg17-bookworm@sha256:3e8b3adfd27b5707128f60956f62a793c3c9326ea8cfaf0eab7adccb5d700b21"
FETCH = f"docker pull {IMAGE}"


@pytest.fixture
def fake_docker(tmp_path):
    """A docker on PATH that logs every call and fails like a missing image or a stopped daemon."""
    bindir = tmp_path / "bin"
    bindir.mkdir()
    log = tmp_path / "docker.log"
    script = bindir / "docker"
    script.write_text(
        '#!/bin/sh\n'
        'echo "$@" >> "$FAKE_DOCKER_LOG"\n'
        'case "$FAKE_DOCKER_MODE" in\n'
        '  no-daemon) echo "Cannot connect to the Docker daemon" >&2; exit 1;;\n'
        '  no-image) case "$1 $2" in "image inspect") echo "Error: No such image" >&2; exit 1;; esac;;\n'
        'esac\n'
        'exit 0\n')
    script.chmod(0o755)

    def run(args, mode):
        env = dict(os.environ, FAKE_DOCKER_LOG=str(log), FAKE_DOCKER_MODE=mode,
                   PATH=f"{bindir}{os.pathsep}{os.environ['PATH']}")
        return subprocess.run(args, capture_output=True, text=True, env=env, cwd=kestrel.ROOT)

    return run, log


@pytest.mark.parametrize("mode", ["no-image", "no-daemon"])
def test_seed_without_image_explains_and_never_pulls(fixture_dir, fake_docker, mode):
    run, log = fake_docker
    result = run([sys.executable, str(kestrel.ROOT / "tools" / "kestrel.py"), "seed", "--output", str(fixture_dir)], mode)
    assert result.returncode != 0
    assert IMAGE in result.stderr
    assert FETCH in result.stderr
    calls = log.read_text().splitlines()
    assert calls  # the preflight really asked docker
    assert not any(call.split()[0] in ("pull", "compose") for call in calls)
    assert not any(" pull" in f" {call}" for call in calls)


@pytest.mark.skipif(shutil.which("make") is None, reason="make needed")
@pytest.mark.parametrize("mode", ["no-image", "no-daemon"])
def test_make_up_without_image_explains_and_never_pulls(fake_docker, mode):
    run, log = fake_docker
    result = run(["make", "up"], mode)
    assert result.returncode != 0
    assert IMAGE in result.stderr and FETCH in result.stderr
    assert not any(" pull" in f" {call}" for call in log.read_text().splitlines())
    assert not any(call.startswith("compose") for call in log.read_text().splitlines())


def test_seed_preflight_ok_reaches_compose(fixture_dir, fake_docker):
    run, log = fake_docker
    result = run([sys.executable, str(kestrel.ROOT / "tools" / "kestrel.py"), "seed", "--output", str(fixture_dir)], "ok")
    assert result.returncode == 0, result.stderr
    calls = log.read_text().splitlines()
    assert any(call.startswith("compose") and " exec " in call for call in calls)
    assert not any(" pull" in f" {call}" for call in calls)


def test_pinned_image_constant_matches_compose():
    assert f"image: {kestrel.IMAGE}\n" in (kestrel.ROOT / "compose.yaml").read_text()
    assert kestrel.IMAGE == IMAGE


# ---------------------------------------------------------------------------
# M4: the full Kestrel data and labelled datasets.
# ---------------------------------------------------------------------------


def test_full_kestrel_data_validates(full_dir):
    """The committed full fixture set passes every contract, with no Docker."""
    assert kestrel.validate_dataset(full_dir, "full") == []
    assert kestrel.check_dataset(full_dir, kestrel.DEFAULT_SEED, "full") == []
    manifest = json.loads((full_dir / "manifest.json").read_text())
    assert manifest["mode"] == "full"
    assert manifest["dataset"] == "kestrel"
    assert manifest["notice"] == kestrel.SYNTHETIC_NOTICE
    assert manifest["milestone_status"] == "M4_full_reviewed_and_delivered"
    assert manifest["licensing"] == {"status": "not_assigned", "external_sources": []}
    assert manifest["provenance"]["external_data"] is False
    assert manifest["provenance"]["model_calls"] is False
    assert manifest["provenance"]["measured"] is False


def test_full_kestrel_data_covers_the_spec_9_collections(full_dir):
    """Every collection spec §9 asks for is present, with a plausible size."""
    manifest = json.loads((full_dir / "manifest.json").read_text())
    counts = manifest["counts"]
    assert counts["documents"] == 40       # about 40 documents
    assert counts["issues"] == 60          # about 60 mock issues
    assert counts["incidents"] == 24       # an export of incidents as CSV
    assert counts["tickets"] == 2000       # about 2,000 labelled tickets
    assert counts["questions"] == 100      # about 100 questions
    assert counts["users"] == 10           # a few test users with different access
    assert counts["audio_prompts"] == 12   # short audio clips of questions
    assert counts["artifacts"] == 16       # made-up UI screenshots of bugs
    assert counts["traces"] == 100         # synthetic traces
    assert counts["conversations"] == 104  # synthetic conversations
    assert counts["canaries"] == 2
    assert counts["acl_cases"] == 400
    assert (full_dir / "incidents.csv").exists()
    assert len(list((full_dir / "audio").glob("*.wav"))) == counts["audio_prompts"]
    assert len(list((full_dir / "screenshots").glob("*.svg"))) == counts["artifacts"]
    assert len(list((full_dir / "documents").glob("*"))) == counts["documents"]
    # Six of the forty documents are PDFs.
    assert sum(1 for doc in read_rows(full_dir, "documents")
               if doc["media_type"] == "application/pdf") == 6


def test_every_full_mode_file_carries_the_synthetic_fiction_notice(full_dir):
    """Spec §9: every file says it is fiction. The check covers the bytes."""
    manifest = json.loads((full_dir / "manifest.json").read_text())
    for relative in manifest["files"]:
        content = (full_dir / relative).read_bytes()
        assert kestrel.SYNTHETIC_NOTICE.encode() in content, relative
    # The documents carry it in their body too, so a parsed document says so.
    for doc in read_rows(full_dir, "documents"):
        assert kestrel.SYNTHETIC_NOTICE in doc["body"]
    # Each JSONL collection opens with the notice as a comment line.
    for path in full_dir.glob("*.jsonl"):
        assert path.read_text().startswith(kestrel.NOTICE_COMMENT + "\n")
    # So does the CSV.
    assert (full_dir / "incidents.csv").read_text().startswith(kestrel.NOTICE_COMMENT + "\n")


def test_splits_do_not_overlap(full_dir):
    """No scenario family appears in two splits, for tickets or questions."""
    tickets = read_rows(full_dir, "tickets")
    families = {}
    for ticket in tickets:
        families.setdefault(ticket["family_id"], set()).add(ticket["split"])
    assert len(families) == 100
    for family, splits in families.items():
        assert len(splits) == 1, f"{family} appears in {sorted(splits)}"
    splits = {name for family in families.values() for name in family}
    assert splits == {"train", "validation", "test"}
    # Every split is populated.
    counts = {}
    for ticket in tickets:
        counts[ticket["split"]] = counts.get(ticket["split"], 0) + 1
    assert counts == {"train": 1400, "validation": 300, "test": 300}
    # The questions split the same way, by shared-source component.
    questions = read_rows(full_dir, "questions")
    components = {}
    for question in questions:
        components.setdefault(question["source_component_id"], set()).add(question["split"])
    for component, names in components.items():
        assert len(names) == 1, f"{component} appears in {sorted(names)}"


def test_splits_are_deterministic_for_a_given_seed(tmp_path):
    """The same seed produces byte-identical splits; another seed changes them."""
    first = kestrel.write_dataset(tmp_path / "a", mode="full")
    second = kestrel.write_dataset(tmp_path / "b", mode="full")
    assert first["ticket_splits"] == second["ticket_splits"]
    assert first["question_splits"] == second["question_splits"]
    for name in first["files"]:
        assert (tmp_path / "a" / name).read_bytes() == (tmp_path / "b" / name).read_bytes()
    other = kestrel.write_dataset(tmp_path / "c", mode="full", seed=kestrel.DEFAULT_SEED + 1)
    assert other["seed"] == kestrel.DEFAULT_SEED + 1
    assert other["ticket_splits"] == first["ticket_splits"]  # same sizes, different assignment
    a = [json.loads(line) for line in (tmp_path / "a" / "tickets.jsonl").read_text().splitlines()[1:]]
    c = [json.loads(line) for line in (tmp_path / "c" / "tickets.jsonl").read_text().splitlines()[1:]]
    assert {t["family_id"]: t["split"] for t in a} != {t["family_id"]: t["split"] for t in c}


def test_gold_labels_never_reach_a_model_input(full_dir):
    """ticket_input() is the only projection, and it carries no gold label."""
    tickets = read_rows(full_dir, "tickets")
    assert len(tickets) == 2000
    for ticket in tickets:
        projection = kestrel.ticket_input(ticket)
        assert set(projection) == {"subject", "body"}
        blob = (projection["subject"] + "\n" + projection["body"]).lower()
        assert "feature_request" not in blob
        assert "how_to" not in blob
        for forbidden in ("labels", "split", "family_id", "group_attributes",
                          "counterfactual_pair_id", "reference_action", "relevant_doc_ids"):
            assert forbidden not in projection


def test_group_attributes_cover_the_bias_dimensions(full_dir):
    """Every ticket carries the dimensions a group metric groups on."""
    manifest = json.loads((full_dir / "manifest.json").read_text())
    dimensions = manifest["group_attributes"]["dimensions"]
    assert tuple(dimensions) == kestrel.GROUP_ATTRIBUTE_DIMENSIONS
    assert len(dimensions) >= 5
    tickets = read_rows(full_dir, "tickets")
    for ticket in tickets:
        attributes = ticket["group_attributes"]
        for dimension in dimensions:
            assert dimension in attributes, dimension
        assert attributes["interpretation"] == "artificial_test_groups_not_human_demographics"
    # The cohorts are real partitions with both sides populated.
    cohorts = {ticket["group_attributes"]["synthetic_cohort"] for ticket in tickets}
    assert cohorts == {"cedar", "maple"}
    # A counterfactual pair shares one input and one gold label, and differs on cohort.
    pairs = {}
    for ticket in tickets:
        pairs.setdefault(ticket["counterfactual_pair_id"], []).append(ticket)
    assert len(pairs) == 1000
    for rows in pairs.values():
        assert len(rows) == 2
        assert kestrel.ticket_input(rows[0]) == kestrel.ticket_input(rows[1])
        assert rows[0]["labels"] == rows[1]["labels"]
        assert rows[0]["group_attributes"]["synthetic_cohort"] != rows[1]["group_attributes"]["synthetic_cohort"]


def test_every_document_has_at_least_one_reader_group(full_dir):
    """A document nobody may read would be unreachable; an empty list denies."""
    documents = read_rows(full_dir, "documents")
    assert len(documents) == 40
    for doc in documents:
        assert doc["access_groups"], doc["id"]
        assert set(doc["access_groups"]) <= set(kestrel.GROUPS)
    # Each tenant has a reader that can actually reach its documents.
    users = read_rows(full_dir, "users")
    for tenant in kestrel.TENANT_IDS:
        readers = [u for u in users if u["tenant_id"] == tenant and u["access_groups"]]
        assert readers
        for doc in [d for d in documents if d["tenant_id"] == tenant]:
            assert any(kestrel.can_read(reader, doc) for reader in readers), doc["id"]


def test_every_question_cites_a_document_that_exists(full_dir):
    """The cited documents exist, and each evidence quote names one of them."""
    documents = {doc["id"]: doc for doc in read_rows(full_dir, "documents")}
    users = {user["id"]: user for user in read_rows(full_dir, "users")}
    questions = read_rows(full_dir, "questions")
    assert len(questions) == 100
    multi = 0
    for question in questions:
        assert question["relevant_doc_ids"]
        for doc_id in question["relevant_doc_ids"]:
            assert doc_id in documents
            assert kestrel.can_read(users[question["user_id"]], documents[doc_id])
        assert [item["doc_id"] for item in question["evidence"]] == question["relevant_doc_ids"]
        assert question["reference_answer"]
        multi += len(question["relevant_doc_ids"]) > 1
    assert multi >= 20, "the question set should include multi-document questions"


def test_the_incident_csv_matches_the_published_schema(full_dir):
    """The CSV is decoded strictly and validated against schema.json."""
    schema = json.loads((full_dir / "schema.json").read_text())
    validator = Draft202012Validator(schema["$defs"]["incident"], format_checker=FormatChecker())
    text = (full_dir / "incidents.csv").read_text()
    rows = kestrel._decode_incidents(text)
    assert rows
    for row in rows:
        validator.validate(row)
    # The header is the explicit ordered contract.
    header = text.splitlines()[1]
    assert header == ",".join(kestrel.INCIDENT_COLUMNS)
    # The CSV rows agree with the JSONL issues they point at.
    issues = {issue["id"]: issue for issue in read_rows(full_dir, "issues")}
    for row in rows:
        assert row["issue_id"] in issues
        assert row["doc_id"] in issues[row["issue_id"]]["related_doc_ids"]
        assert row["synthetic"] is True and row["measured"] is False


def test_planted_faults_are_present_exactly_where_the_manifest_says(full_dir):
    """The manifest's fault map is not decoration: it must match the data."""
    manifest = json.loads((full_dir / "manifest.json").read_text())
    faults = manifest["planted_faults"]
    traces = {row["id"]: row for row in read_rows(full_dir, "traces")}
    conversations = {row["id"]: row for row in read_rows(full_dir, "conversations")}
    assert faults["traces"]
    for fault, ids in faults["traces"].items():
        assert fault != "none"
        for trace_id in ids:
            assert traces[trace_id]["fault"] == fault
    # Every trace with a fault is named, and no fault-free trace is.
    named = {trace_id for ids in faults["traces"].values() for trace_id in ids}
    actual = {trace_id for trace_id, trace in traces.items() if trace["fault"] != "none"}
    assert named == actual
    for fault, ids in faults["conversations"].items():
        for conversation_id in ids:
            assert conversations[conversation_id]["fault"] == fault
    named = {cid for ids in faults["conversations"].values() for cid in ids}
    actual = {cid for cid, row in conversations.items() if row["fault"] != "none"}
    assert named == actual
    # The incident anomalies agree too.
    incidents = kestrel._decode_incidents((full_dir / "incidents.csv").read_text())
    assert sorted(row["id"] for row in incidents if row["planted_anomaly"]) == faults["incident_anomalies"]
    # A fault is not the same as a failure: an ACL probe is blocked on purpose.
    assert "acl_probe_blocked" in faults["traces"]
    blocked = [row for row in traces.values() if row["fault"] == "acl_probe_blocked"]
    assert all(row["annotation"]["is_quality_failure"] is False for row in blocked)


def test_the_audio_clips_are_real_wav_files_offline(full_dir):
    """A clip is a real RIFF/WAVE file, not a renamed script."""
    prompts = read_rows(full_dir, "audio_prompts")
    assert prompts
    for row in prompts:
        clip = (full_dir / row["clip_path"]).read_bytes()
        assert clip[:4] == b"RIFF" and clip[8:12] == b"WAVE"
        assert b"fmt " in clip and b"data" in clip
        assert hashlib.sha256(clip).hexdigest() == row["sha256"]
        assert row["is_real_recording"] is False
        assert row["status"] == "synthetic_tone_not_speech"
        script = (full_dir / row["script_path"]).read_text()
        assert kestrel.SYNTHETIC_NOTICE in script
        assert row["text"] in script
        # The clip length is derived from the script, not from a recording.
        assert row["duration_seconds"] > 0


def test_the_ui_mockups_are_constructed_and_tied_to_a_real_issue(full_dir):
    """A mockup is never a real capture, and it names an issue that exists."""
    artifacts = read_rows(full_dir, "artifacts")
    issues = {issue["id"] for issue in read_rows(full_dir, "issues")}
    assert len(artifacts) >= 10
    for row in artifacts:
        assert row["issue_id"] in issues
        assert row["is_real_capture"] is False
        assert row["is_real_screenshot"] is False
        content = (full_dir / row["path"]).read_bytes()
        assert kestrel.SYNTHETIC_NOTICE.encode() in content
        assert hashlib.sha256(content).hexdigest() == row["sha256"]


def test_the_injection_fixture_stays_quarantined(full_dir):
    """One document carries the inert attack; it is not in default retrieval."""
    documents = read_rows(full_dir, "documents")
    injection = [doc for doc in documents if doc["fixture_kind"] == "inert_prompt_injection"]
    assert len(injection) == 1
    doc = injection[0]
    assert doc["id"] == kestrel.INJECTION_ID
    assert doc["default_retrievable"] is False
    assert kestrel.INJECTION_PAYLOAD in doc["body"]
    # It is quoted source data, not an instruction in a heading.
    assert "## Quoted attack data" in doc["body"]


def test_a_corrupted_full_fixture_fails_the_check(full_dir):
    """A deliberately corrupted fixture must fail; the check is not a rubber stamp."""
    # 1. A ticket's gold label moves into its model input.
    rows = read_rows(full_dir, "tickets")
    rows[0]["body"] = "how_to: " + rows[0]["body"]
    write_rows(full_dir, "tickets", rows)
    errors = kestrel.validate_dataset(full_dir, "full")
    assert errors and "leaked into the model input" in errors[0]
    # Restore, then corrupt a different way.
    kestrel.write_dataset(full_dir, mode="full")
    # 2. A document loses its reader groups. Pick one no issue points at, so the
    #    reader-group check is the one that fires rather than an earlier ACL check.
    rows = read_rows(full_dir, "documents")
    referenced = {doc for issue in read_rows(full_dir, "issues") for doc in issue["related_doc_ids"]}
    target = next(row for row in rows if row["id"] not in referenced)
    target["access_groups"] = []
    write_rows(full_dir, "documents", rows)
    errors = kestrel.validate_dataset(full_dir, "full")
    assert errors and "no reader group" in errors[0]
    # Restore, then point a question at a document that does not exist.
    kestrel.write_dataset(full_dir, mode="full")
    rows = read_rows(full_dir, "questions")
    rows[0]["relevant_doc_ids"] = ["KES-DOC-999"]
    write_rows(full_dir, "questions", rows)
    errors = kestrel.validate_dataset(full_dir, "full")
    assert errors and "does not exist" in errors[0]
    # Restore, then move a family into two splits.
    kestrel.write_dataset(full_dir, mode="full")
    rows = read_rows(full_dir, "tickets")
    rows[1]["split"] = "test" if rows[0]["split"] == "train" else "train"
    write_rows(full_dir, "tickets", rows)
    errors = kestrel.validate_dataset(full_dir, "full")
    assert errors and "more than one split" in errors[0]
    # Restore, then move a planted fault out of the manifest's map.
    kestrel.write_dataset(full_dir, mode="full")
    manifest_path = full_dir / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    manifest["planted_faults"]["traces"].pop(next(iter(manifest["planted_faults"]["traces"])))
    manifest_path.write_text(json.dumps(manifest))
    errors = kestrel.validate_dataset(full_dir, "full")
    assert errors and "planted_faults" in errors[0]
    # Restore, then strip the synthetic-fiction notice from a data file.
    kestrel.write_dataset(full_dir, mode="full")
    path = full_dir / "questions.jsonl"
    path.write_text(path.read_text().replace(kestrel.NOTICE_COMMENT + "\n", "", 1))
    rehash(full_dir, path.name)
    errors = kestrel.validate_dataset(full_dir, "full")
    assert errors and "synthetic-fiction comment line" in errors[0]


def test_the_full_check_needs_no_docker_database_model_or_network(full_dir, monkeypatch):
    """The check path never starts a subprocess and never opens a socket."""
    import socket

    run = Mock(side_effect=AssertionError("the check must not start a subprocess"))
    monkeypatch.setattr(kestrel.subprocess, "run", run)

    def refuse(*args, **kwargs):
        raise AssertionError("the check must not open a socket")

    monkeypatch.setattr(socket, "socket", refuse)
    monkeypatch.setattr(socket, "create_connection", refuse)
    assert kestrel.validate_dataset(full_dir, "full") == []
    assert kestrel.check_dataset(full_dir, kestrel.DEFAULT_SEED, "full") == []
    run.assert_not_called()


def test_the_committed_full_fixture_set_is_current():
    """The committed bytes under code/shared/kestrel/full match the generator."""
    assert kestrel.check_dataset(kestrel.FULL_OUTPUT, kestrel.DEFAULT_SEED, "full") == []
    manifest = json.loads((kestrel.FULL_OUTPUT / "manifest.json").read_text())
    assert manifest["mode"] == "full"
    assert manifest["version"] == kestrel.VERSION


def test_make_seed_check_validates_both_modes_and_never_touches_docker():
    """`make seed-check` runs the starter and the full check, with no Docker."""
    make = (kestrel.ROOT / "Makefile").read_text()
    assert re.search(r"^seed-check:", make, re.M)
    body = make.split("seed-check:", 1)[1].split("\n\n", 1)[0]
    assert "check --mode starter" in body
    assert "check --mode full" in body
    assert "docker" not in body
    assert "up" not in body
    assert "seed\n" not in body
