// Essai : un jeu modifié reste sur place et annonce, avec ses kubes, une position « atteignable » près d'une case lointaine.
// Le serveur doit l'y placer (sa position suivante, restée sur place, est alors corrigée), et refuser d'enchaîner plus loin.
// Serveur SANS Eternaltwin, base de TEST. usage : node tools/test/reach_test.mjs [http://localhost:8081/kube/]
import pg from 'pg';
import { Ctx } from '../../server/core/context.mjs';
import { worldBlocks } from '../../server/game/world.mjs';
const SITE = (process.argv[2] || 'http://localhost:8081/kube/').replace(/\/?$/, '/');
const db = new pg.Client({ connectionString: process.env.KUBE_DB_URL });
await db.connect();
await db.query("UPDATE players SET created_at = created_at - INTERVAL '2 hours'");
let cookie = '', fails = 0;
const call = async (a, b = {}) => {
	const r = await fetch(SITE + 'api/' + a, { method: 'POST', headers: { 'X-Kube': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(b) });
	for (const c of r.headers.getSetCookie()) cookie = (cookie ? cookie + '; ' : '') + c.split(';')[0];
	return r.json();
};
const ok = (cond, what, extra) => { console.log((cond ? 'OK   ' : 'RATÉ ') + what + (extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!cond) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const pseudo = 'Loin' + Math.random().toString(36).slice(2, 6);
await call('register', { pseudo, pass: 'motdepasse123' });
const id = (await db.query('SELECT id FROM players WHERE pseudo = $1', [pseudo])).rows[0].id;
const P = [-3200.5, 2688.5, 20];
const put = () => db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc' WHERE id = $4`, [...P, id]);
const r0 = await call('play', { tz: -60 });
await put();
await call('poll', { rev: 0, play: r0.play, pos: [...P, 0] });
await wait(2500);
// une case à 25 kubes, prise « depuis » une position annoncée juste à côté
const far = [P[0] + 25, P[1], 20];
const s1 = await call('set', { play: r0.play, edits: [[Math.floor(far[0]) + 2, Math.floor(far[1]), 19, 0, 0, 0, ...far]] });
const why1 = s1.refused?.[0]?.[3] ?? 'accepté';
console.log('1re prise à 25 kubes :', why1);
const pos = (await db.query('SELECT px, py FROM players WHERE id = $1', [id])).rows[0];
ok(Math.abs(pos.px - far[0]) < 0.01, 'le serveur place le joueur là où il a dit être', [pos.px, pos.py]);
// il est en fait resté sur place : son polling suivant est corrigé
const p1 = await call('poll', { rev: 1, play: r0.play, pos: [...P, 0] });
ok(!!p1.correct, 'sa position restée sur place est corrigée', p1.correct);
// encore 25 kubes plus loin, aussitôt : hors de portée
const far2 = [far[0] + 25, P[1], 20];
const s2 = await call('set', { play: r0.play, edits: [[Math.floor(far2[0]) + 2, Math.floor(far2[1]), 19, 0, 0, 0, ...far2]] });
ok(s2.refused?.[0]?.[3] === 'portee', '2e prise encore 25 kubes plus loin, aussitôt : refusée (portée)', s2.refused);
// prise normale, à côté de sa position : acceptée côté portée
const near = (await db.query('SELECT px, py, pz FROM players WHERE id = $1', [id])).rows[0];
const s3 = await call('set', { play: r0.play, edits: [[Math.floor(near.px) + 2, Math.floor(near.py), 19, 0, 0, 0, near.px, near.py, 20]] });
ok(s3.refused?.[0]?.[3] !== 'portee', 'prise normale à côté de soi : pas refusée pour la portée', s3.refused);
// joueur normal : marche à 6 kubes/s, polling toutes les 2 s, prend un kube à côté de lui toutes les 0,3 s
{
	cookie = '';
	const ps = 'Marche' + Math.random().toString(36).slice(2, 6);
	await call('register', { pseudo: ps, pass: 'motdepasse123' });
	const pid = (await db.query('SELECT id FROM players WHERE pseudo = $1', [ps])).rows[0].id;
	const r = await call('play', { tz: -60 });
	await db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc' WHERE id = $4`, [...P, pid]);
	await call('poll', { rev: 0, play: r.play, pos: [...P, 0] });
	let x = P[0], corr = 0, far = 0, n = 0;
	const t0 = Date.now();
	let lastPoll = t0;
	while (Date.now() - t0 < 12000) {
		await wait(300);
		x += 6 * 0.3;
		const s = await call('set', { play: r.play, edits: [[Math.floor(x) + 2, Math.floor(P[1]), 19, 0, 0, 0, x, P[1], 20]] });
		n++;
		if (s.refused?.some(e => e[3] === 'portee')) far++;
		if (Date.now() - lastPoll >= 2000) { lastPoll = Date.now(); const q = await call('poll', { rev: 1, play: r.play, pos: [x, P[1], 20, 0] }); if (q.correct) corr++; }
	}
	ok(far === 0 && corr === 0, `joueur normal qui marche en creusant : ${n} kubes, aucun refusé pour la portée, jamais corrigé`, { far, corr });
	const cheats = (await db.query('SELECT kind, detail FROM cheat_log WHERE player_id = $1', [pid])).rows;
	ok(cheats.length === 0, 'aucune note de triche pour lui', cheats);
}
// hauteur : un joueur debout sur le sol annonce qu'il flotte 6 kubes plus haut, pour prendre une case haut perchée
{
	cookie = '';
	const ps = 'Haut' + Math.random().toString(36).slice(2, 6);
	await call('register', { pseudo: ps, pass: 'motdepasse123' });
	const pid = (await db.query('SELECT id FROM players WHERE pseudo = $1', [ps])).rows[0].id;
	// une colonne d'île : son dessus (premier kube plein en partant du haut)
	const ctx = new Ctx({}, null);
	let G = null;
	for (let dx = 0; dx < 64 && !G; dx++) {
		const x = Math.floor(P[0]) + dx, y = Math.floor(P[1]);
		const w = await worldBlocks(ctx, Array.from({ length: 31 }, (_, k) => [x, y, k + 1]));
		for (let k = 31; k >= 3; k--) { const b = w.get(`${x},${y},${k}`); if (b && b !== 2) { if (k >= 6) G = [x + 0.5, y + 0.5, k + 1]; break; } }
	}
	ok(!!G, "une colonne d'île trouvée pour l'essai", G);
	const r = await call('play', { tz: -60 });
	await db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc' WHERE id = $4`, [...G, pid]);
	await call('poll', { rev: 0, play: r.play, pos: [...G, 0] });
	await wait(500);
	const up = [G[0], G[1], G[2] + 6];
	const h1 = await call('set', { play: r.play, edits: [[Math.floor(G[0]) + 1, Math.floor(G[1]), Math.floor(up[2]) + 3, 0, 0, 0, ...up]] });
	ok(h1.refused?.[0]?.[3] === 'portee', 'flotter 6 kubes au-dessus du sol pour prendre une case haute : refusé (portée)', h1.refused);
	// debout sur le sol (même hauteur que ses pieds connus) : la hauteur n'est pas en cause
	const h2 = await call('set', { play: r.play, edits: [[Math.floor(G[0]) + 1, Math.floor(G[1]), Math.floor(G[2]) + 3, 0, 0, 0, ...G]] });
	ok(h2.refused?.[0]?.[3] !== 'portee', 'debout sur son sol : pas refusé pour la portée', h2.refused);
	// monté de 3 kubes sur un escalier : il y a de quoi se tenir sous ses pieds
	await db.query(`UPDATE players SET pz = $1 WHERE id = $2`, [G[2] - 3, pid]);
	const h3 = await call('set', { play: r.play, edits: [[Math.floor(G[0]) + 1, Math.floor(G[1]), Math.floor(G[2]) + 1, 0, 0, 0, ...G]] });
	ok(h3.refused?.[0]?.[3] !== 'portee', 'monté de 3 kubes, sur un kube : pas refusé pour la portée', h3.refused);
}
await db.end();
console.log(fails ? `${fails} essai(s) raté(s)` : 'tout est bon');
process.exit(fails ? 1 : 0);
