// Générateur de monde — portage JS de World.hx + Generator.hx (Motion Twin, CC BY-NC-SA 4.0)
// Une zone = 256 x 256 x 32 kubes. Adresse : x | y << 8 | z << 16.
import { B } from './blocks.js';

// ZBITS = 5 : le monde fait 32 kubes de haut (Render3D.hx alloue 256 x 256 x 32 octets)
export const XYBITS = 8, ZBITS = 5;
export const XYSIZE = 1 << XYBITS, ZSIZE = 1 << ZBITS;
export const ZSHIFT = XYBITS * 2;
const ZMAX = ZSIZE - 2;
const DETSIZE = 32;
const IMAX = 256;
const SIZE = 256;
const TOT = SIZE + IMAX * 2;
// marge de la fenêtre où l'on cherche les îles et colorie les continents (voir World.generate)
const CMARGIN = 512;
const CTOT = SIZE + CMARGIN * 2;

// ---------------------------------------------------------------- aléatoire
function hash32(n) {
	n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
	n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
	return (n ^ (n >>> 16)) >>> 0;
}

// flash = true : mt.Rand exact de Flash (relu dans le binaire décompilé de Booti), pour le monde sans clé, qui redonne alors
// le monde d'origine au bloc près. flash = false : l'ancien tirage, gardé pour le monde en ligne (à clé) qui ne doit pas changer.
export class Rand {
	// mt.Rand : le constructeur prend la graine telle quelle (+ 131), seul initSeed la mélange
	constructor(seed = 0, flash = false) { this.flash = flash; if (flash) this.seed = (seed & 0x1FFFFFFF) + 131; else this.initSeed(seed); }
	initSeed(n) {
		if (!this.flash) { this.seed = (hash32(n | 0) % 2147483646) + 1; return; }
		n = n | 0;
		for (let i = 0; i < 5; i++) {
			n ^= (n << 7) & 0x2b5b2500; n ^= (n << 15) & 0x1b8b0000; n ^= n >>> 16; n &= 0x3FFFFFFF;
			let h = 5381;
			h = (Math.imul(h, 33) + (n & 0xFF)) | 0; h = (Math.imul(h, 33) + ((n >>> 8) & 0xFF)) | 0;
			h = (Math.imul(h, 33) + ((n >>> 16) & 0xFF)) | 0; h = (Math.imul(h, 33) + (n >>> 24)) | 0;
			n = h & 0x3FFFFFFF;
		}
		this.seed = (n & 0x1FFFFFFF) + 131;
	}
	int() {
		// Park-Miller (comme mt.Rand) ; Flash garde l'état lui-même sur 30 bits
		if (this.flash) return (this.seed = ((this.seed * 16807) % 2147483647) & 0x3FFFFFFF);
		this.seed = (this.seed * 16807) % 2147483647;
		return this.seed & 0x3FFFFFFF;
	}
	random(n) { return n <= 0 ? 0 : this.int() % n; }
}

// ---------------------------------------------------------------- monde secret
// Le monde en ligne est tiré avec une clé secrète de 64 bits (deux entiers 32 bits), connue du seul serveur
// (server/gen/world.mjs la dérive de KUBE_WORLD_SECRET). Tout le hasard qui décide OÙ sont les choses en vient : tables du bruit de
// Perlin (relief, forme des îles), marches et type de chaque île, filons, Coffres, Fragments de Dolmen.
// Pas une graine de 31 bits : en connaissant le relief autour de soi, on pourrait essayer toutes les graines (quelques heures)
// et retrouver la carte du monde entier. Ici chaque tirage passe par HalfSipHash-2-4 (fonction pseudo-aléatoire à clé) :
// sans la clé, impossible de prévoir un seul tirage, et il y a 2^64 clés à essayer.
const rotl = (x, b) => (x << b) | (x >>> (32 - b));
export function prf(key, a, b, c) {
	let v0 = key[0] | 0, v1 = key[1] | 0, v2 = (0x6c796765 ^ key[0]) | 0, v3 = (0x74656462 ^ key[1]) | 0;
	const round = () => {
		v0 = (v0 + v1) | 0; v1 = rotl(v1, 5); v1 ^= v0; v0 = rotl(v0, 16);
		v2 = (v2 + v3) | 0; v3 = rotl(v3, 8); v3 ^= v2;
		v0 = (v0 + v3) | 0; v3 = rotl(v3, 7); v3 ^= v0;
		v2 = (v2 + v1) | 0; v1 = rotl(v1, 13); v1 ^= v2; v2 = rotl(v2, 16);
	};
	for (const m of [a | 0, b | 0, c | 0]) { v3 ^= m; round(); round(); v0 ^= m; }
	const fin = 12 << 24;
	v3 ^= fin; round(); round(); v0 ^= fin;
	v2 ^= 0xff; round(); round(); round(); round();
	return (v1 ^ v3) >>> 0;
}
// étiquettes des différents tirages (4 lettres)
const T_PERLIN = 0x5045524c, T_ISLAND = 0x49534c45, T_GEMTAB = 0x47454d54, T_GEMCOL = 0x47454d43, T_CHEST = 0x4b4f4652;

// Îles de départ (mêmes coordonnées et types que START_ZONES de js/save.js et server/game/constants.mjs). Le monde change avec chaque
// secret et le monde hors ligne n'a pas les îles de Flash aux mêmes endroits : on y garantit une île du bon type, sinon une
// zone de départ pourrait tomber dans la mer.
export const START_ISLANDS = [{ zx: -25, zy: 11, kind: 10 }, { zx: -1, zy: -3, kind: 1 }, { zx: -2, zy: 25, kind: 5 }, { zx: 17, zy: 7, kind: 2 }, { zx: 66, zy: 7, kind: 4 }];
const START_R = 48;   // rayon du relief ajouté sous une île de départ

// ---------------------------------------------------------------- bruit de Perlin
function grad(h, dx, dy) {
	switch (h & 7) {
		case 0: return dx + dy; case 1: return -dx + dy; case 2: return dx - dy; case 3: return -dx - dy;
		case 4: return dx; case 5: return -dx; case 6: return dy; default: return -dy;
	}
}

// Perlin « amélioré » : seulement pour le ciel (game.js). Le monde utilise Turbulence (le vrai perlinNoise de Flash, plus bas).
export class Perlin {
	constructor(seed, key = null) {
		const r = new Rand(seed * 7919 + 17);
		const p = new Uint8Array(256);
		for (let i = 0; i < 256; i++) p[i] = i;
		for (let i = 255; i > 0; i--) {
			const j = key ? prf(key, T_PERLIN, seed, i) % (i + 1) : r.random(i + 1);
			const t = p[i]; p[i] = p[j]; p[j] = t;
		}
		this.p = new Uint8Array(512);
		for (let i = 0; i < 512; i++) this.p[i] = p[i & 255];
	}
	noise(x, y) {
		const p = this.p;
		const X = Math.floor(x), Y = Math.floor(y);
		const xf = x - X, yf = y - Y;
		const xi = X & 255, yi = Y & 255;
		const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
		const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
		const aa = p[p[xi] + yi], ab = p[p[xi] + yi + 1], ba = p[p[xi + 1] + yi], bb = p[p[xi + 1] + yi + 1];
		const gaa = grad(aa, xf, yf);
		const gab = grad(ab, xf, yf - 1);
		const x1 = gaa + u * (grad(ba, xf - 1, yf) - gaa);
		const x2 = gab + u * (grad(bb, xf - 1, yf - 1) - gab);
		return x1 + v * (x2 - x1);
	}
	// renvoie 0..255
	fractal(x, y, base, octaves) {
		let sum = 0, amp = 1, f = 1 / base, norm = 0;
		for (let o = 0; o < octaves; o++) {
			sum += this.noise(x * f + o * 31.7, y * f + o * 17.3) * amp;
			norm += amp;
			amp *= 0.5;
			f *= 2;
		}
		// comme BitmapData.perlinNoise : somme des octaves non normalisée, centrée sur 128
		let v = 128 + sum * 128;
		return v < 0 ? 0 : v > 255 ? 255 : v | 0;
	}
}

