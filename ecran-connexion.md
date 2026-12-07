# Prompt : nouvel écran de connexion avec vidéo optimisée (branche feature/ecran-connexion)

Mode autonome, aucune question. Branche feature/ecran-connexion depuis la branche principale à jour. Concerne
UNIQUEMENT l'écran de connexion (/connexion) et, pour garder le même style, l'écran de changement de mot de passe
obligatoire (/changer-mot-de-passe) et la saisie du code de double authentification s'ils existent. Ne modifie ni
l'authentification, ni la limitation des tentatives, ni les droits, ni les autres écrans. N'affiche jamais le contenu
des .env. Lis d'abord le code réel (composant de connexion, route publique d'apparence GET /api/apparence/publique,
paramètres de l'hôtel, service worker et budgets de taille des paquets) et dis en 6 lignes ce qui existe déjà.
Procède en TROIS commits (1 vidéo optimisée, 2 écran, 3 tests de performance et d'accessibilité).

## OBJECTIF
Un écran de connexion beaucoup plus beau et plus professionnel, avec une vidéo d'ambiance de l'hôtel à la place de la
photo, SANS ralentir le logiciel. Tu es libre de refaire complètement la mise en page : ne t'inspire pas de l'ancienne.
Les utilisateurs (réception, restaurant, cuisine, ménage, technique, directrice) ne sont pas à l'aise avec les
logiciels : l'écran doit être évident, calme, rassurant, avec un seul geste à faire.

## COMMIT 1 : LA VIDÉO, OPTIMISÉE (ne jamais livrer le fichier d'origine)
Fichier d'origine : C:\Projets\Residence-Blue\images\residenceblue.mp4 (chemin Windows ; adapte à l'environnement).
- Analyse-le avec ffprobe (durée, résolution, images par seconde, codec, débit, piste audio, poids) et écris le
  résultat dans docs/connexion/VIDEO.md. Si ffmpeg ou ffprobe n'est pas installé, donne la commande d'installation
  officielle (par exemple via winget) et arrête-toi sur cette étape sans télécharger d'outil inconnu.
- Écris un script reproductible scripts/optimiser-video.ps1 (Windows) et scripts/optimiser-video.sh qui produisent :
  1) login-720.mp4 : H.264 profil Main, 1280 x 720 maximum, 24 images par seconde, SANS piste audio (-an), débit visé
     entre 0,8 et 1,2 Mbit/s (-crf 27 à 30, -preset slow), -pix_fmt yuv420p, -movflags +faststart, durée de 8 à 15
     secondes (garde le plus beau passage, sans visage reconnaissable en gros plan) ;
  2) login-720.webm : VP9 (ou AV1 si l'environnement le permet), mêmes réglages, pour les navigateurs qui le gèrent ;
  3) login-poster.webp (et .jpg en secours) : image fixe d'une belle image de la vidéo, 1280 px de large, 80 Ko au
     maximum, plus une version de 640 px ; et un mini-aperçu flou de 20 px de large encodé en base64 (moins de 1 Ko)
     pour éviter tout flash blanc au chargement.
- Objectifs de poids : MP4 de 3 Mo au maximum, WebM de 2,5 Mo au maximum, affiche de 80 Ko au maximum. Si ce n'est pas
  atteint, augmente la compression ou raccourcis. Si la boucle fait un saut visible, ajoute un fondu enchaîné d'une
  seconde entre la fin et le début, ou fais un aller-retour.
- Place les fichiers produits dans le dossier des ressources statiques du web (par exemple apps/web/public/connexion/).
  NE commite PAS le fichier d'origine (ajoute images/*.mp4 à .gitignore et .dockerignore s'il dépasse 10 Mo, et signale
  la question de Git LFS dans ton résumé). Les fichiers optimisés sont commités, avec les en-têtes de cache longs
  (immutable) côté serveur de fichiers statiques et la prise en charge des requêtes partielles (Range).
