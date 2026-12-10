#!/usr/bin/env python3
"""Simulateur de déplacements pour l'anti-triche : des joueurs (tricheurs ou honnêtes) envoient leur position comme le jeu (« poll »
toutes les 2 s) et on mesure jusqu'où le serveur les laisse aller, et combien de fois il les corrige.

À lancer sur une base de TEST, avec des comptes <prefixe>001, 002... (mot de passe commun), remis à zéro avant (px, pos_at, pos_last,
state à NULL, resume_ok et compteurs ac_* à 0).
Le départ est sur la côte d'une île : terre à l'ouest (x < --x), pleine mer à l'est, aucune terre sur 200 kubes.

usage : python tools/test/anticheat_sim.py --x 562.5 --y 220.5 --z 2 [--secs 60] [--prefix Charge] [--password test12345]
"""
import argparse, http.cookiejar, json, math, threading, time, urllib.request

ap = argparse.ArgumentParser()
ap.add_argument('--url', default='http://localhost:8090/kube/api/')
ap.add_argument('--x', type=float, required=True)
ap.add_argument('--y', type=float, required=True)
ap.add_argument('--z', type=float, required=True)
ap.add_argument('--secs', type=int, default=60)
ap.add_argument('--prefix', default='Charge')
ap.add_argument('--password', default='test12345')
args = ap.parse_args()

# nom : (honnête ?, fonction (numéro de position, z) -> (avance vers l'est, z voulu), recharge la page à chaque position ?, période en s)
WALK = 6.0
CASES = {
	'vol haut, vitesse normale': (False, lambda i, z: (WALK * 2, 20), False, 2),
	'vol en redescendant un peu': (False, lambda i, z: (WALK * 2, max(6, 28 - (i % 20))), False, 2),
	'vol, haut puis au ras de l\'eau': (False, lambda i, z: (WALK * 2, 12 if i % 4 else 2.5), False, 2),
	'vol bas (2,5) sans s\'arrêter': (False, lambda i, z: (WALK * 2, 2.5), False, 2),
	'vol lent, haut': (False, lambda i, z: (4, 10), False, 2),
	'vitesse x10': (False, lambda i, z: (WALK * 20, 2), False, 2),
	'vitesse x1,6 sur la mer': (False, lambda i, z: (WALK * 3.2, 1), False, 2),
	'nage sans fin (oxygène illimité)': (False, lambda i, z: (1.8 * 2, 1), False, 2),
	'vol + page rechargée à chaque position': (False, lambda i, z: (8, 10), True, 2),
	'rechargements en rafale': (False, lambda i, z: (7, 2.5), True, 0.3),
	'honnête : nage 14 kubes au large et revient': (True, lambda i, z: (3.6 if i % 10 < 4 else -3.6 if i % 10 < 8 else 0, args.z if i % 10 in (7, 8, 9) else 1), False, 2),
	'honnête : saute et marche sur la côte': (True, lambda i, z: (5 if i % 2 else -5, args.z + (1.1 if i % 3 == 0 else 0)), False, 2),
	'honnête : immobile dans l\'eau (AFK)': (True, lambda i, z: (6 if i < 2 else 0, 1), False, 2),
	'honnête : immobile en l\'air (onglet caché)': (True, lambda i, z: (0, args.z + 6), False, 2),
}
out = {}

def run(n, name, case):
	honest, step, reload_, period = case
	op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
	def call(action, data):
		req = urllib.request.Request(args.url + action, data=json.dumps(data).encode(), headers={'Content-Type': 'application/json', 'X-Kube': '1'})
		try:
			with op.open(req, timeout=30) as r: return json.loads(r.read() or b'{}')
		except urllib.error.HTTPError as e: return {'error': f'{e.code} {e.read()[:120]!r}'}
	r = call('login', {'pseudo': f'{args.prefix}{n:03d}', 'pass': args.password})
	if r.get('error'): out[name] = r['error']; return
	play = call('play', {'tz': -60}).get('play')
	x, y, z, fixes, i, far = args.x, args.y + (n % 5), args.z, 0, 0, 0.0
	poll = lambda: call('poll', {'since': 1 << 40, 'zones': [], 'play': play, 'pos': [x, y, z, 0]})
	r = poll(); t0 = time.time(); time.sleep(period)
	if r.get('correct'): out[name] = f'départ refusé {r}'; return
	while time.time() - t0 < args.secs:
		dx, z = step(i, z); x += dx; i += 1
		if reload_: play = call('play', {'tz': -60}).get('play')
		r = poll()
		if r.get('error'): out[name] = r['error']; return
		if r.get('correct'): fixes += 1; x, y, z = r['correct']
		far = max(far, x - args.x)
		time.sleep(period)
	out[name] = (honest, far, x - args.x, fixes)

th = [threading.Thread(target=run, args=(n + 1, k, v)) for n, (k, v) in enumerate(CASES.items())]
for t in th: t.start()
for t in th: t.join()
bad = 0
print(f'{"":45s} {"au plus loin":>12s} {"à la fin":>9s} {"corrections":>12s}')
for k in CASES:
	v = out.get(k)
	if not isinstance(v, tuple): print(f'{k:45s} ERREUR {v}'); bad += 1; continue
	honest, far, end, fixes = v
	ok = fixes == 0 if honest else far < 70 and end < 70
	bad += not ok
	print(f'{k:45s} {far:12.0f} {end:9.0f} {fixes:12d}  {"ok" if ok else "PROBLÈME"}')
raise SystemExit(1 if bad else 0)
