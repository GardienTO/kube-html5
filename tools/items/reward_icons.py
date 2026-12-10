# Icônes des récompenses ajoutées au portage. Comme les séries d'origine (zones x25 / x250 / x2500, kubes découverts x20 / x40...),
# chaque nouveau palier reprend l'icône d'origine de sa série (même dessin, mêmes ombrages, même cadre à trois liserés)
# et la décline en version « supérieure » (autres teintes, or). Les traces de pas reprennent la palette exacte de la série des zones.
# Usage, depuis kube-html5/ : python tools/items/reward_icons.py   (écrit src/public/img/icons/r_*.png)
import colorsys
from PIL import Image

SRC = 'src/public/img/icons/'

def load(name):
    return Image.open(SRC + name).convert('RGBA')

def lum(c):
    return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255

def ramp(stops):
    """Couleur selon la luminosité (0..1) entre des paliers [(l, (r, g, b)), ...]."""
    def f(l):
        for (l0, c0), (l1, c1) in zip(stops, stops[1:]):
            if l <= l1:
                t = 0 if l1 == l0 else max(0.0, min(1.0, (l - l0) / (l1 - l0)))
                return tuple(round(a + (b - a) * t) for a, b in zip(c0, c1))
        return stops[-1][1]
    return f

def recolor(im, rules):
    """rules : [(test(r, g, b) -> bool, nouvelle_couleur(r, g, b) -> (r, g, b)), ...] ; la première règle qui s'applique gagne."""
    im = im.copy(); px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a == 0: continue
            for test, new in rules:
                if test(r, g, b):
                    px[x, y] = (*new(r, g, b), a); break
    return im

def hue(r, g, b):
    return colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)

def shift(dh, ds=1.0, dv=1.0):
    def f(r, g, b):
        h, s, v = hue(r, g, b)
        r2, g2, b2 = colorsys.hsv_to_rgb((h + dh) % 1, min(1, s * ds), min(1, v * dv))
        return (round(r2 * 255), round(g2 * 255), round(b2 * 255))
    return f

def is_(c, tol=6):
    return lambda r, g, b: abs(r - c[0]) <= tol and abs(g - c[1]) <= tol and abs(b - c[2]) <= tol

GOLD = ramp([(0.0, (70, 40, 0)), (0.25, (150, 90, 5)), (0.45, (215, 150, 20)), (0.65, (250, 200, 50)), (0.85, (255, 240, 150)), (1.0, (255, 255, 230))])
black = lambda r, g, b: r < 8 and g < 8 and b < 8
any_ = lambda r, g, b: True
keep = lambda r, g, b: (r, g, b)

# ---------------------------------------------------------------- kubes découverts : gemmes à contour noir (série decouverte1 / decouverte2)
# x60 : les trois gemmes de « x40 », dans trois autres teintes (violet, orange, turquoise)
d2 = load('decouverte2.png')
def gem_shift(r, g, b):
    h, s, v = hue(r, g, b)
    if 0.5 < h < 0.75: return shift(0.17, 1.0, 1.0)(r, g, b)       # bleu -> violet
    if h > 0.9 or h < 0.05: return shift(0.085, 1.35, 1.25)(r, g, b)  # rouge -> orange vif
    return shift(0.25, 1.0, 1.0)(r, g, b)                           # vert -> turquoise
recolor(d2, [(black, keep), (any_, gem_shift)]).save(SRC + 'r_found60.png')

# collection complète : la grande gemme de « x20 », en or, avec un éclat
d1 = recolor(load('decouverte1.png'), [(black, keep), (any_, lambda r, g, b: GOLD(lum((r, g, b)) * 1.35))])
px = d1.load()
for x, y in [(7, 4), (6, 5), (7, 5), (8, 5), (7, 6), (11, 9), (4, 10)]:
    px[x, y] = (255, 255, 240, 255)
d1.save(SRC + 'r_found77.png')

