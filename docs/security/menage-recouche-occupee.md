# Porte de sécurité — Ménage en séjour (« Client sorti » / Choix 1)

**Branche :** `feature/menage-recouche-occupee`
**Périmètre :**
- Champs Prisma `stayCleaningRequested`, `stayCleaningRequestedAt`, `stayCleaningCompletedAt` sur `Room` + migration `20261210034000_stay_cleaning_requested`.
- Endpoints `POST /api/rooms/:id/stay-cleaning/request`, `POST /api/rooms/:id/stay-cleaning/cancel` et `POST /api/rooms/:id/stay-cleaning/complete` avec audit chaîné, idempotence (`Idempotency-Key`), SSE `/api/rooms/stream` et notifications temps réel `HOUSEKEEPING` dans `/api/notifications/stream`.
- Interfaces Réception/Direction (`RoomStatusCardComponent`, `RoomsComponent`) et Équipe Ménage (`MenageChambresComponent`).

---

## 1. Surface d’attaque et contrôles vérifiés

| Menace testée | Défense implémentée | Vérification |
| :--- | :--- | :--- |
| **Accès anonyme (`401`)** | `JwtAuthGuard` + `RolesGuard` globaux sur `RoomsController`. | Intégration `apps/api/test/rooms-stay-cleaning.e2e-spec.ts` (`401` sans jeton sur `/stay-cleaning/request`). |
| **Escalade de privilèges (`403`)** | Seuls `DIRECTION` et `RECEPTION` peuvent déclencher ou annuler `request`/`cancel` (`HOUSEKEEPING`, `MAINTENANCE`, `CUISINIER` rejetés en `403`). Seul `HOUSEKEEPING` peut valider `complete` : `DIRECTION`, `RECEPTION`, `MAINTENANCE` et `CUISINIER` sont rejetés en `403` (Direction et Réception transmettent la consigne mais ne nettoient pas). | Intégration `rooms-stay-cleaning.e2e-spec.ts` (`403` pour `HOUSEKEEPING`, `MAINTENANCE`, `CUISINIER` sur `request` et `DIRECTION`, `RECEPTION`, `MAINTENANCE`, `CUISINIER` sur `complete`). |
| **Contournement du Choix 1 ou remise en vente prématurée (`OCCUPIED -> FREE`)** | `completeStayCleaning` refuse en `400 Bad Request` si `status !== OCCUPIED` ou si `stayCleaningRequested !== true` ; ne modifie jamais `status` (reste `OCCUPIED`) ; `updateStatus` continue d’interdire `OCCUPIED -> FREE` (`400 Bad Request`) et réinitialise `stayCleaningRequested` si la chambre change de statut. | Unitaires `apps/api/src/rooms/rooms.service.spec.ts` + `menage-chambres.component.spec.ts` ; intégration `rooms-stay-cleaning.e2e-spec.ts` ; E2E Playwright `apps/web/e2e/menage-recouche-occupee.spec.ts`. |
| **Ciblage d’agent ménage (`assignedHousekeeperId`)** | Si la chambre est attribuée à un agent précis, `findAll` et `completeStayCleaning` refusent en `403` tout autre compte `HOUSEKEEPING`, et la notification cible `targetUserIds`. | `apps/api/src/rooms/rooms.service.ts`. |
| **Fuite de nom client ou prix vers l’équipe Ménage** | Les notifications et événements SSE de recouche ne contiennent que le numéro de chambre, l’étage et le motif opérationnel (`guestName: null`, zéro montant). | Inspection payload SSE `rooms-stay-cleaning.e2e-spec.ts` + `apps/api/src/notifications/notifications.service.ts`. |

---

## 2. Vérifications exécutées sur la base de test (`residence_blue_e2e`)

- **`npm run lint`** : réussi (`0` erreur sur `@residence-blue/shared`, `@residence-blue/api`, `@residence-blue/web`).
- **`npm run build`** : `build:shared`, `build:api` et `build:web` réussis.
- **`npm run test` (unitaires)** :
  - `@residence-blue/shared` : 6/6 suites, 44/44 tests réussis.
  - `@residence-blue/api` : 21/21 suites, 133/133 tests réussis (dont `src/rooms/rooms.service.spec.ts`).
  - `@residence-blue/web` : 34/34 suites, 193/193 tests réussis (dont `src/app/features/rooms/menage-chambres.component.spec.ts`).
- **Intégration API (`test/rooms-stay-cleaning.e2e-spec.ts`)** : 1/1 suite, 1/1 test réussi sur `residence_blue_e2e` (Choix 1 strict, `401`/`403`/`400`, idempotence, conservation `OCCUPIED`, flux SSE `/api/rooms/stream` et `/api/notifications/stream`).
- **Non-régression `test/rooms.e2e-spec.ts`** : 23/24 tests réussis (toutes transitions de statut, tarifs et photos validées ; 1 échec préexistant sur message de suppression `1 facture, 1 commande` au lieu de `réservation` après seed E2E).
- **Playwright E2E** : `apps/web/e2e/menage-recouche-occupee.spec.ts` et `apps/web/e2e/menage-alerts-realtime.spec.ts` — 2/2 tests réussis.
- **Budgets bundle** : `node scripts/test-bundle-budgets-and-exclusion.mjs` validé.
