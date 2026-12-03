RAPPORT DE CHASSE AUX BUGS AVANT MISE EN EXPLOITATION - RESIDENCE BLUE (THIES)
Date : 2 decembre 2026 - Branche analysee : master (commit 5463fbb) via docs/avant-R
Portee : audit complet en lecture seule (code reel, base de test, API et navigateur).

1. VERDICT EN 10 LIGNES

1. NON : l'application ne doit pas etre utilisee demain sans corriger d'abord les bugs graves.
2. Le coeur du metier existe et plusieurs ecrans tournent bien, mais des failles coutent cher.
3. L'argent encaisse, les factures et les rapports presentent des ecarts prouves en FCFA.
4. Plusieurs ecrans bloquent des employes ou saturent le serveur par une boucle d'erreurs.
5. Deux boutons majeurs de l'Accueil (Arrivee et Depart) sont encore des maquettes fictives.
6. Bug grave 1 : une commande chambre avant Facturation efface les nuitees et la taxe sejour.
7. Bug grave 2 : Cuisinier et Comptable envoient 100 erreurs 403 par seconde au serveur.
8. Bug grave 3 : la Reception peut mettre un sejour a 0 FCFA et changer les prix des chambres.
9. Bug grave 4 : tout compte connecte peut changer son mot de passe sans connaitre l'ancien.
10. Bug grave 5 : le mode hors ligne perd les reservations et l'export general est 100% faux.

2. COMMENT LE RAPPORT A ETE FAIT

Avant de lire la suite, voici le sens simple des quelques mots techniques utilises dans ce
rapport :
- API : le programme serveur qui recoit les actions des ecrans et enregistre dans la base.
- Base de donnees : le classeur numerique (PostgreSQL) qui garde clients, chambres et factures.
- Temps reel (SSE) : liaison permanente qui met a jour un ecran sans recharger la page.
- Hors ligne (cache / outbox) : sauvegarde locale sur l'appareil quand internet coupe, envoyee
  ensuite.
- Jeton de session (JWT) : carte temporaire prouvant qu'une personne est connectee.
- Migration : script automatique qui met a jour la structure de la base de donnees.
- HT / TTC / TVA : montant hors taxes, montant toutes taxes comprises, taxe sur la valeur ajoutee.
- IDOR : faille ou une personne accede aux donnees d'un collegue en changeant un numero dans
  l'adresse.
- Nginx : serveur place devant l'application qui distribue les pages web et transmet les appels.

Ce qui a ete lu, execute et verifie sur la base de TEST separee (residence_blue_e2e) :
  1. Etat reel du depot Git : verification des branches fusionnees ou non. Quatre branches locales
  ne sont pas fusionnees dans master, notamment feature/pannes-technique (table room_problems) et
  fix/icone-couleur-parametres. Les fichiers de configuration secrets (.env) n'ont jamais ete
  affiches et la base de developpement n'a jamais ete touchee.
  2. Lecture complete du code reel : backend NestJS (tous les modules, gardes de droits,
  facturation, rapports, exports, reservations, chambres, restaurant, planning, seminaires,
  notifications), code partage, frontend Angular (ecrans, services, mode hors ligne), migrations
  Prisma et nginx.conf.
  3. Qualite et tests automatises lances sur le dernier commit de master (5463fbb) :
  - Lint (verification du code) : reussi, 0 erreur (shared, api, web).
  - Build (compilation complete) : reussi (shared, api, web).
  - Tests unitaires : 53 suites reussies sur 53 (325 tests reussis, 0 echec, 0 ignore).
  - Tests d'integration API (base de test) : 27 suites reussies, 1 en echec (166 tests reussis, 1
    echec dans restaurant-v3.e2e-spec.ts ligne 565 : prise en charge double en cuisine).
  - Scripts de securite photos et budgets de taille : reussis (avertissement : 30 images > 80 Ko).
  - Tests navigateur Playwright sur 14 parcours de bout en bout (base de test) : 27 tests reussis,
    9 en echec (certains revelent des bugs reels, d'autres sont des tests devenus obsoletes). Plus
    13/13 reussis juste avant sur Administration, Equipe du jour, Menage et Planning personnel.
  4. Rejeu dynamique sur mesure (base de test, captures stockees hors projet dans le dossier
  temporaire) : 23 sondes API et SQL directes reproduisant les failles et comparant les chiffres
  des rapports a la base ; parcours navigateur pour 7 profils (Directrice, Reception, Assistant
  restaurant, Cuisinier, Menage, Technique, Comptable) ; controle d'affichage aux 5 largeurs (360,
  768, 1024, 1280 et 1440 px).

Etat resume des 15 parcours verifies :
- Connexion et blocage : fonctionne avec defauts (changement de mot de passe sans ancien mot de
  passe, contournement IP, test E2E obsolete).
- Creation et modification de comptes : fonctionne avec defauts (desactiver un employe ne libere
  pas ses taches en cours).
- Reservation (creation, modification, annulation, conflits) : casse (Prolonger perdu, Modifier en
  conflit 409, annulation laisse chambre occupee et facture due, reception peut mettre total a 0).
- Tarifs et prix : fonctionne avec defauts (Reception peut modifier les prix chambre via API,
  fuite prix vers Menage).
- Check-in et check-out : casse (boutons Accueil fictifs Mamadou Diop / Jean-Paul Mercier,
  check-out API sans payer, check-in possible en chambre sale ou en panne).
- Facture, paiements et cloture de caisse : casse (nuitees effacees apres commande chambre, avoir
  negatif, annulation commande payee bloquee, double paiement possible en concurrence, archives
  Excel avec ?).
- Restaurant (chambre, table, a emporter, plat manquant, service) : fonctionne avec defauts
  (contournement droits payer/annuler, plats libres 0 FCFA, TVA figee a 10 %, double encaissement
  possible).
- Cuisine : fonctionne avec defauts (double prise en charge possible, 197 erreurs 403 en 1,5 s qui
  saturent le serveur, bandeau 0 cles).
- Notifications et cloche : fonctionne avec defauts (Tout marquer lu oublie les pannes, personnel
  de terrain en 403, route interventions/notifications en 404).
- Menage et pannes : fonctionne avec defauts (Menage fiable a l'usage, mais Technique bloque en
  403 sur son profil/temps reel et sans flux SSE chambres, branche pannes-technique non
  fusionnee).
- Planning de l'equipe et Equipe du jour : fonctionne avec defauts (ecran propre et fiable en
  usage normal, mais fuite GET /shifts a tous les employes, absence Planning ne libere pas les
  taches).
- Salle de seminaire : fonctionne avec defauts (calendrier, devis et bandeau cuisine fiables ;
  mais prix negocie ecrase en modification et frais de service mal appliques).
- Rapports et exports PDF et Excel : casse (exports generaux 100 % fictifs, CA incluant les notes
  non emises, ecarts avec Accueil et Cloture, 12 mois compare 336 jours a 365).
- Administration et parametres : fonctionne avec defauts (anciennes coordonnees fiscales dans le
  code de secours, mot de passe Direction en dur dans seed.ts).
- Apparence, navigation et hors ligne : casse (lien mobile Resas en erreur, recherche globale
  muette, hors ligne casse pour reservations et factures, Nginx coupe le temps reel).

3. TABLEAU DE BORD

Total des bugs constates et prouves : 48

