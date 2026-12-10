// Administrateurs de départ (KUBE_ADMINS) : identifiants Eternaltwin (UUID, visibles dans l'adresse du profil sur Eternaltwin)
// des comptes qui sont toujours administrateurs. C'est ce qui nomme le premier administrateur sans accès au serveur ; les suivants
// se nomment depuis le panneau (onglet Joueurs). Jamais par pseudo : n'importe qui peut prendre un pseudo d'affichage.
// Un compte de la liste redevient administrateur à chaque connexion et à chaque démarrage, même si on le lui a retiré dans le
// panneau : pour le retirer vraiment, l'enlever de KUBE_ADMINS.
// Sans KUBE_ADMINS : le compte Eternaltwin de l'auteur du portage (DEFAULT_ADMINS). KUBE_ADMINS=aucun : personne.
import { cfg } from '../config.mjs';

const DEFAULT_ADMINS = '6969408d-8faa-4884-b1d1-7bf9a3b7bff0';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function configAdmins() {
	const all = String(cfg('admins', DEFAULT_ADMINS) ?? '').replace(/^(aucun|none)$/i, '').split(/[\s,;]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
	const bad = all.filter(s => !UUID_RE.test(s));
	if (bad.length && !configAdmins.warned) {
		configAdmins.warned = true;
		console.warn(`Kube : KUBE_ADMINS ne prend que des identifiants Eternaltwin (UUID), ignoré : ${bad.join(', ')}`);
	}
	return all.filter(s => UUID_RE.test(s));
}

export const isConfigAdmin = etwinId => !!etwinId && configAdmins().includes(String(etwinId).trim().toLowerCase());

// au démarrage : les comptes de la liste déjà créés deviennent administrateurs ; rend leur nombre
export async function grantConfigAdmins(ctx) {
	const ids = configAdmins();
	if (!ids.length) return 0;
	const r = await ctx.db.q(`UPDATE players SET is_admin = 1 WHERE is_admin = 0 AND LOWER(etwin_id) IN (${ids.map(() => '?').join(', ')})`, ids);
	return r.rowCount || 0;
}
