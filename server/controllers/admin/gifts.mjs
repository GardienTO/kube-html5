// Admin : cadeaux, des Kubes de Noël semés sur le vrai monde (pas le musée).
// Chaque cadeau est posé au sol, sur la terre (jamais sur l'eau ni la lave), au hasard dans les zones [-R..R][-R..R] autour de
// [0][0] ; au choix, sur le dessus (feuillage des arbres compris) ou au sol, sous les arbres. Le joueur le ramasse comme un kube : il entre dans son inventaire (et compte pour la collection, c'est le 77e kube).
// Les positions posées sont gardées (réglage « gifts ») : l'admin voit combien restent, et peut retirer ceux qui restent.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { int, isObj, vals, round, time } from '../../core/values.mjs';
import { B_NOEL, B_WATER, B_INVISIBLE, B_CHEST, GIFT_LAVA, GIFT_RMAX, GIFT_NMAX, GIFT_KEEP } from '../../game/constants.mjs';
import { setting, setSetting } from '../../game/settings.mjs';
import { rentalsAll } from '../../game/zones.mjs';
import { lockWorld } from '../../game/players.mjs';
import { generated, ensure, worldPath, terrainPeek, addrOf, writeBlock } from '../../game/world.mjs';
import { writeFileAtomic } from '../../game/photos.mjs';

const radius = ctx => Math.max(0, Math.min(GIFT_RMAX, ctx.int('radius')));
const randInt = (lo, hi) => crypto.randomInt(lo, hi + 1);
const open = b => b !== 0 && b !== B_INVISIBLE;   // le kube vu d'en haut (les Mirages sont traversés)
const wet = b => b === B_WATER || b === GIFT_LAVA;
// arbres (bois, feuilles, lianes, glands) : traversés avec l'option « au sol, sous les arbres »
const TREE = new Set([4, 5, 7, 8, 10, 11, 17, 19, 20, 22, 23, 25, 26, 27, 35, 36, 53]);

// cadeaux posés encore au sol : [[x, y, z], …] dans l'ordre où ils ont été posés (une seule requête)
async function giftsLeft(ctx, list) {
	const cells = new Map();
	for (const c of list) if (Array.isArray(c) && c.length >= 3) { const [x, y, z] = c.map(int); cells.set(`${x},${y},${z}`, [x, y, z]); }
	if (!cells.size) return [];
	const gx = [], gy = [], ad = [];
	for (const [x, y, z] of cells.values()) { const [bx, by, a] = addrOf(x, y, z); gx.push(bx); gy.push(by); ad.push(a); }
	const rows = await ctx.db.rows(`SELECT g.gx, g.gy, g.addr FROM unnest(?::int[], ?::int[], ?::int[]) WITH ORDINALITY AS g(gx, gy, addr, i)
		JOIN world_edits w ON w.gx = g.gx AND w.gy = g.gy AND w.addr = g.addr WHERE w.block = ? ORDER BY g.i`, [gx, gy, ad, B_NOEL]);
	return rows.map(([bx, by, a]) => [bx * 256 + (a & 255), by * 256 + ((a >> 8) & 255), a >> 16]);
}

export async function gifts(ctx) {
	const list = vals(await setting(ctx, 'gifts', []));
	const left = await giftsLeft(ctx, list);
	return { placed: list.length, left: left.length, pos: left.map(([x, y]) => [x, y]), last: await setting(ctx, 'gifts_last', null) };
}