# ---------------------------------------------------------------- cadres à trois liserés (play, photo, unlocked, locked, home)
# coffres x100 : l'icône des coffres x20 (kube bleu, cadre orange) en or, cadre rouge des cadenas
play = load('play.gif')
recolor(play, [
    (is_((255, 241, 172)), lambda *c: (255, 244, 163)), (is_((255, 231, 198)), lambda *c: (255, 244, 163)),
    (is_((247, 196, 109)), lambda *c: (110, 150, 210)), (is_((239, 151, 46)), lambda *c: (32, 56, 128)),   # cadre bleu nuit (demande du 2026-12-10)
    (any_, lambda r, g, b: GOLD(lum((r, g, b)) * 1.9 + 0.05)),
]).save(SRC + 'r_chests100.png')

# mégakubes x50 : le cadenas ouvert des mégakubes x10, cadre vert -> bleu
unl = load('unlocked.gif')
recolor(unl, [
    (is_((155, 180, 121)), lambda *c: (118, 170, 214)),
    (is_((80, 129, 94)), lambda *c: (36, 92, 150)),
    (lambda r, g, b: abs(r - 171) < 25 and abs(g - 160) < 25 and b < 70, lambda *c: (60, 110, 160)),   # ombre du cadenas sur le fond
    (any_, keep),
]).save(SRC + 'r_mk50.png')

# photos x50 : l'appareil photo des photos x10, cadre orange -> vert
ph = load('photo.gif')
recolor(ph, [
    (is_((255, 231, 198)), lambda *c: (255, 244, 163)),
    (is_((241, 172, 83)), lambda *c: (155, 180, 121)),
    (is_((232, 132, 1)), lambda *c: (79, 129, 94)), (is_((207, 108, 53)), lambda *c: (60, 105, 75)),
    (any_, keep),
]).save(SRC + 'r_photos50.png')

# téléportations x1000 : le cœur des téléportations x100, en or sur cadre violet
home = load('home.gif')
recolor(home, [
    (is_((255, 225, 249)), lambda *c: (245, 228, 255)),
    (is_((201, 142, 125)), lambda *c: (164, 118, 205)),
    (is_((147, 59, 0)), lambda *c: (84, 34, 128)),
    (is_((255, 152, 247)), lambda *c: (255, 200, 40)),
    (any_, keep),
]).save(SRC + 'r_tp1000.png')
# reflet sur le cœur d'or
t = Image.open(SRC + 'r_tp1000.png'); p = t.load()
for x, y in [(5, 5), (5, 6), (6, 5), (10, 5)]: p[x, y] = (255, 245, 190, 255)
for x, y in [(8, 11), (7, 10), (9, 10), (8, 12)]: p[x, y] = (215, 145, 10, 255)
t.save(SRC + 'r_tp1000.png')

# jours de location x365 : le cadenas des locations x100, cadre rouge -> bleu nuit
lk = load('locked.gif')
recolor(lk, [
    (lambda r, g, b: abs(r - 211) < 8 and abs(g - 113) < 8 and abs(b - 72) < 8, lambda *c: (110, 150, 210)),
    (lambda r, g, b: abs(r - 198) < 8 and g < 45 and b < 25, lambda *c: (32, 56, 128)),
    (lambda r, g, b: abs(r - 204) < 10 and abs(g - 112) < 10 and abs(b - 52) < 10, lambda *c: (24, 40, 96)),   # ombre du cadenas
    (any_, keep),
]).save(SRC + 'r_rent365.png')

# messages au forum : l'icône Forum du site (bulle jaune, cadre vert), cadre orange des photos
fo = load('forum.gif')
recolor(fo, [
    (lambda r, g, b: abs(r - 155) < 4 and abs(g - 180) < 4 and abs(b - 121) < 4, lambda *c: (241, 172, 83)),
    (lambda r, g, b: abs(r - 79) < 4 and abs(g - 129) < 4 and abs(b - 94) < 4, lambda *c: (196, 92, 12)),
    (any_, keep),
]).save(SRC + 'r_forum20.png')

