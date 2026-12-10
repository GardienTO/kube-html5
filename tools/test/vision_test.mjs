// Essai de la vision des joueurs (src/js/vision.js, server/game/vision.mjs) : un programme qui triche ne reçoit rien au-delà de
// la distance de vue « Normale » (tuiles, kubes posés du polling, autres joueurs du temps réel) ; un admin reçoit tout.
// Serveur SANS Eternaltwin (inscription par mot de passe), base de TEST.
// usage : node tools/test/vision_test.mjs [http://localhost:8081/kube/]
import pg from 'pg';
import { tileDist } from '../../src/js/vision.js';
const SITE = (process.argv[2] || 'http://localhost:8081/kube/').replace(/\/?$/, '/');
class Client {
	constructor() { this.cookie = ''; }
	async raw(action, body = {}) {
		const r = await fetch(SITE + 'api/' + action, { method: 'POST', headers: { 'X-Kube': '1', 'Content-Type': 'application/json', Cookie: this.cookie }, body: JSON.stringify(body) });
		for (const c of r.headers.getSetCookie()) this.cookie = (this.cookie ? this.cookie + '; ' : '') + c.split(';')[0];
		return r;
	}
	async call(action, body = {}) {
		const r = await this.raw(action, body), j = await r.json();
		if (r.status >= 500) throw new Error(`${action} : ${r.status} ${JSON.stringify(j)}`);
		return j;
	}
	// tuiles : { "tx,ty": { ok, m (kubes posés) } }
	async tiles(t, p, d) {
		const r = await this.raw('tiles', { t: t.flat(), p, d });
		if (!r.ok) return { status: r.status };
		const b = Buffer.from(await r.arrayBuffer()), out = { rev: b.readDoubleLE(0) };
		let o = 10;
		for (let i = 0, n = b.readUInt16LE(8); i < n; i++) {
			const tx = b.readInt32LE(o), ty = b.readInt32LE(o + 4), ok = b[o + 8];
			o += 9;
			let m = 0;
			if (ok) { const len = b.readUInt32LE(o); o += 4 + len; m = b.readUInt32LE(o); o += 4 + 3 * m; }
			out[tx + ',' + ty] = { ok: !!ok, m };
		}
		return out;
	}
}
let fails = 0;
const ok = (cond, what, extra) => { console.log((cond ? 'OK   ' : 'RATÉ ') + what + (cond || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!cond) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const tag = Math.random().toString(36).slice(2, 7);
const db = new pg.Client({ connectionString: process.env.KUBE_DB_URL });
await db.connect();
await db.query("UPDATE players SET created_at = created_at - INTERVAL '2 hours'");   // base de test : limite d'inscriptions
async function account(name) {
	const c = new Client();
	const r = await c.call('register', { pseudo: `${name}${tag}`, pass: 'motdepasse123' });
	if (r.error) throw new Error('register : ' + r.error);
	c.pseudo = `${name}${tag}`;
	c.id = (await db.query('SELECT id FROM players WHERE pseudo = $1', [c.pseudo])).rows[0].id;
	return c;
}
// place un joueur en (x, y) pour le serveur (comme après un polling accepté)
const put = (c, x, y) => db.query(`UPDATE players SET px = $1, py = $2, pz = 20, pos_at = now() AT TIME ZONE 'utc', vis_x = NULL, vis_y = NULL, vis_at = NULL WHERE id = $3`, [x, y, c.id]);
const visOf = async c => (await db.query('SELECT vis_x, vis_y FROM players WHERE id = $1', [c.id])).rows[0];
const tileAt = (x, y) => [Math.floor(x / 16), Math.floor(y / 16)];

const a = await account('Voyant'), b = await account('Voisin'), adm = await account('Admin');
await db.query("UPDATE players SET created_at = created_at - INTERVAL '2 hours'");
await db.query('UPDATE players SET is_admin = 1 WHERE id = $1', [adm.id]);
// loin des îles de départ (elles sont acceptées comme point de départ, voir startAllowed)
const P = [-3200.5, 2688.5], R = 102;   // grande zone (-13, 10)   // vue « Normale » 96 + VIS_PAD
await put(a, ...P);

// ---------------------------------------------------------------- tuiles
let r = await a.tiles([tileAt(...P), tileAt(P[0] + 90, P[1]), tileAt(P[0] + 140, P[1]), tileAt(P[0] + 2000, P[1])], P);
if (r.status) throw new Error("tiles : " + r.status);
ok(r[tileAt(...P).join()].ok, 'tuile sous le joueur : envoyée');
ok(r[tileAt(P[0] + 90, P[1]).join()].ok, 'tuile à 90 kubes : envoyée');
ok(!r[tileAt(P[0] + 140, P[1]).join()].ok, 'tuile à 140 kubes : refusée');
ok(!r[tileAt(P[0] + 2000, P[1]).join()].ok, 'tuile à 2000 kubes : refusée');
// la limite exacte : chaque tuile envoyée a son point le plus proche à moins de R
const ring = [];
for (let tx = -7; tx <= 7; tx++) for (let ty = -7; ty <= 7; ty++) ring.push([tileAt(...P)[0] + tx, tileAt(...P)[1] + ty]);
r = await a.tiles(ring, P);
const bad = ring.filter(([tx, ty]) => r[tx + ',' + ty].ok !== (tileDist(tx, ty, ...P) <= R));
ok(!bad.length, `bord de la vision exact (${ring.filter(([tx, ty]) => r[tx + ',' + ty].ok).length} tuiles sur ${ring.length})`, bad.slice(0, 5));
r = await a.tiles([tileAt(P[0] + 300, P[1])], P, 512);
ok(!r[tileAt(P[0] + 300, P[1]).join()].ok, 'distance de vue 512 demandée par un joueur : ignorée');
// position inventée : ramenée à ce qu'il a pu parcourir
r = await a.tiles([tileAt(P[0] + 2000, P[1])], [P[0] + 2000, P[1]]);
ok(!r[tileAt(P[0] + 2000, P[1]).join()].ok, 'position annoncée à 2000 kubes : tuile refusée');
let v = await visOf(a);
ok(Math.hypot(v.vis_x - P[0], v.vis_y - P[1]) < 40, `vision ramenée près du joueur (${Math.round(v.vis_x - P[0])} kubes)`, v);
// marche normale : suivie
await put(a, ...P);
await wait(1000);
r = await a.tiles([tileAt(P[0] + 110, P[1])], [P[0] + 6, P[1]]);
v = await visOf(a);
ok(Math.abs(v.vis_x - (P[0] + 6)) < 0.01 && r[tileAt(P[0] + 110, P[1]).join()].ok, 'marche normale (6 kubes en 1 s) : suivie', v);
// sans position connue du serveur, loin des départs : rien
await db.query('UPDATE players SET px = NULL, py = NULL, pos_at = NULL, vis_x = NULL, vis_y = NULL, vis_at = NULL WHERE id = $1', [b.id]);
r = await b.tiles([tileAt(...P)], P);
ok(!r[tileAt(...P).join()].ok, 'jamais placé, position inventée : refusée');
// une vieille grande zone entière : réservée aux admins
r = await a.raw('chunk', { bx: Math.floor(P[0] / 256), by: Math.floor(P[1] / 256) });
ok(r.status === 403, 'grande zone entière (« chunk ») : refusée à un joueur', r.status);

// ---------------------------------------------------------------- kubes posés : tuile et polling
await put(a, ...P);
const g = [Math.floor(P[0] / 256), Math.floor(P[1] / 256)];
const addr = (x, y, z) => (Math.floor(x) & 255) | ((Math.floor(y) & 255) << 8) | (z << 16);
await db.query('INSERT INTO world_edits (gx, gy, addr, block, player_id) VALUES ($1, $2, $3, 5, NULL) ON CONFLICT (gx, gy, addr) DO UPDATE SET block = 5', [...g, addr(P[0] + 1, P[1], 20)]);
r = await a.tiles([tileAt(P[0] + 1, P[1])], P);
ok(r[tileAt(P[0] + 1, P[1]).join()].m >= 1, 'tuile : avec les kubes posés');
let poll = await a.call('poll', { rev: 0, vd: 512 });
ok(poll.vis && poll.vis[2] === R, `polling : vision ${poll.vis && poll.vis[2]} (512 demandés par un joueur : ignoré)`, poll.vis);
const rev0 = poll.rev;
const near = (await db.query('INSERT INTO edit_log (gx, gy, addr, block) VALUES ($1, $2, $3, 7) RETURNING id', [...g, addr(P[0] + 30, P[1] + 30, 20)])).rows[0].id;
const far = (await db.query('INSERT INTO edit_log (gx, gy, addr, block) VALUES ($1, $2, $3, 7) RETURNING id', [...g, addr(P[0], P[1] + 122, 20)])).rows[0].id;
poll = await a.call('poll', { rev: rev0 });
ok(poll.edits.some(e => +e[0] === +near), 'polling : kube posé à 42 kubes reçu');
ok(!poll.edits.some(e => +e[0] === +far), 'polling : kube posé à 122 kubes (même grande zone) pas reçu', poll.edits);

// ---------------------------------------------------------------- admin
await put(adm, ...P);
r = await adm.tiles([tileAt(P[0] + 768, P[1])], P);
ok(r[tileAt(P[0] + 768, P[1]).join()].ok, 'admin : tuile à 768 kubes envoyée');
poll = await adm.call('poll', { rev: rev0, vd: 300 });
ok(poll.vis[2] === 306 && poll.edits.some(e => +e[0] === +far), 'admin : sa distance de vue (300) et le kube à 122 kubes', poll.vis);

// ---------------------------------------------------------------- temps réel
const tok = async c => { const p = await c.call('play', { tz: -60 }); c.play = p.play; return p.rt; };
const body = t => JSON.parse(Buffer.from(t.split('.')[0], 'base64url').toString());
const ta = await tok(a), tb = await tok(b), tadm = await tok(adm);
ok(body(ta).v === R && body(tadm).v === 0, `jeton temps réel : vision ${body(ta).v} (admin : ${body(tadm).v})`);
async function ws(token) {
	const s = new WebSocket(SITE.replace(/^http/, 'ws') + 'ws'), seen = new Set();
	await new Promise((y, n) => { s.onopen = y; s.onerror = n; });
	s.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'ps') for (const o of m.l) seen.add(o[0]); };
	s.send(JSON.stringify({ t: 'hello', token }));
	s.seen = seen;
	return s;
}
// positions acceptées par le serveur (polling) : le relais les connaît
const go = async (c, x, y) => { await put(c, x, y); const r = await c.call('poll', { rev: 0, play: c.play, pos: [x, y, 20, 0] }); return r.correct; };
const sa = await ws(ta);
await go(a, ...P);
const sb = await ws(tb);
const B1 = [P[0] + 60, P[1]], B2 = [P[0] + 140, P[1]];
await go(b, ...B1);
for (let i = 0; i < 15; i++) { sa.send(JSON.stringify({ t: 'pos', x: P[0], y: P[1], z: 20, a: 0 })); sb.send(JSON.stringify({ t: 'pos', x: B1[0], y: B1[1], z: 20, a: 0 })); await wait(100); }
ok(sa.seen.has(b.id), 'temps réel : joueur à 60 kubes vu');
sb.close();
const sb2 = await ws(await tok(b));
await go(b, ...B2);
sa.seen.clear();
for (let i = 0; i < 15; i++) { sa.send(JSON.stringify({ t: 'pos', x: P[0], y: P[1], z: 20, a: 0 })); sb2.send(JSON.stringify({ t: 'pos', x: B2[0], y: B2[1], z: 20, a: 0 })); await wait(100); }
ok(!sa.seen.has(b.id), 'temps réel : joueur à 140 kubes pas vu');
// relais : une position inventée avant que le serveur en ait donné une n'est pas prise
await db.query('UPDATE players SET px = NULL, py = NULL, pos_at = NULL WHERE id = $1', [b.id]);
sb2.close();
const sb3 = await ws(await tok(b));
sa.seen.clear();
await wait(300);
const tc = await (async () => { const c = await account('Curieux'); await db.query('UPDATE players SET created_at = created_at - INTERVAL \'2 hours\''); return [c, await tok(c)]; })();
const sc = await ws(tc[1]);
for (let i = 0; i < 15; i++) { sa.send(JSON.stringify({ t: 'pos', x: P[0], y: P[1], z: 20, a: 0 })); sc.send(JSON.stringify({ t: 'pos', x: P[0] + 5, y: P[1], z: 20, a: 0 })); await wait(100); }
ok(!sc.seen.has(a.id), 'temps réel : sans position du serveur, rien reçu (position inventée)');
for (const s of [sa, sb3, sc]) s.close();

await db.end();
console.log(fails ? `${fails} RATÉ(S)` : 'tout est bon');
process.exit(fails ? 1 : 0);
