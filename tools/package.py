#!/usr/bin/env python3
"""Membuat paket ZIP ekstensi dan paket proyek lengkap.

Jalankan dari akar proyek:
    python3 tools/package.py

Hasil:
    dist/inspectrum-<versi>-extension.zip
    dist/inspectrum-<versi>-lengkap.zip
"""

from __future__ import annotations

import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"

EXTENSION_FILES = [
    "manifest.json",
    "background.js",
    "inspector.html",
    "inspector.css",
    "popup.html",
    "popup.css",
    "popup.js",
    "README.md",
]
EXTENSION_DIRS = ["src", "icons"]

FULL_SKIP_DIRS = {".git", "__pycache__", "dist", "build", ".keys", ".idea", ".vscode"}
FULL_SKIP_FILES = {".DS_Store", "Thumbs.db"}


def manifest_version() -> str:
    data = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    return str(data.get("version", "0.0.0"))


def add_file(zf: zipfile.ZipFile, path: Path, arcname: str) -> None:
    info = zipfile.ZipInfo.from_file(path, arcname)
    info.compress_type = zipfile.ZIP_DEFLATED
    with path.open("rb") as handle:
        zf.writestr(info, handle.read())


def build_extension(version: str) -> Path:
    target = DIST / f"inspectrum-{version}-extension.zip"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as zf:
        for name in EXTENSION_FILES:
            path = ROOT / name
            if path.is_file():
                add_file(zf, path, name)
        for folder in EXTENSION_DIRS:
            base = ROOT / folder
            for path in sorted(base.rglob("*")):
                if path.is_file() and "__pycache__" not in path.parts:
                    add_file(zf, path, path.relative_to(ROOT).as_posix())
    return target


def build_full(version: str) -> Path:
    target = DIST / f"inspectrum-{version}-lengkap.zip"
    prefix = f"inspectrum-{version}"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(ROOT.rglob("*")):
            relative = path.relative_to(ROOT)
            if any(part in FULL_SKIP_DIRS for part in relative.parts):
                continue
            if path.is_file() and path.name not in FULL_SKIP_FILES:
                add_file(zf, path, f"{prefix}/{relative.as_posix()}")
    return target


def main() -> None:
    DIST.mkdir(exist_ok=True)
    version = manifest_version()
    extension = build_extension(version)
    full = build_full(version)
    for path in (extension, full):
        size = path.stat().st_size
        print(f"{path.relative_to(ROOT)}  ({size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