// ---------------------------------------------------------------- BitmapData.perlinNoise de Flash
// Flash utilise la « turbulence » de SVG (code de référence de feTurbulence) : gradients de longueur 1 tirés par Park-Miller,
// table de permutation, courbe en S 3t² - 2t³. Port de Ruffle (core/src/bitmap/turbulence.rs et operations.rs::perlin_noise),
// qui reproduit Flash au bit près. Le Perlin « amélioré » utilisé avant (gradients (±1, ±1)) avait plus d'amplitude :
// 2,5 fois trop de relief au-dessus du seuil des îles (200), donc trop d'îles, collées en amas (17 % de terre au lieu de 7 %).
// Avec la clé secrète, gradients et permutation sont tirés avec prf (même forme de bruit, autre monde).
const TM = 2147483647;
const tRand = s => { const r = 16807 * (s % 127773) - 2836 * Math.trunc(s / 127773); return r <= 0 ? r + TM : r; };
const turbCache = new Map();
export class Turbulence {
	static get(seed, key = null) {
		const id = key ? `${seed}|${key[0]}|${key[1]}` : seed;
		let t = turbCache.get(id);
		if (!t) { if (turbCache.size > 32) turbCache.clear(); t = new Turbulence(seed, key); turbCache.set(id, t); }
		return t;
	}
	constructor(seed, key = null) {
		const lat = new Int32Array(514);
		const g = [0, 1, 2, 3].map(() => new Float64Array(514 * 2));   // [canal][i * 2 + (x | y)]
		let s = seed <= 0 ? -(seed % (TM - 1)) + 1 : Math.min(seed, TM - 1);
		let n = 0;
		const next = () => key ? prf(key, T_PERLIN, seed, n++) % TM : (s = tRand(s));
		for (let k = 0; k < 4; k++)
			for (let i = 0; i < 256; i++) {
				lat[i] = i;
				let a = ((next() % 512) - 256) / 256, b = ((next() % 512) - 256) / 256;
				let l = Math.sqrt(a * a + b * b);
				if (key && l === 0) { a = 1; l = 1; }   // (0, 0) : NaN dans Flash (rare, on le garde sans clé)
				g[k][i * 2] = a / l; g[k][i * 2 + 1] = b / l;
			}
		for (let i = 255; i > 0; i--) {
			const k = lat[i], j = next() % 256;
			lat[i] = lat[j]; lat[j] = k;
		}
		for (let i = 0; i < 258; i++) {
			lat[256 + i] = lat[i];
			for (let k = 0; k < 4; k++) { g[k][(256 + i) * 2] = g[k][i * 2]; g[k][(256 + i) * 2 + 1] = g[k][i * 2 + 1]; }
		}
		this.lat = lat; this.g = g;
	}
	noise2(ch, x, y) {
		const lat = this.lat, g = this.g[ch];
		// Math.floor et pas « | 0 » : sous -4096 (à plus de 65 536 kubes du centre, côtés négatifs, pour le relief en base 64)
		// la troncature vers zéro rendait la fraction négative et le bruit faux : 95 % de terre là-bas au lieu de 7 %, îles
		// énormes. Au-dessus de -4096, floor et | 0 donnent la même chose : le reste du monde ne change pas.
		let t = x + 4096;
		const ix = Math.floor(t), rx0 = t - ix, rx1 = rx0 - 1;
		t = y + 4096;
		const iy = Math.floor(t), ry0 = t - iy, ry1 = ry0 - 1;
		const by0 = iy & 255, by1 = (iy + 1) & 255;
		const i = lat[ix & 255], j = lat[(ix + 1) & 255];
		const b00 = lat[i + by0] * 2, b10 = lat[j + by0] * 2, b01 = lat[i + by1] * 2, b11 = lat[j + by1] * 2;
		const sx = rx0 * rx0 * (3 - 2 * rx0), sy = ry0 * ry0 * (3 - 2 * ry0);
		let u = rx0 * g[b00] + ry0 * g[b00 + 1], v = rx1 * g[b10] + ry0 * g[b10 + 1];
		const a = u + sx * (v - u);
		u = rx0 * g[b01] + ry1 * g[b01 + 1]; v = rx1 * g[b11] + ry1 * g[b11 + 1];
		const b = u + sx * (v - u);
		return a + sy * (b - a);
	}
	// valeur d'un pixel (0..255) comme perlinNoise(base, base, octaves, seed, false, true, ...) avec le même offset par octave
	pixel(ch, x, y, f, octaves) {
		let sum = 0, ratio = 1;
		for (let o = 0; o < octaves; o++) { sum += this.noise2(ch, x * f * ratio, y * f * ratio) / ratio; ratio *= 2; }
		const v = (sum * 255 + 255 + 0.5) / 2;   // conversion exacte de Flash (Ruffle)
		return v >= 255 ? 255 : v > 0 ? v | 0 : 0;
	}
}

// perlinNoise(base, base, octaves, seed, false, true, 4 (bleu seul -> canal 0), false, [p, p, ...]) sur w x h depuis (ox, oy)
function noiseMap(seed, base, octaves, ox, oy, w, h, key = null) {
	const T = Turbulence.get(seed, key), f = 1 / base;
	const m = new Uint8Array(w * h);
	let k = 0;
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++)
			m[k++] = T.pixel(0, x + ox, y + oy, f, octaves);
	return m;
}

// ---------------------------------------------------------------- remplissage
function floodFill(map, w, h, x, y, col) {
	const target = map[x + y * w];
	if (target === col) return { l: x, t: y, r: x + 1, b: y + 1 };
	const stack = [x + y * w];
	let l = x, r = x, t = y, b = y;
	map[x + y * w] = col;
	while (stack.length) {
		const a = stack.pop();
		const px = a % w, py = (a / w) | 0;
		if (px < l) l = px; if (px > r) r = px; if (py < t) t = py; if (py > b) b = py;
		if (px > 0 && map[a - 1] === target) { map[a - 1] = col; stack.push(a - 1); }
		if (px < w - 1 && map[a + 1] === target) { map[a + 1] = col; stack.push(a + 1); }
		if (py > 0 && map[a - w] === target) { map[a - w] = col; stack.push(a - w); }
		if (py < h - 1 && map[a + w] === target) { map[a + w] = col; stack.push(a + w); }
	}
	return { l, t, r: r + 1, b: b + 1 };
}

// ---------------------------------------------------------------- World.hx
export class World {
	// v2 : nouvelle gen du monde en ligne = algorithme de Flash tiré avec la clé (voir Generator)
	constructor(seed, key = null, v2 = false) { this.seed = seed; this.key = key; this.v2 = v2; }

