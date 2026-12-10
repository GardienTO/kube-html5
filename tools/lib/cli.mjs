// Petit cadre des outils en ligne de commande (tools/*.mjs) : arguments, contexte minimal pour les fonctions du jeu (base de
// données, kubes modifiés), fin propre (connexions rendues) et message d'erreur en français.
import { Db, pool } from '../../server/core/db.mjs';

export const args = process.argv.slice(2);
export const flag = name => args.includes(name);

// ce que les fonctions du jeu attendent d'une requête (ctx.db, ctx.rtEdit) : ici, les kubes modifiés ne vont pas au temps
// réel (il est dans le processus du serveur) ; les joueurs connectés les reçoivent quand même par leur action « poll » (2 s)
export function toolCtx() {
	return { db: new Db(), in: {}, cache: {}, flags: {}, rtEdits: [], rtEdit() { } };
}

// arrêt avec ce message (sans pile d'appels)
class Stop extends Error { }
export function stop(msg) { throw new Stop(msg); }

// lance main() ; à la fin, connexions à la base rendues, et code de sortie 1 si quelque chose a échoué
export async function run(main) {
	let code = 0;
	try {
		await main();
	} catch (e) {
		code = 1;
		if (e instanceof Stop) process.stderr.write(e.message + '\n');
		else if (e?.code === 'ECONNREFUSED' || e?.code === 'ENOTFOUND') process.stderr.write('Erreur : base de données injoignable (voir KUBE_DB_URL).\n');
		else process.stderr.write(`Erreur : ${e?.body?.error || e?.message || e}\n${e?.body ? '' : (e?.stack ?? '') + '\n'}`);
	}
	await pool.end().catch(() => { });
	process.exitCode = code;
}
