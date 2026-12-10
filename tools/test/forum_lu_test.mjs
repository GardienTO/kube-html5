// Essai des sujets lus du forum (server/controllers/forum.mjs) : au départ rien de nouveau, un nouveau sujet et une réponse
// apparaissent non lus, ouvrir le sujet le marque lu (readUpTo), ses propres messages ne comptent pas, « tout marquer comme lu ».
// Serveur SANS Eternaltwin (inscription par mot de passe), base de TEST.
// usage : node tools/test/forum_lu_test.mjs [http://localhost:8081/kube/api/]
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
await db.end();
async function account(name) {
	const c = new Client();
	const r = await c.call('register', { pseudo: `${name}_${tag}`, pass: 'motdepasse123' });
	if (r.error) throw new Error('register : ' + r.error);
	return c;
}
const a = await account('posteur'), b = await account('lecteur');
let r = await b.call('forum_list');
ok(r.threads.every(t => t.unread === 0), 'au départ : rien de nouveau', r.threads.filter(t => t.unread));
const id = (await a.call('forum_new', { title: 'Sujet ' + tag, text: 'Premier message' })).id;
r = await b.call('forum_list');
ok(r.threads.find(t => t.id === id)?.unread === 1, 'nouveau sujet : 1 nouveau pour b');
ok((await a.call('forum_list')).threads.find(t => t.id === id)?.unread === 0, 'pas nouveau pour son auteur');
r = await b.call('forum_thread', { id });
ok(r.thread.readUpTo < r.posts[0].id, 'readUpTo : le premier message est nouveau', r.thread);
ok((await b.call('forum_list')).threads.find(t => t.id === id).unread === 0, 'ouvert : lu');
await wait(16000);   // limite d'écriture du forum
await a.call('forum_reply', { id, text: 'Deuxième' });
await wait(16000);
await a.call('forum_reply', { id, text: 'Troisième' });
ok((await b.call('forum_list')).threads.find(t => t.id === id).unread === 2, 'deux réponses : 2 nouveaux');
r = await b.call('forum_thread', { id });
ok(r.posts.filter(p => p.id > r.thread.readUpTo).length === 2, 'les deux réponses sont après readUpTo');
await wait(16000);
await a.call('forum_reply', { id, text: 'Quatrième' });
r = await b.call('forum_read_all');
ok(r.threads.every(t => t.unread === 0), 'tout marquer comme lu', r.threads.filter(t => t.unread));
r = await new Client().call('forum_list');
ok(r.threads.every(t => t.unread === undefined), 'visiteur : pas de suivi');
console.log(fails ? `${fails} échec(s)` : 'Tout est bon.');
process.exit(fails ? 1 : 0);
