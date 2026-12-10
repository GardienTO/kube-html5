// Kube béton de départ dans chaque zone publique (zones de départ). Dans l'original, un kube béton ne se pose que collé à un autre
// kube béton : sans un premier béton dans les zones publiques, personne ne pourrait y en poser.
// Le serveur le fait tout seul, une fois (autoSeedBeton : au démarrage, ou dès qu'il y a un premier admin), seulement dans les
// zones sans aucun béton ; tools/seed_beton.mjs le refait à la main, réparations comprises (aperçu, puis --go).
//
// Le béton remplace le kube de sol d'une colonne à ciel ouvert, près du centre de la zone, sur un terrain plat : jamais sur un
// arbre (feuillage, tronc) ni dans l'eau. Une zone qui a déjà un béton bien posé est laissée telle quelle ; un béton de départ
// mal posé (sur un arbre, en l'air) est retiré, la case retrouve son kube naturel, et un nouveau est posé au bon endroit.
import { Db } from '../core/db.mjs';
import { B_FIXED, START_ZONES } from './constants.mjs';
import { worldBase, worldBlocks, writeBlock } from './world.mjs';
import { setting, setSetting } from './settings.mjs';

// kubes de sol de chaque biome (SOILS de src/js/blocks.js, sans le béton ni la lave)
const SOIL = new Set([3, 6, 9, 13, 16, 18, 21, 24, 28, 31, 34, 38, 39, 40, 41, 43, 47, 51]);
const SEARCH = 15;   // recherche dans toute la zone, au plus près du centre

// ctx : { db, rtEdit... } ; admin : compte au nom duquel les kubes sont posés ; go = false : montre seulement ce qui serait fait.
// Rend le nombre de zones où il manque encore un béton (0 = toutes ont le leur).
// repair = false (automatique, serveur) : une zone qui a déjà un béton, quel qu'il soit, n'est jamais touchée (un admin a pu en
// poser exprès ailleurs, et une base reprise d'un autre serveur garde les siens) ; on ne fait qu'ajouter là où il n'y en a aucun.
export async function seedBeton(ctx, admin, { go = false, log = () => { }, repair = true } = {}) {
	const db = ctx.db;
	let missing = 0;
	// plus haut kube de chaque colonne (0 = vide) et ce kube ; gardé, oublié après chaque kube écrit
	const tops = new Map();
	async function columnTop(x, y) {
		const k = `${x},${y}`;
		let t = tops.get(k);
		if (!t) {
			const cells = [];
			for (let z = 31; z >= 1; z--) cells.push([x, y, z]);
			const w = await worldBlocks(ctx, cells);
			t = [0, 0];
			for (let z = 31; z >= 1; z--) { const b = w.get(`${x},${y},${z}`); if (b !== 0) { t = [z, b]; break; } }
			tops.set(k, t);
		}
		return t;
	}
	const write = async (x, y, z, b) => { await writeBlock(ctx, admin, x, y, z, b); tops.clear(); };
	// bon emplacement : sommet de la colonne (rien au-dessus) sur un kube de sol, avec au moins flatMin voisins à la même hauteur
	// (à ±1) : ni au sommet d'un arbre, ni au fond d'un trou sous les feuillages
	async function goodGround(x, y, z, flatMin = 3) {
		const [top, block] = await columnTop(x, y);
		if (top !== z || z < 2 || z > 29) return false;
		if (!SOIL.has(await worldBase(x, y, z)) && !SOIL.has(block)) return false;
		let flat = 0;
		for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (Math.abs((await columnTop(x + dx, y + dy))[0] - z) <= 1) flat++;
		return flat >= flatMin;
	}

	for (const [zx, zy] of START_ZONES) {
		const x0 = zx * 32, y0 = zy * 32;
		const gx = Math.floor(x0 / 256), gy = Math.floor(y0 / 256);
		const name = `Zone [${zx}][${zy}]`;
		// bétons déjà dans la zone
		const existing = [];
		for (const [addr, pid] of await db.rows('SELECT addr, player_id FROM world_edits WHERE gx = ? AND gy = ? AND block = ?', [gx, gy, B_FIXED])) {
			const x = gx * 256 + (addr & 255), y = gy * 256 + ((addr >> 8) & 255), z = addr >> 16;
			if (Math.floor(x / 32) === zx && Math.floor(y / 32) === zy) existing.push([x, y, z, pid]);
		}
		if (!repair && existing.length) { log(`${name} : déjà un béton, laissé tel quel`); continue; }
		let ok = null;
		for (const b of existing) if (await goodGround(b[0], b[1], b[2], 2)) { ok = b; break; }   // un peu de tolérance pour l'existant
		if (ok) { log(`${name} : béton bien posé en (${ok[0]}, ${ok[1]}, ${ok[2]})`); continue; }
		// bétons de départ mal posés (ceux du compte admin du script ; ceux des joueurs ne sont jamais touchés)
		const bad = existing.filter(b => b[3] === admin.id);
		for (const [x, y, z] of bad) {
			const natural = await worldBase(x, y, z);
			log(`${name} : béton mal posé en (${x}, ${y}, ${z}), la case redevient le kube ${natural}${go ? ' -> fait' : ''}`);
			if (go) await write(x, y, z, natural);
		}
		if (existing.length > bad.length) { log(`${name} : béton posé par un joueur, laissé tel quel`); continue; }
		// le sol plat à ciel ouvert le plus près du centre (bord de zone exclu : le béton doit rester dans la zone publique)
		// (3 voisins à la même hauteur si possible, sinon 2 : zone presque entièrement couverte d'arbres, comme le Marais Rose)
		let best = null;
		for (const flatMin of [3, 2]) {
			for (let dy = -SEARCH; dy <= SEARCH; dy++) for (let dx = -SEARCH; dx <= SEARCH; dx++) {
				const score = dx * dx + dy * dy;
				if (best && score >= best[3]) continue;   // déjà mieux : inutile de regarder
				const x = x0 + 16 + dx, y = y0 + 16 + dy;
				const [top] = await columnTop(x, y);
				if (await goodGround(x, y, top, flatMin)) best = [x, y, top, score];
			}
			if (best) break;
		}
		if (!best) { log(`${name} : pas de sol plat trouvé près du centre, rien posé`); missing++; continue; }
		const [x, y, z] = best;
		log(`${name} : béton en (${x}, ${y}, ${z}) à la place du kube ${(await columnTop(x, y))[1]}${go ? ' -> posé' : ''}`);
		if (go) await write(x, y, z, B_FIXED);
	}
	return missing;
}

