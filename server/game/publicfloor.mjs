// Sol des zones publiques (zones de départ), comme dans le monde d'origine (archive Eternaltwin, 2022) : le niveau le plus bas
// (hauteur 1) est entièrement fait du sol de l'île (Hautes Cîmes : Terre Sombre), avec des lignes de béton. Les joueurs peuvent
// tout creuser au-dessus ; ce niveau-là se régénère tout seul, toutes les 30 minutes (le béton et les kubes posés ne sont pas touchés).
// Béton : la forme des Hautes Cîmes d'origine, la même dans chaque zone (relevée dans l'archive) : un carré de 3 x 3 près du centre
// (x 13 à 15, y 15 à 17), une ligne de 1 kube vers l'est (y 16) et une vers le sud (x 14), jusqu'au bord de la zone. Le béton ne
// se pose que collé à un autre béton : ce sont les départs des ponts.
// Seules les cases vides sont remplies (béton dans la forme, sol ailleurs) : rien d'autre n'est jamais remplacé.
import { Db } from '../core/db.mjs';
import { B_FIXED, B_WATER, START_ZONES } from './constants.mjs';
import { worldBase, worldBlocks } from './world.mjs';
import { publish } from '../realtime.mjs';

const Z = 1;   // le niveau le plus bas (0 : la mer)

// cases des lignes de béton d'une zone
export function betonLines(zx, zy) {
	const x0 = zx * 32, y0 = zy * 32, out = new Set();
	const add = (x, y) => out.add(`${x + x0},${y + y0}`);
	for (let x = 13; x <= 15; x++) for (let y = 15; y <= 17; y++) add(x, y);   // carré
	for (let x = 16; x < 32; x++) add(x, 16);   // vers l'est
	for (let y = 18; y < 32; y++) add(14, y);   // vers le sud
	return out;
}

// go = false : compte seulement. Rend { soil, concrete } : cases remises en sol, bétons posés.
export async function regenPublicFloor({ go = true, log = () => { } } = {}) {
	const db = new Db();
	const total = { soil: 0, concrete: 0 };
	try {
		const players = await db.all('SELECT px, py, pz FROM players WHERE px IS NOT NULL AND pz < 2.5');
		for (const [zx, zy] of START_ZONES) {
			const x0 = zx * 32, y0 = zy * 32;
			const cells = [];
			for (let y = y0; y < y0 + 32; y++) for (let x = x0; x < x0 + 32; x++) cells.push([x, y, Z]);
			const cur = await worldBlocks({ db }, cells);
			// sol de l'île : le kube le plus courant à cette hauteur dans le terrain d'origine
			const base = new Map(), count = new Map();
			for (const [x, y] of cells) { const b = await worldBase(x, y, Z); base.set(`${x},${y}`, b); if (b && b !== B_WATER) count.set(b, (count.get(b) || 0) + 1); }
			const soil = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
			if (!soil) { log(`Zone [${zx}][${zy}] : pas de sol, rien à faire`); continue; }
			const lines = betonLines(zx, zy), out = [];
			let nSoil = 0, nFix = 0;
			for (const [x, y] of cells) {
				const k = `${x},${y}`;
				if ((cur.get(`${x},${y},${Z}`) ?? 0) !== 0) continue;   // seulement le vide
				// un joueur dans un trou à cet endroit : on attend la prochaine fois (il ne se retrouve pas dans un kube)
				if (players.some(p => Math.abs(p.px - (x + 0.5)) < 1 && Math.abs(p.py - (y + 0.5)) < 1)) continue;
				const want = lines.has(k) ? B_FIXED : soil;
				if (want === B_FIXED) nFix++; else nSoil++;
				out.push([x, y, Z, want]);
				if (!go) continue;
				const bx = Math.floor(x / 256), by = Math.floor(y / 256), a = (x - bx * 256) | ((y - by * 256) << 8) | (Z << 16);
				if (want === base.get(k)) await db.q('DELETE FROM world_edits WHERE gx = ? AND gy = ? AND addr = ?', [bx, by, a]);   // terrain d'origine
				else await db.q(`INSERT INTO world_edits (gx, gy, addr, block, player_id, updated_at) VALUES (?, ?, ?, ?, NULL, CURRENT_TIMESTAMP)
					ON CONFLICT (gx, gy, addr) DO UPDATE SET block = EXCLUDED.block, player_id = NULL, updated_at = EXCLUDED.updated_at`, [bx, by, a, want]);
				await db.q('INSERT INTO edit_log (gx, gy, addr, block, player_id) VALUES (?, ?, ?, ?, NULL)', [bx, by, a, want]);
			}
			if (go) for (let i = 0; i < out.length; i += 150) publish({ t: 'e', by: 0, l: out.slice(i, i + 150) });
			total.soil += nSoil; total.concrete += nFix;
			log(`Zone [${zx}][${zy}] : ${nSoil} case(s) de sol, ${nFix} béton(s)${go ? '' : ' (aperçu)'}`);
		}
	} finally {
		await db.release();
	}
	return total;
}
