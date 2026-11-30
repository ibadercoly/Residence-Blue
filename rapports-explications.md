# Prompt : explications simples sous chaque statistique du menu Rapports (branche feature/rapports-explications)

Mode autonome, aucune question. Branche feature/rapports-explications depuis la branche principale à jour.
Concerne UNIQUEMENT les textes d'explication de l'écran Rapports (web), du PDF et de l'Excel. Ne modifie AUCUN
calcul, aucune règle de gestion, aucune route d'API existante, aucun droit d'accès. N'affiche jamais le contenu des
.env. Lis d'abord docs/analyses/rapp.txt (surtout les parties 3, 5, 6, 7, 8, 13 et 15) : c'est le guide du code réel.
Procède en TROIS commits (1 textes et phrases calculées, 2 écran web, 3 PDF et Excel), tests verts après chacun.

## PROBLÈME
Sous chaque tuile et chaque diagramme, l'explication est insuffisante. La directrice n'est PAS comptable : chaque
statistique doit s'expliquer en mots de tous les jours, assez simples pour être compris par un enfant de 10 ans.

## RÈGLES D'ÉCRITURE (obligatoires pour TOUS les textes)
- Phrases courtes : 18 mots au maximum, un seul sujet par phrase. Verbes simples, pas de phrase à rallonge.
- Mots interdits à l'écran, dans le PDF et dans l'Excel : HT, TTC, RevPAR, ADR, avoir, créance, solde,
  moyenne mobile, médiane, taux, indicateur, granularité, canal, ventilation, no-show, KPI. Remplacements :
  « avant les taxes » (au lieu de HT), « taxes comprises » (au lieu de TTC), « correction de note » (au lieu d'avoir),
  « argent encore à recevoir » (au lieu de créance), « la direction générale » (au lieu de tendance).
- Comparaisons avec la vie de tous les jours : « sur 100 francs vendus, 66 viennent des chambres », « 6 chambres
  sur 10 ». Montants en « 300 000 FCFA ». Dates en français (« samedi 14 nov. »).
- Chaque texte doit être VRAI d'après le code. Si un texte de référence ci-dessous contredit le code (vérifie avec
  rapp.txt et le code), corrige-le et signale-le dans ton résumé. N'écris aucune cause (« à cause de », « parce
  que les clients... ») : les chiffres disent ce qui s'est passé, pas pourquoi.

## TEXTES DE RÉFÉRENCE (à utiliser tels quels après vérification contre le code)

BLOC EN HAUT DE PAGE, « Lire ce rapport en 1 minute » (remplace le rappel actuel de trois lignes) :
- Une vente est comptée le jour où la note est faite, souvent le jour du départ du client.
- Les notes annulées ne comptent pas. Les corrections de note sont déjà retirées.
- Les ventes sont avant les taxes. L'argent encaissé est taxes comprises.
- Les jours et les heures sont ceux de Dakar.
Sous les boutons de période : « Comparer : on met à côté la période juste avant, de la même durée. »

