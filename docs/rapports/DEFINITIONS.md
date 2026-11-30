# Définitions et formulations simples — Écran Rapports (`/rapports`)

Ce document présente les règles réelles du serveur (`GET /api/rapports`) et les formulations simples utilisées sur l'écran web, le PDF et la feuille « Lisez-moi » de l'Excel (centralisées dans `packages/shared/src/rapports-explications.ts`).

## 1. Lire ce rapport en 1 minute

- Une vente est comptée le jour où la note est faite (`invoices.issued_at`). C'est souvent le jour du départ du client.
- Les notes annulées ne comptent pas. Les corrections de note (`CREDIT_NOTE`) sont déjà retirées.
- Les ventes (Chiffre d'affaires, Hébergement, Restaurant et bar, Autres, Top plats) sont **avant les taxes**.
- **Argent encaissé** (`payments.amount_fcfa`) et **Reste à encaisser** (`invoices.balance_fcfa`) sont **taxes comprises**.
- Les jours et les heures sont ceux de **Dakar** (`Africa/Dakar`, UTC+0 permanent).

## 2. Périodes et comparaison

- Périodes proposées : `30j` (30 derniers jours), `3m` (90 derniers jours), `12m` (12 derniers mois calendaires), `mois` (du 1er du mois en cours jusqu'à aujourd'hui inclus).
- Comparaison : on met à côté la période juste avant, de la même durée (pour `mois`, les mêmes jours `1..N` du mois précédent, bornés au dernier jour du mois précédent).
- Si la période précédente est vide ou nulle, aucune variation n'est affichée.
- Les variations des tuiles financières s'affichent toujours avec un symbole et le mot **hausse** ou **baisse**.
- La variation de **Chambres occupées** s'affiche toujours en **points** (jamais en pourcentage relatif).

## 3. Chiffres clés (tuiles)

- **Chiffre d'affaires** (*avant les taxes*) : tout ce que l'hôtel a vendu pendant ces jours ; les notes corrigées sont déjà ajustées.
- **Hébergement** (*avant les taxes*) : part des ventes qui vient des chambres (« Sur 100 FCFA vendus, X viennent des chambres. »).
- **Restaurant et bar** (*avant les taxes*) : part des ventes qui vient des repas et des boissons (« Sur 100 FCFA vendus, X viennent du restaurant et du bar. »).
- **Chambres occupées** : en moyenne, combien de chambres avaient un client chaque nuit (« Chaque nuit, environ X chambres sur Y étaient occupées. »).
- **Argent encaissé** (*taxes comprises*) : l'argent vraiment payé (espèces, Orange Money, Wave, carte ou virement) ; il peut dépasser les ventes car il compte les taxes et d'anciennes notes.
- **Reste à encaisser** (*taxes comprises*) : l'argent encore dû sur les notes ouvertes ou partiellement payées émises dans cette période.

## 4. Condition d'affichage sans données fictives

- Si aucune donnée réelle n'existe sur la période, `hasData = false` : aucune tuile, aucun diagramme, aucun tableau et aucune explication ne sont affichés.
- Chaque graphique n'apparaît (avec son cadre « Comment lire ce graphique » et sa ligne « Dans votre cas ») que si ses données réelles existent :
  - **Évolution du chiffre d'affaires** : au moins 2 points non nuls. La ligne verte montre la **direction générale** (moyenne lissée sur 7 jours en vue quotidienne, valeurs réelles en vue semaine/mois).
  - **Ventes par type et par semaine**, **Chambres occupées par jour**, **Argent encaissé par mode de paiement**, **D'où viennent les réservations**, **Ventes par catégorie de chambre**, **Jours de la semaine**, **Les 10 plats les plus vendus** : au moins 1 valeur non nulle.
  - La phrase « Votre meilleur jour est le ... » sous **Jours de la semaine** n'apparaît qu'à partir de **3 semaines (21 jours)** de données et avec un jour gagnant unique.

## 5. Exports PDF et Excel

- **PDF** (`GET /api/rapports/export/pdf`) : reprend le bloc « Lire ce rapport en 1 minute », les explications (>= 10 pt) sous chaque tuile et graphique présents, ainsi que le tableau « Jour par jour ».
- **Excel** (`GET /api/rapports/export/excel`) : inclut la feuille **`Lisez-moi`** (guide simple, explications et glossaire) en complément des 4 feuilles de données (`Résumé`, `Jour par jour`, `Par type et paiement`, `Restaurant`) dont les formules `SUM` et totaux restent inchangés.
- Aucune phrase ne donne de cause (« à cause de », « en raison de », « parce que », « grâce à »).
