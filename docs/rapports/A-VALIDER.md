# Points comptables et gestion à valider — Écran Rapports (`/rapports`)

Document listant les 12 choix de calcul actuellement appliqués dans le code (relevés dans `docs/analyses/rapp.txt`, partie 12), à confirmer par la comptable et la directrice avant toute modification de calcul :

1. **Date de rattachement des ventes (`issued_at` vs nuit par nuit)** :
   - Valeur actuelle du code : les ventes sont comptées à la date d'émission/création de la note (`invoices.issued_at`).
   - Question à valider : faut-il conserver `issued_at` ou répartir les nuitées jour par jour sur la durée du séjour pour les séjours à cheval sur deux mois ?
2. **Montants « taxes comprises » sur Argent encaissé et Reste à encaisser** :
   - Valeur actuelle du code : `Argent encaissé` (`payments.amount_fcfa`) et `Reste à encaisser` (`invoices.balance_fcfa`) sont taxes comprises, alors que les ventes sont avant les taxes. Les libellés de l'écran, du PDF et de l'Excel précisent désormais clairement cette différence.
   - Question à valider : la comptable confirme-t-elle ce choix d'affichage taxes comprises pour l'encaissement et le reste à encaisser ?
3. **Répartition des corrections de note (`CREDIT_NOTE`) et remises entre catégories** :
   - Valeur actuelle du code : une correction de note suit les proportions de sa facture parente ; l'écart d'arrondi de ±1 FCFA est ajusté dans l'ordre `Autres`, puis `Hébergement`, puis `Restaurant et bar`.
   - Question à valider : faut-il garder cette répartition au prorata ou imputer certaines corrections dans une catégorie dédiée ?
4. **Réservations en attente (`PENDING`) dans « D'où viennent les réservations »** :
   - Valeur actuelle du code : les réservations `PENDING` sont exclues de l'occupation des chambres, mais incluses dans le graphique d'origine des réservations (`status NOT IN ('CANCELLED', 'NO_SHOW')`).
   - Question à valider : faut-il également exclure les réservations en attente du graphique d'origine des réservations ?
5. **Effectif des chambres actives pour le calcul d'occupation** :
   - Valeur actuelle du code : le dénominateur utilise le nombre de chambres actuellement actives (`rooms.is_active = true`), tandis que le numérateur compte les nuitées sans refiltrer `is_active`.
   - Question à valider : faut-il historiser le nombre de chambres actives jour par jour ou filtrer aussi le numérateur sur les chambres actives ?
6. **Périmètre des notes anciennes dans « Reste à encaisser »** :
   - Valeur actuelle du code : seules les notes `OPEN` ou `PARTIAL` émises dans la période sélectionnée sont additionnées.
   - Question à valider : sur une vue mensuelle, faut-il inclure uniquement la période choisie ou aussi les sommes encore dues des mois précédents ?
7. **Somme des parts arrondies pouvant atteindre 101 %** :
   - Valeur actuelle du code : chaque pourcentage de part est arrondi séparément à l'entier (`Math.round`), ce qui peut ponctuellement donner 99 % ou 101 %.
   - Question à valider : accepte-t-on cet arrondi indépendant ou souhaite-t-on ajuster la dernière part pour forcer 100 % ?
8. **Estimation avant taxes des plats quand le total commande manque** :
   - Valeur actuelle du code : si `total_ttc_fcfa` manque sur une commande restaurant, le code applique un coefficient fixe `100 / 110` (10 % en dur).
   - Question à valider : ce taux de secours doit-il suivre le taux de TVA paramétré dans les paramètres de l'hôtel ?
9. **Modes de paiement hors liste** :
   - Valeur actuelle du code : seuls 5 modes (Espèces, Orange Money, Wave, Carte bancaire, Virement) apparaissent dans le graphique des paiements ; tout autre mode est ignoré sans alerte.
   - Question à valider : faut-il regrouper tout mode imprévu dans une ligne « Autres modes » ?
10. **Case « Comparer à la période précédente » dans l'export Excel** :
    - Valeur actuelle du code : la case `comparer` est transmise à l'export PDF, mais pas à l'export Excel (qui affiche toujours les variations si la période précédente a des données).
    - Question à valider : la case « Comparer » doit-elle aussi masquer/afficher les variations dans l'Excel ?
11. **Taxe de séjour (`TAX`)** :
    - Valeur actuelle du code : les lignes `TAX` sont exclues des ventes avant les taxes et n'ont pas de ligne séparée dans le rapport.
    - Question à valider : faut-il ajouter ultérieurement une ligne séparée de suivi de la taxe de séjour ?
12. **Clients de passage (`WALK_IN`) et prestations annexes (`PISCINE`, `BLANCHISSERIE`)** :
    - Valeur actuelle du code : les clients de passage apparaissent uniquement dans l'origine des réservations ; piscine et blanchisserie sont regroupées dans « Autres ».
    - Question à valider : la direction souhaite-t-elle un suivi séparé pour les clients de passage ou la piscine ?
