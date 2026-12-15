# tests/test_appli.py — v1.00 — création : tests de l'appli VRAIE dans Chromium, avec Playwright.
#
# Lancement :  python3 tests/test_appli.py [--captures DOSSIER] [--zip ma-compta_vX_YY.zip]
#
# Ce qui est vérifié (protocole du projet) : parcours complet (guide, saisie rapide, annulation,
# modification, suppression), virements, mode « bouton », date du jour dans 2 fuseaux à 21 h et 0 h 30,
# hors ligne, mise à jour N → N+1 sans perte, sauvegarde → restauration identique, refus des sauvegardes
# invalides, CSV pour Excel, sauvegarde anonymisée, bouton « retour », raccourcis de l'icône,
# tailles d'écran (téléphone 412 et 360, PC demi-écran 728 à 125 %, plein écran 1536), texte 150 %,
# mode sombre, aucun défilement horizontal, aucune erreur de console, aucun appel réseau extérieur,
# et le même n° de version partout.
# v1.01 — + partager l'appli, bouton « Plus tard ». v1.02 — + donner son avis, soutenir l'appli, copie avant mise à jour.
# v1.03 — + contrastes mesurés (clair et sombre), retour d'avant restauration lancé depuis le guide.
# v1.04 — + 👥 duo (deux appareils qui s'envoient un fichier), réception par « Partager », fusion tout ou rien,
#         passage des données de la v1.03 au format 2, écrans du duo, textes pour PC.
# v1.05 — + jamais bloquée : données plus récentes (bouton, mise à jour automatique), fenêtre restée en retard.
# v1.06 — + périodes (Mois, Année, Tout, Du … au) dans Opérations et Stats, totaux qui suivent la recherche, filtre
#         Entrées / Sorties, détail du solde et aperçu dans l'écran du compte ; débordements mesurés sur la vraie
#         largeur de l'écran (sur téléphone, Chrome élargissait la page et le débordement passait inaperçu).
# Toutes les données sont FABRIQUÉES ici : jamais de vraies données.

import argparse
import datetime as dt
import functools
import http.server
import json
import mimetypes
import re
import shutil
import socketserver
import sys
import tempfile
import threading
import time
import traceback
import urllib.parse  # v1.02 — pour relire le lien « mailto » du message d'avis
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

RACINE = Path(__file__).resolve().parent.parent
SCHEMA = int(re.search(r"export const SCHEMA = (\d+);", (RACINE / "calcul.js").read_text(encoding="utf-8")).group(1))  # v1.04 — n° du format des données
mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("text/javascript", ".js")

TAILLES = {
    "telephone": dict(viewport={"width": 412, "height": 915}, device_scale_factor=2.625, is_mobile=True, has_touch=True),
    "petit-telephone": dict(viewport={"width": 360, "height": 740}, device_scale_factor=3, is_mobile=True, has_touch=True),
    # Le même, ouvert dans Chrome (barre d'adresse visible) : moins de hauteur. Le pavé doit rester entier.
    "petit-telephone-chrome": dict(viewport={"width": 360, "height": 620}, device_scale_factor=3, is_mobile=True, has_touch=True),
    "pc-demi-ecran": dict(viewport={"width": 728, "height": 720}, device_scale_factor=1.25),
    "pc-plein-ecran": dict(viewport={"width": 1536, "height": 740}, device_scale_factor=1.25),
}

LIRE_BASE = """async () => {
  const db = await new Promise((ok, ko) => { const r = indexedDB.open("ma-compta"); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  const res = {};
  for (const t of ["comptes", "categories", "operations"]) {
    res[t] = await new Promise((ok) => { const r = db.transaction(t).objectStore(t).getAll(); r.onsuccess = () => ok(r.result); });
  }
  await new Promise((ok) => {
    const tx = db.transaction("parametres");
    const m = tx.objectStore("parametres").get("meta");
    const g = tx.objectStore("parametres").get("reglages");
    tx.oncomplete = () => { res.meta = m.result; res.reglages = g.result; ok(); };
  });
  db.close();
  return res;
}"""


class Silencieux(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")  # comme un vrai serveur qui sert la dernière version
        super().end_headers()


class ServeurDiscret(socketserver.ThreadingTCPServer):
    """v1.04 — Une page fermée pendant qu'un fichier lui est envoyé (« Broken pipe ») n'est pas une erreur de l'appli : on se tait."""

    def handle_error(self, request, client_address):
        if isinstance(sys.exc_info()[1], (BrokenPipeError, ConnectionResetError)):
            return
        super().handle_error(request, client_address)


class Serveur:
    """Petit serveur local (python -m http.server) qui sert un dossier."""

    def __init__(self, dossier):
        socketserver.ThreadingTCPServer.allow_reuse_address = True
        self.srv = ServeurDiscret(("127.0.0.1", 0), functools.partial(Silencieux, directory=str(dossier)))  # v1.04 — sans le bruit des pages fermées
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.srv.server_address[1]}/"

    def arreter(self):
        self.srv.shutdown()
        self.srv.server_close()


class Session:
    """Un navigateur « propre » (stockage vide) + la surveillance des erreurs et du réseau."""

    def __init__(self, navigateur, serveur, taille="telephone", fuseau="America/Guadeloupe", sombre=False, heure=None):
        self.serveur = serveur
        self.ctx = navigateur.new_context(
            locale="fr-FR", timezone_id=fuseau, color_scheme="dark" if sombre else "light", accept_downloads=True, **TAILLES[taille]
        )
        self.problemes = []
        self.ctx.on("request", self._requete)
        self.page = self._surveiller(self.ctx.new_page())
        if heure is not None:
            self.page.clock.set_fixed_time(heure)

    def _surveiller(self, page):
        page.on("console", lambda m: self.problemes.append(f"console {m.type} : {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: self.problemes.append(f"erreur JavaScript : {e}"))
        return page

    def nouvelle_page(self, chemin=""):
        """Une 2e fenêtre de l'appli, dans le MÊME navigateur (même base) : comme l'appli installée + un onglet Chrome."""
        p = self._surveiller(self.ctx.new_page())
        p.goto(self.serveur.url + chemin)
        return p

    def _requete(self, req):
        if not (req.url.startswith(self.serveur.url) or req.url.startswith("blob:") or req.url.startswith("data:")):
            self.problemes.append(f"appel réseau EXTÉRIEUR : {req.url}")

    def ouvrir(self, chemin=""):
        self.page.goto(self.serveur.url + chemin)
        return self.page

    def fermer(self):
        self.ctx.close()
        if self.problemes:
            raise AssertionError("Problèmes relevés :\n  " + "\n  ".join(self.problemes))

    def base(self):
        return self.page.evaluate(LIRE_BASE)


# ----------------------------------------------------------------- gestes

def guide(page, solde="1234,56", nom="Compte perso"):
    page.wait_for_selector(".guide-titre")
    page.click("text=Commencer")
    page.fill("#guide-nom", nom)
    page.fill("#guide-solde", solde)
    page.click("text=Suivant")
    page.click("text=Suivant")
    page.click("text=Terminer")
    page.wait_for_selector(".solde-chiffre")


def exemples(page):
    page.wait_for_selector(".guide-titre")
    page.click("text=Essayer avec des exemples")
    page.wait_for_selector(".solde-chiffre")


def taper(page, montant):
    for t in montant:
        page.click(f'.touche[data-touche="{t}"]')


def saisir(page, montant, categorie, sens="depense", date=None):
    page.click(".onglet-plus")
    page.wait_for_selector(".pave")
    if sens != "depense":
        page.click(f'.segments [data-sens="{sens}"]')
    if date:
        page.click(f'[data-action="date"][data-date="{date}"]')
    taper(page, montant)
    page.click(f'.tuile[data-id="{categorie}"]')
    page.wait_for_selector(".saisie", state="detached")


def onglet(page, vue):
    page.click(f'.onglet[data-vue="{vue}"]')
    expect(page.locator(f'.onglet[data-vue="{vue}"]')).to_have_attribute("aria-current", "page")


def attendre(page, js, delai=15):
    """Attend qu'une condition (fonction JS) soit vraie, en l'interrogeant depuis Python.
    Pourquoi pas wait_for_function : la page interdit eval (règle de sécurité CSP), ce qui le fait échouer s'il doit patienter."""
    fin = time.time() + delai
    while time.time() < fin:
        if page.evaluate(js):
            return
        page.wait_for_timeout(100)
    raise AssertionError(f"condition jamais remplie en {delai} s : {js}")


def texte(page, selecteur):
    return page.inner_text(selecteur).replace(" ", " ").replace(" ", " ")


def sans_debordement(page, ou):
    # v1.06 — On compare à la VRAIE largeur de l'écran (360, 412, 728…), pas à window.innerWidth : sur un téléphone,
    # quand un élément déborde, Chrome élargit la page (innerWidth passe de 360 à 383) et le débordement passait inaperçu.
    ecran = page.viewport_size["width"]  # v1.06
    largeur = page.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
    assert max(largeur) <= ecran, f"défilement horizontal ({ou}) : {max(largeur)} px pour un écran de {ecran} px"  # v1.06
    # Un élément qui dépasse mais qui est coupé proprement par son parent (texte « … ») n'est pas un débordement.
    trop_larges = page.evaluate(
        """(ecran) => [...document.querySelectorAll('body *')].filter(e => {
            const r = e.getBoundingClientRect();
            if (!(r.width > 0 && (r.right > ecran + 1 || r.left < -1))) return false;
            if (getComputedStyle(e).position === 'fixed' || e.closest('.invisible')) return false;
            for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
              const ox = getComputedStyle(p).overflowX;
              if (ox !== 'visible') { const q = p.getBoundingClientRect(); if (q.right <= ecran + 1 && q.left >= -1) return false; }
            }
            return true;
          }).slice(0, 5).map(e => (e.className || e.tagName) + ' « ' + (e.textContent || '').trim().slice(0, 30) + ' »')""",
        ecran,  # v1.06
    )
    assert not trop_larges, f"élément qui sort de l'écran ({ou}) : {trop_larges}"
    # v1.06 — Ni qui sort de sa carte (.bloc) : un montant posé sur le bord de la carte, c'est un chevauchement.
    hors_carte = page.evaluate(
        """() => {
          const hors = [];
          for (const b of document.querySelectorAll('.bloc')) {
            const q = b.getBoundingClientRect();
            if (!q.width || b.closest('.invisible')) continue;
            for (const e of b.querySelectorAll('*')) {
              const r = e.getBoundingClientRect();
              if (r.width && (r.right > q.right + 1 || r.left < q.left - 1)) hors.push((e.className?.baseVal ?? e.className ?? e.tagName) + ' « ' + (e.textContent || '').trim().slice(0, 30) + ' »');
            }
          }
          return hors.slice(0, 5);
        }"""
    )
    assert not hors_carte, f"élément qui sort de sa carte ({ou}) : {hors_carte}"


def date_locale(page):
    return page.evaluate("(() => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x, i) => String(x).padStart(i ? 2 : 4, '0')).join('-'); })()")


def decaler(date, jours):
    return (dt.date.fromisoformat(date) + dt.timedelta(days=jours)).isoformat()


# ----------------------------------------------------------------- tests

def test_parcours_complet(nav, srv):
    s = Session(nav, srv)
    page = s.ouvrir()
    guide(page)
    assert texte(page, ".solde-chiffre") == "1 234,56 €"
    aujourdhui = date_locale(page)

    # Saisie rapide (mode B) : montant puis catégorie = enregistré.
    saisir(page, "12,50", "def-courses")
    expect(page.locator(".solde-chiffre")).to_have_text(re.compile("1.222,06.€"))
    ops = [o for o in s.base()["operations"] if not o["supprime"]]
    assert len(ops) == 1 and ops[0]["montant"] == -1250 and ops[0]["date"] == aujourdhui, ops
    assert isinstance(ops[0]["montant"], int)

    # ↶ Annuler juste après.
    page.click("#toast button")
    expect(page.locator(".solde-chiffre")).to_have_text(re.compile("1.234,56.€"))
    assert all(o["supprime"] for o in s.base()["operations"])

    # Dépense, entrée, dépense d'hier.
    saisir(page, "12,50", "def-courses")
    saisir(page, "1500", "def-salaire", sens="revenu")
    saisir(page, "3,2", "def-courses", date=decaler(aujourdhui, -1))
    addition = texte(page, ".addition")
    assert "+1 500,00 €" in addition and "−15,70 €" in addition and "+1 484,30 €" in addition, addition
    hier = [o for o in s.base()["operations"] if not o["supprime"] and o["montant"] == -320]
    assert hier and hier[0]["date"] == decaler(aujourdhui, -1), hier

    # Modifier une opération (12,50 → 15) depuis la liste.
    onglet(page, "operations")
    page.click('.ligne-op:has-text("12,50")')
    page.wait_for_selector(".pave")
    for _ in range(5):
        page.click('.touche[data-touche="⌫"]')
    taper(page, "15")
    page.click('[data-action="enregistrer"]')
    page.wait_for_selector(".saisie", state="detached")
    montants = sorted(o["montant"] for o in s.base()["operations"] if not o["supprime"])
    assert montants == [-1500, -320, 150000], montants

    # Supprimer, puis ↶ Annuler.
    page.click('.ligne-op:has-text("15,00")')
    page.click('[data-action="supprimer-op"]')
    page.wait_for_selector(".saisie", state="detached")
    assert sorted(o["montant"] for o in s.base()["operations"] if not o["supprime"]) == [-320, 150000]
    page.click("#toast button")
    page.wait_for_timeout(300)
    assert sorted(o["montant"] for o in s.base()["operations"] if not o["supprime"]) == [-1500, -320, 150000]

    # Double toucher sur une catégorie : UNE seule opération, et rien ne s'ouvre dessous.
    page.click(".onglet-plus")
    taper(page, "9")
    page.dblclick('.tuile[data-id="def-courses"]')
    page.wait_for_selector(".saisie", state="detached")
    page.mouse.click(200, 300)  # un 2e toucher un peu plus lent, là où était la grille
    assert page.locator(".saisie").count() == 0
    neuf = [o for o in s.base()["operations"] if o["montant"] == -900 and not o["supprime"]]
    assert len(neuf) == 1, f"double toucher : {len(neuf)} opérations enregistrées"
    page.click("#toast button")  # on annule ce test
    page.wait_for_timeout(300)

    # Un gros montant tient dans l'écran (il rétrécit au lieu d'être coupé).
    page.click(".onglet-plus")
    taper(page, "1234567,89")
    largeur = page.evaluate("(() => { const z = document.querySelector('#saisie-montant'); return [z.scrollWidth, z.clientWidth]; })()")
    assert largeur[0] <= largeur[1], f"gros montant coupé : {largeur}"
    page.keyboard.press("Escape")
    page.wait_for_selector(".saisie", state="detached")

    # Recherche dans le mois.
    page.fill('[data-champ="filtre-texte"]', "salaire")
    assert page.locator(".ligne-op").count() == 1
    page.fill('[data-champ="filtre-texte"]', "")

    # Les données restent après rechargement.
    # Solde = 1234,56 − 15 + 1500 : la dépense d'HIER est d'avant la date de départ du compte (aujourd'hui),
    # elle est donc déjà comprise dans le solde de départ (règle de calcul) — et l'écran le signale.
    page.reload()
    page.wait_for_selector(".solde-chiffre")
    assert texte(page, ".solde-chiffre") == "2 719,56 €", texte(page, ".solde-chiffre")
    onglet(page, "operations")
    assert "avant le départ" in texte(page, ".ligne-op:has-text('3,20')")
    s.fermer()


def test_virement(nav, srv):
    s = Session(nav, srv)
    page = s.ouvrir()
    guide(page, solde="1000")
    onglet(page, "reglages")
    page.click('[data-action="ajouter-compte"]')
    page.fill("#compte-nom", "Livret A")
    page.select_option("#compte-type", "livret")
    page.fill("#compte-solde", "500")
    page.click('[data-action="enregistrer-compte"]')
    page.wait_for_selector(".ecran", state="detached")
    page.click(".onglet-plus")
    page.click('.segments [data-sens="virement"]')
    taper(page, "100")
    page.click('[data-action="enregistrer"]')
    page.wait_for_selector(".saisie", state="detached")
    base = s.base()
    virements = [o for o in base["operations"] if o["lien_virement"]]
    assert len(virements) == 2 and sum(o["montant"] for o in virements) == 0, virements
    onglet(page, "accueil")
    accueil = texte(page, "#vue")
    assert "1 500,00 €" in accueil, "le total doit rester 1 500 €"
    assert "900,00 €" in accueil and "600,00 €" in accueil, accueil
    assert "Sorties\n0,00 €" in texte(page, ".addition"), "un virement n'est pas une sortie"
    onglet(page, "operations")
    assert page.locator(".ligne-op").count() == 1, "un virement = une seule ligne"
    assert "Compte perso → Livret A" in texte(page, ".ligne-op")
    s.fermer()


def test_mode_bouton(nav, srv):
    s = Session(nav, srv)
    page = s.ouvrir()
    guide(page)
    onglet(page, "reglages")
    page.check('input[value="bouton"]')
    page.wait_for_timeout(200)
    page.click(".onglet-plus")
    taper(page, "8")
    page.click('.tuile[data-id="def-restaurants"]')
    assert page.locator(".saisie").count() == 1, "en mode bouton, toucher la catégorie n'enregistre pas"
    assert not [o for o in s.base()["operations"]]
    page.click('[data-action="enregistrer-nouvelle"]')
    page.wait_for_timeout(300)
    assert page.locator(".saisie").count() == 1, "« Enregistrer + nouvelle » garde l'écran ouvert"
    assert texte(page, "#saisie-montant").startswith("0,00")
    taper(page, "2")
    page.click('.tuile[data-id="def-courses"]')
    page.click('[data-action="enregistrer"]')
    page.wait_for_selector(".saisie", state="detached")
    assert sorted(o["montant"] for o in s.base()["operations"]) == [-800, -200]
    s.fermer()


def test_fuseaux_et_minuit(nav, srv):
    # 29/10/2026 à 21 h et 30/10/2026 à 0 h 30, en heure de l'appareil : la date du jour ne doit pas sauter.
    cas = [
        ("America/Guadeloupe", dt.datetime(2026, 10, 30, 1, 0, tzinfo=dt.timezone.utc), "2026-10-29"),
        ("America/Guadeloupe", dt.datetime(2026, 10, 30, 4, 30, tzinfo=dt.timezone.utc), "2026-10-30"),
        ("Europe/Paris", dt.datetime(2026, 10, 29, 20, 0, tzinfo=dt.timezone.utc), "2026-10-29"),
        ("Europe/Paris", dt.datetime(2026, 10, 29, 23, 30, tzinfo=dt.timezone.utc), "2026-10-30"),
    ]
    for fuseau, instant, attendu in cas:
        s = Session(nav, srv, fuseau=fuseau, heure=instant)
        page = s.ouvrir()
        guide(page)
        saisir(page, "5", "def-courses")
        base = s.base()
        assert base["comptes"][0]["date_depart"] == attendu, (fuseau, instant, base["comptes"][0]["date_depart"])
        assert base["operations"][0]["date"] == attendu, (fuseau, instant, base["operations"][0]["date"])
        onglet(page, "operations")
        assert texte(page, ".jour-entete h2") == "Aujourd'hui", (fuseau, instant)
        s.fermer()


def test_hors_ligne(nav, srv):
    s = Session(nav, srv)
    page = s.ouvrir()
    guide(page)
    attendre(page, "() => navigator.serviceWorker.controller !== null")
    s.ctx.set_offline(True)
    page.reload()
    page.wait_for_selector(".solde-chiffre")
    saisir(page, "4,5", "def-courses")
    assert [o["montant"] for o in s.base()["operations"]] == [-450]
    onglet(page, "reglages")  # v1.01 — le QR code de « Partager l'appli » s'affiche aussi hors ligne
    page.click('[data-action="ouvrir-partage"]')
    attendre(page, "() => document.querySelector('.qr-partage img')?.complete === true")
    assert page.evaluate("document.querySelector('.qr-partage img').naturalWidth") > 0, "QR code absent hors ligne"
    s.ctx.set_offline(False)
    s.fermer()


def test_mise_a_jour(nav, _srv):
    """N → N+1 avec « Plus tard » (v1.01 : installée à la réouverture), puis N+1 → N+2 avec « Mettre à jour ».
    Les données restent intactes à chaque fois."""
    dossier = Path(tempfile.mkdtemp(prefix="maj-"))
    copie = dossier / "appli"
    shutil.copytree(RACINE, copie, ignore=shutil.ignore_patterns("tests", "__pycache__"))
    srv = Serveur(copie)

    def publier(ancienne, nouvelle):  # comme toi sur GitHub : une nouvelle version déposée
        for nom, motif, remplace in [("app.js", f'const VERSION = "{ancienne}"', f'const VERSION = "{nouvelle}"'), ("sw.js", f'"ma-compta-v{ancienne}"', f'"ma-compta-v{nouvelle}"')]:
            f = copie / nom
            contenu = f.read_text(encoding="utf-8")
            assert motif in contenu, f"{motif} introuvable dans {nom}"
            f.write_text(contenu.replace(motif, remplace), encoding="utf-8")

    def version_affichee(page):
        onglet(page, "reglages")
        return re.search(r"version (\S+)", texte(page, ".a-propos")).group(1)

    try:
        s = Session(nav, srv)
        page = s.ouvrir()
        guide(page)
        saisir(page, "7", "def-courses")
        attendre(page, "() => navigator.serviceWorker.controller !== null")
        v0 = re.search(r'const VERSION = "([\d.]+)"', (copie / "app.js").read_text(encoding="utf-8")).group(1)
        v1, v2 = f"{v0}-test", f"{v0}-test2"

        # 1) v1.01 — « Plus tard » : le bandeau se ferme, rien ne change tout de suite…
        publier(v0, v1)
        page.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update())")
        page.wait_for_selector('[data-action="plus-tard"]', timeout=15000)
        page.click('[data-action="plus-tard"]')
        expect(page.locator('[data-action="mettre-a-jour"]')).to_have_count(0)
        expect(page.locator("#toast")).to_contain_text("fermerez puis rouvrirez")
        assert version_affichee(page) == v0, "« Plus tard » ne doit rien installer tout de suite"
        # … et la nouvelle version s'installe d'elle-même quand on ferme complètement l'appli puis qu'on la rouvre.
        page.close()
        time.sleep(1.5)
        page = s.page = s.nouvelle_page()
        page.wait_for_selector(".solde-chiffre")
        assert version_affichee(page) == v1, "la version reportée doit s'installer à la réouverture"
        assert [o["montant"] for o in s.base()["operations"]] == [-700], "données perdues à la mise à jour"
        copie_maj = page.evaluate(COPIE_MAJ)  # v1.02 — 🛟 la copie faite au 1er lancement (« copie » = le dossier de l'appli, plus haut)
        assert copie_maj and copie_maj["de"] == v0 and copie_maj["vers"] == v1 and copie_maj["montants"] == [-700], copie_maj
        expect(page.locator('[data-action="revenir-avant-maj"]')).to_contain_text(f"juste avant la version {v1}")  # v1.02

        # 2) « Mettre à jour » : installation immédiate, données intactes.
        publier(v1, v2)
        page.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update())")
        page.wait_for_selector('[data-action="mettre-a-jour"]', timeout=15000)
        assert page.locator(".saisie").count() == 0
        with page.expect_event("load", timeout=15000):
            page.click('[data-action="mettre-a-jour"]')
        page.wait_for_selector(".solde-chiffre")
        assert version_affichee(page) == v2
        assert [o["montant"] for o in s.base()["operations"]] == [-700], "données perdues à la mise à jour"
        copie_maj2 = page.evaluate(COPIE_MAJ)  # v1.02 — une seule copie, remplacée à chaque mise à jour
        assert copie_maj2["de"] == v1 and copie_maj2["vers"] == v2 and copie_maj2["cree_le"] > copie_maj["cree_le"], copie_maj2
        s.fermer()
    finally:
        srv.arreter()
        shutil.rmtree(dossier, ignore_errors=True)


