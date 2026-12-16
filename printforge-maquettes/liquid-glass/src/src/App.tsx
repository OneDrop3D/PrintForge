// La maquette : la page, le cadre de l'appareil choisi par le hash (#bureau, #tablette, #pliant, #telephone), et
// l'application dedans. La disposition suit la largeur réelle du cadre (plan §4.6) : moins de 600 px, téléphone ;
// de 600 à 1000, pliant ; au-delà, celle d'aujourd'hui.
import { useEffect, useState, useSyncExternalStore } from 'react'

import { GlassButtonGroup, GlassButtonGroupItem, GlassTabs } from './components/liquid-glass'
import { Checkbox } from './components/liquid-glass/controls/Checkbox'
import { GlassMenu, GlassMenuContent, GlassMenuGroup, GlassMenuLabel, GlassMenuRadioGroup, GlassMenuRadioItem, GlassMenuSeparator, GlassMenuTrigger } from './components/liquid-glass/glass-menu'
import { Atelier } from './atelier'
import { Icone } from './icones'
import { OngletCartes } from './onglets'
import { Bouton, Densite, VERRE_SOMBRE, type Mode } from './ui'

const VUES = {
  bureau: { w: 1440, h: 900, nom: 'Bureau', appareil: 'Ordinateur, fenêtre de 1440 × 900 px', tactile: false, rayon: 14 },
  tablette: { w: 1180, h: 820, nom: 'Tablette', appareil: 'Tablette en paysage, 1180 × 820 px, au doigt', tactile: true, rayon: 30 },
  pliant: { w: 840, h: 900, nom: 'Pliant', appareil: 'Z Fold 8 ouvert, 840 × 900 px, au doigt', tactile: true, rayon: 30 },
  telephone: { w: 412, h: 915, nom: 'Téléphone', appareil: 'Z Flip 8 ou Z Fold 8 fermé, 412 × 915 px, au doigt', tactile: true, rayon: 44 },
} as const
type Vue = keyof typeof VUES
const lireVue = (): Vue => ((location.hash.slice(1) in VUES ? location.hash.slice(1) : 'bureau') as Vue)
const ecouter = (f: () => void) => { addEventListener('hashchange', f); addEventListener('resize', f); return () => { removeEventListener('hashchange', f); removeEventListener('resize', f) } }

export const ONGLETS = [
  { id: 'imprimante', nom: 'Imprimante', icone: 'imprimante' },
  { id: 'firmware', nom: 'Firmware', icone: 'firmware' },
  { id: 'envoyer', nom: 'Envoyer', icone: 'envoyer' },
  { id: 'themes', nom: 'Thèmes', icone: 'themes' },
  { id: 'stylo', nom: 'Stylo', icone: 'stylo' },
]

export function App() {
  const vue = useSyncExternalStore(ecouter, lireVue)
  const taille = useSyncExternalStore(ecouter, () => `${innerWidth}x${innerHeight}`)
  const [vw, vh] = taille.split('x').map(Number)
  const v = VUES[vue]
  const ample = vw >= v.w + 48 && vh >= v.h + 84
  const fw = ample ? v.w : Math.min(v.w, vw), fh = ample ? v.h : Math.min(v.h, vh)
  const mode: Mode = fw < 600 ? 'telephone' : fw < 1000 ? 'pliant' : 'large'
  const tactile = v.tactile || matchMedia('(pointer: coarse)').matches
  return (
    <div className={`page ${ample ? 'ample' : ''}`} data-vue={vue}>
      <div className="cadre" style={{ width: fw, height: fh, ['--rayon-appareil' as string]: v.rayon + 'px' }}>
        <Densite.Provider value={{ mode, tactile }}>
          <Application vue={vue} mode={mode} tactile={tactile} deuxRangs={mode === 'pliant'} compact={mode === 'telephone' || (mode === 'large' && fw < 1320)} />
        </Densite.Provider>
      </div>
      {ample && <p className="legende-appareil">{v.appareil}. Maquette : données de démonstration.</p>}
    </div>
  )
}

function Application({ vue, mode, tactile, deuxRangs, compact }: { vue: Vue; mode: Mode; tactile: boolean; deuxRangs: boolean; compact: boolean }) {
  const [onglet, setOnglet] = useState('stylo')
  const [maj, setMaj] = useState(false)
  return (
    <div className={`app ${mode} ${tactile ? 'tactile' : ''}`}>
      <Entete vue={vue} mode={mode} deuxRangs={deuxRangs} compact={compact} tactile={tactile} onglet={onglet} setOnglet={setOnglet} ouvrirMaj={() => setMaj(true)} />
      {maj && <Bandeau fermer={() => setMaj(false)} />}
      <div className="contenu">{onglet === 'stylo' ? <Atelier /> : <OngletCartes onglet={onglet} />}</div>
      {mode === 'telephone' && (
        <nav className="barre-bas chrome" data-theme="dark" aria-label="Parties de l’application">
          {ONGLETS.map((o) => (
            <button key={o.id} type="button" aria-current={onglet === o.id ? 'page' : undefined} onClick={() => setOnglet(o.id)}>
              <Icone nom={o.icone} taille={24} />
              {o.nom}
            </button>
          ))}
        </nav>
      )}
    </div>
  )
}

