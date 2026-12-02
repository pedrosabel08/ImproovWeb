"""Read-only evidence from approved render outputs, without opening scenes."""

from __future__ import annotations
import ntpath
import os
import re
import struct

from deadline_output import validate_outputs

RENDERS_ROOT = r"\\192.168.0.250\renders2"


def render_path(value):
    # Same M: mapping used by the production monitor. No guessed fallback paths.
    value = str(value).replace("/", "\\")
    if value[:2].casefold() == "m:":
        value = RENDERS_ROOT + value[2:]
    if any(p in {".", ".."} for p in value.split("\\")):
        raise ValueError("Travessia de diretórios na saída do render.")
    value = ntpath.normpath(value)
    if not ntpath.normcase(value).startswith(ntpath.normcase(RENDERS_ROOT) + "\\"):
        raise ValueError("Saída fora do compartilhamento de renders autorizado.")
    return value


def image_dimensions(path):
    """Read dimensions by content, including EXR dataWindow and JPEG elements."""
    with open(path, "rb") as handle:
        head = handle.read(32)
        if head[:4] == b"\x76\x2f\x31\x01":
            handle.seek(8)

            def zero_string():
                value = bytearray()
                for _ in range(256):
                    char = handle.read(1)
                    if not char:
                        raise ValueError("Cabeçalho EXR truncado.")
                    if char == b"\0":
                        return bytes(value)
                    value.extend(char)
                raise ValueError("Atributo EXR inválido.")

            for _ in range(1024):
                name = zero_string()
                if not name:
                    break
                kind = zero_string()
                raw = handle.read(4)
                if len(raw) != 4:
                    break
                size = struct.unpack("<I", raw)[0]
                if size > 4 * 1024 * 1024:
                    raise ValueError("Atributo EXR excede o limite.")
                if name == b"dataWindow" and kind == b"box2i" and size == 16:
                    x, y, xmax, ymax = struct.unpack("<4i", handle.read(16))
                    dimensions = xmax - x + 1, ymax - y + 1
                    if min(dimensions) < 1 or max(dimensions) > 65536:
                        raise ValueError("Dimensões EXR inválidas.")
                    return dimensions
                handle.seek(size, 1)
            raise ValueError("Resolução EXR indisponível.")
        if head.startswith(b"\x89PNG\r\n\x1a\n") and head[12:16] == b"IHDR":
            return struct.unpack(">II", head[16:24])
        if head.startswith(b"\xff\xd8"):
            handle.seek(2)
            while handle.tell() < 4 * 1024 * 1024:
                marker = handle.read(1)
                if marker != b"\xff":
                    break
                while marker == b"\xff":
                    marker = handle.read(1)
                if not marker or marker in (b"\xda", b"\xd9"):
                    break
                if marker in (b"\x01",) or 0xD0 <= marker[0] <= 0xD7:
                    continue
                raw = handle.read(2)
                if len(raw) != 2:
                    break
                size = struct.unpack(">H", raw)[0]
                if size < 2:
                    break
                if marker[0] in {
                    0xC0,
                    0xC1,
                    0xC2,
                    0xC3,
                    0xC5,
                    0xC6,
                    0xC7,
                    0xC9,
                    0xCA,
                    0xCB,
                    0xCD,
                    0xCE,
                    0xCF,
                }:
                    raw = handle.read(5)
                    height, width = struct.unpack(">HH", raw[1:5])
                    return width, height
                handle.seek(size - 2, 1)
            raise ValueError("Resolução JPEG indisponível.")
        if head[:2] == b"BM":
            width, height = struct.unpack("<ii", head[18:26])
            return abs(width), abs(height)
        if head[:4] in {b"II*\0", b"MM\0*"}:
            endian = "<" if head[:2] == b"II" else ">"
            offset = struct.unpack(endian + "I", head[4:8])[0]
            handle.seek(offset)
            count = struct.unpack(endian + "H", handle.read(2))[0]
            values = {}
            for _ in range(min(count, 4096)):
                entry = handle.read(12)
                tag, kind, count_values = struct.unpack(endian + "HHI", entry[:8])
                if tag in {256, 257} and count_values == 1 and kind in {3, 4}:
                    values[tag] = struct.unpack(
                        endian + ("H" if kind == 3 else "I"),
                        entry[8:10] if kind == 3 else entry[8:12],
                    )[0]
            if 256 in values and 257 in values:
                return values[256], values[257]
        if ntpath.splitext(path)[1].casefold() == ".tga" and len(head) >= 18:
            return struct.unpack("<HH", head[12:16])
    raise ValueError(
        "Formato sem leitor de resolução disponível: " + ntpath.basename(path)
    )


def check_outputs(plugin, frame_spec, expected, *, mapper=render_path, required=None):
    outputs = {
        key: mapper(value)
        for key, value in plugin.items()
        if value
        and (
            key == "RenderOutput"
            or re.fullmatch(r"RenderElementOutputFilename\d+", key)
        )
    }
    if not outputs.get("RenderOutput"):
        raise ValueError("Saída principal indisponível.")
    required = required or list(outputs)
    padding = (
        0
        if str(plugin.get("RemovePadding", "0")) == "1"
        else int(plugin.get("Padding", 4))
    )
    checked = validate_outputs(
        outputs,
        required,
        frame_spec,
        folder=ntpath.dirname(outputs["RenderOutput"]),
        padding=padding,
    )
    evidence = []
    for path in checked:
        before = os.stat(path)
        actual = image_dimensions(path)
        after = os.stat(path)
        if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
            raise ValueError(
                "Arquivo mudou durante a conferência: " + ntpath.basename(path)
            )
        if tuple(actual) != tuple(expected):
            raise ValueError(
                "Resolução real divergente em "
                + ntpath.basename(path)
                + ": "
                + str(actual)
                + ", esperada "
                + str(tuple(expected))
            )
        evidence.append(
            {
                "file": path,
                "width": actual[0],
                "height": actual[1],
                "size": after.st_size,
                "mtime_ns": after.st_mtime_ns,
            }
        )
    return evidence
