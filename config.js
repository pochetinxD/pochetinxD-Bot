// ============================================
// config.js — Configuración del bot
// Todo se puede sobreescribir con variables en .env
// ============================================
require('dotenv').config();

module.exports = {
  // ---- Dueño / admin ----
  // Número del dueño con código de país, sin + ni espacios.
  // Se puede sobreescribir en .env como OWNER_NUMBER=521...
  // Ojo: este valor queda en el repo (público). Si lo quieres
  // privado, ponlo solo en tu .env y deja aquí el placeholder.
  OWNER_NUMBER: process.env.OWNER_NUMBER || '526565920359',

  // Números que nunca pasan por el antispam (además del dueño).
  // Formato: ['5215512345678', '56987654321']
  WHITELIST: (process.env.WHITELIST || '').split(',').map(s => s.trim()).filter(Boolean),

  // Números bloqueados de plano (el bot los ignora siempre).
  BLOCKLIST: (process.env.BLOCKLIST || '').split(',').map(s => s.trim()).filter(Boolean),

  // ---- Comandos ----
  PREFIX: process.env.PREFIX || '!',
  BOT_NAME: process.env.BOT_NAME || 'Musulmán 🗣️🔥',

  // ---- Descargas de video (yt-dlp) ----
  // !dl baja videos de TikTok/YouTube/Instagram/Facebook.
  // yt-dlp es un binario aparte (ver docs/ORACLE.md).
  DESCARGAS_ENABLED: process.env.DESCARGAS_ENABLED !== 'false',
  // Peso máximo por video. Más grande se rechaza (el disco y
  // el ancho de banda son gratis, pero no infinitos).
  // Límite de audio para !play (default 70 MB; en Render va en 60). El video usa
  // DESCARGA_MAX_MB; el audio es más chico y no necesita tanto.
  AUDIO_MAX_MB: Number(process.env.AUDIO_MAX_MB || 70),
  DESCARGA_MAX_MB: Number(process.env.DESCARGA_MAX_MB || 100),
  // Imágenes de waifu del gacha (!rollwaifu): API de nekos.best
  // (gratis, sin llave, solo SFW). WAIFU_API_ENABLED=false las
  // apaga y el roll sale solo con texto.
  WAIFU_API_URL: process.env.WAIFU_API_URL || 'https://nekos.best/api/v2/waifu',
  WAIFU_API_ENABLED: process.env.WAIFU_API_ENABLED !== 'false',
  // Imágenes clasificadas en el sitio "Clasificar Waifus": el bot
  // las baja al iniciar desde esta URL (el JSON sincronizado desde
  // el sitio al repo). Se puede apuntar a otro lado con la variable.
  CLASIFICADOS_URL: process.env.CLASIFICADOS_URL || 'https://raw.githubusercontent.com/pochetinxD/pochetinxD-Bot/main/data/waifus-clasificados.json',
  // Tiempo máximo por descarga (3 min). Si tarda más, se cancela.
  DESCARGA_TIMEOUT_MS: Number(process.env.DESCARGA_TIMEOUT_MS || 180000),
  // Descargas a la vez (para no saturar RAM/disco).
  DESCARGA_MAX_SIMULTANEAS: Number(process.env.DESCARGA_MAX_SIMULTANEAS || 2),
  // Altura máxima del video (720p). Bájala a 480 con datos
  // móviles (DESCARGA_MAX_ALTURA=480) para gastar menos.
  DESCARGA_MAX_ALTURA: Number(process.env.DESCARGA_MAX_ALTURA || 720),
  // Cookies opcionales (formato Netscape) para TikTok/IG/FB
  // que piden login. Si el archivo no existe, se intenta sin cookies.
  COOKIES_FILE: process.env.COOKIES_FILE || './cookies.txt',
  // Cookies de YouTube como variable secreta (hosts con disco
  // efímero como Render: el archivo se borra en cada redespliegue,
  // la variable no). Acepta el texto Netscape tal cual, con \n
  // escapados, o en base64 de una línea. SOLO cuenta secundaria
  // desechable, nunca la principal, y jamás en el repo ni en chat:
  // va en el dashboard del host / en tu .env local.
  COOKIES_YOUTUBE: process.env.COOKIES_YOUTUBE || '',
  YT_DLP_BIN: process.env.YT_DLP_BIN || 'yt-dlp',
  // WhatsApp solo acepta ~16 MB como video directo; si pesa
  // más, se manda como documento.
  VIDEO_MAX_MB_COMO_VIDEO: 16,
  // Igual con el audio de !play: WhatsApp solo acepta ~16 MB
  // como audio directo; un mix más pesado va como documento
  // para que sí llegue en vez de tronar al enviarlo.
  AUDIO_MAX_MB_COMO_AUDIO: 16,

  // ---- Stickers (!s y !sa, con ffmpeg) ----
  // !s convierte foto/video en sticker; !sa además conserva el
  // audio original del video (stickers con sonido de WhatsApp).
  // ffmpeg es binario aparte, igual que yt-dlp: en Windows se
  // deja ffmpeg.exe en la carpeta del bot y lo encuentra solo;
  // si está en otra ruta, ponla en FFMPEG_BIN.
  FFMPEG_BIN: process.env.FFMPEG_BIN || 'ffmpeg',
  // Peso máximo de la foto/video de entrada para hacer sticker.
  STICKER_MAX_MB: Number(process.env.STICKER_MAX_MB || 25),
  // Segundos máximos del sticker animado y de su sonido (el
  // video se recorta a esto, como el editor de la app).
  STICKER_MAX_SEGUNDOS: Number(process.env.STICKER_MAX_SEGUNDOS || 10),
  // Tiempo máximo por conversión (1 min). Si tarda más, se cancela.
  STICKER_TIMEOUT_MS: Number(process.env.STICKER_TIMEOUT_MS || 60000),
  // Conversiones a la vez (ffmpeg come CPU).
  STICKER_MAX_SIMULTANEAS: Number(process.env.STICKER_MAX_SIMULTANEAS || 2),

  // ---- Health check (para UptimeRobot / monitoreo) ----
  // Si HEALTH_PORT está puesto (ej. 3000), el bot levanta un
  // servidorcito que responde "ok". Sirve para que UptimeRobot
  // te avise si el bot se muere y para que Oracle vea tráfico.
  // Si no se pone, se usa PORT (el que inyecta Render y otros
  // hosts); si tampoco hay, no se levanta nada.
  HEALTH_PORT: process.env.HEALTH_PORT
    ? Number(process.env.HEALTH_PORT)
    : (process.env.PORT ? Number(process.env.PORT) : 0),
  // ---- Respaldo automático (para hosts sin disco persistente) ----
  // El bot se manda solo un archivo con los datos a su propio chat.
  // Prendido por defecto; apágalo con RESPALDO_AUTO=false.
  RESPALDO_AUTO: process.env.RESPALDO_AUTO !== 'false',
  RESPALDO_CADA_HORAS: Number(process.env.RESPALDO_CADA_HORAS || 24),
  // El canal se anuncia en el !menu y con el comando !canal.
  CHANNEL_NAME: process.env.CHANNEL_NAME || '𝕃𝕠𝕤 ℙ𝕒𝕡𝕦𝕤',
  CHANNEL_URL: (process.env.CHANNEL_URL || 'https://whatsapp.com/channel/0029VbC1EI1Chq6HzbDros3l').trim(),
  // Foto que se manda con el menú (ruta relativa a la raíz del bot).
  // Está en la raíz del repo como menu.jpg porque el push por
  // snapshot solo acepta archivos de texto (UTF-8).
  MENU_IMAGE: process.env.MENU_IMAGE || './menu.jpg',

  // ---- Antispam: interruptor general ----
  // El antispam está PRENDIDO por default. La versión de prueba
  // 1.0.2 lo traía apagado; ya terminó el test. Para apagarlo,
  // pon ANTISPAM_ENABLED=false en tu .env.
  ANTISPAM_ENABLED: process.env.ANTISPAM_ENABLED !== 'false',

  // ---- Antispam: rate limiting por usuario ----
  // Máx. mensajes por minuto antes de advertir / mutear.
  MAX_MSG_PER_MIN: parseInt(process.env.MAX_MSG_PER_MIN || '8', 10),
  // Máx. mensajes por 10 minutos.
  MAX_MSG_PER_10MIN: parseInt(process.env.MAX_MSG_PER_10MIN || '30', 10),
  // Segundos de mute temporal cuando se pasa del límite.
  MUTE_SECONDS: parseInt(process.env.MUTE_SECONDS || '60', 10),

  // ---- Antispam: flood / mensajes repetidos ----
  // Veces que se puede repetir el mismo texto en 2 minutos antes de marcarlo.
  MAX_SAME_MSG: parseInt(process.env.MAX_SAME_MSG || '3', 10),
  // Ventana para contar repeticiones (ms).
  SAME_MSG_WINDOW_MS: 2 * 60 * 1000,

  // ---- Antispam: reenviados ----
  // Máx. mensajes reenviados por usuario por hora.
  // Esto es clave: reenviar de todo es lo que más huele a spam para WhatsApp.
  MAX_FORWARDED_PER_HOUR: parseInt(process.env.MAX_FORWARDED_PER_HOUR || '5', 10),
  // Si un mensaje reenviado llega muchas veces seguidas, se bloquea.
  MAX_FORWARDED_BURST: parseInt(process.env.MAX_FORWARDED_BURST || '3', 10),

  // ---- Antispam: links y menciones ----
  // Máx. links por mensaje.
  MAX_LINKS_PER_MSG: parseInt(process.env.MAX_LINKS_PER_MSG || '2', 10),
  // Máx. links por usuario por 10 minutos.
  MAX_LINKS_PER_10MIN: parseInt(process.env.MAX_LINKS_PER_10MIN || '5', 10),
  // Máx. menciones (@) por mensaje.
  MAX_MENTIONS_PER_MSG: parseInt(process.env.MAX_MENTIONS_PER_MSG || '3', 10),

  // Palabras típicas de spam / venta. Si un mensaje trae varias, se marca.
  // Agrégalas o quítalas a tu gusto, en minúsculas.
  SPAM_KEYWORDS: [
    'gana dinero', 'dinero fácil', 'dinero rapido', 'dinero rápido',
    'invierte', 'inversion', 'inversión', 'cripto', 'bitcoin',
    'oferta imperdible', 'solo hoy', '100% gratis', 'hazte rico',
    'trabaja desde casa', 'gana desde casa', 'promo exclusiva',
    'click aquí', 'clic aquí', 'únete ahora', 'unete ahora',
    'comprar seguidores', 'seguidores gratis'
  ],

  // Puntos de spam para marcar un mensaje (ver src/antispam.js).
  SPAM_SCORE_THRESHOLD: parseInt(process.env.SPAM_SCORE_THRESHOLD || '5', 10),

  // ---- Antispam: grupos vs privado ----
  // En grupos el antispam es más estricto (es donde más banean).
  GROUP_STRICT_MULTIPLIER: 0.7, // los límites se multiplican por 0.7 en grupos
  // Si es true, en grupos solo responden los admins / whitelist.
  GROUP_ONLY_ADMINS: process.env.GROUP_ONLY_ADMINS === 'true',
  // Si es true, el bot ignora por completo los mensajes de grupos.
  IGNORE_GROUPS: process.env.IGNORE_GROUPS === 'true',

  // ---- Economía / gacha / niveles (todo local, sin APIs) ----
  // Monedas con las que empieza cada usuario nuevo.
  START_COINS: parseInt(process.env.START_COINS || '100', 10),
  // !daily: una vez cada 24h, premio entre DAILY_MIN y DAILY_MAX.
  DAILY_COOLDOWN_MS: 24 * 60 * 60 * 1000,
  DAILY_MIN: parseInt(process.env.DAILY_MIN || '50', 10),
  DAILY_MAX: parseInt(process.env.DAILY_MAX || '150', 10),
  // !work: una vez cada 10 min, pago entre WORK_MIN y WORK_MAX.
  WORK_COOLDOWN_MS: 10 * 60 * 1000,
  WORK_MIN: parseInt(process.env.WORK_MIN || '10', 10),
  WORK_MAX: parseInt(process.env.WORK_MAX || '40', 10),
  // Apuestas (!coinflip, !slot): mínimo y máximo por jugada.
  BET_MIN: parseInt(process.env.BET_MIN || '10', 10),
  BET_MAX: parseInt(process.env.BET_MAX || '500', 10),
  // Máx. monedas que se pueden regalar de un jalón con !givecoins.
  GIVE_MAX: parseInt(process.env.GIVE_MAX || '1000', 10),
  // !rollwaifu: una tirada cada 10 min.
  ROLL_COOLDOWN_MS: 10 * 60 * 1000,
  // Avisos (!warn): al llegar a este número, se expulsa del grupo.
  WARN_LIMIT: parseInt(process.env.WARN_LIMIT || '3', 10),
  // Cooldown de !tagall por grupo (ms).
  TAGALL_COOLDOWN_MS: 60 * 1000,
  // XP que da cada mensaje que pasa el antispam (aleatorio entre los dos).
  XP_MIN: parseInt(process.env.XP_MIN || '5', 10),
  XP_MAX: parseInt(process.env.XP_MAX || '15', 10),

  // ---- Comportamiento humano ----
  // El bot NUNCA responde al instante: espera un tiempo aleatorio.
  // Esto es lo que más ayuda a no parecer robot.
  MIN_REPLY_DELAY_MS: parseInt(process.env.MIN_REPLY_DELAY_MS || '800', 10),
  MAX_REPLY_DELAY_MS: parseInt(process.env.MAX_REPLY_DELAY_MS || '2500', 10),
  // Muestra "escribiendo..." antes de responder (como humano).
  SHOW_TYPING: process.env.SHOW_TYPING !== 'false',

  // ---- Sesión ----
  AUTH_DIR: process.env.AUTH_DIR || './auth_info',
  // ---- Login: QR o código de emparejamiento ----
  // Por default se entra con CÓDIGO (sin QR): al no haber sesión
  // se pide un código de 8 caracteres para meterlo en WhatsApp >
  // Dispositivos vinculados > Vincular con número de teléfono.
  // Para volver al QR, pon USE_PAIRING_CODE=false en tu .env.
  USE_PAIRING_CODE: process.env.USE_PAIRING_CODE !== 'false' && process.env.PAIRING_CODE !== 'false',
  // Número al que va el código. Si está vacío, usa OWNER_NUMBER.
  PAIRING_PHONE: (process.env.PAIRING_PHONE || '').trim(),
  // ---- Freno anti-rate-limit de vinculación ----
  // WhatsApp limita cuántos códigos se piden en poco rato y responde
  // "rate-overlimit"; pedir más dentro del castigo lo perpetúa. Tras
  // un rate-overlimit el bot espera PAIRING_RATE_LIMIT_BASE_MS
  // (30 min) antes de volver a pedir, duplicando en cada castigo
  // seguido hasta PAIRING_RATE_LIMIT_MAX_MS (4 h). Sin sesión
  // vinculada, cada reconexión pide otro código, así que también se
  // espacia: PAIRING_RETRY_BASE_MS (5 min) duplicando hasta
  // PAIRING_RETRY_MAX_MS (1 h), sin salir del proceso. El castigo se
  // anota en PAIRING_RATE_LIMIT_FILE para que un relanzamiento en la
  // misma instancia no lo reinicie a cero.
  PAIRING_RATE_LIMIT_BASE_MS: parseInt(process.env.PAIRING_RATE_LIMIT_BASE_MS || String(30 * 60 * 1000), 10),
  PAIRING_RATE_LIMIT_MAX_MS: parseInt(process.env.PAIRING_RATE_LIMIT_MAX_MS || String(4 * 60 * 60 * 1000), 10),
  PAIRING_RETRY_BASE_MS: parseInt(process.env.PAIRING_RETRY_BASE_MS || String(5 * 60 * 1000), 10),
  PAIRING_RETRY_MAX_MS: parseInt(process.env.PAIRING_RETRY_MAX_MS || String(60 * 60 * 1000), 10),
  PAIRING_RATE_LIMIT_FILE: (process.env.PAIRING_RATE_LIMIT_FILE || '').trim(),
  // Tiempo base entre reintentos de reconexión (ms). Se duplica en
  // cada intento (exponential backoff) hasta RECONNECT_MAX_MS.
  RECONNECT_DELAY_MS: parseInt(process.env.RECONNECT_DELAY_MS || '5000', 10),
  RECONNECT_BASE_MS: parseInt(process.env.RECONNECT_BASE_MS || process.env.RECONNECT_DELAY_MS || '5000', 10),
  // Tope del backoff: nunca esperar más de 5 min entre reintentos.
  RECONNECT_MAX_MS: parseInt(process.env.RECONNECT_MAX_MS || '300000', 10),
  // Máx. reintentos seguidos antes de rendirse y pedir reinicio manual.
  // Se resetea a 0 cada vez que la conexión abre bien.
  RECONNECT_MAX_ATTEMPTS: parseInt(process.env.RECONNECT_MAX_ATTEMPTS || '10', 10),

  // ---- Rendimiento: caché de metadatos de grupo ----
  // Cuánto dura en caché el resultado de groupMetadata() (ms).
  GROUP_META_TTL_MS: parseInt(process.env.GROUP_META_TTL_MS || '45000', 10),
  // Máx. grupos en esa caché.
  GROUP_META_CACHE_MAX: parseInt(process.env.GROUP_META_CACHE_MAX || '100', 10),

  // ---- Antispam: memoria ----
  // Máx. usuarios distintos guardados en memoria.
  ANTISPAM_MAX_USERS: parseInt(process.env.ANTISPAM_MAX_USERS || '500', 10),
  // Tiempo sin actividad tras el cual se olvida a un usuario (ms).
  ANTISPAM_USER_TTL_MS: parseInt(process.env.ANTISPAM_USER_TTL_MS || String(30 * 60 * 1000), 10),
  // Tiempo sin infracciones tras el cual los warns se resetean (ms).
  ANTISPAM_WARN_DECAY_MS: parseInt(process.env.ANTISPAM_WARN_DECAY_MS || String(60 * 60 * 1000), 10),
};
