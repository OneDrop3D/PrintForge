/* Le site de Multibook et de PrintForge : fichier qui convient à l'appareil, démonstrations, aides à la lecture. La 3D est dans trois.js, chargée après le reste. */
/* La langue de la page : outils/langues.py met les phrases traduites dans #mots ; le français est dans le code. */
const MOTS = JSON.parse(document.querySelector('#mots')?.textContent || '{}'), RACINE = document.documentElement.dataset.racine || '', LANGUE = document.documentElement.lang, DOSSIER = LANGUE === 'fr' ? '' : LANGUE + '/';
const dit = (fr, ...v) => (MOTS[fr] ?? fr).replace(/\{(\d)\}/g, (_, i) => v[i]);
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const calme = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mo = (n) => dit('{0} Mo', Math.max(1, Math.round(n / 1e6)));

async function lire(url, delai = 5000) {
  const r = await fetch(url, { signal: AbortSignal.timeout ? AbortSignal.timeout(delai) : undefined });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

/* ---- l'appareil du visiteur ---- */
const APPAREILS = { 'macos-arm64': 'Mac', 'windows-x64': 'Windows', 'android-arm64': 'Android', linux: 'Linux' };
function appareil() {
  const u = navigator.userAgent, p = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
  if (/CrOS/.test(u)) return '';
  if (/Android/i.test(u)) return 'android-arm64';
  if (/iPhone|iPad|iPod/.test(u) || (/Mac/.test(p) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Win/.test(p) || /Windows/.test(u)) return 'windows-x64';
  if (/Mac/.test(p) || /Macintosh/.test(u)) return 'macos-arm64';
  return /Linux/.test(p + u) ? 'linux' : '';
}

/* ---- les fichiers : les liens écrits dans la page marchent sans réseau ni script, le manifeste les met à jour ---- */
const liens = $$('[data-fichier]'), produit = $('#prendre')?.dataset.app || 'Multibook';
function fichiers() {
  return Object.fromEntries(liens.map((a) => [a.dataset.fichier, { url: a.dataset.url || a.href, poids: $('.poids', a).textContent, version: $('[data-version]', a).textContent }]));
}
async function rafraichir() {
  const m = await lire('https://raw.githubusercontent.com/OneDrop3D/mises-a-jour/main/' + produit.toLowerCase() + '.json');
  for (const a of liens) {
    const f = m.files[a.dataset.fichier];
    if (!f || !f.url.startsWith('https://github.com/OneDrop3D/')) continue;
    if (a.dataset.url) a.dataset.url = f.url; else a.href = f.url;
    $('.poids', a).textContent = mo(f.size);
    // un système peut rester sur une version plus ancienne : celle de son fichier fait foi
    $('[data-version]', a).textContent = (/-v([\d.]+)\//.exec(f.url) || [])[1] || m.version;
  }
}
const aJour = liens.length ? rafraichir().catch(() => {}) : Promise.resolve();

const prendre = $('#prendre');
if (prendre) {
  const ici = appareil(), nom = APPAREILS[ici];
  const peindre = () => {
    const f = fichiers()[ici];
    if (nom) $('span', prendre).textContent = dit('Télécharger pour {0}', nom);
    if (ici === 'ios') { $('span', prendre).textContent = dit('Voir les appareils'); prendre.href = '#telecharger'; $('#detail').textContent = dit('{0} n’existe pas encore sur iPhone et iPad.', produit); }
    else if (f) $('#detail').textContent = dit(ici === 'macos-arm64' ? 'Version {0}, {1}, puce Apple (M1 ou plus récente). Gratuit, sans compte.' : 'Version {0}, {1}. Gratuit, sans compte.', f.version, f.poids);
    // PrintForge n'a pas de page à part : le bouton lance le fichier, et l'installation se montre dessous
    if (prendre.dataset.app) { if (f) prendre.href = f.url; else { $('span', prendre).textContent = dit('Télécharger PrintForge'); if (ici === 'android-arm64') $('#detail').textContent = dit('À installer sur un ordinateur : Mac, Windows ou Linux.'); } }
    for (const a of liens) a.classList.toggle('ici', a.dataset.fichier === ici);
  };
  peindre(); aJour.then(peindre);
  if (prendre.dataset.app) for (const a of [prendre, ...liens]) a.addEventListener('click', () => {
    const e = $('[data-etapes="' + (a.dataset.fichier || ici) + '"]'); $$('[data-etapes]').forEach((x) => { x.hidden = x !== e; }); $('#suite').hidden = !e;
    if (e && a.href.includes('/releases/download/')) setTimeout(() => $('#suite').scrollIntoView(), 900);
  });
}

/* ---- la page qui lance le téléchargement toute seule ---- */
const depart = $('#depart');
if (depart) {
  const demande = new URLSearchParams(location.search), veut = demande.get('pour'), ici = appareil();
  const cle = liens.some((a) => a.dataset.fichier === veut) ? veut : ici;
  const etapes = $('[data-etapes="' + cle + '"]');
  if (etapes && demande.has('voir')) {
    // on vient seulement lire comment installer : rien ne se télécharge
    etapes.hidden = $('#suite').hidden = false; $('#titre').textContent = 'Installer Multibook'; $('#etat').textContent = 'Voici les étapes, en images.';
  } else if (etapes) {
    etapes.hidden = false;
    aJour.then(() => {
      const f = fichiers()[cle], nom = $('[data-fichier="' + cle + '"] b').textContent;
      $('#titre').textContent = 'Multibook arrive';
      $('#etat').textContent = 'Le téléchargement pour ' + nom + ' démarre tout seul : version ' + f.version + ', ' + f.poids + '.';
      const relancer = $('#relancer'); relancer.href = f.url; $('#gestes').hidden = false;
      $('#suite').hidden = false;
      // une seule fois par version : revenir sur la page ne retélécharge pas
      const deja = 'multibook-' + f.url;
      if (sessionStorage.getItem(deja)) { $('#etat').textContent = 'Multibook ' + f.version + ' pour ' + nom + ' a déjà été téléchargé. Il est dans vos téléchargements.'; return; }
      setTimeout(() => { sessionStorage.setItem(deja, '1'); location.assign(f.url); }, 700);
    });
  } else {
    $('#etat').textContent = ici === 'ios' ? 'Multibook n’existe pas encore sur iPhone et iPad. Ouvrez cette page sur un ordinateur ou un appareil Android.'
      : ici === 'linux' ? 'Choisissez le fichier de votre distribution : le téléchargement démarre aussitôt.' : 'Choisissez votre appareil : le téléchargement démarre aussitôt.';
  }
}

/* ---- les démonstrations : une image entière, puis seulement ce qui change ---- */
const FLECHE = '<i></i><svg viewBox="0 0 26 26" width="26" height="26"><path d="M4 3v17.2l4.6-4.3 2.9 6.6 3.2-1.4-2.9-6.5h6.4z" fill="#1d1c20" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
const ICONE = { stop: '<rect x="5" y="4" width="3.6" height="12" rx="1"/><rect x="11.4" y="4" width="3.6" height="12" rx="1"/>', jouer: '<path d="M6 3.8v12.4L16 10z"/>' };
class Fenetre {
  constructor(fig) {
    this.fig = fig; this.scene = $('.scene', fig); this.plateau = $('.plateau', fig); this.img = $('img', fig);
    this.toile = document.createElement('canvas'); this.ptr = document.createElement('div'); this.ptr.className = 'pointeur'; this.ptr.innerHTML = FLECHE;
    this.plateau.append(this.toile, this.ptr);
    this.touche = document.createElement('div'); this.touche.className = 'touche'; this.touche.setAttribute('aria-hidden', 'true');
    this.bouton = document.createElement('button'); this.bouton.type = 'button'; this.bouton.className = 'revoir';
    this.scene.append(this.touche); $('.tenue', fig).append(this.bouton);
    this.jeton = 0; this.gardees = new Map(); this.ici = [.5, .5]; this.nom = fig.dataset.scene; this.dire(false); this.cadrer([.62, .5]);
    this.bouton.onclick = () => this.joue ? this.arreter() : this.jouer();
    this.vue = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !this.fini && !this.joue && !this.arrete && !calme) this.jouer();
      if (!e.isIntersecting && this.joue) { this.jeton++; this.joue = false; }
    }, { threshold: .45 });
    this.vue.observe(this.scene);
  }
  dire(joue) {
    this.joue = joue; const t = dit(joue ? 'Arrêter' : this.fini || this.arrete ? 'Revoir' : 'Voir');
    this.bouton.innerHTML = '<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">' + ICONE[joue ? 'stop' : 'jouer'] + '</svg><span>' + t + '</span>';
    this.fig.classList.toggle('fini', !!this.fini); this.fig.classList.toggle('arret', !joue);
  }
  arreter() { this.jeton++; this.arrete = true; this.barre && this.barre.pause(); this.dire(false); }
  charger(nom) {
    if (!this.gardees.has(nom)) this.gardees.set(nom, (async () => {
      const s = await lire(RACINE + 'scenes/' + DOSSIER + nom + '.json', 15000);
      s.img = await Promise.all(Array.from({ length: s.n }, async (_, i) => { const im = new Image(); im.src = RACINE + 'scenes/' + DOSSIER + nom + '-' + i + '.webp'; await im.decode(); return im; }));
      return s;
    })().catch((e) => { this.gardees.delete(nom); throw e; }));
    return this.gardees.get(nom);
  }
  /** Sur un petit écran, l'image est agrandie et suit l'action. */
  cadrer([x, y]) {
    this.suivre?.regarder([x, y]);
    const W = this.plateau.offsetWidth, H = this.plateau.offsetHeight, w = this.scene.clientWidth, h = this.scene.clientHeight;
    const b = (v, max) => Math.min(Math.max(v, 0), Math.max(0, max));
    this.plateau.style.transform = W > w + 2 ? `translate(${-b(x * W - w / 2, W - w)}px, ${-b(y * H - h / 2, H - h)}px)` : '';
  }
  aller([x, y], ms) {
    const W = this.plateau.offsetWidth, H = this.plateau.offsetHeight, t = (p) => `translate(${p[0] * W}px, ${p[1] * H}px)`;
    this.ptr.animate([{ transform: t(this.ici) }, { transform: t([x, y]) }], { duration: ms, easing: 'cubic-bezier(.35,.05,.2,1)', fill: 'forwards' });
    this.ici = [x, y]; this.ptr.classList.add('vu'); this.suivre?.aller([x, y], ms);
  }
  clic() { this.suivre?.clic(); this.ptr.classList.remove('clic'); void this.ptr.offsetWidth; this.ptr.classList.add('clic'); }
  async jouer(nom = this.nom, bouton = this.actif) {
    const j = ++this.jeton; this.nom = nom; this.actif = bouton; this.fini = this.arrete = false; this.dire(true);
    const att = (ms) => new Promise((ok, non) => setTimeout(() => j === this.jeton ? ok() : non(this), ms));
    try {
      const s = await this.charger(nom); if (j !== this.jeton) return;
      const V = 1.12, T = 700, A = 240, duree = s.plans.reduce((t, q) => t + q.d / V + (q.g ? 2 * T + A : q.c && !q.m ? T + A : 0), 0);
      if (this.barre) this.barre.cancel();
      if (bouton && !calme) this.barre = bouton.animate([{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], { duration: duree, pseudoElement: '::before', fill: 'forwards' });
      const c = this.toile.getContext('2d'); if (this.toile.width !== s.w) { this.toile.width = s.w; this.toile.height = s.h; }
      this.ptr.classList.remove('vu'); this.cadrer(s.plans.find((q) => q.c)?.c || [.5, .4]);
      for (const [n, q] of s.plans.entries()) {
        if (q.g) { this.cadrer(q.g); this.aller(q.g, T); await att(T); this.clic(); await att(A); this.cadrer(q.c); this.aller(q.c, T); await att(T); }
        else if (q.c && q.m) this.aller(q.c, q.d / V);
        else if (q.c) { this.cadrer(q.c); this.aller(q.c, T); await att(T); this.clic(); await att(A); }
        if (q.i !== undefined) {
          const im = s.img[q.i]; c.drawImage(im, q.x || 0, q.y || 0); this.scene.classList.add('prete'); this.suivre?.image(this.toile);
          if (n && !q.c && im.width < s.w * .7 && im.height < s.h * .8) this.cadrer([(q.x + im.width / 2) / s.w, (q.y + im.height / 2) / s.h]);
        }
        if (q.k || q.t) this.ptr.classList.remove('vu');
        this.touche.textContent = q.k || ''; this.touche.classList.toggle('vue', !!q.k); this.suivre?.touche(q.k || '');
        await att(q.d / V);
      }
      this.touche.classList.remove('vue'); this.ptr.classList.remove('vu'); this.fini = true; this.dire(false); this.suivre?.fin();
    } catch (e) {
      // interrompue par une autre démonstration, ou images absentes : on garde l'image fixe
      this.touche.classList.remove('vue'); if (j === this.jeton) { this.arrete = true; this.dire(false); }
    }
  }
}
/* ---- l'accueil : la même démonstration, mais sur la page d'un bloc-notes en 3D, que l'on feuillette ---- */
const V3D = document.documentElement.classList;
function accueil(f) {
  const zone = $('#bloc'), vue3d = $('.vue3d', zone || document); if (!zone || !V3D.contains('v3d')) return;
  const reperes = $$('.reperes button', zone), touche = $('.touche', zone), [titre, texte] = [$('.legende3d b', zone), $('.legende3d span', zone)];
  let ici = 0, tour = 0, marche = !calme, vue = true; f.vue.disconnect();
  const abandon = () => { V3D.remove('v3d'); f.suivre = null; f.vue.observe(f.scene); };
  const bouton = f.bouton; bouton.classList.add('sur3d'); zone.append(bouton);
  const dire = (i) => { ici = i; const b = reperes[i]; reperes.forEach((x) => x.setAttribute('aria-pressed', x === b)); titre.textContent = b.dataset.titre; texte.textContent = b.dataset.texte; };
  dire(0);
  const lancer = async () => {
    const { classeur } = await import('./trois.js');
    const premier = await f.charger(reperes[0].dataset.scene);
    const bloc = await classeur(vue3d, { onglets: reperes.map((b) => ({ nom: b.textContent, teinte: getComputedStyle(b).getPropertyValue('--teinte').trim() })) });
    const montrer = async (i) => {
      const n = ++tour, s = await f.charger(reperes[i].dataset.scene); if (n !== tour) return;
      f.jeton++; f.joue = false; bloc.ranger(); f.suivre.touche('');
      const fin = calme ? await image(reperes[i].dataset.scene + '-fin') : s.img[0];
      if (i !== ici) { bloc.tourner(i, fin); dire(i); await new Promise((ok) => setTimeout(ok, calme ? 0 : 1150)); } else bloc.image(fin);
      if (n === tour && marche && vue) f.jouer(reperes[i].dataset.scene);
    };
    f.suivre = { image: (c) => bloc.image(c), regarder: (p) => bloc.regarder(p), aller: (p, ms) => bloc.aller(p, ms), clic: () => bloc.clic(), touche: (k) => { touche.textContent = k; touche.classList.toggle('vue', !!k); },
      fin: () => { const n = tour; bloc.ranger(); setTimeout(() => { if (n === tour && marche && vue) montrer((ici + 1) % reperes.length); }, 2600); } };
    bouton.onclick = () => { marche = f.arrete || f.fini ? true : !marche; if (marche) montrer(ici); else { tour++; f.arreter(); bloc.ranger(); } };
    reperes.forEach((b, i) => { b.onclick = () => { marche = true; montrer(i); }; b.onpointerenter = () => { bloc.survol = i; bloc.m.reveiller(); }; b.onpointerleave = () => { bloc.survol = -1; bloc.m.reveiller(); }; });
    bloc.bouge = () => { if (zone.clientWidth < 1000) return reperes.forEach((b) => b.removeAttribute('data-pose')); bloc.cases().forEach(([x, y, w, h], i) => { const b = reperes[i]; b.dataset.pose = ''; b.style.setProperty('--x', x + 'px'); b.style.setProperty('--y', y + 'px'); b.style.setProperty('--w', w + 'px'); b.style.setProperty('--h', h + 'px'); }); };
    bloc.surOuvert = () => montrer(0); bloc.m.perdu = abandon;
    bloc.m.voir = (v) => { if (v === vue) return; vue = v; if (!v) { tour++; f.jeton++; f.joue = false; } else if (marche && bloc.ouvert) montrer(ici); };
    bloc.image(calme ? await image(reperes[0].dataset.scene + '-fin') : premier.img[0]); vue3d.classList.add('vive');
  };
  const image = async (n) => { const im = new Image(); im.src = RACINE + 'scenes/' + DOSSIER + n + '.webp'; await im.decode(); return im; };
  apresTout(() => lancer().catch((e) => { console.warn('3D indisponible :', e.message || e); abandon(); }));
}
function apresTout(f) { if (document.readyState === 'complete') f(); else addEventListener('load', f); }
/** Une scène 3D plus bas dans la page : préparée quand on s'en approche. */
function enVue(zone, f) {
  if (!zone || !V3D.contains('v3d') || !('IntersectionObserver' in window)) return;
  const o = new IntersectionObserver(([e]) => { if (!e.isIntersecting) return; o.disconnect(); f().catch((err) => { console.warn('3D indisponible :', err.message || err); V3D.remove('v3d'); }); }, { rootMargin: '700px' });
  apresTout(() => o.observe(zone));
}

/* ---- les appareils : l'œil va vers celui qu'on choisit ---- */
enVue($('#table'), async () => {
  const zone = $('#table'), boutons = $$('#choix-appareil button'), table = await (await import('./trois.js')).appareils(zone);
  const choisir = (n) => { table.choisir(n); boutons.forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === n)); };
  boutons.forEach((b) => { b.onclick = () => { choisir(b.getAttribute('aria-pressed') === 'true' ? 'tous' : b.dataset.v); const r = zone.getBoundingClientRect(); if (r.bottom > innerHeight + 40 || r.top < 0) zone.scrollIntoView({ block: 'center' }); }; });
  table.surChoix = choisir; table.m.perdu = () => V3D.remove('v3d'); zone.classList.add('vive');
});

