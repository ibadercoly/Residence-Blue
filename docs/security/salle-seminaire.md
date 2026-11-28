# Porte de sécurité — Réservation de la salle de séminaire (`feature/salle-seminaire`)

## 1. Périmètre audité
- Endpoints : `GET/POST /api/seminar-bookings`, `GET /api/seminar-bookings/catalog`, `GET /api/seminar-bookings/quote`, `GET/PATCH /api/seminar-bookings/:id`, `POST /api/seminar-bookings/:id/confirm`, `POST /api/seminar-bookings/:id/cancel`, `POST /api/seminar-bookings/:id/invoice`, `GET /api/seminar-bookings/kitchen/today`, `GET /api/seminar-bookings/accueil/today`.
- Contrainte PostgreSQL `btree_gist` (`seminar_bookings_no_overlap_active`), transactions serveur, journal d'audit chaîné et notifications cloche.

## 2. Scénarios d'attaque exécutés et résultats (base `residence_blue_e2e`)

| # | Scénario d'attaque / contrôle | Attendu | Résultat | Preuve |
|---|---|---|---|---|
| 1 | **Double réservation concurrente** (2 requêtes `POST /api/seminar-bookings` simultanées sur le même jour via `Promise.all`) | Exactement **1 succès (`201`)** et **1 rejet (`409 Conflict`)** garanti en base par `EXCLUDE USING gist` | **PASS** | [salle-seminaire.e2e-spec.ts](file:///c:/Projets/Residence-Blue/apps/api/test/salle-seminaire.e2e-spec.ts) |
| 2 | **Falsification du prix depuis le navigateur** (`totalFcfa: 500` envoyé dans `POST /api/seminar-bookings`) | Rejet `400 Bad Request` (`ValidationPipe` `forbidNonWhitelisted`) | **PASS** | [salle-seminaire.e2e-spec.ts](file:///c:/Projets/Residence-Blue/apps/api/test/salle-seminaire.e2e-spec.ts) |
| 3 | **Surcharge prix manuel par la réception** (`overrideTotalFcfa` avec token `RECEPTION`) | Rejet `403 Forbidden` (DIRECTION uniquement + motif obligatoire + `AuditLog`) | **PASS** | [salle-seminaire.e2e-spec.ts](file:///c:/Projets/Residence-Blue/apps/api/test/salle-seminaire.e2e-spec.ts) |
| 4 | **Accès non autorisés aux routes salle de séminaire** (`HOUSEKEEPING`, `CUISINIER`, `MAINTENANCE`, `COMPTABLE` sans accès Planning) | Rejet `403 Forbidden` sur lecture et écriture | **PASS** | [salle-seminaire.e2e-spec.ts](file:///c:/Projets/Residence-Blue/apps/api/test/salle-seminaire.e2e-spec.ts) |
| 5 | **Fuite de montants sans permission `voir_montants`** | Tous les montants (`totalFcfa`, `dailyTotalFcfa`, `priceSummaryLine`) masqués (`null`) côté API et non rendus côté UI | **PASS** | [salle-seminaire.e2e-spec.ts](file:///c:/Projets/Residence-Blue/apps/api/test/salle-seminaire.e2e-spec.ts) |
| 6 | **Confidentialité de l'écran Cuisine** (`GET /api/seminar-bookings/kitchen/today`) | Retourne uniquement le nombre de pauses déjeuner / pauses-café du jour — **jamais le nom de l'entreprise ni aucun prix** | **PASS** | [salle-seminaire.e2e-spec.ts](file:///c:/Projets/Residence-Blue/apps/api/test/salle-seminaire.e2e-spec.ts) |
| 7 | **Double facturation & facturation d'une réservation annulée** | 2e appel `POST /:id/invoice` → `409 Conflict` ; réservation `CANCELLED` → `400 Bad Request` | **PASS** | [salle-seminaire.e2e-spec.ts](file:///c:/Projets/Residence-Blue/apps/api/test/salle-seminaire.e2e-spec.ts) |
| 8 | **Suppression interdite & traçabilité** | Aucun endpoint `DELETE` ; annulation avec motif obligatoire ; toutes les transitions journalisées (`AuditLog` chaîné) | **PASS** | [seminar.controller.ts](file:///c:/Projets/Residence-Blue/apps/api/src/seminar/seminar.controller.ts) |

## 3. Statut final
**PORTE DE SÉCURITÉ VALIDÉE** — 0 faille critique ou élevée ouverte.
