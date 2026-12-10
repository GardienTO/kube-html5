// Configuration du serveur : variables d'environnement (liste et explications : .env.example). Un fichier .env à la racine est lu
// au démarrage s'il existe ; les variables déjà posées par le système passent avant lui.
//   PORT / WSS_PORT : ports du serveur (pages, API, et WebSocket du temps réel si WSS_PORT n'est pas donné ou est le même)
//   KUBE_<CLÉ>      : réglages du jeu (base de données, secrets, chemins...)
// Valeurs : « true » / « false » -> booléen, nombre entier -> nombre, sinon texte. Vide = valeur par défaut.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

export function cfg(key, def = null) {
	const v = process.env['KUBE_' + key.toUpperCase()];
	if (v === undefined || v === '') return def;
	if (v === 'true' || v === 'false') return v === 'true';
	return /^-?\d{1,9}$/.test(v) ? parseInt(v, 10) : v;
}

// chemin du site sur le domaine (« / » ou « /kube/ ») : toutes les adresses du serveur partent de là
export const BASE = ('/' + String(cfg('base_path', '/')).replace(/^\/+|\/+$/g, '') + '/').replace('//', '/');

export const PORT = parseInt(process.env.PORT || cfg('port', 8080), 10);
// WebSocket du temps réel : sur son propre port si WSS_PORT est donné (le serveur web y relaie /ws), sinon sur PORT (adresse <base>ws)
export const WSS_PORT = process.env.WSS_PORT ? parseInt(process.env.WSS_PORT, 10) : null;
export const HOST = process.env.HOST || cfg('host', '127.0.0.1');

// dossiers de données : à garder hors du dossier du site quand celui-ci est recloné à chaque mise en ligne
const dir = (k, def) => path.resolve(ROOT, String(cfg(k, def)));
export const UPLOADS = dir('uploads', 'uploads');             // ancien dossier des photos et avatars (tools/import_uploads.mjs) : ils sont en base
export const WORLD_CACHE = dir('world_cache', 'cache/world');  // grandes zones générées
export const ARCHIVE = dir('archive', 'archive');             // musée (Monde d'origine), facultatif

// connexion avec Eternaltwin : null si elle n'est pas remplie. Avec elle, les comptes se créent seulement par Eternaltwin.
//   uri : Eternaltwin vu par le navigateur ; api : vu par ce serveur (par défaut uri) ; client, secret : application OAuth ;
//   callback : adresse de <base>auth/etwin, exactement celle déclarée chez Eternaltwin
export function etwinCfg() {
	const e = {};
	for (const k of ['uri', 'api', 'client', 'secret', 'callback']) { const v = cfg('etwin_' + k); if (v !== null) e[k] = String(v); }
	if (!e.uri || !e.client || !e.secret || !e.callback) return null;
	e.uri = e.uri.replace(/\/+$/, '') + '/';
	e.api = (e.api || e.uri).replace(/\/+$/, '') + '/';
	return e;
}
