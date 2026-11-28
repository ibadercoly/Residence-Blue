# Prompt : réservation de la salle de séminaire (branche feature/salle-seminaire)

Mode autonome, aucune question. Branche feature/salle-seminaire depuis la branche principale à jour. Prérequis : le
lot « tarifs et location » est fusionné (catalogue de prestations avec la salle de séminaire et les pauses).
S'il ne l'est pas, dis-le et arrête-toi. Concerne UNIQUEMENT la réservation de la salle de séminaire. Ne
modifie ni les réservations de chambres, ni le calcul de la TVA, ni la numérotation des factures. N'affiche
jamais le contenu des .env. Procède en TROIS commits (1 données et règles, 2 calendrier et formulaire, 3 facturation
et information de la cuisine), tests verts après chacun. Avant de commencer, lis le code réel (planning,
réservations, prestations, facturation, accueil, écran Cuisine, notifications) et dis en 6 lignes ce que tu
réutilises pour ne rien refaire en double.

## CONTEXTE
L'hôtel a UNE seule salle de séminaire, louée assez souvent, à la journée : 100 000 FCFA par journée, pause-café
3 000 FCFA par personne, pause déjeuner 7 000 FCFA par personne (1 plat au menu) ou 10 000 FCFA par personne
(2 plats en buffet) : prix pris dans le catalogue de prestations, jamais écrits en dur. La salle n'est PAS une
chambre : pas de check-in, de nettoyage, de panne ni de taxe de séjour. Les utilisateurs sont novices : le
minimum de fonctions, compris tout de suite, mots simples en français.

## COMMIT 1 : DONNÉES ET RÈGLES
- Modèle (migration Prisma SANS perte) : réservation de salle avec client ou entreprise (réutilise la fiche
  client si elle gère déjà les entreprises ; sinon nom et téléphone), objet (facultatif), date de début et date
  de fin (au moins un jour), nombre de participants, pause-café oui ou non (appliquée chaque jour), pause
  déjeuner (aucune, menu 1 plat, buffet 2 plats), prix figé à la création (lignes calculées depuis le
  catalogue), état (Provisoire, Confirmée, Annulée), motif d'annulation, auteur et dates, facture liée.
