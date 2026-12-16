// Le panneau de droite : réglages du plateau (rien de choisi), de l'objet choisi, de l'outil, ou de plusieurs objets ;
// et son pied (estimation, Aperçu, Envoyer ▾, Avant d'envoyer). Les champs et leurs valeurs sont ceux de la vraie interface.
import { useState } from 'react'

import { GlassButtonGroup, GlassButtonGroupItem } from './components/liquid-glass'
import { RangeSlider } from './components/liquid-glass/controls/RangeSlider'
import { GlassMenu, GlassMenuContent, GlassMenuGroup, GlassMenuItem, GlassMenuLabel, GlassMenuSeparator, GlassMenuTrigger } from './components/liquid-glass/glass-menu'
import { useAtelier, type EtatAtelier } from './atelier'
import { MODES, OUTILS_DETAIL, PLATEAUX, STYLOS, T, TYPES_STYLO } from './donnees'
import { Icone } from './icones'
import { Bascule, Bouton, Champ, Choix, Interrupteur, MiniBouton, useDensite, VERRE_ACCENT, VERRE_PANNEAU } from './ui'

const TYPES: Record<string, string> = { texte: 'Texte', forme: 'Forme', icone: 'Icône', image: 'Image', svg: 'Dessin SVG' }
const objetsDe = (e: EtatAtelier) => PLATEAUX[e.plateau].objets
export function titrePanneau(e: EtatAtelier) {
  if (e.outil !== 'selection') return 'Outil'
  if (e.choix.length > 1) return `${e.choix.length} objets choisis`
  const o = objetsDe(e).find((x) => x.id === e.choix[0])
  return o ? TYPES[o.type] : `${e.plateau + 1}. ${PLATEAUX[e.plateau].nom}`
}
const nomStylo = (n: number) => `${n}. ${STYLOS[n - 1].nom}`
const STYLOS_NOMS = STYLOS.map((s) => nomStylo(s.n))

export function Panneau() {
  const { e, maj } = useAtelier()
  const { mode } = useDensite()
  const replie = e.panneauReplie && mode === 'large'
  return (
    <aside className="panneau-col" aria-label="Réglages du plateau ou de l’objet choisi">
      <div className="panneau-tete">
        {mode === 'large' && <MiniBouton icone={replie ? 'chevron-g' : 'chevron-d'} nom={replie ? 'Déplier le panneau' : 'Replier le panneau'} onClick={() => maj({ panneauReplie: !replie })} />}
        {!replie && <h2>{titrePanneau(e)}</h2>}
      </div>
      {!replie && <div className="panneau-corps"><PanneauCorps /></div>}
      {!replie ? <PiedPanneau /> : <div />}
    </aside>
  )
}

export function PanneauCorps() {
  const { e } = useAtelier()
  if (e.outil !== 'selection') return <PanneauOutil key={e.outil} />
  if (e.choix.length > 1) return <PanneauPlusieurs />
  if (e.choix.length === 1) return <PanneauObjet key={e.choix[0]} />
  return <PanneauPlateau />
}