// Grande zone déjà générée : colonnes de terre (ni eau ni lave au sommet) de chaque zone 32 x 32 (64 nombres, 0 à 1024) et mini
// vue du dessus pour la carte de l'onglet Cadeaux (32 x 32 pixels d'un carré de 8 x 8 kubes : le kube du dessus le plus fréquent,
// puis la hauteur moyenne, soit 2 Ko). Monde naturel, sans les modifications des joueurs. Calculé une fois, gardé à côté du
// fichier du monde (.land). null : jamais générée (on ne la génère pas pour une carte).
async function giftLand(bx, by) {
	if (!generated(bx, by)) return null;
	const f = worldPath(bx, by), c = f + '.land';
	try {
		const [cs, zs] = await Promise.all([fs.promises.stat(c), fs.promises.stat(f + '.z')]);
		if (cs.mtimeMs >= zs.mtimeMs) {
			const v = JSON.parse(await fs.promises.readFile(c, 'utf8'));
			if (isObj(v) && v.v === 2 && Array.isArray(v.land) && typeof v.top === 'string') return { land: v.land, top: Buffer.from(v.top, 'base64') };
		}
	} catch { }
	const t = await terrainPeek(bx, by);
	const land = new Array(64).fill(0), top = Buffer.alloc(2048);
	const count = new Uint16Array(256);
	for (let cy = 0; cy < 32; cy++) for (let cx = 0; cx < 32; cx++) {
		count.fill(0);
		const seen = [];
		let hsum = 0, n = 0;
		for (let y = cy * 8; y < cy * 8 + 8; y++) for (let x = cx * 8; x < cx * 8 + 8; x++) {
			const a = x | (y << 8);
			for (let z = 31; z >= 1; z--) {
				const b = t[a | (z << 16)];
				if (!open(b)) continue;
				if (!wet(b) && z < 31) land[(y >> 5) * 8 + (x >> 5)]++;
				if (!count[b]++) seen.push(b);
				hsum += z; n++;
				break;
			}
		}
		if (!n) continue;
		let best = seen[0];   // le plus fréquent ; à égalité, le premier rencontré
		for (const b of seen) if (count[b] > count[best]) best = b;
		top[cy * 32 + cx] = best;
		top[1024 + cy * 32 + cx] = Math.floor(hsum / n);
	}
	try { await writeFileAtomic(c, JSON.stringify({ v: 2, land, top: top.toString('base64') })); } catch { }
	return { land, top };
}

// carte de l'onglet Cadeaux : colonnes de terre (0 à 1024) de chaque zone du carré, -1 = jamais générée
export async function giftsLand(ctx) {
	const R = radius(ctx);
	await ctx.db.release();   // long, sans la base
	const side = 2 * R + 1, out = new Array(side * side).fill(-1), tops = {};
	const b0 = Math.floor(-R / 8), b1 = Math.floor(R / 8);
	for (let by = b0; by <= b1; by++) for (let bx = b0; bx <= b1; bx++) {
		const g = await giftLand(bx, by);
		if (!g) continue;
		tops[`${bx},${by}`] = g.top.toString('base64');
		for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
			const zx = bx * 8 + i, zy = by * 8 + j;
			if (Math.abs(zx) <= R && Math.abs(zy) <= R) out[(zy + R) * side + (zx + R)] = g.land[j * 8 + i];
		}
	}
	return { radius: R, land: out, tops };
}

// carte : génère les grandes zones jamais générées du carré, par lots d'environ 20 s (le navigateur rappelle tant qu'il en
// reste) ; les plus proches de [0][0] d'abord. Seuls les fichiers compacts sont gardés (~25 Ko par grande zone).
export async function giftsGen(ctx) {
	const R = radius(ctx);
	await ctx.db.release();
	const b0 = Math.floor(-R / 8), b1 = Math.floor(R / 8), missing = [];
	for (let by = b0; by <= b1; by++) for (let bx = b0; bx <= b1; bx++) if (!generated(bx, by)) missing.push([bx, by]);
	missing.sort((a, b) => Math.max(Math.abs(a[0]), Math.abs(a[1])) - Math.max(Math.abs(b[0]), Math.abs(b[1])));
	const t0 = Date.now();
	let next = 0, done = 0;
	// plusieurs générations à la fois (ensure en limite le nombre au nombre de processeurs)
	const worker = async () => {
		while (next < missing.length && (next === 0 || Date.now() - t0 < 20000)) {
			const [bx, by] = missing[next++];
			await ensure(bx, by);
			await giftLand(bx, by);
			done++;
		}
	};
	await Promise.all([worker(), worker(), worker()]);
	return { done, left: missing.length - done };
}

