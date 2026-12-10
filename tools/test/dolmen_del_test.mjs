// Essai : suppression d'un Dolmen en doublon (action dolmen_del, Maj + clic dans une zone louée) ; pas de Dolmen fabriqué (mk) dans une zone publique.
// Règles vérifiées : zone louée (et droit d'y construire), autre Dolmen dans la même zone, 10 d'énergie, toute la tour.
// Base de TEST (crée un compte à mot de passe, une location et des Dolmens loin de tout, puis les efface).
// usage (Docker) : docker compose exec app node tools/test/dolmen_del_test.mjs [http://localhost:8080/kube/]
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
const put = (x, y, z, b, pid = null) => db.query(`INSERT INTO world_edits (gx, gy, addr, block, player_id) VALUES ($1, $2, $3, $4, $5)
	ON CONFLICT (gx, gy, addr) DO UPDATE SET block = EXCLUDED.block, player_id = EXCLUDED.player_id`, [...addr(x, y, z), b, pid]);
const block = async (x, y, z) => (await db.query('SELECT block FROM world_edits WHERE gx = $1 AND gy = $2 AND addr = $3', addr(x, y, z))).rows[0]?.block ?? null;

const pseudo = 'Dol' + Math.random().toString(36).slice(2, 7);
const other = 'Loc' + Math.random().toString(36).slice(2, 7);
const ins = async p => (await db.query('INSERT INTO players (pseudo, pass_hash) VALUES ($1, $2) RETURNING id', [p, await hashPassword('motdepasse123')])).rows[0].id;
const id = await ins(pseudo), oid = await ins(other);
const ZX = 300, ZY = 300, X0 = ZX * 32, Y0 = ZY * 32;   // zone loin de tout
const A = [X0 + 10, Y0 + 10], B = [X0 + 20, Y0 + 20], C = [X0 + 40, Y0 + 10], D = [X0 + 5, Y0 + 25], Z = 20;   // tours de Dolmen (3 kubes) : A et B dans la même zone, C à côté
const cells = [];
for (const [x, y] of [A, B, C]) for (let k = 0; k < 3; k++) cells.push([x, y, Z + k]);
try {
	await call('login', { pseudo, pass: 'motdepasse123' });
	const play = (await call('play', { tz: -60 })).play;
	ok(!!play, 'partie ouverte');
	const pos = [A[0] + 2.5, A[1] + 0.5, Z];
	await db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc' WHERE id = $4`, [...pos, id]);
	const del = (extra = {}) => call('dolmen_del', { x: A[0], y: A[1], z: Z + 1, play, pos, ...extra });
	for (let k = 0; k < 3; k++) await put(A[0], A[1], Z + k, 56, oid);

	let r = await del({ dry: 1 });
	ok(/zone louée/.test(r.error || ''), 'hors zone louée : refusé', r);

	await db.query(`INSERT INTO rentals (zx, zy, player_id, until, rights) VALUES ($1, $2, $3, now() + interval '10 days', '[]')`, [ZX, ZY, oid]);
	r = await del({ dry: 1 });
	ok(/autre joueur/.test(r.error || ''), 'zone louée par un autre joueur, sans droits : refusé', r);

	await db.query('UPDATE rentals SET rights = $1 WHERE zx = $2 AND zy = $3', [JSON.stringify([{ name: pseudo, put: 1, take: 1 }]), ZX, ZY]);
	r = await del({ dry: 1 });
	ok(/pas en doublon/.test(r.error || ''), 'droit de construire, mais seul Dolmen de la région : refusé', r);

	// un Dolmen dans la zone d'à côté ne compte pas : seulement la même zone
	for (let k = 0; k < 3; k++) await put(C[0], C[1], Z + k, 56, oid);
	r = await del({ dry: 1 });
	ok(/pas en doublon/.test(r.error || ''), 'autre Dolmen dans la zone d\'à côté seulement : refusé', r);
	for (let k = 0; k < 3; k++) await put(B[0], B[1], Z + k, 56, oid);
	// Dolmen touché : des jetons la première fois, seulement s'il fait apparaître de nouvelles zones sur la carte
	{
		await db.query('UPDATE players SET discovered = NULL WHERE id = $1', [id]);
		const t1 = await call('dolmen', { x: A[0], y: A[1], z: Z, play, pos });
		ok(t1.ok && t1.added > 0 && t1.won > 0, '1er Dolmen touché, nouvelles zones : jetons', { added: t1.added, won: t1.won });
		const pb = [B[0] + 2.5, B[1] + 0.5, Z];
		await db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc' WHERE id = $4`, [...pb, id]);
		const t2 = await call('dolmen', { x: B[0], y: B[1], z: Z, play, pos: pb });
		ok(t2.ok && t2.added === 0 && !t2.won, '2e Dolmen de la même zone, aucune nouvelle zone : pas de jetons', { added: t2.added, won: t2.won });
		await db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc' WHERE id = $4`, [...pos, id]);
	}
	// énergie du jour : réglage « energy » de l'admin (125 d'origine), sans Gants de terrassier pour ce compte
	const cfg = JSON.parse((await db.query("SELECT v FROM settings WHERE k = 'game'")).rows[0]?.v || '{}');
	const cap = Number(cfg.energy ?? 125);
	await db.query('UPDATE players SET energy_used = $1 WHERE id = $2', [cap - 9, id]);
	r = await del({ dry: 1 });
	ok(/énergie/.test(r.error || ''), 'en doublon, mais 9 d\'énergie seulement : refusé', r);
	await db.query('UPDATE players SET energy_used = $1 WHERE id = $2', [cap - 10, id]);
	r = await del({ dry: 1 });
	ok(r.ok, 'avec 10 d\'énergie tout juste : accepté', r);

	await db.query('UPDATE players SET energy_used = 0 WHERE id = $1', [id]);
	// trop loin : le joueur est vraiment ailleurs (une position annoncée à quelques dizaines de kubes reste plausible : il a pu marcher)
	const far = [A[0] + 300.5, A[1], Z];
	await db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc' WHERE id = $4`, [...far, id]);
	r = await del({ dry: 1, pos: far });
	ok(/trop loin/i.test(r.error || ''), 'trop loin : refusé', r);
	await db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc' WHERE id = $4`, [...pos, id]);

	r = await del({ dry: 1 });
	ok(r.ok && r.n === 3 && r.z0 === Z && r.z1 === Z + 2, 'à blanc : accepté, tour de 3 kubes', r);
	ok((await block(A[0], A[1], Z)) === 56, 'à blanc : rien n\'est enlevé');

	await db.query('INSERT INTO dolmen_touched (player_id, x, y) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [oid, A[0], A[1]]);
	r = await del();
	const used = (await db.query('SELECT energy_used FROM players WHERE id = $1', [id])).rows[0].energy_used;
	ok(r.ok && r.n === 3, 'suppression acceptée', r);
	ok((await block(A[0], A[1], Z)) === 0 && (await block(A[0], A[1], Z + 1)) === 0 && (await block(A[0], A[1], Z + 2)) === 0, 'les 3 kubes de la tour sont enlevés');
	ok(used === 10, '10 d\'énergie comptés', used);
	ok((await block(B[0], B[1], Z)) === 56, 'l\'autre Dolmen reste');
	ok((await db.query('SELECT 1 FROM dolmen_touched WHERE x = $1 AND y = $2', [A[0], A[1]])).rowCount === 0, 'contacts du Dolmen supprimé oubliés');
	const inv = (await db.query('SELECT inv FROM players WHERE id = $1', [id])).rows[0].inv;
	ok(!String(inv || '').includes('"56"'), 'rien dans le sac', inv);

	const posB = [B[0] + 2.5, B[1] + 0.5, Z];
	await db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc' WHERE id = $4`, [...posB, id]);
	r = await call('dolmen_del', { x: B[0], y: B[1], z: Z, play, pos: posB, dry: 1 });
	ok(/pas en doublon/.test(r.error || ''), 'le Dolmen restant n\'est plus en doublon : refusé', r);

	// Dolmen posé sur un autre (colonne de 6 kubes) : ce sont deux Dolmens, donc en doublon ; seul celui touché (3 kubes) disparaît
	for (let k = 3; k < 6; k++) { cells.push([B[0], B[1], Z + k]); await put(B[0], B[1], Z + k, 56, oid); }
	await db.query('UPDATE players SET energy_used = 0 WHERE id = $1', [id]);
	r = await call('dolmen_del', { x: B[0], y: B[1], z: Z + 4, play, pos: posB, dry: 1 });
	ok(r.ok && r.z0 === Z + 3 && r.z1 === Z + 5, 'Dolmen empilé (6 kubes), touché en haut : à blanc, kubes 4 à 6 seulement', r);
	r = await call('dolmen_del', { x: B[0], y: B[1], z: Z + 4, play, pos: posB });
	ok(r.ok && r.n === 3, 'Dolmen du haut supprimé', r);
	ok((await block(B[0], B[1], Z + 3)) === 0 && (await block(B[0], B[1], Z + 5)) === 0 && (await block(B[0], B[1], Z + 2)) === 56 && (await block(B[0], B[1], Z)) === 56,
		'les 3 kubes du bas restent (le Dolmen d\'en dessous est entier)');
	r = await call('dolmen_del', { x: B[0], y: B[1], z: Z, play, pos: posB, dry: 1 });
	ok(/pas en doublon/.test(r.error || ''), 'le Dolmen du bas, seul à nouveau : refusé', r);

	// deux joueurs, deux Dolmens dans la zone, chacun confirme la suppression d'un Dolmen au même moment : un seul doit partir
	{
		for (let k = 0; k < 3; k++) { cells.push([D[0], D[1], Z + k]); await put(D[0], D[1], Z + k, 56, oid); }
		let cookie2 = '';
		const call2 = async (a, b = {}) => {
			const r = await fetch(SITE + 'api/' + a, { method: 'POST', headers: { 'X-Kube': '1', 'Content-Type': 'application/json', Cookie: cookie2 }, body: JSON.stringify(b) });
			for (const c of r.headers.getSetCookie()) cookie2 = (cookie2 ? cookie2 + '; ' : '') + c.split(';')[0];
			return r.json();
		};
		await call2('login', { pseudo: other, pass: 'motdepasse123' });
		const play2 = (await call2('play', { tz: -60 })).play;
		const posD = [D[0] + 2.5, D[1] + 0.5, Z];
		await db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc', energy_used = 0 WHERE id = $4`, [...posB, id]);
		await db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc', energy_used = 0 WHERE id = $4`, [...posD, oid]);
		const r1 = await call('dolmen_del', { x: B[0], y: B[1], z: Z, play, pos: posB, dry: 1 });
		const r2 = await call2('dolmen_del', { x: D[0], y: D[1], z: Z, play: play2, pos: posD, dry: 1 });
		ok(r1.ok && r2.ok, '1er Maj + clic des deux joueurs : chacun voit un doublon', [r1, r2]);
		const [s1, s2] = await Promise.all([
			call('dolmen_del', { x: B[0], y: B[1], z: Z, play, pos: posB }),
			call2('dolmen_del', { x: D[0], y: D[1], z: Z, play: play2, pos: posD }),
		]);
		const left = [await block(B[0], B[1], Z), await block(D[0], D[1], Z)].filter(b => b === 56).length;
		ok([s1, s2].filter(r => r.ok).length === 1 && left === 1, '2e Maj + clic en même temps : un seul supprimé, un Dolmen reste', [s1, s2]);
	}

	// mégakube de Fragments de Dolmen (55) : refusé dans une zone publique (Le Marais Rose, -25, 11), accepté ailleurs
	const mkAt = async (ox, oy) => {
		for (let i = 0; i < 27; i++) { const c = [ox + i % 3, oy + Math.trunc(i / 3) % 3, Z + Math.trunc(i / 9)]; cells.push(c); await put(...c, 55, id); }
		for (let k = 0; k < 3; k++) cells.push([ox + 1, oy + 1, Z + k]);
		const p = [ox + 4.5, oy + 1.5, Z];
		await db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc', mk_day = 0 WHERE id = $4`, [...p, id]);
		return call('mk', { x: ox, y: oy, z: Z, id: 55, play, pos: p });
	};
	const PX = -25 * 32 + 10, PY = 11 * 32 + 10;
	r = await mkAt(PX, PY);
	ok(/zone publique/.test(r.error || ''), 'Dolmen fabriqué dans une zone publique : refusé', r);
	ok((await block(PX, PY, Z)) === 55 && (await block(PX + 1, PY + 1, Z + 1)) === 55, 'zone publique : les 27 kubes restent');
	r = await mkAt(X0 + 64 + 10, Y0 + 10);
	ok(r.ok && (await block(X0 + 64 + 11, Y0 + 11, Z + 2)) === 56, 'Dolmen fabriqué hors zone publique : accepté', r);
} finally {
	for (const c of cells) {
		const a = addr(...c);
		await db.query('DELETE FROM world_edits WHERE gx = $1 AND gy = $2 AND addr = $3', a);
		await db.query('DELETE FROM edit_log WHERE gx = $1 AND gy = $2 AND addr = $3', a);
	}
	await db.query('DELETE FROM rentals WHERE zx = $1 AND zy = $2', [ZX, ZY]);
	await db.query('DELETE FROM dolmen_touched WHERE player_id = ANY($1)', [[id, oid]]);
	await db.query('DELETE FROM wallet_history WHERE player_id = ANY($1)', [[id, oid]]).catch(() => { });
	await db.query('DELETE FROM players WHERE id = ANY($1)', [[id, oid]]);
	await db.end();
}
console.log(fails ? `${fails} essai(s) raté(s)` : 'Tout est bon.');
process.exit(fails ? 1 : 0);