function PanneauPlateau() {
  const { e, maj } = useAtelier()
  const [sens, setSens] = useState<'portrait' | 'paysage'>('portrait')
  const [allure, setAllure] = useState<'soigne' | 'normal' | 'rapide'>('normal')
  const [ranger, setRanger] = useState(false)
  const svg = e.plateau === 0
  return (
    <>
      <div className="groupe">
        <h3>Feuille</h3>
        <Bascule nom="Sens" options={[['portrait', 'Portrait'], ['paysage', 'Paysage']]} valeur={sens} onChange={setSens} className="w-full [&>*]:flex-1" />
        <p className="muet">A5, toujours posée en hauteur sur la base. « Paysage » tourne le dessin.</p>
      </div>
      <div className="groupe">
        <h3>Stylos du plateau</h3>
        <p className="muet">Tracés dans cet ordre. Chaque couleur d’un dessin SVG va à un stylo.</p>
        {svg && <>
          <p className="muet">Couleurs des dessins SVG, et le stylo de chacune :</p>
          {[['#1b1b1f', 1], ['#2f8f4e', 1]].map(([c, n]) => (
            <div key={c} className="correspondance">
              <i className="encre" style={{ background: c as string, width: 28, height: 28 }} aria-hidden="true" />
              <Icone nom="chevron-d" />
              <Choix nom={`Stylo pour la couleur ${String(c).slice(1).toUpperCase()}`} cache options={STYLOS_NOMS} valeur={nomStylo(n as number)} />
            </div>
          ))}
        </>}
        {STYLOS.map((s) => (
          <div key={s.n} className="stylo-carte">
            <div className="haut">
              <input type="color" className="encre" defaultValue={s.couleur} aria-label={`Couleur du stylo ${s.n}`} />
              <span className="numero-stylo">{s.n}.</span>
              <input className="champ-nom" defaultValue={s.nom} aria-label={`Nom du stylo ${s.n}`} />
              <Bouton icone="supprimer" taille="md" aria-label={`Retirer le stylo ${s.n} : ${s.nom}`}>Retirer</Bouton>
            </div>
            <div className="haut">
              <div className="min-w-0 flex-1"><Choix nom={`Type du stylo ${s.n}`} cache options={TYPES_STYLO} valeur={s.type} /></div>
              <MiniBouton icone="monter" nom={`Monter le stylo ${s.n}`} />
              <MiniBouton icone="descendre" nom={`Descendre le stylo ${s.n}`} />
            </div>
          </div>
        ))}
        <div className="ligne">
          <Bouton icone="trier">Du plus clair au plus foncé</Bouton>
          <Bouton icone="ajouter">Ajouter un stylo</Bouton>
        </div>
      </div>
      <div className="groupe">
        <h3>Tracé</h3>
        <Choix nom="Profil de tracé" options={['Normal', 'Lent']} valeur="Normal" />
        <span className="etiquette">Allure</span>
        <Bascule nom="Allure" options={[['soigne', 'Soigné'], ['normal', 'Normal'], ['rapide', 'Rapide']]} valeur={allure} onChange={setAllure} className="w-full [&>*]:flex-1" />
      </div>
      <div className="groupe">
        <div className="groupe-tete"><h3>Favoris</h3><Bouton icone="trier" aria-pressed={ranger} onClick={() => setRanger(!ranger)}>{ranger ? 'Fini' : 'Ranger'}</Bouton></div>
        {ranger ? (
          <ol className="m-0 grid gap-2 pl-0">
            {['Pression', 'Tracé'].map((f) => (
              <li key={f} className="liste-ligne"><b>{f}</b><span className="flex"><MiniBouton icone="monter" nom={`Monter : ${f}`} /><MiniBouton icone="descendre" nom={`Descendre : ${f}`} /></span></li>
            ))}
          </ol>
        ) : STYLOS.map((s) => (
          <div key={s.n} className="grid gap-2">
            <b className="flex items-center gap-2"><i className="encre" style={{ background: s.couleur, width: 20, height: 20, borderRadius: 6 }} />{nomStylo(s.n)}</b>
            <div className="grille2"><Champ nom="Pression (g)" valeur={String(s.pression)} /><Champ nom="Tracé (mm/s)" valeur={String(s.vitesse)} /></div>
          </div>
        ))}
      </div>
      <div className="groupe">
        <div className="ligne"><Bouton icone="reglages" onClick={() => maj({ pages: 'vitesses' })}>Tous les réglages…</Bouton></div>
      </div>
    </>
  )
}

function MenuObjet({ nom }: { nom: string }) {
  return (
    <GlassMenu>
      <GlassMenuTrigger asChild><button type="button" className="mini-bouton" aria-label={`Plus d’actions sur ${nom}`} title={`Plus d’actions sur ${nom}`}><Icone nom="menu" taille={18} /></button></GlassMenuTrigger>
      <GlassMenuContent align="end" className="min-w-56">
        <GlassMenuItem><Icone nom="renommer" />Renommer…</GlassMenuItem>
        <GlassMenuItem><Icone nom="dupliquer" />Dupliquer</GlassMenuItem>
        <GlassMenuItem><Icone nom="monter" />Monter</GlassMenuItem>
        <GlassMenuItem><Icone nom="descendre" />Descendre</GlassMenuItem>
        <GlassMenuItem><Icone nom="supprimer" />Supprimer</GlassMenuItem>
      </GlassMenuContent>
    </GlassMenu>
  )
}