	// moat(X, Y) facultatif, coordonnées du monde : vrai là où cette gen ne doit pas mettre de terre (bras de mer autour des
	// îles gardées de l'ancien monde). Appliqué avant le calcul des côtes : les îles coupées gardent une vraie pente.
	generate(sx, sy, moat = null) {
		// Les îles (germes, marches, couleur de chaque continent) sont calculées sur une fenêtre plus large (CT) que le
		// reste (TOT) : un continent prend le type de sa dernière île, il faut donc le voir en entier pour que deux grandes
		// zones voisines lui donnent le même type (sinon : « fusion », mur entre deux biomes sur la frontière).
		// Sans clé : exactement le World.hx de Flash (vérifié contre l'archive du musée : 99,8 à 99,99 % des blocs identiques).
		// Fenêtre de 768 (zone ± 256, fusions comprises), relief et carte v sur la même graine, graine des îles xor (graine
		// + 30000), position de la graine d'île prise dans la fenêtre (décalée de 256). Seul ajout : le dôme sous nos 5 îles de
		// départ (START_ZONES : à l'origine elles étaient ailleurs, [-23][2], [10][4]... ; ces îles-là existent aussi ici).
		// exact : monde public d'origine. flash : algorithme de Flash (exact ou v2) ; v2 garde la fenêtre large (pas de fusions)
		const exact = !this.key, flash = exact || this.v2;
		const CM = exact ? IMAX : CMARGIN, CT = SIZE + CM * 2;
		const cox = sx - CM, coy = sy - CM;
		let seed = this.seed;
		const hraw = noiseMap(seed, 64, 3, cox, coy, CT, CT, this.key); if (!flash) seed += 10000;
		const vmap = noiseMap(seed, 256, 1, cox, coy, CT, CT, this.key); seed += 10000;
		const cmap = noiseMap(seed, 512, 1, cox, coy, CT, CT, this.key); seed += 10000;
		const nmap = noiseMap(seed, 16, 1, cox, coy, CT, CT, this.key); seed += 10000;
		const chmap = new Float32Array(CT * CT);
		for (let a = 0; a < CT * CT; a++) {
			let h = hraw[a];
			const v = vmap[a], c = cmap[a], n = nmap[a];
			h -= 64;
			h = Math.trunc(h * h / 64);
			h += (v - 128) * 3;
			if (c < 128) h += (c - 128) * 4;
			h = Math.trunc(h * 0.6);
			if (h > 255) h = 255; if (h < 0) h = 0;
			h += (n - 128) >> 2;
			if (h > 255) h = 255; if (h < 0) h = 0;
			chmap[a] = h;
		}
		// un relief en dôme sous chaque île de départ (germe d'île garanti à cet endroit), avec ou sans clé
		const starts = [];
		for (const st of START_ISLANDS) {
			const scx = st.zx * 32 + 16 - cox, scy = st.zy * 32 + 16 - coy;
			if (scx < -START_R || scy < -START_R || scx >= CT + START_R || scy >= CT + START_R) continue;
			starts.push({ ...st, x: scx, y: scy });
			for (let y = Math.max(0, scy - START_R); y < Math.min(CT, scy + START_R); y++)
				for (let x = Math.max(0, scx - START_R); x < Math.min(CT, scx + START_R); x++) {
					const d2 = ((x - scx) ** 2 + (y - scy) ** 2) / (START_R * START_R);
					if (d2 < 1) { const a = x + y * CT; chmap[a] = Math.max(chmap[a], Math.trunc(230 * (1 - d2))); }
				}
		}

		// zmap : 0 = eau, -1 = zone > 200 (germe d'île), -2 = tracé gris, sinon (kind+1) | dist << 16
		const SEEDC = -1, GRAY = -2, MARK = -3;
		const czmap = new Int32Array(CT * CT);
		for (let a = 0; a < CT * CT; a++) if (chmap[a] > 200) czmap[a] = SEEDC;
		const islands = [];
		const rnd = new Rand(0, flash);
		for (let x = 0; x < CT; x++)
			for (let y = 0; y < CT; y++) {
				if (czmap[x + y * CT] !== SEEDC) continue;
				const r = floodFill(czmap, CT, CT, x, y, MARK);
				floodFill(czmap, CT, CT, x, y, 0);
				if (r.r - r.l < 3 || r.b - r.t < 3) continue;
				const px = (r.l + (r.r - r.l) / 2) | 0;
				const py = (r.t + (r.b - r.t) / 2) | 0;
				const gx = px + cox + (exact ? IMAX : 0), gy = py + coy + (exact ? IMAX : 0);
				rnd.initSeed(this.key ? prf(this.key, T_ISLAND, gx, gy) : (((gy * SIZE * 60491 + gx) & 0xFFFFFF) ^ seed) | 0);
				const dx = gx / 50, dy = gy / 50;
				let dist = Math.trunc(Math.pow(1 + Math.sqrt(dx * dx + dy * dy), 0.5) - 1);
				if (dist < 0) dist = 0;
				const walks = 5 + rnd.random(30);
				for (let k = 0; k < walks; k++) {
					let wx = px, wy = py;
					for (let s = 0; s < 1000; s++) {
						const ddx = wx - px, ddy = wy - py;
						if (ddx <= -IMAX || ddx >= IMAX || ddy <= -IMAX || ddy >= IMAX) break;
						// comme setPixel32 de Flash : hors de l'image on ne dessine pas mais on continue la marche.
						// (s'arrêter au bord changeait le nombre de tirages, donc le type de l'île selon la grande zone
						// qui la calcule : c'était la cause des « fusions » entre grandes zones)
						if (wx >= 0 && wy >= 0 && wx < CT && wy < CT) czmap[wx + wy * CT] = GRAY;
						switch (rnd.random(4)) {
							case 0: wx--; break; case 1: wx++; break; case 2: wy--; break; default: wy++;
						}
					}
				}
				const isl = { x: px, y: py, kind: rnd.random(0xFFFF), dist };
				// île de départ (monde secret) : son type est imposé, et elle colorie son continent en dernier
				const st = starts.find(o => Math.abs(o.x - px) < START_R && Math.abs(o.y - py) < START_R);
				if (st) { isl.kind = startKind(isl.kind, dist, st.kind); isl.start = true; }
				islands.push(isl);
			}
		islands.sort((a, b) => (a.start ? 1 : 0) - (b.start ? 1 : 0));   // tri stable : l'ordre des autres ne change pas

		// finish : colorie chaque île
		for (const i of islands) {
			let dist = i.dist;
			if (dist >= 25) dist = 0xF; else if (dist > 0xE) dist = 0xE;
			floodFill(czmap, CT, CT, i.x, i.y, (i.kind + 1) | (dist << 16));
		}
		// on garde la fenêtre habituelle (TOT x TOT) pour la suite ; restes de germes jamais coloriés -> eau
		const off = CM - IMAX;
		const zmap = new Int32Array(TOT * TOT), hmap = new Float32Array(TOT * TOT);
		for (let y = 0; y < TOT; y++) {
			const s = off + (y + off) * CT;
			zmap.set(czmap.subarray(s, s + TOT), y * TOT);
			hmap.set(chmap.subarray(s, s + TOT), y * TOT);
		}
		this.hmap = hmap;
		for (let a = 0; a < TOT * TOT; a++) if (zmap[a] < 0) zmap[a] = 0;

		// lissage des formes
		const smooth = k => {
			let found = false;
			for (let x = 1; x < TOT - 1; x++)
				for (let y = 1; y < TOT - 1; y++) {
					const a = x + y * TOT;
					const cur = zmap[a];
					let other = 0, sum = 0;
					// Flash : « other » = dernier voisin différent, lu ligne par ligne
					for (let j = 0; j < 9; j++) {
						const dx = flash ? j % 3 - 1 : (j / 3 | 0) - 1, dy = flash ? (j / 3 | 0) - 1 : j % 3 - 1;
						const c = zmap[a + dx + dy * TOT];
						if (c === cur) sum++; else other = c;
					}
					if (sum < k) { zmap[a] = other; found = true; }
				}
			return found;
		};
		smooth(3); smooth(3); smooth(4);
		let guard = 50;
		while (smooth(2) && --guard > 0) { }

		// supprime les petits trous d'eau
		const HOLE = -4, WATERMARK = -5;
		for (let x = 0; x < TOT; x++)
			for (let y = 0; y < TOT; y++) {
				if (zmap[x + y * TOT] !== 0) continue;
				const r = floodFill(zmap, TOT, TOT, x, y, WATERMARK);
				if (r.r - r.l > 5 && r.b - r.t > 5)
					floodFill(zmap, TOT, TOT, x, y, HOLE);
				else {
					const xx = r.l === 0 ? r.r : r.l - 1;
					const yy = r.t === 0 ? r.b : r.t - 1;
					let col = (xx < TOT && yy < TOT) ? zmap[xx + yy * TOT] : 0;
					if (col < 0) col = HOLE;
					floodFill(zmap, TOT, TOT, x, y, col === 0 ? HOLE : col);
				}
			}
		for (let a = 0; a < TOT * TOT; a++) if (zmap[a] < 0) zmap[a] = 0;

		if (moat) for (let y = 0; y < TOT; y++) for (let x = 0; x < TOT; x++) {
			const a = x + y * TOT;
			if (zmap[a] && moat(sx - IMAX + x, sy - IMAX + y, zmap[a])) zmap[a] = 0;
		}

		// distance à l'eau : "glow" intérieur -> les côtes descendent vers la mer
		if (flash) {
			// comme Flash : flou (3 passes) de l'eau autour de chaque terre, marge de 13 comptée comme de l'eau, puis le relief
			// est assombri d'autant (composition « over » d'un noir de cette opacité)
			const P = 13, Wp = TOT + 25, pad = new Uint8Array(Wp * Wp).fill(255), tmp = new Uint8Array(Wp * Wp);
			for (let y = 0; y < TOT; y++) for (let x = 0; x < TOT; x++) if (zmap[x + y * TOT]) pad[x + P + (y + P) * Wp] = 0;
			flashBlur(pad, Wp, tmp, Wp, Wp, Wp);
			flashBlur(tmp, Wp, pad, Wp, Wp, Wp);
			for (let y = 0; y < TOT; y++) for (let x = 0; x < TOT; x++) {
				const a = x + y * TOT;
				if (zmap[a]) hmap[a] = ((hmap[a] * (255 - pad[x + P + (y + P) * Wp])) * 257 + 256) >> 16;
			}
			this.zmap = zmap;
			return;
		}
		let mask = new Float32Array(TOT * TOT);
		for (let a = 0; a < TOT * TOT; a++) mask[a] = zmap[a] ? 1 : 0;
		mask = boxBlur(boxBlur(boxBlur(mask, TOT, 4), TOT, 4), TOT, 4);
		for (let a = 0; a < TOT * TOT; a++)
			if (zmap[a]) hmap[a] = hmap[a] * Math.min(1, mask[a] * 1.15);
		this.zmap = zmap;
	}
}

