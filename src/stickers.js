// ============================================
// src/stickers.js — Stickers con ffmpeg (!s y !sa)
//
// !s convierte una foto o video en sticker de WhatsApp
// (WebP 512x512; si es video, animado). !sa hace lo mismo
// con un video pero conservando su audio original: WhatsApp
// estrenó los stickers con sonido en dic 2026 (despliegue
// gradual) y Baileys 7.2.3 ya los manda nativos pasando
// `sound` junto al sticker (Ogg Opus o M4A, máx 1 MB/30 s).
//
// Cómo funciona:
// - ffmpeg es el que convierte (binario aparte, igual que
//   yt-dlp: cero dependencias de npm). En Windows basta con
//   dejar ffmpeg.exe en la carpeta del bot; en Linux/Oracle
//   se instala con el gestor de paquetes. Si no está, el
//   comando responde claro en vez de tronar.
// - La media se baja a memoria (downloadMediaMessage en
//   commands.js), se escribe a una carpeta temporal y se
//   convierte ahí. La carpeta usa el mismo prefijo que las
//   descargas (pochetinxd-dl-*) para reusar borrarDescarga()
//   y la limpieza de huérfanas de descargas.js: index.js
//   borra todo después de mandar el sticker.
// - El sticker tiene que pesar menos de 1 MB para que
//   WhatsApp lo acepte bien: si la primera conversión se
//   pasa, se reintenta con menor calidad (y menos fps en
//   video) antes de rendirse.
// - El video se recorta a STICKER_MAX_SEGUNDOS (10 s por
//   default, como el editor de la app) y el audio igual.
// ============================================

'use strict';
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const config = require('../config');

const RAIZ = path.resolve(__dirname, '..');
// Mismo prefijo que descargas.js a propósito (ver nota arriba).
const PREFIJO_TMP = 'pochetinxd-dl-';
// WhatsApp acepta stickers de hasta ~1 MB; el sonido igual
// (Baileys rechaza sound de más de 1 MB o 30 s antes de subir).
const MAX_STICKER_BYTES = 1024 * 1024;
const MAX_SONIDO_BYTES = 1024 * 1024;

const num = (v, def) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : def;
};

// Igual que binYtDlp() en descargas.js: config > env > 'ffmpeg'.
// Una ruta con carpetas se resuelve contra la raíz del bot; un
// nombre suelto se busca en la raíz (ffmpeg/ffmpeg.exe), luego
// en bin/ (ahí lo baja el build de Render) y si no, en el PATH.
// Así jala aunque en el host falte la variable FFMPEG_BIN. Si la
// ruta configurada no existe pero el binario sí está en bin/ o
// en la raíz, se usa ese.
function binFfmpeg() {
  const bin = String(config.FFMPEG_BIN || process.env.FFMPEG_BIN || 'ffmpeg')
    .trim().replace(/^["']|["']$/g, '');
  const nombre = path.basename(bin);
  const candidatos = [
    path.join(RAIZ, nombre), path.join(RAIZ, nombre + '.exe'),
    path.join(RAIZ, 'bin', nombre), path.join(RAIZ, 'bin', nombre + '.exe'),
  ];
  if (/[\\/]/.test(bin)) {
    const configurado = path.isAbsolute(bin) ? bin : path.resolve(RAIZ, bin);
    try { if (fs.statSync(configurado).isFile()) return configurado; } catch { /* sigue */ }
    for (const candidato of candidatos) {
      try { if (fs.statSync(candidato).isFile()) return candidato; } catch { /* sigue */ }
    }
    return configurado;
  }
  for (const candidato of candidatos) {
    try { if (fs.statSync(candidato).isFile()) return candidato; } catch { /* sigue */ }
  }
  return bin;
}

// Corre ffmpeg y devuelve { stdout, stderr }. Rechaza si tarda
// más de timeoutMs o si ffmpeg falla (con stdout/stderr pegados
// al error para traducirlo después).
function correrFfmpeg(args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(
      binFfmpeg(), args,
      { timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 10 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) { err.stdout = stdout; err.stderr = stderr; reject(err); return; }
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      },
    );
  });
}

// Versión de ffmpeg si responde ("ffmpeg version 8.1.2 ..."),
// null si no está o no ejecuta. Se usa al arrancar (index.js).
async function versionFfmpeg(timeoutMs = 10000, ejecutor) {
  try {
    const salida = await (ejecutor || correrFfmpeg)(['-version'], timeoutMs);
    const primera = String(salida.stdout || salida.stderr || '').split(/\r?\n/)[0].trim();
    return primera || null;
  } catch { return null; }
}

// Cuántas conversiones pueden correr a la vez (ffmpeg come CPU;
// con 2 sobra y no se satura el equipo si varios piden sticker).
let conversionesActivas = 0;
function maxSimultaneas() { return num(config.STICKER_MAX_SIMULTANEAS, 2); }
function hayCupoSticker() { return conversionesActivas < maxSimultaneas(); }

