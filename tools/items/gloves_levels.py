# Gants de terrassier niv. 2 et 3 : la vraie image des gants (img/gloves.png) recolorée, le dessin d'origine ne change pas.
# Cuir (teinte fauve) et poignet (kaki) sont reconnus par leur teinte, puis changés en gardant la luminosité de chaque pixel.
# Usage, depuis kube-html5/ : python tools/items/gloves_levels.py   (écrit src/public/img/gloves2.png et gloves3.png)
import colorsys
from PIL import Image
src=Image.open('src/public/img/gloves.png').convert('RGBA')
def classify(r,g,b):
    h,s,v=colorsys.rgb_to_hsv(r/255,g/255,b/255)
    if s<0.12 or v<0.18: return 'other'
    if 0.13<=h<=0.36: return 'cuff'      # kaki
    if h<0.13 or h>0.95: return 'leather' # fauve
    return 'other'
def variant(leather, cuff):
    """leather / cuff : (décalage de teinte ou (teinte imposée,), facteur saturation, facteur luminosité[, contraste])"""
    im=src.copy(); px=im.load(); sp=src.load(); W,H=im.size
    kind=[[classify(*sp[x,y][:3]) if sp[x,y][3] else 'none' for x in range(W)] for y in range(H)]
    # pixels de bord du poignet (mélange gris-kaki peu saturé entre le cuir et le poignet, ou contre le contour) : rattachés au
    # poignet s'ils touchent un pixel du poignet, sinon ils gardent leur teinte d'origine et paraissent bleutés à côté du rouge
    for y in range(H):
        for x in range(W):
            if kind[y][x]!='other': continue
            r,g,b,a=sp[x,y]
            if a<230 or max(r,g,b)<55: continue   # ombre portée (semi-transparente), contour sombre
            if any(0<=x+i<W and 0<=y+j<H and kind[y+j][x+i]=='cuff' for i in (-1,0,1) for j in (-1,0,1)):
                kind[y][x]='cuffedge'
    for y in range(H):
        for x in range(W):
            k=kind[y][x]
            if k not in ('leather','cuff','cuffedge'): continue
            r,g,b,a=sp[x,y]
            t = leather if k=='leather' else cuff
            dh,fs,fv = t[:3]; ct = t[3] if len(t) > 3 else 1.0
            h,s,v=colorsys.rgb_to_hsv(r/255,g/255,b/255)
            if isinstance(dh,tuple): h=dh[0]   # teinte imposée
            else: h=(h+dh)%1
            if k=='cuffedge': s=max(s,0.14)   # assez de couleur pour suivre le poignet
            s=min(1,s*fs); v=min(1,max(0,(0.5+(v-0.5)*ct)*fv))
            r2,g2,b2=colorsys.hsv_to_rgb(h,s,v)
            px[x,y]=(round(r2*255),round(g2*255),round(b2*255),a)
    return im

# niv. 2 et 3 : cuir du niv. 1 un peu plus contrasté (reflets et coutures ressortent ; plus sombre, il paraissait terne à côté
# des autres images), poignet bleu ardoise (niv. 2) ou rouge (niv. 3). Choix du 2026-12-05 (version « B »)
LEATHER = (0, 1.08, 1.0, 1.18)
variant(LEATHER, ((0.58,), 1.3, 1.1, 1.15)).save('src/public/img/gloves2.png')
variant(LEATHER, ((0.0,), 2.6, 1.05, 1.15)).save('src/public/img/gloves3.png')
