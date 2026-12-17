"""Check the installed one-shot PNG sanitizer using generated, non-personal pixels.

Run python3 scripts/jc-image-check.py [PATH/TO/jc-image] [--bench].
"""
import argparse
import base64
from pathlib import Path
import random
import resource
import struct
import subprocess
import time
import zlib

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("encoder", nargs="?", type=Path, default=Path("electron/native/jc-image"))
parser.add_argument("--bench", action="store_true")
args = parser.parse_args()
binary = args.encoder.resolve()
sig = b"\x89PNG\r\n\x1a\n"
# A 4 by 2 red swatch encoded with ffmpeg, no external image assets.
jpeg = base64.b64decode(
    "/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYwLjMxLjEwMgD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABMAAEBAAAAAAAAAAAAAAAAAAAABgEBAQAAAAAAAAAAAAAAAAAABgcQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAACAAQDASIAAhEAAxEA/9oADAMBAAIRAxEAPwCLAFF/f//Z")
marker = b"PRIVATE_TEST_MARKER"


def chunk(tag, payload):
    return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", zlib.crc32(tag + payload))


def png(w, h, extra=b"", noise=False):
    header = chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
    if noise:
        rng = random.Random(14)
        pixels = b"".join(b"\0" + rng.randbytes(3*w) for _ in range(h))
    else:
        row = (b"\xff\xea\xba" * (w//2) + b"\x15\x53\x66" * (w-w//2))
        pixels = (b"\0"+row)*h
    return sig + header + extra + chunk(b"IDAT", zlib.compress(pixels)) + chunk(b"IEND", b"")


def exif(value):
    return (b"II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0" +
            struct.pack("<H", value) + b"\0"*6)


def verify(data, dimensions=None):
    result = subprocess.run([binary], env={}, input=data, timeout=5, capture_output=True, cwd="/")
    assert not result.stderr
    if not dimensions:
        assert result.returncode != 0 and not result.stdout
        return
    out = result.stdout
    assert result.returncode == 0 and len(out) <= 1048576
    assert marker not in out and out.startswith(sig)
    assert struct.unpack(">II", out[16:24]) == dimensions
    assert out[24:29] == bytes([8, 2, 0, 0, 0])
    tags, pos = [], 8
    while pos < len(out):
        count, tag = struct.unpack_from(">I4s", out, pos)
        tags.append(tag)
        assert chunk(tag, out[pos+8:pos+8+count]) == out[pos:pos+count+12]
        pos += count + 12
    assert tags[0] == b"IHDR" and tags[-1] == b"IEND" and set(tags[1:-1]) == {b"IDAT"}


subprocess.run([binary, "--check"], env={}, check=True, timeout=5)
annotated = png(2000, 1000, chunk(b"tEXt", b"comment\0"+marker))
verify(annotated, (1280, 640))
verify(jpeg, (4, 2))
for direction in range(1, 9):
    data = b"Exif\0\0"+exif(direction)
    verify(jpeg[:2] + b"\xff\xe1" + struct.pack(">H", len(data)+2) + data + jpeg[2:],
           (2, 4) if direction >= 5 else (4, 2))
    verify(png(41, 15, chunk(b"eXIf", exif(direction))), (15, 41) if direction >= 5 else (41, 15))
bad = [b"", b"GIF89a", b"<html>", jpeg[:-3], annotated[:-1], annotated+marker, jpeg+marker,
       jpeg[:2] + b"\xff\xe2\0\x06MPF\0" + jpeg[2:], b"x"*4194305,
       png(20, 10, chunk(b"acTL", bytes(8))), png(10, 20, chunk(b"eXIf", b"II")),
       png(10, 20, chunk(b"eXIf", exif(9))), annotated.replace(marker, b"a"*len(marker)),
       png(4097, 1), png(4096, 2049), png(800, 800, noise=True)]
for data in bad:
    verify(data)
print(f"Encoder · isolation probe and 18 valid images passed, {len(bad)} invalid inputs rejected", flush=True)
if args.bench:
    durations = []
    for i in range(50):
        w, h = 320 + 64*i, 160 + 32*i
        sample = png(w, h, chunk(b"tEXt", b"note\0"+marker))
        start = time.monotonic()
        verify(sample, (min(1280, w), min(640, h)))
        durations.append(1000 * (time.monotonic()-start))
        if (i+1) % 10 == 0:
            print(f"Encoder · {i+1}/50 checked", flush=True)
    peak = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
    print(f"Encoder · p95 {sorted(durations)[47]:.1f} ms, max {max(durations):.1f} ms, peak RSS {peak} KiB")
    assert sorted(durations)[47] <= 2000 and peak < 128 * 1024
