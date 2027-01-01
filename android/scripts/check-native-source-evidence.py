"""Recheck the ELF inventory against an APK and unmodified Debian packages."""

import argparse
import csv
import hashlib
import io
import tarfile
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def apk_elfs(archive, prefix=""):
    for entry in sorted(archive.namelist()):
        if entry.endswith("/") or (not prefix and not entry.startswith("lib/")):
            continue
        with archive.open(entry) as stream:
            magic = stream.read(4)
            if magic == b"\x7fELF":
                yield prefix + entry, sha256(magic + stream.read())
            elif magic == b"PK\x03\x04":
                with ZipFile(io.BytesIO(magic + stream.read())) as nested:
                    yield from apk_elfs(nested, prefix + entry + "!/")


def package_elfs(package):
    with package.open("rb") as stream:
        if stream.read(8) != b"!<arch>\n":
            raise ValueError(f"Invalid Debian archive {package.name}")
        while header := stream.read(60):
            if len(header) != 60 or header[58:] != b"`\n":
                raise ValueError(f"Invalid ar entry in {package.name}")
            name = header[:16].decode("ascii").strip().rstrip("/")
            size = int(header[48:58])
            if not name.startswith("data.tar"):
                stream.seek(size + size % 2, 1)
                continue
            with tarfile.open(fileobj=io.BytesIO(stream.read(size)), mode="r:*") as archive:
                for entry in archive:
                    if not entry.isfile():
                        continue
                    with archive.extractfile(entry) as payload:
                        if payload.read(4) == b"\x7fELF":
                            yield sha256(b"\x7fELF" + payload.read()), entry.name
            return
    raise ValueError(f"Missing data archive in {package.name}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    parser.add_argument("inventory", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("packages", type=Path, nargs="*")
    args = parser.parse_args()

    with args.inventory.open(encoding="utf-8-sig", newline="") as stream:
        expected = {row["APK path"]: row for row in csv.DictReader(stream, delimiter="\t") if row["APK path"]}
    with ZipFile(args.apk) as archive:
        actual = dict(apk_elfs(archive))
    if actual != {path: row["SHA-256"] for path, row in expected.items()}:
        raise SystemExit("ELF inventory differs from APK; resolve before attributing sources")

    package_matches = defaultdict(list)
    for package in args.packages:
        package_hash = sha256(package.read_bytes())
        for value, member in package_elfs(package):
            package_matches[value].append(f"{package.name} ({package_hash})!/{member}")

    with args.output.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream, delimiter="\t", lineterminator="\n")
        writer.writerow(["APK path", "SHA-256", "Component", "Recorded binary input", "Direct Debian byte match"])
        for path, value in actual.items():
            row = expected[path]
            writer.writerow([path, value, row["Component or file group"], row["Byte-identical inputs"],
                             " | ".join(package_matches.get(value, ()))])
    matched = sum(value in package_matches for value in actual.values())
    print(f"APK ELF entries checked: {len(actual)}; direct Debian matches: {matched}")


if __name__ == "__main__":
    main()
