// calcul.js — v1.00 — création : le CALCUL PUR de l'appli.
// Montants, dates, soldes, mois de budget, statistiques simples, recherche, CSV,
// sauvegardes (vérification, migration, anonymisation, fusion) et données d'exemple.
//
// RÈGLE D'OR : aucun accès à la page (document, window) ni au stockage (IndexedDB) ici.
// Pourquoi : ce fichier se teste tout seul avec Node (tests/test_calcul.mjs),
// donc chaque chiffre affiché par l'appli est vérifiable sans navigateur.

/* =====================================================================
   CONSTANTES
   ===================================================================== */

// N° du FORMAT des données (≠ version de l'appli). +1 à chaque changement de format, avec une migration testée.
export const SCHEMA = 2; // v1.04 — format 2 : le duo (auteur des comptes et opérations, catégories par défaut « jamais modifiées »)
// v1.04 — La date de modification d'une catégorie par défaut que personne n'a touchée : « jamais ».
// Pourquoi : à la fusion d'un duo, la version la plus récente gagne ; une catégorie créée à l'installation d'un 2e appareil
// (donc plus récente) écraserait sinon une catégorie renommée sur le 1er.
export const DATE_DEFAUT = "2000-01-01T00:00:00.000Z";
// Signature d'un fichier de sauvegarde de cette appli (vérifiée à la restauration).
export const FORMAT_SAUVEGARDE = "ma-compta";
// Catégorie « système » des virements entre mes comptes (jamais proposée dans la grille).
export const ID_CAT_VIREMENT = "def-virement";
// Les tables de données (une par type d'objet).
export const TABLES = ["comptes", "categories", "operations", "recurrences", "budgets", "regles"];

export const TYPES_COMPTE = [
  { id: "courant", nom: "Compte courant", icone: "🏦" },
  { id: "livret", nom: "Livret, épargne", icone: "🐷" },
  { id: "especes", nom: "Espèces", icone: "👛" },
  { id: "carte_differe", nom: "Carte à débit différé", icone: "💳" },
  { id: "autre", nom: "Autre", icone: "📁" },
];

export const MOYENS = [
  { id: "cb", nom: "CB" },
  { id: "virement", nom: "Virement" },
  { id: "prelevement", nom: "Prélèvement" },
  { id: "cheque", nom: "Chèque" },
  { id: "especes", nom: "Espèces" },
  { id: "autre", nom: "Autre" },
];

export const REGLAGES_DEFAUT = Object.freeze({
  jour_debut_mois: 1, // 1 = mois calendaire ; sinon le jour de paie (borné au dernier jour du mois)
  theme: "auto", // "auto" | "clair" | "sombre"
  taille_texte: 100, // en %, de 80 à 150
  mode_saisie: "rapide", // "rapide" = mode B (toucher la catégorie enregistre) | "bouton" = mode A
  appareil_principal: true, // c'est sur cet appareil que je note mes opérations
  rappel_sauvegarde_jours: 7, // 0 = jamais
  dernier_compte: null, // le compte proposé par défaut à la saisie
});

/** Des réglages toujours VALIDES, quoi qu'il y ait dans la base ou dans un fichier de sauvegarde.
 *  Pourquoi : un seul réglage faux (ex. jour_debut_mois vide) suffirait à empêcher l'appli de s'afficher.
 *  Chaque valeur hors des clous est remplacée par la valeur par défaut. */
export function normaliserReglages(r) {
  const x = r && typeof r === "object" && !Array.isArray(r) ? r : {};
  const d = REGLAGES_DEFAUT;
  const entier = (v, min, max, defaut) => (Number.isInteger(v) && v >= min && v <= max ? v : defaut);
  return {
    ...x, // un réglage inconnu (venu d'une version plus récente) est gardé tel quel, sans être utilisé
    jour_debut_mois: entier(x.jour_debut_mois, 1, 31, d.jour_debut_mois),
    theme: ["auto", "clair", "sombre"].includes(x.theme) ? x.theme : d.theme,
    taille_texte: entier(x.taille_texte, 80, 150, d.taille_texte),
    mode_saisie: ["rapide", "bouton"].includes(x.mode_saisie) ? x.mode_saisie : d.mode_saisie,
    appareil_principal: typeof x.appareil_principal === "boolean" ? x.appareil_principal : d.appareil_principal,
    rappel_sauvegarde_jours: entier(x.rappel_sauvegarde_jours, 0, 365, d.rappel_sauvegarde_jours),
    dernier_compte: typeof x.dernier_compte === "string" ? x.dernier_compte : null,
  };
}

// Catégories par défaut : [id, icône, nom, sens, hors budget, précision].
// Les id sont FIXES (pas tirés au hasard) : le jour où on fusionnera téléphone et PC,
// « Courses » aura le même id des deux côtés → pas de catégorie en double.
const CATEGORIES_DEFAUT = [
  ["def-salaire", "💼", "Salaire", "revenu"],
  ["def-independant", "🧑‍💻", "Activité indépendante", "revenu"],
  ["def-primes", "🎉", "Primes, cadeaux reçus", "revenu"], // 🎉 et pas 🎁 : 🎁 sert déjà à « Cadeaux, dons »
  ["def-remboursements", "🏥", "Remboursements", "revenu", false, "santé…"],
  ["def-allocations", "👨‍👩‍👧", "Allocations, aides", "revenu"],
  ["def-interets", "💰", "Intérêts", "revenu"],
  ["def-autres-revenus", "➕", "Autres revenus", "revenu"],
  ["def-logement", "🏠", "Logement", "depense", false, "loyer ou crédit, charges, assurance"],
  ["def-energie", "⚡", "Énergie, eau", "depense"],
  ["def-telephone", "📶", "Téléphone, internet", "depense"],
  ["def-courses", "🛒", "Courses", "depense"],
  ["def-restaurants", "🍽️", "Restaurants, cafés", "depense"],
  ["def-transport", "🚗", "Transport", "depense", false, "carburant, entretien, assurance, péage, transports en commun"],
  ["def-sante", "🩺", "Santé", "depense", false, "mutuelle, médecin, pharmacie"],
  ["def-habillement", "👕", "Habillement", "depense"],
  ["def-loisirs", "🎬", "Loisirs, sorties", "depense", false, "dont jeux et paris"],
  ["def-abonnements", "📺", "Abonnements", "depense"],
  ["def-vacances", "✈️", "Vacances", "depense"],
  ["def-formation", "🎓", "Formation", "depense"],
  ["def-enfants", "👶", "Enfants", "depense"],
  ["def-animaux", "🐾", "Animaux", "depense"],
  ["def-cadeaux", "🎁", "Cadeaux, dons", "depense"],
  ["def-impots", "🏛️", "Impôts, taxes", "depense"],
  ["def-cotisations", "🧾", "Cotisations", "depense"],
  ["def-frais-bancaires", "🏦", "Frais bancaires", "depense"],
  ["def-maison", "🔧", "Maison, bricolage", "depense"],
  ["def-soins", "💇", "Soins, beauté", "depense"],
  ["def-divers", "❓", "Divers", "depense"],
  ["def-epargne", "🐷", "Épargne", "depense", true, "argent mis de côté sur un compte que l'appli ne suit pas"],
  [ID_CAT_VIREMENT, "🔁", "Virement entre mes comptes", "virement", true, "utilisée automatiquement par les virements"],
];

export function categoriesParDefaut(maintenant) {
  return CATEGORIES_DEFAUT.map(([id, icone, nom, sens, hors_budget = false, description = ""], i) => ({
    id,
    nom,
    icone,
    sens, // "depense" | "revenu" | "virement" (réservé à la catégorie système)
    parent: null, // sous-catégories : prévues dans le format, pas encore dans l'interface
    ordre: i,
    archive: false,
    hors_budget,
    description,
    systeme: id === ID_CAT_VIREMENT,
    cree_le: DATE_DEFAUT, // v1.04 — la même sur tous les appareils : deux installations ont des catégories par défaut IDENTIQUES
    modifie_le: DATE_DEFAUT, // v1.04 — « jamais modifiée » : la moindre modification faite sur un appareil l'emportera dans un duo
    supprime: false,
  }));
}

/* =====================================================================
   MONTANTS — toujours en CENTIMES entiers (12,50 € → 1250).
   Jamais de calcul à virgule : en JavaScript, 0,1 + 0,2 ne fait pas exactement 0,3.
   ===================================================================== */

const MAX_CENTIMES = 99_999_999_999; // 999 999 999,99 € : garde-fou, très loin de la limite des entiers exacts de JS

export function estCentimes(x) {
  return Number.isSafeInteger(x) && Math.abs(x) <= MAX_CENTIMES;
}

