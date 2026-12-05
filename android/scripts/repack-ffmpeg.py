"""Replace the FFmpeg AAR's ARM64 WebP libraries and supply the Android C++ runtime."""

import io
from pathlib import Path
import subprocess
import sys
from zipfile import ZIP_DEFLATED, ZipFile

from inspect_native import inspect_elf


ARCHIVE = "jni/arm64-v8a/libffmpeg.zip.so"
WEBP_LIBRARIES = ("sharpyuv", "webp", "webpdecoder", "webpdemux", "webpmux")


def main(original, webp, cpp_runtime, readelf, output):
    replacements = {}
    libraries = [webp / f"lib{name}.so" for name in WEBP_LIBRARIES]
    for path in [*libraries, cpp_runtime]:
        data = path.read_bytes()
        detail = inspect_elf(data)
        if detail:
            raise ValueError(f"{path.name}: {detail}")
        dynamic = subprocess.check_output([readelf, "-d", path], text=True)
        if not any("(SONAME)" in line and f"[{path.name}]" in line for line in dynamic.splitlines()):
            raise ValueError(f"Unexpected SONAME for {path.name}")
        replacements["usr/lib/" + path.name] = data

    staged = output.with_suffix(".tmp")
    with ZipFile(original) as sources, ZipFile(staged, "w", ZIP_DEFLATED) as result:
        with ZipFile(io.BytesIO(sources.read(ARCHIVE))) as native:
            expected = set(replacements) - {"usr/lib/libc++_shared.so"}
            if not expected.issubset(native.namelist()):
                raise ValueError("Unexpected upstream FFmpeg library layout")
            rebuilt = io.BytesIO()
            with ZipFile(rebuilt, "w", ZIP_DEFLATED) as runtime:
                for entry in native.infolist():
                    if entry.filename not in replacements:
                        runtime.writestr(entry, native.read(entry))
                for name, data in replacements.items():
                    runtime.writestr(name, data)
        for entry in sources.infolist():
            if entry.filename == ARCHIVE:
                result.writestr(entry, rebuilt.getvalue())
            elif not entry.filename.startswith("jni/") or entry.filename.startswith("jni/arm64-v8a/"):
                result.writestr(entry, sources.read(entry))
    staged.replace(output)
    print(f"Prepared {output.name} with 16 KB WebP libraries and Android libc++.")


if __name__ == "__main__":
    main(*(Path(arg) for arg in sys.argv[1:]))