TUILES (une phrase d'explication sous le chiffre, plus une étiquette « avant les taxes » ou « taxes comprises ») :
- Chiffre d'affaires [avant les taxes] : « Tout ce que l'hôtel a vendu pendant ces jours. Les notes corrigées sont
  déjà ajustées. »
- Hébergement [avant les taxes] : « La part des ventes qui vient des chambres. » Phrase calculée : « Sur 100 FCFA
  vendus, 66 viennent des chambres. »
- Restaurant et bar [avant les taxes] : « La part des ventes qui vient des repas et des boissons. » Phrase
  calculée : « Sur 100 FCFA vendus, 28 viennent du restaurant et du bar. »
- Chambres occupées : « En moyenne, combien de chambres avaient un client chaque nuit. » Phrase calculée : « Chaque
  nuit, environ 7 chambres sur 12 étaient occupées. » La comparaison s'écrit en points : « 5 points de plus que
  la période d'avant » (jamais en pourcentage relatif).
- Argent encaissé [taxes comprises] : « L'argent que les clients ont vraiment payé : espèces, Orange Money, Wave,
  carte, virement. Il peut dépasser les ventes : il compte les taxes et les notes plus anciennes. »
- Reste à encaisser [taxes comprises] : « L'argent que des clients doivent encore payer sur les notes de cette
  période. Il n'est pas perdu : il n'est pas encore payé. »
Variations : « ▲ 12 % de plus que la période précédente » / « ▼ 8 % de moins que la période précédente », avec le
mot « hausse » ou « baisse » ; jamais de couleur seule.

DIAGRAMMES : sous chacun, un cadre « Comment lire ce graphique » de 3 lignes (« Ce que vous voyez », « Comment le
lire », « À savoir » seulement si utile) puis une ligne « Dans votre cas : ... » calculée avec les vrais chiffres.
1. Évolution du chiffre d'affaires. Voir : « Chaque barre montre ce qui a été vendu en un jour (ou une semaine, ou
   un mois). La ligne verte montre la direction générale. Les pointillés montrent la période d'avant. »
   Lire : « Plus la barre est haute, plus on a vendu. Une étoile marque les meilleurs jours. »
   À savoir : « Un jour sans barre veut dire qu'aucune note n'a été faite ce jour-là. Un client peut quand même
   avoir dormi à l'hôtel. »
   Dans votre cas : « Meilleur jour : samedi 14 nov., 320 000 FCFA. » (+ les phrases déjà calculées du serveur,
   sans les répéter.)
2. Ventes par type et par semaine. Voir : « Chaque barre est une semaine, du lundi au dimanche. Les couleurs
   montrent d'où viennent les ventes : chambres, restaurant et bar, autres. » Lire : « Plus une couleur est
   grande, plus elle pèse dans les ventes de la semaine. » Dans votre cas : « Semaine du 9 au 15 nov. :
   764 000 FCFA, dont 79 % pour les chambres. »
3. Chambres occupées par jour. Voir : « Chaque barre dit combien de chambres avaient un client cette nuit-là. La
   ligne en pointillés est la moyenne. » Lire : « Une barre à 12 sur 12 veut dire que l'hôtel est complet. »
   Dans votre cas : « Jour le plus rempli : 14 nov., 10 chambres sur 12. »
4. Jours de la semaine. Voir : « Pour chaque jour de la semaine, la moyenne de ce qui a été vendu. » Lire : « La
   barre la plus haute est le jour qui vend le plus en moyenne. » À savoir : « Une vente est comptée le jour où la
   note est faite. » Dans votre cas : « Votre meilleur jour est le samedi. » (seulement si au moins 3 semaines de
   données).
5. Argent encaissé par mode de paiement. Voir : « Comment les clients ont payé. » Lire : « La plus grande part est
   la façon de payer la plus utilisée. » Dans votre cas : « Le plus utilisé : Orange Money, 45 % de l'argent
   reçu. »
6. D'où viennent les réservations. Voir : « Comment les clients sont arrivés : réception, téléphone, WhatsApp, en
   ligne, entreprise, ou client de passage sans réservation. » Lire : « La plus grande part est la façon dont
   arrivent le plus de clients. » Dans votre cas : « Le plus fréquent : la réception, 40 % des réservations. »
7. Ventes par catégorie de chambre. Voir : « Ce que chaque sorte de chambre a rapporté : Standard, Confort,
   Appartement. » Lire : « La plus grande part est la catégorie qui rapporte le plus sur ces jours. » Dans votre
   cas : « La catégorie qui rapporte le plus : Confort, 52 % des ventes de chambres. »
8. Les 10 plats les plus vendus. Voir : « Les plats commandés le plus souvent. La barre compte le nombre de plats, pas
   l'argent. » À savoir : « Un plat très commandé n'est pas toujours celui qui rapporte le plus. » Dans votre
   cas : « Le plus commandé : Thiéboudienne, 38 fois. »
TABLEAU « Jour par jour » : « Chaque ligne est un jour. On voit les chambres occupées et les ventes. Le total est en
bas. »
(Tous les noms, chiffres et dates ci-dessus sont des EXEMPLES : les phrases « Dans votre cas » viennent des
données réelles, jamais écrites en dur.)

## COMMIT 1 : TEXTES ET PHRASES CALCULÉES
- Écris tous les textes fixes dans UN seul fichier partagé (packages/shared, par exemple rapports-explications.ts),
  utilisé par le web, le PDF et l'Excel : un seul endroit à corriger.
