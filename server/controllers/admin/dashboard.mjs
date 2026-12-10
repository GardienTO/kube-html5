// Admin : tableau de bord (chiffres et courbes), liste et fiche des joueurs, positions sur la carte.
import { fail } from '../../core/context.mjs';
import { jdec, isObj, vals, ts, ymd, time } from '../../core/values.mjs';
import { ONLINE_SECONDS } from '../../game/constants.mjs';
import { RENTAL_SELECT, rentalOut, rentalsAll } from '../../game/zones.mjs';
import { avatarUrl, history } from '../../game/players.mjs';

// en jeu = le jeu ouvert envoie sa position toutes les 2 s ; jeu fermé depuis 30 s = hors ligne
export const ONLINE = `pos_at > CURRENT_TIMESTAMP(3) - INTERVAL '${ONLINE_SECONDS}' SECOND`;

export function playerRow(r) {
	return {
		id: r.id, pseudo: r.pseudo, admin: !!r.is_admin, guest: !!r.is_guest, banned: !!r.banned, tokens: r.tokens,
		x: r.px, y: r.py, z: r.pz, zone: r.px === null ? null : [Math.floor(r.px / 32), Math.floor(r.py / 32)],
		taken: r.kubes_taken, placed: r.kubes_placed, found: r.kubes_found, power: r.power,
		created: ts(r.created_at), seen: ts(r.last_seen), online: !!r.online, score: r.cheat_score ?? 0,
	};
}

const DAYS = 30;
// nombre de lignes par jour sur les 30 derniers jours (jours sans rien compris) : [["2026-01-31", n], …]
async function series(ctx, table, col = 'created_at') {
	const rows = await ctx.db.rows(`SELECT CAST(${col} AS DATE) AS d, COUNT(*) AS n FROM ${table}
		WHERE ${col} >= CURRENT_DATE - INTERVAL '${DAYS}' DAY GROUP BY CAST(${col} AS DATE)`);
	const m = new Map(rows);
	const out = [], now = time();
	for (let i = DAYS; i >= 0; i--) { const d = ymd(now - i * 86400); out.push([d, m.get(d) ?? 0]); }
	return out;
}

export async function stats(ctx) {
	// une seule lecture de la table players pour ses compteurs
	const p = await ctx.db.one(`SELECT
		COUNT(*) FILTER (WHERE is_guest = 0) AS players, COUNT(*) FILTER (WHERE is_guest = 1) AS guests,
		COUNT(*) FILTER (WHERE ${ONLINE}) AS online, COUNT(*) FILTER (WHERE last_seen >= CURRENT_DATE) AS today,
		COUNT(*) FILTER (WHERE last_seen >= CURRENT_DATE - INTERVAL '7' DAY) AS week, COUNT(*) FILTER (WHERE banned = 1) AS banned,
		COALESCE(SUM(kubes_taken), 0) AS taken, COALESCE(SUM(kubes_placed), 0) AS placed, COALESCE(SUM(tokens), 0) AS tokens FROM players`);
	const [edits, editsToday, photos, forumPosts, zonePosts, rentals, top, ...curves] = await Promise.all([
		ctx.db.val('SELECT COUNT(*) FROM edit_log'),
		ctx.db.val('SELECT COUNT(*) FROM edit_log WHERE created_at >= CURRENT_DATE'),
		ctx.db.val('SELECT COUNT(*) FROM photos WHERE hidden = 0'),
		ctx.db.val('SELECT COUNT(*) FROM forum_posts WHERE hidden = 0'),
		ctx.db.val('SELECT COUNT(*) FROM zone_posts WHERE hidden = 0'),
		ctx.db.val('SELECT COUNT(*) FROM rentals WHERE until > CURRENT_TIMESTAMP'),
		ctx.db.all('SELECT id, pseudo, kubes_taken + kubes_placed AS n FROM players ORDER BY n DESC LIMIT 10'),
		series(ctx, 'players'), series(ctx, 'players', 'last_seen'), series(ctx, 'edit_log'), series(ctx, 'photos'), series(ctx, 'forum_posts'),
	]);
	return {
		players: p.players, guests: p.guests, online: p.online, today: p.today, week: p.week, banned: p.banned,
		edits, editsToday, taken: p.taken, placed: p.placed, photos, posts: forumPosts + zonePosts, rentals, tokens: p.tokens,
		series: { inscriptions: curves[0], actifs: curves[1], kubes: curves[2], photos: curves[3], messages: curves[4] },
		top,
	};
}

