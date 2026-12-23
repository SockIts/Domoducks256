#!/usr/bin/env python3
"""Verify the GitHub backup, or restore originals and offline playback copies."""

import argparse
from contextlib import ExitStack
import hashlib
import json
from pathlib import Path
import re
from zipfile import ZipFile

REFERENCE = re.compile(
    rb"(?<![\w./:-])(?:https?://(?:ordinals\.com|ord-mirror\.magiceden\.dev|"
    rb"ordinals\.fractalbitcoin\.io|(?:fractal-)?static\.unisat\.(?:io|space)))?"
    rb"/content/([a-f0-9]{64}i\d+)",
    re.IGNORECASE,
)
SCRIPTABLE = {"text/html", "image/svg+xml", "text/javascript", "application/javascript"}
EXTENSIONS = {
    "text/html": ".html", "text/plain": ".txt", "image/png": ".png",
    "image/webp": ".webp", "image/svg+xml": ".svg", "image/jpeg": ".jpg",
    "image/gif": ".gif", "text/javascript": ".js", "application/javascript": ".js",
    "application/json": ".json",
}

def check_bytes(data, record, name):
    if len(data) != record["bytes"] or hashlib.sha256(data).hexdigest() != record["sha256"]:
        raise ValueError(f"Backup verification failed for {name}")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets-root", type=Path, default=Path(__file__).resolve().parent,
                        help="Repository checkout containing the inherited assets folder")
    parser.add_argument("--output", type=Path, help="New directory for original and offline copies")
    args = parser.parse_args()

    bundle = Path(__file__).resolve().parent
    manifest = json.loads((bundle / "domoducks-backup-index.json").read_text(encoding="utf-8"))
    if args.output and args.output.exists():
        parser.error("Choose an output directory that does not already exist")

    with ExitStack() as stack:
        archives = {}
        for name, record in manifest["archives"].items():
            path = bundle / name
            check_bytes(path.read_bytes(), record, name)
            archive = stack.enter_context(ZipFile(path))
            if len(archive.namelist()) != record["files"]:
                raise ValueError(f"Unexpected member count in {name}")
            archives[name] = archive

        for chain, records in manifest["inscriptions"].items():
            names = {inscription: inscription + EXTENSIONS.get(record["type"], ".bin")
                     for inscription, record in records.items()}
            if args.output:
                for variant in ("originals", "offline"):
                    (args.output / variant / chain).mkdir(parents=True)

            for inscription, record in records.items():
                if "tracked_path" in record:
                    data = (args.assets_root / record["tracked_path"]).read_bytes()
                else:
                    data = archives[record["archive"]].read(record["member"])
                check_bytes(data, record, inscription)
                if any(dependency not in names for dependency in record.get("content_references", [])):
                    raise ValueError(f"Missing dependency for {inscription}")
                if not args.output:
                    continue
                filename = names[inscription]
                (args.output / "originals" / chain / filename).write_bytes(data)
                if record["type"] in SCRIPTABLE:
                    def local_reference(match):
                        return ("./" + names[match[1].decode().lower()]).encode()
                    data = REFERENCE.sub(local_reference, data)
                (args.output / "offline" / chain / filename).write_bytes(data)

            print(f"{chain}: verified {len(records):,} records and their listed dependencies")

if __name__ == "__main__":
    main()