export async function giftsDrop(ctx, me) {
	const R = radius(ctx), n = Math.max(1, Math.min(GIFT_NMAX, ctx.int('n')));
	const avoid = !!ctx.in.avoidRented, under = !!ctx.in.under;
	const seeThrough = b => !open(b) || (under && TREE.has(b));   // vide, Mirage, ou arbre traversé
	await lockWorld(ctx);
	const rented = new Set((await rentalsAll(ctx)).map(r => `${r.zx},${r.zy}`));
	const placed = [], seen = new Set(), perZone = new Map();
	let tries = 0, sea = 0, last;
	await ctx.transaction(async () => {
		while (placed.length < n && tries < n * 40) {
			// un lot de tirages, examinés grande zone par grande zone (terrain lu une fois, une requête pour leurs colonnes), puis
			// posés dans l'ordre du tirage : même résultat qu'un tirage à la fois
			const batch = [], want = Math.min(n * 40 - tries, Math.max(64, (n - placed.length) * 4));
			for (let i = 0; i < want; i++) {
				tries++;
				const zx = randInt(-R, R), zy = randInt(-R, R);
				if (avoid && rented.has(`${zx},${zy}`)) continue;
				const x = zx * 32 + randInt(0, 31), y = zy * 32 + randInt(0, 31);
				if (seen.has(`${x},${y}`)) continue;
				seen.add(`${x},${y}`);
				batch.push({ zx, zy, x, y, z: -1, sea: false });
			}
			const groups = new Map();
			for (const c of batch) {
				const k = `${Math.floor(c.x / 256)},${Math.floor(c.y / 256)}`;
				if (!groups.has(k)) groups.set(k, []);
				groups.get(k).push(c);
			}
			for (const [k, cs] of groups) {
				const [bx, by] = k.split(',').map(Number);
				const t = await terrainPeek(bx, by);
				// tri rapide sur le terrain d'origine (le monde est surtout de l'eau) : pas de requête pour les colonnes de mer
				const land = [];
				for (const c of cs) {
					const col = (c.x - bx * 256) | ((c.y - by * 256) << 8);
					let bt = 0;
					for (let z = 31; z >= 0; z--) { bt = t[col | (z << 16)]; if (!seeThrough(bt)) break; }
					if (wet(bt)) c.sea = true; else land.push([c, col]);
				}
				if (!land.length) continue;
				const addrs = [];
				for (const [, col] of land) for (let z = 0; z < 32; z++) addrs.push(col | (z << 16));
				const edits = new Map(await ctx.db.rows('SELECT addr, block FROM world_edits WHERE gx = ? AND gy = ? AND addr = ANY(?::int[])', [bx, by, addrs]));
				for (const [c, col] of land) {
					let top = -1, tb = 0;
					for (let z = 31; z >= 0; z--) {
						const a = col | (z << 16), b = edits.get(a) ?? t[a];
						if (!seeThrough(b)) { top = z; tb = b; break; }
					}
					if (top < 1 || top >= 31) continue;
					if (under) {   // sous un arbre : la place juste au-dessus du sol doit être vide (pas le tronc)
						const a = col | ((top + 1) << 16), b = edits.get(a) ?? t[a];
						if (b !== 0) continue;
					}
					if (wet(tb)) { c.sea = true; continue; }   // pas de cadeau sur l'eau ni dans la lave
					if (tb === B_NOEL || tb === B_CHEST) continue;
					c.z = top + 1;
				}
			}
			for (const c of batch) {
				if (placed.length >= n) break;
				if (c.sea) { sea++; continue; }
				if (c.z < 0) continue;
				await writeBlock(ctx, me, c.x, c.y, c.z, B_NOEL);
				placed.push([c.x, c.y, c.z]);
				perZone.set(`${c.zx},${c.zy}`, (perZone.get(`${c.zx},${c.zy}`) ?? 0) + 1);
			}
		}
		// répartition : sur toutes les zones du carré, combien en ont 0, 1, 2, 3 cadeaux ou plus
		const zones = (2 * R + 1) ** 2, hist = [zones - perZone.size, 0, 0, 0];
		for (const c of perZone.values()) hist[Math.min(3, c)]++;
		const land = tries ? 1 - sea / Math.max(1, sea + placed.length) : 0;
		last = {
			at: time() * 1000, radius: R, asked: n, under, avoidRented: avoid, placed: placed.length, zones, zonesHit: perZone.size,
			maxPerZone: perZone.size ? Math.max(...perZone.values()) : 0, hist, landShare: round(land, 3),
			spacing: placed.length ? Math.round(32 * Math.sqrt(zones / placed.length)) : null,
			sample: placed.slice(0, 12).map(([x, y, z]) => [Math.floor(x / 32), Math.floor(y / 32), x, y, z]),
		};
		await setSetting(ctx, 'gifts', [...vals(await setting(ctx, 'gifts', [])), ...placed].slice(-GIFT_KEEP));
		await setSetting(ctx, 'gifts_last', last);
	});
	return { ok: true, ...last };
}

// retire les cadeaux encore au sol (ceux déjà ramassés ne sont pas touchés)
export async function giftsClear(ctx, me) {
	await lockWorld(ctx);
	const left = await giftsLeft(ctx, vals(await setting(ctx, 'gifts', [])));
	await ctx.transaction(async () => {
		for (const [x, y, z] of left) await writeBlock(ctx, me, x, y, z, 0);
		await setSetting(ctx, 'gifts', []);
	});
	return { ok: true, removed: left.length };
}