function PanneauObjet() {
  const { e, choisir } = useAtelier()
  const o = objetsDe(e).find((x) => x.id === e.choix[0])!
  const [mode, setMode] = useState('Hachures')
  const [ton, setTon] = useState(50)
  const [voirImage, setVoirImage] = useState(false)
  const [police, setPolice] = useState(o.id === 'annee' ? 'Moderne' : 'Attachée')
  const fmt = (v: number) => String(Math.round(v * 10) / 10)
  return (
    <>
      <div className="objet-tete">
        <Icone nom={o.icone} />
        <h3>{o.nom}</h3>
        <MenuObjet nom={o.nom} />
      </div>
      <div className="grille3">
        <Champ nom="X (mm)" valeur={fmt(o.x)} /><Champ nom="Y (mm)" valeur={fmt(o.y)} /><Champ nom="Angle (°)" valeur={String(o.angle || 0)} />
      </div>
      <div className="grille-taille">
        {o.type !== 'texte' && <><Champ nom="Largeur (mm)" valeur={fmt(o.l)} /><Champ nom="Hauteur (mm)" valeur={fmt(o.h)} /></>}
        <div className="ligne tourner">
          <Bouton aria-label="Tourner de 90° à gauche">−90°</Bouton>
          <Bouton aria-label="Tourner de 90° à droite">+90°</Bouton>
        </div>
      </div>
      <div className="grille2">
        <Bouton icone="miroir-h" title="Retourner gauche ↔ droite">Miroir ↔</Bouton>
        <Bouton icone="miroir-v" title="Retourner haut ↕ bas">Miroir ↕</Bouton>
      </div>
      {o.type === 'svg'
        ? <p className="muet">Chaque couleur du dessin a son stylo : voir « Stylos du plateau », sans objet choisi.</p>
        : <Choix nom="Stylo" options={STYLOS_NOMS} valeur={nomStylo(o.stylo)} />}
      {o.type === 'texte' && <>
        <label className="champ"><span>Texte</span><textarea className="zone-texte" rows={3} spellCheck={false} defaultValue={o.id === 'verso' ? 'Que 2027 vous apporte\nde belles impressions !' : o.nom} /></label>
        <div className="champ">
          <span className="etiquette">Police</span>
          <GlassMenu>
            <GlassMenuTrigger className={`w-full !justify-between ${VERRE_PANNEAU}`}><span>{police}</span><Icone nom="chevron-b" /></GlassMenuTrigger>
            <GlassMenuContent className="min-w-80">
              <GlassMenuGroup>
                <GlassMenuLabel>Polices au trait, faites pour le stylo</GlassMenuLabel>
                {T.polices.map((p: any) => (
                  <GlassMenuItem key={p.id} onClick={() => setPolice(p.nom)} className="!h-auto !py-2">
                    <span className="police-ligne"><span className="police-apercu" aria-hidden="true" dangerouslySetInnerHTML={{ __html: p.svg }} /><span><b>{p.nom}</b><span className="muet block">{p.style}</span></span></span>
                  </GlassMenuItem>
                ))}
              </GlassMenuGroup>
              <GlassMenuSeparator />
              <GlassMenuGroup>
                <GlassMenuLabel>Polices de l’ordinateur</GlassMenuLabel>
                {['Avenir Next', 'Georgia', 'Helvetica Neue', 'Verdana'].map((f) => <GlassMenuItem key={f} onClick={() => setPolice(f)}><span style={{ fontFamily: f }}>{f}</span></GlassMenuItem>)}
              </GlassMenuGroup>
            </GlassMenuContent>
          </GlassMenu>
        </div>
        <div className="grille2"><Champ nom="Hauteur des lettres (mm)" valeur={o.id === 'bonne' ? '12' : o.id === 'annee' ? '11' : '7'} /><Champ nom="Interligne" valeur="1.6" /></div>
        <Choix nom="Alignement" options={['À gauche', 'Au centre', 'À droite']} valeur="Au centre" />
      </>}
      {o.type === 'image' && <>
        <span className="etiquette">Tracer l’image par</span>
        <div className="modes" role="group" aria-label="Façon de tracer l’image">
          {MODES.map((m, i) => (
            <button key={m} type="button" className="mode" aria-pressed={mode === m} onClick={() => setMode(m)}>
              <ImageMode i={i} />{m}
            </button>
          ))}
        </div>
        <RangeSlider label="Ton : plus clair, plus foncé" value={ton} onChange={setTon} min={0} max={100} color="#e8631a" startIcon="sun" endIcon="moon" />
        <div className="grille2"><Champ nom="Écart des lignes (mm)" valeur="1.2" /><Champ nom="Angle des lignes (°)" valeur="45" /></div>
        {mode === 'Hachures croisées' && <Champ nom="Directions" valeur="4" />}
        <Interrupteur nom="Voir l’image sous les traits" actif={voirImage} onChange={setVoirImage} />
      </>}
      {o.type === 'forme' && <>
        <Choix nom="Dessin" options={['Classique', 'Double trait']} valeur="Classique" />
        <Choix nom="Remplissage" options={['Aucun', 'Hachures', 'Concentrique']} valeur={o.id === 'soleil' ? 'Concentrique' : 'Aucun'} />
      </>}
      {(o.type === 'icone' || o.type === 'svg') && <>
        <Choix nom="Remplissage" options={['Aucun', 'Hachures', 'Concentrique']} valeur="Aucun" />
        <p className="muet">Remplit les formes fermées du dessin.</p>
      </>}
      <div className="ligne"><Bouton accent icone="selection" onClick={() => choisir(null)}>Terminé</Bouton></div>
    </>
  )
}

