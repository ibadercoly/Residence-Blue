# Porte de sécurité et vérification — Sonnerie des notifications (`fix/notifications-sonnerie`)

**Branche :** `fix/notifications-sonnerie`
**Périmètre :**
- Utilitaire audio Web Audio API `apps/web/src/app/core/utils/alert-audio.util.ts` (`NotificationChimeKind` et `playNotificationChime`)
- Service cloche & alertes restaurant `apps/web/src/app/core/services/notifications.service.ts`
- Service chambres & ménage `apps/web/src/app/core/services/rooms.service.ts`
- Service messagerie interne `apps/web/src/app/features/chat/chat.service.ts`
- Tests unitaires associés et tests E2E Playwright (`notifications-cloche.spec.ts`, `menage-alerts-realtime.spec.ts`, `menage-recouche-occupee.spec.ts`, `chat-messagerie.spec.ts`)

---

## 1. Surface d’attaque, politique navigateur et contrôles vérifiés

| Risque / exigence | Mesure appliquée | Vérification |
| :--- | :--- | :--- |
| **Activation par défaut sans contournement de la politique autoplay navigateur** | Le son est activé par défaut dans `NotificationsService` (`rb_room_alert_sound_enabled !== 'false'`) et `RoomsService` (`residence_blue_room_alerts_sound !== '0'`), mais la lecture audio reste strictement conditionnée par une interaction utilisateur préalable (`userInteracted()` / gestes `pointerdown`, `keydown`, `touchstart`) déverrouillant `getSharedAudioContext()`. | Unitaires `notifications.service.spec.ts`, `alert-audio.util.spec.ts`, E2E `notifications-cloche.spec.ts` & `menage-alerts-realtime.spec.ts`. |
| **Désynchronisation entre les bascules audio (Cloche / Ménage / Chat)** | Écriture synchronisée entre `rb_room_alert_sound_enabled` et `residence_blue_room_alerts_sound`. Couper le son depuis la cloche ou l’écran Ménage coupe aussi la sonnerie du chat (`ChatService.applyStreamEvent`). | Unitaires `notifications.service.spec.ts`, `rooms.service.spec.ts`, `chat.service.spec.ts`. |
| **Écho sonore sur ses propres messages Chat ou notifications déjà lues** | `ChatService.applyStreamEvent()` ne joue `playNotificationChime('CHAT')` que lorsque `msg.senderId !== currentUserId`. `NotificationsService` ne joue la sonnerie que pour les notifications nouvellement reçues non lues (`!notif.read`). | Unitaires `chat.service.spec.ts`, `notifications.service.spec.ts`. |
| **Aucune modification des gardes RBAC / API / données sensibles** | Aucun fichier backend ni route API modifié ; les flux SSE et droits `DIRECTION` / `RECEPTION` / `RESTAURANT` / `HOUSEKEEPING` restent inchangés. | Exécution complète des suites backend et E2E multi-rôles. |

---

## 2. Vérifications exécutées

- **Lint (`npm run lint`) :** succès (`0` erreur sur `@residence-blue/shared`, `@residence-blue/api`, `@residence-blue/web`).
- **Build (`npm run build`) :** `build:shared`, `build:api`, `build:web` réussis.
- **Budgets & exclusion (`node scripts/test-bundle-budgets-and-exclusion.mjs`) :** succès (`Total initial JS : 61.86 Ko gzip`, budget 250 Ko gzip respecté, modules reportés exclus).
- **Tests unitaires (`npm run test`) :**
  - `@residence-blue/shared` : 6/6 suites, 44/44 tests réussis.
  - `@residence-blue/api` : 21/21 suites, 133/133 tests réussis.
  - `@residence-blue/web` : 34/34 suites, 195/195 tests réussis (`alert-audio.util.spec.ts`, `notifications.service.spec.ts`, `rooms.service.spec.ts`, `chat.service.spec.ts` inclus).
- **Tests E2E Playwright (`npm run test:e2e -- notifications-cloche.spec.ts menage-alerts-realtime.spec.ts menage-recouche-occupee.spec.ts chat-messagerie.spec.ts`) :** 5/5 tests réussis sur PostgreSQL `residence_blue_e2e`.
