// Essai : annulation (touche U) du dernier kube posé / pris.
// - de près : acceptée (le kube revient dans le sac, l'énergie est rendue) ;
// - de loin (plus de UNDO_REACH kubes au sol) : refusée et notée, de même avec une position mensongère près du kube ;
// - au-dessus du kube (ascenseur, ressort) mais près au sol : acceptée, comme dans le jeu ;
// - Coffre posé puis ouvert dans la minute : l'ouverture n'est pas une annulation, et le kube sorti du Coffre se prend ensuite
//   normalement (avant : pris pour une annulation de la pose du Coffre, et refusé) ;
// - case changée par un autre joueur après la pose : U refusé, puis le clic suivant est une action normale ;
// - mégakube fait avec le 27e kube posé au milieu : le kube obtenu se prend aussitôt (avant : refusé, comme le Coffre).
// Base de TEST, serveur local (connexion de test dev/login : crée un joueur normal et des kubes loin de tout, puis les efface).
// usage (Docker) : docker compose exec app node tools/test/annulation_test.mjs [http://localhost:8080/kube/]
import pg from 'pg';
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
const cell = async (x, y, z) => (await db.query('SELECT block FROM world_edits WHERE gx = $1 AND gy = $2 AND addr = $3', addr(x, y, z))).rows[0]?.block ?? null;
const pseudo = 'Annul' + Math.random().toString(36).slice(2, 7);
{
	const r = await fetch(SITE + 'dev/login?pseudo=' + pseudo, { redirect: 'manual' });
	for (const c of r.headers.getSetCookie()) cookie = (cookie ? cookie + '; ' : '') + c.split(';')[0];
}
const id = (await db.query('SELECT id FROM players WHERE pseudo = $1', [pseudo])).rows[0].id;
const me = async () => (await db.query('SELECT energy_used, chests_day, inv FROM players WHERE id = $1', [id])).rows[0];
const inv = async k => +(JSON.parse((await me()).inv || '{}')[k] ?? 0);
const notes = async () => +(await db.query(`SELECT COUNT(*) n FROM cheat_log WHERE player_id = $1 AND kind = 'portee'`, [id])).rows[0].n;
const X = 310 * 32 + 10, Y = 310 * 32 + 10, G = 20;   // loin de tout : un kube au sol (G), la case essayée juste au-dessus (G + 1)
const K = [X + 1, Y, G + 1];   // case essayée
const KB = 10, CHEST = 73;     // un kube ordinaire, le Coffre
const OTHER = 12;              // kube mis par « un autre joueur »
const MKC = [];                // les 27 cases du mégakube (essai du mégakube)
for (let i = 0; i < 27; i++) MKC.push([X + 3 + i % 3, Y - 1 + Math.trunc(i / 3) % 3, G + 1 + Math.trunc(i / 9)]);
const at = (x, y, z) => db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc' WHERE id = $4`, [x, y, z, id]);
const NEAR = [X + 0.5, Y + 0.5, G + 1];
const edit = (b, old, pos, chest = 0) => call('set', { play, edits: [[...K, b, old, chest, ...pos]] });
let play;
try {
	await put(X + 1, Y, G, 3); await put(...K, 0);
	await db.query(`UPDATE players SET inv = $1 WHERE id = $2`, [JSON.stringify({ [KB]: 5, [CHEST]: 2 }), id]);
	play = (await call('play', { tz: -60 })).play;
	ok(!!play, 'partie ouverte');
	await db.query(`UPDATE players SET inv = $1 WHERE id = $2`, [JSON.stringify({ [KB]: 5, [CHEST]: 2 }), id]);

	// ---- de près
	await at(...NEAR);
	let r = await edit(KB, 0, NEAR);
	ok(!r.refused?.length && await cell(...K) === KB, 'kube posé de près', r.refused);
	const e0 = (await me()).energy_used;
	r = await edit(0, KB, NEAR);
	ok(!r.refused?.length && await cell(...K) === 0, 'annulation de près : acceptée', r.refused);
	ok(await inv(KB) === 5 && (await me()).energy_used === e0 - 1, 'le kube revient dans le sac, l\'énergie est rendue', { inv: await inv(KB), energie: [e0, (await me()).energy_used] });

	// ---- de loin : 30 kubes au sol
	r = await edit(KB, 0, NEAR);
	ok(!r.refused?.length && await cell(...K) === KB, 'kube reposé de près', r.refused);
	const FAR = [X + 30.5, Y + 0.5, G + 1];
	await at(...FAR);
	const n0 = await notes();
	r = await edit(0, KB, FAR);
	ok(r.refused?.[0]?.[3] === 'portee' && await cell(...K) === KB, 'annulation à 30 kubes : refusée (portée), le kube reste', r.refused);
	ok(await notes() > n0, 'annulation à 30 kubes : notée', await notes() - n0);
	await at(...FAR);
	r = await edit(0, KB, [X + 1.5, Y + 0.5, G + 1]);
	ok(r.refused?.[0]?.[3] === 'portee' && await cell(...K) === KB, 'à 30 kubes, en annonçant une position près du kube : refusée', r.refused);
	ok(await inv(KB) === 4, 'le kube n\'est pas revenu dans le sac', await inv(KB));
	// à 9 kubes au sol (au-delà des 8 du jeu et de la marge) : refusée, sans note (pas assez loin pour être sûr d'une triche)
	const n1 = await notes();
	await at(X + 10.5, Y + 0.5, G + 1);
	r = await edit(0, KB, [X + 10.5, Y + 0.5, G + 1]);
	ok(r.refused?.[0]?.[3] === 'portee' && await cell(...K) === KB, 'annulation à 9 kubes : refusée', r.refused);
	ok(await notes() === n1, 'annulation à 9 kubes : pas notée', await notes() - n1);
	// revenu près : l'annulation est toujours possible (moins d'une minute)
	await at(...NEAR);
	r = await edit(0, KB, NEAR);
	ok(!r.refused?.length && await cell(...K) === 0 && await inv(KB) === 5, 'revenu près du kube : annulation acceptée', r.refused);

	// ---- au-dessus (ascenseur) : 12 kubes plus haut, à 4 kubes au sol
	await at(...NEAR);
	r = await edit(KB, 0, NEAR);
	const UP = [X + 4.5, Y + 0.5, G + 13];
	await at(...UP);
	r = await edit(0, KB, UP);
	ok(!r.refused?.length && await cell(...K) === 0, 'annulation 12 kubes plus haut, à 4 kubes au sol : acceptée', r.refused);
	// à 8 kubes au sol, la limite du jeu : acceptée
	await at(...NEAR);
	r = await edit(KB, 0, NEAR);
	await at(X + 9.5, Y + 0.5, G + 1);
	r = await edit(0, KB, [X + 9.5, Y + 0.5, G + 1]);
	ok(!r.refused?.length && await cell(...K) === 0, 'annulation à 8 kubes au sol (limite du jeu) : acceptée', r.refused);

	// ---- Coffre posé puis ouvert dans la minute
	await at(...NEAR);
	const ch0 = await inv(CHEST);
	r = await edit(CHEST, 0, NEAR);
	ok(!r.refused?.length && await cell(...K) === CHEST, 'Coffre posé', r.refused);
	const m0 = await me();
	r = await edit(CHEST, CHEST, NEAR, 1);
	const loot = r.loot?.[0]?.[3];
	ok(!r.refused?.length && !!loot && await cell(...K) === loot, 'Coffre ouvert : un kube en sort', { refused: r.refused, loot: r.loot });
	const m1 = await me();
	ok(await inv(CHEST) === ch0 - 1 && m1.energy_used === m0.energy_used && m1.chests_day === m0.chests_day + 1,
		'ouverture : pas une annulation (Coffre pas rendu, énergie inchangée, Coffre compté)', { coffres: await inv(CHEST), energie: [m0.energy_used, m1.energy_used], jour: [m0.chests_day, m1.chests_day] });
	const l0 = await inv(loot);
	r = await edit(0, loot, NEAR);
	ok(!r.refused?.length && await cell(...K) === 0 && await inv(loot) === l0 + 1, 'kube sorti du Coffre pris aussitôt : accepté (pas une annulation)', { refused: r.refused, inv: [l0, await inv(loot)] });
	ok((await me()).energy_used === m1.energy_used + 1, 'cette prise compte une action', [m1.energy_used, (await me()).energy_used]);
	// et U ne défait plus rien ici : la dernière action est cette prise ; la défaire remet le kube sorti du Coffre, pas un Coffre
	r = await edit(loot, 0, NEAR);
	ok(!r.refused?.length && await cell(...K) === loot && await inv(CHEST) === ch0 - 1, 'U après cette prise : le kube du Coffre revient, pas le Coffre', r.refused);

	// ---- case changée par un autre joueur après la pose : U refusé, puis le clic suivant est une action normale
	await put(...K, 0);
	await at(...NEAR);
	r = await edit(KB, 0, NEAR);
	ok(!r.refused?.length && await cell(...K) === KB, 'kube posé (autre joueur ensuite)', r.refused);
	await put(...K, OTHER);   // un autre joueur a pris ce kube et en a mis un autre
	r = await edit(0, KB, NEAR);
	ok(r.refused?.[0]?.[3] === 'annulation' && await cell(...K) === OTHER, 'U alors que la case a changé : refusé (annulation)', r.refused);
	const o0 = await inv(OTHER);
	r = await edit(0, OTHER, NEAR);
	ok(!r.refused?.length && await cell(...K) === 0 && await inv(OTHER) === o0 + 1, 'prise juste après : acceptée (plus prise pour une annulation)', { refused: r.refused, inv: [o0, await inv(OTHER)] });

	// ---- mégakube : 27 kubes Or (69) -> 3 Médailles (68) dans la colonne du milieu ; le 27e posé en bas au milieu
	const MK = [X + 3, Y - 1, G + 1], LAST = [X + 4, Y, G + 1];
	for (const c of MKC) if (c.join() !== LAST.join()) await put(...c, 69);
	await put(...LAST, 0);
	{
		const v = JSON.parse((await me()).inv || '{}');
		v[69] = (v[69] ?? 0) + 1;
		await db.query('UPDATE players SET inv = $1 WHERE id = $2', [JSON.stringify(v), id]);
	}
	await at(...NEAR);
	r = await call('set', { play, edits: [[...LAST, 69, 0, 0, ...NEAR]] });
	ok(!r.refused?.length && await cell(...LAST) === 69, '27e kube Or posé', r.refused);
	r = await call('mk', { play, x: MK[0], y: MK[1], z: MK[2], id: 69, pos: NEAR });
	ok(r.ok && await cell(...LAST) === 68, 'mégakube fait : une Médaille là où était posé le 27e kube', { r, case: await cell(...LAST) });
	const md0 = await inv(68);
	r = await call('set', { play, edits: [[...LAST, 0, 68, 0, ...NEAR]] });
	ok(!r.refused?.length && await cell(...LAST) === 0 && await inv(68) === md0 + 1, 'Médaille prise aussitôt : acceptée (pas une annulation du 27e kube)', { refused: r.refused, inv: [md0, await inv(68)] });
} finally {
	for (const [x, y, z] of [[X + 1, Y, G], K, ...MKC]) await db.query('DELETE FROM world_edits WHERE gx = $1 AND gy = $2 AND addr = $3', addr(x, y, z));
	await db.query('DELETE FROM cheat_log WHERE player_id = $1', [id]);
	await db.query('DELETE FROM players WHERE id = $1', [id]).catch(e => console.log('compte non effacé :', e.message));
	await db.end();
}
console.log(fails ? `${fails} RATÉ(S)` : 'Tout est bon.');
process.exit(fails ? 1 : 0);
