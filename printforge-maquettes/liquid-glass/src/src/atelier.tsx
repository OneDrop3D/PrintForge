// L'atelier Stylo, comme PrusaSlicer 3 : les outils en haut, la scène à gauche, la feuille au centre (Préparer | Aperçu),
// le panneau à droite avec son pied. Pliant : feuille et panneau côte à côte, la scène en tiroir. Téléphone : la feuille
// en grand, la barre des outils défile, scène et panneau en tiroirs du bas (plan §4.6). Tout ce que la vraie interface
// montre est là, à sa place ; seule la forme change.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

import { followGlass, GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, GlassTabs } from './components/liquid-glass'
import { RangeSlider } from './components/liquid-glass/controls/RangeSlider'
import { GlassMenu, GlassMenuContent, GlassMenuGroup, GlassMenuItem, GlassMenuLabel, GlassMenuSeparator, GlassMenuTrigger } from './components/liquid-glass/glass-menu'
import { GlassSelect } from './components/liquid-glass/glass-select'
import { Feuille } from './dessin'
import { OUTILS, PLATEAUX, STYLOS } from './donnees'
import { Fenetres } from './fenetres'
import { Icone } from './icones'
import { Pages } from './pages'
import { Panneau, PanneauCorps, PiedPanneau, titrePanneau } from './panneau'
import { Bascule, Bouton, Interrupteur, MiniBouton, useDensite, VERRE_ACCENT } from './ui'

export type EtatAtelier = {
  plateau: number
  choix: string[]
  plusieursAuDoigt: boolean
  outil: string
  vue: 'preparer' | 'apercu'
  pages: string | null
  test: null | { stylo: number; etape: 'choix' | 'feuille' | 'numeros'; essai: string; bande: number; choisi?: number }
  palette: null | 'formes' | 'icones'
  question: boolean
  envoi: null | 'plateau' | 'tous' | 'test'
  tiroir: null | 'scene' | 'panneau'
  couches: number
  avance: number
  lecture: boolean
  vitesse: string
  trajets: boolean
  imageDessous: boolean
  message: ReactNode
  msgStylo: string
  sceneRepliee: boolean
  panneauReplie: boolean
  caches: string[]
  verrous: string[]
}
const DEPART: EtatAtelier = {
  plateau: 0, choix: [], plusieursAuDoigt: false, outil: 'selection', vue: 'preparer', pages: null, test: null, palette: null, question: false, envoi: null,
  tiroir: null, couches: 3, avance: 1000, lecture: false, vitesse: '× 10', trajets: true, imageDessous: false,
  message: '« montagnes.jpg » est tracée en hachures. Glissez une image sur la feuille pour l’ajouter.', msgStylo: '', sceneRepliee: false, panneauReplie: false, caches: [], verrous: ['cadre'],
}
type Ctx = { e: EtatAtelier; maj: (p: Partial<EtatAtelier>) => void; choisir: (id: string | null, plus?: boolean) => void }
export const AtelierCtx = createContext<Ctx>(null as unknown as Ctx)
export const useAtelier = () => useContext(AtelierCtx)

