// Complétion des pseudos : petite liste de joueurs sous le mot en cours ; Tab (ou Entrée, ou un clic) prend le pseudo choisi,
// les flèches changent de choix, Échap ferme. Serveur : action player_search (8 joueurs inscrits dont le pseudo commence ainsi).
//   mode 'list'    : champ « À » de la messagerie, pseudos séparés par des virgules
//   mode 'mention' : zone de texte du forum, le mot qui suit « @ » (la liste s'ouvre sous le curseur)
//   mode 'one'     : un seul pseudo dans le champ (droits d'une zone louée)
import { net, api } from './net.js';
import { esc } from './text.js';

const WORD = /[A-Za-z0-9À-ÖØ-öø-ÿ_-]/u;
const cache = new Map();
const search = s => {
	const k = s.toLowerCase();
	if (!cache.has(k)) cache.set(k, api('player_search', { q: s }).then(r => r.pseudos, () => []));
	return cache.get(k);
};

// position du curseur dans une zone de texte (copie invisible du texte jusqu'au curseur), en coordonnées de la page
function caretXY(el) {
	const cs = getComputedStyle(el), m = document.createElement('div');
	for (const p of ['boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth',
		'borderLeftWidth', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textTransform', 'wordSpacing', 'tabSize']) m.style[p] = cs[p];
	Object.assign(m.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', top: '0', left: '-9999px' });
	m.textContent = el.value.slice(0, el.selectionEnd);
	const mark = document.createElement('span');
	mark.textContent = '​';
	m.appendChild(mark);
	document.body.appendChild(m);
	const r = el.getBoundingClientRect(), lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.25;
	const x = r.left + mark.offsetLeft - el.scrollLeft, y = r.top + mark.offsetTop - el.scrollTop + lh;
	m.remove();
	return { x: x + scrollX, y: Math.min(y, r.bottom) + scrollY };
}

export function pseudoComplete(el, mode = 'list') {
	if (!net.online || !el) return;
	let box = null, items = [], sel = 0, seq = 0, timer = 0;
	// mot en cours : [début, fin, début tapé] ; null s'il n'y a rien à compléter
	const part = () => {
		const v = el.value, c = el.selectionEnd;
		if (el.selectionStart !== c) return null;
		let s = c;
		while (s > 0 && WORD.test(v[s - 1])) s--;
		let e = c;
		while (e < v.length && WORD.test(v[e])) e++;
		if (mode === 'mention') {
			if (v[s - 1] !== '@' || (s > 1 && /[\p{L}\p{N}_@-]/u.test(v[s - 2]))) return null;   // « @ » en début de mot seulement
		} else if (mode === 'one') {
			if (v.slice(0, s).trim()) return null;
		} else if (!/^[\s,;]*$/.test(v.slice(v.slice(0, s).search(/[^,;]*$/), s))) return null;   // un pseudo par morceau
		return s < c ? [s, e, v.slice(s, c)] : null;
	};
	const close = () => { box?.remove(); box = null; items = []; };
	const draw = () => {
		if (!items.length) { close(); return; }
		if (!box) {
			box = document.createElement('ul');
			box.className = 'pseudoComplete';
			box.addEventListener('mousedown', e => e.preventDefault());   // le champ garde le focus
			document.body.appendChild(box);
		}
		box.innerHTML = items.map((p, i) => `<li data-i="${i}"${i === sel ? ' class="on"' : ''}>${mode === 'mention' ? '@' : ''}${esc(p)}</li>`).join('')
			+ '<li class="hint">Tab pour compléter</li>';
		box.querySelectorAll('li[data-i]').forEach(li => li.onclick = () => pick(+li.dataset.i));
		if (mode === 'mention') { const { x, y } = caretXY(el); box.style.left = x - 6 + 'px'; box.style.top = y + 2 + 'px'; }
		else { const r = el.getBoundingClientRect(); box.style.left = r.left + scrollX + 'px'; box.style.top = r.bottom + scrollY + 1 + 'px'; }
	};
	const pick = i => {
		const pt = part(), p = items[i];
		close();
		if (!pt || !p) return;
		const [s, e] = pt, v = el.value;
		const after = mode === 'one' ? '' : mode === 'mention' ? (/^\s/.test(v.slice(e)) ? '' : ' ') : (/^\s*[,;]/.test(v.slice(e)) ? '' : ', ');
		el.value = v.slice(0, s) + p + after + v.slice(e);
		const c = s + p.length + after.length;
		el.setSelectionRange(c, c);
		el.focus();
		el.dispatchEvent(new Event('change'));   // aperçu du message (bindFormatTools, site.js)
	};
	const update = () => {
		clearTimeout(timer);
		const pt = part();
		if (!pt) { close(); return; }
		const n = ++seq;
		timer = setTimeout(async () => {
			const r = await search(pt[2]);
			if (n !== seq) return;
			const cur = part();
			if (!cur || cur[2] !== pt[2]) return;
			// en liste : pas les pseudos déjà écrits
			const done = mode === 'list' ? el.value.toLowerCase().split(/[,;]/).map(x => x.trim()) : [];
			items = r.filter(p => p.toLowerCase() === pt[2].toLowerCase() || !done.includes(p.toLowerCase()));
			if (items.length === 1 && items[0] === pt[2] && mode !== 'mention') items = [];   // déjà complet
			sel = 0;
			draw();
		}, cache.has(pt[2].toLowerCase()) ? 0 : 120);
	};
	el.addEventListener('input', update);
	el.addEventListener('click', update);
	el.addEventListener('blur', () => setTimeout(close, 100));
	el.addEventListener('keydown', e => {
		if (!box) return;
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; draw(); }
		else if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); pick(sel); }
		else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
	});
}