/** "12,5" · "12.50" · "1 234,56" · "-3" → centimes (entier). null si illisible. */
export function texteVersCentimes(texte) {
  if (typeof texte !== "string") return null;
  let t = texte.replace(/[\s  ]/g, "").replace(/−/g, "-"); // espaces (même insécables) ; « − » typographique
  let signe = 1;
  if (t.startsWith("-")) {
    signe = -1;
    t = t.slice(1);
  } else if (t.startsWith("+")) {
    t = t.slice(1);
  }
  t = t.replace(",", "."); // la virgule française devient le séparateur décimal (une seule autorisée)
  const m = /^(\d*)(?:\.(\d{0,2}))?$/.exec(t);
  if (!m) return null;
  const entier = m[1];
  const decimales = m[2] ?? "";
  if (entier === "" && decimales === "") return null;
  if (entier.length > 9) return null;
  const c = Number(entier || "0") * 100 + Number((decimales + "00").slice(0, 2));
  return c === 0 ? 0 : signe * c; // évite le « -0 »
}

/** centimes → "1234,56" (sans séparateur de milliers). Pour le CSV et les champs de saisie. */
export function centimesVersTexte(c) {
  const a = Math.abs(c);
  return (c < 0 ? "-" : "") + Math.trunc(a / 100) + "," + String(a % 100).padStart(2, "0");
}

const FORMAT_EUROS = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });

/** centimes → "1 234,56 €" pour l'affichage. signe:true → "+12,50 €" pour les entrées.
 *  ⚠️ Intl met des espaces insécables (fines) : jamais dans le CSV (voir centimesVersTexte). */
export function formaterEuros(c, { signe = false } = {}) {
  const txt = FORMAT_EUROS.format(Math.abs(c) / 100);
  if (c < 0) return "−" + txt; // vrai signe moins, plus lisible que le tiret
  if (signe && c > 0) return "+" + txt;
  return txt;
}

/** Somme d'entiers, avec un garde-fou si on sortait des entiers exacts. */
export function somme(valeurs) {
  let s = 0;
  for (const v of valeurs) s += v;
  if (!Number.isSafeInteger(s)) throw new RangeError("Somme hors limites");
  return s;
}

/** Le pavé numérique : applique une touche au texte déjà tapé (« , » et « . » acceptés).
 *  Au plus 2 décimales et 7 chiffres avant la virgule (9 999 999 €). */
export function appliquerTouche(texte, touche) {
  const t = texte || "";
  if (touche === "⌫" || touche === "Backspace") return t.slice(0, -1);
  if (touche === "," || touche === ".") {
    if (t.includes(",")) return t;
    return (t === "" ? "0" : t) + ",";
  }
  if (!/^\d$/.test(touche)) return t;
  const [entier, decimales] = t.split(",");
  if (decimales !== undefined) return decimales.length >= 2 ? t : t + touche;
  if (entier === "0") return touche; // pas de « 05 »
  if (entier.length >= 7) return t;
  return t + touche;
}

/* =====================================================================
   DATES — texte « AAAA-MM-JJ », date LOCALE de l'appareil.
   PIÈGE 1 : new Date().toISOString() donne la date UTC (en Guadeloupe après 20 h, c'est déjà demain).
   PIÈGE 2 : new Date("2026-10-29") est lu à minuit UTC (en Guadeloupe, ça affiche le 28).
   → On découpe le texte nous-mêmes, et les calculs de jours se font en UTC « neutre » (pas d'heure d'été).
   ===================================================================== */

const RE_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function joursDansMois(a, m) {
  return new Date(Date.UTC(a, m, 0)).getUTCDate(); // le « jour 0 » du mois suivant = dernier jour du mois m
}

export function lireDate(texte) {
  const r = RE_DATE.exec(typeof texte === "string" ? texte : "");
  if (!r) return null;
  const a = Number(r[1]);
  const m = Number(r[2]);
  const j = Number(r[3]);
  if (a < 1900 || a > 2999 || m < 1 || m > 12 || j < 1 || j > joursDansMois(a, m)) return null;
  return { a, m, j };
}

export function dateValide(texte) {
  return lireDate(texte) !== null;
}

export function ecrireDate(a, m, j) {
  return `${String(a).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(j).padStart(2, "0")}`;
}

/** La date du jour de l'APPAREIL (heure locale), quel que soit son fuseau. */
export function dateDuJour(maintenant = new Date()) {
  return ecrireDate(maintenant.getFullYear(), maintenant.getMonth() + 1, maintenant.getDate());
}

function versUTC(texte) {
  const d = lireDate(texte);
  return Date.UTC(d.a, d.m - 1, d.j);
}

export function ajouterJours(texte, n) {
  const d = lireDate(texte);
  const x = new Date(Date.UTC(d.a, d.m - 1, d.j + n));
  return ecrireDate(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate());
}

/** Nombre de jours pour aller de `de` à `a` (positif si `a` est après `de`). */
export function ecartJours(de, a) {
  return Math.round((versUTC(a) - versUTC(de)) / 86_400_000);
}

/** Le jour voulu, ramené au dernier jour du mois si besoin : le 31 → 30, 28 ou 29. */
export function jourBorne(a, m, jour) {
  return Math.min(jour, joursDansMois(a, m));
}

export function decalerMois(a, m, n) {
  const t = a * 12 + (m - 1) + n;
  const an = Math.floor(t / 12);
  return { a: an, m: t - an * 12 + 1 };
}

/** La période du mois de budget qui COMMENCE dans le mois civil (a, m).
 *  jourDebut = 1 → mois calendaire. Sinon du jour de paie au veille du jour de paie suivant.
 *  Le nom affiché est celui du mois qui contient le plus de jours de la période. */
export function periodeDuMois(a, m, jourDebut = 1) {
  const debut = ecrireDate(a, m, jourBorne(a, m, jourDebut));
  const s = decalerMois(a, m, 1);
  const fin = ajouterJours(ecrireDate(s.a, s.m, jourBorne(s.a, s.m, jourDebut)), -1);
  const nom = jourDebut <= 15 ? { a, m } : s;
  return { a, m, debut, fin, nom_a: nom.a, nom_m: nom.m };
}

/** Le mois de budget qui contient `date`. */
export function moisDeBudget(date, jourDebut = 1) {
  const d = lireDate(date);
  if (d.j >= jourBorne(d.a, d.m, jourDebut)) return periodeDuMois(d.a, d.m, jourDebut);
  const p = decalerMois(d.a, d.m, -1);
  return periodeDuMois(p.a, p.m, jourDebut);
}

/** Le mois de budget voisin (n = -1 : précédent, +1 : suivant). */
export function moisVoisin(periode, n, jourDebut = 1) {
  const x = decalerMois(periode.a, periode.m, n);
  return periodeDuMois(x.a, x.m, jourDebut);
}

// Formats d'affichage : on formate une date « midi UTC » en fuseau UTC → jamais de décalage d'un jour.
const FMT_JOUR = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const FMT_JOUR_ANNEE = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const FMT_COURT = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const FMT_COURT_ANNEE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const FMT_MOIS = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });

function dateMidiUTC(texte) {
  const d = lireDate(texte);
  return new Date(Date.UTC(d.a, d.m - 1, d.j, 12));
}

