# Tests de Ma Compta Perso

*(v1.00 — création. Ces tests servent à Claude avant chaque livraison ; ils ne contiennent aucune donnée réelle.)*

## 1. Le calcul (`calcul.js`), avec Node

```
node tests/test_calcul.mjs
```

Le fichier se relance tout seul dans 3 fuseaux horaires (Guadeloupe, Paris, UTC) : le calcul doit donner
exactement les mêmes résultats partout. Il vérifie : montants en centimes, pavé numérique, dates locales,
mois de budget (y compris paie le 31 → 30 / 28 / 29), soldes, virements, tri, recherche, catégories par
défaut, CSV pour Excel, sauvegarde, migration, anonymisation, fusion, données d'exemple.

## 2. L'appli entière, dans Chromium (Playwright)

```
python3 tests/test_appli.py [--captures DOSSIER] [--zip ma-compta_vX_YY.zip] [--seulement MOT]
```

Un petit serveur local sert l'appli, puis un vrai navigateur fait le parcours (et Chrome confirme lui-même
que l'appli est installable) : guide, saisie rapide,
annulation, modification, suppression, double toucher, virement, mode « bouton », date du jour à 21 h et
0 h 30 (Guadeloupe et Paris), hors ligne, mise à jour N → N+1 sans perte de données, sauvegarde →
restauration identique, refus des sauvegardes invalides, CSV, sauvegarde anonymisée, bouton « retour »,
raccourcis de l'icône, et chaque écran à 5 tailles (téléphones, PC à 125 %), en clair et en sombre,
à 100 % et 150 % de texte : aucun débordement, aucune erreur dans la console, aucun appel réseau extérieur.

v1.01 — Ajoutés : « Partager l'appli » (message signé du prénom, boutons Partager et Copier, prénom
gardé sur l'appareil mais absent des sauvegardes, QR code affiché même hors ligne), le bouton « Plus tard »
du bandeau de mise à jour (la nouvelle version s'installe quand on ferme puis rouvre l'appli), et la
vérification que chaque fichier de l'appli est bien gardé pour le hors ligne. Le QR code
(`icones/qr-ma-compta.svg`) a été vérifié à sa fabrication avec un vrai lecteur de QR code : il redonne
exactement https://ma-compta-perso.github.io/ .

