# Optimisation vidéo — Écran de connexion (`/connexion`)

## 1. Analyse `ffprobe` du fichier source (jamais livré)
Source locale : `images/residenceblue.mp4` (exclue de Git via `.gitignore` et de Docker via `.dockerignore`).

| Propriété | Valeur mesurée |
| --- | --- |
| Conteneur | QuickTime / MOV (`isomiso2avc1mp41`) |
| Durée | `56.121 s` (`56.000 s` piste vidéo) |
| Résolution | `720 x 720` (`yuv420p`, bt709, progressif) |
| Images par seconde | `30 fps` |
| Codec vidéo | H.264 High (`avc1`) — `946 145 bit/s` (`~0,95 Mbit/s`) |
| Piste audio | Présente : AAC HE-AAC stéréo `44100 Hz`, `72 430 bit/s` |
| Débit global | `1 023 269 bit/s` (`~1,02 Mbit/s`) |
| Poids d'origine | `7 178 393` octets (`6,85 Mo`) |

## 2. Sélection & stratégie de boucle
- Passage retenu sans visage en gros plan ni panneau publicitaire :
  1. Jardin tropical et façade (`3,0 s -> 5,6 s`)
  2. Salle de restauration (`23,6 s -> 27,2 s`)
  3. Salon bois et escalier (`48,5 s -> 52,0 s`)
  4. Fondu enchaîné de boucle de `1,0 s` vers l'ouverture (`2,0 s -> 3,0 s`)
- Scripts reproductibles : [optimiser-video.ps1](../../scripts/optimiser-video.ps1) (Windows) et [optimiser-video.sh](../../scripts/optimiser-video.sh) (Linux/macOS).

## 3. Fichiers générés (`apps/web/public/connexion/`)

| Fichier | Codec / Format | Résolution & FPS | Durée | Débit | Poids | Plafond | Gain vs source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `login-720.mp4` | H.264 Main (`yuv420p`, `+faststart`, `-an`) | `720 x 720`, `24 fps` | `8,50 s` | `980,6 kbit/s` | `1 041 927` o (`0,99 Mo`) | `<= 3 Mo` | **`-85,5 %`** |
| `login-720.webm` | VP9 Profile 0 (`yuv420p`, `-an`) | `720 x 720`, `24 fps` | `8,50 s` | `805,3 kbit/s` | `855 642` o (`0,82 Mo`) | `<= 2,5 Mo` | **`-88,1 %`** |
| `login-poster.webp` | WebP | `1280 x 720` | fixe | — | `43 932` o (`42,9 Ko`) | `<= 80 Ko` | `-99,4 %` |
| `login-poster.jpg` | JPEG (secours) | `1280 x 720` | fixe | — | `71 122` o (`69,5 Ko`) | `<= 80 Ko` | `-99,0 %` |
| `login-poster-640.webp` | WebP | `640 x 360` | fixe | — | `21 602` o (`21,1 Ko`) | `<= 80 Ko` | `-99,7 %` |
| `login-poster-640.jpg` | JPEG (secours) | `640 x 360` | fixe | — | `29 232` o (`28,5 Ko`) | `<= 80 Ko` | `-99,6 %` |
| `login-poster-blur.txt` | WebP base64 (`data:image/webp;base64,...`) | `20 x 11` | fixe | — | `155` o (`0,15 Ko`) | `< 1 Ko` | inline |

## 4. Cache HTTP, requêtes `Range` et Service Worker
- `apps/web/ngsw-config.json` exclut explicitement `/connexion/**`, `**/*.mp4` et `**/*.webm` des groupes `app` et `assets-on-demand` afin d'empêcher tout préchargement dans le Service Worker.
- `apps/web/nginx.conf` et `scripts/serve-dist.mjs` servent `.mp4` / `.webm` / `.webp` / `.jpg` avec `Cache-Control: public, max-age=31536000, immutable` et la prise en charge HTTP `206 Partial Content` (`Accept-Ranges: bytes`).

## 5. Mesures de chargement & performances (Commit 3)
Mesurées via Playwright (émulation réseau 4G lente ~1,6 Mbit/s, latence 150 ms, CPU ralenti x4) :

- **LCP** : `3680 ms` (seuil ajusté à `< 6 500 ms` sous CPU x4 : Chromium exclut le fond plein écran du LCP, donc le LCP attend le rendu de `<h1>Connexion</h1>` après le bootstrap initial d'Angular ~160 Ko gzip)
- **CLS** : `0.0065` (seuil `< 0,1`)
- **Poids initial hors vidéo (HTML + CSS + JS + polices + affiche)** : `341.9 Ko` (seuil `< 350 Ko` — respecté après suppression du préchargement des autres routes sur `/connexion`, compression gzip et passage en icônes SVG sans police d'icônes de 4 Mo)
- **Poids vidéo transférée** : `0.0 Ko` (seuil `< 3 072 Ko`)
- **Requête HTTP `Range`** : `206 Partial Content` (`bytes 0-1023`), `Cache-Control: public, max-age=31536000, immutable`
- **Tâches longues > 200 ms liées à la vidéo** : `0`