def test_sauvegarde_restauration(nav, srv, travail):
    s = Session(nav, srv, taille="pc-demi-ecran")
    page = s.ouvrir()
    exemples(page)
    avant = s.base()
    solde = texte(page, ".solde-chiffre")
    onglet(page, "reglages")
    with page.expect_download() as d:
        page.click('[data-action="sauvegarder-fichier"]')
    fichier = travail / d.value.suggested_filename
    d.value.save_as(fichier)
    assert re.fullmatch(r"ma-compta_sauvegarde_\d{4}-\d{2}-\d{2}\.json", fichier.name), fichier.name
    sauvegarde = json.loads(fichier.read_text(encoding="utf-8"))
    assert sauvegarde["format"] == "ma-compta" and sauvegarde["schema"] == SCHEMA  # v1.04 — le n° de format lu dans calcul.js
    assert len(sauvegarde["operations"]) == len(avant["operations"])
    assert s.base()["meta"]["derniere_sauvegarde"], "la date de dernière sauvegarde doit être notée"

    # Anonymisée : plus aucun libellé d'origine.
    with page.expect_download() as d:
        page.click('[data-action="exporter-anonyme"]')
    anonyme = travail / d.value.suggested_filename
    d.value.save_as(anonyme)
    contenu = anonyme.read_text(encoding="utf-8")
    for secret in ["Supermarché", "Loyer", "Compte courant", "Livret A"]:
        assert secret not in contenu, f"« {secret} » visible dans la sauvegarde anonymisée"
    s.fermer()

    # Restauration sur un appareil « neuf » : identique.
    s2 = Session(nav, srv, taille="pc-demi-ecran")
    page = s2.ouvrir()
    page.wait_for_selector(".guide-titre")
    with page.expect_file_chooser() as fc:
        page.click("text=J'ai une sauvegarde")
    fc.value.set_files(str(fichier))
    page.click('#dialogue [data-reponse="oui"]')
    page.wait_for_selector(".solde-chiffre")
    assert texte(page, ".solde-chiffre") == solde
    apres = s2.base()
    for t in ["comptes", "categories", "operations"]:
        cle = lambda x: x["id"]
        assert sorted(apres[t], key=cle) == sorted(avant[t], key=cle), f"table {t} différente après restauration"

    # Refus clairs : format plus récent, fichier étranger.
    onglet(page, "reglages")
    futur = travail / "futur.json"
    futur.write_text(json.dumps({**sauvegarde, "schema": 99}), encoding="utf-8")
    with page.expect_file_chooser() as fc:
        page.click('[data-action="restaurer"]')
    fc.value.set_files(str(futur))
    expect(page.locator("#dialogue")).to_contain_text("version plus récente")
    page.click('#dialogue [data-reponse="ok"]')
    etranger = travail / "etranger.json"
    etranger.write_text('{"bonjour": 1}', encoding="utf-8")
    with page.expect_file_chooser() as fc:
        page.click('[data-action="restaurer"]')
    fc.value.set_files(str(etranger))
    expect(page.locator("#dialogue")).to_contain_text("n'est pas une sauvegarde")
    page.click('#dialogue [data-reponse="ok"]')

    # Restaurer l'anonymisée : avertissement, puis « revenir à l'état d'avant » remet tout.
    with page.expect_file_chooser() as fc:
        page.click('[data-action="restaurer"]')
    fc.value.set_files(str(anonyme))
    expect(page.locator("#dialogue")).to_contain_text("ANONYMISÉE")
    page.click('#dialogue [data-reponse="oui"]')
    page.wait_for_selector(".solde-chiffre")
    assert all(c["nom"].startswith("Compte ") for c in s2.base()["comptes"])
    onglet(page, "reglages")
    page.click('[data-action="annuler-restauration"]')
    page.click('#dialogue [data-reponse="oui"]')
    page.wait_for_selector(".solde-chiffre")
    assert sorted(c["nom"] for c in s2.base()["comptes"]) == ["Compte courant", "Livret A"]
    s2.fermer()


def test_csv(nav, srv, travail):
    s = Session(nav, srv, taille="pc-demi-ecran")
    page = s.ouvrir()
    guide(page)
    page.click(".onglet-plus")
    page.keyboard.type("1234,56")  # au clavier du PC
    page.click('[data-action="details"]')
    page.fill('[data-champ="saisie-libelle"]', '=1+1 "test"; ok')
    page.click('.tuile[data-id="def-logement"]')
    page.wait_for_selector(".saisie", state="detached")
    onglet(page, "reglages")
    with page.expect_download() as d:
        page.click('[data-action="exporter-csv"]')
    brut = d.value.path().read_bytes()
    assert brut.startswith(b"\xef\xbb\xbf"), "BOM UTF-8 absent"
    lignes = brut[3:].decode("utf-8").split("\r\n")
    assert lignes[0] == "Date;Compte;Type;Catégorie;Libellé;Tiers;Moyen;Montant;Note;Pointée", lignes[0]
    champs = lignes[1].split(";")
    assert re.fullmatch(r"\d{2}/\d{2}/\d{4}", champs[0]), champs[0]
    assert lignes[1].endswith(";-1234,56;;"), lignes[1]
    assert "\"'=1+1 \"\"test\"\"; ok\"" in lignes[1], lignes[1]
    assert lignes[-1] == "", "le fichier doit finir par un retour à la ligne CRLF"
    s.fermer()


def test_retour_et_raccourcis(nav, srv):
    s = Session(nav, srv)
    page = s.ouvrir()
    guide(page)
    page.click(".onglet-plus")
    page.wait_for_selector(".pave")
    page.go_back()  # le bouton « retour » d'Android
    page.wait_for_selector(".saisie", state="detached")
    assert page.locator(".solde-chiffre").count() == 1, "le retour doit fermer la saisie, pas quitter l'appli"
    onglet(page, "operations")
    page.go_back()
    expect(page.locator('.onglet[data-vue="accueil"]')).to_have_attribute("aria-current", "page")
    s.ouvrir("?saisie=entree")  # raccourci « ➕ Entrée » de l'icône
    page.wait_for_selector(".pave")
    assert page.get_attribute('.segments [data-sens="revenu"]', "aria-pressed") == "true"
    assert "saisie" not in page.url, "l'adresse doit être nettoyée"
    s.fermer()


def telecharger_sauvegarde(page):
    """Touche « Sauvegarder dans un fichier » (Réglages) et renvoie le contenu de la sauvegarde."""
    onglet(page, "reglages")
    with page.expect_download() as d:
        page.click('[data-action="sauvegarder-fichier"]')
    return json.loads(d.value.path().read_text(encoding="utf-8"))


def restaurer_au_guide(page, fichier, attendu=None):
    """Depuis le guide d'un appareil neuf : « J'ai une sauvegarde » → fichier → (texte attendu dans la confirmation) → Restaurer."""
    page.wait_for_selector(".guide-titre")
    with page.expect_file_chooser() as fc:
        page.click("text=J'ai une sauvegarde")
    fc.value.set_files(str(fichier))
    if attendu:
        expect(page.locator("#dialogue")).to_contain_text(attendu)
    page.click('#dialogue [data-reponse="oui"]')
    page.wait_for_selector(".solde-chiffre")


def test_annuler_sans_piege(nav, srv):
    """Relecture n°1 : le « ↶ Annuler » ne se retrouve jamais sous le doigt par erreur."""
    s = Session(nav, srv)
    page = s.ouvrir()
    guide(page)
    saisir(page, "12,50", "def-courses")
    expect(page.locator("#toast")).to_be_visible()
    page.click(".onglet-plus")  # on enchaîne aussitôt une autre saisie…
    page.wait_for_selector(".pave")
    assert page.locator("#toast").is_hidden(), "le « ↶ Annuler » doit disparaître quand un nouvel écran s'ouvre"
    page.click('.segments [data-sens="revenu"]')  # … et on touche « Entrée », là où le message aurait pu être
    assert page.get_attribute('.segments [data-sens="revenu"]', "aria-pressed") == "true"
    assert len([o for o in s.base()["operations"] if not o["supprime"]]) == 1, "la dépense a été annulée par erreur"
    page.keyboard.press("Escape")
    page.wait_for_selector(".saisie", state="detached")

    # Mode « bouton » : après « Enregistrer + nouvelle », le message se pose SUR le montant, jamais sur un bouton.
    onglet(page, "reglages")
    page.check('input[value="bouton"]')
    page.wait_for_timeout(200)
    page.click(".onglet-plus")
    taper(page, "8")
    page.click('.tuile[data-id="def-restaurants"]')
    page.click('[data-action="enregistrer-nouvelle"]')
    statut = page.locator("#saisie-statut")
    expect(statut).to_be_visible()
    expect(statut).to_contain_text("Annuler")
    boite = statut.bounding_box()
    zone = page.locator(".saisie-montant-zone").bounding_box()
    assert boite["y"] >= zone["y"] - 1 and boite["y"] + boite["height"] <= zone["y"] + zone["height"] + 1, "le message déborde de la zone du montant"
    for b in page.locator(".saisie button").all():
        r = b.bounding_box()
        if not r or b.evaluate("e => e.closest('#saisie-statut') !== null"):
            continue
        dessus = not (r["y"] >= boite["y"] + boite["height"] or r["y"] + r["height"] <= boite["y"] or r["x"] >= boite["x"] + boite["width"] or r["x"] + r["width"] <= boite["x"])
        assert not dessus, f"le message recouvre le bouton « {b.inner_text()} »"
    statut.locator("button").click()  # ↶ Annuler
    expect(statut).to_contain_text("annulée")
    assert [o["montant"] for o in s.base()["operations"] if not o["supprime"]] == [-1250]
    taper(page, "3")  # on tape : le message s'efface, le montant se voit
    expect(statut).to_be_hidden()
    s.fermer()


