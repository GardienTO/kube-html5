// Connexion de test, SEULEMENT en local (variable KUBE_DEV_LOGIN=1, mise par tools/docker/docker-compose.yml) :
// <base>dev/login             -> petite page : choisir un pseudo
// <base>dev/login?pseudo=X    -> connecté comme le joueur X (créé s'il n'existe pas), un joueur NORMAL (pas admin) : pour essayer
//                                le jeu et l'anti-triche comme un joueur, sans Eternaltwin.
// Les comptes admins ne passent jamais par ici. Sans la variable, l'adresse n'existe pas (404).
import { BASE } from '../config.mjs';
import { Binary } from '../core/context.mjs';
import { jenc, str } from '../core/values.mjs';
import { gameCfg } from '../game/settings.mjs';
import { logIn, addTokens, NO_PASSWORD } from '../game/players.mjs';

export const devLoginOn = () => process.env.KUBE_DEV_LOGIN === '1';
const NO_STORE = { 'Cache-Control': 'no-store' };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c]);
const html = (body, status = 200) => new Binary('<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
	+ '<title>Kube : connexion de test</title><style>body{font:11pt Verdana,sans-serif;background:#2b4a7a;color:#fff;text-align:center;padding-top:12vh}'
	+ 'a{color:#ffe46b}input,button{font:inherit;padding:4px 8px}p.n{opacity:.7;font-size:9pt}</style></head><body>' + body + '</body></html>',
{ ...NO_STORE, 'Content-Type': 'text/html; charset=utf-8' }, status);

export async function devLogin(ctx) {
	if (!devLoginOn()) return html('<p>Introuvable.</p>', 404);
	const pseudo = str(ctx.in.pseudo).trim();
	if (!pseudo) {
		return html(`<h2>Connexion de test (local)</h2><form><p><input name="pseudo" value="Tricheur1" maxlength="20" autofocus> <button>Jouer</button></p></form>`
			+ '<p class="n">Un joueur normal (pas admin), créé s\'il n\'existe pas. Seulement sur le serveur local.</p>'
			+ `<p><a href="${esc(BASE)}">Retour à Kube</a></p>`);
	}
	if (!/^[A-Za-z0-9_-]{3,20}$/.test(pseudo)) return html('<p>Pseudo invalide : 3 à 20 lettres, chiffres, - ou _.</p><p><a href="?">Retour</a></p>', 400);
	let p = await ctx.db.one('SELECT id, is_admin FROM players WHERE LOWER(pseudo) = LOWER(?)', [pseudo]);
	if (p && p.is_admin) return html('<p>Ce compte est admin : la connexion de test ne sert qu\'aux joueurs normaux.</p><p><a href="?">Retour</a></p>', 403);
	if (!p) {
		const id = await ctx.db.insertId('INSERT INTO players (pseudo, pass_hash, items, last_seen, last_ip) VALUES (?, ?, ?, CURRENT_TIMESTAMP, ?)',
			[pseudo, NO_PASSWORD, jenc({ bag: 0, camera: 0 }), ctx.ip]);
		await addTokens(ctx, id, (await gameCfg(ctx)).welcome, 'Cadeau de bienvenue');
		p = { id };
	}
	await logIn(ctx, p);
	return new Binary('', { ...NO_STORE, Location: BASE + 'play' }, 302);
}
