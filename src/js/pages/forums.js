// Page « Forum » (forums.html) : sujets et messages du forum de Kube.
// Forum de Kube, refait d'après les pages Muxxu archivées (muxxu.com/forum/14124, /forum/thread/…) :
// liste des sujets (table.nicetable) et sujets (ul.msg). En ligne sur le serveur, sinon dans ce navigateur.
import { siteChrome, isRegistered, loadWallet, sitePopup, formatTools, bindFormatTools, net, api, userPage, siteReady, prefetch } from '../site.js';
import { loadState, SMILEY_BAR, smileySrc, formatPost, hasRolls } from '../save.js';
import { esc, fmtPts } from '../text.js';
import { pseudoComplete } from '../pseudos.js';
const q = new URLSearchParams(location.search);
if (q.has('t')) prefetch('forum_thread', { id: +q.get('t') });
else if (!q.has('new')) prefetch('forum_list');
// compte à jour (site.js) ; les requêtes de la page sont déjà parties
await siteReady;
siteChrome({ active: 'forums' });
const KEY = 'kube.mainforum';
const root = document.getElementById('forum');
const me = isRegistered() && !loadWallet().guest ? loadWallet().pseudo : null;   // les visiteurs lisent sans écrire
// à la place des boutons d'écriture : il faut un vrai compte pour poster
const guestNote = () => `<li class="veryright forumguest">${isRegistered() && loadWallet().guest
	? 'Vous jouez en visiteur : <a href="./#inscription">créez votre compte</a> (gratuit, votre partie est conservée) pour écrire sur le forum.'
	: '<a href="./#connexion">Connectez-vous</a> ou <a href="./#inscription">créez un compte</a> pour écrire sur le forum.'}</li>`;

function load() {
	let f = null;
	try { f = JSON.parse(localStorage.getItem(KEY)); } catch (e) { }
	if (!f) {
		f = { nextId: 2, threads: [{ id: 1, sticky: true, title: 'Règles générales du forum', author: 'Modération', date: Date.now(), posts: [{
			author: 'Modération', date: Date.now(),
			text: RULES_TEXT }] }] };
		save(f);
	}
	// la FAQ est un message du forum, comme les autres sujets épinglés
	let faq = f.threads.find(t => t.faq);
	if (!faq) {
		faq = { id: f.nextId++, sticky: true, faq: true, title: 'FAQ du jeu', author: 'Modération', date: Date.now(), posts: [{ author: 'Modération', date: Date.now(), text: '' }] };
		f.threads.push(faq);
	}
	// la FAQ suit le jeu : on la remet à jour quand son texte change
	if (faq.v !== FAQ_V) { faq.v = FAQ_V; faq.posts[0].text = FAQ; save(f); }
	return f;
}

const RULES_TEXT = 'Bienvenue sur le forum de Kube !\n\nPrésentez vos constructions, posez vos questions, partagez vos trouvailles (kubes rares, téléporteurs, dolmens...).\nRestez courtois, pas de flood, et un sujet par question. Bon jeu :)';
const FAQ_V = 5;
const FAQ = `Bienvenue ! Voici les réponses aux questions qu'on nous pose le plus souvent.

## Énergie
**Je ne peux plus prendre ni poser de kubes ?**
Votre énergie permet //125 kubes pris ou posés par jour//. Elle revient au maximum à minuit, ou tout de suite avec une **Eau Minérale Vital** (Boutique).

## Coffres et mégakubes
**Comment ouvrir un Coffre ?**
Cliquez dessus avec la main : il se change en kube Sombre, Or, Ressort, Forum, Rubix ou Caisse.
**Qu'est-ce qu'un mégakube ?**
27 kubes identiques posés en cube de //3 × 3 × 3// se transforment : Or → Lumière, Améthyste → Brouillard, pierres précieuses → Ombre, Ombre ou Lumière → Téléports. Et 27 Téléports vous **exilent** sur une zone louée 100 jours !

## Explorer
**À quoi servent les dolmens ?**
Touchez un dolmen : les //5 × 5 zones// autour apparaissent sur votre carte.
**Comment marchent les téléporteurs ?**
Marchez sur un kube Téléport : vous partez vers le Téléport libre le mieux aligné avec votre regard.
**Je me suis noyé !**
On ne nage qu'une certaine distance (la jauge devient bleue). Le **Maillot de Bain Bekatlon** double cette distance, les **Palmes Kubéa** vous font nager plus vite.

## Zones
**Comment louer une zone ?**
Une zone non habitée se loue si elle touche une zone publique ou une zone déjà louée. Le bouton **Louer** est dans le panneau, à droite du jeu.
**Et les kubes béton ?**
Ils ne se prennent que dans une zone louée. On ne les pose que //collés à un autre kube béton//, même dans sa zone : les ponts partent du béton des zones de départ.
**Le forum de ma zone ?**
Posez un **kube Forum** dans la zone, puis cliquez dessus dans le jeu.

Pour tout le reste, l'aide du jeu est ici : aide :)`;
function save(f) { try { localStorage.setItem(KEY, JSON.stringify(f)); } catch (e) { } }

