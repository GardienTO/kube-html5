// Notifications (enveloppe de la barre du haut) : liste, lues, réglages. Voir server/game/notifs.mjs.
import { int, vals } from '../core/values.mjs';
import { needMember } from '../game/players.mjs';
import { notifList, notifCount, notifRead, notifPrefs, notifPrefsSet } from '../game/notifs.mjs';

export async function notifs(ctx) {
	const me = await needMember(ctx, 'recevoir des notifications.');
	const list = await notifList(ctx, me);
	return { list, unread: list.filter(i => i.unread).length, prefs: notifPrefs(me) };
}
// { all: 1 } : tout marquer comme lu ; { ids: [...] } : une ligne (ses identifiants)
export async function notifReadAction(ctx) {
	const me = await needMember(ctx, 'recevoir des notifications.');
	await notifRead(ctx, me, ctx.in.all ? 'all' : vals(ctx.in.ids).slice(0, 300).map(int).filter(n => n > 0));
	return { nf: await notifCount(ctx, me) };
}
export async function notifPrefsAction(ctx) {
	const me = await needMember(ctx, 'recevoir des notifications.');
	const prefs = await notifPrefsSet(ctx, me, ctx.in.prefs);
	me.notif_prefs = JSON.stringify(prefs);
	return { prefs, nf: await notifCount(ctx, me) };
}
