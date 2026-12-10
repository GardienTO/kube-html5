// Essai des notifications (server/game/notifs.mjs) avec trois comptes : j'aime regroupés, commentaires, « aussi commenté »,
// lecture, réglages, photo dans les plus aimées. Serveur SANS Eternaltwin (inscription par mot de passe), base de TEST.
// usage : node tools/test/notifs_test.mjs [http://localhost:8081/kube/api/]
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
const tag = Math.random().toString(36).slice(2, 7);
async function account(name) {
	const c = new Client();
	const r = await c.call('register', { pseudo: `${name}_${tag}`, pass: 'motdepasse123' });
	if (r.error) throw new Error('register : ' + r.error);
	c.pseudo = `${name}_${tag}`;
	return c;
}
await (async () => { const pg = (await import('pg')).default, x = new pg.Client({ connectionString: process.env.KUBE_DB_URL }); await x.connect(); await x.query("UPDATE players SET created_at = created_at - INTERVAL '2 hours'"); await x.end(); })();   // base de test : limite d'inscriptions
const a = await account('auteur'), b = await account('fan'), c = await account('fan2');
const me0 = await a.call('me');
ok(me0.nf && me0.nf.n === 0, 'me renvoie nf (0 au départ)', me0.nf);

// photo de a, posée directement dans la base (pas d'Appareil photo à acheter)
import pg from 'pg';
const db = new pg.Client({ connectionString: process.env.KUBE_DB_URL });
await db.connect();
const aid = (await db.query('SELECT id FROM players WHERE pseudo = $1', [a.pseudo])).rows[0].id;
const pid = (await db.query("INSERT INTO photos (player_id, w, h, zx, zy, title) VALUES ($1, 1, 1, 0, 0, 'Le phare') RETURNING id", [aid])).rows[0].id;
await db.end();
console.log('photo', pid);

let r = await b.call('photo_like', { id: pid });
ok(!r.error, 'b aime la photo', r);
r = await c.call('photo_like', { id: pid });
ok(!r.error, 'c aime la photo', r);
let n = await a.call('notifs');
ok(n.list.length === 1 && n.list[0].kind === 'like' && n.list[0].actors.length === 2, 'deux j\'aime regroupés en une ligne', n.list);
ok(n.unread === 1, '1 non lue', n.unread);

r = await c.call('photo_like', { id: pid });   // c n'aime plus
n = await a.call('notifs');
ok(n.list[0].actors.length === 1, 'ne plus aimer retire la notification', n.list[0]);

r = await b.call('photo_comment', { id: pid, text: 'Superbe photo !' });
ok(!r.error, 'b commente', r);
r = await c.call('photo_comment', { id: pid, text: 'Moi aussi j\'aime' });
n = await a.call('notifs');
ok(n.list.filter(i => i.kind === 'comment').length === 2, 'a : deux commentaires', n.list.map(i => i.kind));
let nb = await b.call('notifs');
ok(nb.list.length === 0, 'b : « aussi commenté » décoché par défaut -> rien', nb.list);
r = await b.call('notif_prefs', { prefs: { follow: 1 } });
ok(r.prefs.follow === 1 && r.nf.n === 1, 'b coche « aussi commenté » -> 1', r);
nb = await b.call('notifs');
ok(nb.list[0]?.kind === 'follow' && nb.list[0].text === 'Moi aussi j\'aime', 'b : texte du commentaire de c', nb.list[0]);

// commentaire effacé -> notification partie
const cid = (await c.call('photo_get', { id: pid })).photo.comments.find(x => x.text.startsWith('Moi')).id;
await c.call('photo_uncomment', { id: pid, comment: cid });
nb = await b.call('notifs');
ok(nb.list.length === 0, 'commentaire effacé : notification partie', nb.list);

// poll avec nf
const p = await a.call('poll', { zones: [], nf: 1 });
ok(p.nf && typeof p.nf.n === 'number', 'poll renvoie nf', p.nf ?? p);

// lire une ligne, puis tout
n = await a.call('notifs');
const first = n.list[0];
r = await a.call('notif_read', { ids: first.ids });
ok(r.nf.n === n.unread - 1, 'notif_read d\'une ligne', [r.nf.n, n.unread]);
r = await a.call('notif_read', { all: 1 });
ok(r.nf.n === 0, 'tout marquer comme lu', r.nf);
// photo ouverte : lues (nouveau j'aime puis photo_get)
await c.call('photo_like', { id: pid });
ok((await a.call('notif_read', { ids: [] })).nf.n === 1, 'nouveau j\'aime : 1');
await a.call('photo_get', { id: pid });
ok((await a.call('notif_read', { ids: [] })).nf.n === 0, 'photo ouverte : lue');

// réglages : like décoché -> plus montré
r = await a.call('notif_prefs', { prefs: { like: 0 } });
n = await a.call('notifs');
ok(!n.list.some(i => i.kind === 'like'), 'like décoché : caché', n.list.map(i => i.kind));
await a.call('notif_prefs', { prefs: { like: 1 } });

// trois j'aime -> photo dans les plus aimées
await b.call('photo_like', { id: pid });   // b ne l'aimait plus ? (b aimait : ceci retire) -> on remet
const liked = (await a.call('photo_get', { id: pid })).photo.likes;
if (!liked.includes(b.pseudo)) await b.call('photo_like', { id: pid });
const d = await account('fan3');
await d.call('photo_like', { id: pid });
n = await a.call('notifs');
ok(n.list.some(i => i.kind === 'top'), 'photo dans les plus aimées de la semaine', n.list.map(i => i.kind));

// visiteur : pas d'accès
const g = new Client();
r = await g.call('notifs');
ok(!!r.error, 'sans compte : refusé', r);

if (process.env.SHOW_COOKIE) console.log('COOKIE', a.cookie, a.pseudo);
console.log(fails ? `${fails} échec(s)` : 'Tout est bon.');
process.exit(fails ? 1 : 0);