// les petites images des façons de tracer : un rond dessiné de la façon dite (traits simples, sans motif à points serré)
function ImageMode({ i }: { i: number }) {
  const lignes = (pas: number, angle: number) => <g transform={`rotate(${angle} 20 20)`} clipPath="url(#rond-mode)">{Array.from({ length: Math.ceil(44 / pas) }, (_, k) => <path key={k} d={`M-2 ${k * pas - 2}H42`} />)}</g>
  const contenu = [
    <circle cx="20" cy="20" r="14" />,
    <><circle cx="20" cy="20" r="14" /><circle cx="20" cy="20" r="10" /></>,
    lignes(4, 45),
    <><circle cx="20" cy="20" r="14" />{lignes(5, 45)}</>,
    <>{[14, 10.5, 7, 3.5].map((r) => <circle key={r} cx="20" cy="20" r={r} />)}</>,
    <>{lignes(5, 45)}{lignes(5, -45)}</>,
    <path d="M6 14q3.5-4 7 0t7 0 7 0 7 0M6 20q3.5-4 7 0t7 0 7 0 7 0M6 26q3.5-4 7 0t7 0 7 0 7 0" />,
    <path d="M20 20m0-2a2 2 0 1 1-2 2 4 4 0 0 1 4-4 6 6 0 0 1 6 6 8 8 0 0 1-8 8 10 10 0 0 1-10-10 12 12 0 0 1 12-12" />,
    <path d="M7 28C10 8 16 30 20 16s9 14 13-6" />,
    <>{[[13, 14, 2.2], [24, 12, 1.6], [18, 22, 2.6], [28, 24, 1.8], [12, 27, 1.4], [22, 30, 1.2]].map(([x, y, r]) => <circle key={x + '' + y} cx={x} cy={y} r={r} />)}</>,
    <><path d="M8 24c4-8 10-10 14-6s8 2 10-4" /><path d="M8 30c4-8 10-10 14-6s8 2 10-4" /><path d="M8 18c4-8 10-10 14-6s8 2 10-4" /></>,
    <><circle cx="15" cy="17" r="8" stroke="#e8631a" /><circle cx="25" cy="17" r="8" stroke="#1f4fa8" /><circle cx="20" cy="25" r="8" stroke="#2f8f4e" /></>,
    <><circle cx="15" cy="17" r="8" stroke="#00a3c4" /><circle cx="25" cy="17" r="8" stroke="#c4007a" /><circle cx="20" cy="25" r="8" stroke="#d4b800" /></>,
  ][i]
  return (
    <svg viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <defs><clipPath id="rond-mode"><circle cx="20" cy="20" r="14" /></clipPath></defs>
      {contenu}
    </svg>
  )
}

function PanneauOutil() {
  const { e, maj } = useAtelier()
  const d = OUTILS_DETAIL[e.outil]
  if (!d) return null
  return (
    <>
      <div className="objet-tete"><Icone nom={e.outil} /><h3>{d.nom}</h3></div>
      <p className="muet">{d.aide}</p>
      <Choix nom="Stylo" options={STYLOS_NOMS} valeur={nomStylo(1)} />
      {d.reglages.map((r) => (
        <div key={r.nom} className="grid gap-1">
          {r.choix ? <Choix nom={r.nom} options={r.choix} valeur={r.valeur} /> : <Champ nom={`${r.nom}${r.unite ? ` (${r.unite})` : ''}`} valeur={r.valeur} />}
          {r.aide && <p className="muet">{r.aide}</p>}
        </div>
      ))}
      <div className="ligne"><Bouton accent icone="selection" onClick={() => maj({ outil: 'selection' })}>Revenir à la sélection</Bouton></div>
    </>
  )
}

