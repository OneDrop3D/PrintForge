#!/usr/bin/env python3
"""Dit à Bing (et aux moteurs qui suivent IndexNow) que les pages du plan du site ont changé. À lancer après la mise en ligne."""
import json
import re
import urllib.request
from pathlib import Path

SITE = Path(__file__).parent.parent
CLE = '5de7f634ce10f51ac44d358c1da359e4'  # publique par nature : le fichier 5de7f634ce10f51ac44d358c1da359e4.txt du site prouve qu'il est à nous
pages = re.findall(r'<loc>(.*?)</loc>', (SITE / 'sitemap.xml').read_text())
corps = {'host': 'onedrop3d.github.io', 'key': CLE, 'keyLocation': f'https://onedrop3d.github.io/PrintForge/{CLE}.txt', 'urlList': pages}
req = urllib.request.Request('https://api.indexnow.org/indexnow', json.dumps(corps).encode(), {'Content-Type': 'application/json; charset=utf-8'})
with urllib.request.urlopen(req, timeout=60) as r:
    print(r.status, len(pages), 'adresses envoyées')