Par gravite :
- BLOQUANT (empeche de travailler, fausse l'argent ou fuite de donnees) : 23
- IMPORTANT (gene forte ou risque reel) : 17
- MINEUR (confort, finition, dette technique) : 8

Par domaine :
- Securite et droits : 11
- Facturation et calculs : 9
- Parcours exploitation : 7
- Synchronisation et fiabilite : 6
- Interface et ergonomie : 5
- Donnees et migrations : 4
- Rapports et exports : 2
- Hors ligne et fiabilite : 2
- Qualite du code : 2

Par certitude :
- Reproduit en direct (Playwright, API, SQL ou echec de test) : 25
- Prouve par lecture directe du code source : 23
- A confirmer : 0

4. LISTE DES BUGS

BUG-001 - Une commande restaurant mise sur la chambre efface les nuitees et la taxe de sejour
Gravite : BLOQUANT
Ce qui se passe : Si un client reserve sans acompte puis commande un plat mis sur sa chambre avant
  que la reception n'ouvre Facturation, seule la ligne restaurant est creee sur la note. Les
  nuitees d'hotel et la taxe de sejour ne sont jamais ajoutees. Par exemple, un sejour de 74 000
  FCFA avec un plat a 4 500 FCFA sort au depart avec une note de 4 500 FCFA seulement.
Comment le voir : 1. Connectez-vous en Reception et creez un sejour de 2 nuits sans acompte en
  statut En sejour. 2. En Assistant restaurant, envoyez une commande Chambre (ROOM_CHARGE) de 4
  500 FCFA. 3. Ouvrez Facturation (Comptoir). Resultat obtenu : la note affiche 4 500 FCFA
  (categorie RESTAURANT seule). Resultat attendu : 78 500 FCFA (hebergement + taxe de sejour +
  restaurant).
Qui est touche : Directrice, Reception, Comptable ; tres frequent (a chaque client sans acompte
  qui commande au restaurant).
Preuve : Reproduit sur base de test (reservation 74 000 FCFA -> facture finale 4 500 FCFA,
  categories [RESTAURANT]). Code : apps/api/src/restaurant/restaurant.service.ts lignes 1264-1290
  et apps/api/src/billing/billing.service.ts lignes 387-395, 514-536.
Cause probable : La commande chambre cree une facture rattachee au sejour avant Facturation ;
  ensuite, la synchronisation Facturation ignore toute reservation qui possede deja une facture
  (filtre invoices none).
Risque pour l hotel : Perte directe et silencieuse de la totalite du prix des chambres sur ces
  sejours.
Correction proposee : Creer la note de sejour complete des le check-in (ou verifier l'absence de
  ligne HEBERGEMENT plutot que l'absence de facture). Effort : moyen. Test a ajouter : test
  d'integration reservation sans acompte + commande chambre + controle des lignes de facture.
Certitude : reproduit

BUG-002 - Boucle infinie de requetes 403 chez Cuisinier, Comptable et Technique saturant le
serveur
Gravite : BLOQUANT
Ce qui se passe : Des qu'un Cuisinier ou un Comptable ouvre son ecran, son navigateur envoie en
  boucle environ 100 requetes refusees (403) par seconde vers l'API des chambres. En 1,5 seconde
  de test, un Cuisinier a genere 197 erreurs 403 et un Comptable 151 erreurs 403. Chez le profil
  Technique, cette boucle efface aussi la liste de ses chambres a l'ecran.
Comment le voir : 1. Connectez-vous avec un compte Cuisinier ou Comptable. 2. Ouvrez les outils
  reseau du navigateur (F12 onglet Reseau) sur /cuisine ou /tableau-de-bord. Resultat obtenu :
  rafale ininterrompue d'appels 403 sur /api/rooms et /api/rooms/interventions. Resultat attendu :
  aucun appel vers les chambres pour un profil sans droit chambres.
Qui est touche : Cuisinier, Comptable, Technique, et indirectement tout l'hotel (saturation du
  serveur Docker limite a 300 Mo).
Preuve : Reproduit dans Playwright sur base de test : Cuisinier = 197 appels 403 en 1,5 s (99
  /api/rooms + 98 /api/rooms/interventions), Comptable = 151 appels 403 (149 interventions + 2
  reservations). Code : apps/web/src/app/core/services/rooms.service.ts lignes 243-255, 325-331 et
  1394-1404.
Cause probable : RoomsService lance un effect Angular qui appelle /api/rooms sans verifier le
  droit chambres ; sur erreur 403, il recharge myStatus(), ce qui change le signal et relance
  immediatement le meme effect en boucle infinie.
Risque pour l hotel : Ralentissement grave ou plantage memoire du serveur en pleine journee
  d'exploitation.
Correction proposee : Verifier hasScreen(chambres, LECTURE) dans RoomsService avant tout appel
  reseau et ne jamais rappeler getMyStatus() en boucle sur un 403. Effort : petit. Test a
  ajouter : test Playwright verifiant 0 appel 403 apres connexion Cuisinier, Comptable et
  Technique.
Certitude : reproduit

BUG-003 - Boutons Arrivee (Check-in) et Depart (Check-out) de l'Accueil sont factices
Gravite : BLOQUANT
Ce qui se passe : Sur la page d'accueil, deux des cinq gros boutons principaux sont encore relies
  a de fausses donnees de maquette. Cliquer sur Arrivee demande toujours de confirmer M. Mamadou
  Diop en Suite 301, et Depart propose Jean-Paul Mercier en Chambre 101. Confirmer affiche un
  message vert mais n'enregistre strictement rien en base.
Comment le voir : 1. Connectez-vous en Directrice ou Reception sur /tableau-de-bord. 2. Cliquez
  sur Arrivee (Check-in) puis sur Depart (Check-out). Resultat obtenu : fenetres affichant Mamadou
  Diop et Jean-Paul Mercier, sans effet reel. Resultat attendu : liste des vraies arrivees et
  vrais departs du jour relies a l'API.
Qui est touche : Directrice et Reception ; quotidien (ecran principal de l'application).
Preuve : Reproduit dans Playwright sur /tableau-de-bord (capture temporaire
  bug-accueil-fake-arrival.png). Code :
  apps/web/src/app/features/dashboard/pages/dashboard-page/dashboard-page.component.ts lignes
  220-239 et 398-424.
Cause probable : Anciens boutons de demonstration laisses en dur dans openArrivalModal() et
  openDepartureModal() sans appel aux services Planning ou Facturation.
Risque pour l hotel : Un receptionniste pense avoir enregistre un client ou un depart alors que la
  chambre et la facture n'ont pas bouge.
Correction proposee : Relier ces boutons aux vrais sejours attendus du jour (ou rediriger vers
  Planning / Comptoir filtre sur arrivees ou departs du jour). Effort : moyen. Test a ajouter :
  test E2E verifiant qu'aucun nom fictif n'apparait et que l'action persiste en base.
Certitude : reproduit

BUG-004 - Tout utilisateur connecte peut changer son mot de passe sans connaitre l'ancien
Gravite : BLOQUANT
Ce qui se passe : La route prevue pour le premier changement de mot de passe obligatoire ne
  verifie pas si le compte doit vraiment changer son mot de passe, et rend l'ancien mot de passe
  facultatif. Si la Directrice laisse son ecran deverrouille 10 secondes, n'importe qui peut
  remplacer son mot de passe sans connaitre l'ancien ni son code de double authentification.
Comment le voir : 1. Connectez-vous avec un compte Directrice deja actif (mustChangePassword a
  faux). 2. Envoyez un appel POST /api/auth/change-initial-password contenant uniquement un
  newPassword. Resultat obtenu : reponse 200 OK et mot de passe change. Resultat attendu : refus
  403 ou exigence stricte de l'ancien mot de passe.
Qui est touche : Tous les profils, en particulier la Directrice et la Comptable.
Preuve : Reproduit en direct sur la base de test (POST /api/auth/change-initial-password sans
  currentPassword -> HTTP 200). Code : apps/api/src/auth/auth.service.ts lignes 669-721 et
  apps/api/src/auth/dto/auth.dto.ts lignes 68-78.
Cause probable : Absence de verification if (!user.mustChangePassword) dans
  changeInitialPassword() et champ currentPassword declare optionnel.
Risque pour l hotel : Prise de controle complete du compte Directrice depuis un poste laisse
  ouvert ou une session volee.
Correction proposee : Refuser /change-initial-password si mustChangePassword est faux, et creer
  une route separee exigeant obligatoirement le mot de passe actuel (plus le code 2FA si actif).
  Effort : petit. Test a ajouter : test de securite API verifiant le rejet 403 quand
  mustChangePassword est faux.
Certitude : reproduit

BUG-005 - La Reception peut modifier les prix des chambres, la categorie et forcer leur statut
Gravite : BLOQUANT
Ce qui se passe : Un compte Reception peut appeler la route de modification d'une chambre pour
  baisser son tarif (par exemple 12 345 FCFA au lieu de 35 000 FCFA), changer sa categorie, la
  desactiver, ou la passer directement en Libre sans menage ni validation de panne. Le commentaire
  du code dit Reserve Direction, mais la protection autorise la Reception.
Comment le voir : 1. Connectez-vous en Reception. 2. Envoyez PATCH /api/rooms/<idChambre> avec
  pricePerNight a 12345 ou status a FREE. Resultat obtenu : 200 OK et prix enregistre en base.
  Resultat attendu : 403 Forbidden (action reservee a la Directrice).
Qui est touche : Directrice (controle des tarifs) et Reception.
Preuve : Reproduit en direct sur la base de test (Reception PATCH /api/rooms/:id { pricePerNight:
  12345 } -> HTTP 200, newPrice: 12345). Code : apps/api/src/rooms/rooms.controller.ts lignes
  270-304 et apps/api/src/rooms/rooms.service.ts lignes 629-641, 669.
Cause probable : PATCH et PUT /rooms/:id portent @Acces(chambres, ECRITURE) au lieu de
  directorOnly, et updateRoom ecrit status directement sans passer par la machine a etats ni par
  la validation Direction.
Risque pour l hotel : Fraude sur les tarifs des chambres, contournement du menage obligatoire et
  de la validation des pannes.
Correction proposee : Passer PATCH et PUT /rooms/:id en directorOnly et retirer le champ status de
  UpdateRoomDto (seul /rooms/:id/status doit changer le statut). Effort : petit. Test a ajouter :
  test securite API verifiant 403 pour Reception sur PATCH/PUT /rooms/:id.
Certitude : reproduit

BUG-006 - La Reception peut mettre le total d'une reservation a 0 FCFA et faire un depart sans
encaisser
Gravite : BLOQUANT
Ce qui se passe : Par appel direct sur la modification d'une reservation, un receptionniste peut
  fixer totalFcfa a 0 FCFA sans justification et annuler sans avoir le droit d'annulation. De
  plus, l'action check-out cote Planning passe la reservation en depart termine et libere la
  chambre meme si la note reste impayee ou si une commande cuisine est en cours.
Comment le voir : 1. Connectez-vous en Reception sur une reservation en cours de 74 000 FCFA non
  payee. 2. Appelez PATCH /api/reservations/<id> avec totalFcfa a 0, puis POST
  /api/reservations/<id>/check-out. Resultat obtenu : deux reponses 200 OK, total passe a 0 et
  depart valide sans facture payee. Resultat attendu : refus 403/409.
Qui est touche : Directrice, Reception, Comptable ; risque permanent sur les recettes.
Preuve : Reproduit en direct sur la base de test (PATCH totalFcfa=0 -> HTTP 200,
  patchedTotalFcfa=0 ; POST check-out impaye -> HTTP 200). Code :
  apps/api/src/reservations/reservations.service.ts lignes 633-711, 745-775 et
  dto/reservation.dto.ts lignes 228-238.
Cause probable : UpdateReservationDto expose totalFcfa et status sans controle de role Direction
  ni droit d'annulation ; ReservationsService.checkOut ne verifie ni le solde facture ni les
  commandes ouvertes.
Risque pour l hotel : Depart de clients sans reglement, minoration frauduleuse de sejours et perte
  de tracabilite fiscale.
Correction proposee : Supprimer totalFcfa libre de UpdateReservationDto (recalcul serveur selon la
  grille tarifaire), verifier le droit d'annulation et bloquer checkOut tant que la facture n'est
  pas soldee (hors depart force Direction) et sans commande ouverte. Effort : moyen. Test a
  ajouter : tests integration RBAC + check-out impaye refuse en 409.
Certitude : reproduit

BUG-007 - Annuler une reservation laisse la chambre occupee et la facture toujours due
Gravite : BLOQUANT
Ce qui se passe : Lorsqu une reservation deja installee ou ayant une note ouverte est annulee, la
  reservation passe bien en Annulee mais la chambre reste bloquee en Occupee. En meme temps, sa
  note reste Ouverte dans Facturation et continue de gonfler le chiffre d'affaires et le reste a
  encaisser sur l'Accueil et les Rapports.
Comment le voir : 1. Creez un sejour En sejour (chambre 102) et ouvrez Facturation pour generer sa
  note. 2. Annulez la reservation (POST /api/reservations/<id>/cancel). Resultat obtenu : chambre
  toujours OCCUPIED et note toujours OPEN. Resultat attendu : chambre liberee (ou en menage) et
  note non emise annulee.
Qui est touche : Reception, Directrice, Comptable, Menage ; des qu'une annulation survient apres
  installation ou ouverture de note.
Preuve : Reproduit en direct sur la base de test (roomStatusAfterCancel: OCCUPIED,
  invoiceStatusAfterCancel: OPEN). Code : apps/api/src/reservations/reservations.service.ts lignes
  777-800.
Cause probable : ReservationsService.cancel() met uniquement a jour le statut de la reservation
  sans liberer la chambre, sans annuler la facture non emise ni verifier qu'il n'y a pas de
  check-out deja fait.
Risque pour l hotel : Chambre impossible a relouer et chiffres de recettes fausses par des sejours
  annules.
Correction proposee : Dans une transaction unique, refuser l'annulation apres check-out, liberer
  la chambre (CLEANING si occupee) et annuler les notes non emises sans paiement (ou guider vers
  un avoir si paiement present). Effort : moyen. Test a ajouter : test integration annulation
  reservation avec verification chambre + facture.
Certitude : reproduit

BUG-008 - Deux cuisiniers peuvent accepter la meme commande en meme temps et la cuisiner en double
Gravite : BLOQUANT
Ce qui se passe : Quand une commande arrive sur deux ecrans Cuisine et que deux cuisiniers
  cliquent presque en meme temps pour la prendre en charge, le serveur repond 200 OK aux deux au
  lieu de bloquer le second. Le second cuisinier ecrase en plus le temps de preparation du premier
  et un second avis est envoye en salle.
Comment le voir : 1. Envoyez une commande partagee en cuisine alors que deux cuisiniers sont en
  service. 2. Lancez simultanement la prise en charge sur les deux postes (ou executez le test
  integration restaurant-v3.e2e-spec.ts). Resultat obtenu : [200, 200]. Resultat attendu : [200,
  409].
Qui est touche : Cuisiniers et service en salle ; a chaque coup de feu avec 2 cuisiniers en
  service.
Preuve : Reproduit par l'echec reel du test d'integration apps/api/test/restaurant-v3.e2e-spec.ts
  ligne 565 (Expected [200, 409], Received [200, 200]). Code :
  apps/api/src/restaurant/restaurant.service.ts lignes 1571-1579 et 1784-1815.
Cause probable : Le second appel lit la commande deja passee en IN_PREPARATION, entre dans la
  branche d'ajustement de temps isTimeAdjustmentOnly sans verifier priseEnChargeById, et repond
  200 OK.
Risque pour l hotel : Gaspillage alimentaire (plats prepares deux fois) et confusion en cuisine et
  en salle.
Correction proposee : Verifier priseEnChargeById === actor.userId dans isTimeAdjustmentOnly et sur
  toute action cuisine d'une commande deja prise, sinon renvoyer 409 Conflict. Effort : petit.
  Test a ajouter : faire repasser restaurant-v3.e2e-spec.ts:565 au vert et ajouter un test IDOR
  entre deux cuisiniers.
Certitude : reproduit

BUG-009 - Un avoir applique la TVA sur la taxe de sejour et fausse le chiffre d'affaires HT
Gravite : BLOQUANT
Ce qui se passe : Lorsqu une facture d'hebergement de 37 000 FCFA (31 818 HT + 3 182 TVA + 2 000
  taxe de sejour hors TVA) est totalement annulee par un avoir de -37 000 FCFA, le logiciel retire
  de la TVA sur la taxe de sejour et enregistre -33 636 FCFA HT. Le total HT du mois devient
  negatif (-1 818 FCFA) pour un sejour rembourse a l'identique. De plus, si des frais de service
  existent, HT + Service + TVA ne correspond meme plus au total de l'avoir.
Comment le voir : 1. Creez et soldez un sejour d'une nuit pour 2 adultes (37 000 FCFA TTC). 2.
  Emettez la facture puis creez un avoir total de 37 000 FCFA. Resultat obtenu : facture parente
  31 818 HT, avoir -33 636 HT, net HT = -1 818 FCFA. Resultat attendu : net HT = 0 FCFA et taxe de
  sejour creditee de -2 000 FCFA.
Qui est touche : Directrice et Comptable ; a chaque avoir sur une facture comportant de la taxe de
  sejour ou des frais de service.
Preuve : Reproduit en direct sur la base de test (parentHt=31818, parentTax=2000, creditHt=-33636,
  creditTax=0, netHt=-1818). Code : apps/api/src/billing/billing.service.ts lignes 184-209 et
  1616-1643.
Cause probable : createCreditNote() met tout le montant dans une ligne AUTRES soumise a la TVA,
  force tourismTaxFcfa a 0 et force totalFcfa a -amount sans ventiler la taxe de sejour ni les
  frais de service.
Risque pour l hotel : Declarations de TVA et de chiffre d'affaires HT fausses en comptabilite.
Correction proposee : Ventiler l'avoir au prorata des parts soumises a TVA, frais de service et
  taxe de sejour de la facture parente. Effort : moyen. Test a ajouter : test unitaire et
  integration verifiant net HT = 0, net TVA = 0 et net taxe = 0 apres avoir total.
Certitude : reproduit

BUG-010 - Annuler une commande restaurant deja payee laisse l'argent en caisse et bloque la note
Gravite : BLOQUANT
Ce qui se passe : Si un client de passage paie 4 500 FCFA au comptoir restaurant puis que la
  commande est annulee (rupture ou erreur), les plats sont retires de la note mais le paiement de
  4 500 FCFA reste actif. La note passe a un total de 0 FCFA mais reste bloquee en statut
  Partielle (PARTIAL) dans le Comptoir a traiter, et la caisse garde 4 500 FCFA fantomes.
Comment le voir : 1. Creez une commande A emporter payee immediatement (4 500 FCFA especes). 2.
  Annulez la commande avant service. 3. Consultez la facture en base ou au Comptoir. Resultat
  obtenu : statut PARTIAL, total 0 FCFA, paye 4 500 FCFA. Resultat attendu : ecriture d'annulation
  de paiement et facture annulee.
Qui est touche : Assistant restaurant, Reception, Directrice, Comptable ; a chaque annulation
  apres encaissement.
Preuve : Reproduit en direct sur la base de test (invoiceId 1bc38938-..., status PARTIAL,
  totalFcfa 0, paidAmountFcfa 4500). Code : apps/api/src/restaurant/restaurant.service.ts lignes
  2194-2208 et apps/api/src/billing/billing-totals.helper.ts lignes 88-95.
Cause probable : cancelOrder() supprime les lignes de facture sans contre-passer le paiement ni
  annuler la facture ; la regle de statut classe totalFcfa === 0 et settledTotal > 0 en PARTIAL.
Risque pour l hotel : Ecart garanti a la cloture de caisse du soir et notes fantomes impossibles a
  fermer.
Correction proposee : Exiger la contre-passation du paiement (ou remboursement trace) lors de
  l'annulation d'une commande payee et passer la note a CANCELLED. Effort : moyen. Test a
  ajouter : test integration commande payee puis annulee verifiant caisse nette a 0.
Certitude : reproduit

BUG-011 - Fuites des prix en FCFA vers les comptes Menage et Technique
Gravite : BLOQUANT
Ce qui se passe : Les comptes Menage et Technique n'ont pas le droit de voir les prix de l'hotel.
  Pourtant, deux routes accessibles avec leurs droits renvoient les tarifs exacts en FCFA : le
  simulateur de devis dans sa phrase de resume, et la mise a jour d'etat d'une chambre qui renvoie
  toute la fiche chambre avec les prix.
Comment le voir : 1. Connectez-vous avec un compte Menage. 2. Appelez GET
  /api/tariffs/quote?categoryCode=STANDARD&guestsCount=2&nights=2 et PATCH /api/rooms/<id>/status
  avec le statut actuel. Resultat obtenu : summaryLine affiche 35 000 FCFA et total 70 000 FCFA ;
  PATCH renvoie pricePerNight 30000. Resultat attendu : aucun montant FCFA visible.
Qui est touche : Directrice (confidentialite commerciale), comptes Menage et Technique.
Preuve : Reproduit en direct sur la base de test (quoteSummaryLine: "...35 000 FCFA par nuit,
  total 70 000 FCFA...", patchStatusLeakedPrice: 30000). Code :
  apps/api/src/rooms/rooms.service.ts lignes 891, 952 et
  apps/api/src/tariffs/tariffs.controller.ts lignes 69-82.
Cause probable : updateStatus() oublie d'appeler maskAmountsInPayload(), et maskAmountsInPayload()
  masque les champs *Fcfa mais laisse passer les phrases de texte comme summaryLine.
Risque pour l hotel : Non-respect de la confidentialite financiere definie pour le personnel de
  terrain.
Correction proposee : Appliquer le masquage sur updateStatus(), restreindre GET /tariffs/quote au
  droit voir_montants (ou vider summaryLine si masque). Effort : petit. Test a ajouter : test
  securite API verifiant absence totale de FCFA et pricePerNight pour Menage et Technique.
Certitude : reproduit

BUG-012 - Contournement des droits d'encaissement et d'annulation au restaurant + plats a 0 FCFA
Gravite : BLOQUANT
Ce qui se passe : Un serveur a qui la Directrice a retire le droit d'encaisser et d'annuler peut
  quand meme encaisser des la creation de commande (action PAY) et annuler via la route de mise a
  jour de statut. De plus, en omettant le numero du plat de la carte, n'importe quel serveur peut
  envoyer un plat libre facture 0 FCFA en cuisine.
Comment le voir : 1. Utilisez un compte Restaurant avec encaisser_paiement et
  annuler_commande_ou_reservation a faux. 2. Appelez POST /api/restaurant/orders avec action PAY
  (201), puis PATCH /api/restaurant/orders/<id> avec status CANCELLED (200), puis POST avec un
  item sans productId a unitPriceFcfa 0 (201). Resultat attendu : 403 ou 400.
Qui est touche : Directrice (controle de caisse restaurant) et equipe restaurant.
Preuve : Reproduit en direct sur la base de test (payWithoutPermStatus 201,
  cancelWithoutPermStatus 200, freeZeroItemStatus 201, total 0). Code :
  apps/api/src/restaurant/restaurant.controller.ts lignes 267-298 et restaurant.service.ts lignes
  1113-1127, 1322-1369, 1602-1613.
Cause probable : Les verifications specialPermission existent sur /pay et /cancel, mais pas dans
  les branches PAY de createOrder ni CANCELLED de updateOrder ; productId reste optionnel.
Risque pour l hotel : Encaissements non autorises, annulations frauduleuses et plats servis
  gratuitement sans trace tarifaire.
Correction proposee : Verifier explicitement les droits speciaux dans createOrder (si PAY) et
  updateOrder (si CANCELLED), et rendre productId obligatoire pour tout article non autorise par
  la Direction. Effort : petit. Test a ajouter : tests integration 403 et 400 sur ces 3
  contournements.
Certitude : reproduit

BUG-013 - Les exports generaux (/api/exports/download) renvoient des donnees 100 % fictives
Gravite : BLOQUANT
Ce qui se passe : Toute demande de telechargement PDF ou Excel sur le module Exports renvoie des
  chiffres et des noms inventes en dur au lieu des vraies donnees de l'hotel. Par exemple,
  l'export Clients Excel liste toujours Mamadou Diop (1 450 000 FCFA, 2026-11-08) et Awa Sene, la
  cloture affiche toujours 527 500 FCFA et les chambres listent des Bungalows Deluxe.
Comment le voir : 1. Connectez-vous en Directrice. 2. Telechargez GET
  /api/exports/download?type=CLIENTS_LIST_EXCEL&startDate=2026-12-02&endDate=2026-12-02. Resultat
  obtenu : fichier Excel contenant CLI-001 Mamadou Diop 1450000 et CLI-002 Awa Sene. Resultat
  attendu : les vrais clients de la base ou suppression de ce module.
Qui est touche : Directrice, Reception, Comptable.
Preuve : Reproduit en direct sur la base de test (Excel retourne CLI-001, Mamadou Diop, 1450000,
  2026-11-08). Code : apps/api/src/exports/exports.service.ts lignes 138-203 et 249-333.
Cause probable : Le service injecte PrismaService mais n'effectue aucune requete base : il renvoie
  des tableaux de demonstration figes et enregistre meme userId usr-default dans l'audit.
Risque pour l hotel : Documents comptables et listes clients totalement faux transmis a la
  direction ou au comptable.
Correction proposee : Brancher chaque type d'export sur les vraies requetes Prisma (avec controle
  voir_montants) ou desactiver proprement ce module double emploi avec Facturation et Rapports.
  Effort : moyen. Test a ajouter : test integration verifiant que le fichier exporte reflete une
  donnee creee a l'instant.
Certitude : reproduit

BUG-014 - Ecarts de chiffres entre Accueil, Comptoir, Cloture de caisse et Rapports
Gravite : BLOQUANT
Ce qui se passe : Les quatre ecrans financiers n'utilisent pas les memes regles de calcul.
  Rapports compte immediatement dans le chiffre d'affaires des notes de sejour non emises (qui
  changent ensuite de mois au depart) ; Comptoir et Accueil comptent des paiements lies a des
  factures annulees alors que Cloture et Rapports les excluent ; les plats signales indisponibles
  en cuisine restent comptes dans le chiffre d'affaires restaurant.