# ---------------------------------------------------------------- kubes parcourus : série des zones (cadre brun, palette exacte de map3)
A, B = (88, 65, 52), (167, 96, 89)                 # bord, fond
L, M, S = (243, 178, 170), (218, 164, 157), (193, 125, 117)   # clair, moyen, ombre
def frame16():
    im = Image.new('RGBA', (16, 16), A); px = im.load()
    for y in range(1, 15):
        for x in range(1, 15): px[x, y] = B
    return im
def dots(im, pts):
	px = im.load()
	for x, y in pts: px[x, y] = L;
	return im
def flag(im, x, y):
	"""drapeau d'arrivée : mât sombre, fanion clair"""
	px = im.load()
	for k in range(6): px[x, y + k] = A
	for dx, dy, c in [(1, 0, L), (2, 0, L), (3, 0, M), (1, 1, L), (2, 1, M), (3, 1, M), (1, 2, M), (2, 2, S)]: px[x + dx, y + dy] = c
	return im
# x10 000 : un chemin en pointillés jusqu'au drapeau
im = frame16()
dots(im, [(2, 13), (4, 13), (6, 12), (7, 10), (8, 8), (9, 7)])
for x, y in [(3, 13), (5, 12), (7, 11), (8, 9)]: im.load()[x, y] = S   # ombre du chemin
flag(im, 10, 2).save(SRC + 'r_walk1.png')
# x100 000 : un long chemin qui serpente d'un bout à l'autre
im = frame16()
path = [(2, 13), (4, 13), (6, 13), (8, 12), (9, 10), (8, 8), (6, 7), (4, 6), (3, 4), (5, 3), (7, 3)]
dots(im, path)
for x, y in [(3, 13), (5, 13), (7, 13), (9, 11), (9, 9), (7, 8), (5, 7), (3, 5), (4, 3), (6, 3)]: im.load()[x, y] = S
flag(im, 10, 2).save(SRC + 'r_walk2.png')

# ---------------------------------------------------------------- paliers « légendaires » : très longs à obtenir, comme
# « Kubes pris/posés x50000 ». Comme dans les séries d'origine (1 kube -> 4 -> 16, petite zone -> grande zone), le DESSIN évolue :
# plusieurs Kofres, cadenas ouvert d'où sort le mégakube, flash de l'appareil, cœur ailé, conversation, cadenas et sa clé,
# flèches vers les quatre coins, long chemin en lacets, bouée dans les vagues. Les cadres reprennent les palettes d'origine.
FR = {   # cadres à trois liserés : clair, moyen, fond
    'red': ((255, 244, 163), (211, 113, 72), (198, 37, 16)), 'blue': ((255, 244, 164), (118, 170, 214), (36, 92, 150)),
    'green': ((255, 244, 164), (156, 180, 121), (80, 129, 94)), 'navy': ((255, 244, 163), (110, 150, 210), (32, 56, 128)),
    'violet': ((245, 228, 255), (164, 118, 205), (84, 34, 128)),
}
def framed(name):
    a, b, c = FR[name]
    im = Image.new('RGBA', (17, 17), a); px = im.load()
    for y in range(1, 16):
        for x in range(1, 16): px[x, y] = b
    for y in range(2, 15):
        for x in range(2, 15): px[x, y] = c
    return im
def motif(src, dx=0, dy=0, tol=40):
    """dessin du milieu d'une icône encadrée (tout ce qui s'écarte du fond), décalé de dx, dy"""
    im = load(src); px = im.load(); bg = px[8, 2]
    out = {}
    for y in range(2, 15):
        for x in range(2, 15):
            c = px[x, y]
            if sum(abs(c[i] - bg[i]) for i in range(3)) > tol: out[(x + dx, y + dy)] = c[:3]
    return out
def put(im, pts):
    px = im.load()
    for (x, y), c in pts.items():
        if 2 <= x <= 14 and 2 <= y <= 14: px[x, y] = (*c, 255)
    return im
def art(im, x0, y0, rows, pal):
    px = im.load()
    for j, row in enumerate(rows):
        for i, ch in enumerate(row):
            if ch in pal: px[x0 + i, y0 + j] = (*pal[ch], 255)
    return im