function PanneauPlusieurs() {
  const { e, choisir } = useAtelier()
  const { tactile } = useDensite()
  const t = tactile ? 'lg' : 'md'
  const groupe = (items: [string, string][]) => (
    <GlassButtonGroup aria-label="Aligner" size={t} className={`${VERRE_PANNEAU} w-full`}>
      {items.map(([ic, nom]) => <GlassButtonGroupItem key={nom} className="flex-1"><Icone nom={ic} />{nom}</GlassButtonGroupItem>)}
    </GlassButtonGroup>
  )
  return (
    <>
      <div className="objet-tete"><Icone nom="plusieurs" /><h3>{`${e.choix.length} objets choisis`}</h3></div>
      <span className="etiquette">Aligner</span>
      {groupe([['aligner-g', 'Gauche'], ['aligner-cx', 'Centre'], ['aligner-d', 'Droite']])}
      {groupe([['aligner-h', 'Haut'], ['aligner-cy', 'Milieu'], ['aligner-b', 'Bas']])}
      <span className="etiquette">Répartir (3 objets ou plus)</span>
      {groupe([['repartir-x', 'En largeur'], ['repartir-y', 'En hauteur']])}
      <div className="ligne"><Bouton icone="grouper">Grouper</Bouton><Bouton icone="degrouper">Dégrouper</Bouton></div>
      <div className="ligne"><Bouton accent icone="selection" onClick={() => choisir(null)}>Terminé</Bouton></div>
    </>
  )
}

export function PiedPanneau() {
  const { e, maj } = useAtelier()
  const [aide, setAide] = useState(false)
  return (
    <footer className="pied">
      <ul className="estimation" aria-label="Estimation du tracé">
        <li><b>{e.plateau === 0 ? '≈ 7 min : tracé 4 min 10 s, calages 1 min 50 s, origine et plateau 1 min 10 s' : '≈ 2 min : tracé 40 s, calages 1 min 10 s'}</b></li>
        <li className="muet">+ vos {e.plateau === 0 ? 2 : 0} changements de stylo</li>
        <li>Longueur : <b>{e.plateau === 0 ? '5 020 mm' : '1 140 mm'}</b> · Stylos : <b>{e.plateau === 0 ? 3 : 2}</b></li>
      </ul>
      <div className="pied-boutons">
        <Bouton icone="apercu" onClick={() => maj({ vue: 'apercu', tiroir: null })}>Aperçu</Bouton>
        <GlassMenu>
          <GlassButtonGroup aria-label="Envoyer" size={useDensite().tactile ? 'lg' : 'md'} className={`${VERRE_ACCENT} flex-1`}>
            <GlassMenuTrigger asChild>
              <GlassButtonGroupItem className="flex-1"><Icone nom="envoyer" />Envoyer<Icone nom="chevron-b" /></GlassButtonGroupItem>
            </GlassMenuTrigger>
          </GlassButtonGroup>
          <GlassMenuContent align="end" side="top" className="min-w-72">
            <GlassMenuItem onClick={() => maj({ envoi: 'plateau' })}><Icone nom="envoyer" />Envoyer ce plateau…</GlassMenuItem>
            <GlassMenuItem onClick={() => maj({ envoi: 'tous' })}><Icone nom="envoyer" />Envoyer tous les plateaux…</GlassMenuItem>
            <GlassMenuSeparator />
            <GlassMenuItem><Icone nom="exporter" />Exporter ce plateau…</GlassMenuItem>
            <GlassMenuItem><Icone nom="exporter" />Exporter tous les plateaux…</GlassMenuItem>
          </GlassMenuContent>
        </GlassMenu>
      </div>
      {e.msgStylo && (
        <div className="ligne">
          {e.msgStylo.includes('rien n’est lancé') ? <Bouton accent icone="lire">Tracer maintenant</Bouton> : <Bouton icone="lire">Tracer encore</Bouton>}
          <Bouton icone="envoyer" onClick={() => maj({ plateau: 1, msgStylo: '' })}>Tracer le plateau suivant</Bouton>
        </div>
      )}
      <details className="aide-envoi" open={aide} onToggle={(ev) => setAide((ev.target as HTMLDetailsElement).open)}>
        <summary>Avant d’envoyer</summary>
        <p className="muet">L’imprimante vous guide : stylo retiré au départ, porte ouverte pendant tout le tracé ; elle reconnaît le stylo à son poids avant de se caler.</p>
      </details>
      <p className="message ok" role="status">{e.msgStylo}</p>
    </footer>
  )
}
