// Essai : jetons d'accès personnels (server/core/pat.mjs, controllers/pat.mjs). Création depuis le site (cookie), jeu par le jeton
// (Authorization: Bearer) : API, temps réel (rt_token + WebSocket), partie ouverte ailleurs, bannissement, révocation, jeton faux,
// limite des essais ratés.
// Base de TEST : crée un compte (session de site écrite directement en base, sans Eternaltwin), puis l'efface.
// usage (Docker) : docker compose exec app node tools/test/pat_test.mjs [http://localhost:8080/kube/]
import crypto from 'node:crypto';
import pg from 'pg';
const SITE = (process.argv[2] || 'http://localhost:8080/kube/').replace(/\/?$/, '/');
const db = new pg.Client({ connectionString: process.env.KUBE_DB_URL });
await db.connect();
let fails = 0;
const ok = (cond, what, extra) => { console.log((cond ? 'OK   ' : 'RATÉ ') + what + (extra === undefined ? '' : ' -> ' + JSON.stringify(extra).slice(0, 200))); if (!cond) fails++; };
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
async function call(a, b = {}, { cookie, bearer, ip } = {}) {
	const h = { 'X-Kube': '1', 'Content-Type': 'application/json' };
	if (cookie) h.Cookie = 'KUBESESS=' + cookie;
	if (bearer) h.Authorization = 'Bearer ' + bearer;
	if (ip) h['X-Forwarded-For'] = ip;
	const r = await fetch(SITE + 'api/' + a, { method: 'POST', headers: h, body: JSON.stringify(b) });
	const j = await r.json().catch(() => ({}));
	return { status: r.status, ...j };
}