/* ---- PrintForge : l'imprimante dessine un vrai tracé ---- */
enVue($('#imprimante3d .vue3d'), async () => {
  const zone = $('#imprimante3d .vue3d'), ecran = new Image(); ecran.src = RACINE + 'images/imprimante/' + DOSSIER + 'impression-stylo.webp';
  const [M, trace] = await Promise.all([import('./trois.js'), lire(RACINE + 'pf-trace.json', 15000), ecran.decode()]);
  const vue = await M.imprimante(zone, { trace, ecran: M.texture(ecran), modele: RACINE + 'modele/core-one.bin' }); vue.m.perdu = () => V3D.remove('v3d'); zone.classList.add('vive');
});

/* ---- PrintForge : on descend dans la page, la machine s'ouvre et montre les pièces du stylo ---- */
if (!calme) enVue($('.vue-visite'), async () => {
  const zone = $('.vue-visite'), ecran = new Image(); ecran.src = RACINE + 'images/imprimante/' + DOSSIER + 'themes-ambiances.webp';
  const [M, trace] = await Promise.all([import('./trois.js'), lire(RACINE + 'pf-trace.json', 15000), ecran.decode()]);
  const vue = await M.visite(zone, $('.visite'), { trace, ecran: M.texture(ecran), modele: RACINE + 'modele/core-one.bin' }); vue.m.perdu = () => V3D.remove('v3d'); zone.classList.add('vive');
});
if ('IntersectionObserver' in window && Element.prototype.animate) for (const fig of $$('.fenetre[data-scene]')) {
  const f = new Fenetre(fig), sec = fig.closest('.chapitre'); if (fig.closest('.matin')) accueil(f); if (!sec) continue;
  const boutons = $$('.fonctions button', sec); f.actif = boutons.find((b) => b.getAttribute('aria-pressed') === 'true');
  for (const b of boutons) b.onclick = () => {
    for (const x of boutons) x.setAttribute('aria-pressed', x === b);
    f.img.alt = dit('{0} : {1}', produit, $('b', b).textContent); f.jouer(b.dataset.scene, b);
    const r = f.scene.getBoundingClientRect(); if (r.top < 60 || r.bottom > innerHeight) fig.scrollIntoView({ block: r.height < innerHeight - 90 ? 'center' : 'start' });
  };
}

