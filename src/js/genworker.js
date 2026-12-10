// Worker de génération des zones (jeu hors ligne seulement : en ligne, le monde vient du serveur, voir ZoneStore)
import { Generator } from './worldgen.js';

const gens = {};
self.onmessage = e => {
	const { id, zx, zy, universe } = e.data;
	const g = gens[universe] || (gens[universe] = new Generator(universe));
	const { blocks, biome } = g.generate(zx, zy);
	self.postMessage({ id, zx, zy, universe, blocks, biome }, [blocks.buffer, biome.buffer]);
};