- RÈGLE PRINCIPALE : la salle ne peut être réservée qu'une fois par jour. Une réservation Provisoire ou
  Confirmée occupe ses jours ; une réservation Annulée les libère. Le refus de double réservation est garanti
  EN BASE (contrainte d'exclusion sur la plage de dates, comme pour les chambres) ET dans une transaction côté
  serveur, avec le message « La salle est déjà réservée du 12 au 13 déc. par [nom]. ». Le nom n'est montré
  qu'aux profils qui ont accès au Planning.
- Prix : total = (salle + pause-café x participants + pause déjeuner x participants) x nombre de jours, avec les
  prix du catalogue au moment de la création, FIGÉ ensuite (une modification des tarifs ne change pas une
  réservation existante). Le serveur calcule, il ne fait jamais confiance à un prix envoyé par le navigateur.
  Prix modifiable à la main par la DIRECTION seulement, avec motif obligatoire et journal.
- Transitions : Provisoire vers Confirmée, et Provisoire ou Confirmée vers Annulée (avec motif). Pas de
  suppression. Chaque événement est écrit dans le journal d'actions. Fuseau Africa/Dakar pour tous les jours.
- Droits : lire avec l'accès Planning en lecture ; créer, modifier, confirmer, annuler avec l'accès Planning en
  modification ; les montants seulement avec « Voir les montants » ; 403 pour les autres profils, appels
  directs compris. Le ménage, la cuisine et le technicien n'y ont pas accès.

## COMMIT 2 : CALENDRIER ET FORMULAIRE (dans le Planning, aucune nouvelle entrée de menu)
- En haut de l'écran Planning, deux grands boutons côte à côte : « Chambres » (écran actuel, inchangé) et
  « Salle de séminaire ». Le choix est mémorisé.
- Vue « Salle de séminaire » : calendrier d'un mois, une case par jour, navigation mois précédent et suivant et
  « Aujourd'hui » (date de Dakar). Les jours réservés sont colorés avec le nom du client ou de l'entreprise et
  un mot (« Confirmée » ou « Provisoire », jamais la couleur seule) ; un séminaire sur plusieurs jours forme une
  bande continue. Les jours passés sont atténués. Aucun défilement horizontal à 360, 768, 1024 et 1440 px
  (sur téléphone : liste de jours du mois).
- Toucher un jour libre ouvre le formulaire (page ou fenêtre claire), tout visible : client ou entreprise,
  date de début et de fin, nombre de participants, pause-café (oui, non), pause déjeuner (aucune, menu 1 plat,
  buffet 2 plats), état (Provisoire ou Confirmée), et une ligne de prix qui se calcule en direct :
  « Salle 100 000 + café 20 x 3 000 + déjeuner 20 x 7 000 = 300 000 FCFA par jour, 2 jours : 600 000 FCFA »
  (valeurs lues dans le catalogue, montrées seulement aux comptes qui ont « Voir les montants »). Si les
  dates choisies chevauchent une réservation, le message de refus s'affiche tout de suite et l'enregistrement
  reste désactivé.
- Toucher un jour réservé ouvre le détail avec les boutons visibles « Modifier », « Confirmer » (si
  provisoire), « Annuler la réservation » (motif obligatoire) et, une fois le séminaire passé, « Facturer »
  (commit 3). Aucun menu caché.

## COMMIT 3 : FACTURATION ET INFORMATION DE LA CUISINE
- « Facturer » crée dans Facturation la note ou la facture d'entreprise correspondante avec les lignes de
  prestations (salle x jours, pause-café, pause déjeuner) en réutilisant la logique existante (numérotation
  sans trou, TVA, paiements partiels, acomptes si elle existe) et lie la facture à la réservation. Une
  réservation ne peut être facturée qu'une fois ; une réservation annulée ne peut pas l'être.
- Cuisine : le jour d'un séminaire confirmé avec pause déjeuner, l'écran du cuisinier affiche en haut une ligne
  « Aujourd'hui : séminaire, 20 pauses déjeuner (menu 1 plat) » (jamais le nom de l'entreprise ni de prix),
  et une pastille semblable pour la pause-café. La veille à 17 h (heure de Dakar), la réception et la direction
  reçoivent dans la cloche : « Demain : séminaire, salle réservée, 20 participants, pause-café et déjeuner
  (menu) ». Accueil : une seule ligne « Séminaire aujourd'hui : [entreprise], 20 personnes » seulement s'il y en
  a un, sans changer la mise en page.
- Écris docs/salle-seminaire/A-VALIDER.md : questions pour la directrice, chacune avec la valeur utilisée par
  défaut : (1) capacité maximale de la salle (nombre de participants), (2) heures d'ouverture et demi-journée
  possible ? (3) acompte à la réservation et frais en cas d'annulation ? (4) la pause-café et le déjeuner sont-ils
  les mêmes chaque jour d'un séminaire de plusieurs jours ? (5) la salle est-elle louée aussi pour d'autres
  événements ? (6) la TVA s'applique-t-elle aux prestations de la salle ? Ne bloque rien en attendant les
  réponses.

## TESTS (base de test séparée, jamais la base de développement ; Playwright)
Réservation simple, réservation sur plusieurs jours ; double réservation du même jour refusée (serveur ET base,
y compris deux requêtes simultanées : une seule réussit) ; chevauchement partiel refusé ; réservation annulée
libère les jours ; Provisoire puis Confirmée ; prix égal aux prix du catalogue, figé après changement des
tarifs ; prix à la main refusé pour la réception et accepté pour la direction avec motif ; fuseau de Dakar
(minuit) ; droits : 403 pour ménage, cuisinier, technicien, comptable sans accès au Planning ; facturation
unique, lignes et totaux exacts, facture liée ; réservation annulée non facturable ; ligne du jour dans l'écran
Cuisine sans nom ni prix, et pas dans le flux du cuisinier ; message de la veille dans la cloche ; calendrier
sans défilement horizontal aux 4 largeurs ; captures d'écran du calendrier, du formulaire et du détail. Lance
lint, tests et build à chaque commit, résume en trois lignes (un par commit), et ne fusionne rien avant ma
validation.