const SORTS = {
	cheat: 'cheat_score DESC', seen: 'last_seen DESC', new: 'id DESC', kubes: '(kubes_taken + kubes_placed) DESC', tokens: 'tokens DESC', pseudo: 'pseudo ASC',
};
// activité, d'après la dernière visite
const SEEN = d => `last_seen >= CURRENT_TIMESTAMP - INTERVAL '${d}' DAY`;
const ACTIVITY = {
	day: SEEN(1), week: SEEN(7), month: SEEN(30),
	idle: `last_seen < CURRENT_TIMESTAMP - INTERVAL '30' DAY`, idle90: `last_seen < CURRENT_TIMESTAMP - INTERVAL '90' DAY`, never: 'last_seen IS NULL',
};
const FILTERS = { online: ONLINE, admin: 'is_admin = 1', banned: 'banned = 1', guest: 'is_guest = 1', member: 'is_guest = 0', ...ACTIVITY };
export async function players(ctx) {
	let where = '1 = 1';
	const args = [];
	const q = ctx.str('q', 20);
	if (q !== '') { where += " AND LOWER(pseudo) LIKE LOWER(?) ESCAPE '\\'"; args.push('%' + q.replace(/[\\%_]/g, c => '\\' + c) + '%'); }
	const f = FILTERS[ctx.str('filter', 10)];
	if (f) where += ' AND ' + f;
	const order = SORTS[ctx.str('sort', 10)] ?? SORTS.seen;
	const page = Math.max(0, ctx.int('page'));
	const [total, rows] = await Promise.all([
		ctx.db.val(`SELECT COUNT(*) FROM players WHERE ${where}`, args),
		ctx.db.all(`SELECT id, pseudo, is_admin, is_guest, banned, tokens, px, py, pz, kubes_taken, kubes_placed, kubes_found, power, cheat_score,
			created_at, last_seen, (${ONLINE}) AS online FROM players WHERE ${where} ORDER BY ${order}, id LIMIT 50 OFFSET ?`, [...args, page * 50]),
	]);
	return { total, players: rows.map(playerRow) };
}

// nombre de joueurs inscrits (sans les visiteurs) par activité : une seule lecture de la table
export async function activity(ctx) {
	const r = await ctx.db.one(`SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE ${ONLINE}) AS online,
		${Object.entries(ACTIVITY).map(([k, w]) => `COUNT(*) FILTER (WHERE ${w}) AS ${k}`).join(', ')},
		COUNT(*) FILTER (WHERE created_at >= CURRENT_TIMESTAMP - INTERVAL '7' DAY) AS new7
		FROM players WHERE is_guest = 0`);
	const o = {};
	for (const [k, v] of Object.entries(r)) o[k] = Number(v);
	return o;
}

export async function player(ctx) {
	const p = await ctx.db.one(`SELECT *, (${ONLINE}) AS online FROM players WHERE id = ?`, [ctx.int('id')]);
	if (!p) fail('Joueur introuvable.', 404);
	const s0 = jdec(p.state, {}), s = isObj(s0) ? s0 : {};
	const [hist, photos, posts, edits, rentals] = await Promise.all([
		history(ctx, p.id),
		ctx.db.val('SELECT COUNT(*) FROM photos WHERE player_id = ? AND hidden = 0', [p.id]),
		ctx.db.val('SELECT COUNT(*) FROM forum_posts WHERE player_id = ? AND hidden = 0', [p.id]),
		ctx.db.val('SELECT COUNT(*) FROM edit_log WHERE player_id = ?', [p.id]),
		ctx.db.all(RENTAL_SELECT + ' WHERE r.player_id = ? AND r.until > CURRENT_TIMESTAMP', [p.id]),
	]);
	return {
		player: {
			...playerRow(p),
			items: jdec(p.items), lastIp: p.last_ip, avatar: avatarUrl(p),
			inv: p.is_admin || p.inv === null ? s.inv ?? [] : jdec(p.inv, []), stats: s.stats ?? [], discovered: vals(s.discovered).length,
			history: hist, photos, posts, edits, rentals: rentals.map(rentalOut),
		},
	};
}

export async function positions(ctx) {
	const rows = await ctx.db.all(`SELECT id, pseudo, px, py, pz, is_admin, (${ONLINE}) AS online, last_seen FROM players
		WHERE px IS NOT NULL AND last_seen >= CURRENT_TIMESTAMP - INTERVAL '30' DAY ORDER BY id`);
	return {
		players: rows.map(r => ({ id: r.id, pseudo: r.pseudo, x: r.px, y: r.py, z: r.pz, admin: !!r.is_admin, online: !!r.online, seen: ts(r.last_seen) })),
		rentals: await rentalsAll(ctx),
	};
}

// rendu des joueurs vus sur 7 jours (montre Kwatch, Mode HD) : une seule lecture, quand l'admin ouvre le tableau de bord
export async function gfx(ctx) {
	const rows = await ctx.db.all(`SELECT id, pseudo, gfx, last_seen, CASE WHEN ${ONLINE} THEN 1 ELSE 0 END AS online FROM players
		WHERE gfx >= 8 AND last_seen >= CURRENT_TIMESTAMP - INTERVAL '7' DAY ORDER BY online DESC, last_seen DESC LIMIT 500`);
	const online = {}, week = {};
	for (const r of rows) for (const c of r.online ? [online, week] : [week]) {
		c[r.gfx & 3] = (c[r.gfx & 3] || 0) + 1;
		if (r.gfx & 4) c.hd = (c.hd || 0) + 1;
		c.all = (c.all || 0) + 1;
	}
	return { online, week, list: rows.map(r => ({ id: r.id, pseudo: r.pseudo, gfx: r.gfx, online: !!r.online, seen: ts(r.last_seen) })) };
}
