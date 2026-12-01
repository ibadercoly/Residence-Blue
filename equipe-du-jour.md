# Prompt : équipe du jour et informations ciblées (branche feature/equipe-du-jour)

Mode autonome, aucune question. Branche feature/equipe-du-jour depuis la branche principale à jour. Concerne le
CIBLAGE des informations par personne de service, pour les comptes Cuisinier, Technique et Ménage. Ne modifie ni la
facturation, ni les règles d'états des commandes, ni les droits existants. N'affiche jamais le contenu des .env.
Lis d'abord le code réel (profils et accès, écrans Cuisine, Technique et Chambres du ménage, flux temps réel,
cloche, formulaire d'envoi en cuisine, page Modifier d'un compte dans Administration) et dis en 6 lignes ce qui
existe déjà. Si un écran (Technique, Ménage) n'est pas encore fusionné, applique la règle à ce qui existe et dis-le
dans le résumé. Procède en TROIS commits (1 données et règles serveur, 2 Administration et carte « Équipe du jour »,
3 ciblage dans les trois écrans), tests verts après chacun.

## PROBLÈME
Tous les comptes d'un même métier reçoivent les mêmes informations. Exemple : deux cuisiniers, Moussa travaille
aujourd'hui et Halima ne travaille pas. L'assistant envoie une commande pour Moussa, mais Halima la voit aussi. Même
problème pour les comptes Technique et Ménage. Les informations doivent être CIBLÉES.

## 1. ÉQUIPE DU JOUR : QUI TRAVAILLE AUJOURD'HUI (décidé par la direction, JAMAIS par la personne)
- Aucun bouton « Je prends mon service » : une personne ne peut pas se mettre en service toute seule, ni par
  l'interface ni par un appel direct à l'API.
- Jours de travail : dans Administration, page « Modifier » d'un compte Cuisinier, Technique ou Ménage, section
  « Jours de travail » avec sept grandes cases (lundi à dimanche). Réservé à la direction (403 sinon, appels
  directs compris). Par défaut aucun jour n'est coché : un compte n'est jamais en service tant que la direction n'a
  pas rempli ses jours. Les jours sont fixes d'une semaine à l'autre dans cette version.
- Un compte est « En service » pendant la journée de service (de 04:00 à 04:00, heure de Dakar) si son jour de
  travail est coché, OU si la réception ou la direction l'a ajouté comme « Remplaçant aujourd'hui », ET s'il n'est pas
  marqué « Absent aujourd'hui ». Le serveur recalcule cet état à chaque requête, à partir de la base et de la date de
  Dakar, jamais depuis une donnée envoyée par le navigateur. Rien à réinitialiser : à 04:00, les exceptions de la
  veille n'ont plus d'effet.