- Écris les phrases « Dans votre cas » comme des fonctions pures et testables : elles prennent les données de la
  réponse existante de /api/rapports (aucun nouveau calcul de règle de gestion) et renvoient une phrase, ou rien si
  les données manquent. Réutilise les phrases déjà calculées par le serveur pour l'évolution, sans les doubler.
- Aucune phrase ne s'affiche si sa tuile ou son diagramme n'est pas affiché (« pas de données, pas de diagramme »,
  donc pas d'explication non plus). Pas de zéro inventé, pas de texte de remplissage.

## COMMIT 2 : ÉCRAN WEB
- Sous chaque tuile : l'étiquette et la phrase (16 px minimum, couleur lisible, contraste d'au moins 4,5:1), sans
  agrandir la hauteur des tuiles au point de les déformer. Sous chaque diagramme : le cadre « Comment lire ce
  graphique » (fond doux, 3 lignes, icône d'information) et la ligne « Dans votre cas ». Le tableau jour par jour
  a sa phrase d'introduction.
- Interrupteur « Explications : Oui / Non » dans l'en-tête, en Oui par défaut, mémorisé pour l'utilisateur (seulement
  cette préférence, aucune donnée financière gardée sur l'appareil). Le bloc « Lire ce rapport en 1 minute » reste
  toujours visible.
- Chaque cadre est lié à son graphique par aria-describedby ; les lecteurs d'écran lisent l'explication.
- Aucun défilement horizontal à 360, 768, 1024 et 1440 px, aucun texte coupé, aucune barre de défilement ajoutée.

## COMMIT 3 : PDF ET EXCEL
- PDF : sous chaque tuile et chaque diagramme présent, les mêmes phrases (étiquette, explication et « Dans votre
  cas »), le bloc « Lire ce rapport en 1 minute » en première page. Mise en page propre, texte de 10 pt minimum.
- Excel : nouvelle feuille « Lisez-moi » avec ces explications et le glossaire en langage simple (une ligne par mot) ;
  les autres feuilles ne changent pas.
- Mets à jour docs/rapports/DEFINITIONS.md avec les formulations simples, et liste dans docs/rapports/A-VALIDER.md
  les points de rapp.txt (partie 12) que la comptable doit confirmer, sans changer le calcul.

## ÉCARTS TEXTE ET CODE
Lis la partie 13 de rapp.txt. Corrige seulement les écarts qui sont des TEXTES affichés faux (par exemple « ventes
comptées le jour du service » alors que le calcul utilise la date de la note ; le libellé de la case de
comparaison ; un diagramme décrit mais absent). Ne corrige jamais un calcul : liste ces points dans ton résumé
pour que le directeur et la comptable décident.

## TESTS (base de test séparée, jamais la base de développement)
- Aucun mot interdit (HT, TTC, RevPAR, ADR, avoir, créance, solde, moyenne mobile, tendance, canal, no-show...)
  dans les textes de l'écran, du PDF et de l'Excel ; aucune phrase de plus de 18 mots.
- Chaque tuile et chaque diagramme affiché a son explication ; aucune explication quand l'élément n'est pas
  affiché ; chaque phrase « Dans votre cas » est égale à la valeur calculée directement en base (données créées
  par le test) ; absente si les données manquent (1 seul jour, période précédente vide, moins de 3 semaines).
- Aucune phrase ne donne une cause (« à cause de », « en raison de »). Aucun chiffre ni nom en dur (« Thiéboudienne »,
  « 764 000 ») dans le code livré.
- Le PDF contient les explications (texte extractible) ; l'Excel contient la feuille « Lisez-moi » ; les calculs et
  totaux existants sont inchangés (tests de rapports actuels verts).
- Playwright : interrupteur Oui et Non, mémorisé ; aria-describedby ; scrollWidth <= clientWidth aux 4 largeurs ;
  captures d'écran avant et après. Lance lint, tests et build à chaque commit, résume en trois lignes (un par commit),
  indique les textes que tu as corrigés parce qu'ils contredisaient le code, et ne fusionne rien avant ma validation.
