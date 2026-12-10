// Application Express : en-têtes de sécurité, compression, API (routes/api.mjs), pages et fichiers du site (routes/site.mjs).
// Tout est servi sous BASE (« / » ou « /kube/ »...). Derrière un serveur web (nginx) : celui-ci relaie tout vers PORT.
import express from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { BASE } from './config.mjs';
import { apiRouter } from './routes/api.mjs';
import { siteRouter } from './routes/site.mjs';

const SECURITY = {
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'same-origin',
	'X-Frame-Options': 'SAMEORIGIN',
	// pas de plugins, pas de <base> détourné, formulaires seulement vers le site, pas d'intégration ailleurs ; ni caméra ni micro
	'Content-Security-Policy': "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
	'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c]);
const page = (title, msg) => '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
	+ `<title>${title}</title><style>body{font:11pt Verdana,sans-serif;background:#2b4a7a;color:#fff;text-align:center;padding-top:15vh}a{color:#ffe46b}</style>`
	+ `</head><body><p>${msg}</p><p><a href="${esc(BASE)}">Retour à Kube</a></p></body></html>`;

export function createApp() {
	const app = express();
	app.disable('x-powered-by');
	// adresse du joueur (anti-abus, journal) : celle donnée par le serveur web de la même machine ou du réseau local, jamais
	// celle qu'un navigateur écrirait lui-même dans X-Forwarded-For
	app.set('trust proxy', 'loopback, linklocal, uniquelocal');
	app.set('query parser', 'simple');

	app.use((req, res, next) => { res.set(SECURITY); next(); });
	app.use(compression());
	app.use(cookieParser());

	if (BASE !== '/') {
		const bare = BASE.slice(0, -1);
		app.use((req, res, next) => {
			if (req.path === '/') return res.redirect(302, BASE);
			if (req.path === bare) return res.redirect(301, BASE + (req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : ''));
			next();
		});
	}
	const mount = BASE === '/' ? '/' : BASE.slice(0, -1);
	app.use(mount, apiRouter());
	app.use(mount, siteRouter());

	app.use((req, res) => {
		res.status(404).set('Cache-Control', 'no-cache').type('html').send(page('Kube', 'Cette page n\'existe pas.'));
	});
	app.use((err, req, res, next) => {
		if (res.headersSent) return next(err);
		const status = err?.status >= 400 && err.status < 500 ? err.status : 500;
		if (status === 500) console.error('Kube :', err?.stack || err);
		res.status(status).set('Cache-Control', 'no-store').type('html').send(page('Kube', status === 500 ? 'Erreur du serveur.' : 'Requête invalide.'));
	});
	return app;
}
