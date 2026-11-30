// sw.js — v1.00 — création : le « service worker ».
// Il garde l'appli en mémoire sur l'appareil pour qu'elle marche SANS réseau, et gère les mises à jour.
// ⚠️ Le n° de CACHE change à CHAQUE livraison (même si rien d'autre ne bouge ici) :
// c'est ce changement qui prévient le téléphone qu'une nouvelle version existe.

const CACHE = "ma-compta-v1.04"; // v1.04 — nouveau n° : c'est lui qui signale la nouvelle version aux téléphones
// v1.04 — 👥 Un fichier de duo reçu par « Partager → Ma Compta » (Android), gardé ici le temps que l'appli le lise.
// Nom qui ne commence PAS par « ma-compta- » : le ménage des anciennes versions (activate) ne doit pas l'effacer.
const RECEPTION = "reception-ma-compta";
const FICHIERS = [
  "./",
  "index.html",
  "style.css",
  "app.js",
  "calcul.js",
  "stockage.js",
  "manifest.webmanifest",
  "icones/icone-192.png",
  "icones/icone-512.png",
  "icones/icone-maskable-512.png",
  "icones/icone-180.png",
  "icones/raccourci-depense-96.png",
  "icones/raccourci-entree-96.png",
  "icones/qr-ma-compta.svg", // v1.01 — le QR code de l'écran « Partager l'appli », visible même hors ligne
];

self.addEventListener("install", (e) => {
  // PIÈGE 6 : « reload » = on contourne le cache HTTP (GitHub Pages garde ses fichiers jusqu'à 10 min).
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: "reload" })))));
  // Pas de skipWaiting() ici : la nouvelle version attend votre clic sur « Mettre à jour », jamais au milieu d'une saisie.
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      for (const nom of await caches.keys()) {
        if (nom !== CACHE && nom.startsWith("ma-compta-")) await caches.delete(nom); // l'ancienne version ne sert plus
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "MISE_A_JOUR") self.skipWaiting();
});

/** v1.04 — 👥 « Partager » → « Ma Compta » depuis WhatsApp, Drive, Fichiers… (Android, appli installée) : le système
 *  envoie le fichier ici (déclaré dans le manifeste, « share_target »). On le garde de côté, sur l'appareil, puis on ouvre
 *  l'appli, qui le lit et propose de l'ajouter. Rien ne part sur Internet. */
async function recevoirPartage(req) {
  try {
    const donnees = await req.formData();
    const fichier = donnees.get("fichier");
    if (fichier && typeof fichier.text === "function") {
      const boite = await caches.open(RECEPTION);
      const cle = new URL("reception-en-attente", self.registration.scope).href;
      await boite.put(cle, new Response(await fichier.text(), { headers: { "Content-Type": "text/plain; charset=utf-8" } }));
    }
  } catch {
    /* rien de lisible : l'appli dira qu'aucun fichier n'est arrivé */
  }
  return Response.redirect(new URL("./?reception=1", self.registration.scope).href, 303);
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url); // v1.04 — lue avant : la réception d'un fichier partagé est un envoi (POST), pas une lecture
  if (req.method === "POST" && url.origin === self.location.origin && url.pathname.endsWith("/recevoir")) { // v1.04
    e.respondWith(recevoirPartage(req)); // v1.04
    return;
  }
  if (req.method !== "GET") return;
  if (url.origin !== self.location.origin) return; // rien d'extérieur de toute façon (la page l'interdit)
  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      if (req.mode === "navigate") {
        // Ouvrir l'appli (même avec ?saisie=depense) : la page en cache, sans attendre le réseau.
        return (await cache.match("index.html")) || fetch(req);
      }
      return (await cache.match(req, { ignoreSearch: true })) || fetch(req);
    })()
  );
});
