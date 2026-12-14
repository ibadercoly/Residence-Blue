# Porte de sécurité — Export PDF des heures du personnel

- **Branche** : `feature/export-pdf-heures-personnel`
- **Périmètre** : `GET /api/shifts/staff-hours/export`, bouton « Exporter PDF » de `/planning-personnel`.

## 1. Données exposées et finalité

Le PDF contient uniquement : nom complet, poste (rôle), horaires de service (date, début, fin, statut) et durées calculées des employés actifs sur une période. Aucune pièce d'identité, aucun montant de paie, aucun contact, aucun mot de passe n'est inclus. L'export sert au suivi des heures de l'équipe par la Direction.

## 2. Contrôles vérifiés

1. **Accès refusé par défaut et RBAC** :
   - `@Roles(Role.DIRECTION)` sur la route d'export. La Réception (même si elle consulte le planning global) et tous les autres rôles reçoivent `403 Forbidden`.
   - Sans jeton valide → `401`.
   - Côté interface, le bouton n'est rendu que pour `isDirector()` ; le service front traite aussi un `403` renvoyé par le serveur (défense en profondeur, pas de simple masquage visuel).
2. **Validation stricte des entrées** (`ValidationPipe whitelist + forbidNonWhitelisted`) :
   - `from` et `to` obligatoires, format `YYYY-MM-DD` ;
   - dates calendaires réellement existantes (rejet de `2026-02-31`) ;
   - `from <= to` ;
   - période limitée à **31 jours** ;
   - paramètre supplémentaire refusé (`400`).
3. **Hors ligne** : l'export nécessite le serveur (génération serveur). Hors ligne, le service front affiche « L'export PDF des heures du personnel nécessite une connexion au serveur. » et ne met rien en file d'attente. Aucune donnée d'heures n'est écrite dans IndexedDB, `localStorage` ou `sessionStorage`.
4. **Requêtes SQL** : `prisma.workShift.findMany` (paramétré), aucun SQL brut concaténé. Les employés désactivés/supprimés sont exclus.
5. **Anti-abus / intégrité** : `400` explicite si la période ne contient aucun service (aucun PDF vide), limitation de la taille de la période, aucune écriture en base liée à la génération mis à part le journal d'audit.
6. **Réponse binaire maîtrisée** :
   - `Content-Type: application/pdf` (ou `application/octet-stream` en mode `fetch`), `Content-Length`, `Cache-Control: no-store` ;
   - nom de fichier fixé par le serveur : `heures-personnel-<from>_<to>.pdf` (aucune injection possible dans `Content-Disposition`) ;
   - mode `application/octet-stream` : nom exposé via `X-Export-Filename` et validé côté front (`^[a-zA-Z0-9_.-]+$`).
7. **Traçabilité** : chaque export écrit une entrée **chaînée SHA-256** dans `audit_log` avec l'action `STAFF_HOURS_EXPORT_PDF`, l'acteur, l'IP, la période, les compteurs (employés, services, minutes planifiées/effectuées, absences, remplacements), le nom du fichier et sa taille.
8. **Rendu** : texte PDFKB nettoyé (`pdfSafeText`), aucune donnée interpolée dans une commande PDF, pieds de page identifiant l'établissement et la période.

## 3. Tests automatisés

| Niveau | Fichier | Vérifications |
| --- | --- | --- |
| Unitaire | `packages/shared/src/__tests__/shifts.spec.ts` | Durées de service (jour, nuit après minuit), formatage « h min », rejet des horaires invalides |
| Unitaire | `apps/api/src/shifts/staff-hours-pdf.helper.spec.ts` | Agrégation par employé, absences/remplacements exclus des heures, totaux, tri, libellés, PDF `%PDF…%%EOF` valide |
| Intégration / sécurité | `apps/api/test/staff-hours-export.e2e-spec.ts` | PDF réel pour la Direction, 403 Réception et Ménage, 401 sans jeton, 400 dates inversées/inexistantes/période > 31 jours/paramètre inconnu/période vide, entrée d'audit chaînée |
| E2E Playwright | `apps/web/e2e/planning-personnel-export-pdf.spec.ts` | Téléchargement d'un PDF nommé pour la semaine affichée (Direction), absence du bouton pour la Réception, aucun bandeau d'erreur |

## 4. Risques résiduels

- Les « heures effectuées » reposent sur les statuts `EN_COURS`/`TERMINE` du planning : l'application ne dispose pas d'un pointage entrée/sortie. Le PDF l'explique explicitement en première page.
- Un service de 24 h (`heureDebut = heureFin`) est compté 24 h ; ce cas doit rester exceptionnel et relève de la responsabilité de la Direction qui planifie.
- L'audit contient le nom du fichier et des compteurs, jamais le contenu détaillé des services (minimisation).