def test_double_toucher(nav, srv):
    """Relecture n°3 : un double toucher n'enregistre jamais deux fois, et ne fait pas sortir de l'appli."""
    s = Session(nav, srv)
    page = s.ouvrir()
    page.wait_for_selector(".guide-titre")
    page.click("text=Commencer")
    page.fill("#guide-solde", "100")
    page.click("text=Suivant")
    page.click("text=Suivant")
    page.dblclick("text=Terminer")
    page.wait_for_selector(".solde-chiffre")
    page.wait_for_timeout(300)
    assert len(s.base()["comptes"]) == 1, "double toucher sur « Terminer » : 2 comptes créés"
    onglet(page, "reglages")
    page.click('[data-action="ajouter-compte"]')
    page.fill("#compte-nom", "Livret A")
    page.dblclick('[data-action="enregistrer-compte"]')
    page.wait_for_timeout(500)
    assert sorted(c["nom"] for c in s.base()["comptes"]) == ["Compte courant", "Livret A"], "double toucher sur « Enregistrer » : compte en double"
    assert page.url.startswith(srv.url), "le double toucher a fait sortir de l'appli"
    expect(page.locator('.onglet[data-vue="reglages"]')).to_have_attribute("aria-current", "page")
    s.fermer()


def test_exemple_restaure_par_erreur(nav, srv, travail):
    """Relecture n°2 : vraies données remplacées par une sauvegarde d'EXEMPLE, puis « Effacer et commencer » :
    la copie de sécurité survit, et le guide propose d'y revenir."""
    ex = Session(nav, srv, taille="pc-demi-ecran")
    page = ex.ouvrir()
    exemples(page)
    fichier = travail / "exemple.json"
    fichier.write_text(json.dumps(telecharger_sauvegarde(page)), encoding="utf-8")
    ex.fermer()

    s = Session(nav, srv, taille="pc-demi-ecran")
    page = s.ouvrir()
    guide(page, solde="1000", nom="Mon vrai compte")
    saisir(page, "5", "def-courses")
    onglet(page, "reglages")
    with page.expect_file_chooser() as fc:
        page.click('[data-action="restaurer"]')
    fc.value.set_files(str(fichier))
    expect(page.locator("#dialogue")).to_contain_text("EXEMPLE")  # l'avertissement
    page.click('#dialogue [data-reponse="oui"]')
    page.click('[data-action="effacer-exemples"]')
    page.click('#dialogue [data-reponse="oui"]')
    page.wait_for_selector(".guide-titre")
    page.click('[data-action="annuler-restauration"]')  # 🛟 proposé dès le guide
    page.click('#dialogue [data-reponse="oui"]')
    page.wait_for_selector(".solde-chiffre")
    base = s.base()
    assert [c["nom"] for c in base["comptes"]] == ["Mon vrai compte"], base["comptes"]
    assert [o["montant"] for o in base["operations"] if not o["supprime"]] == [-500]
    assert texte(page, ".solde-chiffre") == "995,00 €", texte(page, ".solde-chiffre")
    s.fermer()


def test_effacer_previent(nav, srv):
    """« Effacer et commencer » prévient si des opérations ont été notées pour de vrai par-dessus les exemples."""
    s = Session(nav, srv)
    page = s.ouvrir()
    exemples(page)
    saisir(page, "7", "def-courses")
    page.click('[data-action="effacer-exemples"]')
    expect(page.locator("#dialogue")).to_contain_text("1 opération que vous avez notée vous-même sera effacée")
    page.click('#dialogue [data-reponse="non"]')
    assert any(o["montant"] == -700 and not o["supprime"] for o in s.base()["operations"])
    s.fermer()


def test_reglages_abimes(nav, srv, travail):
    """Relecture n°4 : une sauvegarde aux réglages abîmés ne bloque jamais l'appli."""
    s = Session(nav, srv, taille="pc-demi-ecran")
    page = s.ouvrir()
    exemples(page)
    sauvegarde = telecharger_sauvegarde(page)
    s.fermer()
    sauvegarde["reglages"] = {"jour_debut_mois": None, "theme": "violet", "taille_texte": 999, "mode_saisie": 3}
    abimee = travail / "reglages_abimes.json"
    abimee.write_text(json.dumps(sauvegarde), encoding="utf-8")
    s2 = Session(nav, srv, taille="pc-demi-ecran")
    page = s2.ouvrir()
    restaurer_au_guide(page, abimee)
    page.reload()
    page.wait_for_selector(".solde-chiffre")  # pas bloquée sur « Chargement… »
    r = s2.base()["reglages"]
    assert (r["jour_debut_mois"], r["mode_saisie"], r["theme"], r["taille_texte"]) == (1, "rapide", "auto", 100), r
    s2.fermer()


def test_copie_securite_atomique(nav, srv):
    """Relecture n°5 : si le remplacement échoue, l'ancienne copie de sécurité n'est pas écrasée, les données non plus."""
    s = Session(nav, srv)
    page = s.ouvrir()
    guide(page)
    saisir(page, "5", "def-courses")
    r = page.evaluate(
        """async () => {
      const S = await import("./stockage.js");
      await S.ecrireCopieSecurite("avant-restauration", { marque: "ancienne" });
      let echec = false;
      try {
        // une opération SANS identifiant : la base la refuse, toute l'opération doit être annulée
        await S.remplacerTout({ comptes: [], categories: [], operations: [{ sans_id: true }], recurrences: [], budgets: [], regles: [], reglages: {} }, {}, { cle: "avant-restauration", contenu: { marque: "nouvelle" } });
      } catch { echec = true; }
      const copie = await S.lireCopieSecurite("avant-restauration");
      return { echec, marque: copie && copie.contenu.marque };
    }"""
    )
    assert r == {"echec": True, "marque": "ancienne"}, r
    assert [o["montant"] for o in s.base()["operations"]] == [-500], "les données ont changé malgré l'échec"
    s.fermer()


def test_deux_fenetres(nav, srv):
    """Relecture n°6 : l'appli ouverte deux fois (appli installée + onglet) : chaque fenêtre voit ce que l'autre écrit."""
    s = Session(nav, srv)
    a = s.ouvrir()
    b = s.nouvelle_page()
    b.wait_for_selector(".guide-titre")
    guide(a, solde="100")
    b.wait_for_selector(".solde-chiffre")  # B quitte son guide toute seule
    saisir(a, "5", "def-courses")
    expect(b.locator(".solde-chiffre")).to_have_text(re.compile("95,00"))  # B voit la dépense sans recharger
    assert [o["montant"] for o in telecharger_sauvegarde(b)["operations"]] == [-500], "la sauvegarde faite depuis B a oublié la dépense"
    # Modifier dans B une opération supprimée entre-temps dans A : refus clair, rien n'est ressuscité.
    onglet(b, "operations")
    b.click(".ligne-op")
    b.wait_for_selector(".pave")
    onglet(a, "operations")
    a.click(".ligne-op")
    a.click('[data-action="supprimer-op"]')
    a.wait_for_selector(".saisie", state="detached")
    b.wait_for_timeout(400)
    b.click('[data-action="enregistrer"]')
    expect(b.locator("#toast")).to_contain_text("supprimée entre-temps")
    assert all(o["supprime"] for o in s.base()["operations"]), "l'opération supprimée a été ressuscitée"
    s.fermer()


def test_virement_incomplet(nav, srv, travail):
    """Relecture n°7 : un virement à moitié (sauvegarde abîmée) est signalé, puis supprimable."""
    s = Session(nav, srv, taille="pc-demi-ecran")
    page = s.ouvrir()
    exemples(page)
    sauvegarde = telecharger_sauvegarde(page)
    s.fermer()
    jambe = [o for o in sauvegarde["operations"] if o["lien_virement"] and o["montant"] > 0][-1]
    sauvegarde["operations"].remove(jambe)  # il ne reste que le départ du virement
    abimee = travail / "virement_abime.json"
    abimee.write_text(json.dumps(sauvegarde), encoding="utf-8")
    s2 = Session(nav, srv, taille="pc-demi-ecran")
    page = s2.ouvrir()
    restaurer_au_guide(page, abimee, attendu="incomplet")
    onglet(page, "operations")
    auj = date_locale(page)
    ecart = (int(auj[:4]) - int(jambe["date"][:4])) * 12 + int(auj[5:7]) - int(jambe["date"][5:7])
    for _ in range(ecart):
        page.click('[data-action="mois-prec"][data-cible="ops"]')
    page.click('.ligne-op:has-text("→")')
    expect(page.locator("#dialogue")).to_contain_text("Virement incomplet")
    page.click('#dialogue [data-reponse="oui"]')
    expect(page.locator("#toast")).to_contain_text("supprimé")
    restes = [o for o in s2.base()["operations"] if o["lien_virement"] == jambe["lien_virement"]]
    assert len(restes) == 1 and restes[0]["supprime"], restes
    s2.fermer()


def test_partage(nav, srv):
    """v1.01 — Partager l'appli : message signé du prénom, boutons Partager et Copier, QR code ;
    le prénom reste sur l'appareil et ne part ni dans la sauvegarde ni dans la sauvegarde anonymisée."""
    s = Session(nav, srv)
    s.ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=srv.url.rstrip("/"))
    # On remplace la feuille de partage du téléphone par un « espion » qui note ce qui aurait été envoyé.
    s.page.add_init_script("navigator.share = (d) => { window.__partage = d; return Promise.resolve(); }; navigator.canShare = () => false;")
    page = s.ouvrir()
    guide(page)
    onglet(page, "reglages")
    page.click('[data-action="ouvrir-partage"]')
    page.wait_for_selector("#message-partage")
    expect(page.locator("#message-partage")).to_contain_text("Salut ! Je te partage")  # pas encore de prénom
    page.fill('[data-champ="partage-prenom"]', "  Rocco ")
    expect(page.locator("#message-partage")).to_contain_text("Salut, c'est Rocco ! Je te partage")
    page.click('[data-action="partager-appli"]')
    partage = page.evaluate("window.__partage")
    assert set(partage) == {"text"}, f"seul le texte doit partir (sinon le lien apparaît deux fois) : {partage}"
    assert partage["text"].startswith("Salut, c'est Rocco ! "), partage["text"][:40]
    assert "👉 https://ma-compta-perso.github.io/\n" in partage["text"]
    page.click('[data-action="copier-message"]')
    expect(page.locator("#toast")).to_contain_text("Message copié")
    assert page.evaluate("navigator.clipboard.readText()") == partage["text"], "le message copié diffère du message partagé"
    qr = page.evaluate("(() => { const i = document.querySelector('.qr-partage img'); return [i.complete, i.naturalWidth]; })()")
    assert qr[0] and qr[1] > 0, f"QR code non affiché : {qr}"
    page.keyboard.press("Escape")
    page.wait_for_selector("#message-partage", state="detached")
    # Le prénom (nettoyé) est gardé sur l'appareil…
    page.reload()
    page.wait_for_selector(".solde-chiffre")
    onglet(page, "reglages")
    page.click('[data-action="ouvrir-partage"]')
    assert page.input_value('[data-champ="partage-prenom"]') == "Rocco"
    page.keyboard.press("Escape")
    page.wait_for_selector("#message-partage", state="detached")
    # … mais ne part ni dans la sauvegarde, ni dans la sauvegarde anonymisée.
    for action in ["sauvegarder-fichier", "exporter-anonyme"]:
        with page.expect_download() as d:
            page.click(f'[data-action="{action}"]')
        assert "Rocco" not in d.value.path().read_text(encoding="utf-8"), f"le prénom est parti dans « {action} »"
    s.fermer()

    # Navigateur sans partage (ex. Chrome sur Linux) : seul « Copier » est proposé, en bouton principal.
    s2 = Session(nav, srv, taille="pc-demi-ecran")
    s2.page.add_init_script("delete Navigator.prototype.share;")
    page = s2.ouvrir()
    guide(page)
    onglet(page, "reglages")
    page.click('[data-action="ouvrir-partage"]')
    page.wait_for_selector("#message-partage")
    assert page.locator('[data-action="partager-appli"]').count() == 0
    assert "btn-principal" in page.get_attribute('[data-action="copier-message"]', "class")
    s2.fermer()


def adresse_editeur():
    """v1.02 — L'adresse de l'éditeur, recomposée à partir de app.js (elle n'est écrite en clair NULLE PART, même ici)."""
    app = (RACINE / "app.js").read_text(encoding="utf-8")
    morceaux = re.search(r'const EDITEUR_MAIL = \[([^\]]+)\]\.join\("@"\);', app).group(1)
    return "@".join(re.findall(r'"([^"]+)"', morceaux))


def surveiller_lien(page, selecteur):
    """v1.02 — Note si l'appli a arrêté le lien (message vide), puis l'arrête de toute façon : pendant les tests,
    on ne lance jamais la vraie messagerie. L'écouteur est sur window : il passe APRÈS celui de l'appli."""
    page.evaluate(
        """(sel) => window.addEventListener('click', (e) => {
          if (e.target.closest(sel)) { window.__lienArrete = e.defaultPrevented; e.preventDefault(); }
        })""",
        selecteur,
    )


def test_avis(nav, srv):
    """v1.02 — Donner mon avis : l'appli prépare le message, ne l'envoie jamais elle-même, n'y met aucun chiffre ;
    le lien « mailto » porte exactement l'aperçu ; un message vide ne part pas ; le texte survit à un redessin."""
    s = Session(nav, srv)
    s.ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=srv.url.rstrip("/"))
    s.page.add_init_script("navigator.share = (d) => { window.__partage = d; return Promise.resolve(); }; navigator.canShare = () => false;")
    page = s.ouvrir()
    guide(page, solde="1234,56", nom="Compte secret")
    saisir(page, "42,5", "def-courses")
    onglet(page, "reglages")
    page.click('[data-action="ouvrir-avis"]')
    page.wait_for_selector("#apercu-avis")
    surveiller_lien(page, "#avis-mail")
    expect(page.locator('[data-action="genre-avis"][aria-pressed="true"]')).to_have_attribute("data-genre", "idee")
    expect(page.locator("#avis-note")).to_be_hidden()

    # Message vide : le lien est arrêté, et on le dit ; Copier et Partager refusent aussi.
    page.click("#avis-mail")
    expect(page.locator("#toast")).to_contain_text("Écrivez d'abord")
    assert page.evaluate("window.__lienArrete") is True, "un message vide ne doit pas ouvrir la messagerie"
    for action in ["copier-avis", "partager-avis"]:
        page.evaluate("document.querySelector('#toast').textContent = ''")
        page.click(f'[data-action="{action}"]')
        expect(page.locator("#toast")).to_contain_text("Écrivez d'abord")
    assert page.evaluate("window.__partage") is None

    # Une idée, puis un avis noté 4/5 (le texte tapé reste en changeant de genre).
    page.fill("#avis-texte", "Pouvoir trier par montant")
    expect(page.locator("#apercu-avis")).to_contain_text("💡 Une idée pour Ma Compta Perso")
    expect(page.locator("#apercu-avis")).to_contain_text("Pouvoir trier par montant")
    page.click('[data-genre="avis"]')
    expect(page.locator("#avis-note")).to_be_visible()
    page.click('[data-note="4"]')
    expect(page.locator("#apercu-avis")).to_contain_text("Ma note : ★★★★☆ (4/5)")
    page.click('[data-note="4"]')  # la même étoile retouchée : plus de note
    expect(page.locator("#apercu-avis")).not_to_contain_text("Ma note")
    page.click('[data-note="5"]')
    assert page.input_value("#avis-texte") == "Pouvoir trier par montant"

    # Un problème : infos techniques jointes, la note ne compte plus.
    page.click('[data-genre="probleme"]')
    expect(page.locator("#avis-note")).to_be_hidden()
    apercu = page.evaluate("document.querySelector('#apercu-avis').textContent")
    version = re.search(r'const VERSION = "([\d.]+)"', (RACINE / "app.js").read_text(encoding="utf-8")).group(1)
    assert apercu.startswith("🐞 Un problème dans Ma Compta Perso\n\nPouvoir trier par montant\n"), apercu
    assert f"Version {version} · " in apercu and "écran 412 × 915" in apercu and "★" not in apercu, apercu

    # Le lien = l'aperçu, au caractère près, vers l'adresse de l'éditeur ; aucun chiffre, aucun nom de compte.
    href = page.get_attribute("#avis-mail", "href")
    destinataire, _, requete = href.removeprefix("mailto:").partition("?")
    assert destinataire == adresse_editeur() == page.inner_text(".adresse"), destinataire
    params = urllib.parse.parse_qs(requete)
    assert params["subject"] == [f"Ma Compta Perso – problème (v{version})"], params["subject"]
    corps = params["body"][0]
    assert corps == apercu.replace("\n", "\r\n"), "le lien mailto doit porter exactement l'aperçu"
    for secret in ["Compte secret", "1 234,56", "1234,56", "1 192,06", "42,5"]:
        assert secret not in corps, f"« {secret} » ne doit jamais partir dans un avis"
    page.click("#avis-mail")
    assert page.evaluate("window.__lienArrete") is False, "un vrai message doit ouvrir la messagerie"
    expect(page.locator("#toast")).to_contain_text("Votre messagerie s'ouvre")

    # Copier et Partager donnent le même message.
    page.click('[data-action="copier-avis"]')
    expect(page.locator("#toast")).to_contain_text("Message copié")
    assert page.evaluate("navigator.clipboard.readText()") == apercu
    page.click('[data-action="partager-avis"]')
    assert page.evaluate("window.__partage") == {"text": apercu}

    # Une autre fenêtre écrit dans la base : l'écran est redessiné, le texte et le genre restent.
    page.evaluate("document.querySelector('#avis-texte').dataset.ancien = '1'")
    b = s.nouvelle_page()
    b.wait_for_selector(".solde-chiffre")
    saisir(b, "1", "def-courses")
    attendre(page, "() => { const t = document.querySelector('#avis-texte'); return t && !t.dataset.ancien; }")
    assert page.input_value("#avis-texte") == "Pouvoir trier par montant", "le texte tapé a été perdu au redessin"
    expect(page.locator('[data-action="genre-avis"][aria-pressed="true"]')).to_have_attribute("data-genre", "probleme")
    b.close()
    s.fermer()