Comment le voir : 1. Creez une reservation pour le mois prochain (note ouverte non emise), puis
  comparez GET /api/rapports?periode=mois, GET /api/accueil/jour et la requete directe en base. 2.
  Annulez une facture ayant un paiement du jour et comparez Comptoir vs Cloture. Resultat obtenu :
  ecarts directs (en test : 1 489 545 FCFA non emis comptes en base). Resultat attendu : regles
  alignees et coherentes partout.
Qui est touche : Directrice, Comptable, Reception ; tous les jours a la verification de caisse et
  en fin de mois.
Preuve : Reproduit par requete SQL directe sur base de test (sum_ht_all_non_cancelled = 1 487 727
  FCFA dont 1 489 545 non emis et -1 818 emis). Code :
  apps/api/src/rapports/rapports.service.ts:783-822,918-923 ;
  apps/api/src/accueil/accueil.service.ts:200-226,274-305 ;
  apps/api/src/billing/billing.service.ts:736-739,1935-1939 ; cash-closure.service.ts:108-110.
Cause probable : Absence de filtre is_issued = true dans Rapports, absence de filtre
  invoice.status != CANCELLED sur les paiements dans Comptoir/Accueil, notes restaurant payees
  marquees isIssued=false (invisibles sur Accueil Factures et Archives), et oubli de
  isUnavailable=false.
Risque pour l hotel : Perte de confiance totale dans les chiffres de l'hotel et comptabilite
  inexploitable.
Correction proposee : Aligner une definition unique et documentee (factures emises + notes
  restaurant payees emises, exclusion stricte des paiements sur factures annulees, exclusion des
  plats indisponibles, inclusion des avoirs sur Accueil). Effort : grand. Test a ajouter : test
  integration comparant Accueil, Comptoir, Cloture et Rapports contre le SQL sur un jeu complet.
Certitude : reproduit

BUG-015 - Double paiement, doublon de facture et trou de numerotation legale FA en cas de double
clic
Gravite : BLOQUANT
Ce qui se passe : Si deux postes ou un double clic lancent en meme temps un encaissement, un
  depart facturation, un avoir, une annulation de paiement ou l'ouverture du Comptoir, les
  verifications se font sans verrou base de donnees. On peut alors encaisser deux fois la meme
  note, creer deux factures identiques pour un meme sejour, ou perdre definitivement un numero
  legal de facture (ex. FA-2026-0042 saute).
Comment le voir : 1. Envoyez deux appels paralleles POST /api/invoices/<id>/payments pour le solde
  total (ou POST /api/restaurant/orders/<id>/pay ou POST /api/invoices/<id>/checkout). Resultat
  obtenu : les deux transactions en ReadCommitted passent les controles. Resultat attendu : une
  seule reussit, la seconde retourne 409.
Qui est touche : Reception, Assistant restaurant, Directrice, Comptable ; a chaque double clic ou
  travail a deux postes.
Preuve : Lu dans le code : apps/api/src/billing/billing.service.ts lignes 387-490 (sync hors
  transaction), 1315-1382 (addPayment ReadCommitted), 1412-1463 (reversePayment sans UNIQUE sur
  reversed_payment_id), 1477-1565 (checkoutAndIssue), 1579-1685 (createCreditNote) ;
  restaurant.service.ts lignes 1457-1554.
Cause probable : Transactions executees en ReadCommitted sans verrou SELECT FOR UPDATE ni garde
  atomique, et absence de contrainte unique en base sur reversed_payment_id et sur la note ouverte
  d'une reservation.
Risque pour l hotel : Ecarts de caisse, doublons comptables et rupture de la sequence legale de
  facturation exigee par le fisc.
Correction proposee : Ajouter verrou FOR UPDATE (ou isolation Serializable avec retry P2034) sur
  toutes les operations financieres, contrainte unique sur reversed_payment_id et verification
  invoiceId null dans la transaction de payExistingOrder. Effort : grand. Test a ajouter : tests
  de concurrence Promise.all sur paiement, checkout, avoir, reverse et payExistingOrder.
Certitude : lu dans le code

BUG-016 - Prolonger (+1 nuit) et Modifier une reservation depuis le tiroir du Planning sont casses
Gravite : BLOQUANT
Ce qui se passe : Depuis le tiroir lateral d'une reservation dans le Planning, cliquer sur
  Prolonger (+1 nuit) change la barre a l'ecran mais n'envoie rien au serveur : des qu'on recharge
  la page, la nuit ajoutee a disparu. Cliquer sur Modifier ouvre par erreur la fenetre de creation
  avec les memes dates, ce qui echoue en conflit de chambre contre la reservation elle-meme.
Comment le voir : 1. Ouvrez /planning en Directrice ou Reception et cliquez sur une reservation
  existante. 2. Cliquez sur Prolonger (+1 nuit) puis appuyez sur F5 : la date revient comme avant.
  3. Cliquez sur Modifier puis validez : erreur de conflit 409.
Qui est touche : Reception et Directrice ; tres frequent dans la gestion quotidienne des sejours.
Preuve : Lu dans le code : apps/web/src/app/core/services/planning.service.ts lignes 547-589
  (modification du signal en memoire uniquement, zero fetch/IDB/outbox) et
  apps/web/src/app/features/planning/planning-page.component.ts lignes 633-650, 844-859.
Cause probable : Aucune methode frontend ne branche le tiroir Planning sur PATCH
  /api/reservations/:id, et la fenetre modale ne possede pas de vrai mode edition.
Risque pour l hotel : Un client croit sa chambre prolongee alors qu'elle reste vendable a quelqu
  un d'autre le lendemain.
Correction proposee : Implementer le mode edition dans ReservationModalComponent et brancher
  Prolonger et Modifier sur PATCH /api/reservations/:id (avec controle des droits et recalcul
  serveur). Effort : moyen. Test a ajouter : test Playwright Prolonger + F5 + Modifier sans
  conflit.
Certitude : lu dans le code

BUG-017 - Le bouton Resas de la barre mobile mene toujours sur Page introuvable
Gravite : BLOQUANT
Ce qui se passe : Sur telephone (largeur sous 768 px), la barre de navigation en bas affiche un
  bouton Resas. Cliquer dessus envoie vers /reservations, une adresse qui n'existe pas dans
  l'application : un bandeau Page introuvable s'affiche et renvoie l'utilisateur a l'Accueil.
Comment le voir : 1. Ouvrez l'application en largeur 360 px (telephone) avec un compte Directrice
  ou Reception. 2. Appuyez sur l'icone Resas en bas a droite. Resultat obtenu : toast Page
  introuvable et retour sur /tableau-de-bord. Resultat attendu : ouverture du formulaire de
  reservation ou du Planning.
Qui est touche : Directrice et Reception sur smartphone ; a chaque utilisation mobile.
Preuve : Reproduit dans Playwright a 360 px (capture temporaire bug-mobile-resas-dead-link.png,
  resultat Page introuvable). Code : apps/web/src/app/shared/components/layout/layout.component.ts
  ligne 145 et apps/web/src/app/app.routes.ts.
Cause probable : La route /reservations n'est declaree nulle part dans app.routes.ts et tombe dans
  la route de secours notFoundCanMatch.
Risque pour l hotel : Navigation mobile principale cassee sur un bouton visible en permanence.
Correction proposee : Remplacer le lien /reservations par l'ouverture de la modale Nouvelle
  reservation ou par un ecran existant (ex. /facturation ou /clients). Effort : petit. Test a
  ajouter : test Playwright mobile 360 px cliquant sur chaque bouton de la barre du bas.
Certitude : reproduit

BUG-018 - Mode hors ligne casse : reservations perdues, cache factures absent et blocage au
rechargement
Gravite : BLOQUANT
Ce qui se passe : Quand internet coupe a l'hotel, plusieurs fonctions vitales cassent : toute
  reservation saisie hors ligne est rejetee en 400 a la reconnexion et perdue dans la file
  d'attente ; le cache local des factures echoue silencieusement car le magasin invoices n'existe
  pas ; recharger la page hors ligne renvoie sur /connexion et bloque l'acces aux donnees locales.
Comment le voir : 1. Coupez le reseau et creez une reservation puis retablissez internet : POST
  /api/reservations renvoie 400 (property idempotencyKey should not exist). 2. Consultez une note
  puis passez hors ligne et rechargez : ecran /connexion bloque. De plus, en cas de coupure
  pendant un paiement ou une commande, la file d'attente genere une nouvelle cle et risque un
  doublon.
Qui est touche : Toute l'equipe de l'hotel en cas de coupure Wi-Fi ou electricite/fibre a Thies.
Preuve : Lu dans le code : apps/web/src/app/core/services/reservation-modal.service.ts:341-344 ;
  apps/web/src/app/core/offline/idb.service.ts:61-78 vs facturation.service.ts:424-427 ;
  auth.service.ts:258-266 ; outbox.service.ts:41-44,59-61,85-87,104-111 ;
  facturation.service.ts:552-588.
Cause probable : idempotencyKey envoye dans le corps JSON interdit par ValidationPipe ; magasin
  IndexedDB invoices oublie dans onupgradeneeded ; profil utilisateur uniquement en memoire ;
  outbox trie par UUID aleatoire et regenere une nouvelle cle d'idempotence.
Risque pour l hotel : Perte de reservations prises hors ligne, doublons de paiements a la reprise
  et arret complet du logiciel si un onglet est recharge sans internet.
Correction proposee : Retirer idempotencyKey du corps JSON (header seul), creer le magasin
  invoices dans IndexedDB, trier l'outbox par createdAt, conserver la cle d'idempotence initiale
  et permettre la consultation hors ligne securisee d'une session recente. Effort : grand. Test a
  ajouter : tests Playwright offline -> action -> online pour reservation, facture et paiement.
Certitude : lu dans le code

