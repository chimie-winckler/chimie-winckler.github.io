"""Index du moteur de recherche du site (page recherche.html).

  python3 outils/recherche.py               -> recherche-index.json (pages publiques)
  python3 outils/recherche.py MOTDEPASSE    -> idem + recherche-protege.enc (rubriques protégées,
                                                chiffré avec la même clé que les pages protégées)
Le fichier chiffré n'est réécrit que si son contenu change (évite d'alourdir l'historique).
Lancé automatiquement (partie publique) par .github/workflows/recherche.yml à chaque modification d'une page.
"""
import base64, glob, json, os, re, sys, urllib.parse
from bs4 import BeautifulSoup
import io, unicodedata
try:
    from pypdf import PdfReader
except ImportError:
    PdfReader = None

R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXCLUES = {'recherche.html', 'mentions-legales.html', 'autres.html'}
EXT = {'pdf': 'PDF', 'docx': 'Word', 'doc': 'Word', 'xlsx': 'Excel', 'pptx': 'PowerPoint', 'zip': 'ZIP', 'mp4': 'Vidéo'}

def propre(t):
    return re.sub(r'\s+', ' ', t or '').strip()

def titre_page(s):
    h1 = s.find('h1')
    if h1: return propre(h1.get_text())
    t = s.find('title'); return propre(t.get_text()).split(' – ')[0] if t else ''

def ancre(el):
    """id le plus proche (l'élément lui-même, un précédent titre ou un parent)."""
    for x in [el] + list(el.parents):
        if getattr(x, 'get', None) and x.get('id') and x.name not in ('main', 'body', 'div') or (getattr(x, 'get', None) and x.get('id') and x.name == 'div' and 'coffre' not in x.get('id')):
            return x['id']
    h = el.find_previous(['h2', 'h3', 'h4'], id=True)
    return h['id'] if h else ''

def extraire(page, main_html, ptitre, protege):
    s = BeautifulSoup(main_html, 'html.parser')
    for x in s(['script', 'style', 'noscript']): x.decompose()
    out = []
    def add(**e):
        e['z'] = 1 if protege else 0; out.append(e)
    # titres de sections
    for h in s.find_all(['h2', 'h3']):
        t = propre(h.get_text())
        if not t or len(t) > 160: continue
        txt = []
        for sib in h.next_siblings:
            if getattr(sib, 'name', None) in ('h2', 'h3'): break
            if hasattr(sib, 'get_text'): txt.append(sib.get_text(' '))
            if sum(map(len, txt)) > 400: break
        a = h.get('id') or ancre(h)
        add(k='section', t=t, p=ptitre, u=page + ('#' + a if a else ''), x=propre(' '.join(txt))[:260])
    # documents et liens
    vus = set()
    for a in s.find_all('a'):
        href = a.get('data-enc') or a.get('href') or ''
        if not href or href.startswith(('#', 'mailto:', 'tel:', 'javascript:')): continue
        for sp in a.select('.nbp, .doc-ico, .nouveau'): sp.decompose()
        t = propre(a.get_text(' '))
        duo = a.find_parent(class_='doc-duo')
        if duo and duo.select_one('.doc-titre'): t = propre(duo.select_one('.doc-titre').get_text()) + ' – ' + t
        if len(t) < 3 or t.startswith(('←', 'Retour')): continue
        base = urllib.parse.unquote(href.split('?')[0].split('#')[0])
        ext = base.rsplit('.', 1)[-1].lower() if '.' in base.rsplit('/', 1)[-1] else ''
        if ext == 'enc': ext = base[:-4].rsplit('.', 1)[-1].lower()
        if href.startswith('http'): kind = 'lien'
        elif ext in EXT: kind = EXT[ext]
        elif ext == 'html': kind = 'page'
        else: continue
        if a.get('data-enc'):
            an = ancre(a); u = page + ('#' + an if an else '')
        else: u = href
        src = '' if href.startswith('http') else base
        art = a.find_parent('article'); rub = None
        if art:
            num = art.select_one('.partie-num'); h3 = art.find(['h3', 'h4'])
            ctx = propre((num.get_text() + ' ' if num else '') + (h3.get_text() if h3 else ''))
        else:
            rub = a.find_previous(['h2', 'h3']); ctx = propre(rub.get_text()) if rub else ''
        cle = (t, u)
        if cle in vus: continue
        vus.add(cle)
        if kind == 'page' and u.split('#')[0] == page: continue
        add(k=kind, t=t, p=ptitre + (' › ' + ctx if ctx else ''), u=u, x='', _src=src)
    return out

