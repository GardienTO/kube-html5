#!/usr/bin/env python3
"""Test de charge du relais temps réel : N joueurs connectés au WebSocket, chacun envoie sa position 12 fois par seconde (comme le
jeu) en se promenant ; mesure les messages reçus et le retard. --spread : joueurs répartis sur une grande surface (cas courant) ;
sans : tous au même endroit (pire cas, chacun voit tous les autres).

À lancer sur une base de TEST, avec des comptes déjà créés : <prefixe>001 à <prefixe>N, mot de passe commun.
usage : python tools/test/load_rt.py [--site http://localhost:8090/kube/] [--n 200] [--secs 40] [--spread 3000]
"""
import argparse, asyncio, json, math, random, time, urllib.request, http.cookiejar
import websockets

ap = argparse.ArgumentParser()
ap.add_argument('--site', default='http://localhost:8090/kube/')
ap.add_argument('--n', type=int, default=200)
ap.add_argument('--secs', type=int, default=40)
ap.add_argument('--spread', type=float, default=0, help='côté du carré où les joueurs sont répartis (kubes) ; 0 = tous ensemble')
ap.add_argument('--prefix', default='Charge')
ap.add_argument('--password', default='test12345')
args = ap.parse_args()

def token(i):
	jar = http.cookiejar.CookieJar(); op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
	def call(a, d):
		req = urllib.request.Request(f'{args.site}api/{a}', data=json.dumps(d).encode(), headers={'Content-Type': 'application/json', 'X-Kube': '1'})
		with op.open(req, timeout=30) as r: return json.loads(r.read())
	call('login', {'pseudo': f'{args.prefix}{i:03d}', 'pass': args.password})
	return call('play', {'tz': -60}).get('rt')

stats = {'ps': 0, 'entries': 0, 'bytes': 0}
async def player(tok, stop):
	url = args.site.replace('http', 'ws', 1) + 'ws'
	async with websockets.connect(url, max_size=None) as ws:
		await ws.send(json.dumps({'t': 'hello', 'token': tok}))
		x = -25 * 32 + 16 + random.uniform(-args.spread / 2, args.spread / 2) if args.spread else -25 * 32 + 16 + random.uniform(-20, 20)
		y = 11 * 32 + 16 + random.uniform(-args.spread / 2, args.spread / 2) if args.spread else 11 * 32 + 16 + random.uniform(-20, 20)
		a = random.uniform(0, 6.28)
		async def recv():
			async for m in ws:
				stats['bytes'] += len(m)
				d = json.loads(m)
				if d.get('t') == 'ps': stats['ps'] += 1; stats['entries'] += len(d.get('l', []))
		rt = asyncio.create_task(recv())
		while not stop.is_set():
			a += random.uniform(-0.2, 0.2); x += math.cos(a) * 0.35; y += math.sin(a) * 0.35
			await ws.send(json.dumps({'t': 'pos', 'x': round(x, 2), 'y': round(y, 2), 'z': 8, 'a': round(a, 3), 'p': 0, 's': 0, 'b': 0}))
			await asyncio.sleep(1 / 12)
		rt.cancel()

async def main():
	loop = asyncio.get_running_loop()
	toks = [t for t in await asyncio.gather(*[loop.run_in_executor(None, token, i + 1) for i in range(args.n)]) if t]
	print(f'{len(toks)} jetons du relais obtenus')
	stop = asyncio.Event()
	tasks = [asyncio.create_task(player(t, stop)) for t in toks]
	await asyncio.sleep(3); for_k = dict(stats); t0 = time.time()
	await asyncio.sleep(args.secs)
	dt = time.time() - t0
	print(f'{len(toks)} joueurs ({"répartis sur " + str(int(args.spread)) + " kubes" if args.spread else "tous ensemble"}), {args.secs} s : '
		f'{(stats["ps"] - for_k["ps"]) / dt:.0f} messages de positions reçus par seconde, '
		f'{(stats["entries"] - for_k["entries"]) / dt:.0f} positions par seconde, {(stats["bytes"] - for_k["bytes"]) / dt / 1024:.0f} Ko/s')
	print(f'attendu (10 envois par seconde à chacun) : {len(toks) * 10} messages par seconde')
	stop.set()
	await asyncio.gather(*tasks, return_exceptions=True)

asyncio.run(main())
