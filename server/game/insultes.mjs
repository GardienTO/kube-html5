// Filtre des insultes dans les textes des joueurs (chat, forums, messages, photos, zones louées) : un mot de la liste
// (insultes.json) est remplacé par autant d'étoiles, le reste du texte ne change pas. Pas de refus : le message part.
// Comparaison mot par mot (jamais à l'intérieur d'un mot : « content », « salopette » passent), après avoir retiré accents
// et majuscules, lu les chiffres comme des lettres (c0nnard) et toléré les lettres répétées (connnnard). Des lettres
// isolées séparées par des espaces ou des points (c o n n a r d) sont aussi lues comme un mot.
// Même filtre dans l'ancien serveur PHP (clean_text, hors de ce dépôt), avec le même fichier de mots.
import fs from 'node:fs';

const LIST = JSON.parse(fs.readFileSync(new URL('./insultes.json', import.meta.url), 'utf8'));
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '€': 'e' };

// un mot de la liste -> motif : chaque lettre peut être répétée (connard : c+o+n+n+a+r+d+)
const letters = w => [...w].map(c => c + '+').join('');
const WORD = new RegExp(`^(?:${[
	...LIST.mots.map(w => letters(w) + '[sx]*'),
	...LIST.debuts.map(w => letters(w) + '[a-z]*'),
].join('|')})$`);
const SAUF = new Set(LIST.sauf);
const PHRASES = LIST.expressions.map(p => p.split(' ').map(w => new RegExp(`^${letters(w)}$`)));

// mot du texte -> forme comparée : minuscules, sans accents, chiffres lus comme des lettres, rien d'autre que a-z
export function norm(w) {
	return w.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[0-9@$€]/g, c => LEET[c] ?? c).replace(/[^a-z]/g, '');
}
const bad = n => n.length > 0 && !SAUF.has(n) && WORD.test(n);

const TOKEN = /[\p{L}\p{N}@$€]+/gu;
export function cleanText(text) {
	text = String(text ?? '');
	if (!text) return text;
	const toks = [];
	for (const m of text.matchAll(TOKEN)) {
		const s = m[0].replace(/^@+/, ''), i = m.index + m[0].length - s.length;   // @pseudo : le @ n'est pas un « a »
		if (s) toks.push({ i, s, n: norm(s) });
	}
	if (!toks.length) return text;
	const hit = new Array(toks.length).fill(false);
	for (let k = 0; k < toks.length; k++) if (bad(toks[k].n)) hit[k] = true;
	// expressions (plusieurs mots à la suite)
	for (const p of PHRASES)
		for (let k = 0; k + p.length <= toks.length; k++)
			if (p.every((re, j) => re.test(toks[k + j].n))) for (let j = 0; j < p.length; j++) hit[k + j] = true;
	// lettres isolées à la suite (c o n n a r d, c.o.n), séparées seulement par des espaces, points, tirets ou étoiles
	for (let k = 0; k < toks.length;) {
		let e = k;
		while (e < toks.length && [...toks[e].s].length === 1 && (e === k || /^[\s.\-_*]*$/.test(text.slice(toks[e - 1].i + toks[e - 1].s.length, toks[e].i)))) e++;
		if (e - k >= 3 && bad(toks.slice(k, e).map(t => t.n).join(''))) for (let j = k; j < e; j++) hit[j] = true;
		k = Math.max(e, k + 1);
	}
	if (!hit.includes(true)) return text;
	let out = '', at = 0;
	toks.forEach((t, k) => {
		if (!hit[k]) return;
		out += text.slice(at, t.i) + '*'.repeat([...t.s].length);
		at = t.i + t.s.length;
	});
	return out + text.slice(at);
}