MAIN = re.compile(r'(<main class="conteneur"[^>]*>)(.*?)(</main>)', re.S)

VIDES = set('''avec dans pour sont cette elle elles nous vous leur leurs plus moins tout tous toute toutes aussi alors ainsi entre sans sous chez donc mais comme être avoir fait faire peut doit dont lors après avant pendant selon même autre autres très bien quand quel quelle quels quelles ceux celle celles celui ainsi page pages figure document''' .split())
def mots_pdf(data):
    """Mots distincts (≥ 4 lettres) d'un PDF, pour trouver un document par son contenu."""
    if PdfReader is None: return ''
    try:
        r = PdfReader(io.BytesIO(data)); txt = ' '.join((pg.extract_text() or '') for pg in r.pages[:60])
    except Exception:
        return ''
    vus, out = set(), []
    for m in re.findall(r"[A-Za-zÀ-ÖØ-öø-ÿŒœ][A-Za-zÀ-ÖØ-öø-ÿŒœ0-9\-]{3,}", txt):
        m = m.lower().strip('-')
        n = unicodedata.normalize('NFD', m).encode('ascii', 'ignore').decode()
        if len(m) < 4 or n in VIDES or n in vus: continue
        vus.add(n); out.append(m)
    return ' '.join(out[:1500])

def contenu_docs(entrees, lire_pdf):
    cache = {}
    for e in entrees:
        if e['k'] != 'PDF' or '/FDS' in e.get('_src', '') : continue
        src = e.get('_src')
        if not src: continue
        if src not in cache:
            data = lire_pdf(src); cache[src] = mots_pdf(data) if data else ''
        if cache[src]: e['m'] = cache[src]
    for e in entrees: e.pop('_src', None)

def index_public():
    res = []
    for f in sorted(glob.glob(os.path.join(R, '*.html'))):
        page = os.path.basename(f)
        if page in EXCLUES: continue
        h = open(f, encoding='utf-8').read()
        doc = BeautifulSoup(h, 'html.parser'); pt = titre_page(doc)
        intro = doc.select_one('.bandeau .intro')
        res.append(dict(k='page', t=pt, p='', u=page, x=propre(intro.get_text())[:260] if intro else '', z=0))
        m = MAIN.search(h)
        if m and 'coffre-donnees' not in m.group(2):
            res += extraire(page, m.group(2), pt, False)
    return res

def index_protege(mdp):
    sys.path.insert(0, os.path.join(R, 'outils')); sys.dont_write_bytecode = True
    import coffre
    sel = base64.b64decode(open(coffre.SEL).read().strip()); k = coffre.cle(mdp, sel)
    res = []
    for p in coffre.pages():
        h = coffre.lire(p)
        if 'coffre-donnees' not in h: continue
        data = base64.b64decode(re.search(r'id="coffre-donnees">([^<]+)</script>', h).group(1))
        main = coffre.dechiffre(k, data).decode('utf-8').split(coffre.SEP)[0]
        res += extraire(p, main, titre_page(BeautifulSoup(h, 'html.parser')), True)
    return res, k, coffre

if __name__ == '__main__':
    pub = index_public()
    def lire_public(src):
        f = os.path.join(R, src)
        return open(f, 'rb').read() if os.path.exists(f) and not src.endswith('.enc') else None
    contenu_docs(pub, lire_public)
    json.dump(pub, open(os.path.join(R, 'recherche-index.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('public :', len(pub), 'entrées')
    if len(sys.argv) > 1:
        prot, k, coffre = index_protege(sys.argv[1])
        def lire_prive(src):
            f = os.path.join(R, src)
            if not os.path.exists(f): return None
            d = open(f, 'rb').read()
            return coffre.dechiffre(k, d) if src.endswith('.enc') else d
        contenu_docs(prot, lire_prive)
        neuf = json.dumps(prot, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        f = os.path.join(R, 'recherche-protege.enc'); ancien = None
        if os.path.exists(f):
            try: ancien = coffre.dechiffre(k, open(f, 'rb').read())
            except Exception: pass
        if ancien != neuf: open(f, 'wb').write(coffre.chiffre(k, neuf)); print('protégé :', len(prot), 'entrées (mis à jour)')
        else: print('protégé :', len(prot), 'entrées (inchangé)')
