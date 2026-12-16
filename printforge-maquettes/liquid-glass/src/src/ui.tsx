// Les petites pièces communes, toutes faites des composants du kit : bouton à icône et libellé, champ, choix, bascule.
// La densité suit l'appareil : au doigt (tablette, pliant, téléphone), des rangées de 48 px ; à la souris, de 40 px.
import { createContext, useContext, type ReactNode } from 'react'

import { GlassButton, GlassTabs } from './components/liquid-glass'
import { Checkbox } from './components/liquid-glass/controls/Checkbox'
import { Switch } from './components/liquid-glass/controls/Switch'
import { GlassInput } from './components/liquid-glass/glass-input'
import { GlassSelect } from './components/liquid-glass/glass-select'
import { Icone } from './icones'

export type Mode = 'large' | 'pliant' | 'telephone'
export const Densite = createContext<{ mode: Mode; tactile: boolean }>({ mode: 'large', tactile: false })
export const useDensite = () => useContext(Densite)
export const useTaille = () => (useDensite().tactile ? 'lg' : 'md') as 'md' | 'lg'

// le verre posé sur un panneau plat : teinté (le kit le demande), clair ou sombre selon le thème
export const VERRE_PANNEAU = 'border border-black/12 bg-white text-[#131820] dark:border-white/15 dark:bg-[#1c283b] dark:text-[#e9eef6]'
export const VERRE_ACCENT = 'bg-[#f47a33] text-[#1b0f05]'
// sur le verre de nuit (barre du haut) : sombre, texte blanc
export const VERRE_SOMBRE = 'border border-white/25 bg-[#1b2c48] text-white'

/** Un bouton de verre : icône + libellé (jamais l'icône seule, sauf `seule` avec un nom lu). */
export function Bouton({ icone, children, accent, clair, sombre, seule, taille, className = '', ...rest }:
  { icone?: string; children?: ReactNode; accent?: boolean; clair?: boolean; sombre?: boolean; seule?: string; taille?: 'sm' | 'md' | 'lg'; className?: string } & Record<string, any>) {
  const t = useTaille()
  const material = clair ? 'clear' : 'tinted'
  const teinte = clair ? '' : accent ? VERRE_ACCENT : sombre ? VERRE_SOMBRE : VERRE_PANNEAU
  return (
    <GlassButton material={material} size={taille || t} icon={icone ? <Icone nom={icone} /> : undefined} iconPosition="start"
      aria-label={seule} className={`${teinte} ${seule ? '!px-0 ' + ((taille || t) === 'lg' ? 'w-12' : 'w-10') : ''} ${className}`} {...rest}>
      {seule ? null : children}
    </GlassButton>
  )
}

/** Un champ à nombre ou à texte, son libellé au-dessus (le libellé de la vraie interface, unité comprise). */
export function Champ({ nom, valeur, type = 'number', className = '', large }: { nom: string; valeur: string; type?: string; className?: string; large?: boolean }) {
  const t = useTaille()
  return (
    <label className={`champ ${className}`}>
      <span>{nom}</span>
      <GlassInput size={t} material="tinted" clearable={false} type={type} inputMode={type === 'number' ? 'decimal' : undefined}
        defaultValue={valeur.replace(',', '.')} className={`${VERRE_PANNEAU} ${large ? 'w-full' : 'w-full'}`} aria-label={nom} />
    </label>
  )
}

/** Un choix dans une liste qui s'ouvre de son bouton (GlassSelect, toujours 48 px). */
export function Choix({ nom, options, valeur, onChange, className = '', cache }: { nom: ReactNode; options: string[]; valeur: string; onChange?: (v: string) => void; className?: string; cache?: boolean }) {
  return (
    <GlassSelect label={cache ? <span className="sr-only">{nom}</span> : nom} options={options.map((o) => ({ value: o, label: o }))} defaultValue={onChange ? undefined : valeur}
      value={onChange ? valeur : undefined} onValueChange={(v) => v && onChange?.(v)} className={`w-full ${className}`} />
  )
}

/** Un choix parmi quelques-uns, côte à côte : la lentille de verre glisse d'un mot à l'autre (GlassTabs). */
export function Bascule<V extends string>({ nom, options, valeur, onChange, icones, taille, vertical, className = '' }:
  { nom: string; options: [V, string][]; valeur: V; onChange: (v: V) => void; icones?: Record<string, string>; taille?: 'sm' | 'md' | 'lg'; vertical?: boolean; className?: string }) {
  const t = useTaille()
  return (
    <GlassTabs aria-label={nom} size={taille || t} value={valeur} onValueChange={onChange} orientation={vertical ? 'vertical' : 'horizontal'} className={className}
      options={options.map(([value, label]) => ({ value, label, icon: icones?.[value] ? <Icone nom={icones[value]} /> : undefined }))} />
  )
}

export function Interrupteur({ nom, actif, onChange, aide }: { nom: string; actif: boolean; onChange: (v: boolean) => void; aide?: string }) {
  return <Switch label={nom} description={aide} checked={actif} onChange={onChange} size={useDensite().tactile ? 'lg' : 'md'} />
}
export function Case({ nom, actif, onChange }: { nom: string; actif: boolean; onChange: (v: boolean) => void }) {
  return <Checkbox label={nom} checked={actif} onChange={onChange} size={useDensite().tactile ? 'lg' : 'md'} color="#e8631a" />
}

/** Un petit bouton plat d'une ligne de liste (œil, cadenas, ⋯) : 36 px à la souris, 44 au doigt, toujours nommé. */
export function MiniBouton({ icone, nom, onClick, presse }: { icone: string; nom: string; onClick?: () => void; presse?: boolean }) {
  return (
    <button type="button" className="mini-bouton" aria-label={nom} title={nom} aria-pressed={presse} onClick={onClick}>
      <Icone nom={icone} taille={18} />
    </button>
  )
}
