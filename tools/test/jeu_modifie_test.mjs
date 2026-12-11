// Essai : ce qu'un jeu modifié (qui parle directement à l'API et au temps réel) peut faire accepter au serveur.
// Chaque partie joue une triche, puis un joueur normal dans la même situation (il ne doit jamais être refusé ni noté).
// Serveur SANS Eternaltwin, base de TEST. usage : node tools/test/jeu_modifie_test.mjs [http://localhost:8081/kube/]
import pg from 'pg';
import WebSocket from 'ws';
import { Ctx } from '../../server/core/context.mjs';
import { worldBlocks } from '../../server/game/world.mjs';
import { START_ZONES } from '../../server/game/constants.mjs';
const SITE = (process.argv[2] || 'http://localhost:8081/kube/').replace(/\/?$/, '/');
const db = new pg.Client({ connectionString: process.env.KUBE_DB_URL });
await db.connect();
const un = async (q, a = []) => (await db.query(q, a)).rows[0];
let fails = 0;
const ok = (cond, what, extra) => { console.log((cond ? 'OK   ' : 'RATÉ ') + what + (extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!cond) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const V = 6 * Math.SQRT2 * 1.03;   // vitesse maximale sans Baskets

class Joueur {
	constructor() { this.cookie = ''; }
	async raw(a, b = {}) {
		const r = await fetch(SITE + 'api/' + a, { method: 'POST', headers: { 'X-Kube': '1', 'Content-Type': 'application/json', Cookie: this.cookie }, body: JSON.stringify(b) });
		for (const c of r.headers.getSetCookie()) this.cookie = (this.cookie ? this.cookie + '; ' : '') + c.split(';')[0];
		return r;
	}
	async call(a, b = {}) { return (await this.raw(a, b)).json(); }
	async jouer() { const r = await this.call('play', { tz: -60 }); this.play = r.play; this.rt = r.rt; return r; }
	poll(x, y, z, plus = {}) { return this.call('poll', { rev: 1, play: this.play, pos: [x, y, z, 0], ...plus }); }
	set(edits) { return this.call('set', { play: this.play, edits }); }
	save(state, plus = {}) { return this.call('save', { play: this.play, owner: this.id, state: { stats: {}, ...state }, ...plus }); }
	ligne() { return un('SELECT * FROM players WHERE id = $1', [this.id]); }
	async notes() { return (await db.query('SELECT kind, detail FROM cheat_log WHERE player_id = $1 ORDER BY id', [this.id])).rows.map(r => r.kind + ' : ' + r.detail); }
	// tuiles accordées : liste de vrai / faux
	async tuiles(t, p) {
		const b = Buffer.from(await (await this.raw('tiles', { t: t.flat(), p })).arrayBuffer()), out = [];
		for (let i = 0, o = 10, n = b.readUInt16LE(8); i < n; i++) {
			const oui = b[o + 8]; o += 9;
			if (oui) { o += 4 + b.readUInt32LE(o); o += 4 + 3 * b.readUInt32LE(o); }
			out.push(!!oui);
		}
		return out;
	}
}
async function nouveau(nom) {
	await db.query("UPDATE players SET created_at = created_at - INTERVAL '2 hours'");
	const j = new Joueur();
	j.pseudo = nom + Math.random().toString(36).slice(2, 7);
	const r = await j.call('register', { pseudo: j.pseudo, pass: 'motdepasse123' });
	if (r.error) throw new Error('register : ' + r.error);
	j.id = (await un('SELECT id FROM players WHERE pseudo = $1', [j.pseudo])).id;
	return j;
}
// colonne du monde : hauteur où poser les pieds (premier kube vide au-dessus du plus haut kube plein), et le kube dessous
const ctx = new Ctx({}, null);
async function colonne(x, y) {
	const c = [];
	for (let k = 0; k < 32; k++) c.push([Math.floor(x), Math.floor(y), k]);
	const w = [...(await worldBlocks(ctx, c)).values()];
	let h = 31;
	while (h > 0 && !w[h]) h--;
	return { z: h + 1, kube: w[h] };
}
// terre ferme la plus proche de (x, y)
async function terre(x, y, rmax = 90) {
	for (let r = 0; r <= rmax; r += 3) for (let a = 0; a < 16; a++) {
		const px = Math.floor(x + r * Math.cos(a * Math.PI / 8)) + 0.5, py = Math.floor(y + r * Math.sin(a * Math.PI / 8)) + 0.5, c = await colonne(px, py);
		if (c.kube && c.kube !== 2 && c.kube !== 54 && c.z < 28) return [px, py, c.z];
	}
	throw new Error('pas de terre près de ' + [x, y]);
}
const ILE = [START_ZONES[1][0] * 32 + 16, START_ZONES[1][1] * 32 + 16];
const T = await terre(...ILE);
const depart = async nom => { const j = await nouveau(nom); await j.jouer(); const p = await j.poll(...T); if (p.correct) throw new Error('départ refusé ' + JSON.stringify(p)); return j; };
// met un joueur en pleine partie à un endroit précis, réserve de vitesse choisie
const poser = (j, x, y, z, carry = 0) => db.query(`UPDATE players SET px = $1, py = $2, pz = $3, pos_at = now() AT TIME ZONE 'utc', pos_last = now() AT TIME ZONE 'utc',
	vis_x = NULL, vis_y = NULL, vis_at = NULL, ac_carry = $4, ac_swim = 0, ac_air = 0, safe_x = $1, safe_y = $2, safe_z = $3 WHERE id = $5`, [x, y, z, carry, j.id]);
// prise d'une case vide très haut au-dessus de la tête : toujours refusée (« prise »), mais la position annoncée, elle, est jugée
const rien = (x, y, z) => [Math.floor(x), Math.floor(y), Math.min(31, Math.floor(z) + 5), 0, 0, 0, x, y, z];
const parties = {};

// 1. vitesse : des kubes « pris » à la chaîne, chacun avec une position 7,9 kubes plus loin
parties.vitesse = async () => {
	const j = await depart('Vite'), t0 = Date.now();
	let x = T[0], n = 0;
	for (let i = 0; i < 60; i++) { const s = await j.set([rien(x + 7.9, T[1], T[2])]); if (s.refused?.[0]?.[3] !== 'portee') { x += 7.9; n++; } }
	const l = await j.ligne(), d = l.px - T[0], s = (Date.now() - t0) / 1000;
	ok(d <= V * (s + 5) + 12, `positions annoncées avec des kubes : ${d.toFixed(0)} kubes en ${s.toFixed(1)} s (la course la plus rapide : ${(V * s).toFixed(0)}, + 5 s de réserve)`, { acceptées: n });
};
// 2. polls plus serrés que le temps qui passe
parties.polls = async () => {
	const j = await depart('Poll');
	await poser(j, ...T, 0);
	const t0 = Date.now();
	let x = T[0];
	for (let i = 0; i < 400; i++) { const r = await j.poll(x + 0.42, T[1], T[2]); if (r.correct) break; x += 0.42; }
	const s = (Date.now() - t0) / 1000, d = x - T[0];
	ok(d <= V * s * 1.1 + 4, `polls à la chaîne : ${d.toFixed(0)} kubes en ${s.toFixed(1)} s (maximum ${(V * s).toFixed(0)})`);
};
// 3. point de réveil déplacé : balise de retour, et départ du lendemain n'importe où
parties.reveil = async () => {
	const j = await depart('Reveil'), loin = [T[0] + 3000, T[1] + 3000, 20];
	await j.save({ dayStart: { x: T[0], y: T[1], z: T[2] } });
	await poser(j, ...loin);
	await j.save({ dayStart: { x: loin[0], y: loin[1], z: loin[2] } });
	const ds = JSON.parse((await j.ligne()).state).dayStart;
	ok(!!ds && Math.hypot(ds.x - T[0], ds.y - T[1]) < 40, 'le réveil reste là où la journée a commencé', ds);
	// le lendemain
	await db.query(`UPDATE players SET start_day = to_char(now() - INTERVAL '1 day', 'YYYY-MM-DD'), pos_last = pos_last - INTERVAL '1 day' WHERE id = $1`, [j.id]);
	await j.save({ dayStart: { x: loin[0], y: loin[1], z: loin[2] } });
	await j.jouer();
	const r = await j.poll(...loin);
	ok(!!r.correct, 'le lendemain, partie commencée en pleine nature : refusée', r.correct ?? 'acceptée');
	// joueur normal : même jour, page rechargée, il reprend ; noyé, il se réveille à son départ
	const n = await depart('Normal');
	await n.save({ dayStart: { x: T[0], y: T[1], z: T[2] } });
	await poser(n, T[0] + 300, T[1], 20);
	await n.jouer();
	ok(!(await n.poll(T[0] + 300, T[1], 20)).correct, 'joueur normal : page rechargée le même jour, il reprend sur place');
	await wait(1500);
	const w = await n.poll(T[0] + 1, T[1], T[2]);
	ok(!w.correct, 'joueur normal : noyé, il se réveille à son départ du jour', w.correct ?? undefined);
	ok((await n.notes()).length === 0, 'joueur normal : aucune note', await n.notes());
};
// 4. compte neuf : position inventée par une sauvegarde
parties.neuf = async () => {
	const j = await nouveau('Neuf');
	await j.jouer();
	await j.save({ px: 5000.5, py: 5000.5, pz: 20 });
	const l = await j.ligne(), m = await j.call('map_zones');
	ok(l.px === null || Math.hypot(l.px - 5000, l.py - 5000) > 100, 'compte neuf : la sauvegarde ne place pas le joueur n\'importe où', [l.px, l.py]);
	ok(!(m.zones || []).includes('156,156'), 'compte neuf : pas de carte autour d\'un endroit inventé');
};
// 5. radar : demandes de tuiles de plus en plus loin, sans bouger
parties.radar = async () => {
	const j = await nouveau('Radar');
	await j.jouer();
	await poser(j, -3200.5, 2688.5, 20);
	await wait(300);
	const t0 = Date.now();
	let x = -3200.5, vu = 0;
	for (let i = 0; i < 120; i++) {
		x += 6;
		const bord = Math.floor((x + 100) / 16);
		if ((await j.tuiles([[bord, 168]], [x, 2688.5]))[0]) vu = bord * 16 + 3200; else x -= 6;
	}
	const s = (Date.now() - t0) / 1000;
	ok(vu <= 102 + V * (s + 1) + 20, `tuiles demandées de proche en proche : vu jusqu'à ${vu} kubes en ${s.toFixed(1)} s sans bouger (normal : 102 + ${(V * s).toFixed(0)})`);
};
// 6. avant la première position : kubes pris tout autour des îles de départ
parties.avant = async () => {
	const j = await nouveau('Avant');
	await j.jouer();
	const l = [];
	for (const [zx, zy, n] of START_ZONES) if (!n) for (const d of [-60, 60]) l.push([zx * 32 + 16.5 + d, zy * 32 + 16.5, 20]);
	const s = await j.set(l.map(p => rien(...p))), pris = l.length - s.refused.filter(r => r[3] === 'portee').length;
	ok(pris <= 1, `avant la première position : ${pris} endroits différents acceptés dans le même envoi (sur ${l.length})`);
	// joueur normal : il clique avant son premier envoi de position
	const n = await nouveau('Presse');
	await n.jouer();
	const s2 = await n.set([rien(...T)]), s3 = await n.set([rien(T[0] + 1, T[1], T[2])]), p = await n.poll(T[0] + 2, T[1], T[2]);
	ok(s2.refused?.[0]?.[3] === 'prise' && s3.refused?.[0]?.[3] === 'prise' && !p.correct, 'joueur normal : il clique avant son premier envoi de position', [s2.refused, s3.refused, p.correct]);
	ok((await n.notes()).length === 0, 'joueur normal : aucune note', await n.notes());
};
// 7. départ loin de l'île
parties.ile = async () => {
	for (const d of [550, 300]) {
		const j = await nouveau('Ile');
		await j.jouer();
		const r = await j.poll(ILE[0] + d, ILE[1], 20);
		ok(!!r.correct, `départ à ${d} kubes du centre de l'île : refusé`, r.correct ? undefined : 'accepté');
	}
	for (const [zx, zy, need] of START_ZONES) {
		if (need) continue;
		const j = await nouveau('Bord'), t = await terre(zx * 32 + 16, zy * 32 + 16);
		await j.jouer();
		const r = await j.poll(...t);
		ok(!r.correct, `joueur normal : départ sur l'île [${zx}][${zy}]`, r.correct ?? undefined);
	}
};
// 8. Téléport : arriver sur un Téléport sans en avoir pris un
parties.teleport = async () => {
	const y = Math.floor(T[1]), x0 = Math.floor(T[0]);
	const tp = async (x, z) => db.query(`INSERT INTO world_edits (gx, gy, addr, block) VALUES ($1, $2, $3, 71) ON CONFLICT (gx, gy, addr) DO UPDATE SET block = 71`,
		[Math.floor(x / 256), Math.floor(y / 256), (x & 255) | ((y & 255) << 8) | (z << 16)]);
	// un seul Téléport, à 400 kubes
	await tp(x0 + 400, 25);
	const j = await depart('Tele');
	await poser(j, ...T, 0);
	await wait(1000);
	const r = await j.poll(x0 + 400.5, y + 0.5, 26, { tp: [x0 + 400.5, y + 0.5, 25.01], tpn: 3 });
	ok(!!r.correct, 'arrivée sur un Téléport à 400 kubes, sans Téléport au départ : refusée', r.correct ? undefined : 'acceptée');
	// vraie chaîne de Téléports, tous les 90 kubes sur la même ligne : 2 puis 4 sauts
	for (const d of [0, 90, 180, 270, 360]) await tp(x0 + 2 + d, 24);
	const n = await depart('Chaine');
	await poser(n, x0 + 2.5, y + 0.5, 25, 0);
	await wait(1000);
	const a = await n.poll(x0 + 2.5 + 180, y + 0.5, 25, { tp: [x0 + 2.5 + 180, y + 0.5, 24.01], tpn: 2 });
	ok(!a.correct, 'joueur normal : deux Téléports pris à la suite', a.correct ?? undefined);
	await wait(1000);
	const b = await n.poll(x0 + 2.5 + 363, y + 0.5, 25, { tp: [x0 + 2.5 + 360, y + 0.5, 24.01], tpn: 2 });
	ok(!b.correct, 'joueur normal : deux autres, puis quelques pas', b.correct ?? undefined);
	const st = await n.ligne();
	ok(st.st_tp === 4 && (await n.notes()).length === 0, 'joueur normal : 4 téléportations comptées, aucune note', [st.st_tp, await n.notes()]);
	// il pose un kube juste après l'arrivée, avant son envoi de position
	await wait(600);
	const c = await n.set([rien(x0 + 2.5 + 270, y + 0.5, 25)]);
	ok(c.refused?.[0]?.[3] === 'prise', 'joueur normal : un kube juste après un Téléport', c.refused);
	const e = await n.poll(x0 + 2.5 + 271, y + 0.5, 25, { tp: [x0 + 2.5 + 270, y + 0.5, 24.01], tpn: 1 });
	ok(!e.correct && (await n.notes()).length === 0, 'joueur normal : position suivante acceptée', [e.correct, await n.notes()]);
	await db.query('DELETE FROM world_edits WHERE block = 71');
};
// 9. Dolmens touchés de loin, dans toutes les directions, sans bouger
parties.dolmens = async () => {
	const j = await depart('Dolmen'), l = [];
	for (const [dx, dy] of [[80, 0], [-80, 0], [0, 80], [0, -80]]) {
		const x = Math.floor(T[0] + dx), y = Math.floor(T[1] + dy);
		await db.query(`INSERT INTO world_edits (gx, gy, addr, block) VALUES ($1, $2, $3, 56) ON CONFLICT (gx, gy, addr) DO UPDATE SET block = 56`, [Math.floor(x / 256), Math.floor(y / 256), (x & 255) | ((y & 255) << 8) | (28 << 16)]);
		l.push([x, y]);
	}
	await poser(j, ...T, 0);
	await wait(8200);
	let n = 0;
	for (const [x, y] of l) { const r = await j.call('dolmen', { play: j.play, x, y, z: 28, pos: [x + (x > T[0] + 9 ? -10 : x < T[0] - 9 ? 10 : 0), y + (y > T[1] + 9 ? -10 : y < T[1] - 9 ? 10 : 0), T[2]] }); if (r.ok) n++; }
	ok(n <= 1, `Dolmens à 80 kubes au nord, au sud, à l'est et à l'ouest : ${n} touchés en même temps`);
	await db.query('DELETE FROM world_edits WHERE block = 56');
};
// 10. monter dans les airs, 1,5 kube à chaque envoi
parties.monter = async () => {
	const j = await depart('Monte');
	let z = T[2];
	for (let i = 0; i < 12 && z < 29; i++) { const s = await j.set([rien(T[0], T[1], z + 1.5)]); if (s.refused?.[0]?.[3] === 'portee') break; z += 1.5; }
	ok(z - T[2] < 4, `monté de ${(z - T[2]).toFixed(1)} kubes sans rien sous les pieds`);
};
// une côte : de la terre, puis 130 kubes d'eau d'affilée vers l'est
async function trouverCote() {
	let cote = null;
	for (let k = 0; k < 400 && !cote; k++) {
		const x = ILE[0] - 400 + (k % 20) * 40, y = ILE[1] - 400 + Math.floor(k / 20) * 40;
		let eau = true;
		for (let d = 0; d <= 130 && eau; d += 5) { const c = await colonne(x + d, y); eau = c.kube === 2 || !c.kube; }
		if (eau) cote = [x + 0.5, y + 0.5, (await colonne(x, y)).z];
	}
	return cote;
}
// 11. traverser la mer : pas de noyade quand la position arrive avec des kubes
parties.mer = async () => {
	const cote = await trouverCote();
	if (!cote) { ok(false, 'pas de mer trouvée'); return; }
	const j = await depart('Mer');
	await poser(j, ...cote, 0);
	let x = cote[0];
	for (let i = 0; i < 14; i++) { await wait(1000); const s = await j.set([rien(x + 8, cote[1], cote[2])]); if (s.refused?.[0]?.[3] === 'portee') continue; if ((await j.ligne()).px < x + 7) break; x += 8; }
	const l = await j.ligne(), n = await j.notes();
	ok(l.px - cote[0] < 60 && x - cote[0] < 60, `traversée de la mer sans Slip : ${(x - cote[0]).toFixed(0)} kubes loin de la terre (maximum du jeu : 32)`, n);
};
// 12. temps réel : voir les joueurs d'ailleurs en cessant d'envoyer sa position à l'API
parties.relais = async () => {
	const loin = await depart('Cible'), j = await depart('Espion');
	const P = [T[0] + 520, T[1], 20];
	const ouvrir = async q => { const ws = new WebSocket(SITE.replace('http', 'ws') + 'ws'), recu = []; ws.on('message', m => recu.push(JSON.parse(m))); await new Promise(r => ws.on('open', r)); ws.send(JSON.stringify({ t: 'hello', token: q.rt })); await wait(300); return { ws, recu, pos: (x, y, z) => ws.send(JSON.stringify({ t: 'pos', x, y, z, a: 0, s: 0 })) }; };
	const a = await ouvrir(loin), b = await ouvrir(j);
	await poser(loin, ...P);
	await loin.poll(...P);
	await j.poll(...T);
	b.pos(...T);
	// la cible continue à jouer, l'espion n'envoie plus rien à l'API pendant 20 s
	for (let i = 0; i < 10; i++) { await wait(2000); await loin.poll(...P); a.pos(P[0] + (i % 2) / 10, P[1], P[2]); b.pos(T[0] + i / 10, T[1], T[2]); }
	b.recu.length = 0;
	b.pos(P[0] - 20, P[1], P[2]);
	await wait(1500);
	const vu = b.recu.some(m => m.t === 'ps' && m.l.some(o => o[0] === loin.id));
	ok(!vu, 'temps réel : un joueur à 520 kubes n\'est pas visible en cessant d\'envoyer sa position');
	a.ws.close(); b.ws.close();
};
// 13. joueur normal : court en posant et prenant des kubes, envois en retard puis d'un coup (réseau qui bloque 1,5 s)
parties.normal = async () => {
	for (const baskets of [0, 3]) {
		const j = await depart('Court');
		if (baskets) await db.query(`UPDATE players SET items = '{"baskets":3}' WHERE id = $1`, [j.id]);
		const v = 6 * (baskets + 1), y = T[1];
		let refus = 0, corr = 0, n = 0;
		const t0 = Date.now(), ici = t => T[0] + 40 * Math.sin(v * t / 40);   // va-et-vient au-dessus de l'île
		let dernier = t0, lot = [], bloque = 0;
		while (Date.now() - t0 < 14000) {
			await wait(120);
			const t = (Date.now() - t0) / 1000, x = ici(t);
			lot.push(rien(x, y, T[2]));
			if (Date.now() < bloque) continue;
			if (n % 25 === 24) bloque = Date.now() + 1500;
			const s = await j.set(lot); lot = []; n++;
			refus += (s.refused || []).filter(e => e[3] === 'portee').length;
			if (Date.now() - dernier >= 2000) { dernier = Date.now(); if ((await j.poll(ici((Date.now() - t0) / 1000), y, T[2])).correct) corr++; }
		}
		const notes = (await j.notes()).filter(d => !/^(vol|nage)/.test(d));   // il « court » tout droit au-dessus du relief : le vol ne compte pas ici
		ok(refus === 0 && corr === 0 && notes.length === 0, `joueur normal, Baskets ${baskets} : court et construit 14 s, réseau qui bloque`, { refus, corr, notes });
	}
};

// 14. joueur normal : nage 13 s (moins que son souffle) en essayant de prendre des kubes ; puis rebondit sur un Ressort
parties.nageur = async () => {
	const cote = await trouverCote(), j = await depart('Nage');
	await poser(j, ...cote, 0);
	const t0 = Date.now();
	let refus = 0, corr = 0, dernier = t0;
	while (Date.now() - t0 < 13000) {
		await wait(150);
		const x = cote[0] + 1.8 * (Date.now() - t0) / 1000;
		refus += (await j.set([rien(x, cote[1], cote[2])])).refused.filter(e => e[3] === 'portee').length;
		if (Date.now() - dernier >= 2000) { dernier = Date.now(); if ((await j.poll(x, cote[1], cote[2])).correct) corr++; }
	}
	ok(refus === 0 && corr === 0 && !(await j.notes()).length, 'joueur normal : nage 23 kubes en visant des kubes', { refus, corr, notes: await j.notes() });
};
parties.ressort = async () => {
	const j = await depart('Saut'), x = Math.floor(T[0]), y = Math.floor(T[1]), z = T[2];
	await db.query(`INSERT INTO world_edits (gx, gy, addr, block) VALUES ($1, $2, $3, 72) ON CONFLICT (gx, gy, addr) DO UPDATE SET block = 72`, [Math.floor(x / 256), Math.floor(y / 256), (x & 255) | ((y & 255) << 8) | (z << 16)]);
	await poser(j, T[0], T[1], z + 1, 0);
	const t0 = Date.now();
	let corr = 0, dernier = t0;
	while (Date.now() - t0 < 12000) {
		await wait(130);
		const t = ((Date.now() - t0) / 1000) % 1.4, h = Math.max(0, 8.2 - 8.2 * ((t - 0.7) / 0.7) ** 2);
		await j.set([rien(T[0], T[1], z + 1 + h)]);
		if (Date.now() - dernier >= 2000) { dernier = Date.now(); if ((await j.poll(T[0], T[1], z + 1 + h)).correct) corr++; }
	}
	ok(corr === 0 && !(await j.notes()).length, 'joueur normal : rebondit 12 s sur un Ressort en visant des kubes', { corr, notes: await j.notes() });
	await db.query('DELETE FROM world_edits WHERE block = 72');
};
// 15. joueur normal : court en rond sans s'arrêter, en diagonale (la plus grande vitesse du jeu), envois irréguliers
parties.rond = async () => {
	for (const baskets of [0, 3]) {
		const j = await depart('Rond');
		if (baskets) await db.query(`UPDATE players SET items = '{"baskets":3}' WHERE id = $1`, [j.id]);
		const v = 6 * (baskets + 1) * Math.SQRT2, R = 20, t0 = Date.now(), ici = () => { const a = v * (Date.now() - t0) / 1000 / R; return [T[0] - R + R * Math.cos(a), T[1] + R * Math.sin(a), T[2]]; };
		let refus = 0, corr = 0, dernier = t0;
		while (Date.now() - t0 < 16000) {
			await wait(60 + Math.random() * 500);
			const p = ici();
			await wait(Math.random() * 150);   // trajet de l'envoi
			refus += (await j.set([rien(...p)])).refused.filter(e => e[3] === 'portee').length;
			if (Date.now() - dernier >= 2000) { dernier = Date.now(); const q = ici(); await wait(Math.random() * 150); if ((await j.poll(...q)).correct) corr++; }
		}
		const notes = (await j.notes()).filter(d => !/^(vol|nage)/.test(d));
		ok(refus === 0 && corr === 0 && !notes.length, `joueur normal, Baskets ${baskets} : 16 s à la vitesse maximale du jeu`, { refus, corr, notes });
	}
};

// 16. joueur normal : sa journée, avec les mêmes envois que le site (menu « choisir », Dématérialisateur, zone louée, lendemain)
parties.journee = async () => {
	const j = await nouveau('Jour'), wake = async () => JSON.parse((await j.ligne()).state).dayStart;
	const menu = async (plus = {}) => { const r = await j.call('save', { owner: j.id, menu: 1, state: { version: 2, stats: {}, inv: {}, dayStart: null, ...plus } }); if (r.error) throw new Error('menu : ' + r.error); };
	const pres = (a, b, d = 1) => !!a && Math.hypot(a.x - b[0], a.y - b[1]) <= d;
	const partie = async p => { await j.jouer(); await j.save({ version: 2, px: p[0], py: p[1], pz: p[2], dayStart: { x: p[0], y: p[1], z: p[2] } }); return j.poll(...p); };
	const A = T, B = await terre(START_ZONES[3][0] * 32 + 16, START_ZONES[3][1] * 32 + 16);
	await menu({ spawn: 'automne' });
	ok(!(await partie(A)).correct && pres(await wake(), A), 'journée : premier départ, réveil sur l\'île choisie', await wake());
	ok((await j.call('dtc', { price: 0 })).ok, 'journée : Dématérialisateur utilisé');
	await menu({ spawn: 'x' });
	ok((await wake() ?? null) === null, 'journée : le menu efface l\'ancien réveil', await wake());
	ok(!(await partie(B)).correct && pres(await wake(), B), 'journée : départ sur une autre île, réveil là-bas', await wake());
	await poser(j, B[0] + 200, B[1], 20);
	await wait(600);
	ok(!(await j.poll(...B)).correct, 'journée : noyé, il se réveille sur la nouvelle île');
	// zone louée où il peut dormir, le lendemain
	const Z = [Math.floor(B[0] / 32) + 6, Math.floor(B[1] / 32)], C = [Z[0] * 32 + 16.5, Z[1] * 32 + 16.5, 31];
	await db.query(`INSERT INTO rentals (zx, zy, player_id, until) VALUES ($1, $2, $3, now() + INTERVAL '3 days') ON CONFLICT (zx, zy) DO UPDATE SET player_id = EXCLUDED.player_id, until = EXCLUDED.until`, [...Z, j.id]);
	await db.query(`UPDATE players SET start_day = to_char(now() - INTERVAL '1 day', 'YYYY-MM-DD'), energy_day = CURRENT_DATE - 1, pos_last = pos_last - INTERVAL '1 day', dtc_day = NULL WHERE id = $1`, [j.id]);
	const s0 = JSON.parse((await j.ligne()).state); s0.dayStart.d = '2026-01-01';   // réveil de la veille
	await db.query('UPDATE players SET state = $1 WHERE id = $2', [JSON.stringify(s0), j.id]);
	await wait(1100);   // les locations sont gardées une seconde en mémoire
	await menu({ px: C[0], py: C[1], pz: C[2] });
	ok(!(await partie(C)).correct && pres(await wake(), C), 'journée : le lendemain, il dort dans sa zone louée, réveil là', await wake());
	ok((await j.notes()).length === 0, 'journée : aucune note', await j.notes());
	await db.query('DELETE FROM rentals WHERE player_id = $1', [j.id]);
};

const choix = process.argv.slice(3);
for (const [k, f] of Object.entries(parties)) {
	if (choix.length && !choix.includes(k)) continue;
	try { await f(); } catch (e) { ok(false, k + ' : ' + e.message); }
}
await ctx.close();
console.log(fails ? `${fails} essai(s) raté(s)` : 'Tout est bon');
process.exit(fails ? 1 : 0);