// Mensajes claros para el chat. El detalle crudo SOLO va a la
// consola: el stderr de ffmpeg trae rutas locales y eso no se
// le muestra a cualquiera que use !s.
function traducirError(err, { timeoutMs } = {}) {
  const codigo = err && err.code;
  if (codigo === 'ENOENT' || codigo === 'EACCES') {
    console.error(`[STICKER] No pude ejecutar ffmpeg (${binFfmpeg()}): ${err.message}`);
    return 'Falta ffmpeg en el equipo del bot, we. Avísale al dueño: en Windows se deja ffmpeg.exe en la carpeta del bot y en Linux se instala con el gestor de paquetes.';
  }
  if (err && (err.killed || err.signal)) {
    return `La conversión tardó más de ${Math.round((timeoutMs || 60000) / 1000)} s y la cancelé, we. Prueba con un video más corto o liviano.`;
  }
  const crudo = `${(err && err.stderr) || ''}\n${(err && err.stdout) || ''}\n${(err && err.message) || ''}`;
  console.error(`[STICKER] ffmpeg falló: ${crudo.trim().split('\n').slice(-3).join(' | ').slice(0, 400)}`);
  const t = crudo.toLowerCase();
  // Sin pista de audio: el -map 0:a:0 no encuentra qué mapear
  // (el texto exacto cambia según la versión de ffmpeg).
  if (/matches no streams|stream map .* no streams|0:a:0|does not contain any stream|no audio/.test(t)) {
    return 'Ese video no tiene pista de audio, we. Para sticker con sonido (!sa) pásame un video que sí suene; sin sonido es con !s.';
  }
  if (/invalid data|moov atom not found|unknown format|unsupported codec|decoder .* not found|invalid argument/.test(t)) {
    return 'Esa foto o video no se pudo leer (formato raro o archivo dañado), we. Prueba con otro.';
  }
  if (/no space left/.test(t)) {
    return 'El equipo del bot se quedó sin espacio en disco, we. Avísale al dueño.';
  }
  return 'No pude convertir eso a sticker, we. Prueba con otra foto o video.';
}

// Desenvuelve mensajes temporales / ver una vez, igual que
// antispam.js, para que la media citada se vea igual venga
// envuelta o no. (Copia chica a propósito: este módulo no
// depende del antispam.)
function desenvolver(m) {
  let actual = m || {};
  for (let i = 0; i < 4; i++) {
    const interno =
      actual.ephemeralMessage?.message ||
      actual.viewOnceMessage?.message ||
      actual.viewOnceMessageV2?.message ||
      actual.documentWithCaptionMessage?.message;
    if (!interno) break;
    actual = interno;
  }
  return actual;
}

const EXT_POR_MIME = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/3gpp': '3gp', 'video/quicktime': 'mov', 'video/webm': 'webm',
  'video/x-matroska': 'mkv',
};

function extensionDe(mimetype, tipo) {
  const mime = String(mimetype || '').split(';')[0].trim().toLowerCase();
  return EXT_POR_MIME[mime] || (tipo === 'video' ? 'mp4' : 'jpg');
}

// Qué media trae un objeto message de Baileys (ya desenvuelto).
// Devuelve { tipo, datos } con tipo imagen|video|audio|sticker,
// o null si no trae media convertible. Un documento cuenta como
// foto/video si su mimetype lo dice (WhatsApp a veces manda las
// fotos como archivo).
function mediaDeContenido(m) {
  if (!m || typeof m !== 'object') return null;
  if (m.imageMessage) return { tipo: 'imagen', datos: m.imageMessage };
  if (m.videoMessage) return { tipo: 'video', datos: m.videoMessage };
  if (m.audioMessage) return { tipo: 'audio', datos: m.audioMessage };
  if (m.stickerMessage) return { tipo: 'sticker', datos: m.stickerMessage };
  const doc = m.documentMessage;
  if (doc) {
    const mime = String(doc.mimetype || '').toLowerCase();
    if (mime.startsWith('image/')) return { tipo: 'imagen', datos: doc };
    if (mime.startsWith('video/')) return { tipo: 'video', datos: doc };
  }
  return null;
}