BUG-019 - Deploiement sur base neuve bloque, chaine d'audit faussee et mot de passe Direction en
dur
Gravite : BLOQUANT
Ce qui se passe : Sur un serveur neuf (base Docker vierge), le demarrage echoue car les migrations
  tentent d'installer l'extension btree_gist avec le compte app_owner sans privilege
  administrateur. Une autre migration echoue sans le role app_user, une migration d'audit calcule
  des empreintes incompatibles avec le serveur, et seed.ts cree la Directrice avec le mot de passe
  connu ThiesTeranga2024! meme en production sans forcer son changement.
Comment le voir : 1. Lire docker/postgres/init.sql et
  apps/api/prisma/migrations/20261112000000_reservation_refonte/migration.sql:10-15 (CREATE
  EXTENSION sans superuser). 2. Lire 20261115180000_restaurant_carte_infos/migration.sql:29-30
  (GRANT sans test IF EXISTS). 3. Lire 20261112180000_securite_en_ligne/migration.sql:55-68 vs
  audit.service.ts:78-88 et seed.ts:86-129.
Qui est touche : Installation sur le serveur de l'hotel, sauvegardes/restaurations et securite du
  compte Directrice.
Preuve : Lu dans le code : docker/postgres/init.sql:33-50 ; migrations 20261112000000:10-15,
  20261115180000:29-30, 20261112180000:55-68 ; apps/api/src/common/audit/audit.service.ts:67-91 ;
  apps/api/prisma/seed.ts:86-129.
Cause probable : btree_gist omis dans l'initialisation superuser Docker, bloc de garde pg_roles
  oublie dans une migration, formule SHA-256 divergente (10 champs dont seq/user_id vs 9 champs
  avec id), et mot de passe statique dans seed.ts.
Risque pour l hotel : Impossible de reinstaller l'application sur un nouveau PC en cas de panne
  materielle, journal d'audit invalide et compte Direction compromis par mot de passe public.
Correction proposee : Installer btree_gist dans init.sql, proteger les GRANT dans une nouvelle
  migration ou correctif idempotent, aligner le calcul de hachage d'audit et lire le mot de passe
  initial Direction depuis l'environnement avec mustChangePassword a vrai. Effort : moyen. Test a
  ajouter : test CI rejouant prisma migrate deploy sur base Postgres vierge + verifyAuditChain.
Certitude : lu dans le code

BUG-020 - La configuration Nginx coupe le temps reel toutes les 60 secondes et retire la securite
HTTP
Gravite : BLOQUANT
Ce qui se passe : Dans Docker, le serveur web Nginx met en memoire tampon les flux temps reel
  (/api/.../stream) et coupe la connexion toutes les 60 secondes, ce qui retarde ou casse les
  alertes Cuisine, Cloche et Equipe du jour. De plus, les regles Cache-Control sur /index.html et
  les fichiers statiques annulent tous les en-tetes de securite (CSP, HSTS, anti-clicjacking)
  definis plus haut.
Comment le voir : 1. Lire apps/web/nginx.conf lignes 13-17 (add_header de securite au niveau
  server) puis lignes 19-27 (proxy /api/ sans proxy_buffering off ni proxy_read_timeout long) et
  lignes 38-65 (add_header Cache-Control dans les blocs location). En Nginx, tout add_header dans
  un bloc location supprime ceux du niveau server.
Qui est touche : Tous les postes utilisant l'application deployee sur Docker (Cuisine, Reception,
  Directrice).
Preuve : Lu dans le code : apps/web/nginx.conf lignes 13-65.
Cause probable : Comportement standard d'heritage add_header de Nginx oublie, et absence de bloc
  dedie aux flux SSE (proxy_buffering off, proxy_http_version 1.1, Connection vide,
  proxy_read_timeout 3600s).
Risque pour l hotel : Alertes cuisine/cloche en retard ou coupees en production Docker, et perte
  des protections navigateur contre les attaques XSS et clickjacking.
Correction proposee : Ajouter une location dediee aux routes /stream avec proxy_buffering off et
  timeout 1 h, et repeter (ou inclure via snippet) les en-tetes de securite dans chaque location
  utilisant add_header. Effort : petit. Test a ajouter : verification curl -I sur /index.html et
  test SSE a travers Nginx Docker.
Certitude : lu dans le code

BUG-021 - Suppression de chambre basee sur un historique invente + check-in en chambre sale ou en
panne
Gravite : BLOQUANT
Ce qui se passe : Pour decider si une chambre peut etre supprimee, le serveur ne lit pas la base :
  il lit une liste figee en dur (ex. chambre 101 = 12 reservations). Une nouvelle chambre avec des
  pannes se fait donc supprimer avec tout son historique en cascade (ou plante en erreur 500 s'il
  y a des reservations). En parallele, le check-in permet d'installer un client dans une chambre
  sale, en panne ou deja occupee.
Comment le voir : 1. Lire apps/api/src/rooms/rooms.service.ts lignes 370-405 :
  getRoomHistory(roomNumber, _roomId) ignore _roomId et consulte seedHistory. 2. Lire
  apps/api/src/reservations/reservations.service.ts lignes 713-743 : checkIn() force room.status a
  OCCUPIED sans controler l'etat actuel ni le statut de la reservation.
Qui est touche : Directrice, Reception, Menage, Technique.
Preuve : Lu dans le code : apps/api/src/rooms/rooms.service.ts:370-405,750-799 ;
  apps/api/prisma/schema.prisma:739 (onDelete Cascade sur interventions) ;
  apps/api/src/reservations/reservations.service.ts:472-477,713-743.
Cause probable : Ancien stub seedHistory jamais remplace par des requetes Prisma count(), et
  absence de garde de statut chambre/reservation dans checkIn().
Risque pour l hotel : Perte definitive d'historique technique ou erreur 500, et installation d'un
  client dans une chambre non nettoyee ou hors service.
Correction proposee : Remplacer getRoomHistory() par de vrais comptages Prisma (reservations,
  factures, commandes, interventions) et refuser checkIn() si la chambre n'est pas FREE ou si la
  reservation n'est pas CONFIRMED. Effort : petit. Test a ajouter : tests integration deleteRoom
  et checkIn sur chambre CLEANING/MAINTENANCE.
Certitude : lu dans le code

BUG-022 - Le temps reel des chambres est muet apres check-in, check-out ou panne et interdit au
Menage
Gravite : BLOQUANT
Ce qui se passe : Quand la Reception fait un check-in ou un check-out, ou quand la Directrice
  approuve une panne et le technicien la repare, aucun signal temps reel n'est envoye aux autres
  ecrans Chambres. Pire : le profil Menage n'a meme pas le droit d'ecouter /api/rooms/stream et
  l'evenement de liberation de chambres n'a aucun abonne cote serveur.
Comment le voir : 1. Ouvrez /chambres sur un compte Menage et un compte Reception. 2. Faites un
  check-out depuis Planning ou Facturation. Resultat obtenu : aucun evenement SSE emis (il faut
  recharger manuellement ou attendre le rafraichissement). Resultat attendu : la chambre passe en
  A nettoyer en moins de 2 secondes chez le Menage.
Qui est touche : Menage, Reception, Directrice, Technique ; a chaque arrivee, depart ou panne.
Preuve : Lu dans le code : apps/api/src/rooms/rooms.service.ts:51-73,944-950 (emitRoomStatusEvent
  est private et appelee seulement dans updateStatus) ; rooms.controller.ts:128-131 (HOUSEKEEPING
  exclu) ; staff-events.service.ts:17 (roomsReleased$ sans abonne).
Cause probable : Les services Reservations, Billing et RoomInterventions mettent a jour la table
  rooms directement dans Prisma sans notifier le bus SSE de RoomsService.
Risque pour l hotel : Le menage ne voit pas les chambres liberees en temps reel, ce qui retarde la
  mise en propre pour les arrivees.
Correction proposee : Exposer une methode publique de diffusion SSE sur RoomsService, l'appeler
  apres chaque changement d'etat chambre (check-in, check-out, pannes, affectation menage) et
  ouvrir /rooms/stream filtre au profil HOUSEKEEPING. Effort : moyen. Test a ajouter : test E2E
  deux navigateurs check-out -> mise a jour < 2 s chez Menage.
Certitude : lu dans le code

BUG-023 - Profil Technique bloque en 403 sur son profil/temps reel et faille IDOR entre
techniciens
Gravite : BLOQUANT
Ce qui se passe : Dans config/modules.json, le role MAINTENANCE est marque desactive (enabled:
  false). Des qu'un technicien se connecte, /api/auth/me et /api/rooms/stream le rejettent en 403
  (role desactive ou reporte), ce qui vide ses chambres a l'ecran. A l'inverse, sur
  /rooms/:id/status, un technicien B peut changer le statut d'une chambre dont la panne etait
  confiee au technicien A.
Comment le voir : 1. Connectez-vous en Technique et ouvrez /chambres : GET /api/auth/me et GET
  /api/rooms/stream repondent 403 Forbidden (11 fois en 2 s sur /stream). 2. Avec un technicien B,
  appelez PATCH /api/rooms/<chambreDuTechA>/status avec CLEANING : 200 OK au lieu de 403.
Qui est touche : Techniciens de maintenance ; a chaque connexion.
Preuve : Reproduit en direct sur la base de test (authMeStatus 403, roomsStreamStatus 403, 16
  erreurs 403 dans le navigateur Technique). Code : config/modules.json:179-192,516-525 ;
  roles.guard.ts:162-166 ; rooms.service.ts:816-856.
Cause probable : Routes /auth/me, /my-sessions et /rooms/stream utilisent @Roles sans
  @AllowDeferredRoles() alors que MAINTENANCE est desactive dans modules.json ; updateStatus() ne
  controle pas targetUserId pour MAINTENANCE.
Risque pour l hotel : Ecran Technique instable/vide et un technicien peut cloturer par erreur la
  maintenance d'un collegue.
Correction proposee : Activer le role MAINTENANCE (ou migrer ces routes vers @Acces) et controler
  targetUserId dans updateStatus() pour les techniciens (et interdire de sortir de MAINTENANCE
  sans passer par completeIntervention). Effort : petit. Test a ajouter : test E2E connexion
  Technique avec 0 erreur 403 + test IDOR 403 entre deux techniciens.
Certitude : reproduit

BUG-024 - Export Excel des archives de facturation avec accents casses (?) et coupe apres 2 000
lignes
Gravite : IMPORTANT
Ce qui se passe : Le fichier Excel telecharge depuis les Archives de Facturation affiche des
  points d'interrogation a la place des accents (Num?ro / ?tat, S?jour, Modes r?glement, Sold?e ?
  cl?turer). En plus, au-dela de 2 000 factures, le fichier coupe silencieusement la suite sans
  aucun avertissement.
Comment le voir : 1. Connectez-vous en Directrice ou Comptable et telechargez l'export Excel des
  archives (GET /api/invoices/archives/export). Resultat obtenu : en-tetes corrompus avec ?.
  Resultat attendu : texte francais propre et gestion complete sans coupure silencieuse.
Qui est touche : Directrice et Comptable ; a chaque export comptable des archives.
Preuve : Reproduit en direct sur la base de test (corruptedHeaders: ["Num?ro / ?tat", "S?jour",
  "Modes r?glement"]). Code : apps/api/src/billing/billing.service.ts lignes 835 et 855-890.
Cause probable : Chaines de caracteres corrompues directement dans le fichier TypeScript et limite
  fixe take: 2000.
Risque pour l hotel : Export comptable illisible et risque de declaration incomplete au bout d'une
  annee d'activite.
Correction proposee : Corriger tous les libelles UTF-8 dans streamArchivesExport() et paginer par
  lots ou avertir en cas de limite atteinte. Effort : petit. Test a ajouter : test integration
  ouvrant le .xlsx avec ExcelJS et verifiant absence de ? dans les en-tetes.
Certitude : reproduit

BUG-025 - Cloche : Tout marquer comme lu oublie les pannes et le personnel de terrain recoit 403
Gravite : IMPORTANT
Ce qui se passe : Quand la Directrice ou la Reception clique sur Tout marquer comme lu dans la
  cloche, seules les alertes Restaurant sont validees : les alertes de pannes, d'equipe ou de
  seminaire restent non lues et la pastille rouge ne redescend jamais a zero. De plus, les comptes
  Cuisine, Menage et Technique sont rejetes en 403 sur la cloche alors que des alertes leur sont
  destinees.
Comment le voir : 1. Creez une demande de panne sur une chambre (notification MAINTENANCE pour la
  Directrice). 2. Cliquez Tout marquer comme lu (POST /api/notifications/read-all). Resultat
  obtenu : unreadCount passe de 4 a 1 (la panne reste non lue). Resultat attendu : 0 non lu.
Qui est touche : Directrice, Reception, Cuisinier, Menage, Technique ; quotidien.
Preuve : Reproduit en direct sur la base de test (unreadBefore: 4, unreadAfter: 1 apres POST
  /api/notifications/read-all). Code :
  apps/api/src/notifications/notifications.service.ts:87-97,205-214,753-785 ;
  notifications.controller.ts:27,34,66,73.
Cause probable : markAllRead() filtre en dur category: RESTAURANT ; formatNotificationForUser()
  reclasse SHIFT_PLANNING en RESTAURANT ; NotificationsController impose le droit restaurant
  LECTURE.
