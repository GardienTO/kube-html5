// Schéma de la base : « npm run db:sync » (ou yarn db:sync), à lancer à l'installation puis à chaque mise à jour, AVANT de
// démarrer le serveur. Crée les tables, colonnes et index qui manquent (schema.sql, tout est « IF NOT EXISTS » : une base
// existante ne perd rien) et reprend les données qui en ont besoin. Le serveur ne le fait pas lui-même : le compte qui le fait
// tourner n'a pas forcément le droit de changer le schéma. Lancer celui-ci avec un compte qui l'a (même configuration que le
// serveur : KUBE_DB_URL, DATABASE_URL ou KUBE_DB_*, voir .env.example).
import { pool, migrate } from './core/db.mjs';

try {
	await migrate();
	console.log('Kube : schéma de la base à jour.');
} catch (e) {
	console.error('Kube : schéma impossible à appliquer :', e?.message || e);
	console.error('Vérifiez la base (KUBE_DB_URL, ou KUBE_DB_HOST, KUBE_DB_NAME, KUBE_DB_USER, KUBE_DB_PASS) et les droits de ce compte.');
	process.exitCode = 1;
} finally {
	await pool.end().catch(() => { });
}