# coffres x5000 : le kube d'or sur le cadre rouge (l'ancienne icône de x500, demande du 2026-12-10)
im = recolor(load('r_chests100.png'), [(is_((255, 244, 163)), lambda *c: FR['red'][0]), (is_((110, 150, 210)), lambda *c: FR['red'][1]),
                                        (is_((32, 56, 128)), lambda *c: FR['red'][2]), (any_, keep)])
im.save(SRC + 'r_chests1000.png')

# mégakubes x250 : le cadenas grand ouvert, et le mégakube qui en sort (petit kube en haut à gauche)
im = put(framed('red'), motif('unlocked.gif'))
art(im, 2, 2, ['.tt..', 'ttttt', 'lltrr', 'lltrr', '.ltr.'], {'t': (120, 200, 235), 'l': (20, 90, 130), 'r': (52, 158, 199)})
im.save(SRC + 'r_mk250.png')

# photos x250 : l'appareil, avec l'éclair du flash
im = put(framed('blue'), motif('photo.gif'))
art(im, 2, 2, ['y...y', '.yWy.', 'yWWWy', '.yWy.', 'y...y'], {'W': (255, 255, 240), 'y': (255, 220, 80)})
im.save(SRC + 'r_photos250.png')

# téléportations x10000 : le cœur d'or, avec des ailes
im = put(framed('green'), motif('r_tp1000.png'))
W_ = {'w': (255, 255, 240), 'g': (200, 210, 225)}
art(im, 2, 3, ['w.', 'ww', 'wg', 'gw', '.g'], W_)        # aile gauche
art(im, 13, 3, ['.w', 'ww', 'gw', 'wg', 'g.'], W_)       # aile droite
im.save(SRC + 'r_tp10000.png')


# jours de location x1000 : le cadenas fermé et sa clé d'or
im = put(framed('green'), motif('locked.gif', -2, 0))
art(im, 11, 3, ['.kk.', 'k..k', 'k..k', '.kk.', '.K..', '.K..', '.KK.', '.K..', '.KK.', '.K..'], {'k': (255, 196, 27), 'K': (230, 161, 0)})
im.save(SRC + 'r_rent1000.png')

# zones découvertes x10000 : la grande flèche de x2500 part maintenant vers les quatre coins (la zone s'étend partout)
m3 = load('map3.png'); q = m3.load(); bgm = q[1, 1]
im = m3.copy(); px = im.load()
for y in range(1, 15):
    for x in range(1, 15): px[x, y] = bgm
for y in range(1, 8):
    for x in range(8, 15):
        c = q[x, y]
        if c != bgm:
            for xx, yy in [(x, y), (15 - x, y), (x, 15 - y), (15 - x, 15 - y)]: px[xx, yy] = c
im.save(SRC + 'r_zones10000.png')

# kubes parcourus x1 000 000 : le chemin fait trois lacets d'un bord à l'autre avant le drapeau
im = frame16()
path = [(2, 13), (4, 13), (6, 13), (8, 13), (10, 13), (12, 13), (13, 11), (12, 9), (10, 9), (8, 9), (6, 9), (4, 9), (2, 7), (3, 5), (5, 5), (7, 5), (9, 5)]
dots(im, path)
for x, y in path: im.load()[x + 1 if x < 13 else x, y + 1 if y < 13 else y] = S
flag(im, 11, 2).save(SRC + 'r_walk3.png')

# morts par noyade x500 : la bouée, prise dans les vagues
im = load('bouee.png'); px = im.load()
for x in range(16):
    top = 11 + (0 if x % 4 < 2 else 1)
    for y in range(top, 16):
        px[x, y] = ((175, 220, 245, 255) if y == top else (40, 95, 160, 255) if y == 15 else (70, 140, 205, 255))
