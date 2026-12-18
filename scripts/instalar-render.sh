#!/usr/bin/env bash
# ============================================
# scripts/instalar-render.sh — Build de Render
#
# Lo corre Render en cada despliegue (buildCommand
# del render.yaml). Hace tres cosas:
#   1. npm ci (dependencias exactas del lockfile)
#   2. Baja yt-dlp a ./bin/yt-dlp, para !dl / !play.
#      Si hay python3 >= 3.9: zipapp oficial + wrapper sh
#      (el binario PyInstaller yt-dlp_linux respondía en el
#      build de Render pero NO en el runtime: se extrae a un
#      temporal y ahí muere; el zipapp no se extrae).
#      Sin python3: cae al binario yt-dlp_linux de respaldo.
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

echo "== Bajando yt-dlp... =="
# Camino preferido: zipapp de Python (asset "yt-dlp" de GitHub
# releases, un solo archivo). El binario PyInstaller yt-dlp_linux
# respondía --version en el build de Render pero no en el runtime
# (se extrae a un temporal y ahí muere; ni TMPDIR en el proyecto
# lo salvó). El zipapp lo corre python3 directo, sin extraerse.
# Ojo: python3 en el build no garantiza python3 en el runtime;
# si faltara ahí, el log de arranque del bot dirá el error real.
# Sin python3 >= 3.9 en el build se cae al binario de respaldo.
PY_OK=""
if command -v python3 >/dev/null 2>&1; then
  PY_VER="$(python3 --version 2>&1)"
  echo "   python3 en el build: $(command -v python3) ($PY_VER)"
  PY_MAYOR="$(python3 -c 'import sys; print(sys.version_info[0])' 2>/dev/null || echo 0)"
  PY_MENOR="$(python3 -c 'import sys; print(sys.version_info[1])' 2>/dev/null || echo 0)"
  if [ "$PY_MAYOR" -gt 3 ] || { [ "$PY_MAYOR" -eq 3 ] && [ "$PY_MENOR" -ge 9 ]; }; then
    PY_OK="si"
  else
    echo "   python3 es viejo (< 3.9), no sirve para el zipapp de yt-dlp."
  fi
else
  echo "   Sin python3 en el build."
fi

if [ -n "$PY_OK" ]; then
  echo "   Camino: zipapp de Python + wrapper bin/yt-dlp"
  curl -fsSL --retry 3 \
    https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp \
    -o bin/yt-dlp.zipapp \
    || fallar "no pude bajar el zipapp de yt-dlp de GitHub releases."
  # Wrapper: resuelve su propia carpeta para encontrar el zipapp
  # aunque lo llamen desde otro cwd.
  cat > bin/yt-dlp <<'WRAPPER'
#!/bin/sh
DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
exec python3 "$DIR/yt-dlp.zipapp" "$@"
WRAPPER
  chmod +x bin/yt-dlp
  ./bin/yt-dlp --version >/dev/null \
    || fallar "el zipapp de yt-dlp se bajó pero no corre con python3 en el build."
  echo "   yt-dlp $(./bin/yt-dlp --version) listo (zipapp + python3)"
else
  echo "   Camino: binario yt-dlp_linux de respaldo (sin python3 usable)"
  curl -fsSL --retry 3 \
    https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux \
    -o bin/yt-dlp \
    || fallar "no pude bajar yt-dlp de GitHub releases."
  chmod +x bin/yt-dlp
  ./bin/yt-dlp --version >/dev/null \
    || fallar "yt-dlp se bajó pero no corre (¿binario corrupto o arquitectura mala?)."
  echo "   yt-dlp $(./bin/yt-dlp --version) listo (binario PyInstaller)"
fi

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
