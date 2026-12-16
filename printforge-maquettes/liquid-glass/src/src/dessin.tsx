// La feuille A5 (148 × 210 mm) et son dessin, en SVG : Préparer (objets, poignées de l'objet choisi) et Aperçu (le tracé
// stylo par stylo, trajets stylo levé, lecture). Unités : mm ; y vers le bas dans le SVG, vers le haut dans les champs.
import { PLATEAUX, STYLOS, T, type Objet } from './donnees'

const H = 210
// les montagnes de « montagnes.jpg », tracées en hachures (mode Hachures) : contour et lignes à 45°
const MONTS = 'M18 122L34 100L44 108L60 86L74 104L86 94L100 110L112 96L130 122Z'
const HACHURES = Array.from({ length: 64 }, (_, i) => `M${i * 2.4 - 20} 122L${i * 2.4 + 18} 84`).join('')
const RAYONS = Array.from({ length: 12 }, (_, i) => {
  const a = (i * Math.PI) / 6, c = Math.cos(a), s = Math.sin(a)
  return `M${(c * 14).toFixed(2)} ${(s * 14).toFixed(2)}L${(c * 17).toFixed(2)} ${(s * 17).toFixed(2)}`
}).join('')
const COEUR = 'M0 5C-7 0 -7 -6 -3.5 -6C-1.5 -6 0 -4.5 0 -3C0 -4.5 1.5 -6 3.5 -6C7 -6 7 0 0 5Z'

/** Les traits d'un objet, centrés sur (0 ; 0). `revele` : la part tracée (0–1) pendant la lecture, sinon tout. */
function Traits({ o, revele }: { o: Objet; revele?: number }) {
  const r = revele === undefined ? {} : { pathLength: 1, strokeDasharray: 1, strokeDashoffset: 1 - revele }
  switch (o.id) {
    case 'bonne': return <path d={T.textes.bonneAnnee.d} {...r} />
    case 'annee': return <path d={T.textes.annee.d} {...r} />
    case 'verso': return <g><path d={T.textes.verso1.d} transform="translate(0 -5)" {...r} /><path d={T.textes.verso2.d} transform="translate(0 6)" {...r} /></g>
    case 'signature': return <path d={T.textes.signature.d} {...r} />
    case 'soleil': return <g>{[12, 10.2, 8.4, 6.6, 4.8, 3, 1.2].map((ray) => <circle key={ray} r={ray} {...r} />)}<path d={RAYONS} {...r} /></g>
    case 'flocon': return <path d={T.icones.flocon.d} transform={`scale(${14 / 18})`} {...r} />
    case 'sapin': return <path d={T.icones.sapin.d} transform={`scale(${16 / 18})`} {...r} />
    case 'coeur': return <path d={COEUR} transform="scale(1.1)" {...r} />
    case 'cadre': return <rect x={-62} y={-74} width={124} height={148} rx={6} {...r} />
    case 'montagnes':
      return (
        <g transform="translate(-74 -103)">
          <path d={MONTS} {...r} />
          <path d={HACHURES} clipPath="url(#monts)" {...r} />
        </g>
      )
    default: return null
  }
}

type Props = {
  plateau?: number
  vue?: 'preparer' | 'apercu'
  choix?: string[]
  couches?: number // stylos montrés (Aperçu)
  avance?: number // 0–1000 dans le dernier stylo montré
  trajets?: boolean
  imageDessous?: boolean
  mini?: boolean
  onChoisir?: (id: string | null, plus: boolean) => void
}

export function Feuille({ plateau = 0, vue = 'preparer', choix = [], couches = 3, avance = 1000, trajets = true, imageDessous = false, mini = false, onChoisir }: Props) {
  const objets = PLATEAUX[plateau].objets
  const apercu = vue === 'apercu'
  const montre = (o: Objet) => !apercu || o.stylo <= couches
  const revele = (o: Objet) => (apercu && o.stylo === couches && avance < 1000 ? avance / 1000 : undefined)
  const largeur = (o: Objet) => (apercu ? STYLOS[o.stylo - 1].pointe * 0.9 : mini ? 0.9 : 0.55)
  return (
    <svg viewBox="0 0 148 210" className="feuille-svg" role="img" aria-label={apercu ? 'Le tracé sur la feuille posée, fond de l’imprimante en haut' : 'La feuille et ses objets'}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onChoisir?.(null, false) }}>
      <defs><clipPath id="monts"><path d={MONTS} /></clipPath></defs>
      <rect width="148" height="210" fill="#fffefb" onPointerDown={() => onChoisir?.(null, false)} />
      {/* le haut de la feuille que le stylo n'atteint pas */}
      {!mini && <rect width="148" height="40" fill="#fde5dc" />}
      {!mini && <rect x="6" y="40" width="136" height="164" fill="none" stroke="#9aa4b2" strokeWidth="0.35" />}
      {imageDessous && apercu && <path d={MONTS} fill="#d9dee6" transform="translate(0 0)" />}
      {/* trajets stylo levé : traits fins et pleins, gris (jamais en pointillés) */}
      {apercu && trajets && plateau === 0 && (
        <path d="M12 48L34 66L48 160L106 74L66 142L122 112L18 122" fill="none" stroke="#a9b2c0" strokeWidth="0.3" />
      )}
      {objets.filter(montre).map((o) => {
        const c = STYLOS[o.stylo - 1].couleur, cache = o.visible === false
        return (
          <g key={o.id} transform={`translate(${o.x} ${H - o.y}) rotate(${o.angle || 0})`} fill="none" stroke={c} strokeWidth={largeur(o)} strokeLinecap="round" strokeLinejoin="round"
            opacity={cache ? 0.25 : 1} style={{ cursor: onChoisir ? 'pointer' : undefined }}
            onPointerDown={onChoisir ? (e) => { e.stopPropagation(); onChoisir(o.id, e.shiftKey) } : undefined}>
            {/* une cible invisible à la taille de l'objet : on le prend au doigt même entre ses traits */}
            {onChoisir && <rect x={-o.l / 2} y={-o.h / 2} width={o.l} height={o.h} fill="transparent" stroke="none" />}
            <Traits o={o} revele={revele(o)} />
          </g>
        )
      })}
      {!apercu && !mini && choix.map((id) => {
        const o = objets.find((x) => x.id === id)
        if (!o) return null
        const x0 = o.x - o.l / 2 - 1.5, y0 = H - o.y - o.h / 2 - 1.5, w = o.l + 3, h = o.h + 3
        const coins = [[x0, y0], [x0 + w / 2, y0], [x0 + w, y0], [x0 + w, y0 + h / 2], [x0 + w, y0 + h], [x0 + w / 2, y0 + h], [x0, y0 + h], [x0, y0 + h / 2]]
        return (
          <g key={'s' + id} className="poignees" pointerEvents="none">
            <rect x={x0} y={y0} width={w} height={h} fill="none" stroke="#1d8cf0" strokeWidth="0.45" />
            {choix.length === 1 && <>
              <path d={`M${x0 + w / 2} ${y0}V${y0 - 7}`} stroke="#1d8cf0" strokeWidth="0.45" />
              <circle cx={x0 + w / 2} cy={y0 - 8.4} r="1.5" fill="#fff" stroke="#1d8cf0" strokeWidth="0.45" />
              {coins.map(([cx, cy], i) => <rect key={i} x={cx - 1.3} y={cy - 1.3} width="2.6" height="2.6" fill="#fff" stroke="#1d8cf0" strokeWidth="0.45" />)}
            </>}
          </g>
        )
      })}
    </svg>
  )
}