export function majuscule(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/** "Aujourd'hui", "Hier", "Avant-hier", "Demain" ou "Jeudi 29 octobre" (+ l'année si ce n'est pas celle d'aujourd'hui). */
export function nomDuJour(date, aujourdhui) {
  const e = ecartJours(date, aujourdhui);
  if (e === 0) return "Aujourd'hui";
  if (e === 1) return "Hier";
  if (e === 2) return "Avant-hier";
  if (e === -1) return "Demain";
  const f = lireDate(date).a === lireDate(aujourdhui).a ? FMT_JOUR : FMT_JOUR_ANNEE;
  return majuscule(f.format(dateMidiUTC(date)));
}

/** "29 oct." (ou "29 oct. 2025" si l'année diffère de `aujourdhui`). */
export function dateCourte(date, aujourdhui) {
  const f = aujourdhui && lireDate(date).a !== lireDate(aujourdhui).a ? FMT_COURT_ANNEE : FMT_COURT;
  return f.format(dateMidiUTC(date));
}

/** "Novembre 2026". */
export function nomDuMois(a, m) {
  return majuscule(FMT_MOIS.format(new Date(Date.UTC(a, m - 1, 15, 12))));
}

/** Le titre d'un mois de budget : "Novembre 2026" (calendaire) ou "Novembre 2026 · 28 oct. → 27 nov.". */
export function titrePeriode(p, jourDebut = 1) {
  const nom = nomDuMois(p.nom_a, p.nom_m);
  return jourDebut === 1 ? nom : `${nom} · ${dateCourte(p.debut)} → ${dateCourte(p.fin)}`;
}

/* ---------- v1.06 — Choisir la période regardée : Mois, Année, Tout, Du … au … ---------- */

// v1.06 — Les 4 façons de regarder ses opérations (📋 Opérations et 📊 Stats). Pourquoi : un mois à la fois ne suffit pas
// pour revoir une année, ou tout ce qui a été noté depuis le début.
export const MODES_PERIODE = Object.freeze([
  { id: "mois", nom: "Mois" }, // v1.06 — le mois de budget (comme avant)
  { id: "annee", nom: "Année" }, // v1.06 — l'année civile, du 1er janvier au 31 décembre
  { id: "tout", nom: "Tout" }, // v1.06 — de la 1re à la dernière opération notée
  { id: "plage", nom: "Du … au" }, // v1.06 — deux dates au choix
]);

/** v1.06 — La date de la 1re et de la dernière opération (supprimées exclues) ; null s'il n'y en a aucune. */
export function bornesOperations(operations) {
  let debut = null;
  let fin = null;
  for (const o of operations) {
    if (o.supprime || !dateValide(o.date)) continue;
    if (debut === null || o.date < debut) debut = o.date;
    if (fin === null || o.date > fin) fin = o.date;
  }
  return debut === null ? null : { debut, fin };
}

/** v1.06 — La période à afficher selon le choix { mode, mois, annee, du, au } : { mode, debut, fin, … }, bornes incluses.
 *  - mois  : le mois de budget `mois` (null = celui d'aujourd'hui) ;
 *  - annee : l'année civile `annee` (null = celle d'aujourd'hui) ;
 *  - tout  : de la 1re opération à la dernière, aujourd'hui compris (rien de noté → aujourd'hui seul, vide: true) ;
 *  - plage : du `du` au `au` (dates remises dans l'ordre ; une date illisible → aujourd'hui). */
export function periodeChoisie(choix = {}, { aujourdhui, jourDebut = 1, operations = [] } = {}) {
  const mode = MODES_PERIODE.some((x) => x.id === choix.mode) ? choix.mode : "mois";
  if (mode === "annee") {
    const a = Math.min(2999, Math.max(1900, Number.isInteger(choix.annee) ? choix.annee : lireDate(aujourdhui).a)); // v1.06 — les années que lireDate accepte
    return { mode, a, debut: ecrireDate(a, 1, 1), fin: ecrireDate(a, 12, 31) };
  }
  if (mode === "tout") {
    const b = bornesOperations(operations);
    if (!b) return { mode, debut: aujourdhui, fin: aujourdhui, vide: true };
    return { mode, debut: b.debut < aujourdhui ? b.debut : aujourdhui, fin: b.fin > aujourdhui ? b.fin : aujourdhui, vide: false };
  }
  if (mode === "plage") {
    let du = dateValide(choix.du) ? choix.du : aujourdhui;
    let au = dateValide(choix.au) ? choix.au : du;
    if (du > au) [du, au] = [au, du];
    return { mode, debut: du, fin: au };
  }
  return { ...(choix.mois ?? moisDeBudget(aujourdhui, jourDebut)), mode: "mois" };
}

/** v1.06 — "11 nov. 2026" : une date courte, toujours avec l'année (dates de départ, périodes). */
export function dateAvecAnnee(date) {
  return FMT_COURT_ANNEE.format(dateMidiUTC(date));
}

/** v1.06 — "Du 12 janv. 2026 au 15 déc. 2026" (ou "Le 15 déc. 2026" pour un seul jour). L'année est toujours écrite : pas d'ambiguïté. */
export function texteDuAu(debut, fin) {
  return debut === fin ? `Le ${dateAvecAnnee(debut)}` : `Du ${dateAvecAnnee(debut)} au ${dateAvecAnnee(fin)}`;
}

/** v1.06 — Le titre d'une période choisie : "Décembre 2026", "2026", "Depuis le début" ou "Du … au …". */
export function titrePeriodeChoisie(p, jourDebut = 1) {
  if (p.mode === "annee") return String(p.a);
  if (p.mode === "tout") return "Depuis le début";
  if (p.mode === "plage") return texteDuAu(p.debut, p.fin);
  return titrePeriode(p, jourDebut);
}

/** "29/10/2026" pour le CSV (format que l'Excel français reconnaît). */
export function dateCSV(texte) {
  const d = lireDate(texte);
  return `${String(d.j).padStart(2, "0")}/${String(d.m).padStart(2, "0")}/${d.a}`;
}

/* =====================================================================
   SOLDES ET MOIS
   ===================================================================== */

/** Solde d'un compte à la fin de la journée `jusquau`.
 *  Règle : le solde de départ = l'argent sur le compte AU DÉBUT de sa date de départ.
 *  On y ajoute les opérations datées de la date de départ (incluse) à `jusquau` (inclus).
 *  Une opération datée AVANT la date de départ est déjà comprise dans le solde de départ :
 *  elle ne compte pas (sinon on la compterait deux fois). Les opérations supprimées non plus. */
export function soldeCompte(compte, operations, jusquau) {
  let s = compte.solde_depart;
  for (const o of operations) {
    if (!o.supprime && o.compte === compte.id && o.date >= compte.date_depart && o.date <= jusquau) s += o.montant;
  }
  return s;
}

/** Total des opérations « à venir » d'un compte (datées après aujourd'hui). */
export function aVenirCompte(compte, operations, aujourdhui) {
  let s = 0;
  for (const o of operations) {
    if (!o.supprime && o.compte === compte.id && o.date > aujourdhui && o.date >= compte.date_depart) s += o.montant;
  }
  return s;
}

/** Les comptes visibles (ni supprimés ni archivés), triés. */
export function comptesActifs(comptes) {
  return comptes.filter((c) => !c.supprime && !c.archive).sort((x, y) => x.ordre - y.ordre || x.nom.localeCompare(y.nom, "fr"));
}

/** Soldes de chaque compte actif + total, à aujourd'hui. */
export function resumeComptes(comptes, operations, aujourdhui) {
  const lignes = comptesActifs(comptes).map((c) => ({
    compte: c,
    solde: soldeCompte(c, operations, aujourdhui),
    aVenir: aVenirCompte(c, operations, aujourdhui),
  }));
  return {
    lignes,
    total: somme(lignes.map((l) => l.solde)),
    totalAVenir: somme(lignes.map((l) => l.aVenir)),
  };
}

/** Entrées / sorties d'une période (mêmes définitions partout : écrans, bilan, export).
 *  - Les virements entre MES comptes sont exclus (ils ne font que déplacer l'argent).
 *  - Seules les opérations jusqu'à aujourd'hui inclus sont « réalisées » ;
 *    celles datées après sont « à venir » et comptées à part. */
export function resumePeriode(operations, periode, aujourdhui) {
  let entrees = 0;
  let sorties = 0;
  let aVenirEntrees = 0;
  let aVenirSorties = 0;
  let nb = 0;
  for (const o of operations) {
    if (o.supprime || o.lien_virement || o.date < periode.debut || o.date > periode.fin) continue;
    const futur = o.date > aujourdhui;
    if (o.montant >= 0) {
      if (futur) aVenirEntrees += o.montant;
      else entrees += o.montant;
    } else if (futur) aVenirSorties -= o.montant;
    else sorties -= o.montant;
    if (!futur) nb += 1;
  }
  return { entrees, sorties, solde: entrees - sorties, aVenirEntrees, aVenirSorties, nb };
}

/** v1.06 — Parmi les opérations d'une période (réalisées, virements exclus : celles des entrées / sorties),
 *  celles datées AVANT la date de départ de leur compte. Elles comptent dans les entrées / sorties de la période,
 *  mais PAS dans le solde du compte (déjà comprises dans son solde de départ) : l'appli le dit, pour que
 *  « entrées − sorties » ne soit pas pris pour le capital. Renvoie { nb, total } (total en centimes signés). */
export function avantLeDepart(operations, comptes, periode, aujourdhui) {
  const depart = new Map(comptes.map((c) => [c.id, c.date_depart]));
  let nb = 0;
  let total = 0;
  for (const o of operations) {
    if (o.supprime || o.lien_virement || o.date < periode.debut || o.date > periode.fin || o.date > aujourdhui) continue;
    const d = depart.get(o.compte);
    if (d && o.date < d) {
      nb += 1;
      total += o.montant;
    }
  }
  return { nb, total };
}

/** v1.06 — Le solde d'un compte, décomposé : solde de départ + opérations depuis la date de départ = solde d'aujourd'hui.
 *  Même règle que soldeCompte (un test le vérifie) : les opérations datées AVANT la date de départ sont comptées à part
 *  (nbAvant : déjà comprises dans le solde de départ) ; celles datées après aujourd'hui sont « à venir » (nbAVenir). */
export function detailCompte(compte, operations, aujourdhui) {
  let depuis = 0;
  let nbDepuis = 0;
  let nbAvant = 0;
  let nbAVenir = 0;
  for (const o of operations) {
    if (o.supprime || o.compte !== compte.id) continue;
    if (o.date < compte.date_depart) nbAvant += 1;
    else if (o.date > aujourdhui) nbAVenir += 1;
    else {
      depuis += o.montant;
      nbDepuis += 1;
    }
  }
  return { compte, depart: compte.solde_depart, date_depart: compte.date_depart, depuis, nbDepuis, nbAvant, nbAVenir, solde: compte.solde_depart + depuis };
}

/** v1.06 — Le détail du capital : chaque compte actif (voir detailCompte) et le total (= « Solde total » de l'accueil). */
export function detailCapital(comptes, operations, aujourdhui) {
  const lignes = comptesActifs(comptes).map((c) => detailCompte(c, operations, aujourdhui));
  return { lignes, total: somme(lignes.map((l) => l.solde)) };
}

/** Tri d'affichage : la plus récente en premier (à date égale, la dernière saisie en premier). */
export function trierOperations(ops) {
  return [...ops].sort(
    (x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0) || (x.cree_le < y.cree_le ? 1 : x.cree_le > y.cree_le ? -1 : 0) || (x.id < y.id ? 1 : -1)
  );
}

/** Les opérations (non supprimées) d'une période, triées. */
export function operationsDeLaPeriode(operations, periode) {
  return trierOperations(operations.filter((o) => !o.supprime && o.date >= periode.debut && o.date <= periode.fin));
}

/** Regroupe par jour (déjà triées) : [{ date, operations, total }]. Le total du jour exclut les virements. */
export function grouperParJour(ops) {
  const groupes = [];
  for (const o of ops) {
    let g = groupes[groupes.length - 1];
    if (!g || g.date !== o.date) {
      g = { date: o.date, operations: [], total: 0 };
      groupes.push(g);
    }
    g.operations.push(o);
    if (!o.lien_virement) g.total += o.montant;
  }
  return groupes;
}

/** v1.06 — Regroupe les journées (déjà faites par grouperParJour) par mois civil : [{ a, m, jours, total }].
 *  Pour les longues périodes (Année, Tout, Du … au) : un repère par mois dans la liste. Le total exclut les virements, comme celui d'un jour. */
export function grouperParMois(jours) {
  const mois = [];
  for (const j of jours) {
    const d = lireDate(j.date);
    let g = mois[mois.length - 1];
    if (!g || g.a !== d.a || g.m !== d.m) {
      g = { a: d.a, m: d.m, jours: [], total: 0 };
      mois.push(g);
    }
    g.jours.push(j);
    g.total += j.total;
  }
  return mois;
}

/** Ordre de la grille de catégories : les plus utilisées (90 derniers jours) d'abord, puis l'ordre de la liste.
 *  Calculé au lancement de l'appli, pas après chaque saisie : la grille ne bouge pas sous ton doigt. */
export function ordreCategories(categories, operations, sens, aujourdhui, jours = 90) {
  const depuis = ajouterJours(aujourdhui, -jours);
  const usage = new Map();
  for (const o of operations) {
    if (!o.supprime && !o.lien_virement && o.date >= depuis && o.date <= aujourdhui) usage.set(o.categorie, (usage.get(o.categorie) || 0) + 1);
  }
  return categories
    .filter((c) => !c.supprime && !c.archive && !c.systeme && c.sens === sens)
    .sort((x, y) => (usage.get(y.id) || 0) - (usage.get(x.id) || 0) || x.ordre - y.ordre)
    .map((c) => c.id);
}

/** Totaux d'une période par catégorie (réalisées seulement, virements exclus).
 *  Sorties (montants négatifs) d'un côté, entrées de l'autre, du plus gros au plus petit. */
export function totauxParCategorie(operations, periode, aujourdhui) {
  const sorties = new Map();
  const entrees = new Map();
  for (const o of operations) {
    if (o.supprime || o.lien_virement || o.date < periode.debut || o.date > periode.fin || o.date > aujourdhui) continue;
    const m = o.montant < 0 ? sorties : entrees;
    const t = m.get(o.categorie) || { categorie: o.categorie, total: 0, nb: 0 };
    t.total += Math.abs(o.montant);
    t.nb += 1;
    m.set(o.categorie, t);
  }
  const trier = (m) => [...m.values()].sort((x, y) => y.total - x.total);
  const s = trier(sorties);
  const e = trier(entrees);
  return { sorties: s, entrees: e, totalSorties: somme(s.map((x) => x.total)), totalEntrees: somme(e.map((x) => x.total)) };
}

/** Pourcentage arrondi à l'unité, en entiers (pas de virgule flottante dans le résultat). */
export function pourcentage(part, total) {
  return total > 0 ? Math.round((part * 100) / total) : 0;
}

/* =====================================================================
   RECHERCHE (dans la période affichée) — v1.06 : le mois, l'année, tout, ou du … au …
   ===================================================================== */

export function normaliser(texte) {
  return String(texte || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // enlève les accents : « electricite » trouve « Électricité »
    .toLowerCase()
    .replace(/[\s  ]+/g, " ")
    .trim();
}

/** Filtre les opérations : texte (libellé, tiers, note, catégorie, compte, montant), compte, catégorie,
 *  et (v1.06) sens : "entrees" ou "sorties" — sans les virements entre mes comptes, comme les totaux Entrées / Sorties. */
export function filtrerOperations(ops, { texte = "", compte = "", categorie = "", sens = "" } = {}, categoriesParId = new Map(), comptesParId = new Map()) { // v1.06 — + sens
  const q = normaliser(texte);
  return ops.filter((o) => {
    if (compte && o.compte !== compte) return false;
    if (categorie && o.categorie !== categorie) return false;
    if (sens === "entrees" && (o.lien_virement || o.montant <= 0)) return false; // v1.06 — seulement l'argent qui arrive
    if (sens === "sorties" && (o.lien_virement || o.montant >= 0)) return false; // v1.06 — seulement l'argent qui part
    if (!q) return true;
    const cat = categoriesParId.get(o.categorie);
    const cpt = comptesParId.get(o.compte);
    const montant = centimesVersTexte(Math.abs(o.montant));
    const meule = normaliser([o.libelle, o.tiers, o.note, cat && cat.nom, cpt && cpt.nom, montant, montant.replace(",", ".")].join(" | "));
    return meule.includes(q);
  });
}

/* =====================================================================
   VIREMENTS ENTRE MES COMPTES — 2 opérations liées par le même `lien_virement`
   ===================================================================== */

export function construireVirement({ ids, lien, de, vers, montant, date, libelle = "", note = "", maintenant }) {
  if (!estCentimes(montant) || montant <= 0) throw new RangeError("Montant de virement invalide");
  if (de === vers) throw new Error("Un virement doit aller d'un compte vers un AUTRE compte");
  const base = {
    date,
    categorie: ID_CAT_VIREMENT,
    libelle,
    tiers: "",
    moyen: "virement",
    note,
    pointe: false,
    recurrence_id: null,
    lien_virement: lien,
    cree_le: maintenant,
    modifie_le: maintenant,
    supprime: false,
  };
  return [
    { ...base, id: ids[0], compte: de, montant: -montant },
    { ...base, id: ids[1], compte: vers, montant },
  ];
}

/* =====================================================================
   CSV POUR EXCEL (France)
   PIÈGE 5 : séparateur « ; », virgule décimale, BOM UTF-8 en tête (sinon accents cassés),
   dates JJ/MM/AAAA, fins de ligne CRLF, guillemets autour des champs qui contiennent ; " ou un retour à la ligne,
   et une apostrophe devant un TEXTE qui commence par = + - @ (sinon Excel peut l'exécuter comme une formule).
   ===================================================================== */

export function champCSV(valeur, { texte = true } = {}) {
  let s = valeur == null ? "" : String(valeur);
  if (texte && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[;"\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export const COLONNES_CSV = ["Date", "Compte", "Type", "Catégorie", "Libellé", "Tiers", "Moyen", "Montant", "Note", "Pointée"];

export function genererCSV({ comptes, categories, operations }) {
  const cpt = new Map(comptes.map((c) => [c.id, c]));
  const cat = new Map(categories.map((c) => [c.id, c]));
  const moyens = new Map(MOYENS.map((m) => [m.id, m.nom]));
  const ops = trierOperations(operations.filter((o) => !o.supprime)).reverse(); // du plus ancien au plus récent
  const lignes = [COLONNES_CSV.map((c) => champCSV(c)).join(";")];
  for (const o of ops) {
    const type = o.lien_virement ? "Virement" : o.montant < 0 ? "Dépense" : "Entrée";
    lignes.push(
      [
        champCSV(dateCSV(o.date), { texte: false }),
        champCSV(cpt.get(o.compte)?.nom ?? "?"),
        champCSV(type),
        champCSV(cat.get(o.categorie)?.nom ?? "?"),
        champCSV(o.libelle),
        champCSV(o.tiers),
        champCSV(moyens.get(o.moyen) ?? ""),
        champCSV(centimesVersTexte(o.montant), { texte: false }), // un nombre : son « - » ne doit PAS recevoir d'apostrophe
        champCSV(o.note),
        champCSV(o.pointe ? "oui" : ""),
      ].join(";")
    );
  }
  return "﻿" + lignes.join("\r\n") + "\r\n";
}

/* =====================================================================
   SAUVEGARDES : construction, vérification, migration, anonymisation, fusion
   ===================================================================== */

function cloner(x) {
  return JSON.parse(JSON.stringify(x));
}

/** Le contenu complet d'un fichier de sauvegarde (y compris les éléments « supprimés », utiles pour une future fusion). */
export function construireSauvegarde(donnees, { versionAppli, appareil = "", maintenant, exemple = false }) {
  const s = {
    format: FORMAT_SAUVEGARDE,
    schema: SCHEMA,
    version_appli: versionAppli,
    cree_le: maintenant,
    appareil,
    anonyme: false,
    exemple: Boolean(exemple),
    reglages: normaliserReglages(donnees.reglages),
  };
  for (const t of TABLES) s[t] = cloner(donnees[t] || []);
  return s;
}

/** Nom de fichier daté : ma-compta_sauvegarde_2026-10-29.json */
export function nomFichier(genre, aujourdhui, extension) {
  return `ma-compta_${genre}_${aujourdhui}.${extension}`;
}

// Migrations du FORMAT : MIGRATIONS[n] transforme une sauvegarde du format n en format n+1.
// Format 1 = le premier (v1.00 → v1.03). v1.04 — format 2 : le duo.
export const MIGRATIONS = Object.freeze({ 1: migrer1vers2 }); // v1.04

// v1.04 — Les champs qui disent ce qu'EST une catégorie (pas quand ni par qui elle a été écrite).
const CHAMPS_CATEGORIE = ["nom", "icone", "sens", "parent", "ordre", "archive", "hors_budget", "description", "systeme", "supprime"];

/** v1.04 — Une catégorie par défaut telle que l'appli l'a créée, que personne n'a modifiée depuis. */
function categorieIntacte(c, defaut) {
  return Boolean(defaut) && CHAMPS_CATEGORIE.every((k) => c[k] === defaut[k]);
}

/** v1.04 — Format 1 → 2. Seul changement : une catégorie par défaut jamais modifiée prend les dates « jamais » (DATE_DEFAUT),
 *  comme celles des nouvelles installations. Tout le reste est gardé tel quel. L'auteur d'un objet (cree_par, modifie_par)
 *  est facultatif : les comptes et opérations d'avant la v1.04 n'en ont pas, l'appli fait sans. */
function migrer1vers2(s) {
  const defauts = new Map(categoriesParDefaut(DATE_DEFAUT).map((c) => [c.id, c]));
  const categories = (s.categories || []).map((c) => (categorieIntacte(c, defauts.get(c.id)) ? { ...c, cree_le: DATE_DEFAUT, modifie_le: DATE_DEFAUT } : c));
  return { ...s, schema: 2, categories };
}

/** Amène une sauvegarde au format `cible`, étape par étape. Ne modifie jamais l'objet reçu. */
export function migrer(sauvegarde, migrations = MIGRATIONS, cible = SCHEMA) {
  let s = cloner(sauvegarde);
  while (s.schema < cible) {
    const etape = migrations[s.schema];
    if (typeof etape !== "function") throw new Error(`Migration manquante : format ${s.schema} → ${s.schema + 1}`);
    const avant = s.schema;
    s = etape(s);
    if (s.schema !== avant + 1) throw new Error(`La migration du format ${avant} n'a pas avancé le n° de format`);
  }
  return s;
}

const estTexte = (x) => typeof x === "string";
const estHorodatage = (x) => estTexte(x) && !Number.isNaN(Date.parse(x));

function erreurObjet(table, i, champ) {
  return `${table} n°${i + 1} : champ « ${champ} » invalide`;
}

/** Vérifie (et migre si besoin) une sauvegarde lue dans un fichier.
 *  → { ok: true, sauvegarde, avertissements } ou { ok: false, erreur } (message clair, en français). */
export function verifierSauvegarde(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { ok: false, erreur: "Ce fichier ne contient pas une sauvegarde lisible." };
  if (obj.format !== FORMAT_SAUVEGARDE) return { ok: false, erreur: "Ce fichier n'est pas une sauvegarde de Ma Compta Perso." };
  if (!Number.isInteger(obj.schema) || obj.schema < 1) return { ok: false, erreur: "Sauvegarde abîmée : n° de format absent." };
  if (obj.schema > SCHEMA) {
    return {
      ok: false,
      erreur: `Cette sauvegarde vient d'une version plus récente de l'appli (format n°${obj.schema}). Mets d'abord l'appli à jour, puis recommence.`,
    };
  }
  let s;
  try {
    s = migrer(obj);
  } catch (e) {
    return { ok: false, erreur: "Impossible de convertir cette ancienne sauvegarde : " + e.message };
  }
  const v = verifierTables(s); // v1.04 — les mêmes vérifications servent aux fichiers de duo
  if (!v.ok) return v; // v1.04
  s.reglages = normaliserReglages(s.reglages);
  return { ok: true, sauvegarde: s, avertissements: v.avertissements }; // v1.04
}

/** v1.04 — Vérifie (et complète) les tables d'une sauvegarde ou d'un fichier de duo, déjà au format actuel.
 *  → { ok: true, avertissements } ou { ok: false, erreur }. Sorti de verifierSauvegarde, sans rien y changer. */
function verifierTables(s) {
  for (const t of TABLES) {
    if (s[t] === undefined) s[t] = [];
    if (!Array.isArray(s[t])) return { ok: false, erreur: `Sauvegarde abîmée : « ${t} » n'est pas une liste.` };
  }
  const ids = new Set();
  for (const t of TABLES) {
    for (let i = 0; i < s[t].length; i++) {
      const x = s[t][i];
      if (!x || typeof x !== "object" || !estTexte(x.id) || !x.id) return { ok: false, erreur: erreurObjet(t, i, "id") };
      if (ids.has(x.id)) return { ok: false, erreur: `Sauvegarde abîmée : l'identifiant ${x.id} apparaît deux fois.` };
      ids.add(x.id);
      if (!estHorodatage(x.modifie_le)) return { ok: false, erreur: erreurObjet(t, i, "modifie_le") };
    }
  }
  for (let i = 0; i < s.comptes.length; i++) {
    const c = s.comptes[i];
    if (!estTexte(c.nom)) return { ok: false, erreur: erreurObjet("Compte", i, "nom") };
    if (!estCentimes(c.solde_depart)) return { ok: false, erreur: erreurObjet("Compte", i, "solde de départ") };
    if (!dateValide(c.date_depart)) return { ok: false, erreur: erreurObjet("Compte", i, "date de départ") };
  }
  for (let i = 0; i < s.categories.length; i++) {
    const c = s.categories[i];
    if (!estTexte(c.nom)) return { ok: false, erreur: erreurObjet("Catégorie", i, "nom") };
    if (!["depense", "revenu", "virement"].includes(c.sens)) return { ok: false, erreur: erreurObjet("Catégorie", i, "sens") };
  }
  const comptesConnus = new Set(s.comptes.map((c) => c.id));
  const categoriesConnues = new Set(s.categories.map((c) => c.id));
  const avertissements = [];
  let orphelines = 0;
  for (let i = 0; i < s.operations.length; i++) {
    const o = s.operations[i];
    if (!dateValide(o.date)) return { ok: false, erreur: erreurObjet("Opération", i, "date") };
    if (!estCentimes(o.montant)) return { ok: false, erreur: erreurObjet("Opération", i, "montant") };
    if (!estTexte(o.compte) || !estTexte(o.categorie)) return { ok: false, erreur: erreurObjet("Opération", i, "compte / catégorie") };
    if (o.lien_virement != null && !estTexte(o.lien_virement)) return { ok: false, erreur: erreurObjet("Opération", i, "lien de virement") };
    if (!comptesConnus.has(o.compte) || !categoriesConnues.has(o.categorie)) orphelines += 1;
  }
  if (orphelines) avertissements.push(`${orphelines} opération(s) pointent vers un compte ou une catégorie inconnus.`);
  const incomplets = virementsIncomplets(s.operations).length;
  if (incomplets) avertissements.push(`${incomplets} virement(s) incomplet(s) : une seule des deux opérations existe. Touchez-les dans la liste pour les supprimer.`);
  return { ok: true, avertissements }; // v1.04 — les réglages sont vus par verifierSauvegarde (un fichier de duo n'en a pas)
}

/** Les virements entre mes comptes qui ne sont PAS faits de 2 opérations actives de montants opposés.
 *  Ça ne peut venir que d'un fichier abîmé ou d'une future fusion ; l'appli propose alors de les supprimer. */
export function virementsIncomplets(operations) {
  const parLien = new Map();
  for (const o of operations) {
    if (o.supprime || !o.lien_virement) continue;
    const g = parLien.get(o.lien_virement) || [];
    g.push(o);
    parLien.set(o.lien_virement, g);
  }
  return [...parLien.entries()].filter(([, g]) => g.length !== 2 || g[0].montant + g[1].montant !== 0).map(([lien]) => lien);
}

/** Version anonymisée pour l'envoyer à Claude : libellés, tiers, notes et noms de comptes remplacés.
 *  Montants, dates et catégories gardés. Deux libellés identiques restent identiques (utile pour repérer un doublon). */
export function anonymiser(sauvegarde) {
  const s = cloner(sauvegarde);
  s.anonyme = true;
  s.appareil = "anonyme";
  const remplacer = (prefixe) => {
    const vus = new Map();
    return (v) => {
      if (!v) return "";
      if (!vus.has(v)) vus.set(v, `${prefixe} ${vus.size + 1}`);
      return vus.get(v);
    };
  };
  const libelle = remplacer("Libellé");
  const tiers = remplacer("Tiers");
  s.operations = s.operations.map((o) => ({ ...o, libelle: libelle(o.libelle), tiers: tiers(o.tiers), note: o.note ? "(note)" : "" }));
  s.comptes = s.comptes.map((c, i) => ({ ...c, nom: `Compte ${i + 1}` }));
  for (const t of ["recurrences", "regles"]) {
    s[t] = s[t].map((x) => {
      const y = { ...x };
      for (const k of ["libelle", "tiers", "note", "motif"]) if (estTexte(y[k]) && y[k]) y[k] = "(masqué)";
      return y;
    });
  }
  return s;
}

/* =====================================================================
   v1.04 — 👥 DUO : deux personnes (ou plusieurs appareils) qui tiennent les MÊMES comptes.
   Pas de serveur : chacun envoie un « fichier de duo » à l'autre (WhatsApp, mail…), qui le FUSIONNE dans ses données.
   Remplace la fonction de fusion préparée en v1.00 (jamais branchée), avec une règle qui donne le même résultat partout.
   ===================================================================== */

export const FORMAT_DUO = "ma-compta-duo"; // v1.04 — signature d'un fichier de duo (≠ une sauvegarde)
const TABLES_SIGNEES = ["comptes", "operations"]; // v1.04 — celles dont l'appli montre l'auteur
const CHAMPS_ECRITURE = new Set(["cree_par", "cree_le", "modifie_par", "modifie_le"]); // v1.04 — qui / quand, pas ce que l'objet dit

/** v1.04 — Le JSON d'un objet, clés triées (et champs « undefined » ignorés) : deux objets identiques donnent toujours
 *  le même texte, quel que soit l'ordre de leurs champs. Sert d'arbitre fixe en cas d'égalité parfaite. */
function jsonCanonique(x, sauf = null) {
  if (Array.isArray(x)) return `[${x.map((v) => jsonCanonique(v)).join(",")}]`;
  if (x && typeof x === "object") {
    const cles = Object.keys(x)
      .filter((k) => x[k] !== undefined && !(sauf && sauf.has(k)))
      .sort();
    return `{${cles.map((k) => `${JSON.stringify(k)}:${jsonCanonique(x[k])}`).join(",")}}`;
  }
  return JSON.stringify(x) ?? "null";
}

/** v1.04 — Même contenu (en laissant de côté qui l'a écrit et quand) : une telle différence ne se montre pas. */
function memeContenu(a, b) {
  return jsonCanonique(a, CHAMPS_ECRITURE) === jsonCanonique(b, CHAMPS_ECRITURE);
}

/** v1.04 — Des deux versions d'un même objet, celle qui reste. La MÊME règle sur chaque appareil et dans les deux sens :
 *  tout le monde finit avec les mêmes données, même si les fichiers arrivent dans le désordre ou deux fois.
 *  1. la plus récemment modifiée ; 2. à égalité, celle qui connaît son auteur ; 3. sinon, un ordre fixe (le texte du JSON). */
export function versionGagnante(a, b) {
  const ta = Date.parse(a.modifie_le);
  const tb = Date.parse(b.modifie_le);
  if (ta !== tb) return tb > ta ? b : a;
  if (Boolean(a.cree_par) !== Boolean(b.cree_par)) return b.cree_par ? b : a;
  return jsonCanonique(b) > jsonCanonique(a) ? b : a;
}

/** v1.04 — Un virement = 2 opérations : pour les compter comme UNE ligne (celle qu'on voit), on ne compte que le départ. */
const compteDansLeBilan = (o) => !o.lien_virement || o.montant < 0;

/** v1.04 — Fusion d'un fichier de duo reçu (`recu`) dans les données de l'appareil (`local`).
 *  → { donnees, ecrire, bilan } — `ecrire` : seulement les objets à (ré)écrire dans la base ; `bilan` : ce qui change, à montrer.
 *  Pour chaque objet (même id) : versionGagnante. Une suppression est une modification comme une autre : elle suit.
 *  options.signerAnciens (id d'appareil) : 1er échange. Mes comptes et opérations sans auteur (notés avant la v1.04)
 *    deviennent les miens, SANS changer leur date de modification (ce n'est pas une modification).
 *  options.maintenant (+ appareilId) : un compte ou une catégorie supprimés d'un côté mais encore utilisés par une opération
 *    sont rétablis (une opération ne doit jamais compter sur un compte disparu). */
export function fusionnerDuo(local, recu, { signerAnciens = null, maintenant = null, appareilId = null } = {}) {
  const bilan = { operations: { nouvelles: 0, modifiees: 0, supprimees: 0 }, comptes: { nouveaux: 0, modifies: 0 }, autres: 0, retablis: 0, chezLuiManquants: 0 };
  const donnees = {};
  const aEcrire = {};
  const recus = {};
  for (const t of TABLES) {
    const parId = new Map();
    aEcrire[t] = new Map();
    for (const x of local[t] || []) {
      let y = x;
      if (signerAnciens && TABLES_SIGNEES.includes(t) && !x.cree_par) {
        y = { ...x, cree_par: signerAnciens };
        aEcrire[t].set(y.id, y);
      }
      parId.set(y.id, y);
    }
    recus[t] = new Map((recu[t] || []).map((x) => [x.id, x]));
    for (const x of recus[t].values()) {
      const y = parId.get(x.id);
      if (!y) {
        parId.set(x.id, x);
        aEcrire[t].set(x.id, x);
        if (!x.supprime) compterNouveau(bilan, t, x);
      } else if (versionGagnante(y, x) === x && jsonCanonique(x) !== jsonCanonique(y)) {
        parId.set(x.id, x);
        aEcrire[t].set(x.id, x);
        if (!memeContenu(x, y)) compterChangement(bilan, t, y, x);
      }
    }
    donnees[t] = [...parId.values()];
  }
  if (maintenant) {
    const actives = donnees.operations.filter((o) => !o.supprime);
    for (const [t, champ] of [
      ["comptes", "compte"],
      ["categories", "categorie"],
    ]) {
      const utilises = new Set(actives.map((o) => o[champ]));
      donnees[t] = donnees[t].map((x) => {
        if (!x.supprime || !utilises.has(x.id)) return x;
        const y = { ...x, supprime: false, modifie_le: maintenant, ...(appareilId ? { modifie_par: appareilId } : {}) };
        aEcrire[t].set(y.id, y);
        bilan.retablis += 1;
        return y;
      });
    }
  }
  // Ce que l'autre n'a pas encore (ou a dans une version plus ancienne) : il faudra le lui envoyer.
  for (const t of TABLES) {
    for (const y of donnees[t]) {
      const x = recus[t].get(y.id);
      const manque = x ? versionGagnante(x, y) === y && jsonCanonique(x) !== jsonCanonique(y) : !y.supprime;
      if (manque) bilan.chezLuiManquants += 1;
    }
  }
  const ecrire = {};
  for (const t of TABLES) if (aEcrire[t].size) ecrire[t] = [...aEcrire[t].values()];
  return { donnees, ecrire, bilan };
}

function compterNouveau(bilan, t, x) {
  if (x.modifie_le === DATE_DEFAUT) return; // une catégorie par défaut jamais touchée : rien de neuf à montrer (un appareil neuf la reçoit sans bruit)
  if (t === "operations") {
    if (compteDansLeBilan(x)) bilan.operations.nouvelles += 1;
  } else if (t === "comptes") bilan.comptes.nouveaux += 1;
  else bilan.autres += 1;
}

function compterChangement(bilan, t, avant, apres) {
  if (t === "operations") {
    if (!compteDansLeBilan(apres)) return;
    if (apres.supprime && !avant.supprime) bilan.operations.supprimees += 1;
    else if (!apres.supprime && avant.supprime) bilan.operations.nouvelles += 1; // elle réapparaît
    else if (!apres.supprime) bilan.operations.modifiees += 1;
  } else if (t === "comptes") {
    if (!apres.supprime && avant.supprime) bilan.comptes.nouveaux += 1;
    else bilan.comptes.modifies += 1;
  } else bilan.autres += 1;
}

/** v1.04 — Le bilan d'une fusion, en mots : ["3 nouvelles opérations", "1 opération modifiée"…] ; [] s'il n'y a rien de nouveau. */
export function resumeBilan(b) {
  const r = [];
  const ajouter = (n, un, plusieurs) => {
    if (n) r.push(`${n} ${n > 1 ? plusieurs : un}`);
  };
  ajouter(b.operations.nouvelles, "nouvelle opération", "nouvelles opérations");
  ajouter(b.operations.modifiees, "opération modifiée", "opérations modifiées");
  ajouter(b.operations.supprimees, "opération supprimée", "opérations supprimées");
  ajouter(b.comptes.nouveaux, "nouveau compte", "nouveaux comptes");
  ajouter(b.comptes.modifies, "compte modifié", "comptes modifiés");
  ajouter(b.autres, "autre changement (catégories…)", "autres changements (catégories…)");
  ajouter(b.retablis, "compte ou catégorie rétabli (encore utilisé)", "comptes ou catégories rétablis (encore utilisés)");
  return r;
}

/** v1.04 — Une écriture faite sur CET appareil : on note qui l'a faite, et qui a créé l'objet s'il est nouveau. */
export function signer(objet, appareilId, nouveau) {
  if (!appareilId) return objet;
  return { ...objet, modifie_par: appareilId, ...(nouveau && !objet.cree_par ? { cree_par: appareilId } : {}) };
}

/** v1.04 — Les appareils d'un duo, nettoyés : { [appareil_id]: { prenom, appareil, vu_le } }. Une entrée abîmée est ignorée. */
function membresValides(m) {
  const r = {};
  if (!m || typeof m !== "object" || Array.isArray(m)) return r;
  for (const [id, x] of Object.entries(m)) {
    if (!id || !x || typeof x !== "object") continue;
    r[id] = { prenom: normaliserPrenom(x.prenom), appareil: estTexte(x.appareil) ? x.appareil.slice(0, 40) : "", vu_le: estHorodatage(x.vu_le) ? x.vu_le : null };
  }
  return r;
}

/** v1.04 — Réunit des listes de membres : pour chaque appareil, l'information la plus récente (vu_le). */
export function fusionnerMembres(...listes) {
  const r = {};
  for (const liste of listes) {
    for (const [id, m] of Object.entries(membresValides(liste))) {
      const a = r[id];
      if (!a || (m.vu_le && (!a.vu_le || Date.parse(m.vu_le) > Date.parse(a.vu_le)))) r[id] = m;
    }
  }
  return r;
}

/** v1.04 — Le prénom à montrer à côté d'une opération (ou d'un compte) notée par QUELQU'UN D'AUTRE du duo.
 *  "" si c'est moi (cet appareil, ou un autre de mes appareils : même prénom), ou si l'auteur est inconnu. */
export function auteurAffiche(objet, { membres = {}, moi = null, monPrenom = "" } = {}) {
  const id = objet?.cree_par;
  if (!id || id === moi) return "";
  const prenom = normaliserPrenom(membres?.[id]?.prenom);
  if (!prenom) return "";
  return normaliser(prenom) === normaliser(monPrenom) ? "" : prenom;
}

/** v1.04 — Le fichier de duo : TOUTES les données partagées (suppressions comprises, pour qu'elles suivent),
 *  sans les réglages (propres à chaque appareil), avec le duo, l'appareil qui l'envoie et les membres connus. */
export function construireFichierDuo(donnees, { duo, de, versionAppli, maintenant }) {
  const expediteur = { appareil_id: de.appareil_id, prenom: normaliserPrenom(de.prenom), appareil: estTexte(de.appareil) ? de.appareil.slice(0, 40) : "" };
  const f = {
    format: FORMAT_DUO,
    schema: SCHEMA,
    version_appli: versionAppli,
    cree_le: maintenant,
    duo: { id: duo.id, cree_le: duo.cree_le ?? null },
    de: expediteur,
    membres: fusionnerMembres(duo.membres, { [expediteur.appareil_id]: { prenom: expediteur.prenom, appareil: expediteur.appareil, vu_le: maintenant } }),
  };
  for (const t of TABLES) f[t] = cloner(donnees[t] || []);
  return f;
}

/** v1.04 — Nom du fichier de duo : ma-compta_duo-rocco_2026-11-30.json (le prénom aide celui qui le reçoit). */
export function nomFichierDuo(prenom, aujourdhui) {
  const p = normaliser(prenom).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return nomFichier(p ? `duo-${p}` : "duo", aujourdhui, "json");
}

/** v1.04 — Vérifie un fichier de duo reçu (et le convertit s'il vient d'un format plus ancien).
 *  → { ok: true, fichier, avertissements } ou { ok: false, erreur } (message clair, en français). */
export function verifierFichierDuo(obj) {
  const etranger = { ok: false, erreur: "Ce fichier n'est pas un fichier de duo de Ma Compta Perso (ou il est abîmé)." };
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return etranger;
  if (obj.format === FORMAT_SAUVEGARDE) {
    return { ok: false, erreur: "C'est une sauvegarde, pas un fichier de duo. Pour la remettre sur cet appareil, passez par ⚙️ Réglages → « Restaurer une sauvegarde »." };
  }
  if (obj.format !== FORMAT_DUO) return etranger;
  if (!Number.isInteger(obj.schema) || obj.schema < 2) return { ok: false, erreur: "Fichier de duo abîmé : n° de format absent." };
  if (obj.schema > SCHEMA) {
    return { ok: false, erreur: `Ce fichier vient d'une version plus récente de l'appli (format n°${obj.schema}). Mettez d'abord l'appli à jour, puis recommencez.` };
  }
  if (!obj.duo || !estTexte(obj.duo.id) || !obj.duo.id) return { ok: false, erreur: "Fichier de duo abîmé : identifiant du duo absent." };
  if (!obj.de || !estTexte(obj.de.appareil_id) || !obj.de.appareil_id) return { ok: false, erreur: "Fichier de duo abîmé : appareil d'origine absent." };
  if (!estHorodatage(obj.cree_le)) return { ok: false, erreur: "Fichier de duo abîmé : date du fichier absente." };
  let s;
  try {
    s = migrer(obj);
  } catch (e) {
    return { ok: false, erreur: "Impossible de lire ce fichier de duo : " + e.message };
  }
  const v = verifierTables(s);
  if (!v.ok) return v;
  s.de = { appareil_id: s.de.appareil_id, prenom: normaliserPrenom(s.de.prenom), appareil: estTexte(s.de.appareil) ? s.de.appareil.slice(0, 40) : "" };
  s.membres = membresValides(s.membres);
  return { ok: true, fichier: s, avertissements: v.avertissements };
}

/* =====================================================================
   v1.01 — PARTAGER L'APPLI : le message que chacun envoie à un proche.
   Le texte est fixé par l'éditeur (Rocco) ; seul le prénom change d'un appareil à l'autre,
   pour que personne ne partage « au nom de Rocco » sans être Rocco.
   ===================================================================== */

export const MAX_PRENOM = 30; // v1.01 — un prénom, pas un roman : le message reste lisible

/** v1.01 — Le prénom tel qu'il signera le message : sans espaces en trop, 30 caractères au plus. */
export function normaliserPrenom(texte) {
  return String(texte ?? "")
    .replace(/[\s  ]+/g, " ")
    .trim()
    .slice(0, MAX_PRENOM)
    .trim();
}

/** v1.01 — Le message de partage. Avec un prénom : « Salut, c'est Rocco ! » ; sans : « Salut ! ». */
export function messagePartage(prenom, adresse) {
  const p = normaliserPrenom(prenom);
  return [
    `Salut${p ? `, c'est ${p}` : ""} ! Je te partage une petite appli pour suivre tes comptes : gratuite, sans pub, sans inscription.`,
    `👉 ${adresse}`,
    "",
    "Pour l'installer :",
    "• Android : ouvre le lien dans Chrome, menu ⋮ → « Installer l'application ».",
    "• iPhone : ouvre le lien dans Safari, bouton Partager → « Sur l'écran d'accueil ».",
    "• Ordinateur : ouvre le lien dans Chrome ou Edge, puis clique sur l'icône d'installation dans la barre d'adresse.", // v1.04 — aussi pour un PC (rien d'autre à installer)
    "",
    "Ensuite, ouvre-la depuis son icône et laisse-toi guider. Tu peux d'abord l'essayer avec des exemples.",
    "",
    "Important : tes chiffres restent uniquement sur ton appareil, personne d'autre ne les voit, même pas moi. Du coup, fais une sauvegarde de temps en temps (Réglages → Sauvegarde, vers ton Drive, ton mail ou une clé USB) : si ton appareil est perdu ou tombe en panne, c'est elle qui garde tes comptes.", // v1.04 — « appareil » : téléphone ou PC
  ].join("\n");
}

/* =====================================================================
   v1.02 — COPIE DE SÉCURITÉ AVANT UNE MISE À JOUR (🛟)
   Au 1er lancement d'une nouvelle version, l'état laissé par l'ancienne est mis de côté :
   même un bug que les tests n'auraient pas vu ne pourrait pas faire perdre de données.
   ===================================================================== */

/** v1.02 — « 1.02 » → [1, 2] ; null si ce n'est pas un n° de version lisible. */
export function lireVersion(v) {
  const m = /^(\d+)\.(\d+)/.exec(String(v ?? ""));
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** v1.02 — Faut-il une copie de sécurité au 1er lancement de la version `versionActuelle` ?
 *  Oui quand les données ont été laissées par une AUTRE version, plus ancienne (ou inconnue).
 *  Non : sans données ; avec les données d'exemple (inventées : une copie d'elles pourrait remplacer celle
 *  de vrais chiffres) ; ou si une version plus RÉCENTE les a déjà ouvertes (un vieil onglet resté ouvert
 *  ne doit pas écraser la copie faite par la vraie mise à jour). */
export function copieAvantMiseAJourNecessaire(meta, versionActuelle) {
  if (!meta || typeof meta !== "object" || meta.exemple) return false;
  const avant = meta.version_appli;
  if (avant === versionActuelle) return false;
  const a = lireVersion(avant);
  const b = lireVersion(versionActuelle);
  if (a && b && (a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]))) return false;
  return true;
}

/* =====================================================================
   v1.02 — DONNER SON AVIS : le message que l'appli PRÉPARE (la personne l'envoie elle-même).
   Jamais un compte ni un montant dedans : ce que la personne a écrit, sa note éventuelle, la version,
   et, pour un problème seulement, le type d'appareil (de quoi reproduire le problème). Tout est visible dans l'aperçu.
   ===================================================================== */

export const TYPES_AVIS = Object.freeze([
  Object.freeze({ id: "idee", icone: "💡", nom: "Une idée", titre: "Une idée pour Ma Compta Perso", sujet: "idée" }),
  Object.freeze({ id: "probleme", icone: "🐞", nom: "Un problème", titre: "Un problème dans Ma Compta Perso", sujet: "problème" }),
  Object.freeze({ id: "avis", icone: "👍", nom: "Un avis", titre: "Mon avis sur Ma Compta Perso", sujet: "avis" }),
]);

export const MAX_AVIS = 1000; // v1.02 — un message, pas un roman : il tient dans un lien « mailto », quelle que soit la messagerie

/** v1.02 — « ★★★★☆ » pour une note de 4 sur 5 ; "" sans note (ou une note impossible). */
export function etoilesNote(note) {
  if (!Number.isInteger(note) || note < 1 || note > 5) return "";
  return "★".repeat(note) + "☆".repeat(5 - note);
}

/** v1.02 — Système et navigateur, lus dans l'« user agent » du navigateur. Ex. « Android · Chrome 131 ». */
export function decrireAppareil(ua) {
  const u = String(ua ?? "");
  const systeme = /Android/.test(u)
    ? "Android"
    : /iPhone|iPod/.test(u)
      ? "iPhone"
      : /iPad/.test(u)
        ? "iPad"
        : /Windows/.test(u)
          ? "Windows"
          : /CrOS/.test(u)
            ? "ChromeOS"
            : /Macintosh|Mac OS X/.test(u)
              ? "Mac"
              : /Linux/.test(u)
                ? "Linux"
                : "système inconnu";
  // L'ordre compte : Edge, Samsung Internet et Opera se présentent AUSSI comme « Chrome ».
  const navigateurs = [
    [/EdgA?\/(\d+)/, "Edge"],
    [/EdgiOS\/(\d+)/, "Edge"],
    [/SamsungBrowser\/(\d+)/, "Samsung Internet"],
    [/OPR\/(\d+)/, "Opera"],
    [/FxiOS\/(\d+)/, "Firefox"],
    [/Firefox\/(\d+)/, "Firefox"],
    [/CriOS\/(\d+)/, "Chrome"],
    [/Chrome\/(\d+)/, "Chrome"],
    [/Version\/(\d+)[\d.]* (?:Mobile\/\S+ )?Safari\//, "Safari"],
  ];
  for (const [motif, nom] of navigateurs) {
    const m = motif.exec(u);
    if (m) return `${systeme} · ${nom} ${m[1]}`;
  }
  return `${systeme} · navigateur inconnu`;
}

/** v1.02 — La ligne d'infos techniques jointe à un problème. Rien de personnel : pas de compte, pas de montant. */
export function infosAppareil({ ua, largeur, hauteur, installee, taille, theme }) {
  const themes = { auto: "auto", clair: "clair", sombre: "sombre" };
  return [
    decrireAppareil(ua),
    installee ? "appli installée" : "dans le navigateur",
    `écran ${Math.round(Number(largeur) || 0)} × ${Math.round(Number(hauteur) || 0)}`,
    `texte ${Math.round(Number(taille) || 100)} %`,
    `thème ${themes[theme] ?? "auto"}`,
  ].join(" · ");
}

/** v1.02 — Le message d'avis : { sujet, corps }. La note ne compte que pour « Un avis » ; `infos` que pour « Un problème ». */
export function messageAvis({ type, note = 0, texte = "", version, infos = "" }) {
  const t = TYPES_AVIS.find((x) => x.id === type) ?? TYPES_AVIS[0];
  const etoiles = t.id === "avis" ? etoilesNote(note) : "";
  const message = String(texte ?? "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .slice(0, MAX_AVIS);
  const lignes = [`${t.icone} ${t.titre}`, ""];
  if (etoiles) lignes.push(`Ma note : ${etoiles} (${note}/5)`, "");
  if (message) lignes.push(message, "");
  lignes.push("—", t.id === "probleme" && infos ? `Version ${version} · ${infos}` : `Version ${version}`);
  return { sujet: `Ma Compta Perso – ${t.sujet}${etoiles ? ` ${etoiles}` : ""} (v${version})`, corps: lignes.join("\n") };
}

/** v1.02 — Le lien « mailto: » qui ouvre la messagerie avec le message déjà écrit.
 *  Retours à la ligne en %0D%0A (la règle des liens mailto, RFC 6068) ; tout le reste est encodé. */
export function lienMail(adresse, sujet, corps) {
  const encoder = (s) => encodeURIComponent(String(s ?? "").replace(/\r?\n/g, "\r\n"));
  return `mailto:${adresse}?subject=${encoder(sujet)}&body=${encoder(corps)}`;
}

/* =====================================================================
   DONNÉES D'EXEMPLE (« ▶ Essayer avec des exemples ») — le même générateur sert aux tests.
   Tirage pseudo-aléatoire « à graine » : mêmes paramètres → mêmes données, toujours.
   ===================================================================== */

function aleatoire(graine) {
  let x = graine >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = x;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Comptes + opérations inventés, des 3 derniers mois jusqu'à aujourd'hui (+ une opération à venir). */
export function genererExemples({ aujourdhui, maintenant, nouvelId, graine = 2026 }) {
  const alea = aleatoire(graine);
  const entre = (min, max) => min + Math.floor(alea() * (max - min + 1)); // centimes entiers
  const t = lireDate(aujourdhui);
  const d = decalerMois(t.a, t.m, -2);
  const depart = ecrireDate(d.a, d.m, 1);
  const base = { couleur: null, archive: false, cree_le: maintenant, modifie_le: maintenant, supprime: false };
  const courant = { ...base, id: nouvelId(), nom: "Compte courant", type: "courant", solde_depart: 185000, date_depart: depart, icone: "🏦", ordre: 0 };
  const livret = { ...base, id: nouvelId(), nom: "Livret A", type: "livret", solde_depart: 320000, date_depart: depart, icone: "🐷", ordre: 1 };
  const ops = [];
  const op = (date, montant, categorie, libelle, moyen) =>
    ops.push({
      id: nouvelId(),
      date,
      montant,
      compte: courant.id,
      categorie,
      libelle,
      tiers: "",
      moyen,
      note: "",
      pointe: false,
      recurrence_id: null,
      lien_virement: null,
      cree_le: maintenant,
      modifie_le: maintenant,
      supprime: false,
    });
  for (let jour = depart; jour <= aujourdhui; jour = ajouterJours(jour, 1)) {
    const j = lireDate(jour).j;
    if (j === 1) op(jour, 215000, "def-salaire", "Salaire", "virement");
    if (j === 5) op(jour, -65000, "def-logement", "Loyer", "prelevement");
    if (j === 8) op(jour, -entre(6500, 9800), "def-energie", "Électricité", "prelevement");
    if (j === 10) op(jour, -2999, "def-telephone", "Box internet", "prelevement");
    if (j === 12) op(jour, -1349, "def-abonnements", "Abonnement vidéo", "cb");
    if (j === 15) ops.push(...construireVirement({ ids: [nouvelId(), nouvelId()], lien: nouvelId(), de: courant.id, vers: livret.id, montant: 10000, date: jour, libelle: "Épargne du mois", maintenant }));
    if (j === 20) op(jour, -4200, "def-sante", "Mutuelle", "prelevement");
    if (alea() < 0.3) op(jour, -entre(1800, 9500), "def-courses", alea() < 0.7 ? "Supermarché" : "Marché", "cb");
    if (alea() < 0.15) op(jour, -entre(250, 900), "def-courses", "Boulangerie", "especes");
    if (alea() < 0.1) op(jour, -entre(4500, 7000), "def-transport", "Carburant", "cb");
    if (alea() < 0.12) op(jour, -entre(1200, 3800), "def-restaurants", "Restaurant", "cb");
    if (alea() < 0.04) op(jour, -entre(800, 3500), "def-sante", "Pharmacie", "cb");
    if (alea() < 0.05) op(jour, -entre(950, 2500), "def-loisirs", "Cinéma, sortie", "cb");
    if (alea() < 0.03) op(jour, -entre(1500, 6000), "def-habillement", "Vêtements", "cb");
  }
  op(ajouterJours(aujourdhui, 4), -5620, "def-transport", "Assurance auto", "prelevement"); // une opération « à venir »
  return { comptes: [courant, livret], operations: ops };
}
