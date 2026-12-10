// Essai : récompense « Bâtisseur » (100 kubes béton posés). Le béton repris dans le monde puis reposé ne compte pas.
// Base de TEST (crée un compte à mot de passe, une location et des kubes loin de tout, puis les efface).
// usage (Docker) : docker compose exec app node tools/test/beton_reward_test.mjs [http://localhost:8080/kube/]
import pg from 'pg';
import { hashPassword } from '../../server/core/passwords.mjs';
const SITE = (process.argv[2] || 'http://localhost:8080/kube/').replace(/\/?$/, '/');
const db = new pg.Client({ connectionString: process.env.KUBE_DB_URL });
await db.connect();
let cookie = '', fails = 0;
const call = async (a, b = {}) => {
	const r = await fetch(SITE + 'api/' + a, { method: 'POST', headers: { 'X-Kube': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(b) });
	for (const c of r.headers.getSetCookie()) cookie = (cookie ? cookie + '; ' : '') + c.split(';')[0];
	return r.json();
};
const ok = (cond, what, extra) => { console.log((cond ? 'OK   ' : 'RATÉ ') + what + (extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!cond) fails++; };
const addr = (x, y, z) => [Math.floor(x / 256), Math.floor(y / 256), (x & 255) | ((y & 255) << 8) | (z << 16)];
const put = (x, y, z, b) => db.query(`INSERT INTO world_edits (gx, gy, addr, block) VALUES ($1, $2, $3, $4)
	ON CONFLICT (gx, gy, addr) DO UPDATE SET block = EXCLUDED.block`, [...addr(x, y, z), b]);
const counts = async () => (await db.query('SELECT beton_placed AS p, beton_recup AS r FROM players WHERE id = $1', [id])).rows[0];

const pseudo = 'Bat' + Math.random().toString(36).slice(2, 7);
const id = (await db.query('INSERT INTO players (pseudo, pass_hash) VALUES ($1, $2) RETURNING id', [pseudo, await hashPassword('motdepasse123')])).rows[0].id;
const ZX = 310, ZY = 300, X = ZX * 32 + 10, Y = ZY * 32 + 10, Z = 20;
const cells = [];
for (let k = 0; k < 6; k++) cells.push([X + k, Y, Z]);
try {
	await call('login', { pseudo, pass: 'motdepasse123' });
	const play = (await call('play', { tz: -60 })).play;
	await db.query(`INSERT INTO rentals (zx, zy, player_id, until, rights) VALUES ($1, $2, $3, now() + interval '10 days', '[]')`, [ZX, ZY, id]);
	await put(X, Y, Z, 1);                 // un béton déjà là (pas à lui) : le sien se colle à côté
	for (let k = 1; k < 6; k++) await put(X + k, Y, Z, 0);
	await db.query(`UPDATE players SET inv = '{"1": 10}', px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc', energy_used = 0 WHERE id = $4`, [X + 3.5, Y + 2.5, Z + 1, id]);
	const pos = [X + 3.5, Y + 2.5, Z + 1];
	const set = edits => call('set', { play, edits: edits.map(([x, b]) => [x, Y, Z, b, 0, 0, ...pos]) });

	let r = await set([[X + 1, 1], [X + 2, 1], [X + 3, 1]]);
	let c = await counts();
	ok(!r.refused?.length && c.p === 3 && c.r === 0, '3 bétons posés : comptés', { refused: r.refused, ...c });

	r = await set([[X + 2, 0]]);
	c = await counts();
	ok(!r.refused?.length && c.p === 3 && c.r === 1, 'un béton repris : ne compte pas, mis de côté', { refused: r.refused, ...c });

	r = await set([[X + 2, 1]]);
	c = await counts();
	ok(!r.refused?.length && c.p === 3 && c.r === 0, 'le même béton reposé : ne compte pas', { refused: r.refused, ...c });

	r = await set([[X, 0]]);   // le béton d'un autre, repris : ne fait rien perdre, mais sa pose ne comptera pas
	r = await set([[X + 4, 1]]);
	c = await counts();
	ok(c.p === 3 && c.r === 0, 'béton d\'un autre repris puis posé : ne compte pas', { refused: r.refused, ...c });

	// annulation (touche U) d'une pose de béton comptée : elle ne compte plus
	r = await set([[X + 5, 1]]);
	const before = await counts();
	r = await set([[X + 5, 0]]);
	c = await counts();
	ok(before.p === 4 && c.p === 3 && c.r === 0, 'pose annulée (touche U) : décomptée', { before, after: c });

	await db.query('UPDATE players SET beton_placed = 99, beton_recup = 0 WHERE id = $1', [id]);
	const tok0 = (await db.query('SELECT tokens FROM players WHERE id = $1', [id])).rows[0].tokens;
	r = await set([[X + 5, 1]]);
	const sv = await call('save', { play, state: { px: pos[0], py: pos[1], pz: pos[2], stats: {}, inv: {} } });
	const tok1 = (await db.query('SELECT tokens FROM players WHERE id = $1', [id])).rows[0].tokens;
	ok((sv.rewards || []).some(([l]) => /Bâtisseur/.test(l)) && tok1 > tok0, '100e béton posé : récompense Bâtisseur payée', { rewards: sv.rewards, tok0, tok1 });
} finally {
	for (const c of cells) {
		const a = addr(...c);
		await db.query('DELETE FROM world_edits WHERE gx = $1 AND gy = $2 AND addr = $3', a);
		await db.query('DELETE FROM edit_log WHERE gx = $1 AND gy = $2 AND addr = $3', a);
	}
	await db.query('DELETE FROM rentals WHERE zx = $1 AND zy = $2', [ZX, ZY]);
	await db.query('DELETE FROM wallet_history WHERE player_id = $1', [id]).catch(() => { });
	await db.query('DELETE FROM players WHERE id = $1', [id]);
	await db.end();
}
console.log(fails ? `${fails} essai(s) raté(s)` : 'Tout est bon.');
process.exit(fails ? 1 : 0);
