# ============================================
# Dockerfile — pochetinxD-Bot en Render (Docker)
# PREPARADO 2026-12-18, SIN PUBLICAR NI DESPLEGAR.
#
# Por qué: en el runtime node de Render, python3 existe
# en el build pero no está garantizado en el runtime, y
# yt-dlp (zipapp) lo necesita para correr. Con Docker la
# imagen trae Node + Python + ffmpeg + yt-dlp juntos y
# se acaba esa duda.
#
# OJO: cambiar el runtime de un servicio YA creado no es
# un simple redespliegue (ver plan en
# workspace/proactivity/2026-12-18-render-docker/).
# No usar hasta que Alan apruebe la migración.
# ============================================
FROM node:24-bookworm-slim

# python3 para el zipapp de yt-dlp, ffmpeg para !s/!sa,
# ca-certificates para HTTPS (WhatsApp, descargas).
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
       python3 ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# yt-dlp oficial (zipapp de Python, un solo archivo).
# Se verifica en el build: si no corre, el build truena
# aquí y no con el bot ya "desplegado" a medias.
ADD https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp /usr/local/bin/yt-dlp
RUN chmod 755 /usr/local/bin/yt-dlp \
  && yt-dlp --version \
  && ffmpeg -version | head -1 \
  && python3 --version

WORKDIR /app

# Dependencias primero (capa cacheable: solo se reinstala
# si cambia el lockfile).
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Código del bot (.dockerignore deja fuera .env,
# auth_info/, data/ real, node_modules/ y bin/).
COPY . .

# Carpetas que el bot escribe en runtime (sesión y datos;
# en Render free el disco es efímero igual que hoy).
RUN mkdir -p auth_info data && chown -R node:node /app
USER node

ENV NODE_ENV=production \
    YT_DLP_BIN=/usr/local/bin/yt-dlp \
    FFMPEG_BIN=/usr/bin/ffmpeg

# Render inyecta PORT; el bot lo lee en config.js
# (HEALTH_PORT) y responde "ok" en /health.
CMD ["node", "index.js"]