// Busca la media para !s/!sa en el mensaje del comando: primero
// la del propio mensaje (foto/video con !s de caption) y si no,
// la del mensaje citado (responder una foto/video con !s).
// Devuelve { tipo, datos, citado, mensaje } donde `mensaje` es
// el objeto listo para sock.downloadMediaMessage(), o null.
function mediaDeMensaje(msg, jid) {
  const m = desenvolver(msg?.message);
  const propia = mediaDeContenido(m);
  if (propia) return { ...propia, citado: false, mensaje: msg };
  const contextos = [
    m.extendedTextMessage?.contextInfo,
    m.imageMessage?.contextInfo,
    m.videoMessage?.contextInfo,
    m.documentMessage?.contextInfo,
    m.audioMessage?.contextInfo,
    m.stickerMessage?.contextInfo,
  ];
  for (const ctx of contextos) {
    if (!ctx?.quotedMessage || !ctx?.stanzaId) continue;
    const citadoMsg = desenvolver(ctx.quotedMessage);
    const media = mediaDeContenido(citadoMsg);
    if (!media) return null;
    // Para bajar la media citada hay que reconstruir su llave:
    // stanzaId + quién la mandó (participant, solo en grupos).
    const key = { remoteJid: jid, id: ctx.stanzaId };
    if (ctx.participant) key.participant = ctx.participant;
    return { ...media, citado: true, mensaje: { key, message: citadoMsg } };
  }
  return null;
}

// Validación antes de bajar/convertir. Devuelve el texto de
// error para el chat, o null si la media sirve. El tamaño aquí
// es el declarado por quien mandó el mensaje (fileLength): se
// puede mentir, así que convertirSticker revisa el real.
function validarMedia(media, { conSonido = false, maxMB } = {}) {
  const tope = num(maxMB, num(config.STICKER_MAX_MB, 25));
  if (!media) return null; // el uso lo explica commands.js
  if (media.tipo === 'sticker') return 'Eso ya es un sticker, we. 😄 Pásame una foto o video y te lo convierto.';
  if (media.tipo === 'audio') {
    return conSonido
      ? 'Para sticker con sonido necesito un video que suene, we, no un audio suelto. Responde un video con !sa.'
      : 'Eso es un audio, we. Para sticker pásame una foto o un video con !s.';
  }
  if (conSonido && media.tipo !== 'video') {
    return 'El sticker con sonido (!sa) solo sale de un video, we, porque el sonido es el audio original del video. Para foto usa !s.';
  }
  const declarado = Number(media.datos?.fileLength || 0);
  if (declarado > tope * 1024 * 1024) {
    return `Esa ${media.tipo === 'video' ? 'video' : 'foto'} pesa más del máximo para sticker (${tope} MB), we. Mándame una más liviana.`;
  }
  return null;
}

// Filtro común: caber en 512x512 sin deformar y rellenar con
// transparencia hasta el cuadrado (así no se estira la cara).
const FILTRO_512 = 'scale=512:512:force_original_aspect_ratio=decrease,'
  + 'pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba';

function argsFotoSticker(entrada, salida, calidad = 80) {
  return [
    '-y', '-v', 'error',
    '-i', entrada,
    '-frames:v', '1',
    '-vf', FILTRO_512,
    '-c:v', 'libwebp', '-lossless', '0', '-q:v', String(calidad),
    '-preset', 'picture',
    salida,
  ];
}

function argsVideoSticker(entrada, salida, { segundos = 10, fps = 15, calidad = 70 } = {}) {
  return [
    '-y', '-v', 'error',
    '-t', String(segundos),
    '-i', entrada,
    '-an',
    '-vf', `fps=${fps},${FILTRO_512}`,
    '-c:v', 'libwebp', '-lossless', '0', '-q:v', String(calidad),
    '-loop', '0',
    salida,
  ];
}

function argsAudioSticker(entrada, salida, { segundos = 10, bitrateKbps = 64 } = {}) {
  return [
    '-y', '-v', 'error',
    '-t', String(segundos),
    '-i', entrada,
    // Solo la primera pista de audio: si el video no trae, ffmpeg
    // falla aquí y traducirError lo dice claro. -vn evita que una
    // portada incrustada se cuele como stream de video en el .ogg.
    '-map', '0:a:0', '-vn',
    '-ac', '1', '-ar', '48000',
    '-c:a', 'libopus', '-b:a', `${bitrateKbps}k`,
    '-avoid_negative_ts', 'make_zero',
    salida,
  ];
}

/**
 * Convierte el buffer de una foto o video a sticker WebP.
 * Con `conSonido` (solo video) además extrae su audio a Ogg
 * Opus para mandarlo como `sound` del sticker.
 * Devuelve { ruta, rutaSonido, animado, tamanoKB, sonidoKB }:
 * las rutas son temporales (carpeta pochetinxd-dl-*) y quien
 * las recibe debe borrarlas con borrarDescarga(ruta) de
 * descargas.js después de mandar el sticker (index.js ya lo
 * hace). Lanza Error con mensaje listo para el chat si la
 * media no sirve, si no hay cupo, si falta ffmpeg o si la
 * conversión falla. `opciones.ejecutor` es solo para pruebas.
 */