Risque pour l hotel : Pastille rouge bloquee en permanence (l'equipe finit par ignorer la cloche)
  et personnel prive de ses alertes.
Correction proposee : Marquer comme lues toutes les categories visibles par l'utilisateur dans
  markAllRead(), mapper SHIFT_PLANNING correctement, et autoriser la lecture des notifications par
  categorie selon le profil. Effort : moyen. Test a ajouter : test integration read-all avec
  categories RESTAURANT + MAINTENANCE + SEMINAR.
Certitude : reproduit

BUG-026 - La route des notifications d'interventions techniques repond toujours 404 Introuvable
Gravite : IMPORTANT
Ce qui se passe : Tout appel vers /api/rooms/interventions/notifications pour lister les
  notifications de pannes repond systematiquement 404 Not Found avec le message Demande
  d'intervention "notifications" introuvable.
Comment le voir : 1. Connectez-vous en Directrice ou Reception. 2. Appelez GET
  /api/rooms/interventions/notifications. Resultat obtenu : 404. Resultat attendu : 200 OK avec la
  liste des notifications.
Qui est touche : Directrice, Reception, Menage, Technique.
Preuve : Reproduit en direct sur la base de test (HTTP 404, message: Demande d'intervention
  "notifications" introuvable.). Code : apps/api/src/rooms/rooms.controller.ts lignes 176-189.
Cause probable : La route dynamique @Get(interventions/:id) est declaree avant la route fixe
  @Get(interventions/notifications) et capture donc le mot notifications comme identifiant.
Risque pour l hotel : Fonctionnalite de suivi des notifications de pannes completement morte cote
  serveur.
Correction proposee : Deplacer @Get(interventions/notifications) au-dessus de
  @Get(interventions/:id) dans rooms.controller.ts. Effort : petit. Test a ajouter : test
  integration GET /api/rooms/interventions/notifications -> 200.
Certitude : reproduit

BUG-027 - Tout employe peut lire le planning de tout l'hotel et la Reception peut planifier sans
limite
Gravite : IMPORTANT
Ce qui se passe : La route GET /api/shifts renvoie les horaires, notes et motifs de remplacement
  de tous les employes a n'importe quel compte connecte (meme un cuisinier en repos). En
  parallele, meme si la Reception est bloquee sur /api/shifts, elle peut contourner cette regle
  via /api/equipe-du-jour pour creer des services a n'importe quelle date future ou modifier les
  horaires de n'importe quel employe (y compris la Directrice).
Comment le voir : 1. Connectez-vous en Cuisinier et appelez GET
  /api/shifts?from=2026-12-02&to=2026-12-02 : renvoie 12 shifts de 12 employes differents. 2.
  Connectez-vous en Reception et appelez POST /api/equipe-du-jour/remplacants avec une date en
  2027 ou PATCH /api/equipe-du-jour/services/<id>/horaires sur un autre jour.
Qui est touche : Directrice, Reception et tous les employes (confidentialite des motifs d'absence
  et discipline du planning).
Preuve : Reproduit en direct pour GET /api/shifts (status 200, 12 shifts sur 12 employes). Code :
  apps/api/src/shifts/shifts.controller.ts:141-146 ;
  apps/api/src/daily-staff/daily-staff.service.ts:566-972.
Cause probable : listShifts() ne filtre pas sur employeeId pour les non-directeurs ;
  addReplacement(), declareAbsence() et updateDayShiftHours() ne restreignent ni la date
  (aujourd'hui/demain) ni le metier cible.
Risque pour l hotel : Fuite de motifs personnels d'absence et contournement de la regle seule la
  Direction planifie.
Correction proposee : Filtrer GET /api/shifts sur req.user.id hors Direction (et bloquer hors
  service si voulu) ; limiter /api/equipe-du-jour a aujourd'hui/demain et aux 3 metiers de service
  (Cuisine, Menage, Technique). Effort : petit. Test a ajouter : tests integration RBAC sur GET
  /shifts et dates futures dans /equipe-du-jour.
Certitude : reproduit

BUG-028 - Absence dans Planning ne libere pas les taches et service de nuit invisible apres minuit
Gravite : IMPORTANT
Ce qui se passe : Si la Directrice marque un cuisinier ou technicien absent depuis Planning de
  l'equipe (au lieu de la carte Accueil), ses commandes cuisine, pannes et chambres menage ne sont
  pas liberees et sa session temps reel n'est pas coupee. De plus, un employe en service de nuit
  (23h-07h) ne voit plus son service en cours dans Mon planning passe minuit, et modifier les
  horaires sur Equipe du jour ne bloque pas les chevauchements.
Comment le voir : 1. Assignez une commande a un cuisinier puis marquez-le absent via POST
  /api/shifts/<id>/absent : la commande reste bloquee sur lui. 2. A 01h00 Dakar, appelez GET
  /api/shifts/my-shifts pour un shift 23h-07h commence la veille : liste vide.
Qui est touche : Directrice, Reception, Cuisinier, Menage, Technique (surtout equipes de nuit).
Preuve : Lu dans le code : apps/api/src/shifts/shifts.service.ts:306-318,461-658,908-1019 ;
  apps/api/src/daily-staff/daily-staff.service.ts:772-798,894-946.
Cause probable : ShiftsService n'appelle pas releaseUserAssignments() ni la revocation de
  session ; listMyShifts() filtre date >= todayKey sans inclure yesterdayKey ; DailyStaffService
  n'appelle pas assertNoEmployeeOverlap().
Risque pour l hotel : Commandes ou pannes bloquees chez un employe absent et employe de nuit
  desoriente.
Correction proposee : Partager un seul service de liberation des taches entre ShiftsService et
  DailyStaffService, inclure les shifts de la veille passant minuit dans my-shifts et verifier les
  chevauchements horaires partout. Effort : moyen. Test a ajouter : test integration absence via
  /shifts liberant commandes et chambres + test shift 23h-07h a 01h00.
Certitude : lu dans le code

BUG-029 - Desactiver ou supprimer un employe laisse ses taches bloquees et ses shifts futurs
actifs
Gravite : IMPORTANT
Ce qui se passe : Si la Directrice desactive ou supprime un cuisinier, un technicien ou une femme
  de chambre en cours de journee, ses commandes cuisine, ses pannes approuvees et ses chambres a
  nettoyer restent verouillees sur son identifiant et deviennent invisibles pour ses collegues.
  Ses services futurs restent aussi affiches dans le Planning.
Comment le voir : 1. Confiez une panne ou une chambre a un agent, puis desactivez son compte dans
  Administration. 2. Connectez-vous avec un collegue du meme metier : impossible de voir ou
  terminer la tache (403).
Qui est touche : Directrice, Cuisinier, Menage, Technique ; a chaque depart ou suspension
  d'employe.
Preuve : Lu dans le code : apps/api/src/administration/administration.service.ts:610-652,687-820 ;
  apps/api/src/shifts/shifts.service.ts:277-284,1094-1102.
Cause probable : deactivateAccount() et deleteAccount() ne liberent pas les taches actives et
  n'annulent pas les shifts futurs ; listShifts() ne filtre pas sur les comptes actifs.
Risque pour l hotel : Pannes, commandes et chambres bloquees sans possibilite de reprise par
  l'equipe.
Correction proposee : Lors d'une desactivation/suppression, liberer immediatement toutes les
  taches en cours (commandes, pannes, chambres) et annuler les WorkShift futurs. Effort : moyen.
  Test a ajouter : test integration desactivation employe avec tache active verifiant reprise par
  un collegue.
Certitude : lu dans le code

BUG-030 - La recherche client permet de deviner une piece d'identite chiffree sans trace d'audit
Gravite : IMPORTANT
Ce qui se passe : Les numeros de CNI et passeports sont bien chiffres en base et leur affichage
  complet exige un droit d'ecriture avec trace dans le journal d'audit. Mais la recherche GET
  /api/guests?search= (ouverte en simple lecture) dechiffre tous les numeros en memoire pour
  tester si le texte y figure, sans ecrire aucune trace : on peut ainsi deviner un numero
  caractere par caractere.
Comment le voir : 1. Connectez-vous avec un compte ayant clients en LECTURE seule. 2. Appelez GET
  /api/guests?search=SN (puis caractere suivant). Resultat obtenu : 200 OK avec le client
  correspondant et 0 ligne GUEST_REVEAL_DOCUMENT dans l'audit. Resultat attendu : pas de recherche
  par sous-chaine sur les pieces chiffrees ou recherche par empreinte exacte tracee.
Qui est touche : Directrice (conformite protection des donnees personnelles des clients).
Preuve : Reproduit en direct sur la base de test (status 200, hadGuestWithDoc true, auditDelta 0).
  Code : apps/api/src/guests/guests.service.ts lignes 185-194 et 255-289.
Cause probable : Dechiffrement systematique en boucle de tous les clients lors d'une recherche
  texte sans journalisation ni restriction.
Risque pour l hotel : Extraction silencieuse de pieces d'identite clients par un compte en lecture
  seule et lenteur si la base clients grandit.
Correction proposee : Retirer le dechiffrement de la recherche texte generale (utiliser un hash
  HMAC exact pour la detection de doublon uniquement) et journaliser toute correspondance sur
  piece d'identite. Effort : moyen. Test a ajouter : test securite verifiant qu'une recherche
  partielle ne matche plus un numero de passeport.
Certitude : reproduit

BUG-031 - TVA du restaurant figee a 10 % et frais de service mal geres entre modules
Gravite : IMPORTANT
Ce qui se passe : Meme si la Directrice change le taux de TVA dans Parametres (par exemple 18 % au
  Senegal), le module Restaurant continue de calculer ses montants HT en divisant en dur par 1,1
  (10 %). De plus, si des frais de service (> 0 %) sont actives dans Parametres, une commande
  restaurant payee 10 000 FCFA se retrouve en statut Partielle avec 501 FCFA restant a payer, et
  une facture de seminaire depasse le devis signe.
Comment le voir : 1. Passez la TVA a 18 % ou les frais de service a 5 % dans /parametres. 2. Creez
  une commande restaurant payee immediatement ou facturez un seminaire. Resultat obtenu : ecart
  direct entre HT commande et HT facture, ou note payee bloquee en PARTIAL. Resultat attendu :
  taux lus depuis Parametres partout.
Qui est touche : Directrice, Comptable, Assistant restaurant, Reception ; des que TVA != 10 % ou
  frais de service > 0 %.
Preuve : Lu dans le code :
  apps/api/src/restaurant/restaurant.service.ts:410,610,1131,1351-1363,2070 ;
  apps/api/src/rapports/rapports.service.ts:914-915 ;
  apps/api/src/seminar/seminar.service.ts:750-763 ;
  apps/api/src/billing/billing.service.ts:225-239.
Cause probable : Division codee en dur / 1.1 dans Restaurant et Rapports, et frais de service
  ajoutes en sus par Billing sans que Restaurant, Reservations et Seminaire en tiennent compte.
Risque pour l hotel : Factures non soldees par erreur, litiges clients sur devis seminaire et TVA
  incoherente.
Correction proposee : Lire vatRatePercent et serviceRatePercent depuis HotelSetting dans
  Restaurant, Reservations et Seminaire via un calculateur unique partage. Effort : moyen. Test a
  ajouter : tests integration avec TVA 18 % et service 5 % sur sejour, restaurant et seminaire.
Certitude : lu dans le code

BUG-032 - Modifier une reservation ou un seminaire ne met pas a jour la facture ni le prix negocie
Gravite : IMPORTANT
Ce qui se passe : Si on modifie les dates ou la chambre d'une reservation (de 2 a 5 nuits), le
  nombre de nuits change mais le prix total, la taxe de sejour et la facture ouverte restent figes
  sur 2 nuits. A l'inverse, sur une salle de seminaire dont la Directrice a negocie un forfait
  fixe (ex. 400 000 FCFA), changer le nombre de participants de 20 a 21 ecrase silencieusement le
  forfait negocie et remet le plein tarif catalogue.
Comment le voir : 1. Appelez PATCH /api/reservations/<id> en allongeant checkOutDate de 3 nuits :
  totalFcfa ne bouge pas. 2. Creez un seminaire avec overrideTotalFcfa, puis modifiez
  participantsCount sans renvoyer overrideTotalFcfa : le prix saute au tarif catalogue.
Qui est touche : Directrice, Reception, Comptable ; a chaque modification de sejour ou de
  seminaire.
Preuve : Lu dans le code : apps/api/src/reservations/reservations.service.ts:633-711 ;
  apps/api/src/seminar/seminar.service.ts:470-520.
Cause probable : ReservationsService.update() ne rappelle ni le calculateur tarifaire ni la
  synchronisation de la note ; SeminarService.update() reinitialise priceOverriddenByDirector des
  qu'un champ change sans renvoyer overrideTotalFcfa.
Risque pour l hotel : Sejours prolonges non factures ou devis seminaire negocie augmente sans
  accord du client.
Correction proposee : Recalculer tarif, taxe et lignes de facture non emise dans
  ReservationsService.update() (dans une transaction Serializable avec capture erreur 23P01), et
  preserver le forfait Direction sur Seminaire sauf recalcul explicite. Effort : moyen. Test a
  ajouter : tests integration prolongation de sejour et modification seminaire negocie.
Certitude : lu dans le code

BUG-033 - Fuites residuelles de montants, Comptable autorise aux avoirs et droits Cloture
contournes
Gravite : IMPORTANT
Ce qui se passe : Plusieurs failles secondaires de droits subsistent : un compte Comptable
  historique peut creer des avoirs alors que cette action est reservee a la Directrice ; la
  cloture de caisse ignore les restrictions fines facturation AUCUN ou voir_montants faux ;
  l'ancien role SERVEUR contourne la vue restreinte des notes de sejour ; enfin, si voir_montants
  est retire a un compte, les montants fuient encore dans totalInWordsFr, subDescription, les
  sejours client, halfPortionPriceFcfa et les exports.
Comment le voir : 1. Avec un compte ayant voir_montants a faux, consultez GET /api/invoices/<id>
  ou GET /api/guests/<id>/stays : montants visibles en clair ou en toutes lettres. 2. Avec un
  compte Reception sans droit facturation, appelez POST /api/billing/cash-closure : 201 Created.
Qui est touche : Directrice (gestion fine des droits par employe), Reception, Comptable, Serveur.
Preuve : Lu dans le code : apps/api/src/billing/billing.controller.ts:43-51,235-248 ;
  cash-closure.controller.ts:12-39 ; guests.controller.ts:48-61 ;
  restaurant.service.ts:499-504,1964 ; common/utils/mask-amounts.util.ts:1-52.
Cause probable : Normalisation SERVEUR manquante dans BillingController, exception legacy
  COMPTABLE sur credit-notes, @Roles au lieu de @Acces sur CashClosureController, et champs
  textuels/secondaires oublies dans maskAmountsInPayload().
Risque pour l hotel : Operations comptables faites sans autorisation et fuites de chiffres a des
  comptes restreints.
Correction proposee : Retirer l'exception COMPTABLE sur credit-notes, passer CashClosureController
  sur @Acces, normaliser SERVEUR partout et completer maskAmountsInPayload() (totalInWordsFr,
  subDescription, halfPortionPriceFcfa, stays). Effort : moyen. Test a ajouter : matrice de tests
  RBAC avec voir_montants=false sur facturation, clients, restaurant et cloture.
Certitude : lu dans le code

BUG-034 - Remise ou suppression de ligne peut cacher un trop-percu et la note oublie l'acompte
Gravite : IMPORTANT
Ce qui se passe : Sur une note de 100 000 FCFA ou le client a deja paye 80 000 FCFA, appliquer une
  remise de 50 000 FCFA ou supprimer une ligne ramene le total a 50 000 FCFA mais le solde affiche
  0 FCFA : les 30 000 FCFA a rendre au client disparaissent. De plus, sur l'ecran Note de sejour,
  la ligne Deja encaisse oublie l'acompte s'il est porte par depositFcfa, ce qui cree une
  soustraction illogique a l'ecran.
Comment le voir : 1. Sur une note de 100 000 FCFA avec 80 000 FCFA encaisses, appliquez une remise
  de 50 000 FCFA : reste a payer = 0, aucune alerte de trop-percu. 2. Sur une note avec
  depositFcfa > 0, comparez Total, Deja encaisse et Reste a payer dans note-sejour-page.
Qui est touche : Reception, Directrice, Comptable ; lors des remises commerciales et acomptes.
Preuve : Lu dans le code : apps/api/src/billing/billing.service.ts:1237-1284,1690-1727 (pas de
  controle totalFcfa >= settledTotal et pas de garde CANCELLED dans updateDiscount) ;
  apps/web/src/app/facturation-v3/components/note-sejour-page.component.ts:580.
Cause probable : Math.max(0, total - paid) masque tout solde negatif apres remise/suppression, et
  le template Angular affiche n.paidAmountFcfa sans additionner n.depositFcfa.
Risque pour l hotel : Litige avec un client a qui l'hotel doit rendre de l'argent, et
  incomprehension a la caisse.
Correction proposee : Interdire une remise ou suppression qui rendrait totalFcfa inferieur au deja
  encaisse (et bloquer updateDiscount sur facture annulee), et afficher paidAmountFcfa +
  depositFcfa dans Note de sejour. Effort : petit. Test a ajouter : test integration remise >
  solde refusee en 409.
Certitude : lu dans le code

BUG-035 - Dates formatees en heure locale du serveur au lieu de Dakar et comparaison 12 mois
faussee
Gravite : IMPORTANT
Ce qui se passe : Plusieurs PDF, references de commandes/reservations et clotures utilisent
  l'heure locale de la machine au lieu du fuseau Africa/Dakar : sur un ordinateur regle en France
  (UTC+1), un encaissement du 31 decembre a 23h30 heure de Dakar s'imprime au 1er janvier de
  l'annee suivante. Dans Rapports, la periode 12 mois compare l'annee en cours (ex. 336 jours au 2
  decembre) a toute l'annee precedente (365 jours), affichant une fausse baisse de -8 % a activite
  egale.
Comment le voir : 1. Ouvrez /rapports en Directrice, choisissez 12 mois avec Comparer : la periode
  courante s'arrete aujourd'hui mais la periode precedente couvre jusqu au 31 decembre. 2. Lire
  billing.service.ts:1897,2039 et reservations.service.ts:261 (toLocaleString sans timeZone
  Africa/Dakar).
Qui est touche : Directrice, Comptable, Reception ; en soiree autour de minuit et sur les bilans
  annuels.
Preuve : Lu dans le code : apps/api/src/rapports/rapports-date.util.ts:195-213 ;
  apps/api/src/billing/billing.service.ts:549,589,1897,2039,2058 ; reservations.service.ts:261 ;
  restaurant.service.ts:1135 ; note-sejour-page.component.ts:1199-1205.
Cause probable : Oubli de { timeZone: Africa/Dakar } et de getDakarYear() sur les formatages ;
  prevEndInclusiveIso non borne a la meme duree sur 12m (contrairement a mois).
Risque pour l hotel : Erreurs de date sur les factures de nuit, decalage d'annee au 31 decembre et
  mauvaise analyse annuelle.
Correction proposee : Centraliser un formateur de date Africa/Dakar partout (back et front) et
  borner la periode precedente de 12m au meme nombre de jours que la periode courante. Effort :
  petit. Test a ajouter : tests unitaires a 23h30 Dakar le 31/12 (en TZ Europe/Paris) et test 12m
  a duree egale.
Certitude : lu dans le code

BUG-036 - La barre de recherche en haut de l'ecran et la cloche de secours ne font rien
Gravite : IMPORTANT
Ce qui se passe : Tout en haut de l'application, une grande barre propose Rechercher une
  reservation, client, chambre... mais taper un texte et appuyer sur Entree ne declenche aucune
  action. Pour un utilisateur peu habitue aux logiciels, ce champ visible sur tous les ecrans
  donne l'impression que l'application est bloquee.
Comment le voir : 1. Connectez-vous en Directrice ou Reception. 2. Tapez 101 dans le champ de
  recherche en haut et appuyez sur Entree. Resultat obtenu : rien ne se passe. Resultat attendu :
  recherche fonctionnelle ou champ masque tant qu'il n'est pas branche.
Qui est touche : Directrice, Reception, Comptable ; visible sur tous les ecrans.
Preuve : Reproduit dans Playwright sur /tableau-de-bord (searchVisible: true, searchHasEffect:
  false). Code : apps/web/src/app/shared/components/header/header.component.ts lignes 105-119 et
  174-182.
Cause probable : Element HTML issu de la maquette sans aucun evenement (input)/(keydown) ni
  service de recherche, et bouton cloche de repli sans (click).
Risque pour l hotel : Perte de temps et confusion permanente pour l'equipe qui essaie de chercher
  un client ou une chambre par ce champ.
Correction proposee : Brancher la recherche rapide sur clients, chambres et reservations (ou
  retirer ce champ jusqu'a son implementation) et retirer la cloche inactive. Effort : petit a
  moyen. Test a ajouter : test E2E verifiant que la recherche renvoie des resultats ou n'est plus
  affichee inactive.
Certitude : reproduit

BUG-037 - Deconnexion brutale apres 15 minutes sur plusieurs ecrans et flux SSE non coupes a la
revocation
Gravite : IMPORTANT
Ce qui se passe : Neuf services frontend (Clients, Facturation, Seminaire, Tarifs, Chambres,
  Planning, Reservations, Parametres, Rapports) appellent directement fetch() sans passer par le
  renouvellement automatique du jeton. Au bout de 15 minutes, les clics echouent en 401 et les
  flux temps reel s'arretent definitivement au lieu de renouveler la session. A l'inverse, quand
  la Directrice desactive un compte, le flux /equipe-du-jour/stream reste ouvert indefiniment.
Comment le voir : 1. Lire clients.service.ts:185, facturation.service.ts:193-851,
  seminar.service.ts:118-418 (fetch brut sans authenticatedFetch ni credentials include). 2. Lire
  daily-staff.controller.ts:56-78 (absence de takeUntil(sessionRevocation)) et
  notifications.service.ts:152-156 (sortie definitive sur 401).
Qui est touche : Tous les profils apres 15 minutes de travail continu ; Directrice pour la
  securite des sessions revoquees.
Preuve : Lu dans le code :
  apps/web/src/app/core/services/{clients,seminar,tariffs,rooms,planning,reservation-modal,hotel-s
  ettings,notifications,daily-staff}.service.ts ; facturation.service.ts ; rapports.service.ts ;
  apps/api/src/daily-staff/daily-staff.controller.ts:56-78.
Cause probable : Adoption partielle de authService.authenticatedFetch(), oubli de credentials
  include sur 3 services, et oubli de SessionRevocationService sur /equipe-du-jour/stream ainsi
  que lors des logout/modifications de droits.
Risque pour l hotel : Erreurs inexpliquees toutes les 15 minutes en pleine saisie et maintien
  d'ecoute temps reel apres revocation d'un compte.
Correction proposee : Faire passer 100 % des appels REST et SSE par authenticatedFetch() (avec
  rafraichissement sur 401 et arret hors ligne), et brancher SessionRevocationService sur
  /equipe-du-jour/stream et toutes les revocations. Effort : moyen. Test a ajouter : test
  unitaire/integration renouvellement apres expiration JWT + coupure SSE a la desactivation.
Certitude : lu dans le code

BUG-038 - Menu lateral affiche HOTEL 0 CLES pour le Cuisinier et mots techniques anglais dans
Chambres
Gravite : IMPORTANT
Ce qui se passe : Quand un Cuisinier ouvre son ecran Cuisine, l'en-tete du menu lateral affiche
  Residence Blue - HOTEL 0 CLES - THIES au lieu de 12 cles, car l'erreur 403 sur /api/rooms vide
  le compteur. Dans l'ecran Chambres, certains messages de retour affichent des codes anglais
  bruts comme CLEANING, FREE ou Erreur serveur (500) a un personnel non technique.
Comment le voir : 1. Connectez-vous en Cuisinier sur /cuisine et regardez en haut a gauche du menu
  lateral : HOTEL 0 CLES. 2. Lire apps/web/src/app/core/services/rooms.service.ts lignes 944, 961,
  1221.
Qui est touche : Cuisinier (en permanence), Reception et Menage (messages techniques).
Preuve : Reproduit dans Playwright sur /cuisine (sortie salle-seminaire.spec.ts:211 affichant
  "Residence Blue / HOTEL 0 CLES - THIES"). Code : apps/web/src/app/core/services/rooms.service.ts
  lignes 326, 944, 961, 1221.
Cause probable : Le menu lit roomsService.totalCount() qui tombe a 0 quand le profil n'a pas acces
  aux chambres ; rooms.service.ts interpole directement le code statut anglais targetStatus.
Risque pour l hotel : Image peu professionnelle et messages incomprehensibles pour le personnel de
  terrain.
Correction proposee : Lire le nombre de cles (12) depuis les parametres de l'hotel (ou cacher le
  compteur si pas d'acces chambres) et traduire 100 % des statuts et erreurs HTTP en francais
  simple. Effort : petit. Test a ajouter : test E2E verifiant 12 cles ou absence de 0 cles sur
  /cuisine.
Certitude : reproduit

BUG-039 - Contournement du blocage anti-piratage par X-Forwarded-For + branche Pannes Technique
non fusionnee
Gravite : IMPORTANT
Ce qui se passe : Deux anomalies d'architecture et de securite coexistent : cote connexion, le
  serveur lit directement l'en-tete falsifiable X-Forwarded-For avant req.ip, permettant a un
  attaquant de contourner le blocage anti-force-brute par IP et de falsifier les IP dans l'audit.
  Cote depot Git, la branche feature/pannes-technique (ecran technique dedie et table
  room_problems) n'a jamais ete fusionnee dans master.
Comment le voir : 1. Envoyez des tentatives POST /api/auth/login en changeant X-Forwarded-For a
  chaque requete : le blocage par IP ne se declenche jamais. 2. Executez git branch --no-merged
  master : feature/pannes-technique et fix/icone-couleur-parametres apparaissent non fusionnees.
Qui est touche : Securite generale de l'application et equipe Technique (ecran dedie absent de
  master).
Preuve : Lu dans le code et Git : apps/api/src/auth/auth.controller.ts:28-37 ;
  apps/api/src/auth/auth.service.ts:326-356 ; sortie git branch --no-merged master
  (feature/pannes-technique : 6 commits non fusionnes).
Cause probable : extractMeta() priorise req.headers[x-forwarded-for] au lieu de faire confiance a
  req.ip (deja configure avec trust proxy 1) ; la branche pannes-technique a diverge d'un ancien
  master.
Risque pour l hotel : Exposition aux attaques par essais de mots de passe multi-comptes et perte
  possible d'une fonctionnalite attendue par l'hotel.
Correction proposee : Utiliser uniquement req.ip dans extractMeta() sur tous les controleurs, et
  statuer avec la direction sur la reprise ou la suppression propre de feature/pannes-technique.
  Effort : petit pour IP, grand si reprise de la branche. Test a ajouter : test securite verifiant
  que forger X-Forwarded-For ne contourne plus le 429.
Certitude : lu dans le code

BUG-040 - Defauts de mise en page PDF/Excel et fenetres modales non conformes sur mobile
Gravite : IMPORTANT
Ce qui se passe : Les PDF de factures affichent les montants sans separateur de milliers (1250000
  FCFA), cassent la fleche de sejour Unicode en police Helvetica et risquent un chevauchement sur
  la droite ; dans Excel Rapports, deux totaux SUM omettent la valeur precalculee (result) et
  s'affichent a 0 sur mobile ; dans le PDF Rapports, un total depassant 10 millions FCFA deborde
  sa colonne. Cote web, la fenetre modale commune ne passe pas en plein ecran sur telephone car
  ses styles en ligne ecrasent le CSS mobile, et deux fenetres (Accueil et Reservation)
  n'utilisent pas ModalShellComponent.
Comment le voir : 1. Telechargez une facture PDF (montants colles sans espace et fleche cassee) et
  ouvrez l'Excel Rapports sur telephone (Total semaines et Total Top 10 sans valeur cachee). 2.
  Ouvrez une modale a 360 px : elle reste encadree au lieu d'etre plein ecran ; 4 ecrans utilisent
  encore alert() ou confirm() du navigateur.
Qui est touche : Directrice, Comptable, Reception (clients recevant la facture PDF et usage
  smartphone).
Preuve : Lu dans le code : apps/api/src/billing/billing.service.ts:589,1819,1843-1886 ;
  rapports-excel.helper.ts:421-424,485-486 ; rapports-pdf.helper.ts:827-908 ;
  apps/web/src/app/shared/components/modal-shell/modal-shell.component.ts:33-35 ;
  reservation-modal.component.ts:63-76 ; dashboard-page.component.ts:278-313.
Cause probable : Absence de formatage FCFA et de nettoyage WinAnsi dans Billing PDF ; omission de
  result sur 2 formules ExcelJS ; attributs [style.maxWidth]/[style.maxHeight] prioritaires sur
  les classes Tailwind max-[767px].
Risque pour l hotel : Factures remises aux clients peu lisibles, totaux a 0 sur visionneuse mobile
  et modales difficiles a valider sur petit telephone.
Correction proposee : Partager le formateur FCFA et pdfSafeText pour les PDF, ajouter result aux
  formules SUM, elargir les colonnes PDF rapports, remplacer les styles inline de
  ModalShellComponent par des classes CSS et supprimer alert()/confirm(). Effort : moyen. Test a
  ajouter : tests unitaires PDF/Excel + test Playwright verifiant modale plein ecran a 360 px.
Certitude : lu dans le code

BUG-041 - Boutons de filtres et fermeture menu mobile trop petits (24 a 36 px au lieu de 44 px)
Gravite : MINEUR
Ce qui se passe : Sur Planning, Clients, Facturation et sur le bouton de fermeture du menu mobile
  (360 px), plusieurs boutons mesurent entre 24 et 36 pixels de hauteur au lieu du minimum
  confortable de 44 pixels. Cela ne provoque aucun debordement horizontal (0 pixel d'overflow
  mesure aux 5 largeurs), mais rend les clics tactiles moins aises sur tablette ou telephone.
Comment le voir : 1. Ouvrez /planning, /clients ou /facturation sur tablette ou telephone.
  Resultat obtenu : filtres Toutes/Libres a 24 px, navigation date Planning a 32 px, filtres
  Clients a 32 px, onglets Comptoir a 36 px, croix menu mobile a 36 px. Resultat attendu : au
  moins 44 px de hauteur tactile.
Qui est touche : Directrice, Reception, Comptable sur tablette et smartphone ; quotidien.
Preuve : Reproduit dans Playwright aux 5 largeurs (360/768/1024/1280/1440 px) : Planning 24-32 px,
  Clients 32 px, Facturation 30-36 px, close sidebar 36 px. Code : sidebar.component.ts:69,
  planning-page.component.ts:41,231-252, reservation-modal.component.css:110.
Cause probable : Classes compactes py-1 et w-9 h-9 utilisees sur des boutons interactifs.
Risque pour l hotel : Erreurs de toucher sur ecran tactile et confort reduit.
Correction proposee : Passer ces boutons a min-h-[44px] (ou zone tactile etendue) et corriger le
  double signe + sur le bouton Nouvelle reservation de Planning. Effort : petit. Test a ajouter :
  verification hauteur >= 44 px dans le script responsive.
Certitude : reproduit

BUG-042 - Date de demo 2026-11-10, mot Bungalow et anciennes coordonnees fiscales dans le code
Gravite : MINEUR
Ce qui se passe : Des traces d'anciennes maquettes subsistent : toute reservation se terminant le
  2026-11-10 affiche Depart aujourd'hui en permanence ; les valeurs de secours des parametres et
  du seed utilisent encore un faux NINEA (004819230), un faux telephone (+221 33 957 00 00) et le
  mot interdit Bungalow ; la page de connexion affiche une meteo figee a 28 C.
Comment le voir : 1. Lire apps/api/src/reservations/reservations.service.ts:45 (outIso ===
  2026-11-10). 2. Lire apps/web/src/app/core/services/hotel-settings.service.ts:57-61,
  apps/api/prisma/seed.ts:236-240,430 et connexion-page.component.ts:40-44.
Qui est touche : Directrice, Reception (affichage incoherents si cache vide ou reinitialisation).
Preuve : Lu dans le code : reservations.service.ts:45 ; hotel-settings.service.ts:57-61 ;
  seed.ts:236-240,430 ; connexion-page.component.ts:40-44 ; planning.service.ts:499-500,779-797 ;
  administration-liste-comptes-page.component.ts:499 (.includes aissatou).
Cause probable : Nettoyage incomplet apres les phases de maquettes et la migration
  tarifs_location.
Risque pour l hotel : Affichage de fausses coordonnees legales en mode hors ligne initial ou de
  mauvais statut de depart.
Correction proposee : Supprimer la date 2026-11-10, aligner les valeurs par defaut sur les vraies
  coordonnees de Thies Grand Standing, retirer la meteo fictive et remplacer le test sur le prenom
  aissatou par le role. Effort : petit. Test a ajouter : test unitaire sur formatReservationStatus
  avec date 2026-11-10.
Certitude : lu dans le code

BUG-043 - Plats en rupture ajoutables en modification, commande vide marquable Prete et blocage >
12 h
Gravite : MINEUR
Ce qui se passe : Un plat marque en rupture (SOLD_OUT) est bloque a la creation de commande mais
  accepte si on modifie une commande existante. Si tous les plats d'une commande sont signales
  manquants, la cuisine peut quand meme la marquer Prete. Enfin, une commande confirmee oubliee
  depuis plus de 12 h apparait dans la liste a cloturer mais refuse la cloture en 409.
Comment le voir : 1. Marquez un plat SOLD_OUT puis ajoutez-le via PATCH
  /api/restaurant/orders/<id>/items : accepte. 2. Signalez tous les plats indisponibles puis
  marquez READY : accepte. 3. Appelez POST /api/restaurant/orders/<id>/close-stale sur une
  commande CONFIRMED > 12 h : erreur 409.
Qui est touche : Assistant restaurant et Cuisinier ; occasionnel lors des ruptures ou commandes
  oubliees.
Preuve : Lu dans le code : apps/api/src/restaurant/restaurant.service.ts lignes 893-904 vs
  923-926, 1853-1858, 2032-2052.
Cause probable : Oubli du controle SOLD_OUT/ARCHIVED dans modifyOrderItems(), fallback reprenant
  les lignes indisponibles dans READY, et oubli de CONFIRMED dans closeStaleOrder().
Risque pour l hotel : Allers-retours inutiles entre salle et cuisine et commandes bloquees a
  l'ecran.
Correction proposee : Bloquer les plats SOLD_OUT/ARCHIVED en modification, refuser READY quand 0
  plat disponible reste, et autoriser closeStaleOrder() sur CONFIRMED. Effort : petit. Test a
  ajouter : tests integration sur ces 3 cas limites.
Certitude : lu dans le code

BUG-044 - Suppression client/facture seminaire non protegee et erreur mineure sur taxe enfants
Gravite : MINEUR
Ce qui se passe : Supprimer un client ayant un seminaire (sans nuitee) detache silencieusement le
  client du seminaire, et supprimer une note de seminaire non emise provoque une erreur 500. Sur
  les devis ou acomptes avec enfants, le decompte des personnes taxables peut afficher une
  multiplication fausse (ex. 4 x 1 000 = 8 000 FCFA) ou compter un adulte en trop si adultsCount
  est omis.
Comment le voir : 1. Lire guests.service.ts:526-559 (oublie _count.seminarBookings) et
  billing.service.ts:1751-1761 (FK Restrict sur SeminarBooking non geree). 2. Lire
  reservations.service.ts:525-531 et tariffs.service.ts:228-231.
Qui est touche : Directrice et Reception ; cas rares (seminaires ou familles avec enfants).
Preuve : Lu dans le code : apps/api/src/guests/guests.service.ts:526-559 ;
  apps/api/src/billing/billing.service.ts:1751-1761 ; reservations.service.ts:525-531 ;
  tariffs.service.ts:228-231 ; billing.service.ts:151-164.
Cause probable : Relation seminarBookings absente des verifications de suppression, et adultsCount
  utilise a la place de taxablePersons sur la ligne de taxe de sejour.
Risque pour l hotel : Perte de lien client sur un seminaire, erreur 500 ponctuelle ou libelle de
  taxe confus sur la facture.
Correction proposee : Verifier seminarBookings avant suppression client/facture et utiliser
  taxablePersons dans la ligne taxe de sejour ainsi que guestsCount - childrenCount dans
  quoteStay(). Effort : petit. Test a ajouter : tests unitaires quoteStay avec enfants et
  suppression client lie a un seminaire.
Certitude : lu dans le code

BUG-045 - Commandes Chambre et Payees immediatement ignorent le cuisinier cible et l'alerte
cuisine vide
Gravite : MINEUR
Ce qui se passe : Quand la Reception ou le serveur cree une commande Chambre (ROOM_CHARGE) ou
  payee immediatement (PAY) en choisissant un cuisinier precis, ce choix est ignore et la commande
  part a tous les cuisiniers. Si aucun cuisinier n'est en service a ce moment-la, aucune alerte
  Personne n'est en service en cuisine n'est envoyee.
Comment le voir : 1. Creez une commande ROOM_CHARGE avec targetUserId renseigne (ou alors qu'aucun
  cuisinier n'est en service). Resultat obtenu : targetUserId enregistre a null et aucune
  notification AUCUN_CUISINIER. Resultat attendu : meme comportement que SEND_TO_KITCHEN.
Qui est touche : Assistant restaurant, Reception et Cuisiniers ; quand deux cuisiniers travaillent
  ensemble ou cuisine vide.
Preuve : Lu dans le code : apps/api/src/restaurant/restaurant.service.ts lignes 1216-1219,
  1236-1238 et 1413-1427.
Cause probable : Les deux conditions testent uniquement action === SEND_TO_KITCHEN au lieu
  d'inclure ROOM_CHARGE et PAY quand la commande part en cuisine.
Risque pour l hotel : Mauvaise repartition des commandes en cuisine ou commande chambre qui attend
  sans cuisinier.
Correction proposee : Appliquer targetUserId et notifyNoCookInService() a toute commande envoyee
  en cuisine (SEND_TO_KITCHEN, ROOM_CHARGE et PAY). Effort : petit. Test a ajouter : test
  integration ciblage cuisinier sur ROOM_CHARGE.
Certitude : lu dans le code

BUG-046 - Fuites de ressources navigateur (son coupe apres 6 alertes et rafraichissement inutile)
Gravite : MINEUR
Ce qui se passe : Les alertes sonores de la cloche et de la cuisine creent un nouvel AudioContext
  a chaque sonnerie sans jamais le fermer : apres environ 6 alertes, certains navigateurs bloquent
  le son. En parallele, RoomsService interroge le serveur toutes les 10 secondes meme quand le
  flux temps reel est connecte, et plusieurs caches locaux ouvrent IndexedDB a chaque appel sans
  refermer la connexion.
Comment le voir : 1. Lire apps/web/src/app/core/services/notifications.service.ts:507,594-611 et
  restaurant-v3.service.ts:193,209-226. 2. Lire rooms.service.ts:1350-1355 (setInterval 10 s sans
  tester !sseConnected()).
Qui est touche : Cuisine et Reception laissant l'ecran allume toute la journee.
Preuve : Lu dans le code : notifications.service.ts:507,594-611 ;
  restaurant-v3.service.ts:193,209-226 ; rooms.service.ts:1350-1355 ; clients.service.ts:120,141 ;
  accueil-jour.service.ts:29-49 ; seminar-calendar.component.ts:936.
Cause probable : Absence de reutilisation d'une instance unique AudioContext et d'une connexion
  IDB partagee, plus polling permanent non conditionne a l'etat SSE.
Risque pour l hotel : Perte des alertes sonores en cuisine apres quelques commandes et
  consommation memoire croissante sur la journee.
Correction proposee : Reutiliser un seul AudioContext, centraliser la connexion IndexedDB et
  n'activer le polling 10 s que si le flux SSE est deconnecte. Effort : petit. Test a ajouter :
  test unitaire verifiant une seule creation d'AudioContext sur 10 alertes.
Certitude : lu dans le code

BUG-047 - Mode sombre residuel, texte mal encode m?nage et code mort important dans le depot
Gravite : MINEUR
Ce qui se passe : Le projet conserve encore des regles mode sombre (.dark / dark:bg-*) interdites
  par le guide visuel (un seul theme clair), un texte corrompu m?nage dans la configuration des
  modules, la route /exports qui redirige en silence vers l'Accueil, deux intercepteurs HTTP
  inutilises et 7 anciens composants Accueil remplis de donnees fictives (Bonjour Aissatou, faux
  passeport SN-982341-B).
Comment le voir : 1. Lire apps/web/tailwind.config.js:10,21,85 et
  planning-page.component.ts:879-886. 2. Lire config/modules.json:512 et
  module-config.service.ts:375 (m?nage). 3. Verifier les composants jamais importes dans
  apps/web/src/app/features/dashboard/components/.
Qui est touche : Maintenance future du logiciel et risque de confusion ou de fuite de faux textes.
Preuve : Lu dans le code : tailwind.config.js:10,21,85 ; config/modules.json:25,512 ;
  module-config.service.ts:375 ; app.routes.ts:176-179 ; app.config.ts:13 ;
  guest-profile.service.ts ; mobile-dashboard.component.ts ; export.service.ts.
Cause probable : Anciens fichiers de maquettes et configuration de transition non supprimes apres
  les refontes.
Risque pour l hotel : Dette technique, temps de compilation augmente et risque de rebrancher par
  erreur un composant fictif.
Correction proposee : Supprimer les 7 composants dashboard morts, les services/intercepteurs
  inutilises, le mode sombre et corriger l'encodage de modules.json. Effort : moyen. Test a
  ajouter : verification build + test:bundle apres nettoyage.
Certitude : lu dans le code

BUG-048 - Tests E2E obsoletes ou fragiles (9 echecs Playwright, 6 ignores) et 30 images > 80 Ko
Gravite : MINEUR
Ce qui se passe : Sur 36 tests Playwright lances sur les 14 parcours, 9 ont echoue dont plusieurs
  pour cause de tests desynchronises : reservation-modal.spec.ts attend networkidle qui n'arrive
  jamais a cause des flux SSE ouverts ; facturation-v3.spec.ts interdit l'import de
  ModalShellComponent devenu obligatoire ; rooms.spec.ts teste le bouton Ajouter chambre en
  Reception au lieu de Direction ; connexion.spec.ts cherche un ancien attribut data-test. De
  plus, 30 images depassent le budget cible de 80 Ko.
Comment le voir : 1. Lancer la suite Playwright sur connexion.spec.ts, reservation-modal.spec.ts,
  facturation-v3.spec.ts et rooms.spec.ts : echecs immediats. 2. Lancer node
  scripts/test-bundle-budgets-and-exclusion.mjs : avertissement sur 30 images > 80 Ko (jusqu'a 225
  Ko).
Qui est touche : Fiabilite des controles avant mise en ligne et vitesse de chargement sur reseau
  mobile.
Preuve : Reproduit dans task-38808 (9 echecs / 27 reussis) et script
  test-bundle-budgets-and-exclusion.mjs (30 images > 80 Ko). Tests ignores trouves dans
  deferred-modules.spec.ts:14, performance-budget.spec.ts:12,38, photos-chambres.spec.ts:136,
  visual-comparison.spec.ts:26,118.
Cause probable : Les tests n'ont pas ete mis a jour apres l'ajout des flux SSE permanents, le
  durcissement RBAC Direction et l'adoption de ModalShellComponent ; certaines miniatures webp/jpg
  restent trop lourdes.
Risque pour l hotel : Les futurs developpements risquent de ne plus executer toute la batterie E2E
  par habitude de voir des tests rouges.
Correction proposee : Remplacer waitUntil networkidle par domcontentloaded + attente d'element,
  aligner facturation-v3/rooms/connexion/cuisine-flux sur les regles actuelles, isoler le jeu de
  donnees entre tests et re-compresser les miniatures chambres < 80 Ko. Effort : moyen. Test a
  ajouter : faire passer 100 % des suites E2E au vert en un seul lancement.
Certitude : reproduit

5. CE QUI FONCTIONNE BIEN

- Chiffrement des pieces d'identite (AES-256-GCM avec cle rotative et refus de demarrer en
  production sans vraie cle) : verifie conforme.
- Cookies et sessions JWT : refresh token protege en cookie HttpOnly Strict, rotation automatique
  et detection de vol de session, verification du compte actif a chaque requete REST.
- Validation stricte globale des entrees API (ValidationPipe whitelist + forbidNonWhitelisted),
  masquage des erreurs techniques 500, protection Helmet et verification des images televersees
  (test-securite-photos 100 % vert).
- Parcours Menage sur mobile et PC : verrouillage strict sur l'ecran Chambres, aucun acces
  Accueil/Restaurant/prix a l'ecran, 0 erreur reseau a la connexion et en usage normal
  (menage-verrouillage et equipe-du-jour-ciblage verts).
- Administration des comptes et des tarifs : creation avec mot de passe provisoire, premier
  changement obligatoire, suppression de la double saisie Jours de travail, lien vers Planning de
  l'equipe et gestion de la grille tarifaire (tarifs-location et administration-comptes verts).
- Planning de l'equipe et carte Equipe du jour : en-tete adaptatif sans debordement sur les 5
  largeurs, calcul sur l'heure de Dakar (matin, passation 15h30, soir, absence, remplacement avec
  alerte double service) et mise a jour temps reel (equipe-du-jour-admin-accueil et
  planning-personnel verts).
- Workflow d'intervention technique en 3 etapes (signalement Menage/Reception -> validation
  Directrice -> reparation) : test E2E workflow-intervention-chambre vert (2/2).
