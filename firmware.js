/* Le firmware, dans printforge.html : le bon fichier selon l’imprimante, et l’écran que l’on touche. Chargé en module, à côté de site.js. */
/* La langue de la page : outils/langues.py met les phrases traduites dans #mots ; le français est dans le code. */
const MOTS = JSON.parse(document.querySelector('#mots')?.textContent || '{}'), RACINE = document.documentElement.dataset.racine || '', LANGUE = document.documentElement.lang, DOSSIER = LANGUE === 'fr' ? '' : LANGUE + '/';
const dit = (fr, ...v) => (MOTS[fr] ?? fr).replace(/\{(\d)\}/g, (_, i) => v[i]);
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const DEPOT = 'https://github.com/OneDrop3D/Prusa-Firmware-Buddy/';

/* ---- le fichier : la page contient les versions connues, GitHub les met à jour ---- */
const V = JSON.parse($('#versions').textContent), choix = { modele: 'coreone', canal: 'stable' };
const MODELES = {
  coreone: ['CORE One, One+ et One+ Gen2', 'Avec ou sans MMU3. C’est l’imprimante du projet.'],
  coreonel: ['CORE One L', 'Avec ou sans MMU3. Pas encore essayé sur une vraie machine.'],
  coreone_indx: ['CORE One INDX', 'Sans les fonctions du MMU3. Pas encore essayé sur une vraie machine.'],
  coreonel_indx: ['CORE One L INDX', 'Sans les fonctions du MMU3. Pas encore essayé sur une vraie machine.'],
};
const CANAUX = { stable: 'Pour commencer.', beta: 'Seulement pour tester : restez à côté de l’imprimante et lisez ses nouveautés.' };
const rang = (v) => v.split('.').reduce((t, n) => t * 1000 + +n, 0);
function peindre() {
  $('[data-choix="canal"]').closest('.champ').hidden = rang(V.beta.version) <= rang(V.stable.version); // pas de bêta plus récente : rien à choisir
  const v = V[choix.canal], [nom, note] = MODELES[choix.modele], url = v.fichiers[choix.modele];
  $('#prendre-bbf').href = url || DEPOT + 'releases/tag/od3d-' + v.version;
  $('#prendre-bbf span').textContent = dit(choix.canal === 'beta' ? 'Télécharger la bêta' : 'Télécharger le firmware');
  $('#detail-bbf').textContent = dit('Version {0}, fichier .bbf pour {1}.', v.version, dit(nom));
  $('#notes-bbf').href = DEPOT + 'releases/tag/od3d-' + v.version;
  $('#note-modele').textContent = dit(note); $('#note-canal').textContent = dit(CANAUX[choix.canal]);
}
for (const g of $$('[data-choix]')) for (const b of $$('button', g)) b.onclick = () => {
  choix[g.dataset.choix] = b.dataset.v; for (const x of $$('button', g)) x.setAttribute('aria-pressed', x === b); peindre();
};
fetch('https://api.github.com/repos/OneDrop3D/Prusa-Firmware-Buddy/releases?per_page=15').then((r) => r.ok ? r.json() : Promise.reject(r.status)).then((L) => {
  for (const r of L) {
    const version = (/^od3d-(\d+\.\d+\.\d+\.\d+)$/.exec(r.tag_name) || [])[1], canal = r.prerelease ? 'beta' : 'stable';
    if (r.draft || !version || rang(version) <= rang(V[canal].version)) continue;
    const fichiers = {};
    for (const a of r.assets) { const m = /^(coreonel?(?:_indx)?)_release_boot_.*\.bbf$/.exec(a.name); if (m) fichiers[m[1]] = a.browser_download_url; }
    if (fichiers.coreone) V[canal] = { version, fichiers };
  }
  peindre();
}).catch(() => {});
$('#prendre-bbf').addEventListener('click', () => setTimeout(() => $('#installer').scrollIntoView(), 900));
peindre();

