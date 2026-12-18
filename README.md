# 卩ㄖ匚卄乇ㄒ|几乂ᗪ'丂 乃ㄖㄒ — WhatsApp con Baileys + Antispam

Bot propio de WhatsApp con [Baileys](https://github.com/WhiskeySockets/Baileys) y un sistema antispam hecho a propósito para **no parecer spam**: que WhatsApp no piense que andas vendiendo mierda en internet reenviando de todo.

> ⚠️ **Aviso serio, wey:** Baileys es **NO oficial**. El antispam baja mucho el riesgo, pero **no te hace inmune al ban**. Si usas tu número principal, lo haces bajo tu propio riesgo. Lo ideal es probarlo primero con un número secundario.

## Qué trae

- `index.js` — conexión con Baileys, QR, auto-reconexión, XP y AFK
- `src/antispam.js` — el sistema antispam (el corazón del bot)
- `src/commands.js` — router de todos los comandos
- `src/group.js` — comandos de grupo: kick, warns, tagall, tag por prefijo, antilink
- `src/ajustes.js` — ajustes por grupo cambiables por comandos (!ajustes/!ajuste)
- `src/bienvenida.js` — bienvenida/despedida al entrar/salir del grupo
- `src/muteados.js` — mute por tiempo en grupo (!mute/!unmute/!mutelist)
- `src/economy.js` — monedas, daily, trabajo, apuestas, tienda (local)
- `src/gacha.js` — gacha con 12 personajes inventados (con imagen de nekos.best/clasificados)
- `src/level.js` — XP por mensaje y niveles
- `src/afk.js` — estado AFK
- `src/store.js` — guardado local en JSON (`data/`)
- `config.js` — todos los límites en un solo lugar, en español
- Sesión guardada en `./auth_info` (no se sube a git)

## Comandos

Todos con prefijo `!` y pasando por el antispam. Sin APIs de pago ni llaves.

### 💰 Economía (monedas de juego, sin dinero real)

| Comando | Qué hace |
|---|---|
| `!balance` | Tus monedas |
| `!daily` | Monedas diarias (1 vez al día, 50–150) |
| `!work` | Trabajar (cada 10 min, 10–40) |
| `!coinflip cara\|cruz <apuesta>` | Volado (apuesta 10–500) |
| `!slot <apuesta>` | Tragamonedas: triple x5, par x2 |
| `!givecoins @usuario <cantidad>` | Regalar monedas (máx 1000) |
| `!shop` | Tienda de coleccionables |
| `!buy <id>` | Comprar un artículo |
| `!inventory` | Tu inventario |
| `!top` | Top 5 de monedas |

### 🎲 Gacha (local, solo texto, 12 personajes inventados)

| Comando | Qué hace |
|---|---|
| `!rollwaifu` | Tira un personaje al azar (cada 10 min) |
| `!claim` (`!c`) | Reclamar tu último roll |
| `!harem` | Tus personajes reclamados |
| `!charinfo <nombre>` | Info de un personaje |

Rarezas: común 60%, rara 25%, épica 12%, legendaria 3%. Cada personaje solo puede tener un dueño.

`!rollwaifu` además trae una imagen al azar de nekos.best (gratis, sin llave, solo SFW) como ilustración: **no** es la foto del personaje que te tocó (la API no tiene imágenes de los personajes del catálogo). Si la API falla, el roll sale solo con texto. Se apaga con `WAIFU_API_ENABLED=false`.

**Clasificar waifus (sitio web):** en el sitio "Clasificar Waifus" se ven imágenes de nekos.best una por una, estilo Tinder, y se clasifican con Mujer / Hombre / Desconocido. Los datos se guardan en el sitio y se sincronizan al repo (`data/waifus-clasificados.json`); el bot los baja al iniciar (`CLASIFICADOS_URL` en el `.env`) y `!rollwaifu` prefiere una imagen clasificada (con su género) antes que pedir una en vivo a nekos.best. Si todavía no hay clasificados, usa nekos.best directo.

### 👤 Perfil y niveles

| Comando | Qué hace |
|---|---|
| `!profile` | Tu nivel, XP, monedas y harem |
| `!level` | Tu nivel y barra de XP |
| `!afk <motivo>` | Marcarte ausente (cualquier mensaje tuyo lo quita) |

Cada mensaje que pasa el antispam da 5–15 XP. Al subir de nivel el bot te avisa.

### 👥 Grupo (solo admins del grupo)

| Comando | Qué hace |
|---|---|
| `!kick` | Expulsar (responde, menciona o pon el número) |
| `!promote` / `!demote` | Dar/quitar admin |
| `!tagall` | Mencionar a todos (cooldown ajustable por grupo, default 60s) |
| `!tag +52 <texto>` | Mencionar solo a los que empiezan con ese prefijo (lista: `!tag +52,+1 <texto>`); comparte cooldown con `!tagall` |
| `!ajustes` | Ver los ajustes efectivos del grupo (antispam, tag...) |
| `!ajuste <clave> <valor>` | Cambiar un ajuste del grupo (`!ajuste reset [clave]` = volver al default) |
| `!groupinfo` | Info del grupo |
| `!warn` | Poner un aviso (3 avisos = expulsión) |
| `!warns` | Ver avisos del grupo |
| `!delwarn` | Quitar un aviso |
| `!open` / `!close` | Abrir/cerrar el grupo |
| `!link` | Link de invitación |
| `!antilink on/off` | Borrar links de no-admins |
| `!del` | Borrar el mensaje citado (responde el mensaje) |
| `!mute @usuario [10m\|1h]` | Mutear (default 60 min, máx 24h; sus mensajes se borran en silencio) |
| `!unmute @usuario` | Quitar el mute |
| `!mutelist` | Quién está muteado y cuánto le queda |
| `!welcome on/off` | Saludar al que entra al grupo |
| `!bye on/off` | Despedir al que sale del grupo |
| `!setwelcome <texto>` | Texto de bienvenida (`@usuario` = número, `@grupo` = nombre del grupo) |
| `!setbye <texto>` | Texto de despedida (mismos marcadores) |
| `!viewconf` | Ver bienvenida, despedida, antilink y ajustes del grupo |

### 📣 Mencionar por región (`!tag`) y ajustes por grupo (`!ajustes` / `!ajuste`)

`!tag +52 <texto>` menciona solo a los del grupo cuyo número empieza con ese prefijo, con tu texto. El prefijo es literal (1 a 6 dígitos): `+1` es la zona EE.UU./Canadá, `+97` agarra todo el bloque 970-977, `+52155` afina más. Acepta lista: `!tag +52,+1 <texto>`. Solo admins, y comparte cooldown con `!tagall` (usar uno bloquea el otro). Al final dice cuántos mencionó y cuántos se saltaron por no tener número conocido (participantes que WhatsApp solo expone como `@lid` no se pueden clasificar y se saltan; si nadie coincide, no manda nada ni gasta el cooldown).

Cada grupo puede afinar su antispam y el cooldown de tag sin tocar el `.env`. Solo admins, igual que `!viewconf`:

- `!ajustes` — valores efectivos del grupo, marcando ✏️ lo que un admin cambió y `(default)` lo global.
- `!ajuste <clave> <valor>` — cambia uno. Ej: `!ajuste msgmin 20`, `!ajuste antispam off`.
- `!ajuste reset [clave]` — vuelve una clave (o todo el grupo) al default.

| Clave | Qué es | Rango | Default |
|---|---|---|---|
| `antispam` | Antispam en este grupo | on/off | on |
| `msgmin` | Máx. mensajes por minuto por usuario | 3-120 | 5 en grupo (8 global ×0.7) |
| `msg10min` | Máx. mensajes por 10 minutos por usuario | 10-1000 | 21 en grupo (30 global ×0.7) |
| `reenviados` | Máx. reenviados por hora por usuario | 0-500 | 5 |
| `links` | Máx. links por mensaje | 0-20 | 2 |
| `mute` | Segundos de mute al pasarse del límite | 10-86400 | 60 |
| `tagcooldown` | Segundos entre `!tag` / `!tagall` | 0-3600 | 60 |

Ojo: en grupo el default de `msgmin`/`msg10min` ya es más estricto (×0.7) y eso es lo que muestra `!ajustes`; lo que pongas con `!ajuste` vale tal cual, sin multiplicador. Solo se guardan los cambios de cada grupo (`data/ajustes.json`, entra en `!respaldo`). Los chats privados siguen con los límites globales. Y el interruptor general del dueño (`ANTISPAM_ENABLED=false` en el `.env`) manda sobre todo: si está apagado, el antispam está apagado en todos los grupos aunque un grupo lo prenda con `!ajuste antispam on`; la blocklist vale siempre.

### 🤖 Bot

| Comando | Qué hace |
|---|---|
| `!ping` | Responde `pong 🏓` |
| `!help` / `!menu` | Muestra el menú |
| `!info` | Info del bot y límites antispam |
| `!status` | Estado: uptime y stats del antispam |
| `!antispam` | Estado del antispam (solo dueño) |
| `!antispam reset` | Limpia las stats (solo dueño) |
| `!respaldo` | Manda un respaldo de los datos a tu chat (solo dueño) |
| `!restaurar` | Restaura los datos desde el archivo (solo dueño, mándalo con este caption) |
| `!dl <link o búsqueda>` | Baja el video de TikTok, YouTube, Instagram, Facebook o Pinterest, o busca en YouTube y baja el primer resultado |
| `!play <link o búsqueda>` | Baja solo el audio (máx. 70 MB) y lo manda para que suene en el chat |
| `!s` | Foto o video a sticker (responde la media o mándala con `!s` de caption) |
| `!sa` | Video a sticker con su audio original 🔊 (stickers con sonido) |
| `!canal` | Link del canal de WhatsApp |

### 📹 Descargar videos (`!dl`)

`!dl https://www.tiktok.com/@alguien/video/123`

También acepta texto libre: `!dl doors soundtrack` busca en YouTube y baja el primer resultado (con `ytsearch1:`). La búsqueda es solo de YouTube; para TikTok, Instagram, Facebook y Pinterest hay que pasar el link. El resultado se manda como video (no como mp3: `!dl` no convierte formatos).

**Pinterest:** los pins de video se bajan como video (igual que TikTok) y los pins de solo imagen se mandan como foto. Los links cortos `pin.it` también jalan (el bot los resuelve al pin directo). No hace falta navegador ni login: yt-dlp baja el video y la imagen original del pin.

**`!pin <búsqueda>`:** busca en Pinterest y manda las primeras 7 fotos (tamaño 736x, liviano para datos). Solo fotos: los videos solo se bajan con link (`!dl <link del pin>`). Si una foto falla, se mandan las demás.

| `!pin <búsqueda>` | Busca en Pinterest y manda las primeras 7 fotos |

### 🎵 Descargar solo el audio (`!play`)

`!play doors soundtrack` o `!play <link de YouTube/TikTok/IG/FB>`

Igual que `!dl`, pero baja solo el audio (el mejor stream tal cual, sin convertir) y lo manda para que suene en el chat. Límite: **70 MB** por audio (`AUDIO_MAX_MB` en el `.env`). Si el audio no viene en m4a (casi siempre sí en YouTube), se manda como archivo.

- Requiere **yt-dlp** instalado en el servidor (el `scripts/instalar-oracle.sh` ya lo instala; en Windows baja el `yt-dlp.exe` de [github.com/yt-dlp/yt-dlp](https://github.com/yt-dlp/yt-dlp) y déjalo en la carpeta del bot: el bot lo encuentra solo sin tocar el PATH ni el `.env`). Al arrancar, la consola dice `[DL] yt-dlp <versión> listo` si lo encontró.
- Máximo 720p y 100 MB por video (`DESCARGA_MAX_MB` y `DESCARGA_MAX_ALTURA` en el `.env`). Con datos móviles se recomienda `DESCARGA_MAX_MB=50` y `DESCARGA_MAX_ALTURA=480`. Si pesa más de 16 MB o no es mp4, se manda como documento en vez de video directo, con su mimetype real.
- El archivo se borra después de mandarlo, para no llenar el disco.
- Máximo 2 descargas a la vez. Ojo: TikTok, Instagram y Facebook a veces bloquean desde IPs de centro de datos o piden login; para eso se puede poner un archivo de cookies (formato Netscape) en `COOKIES_FILE`. YouTube normalmente jala sin cookies. Si YouTube bloquea desde un servidor, el bot ahora dice por qué (anti-bot, 403, límite) en vez de colgarse. Las cookies son de una sesión real: usa una cuenta desechable, que la plataforma puede marcarla.

### 🎨 Stickers (`!s` y `!sa`)

Responde una foto o video con `!s`, o manda la foto/video con `!s` de caption, y el bot lo devuelve como sticker (WebP 512x512 con fondo transparente; si es video, animado y sin sonido).

Con `!sa` (solo video) el sticker sale **con su audio original**: son los stickers con sonido que WhatsApp estrenó en diciembre de 2026. Al tocar el sticker se oye el audio. Ojo honesto: la función se está activando de forma gradual, así que habrá gente que reciba el sticker sin poder oír el sonido todavía, y en WhatsApp Web/Windows no se reproduce. En el celular con la función activa, suena.

- Requiere **ffmpeg** (binario aparte, igual que yt-dlp; cero dependencias de npm). En Windows baja `ffmpeg.exe` de los builds "essentials" de [gyan.dev](https://www.gyan.dev/ffmpeg/builds/) y déjalo en la carpeta del bot: lo encuentra solo sin tocar el PATH ni el `.env`. En Linux/Oracle instálalo con el gestor de paquetes (`sudo apt install ffmpeg`; el `scripts/instalar-oracle.sh` ya lo instala). Al arrancar, la consola dice `[STICKER] ffmpeg ... listo` si lo encontró. Si falta, `!s`/`!sa` responden claro que falta, no truenan.
- Límites: entrada de máximo 25 MB (`STICKER_MAX_MB`), video y sonido se recortan a 10 segundos (`STICKER_MAX_SEGUNDOS`, como el editor de la app) y el sticker sale de menos de 1 MB (si se pasa, se reintenta con menor calidad solo). Máximo 2 conversiones a la vez (`STICKER_MAX_SIMULTANEAS`).
- Si el video no tiene pista de audio, `!sa` lo dice y sugiere `!s`. Los temporales se borran después de mandar el sticker.

### 💾 Respaldo (`!respaldo` / `!restaurar`)

Para hosts sin disco persistente (como Render gratis), donde cada reinicio borra `data/`:

- `!respaldo` (solo dueño): el bot se manda solo un archivo `respaldo-pochetinxd-*.json` a su propio chat, con monedas, niveles, gacha, AFK, avisos, antilink, bienvenida, muteados y ajustes por grupo.
- Automático: también se manda solo, el primer respaldo a los 10 min de conectar y luego cada 24 h (`RESPALDO_AUTO` / `RESPALDO_CADA_HORAS` en el `.env`, `RESPALDO_AUTO=false` lo apaga).
- `!restaurar` (solo dueño): mándale el archivo de respaldo al bot con `!restaurar` de caption y los datos vuelven. El archivo se valida antes de tocar el disco (solo entran los archivos de datos de la lista, nada de rutas raras).
- La sesión (`auth_info/`) **nunca** se respalda: es la llave de tu WhatsApp. Si el host borra el disco, toca volver a vincular con código y luego restaurar los datos con `!restaurar`.
- Ojo: el archivo de respaldo trae números de otras personas (monedas, niveles, avisos), así que es sensible: no lo reenvíes a nadie, es solo para tu chat.

## Host gratis 24/7 (Oracle Cloud)

Si no puedes tener tu PC prendida todo el día, el bot puede vivir en un servidor gratis de Oracle (Always Free, $0 al mes). Guía paso a paso en **[docs/ORACLE.md](docs/ORACLE.md)**.

## Cómo instalar y correr

Requiere **Node 20 o mayor** (Baileys 7 lo exige; revisa con `node -v`).

```bash
# 1. Entra a la carpeta
cd pochetinxD-Bot

# 2. Instala dependencias
npm install

# 3. Configura tu número de dueño
cp .env.example .env
# Abre .env y pon tu número en OWNER_NUMBER, ej: 5210000000000
# (el número va SOLO en tu .env: config.js es público y trae el
# default vacío a propósito. El .env.example trae todas las opciones)

# 4. Corre el bot
npm start
```

### Entrar con código (sin QR, es el default)

Por default el bot entra con código, no con QR. Al correr `npm start` te imprime un código de 8 caracteres (ej: `ABCD-1234`), mételo en:

WhatsApp → ⋮ → **Dispositivos vinculados** → **Vincular un dispositivo** → **Vincular con número de teléfono**

Si `PAIRING_PHONE` está vacío en tu `.env`, el código va a tu `OWNER_NUMBER`. Si prefieres el QR, pon `USE_PAIRING_CODE=false` en tu `.env`.

La sesión queda guardada en `auth_info/` igual que con el QR, así que el código solo se pide la primera vez. Si pedir el código falla, el bot sigue con el QR normal. Y si ya hay sesión guardada, no pide ni QR ni código.

Para verificar que todo está bien sin conectar:

```bash
npm run check
```

## Cómo funciona el antispam

> El antispam está prendido por default. Para apagarlo (solo para test), pon `ANTISPAM_ENABLED=false` en tu `.env`. Los admins del grupo también pasan por el antispam, igual que todos; solo el dueño y la whitelist están libres.

La idea es simple: **WhatsApp banea por patrones, no por un mensaje**. El bot revisa cada mensaje *antes* de responder:

1. **Rate limiting por usuario** — máx. 8 mensajes por minuto y 30 por 10 minutos (en grupos es más estricto, ×0.7). Si te pasas, te mutea 60 segundos.
2. **Flood / repetidos** — si mandas el mismo texto 3+ veces en 2 minutos, te advierte y lo bloquea.
3. **Reenviados controlados** — máx. 5 reenviados por hora por usuario y máx. 3 en ráfaga de 5 minutos. Esto es lo más importante: reenviar de todo en cadena es la señal #1 de spam.
4. **Links y menciones** — máx. 2 links por mensaje y 5 links por 10 minutos, máx. 3 menciones por mensaje. Además hay un *spam score*: palabras típicas de venta/cripto, todo en mayúsculas, etc. Si el puntaje pasa el umbral, se bloquea.
5. **Comportamiento humano** — el bot **nunca** responde al instante: espera entre 0.8 y 2.5 segundos con jitter aleatorio, muestra “escribiendo...”, y **solo responde a comandos con `!`**. Responder a todo es lo que más huele a robot.
6. **Bypass y listas** — el dueño y la whitelist nunca pasan por el antispam. La blocklist se ignora de plano.

Todo lo bloqueado se loguea en consola con `[ANTISPAM] [BLOQUEADO/MUTEADO]` para que veas qué está pasando. El dueño puede ver las stats con `!antispam`.

## Cómo ajustar los límites

En `config.js` o en `.env`:

```env
MAX_MSG_PER_MIN=8          # mensajes por minuto por usuario
MAX_MSG_PER_10MIN=30       # mensajes por 10 min
MUTE_SECONDS=60            # segundos de mute al pasarse
MAX_FORWARDED_PER_HOUR=5   # reenviados por hora (bájalo a 3 si eres paranoico)
MAX_FORWARDED_BURST=3      # reenviados seguidos en 5 min
MAX_LINKS_PER_MSG=2
SPAM_SCORE_THRESHOLD=5     # más alto = más permisivo, más bajo = más estricto
GROUP_ONLY_ADMINS=false    # true = en grupos solo obedecen admins
IGNORE_GROUPS=false        # true = ignora grupos por completo
```

Si el bot te mutea mucho a ti o a tus amigos, sube los números o mételos en `WHITELIST`. Si te sigue marcando spam, bájalos. Y si solo es un grupo el problemático, no toques el global: los admins de ese grupo pueden afinar sus límites con `!ajuste` (ver la sección de ajustes por grupo).

## Consejos para no te baneen (aunque tengas antispam)

1. **Calienta el número**: no lo metas a 20 grupos el primer día. Empieza tranqui, habla normal unos días.
2. **No reenvíes en cadena**: ni tú ni los usuarios del bot. El antispam ya lo limita, pero el hábito ayuda.
3. **No lo uses para vender masivo**: si mandas la misma promo a 100 personas, te van a banear con o sin antispam.
4. **No respondas a todo**: este bot solo contesta comandos, por diseño. No le pongas autorespuesta a cada mensaje.
5. **Usa un número secundario primero**: prueba ahí, y si todo bien después de una o dos semanas, decides si lo pasas al principal.
6. **No abuses de los grupos**: en grupos el filtro es más estricto por algo. Si quieres, pon `IGNORE_GROUPS=true` y úsalo solo en privado.

## Estructura

```
pochetinxD-Bot/
├── index.js            # conexión + QR + auto-reconexión + XP/AFK/antilink
├── config.js           # configuración y límites
├── src/
│   ├── antispam.js     # sistema antispam
│   ├── commands.js     # router: !ping, economía, gacha, grupo...
│   ├── group.js        # kick, warns, tagall, tag por prefijo, antilink
│   ├── ajustes.js      # ajustes por grupo (!ajustes/!ajuste)
│   ├── economy.js      # monedas, daily, apuestas, tienda
│   ├── gacha.js        # roll/claim/harem (personajes locales)
│   ├── bienvenida.js   # bienvenida/despedida
│   ├── muteados.js     # mute por tiempo
│   ├── respaldo.js     # !respaldo / !restaurar
│   ├── descargas.js    # !dl / !play (yt-dlp)
│   ├── pinterest.js    # !pin
│   ├── clasificados.js # imágenes clasificadas del sitio
│   ├── waifus_api.js   # imagen de nekos.best para !rollwaifu
│   ├── groupmeta.js    # identidad de participantes (@lid/teléfono)
│   ├── pairing.js      # login con código de emparejamiento
│   ├── level.js        # XP y niveles
│   ├── afk.js          # estado AFK
│   ├── stickers.js     # !s/!sa: foto/video a sticker (ffmpeg)
│   └── store.js        # guardado local en JSON
├── data/
│   ├── waifus.json         # catálogo de gacha (12 inventados, sí se sube)
│   ├── *.example.json      # ejemplos de economy/level/warns/gacha/afk
│   └── *.json              # datos reales (NO se suben a git)
├── .env.example        # ejemplo de variables
├── .gitignore          # auth_info, node_modules, .env, data/*.json
├── auth_info/          # sesión (se crea al escanear QR)
└── package.json
```

## Lo que NO tiene (a propósito)

- **Sin APIs de pago ni llaves**: lo único externo es yt-dlp y ffmpeg (binarios que instalas tú), nekos.best (imágenes SFW, gratis, sin llave) y la búsqueda de Pinterest. Nada de NSFW. Todo lo demás (economía, gacha, niveles, antispam) es local.
- **Sin comandos de dueño peligrosos**: no hay `exec`, `eval`, `restart` ni `update` por chat. Eso es una puerta abierta a que te hackeen el bot.
- **Sin respuestas automáticas a todo**: el bot solo contesta comandos con `!`, por diseño, para no parecer robot.

## Estabilidad (auditoría 2026-11-26)

Cambios internos; los comandos y la estructura no cambiaron:

- **Reconexión con backoff**: si se cae la conexión, reintenta con esperas que crecen (5 s, 10 s, 20 s... hasta 5 min) y se detiene a los 10 intentos sin éxito; un cierre de sesión (401/logged out) ya no reintenta sin fin, pide re-escanear el QR. Al conectar bien, el contador se resetea.
- **Datos en disco más seguros**: los JSON de `data/` se leen una vez y quedan en caché; las escrituras son atómicas (archivo temporal + rename + fsync) y, si un archivo se corrompe, se aparta como `.corrupt-<fecha>` en vez de perderse. El XP ya no escribe a disco en cada mensaje.
- **Antispam sin fuga de memoria**: los usuarios inactivos se purgan a los 30 min (máx. 500 en memoria), los warns caducan a la hora y los logs ya no muestran números completos ni texto de mensajes.
- **Admins protegidos**: nunca se expulsa al bot, al dueño, al creador del grupo ni a un admin (salvo el dueño); los avisos a un admin no terminan en expulsión; `!link` ya verifica que el bot sea admin antes de pedir el código.
- **Menos trabajo por mensaje**: los metadatos del grupo se cachean 45 s y solo se consultan cuando hace falta (comando, antilink o solo-admins).
- **Licencia MIT** incluida (`LICENSE`).
- **Pruebas**: `npm test` (Node built-in, sin frameworks) — más de 220 pruebas de store, antispam, permisos de grupo, comandos, descargas, respaldo y stickers. `npm run check` valida la sintaxis de todos los módulos.

## Si algo falla

- **“Sesión cerrada / logged out”**: borra `auth_info/` y vuelve a escanear el QR.
- **Se desconecta y reconecta solo**: normal, es el auto-reconnect. Si se repite cada rato, revisa tu internet.
- **El QR no sale**: corre `npm start` de nuevo; el QR solo se muestra cuando no hay sesión guardada.
- **“No me responde”**: revisa que le mandes un comando con `!` y que no estés muteado por el antispam (mira la consola, ahí dice `[ANTISPAM]`).

Hecho para Alan. Musulmán 🗣️🔥
