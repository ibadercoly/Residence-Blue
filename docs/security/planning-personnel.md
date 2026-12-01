# Porte de sécurité — Planning du personnel (`feature/planning-personnel`)

## Périmètre vérifié
- **Tables ajoutées** : `shift_templates`, `work_shifts`, `shift_replacement_requests` (enums `WorkShiftStatus`, `ShiftReplacementStatus`).
- **Routes API** (`/api/shifts`) :
  - Lecture / auto-gestion employé : `GET /api/shifts/templates`, `GET /api/shifts/employees`, `GET /api/shifts/notifications`, `GET /api/shifts/my-shifts`, `GET /api/shifts`, `POST /api/shifts/:id/replacement`, `POST /api/shifts/replacements/:id/accept`, `POST /api/shifts/replacements/:id/refuse`.
  - Réservé `DIRECTION` (`@Roles(Role.DIRECTION)` + contrôle serveur explicite) : `GET /api/shifts/replacements/pending`, `POST /api/shifts`, `PATCH /api/shifts/:id`, `DELETE /api/shifts/:id`, `POST /api/shifts/:id/absent`, `POST /api/shifts/replacements/:id/approve`, `POST /api/shifts/replacements/:id/reject`.
- **Écran Angular** : `/planning-personnel` + carte Accueil `Demandes en attente` (Direction uniquement).

## Contrôles appliqués et validés
1. **Validation stricte des entrées** : DTOs `class-validator` (`ValidationPipe whitelist + forbidNonWhitelisted`) avec vérification `IsUUID('4')`, format `YYYY-MM-DD`, horaire `HH:MM` (`00:00`–`23:59`) et longueurs bornées (`motif` min 3 max 500).
2. **Contrôle d'accès par défaut refusé & RBAC** :
   - Un employé (`CUISINIER`, `HOUSEKEEPING`, etc.) reçoit `403 Forbidden` sur création, modification, suppression, marquage `ABSENT`, approbation ou rejet Direction.
   - Seul l'employé affecté au shift (`shift.employeeId === actor.id`) peut demander un remplacement (`403` sinon).
   - Seul le remplaçant proposé (`req.remplacantId === actor.id`) peut accepter ou refuser à l'étape collègue (`403` sinon).
3. **Intégrité métier & anti-collision** :
   - Détection de chevauchement transactionnelle (y compris services de nuit chevauchant minuit `23:00`–`07:00` sur le lendemain) retournant `400 Bad Request`.
   - Interdiction de créer/approuver un remplacement si le remplaçant a déjà un service actif qui chevauche ou exerce un autre poste.
4. **Traçabilité & horodatage** :
   - Journal d'audit chaîné (`appendChainedAuditLog`) écrit à chaque action (`SHIFT_CREATE`, `SHIFT_UPDATE`, `SHIFT_DELETE`, `SHIFT_MARK_ABSENT`, `SHIFT_REPLACEMENT_REQUEST`, `SHIFT_REPLACEMENT_ACCEPT`, `SHIFT_REPLACEMENT_REFUSE`, `SHIFT_REPLACEMENT_APPROVE`, `SHIFT_REPLACEMENT_REJECT`).
   - Fuseau horaire explicite `Africa/Dakar` pour les dates de service et le rappel automatique veille au soir (`20h00`) sans doublon.
5. **Requête SQL paramétrées uniquement** : aucun SQL brut concaténé dans `ShiftsModule` ; migration PostgreSQL dotée des droits `app_owner`, `app_user` et `app_readonly`.