// BlurFilter de Flash tel que recopié par Booti (bitmap_data.c, blur_sc) : par ligne, 3 passes d'une boîte [1, 2, …, 2, 1] / 16
// en virgule fixe, bords recopiés ; la 3e passe écrit la ligne en colonne (transposée). Deux appels = flou horizontal + vertical.
function flashBlur(src, sStride, dst, dStride, W, N) {
	const t1 = new Uint8Array(W), t2 = new Uint8Array(W), L = W - 8;
	const f = x => Math.imul(x, 0x20001) >>> 24;
	const pass = (p, po, q, qo, s) => {
		const b0 = p[po];
		let i = 72 * b0 + 16 * (p[po + 1] + p[po + 2] + p[po + 3]) + 8 * p[po + 4];
		q[qo] = f(i);
		i += 8 * p[po + 4] + 8 * p[po + 5] - 16 * b0; q[qo + s] = f(i);
		i += 8 * p[po + 5] + 8 * p[po + 6] - 16 * b0; q[qo + 2 * s] = f(i);
		i += 8 * p[po + 6] + 8 * p[po + 7] - 16 * b0; q[qo + 3 * s] = f(i);
		let u = (i + 8 * p[po + 7] - 8 * b0) >>> 3;
		for (let k = 0, o = qo + 4 * s; k < L; k++, o += s) {
			const d = p[po + k + 8] - p[po + k];
			u = (u + d) | 0; q[o] = (u >>> 4) & 0xFF; u = (u + d) | 0;
		}
		const e = po + W - 8, c0 = p[e], c1 = p[po + W - 1], o = qo + (W - 4) * s;
		i = (8 * c1 - 8 * c0 + Math.imul(u, 8)) | 0; q[o] = f(i);
		i = (i + 16 * c1 - 8 * c0 - 8 * p[e + 1]) | 0; q[o + s] = f(i);
		i = (i + 16 * c1 - 8 * p[e + 1] - 8 * p[e + 2]) | 0; q[o + 2 * s] = f(i);
		i = (i + 16 * c1 - 8 * p[e + 2] - 8 * p[e + 3]) | 0; q[o + 3 * s] = f(i);
	};
	for (let r = 0; r < N; r++) {
		pass(src, r * sStride, t1, 0, 1);
		pass(t1, 0, t2, 0, 1);
		pass(t2, 0, dst, r, dStride);
	}
}

function boxBlur(src, w, r) {
	const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
	const n = r * 2 + 1;
	for (let y = 0; y < w; y++) {
		let acc = 0;
		const row = y * w;
		for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
		for (let x = 0; x < w; x++) {
			tmp[row + x] = acc / n;
			acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
		}
	}
	for (let x = 0; x < w; x++) {
		let acc = 0;
		for (let y = -r; y <= r; y++) acc += tmp[x + Math.min(w - 1, Math.max(0, y)) * w];
		for (let y = 0; y < w; y++) {
			out[x + y * w] = acc / n;
			acc += tmp[x + Math.min(w - 1, y + r + 1) * w] - tmp[x + Math.max(0, y - r) * w];
		}
	}
	return out;
}

// ---------------------------------------------------------------- Generator.hx
const KINDS = ['KSoilTree', 'KAutumnTree', 'KHighTree', 'KClouds', 'KSphereTree', 'KLargeTree', 'KSnowSapin', 'KJungle',
	'KCaverns', 'KField', 'KSwamp', 'KSoilPeaks', 'KPilarPlain', 'KFlowerPlain', 'KSavana', 'KDesert', 'KFlying'];
