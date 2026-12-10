#!/usr/bin/env python3
"""Sort en PNG les images exportées d'un fichier Flash (textures des kubes : client/gfx.swf du jeu d'origine).

Chaque image porte le nom de son symbole exporté (BAmethyste.png, BCaverns.png...). Ensuite, tools/atlas.py
assemble les textures 16 x 16 dans src/public/tex/atlas.png.

    python tools/extract.py gfx.swf dossier_de_sortie
"""
import os
import struct
import sys
import zlib

from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
import swf  # noqa: E402

TAG_LOSSLESS, TAG_LOSSLESS_ALPHA = 20, 36      # DefineBitsLossless, DefineBitsLossless2
FORMAT_PALETTE, FORMAT_32BIT = 3, 5


def unpremultiply(r, g, b, a):
    """Les images avec transparence sont stockées « prémultipliées » par l'alpha."""
    if a:
        r, g, b = (min(255, c * 255 // a) for c in (r, g, b))
    return r, g, b


def palette_image(tag, body, w, h):
    colors = body[7] + 1
    raw = zlib.decompress(body[8:])
    size = 4 if tag == TAG_LOSSLESS_ALPHA else 3
    palette = [raw[i * size:i * size + size] for i in range(colors)]
    pixels = raw[colors * size:]
    pitch = (w + 3) & ~3                       # lignes alignées sur 4 octets
    out = bytearray()
    for y in range(h):
        for x in range(w):
            entry = palette[pixels[y * pitch + x]]
            if tag == TAG_LOSSLESS_ALPHA:
                out += bytes((*unpremultiply(*entry), entry[3]))
            else:
                out += bytes((entry[0], entry[1], entry[2], 255))
    return out


def argb_image(tag, body, w, h):
    raw = zlib.decompress(body[7:])
    out = bytearray()
    for i in range(w * h):
        a, r, g, b = raw[i * 4:i * 4 + 4]
        if tag == TAG_LOSSLESS_ALPHA:
            r, g, b = unpremultiply(r, g, b, a)
        else:
            a = 255
        out += bytes((r, g, b, a))
    return out


def main(path, out_dir):
    data = swf.load(path)
    os.makedirs(out_dir, exist_ok=True)
    names = swf.symbols(data)
    saved = 0
    for tag, body in swf.tags(data):
        if tag not in (TAG_LOSSLESS, TAG_LOSSLESS_ALPHA):
            continue
        cid, fmt, w, h = struct.unpack('<HBHH', body[:7])
        if cid not in names:
            continue
        if fmt == FORMAT_PALETTE:
            pixels = palette_image(tag, body, w, h)
        elif fmt == FORMAT_32BIT:
            pixels = argb_image(tag, body, w, h)
        else:
            print('format non pris en charge :', fmt, names[cid])
            continue
        Image.frombytes('RGBA', (w, h), bytes(pixels)).save(os.path.join(out_dir, names[cid] + '.png'))
        saved += 1
    print(saved, 'images enregistrées')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit('usage : python tools/extract.py FICHIER.swf DOSSIER_DE_SORTIE')
    main(sys.argv[1], sys.argv[2])
