// Range le cache du monde (<KUBE_WORLD_CACHE>/u0/) : chaque grande zone garde son vrai terrain compressé (.bin.gz, ~10 Ko) ; les
// anciens fichiers bruts de 2 Mo (.bin), écrits par les premières versions du serveur, ne servent plus dès qu'il y a le .gz.
// Utile une fois, pour les grandes zones générées avant l'arrivée des .gz ; ensuite le serveur efface lui-même, chaque jour, les
// fichiers bruts qui ont leur .gz. Le serveur peut tourner pendant ce temps.
//   node tools/world_compact.mjs        -> montre ce qui serait fait
//   node tools/world_compact.mjs --go   -> crée les .gz manquants (vérifiés), puis efface les fichiers bruts devenus inutiles
// Le monde ne change pas : chaque .gz est relu et comparé au fichier brut avant que celui-ci puisse être effacé.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DIR, RAW, pruneRaw } from '../server/game/world.mjs';
import { flag, run } from './lib/cli.mjs';

const mb = n => n < 1048576 ? Math.ceil(n / 1024) + ' Ko' : (n / 1048576).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' Mo';
const size = f => { try { return fs.statSync(f).size; } catch { return 0; } };

await run(async () => {
	let names = [];
	try { names = fs.readdirSync(DIR); } catch { }
	const set = new Set(names);
	const raw = names.filter(f => f.endsWith('.bin'));
	const noGz = raw.filter(f => !set.has(f + '.gz'));
	const rawSize = raw.reduce((n, f) => n + size(path.join(DIR, f)), 0);
	console.log(`${raw.length} fichiers bruts (${mb(rawSize)}), dont ${noGz.length} sans .gz (${DIR})`);
	if (!flag('--go')) { console.log('\nRien n\'a été changé. Relancer avec --go.'); return; }

	let made = 0;
	for (const name of noGz) {
		const f = path.join(DIR, name);
		const t = fs.readFileSync(f);
		if (t.length !== RAW) { console.log(`ignoré (taille inattendue) : ${name}`); continue; }
		const z = zlib.deflateRawSync(t, { level: 9 });
		if (!zlib.inflateRawSync(z).equals(t)) { console.log(`ignoré (compression non vérifiée) : ${name}`); continue; }
		const tmp = `${f}.gz.${process.pid}.tmp`;
		fs.writeFileSync(tmp, z);
		fs.renameSync(tmp, f + '.gz');   // jamais de .gz à moitié écrit
		made++;
	}
	const gone = await pruneRaw();
	const left = fs.readdirSync(DIR);
	const freed = rawSize - left.filter(f => f.endsWith('.bin')).reduce((n, f) => n + size(path.join(DIR, f)), 0);
	const gz = left.filter(f => f.endsWith('.bin.gz')).reduce((n, f) => n + size(path.join(DIR, f)), 0);
	console.log(`${made} .gz créés · ${gone} fichiers bruts effacés (${mb(freed)} libérés) · vrai terrain compressé : ${mb(gz)}`);
});