export function Atelier() {
  const { mode } = useDensite()
  const [e, setE] = useState(DEPART)
  const maj = (p: Partial<EtatAtelier>) => setE((x) => ({ ...x, ...p }))
  const choisir = (id: string | null, plus = false) =>
    setE((x) => {
      if (!id) return { ...x, choix: [], outil: 'selection' }
      const ajoute = plus || x.plusieursAuDoigt
      const choix = ajoute ? (x.choix.includes(id) ? x.choix.filter((c) => c !== id) : [...x.choix, id]) : [id]
      return { ...x, choix, outil: 'selection', tiroir: mode === 'telephone' && x.tiroir === 'scene' ? null : x.tiroir }
    })
  // la lecture de l'aperçu : le curseur avance, stylo après stylo ; mouvement réduit : tout de suite à la fin
  useEffect(() => {
    if (!e.lecture) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { maj({ avance: 1000, couches: 3, lecture: false }); return }
    let id = 0, avant = performance.now()
    const pas = (t: number) => {
      const k = parseInt(e.vitesse.replace('× ', ''), 10) || 10
      const dt = Math.max(0, t - avant) // lu avant la mise à jour : le calcul de setE vient plus tard
      avant = t
      setE((x) => {
        let avance = x.avance + (dt * k) / 12, couches = x.couches
        if (avance >= 1000) { if (couches >= 3) return { ...x, avance: 1000, lecture: false }; couches++; avance = 0 }
        return { ...x, avance, couches }
      })
      id = requestAnimationFrame(pas)
    }
    id = requestAnimationFrame(pas)
    return () => cancelAnimationFrame(id)
  }, [e.lecture, e.vitesse])

  const ctx = { e, maj, choisir }
  return (
    <AtelierCtx.Provider value={ctx}>
      <div className={`atelier ${mode}`}>
        <BarreHaut />
        <p className="msg-dessin" role="status">{e.message}</p>
        {mode === 'large' && <ZonesLarges />}
        {mode === 'pliant' && <ZonesPliant />}
        {mode === 'telephone' && (
          <>
            <div className="zones telephone">
              <Centre />
              {e.pages && <Pages />}
            </div>
            <div className="actions-bas">
              <Bouton icone="scene" className="flex-1" onClick={() => maj({ tiroir: 'scene' })}>Scène</Bouton>
              <Bouton icone="panneau" className="flex-1" onClick={() => maj({ tiroir: 'panneau' })}>{titrePanneau(e)}</Bouton>
            </div>
            {e.tiroir === 'scene' && <Tiroir cote="bas" titre="Scène" fermer={() => maj({ tiroir: null })}><Scene /></Tiroir>}
            {e.tiroir === 'panneau' && <Tiroir cote="bas" titre={titrePanneau(e)} fermer={() => maj({ tiroir: null })} pied={<PiedPanneau />}><PanneauCorps /></Tiroir>}
          </>
        )}
        <Fenetres />
      </div>
    </AtelierCtx.Provider>
  )
}

/** Pliant ouvert : la feuille et le panneau côte à côte (poignée entre les deux), la scène en tiroir. */
function ZonesPliant() {
  const { e, maj } = useAtelier()
  const [l, setL] = useState(340)
  const tirer = (ev: React.PointerEvent) => {
    const x0 = ev.clientX, v0 = l
    const bouger = (m: PointerEvent) => setL(Math.max(280, Math.min(460, v0 - (m.clientX - x0))))
    const fin = () => { removeEventListener('pointermove', bouger); removeEventListener('pointerup', fin) }
    addEventListener('pointermove', bouger)
    addEventListener('pointerup', fin)
  }
  return (
    <div className="zones pliant" style={{ ['--l-panneau' as string]: l + 'px' }}>
      <Centre />
      <div className="poignee" role="separator" aria-orientation="vertical" aria-label="Largeur du panneau des réglages" aria-valuenow={l} tabIndex={0} onPointerDown={tirer} />
      <Panneau />
      {e.tiroir === 'scene' && <Tiroir cote="gauche" titre="Scène" fermer={() => maj({ tiroir: null })}><Scene /></Tiroir>}
      {e.pages && <Pages />}
    </div>
  )
}

