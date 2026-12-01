# Porte de sécurité — Équipe du jour et ciblage par personne

- **Branche** : `feature/equipe-du-jour`
- **Document principal d'exploitation & sécurité** : [`docs/securite/EQUIPE-DU-JOUR.md`](../securite/EQUIPE-DU-JOUR.md)

## Contrôles vérifiés

1. **Identité nominative et audit** :
   - 1 compte = 1 personne, `workDays` vide par défaut à la création, journalisation audit chaînée des connexions et modifications d'équipe du jour.
2. **RBAC & `StaffAvailabilityGuard`** :
   - Modification de `workDays` réservée à `DIRECTION` (`403` sinon).
   - Gestion absences, remplaçants et chambres confiées réservée à `DIRECTION` et `RECEPTION` (`403` sinon).
   - Blocage global `403` des agents hors service (`REPOS`, `ABSENT`, `JOURNEE_TERMINEE`) selon la fenêtre Dakar `04:00 -> 04:00`, sans possibilité d'auto-activation côté client ou API.
3. **Isolation par UUID et absence de fuite SSE/cloche** :
   - Accès direct par ID à une commande cuisine ciblée sur un autre cuisinier, à une intervention technique ciblée sur un autre technicien ou à une chambre `CLEANING` confiée à un autre agent → `403 Forbidden`.
   - Fermeture immédiate des connexions SSE sur absence ou fin de journée (`SessionRevocationService.notifyUserRevoked`) et filtrage des notifications par `targetUserIds` et état `inService`.
4. **Validation des entrées** :
   - `ValidationPipe` strict (`whitelist + forbidNonWhitelisted`) sur les DTOs d'équipe du jour (`workDays`, `DailyStaffExceptionDto`, `AssignCleaningRoomDto`, `targetUserId` UUID sur commandes et interventions).

**Verdict : PASSÉ (GO).**
