// Vision des joueurs (voir src/js/vision.js) : d'où un joueur voit, et jusqu'où.
//
// Le serveur n'envoie le monde (tuiles, kubes posés / pris, autres joueurs) qu'autour d'une position qu'il accepte :
//  - celle que le jeu annonce, si elle est atteignable à la vitesse du joueur depuis la dernière position acceptée (polling vérifié
//    par l'anti-triche, ou demande de tuiles précédente : players.vis_x / vis_y / vis_at). La distance prend du temps : vis_at avance
//    d'autant, sinon la marge (VIS_LAG) repartait à chaque demande et des tuiles demandées à la chaîne parcouraient le monde entier ;
//  - ou un endroit où il peut (re)commencer sa partie (startAllowed : réveil du jour, île de départ, zone où il peut dormir...) ;
//  - sinon le point le plus proche de l'annonce qu'il a pu atteindre.
// Rayon : la distance de vue réglée pour les joueurs dans l'admin (« Normale » : 96) + VIS_PAD. Un programme qui change la distance
// de vue du jeu, ou annonce une autre position, ne reçoit rien de plus : au plus ce qu'il verrait en marchant pour de vrai.
// Un admin (hors test anti-triche) voit tout, à la distance de vue qu'il a choisie.
import { float, int } from '../core/values.mjs';
import { acExempt, moveSpeed, startAllowed } from './anticheat.mjs';
import { gameCfg } from './settings.mjs';
import { visRadius } from '../../src/js/vision.js';

const VIS_DT_MAX = 3;      // secondes comptées au plus depuis la dernière position acceptée (le polling la donne toutes les 2 s)
const VIS_LAG = 0.5;       // secondes de plus : retards du réseau
const VIS_SLACK = 2;       // kubes de marge
const START_NEAR = 112;    // kubes autour du centre d'une île de départ (le jeu y cherche le sol dans sa distance de vue)
const ADMIN_MAX = 512;     // distance de vue la plus grande (réglage « Maximale »)

// rayon de vision : celui des joueurs, ou pour un admin celui qu'il demande (sa distance de vue, 512 au plus)
export async function visRange(ctx, me, asked = 0) {
	if (acExempt(me)) return visRadius(Math.max(96, Math.min(ADMIN_MAX, int(asked) || 96)));
	return visRadius(Math.max(16, int((await gameCfg(ctx)).viewdist) || 96));
}

// position (x, y) d'où le joueur voit, d'après celle qu'il annonce (claim : [x, y] ou null) ; null s'il n'en a aucune.
// Retient la position acceptée (vis_x, vis_y, vis_at) : la suivante sera mesurée depuis elle.
export async function visCenter(ctx, me, claim) {
	const t = await ctx.db.one(`SELECT px, py, vis_x, vis_y, EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP(3) - pos_at)) AS pa,
		EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP(3) - vis_at)) AS va FROM players WHERE id = ?`, [me.id]);
	let base = null;   // [x, y, secondes depuis]
	if (t.vis_x !== null && t.va !== null && (t.pa === null || float(t.va) < float(t.pa))) base = [float(t.vis_x), float(t.vis_y), float(t.va)];
	else if (t.px !== null && t.pa !== null) base = [float(t.px), float(t.py), float(t.pa)];
	let c = null, at = 0;   // at : secondes depuis lesquelles la position est comptée (négatif : marge déjà utilisée)
	if (claim) {
		const v = moveSpeed(me), age = base ? Math.min(VIS_DT_MAX, base[2]) : 0;
		const reach = base ? Math.max(0, v * (age + VIS_LAG) + VIS_SLACK) : 0;
		const d = base ? Math.hypot(claim[0] - base[0], claim[1] - base[1]) : Infinity;
		if (d <= reach) { c = claim; at = age - d / v; }
		else if (await startAllowed(ctx, me, claim[0], claim[1], START_NEAR)) { c = claim; at = -VIS_LAG; }
		else if (base) { c = [base[0] + (claim[0] - base[0]) * reach / d, base[1] + (claim[1] - base[1]) * reach / d]; at = age - reach / v; }
	} else if (base) c = [base[0], base[1]];
	if (c && (!base || Math.hypot(c[0] - base[0], c[1] - base[1]) > 0.5))
		await ctx.db.q('UPDATE players SET vis_x = ?, vis_y = ?, vis_at = CURRENT_TIMESTAMP(3) - ?::float * INTERVAL \'1\' SECOND WHERE id = ?', [c[0], c[1], at, me.id]);
	return c;
}

// position annoncée par le jeu : [x, y] valide, ou null
export function claimOf(v) {
	if (!Array.isArray(v) || v.length < 2) return null;
	const x = float(v[0]), y = float(v[1]);
	return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) < 1e6 && Math.abs(y) < 1e6 ? [x, y] : null;
}
