// Jetons d'accès personnels (core/pat.mjs) : liste, création et révocation, depuis « Ma page ». Seulement connecté au site par
// cookie : un jeton ne gère pas les jetons (un jeton volé ne peut pas s'en créer d'autres ni effacer ceux du joueur).
import { fail } from '../core/context.mjs';
import { int, ts } from '../core/values.mjs';
import { needMe } from '../game/players.mjs';
import { PAT_MAX, patNew, patHash, patForget } from '../core/pat.mjs';

async function needSite(ctx) {
	const me = await needMe(ctx);
	if (ctx.pat) fail('Les jetons d\'accès se gèrent depuis le site.', 403, { code: 'site_only' });
	return me;
}
const out = r => ({ id: r.id, name: r.name, created: ts(r.created_at), used: r.last_used_at ? ts(r.last_used_at) : null });
const list = (ctx, me) => ctx.db.all('SELECT * FROM api_tokens WHERE player_id = ? AND revoked_at IS NULL ORDER BY id DESC', [me.id]);

export async function patList(ctx) {
	const me = await needSite(ctx);
	return { tokens: (await list(ctx, me)).map(out), max: PAT_MAX, admin: !!me.is_admin };
}

// { name } : nom de l'appareil (1 à 40 caractères). Le jeton n'est renvoyé qu'ici, une seule fois.
export async function patCreate(ctx) {
	const me = await needSite(ctx);
	if (me.is_admin) fail('Un compte administrateur ne peut pas avoir de jeton d\'accès : il joue par le site.', 403, { code: 'admin' });
	const name = ctx.str('name', 40) || 'Application';
	if (await ctx.db.val('SELECT COUNT(*) FROM api_tokens WHERE player_id = ? AND revoked_at IS NULL', [me.id]) >= PAT_MAX)
		fail(`Vous avez déjà ${PAT_MAX} jetons : révoquez-en un d'abord.`, 400, { code: 'too_many_tokens' });
	const token = patNew();
	await ctx.db.q('INSERT INTO api_tokens (player_id, hash, name) VALUES (?, ?, ?)', [me.id, patHash(token), name]);
	return { ok: true, token, tokens: (await list(ctx, me)).map(out) };
}

// { id }
export async function patRevoke(ctx) {
	const me = await needSite(ctx);
	const r = await ctx.db.one('UPDATE api_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND player_id = ? AND revoked_at IS NULL RETURNING hash', [int(ctx.in.id), me.id]);
	if (!r) fail('Jeton introuvable.', 404);
	patForget(r.hash);
	return { ok: true, tokens: (await list(ctx, me)).map(out) };
}