// noms des îles (Twinpedia, « Les différentes îles »)
export const KIND_LABELS = ['Forêt de bouleaux', "Forêt d'Automne", 'Hautes Cîmes', 'Montagne Bleue', 'Shinsekai', 'Séquoia',
	'Montagne Enneigée', 'Jungle', 'Grotte', 'Prairies', 'Marais', 'Volcan', 'Île Antenne', 'Pâturages',
	'Savane', 'Désert', 'Île robot'];

function buildTables() {
	const n = KINDS.length;
	const soils = new Array(n).fill(B.BFixed), lavas = new Array(n).fill(0), heights = new Array(n).fill(1.0);
	const probas = new Array(n).fill(100);
	const set = (k, soil, height, proba, lava) => {
		const i = KINDS.indexOf(k);
		soils[i] = soil;
		if (height !== undefined) heights[i] = height;
		if (proba !== undefined) probas[i] = proba;
		if (lava) lavas[i] = lava;
	};
	set('KSoilTree', B.BSoilTree, 0.4);
	set('KAutumnTree', B.BAutumnTree, 0.2);
	set('KHighTree', B.BHighTree, 0.15);
	set('KClouds', B.BClouds, 1.5, 20, B.BWater);
	set('KSphereTree', B.BSphereTree, 0.55, 70);
	set('KLargeTree', B.BLargeTree, 0.35);
	set('KSnowSapin', B.BSnowSapin, 1.0, 30);
	set('KJungle', B.BJungle, 0.4, 60);
	set('KCaverns', B.BCaverns, 1.0, 10);
	set('KField', B.BField, 0.3);
	set('KSwamp', B.BSwamp, 0.1);
	set('KSoilPeaks', B.BSoilPeaks, 1.8, 40, B.BLava);
	set('KPilarPlain', B.BPilarPlain, 0.33, 16);
	set('KFlowerPlain', B.BFlowerPlain, 0.15, 90);
	set('KSavana', B.BSavana, 0.15, 65);
	set('KDesert', B.BDesert, 0.3, 35);
	set('KFlying', B.BFlying, 0.3, 5);
	// table de probabilité des biomes selon la distance au centre du monde
	const kmap = [];
	for (let dist = 0; dist < 16; dist++) {
		let i = 1, sum = 0;
		const pmap = [];
		kmap.push(pmap);
		for (const p of probas) if (dist === 15 || p >= (16 - dist) * 100 / 16) sum += p;
		for (let idx = 0; idx < probas.length; idx++) {
			const p = probas[idx];
			if (dist < 15 && p < (16 - dist) * 100 / 16) continue;
			i += Math.ceil(p * 65535 / sum);
			while (pmap.length < i) pmap.push(idx);
		}
	}
	return { soils, lavas, heights, kmap, gmap: gemTable() };
}
// filons : quelles îles ont des pierres précieuses (une île sur 7), lesquelles et en quelle quantité.
// Sans clé : table publique d'origine ; avec la clé secrète : chaque case est tirée avec elle.
const GEMS = [B.BAmethyste, B.BSaphir, B.BSaphir, B.BRubis, B.BRubis, B.BRubis, B.BEmeraude, B.BEmeraude, B.BEmeraude, B.BGold, B.BDolpart];
function gemTable(key = null) {
	const rnd = new Rand(12345, !key);
	const gmap = [];
	for (let i = 0; i < 1023; i++) {
		const r = n => prf(key, T_GEMTAB, i, n);
		if ((key ? r(0) % 7 : rnd.random(7)) !== 0) gmap[i] = 0;
		else gmap[i] = GEMS[key ? r(1) % GEMS.length : rnd.random(GEMS.length)] | ((30 + (key ? r(2) % 200 : rnd.random(200))) << 8);
	}
	return gmap;
}
const TABLES = buildTables();

export function kindAt(seed) {
	return TABLES.kmap[seed >> 16][seed & 0xFFFF];
}
// tirage « kind » le plus proche de celui de l'île qui donne le type voulu à cette distance du centre du monde
function startKind(kind, dist, want) {
	const d = dist >= 25 ? 0xF : Math.min(dist, 0xE);
	const map = TABLES.kmap[d];
	for (let k = 0; k < 0xFFFF; k++) { const v = (kind + k) % 0xFFFF; if (map[v + 1] === want) return v; }
	return kind;
}

export class Generator {
	// key : clé secrète [k0, k1] du monde en ligne (serveur seulement, voir prf) ; sans clé : graines publiques d'origine
	// (jeu hors ligne, sans serveur). En ligne, le navigateur ne génère plus rien : il reçoit le monde du serveur.
	// v2 : algorithme de Flash avec la clé (nouvelle gen en ligne) ; moat : voir World.generate
	constructor(universe = 0, { key = null, v2 = false, moat = null } = {}) {
		this.u = universe;
		this.key = key;
		this.v2 = v2; this.moat = moat;
		this.flash = !key || v2;
		this.gmap = key ? gemTable(key) : TABLES.gmap;
		this.t = new Uint8Array(XYSIZE * XYSIZE * ZSIZE);
		this.cur = { r: new Rand(0, this.flash), x: 0, y: 0, z: 0, d1: 0, d2: 0, d3: 0 };
	}

	addr(x, y, z) { return x | (y << 8) | (z << 16); }
	outside(x, y, z) { return ((x | y | (z << (XYBITS - ZBITS))) >>> XYBITS) !== 0; }
	set(x, y, z, b) { if (z > 0 && !this.outside(x, y, z + 2)) this.t[this.addr(x, y, z)] = b; }
	oset(x, y, z, b) {
		if (z > 0 && !this.outside(x, y, z + 2)) {
			const a = this.addr(x, y, z);
			if (this.t[a] === 0) { this.t[a] = b; return true; }
		}
		return false;
	}
	get(x, y, z) { return this.t[this.addr(x, y, z)]; }
	has(x, y, z) { return !this.outside(x, y, z) && this.get(x, y, z) !== 0; }
	rand(k) { return this.cur.r.random(k); }
	p(k) { return this.cur.r.random(k) === 0; }