function Entete({ vue, mode, deuxRangs, compact, tactile, onglet, setOnglet, ouvrirMaj }: { vue: Vue; mode: Mode; deuxRangs: boolean; compact: boolean; tactile: boolean; onglet: string; setOnglet: (o: string) => void; ouvrirMaj: () => void }) {
  const [anglais, setAnglais] = useState(false)
  const telephone = mode === 'telephone'
  const onglets = (
    <GlassTabs aria-label="Parties de l’application" size={tactile ? 'lg' : 'md'} value={onglet} onValueChange={setOnglet}
      highlightClassName="bg-[#9e3508]"
      options={ONGLETS.map((o) => ({ value: o.id, label: o.nom, icon: <Icone nom={o.icone} /> }))} />
  )
  return (
    <header className="chrome entete-bloc" data-theme="dark">
      <div className="entete">
        <div className="marque">
          <svg viewBox="100 100 824 824" width="36" height="36" aria-hidden="true">
            <rect x="100" y="100" width="824" height="824" rx="185" fill="#fa6831" />
            <g fill="#fff"><rect x="484" y="190" width="56" height="70" rx="10" /><rect x="372" y="246" width="280" height="150" rx="30" /><path d="M436 396 H588 L538 488 H486 Z" /><path d="M512 548 C512 548 416 666 416 738 A96 96 0 0 0 608 738 C608 666 512 548 512 548 Z" /></g>
            <path d="M562 722 a50 50 0 0 1 -18 56" stroke="#fa6831" strokeWidth="16" strokeLinecap="round" fill="none" />
          </svg>
          {!telephone && <div><b>OneDrop PrintForge</b>{!compact && <span>pour Prusa CORE One</span>}</div>}
        </div>
        {!telephone && !deuxRangs && <div className="onglets">{onglets}</div>}
        {(telephone || deuxRangs) && <span className="pousse-entete" />}
        <div className="droite">
          <Bouton sombre icone="maj" onClick={ouvrirMaj} title="Rechercher une mise à jour de l’application" aria-label={compact ? 'Mises à jour, version 0.1.20' : undefined}>
            {compact ? '0.1.20' : 'Mises à jour · 0.1.20'}
          </Bouton>
          <Bouton sombre icone={compact ? undefined : 'langue'} onClick={() => setAnglais(!anglais)} title={anglais ? 'Passer en français' : 'Switch to English'}>{anglais ? 'FR' : 'EN'}</Bouton>
          <MenuMaquette vue={vue} court={compact} />
        </div>
      </div>
      {deuxRangs && <div className="onglets-ligne">{onglets}</div>}
    </header>
  )
}

/** Le seul ajout de la maquette : changer de vue et de thème ; il dit que les données sont de démonstration. */
function MenuMaquette({ vue, court }: { vue: Vue; court: boolean }) {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || 'systeme')
  useEffect(() => {
    if (theme === 'systeme') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = theme === 'sombre' ? 'dark' : 'light'
  }, [theme])
  return (
    <GlassMenu>
      <GlassButtonGroup aria-label="Maquette" size="md" className={VERRE_SOMBRE}>
        <GlassMenuTrigger asChild>
          <GlassButtonGroupItem><Icone nom="maquette" />{court ? 'Vues' : 'Maquette'}{!court && <Icone nom="chevron-b" />}</GlassButtonGroupItem>
        </GlassMenuTrigger>
      </GlassButtonGroup>
      <GlassMenuContent align="end" className="min-w-64">
        <GlassMenuGroup>
          <GlassMenuLabel>Maquette, données de démonstration</GlassMenuLabel>
          <GlassMenuRadioGroup value={vue} onValueChange={(v: unknown) => { location.hash = String(v) }}>
            {(Object.keys(VUES) as Vue[]).map((k) => <GlassMenuRadioItem key={k} value={k}>{VUES[k].nom}</GlassMenuRadioItem>)}
          </GlassMenuRadioGroup>
        </GlassMenuGroup>
        <GlassMenuSeparator />
        <GlassMenuGroup>
          <GlassMenuLabel>Thème</GlassMenuLabel>
          <GlassMenuRadioGroup value={theme} onValueChange={(v: unknown) => setTheme(String(v))}>
            <GlassMenuRadioItem value="systeme">Celui du système</GlassMenuRadioItem>
            <GlassMenuRadioItem value="clair">Clair</GlassMenuRadioItem>
            <GlassMenuRadioItem value="sombre">Sombre</GlassMenuRadioItem>
          </GlassMenuRadioGroup>
        </GlassMenuGroup>
      </GlassMenuContent>
    </GlassMenu>
  )
}

function Bandeau({ fermer }: { fermer: () => void }) {
  const [beta, setBeta] = useState(false)
  const [charge, setCharge] = useState<number | null>(null)
  useEffect(() => {
    if (charge === null || charge >= 100) return
    const id = setTimeout(() => setCharge(Math.min(100, charge + 20)), 300)
    return () => clearTimeout(id)
  }, [charge])
  return (
    <div className="bandeau" role="region" aria-label="Mise à jour de l’application">
      <div className="texte">
        <b>OneDrop PrintForge 0.1.21 est disponible.</b>
        <details><summary>Nouveautés</summary><p className="muet">Stylo : « Ajouter un stylo » guidé et réglage complet en deux feuilles.</p></details>
        <Checkbox label="Recevoir les versions bêta" description="Les versions bêta arrivent avant les autres, pour les essayer. Elles peuvent contenir des erreurs." checked={beta} onChange={setBeta} size="md" color="#e8631a" />
        {charge !== null && <progress max={100} value={charge} aria-label="Téléchargement de la mise à jour" className="barre-progres" />}
        <p className="message ok" role="status">{charge === null ? '' : charge < 100 ? 'Téléchargement de la mise à jour…' : 'Mise à jour prête : l’application se ferme et se rouvre toute seule.'}</p>
      </div>
      <div className="ligne">
        <Bouton accent icone="maj" disabled={charge !== null} onClick={() => setCharge(0)}>Mettre à jour</Bouton>
        <Bouton onClick={fermer}>Plus tard</Bouton>
      </div>
    </div>
  )
}
