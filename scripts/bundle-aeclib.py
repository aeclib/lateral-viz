#!/usr/bin/env python3
"""Bundle the sibling pure-Python aeclib source tree into a PEP 427 wheel for Pyodide."""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import re
import zipfile
from pathlib import Path


def parse_version(pyproject_path: Path) -> str:
    content = pyproject_path.read_text(encoding="utf-8")
    match = re.search(r'^version\s*=\s*"([^"]+)"', content, flags=re.MULTILINE)
    if not match:
        raise RuntimeError(f"Could not find project version in {pyproject_path}")
    return match.group(1)


def sha256_digest(data: bytes) -> str:
    digest = hashlib.sha256(data).digest()
    return "sha256=" + base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def build_wheel(aeclib_root: Path, out_dir: Path) -> Path:
    pyproject = aeclib_root / "pyproject.toml"
    src_pkg = aeclib_root / "src" / "aeclib"
    if not pyproject.exists() or not src_pkg.is_dir():
        raise FileNotFoundError(
            f"Expected aeclib repository at {aeclib_root} with pyproject.toml and src/aeclib/"
        )

    version = parse_version(pyproject)
    wheel_name = f"aeclib-{version}-py3-none-any.whl"
    dist_info = f"aeclib-{version}.dist-info"

    out_dir.mkdir(parents=True, exist_ok=True)
    # Remove stale aeclib wheels so public/wheels only holds the active version.
    for old_whl in out_dir.glob("aeclib-*.whl"):
        old_whl.unlink()

    wheel_path = out_dir / wheel_name
    records: list[tuple[str, str, int]] = []

    with zipfile.ZipFile(wheel_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(src_pkg.rglob("*")):
            if not file_path.is_file():
                continue
            if "__pycache__" in file_path.parts or file_path.name == ".DS_Store" or file_path.suffix == ".pyc":
                continue
            arcname = str(Path("aeclib") / file_path.relative_to(src_pkg)).replace("\\", "/")
            data = file_path.read_bytes()
            zf.writestr(arcname, data)
            records.append((arcname, sha256_digest(data), len(data)))

        metadata = (
            "Metadata-Version: 2.1\n"
            "Name: aeclib\n"
            f"Version: {version}\n"
            "Summary: Open-source computational logic engine for global building codes and standards.\n"
            "License: Apache-2.0\n"
            "Requires-Python: >=3.9\n"
        ).encode("utf-8")
        metadata_arc = f"{dist_info}/METADATA"
        zf.writestr(metadata_arc, metadata)
        records.append((metadata_arc, sha256_digest(metadata), len(metadata)))

        wheel_meta = (
            "Wheel-Version: 1.0\n"
            "Generator: lateral-viz-bundler\n"
            "Root-Is-Purelib: true\n"
            "Tag: py3-none-any\n"
        ).encode("utf-8")
        wheel_arc = f"{dist_info}/WHEEL"
        zf.writestr(wheel_arc, wheel_meta)
        records.append((wheel_arc, sha256_digest(wheel_meta), len(wheel_meta)))

        record_arc = f"{dist_info}/RECORD"
        record_lines = [f"{name},{digest},{size}" for name, digest, size in records]
        record_lines.append(f"{record_arc},,")
        zf.writestr(record_arc, ("\n".join(record_lines) + "\n").encode("utf-8"))

    manifest = {
        "package": "aeclib",
        "version": version,
        "wheel": wheel_name,
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return wheel_path


def main() -> None:
    repo_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description="Bundle aeclib into public/wheels for Pyodide")
    parser.add_argument(
        "--source",
        type=Path,
        default=repo_root.parent / "aeclib",
        help="Path to the sibling aeclib repository (default: ../aeclib)",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=repo_root / "public" / "wheels",
        help="Output directory for wheel and manifest (default: public/wheels)",
    )
    parser.add_argument(
        "--allow-existing",
        action="store_true",
        help="Skip rebuilding if --source does not exist and public/wheels/manifest.json is already present",
    )
    args = parser.parse_args()

    source_dir = args.source.resolve()
    out_dir = args.out.resolve()
    if args.allow_existing and not (source_dir / "pyproject.toml").exists():
        manifest_path = out_dir / "manifest.json"
        if manifest_path.exists():
            print(f"Using existing aeclib wheel manifest at {manifest_path}")
            return
        raise FileNotFoundError(
            f"Sibling aeclib repo not found at {source_dir} and no prebuilt wheel exists in {out_dir}. "
            "Pass --source <path-to-aeclib> to build the wheel."
        )

    wheel_path = build_wheel(source_dir, out_dir)
    size_kb = wheel_path.stat().st_size / 1024.0
    print(f"Bundled {wheel_path.name} ({size_kb:.1f} KB) -> {wheel_path.parent}")


if __name__ == "__main__":
    main()
