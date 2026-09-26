#!/usr/bin/env python3
"""Package the verified local Taste build without dependencies or browser traces."""

import argparse
import hashlib
import json
import re
import shutil
import sys
import urllib.parse
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "UniBench-Kinetic-Atlas-Taste"
EXCLUDED_PARTS = {"node_modules", ".git", "__pycache__", ".ruff_cache"}
ROOT_FILES = [
    ".gitignore", "README.md", "index.html", "package.json", "package-lock.json",
    "tsconfig.json", "vite.config.ts", "vitest.config.ts", "playwright.config.ts",
]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def allowed(path):
    relative = path.relative_to(ROOT)
    return (
        path.is_file()
        and not path.is_symlink()
        and not EXCLUDED_PARTS.intersection(relative.parts)
        and not any(part.startswith("test-results") for part in relative.parts)
        and path.name != ".DS_Store"
        and path.suffix not in {".pyc", ".tsbuildinfo", ".zip"}
    )


def select_files():
    files = {ROOT / name for name in ROOT_FILES}
    for directory in ["src", "tests", "scripts", "public", "data", "dist", "docs", "research"]:
        files.update(path for path in (ROOT / directory).rglob("*") if allowed(path))
    taste = ROOT / "artifacts/taste"
    files.update(taste.glob("final-*.png"))
    files.update(taste / name for name in ["data-integrity.json", "final-build-source-sha256.json"])
    files.update((taste / "validation").glob("*.log"))

    # Retain linked historical evidence so included documentation stays navigable.
    for document in list(files):
        if document.suffix != ".md":
            continue
        content = re.sub(r"```.*?```", "", document.read_text(), flags=re.S)
        for match in re.finditer(r"!?\[[^\]]*\]\((<[^>]+>|[^\s)]+)", content):
            target = urllib.parse.urlsplit(match.group(1).strip("<>"))
            if target.scheme or target.netloc or not target.path:
                continue
            path = (document.parent / urllib.parse.unquote(target.path)).resolve()
            if not path.is_relative_to(ROOT):
                raise ValueError(f"Local document target escapes the project: {document}")
            if not path.exists():
                raise ValueError(f"Missing local document target: {path}")
            if path.is_dir():
                files.update(item for item in path.rglob("*") if allowed(item))
            elif allowed(path):
                files.add(path)
    return sorted(path for path in files if allowed(path))


def verify_snapshot():
    manifest = json.loads((ROOT / "artifacts/taste/final-build-source-sha256.json").read_text())
    for group in ["source", "productionBuild"]:
        for entry in manifest[group]["files"]:
            path = ROOT / entry["path"]
            if not path.is_file() or sha(path.read_bytes()) != entry["sha256"]:
                raise ValueError(f"Source/build snapshot changed: {entry['path']}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="Inspect the package without writing a ZIP")
    parser.add_argument("--plan", type=Path, help="Write the selected file/hash manifest as JSON")
    args = parser.parse_args()
    verify_snapshot()
    files = select_files()
    entries = [
        {"path":str(path.relative_to(ROOT)), "bytes":path.stat().st_size, "sha256":sha(path.read_bytes())}
        for path in files
    ]
    manifest = {
        "schemaVersion":1,
        "createdAt":datetime.now(timezone.utc).isoformat(),
        "rootDirectory":PREFIX,
        "fileCount":len(entries),
        "totalBytes":sum(entry["bytes"] for entry in entries),
        "files":entries,
        "manifestExcludesItself":True,
        "exclusions":["node_modules", ".git", "test-results*", "browser traces", "old export archives", "unreferenced historical screenshots"],
    }
    if args.plan:
        args.plan.write_text(json.dumps(manifest, indent=2) + "\n")
    output = ROOT / "exports" / f"{PREFIX}.zip"
    summary = {"fileCount":len(entries), "uncompressedBytes":manifest["totalBytes"], "output":str(output)}
    if args.dry_run:
        print(json.dumps({"dryRun":True, **summary}, indent=2))
        return
    if output.exists():
        raise FileExistsError(f"Refusing to overwrite existing archive: {output}")
    if shutil.disk_usage(ROOT).free < manifest["totalBytes"] + 32 * 1024 * 1024:
        raise OSError("Insufficient free space for safe package verification")
    output.parent.mkdir(exist_ok=True)
    temporary = output.with_suffix(".zip.partial")
    handle = temporary.open("xb")
    try:
        with handle:
            with zipfile.ZipFile(handle, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
                for path, entry in zip(files, entries):
                    data = path.read_bytes()
                    if sha(data) != entry["sha256"]:
                        raise ValueError(f"File changed during packaging: {entry['path']}")
                    archive.writestr(f"{PREFIX}/{entry['path']}", data)
                archive.writestr(f"{PREFIX}/RELEASE_MANIFEST.json", json.dumps(manifest, indent=2) + "\n")
        with zipfile.ZipFile(temporary) as archive:
            bad_member = archive.testzip()
            if bad_member:
                raise ValueError(f"Archive CRC verification failed: {bad_member}")
            for entry in entries:
                data = archive.read(f"{PREFIX}/{entry['path']}")
                if len(data) != entry["bytes"] or sha(data) != entry["sha256"]:
                    raise ValueError(f"Archived byte verification failed: {entry['path']}")
        # Hard-link publication cannot silently replace a concurrently created ZIP.
        output.hardlink_to(temporary)
        temporary.unlink()
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise
    verification = {
        **summary,
        "createdAt":manifest["createdAt"],
        "archiveBytes":output.stat().st_size,
        "archiveSha256":sha(output.read_bytes()),
        "archiveMemberCount":len(entries) + 1,
        "crcVerification":"passed for every archive member",
        "verifiedFileCount":len(entries),
        "verification":"Every archived file matched its pre-package SHA-256 and byte length without extraction",
    }
    output.with_suffix(".verification.json").write_text(json.dumps(verification, indent=2) + "\n")
    print(json.dumps(verification, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, zipfile.BadZipFile) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