	// zx, zy : coordonnées de zone. Renvoie { blocks, top } (top = carte vue du dessus)
	generate(zx, zy) {
		const cx = zx * XYSIZE, cy = zy * XYSIZE;
		this.cx = cx; this.cy = cy;
		this.t = new Uint8Array(XYSIZE * XYSIZE * ZSIZE);
		const world = new World(1234567 + this.u * 11, this.key, this.v2);
		world.generate(cx, cy, this.moat);
		const W = XYSIZE + DETSIZE * 2;
		const hm = new Int32Array(W * W);
		const water = B.BWater | (1 << 8);
		let hpos = 0;
		const zpix = (x, y) => world.zmap[(x + IMAX) + (y + IMAX) * TOT];
		const hpix = (x, y) => world.hmap[(x + IMAX) + (y + IMAX) * TOT];
		for (let y = -DETSIZE; y < XYSIZE + DETSIZE; y++)
			for (let x = -DETSIZE; x < XYSIZE + DETSIZE; x++) {
				const seed = zpix(x, y) & 0xFFFFF;
				if (seed === 0) { hm[hpos++] = water; continue; }
				const kind = kindAt(seed);
				const gem = this.gmap[seed % this.gmap.length];
				let soil = TABLES.soils[kind];
				// sans clé : calcul en flottants 32 bits, comme Flash
				let height = !this.flash ? Math.trunc(hpix(x, y) * TABLES.heights[kind] / (1 << (8 - ZBITS)))
					: Math.trunc(Math.fround(Math.fround(hpix(x, y) * Math.fround(TABLES.heights[kind])) * 0.125));
				let recall = false;
				while (height >= ZMAX) {
					height -= ZMAX;
					height = ZMAX - height - 1;
					recall = true;
				}
				if (recall && height < ZMAX - 3) {
					const lava = TABLES.lavas[kind];
					if (lava) {
						soil = lava;
						height = ZMAX - 3 - height;
						height = Math.trunc(height * 0.5);
						height = ZMAX - 3 - height;
					}
				}
				if (height < 1) height = 1;
				hm[hpos++] = (gem << 16) | ((height + 1) << 8) | soil;
			}
		this.hm = hm;

		// sol
		const t = this.t;
		const rgem = new Rand(0, this.flash);
		for (let y = 0; y < XYSIZE; y++) {
			hpos = (y + DETSIZE) * W + DETSIZE;
			for (let x = 0; x < XYSIZE; x++) {
				const code = hm[hpos++];
				const soil = code & 0xFF;
				const gem = code >>> 16;
				let h = (code >> 8) & 0xFF;
				let a = this.addr(x, y, 0);
				// comme Generator.hx : la graine ne dépend que de la colonne, pas de la hauteur ;
				// une colonne tirée devient donc un pilier de pierres précieuses (ou d'or) sur toute la hauteur de l'île
				let pillar = false;
				if (gem !== 0) {
					rgem.initSeed(this.key ? prf(this.key, T_GEMCOL, cx + x, cy + y) : ((cx + x) & 0xFFFFF) + ((cy + y) & 0xFFFFF) * XYSIZE * 11);
					pillar = rgem.random(gem >> 8) === 0;
				}
				while (h-- > 0) {
					t[a] = pillar && h !== 0 ? (gem & 0xFF) : soil;
					a += 1 << ZSHIFT;
				}
			}
		}

		// détails (arbres, nuages, animaux...)
		// Generator.hx : dmap.perlinNoise(64, 64, 1, 0, false, true, 7 (RVB), ...) ; d1 = bleu, d2 = vert, d3 = rouge
		const dT = Turbulence.get(0);
		const cur = this.cur;
		hpos = 0;
		for (let y = -DETSIZE; y < XYSIZE + DETSIZE; y++)
			for (let x = -DETSIZE; x < XYSIZE + DETSIZE; x++) {
				const hp = hpos++;
				const seed = zpix(x, y) & 0xFFFFF;
				if (seed === 0) continue;
				const kind = KINDS[kindAt(seed)];
				const f = this[kind];
				if (!f) continue;
				const gx = cx + x, gy = cy + y;
				const clamp = v => v < 0 ? 0 : v > 127 ? 127 : v;
				cur.d1 = clamp(dT.pixel(2, gx, gy, 1 / 64, 1) - 65);
				cur.d2 = clamp(dT.pixel(1, gx, gy, 1 / 64, 1) - 65);
				cur.d3 = clamp(dT.pixel(0, gx, gy, 1 / 64, 1) - 65);
				cur.x = x; cur.y = y;
				cur.z = (hm[hp] >> 8) & 0xFF;
				cur.r.initSeed((gx & 0xFFFFF) + (gy & 0xFFFFF) * XYSIZE * 11);
				f.call(this);
			}

		// coffres
		rgem.initSeed(this.key ? prf(this.key, T_CHEST, cx, cy) : (cx & 0xFFFFF) + (cy & 0xFFFFF) * XYSIZE * 11);
		let chests = 4 + rgem.random(3);
		let retry = 1000;
		const hAt = (x, y) => (hm[(x + DETSIZE) + (y + DETSIZE) * W] >> 8) & 0xFF;
		while (retry > 0 && chests > 0) {
			const x = rgem.random(XYSIZE), y = rgem.random(XYSIZE);
			const h = hAt(x, y);
			if (h > 1 && this.oset(x, y, h, B.BChest)) { retry = 1000; chests--; } else retry--;
		}
		if (chests > 0) chests = Math.sqrt(zx * zx + zy * zy) < 20 ? 0 : 1;
		let guard = 1000;
		while (chests > 0 && --guard > 0) {
			const x = rgem.random(XYSIZE - 8) + 4, y = rgem.random(XYSIZE - 8) + 4;
			if (hAt(x, y) > 1) continue;
			chests -= 2 + rgem.random(2);
			for (let dx = -2; dx < 4; dx++)
				for (let dy = -2; dy < 4; dy++)
					for (let h = 1; h < 4; h++) {
						const center = dx >= -1 && dx <= 2 && dy >= -1 && dy <= 2;
						this.set(x + dx, y + dy, h, center ? (h === 3 ? B.BWater : B.BChest) : B.BInvisible);
					}
		}

		// fragments de dolmen
		let dolparts = 2 + rgem.random(8);
		retry = 10000;
		while (retry > 0 && dolparts > 0) {
			const x = rgem.random(XYSIZE - 2) + 1, y = rgem.random(XYSIZE - 2) + 1;
			const h = hAt(x, y);
			if (h > 1 && this.oset(x, y, h, B.BDolpart)) {
				this.oset(x, y, h + 1, B.BDolpart);
				this.oset(x, y, h + 2, B.BDolpart);
				retry = 10000;
				dolparts--;
			} else retry--;
		}

		// mer
		for (let x = 0; x < XYSIZE; x++)
			for (let y = 0; y < XYSIZE; y++)
				t[this.addr(x, y, 0)] = B.BWater;

		// biome de chaque colonne (pour la carte)
		const biome = new Uint8Array(XYSIZE * XYSIZE);
		for (let y = 0; y < XYSIZE; y++)
			for (let x = 0; x < XYSIZE; x++) {
				const s = zpix(x, y) & 0xFFFFF;
				biome[x + y * XYSIZE] = s ? kindAt(s) + 1 : 0;
			}
		return { blocks: t, biome };
	}

	grid(g) {
		const c = this.cur;
		return ((c.x + this.cx) & 0xFFFFFF) % g === 0 && ((c.y + this.cy) & 0xFFFFFF) % g === 1;
	}
	diag8() { const c = this.cur; return ((c.x + this.cx + c.y + this.cy) & 7) !== 0; }

