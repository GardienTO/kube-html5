// Essai : un admin reçoit le vrai terrain (filons enfermés, pour les rayons X) ; avec « Anti-triche sur moi », ce que reçoit un joueur.
// Serveur SANS Eternaltwin, base de TEST. usage : node tools/test/xray_http_test.mjs [http://localhost:8081/kube/]
import pg from 'pg';
import zlib from 'node:zlib';
const SITE = (process.argv[2] || 'http://localhost:8081/kube/').replace(/\/?$/, '/');
const VEINS = new Set([62, 63, 64, 65, 69, 55]);
const db = new pg.Client({ connectionString: process.env.KUBE_DB_URL });
await db.connect();
await db.query("UPDATE players SET created_at = created_at - INTERVAL '2 hours'");
let cookie = '';
const raw = async (a, b = {}) => {
	const r = await fetch(SITE + 'api/' + a, { method: 'POST', headers: { 'X-Kube': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(b) });
	for (const c of r.headers.getSetCookie()) cookie = (cookie ? cookie + '; ' : '') + c.split(';')[0];
	return r;
};
const pseudo = 'Xray' + Math.random().toString(36).slice(2, 6);
await (await raw('register', { pseudo, pass: 'motdepasse123' })).json();
const id = (await db.query('SELECT id FROM players WHERE pseudo = $1', [pseudo])).rows[0].id;
await db.query('UPDATE players SET is_admin = 1 WHERE id = $1', [id]);
const X = -16 * 256 + 128, Y = 8 * 256 + 128;   // milieu de la grande zone (-16, 8), riche en filons cachés
await db.query(`UPDATE players SET px = $1, py = $2, pz = 20, pos_at = now() AT TIME ZONE 'utc', vis_x = NULL, vis_y = NULL, vis_at = NULL WHERE id = $3`, [X, Y, id]);
const want = [];
for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) want.push(Math.floor(X / 16) + dx, Math.floor(Y / 16) + dy);
async function veins() {
	const r = await raw('tiles', { t: want, p: [X, Y, 20] });
	if (!r.ok) return 'HTTP ' + r.status;
	const b = Buffer.from(await r.arrayBuffer());
	let o = 10, v = 0, ok = 0;
	for (let i = 0, n = b.readUInt16LE(8); i < n; i++) {
		const isOk = b[o + 8]; o += 9;
		if (!isOk) continue;
		ok++;
		const len = b.readUInt32LE(o), d = zlib.inflateRawSync(b.subarray(o + 4, o + 4 + len));
		o += 4 + len;
		for (let k = 256; k < d.length; k++) if (VEINS.has(d[k])) v++;
		const m = b.readUInt32LE(o); o += 4 + 3 * m;
	}
	return `${ok}/${want.length / 2} tuiles, ${v} kubes de filon`;
}
console.log('admin            :', await veins());
console.log('ac_test', JSON.stringify(await (await raw('ac_test', { on: 1 })).json()));
console.log('admin + ac_test  :', await veins());
await raw('ac_test', { on: 0 });
console.log('admin (de retour):', await veins());
await db.end();
