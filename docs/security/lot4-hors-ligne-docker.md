# Porte de sécurité — Lot 4 (Hors ligne, Authentification continue, Migrations & Nginx)

Date : 2026-12-03  
Branche : `fix/lot4-hors-ligne-docker`  
Périmètre : `BUG-018`, `BUG-019`, `BUG-020`, `BUG-037`, `BUG-046`.

## 1. Contrôles de sécurité et de résilience vérifiés

| Vecteur testé | Résultat attendu | Vérification |
|---|---|---|
| Stockage session hors ligne 8h (`BUG-018`) | Aucun JWT / refresh token / mot de passe stocké en `localStorage` ou `sessionStorage` ; profil chiffré AES-256-GCM dans IndexedDB avec clé non-extractible (TTL strict 8h), effacé sur `logout()` ou `401/403` serveur | Vérifié par `auth.service.spec.ts` et Playwright `lot4-hors-ligne.spec.ts` |
| Idempotence hors ligne (`BUG-018`) | `idempotencyKey` retiré du JSON (header HTTP `Idempotency-Key` uniquement), conservé à l'identique sur réessai après échec, rejeu FIFO par `createdAt` | Vérifié par `outbox.service.spec.ts` et `lot4-hors-ligne.spec.ts` |
| Migrations sur base Postgres vierge (`BUG-019`) | `CREATE EXTENSION IF NOT EXISTS btree_gist` dans `init.sql`, `GRANT` protégés par `IF EXISTS` dans `20261115180000`, `prisma migrate deploy` vert sur base vierge | Vérifié par `scripts/verify-clean-migrations.mjs` |
| Intégrité du journal d'audit (`BUG-019`) | Formule SHA-256 de `AuditService` alignée sur `20261112180000`, détection immédiate de toute altération | Vérifié par `lot4-hors-ligne-docker.e2e-spec.ts` |
| Absence de secret en dur (`BUG-019`) | Mot de passe en dur retiré de `seed.ts`, remplacé par `SEED_INITIAL_PASSWORD` + `mustChangePassword: true` par défaut | Vérifié par `lot4-hors-ligne-docker.e2e-spec.ts` |
| Durcissement Nginx & SSE (`BUG-020`) | Bloc dédié `/api/.../stream` (`proxy_buffering off`, `proxy_read_timeout 3600s`) et répétition des 5 en-têtes (HSTS, CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy) dans chaque `location` utilisant `add_header` | Vérifié par `lot4-hors-ligne-docker.e2e-spec.ts`, `nginx -t` et test SSE `curl` > 60 s |
| Authentification continue 15 min & révocation SSE (`BUG-037`) | 9 services frontend migrés vers `authService.authenticatedFetch()` + `credentials: 'include'` ; `/api/equipe-du-jour/stream` coupé immédiatement sur `SessionRevocationService` | Vérifié par `lot4-hors-ligne-docker.e2e-spec.ts` et suite unit/E2E |
| Fuites ressources navigateur (`BUG-046`) | 1 seul `AudioContext` partagé sur 10 alertes ; polling 10 s désactivé dans `RoomsService` dès que `sseConnected()` est actif | Vérifié par `alert-audio.util.spec.ts` |
