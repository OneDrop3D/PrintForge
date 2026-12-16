// Les onglets en cartes : Imprimante, Firmware, Envoyer, Thèmes. Chaque carte, chaque texte et chaque commande de la vraie
// interface, à sa place ; les commandes sont du kit. Sur un appareil Android (pliant, téléphone), la clé USB et le MMU par
// câble ne marchent pas : une ligne le dit, la carte reste (plan §4.2).
import { useState, type ReactNode } from 'react'

import { GlassActionButton, GlassCard, GlassSlideToConfirm } from './components/liquid-glass'
import { RangeSlider } from './components/liquid-glass/controls/RangeSlider'
import { GlassInput } from './components/liquid-glass/glass-input'
import { IMPRIMANTE, MODELES, MODELES_THEMES, SONS, THEMES, VERSIONS, VERSIONS_MMU } from './donnees'
import { Icone } from './icones'
import { Bascule, Bouton, Case, Champ, Choix, Interrupteur, useDensite, useTaille, VERRE_ACCENT, VERRE_PANNEAU } from './ui'

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms))

function Carte({ titre, children }: { titre?: ReactNode; children: ReactNode }) {
  return <section className="carte">{titre && <h2>{titre}</h2>}{children}</section>
}
function Android({ children }: { children: ReactNode }) {
  return useDensite().mode === 'large' ? null : <p className="alerte-texte">{children}</p>
}

export function OngletCartes({ onglet }: { onglet: string }) {
  return (
    <div className="defile" role="tabpanel" aria-label={onglet}>
      {onglet === 'imprimante' && <Imprimante />}
      {onglet === 'firmware' && <Firmware />}
      {onglet === 'envoyer' && <Envoyer />}
      {onglet === 'themes' && <Themes />}
    </div>
  )
}

