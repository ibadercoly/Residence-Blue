# Météo publique de l'écran de connexion (`GET /api/meteo/publique`)

## 1. Source retenue et conformité commerciale

- **Source active** : **MET Norway — Locationforecast 2.0 (`compact`)** (`https://api.met.no/weatherapi/locationforecast/2.0/compact`).
- **Justification (usage commercial d'un hôtel)** :
  - L'offre gratuite Open-Meteo (`api.open-meteo.com`, licence *CC BY 4.0*) est **limitée aux usages non commerciaux** et ne couvre pas un logiciel interne d'exploitation hôtelière sans licence payante ou auto-hébergement *AGPLv3*.
  - Après validation utilisateur, la source active a été basculée vers **MET Norway (`api.met.no`)**, distribuée sous licences **CC BY 4.0** et **NLOD 2.0**, qui **autorisent gratuitement l'usage commercial sans clé API**.
- **Respect des conditions MET Norway** :
  - En-tête HTTP `User-Agent` identifiant l'application envoyé sur chaque requête serveur (`ResidenceBluePMS/1.0 (+https://residenceblue.sn; contact@residenceblue.sn)`, surchargeable via `METEO_USER_AGENT`).
  - Cache mémoire serveur de **30 minutes** évitant toute sollicitation excessive des serveurs amont.
  - Mention d'attribution discrète « Données MET Norway » affichée avec le widget météo sur l'écran de connexion (aucune utilisation de la marque « Yr »).

---

## 2. Localisation cible, cache et résilience

- **Établissement** : Résidence Blue, Thiès (Grand Standing, Sénégal).
- **Coordonnées documentées** : `lat=14.79`, `lon=-16.93` (`14,79 N`, `16,93 O`). Constantes par défaut côté serveur (`THIES_LATITUDE = 14.79`, `THIES_LONGITUDE = -16.93`), surchargeables par `METEO_LATITUDE`, `METEO_LONGITUDE`, `METEO_API_URL`.
- **Cloisonnement réseau** : Le navigateur appelle **uniquement** `GET /api/meteo/publique` sur l'API de l'application ; aucun appel direct vers un domaine externe.
- **Politique de cache et d'erreurs** :
  - Cache mémoire frais : **30 minutes** (`1 800 000 ms`).
  - Délai maximal d'interrogation amont : **3 secondes** (`3 000 ms`).
  - Repli en cas d'erreur amont (réseau, timeout, statut HTTP non 200, réponse invalide) : conservation de la dernière réponse valide jusqu'à **3 heures** (`10 800 000 ms`).
  - Au-delà de 3 heures sans réponse valide (ou au premier démarrage hors ligne / en erreur) : la route renvoie **`204 No Content`** sans corps ni erreur côté interface.
  - Limitation de débit : **30 requêtes par minute et par adresse IP client** (`resolveClientIp`).
  - Champs strictement renvoyés (7 champs, aucune autre donnée) : `temperatureC` (entier), `weatherCode`, `isDay`, `minTempC` (entier), `maxTempC` (entier), `label` (français), `updatedAt`.
