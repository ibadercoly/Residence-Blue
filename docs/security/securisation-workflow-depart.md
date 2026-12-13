# Porte de sécurité — Centralisation du Check-out dans le Planning (`fix/securisation-workflow-depart`)

**Branche :** `fix/securisation-workflow-depart`
**Périmètre :**
- Machine à états partagée `packages/shared/src/rooms.ts` (`isRoomStatusTransitionAllowed`)
- API Facturation `apps/api/src/billing/billing.controller.ts` & `billing.service.ts` (`POST /api/invoices/:id/checkout` bloqué en `403`, `POST /api/invoices/:id/issue` isolé sans modification du séjour ni de la chambre)
- API Réservations `apps/api/src/reservations/reservations.service.ts` (unique point d’entrée `POST /api/reservations/:id/check-out`)
- Écrans Web : Facturation (`comptoir-page.component.ts`, `note-sejour-page.component.ts`, `facturation.model.ts`, `facturation.service.ts`), Chambres (`room-status-card.component.ts`, `rooms.component.ts`), Planning (`planning.model.ts`, `planning.service.ts`, `planning-page.component.ts`)

---

## 1. Surface d’attaque et contrôles vérifiés

| Menace / erreur métier testée | Défense implémentée | Vérification |
| :--- | :--- | :--- |
| **Check-out ou libération déclenchés depuis la Facturation (`POST /api/invoices/:id/checkout`)** | L’endpoint `POST /api/invoices/:id/checkout` rejette systématiquement toute requête avec **`403 Forbidden`** (même pour `DIRECTION` ou avec `force: true`), obligeant à passer par `/api/reservations/:id/check-out`. `POST /api/invoices/:id/issue` émet uniquement le numéro comptable `FA-` sans modifier la réservation ni la chambre. | Intégration `facturation-v3.e2e-spec.ts` (`403` `RECEPTION` & `DIRECTION`, `/issue` conserve `OCCUPIED` + `CHECKED_IN`), `lot2-finances.e2e-spec.ts` (`403`), E2E `securisation-workflow-depart.spec.ts`. |
| **Libération directe d’une chambre occupée hors Planning (`PATCH /api/rooms/:id/status`)** | `isRoomStatusTransitionAllowed` refuse `OCCUPIED -> FREE` (`400`) et bloque désormais `OCCUPIED -> CLEANING` avec `{ allowed: false, forbidden: true }` (**`403 Forbidden`** pour tout rôle, y compris `DIRECTION` et `RECEPTION`). Dans l’interface Chambres, le bouton `Libérer` sur chambre `OCCUPIED` est désactivé avec l’infobulle `"Veuillez faire le check-out depuis le Planning pour libérer cette chambre."`, et la modale d’édition bloque toute modification de statut sur une chambre `OCCUPIED`. | Unitaires `packages/shared/src/__tests__/rooms.spec.ts`, intégration `rooms.e2e-spec.ts` (`403` `RECEPTION` & `DIRECTION` sur `OCCUPIED -> CLEANING`), E2E `securisation-workflow-depart.spec.ts`. |
| **Confusion visuelle ou ré-ouverture d’un client déjà parti sur le Planning** | `ReservationsService.checkOut` passe `Reservation.status` à `CHECKED_OUT`, `Room.status` à `CLEANING` et émet l’événement SSE `CLEANING`. Le Planning conserve la barre en gris clair (`bg-slate-200`) avec le badge `Parti`, exclut le séjour des compteurs actifs du jour et verrouille le tiroir en lecture seule (`Départ effectué (Parti)`). | Unitaires `planning.service.spec.ts`, E2E `securisation-workflow-depart.spec.ts`. |

---

## 2. Vérifications exécutées

- **Lint (`npm run lint`)** : succès (`0` erreur, `0` avertissement).
- **Build (`npm run build`)** : `build:shared`, `build:api`, `build:web` réussis.
- **Budgets & exclusion (`node scripts/test-bundle-budgets-and-exclusion.mjs`)** : succès (`61.89 Ko` gzip initial JS).
- **Tests unitaires (`npm run test`)** :
  - `@residence-blue/shared` : 6/6 suites, 44/44 tests réussis.
  - `@residence-blue/api` : 21/21 suites, 133/133 tests réussis.
  - `@residence-blue/web` : 34/34 suites, 195/195 tests réussis.
- **Tests d’intégration ciblés (`facturation-v3.e2e-spec.ts`, `lot2-finances.e2e-spec.ts`, `lot3-exploitation.e2e-spec.ts` + section Transitions de `rooms.e2e-spec.ts`)** : réussis sur `residence_blue_e2e` réinitialisée proprement. *(Note : lors de l’exécution globale `npm run test:integration` en lot complet, 3 tests hors périmètre ou dépendants de l’état initial de base ont échoué : `rooms-stream.e2e-spec.ts` en timeout, `daily-staff.e2e-spec.ts` sur chevauchement horaire, et la section 6 de `rooms.e2e-spec.ts` qui suppose une réservation présente sur la chambre `101` après suppression des données démo du seed.)*
- **Tests E2E Playwright (`securisation-workflow-depart.spec.ts`, `facturation-v3.spec.ts`, `comptoir-tableau.spec.ts`, `chambres-boutons-pastilles.spec.ts`, `menage-recouche-occupee.spec.ts`, `planning.spec.ts`, `planning-refonte.spec.ts`)** : 26/26 tests réussis (`0` échec).
