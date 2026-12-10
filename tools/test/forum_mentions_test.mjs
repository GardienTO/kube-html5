// Essai de la complétion des pseudos (player_search) et des @mentions du forum (notification « mention »).
// Serveur SANS Eternaltwin (inscription par mot de passe), base de TEST.
// usage : node tools/test/forum_mentions_test.mjs [http://localhost:8081/kube/api/]
import pg from 'pg';
const URL = process.argv[2] || 'http://localhost:8081/kube/api/';
class Client {
	constructor() { this.cookie = ''; }
	async call(action, body = {}) {
		const r = await fetch(URL + action, { method: 'POST', headers: { 'X-Kube': '1', 'Content-Type': 'application/json', Cookie: this.cookie }, body: JSON.stringify(body) });
		for (const c of r.headers.getSetCookie()) this.cookie = (this.cookie ? this.cookie + '; ' : '') + c.split(';')[0];
		const j = await r.json();
		if (r.status >= 500) throw new Error(`${action} : ${r.status} ${JSON.stringify(j)}`);
		return j;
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
	return c;
}
const a = await account('Auteur'), b = await account('Bruno'), c = await account('Carla');
await db.query("UPDATE players SET created_at = created_at - INTERVAL '2 hours'");

// complétion
let r = await a.call('player_search', { q: 'bru' });
ok(r.pseudos.includes(b.pseudo), 'player_search : « bru » trouve Bruno', r);
r = await a.call('player_search', { q: a.pseudo });
ok(!r.pseudos.includes(a.pseudo), 'player_search : pas soi-même', r);
r = await a.call('player_search', { q: '%' });
ok(r.pseudos.length === 0, 'player_search : « % » ne sert pas de joker', r);
r = await new Client().call('player_search', { q: 'bru' });
ok(!!r.error, 'player_search : il faut un compte', r);

// mention
const id = (await a.call('forum_new', { title: 'Mentions ' + tag, text: `Salut @${b.pseudo.toLowerCase()}, et @inconnu${tag} ! mail@${c.pseudo}` })).id;
r = await b.call('notifs');
const n = r.list.find(x => x.kind === 'mention');
ok(n && n.thread === id && n.actors[0] === a.pseudo && n.unread, 'Bruno reçoit la mention', r.list);
ok(!(await c.call('notifs')).list.some(x => x.kind === 'mention'), 'pas de mention dans une adresse (mail@Carla)');
ok(!(await a.call('notifs')).list.some(x => x.kind === 'mention'), 'l\'auteur n\'est pas prévenu');
r = await b.call('forum_thread', { id });
ok(r.mentions[b.pseudo.toLowerCase()] === b.pseudo && !(`inconnu${tag}` in r.mentions), 'mentions : seulement les joueurs qui existent', r.mentions);
ok(!(await b.call('notifs')).list.find(x => x.kind === 'mention').unread, 'sujet ouvert : mention lue');
const post = r.posts[0].id;
// modifier en ajoutant Carla : Carla prévenue, Bruno pas une deuxième fois
await a.call('forum_edit', { id: post, text: `Salut @${b.pseudo} et @${c.pseudo}` });
ok((await c.call('notifs')).list.some(x => x.kind === 'mention' && x.post === post), 'ajoutée en modifiant : Carla prévenue');
ok((await b.call('notifs')).list.filter(x => x.kind === 'mention').length === 1, 'Bruno : toujours une seule mention');
// bloqué : pas de mention
await c.call('msg_blocks', { pseudo: a.pseudo, on: 1 });
await wait(16000);   // limite d'écriture du forum
await a.call('forum_reply', { id, text: `Re @${c.pseudo}` });
ok((await c.call('notifs')).list.filter(x => x.kind === 'mention').length === 1, 'Carla a bloqué l\'auteur : pas de nouvelle mention');


await db.end();
console.log(fails ? `${fails} échec(s)` : 'Tout est bon.');
process.exit(fails ? 1 : 0);
