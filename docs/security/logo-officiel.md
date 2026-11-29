# Porte de sécurité — Intégration du logo circulaire officiel (`feature/logo-officiel`)

## 1. Surface d'attaque analysée
- **Assets statiques web & PWA** : `logo-residence-blue.webp`, `logo-residence-blue.png`, `favicon.ico`, `icon-192x192.png`, `icon-512x512.png`.
- **Résolution de chemin côté serveur (`PDFKit`)** : `resolveOfficialLogoPath(customPath)` appelé lors de la génération des factures PDF, avoirs PDF, clôtures de caisse PDF, rapports d'activité PDF et exports PDF (`apps/api/src/common/pdf-logo.helper.ts`).
- **Conformité CSP / Offline-First** : aucun appel CDN, aucune URL distante, aucun script embarqué dans les fichiers binaires.

## 2. Scénarios d'attaque testés
1. **Path Traversal / Local File Inclusion (LFI) via `settings.invoiceLogoPath`**
   - *Attaque* : injection de chemins arbitraires (`../../../../etc/passwd`, `C:\Windows\win.ini`, `../../package.json`, chemin avec octet nul `\0`, fichier `.json` dans `apps/api`).
   - *Défense implémentée* : liste blanche d'extensions (`.png`, `.jpg`, `.jpeg`), rejet des octets nuls, et confinement strict par `path.relative` dans les seuls répertoires locaux `assets/` et `uploads/`. Tout chemin hors périmètre est ignoré au profit du logo circulaire officiel empaqueté.
   - *Vérification automatisée* : `apps/api/src/common/pdf-logo.helper.spec.ts`.
2. **Intégrité des fichiers images & absence de métadonnées/polyglottes**
   - *Défense* : toutes les variantes du logo sont réencodées via `sharp` (métadonnées EXIF/XMP purgées, dimensions exactes, masque circulaire propre, poids `< 80 Ko` pour les assets web).
   - *Vérification automatisée* : `npm run test:security` (`test-securite-photos.mjs` + `test-bundle-budgets-and-exclusion.mjs`).
3. **Zéro CDN & respect de la CSP (`img-src 'self' data: blob:`)**
   - Toutes les balises `<img>`, le favicon et le manifeste PWA pointent exclusivement vers des chemins relatifs locaux servis par l'application.

## 3. Résultat
- **Statut** : VALIDÉ (aucune vulnérabilité résiduelle identifiée).
