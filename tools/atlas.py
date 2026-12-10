#!/usr/bin/env python3
"""Assemble les textures 16 x 16 des kubes (sorties par tools/extract.py) en une seule image pour le rendu WebGL.

Produit atlas.png (256 x 256 : 16 textures par ligne, dans l'ordre alphabétique des noms) et atlas.json :
{nom: {i: position dans l'atlas, t: a de la transparence, c: couleur moyenne [r, g, b] (cartes, particules)}}.

    python tools/atlas.py dossier_des_textures src/public/tex
"""
import json
import os
import sys

from PIL import Image

TILE, PER_ROW = 16, 16


def main(src, out_dir):
    names = sorted(f[:-4] for f in os.listdir(src)
                   if f.endswith('.png') and Image.open(os.path.join(src, f)).size == (TILE, TILE))
    atlas = Image.new('RGBA', (TILE * PER_ROW, TILE * PER_ROW), (0, 0, 0, 0))
    meta = {}
    for i, name in enumerate(names):
        tile = Image.open(os.path.join(src, name + '.png')).convert('RGBA')
        atlas.paste(tile, ((i % PER_ROW) * TILE, (i // PER_ROW) * TILE))
        pixels = list(tile.getdata())
        transparent = any(p[3] < 255 for p in pixels)
        opaque = [p for p in pixels if p[3] > 128] or pixels   # couleur moyenne des pixels visibles
        average = [sum(p[c] for p in opaque) // len(opaque) for c in range(3)]
        meta[name] = {'i': i, 't': transparent, 'c': average}
    atlas.save(os.path.join(out_dir, 'atlas.png'))
    with open(os.path.join(out_dir, 'atlas.json'), 'w') as f:
        json.dump(meta, f, separators=(',', ':'))
    print(len(names), 'textures')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit('usage : python tools/atlas.py DOSSIER_DES_TEXTURES DOSSIER_DE_SORTIE')
    main(sys.argv[1], sys.argv[2])
