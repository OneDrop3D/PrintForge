#!/usr/bin/env python3
"""Fait les pages par sujet (firmware/, stylo/, essuie-buse/, comparatif/, installer/, themes/, mmu3/), toutes les traductions, les liens entre elles et sitemap.xml.

    python3 outils/langues.py [--verifier]

Les sources sont en français : index.html, et pages/<sujet>.txt qui prend la tête, la barre et le pied d'index.html.
Dans pages/ : {m} l'accueil, {p:stylo} un autre sujet, {i} les écrans, {s} les démonstrations, {r} le reste. langues/<langue>.txt donne une phrase par ligne, sous le même numéro que
langues/fr.txt ; « <a> » reprend le lien du français, « {v} » la version. Une phrase changée dans index.html et pas dans
fr.txt arrête tout : rien ne reste en français sans qu'on le sache. À relancer après chaque changement.
"""
import datetime
import json
import posixpath
import re
import sys
from pathlib import Path
from urllib.parse import urljoin

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from unites import unites

SITE = Path(__file__).parent.parent
BASE = 'https://onedrop3d.github.io/PrintForge/'
LANGUES = {'fr': ('Français', 'fr_FR'), 'en': ('English', 'en_GB'), 'de': ('Deutsch', 'de_DE'), 'es': ('Español', 'es_ES'), 'it': ('Italiano', 'it_IT'), 'pl': ('Polski', 'pl_PL'), 'cs': ('Čeština', 'cs_CZ')}
SUJETS = {'firmware': 'firmware', 'stylo': 'pen', 'essuie-buse': 'nozzle-wiper', 'comparatif': 'comparison', 'installer': 'install', 'themes': 'themes', 'mmu3': 'mmu3'}  # adresse en français : la même dans les autres langues
ARTICLE = 'help.prusa3d.com/article/'
APPLE = {'en': '', 'de': 'de-de/', 'es': 'es-es/', 'it': 'it-it/', 'pl': 'pl-pl/', 'cs': 'cs-cz/'}
ABONNEMENT = {'de': 'de/', 'es': 'es/', 'it': 'it/'}  # les langues que cette page d'Apple propose
VERSION = r'(?:<span data-version>)?\d+\.\d+\.\d+(?:\.\d+)?(?:</span>)?'
IDENTIQUES = {'GitHub', 'MMU3', 'PrintForge', 'PrintForge OS', 'Mac', 'Windows', 'Linux, AppImage', 'CORE One, One+, Gen2', 'CORE One L', 'CORE One INDX', 'CORE One L INDX', 'OneDrop3D', 'onedrop3d@gmail.com', 'CORE One', 'Wiper V2 (6d6178)', 'Wiper Remix (Ed)', 'Gantry Wiper (TheDarkHood)', 'Wiper corrected (p2xxx)', 'K2 Plus silicone (MarkG)', 'C1L Wiper (bkerler)', *(n for n, _ in LANGUES.values())}


def lire(langue):
    return dict(l.split(' ', 1) for l in (SITE / f'langues/{langue}.txt').read_text().splitlines() if l)


def dossier(l, sujet=''):
    return ('' if l == 'fr' else l + '/') + (sujet and (sujet if l == 'fr' else SUJETS[sujet]) + '/')


def adresse(l, sujet=''):
    return BASE + dossier(l, sujet)


def assembler(source, sujet):
    """La page d'un sujet, en français, avec les chemins d'index.html."""
    titre, resume, corps = (SITE / f'pages/{sujet}.txt').read_text().split('\n', 2)
    titre, resume = re.fullmatch(r'<title>(.*)</title>', titre)[1], re.search(r'content="([^"]*)"', resume)[1]
    s = re.sub(r'<title>.*?</title>', lambda m: f'<title>{titre}</title>', source, count=1)
    s = re.sub(r'(<meta (?:name="|property="og:)description" content=")[^"]*', lambda m: m[1] + resume, s)
    s = re.sub(r'(<meta property="og:title" content=")[^"]*', lambda m: m[1] + titre, s)
    for l in LANGUES:
        s = s.replace(f'hreflang="{l}" href="{adresse(l)}"', f'hreflang="{l}" href="{adresse(l, sujet)}"')
    s = s.replace(f'hreflang="x-default" href="{adresse("en")}"', f'hreflang="x-default" href="{adresse("en", sujet)}"')
    s = re.sub(r'<link rel="preload" href="images/[^>]*>\n|<script src="(?:ecrans|firmware)\.js"[^>]*></script>\n|<script>try\{.*?</script>\n', '', s)
    s = s.replace('href="#', 'href="{m}#').replace('class="saut" href="{m}#', 'class="saut" href="#').replace('href="./"><img', 'href="{m}"><img').replace(f'href="{sujet}/"', f'href="{sujet}/" aria-current="page"')
    s = s[:s.index('<main')] + '<main id="contenu">\n' + corps + s[s.index('</main>'):]
    s = s.replace('{i}', 'images/imprimante/').replace('{s}', 'scenes/').replace('{r}', '')
    return re.sub(r'\{p:([\w-]+)\}', r'\1/', s)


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


