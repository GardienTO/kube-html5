#!/usr/bin/env python3
"""Test de charge : N joueurs en jeu en même temps, chacun envoie « poll » toutes les 2 secondes avec sa position (comme le jeu),
en se promenant autour d'une île de départ. Mesure le temps de réponse du serveur et les erreurs.

À lancer sur une base de TEST, avec des comptes déjà créés : <prefixe>001 à <prefixe>N, mot de passe commun.
usage : python tools/test/load_poll.py [--url http://localhost:8090/kube/api/] [--n 200] [--secs 60]
        [--prefix Charge] [--password test12345]
"""
import argparse, json, math, random, statistics, threading, time, urllib.request, http.cookiejar

ap = argparse.ArgumentParser()
ap.add_argument('--url', default='http://localhost:8090/kube/api/')
ap.add_argument('--n', type=int, default=200)
ap.add_argument('--secs', type=int, default=60)
ap.add_argument('--prefix', default='Charge')
ap.add_argument('--password', default='test12345')
args = ap.parse_args()

START = (-25 * 32 + 16, 11 * 32 + 16)   # Le Marais Rose
lat, errors, lock = [], {}, threading.Lock()

def client():
	jar = http.cookiejar.CookieJar()
	op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
	def call(action, data):
		req = urllib.request.Request(args.url + action, data=json.dumps(data).encode(),
			headers={'Content-Type': 'application/json', 'X-Kube': '1'})
		t = time.perf_counter()
		try:
			with op.open(req, timeout=30) as r: body = json.loads(r.read() or b'{}'); code = r.status
		except urllib.error.HTTPError as e:
			code = e.code
			try: body = json.loads(e.read() or b'{}')
			except Exception: body = {}
		except Exception as e:
			code, body = 0, {'error': type(e).__name__}
		return code, body, (time.perf_counter() - t) * 1000
	return call

def player(i, stop):
	call = client()
	code, b, _ = call('login', {'pseudo': f'{args.prefix}{i:03d}', 'pass': args.password})
	if code != 200:
		with lock: errors[f'login {code} {b.get("error")}'] = errors.get(f'login {code} {b.get("error")}', 0) + 1
		return
	code, b, _ = call('play', {'tz': -60})
	play = b.get('play')
	x, y, z, a = START[0] + random.uniform(-8, 8), START[1] + random.uniform(-8, 8), 20.0, 0.0
	bx, by = math.floor(x / 256), math.floor(y / 256)
	zones = [[bx + dx, by + dy] for dx in (-1, 0, 1) for dy in (-1, 0, 1)]
	rev = 0
	time.sleep(random.uniform(0, 2))   # les joueurs ne sont pas synchronisés
	while not stop.is_set():
		t0 = time.time()
		code, b, ms = call('poll', {'since': rev, 'zones': zones, 'play': play, 'pos': [round(x, 2), round(y, 2), round(z, 2), a]})
		with lock:
			if code == 200: lat.append(ms)
			else:
				k = f'poll {code} {b.get("error", "")[:60]}'; errors[k] = errors.get(k, 0) + 1
		if code == 200:
			rev = b.get('rev', rev)
			if b.get('correct'): x, y, z = b['correct']
		# quelques pas (vitesse de marche ~4 kubes/s)
		a += random.uniform(-0.5, 0.5); step = random.uniform(2, 7)
		x += math.cos(a) * step; y += math.sin(a) * step
		time.sleep(max(0, 2 - (time.time() - t0)))

stop = threading.Event()
th = [threading.Thread(target=player, args=(i + 1, stop), daemon=True) for i in range(args.n)]
for t in th: t.start(); time.sleep(0.02)
time.sleep(args.secs)
stop.set()
for t in th: t.join(timeout=35)
lat.sort()
if lat:
	q = lambda p: lat[min(len(lat) - 1, int(len(lat) * p))]
	print(f'{args.n} joueurs, {args.secs} s : {len(lat)} poll réussis ({len(lat) / args.secs:.0f} par seconde)')
	print(f'temps de réponse : médiane {q(0.5):.0f} ms, 90 % {q(0.9):.0f} ms, 99 % {q(0.99):.0f} ms, max {lat[-1]:.0f} ms')
for k, v in sorted(errors.items(), key=lambda kv: -kv[1]): print(f'erreur x{v} : {k}')
