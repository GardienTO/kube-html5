// Commandes « / » du chat, réservées aux administrateurs : elles appellent les actions admin de l'API (vérifiées et notées au journal
// des admins par le serveur). Autocomplétion : Tab complète, ↑ ↓ choisissent ; les pseudos viennent des joueurs proches et du serveur.
import { api } from './net.js';
import { NAMES, LABELS } from './blocks.js';

const ZONE = 32;
const fold = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const nf = n => Number(n).toLocaleString('fr-FR');
const ago = t => {
	const s = Math.max(0, (Date.now() - t) / 1000);
	return s < 90 ? 'à l\'instant' : s < 5400 ? `il y a ${Math.round(s / 60)} min` : s < 129600 ? `il y a ${Math.round(s / 3600)} h` : `il y a ${Math.round(s / 86400)} j`;
};

// kubes : nom officiel, espaces remplacés par « _ » pour tenir en un seul mot dans la commande
const KUBES = NAMES.map((nm, b) => nm && b ? { id: b, label: LABELS[nm] || nm } : null).filter(Boolean)
	.map(k => ({ ...k, word: k.label.replace(/\s+/g, '_') })).sort((a, b) => a.label.localeCompare(b.label, 'fr'));
function kubeOf(w) {
	if (/^\d+$/.test(w)) { const k = KUBES.find(k => k.id === +w); if (k) return k; }
	const f = fold(w.replace(/_/g, ' '));
	const exact = KUBES.find(k => fold(k.label) === f);
	if (exact) return exact;
	const some = KUBES.filter(k => fold(k.label).startsWith(f));
	if (some.length === 1) return some[0];
	throw new Error(some.length ? `Plusieurs kubes commencent par « ${w} » : utilisez Tab.` : `Kube inconnu : ${w}.`);
}
function intOf(w, what) {
	if (!/^-?\d+$/.test(w ?? '')) throw new Error(`${what} : un nombre entier, s'il vous plaît.`);
	return +w;
}

