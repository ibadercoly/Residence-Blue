param(
  [string]$InputVideo = (Join-Path $PSScriptRoot '..\images\residenceblue.mp4'),
  [string]$OutputDir = (Join-Path $PSScriptRoot '..\apps\web\public\connexion')
)

$ErrorActionPreference = 'Stop'

if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue) -or -not (Get-Command ffprobe -ErrorAction SilentlyContinue)) {
  Write-Error "ffmpeg et/ou ffprobe sont introuvables. Installez FFmpeg officiellement via : winget install --id Gyan.FFmpeg -e"
  exit 1
}

if (-not (Test-Path $InputVideo)) {
  Write-Error "Vidéo source introuvable : $InputVideo"
  exit 1
}

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null

$mp4Out = Join-Path $OutputDir 'login-720.mp4'
$webmOut = Join-Path $OutputDir 'login-720.webm'
$posterWebp = Join-Path $OutputDir 'login-poster.webp'
$posterJpg = Join-Path $OutputDir 'login-poster.jpg'
$poster640Webp = Join-Path $OutputDir 'login-poster-640.webp'
$poster640Jpg = Join-Path $OutputDir 'login-poster-640.jpg'
$blurTxt = Join-Path $OutputDir 'login-poster-blur.txt'

# Montage ambiant sans visage en gros plan ni panneau publicitaire, boucle fluide avec fondu enchaîné (1s) :
# - Segment principal : jardin tropical (3.0s -> 5.6s)
# - Segment 2 : salle de restauration (23.6s -> 27.1s)
# - Segment 3 : salon et escalier bois (48.8s -> 52.0s)
# - Queue de boucle : fondu vers l'ouverture (2.2s -> 3.0s)
$filterComplex = @(
  "[0:v]trim=start=3.0:end=5.6,setpts=PTS-STARTPTS,fps=24,scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease,setsar=1[v1]",
  "[0:v]trim=start=23.6:end=27.2,setpts=PTS-STARTPTS,fps=24,scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease,setsar=1[v2]",
  "[0:v]trim=start=48.5:end=52.0,setpts=PTS-STARTPTS,fps=24,scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease,setsar=1[v3]",
  "[0:v]trim=start=2.0:end=3.0,setpts=PTS-STARTPTS,fps=24,scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease,setsar=1[vloop]",
  "[v1][v2]xfade=transition=fade:duration=0.6:offset=2.0[v12]",
  "[v12][v3]xfade=transition=fade:duration=0.6:offset=5.0[v123]",
  "[v123][vloop]xfade=transition=fade:duration=1.0:offset=7.5,format=yuv420p[vout]"
) -join ';'

Write-Host "Encodage MP4 (H.264 Main, 24fps, sans audio, faststart)..."
& ffmpeg -y -i $InputVideo `
  -filter_complex $filterComplex `
  -map "[vout]" -an `
  -c:v libx264 -profile:v main -level 3.1 -preset slow -crf 27 `
  -maxrate 1150k -bufsize 2300k -pix_fmt yuv420p -movflags +faststart `
  $mp4Out
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Encodage WebM (VP9, 24fps, sans audio)..."
& ffmpeg -y -i $InputVideo `
  -filter_complex $filterComplex `
  -map "[vout]" -an `
  -c:v libvpx-vp9 -crf 33 -b:v 950k -maxrate 1150k -bufsize 2300k `
  -deadline good -cpu-used 2 -row-mt 1 -pix_fmt yuv420p `
  $webmOut
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Extraction de l'affiche fixe (1280px, 640px et aperçu flou 20px)..."
& ffmpeg -y -ss 2.8 -i $InputVideo -frames:v 1 `
  -vf "crop=720:405:0:157,scale=1280:720:flags=lanczos" `
  -c:v libwebp -quality 76 $posterWebp
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

& ffmpeg -y -ss 2.8 -i $InputVideo -frames:v 1 `
  -vf "crop=720:405:0:157,scale=1280:720:flags=lanczos" `
  -q:v 4 $posterJpg
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

& ffmpeg -y -ss 2.8 -i $InputVideo -frames:v 1 `
  -vf "crop=720:405:0:157,scale=640:360:flags=lanczos" `
  -c:v libwebp -quality 75 $poster640Webp
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

& ffmpeg -y -ss 2.8 -i $InputVideo -frames:v 1 `
  -vf "crop=720:405:0:157,scale=640:360:flags=lanczos" `
  -q:v 5 $poster640Jpg
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$blurTmp = Join-Path $OutputDir '_blur_tmp.webp'
& ffmpeg -y -ss 2.8 -i $InputVideo -frames:v 1 `
  -vf "crop=720:405:0:157,scale=20:11:flags=bilinear,gblur=sigma=1.2" `
  -c:v libwebp -quality 55 $blurTmp
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$blurBytes = [System.IO.File]::ReadAllBytes($blurTmp)
$blurDataUri = "data:image/webp;base64," + [Convert]::ToBase64String($blurBytes)
[System.IO.File]::WriteAllText($blurTxt, $blurDataUri, [System.Text.UTF8Encoding]::new($false))
Remove-Item $blurTmp -Force

# Contrôle strict des budgets
$mp4Size = (Get-Item $mp4Out).Length
$webmSize = (Get-Item $webmOut).Length
$posterWebpSize = (Get-Item $posterWebp).Length
$posterJpgSize = (Get-Item $posterJpg).Length
$blurLen = $blurDataUri.Length

if ($mp4Size -gt 3145728) { throw "login-720.mp4 dépasse 3 Mo ($mp4Size octets)" }
if ($webmSize -gt 2621440) { throw "login-720.webm dépasse 2,5 Mo ($webmSize octets)" }
if ($posterWebpSize -gt 81920) { throw "login-poster.webp dépasse 80 Ko ($posterWebpSize octets)" }
if ($posterJpgSize -gt 81920) { throw "login-poster.jpg dépasse 80 Ko ($posterJpgSize octets)" }
if ($blurLen -gt 1024) { throw "Aperçu flou base64 dépasse 1 Ko ($blurLen octets)" }

Write-Host "OK - Fichiers générés dans $OutputDir :"
Get-ChildItem $OutputDir | Select-Object Name, Length | Format-Table -AutoSize