im.save(SRC + 'r_drowned500.png')
# buveur (Eau Vitale bue x100 / x1000 / x10000) : tuile comme le Coffre ou les Cadenas, une bouteille d'eau, puis deux, puis trois
FR['purple'] = ((255, 236, 250), (200, 150, 215), (110, 50, 140))
BW = {'l': (150, 215, 240), 'm': (52, 158, 199), 'd': (30, 117, 150), 'C': (255, 255, 255), 'c': (210, 215, 225), 'W': (255, 255, 255), 'w': (215, 225, 235)}
BIGB = ['..CCC..', '..ccc..', '..lmd..', '.lmmmd.', 'lmmmmmd', 'lmmmmmd', 'WWWWWWw', 'WWWWWWw', 'lmmmmmd', 'lmmmmdd', 'mmmmddd', '.ddddd.']
SMALLB = ['.CC.', '.cc.', 'lmmd', 'lmmd', 'WWWw', 'lmmd', 'lmdd', 'mddd', '.dd.']
art(framed('purple'), 5, 3, BIGB, BW).save(SRC + 'r_waters100.png')
im = framed('purple'); art(im, 3, 5, SMALLB, BW); art(im, 9, 3, SMALLB, BW); im.save(SRC + 'r_waters1000.png')
im = framed('purple'); art(im, 2, 6, SMALLB, BW); art(im, 6, 3, SMALLB, BW); art(im, 11, 6, SMALLB, BW); im.save(SRC + 'r_waters10000.png')
# kubes pris/posés x500000 : suite de pose1 (1 kube) -> pose2 (4) -> pose3 (16) : 25 kubes de 2 px, joints de 1 px du même gris que
# pose3, couleurs de pose3 (et de pose2) sans deux voisins de même teinte, chaque kube en relief (coin clair en haut à gauche,
# coin sombre en bas à droite, comme pose2)
K25 = [(227, 206, 135), (232, 58, 95), (188, 140, 45), (124, 168, 240), (255, 162, 162), (153, 221, 107), (154, 124, 240), (221, 195, 107),
       (221, 107, 107), (132, 189, 255), (93, 147, 237), (187, 188, 45), (94, 216, 10), (191, 255, 138), (243, 208, 86), (172, 227, 135),
       (124, 220, 240), (255, 248, 132), (227, 97, 196), (77, 236, 155), (227, 135, 135), (72, 103, 240), (197, 236, 77), (196, 164, 240), (255, 47, 47)]
im = Image.new('RGBA', (16, 16), (74, 83, 68, 255))
for n, c in enumerate(K25):
    x0, y0 = 1 + n % 5 * 3, 1 + n // 5 * 3
    for dy in range(2):
        for dx in range(2):
            f = 1.22 if (dx, dy) == (0, 0) else 0.78 if (dx, dy) == (1, 1) else 1.0
            im.putpixel((x0 + dx, y0 + dy), tuple(max(0, min(255, int(v * f))) for v in c) + (255,))
