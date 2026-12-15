// app.js — v1.00 — création : l'INTERFACE de l'appli (écrans, navigation, saisie, affichage).
// Aucun calcul d'argent ici : tout passe par calcul.js (testé avec Node).
// Aucun accès direct à la base : tout passe par stockage.js.
// v1.06 — + choix de la période (Mois, Année, Tout, Du … au) dans Opérations et Stats, filtre Entrées / Sorties, détail du solde.

import * as C from "./calcul.js";
import * as S from "./stockage.js";

const VERSION = "1.06"; // v1.06 — ⚠️ le même n° est dans sw.js (CACHE) et dans le nom du zip : un test le vérifie.
const ADRESSE_APPLI = "https://ma-compta-perso.github.io/"; // v1.01 — l'adresse publique, la même que dans le QR code icones/qr-ma-compta.svg
// v1.02 — L'éditeur (Rocco) : où arrivent les avis, et son compte PayPal pour les dons. Choix du 11/11/2026 : son
// adresse perso « pour l'instant ». Pour la changer (adresse dédiée, page Tipeee…) : ici, et nulle part ailleurs.
// Découpée exprès : les robots qui fouillent GitHub à la recherche d'adresses mail ne la reconnaissent pas.
const EDITEUR_MAIL = ["ljjm2", "orange.fr"].join("@"); // v1.02
const EDITEUR_PAYPAL = EDITEUR_MAIL; // v1.02 — le compte PayPal de Rocco est ouvert à cette même adresse
const LIEN_PAYPAL = "https://www.paypal.com/"; // v1.02 — l'accueil de PayPal, pour qui n'a pas l'appli PayPal sous la main
const COULEUR_BARRE = { clair: "#f2f4f3", sombre: "#121619" }; // couleur de la barre du téléphone (comme le fond)
const ICONES_COMPTE = ["🏦", "💳", "🐷", "👛", "💶", "🏠", "💼", "⭐"];
const ICONES_CATEGORIE = ["🛒", "🍽️", "☕", "🚗", "⛽", "🚌", "🏠", "⚡", "📶", "🩺", "💊", "👕", "🎬", "🏇", "🏆", "🎮", "📺", "✈️", "📚", "👶", "🐾", "🎁", "🧾", "🔧", "💇", "🍷", "🚬", "💼", "💰", "❓"];
const DUREE_ANNULER = 6000; // ms pendant lesquelles « ↶ Annuler » reste proposé
const JOURS_RAPPEL = [
  [3, "tous les 3 jours"],
  [7, "toutes les semaines"],
  [14, "toutes les 2 semaines"],
  [30, "tous les mois"],
  [0, "jamais"],
];

/* =====================================================================
   ÉTAT DE L'APPLI (en mémoire ; la vérité est dans la base, écrite AVANT d'afficher)
   ===================================================================== */

const etat = {
  meta: null,
  reglages: { ...C.REGLAGES_DEFAUT },
  comptes: [],
  categories: [],
  operations: [],
  recurrences: [],
  budgets: [],
  regles: [],
  aujourdhui: C.dateDuJour(),
  vue: "accueil",
  periodes: { ops: choixPeriodeNeuf(), stats: choixPeriodeNeuf() }, // v1.06 — ce qui est regardé dans 📋 Opérations et 📊 Stats (remplace periodeOps / periodeStats)
  filtres: filtresNeufs(), // v1.06 — + sens (Entrées / Sorties)
  capitalOuvert: false, // v1.06 — 🏠 le détail du solde est déplié (le temps de la session)
  ordreCats: { depense: [], revenu: [] }, // ordre de la grille, calculé au lancement (stable pendant la session)
  pile: [], // sous-écrans ouverts par-dessus (saisie, compte, catégories…)
  saisie: null, // l'opération en cours de saisie
  guide: null, // le guide du 1er lancement, quand il est affiché
  installation: null, // l'invitation à installer, gardée pour le bouton « Installer »
  majEnAttente: null, // une nouvelle version prête à s'activer
  majDemandee: false,
  majReportee: false, // v1.01 — « Plus tard » : le bandeau se cache jusqu'à la prochaine ouverture de l'appli
  copieRestauration: false, // une copie de sécurité d'avant restauration existe
  copieMiseAJour: null, // v1.02 — { cree_le, vers } : la copie faite au 1er lancement d'une nouvelle version (🛟)
  copieFusion: null, // v1.04 — { cree_le } : la copie faite juste avant d'ajouter le dernier fichier reçu du duo (🛟)
  bloquee: false, // v1.05 — les données n'ont pas pu être ouvertes : l'écran de secours reste affiché (les onglets ne l'effacent pas)
  versionDepassee: false, // v1.05 — une autre fenêtre a ouvert les données avec une version plus récente : se recharger dès que possible
  persistant: null,
  erreurs: [],
  ignorerClicsJusqua: 0, // juste après un enregistrement, un 2e toucher trop rapide est ignoré
  occupeJusqua: 0, // une action est en cours (écriture, dialogue) : un 2e toucher ne la relance pas
};

let catParId = new Map();
let cptParId = new Map();

/* =====================================================================
   OUTILS
   ===================================================================== */

const $ = (sel, racine = document) => racine.querySelector(sel);

