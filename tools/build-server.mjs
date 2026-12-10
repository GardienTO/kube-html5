// Serveur construit : server/ copié dans build/ (npm run build, après le site). C'est build/ que lancent « npm start » et
// « npm run db:sync » ; server/ reste la source (npm run dev la lance directement). build/ est à la même profondeur que server/ :
// ses chemins vers src/ (générateur du monde, textures) et la racine du site (.env, public/, cache/) restent les mêmes.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const from = path.join(ROOT, 'server'), to = path.join(ROOT, 'build');
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(from, to, { recursive: true });
let n = 0;
const count = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? count(path.join(d, e.name)) : n++; };
count(to);
console.log(`Kube : serveur copié dans build/ (${n} fichiers).`);
