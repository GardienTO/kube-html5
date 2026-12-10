// Journal des erreurs du serveur, gardé en mémoire (les 200 dernières) pour l'onglet « Serveur » du panneau admin : une fois
// hébergé par Eternaltwin, on n'a plus accès aux journaux du serveur. Rien n'est écrit sur le disque ; tout repart à zéro au
// redémarrage. console.error et console.warn continuent d'écrire comme avant.
import util from 'node:util';

const MAX = 200;
const list = [];   // { at, level, msg }, du plus ancien au plus récent
export const startedAt = Date.now();

for (const level of ['error', 'warn']) {
	const orig = console[level].bind(console);
	console[level] = (...args) => {
		try {
			const msg = util.format(...args).slice(0, 4000);
			const last = list[list.length - 1];
			// même message répété : compté, pas recopié (une erreur dans une boucle ne remplit pas tout le journal)
			if (last && last.msg === msg && last.level === level) { last.n++; last.at = Date.now(); }
			else { list.push({ at: Date.now(), level, msg, n: 1 }); if (list.length > MAX) list.shift(); }
		} catch { }
		orig(...args);
	};
}

export const recentErrors = () => list.slice().reverse();
export const clearErrors = () => { list.length = 0; };
