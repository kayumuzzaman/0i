"""
Tests for precompute script outputs.
Validates the JSON schema of each output file.
"""

from pathlib import Path
import json
import os
import re
import shutil
import subprocess
import sys
import pytest

REPO_ROOT = Path(__file__).parent.parent.parent
ASSETS_DATA = REPO_ROOT / "assets" / "data"


NODE_EVAL = """
const vm = require('vm'), fs = require('fs');
const w = {};
vm.runInNewContext(fs.readFileSync(process.argv[1], 'utf8'), { window: w }, { timeout: 2000 });
process.stdout.write(JSON.stringify(w));
"""

PRECOMPUTE_DIR = REPO_ROOT / "tools" / "precompute"

#: Every generator and the files it rewrites. Keep in step with the `precompute`
#: target in the Makefile; a parametrized test below checks each name is wired.
SCRIPT_OUTPUTS = {
    "model-landscape.py": ["chapter06-models.js", "chapter06-benchmarks.js",
                           "chapter06-leaderboards.js", "chapter06-catalogue.json"],
    "effort-benchmarks.py": ["chapter08-effort-accuracy.js", "chapter08-effort-cost.js",
                             "chapter08-effort-latency.js"],
    "browser-model.py": ["chapter09-browser-model.js", "chapter09-chat-templates.js",
                         "chapter09-quantisation.js", "chapter09-recording.json"],
    "ch12-corpus-vectors.py": ["chapter12-corpus-vectors.js"],
    "chapter14-retrieval.py": ["chapter14-corpus.js", "chapter14-questions.js",
                               "chapter14-generation.js"],
    "embedding-vectors.py": ["chapter12-embedding-map.js", "chapter12-embedding-vectors.js"],
    "hnsw-index.py": ["chapter13-hnsw-graph.js", "chapter13-hnsw-walks.js",
                      "chapter13-retrieval-metrics.js"],
}
CORE_SCRIPTS = ("model-landscape.py", "effort-benchmarks.py", "browser-model.py")
WIRED_SCRIPTS = ("ch12-corpus-vectors.py", "chapter14-retrieval.py",
                 "embedding-vectors.py", "hnsw-index.py")

FILES = {
    "chapter06-models.js": ["CHAPTER_06_MODELS", "CHAPTER_06_PROVIDERS", "CHAPTER_06_LICENCES"],
    "chapter06-benchmarks.js": ["CHAPTER_06_BENCHMARKS"],
    "chapter06-leaderboards.js": ["CHAPTER_06_LEADERBOARDS"],
    "chapter08-effort-accuracy.js": ["CHAPTER_08_EFFORT_ACCURACY"],
    "chapter08-effort-cost.js": ["CHAPTER_08_EFFORT_COST"],
    "chapter08-effort-latency.js": ["CHAPTER_08_EFFORT_LATENCY"],
    "chapter09-browser-model.js": ["CHAPTER_09_BROWSER_MODEL"],
    "chapter09-chat-templates.js": ["CHAPTER_09_CHAT_TEMPLATES"],
    "chapter09-quantisation.js": ["CHAPTER_09_QUANTISATION"],
    "chapter12-corpus-vectors.js": ["CH12_CORPUS_VECTORS"],
    "chapter12-embedding-map.js": ["CH12_EMBEDDING_MAP"],
    "chapter12-embedding-vectors.js": ["CH12_EMBEDDING_VECTORS"],
    "chapter13-hnsw-graph.js": ["CH13_HNSW_GRAPH"],
    "chapter13-hnsw-walks.js": ["CH13_HNSW_WALKS"],
    "chapter13-retrieval-metrics.js": ["CH13_RETRIEVAL_METRICS"],
    "chapter14-corpus.js": ["CH14_CORPUS"],
    "chapter14-questions.js": ["CH14_QUESTIONS"],
    "chapter14-generation.js": ["CH14_GENERATION"],
}

