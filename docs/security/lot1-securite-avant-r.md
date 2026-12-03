# Porte de sécurité — Lot 1 (Sécurité critique, droits et confidentialité)

Branche : `fix/lot1-securite-avant-r`
Référence : [avant-R.md](../avant-R.md) (Lot 1 et Décision 7 de la Direction)

## Vecteurs attaqués et résultats après correction

1. **BUG-004 — Changement de mot de passe sans mot de passe actuel (`POST /api/auth/change-initial-password` & `/change-password`)**
   - Attaque : compte actif (`mustChangePassword: false`) appelle `/api/auth/change-initial-password` sans mot de passe actuel, ou tente `/api/auth/change-password` sans `currentPassword` valide.
   - Correction : refus strict `403 Forbidden` sur `/change-initial-password` dès que `!user.mustChangePassword` ; ajout de la route dédiée `POST /api/auth/change-password` (`ChangePasswordDto` avec `currentPassword` obligatoire + vérification TOTP si 2FA active) et méthode front `AuthService.changePassword()`.
   - Résultat : `403` sur `/change-initial-password`, `400`/`401` sur `/change-password`.

2. **BUG-005 — Élévation de privilèges sur chambres (`PATCH/PUT /api/rooms/:id`)**
   - Attaque : `RECEPTION` modifie `pricePerNight` ou `status` via `PATCH/PUT /api/rooms/:id`.
   - Correction : `@Acces({ directorOnly: true })` sur `PATCH/PUT /api/rooms/:id` et suppression du champ `status` de `UpdateRoomDto` et `RoomsService.updateRoom`.
   - Résultat : `403` pour `RECEPTION`, `400` sur le champ `status` même pour `DIRECTION`.

3. **BUG-006 & Décision 7 — Altération `totalFcfa`, remise, annulation et check-out avec dette (`Reservations`)**
   - Attaque : `RECEPTION` envoie `totalFcfa: 0`, dépasse `discountThresholdPercent`, annule via `PATCH` sans permission ou valide un check-out avec dette / commande ouverte.
   - Correction : suppression de `totalFcfa` de `UpdateReservationDto` (`400`), contrôle `discountThresholdPercent` + `encaisser_paiement` + `annuler_commande_ou_reservation` côté serveur, blocage du check-out si commande restaurant ouverte ou facture/séjour non soldé hors `DIRECTION` (`409`), et masquage des montants si `!voir_montants`.
   - Résultat : `400`/`403`/`409` confirmés par tests E2E.

4. **BUG-011 — Fuites de tarifs FCFA vers `HOUSEKEEPING`, `MAINTENANCE` et profils sans `voir_montants`**
   - Attaque : lecture de `summaryLine` sur `GET /api/tariffs/quote`, `pricePerNight` sur `PATCH /api/rooms/:id/status`, et montants sur `/guests`, `/invoices` (écritures) et `/reservations` (écritures).
   - Correction : `specialPermission: 'voir_montants'` sur `/api/tariffs/quote`, masquage `maskAmountsInPayload` sur toutes les réponses lecture/écriture concernées, masquage de `halfPortionPriceFcfa`, `tourismTaxPerNightPerPerson`, `totalInWordsFr`, `totalInWords`, et masquage conditionnel de `summaryLine`/`subDescription` contenant `FCFA` sans altérer le tableau `stays`.
   - Résultat : `403` sur `/tariffs/quote`, zéro montant FCFA exposé et `stays` préservé.

5. **BUG-012 & Décision 7 — Contournements `PAY` / `CANCELLED`, plats libres, annulation payée et IDOR cuisine**
   - Attaque : `action: 'PAY'` sans `encaisser_paiement`, `PATCH status: 'CANCELLED'` sans `annuler_commande_ou_reservation`, article sans `productId` (à `0 FCFA` ou `1 FCFA`) à la création ou via `modifyOrderItems`, annulation d'une commande déjà payée par `RECEPTION`, ou modification par un second cuisinier d'une commande déjà prise en charge.
   - Correction : contrôles explicites dans `RestaurantService` (`createOrder`, `updateOrder`, `modifyOrderItems`, `cancelOrder`), `productId` catalogue obligatoire hors Direction, annulation d'une commande payée réservée à `DIRECTION` (`403`), et verrou propriétaire `priseEnChargeById`.
   - Résultat : `400`/`403`/`409` confirmés par `securite-critique-lot1.e2e-spec.ts` et `restaurant-v3.e2e-spec.ts`.

6. **BUG-023 — Blocage `403` du rôle `MAINTENANCE` et IDOR entre techniciens**
   - Attaque : `MAINTENANCE` bloqué sur `/auth/me`, `/auth/my-sessions`, `/auth/sessions/:familyId`, `/auth/change-password`, `/rooms/stream` ; technicien B tentant de modifier la chambre confiée au technicien A.
   - Correction : `@AllowDeferredRoles()` sur l'ensemble de ces routes et contrôle `targetUserId` dans `RoomsService.updateStatus`.
   - Résultat : accès autorisé pour `MAINTENANCE` et `403` sur IDOR inter-techniciens.

7. **BUG-027 — Fuite `GET /api/shifts` et planification hors fenêtre sur `/api/equipe-du-jour`**
   - Attaque : `CUISINIER` lit les shifts de ses collègues ; `RECEPTION` agit au-delà d'aujourd'hui/demain ou hors des 3 métiers de service.
   - Correction : filtrage `employeeId = actor.id` hors Direction dans `ShiftsService.listShifts`, fenêtre aujourd'hui/demain (Dakar) + contrôle des 3 métiers de service dans `DailyStaffService`.
   - Résultat : isolation stricte et rejet hors fenêtre.

8. **BUG-030 — Oracle de déchiffrement sur pièces d'identité AES-256-GCM**
   - Attaque : recherche par sous-chaîne sur `GET /api/guests?search=` déchiffrant les pièces en mémoire.
   - Correction : colonne `id_document_hash` indexée (migration `20261203120000_guest_id_document_hash` + script `backfill-guest-id-document-hash.ts`) calculée via `CryptoService.hashDocumentNumber()` (HMAC-SHA256) ; correspondance exacte uniquement sans aucun déchiffrement + journal d'audit `GUEST_DUPLICATE_DOCUMENT_MATCH`.
   - Résultat : recherche partielle ne révèle aucun client ; doublon exact tracé en audit.

9. **BUG-033 — Droits fins Comptable, Clôture de caisse, `SERVEUR` et Séminaires**
   - Correction : `POST /invoices/:id/credit-notes` réservé à la Direction (`@Acces({ directorOnly: true })`), `CashClosureController` migré vers `@Acces`, normalisation `SERVEUR` → `RESTAURANT` centralisée dans `RolesGuard`, et permissions strictes sur `POST /seminar-bookings/:id/cancel` et `/invoice`.
   - Résultat : `403` pour `COMPTABLE` sur les avoirs et respect uniforme de la matrice de droits.

10. **BUG-039 — Falsification d'IP via `X-Forwarded-For` et anti-force-brute**
    - Correction : `trust proxy` désactivé par défaut et configurable via `TRUST_PROXY` (`main.ts`), suppression de toute lecture de `x-forwarded-for` dans `auth`, `administration`, `billing`, `shifts` et `tariffs`, conservation du verrouillage par compte (`5` échecs) et par IP réelle (`15` échecs anti-password-spraying).
    - Résultat : en-tête `X-Forwarded-For` ignoré et protection anti-force-brute active.
