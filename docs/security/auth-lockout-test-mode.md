# Porte de sécurité — Variable de mode test pour le blocage de connexion (`feat/auth-lockout-test-mode`)

## 1. Besoin & garde-fous
Pendant les phases de tests manuels locaux, des essais répétés d'identifiants déclenchent le verrouillage de 15 minutes après 5 échecs (`HTTP 429 — Trop de tentatives de connexion. Veuillez patienter avant de réessayer.`).

## 2. Conception sécurisée par défaut (Fail-Safe)
- **Actif par défaut** : sans configuration explicite (`AUTH_DISABLE_LOGIN_LOCKOUT` absent ou différent de `'true'`), le verrouillage par compte, par IP et en base (`lockedUntil`) reste **100 % actif**.
- **Aucune valeur non sécurisée dans Git** : `.env.example` et `docker-compose.yml` fixent la valeur par défaut à `false`.
- **Authentification toujours stricte** : même avec `AUTH_DISABLE_LOGIN_LOCKOUT=true`, la vérification de mot de passe (`argon2id`) et la journalisation d'audit (`LOGIN_FAILED`) restent intégralement actives ; un mot de passe invalide retourne toujours `HTTP 401`.
- **Retour en production** : supprimer la ligne ou passer `AUTH_DISABLE_LOGIN_LOCKOUT=false` dans `.env` réactive immédiatement la protection.

## 3. Tests vérifiés
- `apps/api/src/auth/auth.service.lockout.spec.ts` : vérifie le blocage `429` par défaut après 5 échecs et la levée `401` sans blocage uniquement quand `AUTH_DISABLE_LOGIN_LOCKOUT=true`.
- `apps/api/test/lot1-securite-base.e2e-spec.ts` : vérifie la non-régression de la sécurité d'authentification par défaut.
