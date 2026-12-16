// Les pages de réglages (façon PrusaSlicer), par-dessus la vue et le panneau : niveaux, recherche, familles et pages,
// profils, favoris ; Ma trousse et « Tester ce stylo » (choix du test, feuille de 6 essais, le numéro le plus beau).
import { useEffect, useRef, useState } from 'react'

import { RangeSlider } from './components/liquid-glass/controls/RangeSlider'
import { GlassSearch } from './components/liquid-glass/glass-search'
import { followGlass } from './components/liquid-glass'
import { useAtelier } from './atelier'
import { FAMILLES, LIMITES, PAGES, PLATEAUX, PROFILS_ORIGINE, STYLOS, TESTS, type Champ as ChampT, type Page } from './donnees'
import { Icone } from './icones'
import { Bascule, Bouton, Champ, Choix, Interrupteur, MiniBouton, useDensite } from './ui'

const NIVEAUX = { simple: 0, avance: 1, expert: 2 } as const
type Niveau = keyof typeof NIVEAUX
const POINTS: Record<Niveau, string> = { simple: '#2f9e57', avance: '#d6a21a', expert: '#d64545' }

export function Pages() {
  const { e, maj } = useAtelier()
  const { mode } = useDensite()
  const [niveau, setNiveau] = useState<Niveau>('expert')
  const [liste, setListe] = useState(true)
  const racine = useRef<HTMLElement>(null)
  useEffect(() => { if (racine.current) followGlass(racine.current) }, [liste, e.pages])
  const [message, setMessage] = useState('')
  const pages = PAGES.filter((p) => NIVEAUX[p.niveau] <= NIVEAUX[niveau])
  const page = PAGES.find((p) => p.id === e.pages) || PAGES[0]
  const ouvrir = (id: string) => { maj({ pages: id }); if (mode === 'telephone') setListe(false) }
  const items = PAGES.flatMap((p) => p.groupes.flatMap((g) => g.champs.map((c) => ({ value: p.id + '|' + c.nom, label: c.nom, description: `${p.famille} › ${p.nom} › ${c.nom}` }))))
  useEffect(() => {
    const echap = (ev: KeyboardEvent) => { if (ev.key === 'Escape') maj({ pages: null }) }
    addEventListener('keydown', echap)
    return () => removeEventListener('keydown', echap)
  }, [])
  const telephone = mode === 'telephone'
  return (
    <section className="pages" aria-labelledby="pages-titre" ref={racine}
      onAnimationEnd={() => setTimeout(() => { for (const h of racine.current?.querySelectorAll('[data-glass-host]') || []) h.dispatchEvent(new Event('glass-measure')) }, 60)}>
      <div className="pages-haut">
        <h2 id="pages-titre">{`Réglages de ${e.plateau + 1}. ${PLATEAUX[e.plateau].nom}`}</h2>
        <Bouton icone="fermer" title="Échap" onClick={() => maj({ pages: null })}>Fermer</Bouton>
        <div className="pages-outils">
          {telephone && !liste && <Bouton icone="chevron-g" onClick={() => setListe(true)}>Pages</Bouton>}
          <Bascule nom="Niveau des réglages" valeur={niveau} onChange={setNiveau}
            options={[['simple', 'Simple'], ['avance', 'Avancé'], ['expert', 'Expert']]} />
          <GlassSearch label="Chercher un réglage (Cmd ou Ctrl + F)" placeholder="Chercher un réglage" className="recherche-reglages" layersAfter={600000}
            layers={[{ value: 'reglages', label: 'Réglages', icon: <Icone nom="reglages" />, items }]}
            onAction={(item) => { ouvrir(item.value.split('|')[0]) }} />
        </div>
      </div>
      {message && <p className="message ok pages-message" role="status">{message} <button type="button" className="lien" onClick={() => setMessage('')}>Annuler</button></p>}
      <div className={`pages-corps ${telephone ? 'une-colonne' : ''}`}>
        {(!telephone || liste) && (
          <nav className="pages-liste" aria-label="Pages de réglages">
            {FAMILLES.map((f) => (
              <div key={f.nom} className="grid gap-0.5">
                <h3><Icone nom={f.icone} />{f.nom}</h3>
                {pages.filter((p) => p.famille === f.nom).map((p) => (
                  <button key={p.id} type="button" aria-current={p.id === page.id ? 'page' : undefined} onClick={() => ouvrir(p.id)}>
                    <Icone nom={p.icone} taille={18} />{p.nom}
                    {niveau === 'expert' && <span className="point-niveau ml-auto" style={{ background: POINTS[p.niveau] }} title={`Niveau ${p.niveau}`} aria-hidden="true" />}
                  </button>
                ))}
              </div>
            ))}
          </nav>
        )}
        {(!telephone || !liste) && <PageReglages page={page} niveau={niveau} dire={setMessage} />}
      </div>
    </section>
  )
}

