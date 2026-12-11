// Petits outils de texte communs au jeu et au site.

// texte -> HTML sûr (à utiliser pour tout ce qui vient d'un joueur ou du serveur avant de l'insérer dans la page)
export const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// date et heure en français : « 2 décembre 2026 à 15:54 »
export const dateTime = t => new Date(t).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });

// couleur du pseudo dans le chat (débloquée par les points de récompenses) : un petit rond de cette couleur devant le pseudo
// (or : doré avec un halo ; arc-en-ciel : un dégradé tout autour, qui tourne doucement, port.css)
export const kubeColor = (color, name) => {
	if (!color) return '';
	const named = color === 'gold' || color === 'rainbow';
	if (!named && !/^#[0-9a-f]{6}$/i.test(color)) return '';
	return `<span class="pdot${named ? ' ' + color : ''}"${named ? '' : ` style="background:${color}"`} title="${esc(name || '')}"></span>`;
};
// points de récompenses : « 1.494 pts »
export const fmtPts = n => `${String(n).replace(/\B(?=(\d{3})+$)/g, '.')} pts`;
// liens de pages comme sur Prizee : « Page Précédente, 1, 2, 3, ..., 22, 23, 24, Suivante » (les 3 premières, les 3 dernières et
// les voisines de la page en cours ; la page en cours en gras) ; href(p) : adresse de la page p. Rien quand il n'y a qu'une page.
// Forum (sujets, liste des sujets) et classement.
export function pagesNav(pg, n, href, cls = 'fpages') {
	if (n < 2) return '';
	const link = (p, l, nav) => `<a class="fpg${nav ? ' nav' : ''}" href="${href(p)}" data-p="${p}">${l}</a>`;
	const keep = p => p <= 3 || p > n - 3 || Math.abs(p - pg) <= 1;
	const out = [];
	if (pg > 1) out.push(link(pg - 1, 'Précédente', 1));
	for (let p = 1; p <= n; p++) {
		if (keep(p)) out.push(p === pg ? `<b>${p}</b>` : link(p, p));
		else if (out[out.length - 1] !== '...') out.push('...');
	}
	if (pg < n) out.push(link(pg + 1, 'Suivante', 1));
	return `<div class="${cls}">Page ${out.join(', ')}</div>`;
}
