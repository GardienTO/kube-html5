// Copie en base les images d'une ancienne installation, qui les gardait sur le disque : photos et miniatures (uploads/photos),
// avatars (uploads/avatars), et le fichier des îles gardées de l'ancien monde (u0.keep). Une fois en base, le disque ne sert plus :
// le serveur les lit là (game/photos.mjs, game/world.mjs). À lancer une fois, avec la même configuration que le serveur (.env) :
//   node tools/import_uploads.mjs [DOSSIER_UPLOADS]                         -> montre ce qui serait copié
//   node tools/import_uploads.mjs [DOSSIER_UPLOADS] --go                    -> le copie
//   node tools/import_uploads.mjs --keep cache/world/u0.keep --go           -> enregistre (ou remplace) u0.keep
// DOSSIER_UPLOADS : par défaut KUBE_UPLOADS, sinon uploads/. Ce qui est déjà en base n'est pas remplacé (sauf u0.keep avec --keep),
// et une image sans photo ou sans joueur en base est ignorée : on peut relancer sans risque.
import fs from 'node:fs';
import path from 'node:path';
import { migrate } from '../server/core/db.mjs';
import { UPLOADS } from '../server/config.mjs';
import { args, flag, toolCtx, stop, run } from './lib/cli.mjs';

const PHOTO = /^(\d{1,9})(?:\.[0-9a-f]{20})?(_t)?\.jpg$/, AVATAR = /^(\d{1,9})\.jpg$/;
const isJpeg = b => b.length >= 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF;
const list = dir => fs.existsSync(dir) ? fs.readdirSync(dir) : [];

await run(async () => {
	const go = flag('--go');
	const ki = args.indexOf('--keep'), keep = ki >= 0 ? args[ki + 1] : null;
	if (ki >= 0 && (!keep || keep.startsWith('-'))) stop('usage : node tools/import_uploads.mjs [DOSSIER_UPLOADS] [--keep FICHIER] [--go]');
	const free = args.filter((a, i) => !a.startsWith('-') && (ki < 0 || i !== ki + 1));
	const dir = path.resolve(free[0] ?? UPLOADS);
	if (!keep && !fs.existsSync(dir)) stop(`Dossier introuvable : ${dir}`);

	await migrate();   // tables photo_files, avatar_files, world_files (base pas encore ouverte par le serveur)
	const { db } = toolCtx();
	try {
		const stats = { photos: 0, avatars: 0, already: 0, orphans: 0, broken: 0 };
		if (!keep || free.length) {
			// photos : <id>.jpg et <id>_t.jpg, ou <id>.<clé>.jpg et <id>.<clé>_t.jpg pour une photo masquée
			const found = new Map();
			for (const f of list(path.join(dir, 'photos'))) {
				const m = PHOTO.exec(f);
				if (!m) continue;
				const e = found.get(+m[1]) ?? {};
				e[m[2] ? 'thumb' : 'img'] = path.join(dir, 'photos', f);
				found.set(+m[1], e);
			}
			const known = new Set((await db.rows('SELECT id FROM photos')).map(r => r[0]));
			const done = new Set((await db.rows('SELECT photo_id FROM photo_files')).map(r => r[0]));
			for (const [id, e] of found) {
				if (!known.has(id)) { stats.orphans++; continue; }
				if (done.has(id)) { stats.already++; continue; }
				if (!e.img || !e.thumb) { stats.broken++; console.log(`photo ${id} : ${e.img ? 'miniature' : 'image'} absente, ignorée`); continue; }
				const img = fs.readFileSync(e.img), thumb = fs.readFileSync(e.thumb);
				if (!isJpeg(img) || !isJpeg(thumb)) { stats.broken++; console.log(`photo ${id} : pas un JPEG, ignorée`); continue; }
				if (go) await db.q('INSERT INTO photo_files (photo_id, img, thumb) VALUES (?, ?, ?) ON CONFLICT (photo_id) DO NOTHING', [id, img, thumb]);
				stats.photos++;
			}
			// avatars : <id du joueur>.jpg
			const players = new Set((await db.rows('SELECT id FROM players WHERE avatar > 0')).map(r => r[0]));
			const hasAv = new Set((await db.rows('SELECT player_id FROM avatar_files')).map(r => r[0]));
			for (const f of list(path.join(dir, 'avatars'))) {
				const m = AVATAR.exec(f);
				if (!m) continue;
				const id = +m[1];
				if (!players.has(id)) { stats.orphans++; continue; }
				if (hasAv.has(id)) { stats.already++; continue; }
				const img = fs.readFileSync(path.join(dir, 'avatars', f));
				if (!isJpeg(img)) { stats.broken++; console.log(`avatar ${id} : pas un JPEG, ignoré`); continue; }
				if (go) await db.q('INSERT INTO avatar_files (player_id, img) VALUES (?, ?) ON CONFLICT (player_id) DO NOTHING', [id, img]);
				stats.avatars++;
			}
			console.log(`${dir} : ${stats.photos} photo(s) et ${stats.avatars} avatar(s) ${go ? 'copiés' : 'à copier'} ; ${stats.already} déjà en base, `
				+ `${stats.orphans} sans photo ou joueur en base, ${stats.broken} incomplet(s).`);
			const missing = await db.val('SELECT COUNT(*) FROM photos WHERE id NOT IN (SELECT photo_id FROM photo_files)');
			if (go && missing) console.log(`Attention : ${missing} photo(s) de la base n'ont toujours pas d'image.`);
		}
		if (keep) {
			if (!fs.existsSync(keep)) stop(`Fichier introuvable : ${keep}`);
			const data = fs.readFileSync(keep);
			if (go) await db.upsert('world_files', { name: 'u0.keep', data }, ['name'], ['data']);
			console.log(`u0.keep (${data.length} octets) ${go ? 'enregistré en base' : 'à enregistrer en base'}.`);
		}
		if (!go) console.log('Rien n\'a été copié : relancer avec --go.');
	} finally { await db.release(); }
});