/** Ordinateur et tablette : trois zones, deux poignées qu'on tire pour régler les largeurs. */
function ZonesLarges() {
  const { e } = useAtelier()
  const { tactile } = useDensite()
  const zones = useRef<HTMLDivElement>(null)
  const [l, setL] = useState({ scene: tactile ? 330 : 300, panneau: tactile ? 330 : 340 })
  const tirer = (quoi: 'scene' | 'panneau') => (ev: React.PointerEvent) => {
    const x0 = ev.clientX, v0 = l[quoi]
    const bouger = (m: PointerEvent) => setL((p) => ({ ...p, [quoi]: Math.max(220, Math.min(460, v0 + (quoi === 'scene' ? 1 : -1) * (m.clientX - x0))) }))
    const fin = () => { removeEventListener('pointermove', bouger); removeEventListener('pointerup', fin) }
    addEventListener('pointermove', bouger)
    addEventListener('pointerup', fin)
  }
  const scene = e.sceneRepliee ? 64 : l.scene, panneau = e.panneauReplie ? 64 : l.panneau
  return (
    <div className="zones large" ref={zones} style={{ ['--l-scene' as string]: scene + 'px', ['--l-panneau' as string]: panneau + 'px' }}>
      <Scene />
      <div className="poignee" role="separator" aria-orientation="vertical" aria-label="Largeur de la scène" aria-valuenow={scene} tabIndex={0} onPointerDown={tirer('scene')} />
      <Centre />
      <div className="poignee" role="separator" aria-orientation="vertical" aria-label="Largeur du panneau des réglages" aria-valuenow={panneau} tabIndex={0} onPointerDown={tirer('panneau')} />
      <Panneau />
      {e.pages && <div className="pages-place" style={{ left: scene + 8 }}><Pages /></div>}
    </div>
  )
}

/* ---------- La barre des outils du haut ---------- */
function BarreHaut() {
  const { e, maj } = useAtelier()
  const { mode } = useDensite()
  const rien = e.choix.length === 0
  return (
    <div className="outils-haut" role="toolbar" aria-label="Outils de l’atelier">
      {mode === 'pliant' && <Bouton icone="scene" taille="lg" onClick={() => maj({ tiroir: 'scene' })}>Scène</Bouton>}
      <GlassMenu>
        <GlassMenuTrigger className="!h-12 border-black/12 bg-white text-[#131820] dark:border-white/15 dark:bg-[#1c283b] dark:text-[#e9eef6]">
          <Icone nom="projet" />
          Carte de vœux
          <span className="modifie">modifié</span>
          <Icone nom="chevron-b" />
        </GlassMenuTrigger>
        <GlassMenuContent className="min-w-72">
          <GlassMenuItem onClick={() => maj({ question: true })}><Icone nom="nouveau" />Nouveau</GlassMenuItem>
          <GlassMenuItem><Icone nom="projet" />Ouvrir…</GlassMenuItem>
          <GlassMenuGroup>
            <GlassMenuLabel>Récents</GlassMenuLabel>
            <GlassMenuItem><Icone nom="fichier" />Étiquettes confitures.pfstylo</GlassMenuItem>
            <GlassMenuItem><Icone nom="fichier" />Plan du jardin.pfstylo</GlassMenuItem>
          </GlassMenuGroup>
          <GlassMenuSeparator />
          <GlassMenuItem><Icone nom="enregistrer" />Enregistrer</GlassMenuItem>
          <GlassMenuItem><Icone nom="enregistrer" />Enregistrer sous…</GlassMenuItem>
          <GlassMenuSeparator />
          <GlassMenuItem><Icone nom="exporter" />Exporter ce plateau à tracer…</GlassMenuItem>
          <GlassMenuItem><Icone nom="exporter" />Exporter tous les plateaux…</GlassMenuItem>
        </GlassMenuContent>
      </GlassMenu>
      <GlassButtonGroup aria-label="Annuler, rétablir" size="lg" className="border border-black/12 bg-white text-[#131820] dark:border-white/15 dark:bg-[#1c283b] dark:text-[#e9eef6]">
        <GlassButtonGroupItem title="Cmd/Ctrl + Z" onClick={() => maj({ message: 'Annulé : la police de « Bonne année ».' })}><Icone nom="annuler" />Annuler</GlassButtonGroupItem>
        <GlassButtonGroupSeparator />
        <GlassButtonGroupItem title="Maj + Cmd/Ctrl + Z" disabled><Icone nom="retablir" />Rétablir</GlassButtonGroupItem>
      </GlassButtonGroup>
      <span className="separateur" aria-hidden="true" />
      <GlassMenu>
        <GlassButtonGroup aria-label="Ajouter" size="lg" className={VERRE_ACCENT}>
          <GlassMenuTrigger asChild>
            <GlassButtonGroupItem><Icone nom="ajouter" />Ajouter<Icone nom="chevron-b" /></GlassButtonGroupItem>
          </GlassMenuTrigger>
        </GlassButtonGroup>
        <GlassMenuContent className="min-w-72">
          <GlassMenuItem><Icone nom="image" />Image (PNG, JPEG, SVG)…</GlassMenuItem>
          <GlassMenuItem onClick={() => maj({ message: 'Texte ajouté au centre de la feuille.' })}><Icone nom="texte" />Texte</GlassMenuItem>
          <GlassMenuItem onClick={() => maj({ palette: 'formes' })}><Icone nom="forme" />Forme…</GlassMenuItem>
          <GlassMenuItem onClick={() => maj({ palette: 'icones' })}><Icone nom="etoile" />Icône…</GlassMenuItem>
          <GlassMenuItem><Icone nom="cube" />Modèle 3D (STL, 3MF)…</GlassMenuItem>
        </GlassMenuContent>
      </GlassMenu>
      <GlassButtonGroup aria-label="L’objet choisi" size="lg" disabled={rien} className="border border-black/12 bg-white text-[#131820] dark:border-white/15 dark:bg-[#1c283b] dark:text-[#e9eef6]">
        <GlassButtonGroupItem title="Cmd/Ctrl + D"><Icone nom="dupliquer" />Dupliquer</GlassButtonGroupItem>
        <GlassButtonGroupItem title="Suppr"><Icone nom="supprimer" />Supprimer</GlassButtonGroupItem>
        <GlassButtonGroupItem><Icone nom="centrer" />Centrer</GlassButtonGroupItem>
      </GlassButtonGroup>
      <span className="pousse" />
      <Bouton icone="reglages" taille="lg" onClick={() => maj({ pages: e.pages ? null : 'vitesses' })}>Réglages</Bouton>
    </div>
  )
}