/* ---- le visiteur lit une autre langue que la page : on la lui propose, sans l'y emmener de force ---- */
{
  const PHRASES = { fr: 'Cette page existe en français.', en: 'This page is available in English.', de: 'Diese Seite gibt es auf Deutsch.', es: 'Esta página está disponible en español.', it: 'Questa pagina è disponibile in italiano.', pl: 'Ta strona jest dostępna po polsku.', cs: 'Tato stránka je dostupná v češtině.' };
  const voulue = (navigator.languages || [navigator.language || '']).map((l) => l.slice(0, 2).toLowerCase()).find((l) => PHRASES[l]), lien = voulue && $('.langues a[lang="' + voulue + '"]');
  const vu = () => { try { return localStorage.getItem('langue-vue'); } catch { return null; } }, voir = () => { try { localStorage.setItem('langue-vue', '1'); } catch {} };
  if (lien && voulue !== LANGUE && !vu()) {
    const p = document.createElement('p'), a = document.createElement('a'), x = document.createElement('button'); p.className = 'autre-langue'; p.lang = voulue;
    a.href = lien.href; a.textContent = PHRASES[voulue]; x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', 'OK'); x.onclick = () => { voir(); p.remove(); }; p.append(a, x); $('.barre').after(p);
  }
  for (const a of $$('.langues a')) a.addEventListener('click', voir);
  const menu = $('.langues'); if (menu) { document.addEventListener('click', (e) => { if (!menu.contains(e.target)) menu.open = false; }); menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { menu.open = false; $('summary', menu).focus(); } }); }
}

