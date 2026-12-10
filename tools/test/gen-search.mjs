const base = new URL('../../src/js/', import.meta.url).href;
const { Generator, ZSIZE } = await import(base + 'worldgen.js');
const { B } = await import(base + 'blocks.js');
const GEMS = new Set([B.BAmethyste, B.BSaphir, B.BRubis, B.BEmeraude, B.BGold, B.BDolpart]);
const g = new Generator(0);
const mode = process.argv[2];
if (mode === 'gems') {
	let pillars = 0, tall = 0, where = null;
	for (let zx = -2; zx <= 1; zx++) for (let zy = -2; zy <= 1; zy++) {
		const t = g.generate(zx, zy).blocks;
		for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
			let n = 0, id = 0;
			for (let z = 1; z < ZSIZE; z++) { const b = t[x | (y << 8) | (z << 16)]; if (GEMS.has(b)) { n++; id = b; } }
			if (n >= 3) { pillars++; if (n > tall) { tall = n; where = { x: zx * 256 + x, y: zy * 256 + y, n, id }; } }
		}
	}
	console.log('colonnes avec pilier (>=3 gemmes) sur 16 grandes zones :', pillars, 'plus haut :', JSON.stringify(where));
} else {
	const t0 = Date.now();
	for (let r = 140; r <= 150; r++) for (let a = 0; a < 16; a++) {
		const zx = Math.round(r * Math.cos(a * Math.PI / 8)), zy = Math.round(r * Math.sin(a * Math.PI / 8));
		const t = g.generate(zx, zy).blocks;
		for (let i = 0; i < 65536; i++) for (let z = 1; z < ZSIZE; z++) if (t[i | (z << 16)] === B.BFlying1) {
			console.log('hélice trouvée : kube', zx * 256 + (i & 255), zy * 256 + (i >> 8), 'z', z, '=> zone', Math.floor((zx * 256 + (i & 255)) / 32), Math.floor((zy * 256 + (i >> 8)) / 32), (Date.now() - t0) + 'ms');
			process.exit(0);
		}
	}
	console.log('rien trouvé', Date.now() - t0, 'ms');
}
