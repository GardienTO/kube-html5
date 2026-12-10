// Photos et avatars des joueurs : images en base (tables photo_files et avatar_files, pas sur le disque : chez un hébergeur, il
// peut être vidé à chaque mise en ligne), servies par uploadsHandler aux adresses uploads/photos/... et uploads/avatars/...
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { cfg } from '../config.mjs';
import { fail } from '../core/context.mjs';
import { pool } from '../core/db.mjs';
import { str } from '../core/values.mjs';

// Photo masquée (supprimée par son auteur ou par la modération, photos.hidden = 1) : son adresse <id>.jpg ne répond plus ; elle
// reste lisible à <id>.<clé>.jpg et <id>.<clé>_t.jpg, avec une clé secrète tirée de l'identifiant (les numéros se suivent :
// <id>.jpg se devinerait). Seul l'admin reçoit cette adresse (liste de modération).
export function photoKey(id) {
	// jamais de clé connue de tous : sans secret dans la configuration, on refuse plutôt que de rendre les photos masquées devinables
	const secret = String(cfg('rt_secret') || cfg('world_secret') || '');
	if (secret === '') fail('Configuration incomplète : KUBE_RT_SECRET ou KUBE_WORLD_SECRET.', 500);
	return crypto.createHmac('sha256', secret).update(`photo:${id}`).digest('hex').slice(0, 20);
}
export const photoThumb = (id, hidden) => `uploads/photos/${hidden ? `${id}.${photoKey(id)}` : id}_t.jpg`;

// image JPEG envoyée par le navigateur (« data:image/jpeg;base64,… ») : octets, ou null si ce n'est pas un JPEG
export function jpegData(v) {
	const s = str(v).replace(/^data:image\/jpeg;base64,/, '');
	if (!s || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;   // base64 strict (comme base64_decode(…, true))
	const b = Buffer.from(s, 'base64');
	return b.length >= 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF ? b : null;
}
// largeur et hauteur d'un JPEG (en-tête SOF), ou null s'il est illisible
export function jpegSize(b) {
	let i = 2;
	while (i + 3 < b.length) {
		if (b[i] !== 0xFF) return null;
		const m = b[i + 1];
		if (m === 0xFF) { i++; continue; }                                    // remplissage
		if (m === 0x01 || (m >= 0xD0 && m <= 0xD8)) { i += 2; continue; }     // marqueurs sans longueur
		if (m === 0xD9 || m === 0xDA) return null;                            // fin, ou image sans en-tête de taille avant
		const len = b.readUInt16BE(i + 2);
		if (len < 2) return null;
		if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
			if (i + 9 > b.length) return null;
			const h = b.readUInt16BE(i + 5), w = b.readUInt16BE(i + 7);
			return w > 0 && h > 0 ? { w, h } : null;
		}
		i += 2 + len;
	}
	return null;
}
export async function writeFileAtomic(file, data) {
	await fs.promises.mkdir(path.dirname(file), { recursive: true });
	const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
	await fs.promises.writeFile(tmp, data);
	await fs.promises.rename(tmp, file);
}

// ------------------------------------------------------------------ images servies depuis la base
const PHOTO_URL = /^\/photos\/(\d{1,9})(?:\.([0-9a-f]{20}))?(_t)?\.jpg$/, AVATAR_URL = /^\/avatars\/(\d{1,9})\.jpg$/;
function sendJpeg(req, res, data, open) {
	res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': open ? 'public, max-age=86400' : 'private, no-store' });
	res.send(data);   // ETag fait par express : une image déjà dans le cache du navigateur n'est pas renvoyée (304)
}
// <base>uploads/... (routes/site.mjs) ; tout ce qui n'est pas une image connue : 404
export async function uploadsHandler(req, res, next) {
	if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(404).end();
	try {
		let m = PHOTO_URL.exec(req.path);
		if (m) {
			const id = +m[1], key = m[2], col = m[3] ? 'thumb' : 'img';
			const r = (await pool.query(`SELECT f.${col} AS data, ph.hidden FROM photo_files f JOIN photos ph ON ph.id = f.photo_id WHERE f.photo_id = $1`, [id])).rows[0];
			// visible : seulement par <id>.jpg ; masquée : seulement par l'adresse à clé
			const ok = r && (key === undefined ? !r.hidden
				: r.hidden && crypto.timingSafeEqual(Buffer.from(key), Buffer.from(photoKey(id))));
			return ok ? sendJpeg(req, res, r.data, !r.hidden) : res.status(404).end();
		}
		m = AVATAR_URL.exec(req.path);
		if (m) {
			const r = (await pool.query('SELECT img FROM avatar_files WHERE player_id = $1', [+m[1]])).rows[0];
			return r ? sendJpeg(req, res, r.img, true) : res.status(404).end();
		}
		res.status(404).end();
	} catch (e) { next(e); }
}
