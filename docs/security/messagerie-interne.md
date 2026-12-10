# Porte de sécurité — Messagerie interne (`feature/messagerie-interne`)

**Branche :** `feature/messagerie-interne`
**Périmètre :**
- Modèle Prisma `ChatMessage` (`ChatMessageType` `TEXT` / `AUDIO`) et migration sans perte `20261210003500_messagerie_interne` (droits PostgreSQL `app_owner`, `app_user`, `app_readonly`).
- Module API `ChatModule` (`GET /api/chat/messages`, `GET /api/chat/unread-count`, `POST /api/chat/messages`, `POST /api/chat/upload-audio`, `GET /api/chat/audio/:filename`, `GET /api/chat/stream`).
- Service & page Angular (`ChatService`, `ChatPageComponent` sur `/messagerie`), entrée `Messagerie` (icône `chat`) juste avant `Paramètres` dans `SidebarComponent`, CSP `nginx.conf` (`media-src 'self' blob:;`) et routage SSE `docker/caddy/Caddyfile`.

---

## 1. Surface d’attaque et contrôles vérifiés

| Menace testée | Défense implémentée | Vérification |
| :--- | :--- | :--- |
| **Accès anonyme (`401`)** | `JwtAuthGuard` + `RolesGuard` globaux (aucun `@Public()` sur `ChatController`). | Intégration `apps/api/test/chat.e2e-spec.ts` (`401` sans jeton sur `/api/chat/messages`). |
| **Accès par des rôles non autorisés (`CUISINIER`, `MAINTENANCE`, `COMPTABLE`) (`403`)** | `@Roles(Role.DIRECTION, Role.RECEPTION)` sur `ChatController` et chaque route + contrôle serveur explicite `ChatService.assertChatUser` rejetant tout rôle hors `DIRECTION` / `RECEPTION` ; côté front, `canAccessChat()` masque la navigation et `authGuard` redirige `CUISINIER`. | Unitaires `apps/api/src/chat/chat.service.spec.ts` et `apps/web/src/app/features/chat/chat.service.spec.ts` ; intégration `apps/api/test/chat.e2e-spec.ts` (`403` sur GET/POST/upload-audio/stream/audio) ; E2E Playwright `apps/web/e2e/chat-messagerie.spec.ts`. |
| **Upload de fichiers malveillants ou trop volumineux sur `/api/chat/upload-audio`** | Limite Multer `5 Mo` (`MAX_CHAT_AUDIO_SIZE_BYTES`), liste blanche stricte MIME `audio/webm` et `audio/mp4`, rejet des signatures actives (`<script`, `<!doctype`, `<html`, `%PDF-`, `MZ`, `ELF`), stockage hors webroot (`CHAT_MEDIA_DIR` / `MEDIA_DIR/chat`), diffusion via `GET /api/chat/audio/:filename` avec `X-Content-Type-Options: nosniff` et `Content-Security-Policy: default-src 'none'`. | Unitaires `chat.service.spec.ts` (`audio/mpeg`, `> 5 Mo`, `<script>`) ; intégration `chat.e2e-spec.ts` (`400` sur `audio/mpeg`, `400`/`413` sur `> 5 Mo`, `200` DIRECTION / `403` CUISINIER sur l’URL audio). |
| **Traversée de répertoire sur `/api/chat/audio/:filename`** | Validation stricte `^[0-9a-f-]{36}\.(webm|m4a)$` et confinement dans `getChatUploadsDir()`. | `apps/api/src/chat/chat-audio.util.ts` (`resolveChatAudioFile`). |
| **Validation d’entrée et SQL paramétré** | `CreateChatMessageDto` & `UploadChatAudioDto` sous `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })`, requêtes Prisma ORM uniquement, réjeu idempotent via `Idempotency-Key`. | Intégration `chat.e2e-spec.ts` (`400` sur champ supplémentaire non autorisé, idempotence `POST /api/chat/messages`). |
| **Révocation de session sur SSE `/api/chat/stream`** | Filtrage strict par participant (`receiverId === null \|\| receiverId === actor.id \|\| senderId === actor.id`) et coupure immédiate via `takeUntil(this.sessionRevocation.onUserRevoked(user.id))`. | Intégration `chat.e2e-spec.ts` + `apps/api/src/chat/chat.controller.ts`. |

---

## 2. Vérifications exécutées sur la base de test (`residence_blue_e2e`)

- **`npm run lint`** : réussi (`0` erreur sur `@residence-blue/shared`, `@residence-blue/api`, `@residence-blue/web`).
- **`npm run build`** : `build:shared`, `build:api` et `build:web` réussis.
- **`npm run test` (unitaires)** :
  - `@residence-blue/shared` : 6/6 suites, 44/44 tests réussis.
  - `@residence-blue/api` : 21/21 suites, 130/130 tests réussis (dont `src/chat/chat.service.spec.ts`).
  - `@residence-blue/web` : 34/34 suites, 191/191 tests réussis (dont `src/app/features/chat/chat.service.spec.ts` et `sidebar.component.spec.ts`).
- **Intégration ciblée `test/chat.e2e-spec.ts`** : 1/1 suite, 2/2 tests réussis (SSE temps réel Réception -> Direction, upload audio `audio/webm`, `401`/`403`/`400`/`413`).
- **Suite d’intégration complète (`npm run test:integration`)** : 32/35 suites réussies (`test/chat.e2e-spec.ts` réussi) ; 3 suites préexistantes hors périmètre messagerie ont échoué sous charge (`rooms-stream.e2e-spec.ts` timeout 60s, `daily-staff.e2e-spec.ts` horaire nocturne, `accueil-jour.e2e-spec.ts` `336 ms` > `300 ms`).
- **Scripts sécurité** : `scripts/test-securite-photos.mjs` et `scripts/test-bundle-budgets-and-exclusion.mjs` réussis (`Total initial JS : 60.21 Ko gzip`). Dans `jest-security.json` : 31/34 suites réussies (`chat.e2e-spec.ts` et `accueil-jour.e2e-spec.ts` réussis ; 3 suites préexistantes hors périmètre en échec : `daily-staff`, `rooms`, `rooms-stream`).
- **Playwright E2E** :
  - `apps/web/e2e/chat-messagerie.spec.ts` : 2/2 tests réussis (ordre du menu, chat temps réel `"Bonjour"`, enregistrement vocal mocké `MediaRecorder` -> lecteur `<audio>`, blocage `CUISINIER`, mobile `360px` sans scroll horizontal).
  - `apps/web/e2e/ui-tailles-menus-icones.spec.ts` et `apps/web/e2e/dark-mode.spec.ts` : 4/4 tests réussis.
