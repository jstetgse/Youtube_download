"""Check ARM64 ELF load segments in the APK and its packaged runtime archives."""

import argparse
import io
import struct
from pathlib import Path
from zipfile import ZipFile

PAGE_SIZE = 16384


def inspect_elf(data):
    if data[4:6] != b"\x02\x01" or struct.unpack_from("<H", data, 18)[0] != 183:
        return "unexpected ELF class, byte order or machine"
    table_offset = struct.unpack_from("<Q", data, 32)[0]
    entry_size, count = struct.unpack_from("<HH", data, 54)
    for index in range(count):
        start = table_offset + entry_size * index
        kind, _, offset, address, _, _, _, alignment = struct.unpack_from("<IIQQQQQQ", data, start)
        if kind == 1 and (alignment < PAGE_SIZE or (offset - address) % PAGE_SIZE):
            return "LOAD segment alignment is " + hex(alignment)
    return None


def collect(archive, prefix=""):
    for entry in sorted(archive.namelist()):
        if entry.endswith("/") or (not prefix and not entry.startswith("lib/")):
            continue
        with archive.open(entry) as stream:
            magic = stream.read(4)
            if magic == b"\x7fELF":
                yield prefix + entry, inspect_elf(magic + stream.read(65532))
            elif magic == b"PK\x03\x04":
                with ZipFile(io.BytesIO(magic + stream.read())) as nested:
                    yield from collect(nested, prefix + entry + "!/")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    args = parser.parse_args()

    with ZipFile(args.apk) as apk:
        architectures = {name.split("/")[1] for name in apk.namelist() if name.startswith("lib/")}
        entries = list(collect(apk))
    print("APK ABIs:", ", ".join(sorted(architectures)))
    print("ELF entries inspected:", len(entries))
    failures = [(path, error) for path, error in entries if error]
    for path, error in failures:
        print(f"FAIL {path}: {error}")
    if architectures != {"arm64-v8a"} or not entries or failures:
        return 1
    print("All bundled ARM64 ELF load segments passed 16 KB alignment checks.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