/* ---- les étapes du parcours ouvrent la bonne démonstration ---- */
for (const a of $$('[data-voir]')) a.addEventListener('click', () => $('.fonctions [data-scene="' + a.dataset.voir + '"]')?.click());

/* ---- un objet qui s'incline un peu vers la souris, et la lumière avec lui ---- */
function incliner(zone, objet, [x0, y0], force) {
  if (calme || !zone || !objet || !matchMedia('(hover: hover)').matches) return;
  zone.addEventListener('pointermove', (e) => { const r = zone.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5; objet.style.setProperty('--ry', y0 + x * force + 'deg'); objet.style.setProperty('--rx', x0 - y * force + 'deg'); });
  zone.addEventListener('pointerleave', () => { objet.style.removeProperty('--ry'); objet.style.removeProperty('--rx'); });
}

for (const a of $$('.relief article')) incliner(a, $('img', a), [0, 0], 16);

/* ---- les aides à la lecture, à essayer sur la page ---- */
const essai = $('#essai');
if (essai) {
  const p = $('p[data-syllabes]', essai), regle = $('.regle', essai), mot = $('.mot', essai), aides = $$('[data-aide]'), toutes = ['syllabes', 'espace', 'avec-regle', 'creme'];
  p.innerHTML = p.dataset.syllabes.split('|').map((s) => '<span>' + s + '</span>').join('');
  const syl = $$('span', p); let ligne = 0, touche = false;
  // la règle éclaire trois lignes, comme dans l'application
  const poser = () => { const h = parseFloat(getComputedStyle(p).lineHeight), n = Math.max(1, Math.round(p.offsetHeight / h)), d = Math.min(Math.max(ligne - 1, 0), Math.max(0, n - 3)); regle.style.height = Math.min(3, n) * h + 8 + 'px'; regle.style.setProperty('--y', p.offsetTop + d * h - 4 + 'px'); };
  const viser = (e) => { const r = p.getBoundingClientRect(), h = parseFloat(getComputedStyle(p).lineHeight); ligne = Math.max(0, Math.floor((e.clientY - r.top) / r.height * p.offsetHeight / h)); poser(); };
  essai.addEventListener('pointermove', viser); essai.addEventListener('pointerdown', viser);
  const bascule = $$('[data-tout]', essai);
  const mettre = (liste) => {
    for (const b of aides) { const oui = liste.includes(b.dataset.aide); b.setAttribute('aria-pressed', oui); essai.classList.toggle(b.dataset.aide, oui); }
    essai.classList.toggle('brut', !liste.length); for (const b of bascule) b.setAttribute('aria-pressed', (b.dataset.tout === 'oui') === !!liste.length);
    requestAnimationFrame(poser); for (const t of [200, 400, 900]) setTimeout(poser, t);
  };
  const actives = () => aides.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.aide);
  for (const b of aides) b.onclick = () => { touche = true; const l = actives(); mettre(l.includes(b.dataset.aide) ? l.filter((x) => x !== b.dataset.aide) : [...l, b.dataset.aide]); };
  for (const b of bascule) b.onclick = () => { touche = true; mettre(b.dataset.tout === 'oui' ? toutes : []); };
  incliner(essai, $('.feuille3d', essai), [5, -7], 9);
  // la page brute d'abord, puis les aides : on voit la différence sans rien toucher
  if ('IntersectionObserver' in window) { const o = new IntersectionObserver(([e]) => { if (!e.isIntersecting) return; o.disconnect(); setTimeout(() => { if (!touche) mettre(toutes); }, calme ? 0 : 1500); }, { threshold: .6 }); o.observe(essai); } else mettre(toutes);
  addEventListener('resize', poser); poser();

  // écouter : la voix de l'appareil, et le mot lu qui s'éclaire
  const texte = p.textContent, mots = [...texte.matchAll(/\S+/g)].map((m) => [m.index, m.index + m[0].length]), debuts = []; { let n = 0; for (const x of syl) { debuts.push(n); n += x.textContent.length; } }
  const eclairer = (i) => {
    const m = mots.findLast ? mots.findLast(([a]) => a <= i) : mots.filter(([a]) => a <= i).pop(); if (!m) return mot.classList.remove('vu');
    const S = syl.filter((x, k) => debuts[k] < m[1] && debuts[k] + x.textContent.trimEnd().length > m[0]), a = S[0], z = S.at(-1); if (!a) return;
    const fin = z.offsetTop === a.offsetTop ? z.offsetLeft + z.offsetWidth : a.offsetLeft + a.offsetWidth;
    mot.style.cssText = `width:${fin - a.offsetLeft + 4}px;height:${a.offsetHeight + 4}px;transform:translate(${a.offsetLeft - 4}px,${a.offsetTop - 2}px)`; mot.classList.add('vu');
    const h = parseFloat(getComputedStyle(p).lineHeight); ligne = Math.floor((a.offsetTop - p.offsetTop) / h); poser();
  };
  const lireB = $('#ecouter'); let minuteur = 0;
  if (!('speechSynthesis' in window)) lireB.closest('.aide').hidden = true;
  else lireB.onclick = () => {
    const parle = speechSynthesis.speaking; speechSynthesis.cancel(); clearInterval(minuteur); mot.classList.remove('vu'); if (parle) return;
    touche = true; const v = new SpeechSynthesisUtterance(texte); v.lang = 'fr-FR'; v.rate = .9; const fr = speechSynthesis.getVoices().filter((x) => /^fr/i.test(x.lang)); v.voice = fr.find((x) => x.localService && x.lang.replace('_', '-') === 'fr-FR') || fr[0] || null;
    // certaines voix ne disent pas où elles en sont : on suit alors au temps
    v.onstart = () => { let k = 0; eclairer(0); minuteur = setInterval(() => { if (++k < mots.length) eclairer(mots[k][0]); }, 400); };
    v.onboundary = (e) => { if (e.name && e.name !== 'word') return; clearInterval(minuteur); eclairer(e.charIndex); };
    v.onend = v.onerror = () => { clearInterval(minuteur); mot.classList.remove('vu'); }; speechSynthesis.speak(v);
  };
}
for (const b of $$('.sons button')) b.onclick = () => { const s = $('span', b), avant = b.dataset.avant ||= s.textContent, juste = b.classList.toggle('juste'); s.textContent = juste ? b.dataset.juste : avant; };
