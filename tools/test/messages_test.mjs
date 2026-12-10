// Essai de la messagerie (server/controllers/messages.mjs) avec quatre comptes : discussion à plusieurs, lu / non lu, réponse,
// suppression, blocage, signalement et lecture par un admin, message de l'administration et réponse, limites.
// Serveur SANS Eternaltwin (inscription par mot de passe), base de TEST.
// usage : node tools/test/messages_test.mjs [http://localhost:8081/kube/api/]
import pg from 'pg';
const URL = process.argv[2] || 'http://localhost:8081/kube/api/';
class Client {
	constructor() { this.cookie = ''; }
	async call(action, body = {}) {
		const r = await fetch(URL + action, { method: 'POST', headers: { 'X-Kube': '1', 'Content-Type': 'application/json', Cookie: this.cookie }, body: JSON.stringify(body) });
		for (const c of r.headers.getSetCookie()) this.cookie = (this.cookie ? this.cookie + '; ' : '') + c.split(';')[0];
		const j = await r.json();
		j.status = r.status;
		if (r.status >= 500) throw new Error(`${action} : ${r.status} ${JSON.stringify(j)}`);
		return j;
	}
}
let fails = 0;
const ok = (cond, what, extra) => { console.log((cond ? 'OK   ' : 'RATÉ ') + what + (cond || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!cond) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const tag = Math.random().toString(36).slice(2, 7);
async function account(name) {
	const c = new Client();
	const r = await c.call('register', { pseudo: `${name}_${tag}`, pass: 'motdepasse123' });
	if (r.error) throw new Error('register : ' + r.error);
	c.pseudo = `${name}_${tag}`;
	return c;
}
const db = new pg.Client({ connectionString: process.env.KUBE_DB_URL });
await db.connect();
// base de test : les comptes déjà créés sont vieillis, pour ne pas buter sur la limite d'inscriptions par heure
await db.query("UPDATE players SET created_at = created_at - INTERVAL '2 hours'");
const a = await account('ecrit'), b = await account('lit'), c = await account('lit2'), d = await account('admin');
await db.query('UPDATE players SET is_admin = 1 WHERE pseudo = $1', [d.pseudo]);
const bid = (await db.query('SELECT id FROM players WHERE pseudo = $1', [b.pseudo])).rows[0].id;
await d.call('me');

// nouvelle discussion à deux destinataires
let r = await a.call('msg_new', { to: `${b.pseudo}, ${c.pseudo.toUpperCase()}`, subject: 'Construire un phare', text: 'On s\'y met ce soir ?' });
ok(r.id > 0, 'a écrit à b et c', r);
const t1 = r.id;
ok((await a.call('msg_new', { to: a.pseudo, subject: 'x', text: 'x' })).error, 'impossible de s\'écrire');
ok((await a.call('msg_new', { to: 'personne_' + tag, subject: 'x', text: 'x' })).error, 'joueur inconnu refusé');
r = await b.call('me');
ok(r.nf?.m?.n === 1 && r.nf.m.last.thread === t1 && r.nf.m.last.from === a.pseudo, 'b : enveloppe à 1, de a', r.nf?.m);
r = await b.call('msg_list');
ok(r.threads.length === 1 && r.threads[0].unread && r.threads[0].with.length === 2, 'b : boîte avec la discussion non lue', r.threads);
r = await b.call('msg_thread', { id: t1 });
ok(r.thread.posts.length === 1 && r.thread.canReply && r.nf.m.n === 0, 'b lit : plus de nouveau', [r.thread, r.nf.m]);
ok((await d.call('msg_thread', { id: t1 })).status === 404, 'pas membre : refusé (même admin)');

// réponse
r = await b.call('msg_reply', { id: t1, text: 'Oui, à 21 h :)' });
ok(r.ok, 'b répond', r);
r = await a.call('notif_read', { ids: [] });
ok(r.nf.m.n === 1 && r.nf.m.last.from === b.pseudo, 'a : réponse de b', r.nf.m);
r = await c.call('msg_list');
ok(r.threads[0].unread && r.threads[0].posts === 2 && r.threads[0].last === b.pseudo, 'c : 2 messages, b a répondu', r.threads[0]);

// limite : pas deux messages en 5 s
r = await b.call('msg_reply', { id: t1, text: 'Encore' });
ok(r.status === 429, 'deux messages trop vite : refusé', r);

// supprimer de sa boîte, revient avec une réponse
r = await c.call('msg_delete', { ids: [t1] });
ok((await c.call('msg_list')).threads.length === 0 && r.nf.m.n === 0, 'c supprime la discussion');
await wait(6000);   // l'heure des messages est arrondie à la seconde
r = await a.call('msg_reply', { id: t1, text: 'Parfait.' });
ok(r.ok, 'a répond', r);
ok((await c.call('msg_list')).threads.length === 1, 'elle revient quand a répond');

// blocage
r = await c.call('msg_blocks', { pseudo: a.pseudo, on: 1 });
ok(r.blocks.length === 1 && r.blocks[0].pseudo === a.pseudo, 'c bloque a', r);
await wait(6000);   // l'heure des messages est arrondie à la seconde
r = await a.call('msg_reply', { id: t1, text: 'Tu es là ?' });
ok(r.error && r.status !== 429, 'a ne peut plus répondre (c l\'a bloqué)', r);
r = await a.call('msg_new', { to: c.pseudo, subject: 'Salut', text: 'Salut' });
ok(r.error, 'a ne peut plus écrire à c', r);
ok((await a.call('msg_thread', { id: t1 })).thread.canReply === false, 'canReply faux pour a');
ok((await c.call('msg_blocks', { pseudo: d.pseudo, on: 1 })).error, 'un admin ne peut pas être bloqué');
r = await c.call('msg_blocks', { pseudo: a.pseudo, on: 0 });
ok(r.blocks.length === 0, 'c débloque a');

// signalement et lecture par un admin
const post = (await b.call('msg_thread', { id: t1 })).thread.posts.find(p => p.text === 'Parfait.');
ok((await a.call('msg_report', { post: post.id })).error, 'on ne signale pas son propre message');
r = await b.call('msg_report', { post: post.id, reason: 'Pas gentil' });
ok(r.ok, 'b signale le message de a', r);
r = await d.call('admin_msg_reports', {});
const rep = r.reports?.find(x => x.post === post.id);
ok(rep && rep.reason === 'Pas gentil' && rep.reporter === b.pseudo, 'l\'admin voit le signalement', r);
r = await d.call('admin_msg_report_thread', { thread: t1 });
ok(r.thread?.posts.length === 3, 'l\'admin lit la discussion signalée', r);
r = await d.call('admin_msg_report_done', { id: rep.id, hide: 1 });
ok(r.ok, 'l\'admin masque le message', r);
r = await b.call('msg_thread', { id: t1 });
ok(r.thread.posts.find(p => p.id === post.id).text === null, 'message masqué pour b');
ok(!(await d.call('admin_msg_reports', {})).reports.some(x => x.id === rep.id), 'signalement traité');

// message de l'administration
r = await d.call('admin_act', { id: bid, do: 'message', subject: 'Votre zone', text: 'Merci de retirer le texte de votre zone.' });
ok(r.ok, 'l\'admin écrit à b', r);
r = await b.call('notif_read', { ids: [] });
ok(r.nf.m.n === 1 && r.nf.m.last.from === 'Administration', 'b : message de l\'Administration', r.nf.m);
r = await b.call('msg_list');
const t2 = r.threads[0];
ok(t2.admin && t2.subject === 'Votre zone' && t2.with[0] === 'Administration', 'discussion de l\'administration', t2);
ok((await d.call('admin_msg_report_thread', { thread: t2.id })).status === 403, 'discussion non signalée : l\'admin ne peut pas la lire par la modération');
r = await b.call('msg_thread', { id: t2.id });
ok(r.thread.posts[0].author === 'Administration' && r.thread.posts[0].avatar === null, 'signé « Administration »', r.thread.posts[0]);
await wait(6000);   // l'heure des messages est arrondie à la seconde
await b.call('msg_reply', { id: t2.id, text: 'C\'est fait !' });
r = await d.call('notif_read', { ids: [] });
ok(r.nf.m.n === 1 && r.nf.m.last.from === b.pseudo, 'l\'admin reçoit la réponse', r.nf.m);
await d.call('msg_reply', { id: t2.id, text: 'Merci.' });
r = await b.call('msg_thread', { id: t2.id });
ok(r.thread.posts[2].author === 'Administration', 'réponse de l\'admin signée « Administration »', r.thread.posts[2]);

// visiteur
ok((await new Client().call('msg_list')).error, 'sans compte : refusé');

await db.end();
console.log(fails ? `${fails} échec(s)` : 'Tout est bon.');
process.exit(fails ? 1 : 0);
