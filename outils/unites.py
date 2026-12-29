"""Les textes d'une page, un par un : (début, fin, texte). Une unité est l'intérieur du plus grand élément qui contient directement du texte."""
from html.parser import HTMLParser
VIDES = {'meta', 'link', 'img', 'br', 'input', 'source', 'hr'}
ATTRS = ('alt', 'aria-label')


class Page(HTMLParser):
    def __init__(self, html):
        super().__init__(convert_charrefs=False)
        self.html, self.pile, self.unites = html, [], []
        self.lignes = [0]
        for l in html.split('\n'):
            self.lignes.append(self.lignes[-1] + len(l) + 1)
        self.feed(html)

    def ou(self):
        l, c = self.getpos()
        return self.lignes[l - 1] + c

    def handle_starttag(self, nom, attrs):
        brut = self.get_starttag_text()
        for a, v in attrs:
            if v and (a in ATTRS or (nom == 'meta' and a == 'content' and any(x in dict(attrs).get('name', '') + dict(attrs).get('property', '') for x in ('description', 'title', 'image:alt')))):
                i = self.ou() + brut.index(f'{a}="{v}"') + len(a) + 2
                self.unites.append((i, i + len(v), v))
        if nom not in VIDES and not brut.endswith('/>'):
            self.pile.append([nom, self.ou() + len(brut), False])

    def handle_startendtag(self, nom, attrs):
        pass

    def handle_data(self, d):
        if d.strip() and self.pile and not any(p[0] in ('script', 'style', 'svg') for p in self.pile):
            self.pile[-1][2] = True

    handle_entityref = handle_charref = lambda self, n: None

    def handle_endtag(self, nom):
        while self.pile:
            n, debut, texte = self.pile.pop()
            if n == nom:
                break
        fin = self.ou()
        if texte and not any(p[2] for p in self.pile):
            self.unites = [u for u in self.unites if not (debut <= u[0] and u[1] <= fin)]
            self.unites.append((debut, fin, self.html[debut:fin]))


def unites(html):
    return sorted(Page(html).unites)