- Carte « Équipe du jour » sur l'écran Accueil (réception et direction seulement, aucune nouvelle entrée de menu) :
  trois lignes (Cuisine, Technique, Ménage) avec les noms et leur état, un bouton « Absent aujourd'hui » par
  personne en service, un bouton « Ajouter un remplaçant » (choix d'un compte du même métier), et un message orange
  visible « Personne n'est en service en cuisine » quand c'est le cas.
- Toute exception (absent, remplaçant) est écrite dans le journal d'actions avec qui l'a faite, et notifiée dans la
  cloche de la réception et de la direction (« Halima est ajoutée comme remplaçante en cuisine aujourd'hui »).
- Une personne non en service qui se connecte voit seulement : « Vous n'êtes pas prévu aujourd'hui. Si vous
  remplacez quelqu'un, demandez à la réception. » Aucune commande, panne ni chambre, aucun bouton d'activation.
- Bouton « Terminer ma journée » (avec confirmation) pour la personne en service : il ne fait que retirer son propre
  accès ; les commandes ou problèmes en cours redeviennent visibles par les autres personnes de service, avec la
  fenêtre « Vous avez 2 commandes en cours. Elles seront proposées aux autres personnes de service. »
- Migration Prisma sans perte : jours de travail par compte, exceptions du jour (absence, remplacement, qui, quand),
  personne ciblée sur les commandes, les pannes et les chambres.

## 2. CIBLAGE
- Commande envoyée en cuisine : par défaut « Pour : tous les cuisiniers en service ». S'il n'y en a qu'un, le nom
  s'affiche (« Pour : Moussa ») sans clic en plus. S'il y en a plusieurs, un petit choix « Tous » ou un nom, visible
  dans la prise de commande. Si on choisit un nom, SEULE cette personne reçoit la commande ; sinon tous les cuisiniers
  en service la voient, le premier qui l'accepte la prend et les autres la voient « Pris par Moussa ».
- Pannes de chambre : elles vont aux comptes Technique en service ; le signalement peut viser une personne précise
  (réception ou direction), sinon tous les techniciens en service.
- Chambres à nettoyer : visibles par tous les comptes Ménage en service ; la réception ou la direction peut
  « Confier à : [nom] » une chambre : alors seule cette personne la voit, les autres ne voient que les chambres sans
  responsable.
- PERSONNE EN SERVICE : la commande, la panne ou la chambre n'est visible par AUCUN compte du métier (un compte non
  prévu ne voit jamais rien, même en cas de besoin). Elle reste en attente, l'assistant voit « Aucun cuisinier n'est
  en service : la commande attend » avec un bouton « Prévenir la réception », et la réception et la direction
  reçoivent une alerte (cloche, son) avec le raccourci « Ajouter un remplaçant ». Dès qu'un remplaçant est ajouté,
  il reçoit tout ce qui attend.
- Si la personne ciblée n'est plus en service (absente, fin de journée), la commande revient à « tous les comptes en
  service » avec un message clair ; s'il n'y en a aucun, la règle ci-dessus s'applique.
- La carte de suivi de l'assistant écrit le nom : « Moussa prépare 1 Thiéboudienne, prête vers 17:04 ».

## 3. CONFIDENTIALITÉ (côté serveur, jamais seulement dans l'interface)
- Un compte hors service ou non ciblé ne reçoit ni les lignes de l'API, ni les événements temps réel (flux filtré par
  personne), ni les notifications de la cloche. Une requête directe sur l'identifiant d'une commande, d'une panne ou
  d'une chambre qui ne le concerne pas renvoie 403.
- Devenir absent, terminer sa journée ou être désactivé ferme tout de suite le flux temps réel de cette personne.
- Un compte Cuisinier ne voit jamais de prix ni de nom de client, comme avant.
- Le serveur applique toutes ces règles ; le navigateur n'en décide aucune.
- Limite à documenter dans docs/securite/EQUIPE-DU-JOUR.md : la personne est reconnue par son compte et son mot de
  passe ; un mot de passe prêté ne peut pas être détecté (un compte par personne, mot de passe personnel, journal des
  connexions avec le nom).

## TESTS (base de test séparée ; Playwright avec trois navigateurs : assistant, cuisinier A, cuisinier B ; les
## comptes de test sont créés par les tests, aucun nom en dur dans le code)
- Cuisinier A prévu aujourd'hui, cuisinier B non : commande envoyée, A la voit en moins de 2 s, B ne reçoit rien
  (API, flux, cloche) et voit « Vous n'êtes pas prévu aujourd'hui ».
- Une personne non prévue ne peut pas se mettre en service (aucune route ; appel direct refusé en 403).
- « Absent aujourd'hui » retire l'accès tout de suite (API, flux, cloche) ; un remplaçant reçoit les commandes qui
  attendent ; les exceptions n'ont plus d'effet après 04:00 de Dakar ; seule la direction modifie les jours de
  travail (403 pour la réception) ; chaque exception est dans le journal et dans la cloche.
- Commande ciblée sur A invisible pour B même si B est de service ; commande prise par A : B la voit « Pris par A » ;
  personne en service : la commande attend, visible par aucun compte du métier, alerte à la réception ; A termine sa
  journée avec une commande en préparation : elle redevient disponible pour les autres.
- Même scénario pour deux comptes Technique et deux comptes Ménage (dont « Confier à ») ; accès direct par
  identifiant à l'élément d'un autre refusé en 403 ; carte « Équipe du jour » réservée à la réception et à la
  direction ; le cuisinier ne reçoit toujours ni prix ni nom de client ; scrollWidth <= clientWidth à 360, 768, 1024 et
  1440 px ; captures d'écran. Lance lint, tests et build à chaque commit, résume en trois lignes (un par commit), et ne
  fusionne rien avant ma validation.
