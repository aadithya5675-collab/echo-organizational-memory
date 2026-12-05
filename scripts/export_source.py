"""Build the clean submission archive from reviewed, git-tracked files only.

    python scripts/export_source.py [--out ECHO_TRIVORA_2026_FINAL_SOURCE.zip] [--results run3-llm run6-final adapt-heldout-run2]

Includes every tracked file (code, lockfiles, samples incl. the PDF, frozen labels, tests, docs, Docker/Render config,
.env.example) plus the raw evaluation JSON of the named result runs (synthetic data only). Refuses anything that looks
like runtime state or a secret, scans contents for credential patterns (reports file names only, never values), checks
paths, and writes a deterministic ZIP (sorted entries, fixed timestamps), then verifies it and prints size, count and
SHA-256.
"""
import argparse
import hashlib
import re
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FORBIDDEN = re.compile(r"(^|/)(\.git|\.venv|node_modules|dist|__pycache__|\.pytest_cache|data|_cache|\.claude)(/|$)"
                       r"|\.(sqlite|sqlite-wal|sqlite-shm|db|key|pem|log|relate)$|(^|/)(\.env|users\.json|demo-login\.txt)$")
# (rule name, pattern). Names are reported, matched text never is.
RULES = [
    ("adaption-key", re.compile(rb"pt_(live|test)_[A-Za-z0-9_-]{8,}")),
    ("openai-style-key", re.compile(rb"sk-[A-Za-z0-9_-]{20,}")),
    ("github-token", re.compile(rb"gh[pousr]_[A-Za-z0-9]{20,}")),
    ("aws-access-key", re.compile(rb"AKIA[0-9A-Z]{16}")),
    ("private-key-block", re.compile(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("echo-secret-assignment", re.compile(rb"ECHO_(SECRET_KEY|DEMO_PASSWORD|VIEWER_PASSWORD)=[^\s<#]{6,}")),
    ("secret-assignment", re.compile(rb"(?:ADAPTION_API_KEY|API_KEY|SECRET|PASSWORD|TOKEN)\s*[=:]\s*['\"]?([^\s'\"]{12,})")),
]
PLACEHOLDER = re.compile(rb"^(<.*>|\.\.\.+|changeme.*|your[-_].*|x{6,}|\$\{?\w+\}?)$", re.I)
# The only real-looking fake in the repo: tests/ use this literal, never a live credential.
ALLOWED = {"tests/": [b"pt_live_" b"test_not_real"]}  # split so this file does not contain it


def scan(path: str, data: bytes) -> list[str]:
    """Rule names that match `data` (values deliberately never returned)."""
    allowed = [v for pre, vs in ALLOWED.items() if path.startswith(pre) for v in vs]
    for v in allowed:
        data = data.replace(v, b"")
    hits = []
    for name, rx in RULES:
        for m in rx.finditer(data):
            if name == "secret-assignment" and PLACEHOLDER.match(m.group(1)):
                continue
            hits.append(name)
            break
    return hits


def forbidden(p: str) -> bool:
    return bool(FORBIDDEN.search(p))


STAMP = (2026, 12, 5, 0, 0, 0)


def tracked() -> list[str]:
    out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True).stdout
    return sorted(p for p in out.decode().split("\0") if p)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="ECHO_TRIVORA_2026_FINAL_SOURCE.zip")
    ap.add_argument("--results", nargs="*", default=["run3-llm", "run6-final", "adapt-heldout-run2", "v2-dev-lexical", "v2-dev-semantic", "v2-dev-lexical-rerun", "v2-dev-semantic-rerun", "v2-heldout2-lexical", "v2-heldout2-semantic"])
    a = ap.parse_args()
    if subprocess.run(["git", "status", "--porcelain", "--untracked-files=no"], cwd=ROOT, capture_output=True,
                      text=True).stdout.strip():
        sys.exit("Commit or stash tracked changes first: the archive must equal a reviewed commit.")
    files = tracked()
    for run in a.results:
        for name in ("results.json", "summary.md"):
            p = f"results/{run}/{name}"
            if (ROOT / p).is_file():
                files.append(p)
            else:
                sys.exit(f"missing approved result file: {p}")
        if (ROOT / f"results/{run}/results.raw-scoring.json").is_file():  # pre-rescore output, kept for audit
            files.append(f"results/{run}/results.raw-scoring.json")
    problems = []
    for p in files:
        if p.startswith("/") or ".." in Path(p).parts or "\\" in p:
            problems.append(f"unsafe path: {p}")
        elif forbidden(p):
            problems.append(f"forbidden path: {p}")
        else:
            problems += [f"secret rule '{r}' matched in: {p}" for r in scan(p, (ROOT / p).read_bytes())]
    if problems:
        sys.exit("Refusing to export:\n  " + "\n  ".join(problems))
    sha = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    out = Path(a.out).resolve()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for p in sorted(files):
            zi = zipfile.ZipInfo(f"echo/{p}", STAMP)
            zi.compress_type, zi.external_attr = zipfile.ZIP_DEFLATED, 0o644 << 16
            z.writestr(zi, (ROOT / p).read_bytes())
        zi = zipfile.ZipInfo("echo/SOURCE_COMMIT.txt", STAMP)
        z.writestr(zi, f"{sha}\n")
    with zipfile.ZipFile(out) as z:
        names = z.namelist()
        assert z.testzip() is None and len(names) == len(files) + 1
        bad = [n for n in names if forbidden(n.removeprefix("echo/")) or n.startswith(("/", "../"))]
        assert not bad, f"forbidden paths in archive: {bad}"
    digest = hashlib.sha256(out.read_bytes()).hexdigest()
    print(f"{out.name}\n  commit  {sha}\n  files   {len(files) + 1}\n  bytes   {out.stat().st_size}\n  sha256  {digest}")


if __name__ == "__main__":
    main()
