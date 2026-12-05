import importlib.util
import sys
from pathlib import Path

spec = importlib.util.spec_from_file_location("export_source", Path(__file__).resolve().parent.parent / "scripts" / "export_source.py")
ex = importlib.util.module_from_spec(spec)
sys.modules["export_source"] = ex
spec.loader.exec_module(ex)

FAKE = "pt_live_" + "A1b2C3d4E5f6G7h8"  # built at runtime so this file itself is not flagged


def test_forbidden_paths():
    for p in (".venv/x.py", "frontend/node_modules/a.js", ".git/config", "data/echo.sqlite", "x/echo.sqlite-wal", "a/b.key",
              ".env", "results/_cache/a.json", "frontend/dist/index.html", "echo/__pycache__/a.pyc"):
        assert ex.forbidden(p), p
    for p in (".env.example", "echo/api.py", "results/run6-final/results.json", "tests/test_export.py"):
        assert not ex.forbidden(p), p


def test_scanner_catches_keys_without_leaking_values(tmp_path, capsys):
    f = tmp_path / "notes.txt"
    f.write_text("k" + f"ey = {FAKE}\nANOTHER_" + "TOK" + "EN: abcdefghijklmnop1234\n")
    hits = ex.scan("notes.txt", f.read_bytes())
    assert "adaption-key" in hits and "secret-assignment" in hits
    assert "A1b2C3d4" not in "".join(hits) + capsys.readouterr().out
    assert ex.scan("x", b"sk-" + b"a" * 24) == ["openai-style-key"]
    assert ex.scan("x", b"AKIA" + b"A" * 16) == ["aws-access-key"]
    assert ex.scan("x", b"-----BEGIN RSA " + b"PRIVATE KEY-----") == ["private-key-block"]


def test_placeholders_and_narrow_test_allowlist():
    for ok in (b"API_KEY=", b"API_KEY=<your key>", b"ADAPTION_API_KEY=your-key-here-please", b"TOKEN = changeme-changeme", b"SECRET=..."):
        assert ex.scan("README.md", ok) == [], ok
    assert ex.scan("tests/test_x.py", b"k = 'pt_live_test_not_real'") == []
    assert ex.scan("echo/api.py", b"k = 'pt_live_test_not_real'") == ["adaption-key"]  # allowlist is tests/ only
    assert ex.scan("tests/test_x.py", b"k = 'pt_live_" + b"realisticvalue99'") == ["adaption-key"]  # and that literal only
