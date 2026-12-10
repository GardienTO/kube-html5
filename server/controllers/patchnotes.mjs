// Patchnotes (nouveautés du jeu) : liste publique (page nouveautes) ; écrits, modifiés et effacés dans le panneau admin.
// Publier un patchnote envoie une notification « patch » à chaque joueur inscrit (ceux qui l'ont désactivée ne la voient pas).
import { fail } from '../core/context.mjs';
import { int, ts } from '../core/values.mjs';

const out = r => ({ id: r.id, title: r.title, body: r.body, date: ts(r.created_at), edited: r.updated_at ? ts(r.updated_at) : null });

// page nouveautes : les 50 derniers, le plus récent d'abord
export async function patchnotes(ctx) {
	const rows = await ctx.db.all('SELECT id, title, body, created_at, updated_at FROM patchnotes ORDER BY id DESC LIMIT 50');
	return { list: rows.map(out) };
}

// ------------------------------------------------------------------ panneau admin
export async function adminList(ctx) {
	const rows = await ctx.db.all('SELECT id, title, body, created_at, updated_at FROM patchnotes ORDER BY id DESC LIMIT 200');
	return { list: rows.map(out) };
}
// { title, body, notify } : nouveau (notify : prévenir tous les joueurs) ; { id, title, body } : modifie (sans nouvelle notification)
export async function adminSave(ctx, me) {
	const id = ctx.int('id'), title = ctx.str('title', 120), body = ctx.str('body', 20000);
	if (!title || !body) fail('Il faut un titre et un texte.');
	if (id) {
		const r = await ctx.db.one('UPDATE patchnotes SET title = ?, body = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? RETURNING id', [title, body, id]);
		if (!r) fail('Patchnote introuvable.');
		return { ok: true, id };
	}
	const r = await ctx.db.one('INSERT INTO patchnotes (title, body, author_id) VALUES (?, ?, ?) RETURNING id', [title, body, me.id]);
	let count = 0;
	if (int(ctx.in.notify ?? 0)) {
		const n = await ctx.db.q("INSERT INTO notifs (player_id, kind, ref) SELECT id, 'patch', ? FROM players WHERE banned = 0 AND is_guest = 0", [r.id]);
		count = n.rowCount;
	}
	return { ok: true, id: r.id, count };
}
export async function adminDelete(ctx) {
	const id = ctx.int('id');
	await ctx.db.q("DELETE FROM notifs WHERE kind = 'patch' AND ref = ?", [id]);
	await ctx.db.q('DELETE FROM patchnotes WHERE id = ?', [id]);
	return { ok: true };
}
