# Prompt : guide complet du menu Rapports (fichier rapp.txt, lecture seule)

Mode autonome, aucune question. MISSION EN LECTURE SEULE : ne modifie, ne supprime et ne crée AUCUN fichier de
code, aucune migration, aucune donnée. Ne lance aucune commande qui écrit en base. Le seul fichier créé est
docs/analyses/rapp.txt (texte simple), sur une branche docs/guide-rapports, commit de ce fichier seul. N'affiche
jamais le contenu des .env. Ne fusionne rien. Les tests et le build ne se lancent que sur la base de TEST.

OBJECTIF
Produire un guide complet, en français très simple, de TOUT ce qu'il faut savoir sur le menu « Rapports » :
ce qu'il montre, d'où viennent les chiffres, comment chaque chiffre est calculé, comment les lire, qui peut les
voir, ce qu'ils ne disent pas, et comment vérifier qu'ils sont justes. Lecteurs : la directrice et la comptable
(pas des informaticiens), puis le développeur. Base-toi sur le CODE RÉEL (api, web, schéma, requêtes, exports,
tests), pas sur les noms ni sur la documentation : si la documentation (docs/rapports/DEFINITIONS.md,
A-VALIDER.md) dit autre chose que le code, signale l'écart. Ce qui n'est pas vérifié s'écrit « non vérifié ».

FORMAT DU FICHIER rapp.txt
Texte brut UNIQUEMENT : pas de Markdown, pas de tableaux dessinés avec des barres, pas d'emoji. Titres en
MAJUSCULES numérotés, lignes de 100 caractères au plus, listes avec des tirets, exemples chiffrés avec des
nombres inventés clairement marqués « EXEMPLE ». Phrases courtes. Pas de jargon : si un mot technique est
indispensable, explique-le la première fois. Le fichier doit pouvoir être collé dans un message ou un document
Word sans mise en forme.

PLAN DU GUIDE (respecte l'ordre)
1. À QUOI SERT LE MENU RAPPORTS : en 10 lignes, pour la directrice.
2. QUI PEUT LE VOIR ET QUI NE PEUT PAS : profils autorisés, ce que voit chaque profil, ce qui se passe pour
   les autres (menu absent, adresse refusée), preuve dans le code.
3. LES RÈGLES DE CALCUL COMMUNES, en langage simple : à quelle date une vente est comptée (jour du service ?
   date de la facture ?), ce qui est exclu (annulations), ce qui est déduit (avoirs, remboursements), hors
   taxes ou taxes comprises, arrondis, fuseau horaire de Dakar, comment les prix des chambres, de la salle de
   séminaire et des pauses sont classés (hébergement, restaurant et bar, autres), ce qui arrive aux ventes
   d'un client de passage. Dis clairement ce qui est CERTAIN et ce qui doit être validé par la comptable.
4. LES PÉRIODES ET LA COMPARAISON : 30 jours, 3 mois, 12 mois, mois en cours ; ce que fait la case
   « Comparer à la période précédente » ; comment le mois en cours est comparé (mêmes jours du mois
   précédent) ; ce qui se passe quand la période précédente est vide.
5. LES TUILES (une rubrique par tuile) : Chiffre d'affaires, Hébergement, Restaurant et bar, Chambres occupées,
   Argent encaissé, Reste à encaisser (et toute autre tuile réellement présente). Pour chacune : ce que ça veut
   dire en une phrase, la formule exacte en mots, la source dans la base (tables et champs, par leur nom),
   un exemple chiffré, comment la lire (bon signe, mauvais signe), et ses pièges.
6. LES DIAGRAMMES (une rubrique par diagramme réellement présent) : évolution du chiffre d'affaires et ses
   repères (meilleurs jours, plus bas, plus forte hausse et baisse, tendance), ventes par type et par
   semaine, chambres occupées par jour, argent encaissé par mode de paiement, origine des réservations,
   ventes par catégorie de chambre, jours de la semaine, plats les plus vendus. Pour chacun : ce qu'il montre,
   comment le lire, quand il apparaît ou disparaît (conditions « pas de données, pas de diagramme »), la
   source des chiffres, les pièges.
7. LES PHRASES EXPLICATIVES : liste de chaque phrase que le logiciel écrit tout seul, ses seuils (par
   exemple 20 %, 7 jours, 3 semaines) lus dans le code, quand elle apparaît, quand elle n'apparaît pas, et le
   fait qu'elle ne donne jamais de cause.
8. LE TABLEAU JOUR PAR JOUR : colonnes, total, comment les lignes sont construites.
9. LES EXPORTS PDF ET EXCEL : contenu, feuilles et colonnes, formats, ce qui est exporté et ce qui ne l'est pas,
   droits, journal d'actions, nom de fichier.
10. COMMENT VÉRIFIER QU'UN CHIFFRE EST JUSTE : méthode pas à pas pour comparer un chiffre avec Facturation (liste
    de factures, paiements, clôture de caisse) et avec le planning ; exemples de contrôles à faire chaque
    semaine ; les causes habituelles d'écart (annulations, avoirs, ventes d'un autre jour, taxes, fuseau,
    données de test restées en base).
11. CE QUE LES RAPPORTS NE DISENT PAS : limites (par exemple dépenses, marges, no-shows, dates personnalisées),
    ce qui est volontairement reporté, ce qui serait trompeur de conclure.
12. QUESTIONS À VALIDER AVEC LA COMPTABLE ET LA DIRECTRICE : chaque règle de calcul qui n'est pas évidente, avec
    la valeur actuelle du code et la question à poser.
13. ÉTAT RÉEL DE LA FIABILITÉ : problèmes ou écarts trouvés (calculs, arrondis, TVA, taxe de séjour,
    classements des ventes, performances, accessibilité), chacun avec gravité (bloquant, important, confort),
    preuve (fichier et ligne), risque pour l'hôtel et correction proposée ; résultats des tests de rapports
    exécutés sur la base de test.
14. GLOSSAIRE : tous les mots utilisés dans l'écran, expliqués en une phrase.
15. QUESTIONS FRÉQUENTES : au moins 12 questions que la directrice pourrait poser (« pourquoi ce jour est vide ?
    », « pourquoi le total ne correspond pas à ma caisse ? », « pourquoi une baisse de 27 % ? »), avec la
    réponse.

RÈGLES
- Appuie chaque affirmation sur du code lu (fichier et ligne, mis entre parenthèses) ou sur une exécution en
  lecture ; sinon écris « non vérifié ». N'invente aucune fonction ni aucun chiffre ; les exemples chiffrés sont
  marqués « EXEMPLE ».
- Si un diagramme, une tuile ou un export décrits dans la documentation n'existent pas dans le code, dis-le.
  Si le code contient une fonction que la documentation ne mentionne pas, ajoute-la au guide.
- Reste neutre : ne recommande aucun changement de règle de gestion ; propose seulement des corrections
  techniques ou des questions à valider.
- Si le guide est trop long pour une seule passe, procède rubrique par rubrique, écris le fichier au fur et à
  mesure et termine toujours par les parties 12 et 13.
- Termine ta réponse par un résumé en cinq lignes : nombre de rubriques écrites, nombre d'écarts entre
  documentation et code, nombre de points à valider avec la comptable, nombre de problèmes de fiabilité par
  gravité, chemin du fichier.
