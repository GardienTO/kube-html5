# Vérifie une grande zone de l'archive restaurée (décodage RLE Eternaltwin) : python verifier.py
import subprocess, base64, zlib, collections, sys
def rle_decode(data, size):
    out = bytearray(size); o = 0; i = 0; n = len(data)
    while i < n:
        f = data[i]; rep = f & 0x80
        if (f & 0x60) == 0x60: L = ((f << 16) | (data[i+1] << 8) | data[i+2]) & 0x1FFFFF; i += 3
        elif (f & 0x40) == 0x40: L = ((f << 8) | data[i+1]) & 0x1FFF; i += 2
        else: L = f & 0x3F; i += 1
        if L == 0: L = 0x200000
        if rep: out[o:o+L] = bytes([data[i]]) * L; i += 1
        else: out[o:o+L] = data[i:i+L]; i += L
        o += L
    assert o == size, (o, size)
    return out
def chunk(cx, cy):
    r = subprocess.run(['docker', 'exec', 'kube-archive-pg', 'psql', '-U', 'postgres', '-d', 'kube_db', '-At', '-c', f"SELECT encode(data,'base64') FROM chunks WHERE cx={cx} AND cy={cy}"], capture_output=True, text=True)
    raw = base64.b64decode(r.stdout.replace('\n', ''))
    assert raw[0] == 0x11
    return rle_decode(zlib.decompress(raw[1:], -15), 256*256*32)
c = chunk(0, 0)
hist = collections.Counter(c); print('kubes les plus fréquents (id: nombre):', hist.most_common(8))
levels = [sum(1 for i in range(65536) if c[i + z*65536] == 2) for z in range(4)]
print('eau par hauteur z=0..3 :', levels)
top = [max((z for z in range(32) if c[x + y*256 + z*65536]), default=-1) for (x, y) in [(10, 10), (128, 128), (200, 50)]]
print('hauteur de quelques colonnes :', top)
