"""Build the clean submission archive from reviewed, git-tracked files only.

    python scripts/export_source.py [--out ECHO_TRIVORA_2026_FINAL_SOURCE.zip] [--results run3-llm run5-final]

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
SECRET = re.compile(rb"(gh[pousr]_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|"
                    rb"ECHO_(SECRET_KEY|DEMO_PASSWORD|VIEWER_PASSWORD)=[^\s<#]{6,}|AKIA[0-9A-Z]{16})")
STAMP = (2026, 12, 5, 0, 0, 0)


def tracked() -> list[str]:
    out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True).stdout
    return sorted(p for p in out.decode().split("\0") if p)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="ECHO_TRIVORA_2026_FINAL_SOURCE.zip")
    ap.add_argument("--results", nargs="*", default=["run3-llm", "run5-final"])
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
    problems = []
    for p in files:
        if p.startswith("/") or ".." in Path(p).parts or "\\" in p:
            problems.append(f"unsafe path: {p}")
        elif FORBIDDEN.search(p) and not p.startswith("results/"):
            problems.append(f"forbidden path: {p}")
        elif SECRET.search((ROOT / p).read_bytes()):
            problems.append(f"credential-like content in: {p}")  # value deliberately not printed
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
        assert z.testzip() is None and len(z.namelist()) == len(files) + 1
    digest = hashlib.sha256(out.read_bytes()).hexdigest()
    print(f"{out.name}\n  commit  {sha}\n  files   {len(files) + 1}\n  bytes   {out.stat().st_size}\n  sha256  {digest}")


if __name__ == "__main__":
    main()
