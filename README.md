# Le site de PrintForge

<https://onedrop3d.github.io/PrintForge/> : la branche `gh-pages`, à part du code de l’application. PrintForge est l’application, PrintForge OS le firmware de l’imprimante.

- `site.js` lit la dernière version dans [mises-a-jour](https://github.com/OneDrop3D/mises-a-jour), `firmware.js` les versions publiées sur GitHub. Les liens écrits dans la page servent si GitHub ne répond pas.
- `scenes/` : les démonstrations, refaites par `node outils/captures.mjs http://127.0.0.1:8741/index.html --avant outils/faux-tauri.js --parametres x=1`, avec `ui/` de PrintForge servi à cette adresse.
- `trois.js` : la 3D, regroupée depuis `trois/` par `esbuild trois/index.js --bundle --minify --format=esm --outfile=trois.js` (three.js 0.187, meshoptimizer, licence MIT).
- `trois/visite.js` : la visite du stylo, qui avance avec le défilement. Sans 3D, ou si l’appareil demande moins d’animations, la page montre trois photos.
- `modele/core-one.bin` : l’imprimante, dérivée des fichiers CORE One de Prusa Research, sous [Open Community License](modele/LICENCE.txt). `outils/pieces-stylo.mjs` y ajoute le porte-stylo, sa vis et la base A5.
- `outils/photos.mjs` (stylo, façade) et `outils/heros.mjs` (la machine la nuit) refont les images dans cette 3D.
- `index.html` est la source, en français. `python3 outils/langues.py` en fait `en/`, `de/`, `es/`, `it/`, `pl/`, `cs/` et `sitemap.xml` avec les phrases de `langues/` : à relancer après chaque changement (`--verifier` dit si c'est à jour). Ce sont les langues de PrintForge OS.
- `pages/` : le texte français des pages par sujet (`firmware/`, `stylo/`, `essuie-buse/`, `comparatif/`, `installer/`, `themes/`, `mmu3/` ; ailleurs `firmware/`, `pen/`, `nozzle-wiper/`, `comparison/`, `install/`, `themes/`, `mmu3/`). `outils/langues.py` leur donne la tête, la barre et le pied d'`index.html`, puis les traduit. Ne pas modifier les pages fabriquées.
- Après la mise en ligne : `python3 outils/indexnow.py` prévient Bing des pages du plan du site.
- Chaque langue a ses démonstrations (`outils/captures.mjs … --langue en`, dans `scenes/en/`), ses écrans (`images/imprimante/en/`) et son image de partage (`outils/heros.mjs <adresse> en de es it pl cs`).
- `ecrans.js` : la place de chaque bouton sur les écrans de l’imprimante.

La police est [Atkinson Hyperlegible Next](https://www.brailleinstitute.org/freefont/) (licence SIL OFL 1.1).
