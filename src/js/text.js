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
