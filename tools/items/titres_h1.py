# Titres « Nouveautés », « Messagerie », « Classement » et « Photos » dans le style exact des titres d'origine (h1_help.gif, h1_shop.gif, h1_zone.gif).
# Les pixels viennent tous des images d'origine : chaque pixel du nouveau titre reprend la couleur du pixel d'origine dont le voisinage
# (forme des lettres autour) est le plus proche. Les lettres manquantes (V, A, S, É, G, R, L, H, M, grands N, M, C, P) sont dessinées en masque, au même trait.
# Usage, depuis kube-html5/ : python tools/items/titres_h1.py src/public/img/loc/fr src/public/img/loc/fr/h1_<nom>.png [nouveautes | messagerie | classement | photos | administration | test]
import sys
import numpy as np
from PIL import Image

SRC, OUT = sys.argv[1], sys.argv[2]
TEST = len(sys.argv) > 3 and sys.argv[3] == 'test'
def load(n): return np.array(Image.open(f'{SRC}/{n}').convert('RGB')).astype(int)
help_, shop, zone = load('h1_help.gif'), load('h1_shop.gif'), load('h1_zone.gif')
lum = lambda a: 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
BG = np.array([76, 165, 205])

R = 3
yy, xx = np.mgrid[-R:R + 1, -R:R + 1]
W = np.exp(-(xx ** 2 + yy ** 2) / 6.0).ravel()

def patches(mask):
    h, w = mask.shape
    p = np.pad(mask, R)
    out = np.zeros((h, w, (2 * R + 1) ** 2), bool)
    k = 0
    for dy in range(2 * R + 1):
        for dx in range(2 * R + 1):
            out[:, :, k] = p[dy:dy + h, dx:dx + w]; k += 1
    return out

def exemplars(items):
    """items : [(image, masque, x0, x1, y0, y1)] -> (patchs, couleurs)"""
    P, C = [], []
    for img, mask, x0, x1, y0, y1 in items:
        pt = patches(mask)
        for y in range(y0, y1):
            for x in range(x0, x1):
                P.append(pt[y, x]); C.append(img[y, x])
    return np.array(P), np.array(C)

