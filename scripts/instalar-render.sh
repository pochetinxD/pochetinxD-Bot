#!/usr/bin/env bash
# ============================================
# scripts/instalar-render.sh — Build de Render
#
# Lo corre Render en cada despliegue (buildCommand
# del render.yaml). Hace tres cosas:
#   1. npm ci (dependencias exactas del lockfile)
#   2. Baja yt-dlp (binario Linux oficial, sin Python)
#      a ./bin/yt-dlp, para !dl / !play
#   3. Baja ffmpeg estático (johnvansickle.com) a
#      ./bin/ffmpeg, para los stickers !s / !sa
#
# Si una descarga truena, el build FALLA con mensaje
# claro: mejor enterarse en el log que tener un bot
# "desplegado" con !dl/!s muertos en silencio.
#
# Nota: esto se baja en CADA build (el disco de Render
# free es efímero) y gasta minutos de build (500/mes
# en el plan Hobby). No redespliegues a lo loco.
# ============================================
set -euo pipefail

cd "$(dirname "$0")/.."

fallar() {
  echo "❌ BUILD RENDER: $1" >&2
  echo "   El despliegue se detiene aquí a propósito." >&2
  exit 1
}

echo "== Node $(node --version) / npm $(npm --version) =="

echo "== Instalando dependencias (npm ci)... =="
npm ci --omit=dev || fallar "npm ci tronó. Revisa el log de arriba."

# Los binarios son para Linux x86_64 (lo que corre Render).
ARQ="$(uname -m)"
if [ "$ARQ" != "x86_64" ]; then
  fallar "arquitectura $ARQ no soportada por este script (se esperaba x86_64)."
fi

mkdir -p bin

echo "== Bajando yt-dlp (binario Linux oficial)... =="
# yt-dlp_linux es el binario standalone: no necesita Python,
# que en el runtime de Node de Render no está garantizado.
curl -fsSL --retry 3 \
  https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux \
  -o bin/yt-dlp \
  || fallar "no pude bajar yt-dlp de GitHub releases."
chmod +x bin/yt-dlp
./bin/yt-dlp --version >/dev/null \
  || fallar "yt-dlp se bajó pero no corre (¿binario corrupto o arquitectura mala?)."
echo "   yt-dlp $(./bin/yt-dlp --version) listo"

echo "== Bajando ffmpeg estático (johnvansickle.com)... =="
# Build estática amd64: un solo binario sin dependencias.
# El .tar.xz pesa ~30 MB; solo se extrae el ffmpeg
# (ffprobe y demás no se necesitan y ocupan disco).
TMP_FFMPEG="$(mktemp -d)"
trap 'rm -rf "$TMP_FFMPEG"' EXIT
curl -fsSL --retry 3 \
  https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz \
  -o "$TMP_FFMPEG/ffmpeg.tar.xz" \
  || fallar "no pude bajar ffmpeg de johnvansickle.com."
curl -fsSL --retry 3 \
  https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz.md5 \
  -o "$TMP_FFMPEG/ffmpeg.tar.xz.md5" \
  || fallar "no pude bajar el .md5 de ffmpeg para verificarlo."
# El .md5 trae el nombre del archivo; se verifica en su carpeta.
( cd "$TMP_FFMPEG" && mv ffmpeg.tar.xz.md5 ffmpeg-release-amd64-static.tar.xz.md5 \
  && mv ffmpeg.tar.xz ffmpeg-release-amd64-static.tar.xz \
  && md5sum -c ffmpeg-release-amd64-static.tar.xz.md5 >/dev/null ) \
  || fallar "el md5 de ffmpeg no coincide: descarga corrupta, no sigo."
tar -xJf "$TMP_FFMPEG/ffmpeg-release-amd64-static.tar.xz" \
  -C bin --strip-components=1 --wildcards '*/ffmpeg' \
  || fallar "no pude extraer ffmpeg del .tar.xz."
chmod +x bin/ffmpeg
./bin/ffmpeg -version >/dev/null 2>&1 \
  || fallar "ffmpeg se bajó pero no corre (¿binario corrupto o arquitectura mala?)."
echo "   $(./bin/ffmpeg -version 2>/dev/null | head -1) listo"

echo "== Build listo: dependencias + bin/yt-dlp + bin/ffmpeg =="
