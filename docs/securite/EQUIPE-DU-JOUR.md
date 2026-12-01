# Sécurité et exploitation — Équipe du jour & ciblage par personne

- **Branche** : `feature/equipe-du-jour`
- **Périmètre** : Jours de travail (`04:00 -> 04:00`, heure de Dakar), absences et remplaçants, ciblage par personne en Cuisine, Technique et Ménage, fin de journée anticipée.

## 1. Reconnaissance d'identité et limite liée au partage de mot de passe

Le logiciel reconnaît chaque personne **uniquement grâce à son compte nominatif et à son mot de passe personnel** :

- **Si un employé prête son mot de passe ou laisse sa session ouverte à un collègue**, le logiciel ne peut pas deviner qui est physiquement devant l'écran : toute action effectuée avec cette session est attribuée au titulaire du compte.
- **Un compte par personne** : chaque cuisinier, agent de maintenance ou agent d'entretien doit disposer de son propre compte dans Administration → Comptes. Aucun jour de travail n'est coché par défaut à la création d'un compte.
- **Mot de passe personnel et secret** : ne jamais partager ni afficher un mot de passe entre collègues.
- **Journal des connexions et traçabilité nominative** : les connexions réussies/échouées, les changements de présence (`STAFF_ABSENCE_ADDED`, `STAFF_REPLACEMENT_ADDED`, `STAFF_END_OF_DAY`), les prises en charge de commandes (`priseEnChargeById` / `priseEnChargeByName`), les affectations de chambres et les interventions techniques sont journalisés en base avec l'identifiant et le nom du compte connecté.

## 2. Verrouillages côté serveur (source de vérité)

Toutes les vérifications reposent sur la base de données PostgreSQL et l'heure de service à Dakar (`Africa/Dakar`, bascule à `04h00`, aucune confiance dans l'horloge du navigateur) :

1. **Isolation hors service (`StaffAvailabilityGuard`)** :
   - Un compte Cuisine, Technique ou Ménage qui n'est pas de service (repos, marqué absent ou journée terminée) reçoit `403 Forbidden` sur les routes opérationnelles (`/api/restaurant/kitchen/*`, `/api/cuisine/stream`, `/api/rooms*`, `/api/notifications*`), ainsi que l'état `{ inService: false }` sur `/api/equipe-du-jour/moi`.
   - Lorsqu'un responsable enregistre une absence ou qu'un agent clique sur « Terminer ma journée », `SessionRevocationService.notifyUserRevoked` ferme immédiatement ses flux SSE ouverts.
2. **Isolation par personne sur les ressources ciblées** :
   - **Cuisine** : `GET /api/restaurant/kitchen/orders` et `GET /api/restaurant/orders/:id` renvoient uniquement les commandes ciblant l'utilisateur connecté ou les commandes partagées (`targetUserId = null`) ; l'accès direct à l'UUID d'une commande destinée à un autre cuisinier renvoie `403 Forbidden`. Un cuisinier ne reçoit ni prix FCFA ni nom du client.
   - **Technique** : les demandes d'intervention approuvées ciblées sur un technicien sont invisibles des autres techniciens ; l'accès direct par UUID renvoie `403 Forbidden`. Un membre de la Réception ou du Ménage ne peut pas se nommer lui-même comme technicien, et le Ménage ne voit ni ne choisit le technicien.
   - **Ménage** : les chambres `CLEANING` confiées à une personne donnée ne sont pas retournées aux autres agents d'entretien (`GET /api/rooms`, `GET /api/rooms/:id` → `403 Forbidden`).
3. **Droits stricts de planification** :
   - Seule la `DIRECTION` peut modifier les jours de travail (`workDays`) d'un compte (`403` pour les autres rôles).
   - Seules `DIRECTION` et `RECEPTION` consultent la carte « Équipe du jour », enregistrent absences/remplacements et confient une chambre (`POST /api/equipe-du-jour/*`).
   - Les comptes Cuisine/Technique/Ménage ne disposent d'aucun bouton ou endpoint pour s'activer eux-mêmes lorsqu'ils sont hors service.
