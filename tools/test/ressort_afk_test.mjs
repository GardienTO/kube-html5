// Essai : rebonds sans fin sur un Ressort (joueur AFK) sans alerte « vol », la même chose sans Ressort donne bien « vol » ;
// temps de jeu (st_play) non compté quand le jeu envoie idle (AFK).
// Base de TEST (crée un compte à mot de passe et des kubes loin de tout, puis les efface).
// usage (Docker) : docker compose exec app node tools/test/ressort_afk_test.mjs [http://localhost:8080/kube/]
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
const wait = ms => new Promise(r => setTimeout(r, ms));
const addr = (x, y, z) => [Math.floor(x / 256), Math.floor(y / 256), (x & 255) | ((y & 255) << 8) | (z << 16)];
const put = (x, y, z, b) => db.query(`INSERT INTO world_edits (gx, gy, addr, block) VALUES ($1, $2, $3, $4)
	ON CONFLICT (gx, gy, addr) DO UPDATE SET block = EXCLUDED.block`, [...addr(x, y, z), b]);
const pseudo = 'Res' + Math.random().toString(36).slice(2, 7);
const id = (await db.query('INSERT INTO players (pseudo, pass_hash) VALUES ($1, $2) RETURNING id', [pseudo, await hashPassword('motdepasse123')])).rows[0].id;
const X = 300 * 32 + 10, Y = 300 * 32 + 10, G = 20;   // loin de tout : un sol (G), le Ressort au-dessus (G + 1)
const cells = [];
for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) cells.push([X + dx, Y + dy, G]);
cells.push([X, Y, G + 1]);
const vols = async () => +(await db.query(`SELECT COUNT(*) n FROM cheat_log WHERE player_id = $1 AND kind = 'vol'`, [id])).rows[0].n;
try {
	await call('login', { pseudo, pass: 'motdepasse123' });
	const play = (await call('play', { tz: -60 })).play;
	ok(!!play, 'partie ouverte');
	for (const [x, y, z] of cells) await put(x, y, z, 2);
	await put(X, Y, G + 1, 72);   // Ressort
	// rebonds : en haut la plupart du temps (8 à 10 au-dessus du Ressort), en montant à chaque relevé
	const bounce = async n => {
		await db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc', ac_air = 0 WHERE id = $4`, [X + 0.5, Y + 0.5, G + 2, id]);
		const zs = [G + 6, G + 9, G + 10.5, G + 7, G + 10, G + 11, G + 8, G + 10.8, G + 11.2];
		for (let i = 0; i < n; i++) { await call('poll', { play, pos: [X + 0.5, Y + 0.5, zs[i % zs.length], 0] }); await wait(250); }
	};
	await bounce(9);
	ok(await vols() === 0, 'rebonds sur un Ressort : pas de « vol »', await vols());
	await put(X, Y, G + 1, 0);   // plus de Ressort : la même chose est un vol
	await bounce(9);
	ok(await vols() > 0, 'mêmes positions sans Ressort : « vol »', await vols());

	// temps de jeu : idle (AFK) ne compte pas
	const play0 = async () => +(await db.query('SELECT st_play FROM players WHERE id = $1', [id])).rows[0].st_play;
	await db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc' WHERE id = $4`, [X + 0.5, Y + 0.5, G + 1, id]);
	let s = await play0();
	for (let i = 0; i < 3; i++) { await wait(700); await call('poll', { play, pos: [X + 0.5, Y + 0.5, G + 1, 0], idle: 1 }); }
	ok(await play0() - s < 0.01, 'AFK (idle) : temps de jeu inchangé', await play0() - s);
	s = await play0();
	for (let i = 0; i < 3; i++) { await wait(700); await call('poll', { play, pos: [X + 0.5, Y + 0.5, G + 1, 0] }); }
	ok(await play0() - s > 1.5, 'actif : temps de jeu compté', await play0() - s);
} finally {
	for (const [x, y, z] of cells) await db.query('DELETE FROM world_edits WHERE gx = $1 AND gy = $2 AND addr = $3', addr(x, y, z));
	await db.query('DELETE FROM cheat_log WHERE player_id = $1', [id]);
	await db.query('DELETE FROM players WHERE id = $1', [id]).catch(e => console.log('compte non effacé :', e.message));
	await db.end();
}
console.log(fails ? `${fails} RATÉ(S)` : 'Tout est bon.');
process.exit(fails ? 1 : 0);
