// Îles gardées de l'ancien monde en ligne, pour passer à la nouvelle gen (v2) sans toucher à ce que les joueurs ont construit.
// usage (serveur) : KUBE_WORLD_SECRET=… node server/gen/keep-islands.mjs <modifs.tsv> <cache/world/u0> <sortie cache/world/u0.keep> [zones.tsv]
//   modifs.tsv : « gx gy addr block » par ligne (table world_edits)
// Une île est gardée en entier dès qu'elle a une vraie modification (piller un Coffre ou un fragment de Dolmen ne compte pas) ;
// un bloc posé sur l'eau (pont) est gardé aussi. Puis on calcule pour chaque colonne sa distance (en kubes, ~euclidienne) à ce
// qui est gardé : ≤ KEEP_R -> colonne de l'ancien monde ; ≤ MOAT_R -> bras de mer (pas de terre de la nouvelle gen).
// Une autre île de l'ancien monde qui entre dans KEEP_R est gardée en entier aussi (sinon elle serait coupée).
// Sortie (deflate brut) : u32 taille de l'en-tête, en-tête JSON { keepR, moatR, clusters: [{ x0, y0, w, h }] }, puis les
// distances (1 octet par colonne, 255 = loin) de chaque groupe, ligne par ligne.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { inflateRawSync, deflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { Generator, World } from '../../src/js/worldgen.js';
import { B } from '../../src/js/blocks.js';

export const KEEP_R = 8, MOAT_R = 24;