// contexte minimal hors d'une requête (démarrage du serveur) : les kubes posés ne passent pas par le temps réel, les joueurs
// connectés les reçoivent quand même par leur action « poll » (2 s)
function bareCtx() { return { db: new Db(), in: {}, cache: {}, flags: {}, rtEdits: [], rtEdit() { } }; }

// une seule fois par serveur : dès qu'il existe un compte admin (le béton est posé à son nom). Réglage « beton_seeded » ensuite.
let running = false;
export async function autoSeedBeton() {
	if (running) return;
	running = true;
	const ctx = bareCtx();
	try {
		if (await setting(ctx, 'beton_seeded')) return;
		const admin = await ctx.db.one('SELECT * FROM players WHERE is_admin = 1 ORDER BY id LIMIT 1');
		if (!admin) return;   // refait au premier admin (connexion Eternaltwin d'un compte de KUBE_ADMINS)
		let n = 0;
		const missing = await seedBeton(ctx, admin, { go: true, repair: false, log: m => { if (/-> (posé|fait)$/.test(m)) { n++; console.log('Kube béton de départ : ' + m); } } });
		await setSetting(ctx, 'beton_seeded', { at: new Date().toISOString(), missing });
		console.log(`Kube : béton de départ vérifié dans les ${START_ZONES.length} zones de départ (${n} changement(s)${missing ? `, ${missing} zone(s) sans sol plat` : ''}).`);
	} catch (e) {
		console.error('Kube : béton de départ :', e?.message || e);
	} finally {
		running = false;
		await ctx.db.release();
	}
}