def test_soutien(nav, srv):
    """v1.02 — Soutenir l'appli : l'adresse PayPal affichée et copiée ; « Ouvrir PayPal » part dans un autre onglet,
    sans transmettre l'adresse de l'appli ; ouvrir l'écran ne contacte rien à l'extérieur (Session le surveille)."""
    s = Session(nav, srv)
    s.ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=srv.url.rstrip("/"))
    page = s.ouvrir()
    guide(page)
    onglet(page, "reglages")
    page.click('[data-action="ouvrir-soutien"]')
    page.wait_for_selector("#adresse-paypal")
    assert page.inner_text("#adresse-paypal") == adresse_editeur()
    page.click('[data-action="copier-paypal"]')
    expect(page.locator("#toast")).to_contain_text("Adresse copiée")
    assert page.evaluate("navigator.clipboard.readText()") == adresse_editeur()
    lien = page.locator('a:has-text("Ouvrir PayPal")')
    assert lien.get_attribute("href") == "https://www.paypal.com/"
    assert lien.get_attribute("target") == "_blank"
    assert {"noopener", "noreferrer"} <= set(lien.get_attribute("rel").split())
    page.keyboard.press("Escape")
    page.wait_for_selector("#adresse-paypal", state="detached")
    s.fermer()


COPIE_MAJ = """async () => {
  const S = await import("./stockage.js");
  const c = await S.lireCopieSecurite("avant-mise-a-jour");
  return c && { cree_le: c.cree_le, de: c.contenu.de, vers: c.contenu.vers, montants: c.contenu.sauvegarde.operations.map((o) => o.montant) };
}"""

POSER_VERSION = """async (v) => {
  const S = await import("./stockage.js");
  const d = await S.chargerTout();
  await S.ecrire({ parametres: { meta: { ...d.meta, version_appli: v } } });
}"""


def test_copie_avant_mise_a_jour(nav, srv):
    """v1.02 — 🛟 Au 1er lancement d'une nouvelle version : copie de l'état laissé par l'ancienne, une seule fois ;
    jamais pour des exemples ni à cause d'un vieil onglet ; retour en arrière réversible, même depuis le guide."""
    version = re.search(r'const VERSION = "([\d.]+)"', (RACINE / "app.js").read_text(encoding="utf-8")).group(1)
    s = Session(nav, srv)
    page = s.ouvrir()
    guide(page)
    saisir(page, "7", "def-courses")
    assert page.evaluate(COPIE_MAJ) is None, "pas de copie sans mise à jour"

    # Des données laissées par la version 1.01 : au lancement, copie, et la version est notée.
    page.evaluate(POSER_VERSION, "1.01")
    page.reload()
    page.wait_for_selector(".solde-chiffre")
    copie = page.evaluate(COPIE_MAJ)
    assert copie and copie["de"] == "1.01" and copie["vers"] == version and copie["montants"] == [-700], copie
    assert s.base()["meta"]["version_appli"] == version
    page.reload()  # 2e lancement de la même version : la copie n'est pas refaite
    page.wait_for_selector(".solde-chiffre")
    assert page.evaluate(COPIE_MAJ)["cree_le"] == copie["cree_le"], "la copie ne doit être faite qu'au 1er lancement"

    # Un vieil onglet (version plus ancienne que les données) ne touche pas à la copie.
    page.evaluate(POSER_VERSION, "9.99")
    page.reload()
    page.wait_for_selector(".solde-chiffre")
    assert page.evaluate(COPIE_MAJ)["cree_le"] == copie["cree_le"], "un vieil onglet a écrasé la copie"
    assert s.base()["meta"]["version_appli"] == "9.99"
    page.evaluate(POSER_VERSION, version)

    # Revenir en arrière : on voit les chiffres des deux côtés, et c'est réversible.
    saisir(page, "3", "def-courses")
    onglet(page, "reglages")
    bouton = page.locator('[data-action="revenir-avant-maj"]')
    expect(bouton).to_contain_text(f"juste avant la version {version}")
    bouton.click()
    expect(page.locator("#dialogue")).to_contain_text("1 opération.")
    expect(page.locator("#dialogue")).to_contain_text("(2 opérations)")
    page.click('#dialogue [data-reponse="oui"]')
    expect(page.locator("#toast")).to_contain_text("Retour à l'état d'avant la mise à jour")
    assert sorted(o["montant"] for o in s.base()["operations"] if not o["supprime"]) == [-700]
    onglet(page, "reglages")
    page.click('[data-action="annuler-restauration"]')
    page.click('#dialogue [data-reponse="oui"]')
    expect(page.locator("#toast")).to_contain_text("Retour à l'état d'avant la restauration")
    assert sorted(o["montant"] for o in s.base()["operations"] if not o["supprime"]) == [-700, -300]

    # Le cas grave : une mise à jour qui aurait tout effacé. Le guide propose la copie.
    avant_retour = page.evaluate(COPIE_MAJ)["cree_le"]
    page.evaluate("async () => { const S = await import('./stockage.js'); await S.toutEffacer(); }")
    page.reload()
    page.wait_for_selector(".guide-titre")
    page.click('[data-action="revenir-avant-maj"]')
    expect(page.locator("#dialogue")).to_contain_text("1 opération.")
    page.click('#dialogue [data-reponse="oui"]')
    page.wait_for_selector(".solde-chiffre")
    base = s.base()
    assert [o["montant"] for o in base["operations"]] == [-700]
    assert base["meta"]["version_appli"] == version and base["meta"]["schema"] == SCHEMA, base["meta"]  # v1.04
    assert page.evaluate(COPIE_MAJ)["cree_le"] == avant_retour, "le retour en arrière ne doit pas refaire la copie d'avant la mise à jour"
    s.fermer()

    # Téléphone plein (la copie est refusée) : l'appli démarre quand même, la version n'est PAS notée
    # (copie et version vont ensemble : la copie sera retentée au prochain lancement), et l'erreur est signalée.
    s3 = Session(nav, srv)
    s3.page.add_init_script(
        """(() => { const put = IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put = function (valeur, cle) {
            if (this.name === "securite" && cle === "avant-mise-a-jour") throw new DOMException("Plus de place", "QuotaExceededError");
            return put.apply(this, arguments);
          }; })();"""
    )
    page = s3.ouvrir()
    guide(page)
    page.evaluate(POSER_VERSION, "1.01")
    page.reload()
    page.wait_for_selector(".solde-chiffre")
    assert page.evaluate(COPIE_MAJ) is None
    assert s3.base()["meta"]["version_appli"] == "1.01", "version notée alors que la copie a échoué"
    onglet(page, "reglages")
    expect(page.locator(".a-propos")).to_contain_text("Copie de sécurité d'avant la mise à jour impossible")
    s3.fermer()

    # Données d'EXEMPLE : jamais de copie (elle pourrait remplacer celle de vrais chiffres).
    s2 = Session(nav, srv)
    page = s2.ouvrir()
    exemples(page)
    page.evaluate(POSER_VERSION, "1.00")
    page.reload()
    page.wait_for_selector(".solde-chiffre")
    assert page.evaluate(COPIE_MAJ) is None, "copie faite pour des données d'exemple"
    onglet(page, "reglages")
    assert page.locator('[data-action="revenir-avant-maj"]').count() == 0
    s2.fermer()


MESURER_CONTRASTES = """() => {
  const rgb = (s) => s.match(/[\\d.]+/g).slice(0, 3).map(Number);
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const [r, g, b] = rgb(c); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const zone = document.createElement("div");
  document.body.append(zone);
  // Une couleur de variable, lue telle que le navigateur la calcule (style posé par le CSSOM : permis par la règle de sécurité).
  const couleur = (variable) => { const e = document.createElement("span"); e.style.color = `var(${variable})`; zone.append(e); return getComputedStyle(e).color; };
  const element = (html) => { const t = document.createElement("template"); t.innerHTML = html; const e = t.content.firstElementChild; zone.append(e); return getComputedStyle(e); };
  const fond = getComputedStyle(document.body).backgroundColor;
  const mesures = [];
  const texte = (nom, a, b) => mesures.push({ nom, r: ratio(a, b), seuil: 4.5 });
  const forme = (nom, a, b) => mesures.push({ nom, r: ratio(a, b), seuil: 3 });
  for (const [a, b] of [["--encre", "--fond"], ["--encre", "--surface"], ["--encre-douce", "--surface"], ["--encre-douce", "--fond"],
      ["--encre-douce", "--surface-2"], ["--sur-bleu", "--bleu"], ["--bleu", "--fond"], ["--bleu", "--surface"], ["--encre", "--bleu-pale"],
      ["--bleu", "--bleu-pale"], ["--rouge", "--surface"], ["--vert", "--surface"], ["--attention", "--attention-fond"], ["--fond", "--encre"]]) {
    texte(`${a} sur ${b}`, couleur(a), couleur(b));
  }
  const toast = element('<div class="toast erreur"><p>Erreur</p></div>');
  texte("message court d'erreur", toast.color, toast.backgroundColor);
  const statut = element('<p class="saisie-statut erreur">Erreur</p>');
  texte("message d'erreur dans la saisie", statut.color, statut.backgroundColor);
  forme("étoile allumée sur le fond", element('<button type="button" class="etoile" aria-pressed="true">★</button>').color, fond);
  const champ = element("<textarea></textarea>");
  forme("bord d'une zone de saisie sur la carte", champ.borderTopColor, couleur("--surface"));
  forme("bord d'une zone de saisie sur le fond", champ.borderTopColor, fond);
  forme("anneau de focus sur le fond", couleur("--bleu"), fond);
  zone.remove();
  return { theme: getComputedStyle(document.documentElement).colorScheme, mesures };
}"""


def test_contrastes(nav, srv):
    """v1.03 — Contrastes mesurés DANS le navigateur, avec les couleurs qu'il calcule vraiment, dans les 4 cas :
    clair et sombre automatiques, sombre choisi dans les Réglages, clair choisi alors que le téléphone est en sombre.
    Texte : 4,5:1 au moins ; formes à repérer (étoile, bord de champ, focus) : 3:1 au moins (règles WCAG)."""
    for sombre, theme_choisi, attendu in [(False, None, "light"), (True, None, "dark"), (False, "sombre", "dark"), (True, "clair", "light")]:
        s = Session(nav, srv, sombre=sombre)
        page = s.ouvrir()
        page.wait_for_selector(".guide-titre")
        if theme_choisi:
            page.evaluate("(t) => { document.documentElement.dataset.theme = t; }", theme_choisi)
        resultat = page.evaluate(MESURER_CONTRASTES)
        assert resultat["theme"] == attendu, resultat["theme"]
        faibles = [f"{m['nom']} : {m['r']:.2f}:1 (il faut {m['seuil']})" for m in resultat["mesures"] if m["r"] < m["seuil"]]
        assert not faibles, f"contraste trop faible ({attendu}, thème choisi : {theme_choisi}) : {faibles}"
        s.fermer()


def test_retour_restauration_depuis_le_guide(nav, srv):
    """v1.03 — « Revenir à l'état d'avant la dernière restauration » lancé depuis le guide (appareil vide) :
    le n° de format et la version deviennent ceux d'aujourd'hui, pas ceux de la vieille copie. Sinon, le lancement
    suivant croyait à une mise à jour et refaisait, à tort, la copie 🛟 « d'avant la mise à jour »."""
    version = re.search(r'const VERSION = "([\d.]+)"', (RACINE / "app.js").read_text(encoding="utf-8")).group(1)
    s = Session(nav, srv)
    page = s.ouvrir()
    guide(page)
    saisir(page, "9", "def-courses")
    page.evaluate(
        """async () => {
          const C = await import("./calcul.js");
          const S = await import("./stockage.js");
          const d = await S.chargerTout();
          const sauvegarde = C.construireSauvegarde(d, { versionAppli: "1.01", appareil: "", maintenant: new Date().toISOString(), exemple: false });
          await S.ecrireCopieSecurite("avant-restauration", { sauvegarde, meta: { ...d.meta, version_appli: "1.01" } });
          await S.toutEffacer();
        }"""
    )
    page.reload()
    page.wait_for_selector(".guide-titre")
    page.click('[data-action="annuler-restauration"]')
    page.click('#dialogue [data-reponse="oui"]')
    page.wait_for_selector(".solde-chiffre")
    base = s.base()
    assert [o["montant"] for o in base["operations"] if not o["supprime"]] == [-900]
    assert base["meta"]["version_appli"] == version and base["meta"]["schema"] == SCHEMA, base["meta"]  # v1.04
    page.reload()
    page.wait_for_selector(".solde-chiffre")
    assert page.evaluate(COPIE_MAJ) is None, "le retour en arrière a fait croire à une mise à jour"
    s.fermer()


# ----------------------------------------------------------------- v1.04 — 👥 duo

# La feuille de partage du téléphone remplacée par un « espion » qui garde les fichiers envoyés.
# Comme le vrai Chrome : il refuse un fichier .json (l'appli le renvoie alors en .txt).
ESPION_PARTAGE = """(() => {
  window.__envois = [];
  navigator.canShare = (d) => Boolean(d && d.files && d.files.every((f) => !f.name.endsWith(".json")));
  navigator.share = async (d) => {
    if (window.__annuler) { window.__annuler = false; throw new DOMException("Partage annulé", "AbortError"); } // on ferme la feuille sans rien choisir
    const f = d.files && d.files[0];
    window.__envois.push({ nom: f ? f.name : null, texte: f ? await f.text() : d.text });
  };
})();"""

LIRE_COPIE = """async (cle) => {
  const S = await import("./stockage.js");
  const c = await S.lireCopieSecurite(cle);
  return c && { cree_le: c.cree_le, contenu: c.contenu };
}"""


def ouvrir_duo(page):
    onglet(page, "reglages")
    page.click('[data-action="ouvrir-duo"]')
    page.wait_for_selector("#titre-duo")


def recevoir(page, fichier):
    """⚙️ Réglages → Duo → 📥 Recevoir un fichier → (fichier choisi) : l'écran « Fichier reçu » s'ouvre."""
    ouvrir_duo(page)
    with page.expect_file_chooser() as fc:
        page.click('#calque [data-action="recevoir-duo"], #calque [data-action="rejoindre-duo"]')  # « Rejoindre » tant qu'on n'est pas en duo
    fc.value.set_files(str(fichier))
    page.wait_for_selector("#titre-reception")