function PageReglages({ page, niveau, dire }: { page: Page; niveau: Niveau; dire: (m: string) => void }) {
  const [favoris, setFavoris] = useState<string[]>(['Pression', 'Tracé'])
  const [allure, setAllure] = useState<'soigne' | 'normal' | 'rapide'>('normal')
  const [sens, setSens] = useState<'portrait' | 'paysage'>('portrait')
  const [cases, setCases] = useState<Record<string, boolean>>({})
  const [curseurs, setCurseurs] = useState<Record<string, number>>({})
  const [profil, setProfil] = useState('Normal')
  const modifie = page.id === 'vitesses' && profil === 'Normal'
  const ligne = (c: ChampT) => {
    const favori = favoris.includes(c.nom)
    const etoile = <MiniBouton icone={favori ? 'etoile-pleine' : 'etoile'} nom={`Favori : ${c.nom}`} presse={favori} onClick={() => setFavoris(favori ? favoris.filter((f) => f !== c.nom) : [...favoris, c.nom])} />
    const nom = `${c.nom}${c.unite ? ` (${c.unite})` : ''}`
    let champ
    if (c.nom === 'Allure') champ = <div className="grid gap-2"><Bascule nom="Allure" options={[['soigne', 'Soigné'], ['normal', 'Normal'], ['rapide', 'Rapide']]} valeur={allure} onChange={setAllure} className="w-full [&>*]:flex-1" /><p className="muet">{c.aide}</p></div>
    else if (c.nom === 'Sens') champ = <div className="grid gap-2"><Bascule nom="Sens" options={[['portrait', 'Portrait'], ['paysage', 'Paysage']]} valeur={sens} onChange={setSens} /><p className="muet">{c.aide}</p></div>
    else if (c.case) champ = <Interrupteur nom={c.nom} actif={cases[c.nom] ?? true} onChange={(v) => setCases({ ...cases, [c.nom]: v })} />
    else if (c.curseur) champ = <RangeSlider label={`${c.nom} : ${c.curseur[0].toLowerCase()} ou ${c.curseur[1].toLowerCase()}`} value={curseurs[c.nom] ?? 50} onChange={(v) => setCurseurs({ ...curseurs, [c.nom]: v })} min={0} max={100} color="#e8631a" startIcon="none" endIcon="none" />
    else if (c.choix) champ = <Choix nom={nom} options={c.choix} valeur={c.valeur} />
    else champ = <Champ nom={nom} valeur={modifie && c.nom === 'Stylo levé' ? '120' : c.valeur} />
    if (c.nom === 'Allure' || c.nom === 'Sens') return <div key={c.nom}>{champ}</div>
    return (
      <div key={c.nom} className="reglage">
        {champ}
        <span className="flex">
          {modifie && c.nom === 'Stylo levé' && <MiniBouton icone="retour" nom="Remettre la valeur du profil : 150 mm/s" />}
          {etoile}
        </span>
      </div>
    )
  }
  return (
    <div className="page-corps">
      <div><span className="chemin">{page.famille}</span><h2>{page.nom}</h2></div>
      {page.profil && (
        <div className="famille-tete">
          <div className="w-56"><Choix nom={<span>Profil de tracé {modifie && <span className="modifie">modifié</span>}</span>} options={['Normal', 'Lent']} valeur={profil} onChange={setProfil} /></div>
          {profil === 'Normal' ? <span className="verrou"><Icone nom="cadenas" taille={18} />d’origine</span> : <span className="verrou"><Icone nom="stylo" taille={18} />à vous</span>}
          <Bouton icone="enregistrer" onClick={() => dire('Profil « Lent » enregistré.')}>Enregistrer sous…</Bouton>
          {profil !== 'Normal' && <Bouton icone="supprimer" onClick={() => { setProfil('Normal'); dire('Profil « Lent » supprimé.') }}>Supprimer</Bouton>}
        </div>
      )}
      {page.stylo && (
        <div className="famille-tete">
          <div className="w-56"><Choix nom="Stylo du plateau" options={STYLOS.map((s) => `${s.n}. ${s.nom}`)} valeur="1. Noir" /></div>
          <div className="w-56"><Choix nom="Type du stylo 1" options={['Stylo bille', 'Feutre fin', 'Feutre large', 'Marqueur', 'Crayon', 'Pointe fine', 'Mon feutre']} valeur="Feutre fin" /></div>
          <span className="verrou"><Icone nom="cadenas" taille={18} />d’origine</span>
          <Bouton icone="enregistrer">Enregistrer le profil du stylo 1 sous…</Bouton>
        </div>
      )}
      {page.id === 'trousse' && <Trousse dire={dire} />}
      {page.id === 'limites' && (
        <div className="groupe">
          <h3>Fixées par l’imprimante</h3>
          <p className="muet">Elles ne se changent pas.</p>
          <dl className="etat">{LIMITES.map(([k, v]) => <div key={k} className="contents"><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </div>
      )}
      {page.groupes.map((g) => {
        const champs = g.champs.filter((c) => NIVEAUX[c.niveau || 'simple'] <= NIVEAUX[niveau])
        if (!champs.length) return null
        return <div key={g.nom} className="groupe"><h3>{g.nom}</h3>{champs.map(ligne)}</div>
      })}
    </div>
  )
}

function Trousse({ dire }: { dire: (m: string) => void }) {
  const [test, setTest] = useState<null | { stylo: number; etape: 'choix' | 'feuille' | 'numeros'; essai: string; bande: number }>(null)
  const titre = useRef<HTMLHeadingElement>(null)
  useEffect(() => { titre.current?.focus({ preventScroll: true }) }, [test?.etape])
  const t = TESTS.find((x) => x.id === test?.essai) || TESTS[1]
  return (
    <>
      <div className="groupe">
        <h3>Les stylos de ce plateau</h3>
        {STYLOS.map((s) => (
          <div key={s.n}>
            <div className="trousse-ligne">
              <i className="encre" style={{ background: s.couleur, width: 24, height: 24, borderRadius: 7 }} aria-hidden="true" />
              <div className="info"><b>{`${s.n}. ${s.nom}`}</b><span>{`${s.type} · ${s.pression} g · ${s.vitesse} mm/s · pointe ${String(s.pointe).replace('.', ',')} mm`}</span></div>
              <Bouton icone="trace" aria-label={`Tester le stylo ${s.n} : ${s.nom}`} onClick={() => setTest({ stylo: s.n, etape: 'choix', essai: 'appui', bande: 1 })}>Tester ce stylo</Bouton>
            </div>
            {test?.stylo === s.n && (
              <div className="test-stylo">
                {test.etape === 'choix' && <>
                  <h3 ref={titre} tabIndex={-1}>Quel test ?</h3>
                  <div className="tests">
                    {TESTS.map((x) => (
                      <button key={x.id} type="button" className="test-carte" onClick={() => setTest({ ...test, etape: 'feuille', essai: x.id })}>
                        <Icone nom={x.icone} taille={36} /><b>{x.nom}</b><span>{x.ligne}</span>
                      </button>
                    ))}
                  </div>
                  <div className="ligne"><Bouton icone="fermer" onClick={() => setTest(null)}>Fermer</Bouton></div>
                </>}
                {test.etape === 'feuille' && <>
                  <h3 ref={titre} tabIndex={-1}>{`${t.nom} : 6 essais`}</h3>
                  <div className="feuille-test">
                    <svg viewBox="0 0 74 105" className="feuille-test-image" role="img" aria-label="La feuille de test et sa bande">
                      <rect width="74" height="105" fill="#fffefb" stroke="#9aa4b2" strokeWidth="0.6" />
                      {[0, 1, 2, 3].map((b) => <rect key={b} x="5" y={22 + b * 20} width="64" height="16" fill={b + 1 === test.bande ? '#ffe1cf' : 'none'} stroke="#c5cdd8" strokeWidth="0.5" />)}
                      {[0, 1, 2, 3, 4, 5].map((k) => <path key={k} d={`M${9 + k * 10.5} ${30 + (test.bande - 1) * 20}h7`} stroke="#17181c" strokeWidth={0.4 + k * 0.18} />)}
                    </svg>
                    <div className="grid content-start gap-3">
                      <p className="m-0">{t.plage}</p>
                      <span className="etiquette">Où sur la feuille ?</span>
                      <div className="bandes">
                        {[1, 2, 3, 4].map((b) => (
                          <button key={b} type="button" className="bande" aria-pressed={test.bande === b} aria-label={`Bande ${b} sur 4`} onClick={() => setTest({ ...test, bande: b })}>
                            {[1, 2, 3, 4].map((k) => <i key={k} style={{ opacity: k === b ? 1 : 0, marginTop: 2 }} />)}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="ligne">
                    <Bouton accent icone="envoyer" onClick={() => { setTest({ ...test, etape: 'numeros' }); dire(`« stylo-Test_${t.id}_${s.nom.replace(' ', '_')}.gcode » est sur l’imprimante : c’est parti.`) }}>Envoyer</Bouton>
                    <Bouton icone="retour" onClick={() => setTest({ ...test, etape: 'choix' })}>Autre test</Bouton>
                    <Bouton icone="fermer" onClick={() => setTest(null)}>Fermer</Bouton>
                  </div>
                </>}
                {test.etape === 'numeros' && <>
                  <h3 ref={titre} tabIndex={-1}>Quel numéro est le plus beau ?</h3>
                  <div className="numeros">
                    {t.valeurs.map((v, k) => (
                      <button key={v} type="button" className="numero" aria-label={`${k + 1} : ${v}`} onClick={() => { dire(`${t.nom} (${s.nom}) : ${v}.`); setTest(null) }}>
                        <b>{k + 1}</b><span>{v}</span>{k === t.actuel && <span className="actuel">actuel</span>}
                      </button>
                    ))}
                  </div>
                  <div className="ligne"><Bouton icone="retour" onClick={() => setTest({ ...test, etape: 'choix' })}>Autre test</Bouton><Bouton icone="fermer" onClick={() => setTest(null)}>Fermer</Bouton></div>
                </>}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="groupe">
        <h3>D’origine (verrouillés)</h3>
        {PROFILS_ORIGINE.map(([n, d]) => (
          <div key={n} className="trousse-ligne"><Icone nom="cadenas" taille={18} /><div className="info"><b>{n}</b><span>{d}</span></div></div>
        ))}
      </div>
      <div className="groupe">
        <h3>Mes profils</h3>
        <div className="trousse-ligne">
          <Icone nom="stylo" taille={18} />
          <div className="info"><b>Mon feutre</b><span>Pointe fine · 20 g · 25 mm/s · pointe 0,3 mm</span></div>
          <Bouton icone="dupliquer" aria-label="Dupliquer Mon feutre">Dupliquer</Bouton>
          <Bouton icone="supprimer" aria-label="Supprimer Mon feutre">Supprimer</Bouton>
        </div>
      </div>
    </>
  )
}
