# Porte de sécurité — Messagerie interne (`feature/messagerie-interne` + `fix/chat-audio-playback`)

**Branches :** `feature/messagerie-interne` (fusionnée dans `master` `e0d1cb5`), `fix/chat-audio-playback`
**Périmètre :**
- Modèle Prisma `ChatMessage` (`ChatMessageType` `TEXT` / `AUDIO`) et migration sans perte `20261210003500_messagerie_interne` (droits PostgreSQL `app_owner`, `app_user`, `app_readonly`).
- Module API `ChatModule` (`GET /api/chat/messages`, `GET /api/chat/unread-count`, `POST /api/chat/messages`, `DELETE /api/chat/messages/:id`, `POST /api/chat/upload-audio`, `GET /api/chat/audio/:filename`, `GET /api/chat/stream`).
- Service & page Angular (`ChatService`, `ChatPageComponent` sur `/messagerie`), sélection/suppression temps réel, entrée `Messagerie` (icône `chat`) juste avant `Paramètres` dans `SidebarComponent`, CSP `media-src 'self' blob:;` dans `apps/web/src/index.html`, `apps/web/nginx.conf` et Helmet (`apps/api/src/main.ts`), et routage SSE `docker/caddy/Caddyfile`.

---

## 1. Surface d’attaque et contrôles vérifiés

| Menace testée | Défense implémentée | Vérification |
| :--- | :--- | :--- |
| **Accès anonyme (`401`)** | `JwtAuthGuard` + `RolesGuard` globaux (aucun `@Public()` sur `ChatController`). | Intégration `apps/api/test/chat.e2e-spec.ts` (`401` sans jeton sur `/api/chat/messages`). |
| **Accès par des rôles non autorisés (`CUISINIER`, `MAINTENANCE`, `COMPTABLE`) (`403`)** | `@Roles(Role.DIRECTION, Role.RECEPTION)` sur `ChatController` et chaque route + contrôle serveur explicite `ChatService.assertChatUser` rejetant tout rôle hors `DIRECTION` / `RECEPTION` ; côté front, `canAccessChat()` masque la navigation et `authGuard` redirige `CUISINIER`. | Unitaires `apps/api/src/chat/chat.service.spec.ts` et `apps/web/src/app/features/chat/chat.service.spec.ts` ; intégration `apps/api/test/chat.e2e-spec.ts` (`403` sur GET/POST/upload-audio/stream/audio) ; E2E Playwright `apps/web/e2e/chat-messagerie.spec.ts`. |
| **Upload de fichiers malveillants ou trop volumineux sur `/api/chat/upload-audio`** | Limite Multer `5 Mo` (`MAX_CHAT_AUDIO_SIZE_BYTES`), liste blanche stricte MIME `audio/webm` et `audio/mp4`, rejet des signatures actives (`<script`, `<!doctype`, `<html`, `%PDF-`, `MZ`, `ELF`), stockage hors webroot (`CHAT_MEDIA_DIR` / `MEDIA_DIR/chat`), diffusion via `GET /api/chat/audio/:filename` avec `X-Content-Type-Options: nosniff` et `Content-Security-Policy: default-src 'none'`. | Unitaires `chat.service.spec.ts` (`audio/mpeg`, `> 5 Mo`, `<script>`) ; intégration `chat.e2e-spec.ts` (`400` sur `audio/mpeg`, `400`/`413` sur `> 5 Mo`, `200` DIRECTION / `403` CUISINIER sur l’URL audio). |
| **Traversée de répertoire sur `/api/chat/audio/:filename`** | Validation stricte `^[0-9a-f-]{36}\.(webm|m4a)$` et confinement dans `getChatUploadsDir()`. | `apps/api/src/chat/chat-audio.util.ts` (`resolveChatAudioFile`). |
| **Validation d’entrée et SQL paramétré** | `CreateChatMessageDto` & `UploadChatAudioDto` sous `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })`, requêtes Prisma ORM uniquement, réjeu idempotent via `Idempotency-Key`. | Intégration `chat.e2e-spec.ts` (`400` sur champ supplémentaire non autorisé, idempotence `POST /api/chat/messages`). |
| **Suppression de message sélectionné (IDOR) et nettoyage disque** | `DELETE /api/chat/messages/:id` avec `ParseUUIDPipe`, vérification stricte de portée (`receiverId`) et d’autorisation (`senderId === actor.id \|\| actor.role === 'DIRECTION'` — la Réception ne peut pas supprimer un message Direction), suppression du fichier vocal disque associé et diffusion SSE `MESSAGE_DELETED`. | Unitaires `chat.service.spec.ts` (API & Web), intégration `chat.e2e-spec.ts` (`400` non-UUID, `403` CUISINIER, `200` suppression + `404` audio ensuite), Playwright `chat-messagerie.spec.ts`. |
| **Révocation de session sur SSE `/api/chat/stream`** | Filtrage strict par participant (`receiverId === null \|\| receiverId === actor.id \|\| senderId === actor.id`) et coupure immédiate via `takeUntil(this.sessionRevocation.onUserRevoked(user.id))`. | Intégration `chat.e2e-spec.ts` + `apps/api/src/chat/chat.controller.ts`. |

---

## 2. Vérifications exécutées sur la base de test (`residence_blue_e2e`)

- **`npm run lint`** : réussi (`0` erreur sur `@residence-blue/shared`, `@residence-blue/api`, `@residence-blue/web`).
- **`npm run build`** : `build:shared`, `build:api` et `build:web` réussis.
- **`npm run test` (unitaires)** :
  - `@residence-blue/shared` : 6/6 suites, 44/44 tests réussis.
  - `@residence-blue/api` : 21/21 suites, 131/131 tests réussis (dont `src/chat/chat.service.spec.ts`).
  - `@residence-blue/web` : 34/34 suites, 192/192 tests réussis (dont `src/app/features/chat/chat.service.spec.ts` et `sidebar.component.spec.ts`).
- **Intégration ciblée `test/chat.e2e-spec.ts`** : 1/1 suite, 2/2 tests réussis (SSE temps réel `MESSAGE_CREATED` & `MESSAGE_DELETED`, upload audio `audio/webm`, suppression + nettoyage fichier, rejet `401`/`403`/`400`/`413`).
- **Playwright E2E `apps/web/e2e/chat-messagerie.spec.ts`** : 2/2 tests réussis (ordre du menu, chat temps réel `"Bonjour"`, vrai flux WebAudio `MediaRecorder` + lecture `<audio>` sans erreur CSP, sélection et suppression temps réel, blocage `CUISINIER`, mobile `360px` sans scroll horizontal).
