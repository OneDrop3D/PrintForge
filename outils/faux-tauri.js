// Une fausse imprimante à la place de Tauri, pour les captures de la vraie interface de PrintForge :
//   node outils/captures.mjs ../printforge/ui --avant outils/faux-tauri.js
(() => {
  // les noms d'exemple, dans la langue de la capture (captures.mjs la donne) ; « gFerme » reste la valeur du groupe en français
  const langue = window.PF_LANGUE || 'fr', [atelier, ferme, bureau, grande] = { fr: ['Atelier', 'Ferme', 'Bureau', 'Grande'], en: ['Workshop', 'Farm', 'Office', 'Large'], de: ['Werkstatt', 'Farm', 'Büro', 'Groß'], es: ['Taller', 'Granja', 'Oficina', 'Grande'], it: ['Officina', 'Farm', 'Ufficio', 'Grande'], pl: ['Warsztat', 'Farma', 'Biuro', 'Duża'], cs: ['Dílna', 'Farma', 'Kancelář', 'Velká'] }[langue];
  if (localStorage.getItem('pf-langue') === null) {
    localStorage.setItem('pf-langue', langue);
    localStorage.setItem('pf-entretien', JSON.stringify({ h: 382, vu: 0, faits: { axes: { h: 200, t: Date.now() - 40 * 864e5 }, rail: { t: Date.now() - 30 * 864e5 } } }));
  }
  const etat = (state, job) => ({ version: { hostname: 'coreone-atelier', firmware: '9.2.1-OD3D.55', printer: '7.1.0', modele: 'coreone' }, adresse: '192.168.1.50',
    statut: { printer: { state, temp_nozzle: 215, target_nozzle: 215, temp_bed: 60, target_bed: 60 }, job } });
  const v = (source, version, beta) => ({ source, version, beta, modele: 'coreone', nom: 'firmware.bbf' });
  const R = {
    imprimantes_liste: { active: '1', liste: [{ id: '1', nom: atelier, groupe: ferme, modele: 'gen2', adresse: '192.168.1.50' }, { id: '2', nom: bureau, groupe: ferme, modele: 'gen2', adresse: '192.168.1.51' }, { id: '3', nom: grande, groupe: '', modele: 'l', adresse: '192.168.1.52' }] },
    imprimante_config: { adresse: '192.168.1.50', motDePasse: true }, firmware_versions: [v('OneDrop3D', 'od3d-9.2.1.55', false), v('Prusa', 'v9.2.0', false)], mmu_versions: [],
    envoyer_fichier: { nom: 'Benchy.bgcode', lance: true }, firmware_cles: [{ chemin: '/Volumes/PRUSA', nom: 'PRUSA', probleme: '' }], mmu_detecter: 'absent', themes_bibliotheque: { themes: [], categories: [] }, stylo_a_ouvrir: [], stylo_fichiers_existent: []
  };
  window.__TAURI__ = { core: { Channel: class {}, invoke: async (k, a) => (k === 'imprimante_etat' ? (a?.id && a.id !== '1' ? etat('IDLE', null) : etat('PRINTING', { id: 3, progress: 42, time_remaining: 3900, time_printing: 1200 })) : structuredClone(R[k] ?? null)) },
    event: { listen: async () => () => {} }, dialog: { ask: async () => true, open: async () => '/Users/moi/Benchy.bgcode', save: async () => null }, opener: { openUrl: async () => {} }, app: { getVersion: async () => '0.1.37' } };
})();