- La vidéo et l'affiche ne sont JAMAIS dans le paquet JavaScript principal ni dans le pré-chargement du service worker
  (précache) : exclus explicitement, les budgets de taille des paquets existants restent verts.

## COMMIT 2 : L'ÉCRAN
Mise en page (libre dans le style, imposée dans la logique) :
- Fond : la vidéo en plein écran (object-fit: cover), recouverte d'un voile sombre dégradé pour que tout texte ait un
  contraste d'au moins 4,5:1. Pas de flou d'arrière-plan (pas de backdrop-filter ni de filtre CSS sur la vidéo : c'est
  coûteux pour la carte graphique) : une carte pleine ou à fond opaque à 92 %.
- Une seule carte de connexion bien centrée (ordinateur et tablette), largeur 440 px au plus, avec : le logo de l'hôtel,
  le nom et le sous-titre venant de la route publique d'apparence (jamais écrits en dur), un titre clair en français
  (« Connexion »), un champ « Adresse e-mail », un champ « Mot de passe » avec bouton afficher ou masquer, un grand
  bouton « Se connecter » (56 px de haut, 20 px), et c'est tout. Pas de « PMS », pas de « Portail interne », pas de
  sélecteur de langue (l'application n'est qu'en français), pas de phrase publicitaire inventée.
- Champs : 56 px de haut, textes de 18 px, libellés au-dessus (jamais seulement un texte grisé), autocomplete correct
  (username et current-password), mise au point automatique sur le premier champ, touche Entrée qui valide.
- « Rester connecté » : à côté de « Se connecter », avec la phrase claire « Rester connecté sur cet appareil (8 h) »,
  DÉCOCHÉE par défaut (postes partagés de la réception) ; signale ce choix dans ton résumé.
- « Mot de passe oublié ? » : l'application n'a pas de récupération par e-mail. Remplace le lien par « Mot de passe
  oublié ? » qui ouvre un petit message : « Demandez à la direction de l'hôtel de réinitialiser votre mot de passe. »
  suivi des numéros de téléphone de l'hôtel pris dans les paramètres de l'hôtel. Si ces numéros ne sont pas
  disponibles, n'affiche aucun numéro. N'invente aucun numéro de téléphone, aucune adresse ni aucun nom de restaurant :
  supprime le « Support informatique » et le « La Teranga » écrits en dur ; tout texte d'identité vient des paramètres
  de l'hôtel (nom, sous-titre, adresse, téléphones) ou n'apparaît pas.
- Mention « Connexion sécurisée » seulement quand la page est réellement en HTTPS, sinon rien.
- Pied de page discret : adresse de l'hôtel prise des paramètres si elle existe, et la mention « Version de
  démonstration » seulement si l'environnement l'exige (comportement existant conservé).
- Messages en français simple, juste sous les champs, avec icône et texte (jamais la couleur seule) : identifiants
  incorrects (« L'e-mail ou le mot de passe ne correspond pas. Il vous reste 2 essais. »), trop d'essais (« Trop
  d'essais. Réessayez à HH:MM. »), compte désactivé (« Ce compte est désactivé. Parlez à la direction. »), pas de
  connexion (« Pas de connexion internet. Vérifiez le Wi-Fi. »), serveur indisponible. Bouton en chargement avec
  indicateur, désactivé pendant l'envoi, pas de double envoi. Ne révèle jamais si un e-mail existe.
- Couleurs, polices et formes de bouton viennent des variables du thème (page d'apparence de l'administration) : le
  thème se charge avant le premier affichage, sans flash.
- Mobile et petits écrans (moins de 768 px) : AFFICHE FIXE SEULEMENT (pas de vidéo), carte pleine largeur, champs
  empilés, aucun défilement horizontal, le clavier ne masque pas le bouton.
- Même style pour /changer-mot-de-passe et pour le code de double authentification (mêmes fond, carte et boutons).

Comportement de la vidéo (chaque règle est obligatoire) :
- <video muted playsinline loop autoplay preload="none" aria-hidden="true" disablepictureinpicture
  disableremoteplayback>, avec l'affiche en attribut poster, sources WebM puis MP4, dimensions réservées (aucun
  décalage de mise en page).
- L'affiche s'affiche tout de suite ; la vidéo ne commence à se télécharger qu'APRÈS le chargement de la page et
  l'affichage de l'affiche (événement load puis requestIdleCallback, avec repli de 1 seconde). Elle ne bloque jamais la
  saisie ni le rendu du formulaire.
- Affiche fixe SEULEMENT, sans télécharger la vidéo, dans l'un de ces cas : prefers-reduced-motion activé, économie de
  données activée (Save-Data) ou connexion lente (effectiveType 2g ou 3g, ou slow-2g), largeur d'écran inférieure à 768
  px, mode batterie faible quand le navigateur le signale, ou erreur de lecture.
- La vidéo se met en pause quand l'onglet n'est pas visible (visibilitychange) et quand elle sort de l'écran, et
  redémarre ensuite. Bouton « Mettre l'animation en pause » (44 px, icône et texte, accessible au clavier) en bas à
  gauche, qui garde son choix pour la session.
- Après la connexion réussie ou la sortie de la page, l'élément vidéo est retiré (pause, retrait des sources, appel de
  load()) pour libérer la mémoire et ne plus consommer de réseau.
- Page de connexion hors ligne : elle s'affiche avec l'affiche, sans vidéo, et le message « Pas de connexion internet ».

## COMMIT 3 : MESURES ET TESTS (Playwright, base de test séparée ; ajuste les seuils seulement avec une explication)
- Performance (réseau « 4G lente » simulé, processeur ralenti 4 fois) : plus grand élément affiché (LCP) inférieur à
  2,5 secondes, décalage de mise en page (CLS) inférieur à 0,1, poids avant interaction (HTML, CSS, JavaScript, polices,
  affiche) inférieur à 350 Ko, formulaire utilisable avant le début de la vidéo, aucune tâche longue de plus de 200 ms
  causée par la vidéo, poids total des fichiers vidéo servis inférieur à 3 Mo.
- Réseau : en mode mouvement réduit, économie de données, connexion lente et petit écran, AUCUNE requête vers la
  vidéo n'est faite ; sur grand écran normal, la vidéo n'est demandée qu'après l'événement load ; après connexion, plus
  aucune requête vidéo et l'élément a disparu ; en onglet masqué, la vidéo est en pause.
- Les budgets de taille des paquets existants restent verts ; le service worker ne met pas la vidéo en précache.
- Accessibilité : contraste d'au moins 4,5:1 mesuré sur le texte à plusieurs positions de la vidéo (images de début,
  milieu et fin), navigation complète au clavier, focus visible, bouton de pause fonctionnel, libellés lisibles par un
  lecteur d'écran, vidéo masquée aux technologies d'assistance.
- Comportement : connexion réussie, identifiants incorrects, compte bloqué, compte désactivé, hors ligne, double clic sur
  « Se connecter » sans double envoi, « Mot de passe oublié ? » affiche le message sans numéro inventé, aucune chaîne
  « Teranga », « PMS », « 957 00 00 » ou autre donnée écrite en dur dans le code ni dans le paquet construit.
- Affichage à 360, 768, 1024, 1280 et 1440 px (et en orientation paysage sur tablette) : rien ne se chevauche, aucun
  texte coupé, scrollWidth <= clientWidth ; captures d'écran avant et après de chaque largeur et de chaque erreur.
Lance lint, tests et build à chaque commit, mesure et note dans docs/connexion/VIDEO.md les poids obtenus et le gain de
chargement, résume en trois lignes (un par commit), liste tout texte inventé que tu as retiré, et ne fusionne rien avant
ma validation.
