# Pastille « ambassadeur » de Reiz : le sceau bleu des comptes certifiés, coche blanche.
# Modèle fourni par Yllan le 01/12/2026 (capture du sceau bleu d'Instagram) : bord ondulé à 16 vagues, bleu en léger
# dégradé, coche blanche épaisse à bouts presque carrés.
# Sortie : PNG carré transparent. Usage : python3 sceau.py <sortie.png> [taille]
import math, sys
from PIL import Image, ImageDraw, ImageFilter

out = sys.argv[1]
size = int(sys.argv[2]) if len(sys.argv) > 2 else 256
S = 2048  # dessin en grand puis réduction : bords lisses
c = S / 2

# Bord ondulé : rayon = R * (1 + a * cos(16 angle)).
WAVES, R, AMP = 16, 0.462 * S, 0.042
pts = []
for i in range(2880):
    t = 2 * math.pi * i / 2880
    r = R * (1 + AMP * math.cos(WAVES * t))
    pts.append((c + r * math.sin(t), c - r * math.cos(t)))
mask = Image.new('L', (S, S), 0)
ImageDraw.Draw(mask).polygon(pts, fill=255)

# Bleu en dégradé diagonal : plus clair en haut à droite, plus dense en bas à gauche.
TOP, BOTTOM = (61, 139, 247), (41, 105, 236)
grad = Image.new('RGB', (256, 256))
gp = grad.load()
for y in range(256):
    for x in range(256):
        k = ((255 - x) + y) / 510
        gp[x, y] = tuple(round(TOP[i] + (BOTTOM[i] - TOP[i]) * k) for i in range(3))
img = grad.resize((S, S), Image.BILINEAR).convert('RGBA')
img.putalpha(mask)

# Coche blanche : trait épais, bouts droits, angles à peine arrondis (flou puis seuil).
w = int(0.118 * S)
a, b, e = (0.228 * S, 0.478 * S), (0.412 * S, 0.662 * S), (0.790 * S, 0.300 * S)
chk = Image.new('L', (S, S), 0)
ImageDraw.Draw(chk).line([a, b, e], fill=255, width=w, joint='curve')
chk = chk.filter(ImageFilter.GaussianBlur(0.012 * S)).point(lambda v: 255 if v > 127 else 0)
chk = chk.filter(ImageFilter.GaussianBlur(1.5))
img.paste((255, 255, 255, 255), (0, 0), chk)

img.resize((size, size), Image.LANCZOS).save(out)
print('ok', out, size)
