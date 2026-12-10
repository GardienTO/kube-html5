// Donne (ou retire) les droits d'administration à un compte existant. C'est la seule façon de nommer le premier administrateur :
// aucun compte ne le devient en se connectant. Ensuite, un administrateur peut en nommer d'autres depuis le panneau (onglet Joueurs).
// Sur le serveur, avec la même configuration que lui (.env ou variables d'environnement) :
//   node tools/make_admin.mjs PSEUDO            -> PSEUDO devient administrateur
//   node tools/make_admin.mjs PSEUDO --remove   -> PSEUDO n'est plus administrateur
import { args, flag, toolCtx, stop, run } from './lib/cli.mjs';

await run(async () => {
	const pseudo = args[0] ?? '';
	if (pseudo === '' || pseudo.startsWith('-')) stop('usage : node tools/make_admin.mjs PSEUDO [--remove]');
	const on = !flag('--remove');
	const { db } = toolCtx();
	try {
		const p = await db.one('SELECT id, pseudo, is_guest FROM players WHERE LOWER(pseudo) = LOWER(?)', [pseudo]);
		if (!p) stop(`Aucun compte « ${pseudo} ». Il se crée en se connectant au site avec Eternaltwin.`);
		if (p.is_guest) stop(`« ${p.pseudo} » est un compte visiteur : il doit d'abord être relié à un compte Eternaltwin.`);
		await db.q('UPDATE players SET is_admin = ? WHERE id = ?', [on ? 1 : 0, p.id]);   // pris en compte dès sa prochaine action
		console.log(`« ${p.pseudo} » ${on ? 'est maintenant administrateur' : "n'est plus administrateur"}.`);
	} finally { await db.release(); }
});