def envoyer_pc(page, travail, nom=None):
    """Sur PC : « 📤 Envoyer mes données » télécharge le fichier. Renvoie son chemin."""
    ouvrir_duo(page)
    with page.expect_download() as d:
        page.click('[data-action="envoyer-duo"]')
    chemin = travail / (nom or d.value.suggested_filename)
    d.value.save_as(chemin)
    page.keyboard.press("Escape")
    page.wait_for_selector("#titre-duo", state="detached")
    return chemin


def envoyer_tel(page, travail, nom):
    """Sur téléphone : « 📤 Envoyer mes données » ouvre la feuille de partage (ici l'espion). Renvoie le chemin du fichier."""
    ouvrir_duo(page)
    avant = page.evaluate("window.__envois.length")
    page.click('[data-action="envoyer-duo"]')
    attendre(page, f"() => window.__envois.length > {avant}")
    envoi = page.evaluate("window.__envois[window.__envois.length - 1]")
    assert envoi["nom"].endswith(".txt"), f"Chrome refuse le .json : il faut partir en .txt ({envoi['nom']})"
    chemin = travail / nom
    chemin.write_text(envoi["texte"], encoding="utf-8")
    expect(page.locator("#toast")).to_contain_text("Fichier envoyé")
    page.keyboard.press("Escape")
    page.wait_for_selector("#titre-duo", state="detached")
    return chemin


def donnees_partagees(base):
    """Ce que les deux appareils doivent avoir à l'identique : comptes, catégories, opérations (dans n'importe quel ordre)."""
    return {t: sorted(json.dumps(x, sort_keys=True, ensure_ascii=False) for x in base[t]) for t in ["comptes", "categories", "operations"]}


def etiquettes_qui(page):
    onglet(page, "operations")
    return sorted(page.locator(".etiquette-qui").all_inner_texts())


def test_duo(nav, srv, travail):
    """v1.04 — 👥 Le téléphone de Rocco et le PC de Sandra tiennent les MÊMES comptes en s'envoyant un fichier :
    création, invitation, réception (avec aperçu), fusion dans les deux sens, modification et suppression qui suivent,
    « qui a noté quoi », refus clairs, recevoir deux fois sans effet, 🛟 retour, quitter le duo."""
    a = Session(nav, srv)  # téléphone (tactile) : envoi par la feuille de partage
    a.page.add_init_script(ESPION_PARTAGE)
    pa = a.ouvrir()
    guide(pa, solde="1000", nom="Compte perso")
    saisir(pa, "12,5", "def-courses")
    saisir(pa, "30", "def-restaurants")
    onglet(pa, "reglages")  # une catégorie par défaut renommée AVANT le duo : l'installation de Sandra ne doit pas l'écraser
    pa.click('[data-action="gerer-categories"]')
    pa.click('[data-action="modifier-categorie"][data-id="def-courses"]')
    pa.fill("#categorie-nom", "Courses et marché")
    pa.click('[data-action="enregistrer-categorie"]')
    pa.wait_for_selector("#categorie-nom", state="detached")
    pa.keyboard.press("Escape")
    pa.wait_for_selector("#titre-categories", state="detached")

    # Créer le duo : le prénom est obligatoire ; rien ne part sans lui.
    ouvrir_duo(pa)
    pa.click('[data-action="creer-duo"]')
    expect(pa.locator("#duo-erreur")).to_contain_text("prénom")
    assert pa.evaluate("window.__envois.length") == 0
    pa.fill('[data-champ="duo-prenom"]', " Rocco ")
    pa.evaluate("window.__annuler = true")  # 1er essai : on ferme la feuille de partage sans rien envoyer
    pa.click('[data-action="creer-duo"]')
    expect(pa.locator("#toast")).to_contain_text("Envoi annulé")
    assert not a.base()["meta"].get("duo"), "un envoi annulé ne doit pas créer le duo"
    pa.click('[data-action="creer-duo"]')
    attendre(pa, "() => window.__envois.length === 1")
    envoi = pa.evaluate("window.__envois[0]")
    assert re.fullmatch(r"ma-compta_duo-rocco_\d{4}-\d{2}-\d{2}\.txt", envoi["nom"]), envoi["nom"]
    invitation = travail / "invitation_rocco.txt"
    invitation.write_text(envoi["texte"], encoding="utf-8")
    f_a = json.loads(envoi["texte"])
    assert f_a["format"] == "ma-compta-duo" and f_a["de"]["prenom"] == "Rocco" and "reglages" not in f_a
    id_a = f_a["de"]["appareil_id"]
    assert all(o.get("cree_par") == id_a for o in f_a["operations"]), "mes opérations doivent partir signées"
    expect(pa.locator('[data-action="envoyer-duo"]')).to_be_visible()  # l'écran montre maintenant le duo
    meta_a = a.base()["meta"]
    assert meta_a["duo"]["id"] == f_a["duo"]["id"] and meta_a["prenom"] == "Rocco" and meta_a["duo"]["dernier_envoi"], meta_a["duo"]
    pa.keyboard.press("Escape")
    pa.wait_for_selector("#titre-duo", state="detached")

    # Sandra, sur son PC, installée APRÈS : elle rejoint le duo avec ses propres données.
    b = Session(nav, srv, taille="pc-demi-ecran")
    pb = b.ouvrir()
    guide(pb, solde="500", nom="Compte courant")
    saisir(pb, "7", "def-courses")
    recevoir(pb, invitation)
    expect(pb.locator("#reception-message")).to_contain_text("Rocco vous invite dans son duo")
    assert pb.locator("#reception-bilan li").all_inner_texts() == ["2 nouvelles opérations", "1 nouveau compte", "1 autre changement (catégories…)"], pb.locator("#reception-bilan").inner_text()  # la catégorie renommée par Rocco
    assert len(b.base()["operations"]) == 1, "rien ne doit être écrit avant « Rejoindre »"
    pb.click('[data-action="confirmer-reception"]')
    expect(pb.locator("#reception-erreur")).to_contain_text("prénom")
    pb.fill('[data-champ="reception-prenom"]', "Sandra")
    pb.click('[data-action="confirmer-reception"]')
    expect(pb.locator("#toast")).to_contain_text("Bienvenue dans le duo")
    expect(pb.locator("#toast")).to_contain_text("Rocco n'a pas encore vos derniers changements")
    expect(pb.locator(".liste-comptes")).to_contain_text("Compte perso (Rocco)")
    base_b = b.base()
    assert base_b["meta"]["duo"]["id"] == f_a["duo"]["id"] and base_b["meta"]["prenom"] == "Sandra"
    assert next(c for c in base_b["categories"] if c["id"] == "def-courses")["nom"] == "Courses et marché", "la catégorie renommée par Rocco a été écrasée"
    assert pb.evaluate(LIRE_COPIE, "avant-fusion")["contenu"]["sauvegarde"]["operations"][0]["montant"] == -700, "copie 🛟 d'avant la réception"
    # Le bouton du message envoie aussitôt son fichier à elle (PC : téléchargement).
    with pb.expect_download() as d:
        pb.click("#toast button")
    retour = travail / d.value.suggested_filename
    d.value.save_as(retour)
    assert re.fullmatch(r"ma-compta_duo-sandra_\d{4}-\d{2}-\d{2}\.json", retour.name), retour.name

    # Rocco reçoit : aperçu, puis ajout. Les deux appareils ont alors EXACTEMENT les mêmes données.
    recevoir(pa, retour)
    expect(pa.locator("#reception-message")).to_contain_text("Fichier de Sandra")
    assert pa.locator("#reception-bilan li").all_inner_texts() == ["1 nouvelle opération", "1 nouveau compte"], pa.locator("#reception-bilan").inner_text()  # rien d'autre : pas de faux « changements »
    pa.click('[data-action="confirmer-reception"]')
    expect(pa.locator("#toast")).to_contain_text("Fichier de Sandra ajouté")
    assert donnees_partagees(a.base()) == donnees_partagees(b.base()), "les deux appareils doivent avoir les mêmes données"
    assert etiquettes_qui(pa) == ["Sandra"], "chez Rocco, seule l'opération de Sandra porte son prénom"
    assert etiquettes_qui(pb) == ["Rocco", "Rocco"]
    onglet(pa, "accueil")
    expect(pa.locator(".liste-comptes")).to_contain_text("Compte courant (Sandra)")

    # Rocco modifie une dépense, Sandra en supprime une autre : chaque changement suit, dans les deux sens.
    onglet(pa, "operations")
    pa.click('.ligne-op:has-text("Courses et marché"):not(:has(.etiquette-qui))')  # SA dépense de 12,50 (pas celle de Sandra)
    pa.wait_for_selector(".pave")
    for _ in range(6):  # « 12,50 » effacé
        pa.click('.touche[data-touche="⌫"]')
    taper(pa, "15")
    pa.click('[data-action="enregistrer"]')
    pa.wait_for_selector(".saisie", state="detached")
    onglet(pb, "operations")
    pb.click('.ligne-op:has-text("Restaurants")')
    pb.click('[data-action="supprimer-op"]')
    pb.wait_for_selector(".saisie", state="detached")
    de_rocco = envoyer_tel(pa, travail, "rocco_2.txt")
    de_sandra = envoyer_pc(pb, travail, "sandra_2.json")
    recevoir(pb, de_rocco)
    assert pb.locator("#reception-bilan li").all_inner_texts() == ["1 opération modifiée"], pb.locator("#reception-bilan").inner_text()
    pb.click('[data-action="confirmer-reception"]')
    expect(pb.locator("#toast")).to_contain_text("ajouté")
    recevoir(pa, de_sandra)
    assert pa.locator("#reception-bilan li").all_inner_texts() == ["1 opération supprimée"], pa.locator("#reception-bilan").inner_text()
    pa.click('[data-action="confirmer-reception"]')
    expect(pa.locator("#toast")).to_contain_text("ajouté")
    base_a = a.base()
    assert donnees_partagees(base_a) == donnees_partagees(b.base()), "après les échanges, les deux appareils doivent être identiques"
    actives = sorted(o["montant"] for o in base_a["operations"] if not o["supprime"])
    assert actives == [-1500, -700], actives
    sandra_op = next(o for o in base_a["operations"] if o["montant"] == -700)
    assert sandra_op["cree_par"] != id_a and sandra_op["modifie_par"] == sandra_op["cree_par"]
    modifiee = next(o for o in base_a["operations"] if o["montant"] == -1500)
    assert modifiee["cree_par"] == id_a and modifiee["modifie_par"] == id_a

    # Recevoir deux fois le même fichier : rien de nouveau, rien ne bouge.
    avant = donnees_partagees(a.base())
    recevoir(pa, de_sandra)
    expect(pa.locator("#reception-bilan")).to_contain_text("Rien de nouveau")
    pa.click('[data-action="confirmer-reception"]')
    expect(pa.locator("#toast")).to_contain_text("vous étiez à jour")
    assert donnees_partagees(a.base()) == avant

    # Refus clairs, sans rien modifier : son propre fichier, une sauvegarde, le fichier d'un autre duo, un fichier quelconque.
    autre_duo = travail / "autre_duo.json"
    autre = json.loads(de_sandra.read_text(encoding="utf-8"))
    autre["duo"]["id"] = "un-autre-duo"
    autre_duo.write_text(json.dumps(autre), encoding="utf-8")
    sauvegarde = telecharger_sauvegarde(pb)
    une_sauvegarde = travail / "une_sauvegarde.json"
    une_sauvegarde.write_text(json.dumps(sauvegarde), encoding="utf-8")
    image = travail / "photo.txt"
    image.write_text("pas du tout du JSON", encoding="utf-8")
    for fichier, attendu in [(de_rocco, "envoyé depuis cet appareil"), (une_sauvegarde, "C'est une sauvegarde"), (autre_duo, "vient d'un autre duo"), (image, "n'est pas un fichier de duo")]:
        recevoir(pa, fichier)
        expect(pa.locator("#reception-message")).to_contain_text(attendu)
        pa.click('.ecran-pied [data-action="fermer"]')
        pa.wait_for_selector("#titre-reception", state="detached")
        pa.keyboard.press("Escape")
        pa.wait_for_selector("#titre-duo", state="detached")
    assert donnees_partagees(a.base()) == avant, "un fichier refusé ne doit rien changer"
    onglet(pa, "reglages")  # restaurer une sauvegarde en duo : on prévient que les données du proche reviendront
    with pa.expect_file_chooser() as fc:
        pa.click('[data-action="restaurer"]')
    fc.value.set_files(str(une_sauvegarde))
    expect(pa.locator("#dialogue")).to_contain_text("Vous êtes en duo")
    pa.click('#dialogue [data-reponse="non"]')
    assert donnees_partagees(a.base()) == avant

    # 🛟 Revenir à l'état d'avant la dernière réception (réversible), puis quitter le duo : rien n'est effacé.
    sauvegarde_b = b.base()
    pb_ops = len([o for o in sauvegarde_b["operations"] if not o["supprime"]])
    ouvrir_duo(pb)
    pb.click('[data-action="annuler-fusion"]')
    expect(pb.locator("#dialogue")).to_contain_text("au prochain fichier reçu de votre duo")
    pb.click('#dialogue [data-reponse="oui"]')
    expect(pb.locator("#toast")).to_contain_text("Retour à l'état d'avant la dernière réception")
    actives_b = sorted(o["montant"] for o in b.base()["operations"] if not o["supprime"])
    assert actives_b == [-1250, -700], f"avant la réception du fichier de Rocco, la dépense valait encore 12,50 : {actives_b}"
    assert b.base()["meta"]["duo"], "revenir en arrière ne fait pas quitter le duo"
    assert pb_ops == 2
    ouvrir_duo(pb)
    pb.click('[data-action="quitter-duo"]')
    pb.click('#dialogue [data-reponse="oui"]')
    expect(pb.locator("#toast")).to_contain_text("quitté le duo")
    pb.keyboard.press("Escape")
    meta_b = b.base()["meta"]
    assert meta_b["duo"] is None and len(b.base()["operations"]) == 3, f"quitter le duo n'efface rien : {meta_b.get('duo')}, {len(b.base()['operations'])} opérations"
    assert etiquettes_qui(pb) == [], "hors duo, plus de prénoms affichés"
    # « ↶ Annuler » juste après une saisie : l'opération est supprimée, mais son auteur reste connu (rien ne se perd en route).
    saisir(pa, "1", "def-courses")
    pa.click("#toast button")
    expect(pa.locator("#toast")).to_contain_text("Saisie annulée")
    annulee = next(o for o in a.base()["operations"] if o["montant"] == -100)
    assert annulee["supprime"] and annulee["cree_par"] == id_a and annulee["modifie_par"] == id_a, annulee
    a.fermer()
    b.fermer()


def test_fusion_atomique(nav, srv, travail):
    """v1.04 — Ajouter un fichier du duo, c'est tout ou rien : si l'écriture échoue (téléphone plein…), rien n'a changé,
    ni les données, ni l'appartenance au duo, ni l'ancienne copie de sécurité 🛟."""
    s = Session(nav, srv, taille="pc-demi-ecran")
    page = s.ouvrir()
    guide(page)
    saisir(page, "9", "def-courses")
    ouvrir_duo(page)
    page.fill('[data-champ="duo-prenom"]', "Rocco")
    with page.expect_download() as d:
        page.click('[data-action="creer-duo"]')
    fichier = travail / "duo_atomique.json"
    d.value.save_as(fichier)
    s.fermer()
    s2 = Session(nav, srv, taille="pc-demi-ecran")
    s2.page.add_init_script(
        """(() => { const put = IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put = function () {
            if (window.__panne && this.name === "operations") throw new DOMException("Plus de place", "QuotaExceededError");
            return put.apply(this, arguments);
          }; })();"""
    )
    page = s2.ouvrir()
    guide(page)
    saisir(page, "4", "def-courses")
    page.evaluate("async () => { const S = await import('./stockage.js'); await S.ecrireCopieSecurite('avant-fusion', { marque: 'ancienne' }); }")
    avant = s2.base()
    recevoir(page, fichier)
    page.fill('[data-champ="reception-prenom"]', "Sandra")
    page.evaluate("window.__panne = true")
    page.click('[data-action="confirmer-reception"]')
    expect(page.locator("#dialogue")).to_contain_text("Rien n'a été modifié")
    expect(page.locator("#dialogue")).to_contain_text("Plus de place")
    page.click('#dialogue [data-reponse="ok"]')
    page.evaluate("window.__panne = false")
    apres = s2.base()
    assert apres == avant, "un ajout raté ne doit rien changer (données ni meta)"
    assert page.evaluate(LIRE_COPIE, "avant-fusion")["contenu"] == {"marque": "ancienne"}, "l'ancienne copie 🛟 a été écrasée pour rien"
    s2.fermer()