- Cloture de caisse, Clients V2, Parametres hotel, Salle de seminaire (calendrier, devis,
  anti-chevauchement en base) et Rapports (ecran web, explications simples, generation PDF et
  Excel) : parcours principaux Playwright verts.
- Mise en page responsive : 0 pixel de defilement horizontal mesure sur les 11 ecrans principaux
  aux 5 largeurs (360, 768, 1024, 1280 et 1440 px) et 0 erreur console JavaScript pour la
  Directrice.

6. POINTS NON VERIFIES

- Vulnerabilites des dependances npm (npm audit) : non verifie. Raison : la requete vers
  registry.npmjs.org a echoue dans cet environnement sans acces externe au registre.
- Execution reelle de prisma migrate deploy sur une base PostgreSQL completement vierge dans
  Docker : non verifie en execution (prouve uniquement par lecture des fichiers SQL et init.sql).
  Raison : interdiction de modifier la configuration ou le volume Docker de developpement.
- Bascule reelle d'annee bissextile (29 fevrier 2028) et passage reel de minuit sur l'horloge
  systeme du serveur Docker : non verifie en temps reel (analyse effectuee par lecture du code et
  horloge simulee en test). Raison : ne pas modifier l'horloge systeme de la machine.
- Coupure reseau reelle sur Wi-Fi/4G de l'hotel et comportement du Service Worker PWA apres
  redemarrage du navigateur sur vrai telephone Android/iOS : non verifie sur materiel physique.
  Raison : tests realises dans Chromium sur poste local uniquement.
