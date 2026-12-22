"""Envoie une notification ntfy pour chaque nouvelle annonce de annonces.html.

Usage :
  python outils/notifier.py <sha_avant>          (après un push : compare les annonces)
  python outils/notifier.py --manuel "Titre" "Message" [lien]
"""
import html, json, re, subprocess, sys, urllib.request, datetime

SUJET = "btsmch-chimie-winckler"
SITE = "https://chimie-winckler.github.io/"


def envoyer(titre, message, lien=SITE + "annonces.html", tags=("loudspeaker",)):
    corps = json.dumps({"topic": SUJET, "title": titre, "message": message,
                        "click": lien, "tags": list(tags)}).encode()
    req = urllib.request.Request("https://ntfy.sh/", data=corps,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        print("ntfy :", r.status, titre)


def texte(fragment):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", fragment))).strip()


def annonces(source):
    """{titre: (catégorie, premier paragraphe, data-fin)} pour chaque <section class="annonce …">."""
    res = {}
    for m in re.finditer(r'<section class="annonce[^"]*"([^>]*)>(.*?)</section>', source, re.S):
        attrs, corps = m.groups()
        h2 = re.search(r"<h2>(.*?)</h2>", corps, re.S)
        if not h2:
            continue
        cat = re.search(r'class="annonce-cat">(.*?)</span>', corps, re.S)
        p = re.search(r"<p[^>]*>(.*?)</p>", corps, re.S)
        fin = re.search(r'data-fin="([\d-]+)"', attrs)
        res[texte(h2.group(1))] = (texte(cat.group(1)) if cat else "",
                                   texte(p.group(1)) if p else "",
                                   fin.group(1) if fin else None)
    return res


def principal():
    if len(sys.argv) >= 4 and sys.argv[1] == "--manuel":
        lien = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4] else SITE
        envoyer(sys.argv[2], sys.argv[3], lien)
        return
    avant = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        ancien = subprocess.run(["git", "show", f"{avant}:annonces.html"], capture_output=True,
                                text=True, check=True).stdout if avant.strip("0") else ""
    except subprocess.CalledProcessError:
        ancien = ""
    if not ancien:
        print("Pas de version précédente lisible : aucune notification (évite d'envoyer toutes les annonces).")
        return
    nouveau = open("annonces.html", encoding="utf-8").read()
    vieux = annonces(ancien)
    auj = datetime.date.today().isoformat()
    for titre, (cat, para, fin) in annonces(nouveau).items():
        if titre in vieux or (fin and fin < auj):
            continue
        msg = para if len(para) <= 220 else para[:217].rsplit(" ", 1)[0] + "…"
        envoyer(f"{cat} : {titre}" if cat else titre, msg or "Nouvelle annonce sur le site.")


if __name__ == "__main__":
    principal()