function Imprimante() {
  const t = useTaille()
  const [trouvee, setTrouvee] = useState(false)
  return (
    <div className="colonne">
      <section className="heros">
        <h2>Votre imprimante</h2>
        <GlassCard className="rounded-[22px] p-4">
          <dl className="etat">{IMPRIMANTE.map(([k, v]) => <div key={k} className="contents"><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </GlassCard>
      </section>
      <Carte titre="Relier l’imprimante">
        <p className="muet">L’imprimante et cet appareil doivent être sur le même réseau, avec PrusaLink activé sur l’imprimante (<b>Réglages › Réseau › PrusaLink</b>). Pour la relier, affichez un code sur l’imprimante : <b>Réglages › Fonctions OneDrop3D › Associer PrintForge</b>, puis saisissez-le ici. Avec le firmware officiel, saisissez plutôt le mot de passe de PrusaLink.</p>
        <p className="muet">Si l’adresse de l’imprimante change, PrintForge la retrouve tout seul. Pour une adresse qui ne change plus : dans les réglages de votre box, réservez une adresse pour l’imprimante.</p>
        <div className="ligne"><Bouton icone="reseau" onClick={() => setTrouvee(true)}>Chercher sur le réseau</Bouton></div>
        {trouvee && <div className="ligne"><Bouton icone="imprimante">coreone-atelier · 192.168.1.50</Bouton></div>}
        <p className="message" role="status">{trouvee ? 'Une imprimante trouvée : choisissez-la.' : ''}</p>
        <Champ nom="Adresse de l’imprimante (IP ou nom)" valeur="192.168.1.50" type="text" />
        <label className="champ"><span>Code à 6 chiffres (ou mot de passe PrusaLink)</span>
          <GlassInput size={t} material="tinted" clearable={false} placeholder="Enregistré pour cette adresse (laissez vide)" className={`${VERRE_PANNEAU} w-full`} />
        </label>
        <div className="ligne">
          <GlassActionButton material="tinted" size="lg" className={VERRE_ACCENT} pendingLabel="Essai en cours" successLabel="Reliée" onAction={() => attendre(1500)}>
            Enregistrer et tester
          </GlassActionButton>
        </div>
      </Carte>
    </div>
  )
}

function Firmware() {
  const [beta, setBeta] = useState(false)
  return (
    <div className="colonne">
      <Carte titre="Version à installer">
        <p className="muet">Le firmware OneDrop3D part du dernier firmware officiel de Prusa et y ajoute nos fonctions. Les versions « Officiel Prusa » servent à revenir en arrière. Chaque imprimante a son propre fichier : choisissez la vôtre (une imprimante que vous reliez est choisie d’elle-même).</p>
        <Choix nom="Imprimante" options={MODELES} valeur={MODELES[0]} />
        <Choix nom="Version" options={VERSIONS} valeur={VERSIONS[1]} />
        <Interrupteur nom="Autoriser les versions bêta" aide="Les firmwares bêta sont publiés avant d’avoir été essayés sur une imprimante : ne les installez que pour tester. Coupé, seules les versions normales sont proposées." actif={beta} onChange={setBeta} />
        <div className="ligne"><Bouton icone="maj">Actualiser la liste</Bouton></div>
      </Carte>
      <Carte titre="Par clé USB">
        <p className="muet">Choisissez la version, puis branchez une clé USB. PrintForge vous demande votre accord avant d’écrire. Puis il télécharge le fichier, vérifie son empreinte, le met seul à la racine de la clé (les autres .bbf sont retirés) et éjecte la clé.</p>
        <Android>Sur Android, PrintForge ne voit pas les clés USB : passez par le réseau, ou par un ordinateur.</Android>
        <p className="ligne"><Icone nom="usb" /> Clé « CLE-A » branchée.</p>
        <GlassSlideToConfirm size="md" shimmer={false} pendingLabel="Copie" successLabel="Clé éjectée" resetAfter={2600} onConfirm={() => attendre(1600)}>Glisser pour copier sur cette clé</GlassSlideToConfirm>
      </Carte>
      <Carte titre="Par le réseau">
        <p className="muet">L’imprimante, au repos, reçoit le fichier vérifié puis redémarre pour l’installer. Les firmwares actuels ne le permettent pas encore : PrintForge vous le dira, passez alors par la clé USB.</p>
        <GlassSlideToConfirm size="md" shimmer={false} pendingLabel="Installation" successLabel="Installé" resetAfter={2600} onConfirm={() => attendre(1800)}>Glisser pour installer par le réseau</GlassSlideToConfirm>
      </Carte>
      <Carte titre="Première installation du firmware OneDrop3D">
        <p className="alerte-texte">Une seule fois, il faut casser l’appendice de la carte xBuddy : sans cela, l’imprimante refuse tout firmware non officiel. Ce geste est irréversible et c’est votre décision. Les versions officielles s’installent sans lui.</p>
        <ol className="etapes">
          <li>Imprimante éteinte et débranchée, ouvrez le boîtier de l’électronique et cassez la partie centrale du petit sceau marqué « ! » (tournevis plat ou pince fine). L’imprimante n’affiche rien de particulier ensuite : c’est normal.</li>
          <li>Branchez la clé préparée sur l’imprimante, appuyez sur reset, puis choisissez <b>FLASH</b>.</li>
          <li>Pour une version identique ou plus ancienne : appuyez sur reset puis, dès que le logo apparaît, une fois sur la molette, et choisissez <b>FLASH</b>.</li>
          <li>Vérifiez la version dans <b>Info › Infos Version</b>.</li>
        </ol>
        <p className="muet">La clé doit être en FAT32 avec le schéma MBR. Sur Mac : Utilitaire de disque › Présentation › Afficher tous les appareils, choisissez la clé elle-même puis Effacer, avec « MS-DOS (FAT) » et « Master Boot Record ». Sur Windows : clic droit sur la clé › Formater › FAT32 (clé de 32 Go au plus). Sous Linux : dans Disques, choisissez la clé, ⋮ › Formater le disque avec « Compatible avec tous les systèmes et périphériques (MBR/DOS) », puis + › « Pour tous les systèmes et périphériques (FAT) ».</p>
        <div className="ligne"><Bouton icone="livre">Article Prusa, avec la photo du sceau</Bouton></div>
      </Carte>
      <Carte titre="Firmware du MMU3">
        <p className="muet">Le firmware OneDrop3D du MMU active les commandes de la poulie (Axes du MMU). Les versions « Officiel Prusa » servent à revenir en arrière. PrintForge l’installe par le port USB du MMU, comme PrusaSlicer, puis relit tout ce qu’il a écrit.</p>
        <ol className="etapes">
          <li>Laissez le MMU branché sur l’imprimante, allumée et au repos : c’est elle qui l’alimente. Sur CORE One, activez d’abord Atelier › MMU › Réglages › « Préparer la mise à jour USB du MMU » (firmware OneDrop3D 8.0.2.27 ou plus récent) : l’imprimante cesse de parler au MMU pendant l’installation.</li>
          <li>Reliez le port micro-USB de la carte du MMU à cet ordinateur, avec un câble qui transmet les données (pas un câble de charge seule).</li>
          <li>Choisissez la version, puis « Installer sur le MMU ». Ne débranchez rien avant la fin, moins d’une minute.</li>
          <li>Sur CORE One, touchez ensuite « Terminer » sur l’imprimante : le MMU redémarre et sa nouvelle version s’affiche.</li>
        </ol>
        <Android>Sur Android, le MMU ne se relie pas par câble : installez son firmware depuis un ordinateur.</Android>
        <Choix nom="Version" options={VERSIONS_MMU} valeur={VERSIONS_MMU[0]} />
        <div className="ligne"><Bouton icone="maj">Actualiser la liste</Bouton></div>
        <p className="ligne"><Icone nom="mmu" /> MMU3 relié par USB, version 3.0.3.</p>
        <GlassSlideToConfirm size="md" shimmer={false} pendingLabel="Installation" successLabel="MMU à jour" resetAfter={2600} onConfirm={() => attendre(1800)}>Glisser pour installer sur le MMU</GlassSlideToConfirm>
      </Carte>
    </div>
  )
}

function Envoyer() {
  const [fichier, setFichier] = useState('')
  const [midi, setMidi] = useState('')
  const [jouer, setJouer] = useState(true)
  return (
    <div className="colonne">
      <Carte titre="Imprimer un fichier">
        <p className="muet">Un fichier tranché pour la CORE One (.gcode ou .bgcode) part sur la clé USB de l’imprimante, qui l’imprime aussitôt. En Wi-Fi, un gros fichier peut prendre plusieurs minutes.</p>
        <div className="ligne"><Bouton icone="fichier" onClick={() => setFichier('support-casque_0.4n_PLA.bgcode')}>Choisir un fichier…</Bouton><span className="muet">{fichier || 'Aucun fichier choisi'}</span></div>
        <div className="ligne">
          <GlassActionButton material="tinted" size="lg" className={VERRE_ACCENT} disabled={!fichier} pendingLabel="Envoi" successLabel="Lancé" onAction={() => attendre(1500)}>Envoyer et imprimer</GlassActionButton>
        </div>
      </Carte>
      <Carte titre="Musique">
        <p className="muet">Un fichier MIDI devient un G-code joué à trois voix : la mélodie et une 2e voix sur les deux moteurs du haut, la basse sur le plateau, qui monte et descend. L’imprimante fait d’abord sa mise à l’origine : plateau dégagé. Sur une clé USB, le fichier MIDI est copié aussi : l’imprimante peut le jouer depuis Contrôle › Musique des moteurs. Pour plus de volume, coupez le mode furtif.</p>
        <div className="ligne"><Bouton icone="musique" onClick={() => setMidi('la-marseillaise.mid')}>Choisir un fichier MIDI…</Bouton><span className="muet">{midi || 'Aucun fichier choisi'}</span></div>
        <Champ nom="Pas complets par millimètre de l’axe X" valeur="6.25" />
        <p className="muet">6,25 pour la CORE One. À régler à l’oreille : trop aigu, augmentez la valeur ; trop grave, diminuez-la (doubler la valeur fait descendre d’une octave et réduit les mouvements de moitié).</p>
        <Interrupteur nom="Jouer dès réception" actif={jouer} onChange={setJouer} />
        <div className="ligne">
          <Bouton accent icone="envoyer" disabled={!midi}>Convertir et envoyer</Bouton>
          <Bouton icone="usb" disabled={!midi}>Mettre sur une clé USB</Bouton>
        </div>
      </Carte>
      <Carte titre="Bientôt">
        <p className="muet">Les bobines TigerTag : le filament réglé tout seul sur l’imprimante par PrusaLink, et l’inventaire synchronisé.</p>
      </Carte>
    </div>
  )
}

function Themes() {
  const [editeur, setEditeur] = useState(false)
  const [cles, setCles] = useState<Record<string, boolean>>({ Aube: true })
  const [lu, setLu] = useState(false)
  if (editeur) return <EditeurTheme fermer={() => setEditeur(false)} />
  return (
    <div className="colonne">
      <Carte titre="Vos thèmes">
        <p className="muet">Un thème change les couleurs, l’image de fond, l’image de démarrage et les sons de l’imprimante (firmware OneDrop3D). Vos thèmes sont gardés sur cet appareil.</p>
        <div className="ligne"><Bouton accent icone="ajouter" onClick={() => setEditeur(true)}>Nouveau thème</Bouton><Bouton icone="fichier">Importer un fichier .od3t…</Bouton></div>
        {['Mes thèmes', 'Paysages'].map((cat) => (
          <div key={cat} className="grid gap-2">
            <h3>{cat}</h3>
            <div className="tuiles">
              {THEMES.filter((x) => x.categorie === cat).map((x) => (
                <div key={x.nom} className="tuile">
                  <div className="pastilles">{x.couleurs.map((c) => <i key={c} style={{ background: c }} />)}</div>
                  <b>{x.nom}</b>
                  <span className="muet">{lu ? x.etat : 'Pas encore lu sur l’imprimante'}</span>
                  <div className="ligne">
                    <Bouton icone="renommer" onClick={() => setEditeur(true)}>Modifier</Bouton>
                    <Bouton icone="envoyer">Envoyer</Bouton>
                    <Bouton icone="dupliquer">Dupliquer</Bouton>
                    <Bouton icone="exporter">Exporter…</Bouton>
                    <Bouton icone="supprimer">Supprimer</Bouton>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </Carte>
      <Carte titre="Catégories">
        <p className="muet">Sur l’imprimante, chaque catégorie devient une tuile après les nôtres (5 au plus, 12 thèmes dans chacune). Un thème sans catégorie va dans « Mes thèmes ».</p>
        <div className="ligne"><div className="min-w-0 flex-1"><Champ nom="Nom de la catégorie Paysages" valeur="Paysages" type="text" /></div><Bouton icone="renommer" className="self-end">Renommer</Bouton></div>
        <div className="ligne"><div className="min-w-0 flex-1"><Champ nom="Nouvelle catégorie" valeur="" type="text" /></div><Bouton icone="ajouter" className="self-end">Ajouter</Bouton></div>
      </Carte>
      <Carte titre="Modèles à compléter">
        <p className="muet">Couleurs et sons prêts, sans image : ajoutez la vôtre. « Chercher une image » ouvre une recherche d’images dans votre navigateur ; téléchargez vous-même l’image qui vous plaît, puis glissez-la dans l’éditeur. PrintForge ne télécharge jamais d’image à votre place.</p>
        {MODELES_THEMES.map((g) => (
          <div key={g.cat} className="grid gap-2">
            <h3>{g.cat}</h3>
            <div className="tuiles">
              {g.liste.map(([nom, c]) => (
                <div key={nom} className="tuile">
                  <div className="pastilles"><i style={{ background: c }} /><i style={{ background: '#16171b' }} /><i style={{ background: '#060708' }} /><i style={{ background: '#292b2f' }} /><i style={{ background: '#090a0b' }} /></div>
                  <b>{nom}</b>
                  <div className="ligne"><Bouton accent onClick={() => setEditeur(true)}>Utiliser ce modèle</Bouton><Bouton icone="chercher">Chercher une image</Bouton></div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </Carte>
      <Carte titre="Sur l’imprimante">
        <p className="muet">Par le réseau, avec la clé enregistrée dans l’onglet Imprimante. « Synchroniser » envoie les thèmes que l’imprimante n’a pas encore, ou dans une ancienne version.</p>
        <div className="ligne"><Bouton icone="imprimante" onClick={() => setLu(true)}>Lire les thèmes de l’imprimante</Bouton><Bouton accent icone="maj">Synchroniser</Bouton></div>
        {lu && <>
          <p className="muet">Place libre : 1,9 Mo sur 2 Mo. Thèmes : 2 sur 32 au plus.</p>
          <div className="liste-ligne"><span>Aube · Paysages · 27 Ko · en place</span><Bouton icone="supprimer">Retirer</Bouton></div>
          <div className="liste-ligne"><span>Circuit de nuit · Mes thèmes · 26 Ko</span><Bouton icone="supprimer">Retirer</Bouton></div>
        </>}
      </Carte>
      <Carte titre="Par clé USB">
        <p className="muet">Les thèmes cochés vont dans le dossier OD3D_THEMES de la clé. Sur l’imprimante : <b>Réglages › Écran › Thème › Importer depuis la clé</b> (11 fichiers sont montrés au plus).</p>
        <Android>Sur Android, PrintForge ne voit pas les clés USB : envoyez les thèmes par le réseau.</Android>
        <div className="grid gap-2">
          {THEMES.map((x) => <Case key={x.nom} nom={`${x.nom} · ${x.categorie}`} actif={!!cles[x.nom]} onChange={(v) => setCles({ ...cles, [x.nom]: v })} />)}
        </div>
        <div className="ligne"><span className="ligne"><Icone nom="usb" /> Clé « CLE-A » branchée.</span><Bouton accent icone="usb">Mettre sur cette clé</Bouton></div>
      </Carte>
    </div>
  )
}

function EditeurTheme({ fermer }: { fermer: () => void }) {
  const [vue, setVue] = useState<'accueil' | 'demarrage'>('accueil')
  const [zones, setZones] = useState(false)
  const [zoom, setZoom] = useState(100)
  const [zoom2, setZoom2] = useState(100)
  const [led, setLed] = useState(false)
  return (
    <div className="colonne">
      <Carte titre="Nouveau thème">
        <Champ nom="Nom (affiché sur l’imprimante)" valeur="Aurore boréale" type="text" />
        <Choix nom="Catégorie" options={['Mes thèmes', 'Paysages']} valeur="Paysages" />
      </Carte>
      <Carte titre="Aperçu en taille réelle">
        <div className="apercu-ecran" role="img" aria-label="Aperçu de l’écran de l’imprimante">
          <div className="flex justify-between"><b>Prête</b><span>215 °C · 60 °C</span><span>12:34</span></div>
          <div className="flex gap-4">{['#eee', '#3b7be0', '#e0453b', '#2b2b2b', '#f0c040'].map((c) => <i key={c} className="block size-6 rounded-full" style={{ background: c }} />)}</div>
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-white/8 p-2"><span>Benchy.bgcode</span><span className="justify-self-end rounded-xl bg-[#1fb5a5] px-3 py-1 font-semibold text-[#062420]">Imprimer</span></div>
          <div className="grid grid-cols-3 gap-2">{['Fichiers', 'Contrôle', 'Atelier'].map((x) => <span key={x} className="rounded-lg bg-white/10 px-2 py-1">{x}</span>)}</div>
          <div className="flex justify-around"><span className="text-[#7ff0e2]">Accueil</span><span>Imprimer</span><span>Atelier</span><span>Réglages</span></div>
        </div>
        <Bascule nom="Écran montré" options={[['accueil', 'Accueil'], ['demarrage', 'Démarrage']]} valeur={vue} onChange={setVue} />
        <Interrupteur nom="Montrer les zones calmes" actif={zones} onChange={setZones} />
        <p className="muet">Glissez l’aperçu pour déplacer l’image. Les zones calmes sont les endroits où l’accueil écrit du texte : l’image y est assombrie pour que le texte reste lisible.</p>
      </Carte>
      <Carte titre="Image de fond">
        <div className="depot"><span>Ajoutez votre image : glissez-la ici, ou</span><Bouton icone="image">Choisir une image…</Bouton></div>
        <div className="ligne"><Bouton icone="chercher">Chercher une image</Bouton><span className="muet">aurore boréale fond d’écran</span></div>
        <RangeSlider label="Zoom" value={zoom} onChange={setZoom} min={100} max={400} color="#e8631a" startIcon="minus" endIcon="plus" />
        <div className="ligne"><Bouton icone="supprimer">Retirer l’image</Bouton></div>
      </Carte>
      <Carte titre="Image de démarrage (facultatif)">
        <p className="muet">Montrée pendant le démarrage du firmware, au-dessus de la bande de progression (les 44 lignes du bas). Sans elle : l’image de fond. Le tout premier écran « ORIGINAL PRUSA » appartient au chargeur de Prusa et ne change jamais.</p>
        <div className="depot"><span>Glissez une image ici, ou</span><Bouton icone="image">Choisir une image…</Bouton></div>
        <RangeSlider label="Zoom" value={zoom2} onChange={setZoom2} min={100} max={400} color="#e8631a" startIcon="minus" endIcon="plus" />
        <div className="ligne"><Bouton icone="supprimer">Retirer l’image</Bouton></div>
      </Carte>
      <Carte titre="Couleurs">
        <p className="muet">Les textes de l’imprimante restent blancs et gris clair : les couleurs doivent les laisser lisibles (4,5:1 au moins), sinon l’imprimante refuse le thème.</p>
        <div className="couleurs-theme">
          {[['#1fb5a5', 'Accent (boutons principaux, onglet actif)'], ['#0d2238', 'Fond, en haut'], ['#04070c', 'Fond, en bas'], ['#1b2a3d', 'Cartes et boutons'], ['#050a12', 'Barre d’onglets']].map(([c, n]) => (
            <label key={n}><input type="color" defaultValue={c} />{n}</label>
          ))}
          <div className="flex flex-wrap items-center gap-3"><Case nom="Couleur des LED (sinon l’accent)" actif={led} onChange={setLed} /><input type="color" defaultValue="#1fb5a5" aria-label="Couleur des LED" className="h-9 w-12 rounded-[10px] border border-[var(--trait)] bg-transparent p-0.5" /></div>
        </div>
        <ul className="muet m-0 grid gap-1 pl-5"><li>Texte blanc sur les cartes : 13,9:1.</li><li>Texte gris clair sur le fond : 11,2:1.</li><li>Texte blanc sur l’accent : 2,6:1, trop faible (4,5:1 au moins).</li></ul>
        <div className="ligne"><Bouton accent icone="couleurs">Corriger les couleurs</Bouton></div>
      </Carte>
      <Carte titre="Sons">
        <p className="muet">Une mélodie par moment. « Écouter » la joue sur cet appareil, proche du buzzer de l’imprimante. « Son d’origine » garde le son de l’imprimante.</p>
        {SONS.map((s) => (
          <div key={s} className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <Choix nom={`Mélodie : ${s}`} options={['Son d’origine', 'Carillon', 'Deux notes', 'Fanfare', 'Feux']} valeur="Son d’origine" />
            <div className="ligne"><Bouton icone="lire">Écouter</Bouton><Bouton icone="musique">Notes…</Bouton></div>
          </div>
        ))}
      </Carte>
      <Carte>
        <div className="ligne"><Bouton accent icone="enregistrer" onClick={fermer}>Enregistrer</Bouton><Bouton icone="fermer" onClick={fermer}>Fermer sans enregistrer</Bouton></div>
      </Carte>
    </div>
  )
}