- Impression physique sur imprimante de reception (factures PDF et tickets) et lecture des
  fichiers Excel dans Microsoft Excel Windows/Mac reel : non verifie sur imprimante/Excel bureau
  (fichiers inspectes par programme avec ExcelJS et controle du code PDFKit).
- Tenue en charge prolongee (plusieurs heures avec 7 postes connectes en simultane sur Docker
  limite a 300 Mo) : non verifie sur longue duree. Raison : fenetre de test limitee a quelques
  minutes.
- Double authentification TOTP par application mobile (Google Authenticator) de bout en bout sur
  smartphone : non verifie avec un vrai telephone (code serveur et tests unitaires verifies).

7. PLAN DE CORRECTION

LOT 1 - SECURITE CRITIQUE, DROITS ET CONFIDENTIALITE
  Objectif : Fermer toutes les failles de mot de passe, d'elevation de privileges, d'IDOR et de
    fuites de prix ou de pieces d'identite.
  Bugs couverts : BUG-004, BUG-005, BUG-006 (volet droits), BUG-011, BUG-012, BUG-023, BUG-027,
    BUG-030, BUG-033, BUG-039 (volet X-Forwarded-For).
  Fichiers : apps/api/src/auth/{auth.controller,auth.service,dto/auth.dto}.ts ;
    apps/api/src/rooms/{rooms.controller,rooms.service,dto/update-room.dto}.ts ;
    apps/api/src/reservations/{reservations.controller,reservations.service,dto/reservation.dto}.t
    s ; apps/api/src/restaurant/{restaurant.controller,restaurant.service}.ts ;
    apps/api/src/billing/{billing.controller,cash-closure.controller}.ts ;
    apps/api/src/tariffs/tariffs.controller.ts ; apps/api/src/shifts/shifts.controller.ts ;
    apps/api/src/daily-staff/daily-staff.service.ts ; apps/api/src/guests/guests.service.ts ;
    apps/api/src/common/utils/mask-amounts.util.ts ; config/modules.json.
  Risques de migration : Faible (ajout optionnel d'une colonne hash HMAC pour doublon piece
    d'identite sans toucher aux donnees existantes).
  Tests : Suite API integration + securite complete, tests RBAC 403/400 pour chaque faille, test 0
    fuite FCFA pour Menage/Technique.
  Effort : grand - Modele conseille : high

LOT 2 - EXACTITUDE FINANCIERE, FACTURATION, RAPPORTS ET CONCURRENCE
  Objectif : Garantir des chiffres 100 % justes entre sejours, restaurant, avoirs, caisse,
    Accueil, Rapports et exports, sans doublon ni trou de numerotation.
  Bugs couverts : BUG-001, BUG-009, BUG-010, BUG-013, BUG-014, BUG-015, BUG-024, BUG-031, BUG-032,
    BUG-034, BUG-035, BUG-040 (volet PDF/Excel), BUG-044.
  Fichiers : 
    apps/api/src/billing/{billing.service,billing-totals.helper,cash-closure.service}.ts ;
    apps/api/src/restaurant/restaurant.service.ts ;
    apps/api/src/reservations/reservations.service.ts ; apps/api/src/seminar/seminar.service.ts ;
    apps/api/src/rapports/{rapports.service,rapports-date.util,rapports-excel.helper,rapports-pdf.
    helper}.ts ; apps/api/src/accueil/accueil.service.ts ;
    apps/api/src/exports/exports.service.ts ; apps/api/src/tariffs/tariffs.service.ts ;
    apps/web/src/app/facturation-v3/components/note-sejour-page.component.ts.
  Risques de migration : Moyen (ajout d'une contrainte UNIQUE sur payments.reversed_payment_id et
    index unique sur note ouverte par reservation : verifier absence de doublons avant
    deploiement).
  Tests : Tests de concurrence Promise.all (paiement, checkout, avoir, reverse, payExistingOrder),
    test ROOM_CHARGE + nuitees, test reconciliation SQL Accueil/Comptoir/Cloture/Rapports, tests
    PDF/Excel UTF-8.
  Effort : grand - Modele conseille : high

LOT 3 - PARCOURS EXPLOITATION CASSES ET SYNCHRONISATION TEMPS REEL
  Objectif : Supprimer la boucle infinie 403, reparer Check-in/Check-out Accueil, Annulation,
    Prolonger/Modifier Planning, concurrence Cuisine, Cloche et temps reel Chambres/Equipes.
  Bugs couverts : BUG-002, BUG-003, BUG-006 (volet check-out), BUG-007, BUG-008, BUG-016, BUG-021,
    BUG-022, BUG-025, BUG-026, BUG-028, BUG-029, BUG-043, BUG-045.
  Fichiers : apps/web/src/app/core/services/{rooms,planning,reservation-modal}.service.ts ;
    apps/web/src/app/features/dashboard/pages/dashboard-page/dashboard-page.component.ts ;
    apps/web/src/app/features/planning/planning-page.component.ts ;
    apps/api/src/reservations/reservations.service.ts ;
    apps/api/src/rooms/{rooms.controller,rooms.service,room-interventions.service}.ts ;
    apps/api/src/restaurant/restaurant.service.ts ;
    apps/api/src/notifications/{notifications.controller,notifications.service}.ts ;
    apps/api/src/shifts/shifts.service.ts ; apps/api/src/administration/administration.service.ts.
  Risques de migration : Aucun (uniquement logique serveur et frontend).
  Tests : Faire repasser restaurant-v3.e2e-spec.ts:565 au vert, tests Playwright multi-navigateurs
    (0 requete 403 Cuisinier/Comptable/Technique, Prolonger+F5, check-out -> Menage < 2 s, cloche
    read-all).
  Effort : grand - Modele conseille : high

LOT 4 - HORS LIGNE, AUTHENTIFICATION CONTINUE, MIGRATIONS ET NGINX DOCKER
  Objectif : Rendre le logiciel fiable sur base neuve, sans coupure temps reel dans Docker et
    utilisable sans perte de donnees lors d'une coupure internet.
  Bugs couverts : BUG-018, BUG-019, BUG-020, BUG-037, BUG-046.
  Fichiers : apps/web/nginx.conf ; docker/postgres/init.sql ; apps/api/prisma/seed.ts ;
    apps/api/prisma/migrations/ ; apps/web/src/app/core/offline/{idb,outbox}.service.ts ;
    apps/web/src/app/core/services/{auth,reservation-modal,clients,seminar,tariffs,rooms,planning,
    hotel-settings,notifications,daily-staff}.service.ts ;
    apps/web/src/app/facturation-v3/services/facturation.service.ts ;
    apps/web/src/app/restaurant-v3/services/restaurant-v3.service.ts ;
    apps/api/src/daily-staff/daily-staff.controller.ts.
  Risques de migration : Eleve sur l'ordre des migrations : ne pas modifier les migrations deja
    appliquees sur la base de production sans verifier les checksums Prisma ; privilegier init.sql
    + nouvelle migration corrective.
  Tests : Test de deploiement Docker sur volume Postgres vierge + verifyAuditChain, test SSE et
    en-tetes securite a travers Nginx, tests Playwright offline -> creation/paiement -> online.
  Effort : grand - Modele conseille : high

LOT 5 - INTERFACE, NAVIGATION MOBILE, ERGONOMIE, NETTOYAGE ET TESTS E2E
  Objectif : Corriger le lien mobile mort, la recherche inactive, les modales mobile, les
    libelles/tailles tactiles, supprimer le code mort et stabiliser 100 % des tests.
  Bugs couverts : BUG-017, BUG-036, BUG-038, BUG-039 (decision branche pannes-technique), BUG-040
    (volet ModalShell/alert), BUG-041, BUG-042, BUG-047, BUG-048.
  Fichiers : apps/web/src/app/shared/components/{layout,header,sidebar,modal-shell}/ ;
    apps/web/src/app/features/reservation-modal/ ; apps/web/src/app/features/planning/ ;
    apps/web/src/app/features/connexion/ ; apps/web/src/app/features/dashboard/components/ ;
    apps/web/tailwind.config.js ; config/modules.json ; apps/web/e2e/*.spec.ts.
  Risques de migration : Aucun.
  Tests : Playwright complet (100 % vert sur toutes les suites actives), controle 5 largeurs
    (360/768/1024/1280/1440 px), boutons >= 44 px, test:bundle et optimisation images < 80 Ko.
  Effort : moyen - Modele conseille : medium

8. QUESTIONS POUR LE DIRECTEUR

1. Quand une reservation est enregistree pour le mois prochain, le chiffre d'affaires dans
  Rapports doit-il compter uniquement les factures emises (et ventes restaurant payees), ou aussi
  les sejours futurs non encore factures ? Valeur par defaut conseillee : uniquement les factures
  emises et ventes restaurant payees.

2. Les prix affiches au restaurant et sur la grille des chambres incluent-ils deja les frais de
  service, ou les frais de service doivent-ils s'ajouter en plus du prix affiche ? Valeur par
  defaut conseillee : laisser les frais de service a 0 % (tout compris dans le prix affiche).

3. Que souhaitez-vous faire de l'ancienne branche non fusionnee feature/pannes-technique (ecran
  Technique dedie separe de l'ecran Chambres) : l'abandonner car le suivi des pannes actuel dans
  Chambres suffit, ou la reprendre plus tard ? Valeur par defaut conseillee : garder le suivi
  actuel dans Chambres (corrige en Lot 1 et Lot 3) et archiver l'ancienne branche.

4. Le bouton Resas dans la barre du bas sur telephone doit-il ouvrir directement la fenetre
  Nouvelle reservation, ou mener vers Facturation ? Valeur par defaut conseillee : ouvrir
  directement la fenetre Nouvelle reservation.

5. Faut-il conserver une barre de recherche globale en haut de l'ecran (clients, chambres,
  reservations) ou la retirer pour garder un en-tete plus simple ? Valeur par defaut conseillee :
  la brancher sur la recherche rapide de clients et chambres.

6. Le module separe Exports (/api/exports/download, actuellement fictif) doit-il etre supprime au
  profit des boutons PDF/Excel deja presents dans Facturation et Rapports, ou reconstruit ? Valeur
  par defaut conseillee : le supprimer pour eviter un double emploi.

7. Sur le poste de la Reception, qui a le droit d'annuler une commande restaurant deja payee ou de
  faire un check-out avec un solde impaye ? Valeur par defaut conseillee : Directrice uniquement.

8. En cas de coupure internet prolongee, souhaitez-vous que l'application reste consultable hors
  ligne meme si l'utilisateur recharge la page (en memorisant la session localement de maniere
  chiffree jusqu'a 8 h) ? Valeur par defaut conseillee : oui, pour ne pas bloquer la reception
  pendant une coupure.

9. DECISIONS VALIDEES PAR LA DIRECTION (2 DECEMBRE 2026)

1. Le CA dans les rapports compte uniquement les factures emises et les ventes restaurant payees.
2. Les frais de service restent a 0 % (tout est inclus dans le prix affiche).
3. L'ancienne branche feature/pannes-technique est abandonnee (on garde le suivi actuel corrige).
4. Le bouton Resas sur mobile ouvrira directement la fenetre Nouvelle reservation.
5. La recherche globale sera branchee sur la recherche rapide de clients et chambres.
6. Le module separe Exports est supprime (on garde les boutons PDF/Excel de Facturation et Rapports).
7. Seule la Directrice peut annuler une commande restaurant payee ou faire un check-out avec dette.
8. En cas de coupure, l'application reste consultable hors ligne (session memorisee chiffree 8h).
