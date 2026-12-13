# Porte de sécurité — Sécurisation absolue des écrans Chambres et Facturation (`fix/securisation-absolue-chambres`)

**Branche :** `fix/securisation-absolue-chambres`
**Périmètre :**
- Machine à états partagée `packages/shared/src/rooms.ts` (`isRoomStatusTransitionAllowed`)
- API Facturation `apps/api/src/billing/billing.controller.ts` & `billing.service.ts` (`POST /api/invoices/:id/checkout` bloqué en `403`, `POST /api/invoices/:id/issue` isolé sans modification du séjour ni de la chambre)
- API Réservations `apps/api/src/reservations/reservations.service.ts` (unique point d’entrée Check-in `/api/reservations/:id/check-in` et Check-out `/api/reservations/:id/check-out`)
- Écrans Web : Facturation (`comptoir-page.component.ts`, `note-sejour-page.component.ts`, `facturation.model.ts`, `facturation.service.ts`), Chambres (`room-status-card.component.ts`, `rooms.component.ts`), Planning (`planning.model.ts`, `planning.service.ts`, `planning-page.component.ts`)

---

## 1. Surface d’attaque et contrôles vérifiés

| Menace / erreur métier testée | Défense implémentée | Vérification |
| :--- | :--- | :--- |
| **Check-out déclenché depuis la Facturation (`POST /api/invoices/:id/checkout` ou UI Comptoir / Note)** | Boutons `Check-out`, `Check-out forcé` et `Clôturer` supprimés du DOM ; texte `"Le départ du client s'effectue depuis le Planning."` ajouté. Côté API, `POST /api/invoices/:id/checkout` renvoie **`403 Forbidden`** pour tout rôle (y compris `DIRECTION`). `POST /api/invoices/:id/issue` n’émet que le numéro `FA-`. | Intégration `facturation-v3.e2e-spec.ts`, `lot2-finances.e2e-spec.ts` (`403`), E2E Playwright `securisation-workflow-depart.spec.ts` & `facturation-v3.spec.ts`. |
| **Check-in ou libération directe sur l’écran Chambres (`PATCH /api/rooms/:id/status`)** | Boutons `Check-in` et `Libérer` supprimés de `RoomStatusCardComponent` (remplacés par des badges en lecture seule `Libre` et `Occupée`) ; modification de statut bloquée sur chambre `OCCUPIED` en édition. Côté API, `isRoomStatusTransitionAllowed` bloque `FREE -> OCCUPIED` (`403 Forbidden`), `OCCUPIED -> CLEANING` (`403 Forbidden`) et `OCCUPIED -> FREE` (`400 Bad Request`) pour tout rôle hors Planning. | Unitaires `packages/shared/src/__tests__/rooms.spec.ts`, `rooms.service.spec.ts`, intégration `rooms.e2e-spec.ts` (`403` `RECEPTION` & `DIRECTION`), E2E Playwright `securisation-workflow-depart.spec.ts`. |
| **Préservation du workflow Ménage (propreté)** | La transition `CLEANING -> FREE` (« Chambre nettoyée ») et la recouche sur chambre occupée (« Ménage (client sorti) ») restent pleinement fonctionnelles pour `HOUSEKEEPING`. Cette validation est une **exclusivité de l’équipe Ménage** : la `RECEPTION` et la `DIRECTION` peuvent signaler/demander un ménage (`FREE -> CLEANING`, demande de recouche) mais reçoivent `403 Forbidden` si elles tentent de valider ou d’annuler (`CLEANING -> FREE`), y compris via `PATCH /api/rooms/:id` et `POST /api/rooms/:id/stay-cleaning/complete`. | Unitaires `packages/shared/src/__tests__/rooms.spec.ts`, `rooms.service.spec.ts`, intégration `rooms.e2e-spec.ts` (`403 RECEPTION & DIRECTION`, `200 HOUSEKEEPING`), E2E Playwright `menage-parcours.spec.ts`, `menage-recouche-occupee.spec.ts`, `verification-menage-temps-reel.spec.ts`, `chambres-proprete.spec.ts`. |
| **Visibilité des clients partis sur le Planning** | `ReservationsService.checkOut` passe `Reservation.status` à `CHECKED_OUT` et `Room.status` à `CLEANING` (SSE). Le Planning affiche la barre en gris clair (`bg-slate-200`) avec le badge `Parti`. | Unitaires `planning.service.spec.ts`, E2E Playwright `securisation-workflow-depart.spec.ts`. |

---

## 2. Vérifications exécutées

- **Lint (`npm run lint`)** : succès (`0` erreur, `0` avertissement).
- **Build (`npm run build`)** : `build:shared`, `build:api`, `build:web` réussis.
- **Budgets & exclusion (`node scripts/test-bundle-budgets-and-exclusion.mjs`)** : succès (`61.88 Ko` gzip initial JS).
- **Tests unitaires (`npm run test`)** :
  - `@residence-blue/shared` : 6/6 suites, 44/44 tests réussis.
  - `@residence-blue/api` : 21/21 suites, 134/134 tests réussis.
  - `@residence-blue/web` : 34/34 suites, 195/195 tests réussis.
- **Tests d’intégration API (`residence_blue_e2e`)** :
  - `facturation-v3.e2e-spec.ts`, `lot2-finances.e2e-spec.ts`, `lot3-exploitation.e2e-spec.ts` : 3/3 suites, 23/23 tests réussis.
  - `rooms.e2e-spec.ts` (`-t "Transitions de statut"`) : 7/7 tests réussis (17 ignorés par le filtre).
- **Tests E2E Playwright (`securisation-workflow-depart.spec.ts`, `facturation-v3.spec.ts`, `comptoir-tableau.spec.ts`, `chambres-boutons-pastilles.spec.ts`, `menage-recouche-occupee.spec.ts`, `menage-parcours.spec.ts`, `planning.spec.ts`)** : 19/19 tests réussis (`0` échec).
