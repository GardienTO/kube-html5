// Page « Classement » (classement.html) : plusieurs catégories (bâtisseurs, explorateurs, collectionneurs...), le top 50 de
// chacune et la place du joueur connecté. Un clic sur un joueur ouvre sa fiche publique. Lien « Classement » de la barre du haut.
import { siteChrome, net, api, userPage, siteReady, prefetch, loadWallet } from '../site.js';
import { esc, fmtPts } from '../text.js';
const CATS = [
	['points', 'Récompenses', 'points de récompenses', 'r_found77.png?v=3'],   // en premier : la catégorie par défaut
	['placed', 'Bâtisseurs', 'kubes posés', 'pose2.png'], ['taken', 'Mineurs', 'kubes pris', 'pose1.png'], ['discovered', 'Explorateurs', 'zones découvertes', 'map1.png'],
	['distance', 'Voyageurs', 'kubes parcourus', 'r_walk1.png?v=3'], ['chests', 'Chasseurs de Coffres', 'Coffres ouverts', 'r_chests100.png?v=4'],
	['megakubes', 'Mégakubes', 'mégakubes transmutés', 'r_mk50.png?v=3'], ['likes', 'Photographes', "« J'aime » reçus sur leurs photos", 'r_photos50.png?v=3'],
];
const q = new URLSearchParams(location.search);
let cat = CATS.some(([k]) => k === q.get('c')) ? q.get('c') : 'points';
prefetch('ranking', { cat });
await siteReady;
siteChrome({ active: 'classement' });
const nf = n => Number(n).toLocaleString('fr-FR');
const box = document.getElementById('rank');
const medal = r => r <= 3 ? `<span class="podium p${r}">${r}</span>` : r;
const row = p => `<tr class="${p.me ? 'me' : ''}${p.rank <= 3 ? ' top top' + p.rank : ''}"><td class="rk">${medal(p.rank)}</td>
	<td class="who"><a href="${userPage(p.pseudo)}"><img src="${p.avatar ? esc(p.avatar) : 'img/muxxu/basic/avatar.gif'}" alt="" class="avatar">${esc(p.pseudo)}</a>${p.me ? ' <small>(vous)</small>' : ''}</td>
	<td class="num">${cat === 'points' ? fmtPts(p.n) : nf(p.n)}</td></tr>`;   // points : « 1.494 pts », comme au forum
async function show() {
	history.replaceState(null, '', cat === 'points' ? 'classement' : `classement?c=${cat}`);
	document.getElementById('cats').innerHTML = CATS.map(([k, l, , ic]) => `<a href="#" data-c="${k}"${k === cat ? ' class="on"' : ''}><img src="img/icons/${ic}" alt="">${l}</a>`).join('');
	document.querySelectorAll('[data-c]').forEach(a => a.onclick = e => { e.preventDefault(); cat = a.dataset.c; show(); });
	if (!net.online) { box.innerHTML = '<p>Le classement ne se voit qu\'en ligne.</p>'; return; }
	let r;
	try { r = await api('ranking', { cat }); } catch (e) { box.innerHTML = `<p>${esc(e.message)}</p>`; return; }
	const [, label, unit, ic] = CATS.find(([k]) => k === cat);
	const inTop = r.me && r.list.some(p => p.me);
	const note = !net.logged ? '' : r.me ? '' : loadWallet().admin ? ' · les administrateurs ne sont pas classés' : " · vous n'y figurez pas encore";
	box.innerHTML = `<div class="box4top"><div class="box4bg"><div class="box4bottom"><div class="rkbox">
		<h2 class="rkhead"><img src="img/icons/${ic}" alt="">${esc(label)} <small>${esc(unit)}</small></h2>
		<table class="ranking">
		${r.list.map(row).join('') || `<tr><td colspan="3" class="empty">Personne pour l'instant.</td></tr>`}
		${r.me && !inTop ? `<tr class="gap"><td colspan="3">…</td></tr>${row(r.me)}` : ''}</table></div></div></div></div>
		<p class="rksub">${nf(r.total)} joueur${r.total > 1 ? 's' : ''} classé${r.total > 1 ? 's' : ''}${note} · mis à jour toutes les 5 minutes.</p>`;
}
show();