// arguments : player (pseudo), kube, int, text (le reste de la ligne) ; « ? » : facultatif
const COMMANDS = [
	{ name: 'help', args: ['commande?:cmd'], help: 'liste des commandes, ou la syntaxe de l\'une d\'elles',
		run: (c, [n]) => {
			if (n) { const cmd = c.find(n); return `${usage(cmd)} : ${cmd.help}.`; }
			return ['Commandes (Tab complète, //texte envoie un message qui commence par /) :', ...COMMANDS.map(k => `${usage(k)} — ${k.help}`)];
		} },
	{ name: 'tp', args: ['zx:int', 'zy:int'], help: 'vous téléporter dans une zone',
		run: async (c, [zx, zy]) => { c.noMuseum(); await c.game.teleportToZone(intOf(zx, 'zx'), intOf(zy, 'zy')); } },
	{ name: 'goto', args: ['joueur:player'], help: 'vous téléporter auprès d\'un joueur',
		run: async (c, [w]) => {
			c.noMuseum();
			const p = await c.player(w);
			const o = c.game.others.get(p.id);   // tout près : sa position du temps réel, plus fraîche
			const [x, y, z] = o ? [o.x, o.y, o.z] : [p.x, p.y, p.z];
			if (x == null) throw new Error(`${p.pseudo} n'a pas de position connue.`);
			await c.game.teleportTo(x, y, z, p.pseudo);
			return p.online ? null : `${p.pseudo} n'est pas en ligne : c'est sa dernière position (${ago(p.seen)}).`;
		} },
	{ name: 'bring', args: ['joueur:player'], help: 'téléporter un joueur dans votre zone',
		run: async (c, [w]) => {
			c.noMuseum();
			const p = await c.player(w), [zx, zy] = c.myZone();
			await c.act(p, { do: 'teleport', zx, zy });
			return `${p.pseudo} arrive en [${zx}][${zy}]${p.online ? ' (à sa prochaine sauvegarde, quelques secondes)' : ' (à sa prochaine visite)'}.`;
		} },
	{ name: 'send', args: ['joueur:player', 'zx:int', 'zy:int'], help: 'téléporter un joueur dans une zone',
		run: async (c, [w, zx, zy]) => {
			const p = await c.player(w), x = intOf(zx, 'zx'), y = intOf(zy, 'zy');
			await c.act(p, { do: 'teleport', zx: x, zy: y });
			return `${p.pseudo} est envoyé en [${x}][${y}].`;
		} },
	{ name: 'tokens', args: ['joueur:player', 'nombre:int'], help: 'donner des jetons (nombre négatif : en retirer)',
		run: async (c, [w, n]) => {
			const p = await c.player(w), k = intOf(n, 'Nombre');
			if (!k) throw new Error('Nombre de jetons ?');
			await c.act(p, { do: 'tokens', n: k });
			return `${k > 0 ? 'Donné' : 'Retiré'} : ${nf(Math.abs(k))} jeton${Math.abs(k) > 1 ? 's' : ''} ${k > 0 ? 'à' : 'de'} ${p.pseudo}.`;
		} },
	{ name: 'give', args: ['joueur:player', 'kube:kube', 'nombre:int'], help: 'fixer le nombre d\'un kube dans son inventaire (0 : le retirer)',
		run: async (c, [w, kw, n]) => {
			const p = await c.player(w), k = kubeOf(kw ?? ''), v = intOf(n, 'Nombre');
			await c.act(p, { do: 'inv', kube: k.id, n: v });
			return `${p.pseudo} : ${k.label} × ${nf(v)}.`;
		} },
	{ name: 'energy', args: ['joueur:player'], help: 'remettre son énergie au maximum',
		run: async (c, [w]) => { const p = await c.player(w); await c.act(p, { do: 'energy' }); return `Énergie de ${p.pseudo} remise au maximum.`; } },
	{ name: 'msg', args: ['joueur:player', 'texte:text'], help: 'lui envoyer un message de l\'administration',
		run: async (c, [w, text]) => {
			if (!text) throw new Error('Quel message ?');
			const p = await c.player(w);
			await c.act(p, { do: 'message', text });
			return `Message envoyé à ${p.pseudo}.`;
		} },
	{ name: 'ban', args: ['joueur:player'], help: 'bannir un joueur (il est déconnecté)',
		run: async (c, [w]) => { const p = await c.player(w); await c.act(p, { do: 'ban', on: 1 }); return `${p.pseudo} est banni.`; } },
	{ name: 'pardon', args: ['joueur:player'], help: 'lever le bannissement',
		run: async (c, [w]) => { const p = await c.player(w); await c.act(p, { do: 'ban', on: 0 }); return `${p.pseudo} n'est plus banni.`; } },
	{ name: 'purge', args: ['joueur:player'], help: 'masquer ses messages du chat (ceux chargés ici)',
		run: async (c, [w]) => {
			const p = await c.player(w);
			const ids = [...new Set(Object.values(c.chat.msgs).flat().filter(m => m.pid === p.id && m.id > 0).map(m => m.id))];
			for (const id of ids) await api('admin_mod_set', { type: 'chat', id, hidden: 1 });
			for (const id of ids) c.chat.remove(id);
			return ids.length ? `${ids.length} message${ids.length > 1 ? 's' : ''} de ${p.pseudo} masqué${ids.length > 1 ? 's' : ''}.` : `Aucun message de ${p.pseudo} ici.`;
		} },
	{ name: 'announce', args: ['texte?:text'], help: 'annonce générale (sans texte : la voir ; « off » : la retirer)',
		run: async (c, [text]) => {
			if (!text) {
				const a = (await api('admin_announce')).announce;
				return a ? `Annonce : « ${a.text} »${a.until ? ` (jusqu'au ${new Date(a.until).toLocaleString('fr-FR')})` : ''}.` : 'Aucune annonce.';
			}
			const off = fold(text) === 'off';
			await api('admin_announce_set', { text: off ? '' : text, hours: 0 });
			return off ? 'Annonce retirée.' : 'Annonce publiée.';
		} },
	{ name: 'history', args: ['zx?:int', 'zy?:int'], help: 'qui a posé ou pris des kubes dans la zone (30 jours)',
		run: async (c, [zx, zy]) => {
			const [x, y] = zx == null ? c.myZone() : [intOf(zx, 'zx'), intOf(zy, 'zy')];
			const r = await api('admin_zone_who', { zx: x, zy: y, hours: 720 });
			if (!r.players.length) return `Zone [${x}][${y}] : personne en 30 jours.`;
			return [`Zone [${x}][${y}], 30 jours :`, ...r.players.slice(0, 8).map(p => `${p.pseudo || '(compte supprimé)'} : ${nf(p.put)} posé${p.put > 1 ? 's' : ''}, ${nf(p.taken)} pris — ${ago(p.last)}`),
				...(r.players.length > 8 ? [`… et ${r.players.length - 8} autre${r.players.length > 9 ? 's' : ''} (page Admin pour le détail).`] : [])];
		} },
	{ name: 'list', args: [], help: 'joueurs en ligne',
		run: async () => {
			const r = await api('admin_players', { filter: 'online', sort: 'pseudo' });
			if (!r.total) return 'Personne en ligne.';
			return `${r.total} en ligne : ${r.players.map(p => p.pseudo + (p.zone ? ` [${p.zone[0]}][${p.zone[1]}]` : '')).join(', ')}${r.total > r.players.length ? '…' : ''}`;
		} },
	{ name: 'status', args: [], help: 'état du serveur',
		run: async () => {
			const s = await api('admin_status'), mo = b => `${nf(Math.round(b / 1048576))} Mo`, l = [];
			l.push(`${nf(s.online)} joueur${s.online > 1 ? 's' : ''} en ligne` + (s.players ? ` sur ${nf(s.players)} comptes` : ''));
			if (s.realtime != null) l.push(`${nf(s.realtime)} connexion${s.realtime > 1 ? 's' : ''} temps réel`);
			if (s.rss) l.push(`mémoire ${mo(s.rss)}`);
			if (s.dbSize) l.push(`base ${mo(s.dbSize)}`);
			if (s.load != null) l.push(`charge ${Number(s.load).toFixed(2)}`);
			if (s.diskFree != null) l.push(`disque libre ${nf(Math.round(s.diskFree / 1073741824))} Go`);
			if (s.startedAt) l.push(`démarré ${ago(s.startedAt)}`);
			if (s.errors) l.push(`${s.errors.length} erreur${s.errors.length > 1 ? 's' : ''} récente${s.errors.length > 1 ? 's' : ''}`);
			return l.join(' · ');
		} },
];
for (const c of COMMANDS) c.spec = c.args.map(a => { const [n, t] = a.split(':'); return { name: n.replace('?', ''), opt: n.endsWith('?'), type: t }; });
function usage(c) { return '/' + c.name + c.spec.map(a => a.opt ? ` [${a.name}]` : ` <${a.name}>`).join(''); }

export class ChatCommands {
	constructor(chat) {
		this.chat = chat;
		this.game = chat.game;
		this.cache = new Map();   // recherche de pseudos : préfixe → liste du serveur
		this.list = [];
		this.sel = 0;
		const bar = chat.el.querySelector('.chat-bar');
		this.box = document.createElement('div');
		this.box.className = 'chat-suggest';
		bar.insertBefore(this.box, chat.input.parentNode === bar ? chat.input : chat.input.parentNode);   // au-dessus du champ (et du bouton smileys)
		this.box.addEventListener('mousedown', e => {
			const li = e.target.closest('[data-i]');
			if (!li) return;
			e.preventDefault();
			this.sel = +li.dataset.i;
			this.apply();
		});
		chat.input.addEventListener('input', () => this.update());
		chat.input.addEventListener('click', () => this.update());
	}

	find(n) {
		const f = fold(n);
		const c = COMMANDS.find(k => k.name === f) ?? (() => { const l = COMMANDS.filter(k => k.name.startsWith(f)); return l.length === 1 ? l[0] : null; })();
		if (!c) throw new Error(`Commande inconnue : /${n}. Tapez /help.`);
		return c;
	}
	noMuseum() { if (this.game.museum) throw new Error('Pas au musée.'); }
	myZone() { return [Math.floor(this.game.px / ZONE), Math.floor(this.game.py / ZONE)]; }
	act(p, o) { return api('admin_act', { id: p.id, ...o }); }

	async search(q) {
		const k = fold(q);
		if (!this.cache.has(k)) this.cache.set(k, api('admin_players', { q, sort: 'seen' }).then(r => r.players, () => []));
		return this.cache.get(k);
	}
	// joueur nommé : pseudo exact (sans les majuscules), sinon le seul qui commence ainsi
	async player(w) {
		if (!w) throw new Error('Quel joueur ?');
		const f = fold(w), list = await this.search(w);
		const p = list.find(p => fold(p.pseudo) === f) ?? (() => { const l = list.filter(p => fold(p.pseudo).startsWith(f)); return l.length === 1 ? l[0] : null; })();
		if (!p) throw new Error(list.length ? `Plusieurs joueurs correspondent à « ${w} » : utilisez Tab.` : `Joueur introuvable : ${w}.`);
		return p;
	}

	// ligne tapée → mots ; le dernier argument « texte » garde le reste de la ligne
	split(v) {
		const m = v.slice(1).match(/^(\S*)(\s+)?(.*)$/s);
		const words = [m[1]];
		if (m[2] === undefined) return { words, cmd: null };
		let cmd = null;
		try { cmd = this.find(m[1]); } catch (e) { }
		let rest = m[3];
		const spec = cmd ? cmd.spec : [];
		for (let i = 0; ; i++) {
			if (spec[i] && spec[i].type === 'text') { words.push(rest); break; }
			const w = rest.match(/^(\S*)(\s+)?(.*)$/s);
			words.push(w[1]);
			if (w[2] === undefined) break;
			rest = w[3];
		}
		return { words, cmd };
	}

	// Entrée : renvoie true si la ligne était une commande (traitée ici)
	async run(text) {
		if (!text.startsWith('/') || text.startsWith('//')) return false;
		this.hide();
		const { words, cmd } = this.split(text);
		const c = cmd ?? this.find(words[0]);
		const args = words.slice(1).map(w => w === '' ? undefined : w);
		const need = c.spec.filter(a => !a.opt).length;
		if (args.filter(a => a !== undefined).length < need) throw new Error(`Syntaxe : ${usage(c)}`);
		let out;
		try { out = await c.run(this, args); }
		catch (e) {   // serveur plus ancien, sans cette action admin
			if (/^Action inconnue/.test(e.message)) throw new Error(`/${c.name} n'est pas encore disponible sur ce serveur.`);
			throw e;
		}
		if (out) for (const l of [].concat(out)) this.chat.system(l);
		return true;
	}

	// suggestions pour le mot en cours de frappe (le curseur doit être en fin de ligne)
	async update() {
		const inp = this.chat.input, v = inp.value;
		if (!v.startsWith('/') || v.startsWith('//') || inp.selectionStart !== v.length) { this.hide(); return; }
		const { words, cmd } = this.split(v);
		const i = words.length - 1, cur = words[i], fc = fold(cur);
		let items = [], hint = '';
		if (i === 0) {
			items = COMMANDS.filter(c => c.name.startsWith(fc)).map(c => ({ word: c.name, label: '/' + c.name, sub: c.help, space: true }));
		} else if (cmd) {
			const a = cmd.spec[i - 1];
			hint = usage(cmd).split(' ').map((s, j) => j === i ? `<b>${s}</b>` : s).join(' ');
			if (a?.type === 'player') {
				const near = [...this.game.others.values()].map(o => o.pseudo).filter(Boolean);
				const seen = new Set(), add = (pseudo, sub, any) => { const k = fold(pseudo); if (!seen.has(k) && (any ? k.includes(fc) : k.startsWith(fc))) { seen.add(k); items.push({ word: pseudo, label: pseudo, sub, space: true }); } };
				for (const n of near) add(n, 'tout près');
				const req = v;
				if (cur.length >= 1) {
					const list = await this.search(cur);
					if (inp.value !== req) return;   // on a tapé entre-temps
					for (const p of list) add(p.pseudo, (p.online ? '● en ligne' : 'vu ' + ago(p.seen)) + (p.banned ? ' · banni' : ''), true);
				}
			} else if (a?.type === 'kube') {
				items = KUBES.filter(k => fold(k.label).startsWith(fold(cur.replace(/_/g, ' '))) || String(k.id) === cur).map(k => ({ word: k.word, label: k.label, sub: '#' + k.id, space: true }));
			} else if (a?.type === 'cmd') {
				items = COMMANDS.filter(c => c.name.startsWith(fc)).map(c => ({ word: c.name, label: c.name, sub: c.help }));
			} else if (a?.type === 'int' && /^z[xy]$/.test(a.name) && cur === '' && !this.game.museum) {
				const [zx, zy] = this.myZone();
				items = [{ word: a.name === 'zx' ? `${zx} ${zy}` : String(zy), label: a.name === 'zx' ? `${zx} ${zy}` : String(zy), sub: 'votre zone' }];
			}
		}
		this.list = items.slice(0, 8);
		this.sel = Math.min(this.sel, Math.max(0, this.list.length - 1));
		this.words = words;
		if (!this.list.length && !hint) { this.hide(); return; }
		const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
		this.box.innerHTML = (hint ? `<div class="chat-usage">${hint.replace(/<(?!\/?b>)/g, '&lt;')}</div>` : '')
			+ this.list.map((s, j) => `<div data-i="${j}" class="${j === this.sel ? 'on' : ''}"><span>${esc(s.label)}</span><i>${esc(s.sub || '')}</i></div>`).join('');
		this.box.style.display = 'block';
	}

	hide() { this.list = []; this.sel = 0; this.box.style.display = 'none'; }

	apply() {
		const s = this.list[this.sel];
		if (!s) return;
		const w = this.words.slice(0, -1);
		w.push(s.word);
		this.chat.input.value = '/' + w.join(' ') + (s.space ? ' ' : '');
		this.sel = 0;
		this.chat.input.focus();
		this.update();
	}

	// touches de l'autocomplétion : true si la touche a été prise
	key(e) {
		if (!this.chat.input.value.startsWith('/')) return false;
		if (e.key === 'Tab') { e.preventDefault(); if (this.list.length) { if (e.shiftKey) this.sel = (this.sel + this.list.length - 1) % this.list.length; this.apply(); } return true; }
		if (!this.list.length) return false;
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			this.sel = (this.sel + (e.key === 'ArrowDown' ? 1 : this.list.length - 1)) % this.list.length;
			this.update();
			return true;
		}
		if (e.key === 'Escape') { e.preventDefault(); this.hide(); return true; }
		return false;
	}
}
