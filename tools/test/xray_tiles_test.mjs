// Essai : les tuiles « vrai terrain » (admins, rayons X) contiennent les filons enfermés ; celles des joueurs non.
// usage (dans le conteneur) : node tools/test/xray_tiles_test.mjs [bx by]
import zlib from 'node:zlib';
import { worldTile } from '../../server/game/world.mjs';
const [bx, by] = process.argv.length > 3 ? process.argv.slice(2, 4).map(Number) : [-13, 10];
const VEINS = new Set([62, 63, 64, 65, 69, 55]);
let a = 0, b = 0, diff = 0;
for (let t = 0; t < 256; t++) {
	const p = zlib.inflateRawSync(await worldTile(bx, by, t, false)), v = zlib.inflateRawSync(await worldTile(bx, by, t, true));
	if (p.length !== v.length) throw new Error('tailles différentes, tuile ' + t);
	for (let i = 256; i < p.length; i++) { if (VEINS.has(p[i])) a++; if (VEINS.has(v[i])) b++; if (p[i] !== v[i]) diff++; }
	for (let i = 0; i < 256; i++) if (p[i] !== v[i]) throw new Error('biome différent, tuile ' + t);
}
console.log(`zone (${bx}, ${by}) : filons vus par un joueur ${a}, par un admin (rayons X) ${b}, kubes différents ${diff}`);
process.exit(b > a && diff === b - a ? 0 : 1);