def page(source, langue, sujet, table, mots, manque):
    s, ici, sujets = source, dossier(langue, sujet), '|'.join(SUJETS)
    if table:
        for a, b, t in reversed(unites(source)):
            s = s[:a] + traduire(t, table, manque) + s[b:]
    vers = lambda cible: posixpath.relpath('/' + cible, '/' + ici) + ('/' if cible.endswith('/') or not cible else '')
    vers = (lambda f: lambda cible: './' if cible == ici else f(cible))(vers)
    if ici:
        s = s.replace('<html lang="fr">', f'<html lang="{langue}" data-racine="{vers("")}">', 1)
    def chemin(m):
        c = m[2]
        if c.startswith('{m}'):
            return m[1] + vers(dossier(langue)) + c[3:]
        if c == './' or re.fullmatch(r'\w\w/', c):  # le menu des langues, ou la marque de l'accueil
            return m[1] + (vers(dossier('fr' if c == './' else c[:-1], sujet)) if 'hreflang' in m[3] else './')
        if re.fullmatch(f'(?:{sujets})/', c):
            return m[1] + vers(dossier(langue, c[:-1]))
        if langue != 'fr':  # images et démonstrations ont une version par langue
            c = re.sub(r'^(images/imprimante|scenes)/', rf'\1/{langue}/', c)
        return m[1] + vers(c)
    s = re.sub(r'((?:src|href|srcset)=")(?!https?:|#|mailto:)([^"]*)("(?: hreflang)?)', lambda m: chemin(m) + m[3], s)
    s = s.replace('<span>Français</span></summary>', f'<span>{LANGUES[langue][0]}</span></summary>', 1)
    s = s.replace(f'<link rel="canonical" href="{BASE}">', f'<link rel="canonical" href="{BASE + ici}">', 1).replace(f'<meta property="og:url" content="{BASE}">', f'<meta property="og:url" content="{BASE + ici}">', 1)
    if langue != 'fr':
        s = s.replace('content="fr_FR"', f'content="{LANGUES[langue][1]}"', 1).replace('partage-printforge.jpg', f'partage/{langue}.jpg')
        s = s.replace(ARTICLE, f'help.prusa3d.com/{"" if langue == "en" else langue + "/"}article/')
        s = s.replace('support.apple.com/fr-fr/', 'support.apple.com/' + APPLE[langue]).replace('developer.apple.com/fr/', 'developer.apple.com/' + ABONNEMENT.get(langue, ''))
    titre = re.search(r'<title>(.*?)</title>', s)[1]
    resume = re.search(r'name="description" content="([^"]*)"', s)[1]
    def donnees(m):
        d = json.loads(m[1])
        for o in d['@graph']:
            if 'description' in o and table:
                o['description'] = table[o['description']]
            if o['@type'] == 'SoftwareApplication':
                o['url'] = adresse(langue, 'firmware' if o['@id'].endswith('#os') else '')
            if o['@type'] == 'BreadcrumbList':
                o['itemListElement'][1]['item'] = adresse(langue)
                if sujet:
                    o['itemListElement'].append({'@type': 'ListItem', 'position': 3, 'name': titre, 'item': BASE + ici})
        if sujet:
            d['@graph'].append({'@type': 'WebPage', '@id': BASE + ici, 'url': BASE + ici, 'name': titre, 'description': resume, 'inLanguage': langue, 'about': [{'@id': BASE + '#app'}, {'@id': BASE + '#os'}]})
        plus = '\n<script type="application/json" id="mots">' + json.dumps(mots, ensure_ascii=False, separators=(',', ':')) + '</script>' if mots else ''
        return '<script type="application/ld+json">' + json.dumps(d, ensure_ascii=False, separators=(',', ':')) + '</script>' + plus
    s, n = re.subn(r'<script type="application/ld\+json">(.*?)</script>', donnees, s, count=1)
    assert n == 1 and '{m}' not in s
    return s.replace('\n', '\n<!-- Fait par outils/langues.py : ne pas modifier ici. -->\n', 1)


def main():
    verifier = '--verifier' in sys.argv
    fr, source = lire('fr'), (SITE / 'index.html').read_text()
    code = (SITE / 'site.js').read_text() + (SITE / 'firmware.js').read_text() + (SITE / 'ecrans.js').read_text()
    sources = {'': source, **{p: assembler(source, p) for p in SUJETS}}
    sorties, manque = {dossier('fr', p) + 'index.html': page(sources[p], 'fr', p, None, None, manque=None) for p in SUJETS}, []
    for l in LANGUES:
        if l == 'fr':
            continue
        t = lire(l)
        assert t.keys() == fr.keys(), (l, t.keys() ^ fr.keys())
        table = {fr[k]: t[k] for k in fr}
        mots = {f: v for f, v in table.items() if f != v and (f"'{f}'" in code or f'"{f}"' in code)}
        for p, texte in sources.items():
            sorties[dossier(l, p) + 'index.html'] = page(texte, l, p, table, mots, manque)
    if manque:
        sys.exit('Phrases absentes de langues/fr.txt :\n' + '\n'.join(sorted(set(manque))))
    jour = datetime.date.today().isoformat()
    lien = lambda l, a: f'<xhtml:link rel="alternate" hreflang="{l}" href="{a}"/>'
    images = lambda f: ''.join(f'<image:image><image:loc>{i}</image:loc></image:image>' for i in dict.fromkeys(urljoin(BASE + f, x) for x in re.findall(r'<img [^>]*?\bsrc="([^"]+)"', sorties.get(f + 'index.html', source))))
    plan = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' + ''.join(f'  <url><loc>{adresse(l, p)}</loc><lastmod>{jour}</lastmod>' + ''.join(lien(x, adresse(x, p)) for x in LANGUES) + lien('x-default', adresse('en', p)) + images(dossier(l, p)) + '</url>\n' for p in sources for l in LANGUES) + '</urlset>\n'
    if not verifier:
        sorties['sitemap.xml'] = plan
    for nom, contenu in sorties.items():
        f = SITE / nom
        if verifier:
            if not f.exists() or f.read_text() != contenu:
                sys.exit(f'{nom} n’est plus à jour : lancer python3 outils/langues.py')
        else:
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text(contenu)
    print('Pages à jour :' if verifier else 'Pages faites :', ', '.join(sorties))


if __name__ == '__main__':
    main()
