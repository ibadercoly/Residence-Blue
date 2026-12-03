# Porte de sécurité & intégrité financière — Lot 2 (`fix/lot2-finances`)

Branche : `fix/lot2-finances`
Référence : Lot 2 du rapport d'audit `avant-R.txt` (Décisions 1, 2 et 6 validées par la Direction)

## Vecteurs testés et résultats après correction

1. **BUG-001 — Note de séjour incomplète après `ROOM_CHARGE`**
   - Scénario : séjour 2 nuits sans acompte, check-in puis commande restaurant `ROOM_CHARGE` avant ouverture de Facturation.
   - Correction : `ensureStayNoteForReservationInTx()` appelée dès le `check-in`, avant tout `ROOM_CHARGE`, et dans `syncOpenStayNotesAndRoomOrders()` même si une facture existe déjà.
   - Résultat : la note contient `HEBERGEMENT` + `TAX` + `RESTAURANT` et total exact au check-out.

2. **BUG-009 — Ventilation TVA / taxe de séjour sur avoir**
   - Scénario : avoir total sur facture d'hébergement incluant TVA et taxe de séjour.
   - Correction : ventilation proportionnelle exacte HT / Service / TVA / Taxe de séjour dans `BillingService.createCreditNote()`, avec solde final exact à `0` sur avoir total.
   - Résultat : `net HT = 0`, `net TVA = 0`, `net taxe de séjour = 0`, `net TTC = 0`.

3. **BUG-010 — Annulation de commande restaurant déjà payée**
   - Scénario : commande à emporter payée en espèces puis annulée.
   - Correction : création automatique d'une écriture de contre-passation (`isReversal: true`, montant négatif) + audit `PAYMENT_REVERSE` et passage de la note comptoir en `CANCELLED` (`balanceFcfa = 0`).
   - Résultat : caisse soldée à 0 et aucune note fantôme `PARTIAL`.

4. **BUG-013 (Décision 6) — Suppression du module séparé Exports**
   - Scénario : appels directs `GET /api/exports/download` et `GET /api/exports/audit`.
   - Correction : extraction de `sanitizeSpreadsheetCell()` vers `common/utils/spreadsheet.util.ts` et suppression de `ExportsModule`.
   - Résultat : `404` systématique, zéro donnée fictive exposée.

5. **BUG-014 (Décision 1) — Alignement SQL direct vs Accueil, Comptoir, Clôture et Rapports**
   - Correction : Rapports ne compte que les factures émises (`is_issued = true`) et les ventes restaurant comptoir payées ; Accueil, Comptoir et export Clôture excluent les paiements liés à des factures `CANCELLED` ; plats indisponibles exclus des totaux restaurant.
   - Résultat : égalité exacte entre requêtes SQL directes et les 4 API.

6. **BUG-015 — Verrous anti-concurrence (`FOR UPDATE`)**
   - Scénario : double clic `Promise.all` sur `/invoices/:id/payments`, `/invoices/:id/issue`, `/restaurant/orders/:id/pay`.
   - Correction : verrou `SELECT ... FOR UPDATE` sur `invoices`, `reservations` et `orders` avant contrôle de solde et numérotation séquentielle `FA`/`AV`.
   - Résultat : 1 seul encaissement (`201` + `409`), même numéro `FA` sans trou de numérotation.

7. **BUG-024, BUG-031, BUG-032, BUG-034, BUG-035, BUG-040, BUG-044**
   - Encodage UTF-8 et pagination complète sur export archives Excel, TVA dynamique depuis `HotelSetting` (service 0 % sur vente comptoir / séminaire TTC), recalcul de réservation et préservation forfait séminaire, blocage remise/suppression sous le déjà encaissé + affichage acompte, fuseau `Africa/Dakar` + comparaison 12 mois à nombre de jours égal, séparateur de milliers PDF + `result` précalculé Excel mobile, blocage suppression client/facture lié à un séminaire et décompte taxe enfants corrigé.