function esc(texte) {
  return String(texte ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

const maintenant = () => new Date().toISOString();
const nouvelId = () => crypto.randomUUID();
const pointeurTactile = () => matchMedia("(pointer: coarse)").matches;
const estInstallee = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const estIPhone = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;

function indexer() {
  catParId = new Map(etat.categories.map((c) => [c.id, c]));
  cptParId = new Map(etat.comptes.map((c) => [c.id, c]));
}

function nomCompte(id) {
  const c = cptParId.get(id); // v1.04
  return c ? nomCompteComplet(c) : "Compte inconnu"; // v1.04 — avec le prénom de l'autre, si c'est son compte
}

/* ---------- v1.04 — 👥 Duo : qui suis-je, qui a noté quoi ---------- */

const moi = () => etat.meta?.appareil_id ?? null; // v1.04 — l'identifiant de CET appareil (jamais dans les sauvegardes)
const monDuo = () => etat.meta?.duo ?? null; // v1.04

/** v1.04 — Le prénom de l'autre personne du duo qui a noté cet objet ; "" si c'est moi, ou hors duo. */
function auteurDe(objet) {
  const duo = monDuo();
  if (!duo) return "";
  return C.auteurAffiche(objet, { membres: duo.membres, moi: moi(), monPrenom: etat.meta?.prenom ?? "" });
}

/** v1.04 — Le nom d'un compte, suivi du prénom de l'autre si c'est le sien : « Compte courant (Sandra) ».
 *  Pourquoi : à deux, chacun a souvent un « Compte courant » ; sans le prénom, on ne saurait pas lequel est lequel. */
function nomCompteComplet(c) {
  const qui = auteurDe(c);
  return qui ? `${c.nom} (${qui})` : c.nom;
}

/** v1.04 — « aujourd'hui », « hier », « il y a 3 jours » (dates des échanges du duo). */
function ilYa(iso) {
  if (!iso) return "";
  const j = C.ecartJours(C.dateDuJour(new Date(iso)), etat.aujourdhui);
  return j <= 0 ? "aujourd'hui" : j === 1 ? "hier" : `il y a ${j} jours`;
}

/** v1.04 — Les prénoms des AUTRES personnes du duo (sans mes propres appareils), sans doublon. */
function autresPrenoms(duo) {
  const vus = new Map();
  for (const id of Object.keys(duo?.membres ?? {})) {
    const qui = C.auteurAffiche({ cree_par: id }, { membres: duo.membres, moi: moi(), monPrenom: etat.meta?.prenom ?? "" });
    if (qui && !vus.has(C.normaliser(qui))) vus.set(C.normaliser(qui), qui);
  }
  return [...vus.values()];
}

function periodeCourante() {
  return C.moisDeBudget(etat.aujourdhui, etat.reglages.jour_debut_mois);
}

/* ---------- v1.06 — La période regardée : Mois, Année, Tout, Du … au ---------- */

/** v1.06 — Rien de choisi : le mois en cours, comme avant. Chaque façon de regarder garde sa position
 *  (mois : null = le mois en cours ; annee : null = l'année en cours ; du / au : les deux dates choisies). */
function choixPeriodeNeuf() {
  return { mode: "mois", mois: null, annee: null, du: null, au: null };
}

/** v1.06 — Les filtres de 📋 Opérations, vides (+ sens : "entrees", "sorties" ou "" pour toutes). */
function filtresNeufs(changement = {}) {
  return { texte: "", compte: "", categorie: "", sens: "", ...changement };
}

// v1.06 — Les puces « Toutes · Entrées · Sorties » (sans les virements entre mes comptes, comme les totaux).
const SENS_FILTRE = [
  { id: "", nom: "Toutes" },
  { id: "entrees", nom: "Entrées" },
  { id: "sorties", nom: "Sorties" },
];

/** v1.06 — La période regardée dans 📋 Opérations (cible "ops") ou 📊 Stats ("stats"). */
function periodeAffichee(cible) {
  return C.periodeChoisie(etat.periodes[cible], { aujourdhui: etat.aujourdhui, jourDebut: etat.reglages.jour_debut_mois, operations: etat.operations });
}

function calculerOrdreCategories() {
  for (const sens of ["depense", "revenu"]) etat.ordreCats[sens] = C.ordreCategories(etat.categories, etat.operations, sens, etat.aujourdhui);
}

/** Montant coloré : rouge pour une sortie, vert pour une entrée. */
function montantHTML(c, { signe = true, classe = "" } = {}) {
  const couleur = c < 0 ? "m-sortie" : c > 0 && signe ? "m-entree" : "";
  return `<span class="montant ${couleur} ${classe}">${esc(C.formaterEuros(c, { signe }))}</span>`;
}

/** Un virement = 2 opérations liées. Renvoie [départ, arrivée]. */
function jambesVirement(lien) {
  return etat.operations.filter((o) => o.lien_virement === lien && !o.supprime).sort((a, b) => a.montant - b.montant);
}

/** Dans une liste, un virement n'apparaît qu'une fois (« Compte A → Compte B »), sauf si on regarde un seul compte. */
function pourAffichage(ops, { compte = "" } = {}) {
  if (compte) return ops;
  const vus = new Set();
  return ops.filter((o) => {
    if (!o.lien_virement) return true;
    if (vus.has(o.lien_virement)) return false;
    vus.add(o.lien_virement);
    return true;
  });
}

function nomAppareilParDefaut() {
  return pointeurTactile() ? "Téléphone" : "Ordinateur";
}

function nouvelleMeta(exemple = false) {
  return { schema: C.SCHEMA, version_appli: VERSION, derniere_sauvegarde: null, appareil: nomAppareilParDefaut(), exemple, cree_le: maintenant(), appareil_id: nouvelId() }; // v1.04 — + l'identifiant de l'appareil (duo)
}

function dateHeure(iso) {
  try {
    return new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

/* =====================================================================
   DONNÉES : lecture et écriture
   ===================================================================== */

async function chargerDonnees() {
  let d = await S.chargerTout();
  const metaAvant = d.meta; // v1.02 — lue AVANT une éventuelle migration (qui, elle, note déjà la nouvelle version)
  if (d.meta) d = await S.migrerSiBesoin(d, VERSION);
  if (C.copieAvantMiseAJourNecessaire(metaAvant, VERSION)) d = await copierAvantMiseAJour(d, metaAvant); // v1.02 — 🛟 1er lancement d'une nouvelle version
  etat.meta = d.meta;
  etat.reglages = C.normaliserReglages(d.reglages); // un réglage abîmé ne peut pas empêcher l'appli de s'afficher
  for (const t of C.TABLES) etat[t] = d[t] || [];
  indexer();
  if (!etat.saisie) calculerOrdreCategories(); // pendant une saisie, la grille ne bouge pas sous le doigt
  etat.copieRestauration = Boolean(await S.lireCopieSecurite("avant-restauration"));
  const copieMaj = await S.lireCopieSecurite("avant-mise-a-jour"); // v1.02 — pour proposer « 🛟 Revenir à l'état d'avant la mise à jour »
  etat.copieMiseAJour = copieMaj ? { cree_le: copieMaj.cree_le, vers: copieMaj.contenu?.vers ?? "" } : null; // v1.02
  const copieFusion = await S.lireCopieSecurite("avant-fusion"); // v1.04 — pour proposer « 🛟 Revenir à l'état d'avant la dernière réception »
  etat.copieFusion = copieFusion ? { cree_le: copieFusion.cree_le } : null; // v1.04
}

/** v1.02 — 🛟 Au 1er lancement d'une nouvelle version, AVANT qu'elle n'écrive quoi que ce soit : l'état laissé par
 *  l'ancienne version est mis de côté (une seule copie, remplacée à la mise à jour suivante). Même un bug que les
 *  tests n'auraient pas vu ne pourrait donc pas faire perdre de données. Si l'écriture échoue (téléphone plein…),
 *  l'appli démarre quand même, et la copie est retentée au prochain lancement. */
async function copierAvantMiseAJour(d, metaAvant) {
  const meta = { ...d.meta, version_appli: VERSION }; // désormais : la dernière version qui a ouvert ces données
  const sauvegarde = C.construireSauvegarde(d, { versionAppli: VERSION, appareil: d.meta.appareil || "", maintenant: maintenant(), exemple: false });
  const contenu = { sauvegarde, meta: d.meta, de: metaAvant.version_appli ?? null, vers: VERSION };
  try {
    await S.ecrireCopieEtMeta({ cle: "avant-mise-a-jour", contenu }, meta);
  } catch (e) {
    etat.erreurs.unshift({ quand: new Date().toLocaleString("fr-FR"), message: `Copie de sécurité d'avant la mise à jour impossible (${String(e?.message ?? e).slice(0, 200)}). Faites une sauvegarde.` });
    return d;
  }
  prevenirAutresFenetres(); // une autre fenêtre ouverte relit la base : elle ne réécrira pas l'ancienne « meta » par-dessus
  return { ...d, meta };
}

/* Les écritures passent l'une après l'autre (file d'attente). Pourquoi : deux écritures rapprochées
   (ex. quitter le champ « nom de l'appareil » puis toucher « Sauvegarder ») ne peuvent plus s'écraser. */
let fileEcritures = Promise.resolve();

function enFile(travail) {
  const suite = fileEcritures.then(travail);
  fileEcritures = suite.catch(() => {}); // une écriture ratée ne bloque pas les suivantes
  return suite;
}

/* Plusieurs fenêtres ouvertes en même temps (l'appli installée + un onglet Chrome, 2 onglets sur le PC)
   partagent la même base. Après chaque écriture, on prévient les autres pour qu'elles relisent la base :
   sinon une sauvegarde faite depuis une fenêtre « en retard » oublierait les dernières opérations.
   BroadcastChannel : Chrome Android 54+, Chrome / Edge 79+, Safari iPhone 15.4+. Sans lui, la relecture se fait au retour sur l'appli. */
const canal = "BroadcastChannel" in globalThis ? new BroadcastChannel("ma-compta") : null;

function prevenirAutresFenetres() {
  try {
    canal?.postMessage({ type: "donnees-changees" });
  } catch {
    /* fenêtre en train de se fermer */
  }
}

async function rechargerDepuisBase() {
  if (etat.guide) lireGuide(); // ce qui était tapé dans le guide n'est pas perdu
  await enFile(() => chargerDonnees()); // après les écritures en attente
  if (!etat.meta) {
    // tout a été effacé depuis une autre fenêtre : retour au guide
    etat.pile = [];
    etat.saisie = null;
    if (!etat.guide) etat.guide = nouveauGuide();
  } else if (etat.guide) {
    etat.guide = null; // le guide a été terminé dans une autre fenêtre
  }
  rendreTout();
}

/** Écrit dans la base, PUIS met à jour la mémoire : rien n'est affiché comme « enregistré » avant (piège 9).
 *  changements peut être une fonction : il est alors calculé au moment d'écrire, à partir de l'état le plus récent. */
function enregistrer(changements) {
  return enFile(() => ecrireMaintenant(typeof changements === "function" ? changements() : changements));
}

async function ecrireMaintenant(aSigner) {
  // v1.04 — 👥 Chaque écriture faite ici porte l'identifiant de cet appareil (qui a créé, qui a modifié en dernier) :
  // dans un duo, c'est ce qui permet d'afficher « Sandra » à côté de ses opérations.
  const changements = {}; // v1.04
  for (const [t, objets] of Object.entries(aSigner)) { // v1.04
    if (t === "parametres") { // v1.04
      changements[t] = objets; // v1.04
      continue; // v1.04
    }
    changements[t] = objets.map((o) => { // v1.04
      const avant = etat[t].find((x) => x.id === o.id); // v1.04
      // v1.04 — l'auteur d'origine est gardé, même si l'objet modifié a été fabriqué à partir d'une copie sans lui (ex. « Annuler »)
      const base = avant?.cree_par && !o.cree_par ? { ...o, cree_par: avant.cree_par } : o; // v1.04
      return C.signer(base, moi(), !avant); // v1.04
    }); // v1.04
  }
  await S.ecrire(changements);
  for (const [t, objets] of Object.entries(changements)) {
    if (t === "parametres") {
      if (objets.meta) etat.meta = objets.meta;
      if (objets.reglages) etat.reglages = objets.reglages;
      continue;
    }
    const liste = etat[t];
    for (const o of objets) {
      const i = liste.findIndex((x) => x.id === o.id);
      if (i >= 0) liste[i] = o;
      else liste.push(o);
    }
  }
  indexer();
  prevenirAutresFenetres();
}

async function changerReglage(changement) {
  await enregistrer(() => ({ parametres: { reglages: C.normaliserReglages({ ...etat.reglages, ...changement }) } }));
  if ("jour_debut_mois" in changement) {
    etat.periodes.ops.mois = null; // v1.06 — les mois de budget ont changé : on revient au mois en cours
    etat.periodes.stats.mois = null; // v1.06
  }
  appliquerAffichage();
  rendre();
}

async function changerMeta(changement) {
  await enregistrer(() => ({ parametres: { meta: { ...etat.meta, ...changement } } }));
}

function sauvegardeActuelle() {
  return C.construireSauvegarde(etat, {
    versionAppli: VERSION,
    appareil: etat.meta?.appareil || "",
    maintenant: maintenant(),
    exemple: Boolean(etat.meta?.exemple),
  });
}

/* =====================================================================
   AFFICHAGE : thème, taille du texte
   ===================================================================== */

function appliquerAffichage() {
  const r = document.documentElement;
  const theme = etat.reglages.theme;
  if (theme === "auto") delete r.dataset.theme;
  else r.dataset.theme = theme;
  r.style.setProperty("--echelle", String(etat.reglages.taille_texte / 100)); // CSSOM : autorisé par la règle de sécurité
  const sombre = theme === "sombre" || (theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.content = sombre ? COULEUR_BARRE.sombre : COULEUR_BARRE.clair;
}

/* =====================================================================
   NAVIGATION — le bouton « retour » d'Android ferme le sous-écran au lieu de quitter l'appli
   ===================================================================== */

function allerA(vue) {
  if (etat.pile.length || etat.guide) return;
  if (vue === etat.vue) {
    window.scrollTo(0, 0);
    return;
  }
  if (vue === "accueil" && history.state?.onglet && history.state.onglet !== "accueil") {
    history.back(); // revient à l'entrée « accueil » de l'historique (popstate fait le reste)
    return;
  }
  if (etat.vue === "accueil") history.pushState({ onglet: vue, profondeur: 0 }, "");
  else history.replaceState({ onglet: vue, profondeur: 0 }, "");
  etat.vue = vue;
  window.scrollTo(0, 0);
  rendre();
}

function ouvrir(calque) {
  cacherToast(); // un « ↶ Annuler » ne doit jamais rester par-dessus un nouvel écran : on est passé à autre chose
  etat.pile.push(calque);
  history.pushState({ onglet: etat.vue, profondeur: etat.pile.length }, "");
  rendreCalque();
}

function fermer() {
  if (!etat.pile.length || $("#calque").inert) return; // déjà en train de se fermer : un 2e appel ne doit pas reculer 2 fois
  $("#calque").inert = true; // plus aucun toucher n'est pris en compte : un double toucher ne peut pas enregistrer deux fois
  history.back();
}

window.addEventListener("popstate", (e) => {
  const s = e.state || { onglet: "accueil", profondeur: 0 };
  let changement = false;
  while (etat.pile.length > (s.profondeur || 0)) {
    const parti = etat.pile.pop();
    if (parti.type === "saisie") etat.saisie = null;
    if (parti.type === "reception" && !etat.meta && !etat.guide) etat.guide = parti.guide || nouveauGuide(); // v1.04 — appareil neuf : « Annuler » ramène au guide
    changement = true;
  }
  if (etat.versionDepassee && !etat.pile.length) { // v1.05 — l'écran en cours est fermé : on prend maintenant la nouvelle version
    location.reload(); // v1.05
    return; // v1.05
  }
  const vue = s.onglet || "accueil";
  if (vue !== etat.vue || changement) {
    etat.vue = vue;
    rendre(); // l'écran du dessous montre tout de suite ce qui vient d'être enregistré
  }
  if (changement) rendreCalque();
});

/* =====================================================================
   RENDU DES VUES
   ===================================================================== */

function rendreTout() {
  appliquerAffichage();
  rendre();
  rendreCalque();
}

function rendre() {
  for (const b of document.querySelectorAll(".onglet[data-vue]")) {
    if (b.dataset.vue === etat.vue) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  rendreBandeaux();
  if (etat.bloquee) return; // v1.05 — l'écran de secours (et son bouton « Mettre à jour l'appli ») reste en place
  const vues = { accueil: vueAccueil, operations: vueOperations, stats: vueStats, reglages: vueReglages };
  $("#vue").innerHTML = etat.meta ? vues[etat.vue]() : "";
}

function rafraichirVue() {
  if (!etat.pile.length && !etat.guide) rendre();
}

/* ---------- Bandeaux (mise à jour, exemples, rappel de sauvegarde) ---------- */

function joursDepuisSauvegarde() {
  const d = etat.meta?.derniere_sauvegarde;
  if (!d) return null;
  return C.ecartJours(C.dateDuJour(new Date(d)), etat.aujourdhui);
}

function rappelSauvegarde() {
  const n = etat.reglages.rappel_sauvegarde_jours;
  if (!n || etat.meta?.exemple || !etat.reglages.appareil_principal) return null;
  if (!etat.operations.some((o) => !o.supprime)) return null;
  const j = joursDepuisSauvegarde();
  if (j === null) {
    // Jamais sauvegardé : on le rappelle une fois l'appli utilisée depuis N jours (pas dès la 1re opération).
    const depuis = etat.meta?.cree_le ? C.ecartJours(C.dateDuJour(new Date(etat.meta.cree_le)), etat.aujourdhui) : n;
    return depuis >= n ? "Vos données ne sont pas encore sauvegardées." : null;
  }
  if (j >= n) return `Dernière sauvegarde il y a ${pluriel(j, "jour", "jours")}.`;
  return null;
}

function rendreBandeaux() {
  const b = [];
  if (etat.majEnAttente && !etat.majReportee) { // v1.01 — « Plus tard » cache le bandeau pour cette fois
    b.push(`<div class="bandeau"><p>Une nouvelle version de l'appli est prête.</p><button type="button" class="btn" data-action="plus-tard">Plus tard</button><button type="button" class="btn btn-principal" data-action="mettre-a-jour">Mettre à jour</button></div>`); // v1.01 — bouton « Plus tard »
  }
  if (etat.meta && etat.vue === "accueil") {
    if (etat.meta.exemple) {
      b.push(`<div class="bandeau bandeau-attention"><p>Ce sont des données d'exemple, inventées.</p><button type="button" class="btn" data-action="effacer-exemples">Effacer et commencer</button></div>`);
    }
    if (!etat.reglages.appareil_principal && !monDuo()) { // v1.04 — en duo, cet appareil reçoit les fichiers du duo : ce n'est plus une simple copie
      b.push(`<div class="bandeau"><p>Copie de consultation : notez vos opérations sur votre appareil principal, puis restaurez sa dernière sauvegarde ici.</p></div>`);
    }
    const rappel = rappelSauvegarde();
    if (rappel) b.push(`<div class="bandeau bandeau-attention"><p>💾 ${esc(rappel)}</p><button type="button" class="btn" data-action="sauvegarde-rapide">Sauvegarder</button></div>`);
  }
  $("#bandeaux").innerHTML = b.join("");
}

/* ---------- Une ligne d'opération ---------- */

function ligneOperationHTML(o, { plusieursComptes = C.comptesActifs(etat.comptes).length > 1 } = {}) {
  const avenir = o.date > etat.aujourdhui ? `<span class="etiquette etiquette-avenir">à venir</span>` : "";
  const qui = auteurDe(o); // v1.04 — 👥 noté par l'autre personne du duo
  const parQui = qui ? `<span class="etiquette etiquette-qui" title="Noté par ${esc(qui)}">${esc(qui)}</span>` : ""; // v1.04
  if (o.lien_virement) {
    const [de, vers] = jambesVirement(o.lien_virement);
    const titre = `${nomCompte(de?.compte)} → ${nomCompte(vers?.compte)}`;
    return `<button type="button" class="ligne-op" data-action="modifier-op" data-id="${esc(o.id)}">
      <span class="op-icone" aria-hidden="true">🔁</span>
      <span class="op-texte"><span class="op-titre">${esc(titre)}</span><span class="op-sous-titre">${esc(o.libelle || "Virement entre mes comptes")}${avenir}${parQui}</span></span>
      <span class="montant op-montant m-virement">${esc(C.formaterEuros(Math.abs(o.montant)))}</span></button>`;
  }
  const cat = catParId.get(o.categorie);
  const nomCat = cat ? cat.nom : "Catégorie inconnue";
  const titre = o.libelle || o.tiers || nomCat;
  const compte = plusieursComptes ? `<span class="etiquette">${esc(nomCompte(o.compte))}</span>` : "";
  const cpt = cptParId.get(o.compte);
  const avantDepart = cpt && o.date < cpt.date_depart ? `<span class="etiquette" title="Déjà comprise dans le solde de départ du compte">avant le départ</span>` : "";
  const sous = o.libelle || o.tiers ? esc(nomCat) : "";
  const ligne2 = sous || compte || avenir || avantDepart || parQui ? `<span class="op-sous-titre">${sous}${parQui}${compte}${avenir}${avantDepart}</span>` : ""; // v1.04 — + qui l'a noté, juste après la catégorie
  return `<button type="button" class="ligne-op" data-action="modifier-op" data-id="${esc(o.id)}">
    <span class="op-icone" aria-hidden="true">${esc(cat?.icone ?? "❓")}</span>
    <span class="op-texte"><span class="op-titre">${esc(titre)}</span>${ligne2}</span>
    ${montantHTML(o.montant, { classe: "op-montant" })}</button>`;
}

/* ---------- 🏠 Accueil ---------- */

function vueAccueil() {
  const r = C.resumeComptes(etat.comptes, etat.operations, etat.aujourdhui);
  const p = periodeCourante();
  const m = C.resumePeriode(etat.operations, p, etat.aujourdhui);
  const plusieurs = r.lignes.length > 1;
  const titreSolde = plusieurs ? "Solde total" : r.lignes[0] ? nomCompteComplet(r.lignes[0].compte) : "Solde"; // v1.04 — + prénom si c'est le compte de l'autre
  const depuis = plusieurs ? "Chaque compte depuis sa date de départ" : r.lignes[0] ? `Depuis le ${C.dateAvecAnnee(r.lignes[0].compte.date_depart)}, départ du compte` : ""; // v1.06 — on voit d'où part le solde
  const avenir = r.totalAVenir ? `<p class="solde-avenir">À venir : ${esc(C.formaterEuros(r.totalAVenir, { signe: true }))}</p>` : "";
  const comptes = plusieurs
    ? `<div class="bloc liste-comptes">${r.lignes
        .map(
          (l) => `<button type="button" class="ligne-compte" data-action="filtrer-compte" data-id="${esc(l.compte.id)}">
        <span class="op-icone" aria-hidden="true">${esc(l.compte.icone || "🏦")}</span><span class="op-titre">${esc(nomCompteComplet(l.compte))}</span>${montantHTML(l.solde, { signe: false })}</button>` // v1.04 — + prénom si c'est le compte de l'autre
        )
        .join("")}</div>`
    : "";
  const avenirMois = [];
  if (m.aVenirEntrees) avenirMois.push(C.formaterEuros(m.aVenirEntrees, { signe: true }));
  if (m.aVenirSorties) avenirMois.push(C.formaterEuros(-m.aVenirSorties));
  const noteMois = avenirMois.length ? `<p class="addition-note">Encore à venir ce mois-ci : ${esc(avenirMois.join(" et "))}</p>` : "";
  const dernieres = pourAffichage(C.trierOperations(etat.operations.filter((o) => !o.supprime && o.date <= etat.aujourdhui))).slice(0, 5);
  const listeDernieres = dernieres.length
    ? `<div class="bloc liste-ops">${dernieres.map((o) => ligneOperationHTML(o, { plusieursComptes: plusieurs })).join("")}</div>`
    : `<div class="bloc vide"><strong>Rien de noté pour l'instant.</strong>Touchez + pour noter votre première dépense.</div>`;
  return `<h1 class="invisible">Accueil</h1>
  <div class="colonnes">
    <div>
      <section class="solde-principal" aria-label="Solde">
        <button type="button" class="solde-bouton" data-action="detail-capital" aria-expanded="${etat.capitalOuvert}"${etat.capitalOuvert ? ' aria-controls="detail-capital"' : ""}>
          <span class="solde-nom">${esc(titreSolde)}</span>
          <span class="solde-chiffre${r.total < 0 ? " negatif" : ""}">${esc(C.formaterEuros(r.total))}</span>
          ${depuis ? `<span class="solde-depuis">${esc(depuis)}</span>` : ""}
          <span class="solde-lien">${etat.capitalOuvert ? "Masquer le détail ▴" : "Détail du solde ▾"}</span>
        </button>
        ${avenir}
        ${etat.capitalOuvert ? detailCapitalHTML() : ""}
        ${comptes}
      </section>
      <section class="section">
        <div class="titre-ligne"><h2>${esc(C.titrePeriode(p, etat.reglages.jour_debut_mois))}</h2><button type="button" class="btn btn-discret" data-action="voir-mois">Voir le détail</button></div>
        <div class="bloc addition">
          <div class="addition-ligne"><span>Entrées</span>${montantHTML(m.entrees)}</div>
          <div class="addition-ligne"><span>Sorties</span>${montantHTML(-m.sorties)}</div>
          <div class="addition-ligne addition-total"><span>Solde du mois</span>${montantHTML(m.solde)}</div>
          ${noteMois}
        </div>
      </section>
    </div>
    <section class="section">
      <div class="titre-ligne"><h2>Dernières opérations</h2>${dernieres.length ? `<button type="button" class="btn btn-discret" data-action="voir-tout">Tout voir</button>` : ""}</div>
      ${listeDernieres}
    </section>
  </div>`; // v1.06 — « Tout voir » ouvre vraiment tout (période « Tout »)
}

/** v1.06 — 🏠 Le détail du solde, compte par compte : solde de départ + opérations depuis = solde d'aujourd'hui.
 *  Pourquoi : rendre visible la règle de la date de départ (une opération datée d'avant n'entre pas dans le solde,
 *  elle y est déjà), et donner un accès direct pour la changer. */
function detailCapitalHTML() {
  const d = C.detailCapital(etat.comptes, etat.operations, etat.aujourdhui);
  if (!d.lignes.length) return "";
  const plusieurs = d.lignes.length > 1;
  const bloc = (l) => {
    const notes = [];
    if (l.nbAvant) notes.push(`${pluriel(l.nbAvant, "opération datée", "opérations datées")} d'avant le départ : déjà ${l.nbAvant > 1 ? "comprises" : "comprise"} dans le solde de départ, ${l.nbAvant > 1 ? "elles ne comptent" : "elle ne compte"} pas une 2e fois.`);
    if (l.nbAVenir) notes.push(`${pluriel(l.nbAVenir, "opération", "opérations")} à venir : pas encore dans le solde.`);
    return `<div class="bloc addition detail-compte">
      ${plusieurs ? `<p class="detail-compte-nom">${esc(l.compte.icone || "🏦")} ${esc(nomCompteComplet(l.compte))}</p>` : ""}
      <div class="addition-ligne"><span>Solde de départ (${esc(C.dateAvecAnnee(l.date_depart))})</span>${montantHTML(l.depart, { signe: false })}</div>
      <div class="addition-ligne"><span>${pluriel(l.nbDepuis, "opération", "opérations")} depuis</span>${montantHTML(l.depuis)}</div>
      <div class="addition-ligne addition-total"><span>Solde aujourd'hui</span>${montantHTML(l.solde, { signe: false })}</div>
      ${notes.map((n) => `<p class="addition-note">${esc(n)}</p>`).join("")}
      <button type="button" class="btn btn-discret detail-modifier" data-action="modifier-compte" data-id="${esc(l.compte.id)}">Changer la date ou le solde de départ</button>
    </div>`;
  };
  return `<div class="detail-capital" id="detail-capital">${d.lignes.map(bloc).join("")}</div>`;
}

/* ---------- 📋 Opérations ---------- */

/** ◀ ▶ pour changer de mois ; toucher le titre ramène au mois en cours. v1.06 — en mode Année : d'année en année. */
function navMoisHTML(p, cible) {
  const annee = p.mode === "annee"; // v1.06
  return `<div class="nav-mois">
    <button type="button" class="btn-icone" data-action="mois-prec" data-cible="${cible}" aria-label="${annee ? "Année précédente" : "Mois précédent"}">◀</button>
    <h1><button type="button" class="btn btn-discret" data-action="mois-actuel" data-cible="${cible}" title="${annee ? "Revenir à l'année en cours" : "Revenir au mois en cours"}">${esc(C.titrePeriodeChoisie(p, etat.reglages.jour_debut_mois))}</button></h1>
    <button type="button" class="btn-icone" data-action="mois-suiv" data-cible="${cible}" aria-label="${annee ? "Année suivante" : "Mois suivant"}">▶</button>
  </div>`; // v1.06 — mois OU année
}

/** v1.06 — En haut de 📋 Opérations et 📊 Stats : Mois · Année · Tout · Du … au, puis de quoi se déplacer dans la période.
 *  Pourquoi : un mois à la fois ne suffisait pas pour revoir une année, ni tout ce qui a été noté depuis le début. */
function enTetePeriodeHTML(p, cible) {
  const modes = C.MODES_PERIODE.map((x) => `<button type="button" data-action="mode-periode" data-cible="${cible}" data-mode="${x.id}" aria-pressed="${p.mode === x.id}">${esc(x.nom)}</button>`).join("");
  let suite;
  if (p.mode === "mois" || p.mode === "annee") suite = navMoisHTML(p, cible);
  else if (p.mode === "tout") suite = `<div class="nav-periode"><h1>${esc(C.titrePeriodeChoisie(p))}</h1><p class="petit doux">${p.vide ? "Rien de noté pour l'instant" : esc(C.texteDuAu(p.debut, p.fin))}</p></div>`;
  else
    suite = `<div class="nav-periode"><h1 class="invisible" id="titre-plage-${cible}">${esc(C.titrePeriodeChoisie(p))}</h1>
      <div class="plage-dates">
        <label class="champ"><span>Du</span><input type="date" data-champ="plage-du" data-cible="${cible}" value="${esc(p.debut)}" min="1900-01-01" max="2999-12-31" /></label>
        <label class="champ"><span>Au</span><input type="date" data-champ="plage-au" data-cible="${cible}" value="${esc(p.fin)}" min="1900-01-01" max="2999-12-31" /></label>
      </div></div>`;
  return `<div class="segments segments-periode" role="group" aria-label="Période regardée">${modes}</div>${suite}`;
}

/** v1.06 — Les opérations de la période regardée, recherche et filtres compris (un virement : ses 2 moitiés). */
function opsFiltrees(p) {
  return C.filtrerOperations(C.operationsDeLaPeriode(etat.operations, p), etat.filtres, catParId, cptParId);
}

/** v1.06 — Une recherche ou un filtre est en cours (+ Entrées / Sorties). */
function filtreActif() {
  const f = etat.filtres;
  return Boolean(f.texte || f.compte || f.categorie || f.sens);
}

function vueOperations() {
  const p = periodeAffichee("ops"); // v1.06 — Mois, Année, Tout ou Du … au
  const comptes = C.comptesActifs(etat.comptes);
  const f = etat.filtres;
  const choixCompte =
    comptes.length > 1
      ? `<select data-champ="filtre-compte" aria-label="Filtrer par compte"><option value="">Tous comptes</option>${comptes
          .map((c) => `<option value="${esc(c.id)}"${f.compte === c.id ? " selected" : ""}>${esc(nomCompteComplet(c))}</option>`) // v1.04
          .join("")}</select>`
      : "";
  const cats = etat.categories
    .filter((c) => !c.supprime)
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr"))
    .map((c) => `<option value="${esc(c.id)}"${f.categorie === c.id ? " selected" : ""}>${esc(c.icone)} ${esc(c.nom)}</option>`)
    .join("");
  const sens = SENS_FILTRE.map((x) => `<button type="button" class="puce" data-action="filtre-sens" data-valeur="${x.id}" aria-pressed="${f.sens === x.id}">${esc(x.nom)}</button>`).join(""); // v1.06
  return `${enTetePeriodeHTML(p, "ops")}
  <div id="resume-ops">${resumeOpsHTML(p)}</div>
  <div class="filtres">
    <input type="search" data-champ="filtre-texte" value="${esc(f.texte)}" placeholder="${p.mode === "mois" ? "Rechercher (libellé, montant…)" : "Rechercher dans la période…"}" aria-label="Rechercher par libellé, montant, catégorie, note" enterkeyhint="search" />
    <div class="puces filtre-sens" role="group" aria-label="Entrées ou sorties">${sens}</div>
    <div class="filtres-selects">${choixCompte}<select data-champ="filtre-categorie" aria-label="Filtrer par catégorie"><option value="">Toutes catégories</option>${cats}</select></div>
  </div>
  <div id="liste-ops">${listeOperationsHTML(p)}</div>`; // v1.06 — + puces Entrées / Sorties ; les totaux (#resume-ops) suivent la recherche
}

/** v1.06 — Les totaux de la période regardée. Ils suivent la recherche et les filtres (« combien chez Carrefour en 2026 ? »).
 *  Mêmes définitions qu'ailleurs : virements entre mes comptes exclus, opérations à venir à part. */
function resumeOpsHTML(p) {
  const ops = opsFiltrees(p);
  const m = C.resumePeriode(ops, p, etat.aujourdhui);
  const sens = etat.filtres.sens;
  const cases = [];
  if (sens !== "sorties") cases.push(`<div><span class="petit doux">Entrées</span>${montantHTML(m.entrees)}</div>`);
  if (sens !== "entrees") cases.push(`<div><span class="petit doux">Sorties</span>${montantHTML(-m.sorties)}</div>`);
  if (!sens) cases.push(`<div><span class="petit doux">${p.mode === "mois" ? "Solde" : "Différence"}</span>${montantHTML(m.solde)}</div>`); // « Différence » : sur plusieurs mois, ce n'est pas le solde du compte
  const aVenir = [sens !== "sorties" && m.aVenirEntrees ? C.formaterEuros(m.aVenirEntrees, { signe: true }) : "", sens !== "entrees" && m.aVenirSorties ? C.formaterEuros(-m.aVenirSorties) : ""].filter(Boolean);
  const notes = [];
  if (aVenir.length) notes.push(`À venir : ${aVenir.join(" et ")}`);
  const av = C.avantLeDepart(ops, etat.comptes, p, etat.aujourdhui);
  if (av.nb) notes.push(`Dont ${pluriel(av.nb, "opération datée", "opérations datées")} d'avant le départ de ${av.nb > 1 ? "leur" : "son"} compte (${C.formaterEuros(av.total, { signe: true })}) : ${av.nb > 1 ? "comptées" : "comptée"} ici, mais pas dans le solde du compte (déjà dans son solde de départ).`);
  if (filtreActif()) notes.push("Totaux des opérations affichées : recherche et filtres compris.");
  return `<div class="bloc resume-mois">${cases.join("")}</div>${notes.map((n) => `<p class="addition-note">${esc(n)}</p>`).join("")}`;
}

function listeOperationsHTML(p) {
  const ops = pourAffichage(opsFiltrees(p), { compte: etat.filtres.compte }); // v1.06
  if (!ops.length) {
    return filtreActif() // v1.06 — + le filtre Entrées / Sorties
      ? `<div class="bloc vide"><strong>Aucune opération ne correspond.</strong><button type="button" class="btn btn-discret" data-action="effacer-filtres">Effacer la recherche</button></div>`
      : `<div class="bloc vide"><strong>${p.mode === "mois" ? "Aucune opération ce mois-ci." : "Aucune opération sur cette période."}</strong>Touchez + pour en noter une.</div>`; // v1.06
  }
  const plusieurs = C.comptesActifs(etat.comptes).length > 1;
  const jourHTML = (g, titre) => `<section class="jour">
      <div class="jour-entete"><${titre} class="petit">${esc(C.nomDuJour(g.date, etat.aujourdhui))}</${titre}>${g.total ? montantHTML(g.total) : ""}</div>
      <div class="bloc liste-ops">${g.operations.map((o) => ligneOperationHTML(o, { plusieursComptes: plusieurs })).join("")}</div>
    </section>`;
  const jours = C.grouperParJour(ops);
  if (p.mode === "mois") return jours.map((g) => jourHTML(g, "h2")).join("");
  return C.grouperParMois(jours) // v1.06 — longues périodes : un repère par mois (h2), les jours dessous (h3)
    .map(
      (mo) => `<section class="mois-groupe">
      <div class="mois-entete"><h2>${esc(C.nomDuMois(mo.a, mo.m))}</h2>${mo.total ? montantHTML(mo.total) : ""}</div>
      ${mo.jours.map((g) => jourHTML(g, "h3")).join("")}
    </section>`
    )
    .join("");
}

/** Redessine les totaux et la liste sans toucher aux champs : la recherche garde le clavier. v1.06 — + les totaux. */
function rendreListeOps() {
  const p = periodeAffichee("ops"); // v1.06
  const resume = $("#resume-ops"); // v1.06 — les totaux suivent la recherche et les filtres
  if (resume) resume.innerHTML = resumeOpsHTML(p); // v1.06
  const zone = $("#liste-ops");
  if (zone) zone.innerHTML = listeOperationsHTML(p);
}

/* ---------- 📊 Stats (simples ; les graphiques complets viendront ensuite) ---------- */

function statLigneHTML(x, total, genre) {
  const cat = catParId.get(x.categorie);
  const pct = C.pourcentage(x.total, total);
  const largeur = Math.max(pct, 1);
  return `<div class="stat-ligne">
    <span class="op-icone" aria-hidden="true">${esc(cat?.icone ?? "❓")}</span>
    <span class="op-texte"><span class="op-titre">${esc(cat?.nom ?? "Catégorie inconnue")}</span><span class="op-sous-titre">${pct} %, ${pluriel(x.nb, "opération", "opérations")}</span></span>
    <span class="montant op-montant">${esc(C.formaterEuros(x.total))}</span>
    <svg class="stat-barre" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true"><rect class="fond-barre" width="100" height="4"/><rect class="barre-${genre}" width="${largeur}" height="4"/></svg>
  </div>`;
}

function vueStats() {
  const p = periodeAffichee("stats"); // v1.06 — Mois, Année, Tout ou Du … au
  return `${enTetePeriodeHTML(p, "stats")}<div id="contenu-stats">${contenuStatsHTML(p)}</div>`; // v1.06
}

/** v1.06 — Les totaux par catégorie de la période (zone redessinée seule quand on change les dates de « Du … au »). */
function contenuStatsHTML(p) {
  const t = C.totauxParCategorie(etat.operations, p, etat.aujourdhui);
  if (!t.sorties.length && !t.entrees.length) {
    return `<div class="bloc vide"><strong>${p.mode === "mois" ? "Rien à montrer pour ce mois." : "Rien à montrer pour cette période."}</strong>Les totaux par catégorie apparaissent dès la première opération.</div>`; // v1.06
  }
  const bloc = (titre, liste, total, genre) =>
    liste.length
      ? `<section class="section"><div class="titre-ligne"><h2>${titre}</h2><span class="montant">${esc(C.formaterEuros(total))}</span></div>
      <div class="bloc">${liste.map((x) => statLigneHTML(x, total, genre)).join("")}</div></section>`
      : "";
  return `<div class="colonnes">${bloc("Sorties par catégorie", t.sorties, t.totalSorties, "sortie") || "<div></div>"}${bloc("Entrées par catégorie", t.entrees, t.totalEntrees, "entree")}</div>
  <p class="addition-note">Sans les virements entre vos comptes ni les opérations à venir.</p>`;
}

/* ---------- ⚙️ Réglages ---------- */

function boutonReglage(action, icone, titre, sousTitre = "", attributs = "") {
  return `<button type="button" class="reglage-bouton" data-action="${action}" ${attributs}>
    <span class="op-icone" aria-hidden="true">${esc(icone)}</span>
    <span class="op-texte"><span class="op-titre">${esc(titre)}</span>${sousTitre ? `<span class="op-sous-titre">${esc(sousTitre)}</span>` : ""}</span>
    <span class="doux" aria-hidden="true">›</span></button>`;
}

function vueReglages() {
  const r = etat.reglages;
  const tous = etat.comptes.filter((c) => !c.supprime).sort((a, b) => Number(a.archive) - Number(b.archive) || a.ordre - b.ordre);
  const comptes = tous
    .map((c) => {
      const solde = C.soldeCompte(c, etat.operations, etat.aujourdhui);
      return boutonReglage("modifier-compte", c.icone || "🏦", nomCompteComplet(c) + (c.archive ? " (archivé)" : ""), C.formaterEuros(solde), `data-id="${esc(c.id)}"`); // v1.04
    })
    .join("");
  const j = joursDepuisSauvegarde();
  const derniere = etat.meta?.derniere_sauvegarde
    ? `Dernière sauvegarde : ${j === 0 ? "aujourd'hui" : j === 1 ? "hier" : `il y a ${j} jours`} (${dateHeure(etat.meta.derniere_sauvegarde)}).`
    : "Aucune sauvegarde pour l'instant.";
  const jd = r.jour_debut_mois;
  const joursPaie = Array.from({ length: 30 }, (_, i) => i + 2)
    .map((n) => `<option value="${n}"${n === (jd > 1 ? jd : 28) ? " selected" : ""}>${n}</option>`)
    .join("");
  const installer = estInstallee()
    ? ""
    : `<section class="section"><h2>Installer l'appli</h2><div class="bloc reglage"><p>${esc(texteInstallation())}</p>${etat.installation ? `<div class="actions"><button type="button" class="btn btn-principal" data-action="installer">📲 Installer l'appli</button></div>` : ""}</div></section>`; // v1.04 — texte adapté au téléphone ou au PC
  const duo = monDuo(); // v1.04 — 👥
  const autres = duo ? autresPrenoms(duo) : []; // v1.04
  const echange = duo ? [duo.dernier_envoi, duo.derniere_reception].filter(Boolean).sort().pop() : null; // v1.04 — le plus récent des deux
  const titreDuo = duo ? (autres.length ? `Mon duo avec ${autres.join(" et ")}` : "Mon duo") : "Tenir nos comptes à deux"; // v1.04
  const sousTitreDuo = duo ? (echange ? `dernier échange : ${ilYa(echange)}` : "aucun échange pour l'instant") : "avec un proche, sans serveur : un simple fichier à s'envoyer"; // v1.04
  const erreurs = etat.erreurs.length
    ? `<p class="champ-erreur">Erreurs récentes :</p>${etat.erreurs.map((e) => `<p class="petit">${esc(e.quand)} : ${esc(e.message)}</p>`).join("")}`
    : "";
  const nbOps = etat.operations.filter((o) => !o.supprime).length;
  return `<h1>Réglages</h1>
  <div class="colonnes">
  <div>
  <section class="section"><h2>Comptes</h2><div class="bloc">${comptes}${boutonReglage("ajouter-compte", "➕", "Ajouter un compte", "livret, espèces, autre banque…")}</div></section>
  <section class="section"><h2>Catégories</h2><div class="bloc">${boutonReglage("gerer-categories", "🏷️", "Gérer les catégories", "renommer, ajouter, archiver")}</div></section>
  <section class="section"><h2>Duo</h2><div class="bloc">${boutonReglage("ouvrir-duo", "👥", titreDuo, sousTitreDuo)}</div></section><!-- v1.04 — 👥 tenir ses comptes à deux -->
  <section class="section"><h2>Partager et soutenir l'appli</h2><div class="bloc">${boutonReglage("ouvrir-partage", "🤝", "Envoyer l'appli à un proche", "un message tout prêt, ou un QR code à scanner")}${boutonReglage("ouvrir-avis", "💬", "Donner mon avis ou une idée", "pour améliorer les prochaines versions")}${boutonReglage("ouvrir-soutien", "☕", "Soutenir l'appli", "un petit don, si elle vous rend service")}</div></section><!-- v1.01 — 🤝 et pas 📤 : à ne pas confondre avec « Partager la sauvegarde », qui contient vos chiffres ; v1.02 — + 💬 avis et ☕ soutien -->
  <section class="section"><h2>Sauvegarde</h2>
    <div class="bloc">
      <div class="reglage"><p>${esc(derniere)}</p><p class="petit doux">Si l'appareil est perdu ou cassé, seules vos sauvegardes gardent vos chiffres. Rangez-les en lieu sûr (Drive, mail…), jamais en lien public.</p></div>
      ${boutonReglage("sauvegarder-fichier", "💾", "Sauvegarder dans un fichier", "un fichier daté, dans vos téléchargements")}
      ${boutonReglage("partager-sauvegarde", "📤", "Partager la sauvegarde", "vers Drive, un mail…")}
      ${boutonReglage("restaurer", "📂", "Restaurer une sauvegarde", "remplace les données de cet appareil")}
      ${etat.copieRestauration ? boutonReglage("annuler-restauration", "🛟", "Revenir à l'état d'avant la dernière restauration", "si vous vous êtes trompé de fichier") : ""}
      ${etat.copieMiseAJour ? boutonReglage("revenir-avant-maj", "🛟", "Revenir à l'état d'avant la mise à jour", `copie automatique du ${dateHeure(etat.copieMiseAJour.cree_le)}, juste avant la version ${etat.copieMiseAJour.vers}`) : ""}<!-- v1.02 — si une mise à jour avait abîmé quelque chose -->
      ${boutonReglage("exporter-anonyme", "🕶️", "Sauvegarde anonymisée", "pour demander de l'aide (à Claude par exemple) sans montrer vos libellés")}
      ${boutonReglage("exporter-csv", "📊", "Exporter pour Excel (CSV)", "toutes les opérations")}
      <label class="champ reglage"><span>Me rappeler de sauvegarder</span><select data-champ="reglage-rappel">${JOURS_RAPPEL.map(([n, t]) => `<option value="${n}"${n === r.rappel_sauvegarde_jours ? " selected" : ""}>${t}</option>`).join("")}</select></label>
    </div>
  </section>
  </div>
  <div>
  <section class="section"><h2>Saisie</h2>
    <div class="bloc reglage"><div class="options">
      <label class="option"><input type="radio" name="mode-saisie" value="rapide" data-champ="reglage-mode-saisie"${r.mode_saisie === "rapide" ? " checked" : ""} /><span><strong>Rapide</strong><br /><span class="petit doux">Toucher la catégorie enregistre aussitôt, avec « ↶ Annuler » pendant quelques secondes.</span></span></label>
      <label class="option"><input type="radio" name="mode-saisie" value="bouton" data-champ="reglage-mode-saisie"${r.mode_saisie === "bouton" ? " checked" : ""} /><span><strong>Avec le bouton Enregistrer</strong><br /><span class="petit doux">On choisit la catégorie, puis on touche « Enregistrer ».</span></span></label>
    </div></div>
  </section>
  <section class="section"><h2>Mois de budget</h2>
    <div class="bloc reglage"><div class="options">
      <label class="option"><input type="radio" name="jour-debut" value="1" data-champ="reglage-jour"${jd === 1 ? " checked" : ""} /><span>Du 1er au dernier jour du mois<br /><span class="petit doux">Conseillé si vos revenus arrivent à des dates variables.</span></span></label>
      <label class="option"><input type="radio" name="jour-debut" value="paie" data-champ="reglage-jour"${jd > 1 ? " checked" : ""} /><span>D'une paie à l'autre, à partir du jour <select data-champ="reglage-jour-paie" aria-label="Jour de paie">${joursPaie}</select></span></label>
    </div></div>
  </section>
  <section class="section"><h2>Affichage</h2>
    <div class="bloc">
      <div class="reglage"><p>Thème</p><div class="segments" role="group" aria-label="Thème">
        ${[
          ["auto", "Auto"],
          ["clair", "Clair"],
          ["sombre", "Sombre"],
        ]
          .map(([v, t]) => `<button type="button" data-action="theme" data-valeur="${v}" aria-pressed="${r.theme === v}">${t}</button>`)
          .join("")}
      </div></div>
      <div class="reglage"><p>Taille du texte</p><div class="taille-texte">
        <button type="button" class="btn" data-action="taille" data-pas="-10" aria-label="Texte plus petit"${r.taille_texte <= 80 ? " disabled" : ""}>A−</button>
        <output aria-live="polite">${r.taille_texte} %</output>
        <button type="button" class="btn" data-action="taille" data-pas="10" aria-label="Texte plus grand"${r.taille_texte >= 150 ? " disabled" : ""}>A+</button>
      </div></div>
    </div>
  </section>
  <section class="section"><h2>Cet appareil</h2>
    <div class="bloc reglage">
      <label class="champ"><span>Nom de l'appareil</span><input type="text" data-champ="reglage-appareil" value="${esc(etat.meta?.appareil ?? "")}" maxlength="40" placeholder="ex. Téléphone" /><span class="champ-aide">Il est noté dans les sauvegardes, pour s'y retrouver.</span></label>
      <label class="option"><input type="checkbox" data-champ="reglage-principal"${r.appareil_principal ? " checked" : ""} /><span>C'est mon appareil principal : j'y note mes opérations.</span></label>
    </div>
  </section>
  ${installer}
  <section class="section a-propos"><h2>À propos</h2>
    <div class="bloc reglage">
      <p><strong>Ma Compta Perso</strong>, version ${VERSION}</p>
      <p>Vos données restent sur cet appareil : rien n'est envoyé sur Internet.</p>
      ${duo ? `<p>En duo, elles partent seulement dans les fichiers que vous envoyez vous-même, par le moyen de votre choix.</p>` : ""}<!-- v1.04 -->

      <p>Logiciel gratuit, fourni tel quel. Faites des sauvegardes.</p>
      <p class="petit doux">${pluriel(nbOps, "opération enregistrée", "opérations enregistrées")}. Protection contre l'effacement automatique par le navigateur : ${etat.persistant ? "oui" : "non accordée (les sauvegardes n'en sont que plus importantes)"}.</p>
      ${erreurs}
    </div>
  </section>
  </div>
  </div>`;
}

/* =====================================================================
   SOUS-ÉCRANS (calque) : saisie, compte, catégories, guide
   ===================================================================== */

function rendreCalque() {
  const calque = $("#calque");
  const haut = etat.guide ? { type: "guide" } : etat.pile[etat.pile.length - 1];
  document.body.classList.toggle("calque-ouvert", Boolean(haut));
  $("#appli").inert = Boolean(haut); // ce qui est dessous ne réagit plus (lecteurs d'écran, clavier)
  if (!haut) {
    calque.hidden = true;
    calque.innerHTML = "";
    rendreBandeaux();
    return;
  }
  calque.hidden = false;
  calque.inert = false;
  const ecrans = { saisie: ecranSaisieHTML, compte: ecranCompteHTML, categories: ecranCategoriesHTML, categorie: ecranCategorieHTML, guide: ecranGuideHTML, partage: ecranPartageHTML, avis: ecranAvisHTML, soutien: ecranSoutienHTML, duo: ecranDuoHTML, reception: ecranReceptionHTML }; // v1.01 — + l'écran « Partager l'appli » ; v1.02 — + « Donner mon avis » et « Soutenir l'appli » ; v1.04 — + 👥 « Duo » et « Fichier reçu »
  calque.innerHTML = ecrans[haut.type](haut);
  calque.scrollTop = 0;
}

/* ---------- ➕ Saisie rapide ---------- */

function ouvrirSaisie({ sens = "depense", edition = null } = {}) {
  const comptes = C.comptesActifs(etat.comptes);
  if (!comptes.length) {
    toast("Créez d'abord un compte dans ⚙️ Réglages.");
    return;
  }
  const parDefaut = comptes.find((c) => c.id === etat.reglages.dernier_compte)?.id ?? comptes[0].id;
  let s;
  if (edition?.lien_virement) {
    const jambes = jambesVirement(edition.lien_virement);
    if (C.virementsIncomplets(jambes).length) return supprimerVirementIncomplet(edition.lien_virement);
    const [de, vers] = jambes;
    s = { edition: edition.lien_virement, sens: "virement", texte: C.centimesVersTexte(Math.abs(de.montant)), categorie: null, compte: de.compte, vers: vers.compte, date: de.date, libelle: de.libelle || "", tiers: "", moyen: "", note: de.note || "" };
  } else if (edition) {
    s = {
      edition: edition.id,
      sens: edition.montant < 0 ? "depense" : "revenu",
      texte: C.centimesVersTexte(Math.abs(edition.montant)),
      categorie: edition.categorie,
      compte: edition.compte,
      vers: null,
      date: edition.date,
      libelle: edition.libelle || "",
      tiers: edition.tiers || "",
      moyen: edition.moyen || "",
      note: edition.note || "",
    };
  } else {
    s = { edition: null, sens, texte: "", categorie: null, compte: parDefaut, vers: comptes.find((c) => c.id !== parDefaut)?.id ?? null, date: etat.aujourdhui, libelle: "", tiers: "", moyen: "", note: "" };
  }
  s.details = Boolean(s.libelle || s.tiers || s.moyen || s.note);
  s.enCours = false;
  etat.saisie = s;
  ouvrir({ type: "saisie" });
}

function modeRapide() {
  return etat.reglages.mode_saisie === "rapide" && !etat.saisie.edition && etat.saisie.sens !== "virement";
}

function grouperMilliers(texte) {
  const [entier, dec] = texte.split(",");
  const groupe = entier.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return dec === undefined ? groupe : `${groupe},${dec}`;
}

function montantSaisiHTML() {
  const s = etat.saisie;
  if (!s.texte) return "0,00 €";
  const signe = s.sens === "depense" ? "− " : s.sens === "revenu" ? "+ " : "";
  return `${signe}${esc(grouperMilliers(s.texte))} €`;
}

function classeMontantSaisi() {
  const s = etat.saisie;
  const couleur = { depense: "m-sortie", revenu: "m-entree", virement: "m-virement" }[s.sens];
  const long = s.texte.length >= 8 ? " long" : ""; // un gros montant rétrécit au lieu d'être coupé
  return `saisie-montant${long} ${s.texte ? couleur : "vide-montant"}`;
}

function pucesDatesHTML() {
  const s = etat.saisie;
  const a = etat.aujourdhui;
  const jours = [
    [a, "Aujourd'hui"],
    [C.ajouterJours(a, -1), "Hier"],
    [C.ajouterJours(a, -2), "Avant-hier"],
  ];
  const autre = !jours.some(([d]) => d === s.date);
  const libelle = s.libelle.trim();
  return (
    jours.map(([d, nom]) => `<button type="button" class="puce" data-action="date" data-date="${d}" aria-pressed="${s.date === d}">${nom}</button>`).join("") +
    `<span class="puce puce-date" aria-pressed="${autre}" title="Autre date">📅${autre ? ` ${esc(C.dateCourte(s.date, a))}` : ""}<input type="date" data-champ="saisie-date" value="${esc(s.date)}" aria-label="Choisir une autre date" /></span>` +
    `<button type="button" class="puce puce-details" data-action="details" aria-pressed="${s.details}" aria-expanded="${s.details}" aria-label="Libellé, note, moyen de paiement" title="Libellé, note…">✎${libelle ? ` <span class="puce-texte">${esc(libelle)}</span>` : ""}</button>`
  );
}

function optionsComptes(selection, { exclure = null } = {}) {
  const liste = C.comptesActifs(etat.comptes);
  const courant = cptParId.get(selection);
  if (courant && !liste.includes(courant)) liste.push(courant); // un compte archivé reste choisi s'il l'était
  return liste
    .filter((c) => c.id !== exclure)
    .map((c) => `<option value="${esc(c.id)}"${c.id === selection ? " selected" : ""}>${esc(c.icone || "🏦")} ${esc(nomCompteComplet(c))}</option>`) // v1.04
    .join("");
}

/** Une opération datée AVANT la date de départ d'un compte est déjà comprise dans son solde de départ :
 *  elle ne le change pas. On le dit clairement, pour qu'un solde « qui ne bouge pas » ne surprenne personne. */
function avertissementDepartHTML() {
  const s = etat.saisie;
  const comptes = s.sens === "virement" ? [s.compte, s.vers] : [s.compte];
  const touche = comptes.map((id) => cptParId.get(id)).find((c) => c && s.date < c.date_depart);
  if (!touche) return "";
  return `<p class="petit avertissement">Date d'avant le départ de « ${esc(touche.nom)} » (${esc(C.dateCourte(touche.date_depart, etat.aujourdhui))}) : déjà comprise dans le solde de départ, elle ne le changera pas.</p>`;
}

function majAvertissementDepart() {
  const zone = $("#saisie-avertissement");
  if (zone) zone.innerHTML = avertissementDepartHTML();
}

/** Le choix du compte n'apparaît que s'il y a un choix à faire (au moins 2 comptes) : une ligne de gagnée sinon. */
function ligneCompteSaisieHTML() {
  const s = etat.saisie;
  if (s.sens === "virement") return "";
  const comptes = C.comptesActifs(etat.comptes);
  if (comptes.length <= 1 && cptParId.get(s.compte)?.archive !== true) return "";
  return `<select data-champ="saisie-compte" aria-label="Compte">${optionsComptes(s.compte)}</select>`;
}

function detailsSaisieHTML() {
  const s = etat.saisie;
  const moyens = C.MOYENS.map((m) => `<option value="${m.id}"${s.moyen === m.id ? " selected" : ""}>${m.nom}</option>`).join("");
  const virement = s.sens === "virement";
  return `<input type="text" class="large" data-champ="saisie-libelle" value="${esc(s.libelle)}" maxlength="80" placeholder="Libellé (ex. Boulangerie)" aria-label="Libellé" enterkeyhint="done" />
    ${virement ? "" : `<input type="text" data-champ="saisie-tiers" value="${esc(s.tiers)}" maxlength="60" placeholder="Chez qui ?" aria-label="Chez qui (ex. Carrefour)" enterkeyhint="done" />
    <select data-champ="saisie-moyen" aria-label="Moyen de paiement"><option value="">Paiement</option>${moyens}</select>`}
    <input type="text" class="large" data-champ="saisie-note" value="${esc(s.note)}" maxlength="200" placeholder="Note" aria-label="Note" enterkeyhint="done" />`;
}

function grilleSaisieHTML() {
  const s = etat.saisie;
  if (s.sens === "virement") {
    return `<label class="champ"><span>De</span><select data-champ="saisie-compte">${optionsComptes(s.compte)}</select></label>
      <label class="champ"><span>Vers</span><select data-champ="saisie-vers">${optionsComptes(s.vers)}</select></label>
      <p class="champ-aide">Un virement entre vos comptes ne compte ni en entrée ni en sortie : l'argent change juste de compte.</p>`;
  }
  const ids = [...etat.ordreCats[s.sens]];
  for (const c of etat.categories) {
    // une catégorie créée pendant la session va à la fin ; celle de l'opération modifiée reste visible même archivée
    if (!c.supprime && !c.systeme && c.sens === s.sens && !ids.includes(c.id) && (!c.archive || c.id === s.categorie)) ids.push(c.id);
  }
  return ids
    .map((id) => {
      const c = catParId.get(id);
      return `<button type="button" class="tuile" data-action="categorie" data-id="${esc(id)}" aria-pressed="${s.categorie === id}"><span class="tuile-icone" aria-hidden="true">${esc(c.icone)}</span><span class="tuile-nom">${esc(c.nom)}</span></button>`;
    })
    .join("");
}

function actionsSaisieHTML() {
  const s = etat.saisie;
  const pret = Boolean(C.texteVersCentimes(s.texte || "")) && (s.sens === "virement" || s.categorie);
  if (s.edition) {
    return `<button type="button" class="btn btn-danger" data-action="supprimer-op">Supprimer</button><button type="button" class="btn btn-principal" data-action="enregistrer"${pret ? "" : " disabled"}>Enregistrer</button>`;
  }
  if (s.sens === "virement") return `<button type="button" class="btn btn-principal" data-action="enregistrer"${pret ? "" : " disabled"}>Enregistrer le virement</button>`;
  if (modeRapide()) return `<p class="petit doux astuce">Montant, puis catégorie : c'est enregistré.</p>`;
  return `<button type="button" class="btn" data-action="enregistrer-nouvelle"${pret ? "" : " disabled"}>Enregistrer + nouvelle</button><button type="button" class="btn btn-principal" data-action="enregistrer"${pret ? "" : " disabled"}>Enregistrer</button>`;
}

function ecranSaisieHTML() {
  const s = etat.saisie;
  const plusieurs = C.comptesActifs(etat.comptes).length > 1;
  const sens = s.edition ? (s.sens === "virement" ? ["virement"] : ["depense", "revenu"]) : plusieurs ? ["depense", "revenu", "virement"] : ["depense", "revenu"];
  const noms = { depense: "Dépense", revenu: "Entrée", virement: "Virement" };
  const titre = s.edition ? "Modifier l'opération" : "Nouvelle opération";
  return `<div class="saisie" role="dialog" aria-modal="true" aria-label="${titre}">
    <div class="saisie-haut">
      <button type="button" class="btn-icone" data-action="fermer" aria-label="Fermer sans enregistrer">✕</button>
      <div class="segments" role="group" aria-label="Type d'opération">${sens.map((x) => `<button type="button" data-action="sens" data-sens="${x}" aria-pressed="${s.sens === x}">${noms[x]}</button>`).join("")}</div>
    </div>
    <div class="saisie-montant-zone">
      <div class="${classeMontantSaisi()}" id="saisie-montant" aria-live="polite">${montantSaisiHTML()}</div>
      <div class="saisie-statut" id="saisie-statut" role="status" aria-live="polite" hidden></div>
    </div>
    <div class="saisie-ligne saisie-puces" id="saisie-dates">${pucesDatesHTML()}</div>
    <div id="saisie-avertissement">${avertissementDepartHTML()}</div>
    <div class="saisie-ligne" id="saisie-compte"${ligneCompteSaisieHTML() ? "" : " hidden"}>${ligneCompteSaisieHTML()}</div>
    <div class="saisie-details" id="saisie-details"${s.details ? "" : " hidden"}>${detailsSaisieHTML()}</div>
    <div class="${s.sens === "virement" ? "virement-comptes" : "grille"}" id="saisie-grille">${grilleSaisieHTML()}</div>
    <div class="saisie-actions" id="saisie-actions">${actionsSaisieHTML()}</div>
    <div class="pave" role="group" aria-label="Pavé numérique">${["1", "2", "3", "4", "5", "6", "7", "8", "9", ",", "0", "⌫"]
      .map((t) => `<button type="button" class="touche" data-action="touche" data-touche="${t}"${t === "⌫" ? ' aria-label="Effacer le dernier chiffre (appui long : tout effacer)"' : ""}>${t}</button>`)
      .join("")}</div>
  </div>`;
}

function majMontantSaisi() {
  const zone = $("#saisie-montant");
  if (!zone) return;
  zone.className = classeMontantSaisi();
  zone.innerHTML = montantSaisiHTML();
  const actions = $("#saisie-actions");
  if (actions) actions.innerHTML = actionsSaisieHTML();
}

function toucher(touche) {
  const s = etat.saisie;
  if (!s) return;
  cacherStatut(); // on tape un montant : le message posé dessus s'efface
  s.texte = touche === "C" ? "" : C.appliquerTouche(s.texte, touche);
  majMontantSaisi();
}

function secouerMontant() {
  const zone = $("#saisie-montant");
  if (!zone) return;
  zone.classList.remove("secoue");
  void zone.offsetWidth; // relance l'animation
  zone.classList.add("secoue");
}

function changerSens(sens) {
  const s = etat.saisie;
  if (!s || s.sens === sens) return;
  s.sens = sens;
  const cat = catParId.get(s.categorie);
  if (!cat || cat.sens !== sens) s.categorie = null;
  if (sens === "virement" && (!s.vers || s.vers === s.compte)) s.vers = C.comptesActifs(etat.comptes).find((c) => c.id !== s.compte)?.id ?? null;
  rendreCalque();
}

function choisirDate(date) {
  if (!etat.saisie || !C.dateValide(date)) return;
  etat.saisie.date = date;
  const zone = $("#saisie-dates");
  if (zone) zone.innerHTML = pucesDatesHTML();
  majAvertissementDepart();
}

function basculerDetails() {
  const s = etat.saisie;
  s.details = !s.details;
  const zone = $("#saisie-details");
  zone.hidden = !s.details;
  const bouton = document.querySelector('[data-action="details"]');
  bouton.setAttribute("aria-pressed", String(s.details));
  bouton.setAttribute("aria-expanded", String(s.details));
  if (s.details) zone.querySelector("input")?.focus();
}

function toucherCategorie(id) {
  const s = etat.saisie;
  if (!s) return;
  if (modeRapide()) {
    if (!C.texteVersCentimes(s.texte || "")) {
      secouerMontant();
      toast("Tapez d'abord le montant.");
      return;
    }
    return enregistrerSaisie({ categorie: id, parTuile: true });
  }
  s.categorie = id;
  for (const t of document.querySelectorAll(".tuile")) t.setAttribute("aria-pressed", String(t.dataset.id === id));
  $("#saisie-actions").innerHTML = actionsSaisieHTML();
}

async function enregistrerSaisie({ categorie = null, nouvelle = false, parTuile = false } = {}) {
  const s = etat.saisie;
  if (!s || s.enCours) return; // anti double toucher
  const centimes = C.texteVersCentimes(s.texte || "");
  if (!centimes || centimes < 0) {
    secouerMontant();
    toast("Tapez d'abord le montant.");
    return;
  }
  if (!C.dateValide(s.date)) {
    toast("La date n'est pas valide.");
    return;
  }
  const m = maintenant();
  s.enCours = true;
  try {
    if (s.sens === "virement") {
      if (!s.compte || !s.vers || s.compte === s.vers) {
        toast("Choisissez deux comptes différents.");
        return;
      }
      let ops;
      if (s.edition) {
        const [de, vers] = jambesVirement(s.edition);
        if (!de || !vers) return operationDisparue();
        const commun = { date: s.date, libelle: s.libelle.trim(), note: s.note.trim(), modifie_le: m };
        ops = [
          { ...de, ...commun, compte: s.compte, montant: -centimes },
          { ...vers, ...commun, compte: s.vers, montant: centimes },
        ];
      } else {
        ops = C.construireVirement({ ids: [nouvelId(), nouvelId()], lien: nouvelId(), de: s.compte, vers: s.vers, montant: centimes, date: s.date, libelle: s.libelle.trim(), note: s.note.trim(), maintenant: m });
      }
      await enregistrer({ operations: ops });
      apresEnregistrement(ops, { message: s.edition ? "Virement modifié ✓" : `Virement de ${C.formaterEuros(centimes)} enregistré ✓`, nouvelle: false, creation: !s.edition });
      return;
    }
    const cat = categorie ?? s.categorie;
    if (!cat) {
      toast("Touchez une catégorie.");
      return;
    }
    const montant = s.sens === "depense" ? -centimes : centimes;
    const champs = { date: s.date, montant, compte: s.compte, categorie: cat, libelle: s.libelle.trim(), tiers: s.tiers.trim(), moyen: s.moyen || null, note: s.note.trim(), modifie_le: m };
    let o;
    if (s.edition) {
      const actuelle = etat.operations.find((x) => x.id === s.edition);
      if (!actuelle || actuelle.supprime) return operationDisparue();
      o = { ...actuelle, ...champs };
    } else {
      o = { id: nouvelId(), pointe: false, recurrence_id: null, lien_virement: null, cree_le: m, supprime: false, ...champs };
    }
    await enregistrer(() => {
      const changements = { operations: [o] };
      if (etat.reglages.dernier_compte !== s.compte) changements.parametres = { reglages: { ...etat.reglages, dernier_compte: s.compte } };
      return changements;
    });
    const c = catParId.get(cat);
    apresEnregistrement([o], {
      message: s.edition ? "Opération modifiée ✓" : `Enregistré : ${C.formaterEuros(montant, { signe: true })} en ${c?.icone ?? ""} ${c?.nom ?? ""}`,
      nouvelle,
      creation: !s.edition,
      parTuile,
    });
  } catch (e) {
    toast(`L'opération n'a PAS été enregistrée : ${e.message}`, { erreur: true, duree: 8000 });
  } finally {
    s.enCours = false;
  }
}

function operationDisparue() {
  fermer();
  toast("Cette opération a été supprimée entre-temps (autre fenêtre ou « Annuler ») : rien n'a été enregistré.", { erreur: true, duree: 6000 });
}

function apresEnregistrement(ops, { message, nouvelle, creation, parTuile = false }) {
  if (nouvelle) {
    const s = etat.saisie;
    Object.assign(s, { texte: "", categorie: null, libelle: "", tiers: "", note: "", moyen: "" });
    rendreCalque();
  } else {
    if (parTuile) etat.ignorerClicsJusqua = performance.now() + 450; // le 2e toucher d'un double toucher sur une tuile ne doit rien ouvrir dessous
    fermer();
  }
  rafraichirVue();
  const annuler = creation ? { action: "↶ Annuler", onAction: () => annulerCreation(ops), duree: DUREE_ANNULER } : {};
  toast(message, annuler);
}

async function annulerCreation(ops) {
  try {
    const m = maintenant();
    await enregistrer({ operations: ops.map((o) => ({ ...o, supprime: true, modifie_le: m })) });
    rafraichirVue();
    toast("Saisie annulée.");
  } catch (e) {
    toast(`Annulation impossible : ${e.message}`, { erreur: true });
  }
}

async function supprimerSaisie() {
  const s = etat.saisie;
  if (!s?.edition) return;
  const ops = s.sens === "virement" ? jambesVirement(s.edition) : [etat.operations.find((o) => o.id === s.edition)].filter(Boolean);
  try {
    const m = maintenant();
    await enregistrer({ operations: ops.map((o) => ({ ...o, supprime: true, modifie_le: m })) });
  } catch (e) {
    toast(`Suppression impossible : ${e.message}`, { erreur: true });
    return;
  }
  fermer();
  rafraichirVue();
  toast("Opération supprimée.", {
    action: "↶ Annuler",
    duree: DUREE_ANNULER,
    onAction: async () => {
      const m2 = maintenant();
      await enregistrer({ operations: ops.map((o) => ({ ...o, supprime: false, modifie_le: m2 })) });
      rafraichirVue();
      toast("Opération remise ✓");
    },
  });
}

/** Un virement dont une des deux opérations manque (fichier abîmé) : il fausse un solde et ne peut pas être modifié. */
async function supprimerVirementIncomplet(lien) {
  const jambes = jambesVirement(lien);
  const ok = await confirmer({
    titre: "Virement incomplet",
    textes: [
      "Il manque une des deux opérations de ce virement (sauvegarde abîmée ?) : il fausse le solde et ne peut pas être modifié.",
      "Le supprimer ? Vous pourrez ensuite le noter à nouveau.",
    ],
    ok: "Supprimer",
    danger: true,
  });
  if (!ok) return;
  const m = maintenant();
  await enregistrer({ operations: jambes.map((o) => ({ ...o, supprime: true, modifie_le: m })) });
  rafraichirVue();
  toast("Virement incomplet supprimé.");
}

/* ---------- 🏦 Compte (ajout / modification) ---------- */

function ecranCompteHTML(haut) {
  const c = haut.id ? cptParId.get(haut.id) : null;
  if (haut.icone === undefined) haut.icone = c?.icone ?? "🏦";
  const nbOps = c ? etat.operations.filter((o) => o.compte === c.id && !o.supprime).length : 0;
  const seulActif = Boolean(c) && !c.archive && C.comptesActifs(etat.comptes).length <= 1; // le dernier compte actif ne s'archive ni ne se supprime
  const types = C.TYPES_COMPTE.map((t) => `<option value="${t.id}"${(c?.type ?? "courant") === t.id ? " selected" : ""}>${t.nom}</option>`).join("");
  return `<div class="ecran" role="dialog" aria-modal="true" aria-labelledby="titre-compte">
    <div class="ecran-entete"><button type="button" class="btn-icone" data-action="fermer" aria-label="Fermer">✕</button><h1 id="titre-compte">${c ? "Modifier le compte" : "Nouveau compte"}</h1><span></span></div>
    <div class="ecran-corps">
      <label class="champ"><span>Nom</span><input type="text" id="compte-nom" value="${esc(c?.nom ?? "")}" maxlength="40" placeholder="ex. Livret A" /></label>
      <label class="champ"><span>Type</span><select id="compte-type">${types}</select></label>
      <div class="champ"><span>Solde de départ</span>
        <div class="champ-montant"><input type="text" inputmode="decimal" id="compte-solde" data-champ="compte-solde" value="${c ? C.centimesVersTexte(c.solde_depart) : ""}" placeholder="0,00" aria-label="Solde de départ en euros" autocomplete="off" /><button type="button" class="btn" data-action="signe" data-cible="compte-solde" aria-label="Mettre en négatif ou en positif">±</button></div>
        <span class="champ-aide">L'argent sur le compte au début de la date de départ. À découvert ? Touchez ± pour le mettre en négatif.</span>
      </div>
      <label class="champ"><span>Date de départ</span><input type="date" id="compte-date" data-champ="compte-date" value="${esc(c?.date_depart ?? etat.aujourdhui)}" /><span class="champ-aide">Les opérations datées d'avant ne changent pas le solde : elles sont déjà comprises dedans.</span></label>
      ${c && nbOps > 0 ? `<p class="champ apercu-compte" id="compte-apercu" aria-live="polite">${apercuCompteHTML(c, c.solde_depart, c.date_depart)}</p>` : ""}
      <div class="champ"><span>Icône</span><div class="choix-icones">${ICONES_COMPTE.map((i) => `<button type="button" class="puce" data-action="icone-compte" data-icone="${i}" aria-pressed="${haut.icone === i}">${i}</button>`).join("")}</div></div>
      ${seulActif ? `<p class="champ champ-aide">C'est votre seul compte actif : il reste là, pour pouvoir noter vos opérations.</p>` : ""}
      ${c && !seulActif ? `<label class="option"><input type="checkbox" id="compte-archive"${c.archive ? " checked" : ""} /><span>Archiver ce compte (il disparaît des listes ; ses opérations restent)</span></label>` : ""}
      <p class="champ-erreur" id="compte-erreur" hidden></p>
      ${c && nbOps === 0 && !seulActif ? `<div class="champ"><button type="button" class="btn btn-danger" data-action="supprimer-compte">Supprimer ce compte</button></div>` : ""}
      ${c && nbOps > 0 && !seulActif ? `<p class="champ champ-aide">${pluriel(nbOps, "opération est notée", "opérations sont notées")} sur ce compte : il ne peut pas être supprimé, mais vous pouvez l'archiver.</p>` : ""}
    </div>
    <div class="ecran-pied"><button type="button" class="btn" data-action="fermer">Annuler</button><button type="button" class="btn btn-principal" data-action="enregistrer-compte">Enregistrer</button></div>
  </div>`;
}

/** v1.06 — Sous la date de départ d'un compte qui a des opérations : le solde d'aujourd'hui qu'on aurait avec ces réglages,
 *  AVANT d'enregistrer. Pourquoi : changer la date ou le solde de départ change le solde ; on le voit (et on le compare
 *  à celui de la banque) avant de valider. Même calcul que partout (calcul.js → detailCompte). */
function apercuCompteHTML(c, solde, date) {
  if (solde === null || !C.dateValide(date)) return "Solde ou date de départ illisible : pas d'aperçu.";
  const d = C.detailCompte({ ...c, solde_depart: solde, date_depart: date }, etat.operations, etat.aujourdhui);
  const actuel = C.soldeCompte(c, etat.operations, etat.aujourdhui);
  const change = d.solde !== actuel;
  const avant = d.nbAvant ? `, ${pluriel(d.nbAvant, "datée", "datées")} d'avant le départ (déjà dans le solde de départ)` : "";
  return `${change ? "Avec ces réglages, solde aujourd'hui" : "Solde aujourd'hui"} : <strong>${esc(C.formaterEuros(d.solde))}</strong>${change ? ` (au lieu de ${esc(C.formaterEuros(actuel))})` : ""}. ${esc(pluriel(d.nbDepuis, "opération comptée", "opérations comptées") + avant)}.`;
}

/** v1.06 — L'aperçu suit la frappe (solde de départ, ±, date de départ). */
function majApercuCompte() {
  const zone = $("#compte-apercu");
  const haut = etat.pile[etat.pile.length - 1];
  const c = haut?.type === "compte" && haut.id ? cptParId.get(haut.id) : null;
  if (!zone || !c) return;
  zone.innerHTML = apercuCompteHTML(c, C.texteVersCentimes($("#compte-solde").value.trim() || "0"), $("#compte-date").value);
}

function erreurChamp(id, message) {
  const zone = $(`#${id}`);
  zone.textContent = message;
  zone.hidden = false;
}

async function enregistrerCompte() {
  const haut = etat.pile[etat.pile.length - 1];
  const c = haut.id ? cptParId.get(haut.id) : null;
  const nom = $("#compte-nom").value.trim();
  const solde = C.texteVersCentimes($("#compte-solde").value.trim() || "0");
  const date = $("#compte-date").value;
  const archive = $("#compte-archive")?.checked ?? false;
  if (!nom) return erreurChamp("compte-erreur", "Donnez un nom au compte.");
  if (solde === null) return erreurChamp("compte-erreur", "Le solde de départ n'est pas un montant lisible (ex. 1234,56).");
  if (!C.dateValide(date)) return erreurChamp("compte-erreur", "La date de départ n'est pas valide.");
  if (archive && !c?.archive && C.comptesActifs(etat.comptes).length <= 1) return erreurChamp("compte-erreur", "Gardez au moins un compte actif pour pouvoir noter vos opérations.");
  const m = maintenant();
  const type = $("#compte-type").value;
  const compte = c
    ? { ...c, nom, type, solde_depart: solde, date_depart: date, icone: haut.icone, archive, modifie_le: m }
    : { id: nouvelId(), nom, type, solde_depart: solde, date_depart: date, icone: haut.icone, couleur: null, ordre: etat.comptes.length, archive: false, cree_le: m, modifie_le: m, supprime: false };
  try {
    await enregistrer({ comptes: [compte] });
  } catch (e) {
    return erreurChamp("compte-erreur", `Le compte n'a PAS été enregistré : ${e.message}`);
  }
  fermer();
  rafraichirVue();
  toast(c ? "Compte modifié ✓" : "Compte ajouté ✓");
}

async function supprimerCompte() {
  const haut = etat.pile[etat.pile.length - 1];
  const c = cptParId.get(haut.id);
  if (!c) return;
  if (etat.operations.some((o) => o.compte === c.id && !o.supprime)) return;
  if (!c.archive && C.comptesActifs(etat.comptes).length <= 1) return erreurChamp("compte-erreur", "C'est votre seul compte actif : il faut en garder un.");
  if (!(await confirmer({ titre: "Supprimer ce compte ?", textes: [`« ${c.nom} » n'a aucune opération. Il sera retiré de l'appli.`], ok: "Supprimer", danger: true }))) return;
  await enregistrer({ comptes: [{ ...c, supprime: true, modifie_le: maintenant() }] });
  fermer();
  rafraichirVue();
  toast("Compte supprimé.");
}

/* ---------- 🏷️ Catégories ---------- */

function ecranCategoriesHTML() {
  const actives = etat.categories.filter((c) => !c.supprime);
  const groupe = (titre, liste, sens) => {
    const tri = liste.sort((a, b) => Number(a.archive) - Number(b.archive) || a.ordre - b.ordre);
    const lignes = tri
      .map((c) =>
        c.systeme
          ? `<div class="reglage-bouton"><span class="op-icone" aria-hidden="true">${esc(c.icone)}</span><span class="op-texte"><span class="op-titre">${esc(c.nom)}</span><span class="op-sous-titre">utilisée automatiquement par les virements</span></span><span></span></div>`
          : boutonReglage("modifier-categorie", c.icone, c.nom + (c.archive ? " (archivée)" : ""), c.description || "", `data-id="${esc(c.id)}"`)
      )
      .join("");
    const ajout = sens ? boutonReglage("ajouter-categorie", "➕", sens === "depense" ? "Nouvelle catégorie de dépense" : "Nouvelle catégorie de revenu", "", `data-sens="${sens}"`) : "";
    return `<section class="section"><h2>${titre}</h2><div class="bloc">${lignes}${ajout}</div></section>`;
  };
  return `<div class="ecran" role="dialog" aria-modal="true" aria-labelledby="titre-categories">
    <div class="ecran-entete"><button type="button" class="btn-icone" data-action="fermer" aria-label="Fermer">✕</button><h1 id="titre-categories">Catégories</h1><span></span></div>
    <div class="ecran-corps">
      ${groupe("Dépenses", actives.filter((c) => c.sens === "depense" && !c.hors_budget), "depense")}
      ${groupe("Revenus", actives.filter((c) => c.sens === "revenu" && !c.hors_budget), "revenu")}
      ${groupe("Hors budget", actives.filter((c) => c.hors_budget), null)}
    </div>
  </div>`;
}

function ecranCategorieHTML(haut) {
  const c = haut.id ? catParId.get(haut.id) : null;
  if (haut.sens === undefined) haut.sens = c?.sens ?? "depense";
  const utilisee = c ? etat.operations.filter((o) => o.categorie === c.id && !o.supprime).length : 0;
  const sensModifiable = !c || utilisee === 0;
  return `<div class="ecran" role="dialog" aria-modal="true" aria-labelledby="titre-categorie">
    <div class="ecran-entete"><button type="button" class="btn-icone" data-action="fermer" aria-label="Fermer">✕</button><h1 id="titre-categorie">${c ? "Modifier la catégorie" : "Nouvelle catégorie"}</h1><span></span></div>
    <div class="ecran-corps">
      <label class="champ"><span>Nom</span><input type="text" id="categorie-nom" value="${esc(c?.nom ?? "")}" maxlength="40" placeholder="ex. Paris hippiques" /></label>
      <div class="champ"><span>Icône</span>
        <input type="text" id="categorie-icone" value="${esc(c?.icone ?? "")}" maxlength="12" placeholder="un émoji" aria-label="Icône (un émoji)" />
        <div class="choix-icones">${ICONES_CATEGORIE.map((i) => `<button type="button" class="puce" data-action="icone-categorie" data-icone="${i}">${i}</button>`).join("")}</div>
      </div>
      ${
        sensModifiable
          ? `<div class="champ"><span>Type</span><div class="segments" role="group" aria-label="Type de catégorie">
        <button type="button" data-action="sens-categorie" data-sens="depense" aria-pressed="${haut.sens === "depense"}">Dépense</button>
        <button type="button" data-action="sens-categorie" data-sens="revenu" aria-pressed="${haut.sens === "revenu"}">Revenu</button></div></div>`
          : `<p class="champ champ-aide">Type : ${c.sens === "depense" ? "dépense" : "revenu"} (non modifiable : ${pluriel(utilisee, "opération l'utilise", "opérations l'utilisent")}).</p>`
      }
      <label class="option"><input type="checkbox" id="categorie-hors-budget"${c?.hors_budget ? " checked" : ""} /><span>Hors budget (comme l'épargne : n'entrera pas dans les budgets)</span></label>
      ${c ? `<label class="option"><input type="checkbox" id="categorie-archive"${c.archive ? " checked" : ""} /><span>Archiver (elle disparaît de la grille de saisie ; ses opérations restent)</span></label>` : ""}
      <p class="champ-erreur" id="categorie-erreur" hidden></p>
      ${c && utilisee === 0 ? `<div class="champ"><button type="button" class="btn btn-danger" data-action="supprimer-categorie">Supprimer cette catégorie</button></div>` : ""}
    </div>
    <div class="ecran-pied"><button type="button" class="btn" data-action="fermer">Annuler</button><button type="button" class="btn btn-principal" data-action="enregistrer-categorie">Enregistrer</button></div>
  </div>`;
}

async function enregistrerCategorie() {
  const haut = etat.pile[etat.pile.length - 1];
  const c = haut.id ? catParId.get(haut.id) : null;
  const nom = $("#categorie-nom").value.trim();
  const icone = $("#categorie-icone").value.trim() || "❓";
  if (!nom) return erreurChamp("categorie-erreur", "Donnez un nom à la catégorie.");
  const m = maintenant();
  const hors_budget = $("#categorie-hors-budget").checked;
  const archive = $("#categorie-archive")?.checked ?? false;
  const categorie = c
    ? { ...c, nom, icone, sens: haut.sens, hors_budget, archive, modifie_le: m }
    : { id: nouvelId(), nom, icone, sens: haut.sens, parent: null, ordre: etat.categories.length, archive: false, hors_budget, description: "", systeme: false, cree_le: m, modifie_le: m, supprime: false };
  try {
    await enregistrer({ categories: [categorie] });
  } catch (e) {
    return erreurChamp("categorie-erreur", `La catégorie n'a PAS été enregistrée : ${e.message}`);
  }
  calculerOrdreCategories();
  fermer();
  toast(c ? "Catégorie modifiée ✓" : "Catégorie ajoutée ✓");
}

async function supprimerCategorie() {
  const haut = etat.pile[etat.pile.length - 1];
  const c = catParId.get(haut.id);
  if (!c || c.systeme || etat.operations.some((o) => o.categorie === c.id && !o.supprime)) return;
  if (!(await confirmer({ titre: "Supprimer cette catégorie ?", textes: [`« ${c.nom} » n'est utilisée par aucune opération.`], ok: "Supprimer", danger: true }))) return;
  await enregistrer({ categories: [{ ...c, supprime: true, modifie_le: maintenant() }] });
  calculerOrdreCategories();
  fermer();
  toast("Catégorie supprimée.");
}

/* ---------- 🤝 v1.01 — Partager l'appli ----------
   Tout le monde reçoit la même appli : chacun signe le message de SON prénom (rangé sur l'appareil,
   jamais dans les sauvegardes). Le texte du message, lui, est fixé par l'éditeur dans calcul.js. */

function ecranPartageHTML() { // v1.01 — envoyer l'appli à un proche
  const prenom = etat.meta?.prenom ?? "";
  const peutPartager = typeof navigator.share === "function"; // Chrome Android 61+, Chrome/Edge Windows, Safari iPhone 12.2+ (vérifié sur MDN)
  return `<div class="ecran" role="dialog" aria-modal="true" aria-labelledby="titre-partage">
    <div class="ecran-entete"><button type="button" class="btn-icone" data-action="fermer" aria-label="Fermer">✕</button><h1 id="titre-partage">Partager l'appli</h1><span></span></div>
    <div class="ecran-corps">
      <p class="champ">Envoyez l'appli à un proche : il la reçoit vide, et ses chiffres restent chez lui. Le message contient seulement le lien, aucun de vos chiffres.</p>
      <label class="champ"><span>Votre prénom</span><input type="text" data-champ="partage-prenom" value="${esc(prenom)}" maxlength="${C.MAX_PRENOM}" placeholder="ex. Rocco" autocomplete="given-name" enterkeyhint="done" /><span class="champ-aide">Il signe le message (« Salut, c'est … ! ») et reste sur cet appareil.</span></label>
      <div class="actions champ">
        ${peutPartager ? `<button type="button" class="btn btn-principal" data-action="partager-appli">📤 Partager le message</button>` : ""}
        <button type="button" class="btn${peutPartager ? "" : " btn-principal"}" data-action="copier-message">📋 Copier le message</button>
      </div>
      <div class="champ qr-partage"><!-- v1.01 — le QR code AVANT l'aperçu du message : on le trouve sans défiler -->
        <span>De la main à la main</span>
        <img src="icones/qr-ma-compta.svg" alt="QR code de l'adresse ${esc(ADRESSE_APPLI)}" width="220" height="220" />
        <span class="champ-aide">Votre proche vise ce code avec l'appareil photo de son téléphone : le lien ${esc(ADRESSE_APPLI)} s'ouvre.</span>
      </div>
      <div class="champ"><span>Aperçu du message</span><p class="message-partage" id="message-partage">${esc(C.messagePartage(prenom, ADRESSE_APPLI))}</p></div><!-- v1.01 — l'aperçu, en dernier -->
    </div>
  </div>`;
}

function messageActuel() { // v1.01 — signé du prénom tel qu'il est tapé, même s'il n'est pas encore enregistré
  const champ = $('[data-champ="partage-prenom"]');
  return C.messagePartage(champ ? champ.value : (etat.meta?.prenom ?? ""), ADRESSE_APPLI);
}

async function partagerAppli() { // v1.01 — ouvre WhatsApp, SMS, mail… avec le message déjà écrit
  try {
    await navigator.share({ text: messageActuel() }); // le texte seul, lien compris : avec « url » en plus, certaines applis l'afficheraient deux fois
  } catch (e) {
    if (e?.name === "AbortError") return; // partage annulé par vous : rien à signaler
    toast("Le partage n'est pas possible ici : utilisez « Copier le message ».", { erreur: true, duree: 6000 });
  }
}

async function copierMessage() { // v1.01 — à coller ensuite où vous voulez
  try {
    await navigator.clipboard.writeText(messageActuel());
    toast("Message copié ✓ Collez-le dans WhatsApp, un SMS ou un mail.", { duree: 5000 });
  } catch {
    const zone = $("#message-partage"); // secours : le texte est sélectionné, il reste à faire « Copier »
    if (zone) getSelection().selectAllChildren(zone);
    toast("Copie automatique impossible : le message est sélectionné, faites « Copier ».", { erreur: true, duree: 6000 });
  }
}

/* ---------- 💬 v1.02 — Donner mon avis ----------
   L'appli n'a pas de serveur et n'envoie rien : elle PRÉPARE le message, la personne l'envoie elle-même
   (sa messagerie, WhatsApp…). Ce qui est tapé est gardé dans l'écran ouvert (etat.pile) : si l'écran est redessiné
   (une autre fenêtre a écrit dans la base), le texte n'est pas perdu. */

const EXEMPLES_AVIS = { // v1.02 — le texte d'exemple du champ, selon le genre de message
  idee: "ex. Pouvoir répartir une dépense sur deux catégories…",
  probleme: "Qu'avez-vous fait ? Que s'est-il passé ? Sur quel écran ?",
  avis: "Ce qui vous plaît, ce qui vous gêne…",
};

function ecranAvisHTML(haut) { // v1.02
  const peutPartager = typeof navigator.share === "function"; // Chrome Android 61+, Chrome/Edge Windows, Safari iPhone 12.2+ (vérifié sur MDN pour la v1.01)
  const a = avisActuel(haut);
  const genres = C.TYPES_AVIS.map((t) => `<button type="button" data-action="genre-avis" data-genre="${t.id}" aria-pressed="${haut.genre === t.id}">${t.icone} ${esc(t.nom)}</button>`).join("");
  const etoiles = [1, 2, 3, 4, 5].map((n) => `<button type="button" class="etoile" data-action="note-avis" data-note="${n}" aria-label="${n} sur 5" aria-pressed="${n <= haut.note}">${n <= haut.note ? "★" : "☆"}</button>`).join("");
  return `<div class="ecran" role="dialog" aria-modal="true" aria-labelledby="titre-avis">
    <div class="ecran-entete"><button type="button" class="btn-icone" data-action="fermer" aria-label="Fermer">✕</button><h1 id="titre-avis">Donner mon avis</h1><span></span></div>
    <div class="ecran-corps">
      <p class="champ">Une idée, un problème, un avis ? Ils servent à améliorer les prochaines versions. L'appli prépare le message, et c'est vous qui l'envoyez : rien ne part tout seul, et jamais vos chiffres.</p>
      <div class="champ"><span>C'est…</span><div class="segments segments-avis" role="group" aria-label="Genre de message">${genres}</div></div>
      <div class="champ" id="avis-note"${haut.genre === "avis" ? "" : " hidden"}><span>Votre note (facultatif)</span><div class="etoiles" role="group" aria-label="Note sur 5">${etoiles}</div></div>
      <label class="champ"><span>Votre message</span><textarea data-champ="avis-texte" id="avis-texte" maxlength="${C.MAX_AVIS}" rows="5" placeholder="${esc(EXEMPLES_AVIS[haut.genre])}">${esc(haut.texte)}</textarea><span class="champ-aide">${C.MAX_AVIS} caractères au plus. Pour un problème, l'appli ajoute la version et le type d'appareil (voyez l'aperçu).</span></label>
      <div class="actions champ">
        <a class="btn btn-principal" id="avis-mail" data-action="envoyer-avis" href="${esc(C.lienMail(EDITEUR_MAIL, a.sujet, a.corps))}">✉️ Envoyer par mail</a>
        ${peutPartager ? `<button type="button" class="btn" data-action="partager-avis">📤 Autre moyen</button>` : ""}
        <button type="button" class="btn" data-action="copier-avis">📋 Copier</button>
      </div>
      <p class="champ champ-aide">Le message part vers l'éditeur de l'appli : <strong class="adresse">${esc(EDITEUR_MAIL)}</strong></p>
      <div class="champ"><span>Aperçu du message</span><p class="message-partage" id="apercu-avis">${esc(a.corps)}</p></div>
    </div>
  </div>`;
}

function avisActuel(haut = etat.pile[etat.pile.length - 1]) { // v1.02 — le message tel qu'il partira, au caractère près
  const infos = C.infosAppareil({ ua: navigator.userAgent, largeur: innerWidth, hauteur: innerHeight, installee: estInstallee(), taille: etat.reglages.taille_texte, theme: etat.reglages.theme });
  return C.messageAvis({ type: haut?.genre, note: haut?.note ?? 0, texte: haut?.texte ?? "", version: VERSION, infos });
}

function avisVide() { // v1.02 — rien d'écrit (une note seule, dans « Un avis », suffit)
  const haut = etat.pile[etat.pile.length - 1];
  return !(haut?.texte ?? "").trim() && !(haut?.genre === "avis" && haut.note > 0);
}

function majAvis() { // v1.02 — l'aperçu et le lien « mailto » suivent la frappe
  const a = avisActuel();
  const apercu = $("#apercu-avis");
  if (apercu) apercu.textContent = a.corps;
  const lien = $("#avis-mail");
  if (lien) lien.href = C.lienMail(EDITEUR_MAIL, a.sujet, a.corps);
}

function choisirGenreAvis(genre) { // v1.02 — sans redessiner l'écran : le texte tapé et le clavier restent en place
  const haut = etat.pile[etat.pile.length - 1];
  if (haut?.type !== "avis" || !C.TYPES_AVIS.some((t) => t.id === genre)) return;
  haut.genre = genre;
  for (const b of document.querySelectorAll('[data-action="genre-avis"]')) b.setAttribute("aria-pressed", String(b.dataset.genre === genre));
  const note = $("#avis-note");
  if (note) note.hidden = genre !== "avis";
  const champ = $("#avis-texte");
  if (champ) champ.placeholder = EXEMPLES_AVIS[genre];
  majAvis();
}

function noterAvis(n) { // v1.02 — toucher la même étoile une 2e fois retire la note
  const haut = etat.pile[etat.pile.length - 1];
  if (haut?.type !== "avis") return;
  haut.note = haut.note === n ? 0 : n;
  for (const b of document.querySelectorAll('[data-action="note-avis"]')) {
    const allumee = Number(b.dataset.note) <= haut.note;
    b.textContent = allumee ? "★" : "☆";
    b.setAttribute("aria-pressed", String(allumee));
  }
  majAvis();
}

function envoyerAvis(e) { // v1.02 — c'est le lien « mailto » qui ouvre la messagerie ; on ne l'arrête que si le message est vide
  if (avisVide()) {
    e?.preventDefault();
    toast("Écrivez d'abord quelques mots.", { erreur: true });
    $("#avis-texte")?.focus();
    return;
  }
  majAvis(); // le lien porte exactement le dernier caractère tapé
  toast("Votre messagerie s'ouvre avec le message : vérifiez-le, puis envoyez-le. Rien ne s'ouvre ? Utilisez « 📋 Copier ».", { duree: 8000 });
}

async function partagerAvis() { // v1.02 — WhatsApp, SMS… : la personne choisit à qui l'envoyer
  if (avisVide()) {
    toast("Écrivez d'abord quelques mots.", { erreur: true });
    return;
  }
  try {
    await navigator.share({ text: avisActuel().corps });
  } catch (e) {
    if (e?.name === "AbortError") return; // partage annulé : rien à signaler
    toast("Le partage n'est pas possible ici : utilisez « Copier ».", { erreur: true, duree: 6000 });
  }
}

async function copierAvis() { // v1.02 — à coller dans un mail (webmail sur PC) ou dans WhatsApp
  if (avisVide()) {
    toast("Écrivez d'abord quelques mots.", { erreur: true });
    return;
  }
  try {
    await navigator.clipboard.writeText(avisActuel().corps);
    toast(`Message copié ✓ Collez-le dans un mail à ${EDITEUR_MAIL}.`, { duree: 6000 });
  } catch {
    const zone = $("#apercu-avis"); // secours : le texte est sélectionné, il reste à faire « Copier »
    if (zone) getSelection().selectAllChildren(zone);
    toast("Copie automatique impossible : le message est sélectionné, faites « Copier ».", { erreur: true, duree: 6000 });
  }
}

/* ---------- ☕ v1.02 — Soutenir l'appli ----------
   Un don facultatif, par PayPal. L'appli ne fait que montrer l'adresse : le paiement se passe chez PayPal. */

function ecranSoutienHTML() { // v1.02
  return `<div class="ecran" role="dialog" aria-modal="true" aria-labelledby="titre-soutien">
    <div class="ecran-entete"><button type="button" class="btn-icone" data-action="fermer" aria-label="Fermer">✕</button><h1 id="titre-soutien">Soutenir l'appli</h1><span></span></div>
    <div class="ecran-corps">
      <p class="champ">Ma Compta Perso est gratuite et sans pub, et elle le restera. Si elle vous rend service, vous pouvez soutenir son éditeur par un petit don, du montant de votre choix.</p>
      <p class="champ champ-aide">C'est facultatif : sans don, l'appli marche exactement pareil.</p>
      <div class="champ"><span>Par PayPal</span>
        <ol class="etapes-don">
          <li>Copiez l'adresse PayPal de l'éditeur : <strong class="adresse" id="adresse-paypal">${esc(EDITEUR_PAYPAL)}</strong></li>
          <li>Dans votre appli PayPal (ou sur paypal.com), touchez « Envoyer », collez l'adresse et choisissez le montant.</li>
        </ol>
      </div>
      <div class="actions champ">
        <button type="button" class="btn btn-principal" data-action="copier-paypal">📋 Copier l'adresse PayPal</button>
        <a class="btn" href="${esc(LIEN_PAYPAL)}" target="_blank" rel="noopener noreferrer">Ouvrir PayPal ↗</a>
      </div>
      <p class="champ champ-aide">Le paiement se fait chez PayPal : l'appli n'en voit rien, et vos chiffres ne sont jamais envoyés.</p>
      <p class="champ">Merci ! 🙏</p>
    </div>
  </div>`;
}

async function copierPaypal() { // v1.02
  try {
    await navigator.clipboard.writeText(EDITEUR_PAYPAL);
    toast("Adresse copiée ✓ Collez-la dans PayPal, à « Envoyer ».", { duree: 6000 });
  } catch {
    const zone = $("#adresse-paypal");
    if (zone) getSelection().selectAllChildren(zone);
    toast("Copie automatique impossible : l'adresse est sélectionnée, faites « Copier ».", { erreur: true, duree: 6000 });
  }
}

/* ---------- 👥 v1.04 — Duo : tenir les mêmes comptes à deux ----------
   Pas de serveur : chacun envoie un fichier à l'autre (WhatsApp, mail…), et l'appli qui le reçoit le FUSIONNE
   (calcul.js : fusionnerDuo). On partage tout : comptes et opérations. Les réglages restent propres à chaque appareil. */

function ecranDuoHTML(haut) { // v1.04
  const duo = monDuo();
  const entete = `<div class="ecran-entete"><button type="button" class="btn-icone" data-action="fermer" aria-label="Fermer">✕</button><h1 id="titre-duo">Duo</h1><span></span></div>`;
  if (etat.meta?.exemple) {
    return `<div class="ecran" role="dialog" aria-modal="true" aria-labelledby="titre-duo">${entete}
      <div class="ecran-corps"><p class="champ">Le duo ne marche pas avec les données d'exemple (elles sont inventées). Effacez-les d'abord : bandeau de l'accueil, « Effacer et commencer ».</p></div></div>`;
  }
  if (haut.prenom === undefined) haut.prenom = etat.meta?.prenom ?? "";
  const champPrenom = `<label class="champ"><span>Votre prénom</span><input type="text" data-champ="duo-prenom" value="${esc(haut.prenom)}" maxlength="${C.MAX_PRENOM}" placeholder="ex. Rocco" autocomplete="given-name" enterkeyhint="done" /><span class="champ-aide">Il s'affiche chez l'autre, à côté de vos opérations.</span></label>
      <p class="champ-erreur" id="duo-erreur" hidden></p>`;
  if (!duo) {
    return `<div class="ecran" role="dialog" aria-modal="true" aria-labelledby="titre-duo">${entete}
    <div class="ecran-corps">
      <p class="champ">Tenez vos comptes à deux : ce que l'un note, l'autre le voit, après un simple échange de fichier.</p>
      <div class="champ"><span>Comment ça marche</span>
        <ol class="etapes-don">
          <li>Vous créez le duo : vos données partent dans un fichier, que vous envoyez à votre proche (WhatsApp, mail…).</li>
          <li>Il le reçoit dans son appli : vos comptes et les siens sont réunis.</li>
          <li>Ensuite, chacun envoie ses nouveautés quand il veut : l'appli les ajoute, sans doublon et sans rien écraser.</li>
        </ol>
      </div>
      <ul class="promesses champ">
        <li><span aria-hidden="true">👥</span><span>Vous partagez tout : comptes et opérations. Chacun voit qui a noté quoi.</span></li>
        <li><span aria-hidden="true">🔒</span><span>Aucun serveur : le fichier passe seulement par le moyen que vous choisissez. Envoyez-le en message privé : il contient tous vos chiffres.</span></li>
      </ul>
      ${champPrenom}
      <div class="actions champ">
        <button type="button" class="btn btn-principal" data-action="creer-duo">👥 Créer le duo et envoyer mes données</button>
        <button type="button" class="btn" data-action="rejoindre-duo">📥 J'ai reçu un fichier de duo</button>
      </div>
    </div></div>`;
  }
  const membres = Object.entries(duo.membres || {})
    .sort(([a], [b]) => Number(b === moi()) - Number(a === moi()))
    .map(([id, m]) => {
      const estMoi = id === moi();
      const detail = estMoi ? "cet appareil" : m.vu_le ? `dernières nouvelles : ${dateHeure(m.vu_le)}` : "";
      return `<li><span aria-hidden="true">👤</span><span><strong>${esc(m.prenom || "?")}</strong>${m.appareil ? ` · ${esc(m.appareil)}` : ""}${detail ? `<br /><span class="petit doux">${esc(detail)}</span>` : ""}</span></li>`;
    })
    .join("");
  const envoi = duo.dernier_envoi ? `Dernier envoi : ${ilYa(duo.dernier_envoi)} (${dateHeure(duo.dernier_envoi)}).` : "Vous n'avez encore rien envoyé.";
  return `<div class="ecran" role="dialog" aria-modal="true" aria-labelledby="titre-duo">${entete}
    <div class="ecran-corps">
      <div class="champ"><span>Dans ce duo</span><ul class="promesses">${membres}</ul></div>
      <div class="actions champ">
        <button type="button" class="btn btn-principal" data-action="envoyer-duo">📤 Envoyer mes données</button>
        <button type="button" class="btn" data-action="recevoir-duo">📥 Recevoir un fichier</button>
      </div>
      <p class="champ champ-aide">${esc(envoi)} Envoyez le fichier en message privé : il contient tous vos chiffres.</p>
      <p class="champ champ-aide">Sur Android (appli installée), on peut aussi recevoir directement : dans WhatsApp, appui long sur le fichier, Partager, puis « Ma Compta ».</p>
      ${champPrenom}
      ${etat.copieFusion ? `<div class="champ"><button type="button" class="btn btn-discret" data-action="annuler-fusion">🛟 Revenir à l'état d'avant la dernière réception</button></div>` : ""}
      <div class="champ"><button type="button" class="btn btn-danger" data-action="quitter-duo">Quitter le duo</button></div>
    </div></div>`;
}

function ecranReceptionHTML(haut) { // v1.04 — ce que contient le fichier reçu, et ce qui va changer ici, AVANT de l'ajouter
  const titre = haut.erreur ? "Fichier non ajouté" : haut.rejoindre ? "Rejoindre un duo" : "Fichier reçu";
  const entete = `<div class="ecran-entete"><button type="button" class="btn-icone" data-action="fermer" aria-label="Fermer">✕</button><h1 id="titre-reception">${titre}</h1><span></span></div>`;
  if (haut.erreur) {
    return `<div class="ecran" role="dialog" aria-modal="true" aria-labelledby="titre-reception">${entete}
      <div class="ecran-corps"><p class="champ" id="reception-message">${esc(haut.erreur)}</p><p class="champ champ-aide">Rien n'a été modifié.</p></div>
      <div class="ecran-pied"><button type="button" class="btn btn-principal" data-action="fermer">OK</button></div></div>`;
  }
  const f = haut.fichier;
  const qui = f.de.prenom || f.de.appareil || "Votre proche";
  const lignes = C.resumeBilan(haut.bilan);
  const quoi = lignes.length
    ? `<ul class="etapes-don" id="reception-bilan">${lignes.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`
    : `<p id="reception-bilan">Rien de nouveau : vous êtes déjà à jour.</p>`;
  const avert = (haut.avertissements || []).map((a) => `<p class="champ petit avertissement">${esc(a)}</p>`).join("");
  if (haut.rejoindre) {
    const nbOps = f.operations.filter((o) => !o.supprime && (!o.lien_virement || o.montant < 0)).length; // un virement = une ligne
    const nbComptes = f.comptes.filter((c) => !c.supprime).length;
    return `<div class="ecran" role="dialog" aria-modal="true" aria-labelledby="titre-reception">${entete}
    <div class="ecran-corps">
      <div class="champ"><p id="reception-message"><strong>${esc(qui)}</strong> vous invite dans son duo.</p></div><!-- un <p> dans le bloc : le prénom en gras reste sur la même ligne que la phrase -->
      <p class="champ">Vous allez tenir vos comptes à deux : vous partagerez TOUT, comptes et opérations. Les siens arrivent ici ; les vôtres arriveront chez ${esc(qui)} quand vous lui enverrez votre fichier.</p>
      <div class="champ"><span>Dans son fichier (${esc(dateHeure(f.cree_le))})</span><p>${pluriel(nbComptes, "compte", "comptes")}, ${pluriel(nbOps, "opération", "opérations")}.</p></div>
      <div class="champ"><span>Ce qui sera ajouté ici</span>${quoi}</div>
      ${avert}
      <label class="champ"><span>Votre prénom</span><input type="text" data-champ="reception-prenom" value="${esc(haut.prenom)}" maxlength="${C.MAX_PRENOM}" placeholder="ex. Sandra" autocomplete="given-name" enterkeyhint="done" /><span class="champ-aide">Il s'affichera chez ${esc(qui)}, à côté de vos opérations.</span></label>
      <p class="champ-erreur" id="reception-erreur" hidden></p>
    </div>
    <div class="ecran-pied"><button type="button" class="btn" data-action="fermer">Annuler</button><button type="button" class="btn btn-principal" data-action="confirmer-reception">Rejoindre le duo</button></div></div>`;
  }
  return `<div class="ecran" role="dialog" aria-modal="true" aria-labelledby="titre-reception">${entete}
    <div class="ecran-corps">
      <div class="champ"><p id="reception-message">Fichier de <strong>${esc(qui)}</strong>, du ${esc(dateHeure(f.cree_le))}.</p></div>
      <div class="champ"><span>Ce qui change ici</span>${quoi}</div>
      ${avert}
      ${lignes.length ? `<p class="champ champ-aide">Une copie de vos données d'avant est gardée : ⚙️ Réglages → Duo → 🛟.</p>` : ""}
    </div>
    <div class="ecran-pied">${lignes.length ? `<button type="button" class="btn" data-action="fermer">Annuler</button><button type="button" class="btn btn-principal" data-action="confirmer-reception">Ajouter ces changements</button>` : `<button type="button" class="btn btn-principal" data-action="confirmer-reception">OK</button>`}</div></div>`;
}

/** v1.04 — Le fichier de duo de cet appareil, et son nom. `donnees` : les données à mettre dedans (par défaut, celles de l'appli). */
function fichierDuo(duo, prenom, donnees = etat) {
  const f = C.construireFichierDuo(donnees, { duo, de: { appareil_id: moi(), prenom, appareil: etat.meta?.appareil || nomAppareilParDefaut() }, versionAppli: VERSION, maintenant: maintenant() });
  return { contenu: JSON.stringify(f), nom: C.nomFichierDuo(prenom, etat.aujourdhui), cree_le: f.cree_le };
}

/** v1.04 — Envoie le fichier : feuille de partage sur téléphone (WhatsApp…), téléchargement sur PC.
 *  `apres` (l'enregistrement de la date d'envoi…) ne se fait que si l'envoi a eu lieu. */
async function livrerDuo({ contenu, nom }, apres) {
  let r;
  try {
    if (pointeurTactile()) r = await partagerOuTelecharger(contenu, nom, "application/json");
    else {
      telecharger(contenu, nom, "application/json");
      r = "telechargement";
    }
  } catch (e) {
    if (e?.name === "AbortError") toast("Envoi annulé : rien n'est parti.");
    else toast(`Envoi impossible : ${e.message}`, { erreur: true });
    return;
  }
  await apres();
  if (etat.pile[etat.pile.length - 1]?.type === "duo") rendreCalque();
  else rafraichirVue();
  toast(
    r === "partage" ? "Fichier envoyé ✓ Votre proche le reçoit dans son appli : 📥 Recevoir (ou Partager → Ma Compta sur Android)." : `Fichier téléchargé (${nom}) : envoyez-le à votre proche en message privé (WhatsApp, mail…).`,
    { duree: 9000 }
  );
}

/** v1.04 — « Créer le duo et envoyer mes données ». Sans « await » avant l'envoi : la feuille de partage du téléphone
 *  exige que ce soit la suite DIRECTE de votre toucher. Le duo n'est enregistré qu'une fois le fichier parti. */
function creerDuo() {
  const prenom = C.normaliserPrenom($('[data-champ="duo-prenom"]')?.value ?? "");
  if (!prenom) return erreurChamp("duo-erreur", "Écrivez votre prénom : il s'affichera chez l'autre, à côté de vos opérations.");
  if (!moi()) return erreurChamp("duo-erreur", "L'appli n'est pas encore prête : fermez cet écran et recommencez.");
  const m = maintenant();
  const duo = { id: nouvelId(), cree_le: m, membres: { [moi()]: { prenom, appareil: etat.meta.appareil || nomAppareilParDefaut(), vu_le: m } }, dernier_envoi: null, derniere_reception: null };
  // Mes comptes et opérations notés avant la v1.04 n'ont pas d'auteur : ils deviennent les miens (sans changer leur date).
  const signes = {};
  for (const t of ["comptes", "operations"]) signes[t] = etat[t].filter((x) => !x.cree_par).map((x) => ({ ...x, cree_par: moi() }));
  const remplacer = (liste, nouveaux) => liste.map((x) => nouveaux.find((y) => y.id === x.id) ?? x);
  const donnees = { ...etat, comptes: remplacer(etat.comptes, signes.comptes), operations: remplacer(etat.operations, signes.operations) };
  const fichier = fichierDuo(duo, prenom, donnees);
  return livrerDuo(fichier, async () => {
    await enFile(async () => {
      await S.ecrire({ ...signes, parametres: { meta: { ...etat.meta, prenom, duo: { ...duo, dernier_envoi: fichier.cree_le } } } });
      await chargerDonnees();
    });
    prevenirAutresFenetres();
  });
}

/** v1.04 — « 📤 Envoyer mes données » (aussi proposé juste après une réception). Même règle : rien d'attendu avant l'envoi. */
function envoyerDuo() {
  const duo = monDuo();
  if (!duo) return;
  const prenom = etat.meta?.prenom ?? "";
  const fichier = fichierDuo(duo, prenom);
  return livrerDuo(fichier, async () => {
    await enregistrer(() => ({ parametres: { meta: { ...etat.meta, duo: { ...etat.meta.duo, dernier_envoi: fichier.cree_le } } } }));
  });
}

function choisirFichierDuo() { // v1.04
  const champ = $("#fichier-duo");
  champ.value = "";
  champ.click();
}

/** v1.04 — Un fichier reçu (choisi, ou arrivé par « Partager ») : on le vérifie, on calcule ce qui changerait, on le montre.
 *  Rien n'est écrit avant « Ajouter » / « Rejoindre ». */
function preparerReception(texte) {
  let obj = null;
  try {
    obj = JSON.parse(texte);
  } catch {
    /* illisible : message ci-dessous */
  }
  const v = obj ? C.verifierFichierDuo(obj) : { ok: false, erreur: "Ce fichier n'est pas un fichier de duo de Ma Compta Perso (ou il est abîmé)." };
  let haut;
  if (!v.ok) haut = { type: "reception", erreur: v.erreur };
  else {
    const f = v.fichier;
    const duo = monDuo();
    let erreur = "";
    if (etat.meta?.exemple) erreur = "Vous êtes sur les données d'EXEMPLE. Effacez-les d'abord (bandeau de l'accueil, « Effacer et commencer »), puis recevez à nouveau le fichier.";
    else if (moi() && f.de.appareil_id === moi()) erreur = "Ce fichier a été envoyé depuis cet appareil : il n'apporte rien de nouveau ici. Recevez plutôt celui de votre proche.";
    else if (duo && duo.id !== f.duo.id) erreur = `Ce fichier vient d'un autre duo (celui de ${f.de.prenom || "quelqu'un d'autre"}). Pour le rejoindre, quittez d'abord votre duo actuel (⚙️ Réglages → Duo).`;
    if (erreur) haut = { type: "reception", erreur };
    else {
      const apercu = C.fusionnerDuo(etat, f, { signerAnciens: duo ? null : moi() || "cet-appareil", maintenant: maintenant(), appareilId: moi() });
      haut = { type: "reception", fichier: f, rejoindre: !duo, bilan: apercu.bilan, avertissements: v.avertissements, prenom: etat.meta?.prenom ?? "" };
    }
  }
  if (etat.guide) {
    lireGuide(); // ce qui était tapé dans le guide n'est pas perdu : on y revient si on annule
    haut.guide = etat.guide;
    etat.guide = null;
  }
  ouvrir(haut);
}

async function lireFichierDuo(fichier) { // v1.04
  let texte = "";
  try {
    texte = await fichier.text();
  } catch {
    /* illisible : preparerReception le dira */
  }
  preparerReception(texte);
}

/** v1.04 — Un fichier arrivé par « Partager → Ma Compta » (Android) : le service worker l'a gardé de côté. */
async function lireReceptionEnAttente() {
  if (!("caches" in globalThis)) return;
  const boite = await caches.open("reception-ma-compta");
  const cle = new URL("reception-en-attente", document.baseURI).href;
  const r = await boite.match(cle);
  if (!r) {
    toast("Aucun fichier n'est arrivé : réessayez, ou utilisez ⚙️ Réglages → Duo → 📥 Recevoir un fichier.", { erreur: true, duree: 8000 });
    return;
  }
  const texte = await r.text();
  await boite.delete(cle); // lu une seule fois
  preparerReception(texte);
}

/** v1.04 — « Ajouter ces changements » / « Rejoindre le duo » : la fusion, en UNE opération (stockage.js), copie 🛟 comprise. */
async function appliquerReception() {
  const haut = etat.pile[etat.pile.length - 1];
  if (haut?.type !== "reception" || !haut.fichier) return;
  const f = haut.fichier;
  let prenom = C.normaliserPrenom(etat.meta?.prenom ?? "");
  if (haut.rejoindre) {
    prenom = C.normaliserPrenom($('[data-champ="reception-prenom"]')?.value ?? haut.prenom ?? "");
    if (!prenom) return erreurChamp("reception-erreur", "Écrivez votre prénom : il s'affichera chez votre proche, à côté de vos opérations.");
  }
  const m = maintenant();
  const id = moi() || nouvelId(); // un appareil tout neuf (guide) reçoit son identifiant maintenant
  const options = { signerAnciens: haut.rejoindre ? id : null, maintenant: m, appareilId: id };
  const faireCopie = (local) =>
    local.meta ? { sauvegarde: C.construireSauvegarde(local, { versionAppli: VERSION, appareil: local.meta.appareil || "", maintenant: m, exemple: Boolean(local.meta.exemple) }), meta: local.meta } : null;
  const nouvelleMetaDuo = (metaActuelle) => {
    const base = metaActuelle || nouvelleMeta(false);
    const avant = base.duo && base.duo.id === f.duo.id ? base.duo : null;
    const membres = C.fusionnerMembres(avant?.membres, f.membres, { [f.de.appareil_id]: { prenom: f.de.prenom, appareil: f.de.appareil, vu_le: f.cree_le } });
    membres[id] = { prenom, appareil: base.appareil || nomAppareilParDefaut(), vu_le: m };
    return { ...base, schema: C.SCHEMA, version_appli: VERSION, appareil_id: id, prenom, duo: { id: f.duo.id, cree_le: avant?.cree_le ?? f.duo.cree_le, membres, dernier_envoi: avant?.dernier_envoi ?? null, derniere_reception: m } };
  };
  let r;
  try {
    r = await enFile(() => S.fusionnerDansLaBase({ recu: f, options, faireCopie, nouvelleMeta: nouvelleMetaDuo }));
  } catch (e) {
    await alerte("Fichier non ajouté", `Rien n'a été modifié. Détail : ${e.message}`);
    return;
  }
  prevenirAutresFenetres();
  const qui = f.de.prenom || "votre proche";
  const lignes = C.resumeBilan(r.bilan);
  const debut = haut.rejoindre ? `Bienvenue dans le duo ✓ ` : `Fichier de ${qui} ajouté ✓ `;
  const message = lignes.length ? `${debut}${lignes.join(", ")}.` : haut.rejoindre ? "Bienvenue dans le duo ✓" : `Fichier de ${qui} : rien de nouveau, vous étiez à jour.`;
  await apresRestauration(message); // relit la base, ferme les écrans, revient à l'accueil
  if (r.bilan.chezLuiManquants > 0) {
    toast(`${message} ${qui} n'a pas encore vos derniers changements.`, { action: "📤 Lui envoyer", onAction: () => envoyerDuo(), duree: 12000 });
  }
}

/** v1.04 — 🛟 Revenir à l'état d'avant le dernier fichier ajouté. Comme les autres retours : l'état actuel est gardé à son tour. */
async function annulerFusion() {
  const copie = await S.lireCopieSecurite("avant-fusion");
  if (!copie) return;
  const v = C.verifierSauvegarde(copie.contenu?.sauvegarde);
  if (!v.ok) {
    await alerte("Retour impossible", v.erreur);
    return;
  }
  const nbOps = v.sauvegarde.operations.filter((o) => !o.supprime).length;
  const actuelles = etat.operations.filter((o) => !o.supprime).length;
  const ok = await confirmer({
    titre: "Revenir à l'état d'avant la dernière réception ?",
    textes: [
      `Copie faite le ${dateHeure(copie.cree_le)}, juste avant d'ajouter le dernier fichier reçu : ${pluriel(nbOps, "opération", "opérations")} (aujourd'hui : ${actuelles}).`,
      "Ce qui a été noté ou modifié ici depuis disparaîtra. Les données actuelles sont gardées à leur tour en copie de sécurité.",
      "Attention : au prochain fichier reçu de votre duo, ses changements reviendront.",
    ],
    ok: "Revenir en arrière",
    danger: true,
  });
  if (!ok) return;
  const copieActuelle = { cle: "avant-restauration", contenu: { sauvegarde: sauvegardeActuelle(), meta: etat.meta } };
  const ancienne = copie.contenu.meta || {};
  const metaEnPlus = { schema: C.SCHEMA, version_appli: VERSION, derniere_sauvegarde: ancienne.derniere_sauvegarde ?? etat.meta?.derniere_sauvegarde ?? null };
  try {
    await appliquerSauvegarde(v.sauvegarde, metaEnPlus, copieActuelle); // tout ou rien ; le duo, lui, reste (meta de l'appareil)
  } catch (e) {
    await alerte("Retour impossible", `Rien n'a été modifié. Détail : ${e.message}`);
    return;
  }
  await apresRestauration("Retour à l'état d'avant la dernière réception ✓");
}

async function quitterDuo() { // v1.04 — rien n'est effacé : on arrête seulement d'échanger
  if (!monDuo()) return;
  const ok = await confirmer({
    titre: "Quitter le duo ?",
    textes: [
      "Vous n'ajouterez plus les fichiers de votre proche, et il ne pourra plus ajouter les vôtres.",
      "Rien n'est effacé : toutes les opérations restent ici, les vôtres comme les siennes.",
    ],
    ok: "Quitter le duo",
    danger: true,
  });
  if (!ok) return;
  await enregistrer(() => ({ parametres: { meta: { ...etat.meta, duo: null } } }));
  rendreCalque();
  rafraichirVue();
  toast("Vous avez quitté le duo.");
}

async function changerPrenomDuo(el) { // v1.04 — le prénom est celui du message de partage aussi (une seule valeur)
  const prenom = C.normaliserPrenom(el.value);
  el.value = prenom;
  const haut = etat.pile[etat.pile.length - 1];
  if (haut?.type === "duo") haut.prenom = prenom;
  const duo = monDuo();
  if (!duo || !prenom) return; // hors duo : il sera enregistré à la création du duo
  const membres = { ...duo.membres, [moi()]: { ...(duo.membres?.[moi()] ?? {}), prenom, appareil: etat.meta.appareil || nomAppareilParDefaut(), vu_le: maintenant() } };
  await enregistrer(() => ({ parametres: { meta: { ...etat.meta, prenom, duo: { ...etat.meta.duo, membres } } } }));
  toast("Prénom enregistré ✓ Il partira dans votre prochain fichier.");
}

/* ---------- 👋 Guide du 1er lancement ---------- */

/** v1.04 — Comment installer l'appli, selon l'appareil (le même texte dans le guide et dans les Réglages).
 *  Sur PC, pas d'« écran d'accueil » : l'appli a sa propre fenêtre et son icône (menu Démarrer sur Windows). */
function texteInstallation() {
  const pc = !pointeurTactile() && !estIPhone();
  if (etat.installation) return pc ? "Elle aura sa propre fenêtre et son icône (menu Démarrer sur Windows), et marchera sans réseau." : "Elle aura son icône sur l'écran d'accueil et marchera sans réseau.";
  if (estIPhone()) return "Dans Safari : touchez Partager, puis « Sur l'écran d'accueil ».";
  if (pc) return "Cliquez sur l'icône d'installation, à droite dans la barre d'adresse de Chrome ou d'Edge (ou cherchez « Installer » dans le menu du navigateur). Elle aura sa propre fenêtre et son icône, et marchera sans réseau.";
  return "Dans le menu du navigateur (⋮), choisissez « Installer l'application » ou « Ajouter à l'écran d'accueil ».";
}

function nouveauGuide() {
  return { etape: 0, nom: "Compte courant", type: "courant", solde: "", date: etat.aujourdhui, jour: 1, erreur: "" };
}

function lireGuide() {
  const g = etat.guide;
  if (!g) return;
  if ($("#guide-nom")) g.nom = $("#guide-nom").value;
  if ($("#guide-type")) g.type = $("#guide-type").value;
  if ($("#guide-solde")) g.solde = $("#guide-solde").value;
  if ($("#guide-date")) g.date = $("#guide-date").value;
  const choix = document.querySelector('input[name="guide-jour"]:checked');
  if (choix) g.jour = choix.value === "1" ? 1 : Number($("#guide-jour-paie").value);
}

function ecranGuideHTML() {
  const g = etat.guide;
  const etapes = `<p class="guide-etapes">Étape ${g.etape} sur 3</p>`;
  const pied = (suivant = "Suivant", action = "guide-suivant") =>
    `<div class="guide-pied guide-pied-2"><button type="button" class="btn" data-action="guide-precedent">Précédent</button><button type="button" class="btn btn-principal" data-action="${action}">${suivant}</button></div>`;
  if (g.etape === 0) {
    return `<div class="ecran" role="dialog" aria-modal="true" aria-label="Bienvenue">
      <div class="guide-corps">
        <img src="icones/icone-192.png" alt="" class="logo-guide" width="72" height="72" />
        <h1 class="guide-titre">Ma Compta Perso</h1>
        <p class="guide-texte">Notez vos dépenses en quelques secondes et voyez où en est votre mois.</p>
        <ul class="promesses">
          <li><span aria-hidden="true">🔒</span><span>Vos données restent sur cet appareil : pas de compte en ligne, pas de pub, rien n'est envoyé sur Internet.</span></li>
          <li><span aria-hidden="true">📴</span><span>Une fois installée, l'appli marche même sans réseau.</span></li>
          <li><span aria-hidden="true">💾</span><span>Pensez aux sauvegardes : si l'appareil est perdu, ce sont elles qui gardent vos chiffres.</span></li>
        </ul>
      </div>
      <div class="guide-pied">
        <button type="button" class="btn btn-principal btn-large" data-action="guide-suivant">Commencer</button>
        <button type="button" class="btn btn-large" data-action="guide-exemples">▶ Essayer avec des exemples</button>
        <button type="button" class="btn btn-discret btn-large" data-action="restaurer">J'ai une sauvegarde : la restaurer</button>
        <button type="button" class="btn btn-discret btn-large" data-action="rejoindre-duo">👥 J'ai reçu un fichier de duo</button><!-- v1.04 — rejoindre les comptes d'un proche -->
        ${etat.copieRestauration ? `<button type="button" class="btn btn-discret btn-large" data-action="annuler-restauration">🛟 Revenir à l'état d'avant la dernière restauration</button>` : ""}
        ${etat.copieMiseAJour ? `<button type="button" class="btn btn-discret btn-large" data-action="revenir-avant-maj">🛟 Revenir à l'état d'avant la mise à jour</button>` : ""}<!-- v1.02 — le cas grave : une mise à jour qui aurait tout effacé ramène ici -->
      </div>
    </div>`;
  }
  if (g.etape === 1) {
    const types = C.TYPES_COMPTE.map((t) => `<option value="${t.id}"${g.type === t.id ? " selected" : ""}>${t.nom}</option>`).join("");
    const premier = C.ecrireDate(C.lireDate(etat.aujourdhui).a, C.lireDate(etat.aujourdhui).m, 1);
    return `<div class="ecran" role="dialog" aria-modal="true" aria-labelledby="titre-guide">
      <div class="guide-corps">
        ${etapes}
        <h1 class="guide-titre" id="titre-guide">Votre compte</h1>
        <p class="guide-texte">Celui où passent vos dépenses. Vous pourrez en ajouter d'autres ensuite (livret, espèces…) dans ⚙️ Réglages.</p>
        <label class="champ"><span>Nom</span><input type="text" id="guide-nom" value="${esc(g.nom)}" maxlength="40" /></label>
        <label class="champ"><span>Type</span><select id="guide-type">${types}</select></label>
        <div class="champ"><span>Solde de départ</span>
          <div class="champ-montant"><input type="text" inputmode="decimal" id="guide-solde" value="${esc(g.solde)}" placeholder="0,00" aria-label="Solde de départ en euros" autocomplete="off" /><button type="button" class="btn" data-action="signe" data-cible="guide-solde" aria-label="Mettre en négatif ou en positif">±</button></div>
          <span class="champ-aide">L'argent sur le compte au début de la date de départ : regardez votre appli bancaire ou votre relevé. À découvert ? Touchez ±.</span>
        </div>
        <div class="champ"><span>Date de départ</span>
          <div class="puces">
            <button type="button" class="puce" data-action="guide-date" data-date="${etat.aujourdhui}" aria-pressed="${g.date === etat.aujourdhui}">Aujourd'hui</button>
            ${premier !== etat.aujourdhui ? `<button type="button" class="puce" data-action="guide-date" data-date="${premier}" aria-pressed="${g.date === premier}">Le 1er du mois</button>` : ""}
          </div>
          <input type="date" id="guide-date" value="${esc(g.date)}" aria-label="Date de départ" />
          <span class="champ-aide">Partir du 1er du mois donne un premier mois complet, mais il faudra noter les opérations passées depuis.</span>
        </div>
        ${g.erreur ? `<p class="champ-erreur">${esc(g.erreur)}</p>` : ""}
      </div>
      ${pied()}
    </div>`;
  }
  if (g.etape === 2) {
    const joursPaie = Array.from({ length: 30 }, (_, i) => i + 2)
      .map((n) => `<option value="${n}"${n === (g.jour > 1 ? g.jour : 28) ? " selected" : ""}>${n}</option>`)
      .join("");
    return `<div class="ecran" role="dialog" aria-modal="true" aria-labelledby="titre-guide">
      <div class="guide-corps">
        ${etapes}
        <h1 class="guide-titre" id="titre-guide">Votre mois</h1>
        <p class="guide-texte">C'est la période que l'accueil appelle « le mois en cours ».</p>
        <div class="options champ">
          <label class="option"><input type="radio" name="guide-jour" value="1"${g.jour === 1 ? " checked" : ""} /><span><strong>Du 1er au dernier jour du mois</strong><br /><span class="petit doux">Conseillé si vos revenus arrivent à des dates variables.</span></span></label>
          <label class="option"><input type="radio" name="guide-jour" value="paie"${g.jour > 1 ? " checked" : ""} /><span><strong>D'une paie à l'autre</strong><br /><span class="petit doux">Pour un salaire à date fixe : le mois commence le jour <select id="guide-jour-paie" aria-label="Jour de paie">${joursPaie}</select></span></span></label>
        </div>
      </div>
      ${pied()}
    </div>`;
  }
  let install;
  if (estInstallee()) install = `<p class="guide-texte">✓ C'est déjà fait : l'appli est installée.</p>`;
  else if (etat.installation) install = `<p class="guide-texte">${esc(texteInstallation())}</p><div class="champ"><button type="button" class="btn btn-principal" data-action="installer">📲 Installer l'appli</button></div>`; // v1.04 — texte adapté au PC
  else if (estIPhone()) install = `<p class="guide-texte">${esc(texteInstallation())} Sur iPhone, c'est important : une page non installée peut voir ses données effacées après 7 jours sans visite.</p>`; // v1.04
  else install = `<p class="guide-texte">${esc(texteInstallation())}${pointeurTactile() ? " Elle aura son icône et marchera sans réseau." : ""}</p>`; // v1.04 — sur PC : la barre d'adresse, pas le menu
  return `<div class="ecran" role="dialog" aria-modal="true" aria-labelledby="titre-guide">
    <div class="guide-corps">
      ${etapes}
      <h1 class="guide-titre" id="titre-guide">Installez l'appli</h1>
      ${install}
      <p class="guide-texte doux">Vous pourrez aussi le faire plus tard, depuis ⚙️ Réglages.</p>
    </div>
    ${pied("Terminer", "guide-terminer")}
  </div>`;
}

function guideAller(etape) {
  lireGuide();
  etat.guide.erreur = "";
  if (etat.guide.etape === 1 && etape === 2) {
    const g = etat.guide;
    if (!g.nom.trim()) etat.guide.erreur = "Donnez un nom au compte.";
    else if (C.texteVersCentimes(g.solde.trim() || "0") === null) etat.guide.erreur = "Le solde de départ n'est pas un montant lisible (ex. 1234,56).";
    else if (!C.dateValide(g.date)) etat.guide.erreur = "La date de départ n'est pas valide.";
    if (etat.guide.erreur) {
      rendreCalque();
      return;
    }
  }
  etat.guide.etape = Math.max(0, Math.min(3, etape));
  rendreCalque();
}

async function terminerGuide() {
  lireGuide();
  const g = etat.guide;
  const m = maintenant();
  const type = C.TYPES_COMPTE.find((t) => t.id === g.type) ?? C.TYPES_COMPTE[0];
  const meta = nouvelleMeta(false); // v1.04 — créée avant le compte : son auteur, c'est cet appareil
  const compte = C.signer({ id: nouvelId(), nom: g.nom.trim(), type: type.id, solde_depart: C.texteVersCentimes(g.solde.trim() || "0"), date_depart: g.date, icone: type.icone, couleur: null, ordre: 0, archive: false, cree_le: m, modifie_le: m, supprime: false }, meta.appareil_id, true); // v1.04 — signé
  const reglages = { ...etat.reglages, jour_debut_mois: g.jour, dernier_compte: compte.id };
  try {
    await enFile(async () => {
      await S.ecrire({ comptes: [compte], categories: C.categoriesParDefaut(m), parametres: { meta, reglages } }); // v1.04 — la meta créée plus haut
      await chargerDonnees();
    });
    prevenirAutresFenetres();
  } catch (e) {
    g.erreur = `Rien n'a été enregistré : ${e.message}`;
    rendreCalque();
    return;
  }
  etat.guide = null;
  etat.vue = "accueil";
  rendreTout();
  demanderPersistance();
  toast("C'est prêt ! Touchez + pour noter votre première dépense.", { duree: 6000 });
}

async function essayerExemples() {
  const m = maintenant();
  const ex = C.genererExemples({ aujourdhui: etat.aujourdhui, maintenant: m, nouvelId });
  try {
    await enFile(async () => {
      await S.ecrire({
        comptes: ex.comptes,
        categories: C.categoriesParDefaut(m),
        operations: ex.operations,
        parametres: { meta: nouvelleMeta(true), reglages: { ...etat.reglages, dernier_compte: ex.comptes[0].id } },
      });
      await chargerDonnees();
    });
    prevenirAutresFenetres();
  } catch (e) {
    toast(`Impossible de créer les exemples : ${e.message}`, { erreur: true });
    return;
  }
  etat.guide = null;
  etat.vue = "accueil";
  rendreTout();
}

async function effacerExemples() {
  // Les opérations d'exemple sont toutes créées au même instant : celles créées APRÈS ont été notées par vous.
  const actives = etat.operations.filter((o) => !o.supprime);
  const debut = actives.reduce((min, o) => (o.cree_le < min ? o.cree_le : min), actives[0]?.cree_le ?? "");
  const ajoutees = actives.filter((o) => o.cree_le > debut).length;
  const textes = ["Toutes les données d'exemple seront effacées, puis le guide vous aidera à créer votre compte."];
  if (ajoutees) textes.push(`⚠️ ${pluriel(ajoutees, "opération que vous avez notée vous-même sera effacée", "opérations que vous avez notées vous-même seront effacées")} aussi.`);
  if (!(await confirmer({ titre: "Effacer les exemples ?", textes, ok: "Effacer et commencer", danger: ajoutees > 0 }))) return;
  await enFile(async () => {
    await S.toutEffacer(); // les copies de sécurité, elles, restent
    await chargerDonnees();
  });
  prevenirAutresFenetres();
  Object.assign(etat, { periodes: { ops: choixPeriodeNeuf(), stats: choixPeriodeNeuf() }, filtres: filtresNeufs(), capitalOuvert: false, vue: "accueil" }); // v1.06
  etat.guide = nouveauGuide();
  rendreTout();
}

/* =====================================================================
   SAUVEGARDES, RESTAURATION, EXPORTS
   ===================================================================== */

function telecharger(contenu, nom, type) {
  const url = URL.createObjectURL(new Blob([contenu], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nom;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Partage (Drive, mail…) si le navigateur le permet, sinon téléchargement.
 *  PIÈGE 8 : Chrome refuse de partager un fichier .json → on retente avec le même contenu en .txt. */
async function partagerOuTelecharger(contenu, nom, type) {
  if (navigator.canShare && navigator.share) {
    const essais = [new File([contenu], nom, { type })];
    if (nom.endsWith(".json")) essais.push(new File([contenu], nom.replace(/\.json$/, ".txt"), { type: "text/plain" }));
    for (const f of essais) {
      if (navigator.canShare({ files: [f] })) {
        await navigator.share({ files: [f], title: nom }); // erreur « AbortError » si on annule : gérée par l'appelant
        return "partage";
      }
    }
  }
  telecharger(contenu, nom, type);
  return "telechargement";
}

async function noterSauvegarde(quand) {
  await changerMeta({ derniere_sauvegarde: quand });
  rafraichirVue();
}

async function sauvegarderFichier() {
  const s = sauvegardeActuelle();
  telecharger(JSON.stringify(s, null, 1), C.nomFichier("sauvegarde", etat.aujourdhui, "json"), "application/json");
  await noterSauvegarde(s.cree_le);
  toast("Sauvegarde téléchargée : rangez-la en lieu sûr (Drive, mail…).", { duree: 6000 });
}

async function partagerSauvegarde() {
  const s = sauvegardeActuelle();
  try {
    const r = await partagerOuTelecharger(JSON.stringify(s, null, 1), C.nomFichier("sauvegarde", etat.aujourdhui, "json"), "application/json");
    await noterSauvegarde(s.cree_le);
    toast(r === "partage" ? "Sauvegarde partagée ✓" : "Le partage n'est pas possible ici : la sauvegarde a été téléchargée.", { duree: 6000 });
  } catch (e) {
    if (e.name === "AbortError") toast("Partage annulé : rien n'a été envoyé.");
    else toast(`Partage impossible : ${e.message}`, { erreur: true });
  }
}

function sauvegardeRapide() {
  return pointeurTactile() ? partagerSauvegarde() : sauvegarderFichier();
}

async function livrer(contenu, nom, type) {
  if (!pointeurTactile()) {
    telecharger(contenu, nom, type);
    toast(`Fichier téléchargé : ${nom}`, { duree: 5000 });
    return;
  }
  try {
    const r = await partagerOuTelecharger(contenu, nom, type);
    if (r === "telechargement") toast(`Fichier téléchargé : ${nom}`, { duree: 5000 });
  } catch (e) {
    if (e.name !== "AbortError") toast(`Envoi impossible : ${e.message}`, { erreur: true });
  }
}

function exporterAnonyme() {
  const a = C.anonymiser(sauvegardeActuelle());
  return livrer(JSON.stringify(a, null, 1), C.nomFichier("anonyme", etat.aujourdhui, "json"), "application/json");
}

function exporterCSV() {
  return livrer(C.genererCSV(etat), C.nomFichier("operations", etat.aujourdhui, "csv"), "text/csv");
}

function choisirFichierRestauration() {
  const champ = $("#fichier-restaurer");
  champ.value = "";
  champ.click();
}

async function restaurerDepuisFichier(fichier) {
  let obj;
  try {
    obj = JSON.parse(await fichier.text());
  } catch {
    await alerte("Fichier illisible", "Ce fichier n'est pas une sauvegarde de Ma Compta Perso (ou il est abîmé).");
    return;
  }
  const v = C.verifierSauvegarde(obj);
  if (!v.ok) {
    await alerte("Restauration impossible", v.erreur);
    return;
  }
  const s = v.sauvegarde;
  const nbOps = s.operations.filter((o) => !o.supprime).length;
  const nbComptes = s.comptes.filter((c) => !c.supprime).length;
  const textes = [`Sauvegarde du ${dateHeure(s.cree_le)}${s.appareil ? ` (${s.appareil})` : ""} : ${pluriel(nbComptes, "compte", "comptes")}, ${pluriel(nbOps, "opération", "opérations")}.`];
  if (etat.meta) textes.push("Elle va REMPLACER toutes les données de cet appareil. Une copie de sécurité de l'état actuel est gardée : vous pourrez revenir en arrière.");
  if (monDuo()) textes.push("👥 Vous êtes en duo : ce que votre proche a noté (et ce que vous lui avez déjà envoyé) reviendra au prochain fichier reçu de lui."); // v1.04 — la restauration ne « retire » rien chez l'autre
  if (s.anonyme) textes.push("⚠️ Cette sauvegarde est ANONYMISÉE : libellés, notes et noms de comptes ont été remplacés. Ce n'est sans doute pas celle que vous voulez.");
  if (s.exemple) textes.push("⚠️ Cette sauvegarde contient les données d'EXEMPLE (inventées), pas de vrais chiffres. Ce n'est sans doute pas celle que vous voulez.");
  textes.push(...v.avertissements);
  if (!(await confirmer({ titre: "Restaurer cette sauvegarde ?", textes, ok: "Restaurer", danger: Boolean(etat.meta) }))) return;
  const copie = etat.meta ? { cle: "avant-restauration", contenu: { sauvegarde: sauvegardeActuelle(), meta: etat.meta } } : null;
  try {
    await appliquerSauvegarde(s, { derniere_sauvegarde: s.cree_le, exemple: Boolean(s.exemple) }, copie);
  } catch (e) {
    await alerte("Restauration impossible", `Rien n'a été modifié. Détail : ${e.message}`);
    return;
  }
  await apresRestauration("Sauvegarde restaurée ✓");
}

/** Remplace les données de l'appareil par une sauvegarde VÉRIFIÉE, en UNE seule opération,
 *  copie de sécurité de l'état actuel comprise : si ça échoue, RIEN n'a changé (ni les données, ni l'ancienne copie).
 *  Restent propres à l'appareil : son nom, son thème, sa taille de texte, « appareil principal ». */
async function appliquerSauvegarde(s, metaEnPlus, copie = null) {
  const local = etat.reglages;
  const reglages = C.normaliserReglages({ ...s.reglages, theme: local.theme, taille_texte: local.taille_texte, appareil_principal: local.appareil_principal });
  const meta = { ...(etat.meta || nouvelleMeta(false)), schema: C.SCHEMA, version_appli: VERSION, ...metaEnPlus };
  await enFile(() => S.remplacerTout({ ...s, reglages }, meta, copie));
  prevenirAutresFenetres();
}

/** Après un remplacement RÉUSSI : on relit la base et on redessine. Une erreur ici ne veut pas dire « rien n'a changé ». */
async function apresRestauration(message) {
  try {
    await enFile(() => chargerDonnees());
    Object.assign(etat, { guide: null, pile: [], saisie: null, vue: "accueil", periodes: { ops: choixPeriodeNeuf(), stats: choixPeriodeNeuf() }, filtres: filtresNeufs(), capitalOuvert: false }); // v1.06
    history.replaceState({ onglet: "accueil", profondeur: 0 }, "");
    rendreTout();
  } catch (e) {
    await alerte("Données remplacées, affichage impossible", `Les données ont bien été remplacées, mais l'écran n'a pas pu s'afficher (${e.message}). Rechargez la page.`);
    return;
  }
  demanderPersistance();
  toast(message, { duree: 5000 });
}

async function annulerRestauration() {
  const copie = await S.lireCopieSecurite("avant-restauration");
  if (!copie) return;
  const v = C.verifierSauvegarde(copie.contenu.sauvegarde);
  if (!v.ok) {
    await alerte("Retour impossible", v.erreur);
    return;
  }
  const textes = [`Les données d'avant la restauration (copie du ${dateHeure(copie.cree_le)}) vont remplacer les données actuelles.`];
  if (etat.meta) textes.push("Les données actuelles sont gardées à leur tour en copie de sécurité.");
  const ok = await confirmer({ titre: "Revenir en arrière ?", textes, ok: "Revenir en arrière", danger: true });
  if (!ok) return;
  const ancienne = copie.contenu.meta || {};
  const copieActuelle = etat.meta ? { cle: "avant-restauration", contenu: { sauvegarde: sauvegardeActuelle(), meta: etat.meta } } : null;
  // v1.03 — n° de format et version TOUJOURS ceux d'aujourd'hui : depuis le guide (appareil vide), l'ancienne « meta » les
  // remettait à leur valeur d'avant (fausse migration au 1er changement de format, copie 🛟 d'avant mise à jour écrasée).
  const metaEnPlus = { ...(etat.meta ? {} : ancienne), schema: C.SCHEMA, version_appli: VERSION, derniere_sauvegarde: ancienne.derniere_sauvegarde ?? null, exemple: Boolean(ancienne.exemple) };
  try {
    await appliquerSauvegarde(v.sauvegarde, metaEnPlus, copieActuelle); // copie de l'état actuel ET retour arrière : tout ou rien
  } catch (e) {
    await alerte("Retour impossible", `Rien n'a été modifié. Détail : ${e.message}`);
    return;
  }
  await apresRestauration("Retour à l'état d'avant la restauration ✓");
}

/** v1.02 — 🛟 Revenir à l'état laissé par l'ancienne version, juste avant la dernière mise à jour.
 *  Comme une restauration : l'état actuel est gardé à son tour (« Revenir à l'état d'avant la dernière
 *  restauration »), dans la MÊME opération. On montre les chiffres des deux côtés pour décider en connaissance de cause. */
async function revenirAvantMiseAJour() {
  const copie = await S.lireCopieSecurite("avant-mise-a-jour");
  if (!copie) return;
  const v = C.verifierSauvegarde(copie.contenu?.sauvegarde);
  if (!v.ok) {
    await alerte("Retour impossible", v.erreur);
    return;
  }
  const s = v.sauvegarde;
  const nbOps = s.operations.filter((o) => !o.supprime).length;
  const nbComptes = s.comptes.filter((c) => !c.supprime).length;
  const textes = [`Copie faite automatiquement le ${dateHeure(copie.cree_le)}, juste avant la version ${copie.contenu.vers ?? "?"} : ${pluriel(nbComptes, "compte", "comptes")}, ${pluriel(nbOps, "opération", "opérations")}.`];
  if (etat.meta) {
    const actuelles = etat.operations.filter((o) => !o.supprime).length;
    textes.push(`Elle va REMPLACER les données actuelles (${pluriel(actuelles, "opération", "opérations")}) : ce qui a été noté ou modifié depuis la copie disparaîtra.`);
    textes.push("Les données actuelles sont gardées à leur tour en copie de sécurité : vous pourrez revenir en arrière.");
  }
  const ok = await confirmer({ titre: "Revenir à l'état d'avant la mise à jour ?", textes, ok: "Revenir en arrière", danger: true });
  if (!ok) return;
  const ancienne = copie.contenu.meta || {};
  const copieActuelle = etat.meta ? { cle: "avant-restauration", contenu: { sauvegarde: sauvegardeActuelle(), meta: etat.meta } } : null;
  // v1.02 — n° de format et version TOUJOURS ceux d'aujourd'hui (les données ont été vérifiées, et converties si besoin,
  // par verifierSauvegarde) : l'ancienne « meta » ne doit pas les remettre à leur valeur d'avant.
  const metaEnPlus = { ...(etat.meta ? {} : ancienne), schema: C.SCHEMA, version_appli: VERSION, derniere_sauvegarde: ancienne.derniere_sauvegarde ?? null, exemple: Boolean(ancienne.exemple) };
  try {
    await appliquerSauvegarde(s, metaEnPlus, copieActuelle); // copie de l'état actuel ET retour arrière : tout ou rien
  } catch (e) {
    await alerte("Retour impossible", `Rien n'a été modifié. Détail : ${e.message}`);
    return;
  }
  await apresRestauration("Retour à l'état d'avant la mise à jour ✓");
}

/* =====================================================================
   TOAST (message en bas) ET DIALOGUES
   ===================================================================== */

let minuterieToast = null;
let minuterieStatut = null;

/** Un message court. Pendant une saisie, il se pose SUR LE MONTANT (une zone sans bouton) : jamais par-dessus
 *  « Dépense / Entrée » ou le pavé, donc impossible de toucher « ↶ Annuler » par erreur. Ailleurs, en bas de l'écran. */
function toast(message, { action = null, onAction = null, duree = 3500, erreur = false } = {}) {
  const statut = $("#saisie-statut");
  const enSaisie = Boolean(statut) && !$("#calque").inert;
  const t = enSaisie ? statut : $("#toast");
  const cacher = enSaisie ? cacherStatut : cacherToast;
  if (enSaisie) {
    cacherToast();
    clearTimeout(minuterieStatut);
  } else {
    clearTimeout(minuterieToast);
  }
  t.classList.toggle("erreur", erreur);
  t.classList.toggle("avec-action", Boolean(action));
  t.innerHTML = `<p>${esc(message)}</p>${action ? `<button type="button" class="btn">${esc(action)}</button>` : ""}`;
  t.hidden = false;
  const bouton = t.querySelector("button");
  if (bouton) {
    bouton.addEventListener(
      "click",
      () => {
        cacher();
        etat.ignorerClicsJusqua = performance.now() + 450; // le 2e toucher d'un double toucher n'ouvre rien dessous
        Promise.resolve(onAction?.()).catch((e) => signalerErreur(e));
      },
      { once: true }
    );
  }
  if (enSaisie) minuterieStatut = setTimeout(cacherStatut, duree);
  else minuterieToast = setTimeout(cacherToast, duree);
}

function cacherToast() {
  clearTimeout(minuterieToast);
  $("#toast").hidden = true;
}

function cacherStatut() {
  clearTimeout(minuterieStatut);
  const s = $("#saisie-statut");
  if (s) s.hidden = true;
}

function dialogue({ titre, textes = [], boutons }) {
  const d = $("#dialogue");
  d.innerHTML = `<h2>${esc(titre)}</h2>${textes.map((t) => `<p>${esc(t)}</p>`).join("")}<div class="dialogue-actions">${boutons
    .map((b) => `<button type="button" class="btn ${b.classe || ""}" data-reponse="${esc(b.valeur)}">${esc(b.texte)}</button>`)
    .join("")}</div>`;
  return new Promise((resoudre) => {
    const fin = (valeur) => {
      d.removeEventListener("click", clic);
      d.removeEventListener("cancel", annule);
      if (d.open) d.close();
      resoudre(valeur);
    };
    const clic = (e) => {
      const b = e.target.closest("[data-reponse]");
      if (b) fin(b.dataset.reponse);
    };
    const annule = (e) => {
      e.preventDefault();
      fin(null);
    };
    d.addEventListener("click", clic);
    d.addEventListener("cancel", annule);
    d.showModal();
    d.querySelector("[data-reponse]")?.focus(); // le premier bouton (Annuler) : le choix sans risque
  });
}

async function confirmer({ titre, textes, ok = "Confirmer", danger = false }) {
  const r = await dialogue({
    titre,
    textes,
    boutons: [
      { texte: "Annuler", valeur: "non" },
      { texte: ok, valeur: "oui", classe: danger ? "btn-danger" : "btn-principal" },
    ],
  });
  return r === "oui";
}

function alerte(titre, texte) {
  return dialogue({ titre, textes: [texte], boutons: [{ texte: "OK", valeur: "ok", classe: "btn-principal" }] });
}

function signalerErreur(e) {
  const message = String(e?.message ?? e ?? "erreur inconnue").slice(0, 300);
  etat.erreurs.unshift({ quand: new Date().toLocaleString("fr-FR"), message });
  etat.erreurs.length = Math.min(etat.erreurs.length, 10);
  toast(`⚠️ Un problème est survenu : ${message}`, { erreur: true, duree: 8000 });
}

/* =====================================================================
   ACTIONS (un seul écouteur pour tous les boutons : data-action="…")
   ===================================================================== */

const ACTIONS = {
  onglet: (el) => {
    etat.ignorerClicsJusqua = 0; // un geste voulu : la protection anti double toucher s'arrête
    allerA(el.dataset.vue);
  },
  "nouvelle-saisie": () => {
    etat.ignorerClicsJusqua = 0;
    ouvrirSaisie();
  },
  fermer: () => fermer(),
  touche: (el) => toucher(el.dataset.touche),
  sens: (el) => changerSens(el.dataset.sens),
  date: (el) => choisirDate(el.dataset.date),
  details: () => basculerDetails(),
  categorie: (el) => toucherCategorie(el.dataset.id),
  enregistrer: () => enregistrerSaisie(),
  "enregistrer-nouvelle": () => enregistrerSaisie({ nouvelle: true }),
  "supprimer-op": () => supprimerSaisie(),
  "modifier-op": (el) => {
    const o = etat.operations.find((x) => x.id === el.dataset.id);
    if (o) return ouvrirSaisie({ edition: o });
  },
  "voir-mois": () => {
    Object.assign(etat.periodes.ops, { mode: "mois", mois: null }); // v1.06 — « Voir le détail » du mois en cours
    etat.filtres = filtresNeufs(); // v1.06
    allerA("operations");
  },
  "voir-tout": () => { // v1.06 — « Tout voir » (dernières opérations) : vraiment tout, depuis le début
    etat.periodes.ops.mode = "tout"; // v1.06
    etat.filtres = filtresNeufs(); // v1.06
    allerA("operations"); // v1.06
  }, // v1.06
  "filtrer-compte": (el) => {
    Object.assign(etat.periodes.ops, { mode: "mois", mois: null }); // v1.06
    etat.filtres = filtresNeufs({ compte: el.dataset.id }); // v1.06
    allerA("operations");
  },
  "effacer-filtres": () => {
    etat.filtres = filtresNeufs(); // v1.06 — + Entrées / Sorties
    rendre();
  },
  "mois-prec": (el) => changerMois(el.dataset.cible, -1),
  "mois-suiv": (el) => changerMois(el.dataset.cible, 1),
  "mois-actuel": (el) => {
    Object.assign(etat.periodes[el.dataset.cible === "stats" ? "stats" : "ops"], { mois: null, annee: null }); // v1.06 — le mois (ou l'année) en cours
    rendre();
  },
  "mode-periode": (el) => changerModePeriode(el.dataset.cible === "stats" ? "stats" : "ops", el.dataset.mode), // v1.06 — Mois · Année · Tout · Du … au
  "filtre-sens": (el) => filtrerSens(el.dataset.valeur || ""), // v1.06 — Toutes · Entrées · Sorties
  "detail-capital": () => basculerDetailCapital(), // v1.06 — 🏠 toucher le solde
  "mettre-a-jour": () => mettreAJour(),
  "plus-tard": () => reporterMiseAJour(), // v1.01
  "ouvrir-partage": () => ouvrir({ type: "partage" }), // v1.01
  "partager-appli": () => partagerAppli(), // v1.01
  "copier-message": () => copierMessage(), // v1.01
  "ouvrir-avis": () => ouvrir({ type: "avis", genre: "idee", note: 0, texte: "" }), // v1.02
  "genre-avis": (el) => choisirGenreAvis(el.dataset.genre), // v1.02
  "note-avis": (el) => noterAvis(Number(el.dataset.note)), // v1.02
  "envoyer-avis": (_el, e) => envoyerAvis(e), // v1.02 — sans « async » : le lien doit pouvoir être arrêté tout de suite
  "partager-avis": () => partagerAvis(), // v1.02
  "copier-avis": () => copierAvis(), // v1.02
  "ouvrir-soutien": () => ouvrir({ type: "soutien" }), // v1.02
  "copier-paypal": () => copierPaypal(), // v1.02
  "revenir-avant-maj": () => revenirAvantMiseAJour(), // v1.02
  "ouvrir-duo": () => ouvrir({ type: "duo" }), // v1.04 — 👥
  "creer-duo": () => creerDuo(), // v1.04 — sans « async » avant l'envoi : la feuille de partage exige un geste récent
  "envoyer-duo": () => envoyerDuo(), // v1.04 — idem
  "recevoir-duo": () => choisirFichierDuo(), // v1.04
  "rejoindre-duo": () => choisirFichierDuo(), // v1.04 — depuis le guide ou l'écran Duo
  "confirmer-reception": () => appliquerReception(), // v1.04
  "annuler-fusion": () => annulerFusion(), // v1.04
  "quitter-duo": () => quitterDuo(), // v1.04
  "recharger-appli": () => rechargerAppli(), // v1.05 — écran « Impossible d'ouvrir vos données »
  "effacer-exemples": () => effacerExemples(),
  "sauvegarde-rapide": () => sauvegardeRapide(),
  "sauvegarder-fichier": () => sauvegarderFichier(),
  "partager-sauvegarde": () => partagerSauvegarde(),
  restaurer: () => choisirFichierRestauration(),
  "annuler-restauration": () => annulerRestauration(),
  "exporter-anonyme": () => exporterAnonyme(),
  "exporter-csv": () => exporterCSV(),
  theme: (el) => changerReglage({ theme: el.dataset.valeur }),
  taille: (el) => changerReglage({ taille_texte: Math.max(80, Math.min(150, etat.reglages.taille_texte + Number(el.dataset.pas))) }),
  installer: () => installer(),
  "modifier-compte": (el) => ouvrir({ type: "compte", id: el.dataset.id }),
  "ajouter-compte": () => ouvrir({ type: "compte", id: null }),
  "enregistrer-compte": () => enregistrerCompte(),
  "supprimer-compte": () => supprimerCompte(),
  "icone-compte": (el) => {
    etat.pile[etat.pile.length - 1].icone = el.dataset.icone;
    for (const b of document.querySelectorAll('[data-action="icone-compte"]')) b.setAttribute("aria-pressed", String(b === el));
  },
  signe: (el) => {
    const champ = $(`#${el.dataset.cible}`);
    const v = champ.value.trim();
    champ.value = v.startsWith("-") ? v.slice(1) : `-${v}`;
    champ.dispatchEvent(new Event("input", { bubbles: true })); // v1.06 — comme une frappe : l'aperçu du solde suit
  },
  "gerer-categories": () => ouvrir({ type: "categories" }),
  "modifier-categorie": (el) => ouvrir({ type: "categorie", id: el.dataset.id }),
  "ajouter-categorie": (el) => ouvrir({ type: "categorie", id: null, sens: el.dataset.sens }),
  "enregistrer-categorie": () => enregistrerCategorie(),
  "supprimer-categorie": () => supprimerCategorie(),
  "icone-categorie": (el) => {
    $("#categorie-icone").value = el.dataset.icone;
  },
  "sens-categorie": (el) => {
    etat.pile[etat.pile.length - 1].sens = el.dataset.sens;
    for (const b of document.querySelectorAll('[data-action="sens-categorie"]')) b.setAttribute("aria-pressed", String(b === el));
  },
  "guide-suivant": () => guideAller(etat.guide.etape + 1),
  "guide-precedent": () => guideAller(etat.guide.etape - 1),
  "guide-terminer": () => terminerGuide(),
  "guide-exemples": () => essayerExemples(),
  "guide-date": (el) => {
    $("#guide-date").value = el.dataset.date;
    for (const b of document.querySelectorAll('[data-action="guide-date"]')) b.setAttribute("aria-pressed", String(b === el));
  },
};

function changerMois(cible, n) {
  const choix = etat.periodes[cible === "stats" ? "stats" : "ops"]; // v1.06
  if (choix.mode === "annee") choix.annee = periodeAffichee(cible === "stats" ? "stats" : "ops").a + n; // v1.06 — en mode Année, ◀ ▶ changent d'année
  else choix.mois = C.moisVoisin(choix.mois ?? periodeCourante(), n, etat.reglages.jour_debut_mois); // v1.06
  rendre();
}

/** v1.06 — Passer de Mois à Année, Tout ou Du … au (et retour). Chaque façon de regarder garde sa position ;
 *  l'année prend celle du mois qu'on regardait, et « Du … au » part, la 1re fois, de la période qu'on regardait. */
function changerModePeriode(cible, mode) {
  const choix = etat.periodes[cible];
  if (choix.mode === mode || !C.MODES_PERIODE.some((x) => x.id === mode)) return;
  const avant = periodeAffichee(cible);
  if (mode === "annee" && avant.mode === "mois") choix.annee = avant.nom_a === C.lireDate(etat.aujourdhui).a ? null : avant.nom_a; // null : suit l'année en cours
  if (mode === "plage" && !choix.du) Object.assign(choix, { du: avant.debut, au: avant.fin });
  choix.mode = mode;
  rendre();
}

/** v1.06 — Une des deux dates de « Du … au » a changé. Une date incomplète ou hors limites est ignorée (on attend la suite) ;
 *  si les dates se croisent, l'autre suit celle qu'on vient de changer. On ne redessine QUE les totaux et la liste :
 *  le champ garde la main (au clavier du PC, l'année se tape chiffre par chiffre). */
function changerPlage(cible, borne, valeur) {
  if (!C.dateValide(valeur)) return;
  const p = periodeAffichee(cible);
  let du = borne === "du" ? valeur : p.debut;
  let au = borne === "au" ? valeur : p.fin;
  if (du > au) {
    if (borne === "du") au = du;
    else du = au;
    const autre = $(`[data-champ="${borne === "du" ? "plage-au" : "plage-du"}"][data-cible="${cible}"]`);
    if (autre) autre.value = borne === "du" ? au : du;
  }
  Object.assign(etat.periodes[cible], { du, au });
  const titre = $(`#titre-plage-${cible}`);
  if (titre) titre.textContent = C.titrePeriodeChoisie(periodeAffichee(cible));
  if (cible === "ops") return rendreListeOps();
  const zone = $("#contenu-stats");
  if (zone) zone.innerHTML = contenuStatsHTML(periodeAffichee("stats"));
}

/** v1.06 — Les puces Toutes · Entrées · Sorties : seuls les totaux et la liste sont redessinés. */
function filtrerSens(valeur) {
  etat.filtres.sens = SENS_FILTRE.some((x) => x.id === valeur) ? valeur : "";
  for (const b of document.querySelectorAll('[data-action="filtre-sens"]')) b.setAttribute("aria-pressed", String(b.dataset.valeur === etat.filtres.sens));
  rendreListeOps();
}

/** v1.06 — 🏠 Toucher le solde déplie (ou replie) son détail ; le focus reste sur le bouton (clavier, lecteur d'écran). */
function basculerDetailCapital() {
  etat.capitalOuvert = !etat.capitalOuvert;
  rendre();
  $('[data-action="detail-capital"]')?.focus({ preventScroll: true });
}

// Champs de saisie : réagissent pendant la frappe (input) ou une fois le choix fait (change).
const SUR_INPUT = {
  "saisie-libelle": (el) => {
    etat.saisie.libelle = el.value;
    const puce = $(".puce-details");
    if (puce) puce.innerHTML = `✎${el.value.trim() ? ` <span class="puce-texte">${esc(el.value.trim())}</span>` : ""}`; // le libellé reste visible, détails repliés
  },
  "saisie-tiers": (el) => (etat.saisie.tiers = el.value),
  "saisie-note": (el) => (etat.saisie.note = el.value),
  "filtre-texte": (el) => {
    etat.filtres.texte = el.value;
    rendreListeOps();
  },
  "plage-du": (el) => changerPlage(el.dataset.cible === "stats" ? "stats" : "ops", "du", el.value), // v1.06 — « Du … au »
  "plage-au": (el) => changerPlage(el.dataset.cible === "stats" ? "stats" : "ops", "au", el.value), // v1.06
  "compte-solde": () => majApercuCompte(), // v1.06 — l'aperçu du solde suit la frappe
  "compte-date": () => majApercuCompte(), // v1.06
  "partage-prenom": (el) => {
    const zone = $("#message-partage"); // v1.01 — l'aperçu du message suit la frappe
    if (zone) zone.textContent = C.messagePartage(el.value, ADRESSE_APPLI); // v1.01
  },
  "avis-texte": (el) => {
    const haut = etat.pile[etat.pile.length - 1]; // v1.02 — gardé dans l'écran ouvert : rien de perdu s'il est redessiné
    if (haut?.type === "avis") haut.texte = el.value; // v1.02
    majAvis(); // v1.02
  },
  "duo-prenom": (el) => { // v1.04 — gardé dans l'écran ouvert : rien de perdu s'il est redessiné
    const haut = etat.pile[etat.pile.length - 1]; // v1.04
    if (haut?.type === "duo") haut.prenom = el.value; // v1.04
  },
  "reception-prenom": (el) => { // v1.04
    const haut = etat.pile[etat.pile.length - 1]; // v1.04
    if (haut?.type === "reception") haut.prenom = el.value; // v1.04
  },
};

const SUR_CHANGE = {
  "saisie-date": (el) => choisirDate(el.value),
  "saisie-compte": (el) => {
    etat.saisie.compte = el.value;
    majAvertissementDepart();
  },
  "saisie-vers": (el) => {
    etat.saisie.vers = el.value;
    majAvertissementDepart();
  },
  "saisie-moyen": (el) => (etat.saisie.moyen = el.value),
  "filtre-compte": (el) => {
    etat.filtres.compte = el.value;
    rendreListeOps();
  },
  "filtre-categorie": (el) => {
    etat.filtres.categorie = el.value;
    rendreListeOps();
  },
  "plage-du": (el) => changerPlage(el.dataset.cible === "stats" ? "stats" : "ops", "du", el.value), // v1.06 — le sélecteur de date du téléphone envoie « change »
  "plage-au": (el) => changerPlage(el.dataset.cible === "stats" ? "stats" : "ops", "au", el.value), // v1.06
  "compte-date": () => majApercuCompte(), // v1.06
  "reglage-mode-saisie": (el) => changerReglage({ mode_saisie: el.value }),
  "reglage-jour": (el) => changerReglage({ jour_debut_mois: el.value === "1" ? 1 : Number($('[data-champ="reglage-jour-paie"]').value) }),
  "reglage-jour-paie": (el) => changerReglage({ jour_debut_mois: Number(el.value) }),
  "reglage-rappel": (el) => changerReglage({ rappel_sauvegarde_jours: Number(el.value) }),
  "reglage-principal": (el) => changerReglage({ appareil_principal: el.checked }),
  "reglage-appareil": async (el) => {
    await changerMeta({ appareil: el.value.trim() });
    toast("Nom de l'appareil enregistré ✓");
  },
  "partage-prenom": async (el) => {
    const prenom = C.normaliserPrenom(el.value); // v1.01 — rangé avec le nom de l'appareil (meta) : jamais dans les sauvegardes
    el.value = prenom; // v1.01
    await changerMeta({ prenom }); // v1.01
  },
  "duo-prenom": (el) => changerPrenomDuo(el), // v1.04
};

function installerEcouteurs() {
  document.addEventListener("click", (e) => {
    const date = e.target.closest?.('input[type="date"]');
    if (date && !pointeurTactile() && date.showPicker) {
      try {
        date.showPicker(); // sur PC, ouvre le calendrier même si on clique à côté de la petite icône
      } catch {
        /* déjà ouvert */
      }
    }
    const el = e.target.closest?.("[data-action]");
    if (!el || el.disabled) return;
    // Juste après un enregistrement, le contenu de l'écran (sous l'ancienne grille) ignore un toucher trop rapide :
    // le 2e toucher d'un double toucher n'ouvre rien par erreur. Les onglets et le bouton + restent actifs.
    if (performance.now() < etat.ignorerClicsJusqua && el.closest("#vue")) return;
    const f = ACTIONS[el.dataset.action];
    if (!f) return;
    // Une action est en cours (écriture, dialogue) : un 2e toucher ne la relance pas (sinon : 2 comptes, 2 retours arrière…).
    if (performance.now() < etat.occupeJusqua) return;
    try {
      const r = f(el, e); // appel direct (pas de « await » avant) : le partage de fichiers exige un geste récent
      if (r && typeof r.then === "function") {
        etat.occupeJusqua = performance.now() + 8000; // garde-fou : jamais bloqué plus de 8 s, même si une promesse ne répond pas
        r.catch(signalerErreur).finally(() => {
          etat.occupeJusqua = 0;
        });
      }
    } catch (err) {
      signalerErreur(err);
    }
  });
  document.addEventListener("input", (e) => {
    const f = SUR_INPUT[e.target.dataset?.champ];
    if (f) f(e.target);
  });
  document.addEventListener("change", (e) => {
    const f = SUR_CHANGE[e.target.dataset?.champ];
    if (f) Promise.resolve(f(e.target)).catch(signalerErreur);
  });
  $("#fichier-restaurer").addEventListener("change", (e) => {
    const f = e.target.files?.[0];
    if (f) restaurerDepuisFichier(f).catch(signalerErreur);
  });
  $("#fichier-duo").addEventListener("change", (e) => { // v1.04 — 👥 un fichier de duo choisi à la main
    const f = e.target.files?.[0]; // v1.04
    if (f) lireFichierDuo(f).catch(signalerErreur); // v1.04
  }); // v1.04

  // Clavier (PC) : chiffres, virgule, effacement, Entrée, Échap.
  document.addEventListener("keydown", (e) => {
    if ($("#dialogue").open) return;
    const haut = etat.pile[etat.pile.length - 1];
    if (e.key === "Escape" && haut) {
      e.preventDefault();
      fermer();
      return;
    }
    if (!haut || haut.type !== "saisie" || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.matches?.("input, select, textarea")) return; // on tape un libellé : on laisse faire
    if (/^\d$/.test(e.key) || e.key === "," || e.key === "." || e.key === "Backspace") {
      e.preventDefault();
      toucher(e.key === "Backspace" ? "⌫" : e.key);
    } else if (e.key === "Enter" && !modeRapide()) {
      e.preventDefault();
      enregistrerSaisie();
    }
  });

  // Appui long sur ⌫ : tout effacer.
  let minuterieEffacer = null;
  document.addEventListener("pointerdown", (e) => {
    if (e.target.closest?.('[data-touche="⌫"]')) minuterieEffacer = setTimeout(() => toucher("C"), 550);
  });
  for (const fin of ["pointerup", "pointercancel", "pointerleave"]) document.addEventListener(fin, () => clearTimeout(minuterieEffacer));

  // Installation (Chrome, Edge — pas Safari) : on garde l'invitation pour notre bouton « Installer ».
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    etat.installation = e;
    if (etat.guide?.etape === 3) rendreCalque();
    else if (etat.vue === "reglages") rafraichirVue();
  });
  window.addEventListener("appinstalled", () => {
    etat.installation = null;
    toast("Appli installée ✓");
    if (etat.guide) rendreCalque();
    else rafraichirVue();
  });

  // La date du jour change à minuit, même si l'appli reste ouverte.
  // Au retour sur l'appli, on relit aussi la base : une autre fenêtre a pu y écrire (sauf pendant une saisie ou le guide).
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    verifierDate();
    if (etat.meta && !etat.pile.length && !etat.guide) rechargerDepuisBase().catch(erreurRechargement); // v1.05
  });
  canal?.addEventListener("message", (e) => {
    if (e.data?.type === "donnees-changees") rechargerDepuisBase().catch(erreurRechargement); // v1.05 — une fenêtre restée en arrière se met à jour
  });
  setInterval(verifierDate, 60_000);
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", appliquerAffichage);

  window.addEventListener("error", (e) => signalerErreur(e.error || e.message));
  window.addEventListener("unhandledrejection", (e) => signalerErreur(e.reason));
}

async function installer() {
  const e = etat.installation;
  if (!e) return;
  e.prompt();
  await e.userChoice;
  etat.installation = null;
  if (etat.guide) rendreCalque();
  else rafraichirVue();
}

function verifierDate() {
  const d = C.dateDuJour();
  if (d === etat.aujourdhui) return;
  const avant = etat.aujourdhui;
  etat.aujourdhui = d;
  for (const choix of [etat.periodes.ops, etat.periodes.stats]) { // v1.06
    const p = choix.mois; // v1.06
    if (p && p.debut <= avant && avant <= p.fin) choix.mois = null; // on suivait le mois en cours : on le suit encore
    if (choix.annee === C.lireDate(avant).a) choix.annee = null; // v1.06 — pareil pour l'année en cours
  }
  rafraichirVue();
}

async function demanderPersistance() {
  etat.persistant = await S.demanderPersistance();
}

/* =====================================================================
   MISES À JOUR (service worker) — la nouvelle version ne s'active qu'à votre clic
   ===================================================================== */

async function enregistrerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  let reg;
  try {
    reg = await navigator.serviceWorker.register("sw.js");
  } catch {
    return; // sans service worker, l'appli marche quand même (mais pas hors ligne)
  }
  const surveiller = (w) => {
    if (!w) return;
    w.addEventListener("statechange", () => {
      if (w.state === "installed" && navigator.serviceWorker.controller) proposerMiseAJour(w);
    });
  };
  if (reg.waiting && navigator.serviceWorker.controller) proposerMiseAJour(reg.waiting);
  surveiller(reg.installing);
  reg.addEventListener("updatefound", () => surveiller(reg.installing));
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (etat.majDemandee) location.reload(); // seulement après votre clic sur « Mettre à jour »
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") reg.update().catch(() => {});
  });
}

function proposerMiseAJour(worker) {
  if (worker !== etat.majEnAttente) etat.majReportee = false; // v1.01 — une version encore plus récente : on la propose à nouveau
  etat.majEnAttente = worker;
  rendreBandeaux();
}

function reporterMiseAJour() { // v1.01 — « Plus tard » : la nouvelle version attend ; elle s'installera à la prochaine ouverture
  etat.majReportee = true;
  rendreBandeaux();
  toast("D'accord : la mise à jour se fera la prochaine fois que vous fermerez puis rouvrirez l'appli.", { duree: 6000 });
}

function mettreAJour() {
  if (!etat.majEnAttente) return;
  etat.majDemandee = true;
  etat.majEnAttente.postMessage({ type: "MISE_A_JOUR" });
}

/* =====================================================================
   DÉMARRAGE
   ===================================================================== */

/** v1.05 — Les données n'ont pas pu être ouvertes au lancement. Avant : un message sans issue (une appli installée n'a
 *  pas de bouton « Recharger »). Maintenant : un bouton « 🔄 Mettre à jour l'appli », et l'assurance que rien n'est effacé. */
function afficherDonneesInaccessibles(e) {
  etat.bloquee = true;
  const plusRecentes = e?.code === "donnees-plus-recentes";
  const explication = plusRecentes
    ? "L'appli cherche sa dernière version. Si rien ne se passe, touchez le bouton ci-dessous."
    : "Vérifiez que le navigateur n'est pas en navigation privée, puis touchez le bouton ci-dessous.";
  $("#onglets").inert = true; // les onglets ne mèneraient à rien : seul le bouton compte
  $("#vue").innerHTML = `<div class="bloc vide"><strong>Impossible d'ouvrir vos données.</strong>${esc(e?.message ?? e)}<br />${esc(explication)}</div>
    <div class="champ"><button type="button" class="btn btn-principal btn-large" data-action="recharger-appli">🔄 Mettre à jour l'appli</button></div>
    <p class="champ champ-aide">Vos données sont toujours sur cet appareil : rien n'est effacé. Ne désinstallez pas l'appli et n'effacez pas les données du navigateur : là, elles seraient perdues.</p>
    <p class="champ petit doux">Ma Compta Perso, version ${VERSION}</p>`; // la version qui tourne : utile pour demander de l'aide
}

/** v1.05 — Attend qu'une version en cours de téléchargement soit prête à s'installer (15 s au plus). */
function finInstallation(worker) {
  if (!worker) return Promise.resolve(null);
  return new Promise((ok) => {
    const delai = setTimeout(() => ok(null), 15000);
    const suivre = () => {
      if (worker.state === "installed" || worker.state === "redundant") {
        clearTimeout(delai);
        ok(worker.state === "installed" ? worker : null);
      }
    };
    worker.addEventListener("statechange", suivre);
    suivre();
  });
}

/** v1.05 — 🔄 « Mettre à jour l'appli » (écran de secours), et la même chose toute seule au lancement (auto) :
 *  1. une version plus récente attend, ou arrive → on l'installe ; la page se recharge d'elle-même ;
 *  2. sinon (bouton seulement, avec Internet) → réparation : on jette les FICHIERS de l'appli gardés pour le hors ligne
 *     (JAMAIS les données, qui sont ailleurs), on les redemande à Internet, et on recharge la page. */
async function rechargerAppli({ auto = false } = {}) {
  const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration().catch(() => null) : null;
  if (reg) {
    try {
      await reg.update();
    } catch {
      /* hors ligne : on regarde quand même si une version attend déjà */
    }
    const nouvelle = reg.waiting || (await finInstallation(reg.installing));
    if (nouvelle) {
      etat.majDemandee = true; // « controllerchange » rechargera la page (enregistrerServiceWorker)
      nouvelle.postMessage({ type: "MISE_A_JOUR" });
      return;
    }
  }
  if (auto) return; // rien de plus récent pour l'instant : le bouton reste là
  if (!navigator.onLine) {
    toast("Pas de connexion : connectez-vous à Internet, puis touchez à nouveau « Mettre à jour l'appli ».", { erreur: true, duree: 8000 });
    return;
  }
  if ("caches" in globalThis) for (const nom of await caches.keys()) if (nom.startsWith("ma-compta-")) await caches.delete(nom);
  if (reg) await reg.unregister().catch(() => {});
  // « reload » : le navigateur redemande chaque fichier à Internet (et range la version fraîche à la place de l'ancienne).
  await Promise.all(["./", "index.html", "app.js", "calcul.js", "stockage.js", "style.css", "manifest.webmanifest"].map((f) => fetch(f, { cache: "reload" }).catch(() => null)));
  location.reload();
}

/** v1.05 — Une relecture de la base a échoué. Si c'est parce qu'une AUTRE fenêtre a ouvert les données avec une version
 *  plus récente (mise à jour faite là-bas), cette fenêtre-ci, restée en arrière, se recharge pour prendre la nouvelle
 *  version : tout de suite si aucun écran n'est ouvert, sinon dès qu'on le ferme. Sinon : le message habituel. */
function erreurRechargement(e) {
  if (e?.code !== "donnees-plus-recentes") {
    signalerErreur(e);
    return;
  }
  if (!etat.pile.length) {
    location.reload();
    return;
  }
  etat.versionDepassee = true;
  toast("L'appli a été mise à jour dans une autre fenêtre : elle se rechargera quand vous fermerez cet écran.", { duree: 8000 });
}

/** L'écran de secours : les données sont là, mais l'affichage a échoué. On permet au moins de les mettre à l'abri. */
function afficherSecours(e) {
  $("#calque").hidden = true;
  $("#appli").inert = false;
  document.body.classList.remove("calque-ouvert");
  $("#vue").innerHTML = `<div class="bloc vide"><strong>L'écran n'a pas pu s'afficher.</strong>${esc(e?.message ?? e)}<br />Vos données sont toujours sur l'appareil. Mettez-les à l'abri, puis rechargez la page.</div>
    <div class="champ"><button type="button" class="btn btn-principal btn-large" data-action="sauvegarder-fichier">💾 Sauvegarder mes données</button></div>`;
}

async function demarrer() {
  installerEcouteurs();
  try {
    await chargerDonnees();
  } catch (e) {
    afficherDonneesInaccessibles(e); // v1.05 — plus d'écran sans issue : un bouton pour mettre l'appli à jour
    await enregistrerServiceWorker(); // v1.05 — même bloquée, l'appli cherche (et propose) une version plus récente
    if (e?.code === "donnees-plus-recentes") rechargerAppli({ auto: true }).catch(() => {}); // v1.05 — et l'installe d'elle-même si elle existe
    return;
  }
  appliquerAffichage();
  const raccourci = new URLSearchParams(location.search).get("saisie"); // raccourcis de l'icône : « ➖ Dépense », « ➕ Entrée »
  const reception = new URLSearchParams(location.search).has("reception"); // v1.04 — 👥 un fichier arrivé par « Partager → Ma Compta »
  history.replaceState({ onglet: "accueil", profondeur: 0 }, "", location.pathname);
  if (etat.meta && !etat.meta.appareil_id) { // v1.04 — 1er lancement de la v1.04 sur cet appareil : il reçoit son identifiant (duo)
    try {
      await enregistrer(() => ({ parametres: { meta: { ...etat.meta, appareil_id: etat.meta.appareil_id ?? nouvelId() } } })); // v1.04
    } catch (e) {
      signalerErreur(e); // v1.04 — sans identifiant, l'appli marche ; seul le duo attendra le prochain lancement
    }
  }
  if (!etat.meta) etat.guide = nouveauGuide();
  try {
    rendreTout();
  } catch (e) {
    afficherSecours(e);
    enregistrerServiceWorker(); // une nouvelle version pourra quand même arriver et corriger le problème
    return;
  }
  if (etat.meta && (raccourci === "depense" || raccourci === "entree")) ouvrirSaisie({ sens: raccourci === "entree" ? "revenu" : "depense" });
  if (reception) lireReceptionEnAttente().catch(signalerErreur); // v1.04
  if (etat.meta) demanderPersistance();
  enregistrerServiceWorker();
}

demarrer();
