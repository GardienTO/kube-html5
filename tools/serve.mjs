// Kube en solo, sans base de données ni comptes (la partie est gardée dans le navigateur) : serveur de fichiers local pour le
// site construit (public/ : npm run build), aux mêmes adresses propres que le serveur du jeu, plus le musée (archive/) s'il est là.
//   node tools/serve.mjs [port]      (npm run solo)
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

const ROOT = path.resolve(import.meta.dirname, '..'), DIST = path.join(ROOT, 'public');
if (!fs.existsSync(path.join(DIST, 'index.html'))) {
	console.error('Le site n\'est pas construit : lancez d\'abord « npm run build » (ou yarn build).');
	process.exit(1);
}
const ALIASES = { '': 'index', play: 'jouer', joueur: 'mapage' };   // adresse propre -> page
const port = parseInt(process.argv[2] || '8080', 10);
const noCache = res => res.setHeader('Cache-Control', 'no-cache');
const app = express();
app.use('/archive', express.static(path.join(ROOT, 'archive'), { setHeaders: noCache }));
app.use(express.static(DIST, { index: false, setHeaders: noCache }));
app.get(/^\/([a-z]*)$/, (req, res, next) => {
	const page = path.join(DIST, (ALIASES[req.params[0]] ?? req.params[0]) + '.html');
	if (fs.existsSync(page)) { noCache(res); res.sendFile(page); } else next();
});
app.listen(port, () => console.log(`Kube en solo : http://localhost:${port}/`));
