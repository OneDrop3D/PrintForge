#!/usr/bin/env python3
"""Fait les pages traduites (en/, de/, es/, it/, pl/, cs/), les liens entre elles et sitemap.xml.

    python3 outils/langues.py [--verifier]

La page française, index.html, est la source. langues/<langue>.txt donne une phrase par ligne, sous le même numéro que
langues/fr.txt ; « <a> » reprend le lien du français, « {v} » la version. Une phrase changée dans index.html et pas dans
fr.txt arrête tout : rien ne reste en français sans qu'on le sache. À relancer après chaque changement d'index.html.
"""
import datetime
import json
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from unites import unites

SITE = Path(__file__).parent.parent
BASE = 'https://onedrop3d.github.io/PrintForge/'
LANGUES = {'fr': ('Français', 'fr_FR'), 'en': ('English', 'en_GB'), 'de': ('Deutsch', 'de_DE'), 'es': ('Español', 'es_ES'), 'it': ('Italiano', 'it_IT'), 'pl': ('Polski', 'pl_PL'), 'cs': ('Čeština', 'cs_CZ')}
ARTICLE = 'help.prusa3d.com/article/'
APPLE = {'en': '', 'de': 'de-de/', 'es': 'es-es/', 'it': 'it-it/', 'pl': 'pl-pl/', 'cs': 'cs-cz/'}
ABONNEMENT = {'de': 'de/', 'es': 'es/', 'it': 'it/'}  # les langues que cette page d'Apple propose
VERSION = r'(?:<span data-version>)?\d+\.\d+\.\d+(?:\.\d+)?(?:</span>)?'
IDENTIQUES = {'PrintForge', 'PrintForge OS', 'Mac', 'Windows', 'Linux, AppImage', 'CORE One, One+, Gen2', 'CORE One L', 'CORE One INDX', 'CORE One L INDX', 'OneDrop3D', 'onedrop3d@gmail.com', *(n for n, _ in LANGUES.values())}


def lire(langue):
    return dict(l.split(' ', 1) for l in (SITE / f'langues/{langue}.txt').read_text().splitlines() if l)


def adresse(l):
    return BASE + ('' if l == 'fr' else l + '/')


def traduire(texte, table, manque):
    if texte in IDENTIQUES or texte.startswith('<img '):
        return texte
    if m := re.fullmatch(r'(\d+) Mo', texte):
        return table['{0} Mo'].replace('{0}', m[1])
    versions, liens = re.findall(VERSION, texte), re.findall(r'<a [^>]*>', texte)
    cle = re.sub(r'<a [^>]*>', '<a>', re.sub(VERSION, '{v}', texte))
    if cle not in table:
        manque.append(cle)
        return texte
    r = table[cle]
    assert r.count('<a>') == len(liens) and r.count('{v}') == len(versions), (cle, r)
    for l in liens:
        r = r.replace('<a>', l, 1)
    for v in versions:
        r = r.replace('{v}', v, 1)
    return r


def page(source, langue, table, mots, manque):
    s = source
    for a, b, t in reversed(unites(source)):
        s = s[:a] + traduire(t, table, manque) + s[b:]
    s = s.replace('<html lang="fr">', f'<html lang="{langue}" data-racine="../">', 1)
    # les fichiers sont un dossier plus haut ; images et démonstrations ont une version par langue
    s = re.sub(r'((?:src|href|srcset)=")(?!https?:|#|mailto:|\./"|(?:\w\w/)")', r'\1../', s)
    s = s.replace('../images/imprimante/', f'../images/imprimante/{langue}/').replace('../scenes/', f'../scenes/{langue}/')
    s = re.sub(r'(<li><a href=")(?:\./|(\w\w)/)(" hreflang)', lambda m: m[1] + ('../' if not m[2] else './' if m[2] == langue else f'../{m[2]}/') + m[3], s)
    s = s.replace('<span>Français</span></summary>', f'<span>{LANGUES[langue][0]}</span></summary>', 1)
    s = s.replace(f'<link rel="canonical" href="{BASE}">', f'<link rel="canonical" href="{adresse(langue)}">', 1).replace(f'<meta property="og:url" content="{BASE}">', f'<meta property="og:url" content="{adresse(langue)}">', 1)
    s = s.replace('content="fr_FR"', f'content="{LANGUES[langue][1]}"', 1).replace('partage-printforge.jpg', f'partage/{langue}.jpg')
    s = s.replace(ARTICLE, f'help.prusa3d.com/{"" if langue == "en" else langue + "/"}article/')
    s = s.replace('support.apple.com/fr-fr/', 'support.apple.com/' + APPLE[langue]).replace('developer.apple.com/fr/', 'developer.apple.com/' + ABONNEMENT.get(langue, ''))
    def donnees(m):
        d = json.loads(m[1])
        for o in d['@graph']:
            if 'description' in o:
                o['description'] = table[o['description']]
            if o['@type'] == 'SoftwareApplication':
                o['url'] = adresse(langue)
            if o['@type'] == 'BreadcrumbList':
                o['itemListElement'][1]['item'] = adresse(langue)
        return '<script type="application/ld+json">' + json.dumps(d, ensure_ascii=False, separators=(',', ':')) + '</script>\n<script type="application/json" id="mots">' + json.dumps(mots, ensure_ascii=False, separators=(',', ':')) + '</script>'
    s, n = re.subn(r'<script type="application/ld\+json">(.*?)</script>', donnees, s, count=1)
    assert n == 1
    return '<!-- Fait par outils/langues.py : ne pas modifier ici. -->\n'.join(s.split('\n', 1)[:1] + ['']) .rstrip('\n') + '\n' + s.split('\n', 1)[1]


def main():
    verifier = '--verifier' in sys.argv
    fr, source = lire('fr'), (SITE / 'index.html').read_text()
    code = (SITE / 'site.js').read_text() + (SITE / 'firmware.js').read_text() + (SITE / 'ecrans.js').read_text()
    sorties, manque = {}, []
    for l in LANGUES:
        if l == 'fr':
            continue
        t = lire(l)
        assert t.keys() == fr.keys(), (l, t.keys() ^ fr.keys())
        table = {fr[k]: t[k] for k in fr}
        mots = {f: v for f, v in table.items() if f != v and (f"'{f}'" in code or f'"{f}"' in code)}
        sorties[f'{l}/index.html'] = page(source, l, table, mots, manque)
    if manque:
        sys.exit('Phrases absentes de langues/fr.txt :\n' + '\n'.join(sorted(set(manque))))
    jour = datetime.date.today().isoformat()
    liens = ''.join(f'<xhtml:link rel="alternate" hreflang="{l}" href="{adresse(l)}"/>' for l in LANGUES) + f'<xhtml:link rel="alternate" hreflang="x-default" href="{adresse("en")}"/>'
    plan = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' + ''.join(f'  <url><loc>{adresse(l)}</loc><lastmod>{jour}</lastmod>{liens}</url>\n' for l in LANGUES) + '</urlset>\n'
    if not verifier:
        sorties['sitemap.xml'] = plan
    for nom, contenu in sorties.items():
        f = SITE / nom
        if verifier:
            if not f.exists() or f.read_text() != contenu:
                sys.exit(f'{nom} n’est plus à jour : lancer python3 outils/langues.py')
        else:
            f.parent.mkdir(exist_ok=True)
            f.write_text(contenu)
    print('Pages à jour :' if verifier else 'Pages faites :', ', '.join(sorties))


if __name__ == '__main__':
    main()
