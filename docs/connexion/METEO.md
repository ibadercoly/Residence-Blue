# Météo publique de l'écran de connexion (`GET /api/meteo/publique`)

## 1. Localisation cible et architecture réseau

- **Établissement** : Résidence Blue, Thiès (Grand Standing, Sénégal).
- **Coordonnées documentées** : `14.79` N, `-16.93` (`16.93 O`). Constantes par défaut côté serveur (`THIES_LATITUDE = 14.79`, `THIES_LONGITUDE = -16.93`), surchargeables par variables d'environnement (`METEO_LATITUDE`, `METEO_LONGITUDE`, `METEO_API_URL`) pour les tests.
- **Cloisonnement réseau** : Le navigateur appelle **uniquement** `GET /api/meteo/publique` sur l'API de l'application ; aucun appel direct vers un domaine externe depuis le client.
- **Politique de cache et de repli serveur** :
  - Cache mémoire frais : **30 minutes** (`1 800 000 ms`).
  - Délai maximal d'interrogation amont : **3 secondes** (`3 000 ms`).
  - Repli en cas d'erreur amont (réseau, timeout, statut HTTP non 200, réponse invalide) : conservation de la dernière réponse valide jusqu'à **3 heures** (`10 800 000 ms`).
  - Au-delà de 3 heures sans réponse valide (ou au premier démarrage hors ligne / en erreur) : la route renvoie **`204 No Content`** sans corps ni erreur côté interface.
  - Limitation de débit : **30 requêtes par minute et par adresse IP client** (`resolveClientIp`).
  - Champs strictement renvoyés (7 champs, aucune autre donnée) : `temperatureC` (entier), `weatherCode`, `isDay`, `minTempC` (entier), `maxTempC` (entier), `label` (français), `updatedAt`.

---

## 2. Vérification des conditions d'utilisation pour un usage commercial (hôtel)

### Source interrogée par défaut : Open-Meteo (`https://api.open-meteo.com/v1/forecast`)

- **Analyse des conditions d'utilisation Open-Meteo** :
  - L'API gratuite Open-Meteo (licence *CC BY 4.0*, sans clé API) est **strictement réservée aux usages non commerciaux** (usage personnel, recherche académique publique, éducation, sites non lucratifs sans activité commerciale).
  - Les entités commerciales et logiciels d'exploitation d'une entreprise (dont un hôtel) sont **exclus de l'offre gratuite** et doivent disposer d'une licence commerciale ou auto-héberger le serveur Open-Meteo.
  - **Conclusion** : les conditions de l'offre gratuite Open-Meteo **posent problème** pour un usage en production par un hôtel commercial.

### Alternatives conformes proposées (non activées silencieusement)

Conformément à la règle « ne pas implémenter d'alternative en silence », la source Open-Meteo paramétrée par défaut reste documentée pour l'environnement de développement/test, et deux options conformes pour la production commerciale de Résidence Blue sont proposées à votre validation :

1. **Option recommandée (gratuite, sans clé, usage commercial autorisé) — MET Norway (`api.met.no`, Locationforecast 2.0)** :
   - **Licence** : *Creative Commons Attribution 4.0 (CC BY 4.0)* + *Norwegian Licence for Open Government Data (NLOD 2.0)* — **usage commercial explicitement autorisé gratuitement**, sans clé API.
   - **Contraintes à respecter** :
     - Envoyer un en-tête HTTP `User-Agent` unique identifiant l'application et un contact (ex. `ResidenceBluePMS/1.0 contact@residenceblue.sn`).
     - Respecter la mise en cache (notre cache de 30 minutes évite toute surcharge).
     - Afficher une mention d'attribution (« Données MET Norway ») et ne pas utiliser la marque « Yr ».
   - Endpoint : `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=14.79&lon=-16.93`.

2. **Option payante ou auto-hébergée — Open-Meteo Commercial Plan ou Auto-hébergement AGPLv3** :
   - **Forfait commercial Open-Meteo** : souscription à un plan dédié (`customer-api.open-meteo.com` avec clé API, ~29 $/mois pour 1 M d'appels/mois).
   - **Auto-hébergement** : déploiement du serveur Open-Meteo open-source (*AGPLv3*) sur infrastructure propre.

En attente de votre arbitrage avant bascule éventuelle vers **MET Norway (`api.met.no`)** ou un forfait commercial Open-Meteo en production.
