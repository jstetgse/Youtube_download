"""Inventory the shipped ARM64 ELF files and correlate available binary evidence."""

import argparse
import csv
import hashlib
import io
from pathlib import Path
import re
import tarfile
from zipfile import ZipFile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def elf_entries(archive, prefix=""):
    for name in sorted(archive.namelist()):
        if name.endswith("/") or (not prefix and "/arm64-v8a/" not in "/" + name):
            continue
        with archive.open(name) as entry:
            magic = entry.read(4)
            if magic == b"\x7fELF":
                yield prefix + name, digest(magic + entry.read())
            elif magic == b"PK\x03\x04":
                with ZipFile(io.BytesIO(magic + entry.read())) as child:
                    yield from elf_entries(child, prefix + name + "!/")


def deb_elfs(path):
    with path.open("rb") as source:
        if source.read(8) != b"!<arch>\n":
            raise ValueError(f"Not a Debian archive: {path}")
        while header := source.read(60):
            name = header[:16].decode("ascii").strip().rstrip("/")
            size = int(header[48:58])
            if name.startswith("data.tar"):
                with tarfile.open(fileobj=io.BytesIO(source.read(size)), mode="r:*") as payload:
                    for entry in payload:
                        if entry.isfile():
                            with payload.extractfile(entry) as file:
                                magic = file.read(4)
                                if magic == b"\x7fELF":
                                    yield entry.name, digest(magic + file.read())
                return
            source.seek(size + size % 2, 1)
        raise ValueError(f"No data archive: {path}")


def component(name):
    if "/Cryptodome/" in name:
        return "PyCryptodomex"
    if "/lib-dynload/" in name or "libpython3" in name or name.endswith("/libpython.so"):
        return "CPython"
    if re.search(r"/(libav(?:codec|device|filter|format|util)|libpostproc|libsw(?:resample|scale))\.so", name):
        return "FFmpeg core"
    base = name.rsplit("/", 1)[-1]
    return {
        "libffmpeg.so": "FFmpeg core", "libffprobe.so": "FFmpeg core", "libqjs.so": "QuickJS",
        "libqueueexec.so": "Media Downloader launcher", "libandroidx.graphics.path.so": "AndroidX Graphics Path",
        "libc++_shared.so": "Android NDK libc++", "libx265.so": "x265",
    }.get(base, "WebP / SharpYUV" if base.startswith(("libwebp", "libsharpyuv")) else "Transitive native library")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--aar", action="append", default=[], type=Path)
    parser.add_argument("--deb", action="append", default=[], type=Path)
    parser.add_argument("--local", action="append", default=[], type=Path)
    args = parser.parse_args()
    evidence = {}
    for path in args.aar:
        with ZipFile(path) as archive:
            for name, sha in elf_entries(archive):
                evidence.setdefault(sha, []).append(path.name + ":" + name)
    for path in args.deb:
        for name, sha in deb_elfs(path):
            evidence.setdefault(sha, []).append(path.name + ":" + name)
    for path in args.local:
        evidence.setdefault(digest(path.read_bytes()), []).append("local build:" + path.name)
    with ZipFile(args.apk) as archive, args.output.open("w", newline="", encoding="utf-8") as output:
        rows = list(elf_entries(archive))
        writer = csv.writer(output, delimiter="\t")
        writer.writerow(("APK path", "SHA-256", "Component or file group", "Byte-identical inputs"))
        for name, sha in rows:
            writer.writerow((name, sha, component(name), " | ".join(evidence.get(sha, []))))
    print(f"{len(rows)} ELF entries, {sum(sha in evidence for _, sha in rows)} with a byte-identical input")


if __name__ == "__main__":
    main()
