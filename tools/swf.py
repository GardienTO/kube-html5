#!/usr/bin/env python3
"""Lecture minimale d'un fichier Flash (.swf) : en-tête, balises, noms des symboles exportés.

Utilisé par tools/extract.py pour sortir les textures du jeu d'origine (client/gfx.swf).
En ligne de commande, affiche le contenu d'un .swf :

    python tools/swf.py gfx.swf
"""
import struct
import sys
import zlib
from collections import Counter

# codes de balises SWF utiles ici
TAG_EXPORT_ASSETS = 76
TAGS_WITH_ID = (6, 20, 21, 35, 36, 90)   # images (JPEG, sans perte) : leur identifiant de symbole est en tête


def load(path):
    """Contenu décompressé du fichier (SWF non compressé « FWS » ou compressé zlib « CWS »)."""
    data = open(path, 'rb').read()
    signature = data[:3]
    if signature == b'CWS':
        data = data[:8] + zlib.decompress(data[8:])
    elif signature == b'ZWS':
        raise ValueError('SWF compressé en LZMA : non pris en charge')
    return data


def tags(data):
    """Balises du fichier : (code, contenu), dans l'ordre."""
    nbits = data[8] >> 3                       # le cadre de la scène (RECT) a une taille variable
    rect_bytes = (5 + nbits * 4 + 7) // 8
    pos = 8 + rect_bytes + 4                   # + cadence et nombre d'images
    while pos < len(data):
        header = struct.unpack('<H', data[pos:pos + 2])[0]
        pos += 2
        code, length = header >> 6, header & 63
        if length == 63:                       # balise longue : la vraie longueur suit sur 4 octets
            length = struct.unpack('<I', data[pos:pos + 4])[0]
            pos += 4
        yield code, data[pos:pos + length]
        pos += length


def symbols(data):
    """Symboles exportés : {identifiant: nom}."""
    names = {}
    for code, body in tags(data):
        if code != TAG_EXPORT_ASSETS:
            continue
        count = struct.unpack('<H', body[:2])[0]
        pos = 2
        for _ in range(count):
            cid = struct.unpack('<H', body[pos:pos + 2])[0]
            pos += 2
            end = body.index(b'\0', pos)
            names[cid] = body[pos:end].decode('latin1')
            pos = end + 1
    return names


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('usage : python tools/swf.py FICHIER.swf')
    data = load(sys.argv[1])
    print(dict(Counter(code for code, _ in tags(data))))
    kinds = {}
    for code, body in tags(data):
        if code in TAGS_WITH_ID:
            kinds[struct.unpack('<H', body[:2])[0]] = code
    for cid, name in sorted(symbols(data).items()):
        print(cid, kinds.get(cid), name)
