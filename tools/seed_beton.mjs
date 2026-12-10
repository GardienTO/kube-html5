// Kube béton de départ dans chaque zone publique (zones de départ) : le serveur le pose déjà tout seul une fois
// (server/game/beton.mjs). Cet outil le refait à la main, par exemple après avoir changé les zones de départ.
// Sur le serveur, avec la même configuration que lui (.env ou variables d'environnement) ; le serveur peut tourner :
//   node tools/seed_beton.mjs        -> montre ce qui serait fait
//   node tools/seed_beton.mjs --go   -> le fait (au nom du plus ancien compte admin ; les joueurs connectés le voient en 2 s)
import { seedBeton } from '../server/game/beton.mjs';
import { flag, toolCtx, stop, run } from './lib/cli.mjs';

await run(async () => {
	const go = flag('--go');
	const ctx = toolCtx(), db = ctx.db;
	try {
		const admin = await db.one('SELECT * FROM players WHERE is_admin = 1 ORDER BY id LIMIT 1');
		if (!admin) stop('Aucun compte admin (voir KUBE_ADMINS dans .env.example). Arrêt.');
		await seedBeton(ctx, admin, { go, log: m => console.log(m) });
		if (!go) console.log("Rien n'a été fait : relancer avec --go.");
	} finally { await db.release(); }
});
