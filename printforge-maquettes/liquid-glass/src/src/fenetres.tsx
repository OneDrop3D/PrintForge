// Les fenêtres de l'atelier, en volets de verre (GlassDialog) : la palette des formes et des icônes, la question
// « Enregistrer les changements ? », et la fenêtre d'envoi (image, stylos à préparer, durée, fichier, imprimante).
import { useState } from 'react'

import { GlassActionButton } from './components/liquid-glass'
import { Checkbox } from './components/liquid-glass/controls/Checkbox'
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from './components/liquid-glass/glass-dialog'
import { GlassInput } from './components/liquid-glass/glass-input'
import { useAtelier } from './atelier'
import { Feuille } from './dessin'
import { STYLOS, T } from './donnees'
import { VERRE_ACCENT } from './ui'

export function Fenetres() {
  return <><Palette /><Question /><Envoi /></>
}

function Palette() {
  const { e, maj } = useAtelier()
  const formes = e.palette === 'formes'
  const donnees = formes ? T.formes : T.iconesPalette
  const [cat, setCat] = useState(0)
  return (
    <GlassDialog open={!!e.palette} onOpenChange={(o: boolean) => { if (!o) maj({ palette: null }) }}>
      <GlassDialogContent className="palette-volet">
        <div className="palette-haut">
          <GlassDialogTitle>{formes ? 'Ajouter une forme' : 'Ajouter une icône'}</GlassDialogTitle>
          <GlassInput size="lg" material="tinted" placeholder="Chercher" aria-label="Chercher" clearable={false} className="palette-chercher border border-black/12 bg-white/80 text-[#131820] dark:border-white/15 dark:bg-white/10 dark:text-white" />
          <GlassDialogClose>Fermer</GlassDialogClose>
        </div>
        <div className="palette-categories" role="group" aria-label="Catégories">
          {donnees.categories.map((c: string, i: number) => (
            <button key={c} type="button" className="puce" aria-pressed={cat === i} onClick={() => setCat(i)}>{c}</button>
          ))}
        </div>
        <div className="palette-grille min-h-0 overflow-y-auto">
          {donnees.liste.map((x: any) => (
            <button key={x.id} type="button" className="palette-item" onClick={() => maj({ palette: null, message: `« ${x.nom} » est au centre de la feuille.` })}>
              <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: x.svg }} />{x.nom}
            </button>
          ))}
        </div>
      </GlassDialogContent>
    </GlassDialog>
  )
}

function Question() {
  const { e, maj } = useAtelier()
  return (
    <GlassDialog alert open={e.question} onOpenChange={(o: boolean) => { if (!o) maj({ question: false }) }}>
      <GlassDialogContent>
        <GlassDialogTitle>Enregistrer les changements ?</GlassDialogTitle>
        <GlassDialogDescription>« Carte de vœux » a des changements qui ne sont pas enregistrés.</GlassDialogDescription>
        <GlassDialogFooter>
          <GlassDialogClose>Annuler</GlassDialogClose>
          <GlassDialogClose variant="destructive">Ne pas enregistrer</GlassDialogClose>
          <GlassDialogClose variant="solid">Enregistrer</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}

function Envoi() {
  const { e, maj } = useAtelier()
  const tous = e.envoi === 'tous'
  const [lancer, setLancer] = useState(true)
  const fichier = tous ? 'carte-de-voeux_-_plateau_1_sur_2.gcode' : 'carte-de-voeux.gcode'
  const envoyer = () => new Promise<void>((ok) => setTimeout(() => {
    ok()
    setTimeout(() => maj({ envoi: null, msgStylo: `« ${fichier} » est sur l’imprimante : ${lancer || !tous ? 'c’est parti.' : 'rien n’est lancé.'}` }), 900)
  }, 1400))
  return (
    <GlassDialog open={!!e.envoi} onOpenChange={(o: boolean) => { if (!o) maj({ envoi: null }) }}>
      <GlassDialogContent className="envoi-volet">
        <GlassDialogTitle>{tous ? 'Envoyer tous les plateaux' : 'Envoyer ce plateau'}</GlassDialogTitle>
        <div className="envoi-corps">
          <div className="vignette-envoi"><Feuille plateau={e.plateau} vue="apercu" /></div>
          <dl>
            <dt>Stylos</dt>
            <dd><ul className="envoi-stylos">{STYLOS.map((s) => <li key={s.n}><i className="encre" style={{ background: s.couleur, width: 18, height: 18, borderRadius: 6 }} aria-hidden="true" />{`${s.n}. ${s.nom}`} <span className="muet">{s.type}</span></li>)}</ul></dd>
            <dt>Durée</dt><dd>{tous ? '≈ 9 min pour les 2 plateaux' : '≈ 7 min : tracé 4 min 10 s, calages 1 min 50 s, origine et plateau 1 min 10 s + vos 2 changements de stylo'}</dd>
            <dt>Fichier</dt><dd className="break-all">{fichier}</dd>
            <dt>Imprimante</dt><dd>coreone-atelier</dd>
          </dl>
        </div>
        <p className="muet">Calage supposé : par le capteur, le réglage d’origine de l’imprimante (vos gestes ne sont pas comptés).</p>
        {tous && <Checkbox label="Lancer le premier plateau" checked={lancer} onChange={setLancer} size="md" color="#e8631a" />}
        <p className="muet">L’imprimante vous guide : stylo retiré au départ, porte ouverte pendant tout le tracé ; elle reconnaît le stylo à son poids avant de se caler.</p>
        <GlassDialogFooter>
          <GlassDialogClose>Annuler</GlassDialogClose>
          <GlassActionButton material="tinted" className={VERRE_ACCENT} pendingLabel="Envoi" successLabel="Sur l’imprimante" onAction={envoyer}>
            Envoyer
          </GlassActionButton>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}