v1.02 — Ajoutés : « 💬 Donner mon avis » (le message est préparé mais jamais envoyé par l'appli ; aucun compte
ni montant dedans ; le lien « mailto » porte exactement l'aperçu ; un message vide ne part pas ; le texte tapé
survit si l'écran est redessiné), « ☕ Soutenir l'appli » (adresse PayPal affichée et copiée, lien PayPal ouvert à
part), l'adresse de l'éditeur jamais écrite en clair dans les fichiers, et la copie de sécurité avant chaque mise à
jour (faite une seule fois au 1er lancement d'une nouvelle version ; jamais pour les exemples ni à cause d'un vieil
onglet ; retour en arrière réversible, même depuis le guide ; si le téléphone est plein, l'appli démarre quand même
et la copie est retentée). Chaque nouveau test a été vérifié : il ÉCHOUE si on remet le bug.

v1.03 — Ajoutés : les contrastes, mesurés dans le navigateur avec les couleurs qu'il calcule vraiment, en clair et
en sombre (automatiques ou choisis dans les Réglages) : 4,5:1 au moins pour un texte, 3:1 pour une forme à repérer
(étoile allumée, bord d'une zone de saisie, anneau de focus) ; et « Revenir à l'état d'avant la dernière
restauration » lancé depuis le guide, qui ne remet plus l'ancien n° de version. Chacun ÉCHOUE si on remet le défaut.

v1.04 — Ajoutés : 👥 le duo. Deux appareils (un téléphone, un PC) tiennent les mêmes comptes en s'envoyant un
fichier : création (prénom obligatoire ; envoi annulé = rien de créé), invitation, aperçu AVANT d'ajouter, fusion dans
les deux sens (une modification et une suppression suivent ; à la fin, les deux appareils ont exactement les mêmes
données), « qui a noté quoi » (prénom de l'autre sur ses opérations et ses comptes), refus clairs sans rien modifier
(son propre fichier, une sauvegarde, le fichier d'un autre duo, un fichier quelconque), recevoir deux fois le même
fichier sans effet, avertissement si on restaure une sauvegarde en duo, 🛟 retour à l'état d'avant la dernière
réception, quitter le duo sans rien effacer, « ↶ Annuler » qui garde l'auteur ; la réception par « Partager → Ma
Compta » (le service worker reçoit le fichier), aussi sur un appareil neuf encore au guide ; tout ou rien si
l'écriture échoue (téléphone plein) ; le passage des données de la v1.03 (format 1) au format 2 sans rien perdre
(copie « avant-migration » d'abord, puis copie d'avant la mise à jour, identifiant d'appareil), et les anciennes
opérations signées au 1er échange sans changer de date ; une vieille sauvegarde (format 1) restaurée ; les écrans du
duo à toutes les tailles (sombre, texte à 150 %) ; les textes pour PC (installation, message de partage).
Côté calcul (Node) : même résultat sur chaque appareil quel que soit l'ordre des fichiers (égalité parfaite comprise,
et avec 3 appareils), une catégorie renommée jamais écrasée par une nouvelle installation, bilan en mots (un virement
= une ligne), ce que l'autre n'a pas encore, compte ou catégorie supprimé mais encore utilisé rétabli, fichier de duo
vérifié. Chaque nouveau test a été vérifié : il ÉCHOUE si on remet le défaut (33 défauts essayés, 33 repérés).
Astuce : `--seulement =duo` lance un seul test (le nom exact après « = »).

v1.05 — Ajoutés : plus jamais d'écran sans issue. Des données déjà ouvertes par une version plus récente (mise à jour
faite dans une autre fenêtre, copie de l'appli restée en retard) : explication, bouton « 🔄 Mettre à jour l'appli » qui
répare les fichiers de l'appli sans jamais toucher aux données, écran qui reste en place (bouton retour, onglets) ; et
dès que la version plus récente est publiée, l'appli la trouve et l'installe d'elle-même. L'appli ouverte trois fois,
la mise à jour faite dans l'une (qui convertit les données) : les autres se rechargent d'elles-mêmes (tout de suite, ou
dès qu'on ferme la saisie en cours). Chaque nouveau test a été vérifié : il ÉCHOUE si on remet le défaut (8 sur 8).
Vérifié aussi, à part : un téléphone coincé (code de la v1.03 avec des données au format 2) en sort dès que la version
suivante est publiée, en fermant puis rouvrant l'appli.

v1.06 — Ajoutés : regarder ses opérations autrement qu'un mois à la fois. Dans 📋 Opérations et 📊 Stats : Mois,
Année (◀ ▶ d'année en année ; toucher le titre ramène à l'année en cours), Tout (de la 1re opération à aujourd'hui) et
Du … au (part de la période regardée ; une date à moitié tapée est ignorée ; si les dates se croisent, l'autre suit) ;
chaque façon de regarder garde sa place, et à minuit le mois et l'année « en cours » suivent. Les totaux suivent la
recherche et les filtres, avec les puces Toutes · Entrées · Sorties (sans les virements, comme les totaux) ; les
opérations datées d'avant le départ de leur compte sont signalées ; un repère par mois dans les longues listes.
🏠 Le solde se touche : solde de départ + opérations depuis = solde d'aujourd'hui, compte par compte ; l'écran d'un
compte montre le solde qu'on aurait AVANT d'enregistrer une autre date ou un autre solde de départ. Côté calcul (Node) :
une année = la somme de ses 12 mois, le détail du solde = le même solde que partout ailleurs. Le contrôle d'affichage
mesure maintenant la vraie largeur de l'écran (sur téléphone, Chrome élargissait la page et un débordement passait
inaperçu) et vérifie que rien ne sort de sa carte. Chaque nouveau test a été vérifié : il ÉCHOUE si on remet le défaut
(32 sur 32).

S'y ajoutent les tests issus de la relecture indépendante du code (chacun a été vérifié : il ÉCHOUE si on
remet le bug) : « ↶ Annuler » jamais sous le doigt par erreur, double toucher (jamais 2 comptes, jamais 2
retours arrière), sauvegarde d'exemple restaurée par erreur puis effacée (la copie de sécurité survit),
réglages abîmés dans une sauvegarde, copie de sécurité écrite en même temps que la restauration (tout ou
rien), appli ouverte dans 2 fenêtres à la fois, virement incomplet.

Ce que ces tests ne remplacent pas : l'essai sur le vrai téléphone (installation, clavier, partage de
fichiers), le vrai Chrome à 125 % et la vraie publication sur GitHub.