im.save(SRC + 'r_edits500000.png')
# temps de jeu x300 / x3000 / x30000 minutes : chronomètre (boîtier argent éclairé en haut à gauche, bouton, cadran avec ses
# 4 repères, aiguille rouge) dont la part colorée grandit (1/4, 1/2, plein) ; le dernier en or sur fond rouge, avec étincelles
import math
def P(im, x, y, c): im.putpixel((x, y), tuple(int(v) for v in c) + (255,))
def mix(a,b,t): return tuple(a[i]+(b[i]-a[i])*t for i in range(3))
SILVER=[(255,255,255),(215,222,232),(160,170,186),(100,108,125)]   # clair -> sombre
GOLDM=[(255,252,200),(255,214,60),(214,150,20),(140,90,10)]
def stopwatch(im,frac,metal=SILVER,sector=(235,70,60),face=(255,255,246)):
    cx,cy,R,r=8.0,9.0,5.5,4.3
    # bouton du haut (couronne) et tige
    for x in (7,8,9): P(im,x,2,metal[1] if x<9 else metal[2])
    P(im,7,2,metal[0]); P(im,8,3,metal[2])
    # petit bouton en biais à droite
    P(im,12,3,metal[1]); P(im,13,4,metal[2]); P(im,12,4,metal[2])
    for y in range(2,15):
        for x in range(2,15):
            dx,dy=x+0.5-cx-0.5,y+0.5-cy-0.5
            d=math.hypot(dx,dy)
            if d>R: continue
            if d>r:   # boîtier : éclairé en haut à gauche
                l=(-dx-dy)/(d*1.414)   # -1..1
                c=metal[0] if l>0.55 else metal[1] if l>-0.1 else metal[2] if l>-0.7 else metal[3]
                if d>R-0.55: c=mix(c,metal[3],0.45)   # liseré extérieur un peu plus sombre
                P(im,x,y,c)
            else:
                a=(math.degrees(math.atan2(dx,-dy))+360)%360
                c=face
                if a<frac*360-1e-6: c=mix(face,sector,0.75)
                if d>r-0.9 and (dx>0.5 and dy>0.5): c=mix(c,(170,175,190),0.35)   # ombre du cadran en bas à droite
                P(im,x,y,c)
    # repères 12, 3, 6, 9
    tick=(70,72,90)
    for x,y in ((8,5),(12,9),(8,13),(4,9)): P(im,x,y,tick)
    # aiguille (vers la fin de la part colorée) et axe
    ang=math.radians(frac*360 if frac<1 else 0)
    for k in (1,2,3):
        P(im,round(8+math.sin(ang)*k),round(9-math.cos(ang)*k),(200,30,30))
    P(im,8,9,(40,40,55))
def spark(im,pts,c=(255,255,235)):
    for x,y in pts: P(im,x,y,c)
im = framed('blue'); stopwatch(im, 0.25); im.save(SRC + 'r_time300.png')
im = framed('navy'); stopwatch(im, 0.5); im.save(SRC + 'r_time3000.png')
im = framed('red'); stopwatch(im, 1.0, metal=GOLDM, sector=(255, 200, 40)); spark(im, [(3, 3), (14, 13), (3, 14)]); im.save(SRC + 'r_time30000.png')
# ---------------------------------------------------------------- messages au forum x500 / x2000 : la bulle d'origine (forum.gif) redessinée
FR['orange'] = ((255, 244, 163), (241, 172, 83), (196, 92, 12))
fsrc = load('forum.gif'); fsp = fsrc.load()
def bubble(frame, light, dark, dots):
    im = framed(frame); px = im.load()
    for y in range(2, 15):
        for x in range(2, 15):
            r, g, b, a = fsp[x, y]
            if r > 200 and g > 150 and b < 60: px[x, y] = (*(light if x + y < 17 else dark), 255)
            elif r < 40 and 60 < b < 100: px[x, y] = (*dots, 255)
    return im
# x500 : la bulle pleine de texte (deux lignes), cadre violet
im = bubble('violet', (255, 186, 22), (235, 160, 10), (255, 186, 22))
art(im, 5, 5, ['MMMMMMM', '.......', 'MMMMM..'], {'M': (15, 47, 86)})
im.save(SRC + 'r_forum200.png')
# x2000 : la bulle en or, une étoile blanche à la place des points, deux étincelles, cadre rouge
im = bubble('red', (255, 205, 40), (235, 165, 20), (255, 205, 40))
G = {'S': (255, 255, 255), 'e': (255, 250, 220)}
art(im, 6, 4, ['..S..', '.SSS.', 'SSSSS', '.SSS.', '.S.S.'], G)
art(im, 12, 10, ['.e.', 'eSe', '.e.'], G); art(im, 3, 13, ['e'], G)
im.save(SRC + 'r_forum2000.png')

# ---------------------------------------------------------------- vendeur (jetons gagnés en vendant des kubes) : un jeton, une bourse, un coffre
im = framed('green'); px = im.load()
for y in range(3, 14):
    for x in range(3, 14):
        d = ((x - 8) ** 2 + (y - 8) ** 2) ** 0.5
        if d > 5.6: continue
        c = (110, 60, 0) if d > 4.7 else ((255, 240, 150) if x + y < 15 else (205, 130, 10)) if d > 3.8 else (255, 205, 40)
        px[x, y] = (*c, 255)