	KSoilTree() {
		if (!this.grid(2) || !this.p(10)) return;
		this.genClassicTree(3, 5, B.BSoilTree1, B.BSoilTree2);
	}
	KAutumnTree() {
		const c = this.cur;
		if (((c.d1 * c.d2) & 7) === 0) this.set(c.x, c.y, c.z - 1, B.BAutumnTree2);
		if (!this.grid(3) || !this.p(7)) return;
		this.genClassicTree(4, 7, B.BAutumnTree1, B.BAutumnTree2);
	}
	KHighTree() {
		const c = this.cur;
		if (this.diag8() || !this.p(3)) return;
		for (let dx = -2; dx < 3; dx++)
			for (let dy = -2; dy < 3; dy++)
				if (dx * dx + dy * dy < 8 && this.has(c.x + dx, c.y + dy, c.z - 1))
					this.set(c.x + dx, c.y + dy, c.z - 1, B.BHighTree3);
		this.genRTree(10 + this.rand(7), B.BHighTree1, B.BHighTree2);
	}
	KClouds() {
		const c = this.cur;
		if (this.diag8() || !this.p(40)) return;
		let z = c.z + 12 + this.rand(10);
		const size = 3 + this.rand(4);
		const ray = size * size;
		if (z + size >= ZSIZE - 3) z = ZSIZE - 3 - size;
		for (let dx = -size; dx <= size; dx++)
			for (let dy = -size; dy <= size; dy++)
				for (let dz = -size; dz <= size; dz++) {
					const d = dx * dx + dy * dy + dz * dz;
					if (d < ray) this.oset(c.x + dx, c.y + dy, z + dz, d <= ray >> 1 ? B.BClouds1 : B.BClouds2);
				}
	}
	KSphereTree() {
		const c = this.cur;
		if (this.diag8() || !this.p(10)) return;
		const size = 3 + this.rand(4);
		for (let dx = -size; dx <= size; dx++)
			for (let dy = -size; dy <= size; dy++)
				for (let dz = -size; dz <= size; dz++)
					if (dx * dx + dy * dy + dz * dz < size * size) this.oset(c.x + dx, c.y + dy, c.z + dz, B.BSphereTree1);
	}
	KLargeTree() {
		const c = this.cur;
		if (this.diag8() || !this.p(80)) return;
		const size = 4, ox = c.x, oy = c.y;
		for (let dx = -size; dx <= size; dx++)
			for (let dy = -size; dy <= size; dy++)
				if (dx * dx + dy * dy < size * size) {
					c.x = ox + dx; c.y = oy + dy;
					this.genRTree(8 + this.rand(15), B.BLargeTree1, B.BLargeTree2);
					let dz = 0;
					for (let k = 0; k < 20; k++) {
						this.oset(c.x, c.y, c.z + dz - 1, B.BLargeTree1);
						if (this.rand(30) === 0 && dz > -3) dz--;
						if (this.rand(30) === 0 && dz < 1) dz++;
						if (this.rand(5) === 0) c.x++;
						if (this.rand(5) === 0) c.x--;
						if (this.rand(5) === 0) c.y++;
						if (this.rand(5) === 0) c.y--;
					}
					dz += 8 + this.rand(15);
					if (this.has(c.x, c.y, c.z + dz) && this.get(c.x, c.y, c.z + dz) === B.BLargeTree2)
						this.set(c.x, c.y, c.z + dz, B.BFruit);
				}
		c.x = ox; c.y = oy;
	}
	KSnowSapin() {
		const c = this.cur;
		if (this.diag8() || !this.p(10)) return;
		this.set(c.x, c.y, c.z++, B.BSnowSapin1);
		this.set(c.x, c.y, c.z++, B.BSnowSapin1);
		let size = 2 + this.rand(3), k = 0;
		while (size > 0) {
			for (let dx = -size; dx <= size; dx++)
				for (let dy = -size; dy <= size; dy++)
					if (dx * dx + dy * dy < size * size) this.set(c.x + dx, c.y + dy, c.z, B.BSnowSapin2);
			c.z++;
			if (k > 0 && this.rand(4 - k) === 0) { k = 0; size--; } else k++;
		}
	}
	KJungle() {
		const c = this.cur;
		if (this.diag8() || !this.p(2)) return;
		let x = c.x, y = c.y, z = c.z;
		const r9 = this.rand(9);
		const b = r9 < 2 ? B.BJungle1 : r9 < 4 ? B.BJungle2 : B.BJungle3;
		const n = 5 + this.rand(50);
		for (let i = 0; i < n; i++) {
			if (this.rand(3) === 0) z++;
			if (this.rand(30) === 0) z--;
			if (this.rand(5) === 0) x++;
			if (this.rand(5) === 0) x--;
			if (this.rand(5) === 0) y++;
			if (this.rand(5) === 0) y--;
			this.oset(x, y, z, b);
		}
		for (let i = 0; i < 50; i++) {
			if (this.rand(5) === 0) x++;
			if (this.rand(5) === 0) x--;
			if (this.rand(5) === 0) y++;
			if (this.rand(5) === 0) y--;
			this.oset(x, y, z, b);
		}
		if (!this.p(10)) return;
		x = c.x; y = c.y; z = c.z + 15;
		for (let i = 0; i < 10; i++)
			if (this.has(x, y, --z)) {
				let dx = 0, dy = 0;
				switch (this.rand(4)) { case 0: dx = 1; break; case 1: dx = -1; break; case 2: dy = 1; break; default: dy = -1; }
				this.set(x + dx, y + dy, z, B.BKoala);
				this.set(x - dx, y - dy, z, B.BKoala);
				x += dy; y += dx;
				this.set(x, y, z, B.BKoala);
				this.set(x, y, z + 1, B.BKoala);
				return;
			}
	}
	KCaverns() {
		const c = this.cur;
		if (((c.d1 + c.d2) & 16) !== 0) return;
		let z = c.z >> 2;
		if (z === 0) {
			this.set(c.x, c.y, z++, B.BCaverns);
			this.set(c.x, c.y, z++, B.BCaverns);
			this.set(c.x, c.y, z++, B.BCaverns);
			this.set(c.x, c.y, z++, B.BCaverns1);
		} else {
			this.set(c.x, c.y, z++, B.BCaverns1);
			this.set(c.x, c.y, z++, 0);
			this.set(c.x, c.y, z++, 0);
			this.set(c.x, c.y, z++, 0);
			if (this.has(c.x, c.y, z)) {
				this.set(c.x, c.y, z, B.BCaverns1);
				if (this.diag8() || !this.p(10)) return;
				this.set(c.x, c.y, --z, B.BCaverns2);
				this.set(c.x, c.y, --z, B.BCaverns2);
				this.set(c.x, c.y, --z, B.BCaverns2);
			}
		}
	}
	KField() {
		const c = this.cur;
		if (c.d1 > 115 || c.d2 > 115) {
			if (c.d1 > 120 || c.d2 > 120) this.set(c.x, c.y, c.z, B.BField1);
		} else if (((c.d1 * c.d2) & 8) === 0) this.set(c.x, c.y, c.z, B.BField2);
	}
	KSwamp() {
		const c = this.cur;
		if (((c.d1 + c.d2) & 16) === 0) this.set(c.x, c.y, c.z - 1, B.BSwamp3);
		if (this.p(31)) this.genRTree(3 + this.rand(4), B.BSwamp1, B.BSwamp2);
	}
	KSoilPeaks() {
		const c = this.cur;
		if (((c.d1 + c.d2) & 8) === 0) this.set(c.x, c.y, c.z, B.BSoilPeaks1);
	}
	KPilarPlain() {
		const c = this.cur;
		if ((c.d3 & 15) >= 12) this.set(c.x, c.y, c.z - 1, B.BPilarPlain1);
		else if ((c.d3 & 15) <= 3 && this.p(101)) {
			const size = 9 + this.rand(9);
			for (let z = 0; z < size; z++) {
				this.set(c.x, c.y, c.z + z, B.BPilarPlain2);
				if ((z & 1) === 1) {
					if (this.p(5)) this.set(c.x + 1, c.y, c.z + z, B.BPilarPlain2);
					if (this.p(5)) this.set(c.x - 1, c.y, c.z + z, B.BPilarPlain2);
					if (this.p(5)) this.set(c.x, c.y - 1, c.z + z, B.BPilarPlain2);
					if (this.p(5)) this.set(c.x, c.y + 1, c.z + z, B.BPilarPlain2);
				}
			}
		}
	}
	KFlowerPlain() {
		const c = this.cur;
		if (this.p(11)) this.set(c.x, c.y, c.z - 1, B.BFlowerPlain1);
		else if (this.p(101)) this.set(c.x, c.y, c.z - 1, B.BFlowerPlain2);
		else if (this.p(2001) && this.has(c.x - 2, c.y, c.z - 1)) {
			for (let z = 0; z < 5; z++) {
				this.set(c.x, c.y, c.z + z, B.BFlowerPlain3);
				this.set(c.x - 2, c.y, c.z + z, B.BFlowerPlain3);
			}
			this.set(c.x - 1, c.y, c.z + 4, B.BFlowerPlain3);
		}
	}
	KSavana() {
		const c = this.cur;
		if (!this.grid(5) || !this.p(11)) {
			if (((c.x + this.cx + c.y + this.cy) & 3) === 0 && (c.d1 % 20) === 1) this.set(c.x, c.y, c.z, B.BSavana1);
			return;
		}
		let dx, dy;
		if (this.p(2)) { dx = -1; dy = 0; } else { dx = 0; dy = -1; }
		let x = c.x, y = c.y, z = c.z;
		if (this.p(3)) {
			if (this.has(x + dx * 2, y + dy * 2, z - 1)) {
				this.set(x, y, z, B.BSavana2);
				this.set(x + dx * 2, y + dy * 2, z, B.BSavana2);
				this.set(x, y, z + 1, B.BSavana2);
				this.set(x + dx, y + dy, z + 1, B.BSavana2);
				this.set(x + dx * 2, y + dy * 2, z + 1, B.BSavana2);
				this.set(x, y, z + 2, B.BSavana2);
				this.set(x - dx, y - dy, z + 2, B.BSavana2);
			}
		} else if (this.p(13)) {
			if (this.has(x + dx * 2, y + dy * 2, z - 1) && this.has(x + dy, y + dx, z - 1) && this.has(x + dx * 2 + dy, y + dy * 2 + dx, z - 1)) {
				this.set(x, y, z, B.BSavana3);
				this.set(x + dy, y + dx, z, B.BSavana3);
				this.set(x + dx * 2, y + dy * 2, z, B.BSavana3);
				this.set(x + dx * 2 + dy, y + dy * 2 + dx, z, B.BSavana3);
				for (let k = 0; k < 3; k++) {
					z++;
					for (let mx = -1; mx < 4; mx++)
						for (let my = -1; my < 3; my++)
							this.set(x + mx * dx + my * dy, y + mx * dy + my * dx, z, B.BSavana3);
				}
				for (let k = 0; k < 2; k++) {
					this.set(x + dx * 4, y + dy * 4, z, B.BSavana3);
					this.set(x + dx * 4 + dy, y + dy * 4 + dx, z, B.BSavana3);
					this.set(x + dx * 5, y + dy * 5, z, B.BSavana3);
					this.set(x + dx * 5 + dy, y + dy * 5 + dx, z, B.BSavana3);
					z--;
				}
				this.set(x + dx * 5, y + dy * 5, z, B.BSavana3);
				this.set(x + dx * 5 + dy, y + dy * 5 + dx, z, B.BSavana3);
			}
		}
	}
	KDesert() {
		const c = this.cur;
		if (this.diag8() || !this.p(19)) return;
		const n = 2 + this.rand(3);
		for (let z = 0; z < n; z++) this.set(c.x, c.y, c.z++, B.BDesert1);
		c.z--;
		if (this.p(2)) {
			for (let z = 0; z < 2; z++) this.set(c.x - 1, c.y, c.z + z, B.BDesert1);
			if (this.p(2)) for (let z = 0; z < 2; z++) this.set(c.x + 1, c.y, c.z + z, B.BDesert1);
		} else if (this.p(2)) {
			for (let z = 0; z < 2; z++) this.set(c.x, c.y - 1, c.z + z, B.BDesert1);
			if (this.p(2)) for (let z = 0; z < 2; z++) this.set(c.x, c.y + 1, c.z + z, B.BDesert1);
		}
	}
	KFlying() {
		const c = this.cur;
		// l'île est retournée et envoyée dans le ciel
		const blocks = [];
		if (!this.outside(c.x, c.y, 0)) {
			while (true) {
				const z = blocks.length + 1;
				if (!this.has(c.x, c.y, z)) break;
				blocks.push(this.get(c.x, c.y, z));
				this.set(c.x, c.y, z, 0);
			}
		}
		c.z = ZMAX - ((blocks.length * 3) >> 1);
		for (const b of blocks) this.set(c.x, c.y, c.z++, b);
		if (this.diag8() || !this.p(17)) return;
		const n = 2 + this.rand(3);
		for (let z = 0; z < n; z++) this.set(c.x, c.y, c.z++, B.BFlying1);
		c.z--;
		for (let d = 1; d < 3; d++) {
			this.set(c.x + d, c.y, c.z, B.BFlying2);
			this.set(c.x - d, c.y, c.z, B.BFlying2);
			this.set(c.x, c.y + d, c.z, B.BFlying2);
			this.set(c.x, c.y - d, c.z, B.BFlying2);
		}
	}

