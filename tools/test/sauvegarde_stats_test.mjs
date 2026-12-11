// Essai : statistique « Eau Vitale bue » (waters, récompenses « Buveur ») comptée par le serveur seulement.
// Avant : la sauvegarde gardait la valeur envoyée par le jeu ; waters = 10000 payait les trois récompenses (1 500 jetons) d'un coup.
// Base de TEST, serveur local (connexion de test dev/login : crée un joueur normal, puis l'efface).
// usage (Docker) : docker compose exec app node tools/test/sauvegarde_stats_test.mjs [http://localhost:8080/kube/]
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
const pseudo = 'Eau' + Math.random().toString(36).slice(2, 7);
{
	const r = await fetch(SITE + 'dev/login?pseudo=' + pseudo, { redirect: 'manual' });
	for (const c of r.headers.getSetCookie()) cookie = (cookie ? cookie + '; ' : '') + c.split(';')[0];
}
const id = (await db.query('SELECT id FROM players WHERE pseudo = $1', [pseudo])).rows[0].id;
const tok = async () => +(await db.query('SELECT tokens FROM players WHERE id = $1', [id])).rows[0].tokens;
const waters = async () => +((await db.query("SELECT state::json->'stats'->>'waters' AS w FROM players WHERE id = $1", [id])).rows[0].w ?? 0);
try {
	const play = (await call('play', { tz: -60 })).play;
	ok(!!play, 'partie ouverte');
	const t0 = await tok();
	let r = await call('save', { play, state: { stats: { waters: 10000 } } });
	ok(!r.error && !(r.rewards ?? []).length && await tok() === t0, 'sauvegarde avec waters = 10000 : aucune récompense, jetons inchangés', { rewards: r.rewards, error: r.error, jetons: [t0, await tok()] });
	ok(await waters() === 0, 'waters gardé à 0 (rien bu)', await waters());

	// une vraie Eau Vitale achetée : comptée par la boutique, et gardée par la sauvegarde suivante
	await db.query('UPDATE players SET tokens = tokens + 1000, energy_used = 1000 WHERE id = $1', [id]);
	r = await call('buy', { id: 'water', level: 0, name: 'Eau Vitale' });
	ok(!r.error && await waters() === 1, 'Eau Vitale achetée : waters = 1', { error: r.error, waters: await waters() });
	r = await call('save', { play, state: { stats: { waters: 1 } } });
	ok(!r.error && await waters() === 1, 'sauvegarde du jeu (waters = 1) : gardé à 1', await waters());
	r = await call('save', { play, state: { stats: { waters: 0 } } });
	ok(!r.error && await waters() === 1, 'sauvegarde en retard (waters = 0) : toujours 1', await waters());
	r = await call('save', { play, state: { stats: { waters: 500 } } });
	ok(!r.error && await waters() === 1, 'sauvegarde avec waters = 500 : toujours 1', await waters());
} finally {
	await db.query('DELETE FROM wallet_history WHERE player_id = $1', [id]).catch(() => {});
	await db.query('DELETE FROM players WHERE id = $1', [id]).catch(e => console.log('compte non effacé :', e.message));
	await db.end();
}
console.log(fails ? `${fails} RATÉ(S)` : 'Tout est bon.');
process.exit(fails ? 1 : 0);