// lecture du fichier produit (utilisé aussi par server/gen/world.mjs)
export function loadKeep(file) {
	const raw = inflateRawSync(readFileSync(file));
	const n = raw.readUInt32LE(0), head = JSON.parse(raw.subarray(4, 4 + n).toString('utf8'));
	let o = 4 + n;
	const cl = head.clusters.map(c => { const d = raw.subarray(o, o + c.w * c.h); o += c.w * c.h; return { ...c, d }; });
	const dist = (X, Y) => {
		for (const c of cl) { const x = X - c.x0, y = Y - c.y0; if (x >= 0 && y >= 0 && x < c.w && y < c.h) return c.d[x + y * c.w]; }
		return 255;
	};
	return { ...head, clusters: cl, dist };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('keep-islands.mjs')) {
	const [editsFile, cacheDir, outFile, zonesFile] = process.argv.slice(2);
	if (!outFile) { console.error('usage : keep-islands.mjs modifs.tsv cache/world/u0 sortie.keep [zones.tsv]'); process.exit(2); }
	const secret = process.env.KUBE_WORLD_SECRET || '';
	let key = null;
	if (secret) { const h = createHash('sha256').update('kube-world:' + secret).digest(); key = [h.readUInt32LE(0), h.readUInt32LE(4)]; }
	const oldGen = new Generator(0, { key });

	// ancien monde : blocs d'une grande zone (cache, sinon recalculé) ; terre à z = 1 d'une grande zone
	const blocksCache = new Map(), landCache = new Map();
	const oldBlocks = (bx, by) => {
		const k = bx + ',' + by;
		if (!blocksCache.has(k)) {
			const f = `${cacheDir}/${bx}_${by}.bin.gz`;
			blocksCache.set(k, existsSync(f) ? inflateRawSync(readFileSync(f)) : oldGen.generate(bx, by).blocks.slice());
			if (blocksCache.size > 64) blocksCache.delete(blocksCache.keys().next().value);
		}
		return blocksCache.get(k);
	};
	const oldLand = (bx, by) => {
		const k = bx + ',' + by;
		if (!landCache.has(k)) {
			const f = `${cacheDir}/${bx}_${by}.bin.gz`, m = new Uint8Array(65536);
			if (existsSync(f)) { const b = inflateRawSync(readFileSync(f)); for (let i = 0; i < 65536; i++) { const v = b[i | 65536]; m[i] = v && v !== B.BWater ? 1 : 0; } }
			else { const w = new World(1234567, key); w.generate(bx * 256, by * 256); for (let i = 0; i < 65536; i++) m[i] = w.zmap[(i & 255) + 256 + ((i >> 8) + 256) * 768] ? 1 : 0; }
			landCache.set(k, m);
		}
		return landCache.get(k);
	};

	// vraies modifications -> colonnes de départ
	const seeds = []; let loot = 0;
	for (const l of readFileSync(editsFile, 'utf8').split('\n')) {
		if (!l.trim()) continue;
		const [gx, gy, addr, block] = l.split('\t').map(Number);
		const orig = oldBlocks(gx, gy)[addr];
		if (block === 0 && (orig === B.BChest || orig === B.BDolpart)) { loot++; continue; }
		seeds.push([gx * 256 + (addr & 255), gy * 256 + ((addr >> 8) & 255)]);
	}
	const nEdits = seeds.length;
	// zones 32 x 32 à garder en entier (locations) : « zx zy » par ligne, fichier facultatif
	if (zonesFile) for (const l of readFileSync(zonesFile, 'utf8').split('\n')) {
		if (!l.trim()) continue;
		const [zx, zy] = l.split('\t').map(Number);
		for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) seeds.push([zx * 32 + x, zy * 32 + y]);
	}

	// groupes de grandes zones proches (marge de 2 grandes zones autour)
	const tiles = new Set(seeds.map(([X, Y]) => Math.floor(X / 256) + ',' + Math.floor(Y / 256)));
	const left = new Set(tiles), groups = [];
	while (left.size) {
		const first = left.values().next().value; left.delete(first);
		const g = [first], st = [first];
		while (st.length) {
			const [x, y] = st.pop().split(',').map(Number);
			for (const t of [...left]) { const [u, v] = t.split(',').map(Number); if (Math.abs(u - x) <= 4 && Math.abs(v - y) <= 4) { left.delete(t); g.push(t); st.push(t); } }
		}
		const xs = g.map(t => +t.split(',')[0]), ys = g.map(t => +t.split(',')[1]);
		groups.push({ bx0: Math.min(...xs) - 2, by0: Math.min(...ys) - 2, bx1: Math.max(...xs) + 2, by1: Math.max(...ys) + 2 });
	}

	const clusters = [];
	for (const gr of groups) {
		const w = (gr.bx1 - gr.bx0 + 1) * 256, h = (gr.by1 - gr.by0 + 1) * 256, x0 = gr.bx0 * 256, y0 = gr.by0 * 256;
		const land = new Uint8Array(w * h), kept = new Uint8Array(w * h);
		for (let by = gr.by0; by <= gr.by1; by++) for (let bx = gr.bx0; bx <= gr.bx1; bx++) {
			const m = oldLand(bx, by), ox = (bx - gr.bx0) * 256, oy = (by - gr.by0) * 256;
			for (let y = 0; y < 256; y++) land.set(m.subarray(y * 256, y * 256 + 256), ox + (oy + y) * w);
		}
		let nIsl = 0;
		const fill = a => {   // île entière (terre 4-connexe à z = 1)
			if (kept[a] || !land[a]) return; const st = [a]; kept[a] = 1; nIsl++;
			while (st.length) { const b = st.pop(), x = b % w;
				for (const c of [x > 0 ? b - 1 : -1, x < w - 1 ? b + 1 : -1, b - w, b + w])
					if (c >= 0 && c < w * h && land[c] && !kept[c]) { kept[c] = 1; st.push(c); } }
		};
		for (const [X, Y] of seeds) {
			const x = X - x0, y = Y - y0; if (x < 0 || y < 0 || x >= w || y >= h) continue;
			const a = x + y * w;
			if (land[a]) fill(a);
			else { kept[a] = 1; for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1],[2,0],[-2,0],[0,2],[0,-2]]) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) fill(xx + yy * w); } }
		}
		// distance (chanfrein 3-4, /3) à ce qui est gardé ; une île qui entre dans KEEP_R est gardée en entier
		const d = new Uint16Array(w * h);
		const dt = () => {
			for (let a = 0; a < w * h; a++) d[a] = kept[a] ? 0 : 65535;
			for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = x + y * w; let v = d[a];
				if (x > 0) v = Math.min(v, d[a - 1] + 3); if (y > 0) { v = Math.min(v, d[a - w] + 3); if (x > 0) v = Math.min(v, d[a - w - 1] + 4); if (x < w - 1) v = Math.min(v, d[a - w + 1] + 4); } d[a] = v; }
			for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const a = x + y * w; let v = d[a];
				if (x < w - 1) v = Math.min(v, d[a + 1] + 3); if (y < h - 1) { v = Math.min(v, d[a + w] + 3); if (x < w - 1) v = Math.min(v, d[a + w + 1] + 4); if (x > 0) v = Math.min(v, d[a + w - 1] + 4); } d[a] = v; }
		};
		for (let pass = 0; pass < 6; pass++) {
			dt(); let grew = false;
			for (let a = 0; a < w * h; a++) if (land[a] && !kept[a] && d[a] <= KEEP_R * 3) { fill(a); grew = true; }
			if (!grew) break;
		}
		dt();
		const out = new Uint8Array(w * h);
		for (let a = 0; a < w * h; a++) out[a] = Math.min(255, Math.round(d[a] / 3));
		let nk = 0; for (let a = 0; a < w * h; a++) if (kept[a] && land[a]) nk++;
		clusters.push({ x0, y0, w, h, d: out, keptLand: nk, islands: nIsl });
		console.error(`groupe grandes zones x ${gr.bx0}..${gr.bx1} y ${gr.by0}..${gr.by1} : ${nIsl} îles, ${nk} colonnes de terre gardées`);
	}
	const head = Buffer.from(JSON.stringify({ keepR: KEEP_R, moatR: MOAT_R, loot, edits: nEdits, clusters: clusters.map(({ x0, y0, w, h, keptLand, islands }) => ({ x0, y0, w, h, keptLand, islands })) }), 'utf8');
	const n = Buffer.alloc(4); n.writeUInt32LE(head.length, 0);
	writeFileSync(outFile, deflateRawSync(Buffer.concat([n, head, ...clusters.map(c => Buffer.from(c.d))]), { level: 9 }));
	console.error(`modifs : ${nEdits} vraies, ${loot} pillages -> ${outFile}`);
}