def test_textes_pc(nav, srv):
    """v1.04 — Sur PC, l'appli parle de PC : on installe par la barre d'adresse (ou le menu), l'appli aura sa fenêtre et son
    icône ; jamais d'« écran d'accueil ». Le message « Envoyer l'appli à un proche » explique aussi l'ordinateur.
    Sur téléphone, rien ne change."""
    for taille, attendu, interdit in [("pc-demi-ecran", re.compile("barre d'adresse|menu Démarrer"), "écran d'accueil"), ("telephone", re.compile("écran d'accueil"), "menu Démarrer")]:
        s = Session(nav, srv, taille=taille)
        page = s.ouvrir()
        page.wait_for_selector(".guide-titre")
        page.click("text=Commencer")
        page.click("text=Suivant")
        page.click("text=Suivant")
        expect(page.locator(".guide-corps")).to_contain_text(attendu)
        expect(page.locator(".guide-corps")).not_to_contain_text(interdit)
        page.click("text=Terminer")
        page.wait_for_selector(".solde-chiffre")
        onglet(page, "reglages")
        installer = page.locator(".section", has=page.locator("h2", has_text="Installer l'appli"))
        expect(installer).to_contain_text(attendu)
        expect(installer).not_to_contain_text(interdit)
        page.click('[data-action="ouvrir-partage"]')
        expect(page.locator("#message-partage")).to_contain_text("Ordinateur : ouvre le lien dans Chrome ou Edge")
        s.fermer()


def test_reception_par_partage(nav, srv, travail):
    """v1.04 — Android : « Partager → Ma Compta » depuis WhatsApp. Le système envoie le fichier au service worker (POST),
    qui le garde sur l'appareil ; l'appli s'ouvre et propose de l'ajouter. Ici sur un appareil NEUF (encore au guide)."""
    s = Session(nav, srv, taille="pc-demi-ecran")
    page = s.ouvrir()
    guide(page)
    saisir(page, "9", "def-courses")
    ouvrir_duo(page)
    page.fill('[data-champ="duo-prenom"]', "Rocco")
    with page.expect_download() as d:
        page.click('[data-action="creer-duo"]')
    texte_fichier = d.value.path().read_text(encoding="utf-8")
    s.fermer()

    s2 = Session(nav, srv)
    page = s2.ouvrir()
    page.wait_for_selector(".guide-titre")
    attendre(page, "() => navigator.serviceWorker.controller !== null")
    partager = """async (texte) => {
      const fd = new FormData();
      fd.append("fichier", new File([texte], "ma-compta_duo-rocco_2026-11-30.txt", { type: "text/plain" }));
      const r = await fetch("./recevoir", { method: "POST", body: fd });
      return r.ok;
    }"""
    assert page.evaluate(partager, texte_fichier), "le service worker doit accepter le fichier partagé"
    page.goto(srv.url + "?reception=1")
    expect(page.locator("#reception-message")).to_contain_text("Rocco vous invite dans son duo")
    assert "reception" not in page.url, "l'adresse doit être nettoyée"
    page.click('.ecran-pied [data-action="fermer"]')  # « Annuler » : retour au guide, rien d'écrit
    page.wait_for_selector(".guide-titre")
    assert s2.base()["meta"] is None
    page.goto(srv.url + "?reception=1")  # le fichier a été lu une fois : il n'est plus là
    expect(page.locator("#toast")).to_contain_text("Aucun fichier n'est arrivé")
    assert page.evaluate(partager, texte_fichier)
    page.goto(srv.url + "?reception=1")
    page.fill('[data-champ="reception-prenom"]', "Sandra")
    page.click('[data-action="confirmer-reception"]')
    expect(page.locator("#toast")).to_contain_text("Bienvenue dans le duo")
    page.wait_for_selector(".solde-chiffre")
    base = s2.base()
    assert [o["montant"] for o in base["operations"]] == [-900]
    assert base["meta"]["duo"] and base["meta"]["appareil_id"] and base["meta"]["schema"] == SCHEMA and base["meta"]["prenom"] == "Sandra"
    assert page.evaluate(LIRE_COPIE, "avant-fusion") is None, "pas de copie 🛟 d'un appareil encore vide"
    page.reload()  # relancée : l'appli démarre normalement, sans guide
    page.wait_for_selector(".solde-chiffre")
    assert page.locator(".guide-titre").count() == 0
    s2.fermer()


ECRIRE_BASE_V103 = """async (p) => {
  p = p || ""; // préfixe des identifiants (Playwright passe null quand il n'y a pas d'argument)
  // Des données comme les laissait la v1.03 (format 1) : catégories datées de l'installation, l'une renommée, pas d'identifiant d'appareil.
  const S = await import("./stockage.js");
  const C = await import("./calcul.js");
  const t0 = "2026-11-11T10:00:00.000Z";
  const categories = C.categoriesParDefaut(t0).map((c) => ({ ...c, cree_le: t0, modifie_le: t0 }));
  categories[10] = { ...categories[10], nom: "Courses et marché", modifie_le: "2026-11-12T10:00:00.000Z" };
  const compte = { id: p + "cpt-1", nom: "Compte perso", type: "courant", solde_depart: 100000, date_depart: "2026-11-01", icone: "🏦", couleur: null, ordre: 0, archive: false, cree_le: t0, modifie_le: t0, supprime: false };
  const op = (id, date, montant, categorie) => ({ id: p + id, date, montant, compte: p + "cpt-1", categorie, libelle: "", tiers: "", moyen: null, note: "", pointe: false, recurrence_id: null, lien_virement: null, cree_le: t0, modifie_le: t0, supprime: false });
  const operations = [op("op-1", "2026-11-05", -1250, "def-courses"), op("op-2", "2026-11-06", -3000, "def-restaurants")];
  const meta = { schema: 1, version_appli: "1.03", derniere_sauvegarde: null, appareil: "Téléphone", exemple: false, cree_le: t0, prenom: "Rocco" };
  await S.ecrire({ comptes: [compte], categories, operations, parametres: { meta, reglages: { ...C.REGLAGES_DEFAUT, dernier_compte: p + "cpt-1" } } });
  return { categories, operations };
}"""


def test_migration_depuis_v103(nav, srv, travail):
    """v1.04 — Le téléphone de Rocco en v1.03 (format 1) passe au format 2 SANS RIEN PERDRE : copie « avant-migration »
    d'abord (données d'origine), puis copie 🛟 d'avant la mise à jour ; l'appareil reçoit son identifiant ; seules les
    catégories par défaut jamais touchées prennent la date « jamais modifiée ». Et une vieille sauvegarde (format 1) se restaure."""
    version = re.search(r'const VERSION = "([\d.]+)"', (RACINE / "app.js").read_text(encoding="utf-8")).group(1)
    s = Session(nav, srv)
    s.page.add_init_script(ESPION_PARTAGE)
    page = s.ouvrir()
    page.wait_for_selector(".guide-titre")
    origine = page.evaluate(ECRIRE_BASE_V103)
    page.reload()
    page.wait_for_selector(".solde-chiffre")
    base = s.base()
    assert base["meta"]["schema"] == SCHEMA and base["meta"]["version_appli"] == version, base["meta"]
    assert base["meta"]["appareil_id"], "l'appareil doit recevoir son identifiant"
    assert sorted(base["operations"], key=lambda o: o["id"]) == origine["operations"], "les opérations ne doivent pas changer"
    cats = {c["id"]: c for c in base["categories"]}
    assert cats["def-courses"]["nom"] == "Courses et marché" and cats["def-courses"]["modifie_le"] == "2026-11-12T10:00:00.000Z"
    assert sum(1 for c in base["categories"] if c["modifie_le"] == "2000-01-01T00:00:00.000Z") == len(origine["categories"]) - 1
    migration = page.evaluate(LIRE_COPIE, "avant-migration")
    assert migration and migration["contenu"]["meta"]["schema"] == 1, "copie des données d'ORIGINE, avant la migration"
    assert sorted(c["modifie_le"] for c in migration["contenu"]["categories"])[0] == "2026-11-11T10:00:00.000Z"
    maj = page.evaluate(LIRE_COPIE, "avant-mise-a-jour")
    assert maj and maj["contenu"]["de"] == "1.03" and maj["contenu"]["vers"] == version
    expect(page.locator(".solde-chiffre")).to_have_text(re.compile("957,50"))
    # Créer un duo : mes opérations d'avant la v1.04 (sans auteur) partent signées de cet appareil, sans changer de date.
    id1 = base["meta"]["appareil_id"]
    ouvrir_duo(page)
    page.fill('[data-champ="duo-prenom"]', "Rocco")
    page.click('[data-action="creer-duo"]')
    attendre(page, "() => window.__envois.length === 1")
    texte_duo = page.evaluate("window.__envois[0].texte")
    envoyees = json.loads(texte_duo)["operations"]
    assert all(o["cree_par"] == id1 for o in envoyees), envoyees
    assert sorted(o["modifie_le"] for o in envoyees) == ["2026-11-11T10:00:00.000Z"] * 2, "signer n'est pas modifier : même date"
    assert all(o.get("cree_par") == id1 for o in s.base()["operations"])
    s.fermer()

    # Un 2e appareil resté en v1.03 rejoint ce duo : SES anciennes opérations deviennent les siennes, elles aussi.
    s3 = Session(nav, srv, taille="pc-demi-ecran")
    page = s3.ouvrir()
    page.wait_for_selector(".guide-titre")
    page.evaluate(ECRIRE_BASE_V103, "b-")
    page.reload()
    page.wait_for_selector(".solde-chiffre")
    id2 = s3.base()["meta"]["appareil_id"]
    invitation = travail / "invitation_v103.txt"
    invitation.write_text(texte_duo, encoding="utf-8")
    recevoir(page, invitation)
    page.fill('[data-champ="reception-prenom"]', "Sandra")
    page.click('[data-action="confirmer-reception"]')
    expect(page.locator("#toast")).to_contain_text("Bienvenue dans le duo")
    ops = {o["id"]: o for o in s3.base()["operations"]}
    assert ops["b-op-1"]["cree_par"] == id2 and ops["b-op-1"]["modifie_le"] == "2026-11-11T10:00:00.000Z", ops["b-op-1"]
    assert "op-1" in ops and ops["op-1"]["cree_par"] == id1, f"les opérations reçues gardent leur auteur : {sorted(ops)}"
    s3.fermer()

    # Une sauvegarde faite en v1.03 (format 1), restaurée sur un appareil neuf : convertie, rien de perdu.
    s2 = Session(nav, srv, taille="pc-demi-ecran")
    page = s2.ouvrir()
    page.wait_for_selector(".guide-titre")
    vieille = page.evaluate(
        """async () => {
          const C = await import("./calcul.js");
          const t0 = "2026-11-11T10:00:00.000Z";
          const s = C.construireSauvegarde({ comptes: [{ id: "c", nom: "Compte", solde_depart: 0, date_depart: "2026-11-01", ordre: 0, archive: false, cree_le: t0, modifie_le: t0, supprime: false }],
            categories: C.categoriesParDefaut(t0).map((c) => ({ ...c, cree_le: t0, modifie_le: t0 })), operations: [], recurrences: [], budgets: [], regles: [] },
            { versionAppli: "1.03", maintenant: t0 });
          return { ...s, schema: 1 };
        }"""
    )
    fichier = travail / "sauvegarde_v103.json"
    fichier.write_text(json.dumps(vieille), encoding="utf-8")
    restaurer_au_guide(page, fichier)
    base = s2.base()
    assert base["meta"]["schema"] == SCHEMA and all(c["modifie_le"] == c["cree_le"] == "2000-01-01T00:00:00.000Z" for c in base["categories"])
    assert base["meta"]["appareil_id"], "un appareil restauré depuis le guide a aussi son identifiant"
    s2.fermer()


def test_affichage_duo(nav, srv, captures):
    """v1.04 — Les écrans du duo à chaque taille, en sombre, texte à 150 % (le pire cas) : rien ne déborde."""
    for taille in TAILLES:
        s = Session(nav, srv, taille=taille, sombre=True)
        s.page.add_init_script(ESPION_PARTAGE)
        page = s.ouvrir()
        guide(page)
        onglet(page, "reglages")
        for _ in range(5):
            page.click('[data-action="taille"][data-pas="10"]')
        nom = f"{taille}_sombre_150"
        ouvrir_duo(page)
        if captures:
            page.screenshot(path=str(captures / f"{nom}_duo_vide.png"))
        sans_debordement(page, f"{nom} duo (pas encore de duo)")
        page.fill('[data-champ="duo-prenom"]', "Jean-Marc")
        if page.evaluate("matchMedia('(pointer: coarse)').matches"):
            page.click('[data-action="creer-duo"]')
            attendre(page, "() => window.__envois.length === 1")
            texte_fichier = page.evaluate("window.__envois[0].texte")
        else:
            with page.expect_download() as d:
                page.click('[data-action="creer-duo"]')
            texte_fichier = d.value.path().read_text(encoding="utf-8")
        page.wait_for_selector('[data-action="envoyer-duo"]')
        page.evaluate("document.querySelector('.ecran-corps').scrollTo(0, 0)")
        if captures:
            page.screenshot(path=str(captures / f"{nom}_duo.png"))
        sans_debordement(page, f"{nom} duo")
        page.keyboard.press("Escape")
        page.wait_for_selector("#titre-duo", state="detached")
        # L'écran « Rejoindre », vu depuis un 2e appareil neuf de la même taille.
        s2 = Session(nav, srv, taille=taille, sombre=True)
        p2 = s2.ouvrir()
        p2.wait_for_selector(".guide-titre")
        with p2.expect_file_chooser() as fc:
            p2.click('[data-action="rejoindre-duo"]')
        f = Path(tempfile.mkdtemp(prefix="duo-")) / "duo.txt"
        f.write_text(texte_fichier, encoding="utf-8")
        fc.value.set_files(str(f))
        p2.wait_for_selector("#reception-message")
        if captures:
            p2.screenshot(path=str(captures / f"{taille}_sombre_100_rejoindre.png"))
        sans_debordement(p2, f"{taille} rejoindre")
        s2.fermer()
        s.fermer()


# ----------------------------------------------------------------- v1.05 — jamais bloquée

POSER_SCHEMA = """async (n) => {
  const S = await import("./stockage.js");
  const d = await S.chargerTout();
  await S.ecrire({ parametres: { meta: { ...d.meta, schema: n } } });
}"""


def publier_version_suivante(copie):
    """Comme toi sur GitHub : une version N+1 dont le format des données est plus récent (n° de format + 1, avec sa migration)."""
    v = re.search(r'const VERSION = "([\d.]+)"', (copie / "app.js").read_text(encoding="utf-8")).group(1)
    suivante = f"{v}-suivante"
    for nom, motif, remplace in [
        ("app.js", f'const VERSION = "{v}"', f'const VERSION = "{suivante}"'),
        ("sw.js", f'"ma-compta-v{v}"', f'"ma-compta-v{suivante}"'),
        ("calcul.js", f"export const SCHEMA = {SCHEMA};", f"export const SCHEMA = {SCHEMA + 1};"),
        ("calcul.js", "export const MIGRATIONS = Object.freeze({ 1: migrer1vers2 });", f"export const MIGRATIONS = Object.freeze({{ 1: migrer1vers2, {SCHEMA}: (s) => ({{ ...s, schema: {SCHEMA + 1} }}) }});"),
    ]:
        f = copie / nom
        contenu = f.read_text(encoding="utf-8")
        assert motif in contenu, f"{motif} introuvable dans {nom}"
        f.write_text(contenu.replace(motif, remplace), encoding="utf-8")
    return suivante


def version_dans_reglages(page):
    onglet(page, "reglages")
    return re.search(r"version (\S+)", texte(page, ".a-propos")).group(1)


