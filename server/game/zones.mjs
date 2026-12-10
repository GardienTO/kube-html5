// Zones 32 x 32 : zones publiques (îles de départ) et zones louées par les joueurs, avec les droits donnés par le locataire.
import { jdec, ts, bool, sameName } from '../core/values.mjs';
import { START_ZONES, EXILE_REACH, RENT_REACH, SECRET_SEE } from './constants.mjs';

export const isPublicZone = (zx, zy) => START_ZONES.some(([x, y]) => x === zx && y === zy);

// locations avec le pseudo du locataire et la photo de la zone (seulement si elle n'a pas été masquée ou supprimée)
export const RENTAL_SELECT = `SELECT r.*, p.pseudo, ph.id AS photo_ok FROM rentals r JOIN players p ON p.id = r.player_id
	LEFT JOIN photos ph ON ph.id = r.photo_id AND ph.hidden = 0`;

export function rentalOut(r) {
	return {
		zx: r.zx, zy: r.zy, until: ts(r.until), name: r.name, desc: r.descr, rights: listOf(jdec(r.rights)), exile: !!r.exile, secret: !!r.secret,
		owner: r.pseudo, ownerId: r.player_id,
		photo: r.photo_ok ? { id: r.photo_ok, img: `uploads/photos/${r.photo_ok}.jpg` } : null,
	};
}
const listOf = v => Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : [];

// zones louées : lues une fois par requête (fresh : après une location ou une modification)
export async function rentalsAll(ctx, fresh = false) {
	if (!ctx.cache.rentals || fresh) ctx.cache.rentals = (await ctx.db.all(RENTAL_SELECT + ' WHERE r.until > CURRENT_TIMESTAMP')).map(rentalOut);
	return ctx.cache.rentals;
}
// location en cours d'une zone (ligne de rentals avec pseudo), lue une fois par zone et par requête
export async function activeRental(ctx, zx, zy) {
	const c = ctx.cache.active ??= new Map(), k = `${zx},${zy}`;
	if (!c.has(k)) c.set(k, await ctx.db.one(RENTAL_SELECT + ' WHERE r.zx = ? AND r.zy = ? AND r.until > CURRENT_TIMESTAMP', [zx, zy]));
	return c.get(k);
}
// droit k (put, take, sleep, manage) donné à ce joueur par le locataire de la zone (r : ligne de rentals)
// la ligne « * » (Tout le monde) ne donne que Poser et Prendre ; la ligne d'un joueur nommé passe avant elle
export function rentalRight(r, me, k) {
	const list = listOf(jdec(r.rights));
	for (const g of list) if (g && sameName(g.name ?? '', me.pseudo)) return bool(g[k]);
	if (k === 'put' || k === 'take') for (const g of list) if (g && g.name === '*') return bool(g[k]);
	return false;
}
// le joueur a-t-il le droit de poser (put) / prendre dans cette zone ?
export async function zoneAllows(ctx, me, zx, zy, put) {
	if (me.is_admin) return true;
	const r = await activeRental(ctx, zx, zy);
	if (!r || r.player_id === me.id) return true;
	return rentalRight(r, me, put ? 'put' : 'take');
}
// une zone se loue si elle touche une zone publique ou une zone louée (par n'importe qui)
export async function canRent(ctx, pid, zx, zy) {
	if (isPublicZone(zx, zy)) return false;
	const r = await activeRental(ctx, zx, zy);
	if (r) return r.player_id === pid;
	for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
		if (isPublicZone(zx + dx, zy + dy)) return true;
		if (await activeRental(ctx, zx + dx, zy + dy)) return true;
	}
	return false;
}
// le joueur est-il sur la zone ou une des 8 autour (dernière position acceptée par le serveur) ? Les admins : partout.
export function rentNear(me, zx, zy) {
	if (me.is_admin) return true;
	return me.px !== null && Math.max(Math.abs(Math.floor(me.px / 32) - zx), Math.abs(Math.floor(me.py / 32) - zy)) <= RENT_REACH;
}
// zones louées envoyées à un joueur : toutes, sauf les zones « secrètes » des autres, qu'il ne reçoit que s'il y a des droits ou
// s'il est tout près (SECRET_SEE zones de sa dernière position)
export async function rentalsFor(ctx, me, fresh = false) {
	const all = await rentalsAll(ctx, fresh);
	if (me && me.is_admin) return all;
	const zx = me && me.px !== null ? Math.floor(me.px / 32) : null, zy = zx === null ? null : Math.floor(me.py / 32);
	return all.filter(r => {
		if (!r.secret || (me && r.ownerId === me.id)) return true;
		if (me && r.rights.some(g => g && sameName(g.name ?? '', me.pseudo))) return true;
		return zx !== null && Math.max(Math.abs(r.zx - zx), Math.abs(r.zy - zy)) <= SECRET_SEE;
	});
}
// Exil : la zone visée doit être à EXILE_REACH zones au plus, sur chaque coordonnée, d'une zone louée ou publique
export async function exileReachOk(ctx, zx, zy) {
	const near = (x, y) => Math.abs(x - zx) <= EXILE_REACH && Math.abs(y - zy) <= EXILE_REACH;
	if (START_ZONES.some(([x, y]) => near(x, y))) return true;
	return (await rentalsAll(ctx)).some(r => near(r.zx, r.zy));
}
// ce joueur est-il invité (droits donnés) dans cette zone louée (r : rentalOut) ? avec le droit k s'il est donné
export const invited = (r, me, k = null) => r.rights.some(g => g && sameName(g.name ?? '', me.pseudo) && (k === null || bool(g[k])));
