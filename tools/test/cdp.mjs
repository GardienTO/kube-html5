// Pilote un navigateur Chromium sans fenêtre (Chrome, Chromium ou Edge) pour tester les pages du site : erreurs JavaScript,
// contenu, captures d'écran. Les erreurs et messages de la page s'affichent préfixés par [page].
//
// usage : node tools/test/cdp.mjs DOSSIER_DE_SORTIE ETAPES.json
// ETAPES.json : liste d'étapes, exécutées dans l'ordre :
//   {"nav": "http://localhost:8090/kube/carte", "after": 3000}   ouvrir une adresse (puis attendre, en ms)
//   {"eval": "document.title", "timeout": 20000}                 évaluer du JavaScript dans la page et afficher le résultat
//   {"click": {"x": 100, "y": 200}}, {"key": "Enter"}             clic, touche
//   {"drag": {"from": {"x": 600, "y": 300}, "to": {"x": 300, "y": 280}}}   glisser bouton enfoncé (sélectionner du texte)
//   {"mobile": {"width": 390, "height": 844}}                 se faire passer pour un téléphone (écran tactile), à mettre avant "nav"
//   {"touch": [{"x": 70, "y": 700, "to": {"x": 70, "y": 650}}], "ms": 800}   doigts posés ensemble, glissés vers "to", levés après ms
//      + "taps": [{"x": 200, "y": 800, "eval": "..."}]          ...et, pendant ce temps, un autre doigt touche ces points l'un après l'autre
//   {"init": "delete Element.prototype.requestFullscreen"}       JavaScript exécuté au début de chaque page (imiter un autre navigateur)
//   {"cookie": {"name": "KUBESESS", "value": "…", "url": "http://localhost:8090/kube/"}}   poser un cookie (session d'un compte de test)
//   {"wait": 1000}                                               attendre
//   {"shot": {"name": "carte", "clip": {...}}}                   capture d'écran (DOSSIER_DE_SORTIE/carte.png)
// Navigateur : variable d'environnement BROWSER, sinon le premier trouvé parmi les emplacements habituels.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const [outDir, stepsFile] = process.argv.slice(2);
if (!outDir || !stepsFile) { console.error('usage : node tools/test/cdp.mjs DOSSIER_DE_SORTIE ETAPES.json'); process.exit(1); }
const steps = JSON.parse(fs.readFileSync(stepsFile, 'utf8'));
const edge = [process.env.BROWSER,
	'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe',
	'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find(p => p && fs.existsSync(p));
if (!edge) { console.error('Aucun navigateur Chromium trouvé : indiquez son chemin dans la variable BROWSER.'); process.exit(1); }
const prof = path.resolve(outDir, 'profile');   // chemin absolu : Edge refuse (code 21) un profil relatif
const port = 9333;
const proc = spawn(edge, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--window-size=1400,1000', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(200); } }
const page = targets.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pend = new Map();
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } else if (d.method === 'Runtime.consoleAPICalled' || d.method === 'Runtime.exceptionThrown') console.log('[page]', JSON.stringify(d.params).slice(0, 300)); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await cmd('Runtime.enable');
await cmd('Page.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
for (const s of steps) {
	if (s.nav) { await cmd('Page.navigate', { url: s.nav }); await sleep(s.after || 1500); }
	if (s.eval) { const r = await Promise.race([cmd('Runtime.evaluate', { expression: s.eval, awaitPromise: true, returnByValue: true }), sleep(s.timeout || 20000).then(() => ({ result: { result: { value: 'TIMEOUT' } } }))]); console.log('eval:', JSON.stringify(r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description ?? r).slice(0, 800)); }
	if (s.key) {   // vraie touche (geste utilisateur : plein écran...)
		for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: s.key, code: s.code || s.key, windowsVirtualKeyCode: s.vk || 13 });
		await sleep(s.after || 800);
	}
	if (s.click) {
		for (const type of ['mousePressed', 'mouseReleased']) await cmd('Input.dispatchMouseEvent', { type, x: s.click.x, y: s.click.y, button: 'left', clickCount: 1 });
		await sleep(s.after || 500);
	}
	if (s.drag) {   // glisser bouton gauche enfoncé (sélection de texte...) : {"drag": {"from": {x, y}, "to": {x, y}, "steps": 12}}
		const { from, to, steps: n = 12 } = s.drag, at = f => ({ x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f });
		await cmd('Input.dispatchMouseEvent', { type: 'mousePressed', ...from, button: 'left', buttons: 1, clickCount: 1 });
		for (let i = 1; i <= n; i++) { await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at(i / n), button: 'left', buttons: 1 }); await sleep(16); }
		await cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', ...to, button: 'left', buttons: 0, clickCount: 1 });
		await sleep(s.after || 300);
	}
	if (s.init) await cmd('Page.addScriptToEvaluateOnNewDocument', { source: s.init });
	if (s.cookie) await cmd('Network.setCookie', s.cookie);   // {"name": "KUBESESS", "value": "...", "url": "http://localhost:8090/kube/"} : se connecter
	if (s.mobile) {
		await cmd('Emulation.setDeviceMetricsOverride', { deviceScaleFactor: 2, mobile: true, ...s.mobile });
		await cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
	}
	if (s.touch) {
		const at = f => s.touch.map((t, id) => ({ id, x: t.x + (t.to ? t.to.x - t.x : 0) * f, y: t.y + (t.to ? t.to.y - t.y : 0) * f }));
		const send = (type, touchPoints) => cmd('Input.dispatchTouchEvent', { type, touchPoints });
		await send('touchStart', at(0));
		if (s.touch.some(t => t.to)) for (let i = 1; i <= 8; i++) { await send('touchMove', at(i / 8)); await sleep(16); }
		await sleep(s.ms || 50);
		for (const t of s.taps || []) {   // un autre doigt touche l'écran pendant que les premiers restent posés
			await send('touchStart', [...at(1), { id: 9, ...t }]);
			await sleep(60);
			await send('touchEnd', [{ id: 9, x: t.x, y: t.y }]);   // seul ce doigt se lève
			await sleep(250);
			if (t.eval) { const r = await cmd('Runtime.evaluate', { expression: t.eval, returnByValue: true }); console.log('pendant:', JSON.stringify(r.result?.result?.value)); }
		}
		if (s.held) { const r = await cmd('Runtime.evaluate', { expression: s.held, returnByValue: true }); console.log('doigt posé:', JSON.stringify(r.result?.result?.value)); }
		await send('touchEnd', []);
		await sleep(s.after || 300);
	}
	if (s.transparent) await cmd('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
	if (s.wait) await sleep(s.wait);
	if (s.shot) {
		const r = await cmd('Page.captureScreenshot', { format: 'png', clip: s.shot.clip ? { ...s.shot.clip, scale: s.shot.scale || 1 } : undefined, captureBeyondViewport: !!s.shot.clip });
		fs.writeFileSync(`${outDir}/${s.shot.name}.png`, Buffer.from(r.result.data, 'base64'));
		console.log('shot', s.shot.name);
	}
}
ws.close();
// fermer le navigateur lui-même : sous Windows, msedge.exe lancé ici n'est qu'un lanceur qui passe la main et se termine,
// le tuer laissait Edge ouvert ; il gardait le port 9333 et l'essai suivant s'y branchait (avec la session de l'essai d'avant)
try {
	const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
	const bw = new WebSocket(webSocketDebuggerUrl);
	await new Promise((ok, ko) => { bw.onopen = ok; bw.onerror = ko; });
	bw.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
	for (let i = 0; i < 25; i++) { await sleep(200); try { await fetch(`http://127.0.0.1:${port}/json/version`); } catch { break; } }
} catch { /* déjà fermé */ }
if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
else proc.kill();
process.exit(0);