def test_donnees_plus_recentes(nav, _srv):
    """v1.05 — Données déjà ouvertes par une version plus récente (mise à jour faite dans une autre fenêtre, copie de
    l'appli restée en retard…) : plus d'écran sans issue. Tant que rien de plus récent n'est publié : explication, bouton
    « Mettre à jour l'appli » qui répare les FICHIERS de l'appli sans jamais toucher aux données. Dès que la version plus
    récente est publiée : l'appli la trouve et l'installe d'elle-même, puis ouvre les données."""
    dossier = Path(tempfile.mkdtemp(prefix="recente-"))
    copie = dossier / "appli"
    shutil.copytree(RACINE, copie, ignore=shutil.ignore_patterns("tests", "__pycache__"))
    srv = Serveur(copie)
    try:
        s = Session(nav, srv)
        page = s.ouvrir()
        guide(page)
        saisir(page, "7", "def-courses")
        attendre(page, "() => navigator.serviceWorker.controller !== null")
        page.evaluate(POSER_SCHEMA, SCHEMA + 1)  # une version plus récente est passée par là
        page.reload()
        expect(page.locator("#vue")).to_contain_text("Impossible d'ouvrir vos données")
        expect(page.locator("#vue")).to_contain_text("rien n'est effacé")
        bouton = page.locator('[data-action="recharger-appli"]')
        expect(bouton).to_be_visible()
        assert page.evaluate("document.querySelector('#onglets').inert"), "les onglets ne mènent à rien ici : ils ne doivent pas effacer le bouton"
        page.evaluate("window.dispatchEvent(new PopStateEvent('popstate', { state: { onglet: 'reglages', profondeur: 0 } }))")  # bouton « retour » d'Android
        expect(page.locator('[data-action="recharger-appli"]')).to_be_visible()
        sans_debordement(page, "écran « Impossible d'ouvrir vos données »")
        # Le bouton, sans version plus récente publiée : les fichiers de l'appli sont repris d'Internet ; les données, jamais touchées.
        page.evaluate("async () => { const n = (await caches.keys()).find((x) => x.startsWith('ma-compta-')); await (await caches.open(n)).put('/sentinelle', new Response('x')); }")
        with page.expect_event("load", timeout=15000):
            bouton.click()
        expect(page.locator('[data-action="recharger-appli"]')).to_be_visible()
        trace = page.evaluate("(async () => { for (const n of await caches.keys()) if (await (await caches.open(n)).match('/sentinelle')) return true; return false; })()")
        assert trace is False, "les fichiers gardés pour le hors ligne auraient dû être repris"
        base = s.base()
        assert [o["montant"] for o in base["operations"]] == [-700] and base["meta"]["schema"] == SCHEMA + 1, "la réparation ne doit JAMAIS toucher aux données"
        # La version plus récente est publiée : au lancement suivant, l'appli l'installe d'elle-même et ouvre les données.
        attendre(page, "() => navigator.serviceWorker.controller !== null")
        suivante = publier_version_suivante(copie)
        page.reload()
        page.wait_for_selector(".solde-chiffre", timeout=30000)
        assert version_dans_reglages(page) == suivante
        assert [o["montant"] for o in s.base()["operations"]] == [-700]
        s.fermer()
    finally:
        srv.arreter()
        shutil.rmtree(dossier, ignore_errors=True)


def test_fenetre_en_retard(nav, _srv):
    """v1.05 — L'appli ouverte trois fois (appli installée + onglets). La mise à jour est faite dans B, qui convertit les
    données au nouveau format. C (aucun écran ouvert) se recharge d'elle-même et prend la nouvelle version ; A (une saisie
    ouverte) prévient, puis se recharge quand on ferme la saisie. Plus de « Impossible d'ouvrir vos données »."""
    dossier = Path(tempfile.mkdtemp(prefix="retard-"))
    copie = dossier / "appli"
    shutil.copytree(RACINE, copie, ignore=shutil.ignore_patterns("tests", "__pycache__"))
    srv = Serveur(copie)
    try:
        s = Session(nav, srv)
        a = s.ouvrir()
        guide(a)
        attendre(a, "() => navigator.serviceWorker.controller !== null")
        b = s.nouvelle_page()
        b.wait_for_selector(".solde-chiffre")
        c = s.nouvelle_page()
        c.wait_for_selector(".solde-chiffre")
        a.click(".onglet-plus")
        a.wait_for_selector(".pave")
        suivante = publier_version_suivante(copie)
        b.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update())")
        b.wait_for_selector('[data-action="mettre-a-jour"]', timeout=20000)
        with c.expect_event("load", timeout=20000):  # C se recharge d'elle-même
            with b.expect_event("load", timeout=15000):
                b.click('[data-action="mettre-a-jour"]')
        b.wait_for_selector(".solde-chiffre")
        assert s.base()["meta"]["schema"] == SCHEMA + 1, "la nouvelle version doit avoir converti les données"
        c.wait_for_selector(".solde-chiffre")
        assert version_dans_reglages(c) == suivante
        expect(a.locator("text=mise à jour dans une autre fenêtre")).to_be_visible()
        with a.expect_event("load", timeout=15000):
            a.keyboard.press("Escape")  # on ferme la saisie : A se recharge et prend la nouvelle version
        a.wait_for_selector(".solde-chiffre")
        assert version_dans_reglages(a) == suivante
        for p in (a, b, c):
            assert p.locator("text=Impossible d'ouvrir vos données").count() == 0
        s.fermer()
    finally:
        srv.arreter()
        shutil.rmtree(dossier, ignore_errors=True)


# ----------------------------------------------------------------- v1.06 — périodes et détail du solde

AUJOURDHUI_106 = dt.datetime(2026, 12, 15, 16, 0, tzinfo=dt.timezone.utc)  # v1.06 — le 15/12/2026, midi en Guadeloupe


def saisir_le(page, montant, categorie, date, sens="depense"):
    """v1.06 — Une opération à une date choisie (le champ 📅 de la saisie)."""
    page.click(".onglet-plus")
    page.wait_for_selector(".pave")
    if sens != "depense":
        page.click(f'.segments [data-sens="{sens}"]')
    page.fill('[data-champ="saisie-date"]', date)
    page.dispatch_event('[data-champ="saisie-date"]', "change")
    taper(page, montant)
    page.click(f'.tuile[data-id="{categorie}"]')
    page.wait_for_selector(".saisie", state="detached")


def preparer_annee(page):
    """v1.06 — Un compte parti le 11/11/2026 avec 1 000 €, et 6 opérations dont une de janvier 2026,
    datée d'AVANT le départ (déjà comprise dans les 1 000 €). Données INVENTÉES."""
    page.wait_for_selector(".guide-titre")
    page.click("text=Commencer")
    page.fill("#guide-nom", "Compte perso")
    page.fill("#guide-solde", "1000")
    page.fill("#guide-date", "2026-11-11")
    page.click("text=Suivant")
    page.click("text=Suivant")
    page.click("text=Terminer")
    page.wait_for_selector(".solde-chiffre")
    saisir_le(page, "1500", "def-salaire", "2026-01-12", sens="revenu")
    saisir_le(page, "1450", "def-salaire", "2026-11-28", sens="revenu")
    saisir_le(page, "87,6", "def-courses", "2026-11-20")
    saisir_le(page, "1450", "def-salaire", "2026-12-02", sens="revenu")
    saisir_le(page, "650", "def-logement", "2026-12-05")
    saisir_le(page, "42,3", "def-courses", "2026-12-14")
    page.wait_for_timeout(500)  # la protection anti double toucher (450 ms) après un enregistrement


def choisir_mode(page, cible, mode):
    """v1.06 — Mois · Année · Tout · Du … au."""
    bouton = page.locator(f'[data-action="mode-periode"][data-cible="{cible}"][data-mode="{mode}"]')
    bouton.click()
    expect(bouton).to_have_attribute("aria-pressed", "true")


def montre(texte_lu, motif):
    """v1.06 — « Entrées » puis « +4 400,00 € » (quel que soit le blanc entre les deux)."""
    assert re.search(motif, texte_lu), f"{motif!r} introuvable dans : {texte_lu!r}"


def test_periodes(nav, srv):
    """v1.06 — 📋 Opérations et 📊 Stats : Mois, Année, Tout, Du … au ; totaux qui suivent la recherche ; Entrées / Sorties."""
    s = Session(nav, srv, heure=AUJOURDHUI_106)
    page = s.ouvrir()
    preparer_annee(page)
    onglet(page, "operations")
    expect(page.locator('[data-mode="mois"][data-cible="ops"]')).to_have_attribute("aria-pressed", "true")  # comme avant
    assert texte(page, ".nav-mois h1") == "Décembre 2026"
    r = texte(page, "#resume-ops")
    montre(r, r"Entrées\s+\+1 450,00 €")
    montre(r, r"Sorties\s+−692,30 €")
    montre(r, r"Solde\s+\+757,70 €")
    assert "avant le départ" not in r and "Différence" not in r, r
    # Année : la somme des 12 mois, l'opération de janvier comprise (signalée)
    choisir_mode(page, "ops", "annee")
    assert texte(page, ".nav-mois h1") == "2026"
    r = texte(page, "#resume-ops")
    montre(r, r"Entrées\s+\+4 400,00 €")
    montre(r, r"Sorties\s+−779,90 €")
    montre(r, r"Différence\s+\+3 620,10 €")
    assert "Dont 1 opération datée d'avant le départ de son compte (+1 500,00 €)" in r, r
    assert page.locator(".mois-entete h2").all_inner_texts() == ["Décembre 2026", "Novembre 2026", "Janvier 2026"]
    expect(page.locator(".ligne-op")).to_have_count(6)
    expect(page.locator(".ligne-op", has_text="avant le départ")).to_have_count(1)
    page.click('[data-action="mois-prec"][data-cible="ops"]')  # ◀ : l'année d'avant
    assert texte(page, ".nav-mois h1") == "2025"
    assert "Aucune opération sur cette période." in texte(page, "#liste-ops")
    page.click('[data-action="mois-actuel"][data-cible="ops"]')  # toucher le titre : l'année en cours
    assert texte(page, ".nav-mois h1") == "2026"
    # Tout : de la 1re opération à aujourd'hui
    choisir_mode(page, "ops", "tout")
    assert texte(page, ".nav-periode h1") == "Depuis le début"
    assert texte(page, ".nav-periode p") == "Du 12 janv. 2026 au 15 déc. 2026"
    montre(texte(page, "#resume-ops"), r"Différence\s+\+3 620,10 €")
    # Entrées seulement, puis Sorties seulement : la liste et le total suivent
    page.click('[data-action="filtre-sens"][data-valeur="entrees"]')
    expect(page.locator('[data-action="filtre-sens"][data-valeur="entrees"]')).to_have_attribute("aria-pressed", "true")
    expect(page.locator('[data-action="filtre-sens"][data-valeur=""]')).to_have_attribute("aria-pressed", "false")
    expect(page.locator(".ligne-op")).to_have_count(3)
    r = texte(page, "#resume-ops")
    montre(r, r"Entrées\s+\+4 400,00 €")
    assert "Sorties" not in r and "Différence" not in r and "recherche et filtres compris" in r, r
    page.click('[data-action="filtre-sens"][data-valeur="sorties"]')
    expect(page.locator(".ligne-op")).to_have_count(3)
    r = texte(page, "#resume-ops")
    montre(r, r"Sorties\s+−779,90 €")
    assert "Entrées" not in r and "avant le départ" not in r, r  # l'opération de janvier est une entrée
    page.click('[data-action="filtre-sens"][data-valeur=""]')
    expect(page.locator(".ligne-op")).to_have_count(6)
    # La recherche fouille toute la période, et les totaux la suivent (« combien en courses ? »)
    page.fill('[data-champ="filtre-texte"]', "courses")
    expect(page.locator(".ligne-op")).to_have_count(2)
    r = texte(page, "#resume-ops")
    montre(r, r"Sorties\s+−129,90 €")
    montre(r, r"Entrées\s+0,00 €")
    assert page.evaluate("document.activeElement.dataset.champ") == "filtre-texte", "la recherche doit garder le clavier"
    page.fill('[data-champ="filtre-texte"]', "")
    expect(page.locator(".ligne-op")).to_have_count(6)
    # Du … au : part de la période regardée (Tout), puis suit les dates
    choisir_mode(page, "ops", "plage")
    assert page.input_value('[data-champ="plage-du"][data-cible="ops"]') == "2026-01-12"
    assert page.input_value('[data-champ="plage-au"][data-cible="ops"]') == "2026-12-15"
    page.fill('[data-champ="plage-du"][data-cible="ops"]', "2026-12-01")
    r = texte(page, "#resume-ops")
    montre(r, r"Entrées\s+\+1 450,00 €")
    montre(r, r"Sorties\s+−692,30 €")
    expect(page.locator(".ligne-op")).to_have_count(3)
    page.fill('[data-champ="plage-du"][data-cible="ops"]', "0002-12-01")  # une année en cours de frappe (clavier du PC) : ignorée
    montre(texte(page, "#resume-ops"), r"Entrées\s+\+1 450,00 €")
    page.fill('[data-champ="plage-au"][data-cible="ops"]', "2026-11-25")  # avant le « Du » : le « Du » suit
    assert page.input_value('[data-champ="plage-du"][data-cible="ops"]') == "2026-11-25"
    expect(page.locator(".ligne-op")).to_have_count(0)
    assert "Aucune opération sur cette période." in texte(page, "#liste-ops")
    page.fill('[data-champ="plage-du"][data-cible="ops"]', "2026-11-01")
    expect(page.locator(".ligne-op")).to_have_count(1)  # les courses du 20/11
    # Chaque façon de regarder garde sa place ; Mois → Année prend l'année du mois regardé
    choisir_mode(page, "ops", "mois")
    assert texte(page, ".nav-mois h1") == "Décembre 2026"
    for _ in range(12):
        page.click('[data-action="mois-prec"][data-cible="ops"]')
    assert texte(page, ".nav-mois h1") == "Décembre 2025"
    choisir_mode(page, "ops", "annee")
    assert texte(page, ".nav-mois h1") == "2025"
    choisir_mode(page, "ops", "plage")
    assert page.input_value('[data-champ="plage-du"][data-cible="ops"]') == "2026-11-01"
    # 📊 Stats : le même choix, avec sa propre position
    onglet(page, "stats")
    assert texte(page, ".nav-mois h1") == "Décembre 2026"
    choisir_mode(page, "stats", "annee")
    st = texte(page, "#contenu-stats")
    montre(st, r"Sorties par catégorie\s+779,90 €")
    montre(st, r"Entrées par catégorie\s+4 400,00 €")
    choisir_mode(page, "stats", "plage")
    page.fill('[data-champ="plage-du"][data-cible="stats"]', "2026-12-01")
    montre(texte(page, "#contenu-stats"), r"Sorties par catégorie\s+692,30 €")
    choisir_mode(page, "stats", "tout")
    montre(texte(page, "#contenu-stats"), r"Entrées par catégorie\s+4 400,00 €")
    # « Tout voir » (accueil) ouvre vraiment tout ; « Voir le détail » ouvre le mois en cours
    onglet(page, "accueil")
    page.click('[data-action="voir-tout"]')
    expect(page.locator('[data-mode="tout"][data-cible="ops"]')).to_have_attribute("aria-pressed", "true")
    expect(page.locator(".ligne-op")).to_have_count(6)
    onglet(page, "accueil")
    page.click('[data-action="voir-mois"]')
    expect(page.locator('[data-mode="mois"][data-cible="ops"]')).to_have_attribute("aria-pressed", "true")
    assert texte(page, ".nav-mois h1") == "Décembre 2026"
    base = s.base()  # regarder n'écrit rien
    assert len(base["operations"]) == 6 and base["comptes"][0]["date_depart"] == "2026-11-11"
    s.fermer()


def test_periodes_a_minuit(nav, srv):
    """v1.06 — L'appli reste ouverte le 31/12 au soir : à minuit, le mois et l'année regardés suivent (s'ils étaient « en cours »)."""
    s = Session(nav, srv, heure=dt.datetime(2027, 1, 1, 3, 50, tzinfo=dt.timezone.utc))  # 31/12/2026, 23 h 50 en Guadeloupe
    page = s.ouvrir()
    guide(page)
    onglet(page, "operations")
    page.click('[data-action="mois-prec"][data-cible="ops"]')  # ◀ ▶ : le mois en cours, choisi à la main
    page.click('[data-action="mois-suiv"][data-cible="ops"]')
    assert texte(page, ".nav-mois h1") == "Décembre 2026"
    onglet(page, "stats")
    choisir_mode(page, "stats", "annee")
    page.click('[data-action="mois-prec"][data-cible="stats"]')  # ◀ ▶ : l'année en cours, choisie à la main
    page.click('[data-action="mois-suiv"][data-cible="stats"]')
    assert texte(page, ".nav-mois h1") == "2026"
    page.clock.set_fixed_time(dt.datetime(2027, 1, 1, 4, 10, tzinfo=dt.timezone.utc))  # 0 h 10 : le 1er janvier 2027
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")  # comme au retour sur l'appli
    expect(page.locator(".nav-mois h1")).to_have_text("2027")
    onglet(page, "operations")
    assert texte(page, ".nav-mois h1") == "Janvier 2027"
    s.fermer()