art(im, 6, 5, ['.WW', 'WY.', 'W..', 'Y..'], {'W': (255, 255, 235), 'Y': (255, 240, 150)})
im.save(SRC + 'r_sold1000.png')
BRS = {'o': (70, 38, 12), 'b': (165, 102, 45), 'h': (210, 155, 85), 's': (120, 70, 28), 'r': (235, 205, 120),
       'y': (255, 205, 40), 'Y': (255, 245, 170), 'd': (205, 130, 10), 'm': (120, 70, 28)}
im = framed('blue')
art(im, 3, 3, ['..ooooooo..', '.ohbhbhbho.', '..obhbhbo..', '...oyyyo...', '..obhbbso..', '.obhbbbbbo.', 'obhbdddbbso', 'obhdyYydbso', 'obhdyyydbso', 'obbbdddbsso', '.obbbbbsso.', '..ooooooo..'], BRS)   # sac froncé, nœud doré, gros jeton devant
im.save(SRC + 'r_sold10000.png')
im = framed('red')
art(im, 2, 3, ['.ooooooooooo.', 'obhhhhhhhhhbo', 'ommmmmmmmmmmo'], BRS)
art(im, 2, 6, ['.yYyyYyyYyyY.', 'yYdyYdyyYdyYy', 'ooooooooooooo', 'obbbbyybbbbbo', 'obhbyYdybbbmo', 'obhbbyybbbbmo', 'ommmmmmmmmmmo', 'ooooooooooooo'], BRS)
art(im, 13, 2, ['W'], {'W': (255, 255, 235)}); art(im, 2, 2, ['W'], {'W': (255, 255, 235)})
im.save(SRC + 'r_sold50000.png')
# ---------------------------------------------------------------- exils (mégakube de 27 Téléports) : une île au palmier perdue en mer ; x10 au coucher du soleil
FR['sky'] = ((255, 244, 164), (150, 200, 235), (90, 165, 225)); FR['dusk'] = ((255, 244, 163), (240, 160, 110), (225, 110, 70))
ILE = {'g': (60, 160, 60), 'G': (120, 210, 90), 't': (140, 90, 40), 's': (240, 215, 140), 'S': (205, 175, 100),
       'w': (60, 120, 200), 'W': (200, 235, 255), 'c': (255, 255, 255), 'u': (255, 230, 90), 'U': (255, 200, 60)}
ile = ['..GG..gg.....', '.GgggGgggg...', 'gg..ggt..gg..', 'g.....t....g.', '......t......', '.......t.....', '.......t.....', '.....sstss...', '...ssssssSS..', 'WwwSSSSSSSwwW', 'wwwwWwwwwwWww', 'wwwwwwwwwwwww']
im = framed('sky'); art(im, 2, 3, ile, ILE); art(im, 3, 2, ['cc.', 'ccc'], ILE); im.save(SRC + 'r_exile1.png')
im = framed('dusk'); art(im, 9, 2, ['.uu.', 'uUUu', 'uUUu'], ILE); art(im, 2, 3, ile, ILE); im.save(SRC + 'r_exile10.png')
# ---------------------------------------------------------------- bâtisseur (kubes béton posés x100) : un mur de béton, en aplats
# comme les icônes d'origine (cadenas, bulle), et la dernière brique qui vient se poser dans le trou
BET3 = {'L': (222, 222, 214), 'B': (176, 176, 170), 'm': (120, 120, 118)}
im = framed('green')
art(im, 3, 3, ['.....LLLL..', '.....BBBB..', '...........', 'LLLLm....mL', 'BBBBm....mB', 'mmmmmmmmmmm', 'LLmLLLLmLLL', 'BBmBBBBmBBB', 'mmmmmmmmmmm', 'LLLLmLLLLmL', 'BBBBmBBBBmB'], BET3)
im.save(SRC + 'r_beton100.png')
print('ok')