/* ---- l'écran : de vraies images, leurs vraies tuiles (ecrans.js), au doigt, à la souris ou à la molette ---- */
const BAS = [['accueil-image', 'Accueil'], ['imprimer-grille', 'Imprimer'], ['atelier', 'Atelier'], ['reglages', 'Réglages']].map(([vers, nom], i) => [i * 120 + 6, 280, 108, 39, vers, nom]);
const LUMIERE = { impression: '#fa6831', 'impression-pause': '#f0b429', 'question-arreter': '#ff5648', temperatures: '#fa6831', prechauffage: '#fa6831' };
const machine = $('#machine'), image = $('img', machine), molette = $('#molette'), facade = $('.facade');
let guide = true, zones = [], vise = -1, angle = 0;
function montrer(nom, focus) {
  const [texte, onglets, ...Z] = ECRANS[nom]; vise = -1;
  image.src = RACINE + 'images/imprimante/' + DOSSIER + nom + '.webp'; if (focus) { image.alt = $('#legende').textContent = dit(texte); }
  facade.style.setProperty('--led', LUMIERE[nom] || '#4cd787'); $$('button', machine).forEach((b) => b.remove());
  zones = [...Z, ...(onglets ? BAS : [])].map(([x, y, w, h, vers, libelle]) => {
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', dit(libelle)); b.dataset.vers = vers;
    b.style.cssText = `left:${x / 4.8}%;top:${y / 3.2}%;width:${w / 4.8}%;height:${h / 3.2}%`;
    if (guide && libelle === 'Atelier') b.className = 'guide';
    b.onclick = () => { guide = false; montrer(vers, true); $('button', machine).focus({ preventScroll: true }); };
    machine.append(b); return b;
  });
}
// la molette : un cran par bouton, comme sur la machine
const viser = (d) => { if (!zones.length) return; guide = false; vise = vise < 0 ? (d > 0 ? 0 : zones.length - 1) : (vise + d + zones.length) % zones.length; zones.forEach((z, i) => { z.classList.toggle('vise', i === vise); z.classList.remove('guide'); }); $('#legende').textContent = zones[vise].getAttribute('aria-label'); };
const tourner = (deg) => { const avant = Math.round(angle / 24); angle += deg; molette.style.setProperty('--a', angle + 'deg'); const n = Math.round(angle / 24) - avant; for (let i = 0; i < Math.abs(n); i++) viser(Math.sign(n)); };
const appuyer = () => { molette.classList.add('appui'); setTimeout(() => molette.classList.remove('appui'), 160); if (vise < 0) return viser(1); const v = zones[vise].dataset.vers; montrer(v, true); viser(1); $('#legende').textContent = dit(ECRANS[v][0]); };
let prise = null;
const cap = (e) => { const r = molette.getBoundingClientRect(); return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180 / Math.PI; };
molette.addEventListener('pointerdown', (e) => { molette.setPointerCapture(e.pointerId); prise = { a: cap(e), total: 0 }; });
molette.addEventListener('pointermove', (e) => { if (!prise) return; let d = cap(e) - prise.a; d = (d + 540) % 360 - 180; prise.a += d; prise.total += Math.abs(d); if (prise.total > 6) tourner(d); });
molette.addEventListener('pointerup', () => { if (prise && prise.total <= 6) appuyer(); prise = null; }); molette.addEventListener('pointercancel', () => { prise = null; });
molette.addEventListener('wheel', (e) => { e.preventDefault(); tourner(Math.max(-24, Math.min(24, e.deltaY * .6))); }, { passive: false });
molette.addEventListener('keydown', (e) => { const d = { ArrowRight: 24, ArrowDown: 24, ArrowLeft: -24, ArrowUp: -24 }[e.key]; if (d) { e.preventDefault(); tourner(d); } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); appuyer(); } });
if (matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) {
  const z = $('#ecran'); z.addEventListener('pointermove', (e) => { if (prise) return; const r = z.getBoundingClientRect(); facade.style.setProperty('--ry', -6 + ((e.clientX - r.left) / r.width - .5) * 9 + 'deg'); facade.style.setProperty('--rx', 3 - ((e.clientY - r.top) / r.height - .5) * 7 + 'deg'); });
}
montrer('accueil-image');
$('#legende').setAttribute('role', 'status');
// les autres écrans se chargent quand on approche
const approche = new IntersectionObserver(([e]) => { if (!e.isIntersecting) return; approche.disconnect(); for (const n in ECRANS) new Image().src = RACINE + 'images/imprimante/' + DOSSIER + n + '.webp'; }, { rootMargin: '600px' }); approche.observe(machine);