	genClassicTree(size, size2, wood, leaves) {
		const c = this.cur;
		size += this.rand(size2);
		for (let k = 0; k < size; k++) this.set(c.x, c.y, c.z++, wood);
		let l = size >> 1, repeat = 4;
		while (l >= 0) {
			for (let dx = -l; dx <= l; dx++)
				for (let dy = -l; dy <= l; dy++)
					this.oset(c.x + dx, c.y + dy, c.z, leaves);
			c.z++;
			if (repeat === 0 || this.rand(2) === 0) { repeat = 4; l--; } else repeat--;
		}
	}

	genRTree(size, tree, leaves) {
		const c = this.cur;
		if (size + c.z >= ZMAX - 1) {
			const s2 = ZMAX - 1 - c.z;
			if (s2 < Math.trunc(size / 3)) return;
			size = s2;
		}
		const root = (dx, dy) => {
			let dz = 0;
			while (dz < 64 && this.oset(c.x + dx, c.y + dy, c.z - dz, tree)) dz++;
		};
		if (this.p(3)) root(1, 0);
		if (this.p(3)) root(-1, 0);
		if (this.p(3)) root(0, -1);
		if (this.p(3)) root(0, 1);
		for (let dz = 0; dz < size; dz++) this.set(c.x, c.y, c.z + dz, tree);
		let dz = size - 1;
		for (let i = 0; i < 10; i++) {
			let dx = 0, dy = 0;
			for (let k = 0; k < 20; k++) {
				this.oset(c.x + dx, c.y + dy, c.z + dz, leaves);
				switch (this.rand(5)) {
					case 0: dx++; break; case 1: dy++; break; case 2: dx--; break; case 3: dy--; break;
				}
			}
		}
	}
}
