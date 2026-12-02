#!/usr/bin/env python3
"""Pixel diff of two screenshot folders. Usage: compare.py <dir a> <dir b>
Prints one line per differing image: "noise?" for a few low-difference pixels,
"REAL CHANGE" otherwise, and "missing"/"size" when images don't pair up."""
import sys, os
from PIL import Image, ImageChops

a, b = sys.argv[1], sys.argv[2]
for name in sorted(set(os.listdir(a)) | set(os.listdir(b))):
    if not name.endswith(".png"):
        continue
    pa, pb = os.path.join(a, name), os.path.join(b, name)
    if not (os.path.exists(pa) and os.path.exists(pb)):
        print(f"missing      {name}")
        continue
    ia, ib = Image.open(pa).convert("RGB"), Image.open(pb).convert("RGB")
    if ia.size != ib.size:
        print(f"size         {name} {ia.size} vs {ib.size}")
        continue
    d = ImageChops.difference(ia, ib)
    box = d.getbbox()
    if not box:
        continue
    px = [max(p) for p in d.get_flattened_data() if max(p) > 0] if hasattr(d, "get_flattened_data") else [max(p) for p in d.getdata() if max(p) > 0]
    kind = "noise?      " if len(px) < 400 and max(px) < 40 else "REAL CHANGE "
    print(f"{kind} {name} pixels={len(px)} max={max(px)} box={box}")
print("done")
