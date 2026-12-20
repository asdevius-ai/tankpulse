"""Minimap images for the battle map on the site, from the game client.

Each map's minimap (spaces/<map>/mmap.dds) covers exactly the arena's
boundingBox, which the BattleSync mod records per battle, so positions map
straight onto the image. Writes docs/img/maps/<map>.webp (Python 3 + Pillow):

    python scripts/extract-minimaps.py "C:/Games/World_of_Tanks_EU"
"""
import glob
import io
import os
import re
import sys
import zipfile

from PIL import Image

SIZE = 768
OUT = os.path.join(os.path.dirname(__file__), '..', 'docs', 'img', 'maps')


def main(game):
    os.makedirs(OUT, exist_ok=True)
    found = {}
    # The plain package first; the _hd one only for maps the plain one lacks.
    pkgs = sorted(glob.glob(os.path.join(game, 'res', 'packages', '*.pkg')), key=lambda p: (p.endswith('_hd.pkg'), p))
    for pkg in pkgs:
        if not re.match(r'^\d', os.path.basename(pkg)):
            continue
        try:
            z = zipfile.ZipFile(pkg)
        except zipfile.BadZipFile:
            continue
        for name in z.namelist():
            m = re.match(r'spaces/([^/]+)/mmap\.dds$', name)
            if m and m.group(1) not in found:
                found[m.group(1)] = (pkg, name)
    total = 0
    for space, (pkg, name) in sorted(found.items()):
        with zipfile.ZipFile(pkg) as z:
            img = Image.open(io.BytesIO(z.read(name))).convert('RGB')
        img = img.resize((SIZE, SIZE), Image.LANCZOS)
        path = os.path.join(OUT, space + '.webp')
        img.save(path, 'WEBP', quality=78, method=6)
        total += os.path.getsize(path)
    print('%d minimaps, %.1f MB -> %s' % (len(found), total / 1048576, os.path.normpath(OUT)))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'C:/Games/World_of_Tanks_EU')