def run_precompute(script: str, *args: str) -> subprocess.CompletedProcess[str]:
    """Run a generator from the repo root; embedding-vectors needs numpy."""
    if script == "embedding-vectors.py":
        cmd = ["uv", "run", "--with", "numpy", "--project", str(REPO_ROOT / "tools"),
               "python", str(PRECOMPUTE_DIR / script), *args]
    else:
        cmd = [sys.executable, str(PRECOMPUTE_DIR / script), *args]
    return subprocess.run(cmd, cwd=REPO_ROOT, capture_output=True, text=True, timeout=120)


def load_js_file(path: Path) -> dict:
    """Run the file as a classic script (like a <script> tag) and return the window.* globals it sets."""
    node = shutil.which("node")
    assert node, "node is required to evaluate the data files"
    out = subprocess.run([node, "-e", NODE_EVAL, str(path)], capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, f"{path.name} is not valid classic-script JS: {out.stderr[:300]}"
    return json.loads(out.stdout)


class TestGeneratedFiles:
    """Every generated file: well-formed classic script, EXAMPLE-labelled, no network, offline scripts."""

    @pytest.mark.parametrize("name", sorted(FILES))
    def test_loads_and_sets_expected_globals(self, name):
        data = load_js_file(ASSETS_DATA / name)
        assert set(data) == set(FILES[name])

    @pytest.mark.parametrize("name", sorted(FILES))
    def test_carries_example_label(self, name):
        head = (ASSETS_DATA / name).read_text(encoding="utf-8")[:600]
        if name.startswith("chapter06-") and name != "chapter06-lab-recording.json":
            assert "DATED SNAPSHOT" in head and "2026-11-19" in head, f"{name} must say it is a dated snapshot"
        else:
            assert "EXAMPLE" in head, f"{name} must say EXAMPLE near the top"

    @pytest.mark.parametrize("name", sorted(FILES))
    def test_no_module_syntax(self, name):
        text = (ASSETS_DATA / name).read_text(encoding="utf-8")
        assert not re.search(r"^\s*(import|export)\s", text, re.M), "must load from file:// as a classic script"

    def test_scripts_have_no_network_or_download_code(self):
        for script in PRECOMPUTE_DIR.glob("*.py"):
            text = script.read_text(encoding="utf-8")
            for banned in ("urllib", "requests", "httpx", "socket", "subprocess", "ollama run", "http.client"):
                assert banned not in text, f"{script.name} mentions {banned}"

    @pytest.mark.parametrize("script", CORE_SCRIPTS)
    def test_live_refuses_without_key_and_never_writes(self, script, tmp_path):
        env = {k: v for k, v in os.environ.items() if not k.endswith("_API_KEY")}
        env["LIVE"] = "1"
        r = subprocess.run([sys.executable, str(PRECOMPUTE_DIR / script), "--output-dir", str(tmp_path)],
                           capture_output=True, text=True, env=env, timeout=30)
        assert r.returncode != 0 and "API key" in (r.stderr + r.stdout)
        assert list(tmp_path.iterdir()) == []

    @pytest.mark.parametrize("script", CORE_SCRIPTS)
    def test_live_with_key_still_stops(self, script, tmp_path):
        env = dict(os.environ, LIVE="1", ANTHROPIC_API_KEY="test-not-a-real-key")
        r = subprocess.run([sys.executable, str(PRECOMPUTE_DIR / script), "--output-dir", str(tmp_path)],
                           capture_output=True, text=True, env=env, timeout=30)
        assert r.returncode != 0 and list(tmp_path.iterdir()) == []

    def test_regeneration_is_deterministic(self, tmp_path):
        for script in CORE_SCRIPTS:
            env = {k: v for k, v in os.environ.items() if k != "LIVE"}
            subprocess.run([sys.executable, str(PRECOMPUTE_DIR / script), "--output-dir", str(tmp_path)],
                           check=True, capture_output=True, env=env, timeout=30)
        for script in CORE_SCRIPTS:
            for name in SCRIPT_OUTPUTS[script]:
                assert (tmp_path / name).read_bytes() == (ASSETS_DATA / name).read_bytes(), \
                    f"{name} is stale: run make precompute"

    @pytest.mark.parametrize("script", sorted(SCRIPT_OUTPUTS))
    def test_script_is_wired_into_make_precompute(self, script):
        """All seven generators are run by `make precompute`, not just the Ch 6-9 three."""
        makefile = (REPO_ROOT / "Makefile").read_text(encoding="utf-8")
        recipe = makefile.split("precompute:", 1)[1].split("\n\n", 1)[0]
        assert f"tools/precompute/{script}" in recipe, f"{script} is missing from make precompute"

    @pytest.mark.parametrize("script", WIRED_SCRIPTS)
    def test_rerun_reproduces_shipped_file_byte_for_byte(self, script, tmp_path):
        """Re-run each newly wired generator and compare bytes with what ships."""
        if script == "hnsw-index.py":
            # This script has --check: it compares its whole output set itself.
            r = run_precompute(script, "--check")
            assert r.returncode == 0, f"hnsw-index.py --check: {r.stdout}\n{r.stderr}"
            generated = {}
        elif script == "embedding-vectors.py":
            r = run_precompute(
                script,
                "--playground", str(tmp_path / "chapter12-embedding-map.js"),
                "--playground-vectors", str(tmp_path / "chapter12-embedding-vectors.js"),
            )
            assert r.returncode == 0, f"{script}: {r.stdout}\n{r.stderr}"
            generated = {name: tmp_path / name for name in SCRIPT_OUTPUTS[script]}
        else:
            r = run_precompute(script, "--output-dir", str(tmp_path))
            assert r.returncode == 0, f"{script}: {r.stdout}\n{r.stderr}"
            generated = {name: tmp_path / name for name in SCRIPT_OUTPUTS[script]}

        for name, path in generated.items():
            assert path.read_bytes() == (ASSETS_DATA / name).read_bytes(), \
                f"{name} is stale: run make precompute"


class TestPrecomputeOutputs:
    """Test that precompute output files are valid and have expected structure."""

    def test_chapter06_models_js_exists(self):
        path = ASSETS_DATA / "chapter06-models.js"
        assert path.exists(), "chapter06-models.js should exist"

    def test_chapter06_models_js_structure(self):
        path = ASSETS_DATA / "chapter06-models.js"
        data = load_js_file(path)

        models = data["CHAPTER_06_MODELS"]
        assert isinstance(models, list), "CHAPTER_06_MODELS should be an array"
        assert len(models) > 0, "Should have at least one model"

        for model in models:
            assert "id" in model
            assert "provider" in model
            assert "family" in model
            assert "qualityScore" in model
            assert "priceIn" in model
            assert "priceOut" in model
            assert "contextWindow" in model
            assert "licence" in model
            assert "modalities" in model
            assert "benchmarkScores" in model

    def test_chapter06_benchmarks_js_structure(self):
        path = ASSETS_DATA / "chapter06-benchmarks.js"
        data = load_js_file(path)

        benchmarks = data["CHAPTER_06_BENCHMARKS"]
        assert isinstance(benchmarks, dict), "CHAPTER_06_BENCHMARKS should be an object"

        # Should have entries for each model
        for model_id, scores in benchmarks.items():
            assert isinstance(scores, dict), f"Benchmark for {model_id} should be an object"

    def test_chapter06_leaderboards_js_structure(self):
        path = ASSETS_DATA / "chapter06-leaderboards.js"
        data = load_js_file(path)

        leaderboards = data["CHAPTER_06_LEADERBOARDS"]
        assert isinstance(leaderboards, dict), "CHAPTER_06_LEADERBOARDS should be an object"

        # Expected leaderboard categories
        expected = ["intelligenceIndex", "priceOut", "contextWindow"]
        for cat in expected:
            assert cat in leaderboards, f"Missing leaderboard category: {cat}"
            assert isinstance(leaderboards[cat], list), f"{cat} should be an array"
            assert len(leaderboards[cat]) > 0, f"{cat} should have entries"

    def test_chapter08_effort_accuracy_js_structure(self):
        path = ASSETS_DATA / "chapter08-effort-accuracy.js"
        data = load_js_file(path)

        effort_acc = data["CHAPTER_08_EFFORT_ACCURACY"]
        assert isinstance(effort_acc, dict), "CHAPTER_08_EFFORT_ACCURACY should be an object"

        # Should have models with effort levels
        for model, efforts in effort_acc.items():
            assert isinstance(efforts, dict), f"Efforts for {model} should be an object"
            for effort, acc in efforts.items():
                assert effort in ["none", "low", "medium", "high", "auto"], f"Unknown effort: {effort}"
                assert 0 <= acc <= 1, f"Accuracy for {model}/{effort} should be 0-1"

    def test_chapter08_effort_cost_js_structure(self):
        path = ASSETS_DATA / "chapter08-effort-cost.js"
        data = load_js_file(path)

        effort_cost = data["CHAPTER_08_EFFORT_COST"]
        assert isinstance(effort_cost, dict), "CHAPTER_08_EFFORT_COST should be an object"

        for model, efforts in effort_cost.items():
            assert isinstance(efforts, dict), f"Efforts for {model} should be an object"
            for effort, cost in efforts.items():
                assert effort in ["none", "low", "medium", "high", "auto"], f"Unknown effort: {effort}"
                assert cost >= 0, f"Cost for {model}/{effort} should be non-negative"

    def test_chapter08_effort_latency_js_structure(self):
        path = ASSETS_DATA / "chapter08-effort-latency.js"
        data = load_js_file(path)

        effort_lat = data["CHAPTER_08_EFFORT_LATENCY"]
        assert isinstance(effort_lat, dict), "CHAPTER_08_EFFORT_LATENCY should be an object"

        for model, efforts in effort_lat.items():
            assert isinstance(efforts, dict), f"Efforts for {model} should be an object"
            for effort, latency in efforts.items():
                assert effort in ["none", "low", "medium", "high", "auto"], f"Unknown effort: {effort}"
                assert latency >= 0, f"Latency for {model}/{effort} should be non-negative"

    def test_chapter09_browser_model_js_structure(self):
        path = ASSETS_DATA / "chapter09-browser-model.js"
        data = load_js_file(path)

        session = data["CHAPTER_09_BROWSER_MODEL"]
        assert isinstance(session, dict), "CHAPTER_09_BROWSER_MODEL should be an object"

        assert "model" in session
        assert "dtype" in session
        assert "device" in session
        assert "messages" in session
        assert isinstance(session["messages"], list)
        assert len(session["messages"]) > 0

        for msg in session["messages"]:
            assert "role" in msg
            assert "content" in msg
            assert msg["role"] in ["user", "assistant"]

    def test_chapter09_quantisation_js_structure(self):
        path = ASSETS_DATA / "chapter09-quantisation.js"
        data = load_js_file(path)

        quant = data["CHAPTER_09_QUANTISATION"]
        assert isinstance(quant, dict), "CHAPTER_09_QUANTISATION should be an object"

        assert "methods" in quant
        assert isinstance(quant["methods"], list)
        assert len(quant["methods"]) > 0

        for method in quant["methods"]:
            assert "method" in method
            assert "bits_options" in method
            assert "typical_size_reduction" in method
            assert "typical_quality_loss" in method

    def test_chapter09_chat_templates_js_structure(self):
        path = ASSETS_DATA / "chapter09-chat-templates.js"
        data = load_js_file(path)

        templates = data["CHAPTER_09_CHAT_TEMPLATES"]
        assert isinstance(templates, dict), "CHAPTER_09_CHAT_TEMPLATES should be an object"

        assert "templates" in templates
        assert isinstance(templates["templates"], dict)
        assert len(templates["templates"]) > 0

        for name, tmpl in templates["templates"].items():
            assert "name" in tmpl
            assert "template" in tmpl
            assert "special_tokens" in tmpl


if __name__ == "__main__":
    pytest.main([__file__, "-v"])