def test_detail_du_solde(nav, srv):
    """v1.06 — 🏠 Le solde se décompose (départ + opérations depuis) ; l'écran du compte montre le solde AVANT d'enregistrer."""
    s = Session(nav, srv, heure=AUJOURDHUI_106)
    page = s.ouvrir()
    preparer_annee(page)
    assert texte(page, ".solde-chiffre") == "3 120,10 €"  # l'entrée de janvier n'y est pas : déjà dans les 1 000 €
    assert texte(page, ".solde-depuis") == "Depuis le 11 nov. 2026, départ du compte"
    bouton = page.locator('[data-action="detail-capital"]')
    expect(bouton).to_have_attribute("aria-expanded", "false")
    assert page.locator("#detail-capital").count() == 0
    bouton.click()
    expect(bouton).to_have_attribute("aria-expanded", "true")
    d = texte(page, "#detail-capital")
    montre(d, r"Solde de départ \(11 nov\. 2026\)\s+1 000,00 €")
    montre(d, r"5 opérations depuis\s+\+2 120,10 €")
    montre(d, r"Solde aujourd'hui\s+3 120,10 €")
    assert "1 opération datée d'avant le départ : déjà comprise dans le solde de départ" in d, d
    assert page.evaluate("document.activeElement.dataset.action") == "detail-capital", "le focus reste sur le bouton"
    # « Changer la date ou le solde de départ » : l'aperçu suit la frappe, AVANT d'enregistrer
    page.click(".detail-modifier")
    page.wait_for_selector("#compte-apercu")
    assert texte(page, "#compte-apercu") == "Solde aujourd'hui : 3 120,10 €. 5 opérations comptées, 1 datée d'avant le départ (déjà dans le solde de départ).", texte(page, "#compte-apercu")
    page.fill("#compte-date", "2026-01-01")
    page.fill("#compte-solde", "100")
    assert texte(page, "#compte-apercu") == "Avec ces réglages, solde aujourd'hui : 3 720,10 € (au lieu de 3 120,10 €). 6 opérations comptées.", texte(page, "#compte-apercu")
    page.click('[data-action="signe"][data-cible="compte-solde"]')  # ± : à découvert ce jour-là
    assert texte(page, "#compte-apercu").startswith("Avec ces réglages, solde aujourd'hui : 3 520,10 €"), texte(page, "#compte-apercu")
    page.fill("#compte-solde", "abc")
    assert "illisible" in texte(page, "#compte-apercu")
    page.fill("#compte-solde", "-100")
    assert s.base()["comptes"][0]["date_depart"] == "2026-11-11", "rien n'est enregistré avant « Enregistrer »"
    page.click('[data-action="enregistrer-compte"]')
    page.wait_for_selector(".ecran", state="detached")
    expect(page.locator(".solde-chiffre")).to_have_text(re.compile("3.520,10.€"))
    d = texte(page, "#detail-capital")  # toujours déplié
    montre(d, r"Solde de départ \(1 janv\. 2026\)\s+−100,00 €")
    montre(d, r"6 opérations depuis\s+\+3 620,10 €")
    assert "avant le départ" not in d, d
    base = s.base()
    assert (base["comptes"][0]["date_depart"], base["comptes"][0]["solde_depart"]) == ("2026-01-01", -10000), base["comptes"][0]
    assert len(base["operations"]) == 6
    onglet(page, "operations")  # plus aucune opération « avant le départ »
    choisir_mode(page, "ops", "tout")
    assert "avant le départ" not in texte(page, "#vue")
    onglet(page, "accueil")
    page.click('[data-action="detail-capital"]')  # replier
    expect(page.locator('[data-action="detail-capital"]')).to_have_attribute("aria-expanded", "false")
    assert page.locator("#detail-capital").count() == 0
    # Deux comptes : « Solde total », un bloc par compte ; pas d'aperçu pour un compte sans opération
    onglet(page, "reglages")
    page.click('[data-action="ajouter-compte"]')
    page.fill("#compte-nom", "Livret A")
    page.select_option("#compte-type", "livret")
    page.fill("#compte-solde", "500")
    assert page.locator("#compte-apercu").count() == 0
    page.click('[data-action="enregistrer-compte"]')
    page.wait_for_selector(".ecran", state="detached")
    onglet(page, "accueil")
    assert texte(page, ".solde-depuis") == "Chaque compte depuis sa date de départ"
    assert texte(page, ".solde-chiffre") == "4 020,10 €"
    page.click('[data-action="detail-capital"]')
    expect(page.locator(".detail-compte")).to_have_count(2)
    assert "Livret A" in texte(page, "#detail-capital")
    s.fermer()


def test_installable(nav, srv):
    """On demande à Chrome lui-même (son protocole de débogage) si l'appli est installable."""
    s = Session(nav, srv)
    page = s.ouvrir()
    guide(page)
    attendre(page, "() => navigator.serviceWorker.controller !== null")
    cdp = s.ctx.new_cdp_session(page)
    erreurs = cdp.send("Page.getInstallabilityErrors")["installabilityErrors"]
    assert not erreurs, f"Chrome refuse l'installation : {erreurs}"
    manifeste = cdp.send("Page.getAppManifest")
    assert not manifeste.get("errors"), f"erreurs dans le manifeste : {manifeste.get('errors')}"
    s.fermer()


def test_version(zip_nom):
    app = (RACINE / "app.js").read_text(encoding="utf-8")
    sw = (RACINE / "sw.js").read_text(encoding="utf-8")
    v_app = re.search(r'const VERSION = "(\d+\.\d{2})";', app).group(1)
    v_sw = re.search(r'const CACHE = "ma-compta-v(\d+\.\d{2})";', sw).group(1)
    assert v_app == v_sw, f"app.js dit {v_app}, sw.js dit {v_sw}"
    if zip_nom:
        attendu = "ma-compta_v" + v_app.replace(".", "_") + ".zip"
        assert Path(zip_nom).name == attendu, f"le zip devrait s'appeler {attendu}"
    fichiers_sw = re.findall(r'^\s*"([^"]+)",?', sw.split("const FICHIERS = [")[1].split("];")[0], re.M)  # v1.01 — lu même avec un commentaire en bout de ligne
    for f in fichiers_sw:
        if f != "./":
            assert (RACINE / f).exists(), f"sw.js garde en cache un fichier absent : {f}"
    attendus = ["index.html", "style.css", "app.js", "calcul.js", "stockage.js", "manifest.webmanifest"] + [f"icones/{f.name}" for f in (RACINE / "icones").iterdir()]
    for f in attendus:  # v1.01 — l'inverse aussi : chaque fichier de l'appli est gardé pour le hors ligne
        assert f in fichiers_sw, f"{f} n'est pas gardé pour le hors ligne (liste FICHIERS de sw.js)"
    for f in RACINE.glob("*.js"):
        contenu = f.read_text(encoding="utf-8")
        assert "console.log" not in contenu and "debugger" not in contenu, f"reste de débogage dans {f.name}"
    adresse = adresse_editeur()  # v1.02 — l'adresse de l'éditeur n'est écrite en clair dans AUCUN fichier livré (robots de GitHub)
    for f in [p for p in RACINE.rglob("*") if p.is_file() and "__pycache__" not in p.parts]:
        if f.suffix in {".js", ".mjs", ".py", ".html", ".css", ".md", ".webmanifest", ".svg", ".json", ".txt"}:
            assert adresse not in f.read_text(encoding="utf-8"), f"adresse de l'éditeur en clair dans {f.relative_to(RACINE)}"


def test_affichage(nav, srv, captures):
    """Chaque écran, à chaque taille, en clair et en sombre, à 100 % et 150 % : rien ne déborde."""
    for taille in TAILLES:
        for sombre in (False, True):
            for echelle in (100, 150):
                s = Session(nav, srv, taille=taille, sombre=sombre)
                page = s.ouvrir()
                exemples(page)
                if echelle != 100:
                    onglet(page, "reglages")
                    for _ in range((echelle - 100) // 10):
                        page.click('[data-action="taille"][data-pas="10"]')
                    onglet(page, "accueil")
                nom = f"{taille}_{'sombre' if sombre else 'clair'}_{echelle}"
                for vue in ["accueil", "operations", "stats", "reglages"]:
                    onglet(page, vue)
                    page.evaluate("window.scrollTo(0, 0)")
                    if captures:
                        page.screenshot(path=str(captures / f"{nom}_{vue}.png"))
                    sans_debordement(page, f"{nom} {vue}")
                onglet(page, "operations")  # v1.06 — Année, Tout, Du … au (les en-têtes les plus chargés)
                for mode in ("annee", "tout", "plage"):
                    choisir_mode(page, "ops", mode)
                    page.evaluate("window.scrollTo(0, 0)")
                    if captures:
                        page.screenshot(path=str(captures / f"{nom}_operations_{mode}.png"))
                    sans_debordement(page, f"{nom} opérations {mode}")
                    coupes = page.evaluate(
                        "[...document.querySelectorAll('.segments-periode button, .filtre-sens .puce')].filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.textContent)"
                    )
                    assert not coupes, f"libellé coupé ({nom} {mode}) : {coupes}"
                choisir_mode(page, "ops", "mois")
                onglet(page, "accueil")  # v1.06 — le détail du solde déplié
                page.click('[data-action="detail-capital"]')
                page.wait_for_selector("#detail-capital")
                page.evaluate("window.scrollTo(0, 0)")
                if captures:
                    page.screenshot(path=str(captures / f"{nom}_accueil_detail.png"))
                sans_debordement(page, f"{nom} détail du solde")
                page.click('[data-action="detail-capital"]')
                page.wait_for_selector("#detail-capital", state="detached")
                onglet(page, "reglages")  # v1.01 — l'écran « Partager l'appli »
                page.click('[data-action="ouvrir-partage"]')
                page.wait_for_selector("#message-partage")
                if captures:
                    page.screenshot(path=str(captures / f"{nom}_partage.png"))
                sans_debordement(page, f"{nom} partage")
                page.keyboard.press("Escape")
                page.wait_for_selector("#message-partage", state="detached")
                page.click('[data-action="ouvrir-avis"]')  # v1.02 — « Donner mon avis », avec les étoiles (le plus large)
                page.wait_for_selector("#apercu-avis")
                page.click('[data-genre="avis"]')
                page.click('[data-note="4"]')
                page.fill("#avis-texte", "Très pratique au quotidien.")
                page.evaluate("document.querySelector('.ecran-corps').scrollTo(0, 0)")
                if captures:
                    page.screenshot(path=str(captures / f"{nom}_avis.png"))
                sans_debordement(page, f"{nom} avis")
                derniere_etoile = page.locator('[data-note="5"]').bounding_box()
                assert derniere_etoile["x"] + derniere_etoile["width"] <= page.viewport_size["width"], f"5e étoile coupée ({nom})"
                assert derniere_etoile["height"] >= 44, f"étoiles trop petites pour le doigt ({nom})"
                page.keyboard.press("Escape")
                page.wait_for_selector("#apercu-avis", state="detached")
                page.click('[data-action="ouvrir-soutien"]')  # v1.02 — « Soutenir l'appli »
                page.wait_for_selector("#adresse-paypal")
                if captures:
                    page.screenshot(path=str(captures / f"{nom}_soutien.png"))
                sans_debordement(page, f"{nom} soutien")
                page.keyboard.press("Escape")
                page.wait_for_selector("#adresse-paypal", state="detached")
                page.click(".onglet-plus")
                page.wait_for_selector(".pave")
                taper(page, "42,9")
                if captures:
                    page.screenshot(path=str(captures / f"{nom}_saisie.png"))
                sans_debordement(page, f"{nom} saisie")
                derniere_touche = page.locator('.touche[data-touche="⌫"]').bounding_box()
                hauteur = page.viewport_size["height"]
                assert derniere_touche["y"] + derniere_touche["height"] <= hauteur + 1, f"pavé coupé en bas ({nom})"
                assert page.locator(".tuile").first.bounding_box()["height"] > 30, f"grille écrasée ({nom})"
                page.keyboard.press("Escape")
                s.fermer()


# ----------------------------------------------------------------- lancement

def main():
    a = argparse.ArgumentParser()
    a.add_argument("--captures", help="dossier où enregistrer les captures d'écran")
    a.add_argument("--zip", help="nom du zip livré (vérifie qu'il porte le bon n° de version)")
    a.add_argument("--seulement", help="ne lancer que les tests dont le nom contient ce texte (« =nom » : ce test-là seulement)")  # v1.04
    args = a.parse_args()
    captures = Path(args.captures) if args.captures else None
    if captures:
        captures.mkdir(parents=True, exist_ok=True)
    travail = Path(tempfile.mkdtemp(prefix="tests-"))
    srv = Serveur(RACINE)
    resultats = []
    with sync_playwright() as p:
        nav = p.chromium.launch(args=["--lang=fr-FR"])
        tests = [
            ("version", lambda: test_version(args.zip)),
            ("installable", lambda: test_installable(nav, srv)),
            ("partage", lambda: test_partage(nav, srv)),
            ("avis", lambda: test_avis(nav, srv)),  # v1.02
            ("soutien", lambda: test_soutien(nav, srv)),  # v1.02
            ("copie avant mise à jour", lambda: test_copie_avant_mise_a_jour(nav, srv)),  # v1.02
            ("contrastes", lambda: test_contrastes(nav, srv)),  # v1.03
            ("retour depuis le guide", lambda: test_retour_restauration_depuis_le_guide(nav, srv)),  # v1.03
            ("duo", lambda: test_duo(nav, srv, travail)),  # v1.04
            ("réception par partage", lambda: test_reception_par_partage(nav, srv, travail)),  # v1.04
            ("migration depuis la v1.03", lambda: test_migration_depuis_v103(nav, srv, travail)),  # v1.04
            ("affichage du duo", lambda: test_affichage_duo(nav, srv, captures)),  # v1.04
            ("fusion atomique", lambda: test_fusion_atomique(nav, srv, travail)),  # v1.04
            ("textes pour PC", lambda: test_textes_pc(nav, srv)),  # v1.04
            ("données plus récentes", lambda: test_donnees_plus_recentes(nav, srv)),  # v1.05
            ("fenêtre en retard", lambda: test_fenetre_en_retard(nav, srv)),  # v1.05
            ("périodes", lambda: test_periodes(nav, srv)),  # v1.06
            ("détail du solde", lambda: test_detail_du_solde(nav, srv)),  # v1.06
            ("périodes à minuit", lambda: test_periodes_a_minuit(nav, srv)),  # v1.06
            ("parcours complet", lambda: test_parcours_complet(nav, srv)),
            ("virement", lambda: test_virement(nav, srv)),
            ("mode bouton", lambda: test_mode_bouton(nav, srv)),
            ("fuseaux et minuit", lambda: test_fuseaux_et_minuit(nav, srv)),
            ("hors ligne", lambda: test_hors_ligne(nav, srv)),
            ("mise à jour", lambda: test_mise_a_jour(nav, srv)),
            ("sauvegarde et restauration", lambda: test_sauvegarde_restauration(nav, srv, travail)),
            ("csv", lambda: test_csv(nav, srv, travail)),
            ("retour et raccourcis", lambda: test_retour_et_raccourcis(nav, srv)),
            ("annuler sans piège", lambda: test_annuler_sans_piege(nav, srv)),
            ("double toucher", lambda: test_double_toucher(nav, srv)),
            ("exemple restauré par erreur", lambda: test_exemple_restaure_par_erreur(nav, srv, travail)),
            ("effacer prévient", lambda: test_effacer_previent(nav, srv)),
            ("réglages abîmés", lambda: test_reglages_abimes(nav, srv, travail)),
            ("copie de sécurité atomique", lambda: test_copie_securite_atomique(nav, srv)),
            ("deux fenêtres", lambda: test_deux_fenetres(nav, srv)),
            ("virement incomplet", lambda: test_virement_incomplet(nav, srv, travail)),
            ("affichage", lambda: test_affichage(nav, srv, captures)),
        ]
        for nom, f in tests:
            if args.seulement and not (nom == args.seulement[1:] if args.seulement.startswith("=") else args.seulement in nom):  # v1.04 — « =nom » : ce test-là seulement
                continue
            try:
                f()
                resultats.append((nom, None))
                print(f"✓ {nom}")
            except Exception as e:  # noqa: BLE001 — on veut le détail de chaque échec
                resultats.append((nom, e))
                print(f"✗ {nom}\n{traceback.format_exc()}")
        nav.close()
    srv.arreter()
    shutil.rmtree(travail, ignore_errors=True)
    rates = [n for n, e in resultats if e]
    print(f"\n{'✅' if not rates else '❌'} {len(resultats) - len(rates)}/{len(resultats)} tests de l'appli réussis" + (f" — ratés : {', '.join(rates)}" if rates else ""))
    sys.exit(1 if rates else 0)


if __name__ == "__main__":
    main()
