// Joueur automatique pour tester le temps réel (Node 22 : fetch et WebSocket intégrés) :
//   node tools/test/rt_bot.mjs [--site http://localhost:8090/kube/] <pseudo> <mot de passe> <x> <y> <z> [secondes]
//   node tools/test/rt_bot.mjs [--site URL] --token <jeton d'accès> <x> <y> <z> [secondes]   (jeton d'accès personnel, docs/PAT.md)
// Il se connecte (pseudo + mot de passe : site sans Eternaltwin), tourne en rond autour de (x, y), écrit dans le chat, pose puis
// reprend un kube, et affiche ce qu'il reçoit du relais (ps : positions des autres, chat, e : kubes modifiés...).
const args = process.argv.slice(2);
let site = 'http://localhost:8090/kube/';
if (args[0] === '--site') { site = args[1].replace(/\/?$/, '/'); args.splice(0, 2); }
let bearer = null;
if (args[0] === '--token') { bearer = args[1]; args.splice(0, 2, 'jeton', '-'); }
const [pseudo, pass, cx, cy, cz, secs = 20] = args.map((v, i) => i >= 2 ? +v : v);
if (!pseudo || !pass || !Number.isFinite(cz)) { console.error('usage : node tools/test/rt_bot.mjs [--site URL] PSEUDO PASS X Y Z [SECONDES]'); process.exit(1); }

let cookie = '';
async function api(a, data = {}) {
	const r = await fetch(`${site}api/${a}`, { method: 'POST', body: JSON.stringify(data),
		headers: { 'X-Kube': '1', 'Content-Type': 'application/json', ...(bearer ? { Authorization: 'Bearer ' + bearer } : { Cookie: cookie }) } });
	for (const c of r.headers.getSetCookie()) { const kv = c.split(';')[0]; const k = kv.split('=')[0]; cookie = [...cookie.split('; ').filter(x => x && !x.startsWith(k + '=')), kv].join('; '); }
	const txt = await r.text();
	try { return JSON.parse(txt); } catch (e) { throw new Error(`${a} : réponse illisible : ${txt.replace(/<[^>]*>/g, "").slice(0, 300)}`); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

if (!bearer) console.log(pseudo, 'login', JSON.stringify(await api('login', { pseudo, pass })));
const p = await api('play', { tz: -60 });
if (!p.rt) { console.error(pseudo, 'pas de jeton temps réel', JSON.stringify(p).slice(0, 200)); process.exit(1); }
const play = p.play;
console.log(pseudo, 'poll', JSON.stringify((await api('poll', { since: 0, zones: [], play, pos: [cx + 4, cy, cz, 0] })).correct ?? null));
const got = {}, seen = new Set();
const ws = new WebSocket(site.replace(/^http/, 'ws') + 'ws');
await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; });
ws.send(JSON.stringify({ t: 'hello', token: p.rt }));
ws.onmessage = e => {
	const m = JSON.parse(e.data);
	got[m.t] = (got[m.t] || 0) + 1;
	if (m.t === 'ps') for (const o of m.l) seen.add(o[1]);
	if (m.t === 'chat' || m.t === 'e' || m.t === 'welcome' || m.t === 'denied' || m.t === 'kick') console.log(pseudo, 'reçoit', e.data.slice(0, 120));
};
const t0 = Date.now(), done = new Set();
while (Date.now() - t0 < secs * 1000) {
	const t = (Date.now() - t0) / 1000, a = t * 0.8;
	ws.send(JSON.stringify({ t: 'pos', x: cx + 4 * Math.cos(a), y: cy + 4 * Math.sin(a), z: cz, a: a + Math.PI / 2, p: 0.6 * Math.sin(t * 1.5), s: t > 10 && t < 16 ? 1 : 0 }));
	if (t > 6 && !done.has('chat')) { done.add('chat'); console.log(pseudo, 'chat', (await api('chat_send', { ch: 'g', text: `Salut de ${pseudo} :) test du chat`, play })).ok ?? '?'); }
	if (t > 9 && !done.has('set')) { done.add('set'); console.log(pseudo, 'pose', JSON.stringify(await api('set', { play, edits: [[Math.trunc(cx) + 2, Math.trunc(cy) + 2, Math.trunc(cz) + 3, 69, 0]] })).slice(0, 120)); }
	if (t > 14 && !done.has('unset')) { done.add('unset'); console.log(pseudo, 'reprend', JSON.stringify(await api('set', { play, edits: [[Math.trunc(cx) + 2, Math.trunc(cy) + 2, Math.trunc(cz) + 3, 0, 69]] })).slice(0, 120)); }
	await sleep(100);
}
ws.close();
console.log(pseudo, 'reçu', JSON.stringify(got), 'voit', [...seen].join(', ') || 'personne');