def synth(mask, ex):
    P, C = ex
    pt = patches(mask)
    h, w = mask.shape
    out = np.zeros((h, w, 3), int)
    for y in range(h):
        for x in range(w):
            d = ((P != pt[y, x]) * W).sum(1)
            d += (P[:, (2 * R + 1) ** 2 // 2] != mask[y, x]) * 1000    # le pixel lui-même : même nature
            out[y, x] = C[d.argmin()]
    return out

# ------------------------------------------------------------------ petites lettres
core = lambda a: a.sum(2) > 600
mh, ms, mz = core(help_), core(shop), core(zone)
for m in (mh, ms, mz): m[:, :26] = False; m[22:, :] = False        # pas la grande lettre, pas la barre
def glyph(m, x0, x1, y0=7, y1=18): return m[y0:y1, x0:x1 + 1].copy()
# lettres de « Aide » et « Zone » seulement : celles de « Boutique » ont un trait plus fin et un contour plus épais
G = {'O': glyph(mz, 28, 37), 'E': glyph(mh, 51, 59), ':': glyph(mh, 79, 81), 'N': glyph(mz, 42, 50), 'I': glyph(mh, 30, 32)}
U = G['O'].copy()
for r in range(0, 9): U[r] = G['O'][5]
G['U'] = U
T = np.zeros((11, 9), bool); T[0:2, :] = True; T[2:, 3:6] = True
G['T'] = T
def fromrows(rows): return np.array([[c == '#' for c in r] for r in rows])
O = G['O']
A = O.copy()
A[5:7, :] = O[5:7, :] | True
A[5:7, :] = False; A[5:7, O[5].argmax():len(O[5]) - O[5][::-1].argmax()] = True
for r in range(7, 11): A[r] = O[5]
G['A'] = A
G['V'] = fromrows(['###...###'] * 6 + ['.###.###.', '.#######.', '..#####..', '..#####..', '...###...'])
G['S'] = fromrows(['.########', '#########', '###......', '###......', '########.', '.########', '......###', '......###', '......###', '#########', '########.'])
Gl = O.copy()
for r in (2, 3, 4): Gl[r] = O[5] & (np.arange(O.shape[1]) < 4)
Gl[5:7] = O[5]; Gl[5:7, 5:] = True
G['G'] = Gl
G['R'] = fromrows(['########.', '#########', '###...###', '###...###', '#########', '########.', '###.###..', '###..###.', '###...###', '###...###', '###...###'])
G['D'] = glyph(mh, 37, 46)
G['L'] = fromrows(['###......'] * 9 + ['#########'] * 2)
G['H'] = fromrows(['###...###'] * 4 + ['#########'] * 2 + ['###...###'] * 5)
G['M'] = fromrows(['####...####', '#####.#####', '###.###.###', '###..#..###'] + ['###.....###'] * 7)
acc = fromrows(['......##.', '.....##..', '.........'])
G['É'] = np.vstack([acc, G['E']])

def layout(text, x0, w, h=22, top=7, gap=4, space=10):
    m = np.zeros((h, w), bool); x = x0
    for ch in text:
        if ch == ' ': x += space; continue
        g = G[ch]; gy = top - (g.shape[0] - 11)
        m[gy:gy + g.shape[0], x:x + g.shape[1]] = g; x += g.shape[1] + gap
    return m

small_items = [(help_, mh, 27, 86, 0, 22), (zone, mz, 25, 86, 0, 22)]

# ------------------------------------------------------------------ grande lettre (remplissage ardoise : luminance < 100)
fill = lambda a: lum(a) < 100
fh, fz = fill(help_), fill(zone)
fh[:, 27:] = False; fz[:, 23:] = False
big_items = [(help_, fh, 0, 27, 0, 34), (zone, fz, 0, 23, 0, 34)]
# grandes lettres : remplissage (colonnes 2 à 22, lignes 3 à 27, comme le A d'origine)
BW = 28
BIG = {}
N = np.zeros((34, BW), bool); N[3:28, 2:7] = True; N[3:28, 18:23] = True               # N : deux jambages, diagonale en trois marches
N[3:13, 7:11] = True; N[11:21, 11:14] = True; N[19:28, 14:18] = True; BIG['N'] = N
M = np.zeros((34, BW), bool)                                                             # M : encoche en V, en marches, en haut ; ouvert en bas
M[3:28, 2:7] = True; M[3:28, 18:23] = True
M[3:7, 7:9] = True; M[3:7, 16:18] = True; M[7:11, 7:11] = True; M[7:11, 14:18] = True; M[11:15, 7:18] = True; BIG['M'] = M
C = np.zeros((34, BW), bool); C[3:28, 4:21] = True; C[5:26, 2:23] = True                # C : coins coupés, ouvert à droite
C[10:21, 8:23] = False; BIG['C'] = C
P = np.zeros((34, BW), bool); P[3:28, 2:8] = True; P[3:18, 2:21] = True; P[5:16, 2:23] = True   # P : jambage, boucle fermée en haut
P[8:13, 8:17] = False; BIG['P'] = P
TITLES = {'nouveautes': ('N', 'OUVEAUTÉS :'), 'messagerie': ('M', 'ESSAGERIE :'), 'classement': ('C', 'LASSEMENT :'), 'photos': ('P', 'HOTOS :'), 'administration': ('A', 'DMINISTRATION :')}
WHICH = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] in TITLES else 'nouveautes'
if TEST:   # contrôle : refaire « ONE : » de la Zone en ne se servant que de l'image de l'Aide
    ex = exemplars([small_items[0]])
    out = zone.copy(); s = synth(mz[:22], ex); out[:22, 26:] = s[:, 26:]
    both = np.vstack([zone, out]).astype(np.uint8)[:, :120]
    Image.fromarray(both).resize((both.shape[1] * 5, both.shape[0] * 5), Image.NEAREST).save(OUT)
    sys.exit()

big, text = TITLES[WHICH]
img = help_.copy()
small = layout(text, 30, img.shape[1])   # comme « IDE » : la première lettre à x = 30
img[:22, 26:] = synth(small, exemplars(small_items))[:, 26:]
if big != 'A': img[:, :BW] = synth(BIG[big], exemplars(big_items))   # le grand A est celui de l'Aide, tel quel
Image.fromarray(img.astype(np.uint8)).save(OUT)