/* ---------- La scène : plateaux, puis leurs objets ---------- */
function MenuLigne({ nom, plateau, autres }: { nom: string; plateau?: boolean; autres?: string[] }) {
  return (
    <GlassMenu>
      <GlassMenuTrigger asChild>
        <button type="button" className="mini-bouton" aria-label={`Plus d’actions sur ${nom}`} title={`Plus d’actions sur ${nom}`}><Icone nom="menu" taille={18} /></button>
      </GlassMenuTrigger>
      <GlassMenuContent align="end" className="min-w-64">
        <GlassMenuItem><Icone nom="renommer" />Renommer…</GlassMenuItem>
        <GlassMenuItem><Icone nom="dupliquer" />Dupliquer</GlassMenuItem>
        <GlassMenuItem><Icone nom="monter" />Monter</GlassMenuItem>
        <GlassMenuItem><Icone nom="descendre" />Descendre</GlassMenuItem>
        <GlassMenuItem><Icone nom="supprimer" />Supprimer</GlassMenuItem>
        {!plateau && autres?.map((a) => <GlassMenuItem key={a}><Icone nom="plateau" />Déplacer vers « {a} »</GlassMenuItem>)}
        {!plateau && <GlassMenuItem><Icone nom="ajouter" />Déplacer vers un nouveau plateau</GlassMenuItem>}
      </GlassMenuContent>
    </GlassMenu>
  )
}

