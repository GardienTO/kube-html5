// Mots de passe (bcrypt, comme password_hash de PHP : les comptes de l'ancien serveur gardent le leur). Un calcul bcrypt prend
// ~70 ms de processeur : fait dans le processus principal, il bloquerait pendant ce temps toutes les autres requêtes et le temps
// réel. Il est donc fait par un ou deux threads à part (passwords-worker.mjs), démarrés au premier besoin.
import os from 'node:os';
import { Worker } from 'node:worker_threads';

const SIZE = Math.max(1, Math.min(2, (os.availableParallelism?.() ?? 2) - 1));
const WORKER = new URL('./passwords-worker.mjs', import.meta.url);
const pool = [];   // { w, jobs: Map(id -> { ok, ko }) }
let seq = 0;

function spawn() {
	const t = { w: new Worker(WORKER), jobs: new Map() };
	t.w.on('message', ({ id, r, err }) => {
		const j = t.jobs.get(id);
		if (!j) return;
		t.jobs.delete(id);
		if (!t.jobs.size) t.w.unref();   // au repos : n'empêche pas l'arrêt du serveur
		if (err) j.ko(new Error(err)); else j.ok(r);
	});
	const dead = e => {   // thread perdu : ses calculs en cours échouent, un autre le remplacera au besoin
		const i = pool.indexOf(t);
		if (i >= 0) pool.splice(i, 1);
		for (const j of t.jobs.values()) j.ko(e instanceof Error ? e : new Error('calcul du mot de passe interrompu'));
		t.jobs.clear();
	};
	t.w.on('error', dead);
	t.w.on('exit', dead);
	pool.push(t);
	return t;
}
function run(msg) {
	// le thread le moins occupé ; un nouveau tant que le pool n'est pas plein
	let t = pool.reduce((a, b) => (!a || b.jobs.size < a.jobs.size ? b : a), null);
	if (!t || (t.jobs.size && pool.length < SIZE)) t = spawn();
	const id = ++seq;
	t.w.ref();   // occupé : le processus attend sa réponse
	return new Promise((ok, ko) => { t.jobs.set(id, { ok, ko }); t.w.postMessage({ id, ...msg }); });
}

// empreinte au format de PHP ($2y$, coût 10)
export async function hashPassword(pass) { return (await run({ op: 'hash', pass: String(pass) })).replace(/^\$2b\$/, '$2y$'); }
export async function verifyPassword(pass, hash) {
	if (typeof hash !== 'string' || !/^\$2[aby]\$\d\d\$/.test(hash)) return false;
	try { return await run({ op: 'verify', pass: String(pass), hash: hash.replace(/^\$2y\$/, '$2b$') }); } catch { return false; }
}
