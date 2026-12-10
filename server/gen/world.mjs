// Génère une grande zone (256 x 256 x 32) du monde en ligne. Lancé par le serveur (server/game/world.mjs) quand la zone n'est
// pas encore dans le cache, dans un processus à part (le serveur continue de répondre pendant la génération, ~1 s).
// usage : node server/gen/world.mjs <univers> <bx> <by> <fichier de sortie>
//
// Variable d'environnement KUBE_WORLD_SECRET : le secret du monde. La clé de 64 bits du générateur (voir prf dans src/js/worldgen.js)
// en est dérivée par SHA-256. Sans secret : graines publiques d'origine (monde calculable par tous).
// Écrit deux fichiers :
//   <sortie>.gz  le vrai monde compressé (deflate brut des kubes, ~10 Ko) : la référence gardée par le serveur
//   <sortie>.z   ce que le serveur envoie au jeu : deflate brut de [biome 65 536 octets][kubes 2 Mo] (~4 à 30 Ko), filons cachés
//
// Nouvelle gen (v2, 2026-12) : si <dossier>.keep existe à côté du dossier du cache (ex. cache/world/u0.keep, fait par
// server/gen/keep-islands.mjs), le monde vient de l'algorithme de Flash tiré avec la clé, sauf les îles que les joueurs avaient
// touchées : leurs colonnes (distance ≤ keepR) sont reprises de l'ancien monde (<dossier>-v1/<bx>_<by>.bin.gz, sinon recalculé
// par l'ancienne gen), et la nouvelle gen ne met pas de terre à moins de moatR kubes d'elles (bras de mer).
import { writeFileSync, renameSync, readFileSync, existsSync } from 'node:fs';
import { dirname, basename } from 'node:path';
import { B, buildBlockTable, K_SOLID } from '../../src/js/blocks.js';
import { createHash } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { Generator } from '../../src/js/worldgen.js';
import { loadKeep } from './keep-islands.mjs';

const [u, bx, by, out] = process.argv.slice(2);
if (out === undefined || ![u, bx, by].every(v => /^-?\d+$/.test(v))) { console.error('usage : world.mjs univers bx by fichier'); process.exit(2); }
const secret = process.env.KUBE_WORLD_SECRET || '';
let key = null;
if (secret) { const h = createHash('sha256').update('kube-world:' + secret).digest(); key = [h.readUInt32LE(0), h.readUInt32LE(4)]; }
const keepFile = dirname(out) + '.keep';
let blocks, biome;
if (key && existsSync(keepFile)) {
	const keep = loadKeep(keepFile);
	({ blocks, biome } = new Generator(+u, { key, v2: true, moat: (X, Y) => keep.dist(X, Y) <= keep.moatR }).generate(+bx, +by));
	const cols = [];
	for (let i = 0; i < 65536; i++) if (keep.dist(+bx * 256 + (i & 255), +by * 256 + (i >> 8)) <= keep.keepR) cols.push(i);
	if (cols.length) {   // colonnes gardées : l'ancien monde tel quel
		const old = dirname(out) + '-v1/' + basename(out);
		let ob, obio;
		if (existsSync(old + '.gz') && existsSync(old + '.z')) { ob = inflateRawSync(readFileSync(old + '.gz')); obio = inflateRawSync(readFileSync(old + '.z')).subarray(0, 65536); }
		else ({ blocks: ob, biome: obio } = new Generator(+u, { key }).generate(+bx, +by));
		for (const i of cols) { biome[i] = obio[i]; for (let a = i; a < blocks.length; a += 65536) blocks[a] = ob[a]; }
	}
} else ({ blocks, biome } = new Generator(+u, { key }).generate(+bx, +by));

// Anti « vision à travers les kubes » pour les filons seulement : dans ce que reçoit le jeu, un kube de filon complètement
// enfermé (aucune face vers l'air, l'eau ou un kube transparent) devient le sol de son île. Les pierres précieuses sont à trous :
// un filon visible laisse voir le suivant, donc toute la veine reliée à un kube visible reste visible. Quand un joueur creuse à
// côté, le serveur envoie les vrais kubes (revealVeins dans server/game/world.mjs). Le .gz (vérité du serveur) n'est pas touché.
const seeThrough = new Uint8Array(256);
seeThrough[0] = 1;
for (const b of buildBlockTable(JSON.parse(readFileSync(new URL('../../src/public/tex/atlas.json', import.meta.url), 'utf8')))) if (b && b.kind !== K_SOLID) seeThrough[b.id] = 1;
seeThrough[B.BWater] = 1;
const VEIN = new Uint8Array(256);
for (const v of [B.BAmethyste, B.BEmeraude, B.BRubis, B.BSaphir, B.BGold, B.BDolpart]) { VEIN[v] = 1; seeThrough[v] = 0; }
const sent = blocks.slice();
const seen = new Uint8Array(blocks.length), stack = [];
const exposed = a => {
	const x = a & 255, y = (a >> 8) & 255, z = a >> 16;
	if (x === 0 || x === 255 || y === 0 || y === 255 || z === 31) return true;   // bord de la grande zone : on ne sait pas, visible
	return seeThrough[blocks[a - 1]] || seeThrough[blocks[a + 1]] || seeThrough[blocks[a - 256]] || seeThrough[blocks[a + 256]]
		|| seeThrough[blocks[a + 65536]] || (z > 1 && seeThrough[blocks[a - 65536]]);   // z = 0 : la mer sous l'île, jamais vue
};
for (let a = 65536; a < blocks.length; a++) if (VEIN[blocks[a]] && exposed(a)) { seen[a] = 1; stack.push(a); }
while (stack.length) {   // veine reliée à un kube visible : visible aussi
	const a = stack.pop();
	for (const n of [a - 1, a + 1, a - 256, a + 256, a - 65536, a + 65536])
		if (n >= 65536 && n < blocks.length && !seen[n] && VEIN[blocks[n]]) { seen[n] = 1; stack.push(n); }
}
for (let a = 65536; a < blocks.length; a++) if (VEIN[blocks[a]] && !seen[a]) {
	let s = 0;   // le sol au-dessus du filon (le kube du haut de la colonne d'un filon est toujours du sol)
	for (let u = a + 65536; u < blocks.length && !s; u += 65536) if (blocks[u] && !VEIN[blocks[u]]) s = blocks[u];
	sent[a] = s || B.BFixed;
}

// écriture atomique : un lecteur ne voit jamais un fichier à moitié écrit (.gz d'abord, puis .z : le serveur teste leur présence)
const write = (file, data) => { const tmp = file + '.' + process.pid + '.tmp'; writeFileSync(tmp, data); renameSync(tmp, file); };
const both = new Uint8Array(biome.length + blocks.length);
both.set(biome, 0); both.set(sent, biome.length);
write(out + '.gz', deflateRawSync(blocks, { level: 9 }));
write(out + '.z', deflateRawSync(both, { level: 6 }));
