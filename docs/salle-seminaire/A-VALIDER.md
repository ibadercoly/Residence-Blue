# Points à valider avec la directrice — Salle de séminaire

Ce document regroupe les **6 questions** à confirmer auprès de la directrice de Résidence Blue, avec la **valeur par défaut actuellement appliquée par le logiciel** afin de permettre une utilisation immédiate sans blocage.

---

### 1. Capacité maximale de la salle
- **Question** : Quel est le nombre maximal de participants autorisé dans la salle de séminaire ?
- **Valeur utilisée par défaut** : Minimum `1` participant, plafond technique `500` (sans blocage métier strict tant que la capacité officielle n'est pas fixée).

### 2. Horaires d'ouverture et location à la demi-journée
- **Question** : Quelles sont les heures d'ouverture de la salle, et proposez-vous la location à la **demi-journée** (ou deux événements le même jour) ?
- **Valeur utilisée par défaut** : Location à la **journée entière uniquement** : une seule réservation active (`Provisoire` ou `Confirmée`) par jour civil (fuseau `Africa/Dakar`), garantie par contrainte en base de données.

### 3. Acompte à la réservation et frais d'annulation
- **Question** : Demandez-vous un **acompte** lors de la confirmation d'un séminaire et appliquez-vous des **frais en cas d'annulation tardive** ?
- **Valeur utilisée par défaut** : Aucun acompte bloquant à la réservation ; la facturation génère une note/facture dans Facturation qui supporte déjà les **acomptes et paiements partiels**. L'annulation requiert un **motif obligatoire**, libère immédiatement les jours et ne crée pas de frais automatiques.

### 4. Pause-café et pause déjeuner sur un séminaire de plusieurs jours
- **Question** : Sur un séminaire de plusieurs jours, la pause-café et la pause déjeuner sont-elles identiques chaque jour, ou peuvent-elles varier d'un jour à l'autre ?
- **Valeur utilisée par défaut** : Les options choisies (**pause-café** oui/non et **pause déjeuner** aucune / menu 1 plat / buffet 2 plats) sont appliquées **chaque jour** de la période réservée (`total = (salle + café × participants + déjeuner × participants) × nombre de jours`).

### 5. Autres événements dans la salle
- **Question** : La salle de séminaire est-elle également louée pour d'autres types d'événements (réunions privées, cocktails, cérémonies) avec une tarification différente ?
- **Valeur utilisée par défaut** : Tarif unique du catalogue **Salle de séminaire** (`100 000 FCFA / journée`), avec un champ libre **Objet** (facultatif) et la possibilité pour la **Direction uniquement** de fixer un prix manuel avec **motif obligatoire** et trace dans le journal d'actions.

### 6. Application de la TVA sur les prestations de la salle
- **Question** : Les tarifs affichés pour la salle de séminaire (`100 000 FCFA`) et les pauses (`3 000`, `7 000`, `10 000 FCFA`) sont-ils soumis à la TVA (TTC ou HT) ?
- **Valeur utilisée par défaut** : Logique existante de Facturation conservée sans modification (montants traités en **TTC** avec extraction de la TVA au taux configuré dans Paramètres, et **zéro taxe de séjour** car la salle n'est pas une chambre).
