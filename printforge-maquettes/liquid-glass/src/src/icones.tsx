// Les icônes de PrintForge (ui/stylo-atelier.js, MIT, OneDrop3D), reprises telles quelles pour que chaque bouton garde
// son dessin ; plus celles des onglets et des tiroirs, dessinées dans le même style (24 × 24, trait de 2).
const ICONES: Record<string, string> = {
  projet: '<path d="M3 6h6l2 2h10v11H3z"/>',
  nouveau: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M12 11v6M9 14h6"/>',
  enregistrer: '<path d="M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6"/>',
  exporter: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  annuler: '<path d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-4"/>',
  retablir: '<path d="M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h4"/>',
  ajouter: '<path d="M12 5v14M5 12h14"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 6"/><circle cx="16" cy="9" r="1.5"/>',
  texte: '<path d="M5 7V4h14v3M12 4v16M9 20h6"/>',
  svg: '<path d="M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3"/>',
  dupliquer: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>',
  supprimer: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  centrer: '<circle cx="12" cy="12" r="3"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  preparer: '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',
  apercu: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  reglages: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  'chevron-g': '<path d="M15 6l-6 6 6 6"/>',
  'chevron-d': '<path d="M9 6l6 6-6 6"/>',
  'chevron-b': '<path d="M6 9l6 6 6-6"/>',
  menu: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  oeil: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3" fill="currentColor"/>',
  cadenas: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  'cadenas-ouvert': '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>',
  plateau: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8"/>',
  envoyer: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  lire: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>',
  pause: '<path d="M7 4h4v16H7zM13 4h4v16h-4z" fill="currentColor"/>',
  trier: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  renommer: '<path d="M4 20h4L18 10l-4-4L4 16zM14 6l4 4"/>',
  monter: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  descendre: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  retour: '<path d="M9 5L4 10l5 5M4 10h11a5 5 0 0 1 0 10h-4"/>',
  etoile: '<path d="M12 3l2.7 5.6 6.1.8-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.8z"/>',
  'etoile-pleine': '<path d="M12 3l2.7 5.6 6.1.8-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.8z" fill="currentColor"/>',
  chercher: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  fermer: '<path d="M6 6l12 12M18 6L6 18"/>',
  trace: '<path d="M3 17c3-8 6-8 8-3s5 5 10-6"/>',
  stylo: '<path d="M4 20l2-6L16 4l4 4-10 10zM14 6l4 4"/>',
  vitesse: '<path d="M4 17a8 8 0 1 1 16 0"/><path d="M12 17l4-5"/>',
  chemin: '<circle cx="5" cy="18" r="2"/><circle cx="19" cy="6" r="2"/><path d="M7 18h6a3 3 0 0 0 0-6h-2a3 3 0 0 1 0-6h6"/>',
  courbe: '<path d="M4 18C4 8 20 16 20 6"/><circle cx="4" cy="18" r="1.5"/><circle cx="20" cy="6" r="1.5"/>',
  couleurs: '<circle cx="9" cy="9" r="5"/><circle cx="15" cy="9" r="5"/><circle cx="12" cy="15" r="5"/>',
  cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>',
  trousse: '<rect x="3" y="8" width="18" height="11" rx="2"/><path d="M9 8V6a3 3 0 0 1 6 0v2M3 13h18"/>',
  pointe: '<path d="M12 21l-4-7V4h8v10zM8 14h8"/>',
  marges: '<rect x="4" y="3" width="16" height="18" rx="2"/><rect x="8" y="7" width="8" height="10"/>',
  forme: '<circle cx="9" cy="9" r="5"/><rect x="11" y="11" width="9" height="9" rx="1"/>',
  icone: '<path d="M12 3l2.7 5.6 6.1.8-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.8z"/>',
  selection: '<path d="M5 3l14 8-6 1.5L10 19z"/>',
  remplir: '<path d="M4 12l7-7 8 8-7 7zM11 5l-2-2M19 13c1 2 2 3.2 2 4.3a2 2 0 0 1-4 0c0-1.1 1-2.3 2-4.3z"/>',
  pinceau: '<path d="M14 4l6 6-8 8-4-4zM8 14c-3 0-4 2-4 6 4 0 6-1 6-4"/>',
  gomme: '<path d="M8 20h12M5 15l8-8 6 6-7 7H9z"/><path d="M9 11l6 6"/>',
  crayon: '<path d="M4 20l2-6L16 4l4 4-10 10zM14 6l4 4"/>',
  'miroir-h': '<path d="M12 3v18M9 7L4 12l5 5zM15 7l5 5-5 5z"/>',
  'miroir-v': '<path d="M3 12h18M7 9l5-5 5 5zM7 15l5 5 5-5z"/>',
  'aligner-g': '<path d="M4 3v18M8 7h10v4H8zM8 14h6v4H8z"/>',
  'aligner-cx': '<path d="M12 3v18M6 7h12v4H6zM8 14h8v4H8z"/>',
  'aligner-d': '<path d="M20 3v18M6 7h10v4H6zM10 14h6v4h-6z"/>',
  'aligner-h': '<path d="M3 4h18M7 8h4v10H7zM14 8h4v6h-4z"/>',
  'aligner-cy': '<path d="M3 12h18M7 6h4v12H7zM14 8h4v8h-4z"/>',
  'aligner-b': '<path d="M3 20h18M7 6h4v10H7zM14 10h4v6h-4z"/>',
  'repartir-x': '<path d="M3 4v16M21 4v16M8 8h3v8H8zM14 8h3v8h-3z"/>',
  'repartir-y': '<path d="M4 3h16M4 21h16M8 8h8v3H8zM8 14h8v3H8z"/>',
  grouper: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 7h5v5H7zM12 12h5v5h-5z"/>',
  degrouper: '<path d="M4 4h7v7H4zM13 13h7v7h-7z"/>',
  'test-largeur': '<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M4 9l5-5M4 14l10-10M4 19l15-15M9 20l11-11M14 20l6-6"/>',
  'test-appui': '<path d="M4 6h16" stroke-width="1"/><path d="M4 12h16" stroke-width="2.5"/><path d="M4 18.5h16" stroke-width="4"/>',
  'test-vitesse': '<path d="M3 6h18"/><circle cx="12" cy="15" r="5"/>',
  'test-ecriture': '<path d="M2 20l3-8 3 8M3.2 17h3.6M10 20l5-14 5 14M11.8 15h6.4"/>',
  // les onglets, les tiroirs et la maquette, dans le même style
  imprimante: '<path d="M6 9V3h12v6M6 18H4v-7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7h-2"/><path d="M7 14h10v7H7z"/>',
  firmware: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4M10 10h4v4h-4z"/>',
  themes: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A4.6 4.6 0 0 0 22 9.8C22 6 17.5 3 12 3z"/><circle cx="7.5" cy="11" r="1.4"/><circle cx="10.5" cy="7" r="1.4"/><circle cx="15.5" cy="7.5" r="1.4"/>',
  maj: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',
  langue: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z"/>',
  scene: '<path d="M4 5h16M8 10h12M8 15h12M4 5v10h4"/>',
  panneau: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14 4v16M17 8h1M17 12h1"/>',
  usb: '<path d="M9 3h6v6H9zM7 9h10v8a5 5 0 0 1-10 0z"/><path d="M11 5h.01M13 5h.01"/>',
  reseau: '<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/>',
  musique: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  fichier: '<path d="M6 3h8l4 4v14H6zM14 3v4h4"/>',
  maquette: '<rect x="3" y="4" width="13" height="11" rx="2"/><rect x="14" y="9" width="7" height="11" rx="2"/>',
  plusieurs: '<rect x="3" y="3" width="11" height="11" rx="2"/><path d="M10 10h11v11H10z"/><path d="M13 16l2 2 4-4"/>',
  mmu: '<circle cx="7" cy="12" r="3"/><circle cx="17" cy="12" r="3"/><path d="M10 12h4M7 9V4M17 9V4M7 15v5M17 15v5"/>',
  livre: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h7"/>',
}

/** Une icône décorative (le libellé est à côté) ; `taille` en px. */
export function Icone({ nom, taille = 20, className = '' }: { nom: string; taille?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={taille}
      height={taille}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`ic ${className}`}
      dangerouslySetInnerHTML={{ __html: ICONES[nom] || '' }}
    />
  )
}