const pseudo = 'Pat' + Math.random().toString(36).slice(2, 7);
const id = (await db.query("INSERT INTO players (pseudo, pass_hash, items) VALUES ($1, '!', '{\"bag\":0,\"camera\":0}') RETURNING id", [pseudo])).rows[0].id;
const cookie = crypto.randomBytes(32).toString('base64url');
await db.query("INSERT INTO sessions (id, data, expires) VALUES ($1, $2, now() + interval '1 day')", [sha(cookie), JSON.stringify({ pid: id, sv: 0 })]);
const site = { cookie };
let ws = null;
try {
	// --- création depuis le site
	let r = await call('pat_list', {}, site);
	ok(r.status === 200 && Array.isArray(r.tokens) && r.tokens.length === 0, 'liste vide au départ', r);
	r = await call('pat_create', { name: 'Téléphone de test' }, site);
	const tok = r.token;
	ok(r.ok && /^kube_pat_[A-Za-z0-9_-]{43}$/.test(tok) && r.tokens.length === 1 && r.tokens[0].name === 'Téléphone de test', 'jeton créé, montré une fois', r);
	const row = (await db.query('SELECT * FROM api_tokens WHERE player_id = $1', [id])).rows[0];
	ok(row.hash === sha(tok) && !JSON.stringify(row).includes(tok), 'seule l\'empreinte est en base');
	r = await call('pat_list', {}, site);
	ok(r.tokens.length === 1 && !('token' in r.tokens[0]) && !('hash' in r.tokens[0]), 'liste sans le jeton ni son empreinte', r);

	// --- jeu par le jeton
	const app = { bearer: tok };
	r = await call('me', {}, app);
	ok(r.logged && r.player.id === id, 'me avec le jeton', { logged: r.logged, id: r.player?.id });
	ok((await db.query('SELECT last_used_at FROM api_tokens WHERE id = $1', [row.id])).rows[0].last_used_at !== null, 'dernière utilisation notée');
	const p = await call('play', { tz: -60 }, app);
	ok(p.ok && typeof p.play === 'string' && typeof p.rt === 'string', 'play avec le jeton', { play: p.play, rt: !!p.rt });
	r = await call('poll', { rev: 0, play: p.play, pos: [100.5, 100.5, 20, 0] }, app);
	ok(r.status === 200 && Array.isArray(r.players), 'poll avec le jeton', r);
	r = await call('rt_token', { play: p.play }, app);
	ok(typeof r.rt === 'string', 'rt_token avec le jeton', r);
	ws = new WebSocket(SITE.replace(/^http/, 'ws') + 'ws');
	await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
	const welcome = new Promise(res => { ws.onmessage = e => res(JSON.parse(e.data)); });
	ws.send(JSON.stringify({ t: 'hello', token: r.rt }));
	const w = await Promise.race([welcome, new Promise(res => setTimeout(() => res(null), 3000))]);
	ok(w && w.t === 'welcome' && w.id === id, 'WebSocket : welcome', w);
	ws.close(); ws = null;

	// --- un jeton ne gère pas les jetons, ni l'administration
	r = await call('pat_create', { name: 'x' }, app);
	ok(r.status === 403 && r.code === 'site_only', 'pas de création de jeton par un jeton', r);
	r = await call('pat_list', {}, app);
	ok(r.status === 403 && r.code === 'site_only', 'pas de liste par un jeton', r);
	await db.query('UPDATE players SET is_admin = 1 WHERE id = $1', [id]);
	r = await call('admin_stats', {}, app);
	ok(r.status === 403 && r.code === 'site_only', 'pas d\'administration par un jeton', r);
	r = await call('me', {}, app);
	ok(r.status === 403 && r.code === 'site_only', 'compte devenu admin : son jeton est refusé partout', r);
	r = await call('pat_create', { name: 'admin' }, site);
	ok(r.status === 403 && r.code === 'admin', 'un admin ne crée pas de jeton', r);
	r = await call('pat_list', {}, site);
	ok(r.admin === true, 'pat_list dit au site que c\'est un admin (section cachée)', r);
	await db.query('UPDATE players SET is_admin = 0 WHERE id = $1', [id]);
	r = await call('me', {}, app);
	ok(r.logged === true, 'redevenu joueur : le jeton remarche', r.logged);

	// --- partie ouverte ailleurs (le site rouvre le jeu) : l'ancienne partie du jeton est arrêtée
	const p2 = await call('play', { tz: -60 }, site);
	r = await call('poll', { rev: 0, play: p.play, pos: [100.5, 100.5, 20, 0] }, app);
	ok(r.status === 409 && r.code === 'other_game', 'other_game avec le jeton', r);
	ok(p2.play !== p.play, 'nouvelle partie du site');

	// --- changement de mot de passe (sess_ver) : le jeton continue ; bannissement : refusé
	await db.query('UPDATE players SET sess_ver = sess_ver + 1 WHERE id = $1', [id]);
	r = await call('me', {}, app);
	ok(r.logged === true, 'jeton toujours valable après un changement de mot de passe', r.logged);
	await db.query('UPDATE players SET banned = 1 WHERE id = $1', [id]);
	r = await call('play', {}, app);
	ok(r.status === 401, 'compte banni : refusé', r);
	await db.query('UPDATE players SET banned = 0 WHERE id = $1', [id]);

	// --- révocation
	await db.query('UPDATE players SET sess_ver = 0 WHERE id = $1', [id]);
	r = await call('pat_revoke', { id: row.id }, site);
	ok(r.ok && r.tokens.length === 0, 'révoqué depuis le site', r);
	r = await call('me', {}, app);
	ok(r.status === 401 && r.code === 'bad_token', 'jeton révoqué : 401 bad_token', r);

	// --- jetons faux, puis limite des essais
	r = await call('me', {}, { bearer: 'kube_pat_' + 'A'.repeat(43) });
	ok(r.status === 401 && r.code === 'bad_token', 'jeton inconnu : 401', r);
	r = await call('me', {}, { bearer: 'n_importe_quoi' });
	ok(r.status === 401 && r.code === 'bad_token', 'jeton mal formé : 401', r);
	let last = null;
	for (let i = 0; i < 12; i++) last = await call('me', {}, { bearer: 'kube_pat_' + 'B'.repeat(43) });
	ok(last.status === 429 && last.code === 'too_many', 'trop d\'essais ratés : 429', last);
	// un bon jeton, depuis la même adresse IP, passe quand même
	const tok2 = (await call('pat_create', { name: 'Après les essais' }, site)).token;
	r = await call('me', {}, { bearer: tok2 });
	ok(r.logged === true && r.player.id === id, 'bon jeton accepté malgré la limite des essais ratés', { status: r.status, logged: r.logged });
} finally {
	if (ws) ws.close();
	await db.query("DELETE FROM login_fails WHERE pseudo = '#pat'");
	await db.query('DELETE FROM api_tokens WHERE player_id = $1', [id]);
	await db.query('DELETE FROM sessions WHERE id = $1', [sha(cookie)]);
	await db.query('DELETE FROM wallet_history WHERE player_id = $1', [id]);
	await db.query('DELETE FROM players WHERE id = $1', [id]);
	await db.end();
}
console.log(fails ? `${fails} essai(s) raté(s)` : 'Tout est bon.');
process.exit(fails ? 1 : 0);
