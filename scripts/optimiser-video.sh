#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
INPUT_VIDEO="${1:-${REPO_ROOT}/images/residenceblue.mp4}"
OUTPUT_DIR="${2:-${REPO_ROOT}/apps/web/public/connexion}"

if ! command -v ffmpeg >/dev/null 2>&1 || ! command -v ffprobe >/dev/null 2>&1; then
  echo "Erreur : ffmpeg et/ou ffprobe sont introuvables. Installez FFmpeg via votre gestionnaire de paquets officiel (apt/brew/winget)." >&2
  exit 1
fi

if [[ ! -f "${INPUT_VIDEO}" ]]; then
  echo "Erreur : vidéo source introuvable : ${INPUT_VIDEO}" >&2
  exit 1
fi

mkdir -p "${OUTPUT_DIR}"

MP4_OUT="${OUTPUT_DIR}/login-720.mp4"
WEBM_OUT="${OUTPUT_DIR}/login-720.webm"
POSTER_WEBP="${OUTPUT_DIR}/login-poster.webp"
POSTER_JPG="${OUTPUT_DIR}/login-poster.jpg"
POSTER_640_WEBP="${OUTPUT_DIR}/login-poster-640.webp"
POSTER_640_JPG="${OUTPUT_DIR}/login-poster-640.jpg"
BLUR_TXT="${OUTPUT_DIR}/login-poster-blur.txt"
BLUR_TMP="${OUTPUT_DIR}/_blur_tmp.webp"

FILTER_COMPLEX="[0:v]trim=start=3.0:end=5.6,setpts=PTS-STARTPTS,fps=24,scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease,setsar=1[v1];[0:v]trim=start=23.6:end=27.2,setpts=PTS-STARTPTS,fps=24,scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease,setsar=1[v2];[0:v]trim=start=48.5:end=52.0,setpts=PTS-STARTPTS,fps=24,scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease,setsar=1[v3];[0:v]trim=start=2.0:end=3.0,setpts=PTS-STARTPTS,fps=24,scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease,setsar=1[vloop];[v1][v2]xfade=transition=fade:duration=0.6:offset=2.0[v12];[v12][v3]xfade=transition=fade:duration=0.6:offset=5.0[v123];[v123][vloop]xfade=transition=fade:duration=1.0:offset=7.5,format=yuv420p[vout]"

ffmpeg -y -i "${INPUT_VIDEO}" \
  -filter_complex "${FILTER_COMPLEX}" \
  -map "[vout]" -an \
  -c:v libx264 -profile:v main -level 3.1 -preset slow -crf 27 \
  -maxrate 1150k -bufsize 2300k -pix_fmt yuv420p -movflags +faststart \
  "${MP4_OUT}"

ffmpeg -y -i "${INPUT_VIDEO}" \
  -filter_complex "${FILTER_COMPLEX}" \
  -map "[vout]" -an \
  -c:v libvpx-vp9 -crf 33 -b:v 950k -maxrate 1150k -bufsize 2300k \
  -deadline good -cpu-used 2 -row-mt 1 -pix_fmt yuv420p \
  "${WEBM_OUT}"

ffmpeg -y -ss 2.8 -i "${INPUT_VIDEO}" -frames:v 1 \
  -vf "crop=720:405:0:157,scale=1280:720:flags=lanczos" \
  -c:v libwebp -quality 76 "${POSTER_WEBP}"

ffmpeg -y -ss 2.8 -i "${INPUT_VIDEO}" -frames:v 1 \
  -vf "crop=720:405:0:157,scale=1280:720:flags=lanczos" \
  -q:v 4 "${POSTER_JPG}"

ffmpeg -y -ss 2.8 -i "${INPUT_VIDEO}" -frames:v 1 \
  -vf "crop=720:405:0:157,scale=640:360:flags=lanczos" \
  -c:v libwebp -quality 75 "${POSTER_640_WEBP}"

ffmpeg -y -ss 2.8 -i "${INPUT_VIDEO}" -frames:v 1 \
  -vf "crop=720:405:0:157,scale=640:360:flags=lanczos" \
  -q:v 5 "${POSTER_640_JPG}"

ffmpeg -y -ss 2.8 -i "${INPUT_VIDEO}" -frames:v 1 \
  -vf "crop=720:405:0:157,scale=20:11:flags=bilinear,gblur=sigma=1.2" \
  -c:v libwebp -quality 55 "${BLUR_TMP}"

printf "data:image/webp;base64,%s" "$(base64 < "${BLUR_TMP}" | tr -d '\n\r')" > "${BLUR_TXT}"
rm -f "${BLUR_TMP}"

ls -lh "${OUTPUT_DIR}"
