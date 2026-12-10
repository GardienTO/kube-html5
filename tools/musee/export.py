# Exporte l'archive Eternaltwin (base kube_db restaurée dans le conteneur kube-archive-pg, voir README.md) pour le « Monde d'origine » :
#   python export.py [dossier de sortie, par défaut out]
#   out/w/<cx // 16>/<cx>_<cy>.bin : données brutes d'une grande zone 256 x 256 x 32 (en-tête 0x11, RLE puis deflate brut)
#   out/zones.json : zones nommées [x, y, nom, propriétaire, description (texte), année de fin de location]
import subprocess, base64, os, json, html, re, sys
OUT = sys.argv[1] if len(sys.argv) > 1 else 'out'
os.makedirs(OUT + '/w', exist_ok=True)
p = subprocess.Popen(['docker', 'exec', 'kube-archive-pg', 'psql', '-U', 'postgres', '-d', 'kube_db', '-At', '-F', ' ',
	'-c', "COPY (SELECT cx, cy, encode(data, 'hex') FROM chunks WHERE data IS NOT NULL) TO STDOUT"], stdout=subprocess.PIPE, text=True, bufsize=1 << 20)
n = 0; size = 0; dirs = set()
for line in p.stdout:
	cx, cy, b64 = line.rstrip('\n').split('\t')
	cx, cy = int(cx), int(cy)
	data = bytes.fromhex(b64)
	d = f'{OUT}/w/{cx // 16}'
	if d not in dirs: os.makedirs(d, exist_ok=True); dirs.add(d)
	with open(f'{d}/{cx}_{cy}.bin', 'wb') as f: f.write(data)
	n += 1; size += len(data)
	if n % 50000 == 0: print(n, 'grandes zones,', size // 1_000_000, 'Mo', flush=True)
p.wait()
print('total', n, 'grandes zones,', size // 1_000_000, 'Mo,', len(dirs), 'dossiers')
r = subprocess.run(['docker', 'exec', 'kube-archive-pg', 'psql', '-U', 'postgres', '-d', 'kube_db', '-At', '-c',
	"SELECT json_agg(json_build_array(x, y, name, owner, coalesce(description, ''), extract(year from location_end)::int)) FROM zones WHERE name IS NOT NULL AND name <> ''"],
	capture_output=True, text=True, encoding='utf-8')
zones = json.loads(r.stdout)
def text(h):
	h = re.sub(r'<br\s*/?>|</p>', '\n', h, flags=re.I)
	h = re.sub(r'<[^>]+>', '', h)
	return re.sub(r'\n{3,}', '\n\n', html.unescape(h)).strip()[:600]
zones = [[x, y, html.unescape(name)[:60], owner or '', text(desc), year] for x, y, name, owner, desc, year in zones]
json.dump(zones, open(OUT + '/zones.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('zones nommées :', len(zones), os.path.getsize(OUT + '/zones.json') // 1000, 'Ko')
