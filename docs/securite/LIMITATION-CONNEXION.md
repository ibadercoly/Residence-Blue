# Diagnostic et correction — Limitation des tentatives de connexion (`fix/limitation-connexion`)

## 1. Diagnostic de la cause réelle

### Constat
Lorsqu'un utilisateur saisit 5 mots de passe erronés depuis le réseau de l'hôtel (même adresse IP publique / Wi-Fi partagée par tout le personnel), son compte est bloqué **et tous les autres employés connectés depuis le même Wi-Fi sont également bloqués** pendant 15 minutes avec le message :
`Trop de tentatives de connexion. Veuillez patienter avant de réessayer.` (HTTP `429`).

### Preuves dans le code (fichiers et lignes exactes)

1. **Compteur global par adresse IP en mémoire et clé trop large (`apps/api/src/auth/auth.service.ts`)**
   - Lignes `77-84` : `MAX_ATTEMPTS = 5`, `ATTEMPT_WINDOW_MS = 15 * 60 * 1000`, `LOCK_DURATION_MS = 15 * 60 * 1000`, `GENERIC_LOCKED_MSG = 'Trop de tentatives de connexion. Veuillez patienter avant de réessayer.'`.
   - Lignes `88-89` : deux `Map` uniquement en RAM (`accountBuckets = new Map<string, ThrottleBucket>()` et `ipBuckets = new Map<string, ThrottleBucket>()`). Tout redémarrage de l'API efface ces compteurs.
   - Lignes `330-336` : `login()` bloque en HTTP `429` dès que **soit** `ipBuckets` pour `ipKey` **soit** `accountBuckets` pour `loginNormalized` est verrouillé.
   - Lignes `349-353` (compte inexistant/désactivé) et `382-386` (mauvais mot de passe) : chaque échec incrémente à la fois `accountBuckets` (`email`) **et** `ipBuckets` (`ip`) avec le même seuil strict de `5` échecs. Ainsi, 5 erreurs d'un seul agent bloquent `ipKey` pour tout l'hôtel (15 minutes).
   - Lignes `361-370` : la colonne `users.failed_logins` / `users.locked_until` verrouille aussi tout le compte en base dès 5 échecs (quelle que soit l'IP) pour 15 minutes, permettant à un attaquant externe qui connaît l'e-mail de bloquer durablement un compte de l'hôtel.
   - Ligne `403` : `clearThrottleForSuccess(loginNormalized, ipKey)` supprime carrément `ipBuckets.delete(ipKey)` (et `accountBuckets.delete(loginKey)`), ce qui remet à zéro l'IP globale lors d'une connexion réussie d'un autre utilisateur.

2. **Absence de garde globale `@nestjs/throttler` (`apps/api/src/app.module.ts`)**
   - Lignes `1-79` : aucun `ThrottlerModule` ni garde globale `@nestjs/throttler` n'est enregistré sur l'application ou sur la route `POST /api/auth/login`. Toute la limitation repose sur `AuthService.login()`.

3. **Lecture non sécurisée de `X-Forwarded-For` et `trust proxy` (`apps/api/src/main.ts`, `apps/api/src/auth/auth.controller.ts`, `apps/web/nginx.conf`)**
   - `apps/api/src/main.ts:27` : `expressApp.set('trust proxy', 1)` fait aveuglément confiance au premier saut, alors que le conteneur `api` expose le port `3000` et peut aussi recevoir des requêtes directes.
   - `apps/web/nginx.conf:46` : Nginx utilise `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`, qui **ajoute à droite** la véritable adresse TCP (`$remote_addr`) après les éventuels en-têtes envoyés par le navigateur.
   - `apps/api/src/auth/auth.controller.ts:30-35` (et `apps/api/src/administration/administration.controller.ts:30-35`) : `extractMeta()` / `extractIp()` lit `(req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim()` (**le premier élément à gauche**), sans vérifier si la connexion TCP provient d'un proxy de confiance. Un client peut donc envoyer `X-Forwarded-For: 1.2.3.4` pour contourner toute limite ou provoquer le blocage d'une autre IP.

---

## 2. Architecture cible et nouvelles règles (serveur)

1. **Extraction fiable de l'adresse IP client (`apps/api/src/auth/client-ip.util.ts`)**
   - Utilisation de la variable d'environnement `TRUSTED_PROXIES` (liste d'IP ou de CIDR séparés par des virgules ; **vide par défaut** = aucun proxy n'est cru par défaut, approche *fail-closed*).
   - En production derrière Nginx Docker, seuls les réseaux/IP configurés dans `TRUSTED_PROXIES` permettent de lire `X-Forwarded-For`.
   - Quand le pair TCP direct (`req.socket.remoteAddress`) appartient à `TRUSTED_PROXIES`, la chaîne `X-Forwarded-For` est parcourue **de droite à gauche** en ignorant les proxys de confiance pour extraire la première IP client valide (`net.isIP`). Si le pair TCP direct n'est pas dans `TRUSTED_PROXIES`, tout en-tête `X-Forwarded-For` envoyé par le client est strictement ignoré.
   - Configuration cohérente d'Express `trust proxy` dans `apps/api/src/main.ts` à partir de `TRUSTED_PROXIES` (`false` par défaut).

2. **Persistance en base PostgreSQL et purge 24 h (`login_attempt_buckets`)**
   - Nouvelle table `login_attempt_buckets` (`key` unique, `scope` `'PAIR'` | `'IP'`, `email`, `ip_address`, `failures`, `window_start`, `locked_until`, `updated_at`) avec droits PostgreSQL accordés au rôle `app_user` (`SELECT, INSERT, UPDATE, DELETE`) dans la migration Prisma sans perte de données.
   - Colonnes sur `users` : ajout nullable de `failed_logins_window_at` pour appliquer fidèlement la fenêtre glissante de 30 minutes du verrou de compte sans perdre aucune donnée existante.
   - Purge automatique des lignes `login_attempt_buckets` non modifiées depuis plus de 24 heures (`updated_at < now() - 24h`) exécutée périodiquement de manière sûre (sans bloquer la requête en cas de concurrence).

3. **Trois niveaux de limitation coordonnés (aucune énumération de comptes)**
   - **Niveau 1 — Couple `(adresse IP client, e-mail normalisé trim().toLowerCase())`** :
     - **5 échecs en 15 minutes** bloquent **uniquement ce couple** pendant **15 minutes** (HTTP `429`).
     - Un autre e-mail sur le même Wi-Fi / même IP n'est pas affecté.
     - Les e-mails inexistants ou désactivés sont comptés et bloqués de façon strictement identique.
   - **Niveau 2 — Verrou du compte en base (`users.failed_logins` / `users.locked_until`)** :
     - Seuil relevé à **10 échecs, toutes adresses IP confondues, en 30 minutes**, pour un **blocage court de 5 minutes** qui se lève automatiquement à expiration (empêche un tiers externe de paralyser durablement le compte de la directrice).
   - **Niveau 3 — Plafond global par adresse IP seule (`scope = 'IP'`)** :
     - **30 échecs en 15 minutes**, tous e-mails confondus : n'affecte jamais un hôtel de 12 chambres en usage normal, mais bloque un attaquant effectuant du *password spraying* multi-comptes depuis une même IP pendant 15 minutes.
   - **Succès de connexion** : remet à zéro **uniquement** le compteur du couple `(ip, email)` et le verrou/compteur du compte `User` connecté ; les compteurs des autres couples sur la même IP restent intacts.

4. **Messages clairs en français et journalisation d'audit (`AuditLog`)**
   - Identiques que l'adresse e-mail existe ou non :
     - Échecs 1 et 2 : `Identifiants incorrects.` (`401`).
     - Après 3 échecs (3e échec) : `Attention : il vous reste 2 essais.` (`401`).
     - 4e échec : `Attention : il vous reste 1 essai.` (`401`).
     - Au blocage (5e échec du couple, 10e du compte ou 30e de l'IP) et tant que le verrou est actif : HTTP `429`, message `Trop d'essais. Réessayez à HH:MM.` (heure exacte de fin de blocage formatée en fuseau `Africa/Dakar`).
   - Chaque événement de blocage (`LOGIN_LOCKED`) écrit dans `AuditLog` (cible e-mail / utilisateur, IP, portée du verrou, heure de levée ; **jamais le mot de passe**).

5. **Déblocage manuel par la Direction (`POST /api/administration/comptes/:id/debloquer`)**
   - Route protégée par `@Acces({ directorOnly: true })` (HTTP `403` pour tout autre rôle).
   - Interdite sur le compte directeur protégé (`isProtectedDirector`, qui relève de la procédure d'urgence dédiée).
   - Remet à zéro `users.failed_logins`, `users.locked_until`, `users.failed_logins_window_at` ainsi que tous les couples `PAIR` actifs liés à l'e-mail du compte, et enregistre `ADMIN_COMPTE_DEBLOQUE` dans `AuditLog`.
   - Exposition de `isLocked` et `lockedUntil` dans les comptes retournés à l'écran `/administration`, avec bouton « Débloquer » visible uniquement pour les comptes non-directeur actuellement bloqués.

---

## 3. Plan de fichiers à créer / modifier
- **Créés** :
  - `docs/securite/LIMITATION-CONNEXION.md` (diagnostic + architecture + résultats porte de sécurité)
  - `apps/api/prisma/migrations/20261207193000_login_attempt_buckets/migration.sql` (table `login_attempt_buckets`, colonne nullable `failed_logins_window_at`, droits `app_user` / `app_readonly`)
  - `apps/api/src/auth/client-ip.util.ts` et `apps/api/src/auth/client-ip.util.spec.ts`
  - `apps/web/e2e/limitation-connexion.spec.ts` (tests E2E Playwright bout en bout sans contournement)
- **Modifiés** :
  - `apps/api/prisma/schema.prisma`
  - `apps/api/src/main.ts`
  - `apps/api/src/auth/auth.controller.ts`
  - `apps/api/src/auth/auth.service.ts`
  - `apps/api/src/auth/auth.service.lockout.spec.ts`
  - `apps/api/src/administration/administration.controller.ts`
  - `apps/api/src/administration/administration.service.ts`
  - `apps/web/src/app/features/administration/administration.service.ts`
  - `apps/web/src/app/features/administration/administration-liste-comptes-page.component.ts`
  - `apps/api/test/limitation-connexion.e2e-spec.ts` (tests d'intégration et porte de sécurité sur base PostgreSQL séparée)

---

## 4. Résultats de la porte de sécurité et vérifications

- **Attaques et scénarios vérifiés** :
  - **IP partagée (Wi-Fi hôtel)** : 5 échecs d'un compte bloquent uniquement le couple `(IP, e-mail)` pendant 15 min (`HTTP 429` avec `Trop d'essais. Réessayez à HH:MM.`) sans affecter les autres comptes sur la même IP.
  - **Usurpation d'en-tête `X-Forwarded-For`** : sans `TRUSTED_PROXIES`, tout en-tête `X-Forwarded-For` ou `X-Real-IP` envoyé par un client est ignoré ; avec `TRUSTED_PROXIES` configuré, la chaîne est lue de droite à gauche en ignorant les adresses injectées à gauche par le navigateur.
  - **Énumération de comptes** : un e-mail inconnu et un e-mail existant avec mauvais mot de passe produisent exactement les mêmes réponses HTTP (`401 Identifiants incorrects.`, `Attention : il vous reste 2 essais.` au 3e échec, `il vous reste 1 essai.` au 4e, puis `429 Trop d'essais. Réessayez à HH:MM.` au 5e).
  - **Verrouillage multi-IP & anti-spraying** : 10 échecs multi-IP en 30 min déclenchent un verrou compte de 5 min auto-expirable ; 30 échecs multi-comptes sur une IP déclenchent le plafond IP au 30e essai (jamais avant).
  - **Persistance & purge 24 h** : compteurs persistés en base PostgreSQL (`login_attempt_buckets`) conservés après redémarrage de l'API, avec purge automatique des lignes de plus de 24 heures.
  - **Confidentialité & Audit** : `LOGIN_LOCKED` et `ADMIN_COMPTE_DEBLOQUE` journalisés dans `AuditLog` sans aucun mot de passe en clair.
  - **Déblocage Direction (`POST /api/administration/comptes/:id/debloquer`)** : réservé à la Direction (`403` pour tout autre rôle), refusé sur le compte directeur principal (`403`), lève à la fois le verrou compte et les couples `PAIR` de l'utilisateur.
- **Suites exécutées (vertes)** :
  - `npm run lint` (workspaces `shared`, `api`, `web`)
  - `npm run build` (`shared`, `api`, `web`)
  - `npm test` (unitaires : 57 suites / 347 tests passés dont `client-ip.util.spec.ts` et `auth.service.lockout.spec.ts`)
  - `npm run test:security --workspace=@residence-blue/api -- test/limitation-connexion.e2e-spec.ts test/securite-en-ligne.e2e-spec.ts test/base-securisee.e2e-spec.ts` (3 suites / 30 tests passés)
  - `npm run test:e2e --workspace=@residence-blue/web -- e2e/limitation-connexion.spec.ts` (test E2E Playwright bout en bout avec `AUTH_DISABLE_LOGIN_LOCKOUT=false`, plus `connexion.spec.ts`, `administration-liste-comptes.spec.ts` et `administration-comptes.spec.ts` verts)

