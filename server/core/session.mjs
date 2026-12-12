// Sessions des joueurs : cookie KUBESESS (256 bits au hasard, illisible par le JavaScript de la page), gardé 60 jours après la
// dernière visite. La base ne garde que son empreinte SHA-256 (table sessions) : une copie de la base ne permet pas de se
// connecter à la place d'un joueur. Les sessions servies récemment restent aussi en mémoire (une lecture de la base de moins par
// requête). Données gardées : joueur connecté (pid), version de ses sessions (sv), demande de connexion Eternaltwin en cours.
// « undo » (dernier kube annulable, touche U) et « rate » (cadence des kubes) ne vont jamais en base : ils ne valent que quelques
// secondes, et un redémarrage du serveur ne fait que les remettre à zéro.
import crypto from 'node:crypto';
import { BASE } from '../config.mjs';
import { ymdhis } from './values.mjs';

export const COOKIE = 'KUBESESS';
const LIFE = 60 * 86400 * 1000;      // ms
const REFRESH = 86400 * 1000;        // date de fin repoussée (et cookie renvoyé) au plus une fois par jour
const VOLATILE = new Set(['undo', 'rate']);
const MEM_MAX = 50000;

const mem = new Map();       // empreinte -> { id, data, vol, saved, expires }
const loading = new Map();   // empreinte -> lecture en cours dans la base

const hash = token => crypto.createHash('sha256').update(token).digest('hex');
const validToken = t => typeof t === 'string' && /^[A-Za-z0-9_-]{43}$/.test(t);

function remember(e) {
	mem.delete(e.id);
	mem.set(e.id, e);
	if (mem.size > MEM_MAX) mem.delete(mem.keys().next().value);   // la moins récemment servie
}

export class Session {
	constructor(entry, token) {
		this.entry = entry;          // null : pas encore de session (créée seulement si on y écrit)
		this.token = entry ? token : null;
		this.data = entry ? entry.data : {};
		this.vol = entry ? entry.vol : {};
		this.regen = false;
		this.destroyed = false;
		this.pat = false;            // session d'un jeton d'accès personnel : jamais enregistrée, jamais de cookie
	}
	get(k) { return VOLATILE.has(k) ? this.vol[k] : this.data[k]; }
	set(k, v) { if (VOLATILE.has(k)) this.vol[k] = v; else this.data[k] = v; }
	del(k) { if (VOLATILE.has(k)) delete this.vol[k]; else delete this.data[k]; }
	clear() { for (const k of Object.keys(this.data)) delete this.data[k]; for (const k of Object.keys(this.vol)) delete this.vol[k]; }
	// nouvel identifiant, mêmes données (connexion : un identifiant connu avant ne sert plus à rien)
	regenerate() { this.regen = true; }
	destroy() { this.destroyed = true; this.clear(); }
}

// session du cookie (ou une session vide, créée au premier enregistrement)
export async function open(db, token) {
	if (!validToken(token)) return new Session(null);
	const id = hash(token);
	let e = mem.get(id);
	if (!e) {
		let p = loading.get(id);
		if (!p) {
			p = db.one('SELECT data, expires FROM sessions WHERE id = ? AND expires > CURRENT_TIMESTAMP', [id])
				.then(r => {
					if (!r || mem.has(id)) return mem.get(id) ?? null;
					let data;
					try { data = JSON.parse(r.data); } catch { data = {}; }
					const e = { id, data: data && typeof data === 'object' ? data : {}, vol: {}, saved: r.data, expires: Date.parse(r.expires.replace(' ', 'T') + 'Z') };
					remember(e);
					return e;
				})
				.finally(() => loading.delete(id));
			loading.set(id, p);
		}
		e = await p;
	} else remember(e);
	if (e && e.expires <= Date.now()) { mem.delete(id); e = null; }
	return new Session(e, token);
}

// session d'un jeton d'accès personnel (core/pat.mjs) : le joueur du jeton, et ses données volatiles (undo, rate) gardées en
// mémoire avec le jeton
export function patSession({ pid, sv, vol }) {
	const s = new Session(null);
	s.data = { pid, sv };
	s.vol = vol;
	s.pat = true;
	return s;
}

// enregistre la session à la fin de la requête ; cookie(valeur | null) pose ou efface le cookie
export async function commit(db, s, cookie) {
	if (s.pat) return;
	if (s.destroyed) {
		if (s.entry) { mem.delete(s.entry.id); await db.q('DELETE FROM sessions WHERE id = ?', [s.entry.id]); }
		if (s.token) cookie(null);
		return;
	}
	const json = JSON.stringify(s.data);
	const now = Date.now();
	if (!s.entry || s.regen) {
		if (!s.entry && json === '{}') return;   // rien à garder : pas de session (ni cookie) pour un simple visiteur
		if (s.entry) { mem.delete(s.entry.id); await db.q('DELETE FROM sessions WHERE id = ?', [s.entry.id]); }
		const token = crypto.randomBytes(32).toString('base64url');
		const e = { id: hash(token), data: s.data, vol: s.vol, saved: json, expires: now + LIFE };
		await db.q('INSERT INTO sessions (id, data, expires) VALUES (?, ?, ?)', [e.id, json, ymdhis(e.expires / 1000)]);
		remember(e);
		s.entry = e; s.token = token; s.regen = false;
		cookie(token);
		return;
	}
	const e = s.entry;
	const renew = e.expires - now < LIFE - REFRESH;
	if (json !== e.saved || renew) {
		if (renew) e.expires = now + LIFE;
		await db.q('UPDATE sessions SET data = ?, expires = ? WHERE id = ?', [json, ymdhis(e.expires / 1000), e.id]);
		e.saved = json;
		if (renew) cookie(s.token);
	}
}

export const cookieOptions = secure => ({ path: BASE, httpOnly: true, sameSite: 'lax', secure, maxAge: LIFE });

// ménage : sessions finies
export async function prune(db) {
	const now = Date.now();
	for (const [id, e] of mem) if (e.expires <= now) mem.delete(id);
	return (await db.q('DELETE FROM sessions WHERE expires < CURRENT_TIMESTAMP')).rowCount;
}
