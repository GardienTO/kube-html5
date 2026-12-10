// Essai : deux joueurs normaux proches, l'un marche ; l'autre doit recevoir sa position ~10 fois par seconde (mouvement fluide).
// Serveur SANS Eternaltwin, base de TEST. usage : node tools/test/rt_smooth_test.mjs [http://localhost:8081/kube/]
import pg from 'pg';
const SITE = (process.argv.slice(2).find(v => v.startsWith('http')) || 'http://localhost:8081/kube/').replace(/\/?$/, '/');
const db = new pg.Client({ connectionString: process.env.KUBE_DB_URL });
await db.connect();
await db.query("UPDATE players SET created_at = created_at - INTERVAL '2 hours'");
const tag = Math.random().toString(36).slice(2, 6);
const wait = ms => new Promise(r => setTimeout(r, ms));
async function player(name) {
	let cookie = '';
	const call = async (a, b = {}) => {
		const r = await fetch(SITE + 'api/' + a, { method: 'POST', headers: { 'X-Kube': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(b) });
		for (const c of r.headers.getSetCookie()) cookie = (cookie ? cookie + '; ' : '') + c.split(';')[0];
		return r.json();
	};
	await call('register', { pseudo: name + tag, pass: 'motdepasse123' });
	const id = (await db.query('SELECT id FROM players WHERE pseudo = $1', [name + tag])).rows[0].id;
	return { id, call };
}
const P = [-3200.5, 2688.5];
const a = await player('Fixe'), b = await player('Marche');
// A : admin avec « Anti-triche sur moi » (option --actest)
if (process.argv.includes('--actest')) { await db.query('UPDATE players SET is_admin = 1 WHERE id = $1', [a.id]); console.log('ac_test', JSON.stringify(await a.call('ac_test', { on: 1 }))); }
for (const p of [a, b]) await db.query(`UPDATE players SET px = $1, py = $2, pz = 20, pos_at = now() AT TIME ZONE 'utc' WHERE id = $3`, [P[0], P[1], p.id]);
for (const p of [a, b]) {
	const r = await p.call('play', { tz: -60 });
	p.play = r.play;
	await db.query(`UPDATE players SET px = $1, py = $2, pz = 20, pos_at = now() AT TIME ZONE 'utc' WHERE id = $3`, [P[0], P[1], p.id]);
	console.log('poll', JSON.stringify((await p.call('poll', { rev: 0, play: p.play, pos: [P[0], P[1], 20, 0] })).correct));
	p.ws = new WebSocket(SITE.replace(/^http/, 'ws') + 'ws');
	await new Promise(r => p.ws.onopen = r);
	p.ws.send(JSON.stringify({ t: 'hello', token: r.rt }));
}
const got = [];
a.ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'ps') for (const o of m.l) if (o[0] === b.id) got.push([Date.now(), o[2]]); };
// polling toutes les 2 s, comme le jeu ; B marche à 4 kubes/s
let bx = P[0], stop = false;
const polls = [a, b].map(p => (async () => { while (!stop) { await wait(2000); const x = p === b ? bx : P[0]; const r = await p.call('poll', { rev: 1, play: p.play, pos: [x, P[1], 20, 0] }); if (r.correct) console.log('corrigé', p === b ? 'B' : 'A', r.correct); } })());
const t0 = Date.now();
while (Date.now() - t0 < 10000) {
	bx += 0.4;
	a.ws.send(JSON.stringify({ t: 'pos', x: P[0], y: P[1], z: 20, a: 0 }));
	b.ws.send(JSON.stringify({ t: 'pos', x: bx, y: P[1], z: 20, a: 0, s: 1 }));
	await wait(100);
}
stop = true;
await Promise.all(polls);
let gap = 0;
for (let i = 1; i < got.length; i++) gap = Math.max(gap, got[i][0] - got[i - 1][0]);
console.log(`A a reçu ${got.length} positions de B en 10 s (attendu ~95), plus grand trou ${gap} ms, B de ${got[0]?.[1]} à ${got.at(-1)?.[1]}`);
for (const p of [a, b]) p.ws.close();
await db.end();
process.exit(0);