export function Scene() {
  const { e, maj, choisir } = useAtelier()
  const { mode, tactile } = useDensite()
  const replie = e.sceneRepliee && mode === 'large'
  return (
    <aside className="panneau-col scene" aria-label="La scène : plateaux et objets">
      {mode === 'large' && (
        <div className="panneau-tete">
          {!replie && <h2>Scène</h2>}
          <MiniBouton icone={replie ? 'chevron-d' : 'chevron-g'} nom={replie ? 'Déplier la scène' : 'Replier la scène'} onClick={() => maj({ sceneRepliee: !replie })} />
        </div>
      )}
      {!replie && (
        <div className="panneau-corps">
          {tactile && (
            <Interrupteur nom="Choisir plusieurs" aide="Chaque objet touché s’ajoute au choix (au clavier : Maj + clic)." actif={e.plusieursAuDoigt} onChange={(v) => maj({ plusieursAuDoigt: v })} />
          )}
          <div className="arbre" role="tree" aria-label="Plateaux et objets">
            {PLATEAUX.map((p, i) => (
              <div key={p.nom} className="arbre" role="group">
                <div className="noeud plateau-n" role="treeitem" aria-selected={e.plateau === i && e.choix.length === 0} aria-expanded={e.plateau === i}>
                  <Icone nom="plateau" taille={18} />
                  <button type="button" className="nom" onClick={() => maj({ plateau: i, choix: [] })}>{`${i + 1}. ${p.nom}`}</button>
                  <span className="compte">{p.objets.length}</span>
                  <MenuLigne nom={p.nom} plateau />
                </div>
                {e.plateau === i && p.objets.map((o) => {
                  const encres = [...new Set([o.stylo])]
                  const cache = e.caches.includes(o.id), verrou = e.verrous.includes(o.id)
                  return (
                    <div key={o.id} className="noeud objet-n" role="treeitem" aria-selected={e.choix.includes(o.id)}>
                      <Icone nom={o.icone} taille={18} />
                      <button type="button" className="nom" onClick={(ev) => choisir(o.id, ev.shiftKey)}>{o.nom}</button>
                      <span className="encres" aria-label={`Stylo ${encres.join(', ')}`}>{encres.map((s) => <i key={s} style={{ background: STYLOS[s - 1].couleur }} />)}</span>
                      <MiniBouton icone={cache ? 'apercu' : 'oeil'} nom={cache ? `Montrer ${o.nom}` : `Cacher ${o.nom}`} presse={cache}
                        onClick={() => maj({ caches: cache ? e.caches.filter((c) => c !== o.id) : [...e.caches, o.id] })} />
                      <MiniBouton icone={verrou ? 'cadenas' : 'cadenas-ouvert'} nom={verrou ? `Déverrouiller ${o.nom}` : `Verrouiller ${o.nom}`} presse={verrou}
                        onClick={() => maj({ verrous: verrou ? e.verrous.filter((c) => c !== o.id) : [...e.verrous, o.id] })} />
                      <MenuLigne nom={o.nom} autres={PLATEAUX.filter((_, k) => k !== i).map((q) => q.nom)} />
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
          <p className="muet">Rien d’autre : « Ajouter », ou glissez un fichier PNG, JPEG ou SVG sur la feuille.</p>
          <div className="ligne"><Bouton icone="ajouter">Ajouter un plateau</Bouton></div>
        </div>
      )}
    </aside>
  )
}

/* ---------- Le centre : Préparer | Aperçu, la feuille, la bande des plateaux ---------- */
function Centre() {
  const { e, maj, choisir } = useAtelier()
  const { mode, tactile } = useDensite()
  const etroit = mode !== 'large'
  const apercu = e.vue === 'apercu'
  const taille = tactile ? 'lg' : 'md'
  return (
    <section className={`centre ${apercu ? 'apercu' : 'preparer'}`} aria-label="La feuille">
      <div className="toile" data-theme="dark">
        <div className="flottant coin-hg">
          <Bascule nom="Vue" options={[['preparer', 'Préparer'], ['apercu', 'Aperçu']]} icones={{ preparer: 'preparer', apercu: 'apercu' }} valeur={e.vue}
            onChange={(v) => maj({ vue: v, lecture: false })} />
        </div>
        <div className={`flottant ${mode === 'telephone' ? 'coin-bd' : 'coin-hd'}`}>
          <GlassButtonGroup aria-label="Zoom" size={taille} material="clear">
            <GlassButtonGroupItem aria-label="Zoom arrière"><span aria-hidden="true" className="glyphe">−</span></GlassButtonGroupItem>
            <GlassButtonGroupItem aria-label="Zoom avant"><span aria-hidden="true" className="glyphe">+</span></GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem><Icone nom="centrer" />Ajuster</GlassButtonGroupItem>
          </GlassButtonGroup>
        </div>
        {!apercu && (
          <div className="flottant coin-g">
            <GlassTabs aria-label="Outils" orientation="vertical" size={etroit ? 'md' : taille} value={e.outil} highlightClassName="bg-[#9e3508]"
              onValueChange={(v) => maj({ outil: v, choix: v === 'selection' ? e.choix : [], tiroir: mode === 'telephone' && v !== 'selection' ? 'panneau' : e.tiroir })}
              options={OUTILS.map((o) => ({ value: o.id, label: o.nom, icon: <Icone nom={o.id} /> }))} />
          </div>
        )}
        {apercu && (
          <details className="flottant coin-g legende" open={!etroit}>
            <summary>Légende</summary>
            <ul>
              {STYLOS.map((s) => <li key={s.n}><i className="encre" style={{ background: s.couleur, width: 18, height: 18, borderRadius: 6 }} />{`${s.n}. ${s.nom} · ${[2410, 1630, 980][s.n - 1].toLocaleString('fr-FR')} mm`}</li>)}
            </ul>
            <div className="grid gap-2">
              <Interrupteur nom="Trajets stylo levé" actif={e.trajets} onChange={(v) => maj({ trajets: v })} />
              <Interrupteur nom="Image dessous" actif={e.imageDessous} onChange={(v) => maj({ imageDessous: v })} />
            </div>
          </details>
        )}
        {apercu && (
          <div className="flottant coin-d">
            <GlassTabs aria-label="Stylos montrés, dans l’ordre du tracé" orientation="vertical" size={taille} value={String(e.couches)} highlightClassName="bg-[#9e3508]"
              onValueChange={(v) => maj({ couches: Number(v), avance: 1000, lecture: false })}
              options={[3, 2, 1].map((n) => ({ value: String(n), label: ['1 seul', '1 et 2', 'Tous'][n - 1], icon: <i className="block size-3.5 rounded" style={{ background: STYLOS[n - 1].couleur, boxShadow: '0 0 0 1.5px #fff' }} /> }))} />
          </div>
        )}
        <div className="feuille-cadre">
          <Feuille plateau={e.plateau} vue={e.vue} choix={e.choix} couches={e.couches} avance={e.avance} trajets={e.trajets} imageDessous={e.imageDessous}
            onChoisir={apercu ? undefined : (id, plus) => choisir(id, plus)} />
          {!apercu && <div className="hors-zone">Hors d’atteinte du stylo</div>}
          {!apercu && e.outil === 'remplir' && <p className="avis-outil" role="status">Cliquez dans une zone fermée pour la remplir.</p>}
        </div>
      </div>
      {apercu ? (
        <div className="lecture">
          <Bouton icone={e.lecture ? 'pause' : 'lire'} taille="lg" onClick={() => maj({ lecture: !e.lecture, ...(e.avance >= 1000 && e.couches === 3 && !e.lecture ? { avance: 0, couches: 1 } : {}) })}>
            {e.lecture ? 'Pause' : 'Lire'}
          </Bouton>
          <div className="min-w-0 flex-1">
            <RangeSlider label="Avancement dans le stylo" value={Math.round(e.avance)} onChange={(v) => maj({ avance: v, lecture: false })} min={0} max={1000} color="#f47a33" startIcon="none" endIcon="none" />
          </div>
          {!etroit && <GlassSelect label={<span className="sr-only">Vitesse de lecture</span>} options={['× 1', '× 5', '× 10', '× 20', '× 50'].map((v) => ({ value: v, label: v }))} value={e.vitesse} onValueChange={(v) => v && maj({ vitesse: v })} className="!w-28" />}
          <span className="temps">{`Stylo ${e.couches} / 3 · ${STYLOS[e.couches - 1].nom}`}<br />{`${Math.round((e.avance / 1000) * 3)} min sur 3 min`}</span>
        </div>
      ) : (
        <div className="plateaux" role="list" aria-label="Plateaux" data-theme="dark">
          {PLATEAUX.map((p, i) => (
            <button key={p.nom} type="button" role="listitem" className="plateau-carte" aria-current={e.plateau === i} onClick={() => maj({ plateau: i, choix: [] })}>
              <span className="vignette"><Feuille plateau={i} mini /></span>
              <span><b>{`${i + 1}. ${p.nom}`}</b><span>{p.duree}</span></span>
            </button>
          ))}
          <Bouton sombre icone="ajouter" seule="Ajouter un plateau" />
        </div>
      )}
    </section>
  )
}

/* ---------- Un tiroir qu'on tire au doigt : il suit le doigt, puis revient ou se ferme, avec un rebond ---------- */
export function Tiroir({ cote, titre, fermer, children, pied }: { cote: 'bas' | 'gauche'; titre: string; fermer: () => void; children: ReactNode; pied?: ReactNode }) {
  const [d, setD] = useState<number | null>(null) // décalage pendant que le doigt tire
  const [entre, setEntre] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  // le verre du tiroir suit son glissement (sinon il garderait l'image de ce qu'il y avait là avant)
  useEffect(() => { const id = requestAnimationFrame(() => { setEntre(true); if (ref.current) followGlass(ref.current) }); return () => cancelAnimationFrame(id) }, [])
  useEffect(() => { if (d === null && ref.current) followGlass(ref.current) }, [d])
  // Échap (et la touche Retour d'Android, que l'app enverra comme Échap) ferme le tiroir
  useEffect(() => {
    const echap = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { setEntre(false); setTimeout(fermer, 380) } }
    addEventListener('keydown', echap)
    return () => removeEventListener('keydown', echap)
  }, [])
  // au repos, chaque verre du tiroir reprend l'image de ce qu'il a derrière lui
  const repos = () => { for (const h of ref.current?.querySelectorAll('[data-glass-host]') || []) h.dispatchEvent(new Event('glass-measure')) }
  const tirer = (ev: React.PointerEvent) => {
    const el = ev.currentTarget as HTMLElement
    const debut = cote === 'bas' ? ev.clientY : ev.clientX
    const taille = (cote === 'bas' ? ref.current?.offsetHeight : ref.current?.offsetWidth) || 400
    el.setPointerCapture(ev.pointerId)
    const bouger = (m: PointerEvent) => {
      const v = ((cote === 'bas' ? m.clientY : m.clientX) - debut) * (cote === 'bas' ? 1 : -1)
      setD(v > 0 ? v : v / 4) // vers l'intérieur : résiste, comme un élastique
    }
    const fin = (m: PointerEvent) => {
      const v = ((cote === 'bas' ? m.clientY : m.clientX) - debut) * (cote === 'bas' ? 1 : -1)
      el.removeEventListener('pointermove', bouger as EventListener)
      el.removeEventListener('pointerup', fin as EventListener)
      setD(null)
      if (v > taille * 0.3) { setEntre(false); setTimeout(fermer, 380) }
    }
    el.addEventListener('pointermove', bouger as EventListener)
    el.addEventListener('pointerup', fin as EventListener)
  }
  const hors = cote === 'bas' ? 'translateY(105%)' : 'translateX(-105%)'
  const transform = !entre ? hors : d !== null ? (cote === 'bas' ? `translateY(${d}px)` : `translateX(${-d}px)`) : 'none'
  return (
    <>
      <div className="voile" onClick={() => { setEntre(false); setTimeout(fermer, 380) }} />
      <div ref={ref} className={`tiroir ${cote} ${d !== null ? 'tire' : ''}`} style={{ transform }} role="dialog" aria-label={titre} onTransitionEnd={(ev) => { if (ev.target === ref.current) setTimeout(repos, 60) }}>
        <div onPointerDown={tirer} className="tiroir-prise">
          {cote === 'bas' && <div className="prise" aria-hidden="true" />}
          <div className="panneau-tete">
            <h2>{titre}</h2>
            <MiniBouton icone="fermer" nom={`Fermer : ${titre}`} onClick={() => { setEntre(false); setTimeout(fermer, 380) }} />
          </div>
        </div>
        <div className="defile tiroir-corps">{children}</div>
        {pied}
      </div>
    </>
  )
}

export { Panneau }