async function convertirSticker({ buffer, tipo, mimetype, conSonido = false } = {}, opciones = {}) {
  const maxMB = num(opciones.maxMB, num(config.STICKER_MAX_MB, 25));
  const maxSegundos = num(opciones.maxSegundos, num(config.STICKER_MAX_SEGUNDOS, 10));
  const timeoutMs = num(opciones.timeoutMs, num(config.STICKER_TIMEOUT_MS, 60000));
  const ejecutar = opciones.ejecutor || correrFfmpeg;

  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error('La foto o video llegó vacío, we. Mándalo de nuevo.');
  if (buffer.length > maxMB * 1024 * 1024) {
    throw new Error(`Eso pesa ${(buffer.length / (1024 * 1024)).toFixed(1)} MB y el máximo para sticker es ${maxMB} MB, we.`);
  }
  if (tipo !== 'imagen' && tipo !== 'video') throw new Error('Para sticker pásame una foto o un video, we.');
  if (conSonido && tipo !== 'video') {
    throw new Error('El sticker con sonido (!sa) solo sale de un video, we, porque el sonido es el audio original del video. Para foto usa !s.');
  }
  if (!hayCupoSticker()) throw new Error('Ya estoy haciendo otros stickers, we. Espérame tantito y vuelve a intentar.');

  conversionesActivas++;
  let dirTmp = null;
  try {
    dirTmp = fs.mkdtempSync(path.join(os.tmpdir(), PREFIJO_TMP));
    const entrada = path.join(dirTmp, `entrada.${extensionDe(mimetype, tipo)}`);
    fs.writeFileSync(entrada, buffer);
    const salida = path.join(dirTmp, 'sticker.webp');

    // Intentos de calidad: si el sticker se pasa de 1 MB se
    // reintenta más liviano antes de rendirse.
    const intentos = tipo === 'imagen'
      ? [{ calidad: 80 }, { calidad: 50 }, { calidad: 30 }]
      : [
        { calidad: 70, fps: 15 },
        { calidad: 50, fps: 12 },
        { calidad: 35, fps: 10 },
      ];
    let bytes = 0;
    for (const intento of intentos) {
      const args = tipo === 'imagen'
        ? argsFotoSticker(entrada, salida, intento.calidad)
        : argsVideoSticker(entrada, salida, { segundos: maxSegundos, ...intento });
      try { await ejecutar(args, timeoutMs); }
      catch (err) { throw new Error(traducirError(err, { timeoutMs })); }
      bytes = fs.existsSync(salida) ? fs.statSync(salida).size : 0;
      if (bytes > 0 && bytes <= MAX_STICKER_BYTES) break;
    }
    if (!bytes) throw new Error('La conversión salió vacía, we. Prueba con otra foto o video.');
    if (bytes > MAX_STICKER_BYTES) {
      throw new Error('Ni bajándole la calidad cupo en 1 MB, we. Prueba con un video más corto o una foto más simple.');
    }

    let rutaSonido = null;
    let sonidoKB = 0;
    if (conSonido) {
      rutaSonido = path.join(dirTmp, 'sonido.ogg');
      try {
        await ejecutar(argsAudioSticker(entrada, rutaSonido, { segundos: maxSegundos }), timeoutMs);
      } catch (err) { throw new Error(traducirError(err, { timeoutMs })); }
      const bytesSonido = fs.existsSync(rutaSonido) ? fs.statSync(rutaSonido).size : 0;
      if (!bytesSonido) throw new Error('No pude sacar el audio de ese video, we. Prueba con otro o usa !s sin sonido.');
      if (bytesSonido > MAX_SONIDO_BYTES) throw new Error('El audio de ese video pesa demasiado para sticker con sonido, we. Prueba con uno más corto.');
      sonidoKB = Math.round(bytesSonido / 1024);
    }

    // La entrada ya no se necesita; se borra para no dejar el
    // original rondando en el temporal hasta que index.js limpie.
    try { fs.rmSync(entrada, { force: true }); } catch { /* mejor esfuerzo */ }

    return {
      ruta: salida,
      rutaSonido,
      animado: tipo === 'video',
      tamanoKB: Math.round(bytes / 1024),
      sonidoKB,
    };
  } catch (err) {
    // Limpieza: no dejar basura si falló a la mitad.
    if (dirTmp) { try { fs.rmSync(dirTmp, { recursive: true, force: true }); } catch { /* mejor esfuerzo */ } }
    throw err;
  } finally {
    conversionesActivas--;
  }
}

module.exports = {
  binFfmpeg, versionFfmpeg, hayCupoSticker,
  mediaDeMensaje, validarMedia, extensionDe,
  argsFotoSticker, argsVideoSticker, argsAudioSticker,
  traducirError, convertirSticker,
  MAX_STICKER_BYTES, MAX_SONIDO_BYTES,
};