// « Kubiste, il y a 1 h 13 min » / « Hier à 16:01 » / « 05 juin »
function when(t) {
	const d = Date.now() - t, dt = new Date(t), now = new Date();
	const hm = dt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
	if (d < 60000) return "à l'instant";
	if (d < 3600000) return `il y a ${Math.floor(d / 60000)} min`;
	if (dt.toDateString() === now.toDateString()) return `il y a ${Math.floor(d / 3600000)} h ${Math.floor(d / 60000) % 60} min`;
	const y = new Date(now); y.setDate(now.getDate() - 1);
	if (dt.toDateString() === y.toDateString()) return `Hier à ${hm}`;
	if (d < 6 * 86400000) return `${dt.toLocaleDateString('fr-FR', { weekday: 'long' })} à ${hm}`;
	return dt.toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: dt.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
const longDate = t => {
	const d = new Date(t);
	return d.toLocaleDateString('fr-FR', { weekday: 'long', day: '2-digit', month: 'short' }) + ' à ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
};

const head = extra => `<div class="headforum">
	<ul class="titlesforum">
		<li class="rootforum"><a href="forums">Forums</a></li>
		<li class="${extra ? '' : 'last'}"><a href="forums"><img src="favicon.ico" alt="" width="16" height="16"> Kube</a></li>
		${extra ? `<li class="last">${extra}</li>` : ''}
	</ul>
	<img src="img/muxxu/forum.jpg" class="gameforum" alt="">
</div>`;

const smileyBar = id => formatTools(id, true) + `<div class="smileybar">${SMILEY_BAR
	.map(([c, im]) => `<img src="${smileySrc(im)}" title="${esc(c)}" data-c="${esc(c)}" data-for="${id}" alt="">`).join('')}</div>`;
const bindSmileys = () => bindFormatTools(root) || root.querySelectorAll('.smileybar img').forEach(im => im.onclick = () => {
	const t = document.getElementById(im.dataset.for);
	const p = t.selectionStart ?? t.value.length;
	t.value = t.value.slice(0, p) + im.dataset.c + t.value.slice(p);
	t.focus();
});
// @pseudo dans un message : lien vers la page du joueur (seulement les joueurs qui existent : mentions vient du serveur), en
// jaune pour soi ; le reste du HTML (balises, attributs) n'est pas touché
const MENTION_RE = /(^|[^\p{L}\p{N}_@-])@([A-Za-z0-9À-ÖØ-öø-ÿ_-]{3,20})/gu;
const withMentions = (html, known) => !known ? html : html.split(/(<[^>]*>)/).map((s, i) => i % 2 ? s : s.replace(MENTION_RE, (m, b, n) => {
	const p = known[n.toLowerCase()];
	return p ? `${b}<a class="mention${p === me ? ' me' : ''}" href="${userPage(p)}">@${esc(p)}</a>` : m;
})).join('');

// ------------------------------------------------------------------ données : serveur en ligne, navigateur en solo
const isAdmin = net.online && !!loadWallet().admin;
const RULES = { id: -1, sticky: true, title: 'Règles générales du forum', author: 'Modération', posts: [{ id: 0, author: 'Modération', date: 0, text: RULES_TEXT }] };
const FAQ_T = { id: -2, sticky: true, faq: true, title: 'FAQ du jeu', author: 'Modération', posts: [{ id: 0, author: 'Modération', date: 0, text: FAQ }] };
const data = net.online ? {
	faqId: -2,
	async list() { const r = await api('forum_list'); return [{ ...RULES, replies: 0, last: { author: 'Modération', date: 0 } }, ...r.threads]; },
	async get(id) {
		if (id === -1) return RULES;
		if (id === -2) return FAQ_T;
		try { const r = await api('forum_thread', { id }); return { ...r.thread, posts: r.posts, mentions: r.mentions }; } catch (e) { return null; }
	},
	reply: (id, text) => api('forum_reply', { id, text }),
	create: (title, text) => api('forum_new', { title, text }).then(r => r.id),
	del: (id, post) => api('forum_delete', { id: post.id }),
	edit: (id, post, text, title) => api('forum_edit', { id: post.id, text, title }),
} : {
	get faqId() { return load().threads.find(t => t.faq).id; },
	async list() {
		return load().threads.filter(t => !t.faq).map(t => ({ id: t.id, title: t.title, author: t.author, sticky: t.sticky, replies: t.posts.length - 1,
			last: { author: t.posts.at(-1).author, date: t.posts.at(-1).date } }))
			.sort((a, b) => (b.sticky - a.sticky) || (b.last.date - a.last.date));
	},
	async get(id) { const t = load().threads.find(x => x.id === id); return t && { ...t, posts: t.posts.map((p, i) => ({ ...p, id: i })) }; },
	async reply(id, text) { const f = load(); f.threads.find(x => x.id === id).posts.push({ author: me, date: Date.now(), text }); save(f); },
	async create(title, text) {
		const f = load(), id = f.nextId++;
		f.threads.push({ id, title, author: me, date: Date.now(), posts: [{ author: me, date: Date.now(), text }] });
		save(f);
		return id;
	},
	async edit(id, post, text, title) {
		const f = load(), t = f.threads.find(x => x.id === id), p = t.posts[post.id];
		p.text = text; p.edited = Date.now();
		if (title && post.id === 0) t.title = title;
		save(f);
	},
	async del(id, post) {
		const f = load(), t = f.threads.find(x => x.id === id);
		t.posts.splice(post.id, 1);
		if (!t.posts.length) f.threads = f.threads.filter(x => x.id !== id);
		save(f);
	},
};

// liste des sujets
async function list() {
	let rows;
	try { rows = await data.list(); } catch (e) { root.innerHTML = head() + `<p class="text">${esc(e.message)}</p>`; return; }
	const unread = rows.filter(t => t.unread).length;
	root.innerHTML = head() + `
	<ul class="menuforum">
		${me ? `<li class="veryright"><a href="forums?new" class="buttongreen"><img src="img/muxxu/basic/fwrite.gif" alt=""> Nouveau sujet</a></li>` : guestNote()}
		${unread ? `<li class="freadall">${unread} sujet${unread > 1 ? 's' : ''} avec du nouveau · <a href="#" id="readall">Tout marquer comme lu</a></li>` : ''}
	</ul><div class="clear"></div>
	<table class="nicetable">
		<thead><tr><th class="forummainth"><span>Sujet</span></th><th class="forummesth"><span>Rép.</span></th>
			<th class="forumauthorth"><span>Auteur</span></th><th class="forumdateth"><span>Dernier message</span></th></tr></thead>
		<tbody>
		${rows.map(t => `<tr class="${t.sticky ? 'sticky' : t.unread === undefined ? 'treaded_false' : t.unread ? 'treaded_false unread' : 'treaded_true'}" data-t="${t.id}"${t.unread ? ' data-new="1"' : ''}>
				<td class="title">${t.sticky ? '<img src="img/icons/locked.gif" alt=""> ' : ''}<a class="title" href="forums?t=${t.id}${t.unread ? '#new' : ''}"> ${esc(t.title)}</a></td>
				<td class="msgcount">${t.replies}${t.unread ? ` <span class="fnew" title="${t.unread} message${t.unread > 1 ? 's' : ''} que vous n'avez pas encore lu${t.unread > 1 ? 's' : ''}">+${t.unread}</span>` : ''}</td>
				<td class="user">${t.author === 'Modération' ? esc(t.author) : `<a href="${userPage(t.author)}">${esc(t.author)}</a>`}</td>
				<td class="date">${esc(t.last.author)}${t.last.date ? ', ' + when(t.last.date) : ''}</td></tr>`).join('')}
		</tbody>
	</table>`;
	root.querySelectorAll('tr[data-t]').forEach(tr => tr.onclick = () => { location.href = 'forums?t=' + tr.dataset.t + (tr.dataset.new ? '#new' : ''); });
	const ra = document.getElementById('readall');
	if (ra) ra.onclick = e => { e.preventDefault(); api('forum_read_all').then(() => list(), err => sitePopup(`<p>${esc(err.message)}</p>`)); };
}

// un sujet
// pages d'un sujet : 20 messages par page, liste comme sur Prizee : « Page 1, 2, 3, ..., 22, 23, 24, Suivante »
// (les 3 premières, les 3 dernières et les voisines de la page en cours ; la page en cours en gras)
const PER_PAGE = 20;
const pager = (id, pg, n) => {
	if (n < 2) return '';
	const link = (p, l, nav) => `<a class="fpg${nav ? ' nav' : ''}" href="forums?t=${id}&p=${p}" data-p="${p}">${l}</a>`;
	const keep = p => p <= 3 || p > n - 3 || Math.abs(p - pg) <= 1;
	const out = [];
	if (pg > 1) out.push(link(pg - 1, 'Précédente', 1));
	for (let p = 1; p <= n; p++) {
		if (keep(p)) out.push(p === pg ? `<b>${p}</b>` : link(p, p));
		else if (out[out.length - 1] !== '...') out.push('...');
	}
	if (pg < n) out.push(link(pg + 1, 'Suivante', 1));
	return `<div class="fpages">Page ${out.join(', ')}</div>`;
};
// page : numéro voulu (1 = première), 0 = celle du premier message nouveau (arrivée par #new), -1 = la dernière
async function thread(id, page = +q.get('p') || 0) {
	const t = await data.get(id);
	if (!t) { root.innerHTML = head() + '<p class="text">Ce sujet n\'existe pas (ou plus).</p>'; return; }
	const s = loadState();
	const second = p => p.points !== undefined ? fmtPts(p.points) : '';   // points de récompenses (1 point pour 10 jetons d'une récompense obtenue), staff compris
	// staff : étoile devant le pseudo, comme sur Muxxu (img/design/forum/admin.gif, alt « admin »)
	const star = p => p.author === 'Modération' || p.admin ? '<img class="staff" src="img/muxxu/forum/admin.gif" alt="admin" title="Admin"> ' : '';
	const builtin = net.online ? id < 0 : !!(t.faq || (t.sticky && t.author === 'Modération'));
	const canDel = p => !builtin && ((p.author === me && !hasRolls(p.text)) || isAdmin) && (!t.sticky || isAdmin);
	const canReply = me && !builtin && (!t.sticky || isAdmin);
	// messages des autres pas encore lus (en ligne : readUpTo vient du serveur, qui note le sujet comme lu)
	const isNew = p => t.readUpTo !== undefined && p.id > t.readUpTo && p.author !== me;
	const firstNew = t.posts.findIndex(isNew);
	const nPages = Math.max(1, Math.ceil(t.posts.length / PER_PAGE));
	// arrivé par une notification de mention (?m=message) : la page de ce message
	const target = page === 0 && q.has('m') ? t.posts.findIndex(p => p.id === +q.get('m')) : -1;
	const pg = page > 0 ? Math.min(page, nPages) : page < 0 ? nPages : target >= 0 ? Math.floor(target / PER_PAGE) + 1
		: location.hash === '#new' && firstNew > 0 ? Math.floor(firstNew / PER_PAGE) + 1 : 1;
	const from = (pg - 1) * PER_PAGE, shown = t.posts.slice(from, from + PER_PAGE);
	{ const u = new URL(location.href); u.searchParams.delete('m'); if (pg > 1) u.searchParams.set('p', pg); else u.searchParams.delete('p'); history.replaceState(null, '', u.pathname + u.search + u.hash); }
	root.innerHTML = head(esc(t.title)) + `
	<ul class="menuforum">
		<li class="veryright"><a href="forums" class="buttongreen">« Sujets</a></li>
		${canReply ? `<li class="nright"><a href="#reply" class="buttongreen"><img src="img/muxxu/basic/fwrite.gif" alt=""> Répondre</a></li>` : (!me && !builtin && !t.sticky ? guestNote() : '')}
	</ul><div class="clear"></div>
	${pager(id, pg, nPages)}
	<ul class="msg">${shown.map((p, j) => { const i = from + j; return `${i === firstNew && i > 0 ? '<li class="fnewsep" id="new"><span>Nouveaux messages</span></li>' : ''}<li class="${i % 2 ? 'even' : ''}${isNew(p) ? ' newpost' : ''}${i === target ? ' ftarget' : ''}" id="fp${i}"><div class="msgcont"><div class="separator">
		<div class="header">
			<div class="avatar40"><div class="corneravatar40"></div><img src="${p.author === 'Modération' ? 'favicon.ico' : p.avatar ? esc(p.avatar) : 'img/muxxu/basic/avatar.gif'}" alt=""></div>
			<div class="writername"><div class="links"><p>${star(p)}<a class="user" href="${userPage(p.author)}">${esc(p.author)}</a></p></div>
				<p class="second">${second(p)}</p></div>
			<p class="date">${p.date ? longDate(p.date) : ''}${p.edited ? ` <span class="edited" title="Modifié le ${longDate(p.edited)}">(modifié)</span>` : ''}${canDel(p) ? `<br><span class="postacts"><a href="#" data-edit="${i}">modifier</a> · <a href="#" data-del="${i}">effacer</a></span>` : ''}</p>
		</div>
		<div class="contentforum" id="post${i}">${withMentions(formatPost(p.text, true), t.mentions).replace(/ici : aide\b/g, 'ici : <a href="aide">aide</a>')}</div>
		<div class="clear"></div>
	</div></div></li>`; }).join('')}</ul>
	${pager(id, pg, nPages)}
	${canReply ? `<a id="reply"></a><table class="maininfo forumreply"><tr><th>Votre réponse</th><td><textarea id="ftext" maxlength="2000"></textarea>${smileyBar('ftext')}</td></tr>
		<tr><th></th><td><a href="#" class="buttongreen" id="fsend">Envoyer</a></td></tr></table>` : ''}`;
	bindSmileys();
	pseudoComplete(document.getElementById('ftext'), 'mention');   // @ puis Tab : complète le pseudo
	if (target >= 0) document.getElementById('fp' + target)?.scrollIntoView({ block: 'center' });
	root.querySelectorAll('a.fpg').forEach(a => a.onclick = e => { e.preventDefault(); thread(id, +a.dataset.p).then(() => window.scrollTo(0, 0)); });
	// arrivé depuis la liste par un sujet non lu : on va au premier nouveau message (sur sa page)
	if (location.hash === '#new') {
		history.replaceState(null, '', location.pathname + location.search);
		if (firstNew > 0 && document.getElementById('new')) document.getElementById('new').scrollIntoView();
	}
	root.querySelectorAll('[data-del]').forEach(a => a.onclick = e => {
		e.preventDefault();
		sitePopup('<p>Effacer ce message ?</p>', [['Effacer', () => {
			data.del(id, t.posts[+a.dataset.del]).then(() => data.get(id)).then(t2 => { if (!t2) location.href = 'forums'; else thread(id, pg); },
				err => sitePopup(`<p>${esc(err.message)}</p>`));
		}], ['Annuler', null]]);
	});
	// modifier un message : le texte (et, pour le premier, le titre du sujet) remplace le message sur place
	root.querySelectorAll('[data-edit]').forEach(a => a.onclick = e => {
		e.preventDefault();
		const i = +a.dataset.edit, p = t.posts[i], box = document.getElementById('post' + i);
		if (box.querySelector('textarea')) return;
		box.innerHTML = `${i === 0 ? `<p><input class="field" id="etitle${i}" maxlength="60" style="width:400px" value="${esc(t.title)}"></p>` : ''}
			<textarea id="etext${i}" maxlength="2000" style="width:100%;height:120px">${esc(p.text)}</textarea>${smileyBar('etext' + i)}
			<p><a href="#" class="buttongreen" data-save style="display:inline-block;width:84px;min-width:0;padding:0;background-size:auto;vertical-align:middle">Enregistrer</a> <a href="#" data-cancel style="margin-left:12px">Annuler</a></p>`;
		bindSmileys();
		pseudoComplete(document.getElementById('etext' + i), 'mention');
		box.querySelector('[data-cancel]').onclick = ev => { ev.preventDefault(); thread(id, pg); };
		box.querySelector('[data-save]').onclick = ev => {
			ev.preventDefault();
			const text = document.getElementById('etext' + i).value.trim(), ti = document.getElementById('etitle' + i);
			if (!text) return;
			data.edit(id, p, text, ti ? ti.value.trim() : '').then(() => thread(id, pg), err => sitePopup(`<p>${esc(err.message)}</p>`));
		};
	});
	const send = document.getElementById('fsend');
	let busy = false;
	if (send) send.onclick = e => {
		e.preventDefault();
		const text = document.getElementById('ftext').value.trim();
		if (!text || busy) return;
		busy = true;
		data.reply(id, text).then(() => thread(id, -1)).then(() => window.scrollTo(0, document.body.scrollHeight),
			err => { busy = false; sitePopup(`<p>${esc(err.message)}</p>`); });
	};
}

// nouveau sujet
function newThread() {
	if (!me) { list(); return; }
	root.innerHTML = head('Nouveau sujet') + `
	<table class="maininfo forumreply"><tr><th>Titre</th><td><input class="field" id="ftitle" maxlength="60" style="width:400px"></td></tr>
		<tr><th>Message</th><td><textarea id="ftext" maxlength="2000"></textarea>${smileyBar('ftext')}</td></tr>
		<tr><th></th><td><a href="#" class="buttongreen" id="fsend">Envoyer</a> <a href="forums" style="margin-left:100px">Annuler</a></td></tr></table>`;
	bindSmileys();
	pseudoComplete(document.getElementById('ftext'), 'mention');
	let busy = false;
	document.getElementById('fsend').onclick = e => {
		e.preventDefault();
		const title = document.getElementById('ftitle').value.trim(), text = document.getElementById('ftext').value.trim();
		if (!title || !text) { sitePopup('<p>Il faut un titre et un message.</p>'); return; }
		if (busy) return;
		busy = true;
		data.create(title, text).then(id => { location.href = 'forums?t=' + id; }, err => { busy = false; sitePopup(`<p>${esc(err.message)}</p>`); });
	};
}

if (q.has('t')) thread(+q.get('t'));
else if (q.has('new')) newThread();
else list();
