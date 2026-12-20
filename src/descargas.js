// ============================================
// src/descargas.js — Descarga de videos con yt-dlp
//
// !dl <link> baja el video de TikTok, YouTube, Instagram
// o Facebook y el bot lo manda al chat.
//
// Cómo funciona:
// - yt-dlp es el que descarga (binario aparte, no es una API
//   ni librería de Node: hay que instalarlo en el servidor,
//   ver scripts/instalar-oracle.sh y docs/ORACLE.md). En
//   Windows basta con dejar yt-dlp.exe en la carpeta del bot:
//   el bot lo encuentra solo sin tocar el PATH.
// - Se baja un solo archivo, máximo 720p, sin playlist.
// - El archivo vive en una carpeta temporal y SE BORRA
//   después de mandarlo (index.js lo borra tras el envío).
//   Si se guardara, el disco se llena en semanas.
// - WhatsApp solo acepta ~16 MB como video directo (y solo
//   mp4): si pesa más o viene en otro formato, se manda
//   como documento (hasta 100 MB por default).
//
// Ojo: TikTok, Instagram y Facebook a veces bloquean las
// descargas desde IPs de centro de datos o piden login. Si
// eso pasa, se puede poner un archivo de cookies (formato
// Netscape) en COOKIES_FILE y yt-dlp lo usa. YouTube
// normalmente jala sin cookies. Desde IP de centro de datos
// (Oracle) YouTube bloquea seguido: el bot ahora dice por
// qué falló en vez de colgarse o soltar un error críptico.
// ============================================

'use strict';
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const config = require('../config');

const RAIZ = path.resolve(__dirname, '..');
const PREFIJO_TMP = 'pochetinxd-dl-';
const EXT_INCOMPLETAS = new Set(['.part', '.ytdl', '.temp', '.tmp']);
const MIME_POR_EXT = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime',
  webm: 'video/webm', mkv: 'video/x-matroska', '3gp': 'video/3gpp',
  // Imágenes (pins de Pinterest sin video): el mimetype sale de
  // la extensión real del archivo bajado.
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  webp: 'image/webp', gif: 'image/gif',
};

const PLATAFORMAS = [
  { id: 'youtube', nombre: 'YouTube', dominios: ['youtube.com', 'youtu.be'] },
  { id: 'tiktok', nombre: 'TikTok', dominios: ['tiktok.com'] },
  { id: 'instagram', nombre: 'Instagram', dominios: ['instagram.com'] },
  { id: 'facebook', nombre: 'Facebook', dominios: ['facebook.com', 'fb.watch'] },
  // Pinterest tiene un TLD por país (pinterest.com, .es, .com.mx,
  // .ca, ...): por eso va con patrón y no con lista de dominios.
  // pin.it es su acortador de links.
  { id: 'pinterest', nombre: 'Pinterest', dominios: ['pin.it'], patron: /^(?:[a-z0-9-]+\.)?pinterest\.[a-z]{2,}(?:\.[a-z]{2,})?$/ },
];

const num = (v, def) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : def;
};

// Acepta "tiktok.com/..." sin esquema, quita <> y rechaza espacios/largos.
function normalizarUrl(texto) {
  if (typeof texto !== 'string') return null;
  let t = texto.trim().replace(/^<+|>+$/g, '');
  if (!t || t.length > 2048 || /\s/.test(t)) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = 'https://' + t;
  return t;
}

// Devuelve el host en minúsculas si es un http(s) sin usuario:clave,
// o null si no es un link web válido (así "--exec=..." o "file://" no pasan).
function hostDe(url) {
  const normal = normalizarUrl(url);
  if (!normal) return null;
  try {
    const u = new URL(normal);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    return u.hostname.toLowerCase().replace(/\.$/, '');
  } catch { return null; }
}

// ¿Es una búsqueda (texto libre) o un link? Un link trae esquema
// (https://...), empieza con www. o tiene forma de dominio
// (algo.com/...). Un texto con espacios nunca es un link.
function esBusqueda(texto) {
  if (typeof texto !== 'string') return false;
  const t = texto.trim();
  if (!t) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return false;
  if (/^www\./i.test(t)) return false;
  if (/^[^\s]+\.[a-z]{2,}(\/|$)/i.test(t)) return false;
  return true;
}

function detectarPlataforma(url) {
  const host = hostDe(url);
  if (!host) return null;
  for (const p of PLATAFORMAS) {
    if (p.dominios.some((d) => host === d || host.endsWith('.' + d))) return p;
    if (p.patron && p.patron.test(host)) return p;
  }
  return null;
}

// ¿Es un link válido de una plataforma soportada?
function esUrlVideo(url) { return detectarPlataforma(url) !== null; }


// ---- Fetch seguro para imágenes/JSON (hosts, timeout, tamaño) ----
// Las URLs de imágenes vienen de respuestas externas (nekos.best,
// Pinterest, JSON de clasificados): sin validar el host, una
// respuesta alterada o una redirección podría apuntar a localhost
// o a la red interna (SSRF) y el bot bajaría eso. Solo se aceptan
// los hosts de donde de verdad salen las imágenes.
const HOSTS_IMAGEN = ['nekos.best', 'pinimg.com'];

function hostPermitido(url, lista = HOSTS_IMAGEN) {
  const host = hostDe(url);
  if (!host) return false;
  return lista.some((d) => host === d || host.endsWith('.' + d));
}

// fetch con timeout: sin esto, un servidor que no responde deja el
// comando colgado para siempre. AbortSignal.timeout existe en
// Node >= 17.3 (el bot pide >= 20).
function fetchConTimeout(fetchImpl, url, opciones = {}, timeoutMs = 15000) {
  return fetchImpl(url, { ...opciones, signal: AbortSignal.timeout(timeoutMs) });
}

// Lee el cuerpo sin pasarse de maxBytes: revisa content-length y,
// si hay stream, corta en cuanto se pasa (antes se cargaba TODO a
// memoria con arrayBuffer() y recién después se revisaba el peso,
// así que un archivo gigante tumbaba el proceso por RAM).
async function leerBufferConLimite(res, maxBytes) {
  const declarado = res && res.headers && typeof res.headers.get === 'function'
    ? Number(res.headers.get('content-length')) : NaN;
  if (Number.isFinite(declarado) && declarado > maxBytes) {
    throw new Error('El archivo pesa más del máximo permitido, we.');
  }
  if (res.body && typeof res.body.getReader === 'function') {
    const lector = res.body.getReader();
    const trozos = [];
    let total = 0;
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        try { await lector.cancel(); } catch { /* ya cerrado */ }
        throw new Error('El archivo pesa más del máximo permitido, we.');
      }
      trozos.push(value);
    }
    return Buffer.concat(trozos);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error('El archivo pesa más del máximo permitido, we.');
  return buf;
}

// JSON con límite de tamaño (misma idea que leerBufferConLimite).
// Con fetch real se lee el stream; el res.json() queda como
// respaldo para respuestas sin cuerpo legible (pruebas).
async function leerJsonConLimite(res, maxBytes) {
  if (res.body && typeof res.body.getReader === 'function') {
    const buf = await leerBufferConLimite(res, maxBytes);
    return JSON.parse(buf.toString('utf8'));
  }
  const declarado = res.headers && typeof res.headers.get === 'function'
    ? Number(res.headers.get('content-length')) : NaN;
  if (Number.isFinite(declarado) && declarado > maxBytes) {
    throw new Error('La respuesta pesa más del máximo permitido, we.');
  }
  return res.json();
}

// Baja una imagen validando el host ANTES de pedirla y también el
// host final tras redirecciones (res.url): validar solo la URL
// inicial no sirve si el servidor redirige a otro lado.
async function bajarImagenSegura(fetchImpl, url, { hosts = HOSTS_IMAGEN, maxBytes, timeoutMs = 15000 } = {}) {
  if (!hostPermitido(url, hosts)) throw new Error('la imagen viene de un host no permitido');
  const res = await fetchConTimeout(fetchImpl, url, {}, timeoutMs);
  if (!res || !res.ok) throw new Error('no se pudo bajar la imagen');
  if (typeof res.url === 'string' && res.url && !hostPermitido(res.url, hosts)) {
    try { if (res.body && res.body.cancel) await res.body.cancel(); } catch { /* sin cuerpo */ }
    throw new Error('la imagen viene de un host no permitido');
  }
  return leerBufferConLimite(res, maxBytes);
}

// Mimetypes de audio para !play. !play no convierte el audio
// (ffmpeg solo se usa para stickers): se baja el stream tal cual viene (m4a en YouTube casi
// siempre), así que el mimetype sale de la extensión real.
function mimeAudioPorExtension(ruta) {
  const ext = (path.extname(ruta || '').slice(1) || 'm4a').toLowerCase();
  return {
    m4a: 'audio/mp4', mp4: 'audio/mp4', m4v: 'audio/mp4',
    mp3: 'audio/mpeg', webm: 'audio/webm', aac: 'audio/aac',
    opus: 'audio/ogg', ogg: 'audio/ogg', wav: 'audio/wav',
    flac: 'audio/flac',
  }[ext] || 'audio/mp4';
}

function mimePorExtension(ruta) {
  const ext = path.extname(String(ruta || '')).slice(1).toLowerCase();
  return MIME_POR_EXT[ext] || 'application/octet-stream';
}

// Cuántas descargas pueden correr a la vez (para no saturar
// RAM/disco si varios piden videos al mismo tiempo).
let descargasActivas = 0;
function maxSimultaneas() { return num(config.DESCARGA_MAX_SIMULTANEAS, 2); }

function hayCupoDescarga() { return descargasActivas < maxSimultaneas(); }

// Orden: config > env > 'yt-dlp'. Una ruta con carpetas se resuelve contra la
// raíz del bot (no contra el cwd). Un nombre suelto se busca en la raíz del
// bot (yt-dlp / yt-dlp.exe), luego en bin/ (ahí lo baja el build de Render,
// scripts/instalar-render.sh) y si no, en el PATH. Así jala aunque en el
// host falte la variable YT_DLP_BIN. Si la ruta configurada no existe pero
// el binario sí está en bin/ o en la raíz, se usa ese.
function binYtDlp() {
  const bin = String(config.YT_DLP_BIN || process.env.YT_DLP_BIN || 'yt-dlp')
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

// yt-dlp_linux es un binario PyInstaller "onefile": al correr se
// extrae a un temporal (TMPDIR o /tmp) y ejecuta desde ahí. En
// algunos hosts (runtime de Render) ese temporal puede ser noexec
// o no escribible aunque en el build sí jaló, y yt-dlp muere al
// arrancar. ffmpeg estático no se extrae y por eso sí responde.
// Arreglo: darle a yt-dlp un TMPDIR dentro del proyecto, que es
// escribible y ejecutable como el resto del bot. Si el usuario ya
// puso TMPDIR en el entorno, se respeta tal cual.
const DIR_TMP_YTDLP = path.join(RAIZ, 'tmp-yt-dlp');
function envYtDlp() {
  if (process.env.TMPDIR) return process.env;
  try { fs.mkdirSync(DIR_TMP_YTDLP, { recursive: true }); } catch { /* mejor esfuerzo */ }
  return { ...process.env, TMPDIR: DIR_TMP_YTDLP };
}

// Corre yt-dlp y devuelve { stdout, stderr }. Rechaza si tarda más
// de timeoutMs o si yt-dlp falla (con stdout/stderr pegados al error
// para traducirlo después).
function correrYtDlp(args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(
      binYtDlp(), args,
      { timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 10 * 1024 * 1024, windowsHide: true, env: envYtDlp() },
      (err, stdout, stderr) => {
        if (err) { err.stdout = stdout; err.stderr = stderr; reject(err); return; }
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      },
    );
  });
}

// Texto real de un error de yt-dlp para clasificarlo. OJO: el
// err.message de execFile incluye la línea completa del comando
// ("Command failed: yt-dlp ... --max-filesize 60M ..."), así que
// buscar 'max-filesize' ahí marca CUALQUIER fallo (anti-bot de
// YouTube incluido) como "muy pesado". Solo stderr/stdout dicen
// qué pasó de verdad; si no hay, se usa el mensaje sin su primera
// línea (la del comando).
function textoErrorYtDlp(err) {
  const salida = `${(err && err.stderr) || ''}\n${(err && err.stdout) || ''}`.trim();
  if (salida) return salida;
  const mensaje = String((err && err.message) || err || '');
  return mensaje.split('\n').slice(1).join('\n').trim();
}

// yt-dlp actual necesita un runtime JS para los retos de YouTube
// y solo usa Deno por default: teniendo Node >=22 (Docker trae
// 24) hay que habilitarlo explícito. Con Node <22 no se pasa la
// opción (runtime no soportado / yt-dlp viejo en PC Windows):
// se sigue como antes en vez de romper la descarga.
function argsJsRuntime() {
  const mayor = Number(String(process.versions.node || '').split('.')[0]);
  return mayor >= 22 ? ['--js-runtimes', `node:${process.execPath}`] : [];
}

// Versión de yt-dlp si responde, null si no está o no ejecuta.
// Se usa al arrancar para avisar en consola (index.js). El error
// NO se traga: se loguea con código, mensaje y stderr recortado,
// porque "no responde" sin detalle no deja diagnosticar el host.
// Timeout largo a propósito (60 s): en hosts free con CPU
// compartido (Render) el arranque en frío de yt-dlp —zipapp de
// Python o binario PyInstaller que se extrae— puede pasar de
// 10 s, y el chequeo lo mataba dando un falso "no responde"
// (sin código ni stderr, solo "Command failed") aunque las
// descargas reales, con 180 s, sí tuvieran tiempo de jalar.
// Si lo mata el timeout, el log lo dice con señal y segundos.
async function versionYtDlp(timeoutMs = 60000) {
  const inicio = Date.now();
  try { return (await correrYtDlp(['--version'], timeoutMs)).stdout.trim() || null; }
  catch (err) {
    const stderr = String((err && err.stderr) || '').trim().split('\n').slice(-3).join(' | ').slice(0, 400);
    const segundos = ((Date.now() - inicio) / 1000).toFixed(1);
    const matado = err && (err.killed || err.signal)
      ? ` | no terminó en ${segundos} s (señal ${err.signal || 'SIGKILL'}; ¿timeout del chequeo u OOM del host?)`
      : '';
    console.error(`[DL] yt-dlp no respondió (${binYtDlp()}): ${err && err.code ? `[${err.code}] ` : ''}${(err && err.message) || err}${stderr ? ` | stderr: ${stderr}` : ''}${matado}`);
    return null;
  }
}

// Mensajes claros para el chat. El detalle crudo SOLO va a la consola:
// el stderr de yt-dlp puede traer rutas locales y detalles de cookies,
// y eso no se le muestra a cualquiera que use !dl.
function traducirError(err, { timeoutMs, maxMB, esAudio }) {
  const codigo = err && err.code;
  if (codigo === 'ENOENT' || codigo === 'EACCES') {
    console.error(`[DL] No pude ejecutar yt-dlp (${binYtDlp()}): [${codigo}] ${err.message}`);
    return 'El descargador (yt-dlp) no está instalado o no se puede ejecutar en este equipo. Avísale al dueño del bot.';
  }
  if (err && (err.killed || err.signal)) {
    return `Se tardó más de ${Math.round(timeoutMs / 1000)} s y lo cancelé. Puede que la plataforma esté bloqueando al bot; prueba más tarde o con otro link.`;
  }
  const crudo = textoErrorYtDlp(err);
  console.error(`[DL] yt-dlp falló: ${crudo.trim().split('\n').slice(-3).join(' | ').slice(0, 400)}`);
  const t = crudo.toLowerCase();
  if (t.includes('max-filesize')) return `El video pesa más del máximo permitido (${maxMB} MB), we.`;
  if (/sign in to confirm|not a bot/.test(t)) return 'YouTube me pidió comprobar que no soy bot (pasa mucho desde servidores). Prueba con otra plataforma o más tarde.';
  if (/http error 429|too many requests|rate.?limit/.test(t)) return 'La plataforma me está limitando por exceso de peticiones. Espera un rato y reintenta.';
  if (/http error 403|forbidden/.test(t)) return 'La plataforma bloqueó la descarga (403). Puede ser bloqueo al servidor del bot.';
  if (/not available in your country|geo.?restrict|blocked in your country/.test(t)) return 'Ese video está bloqueado en la región donde corre el bot.';
  if (/private|login|log in|sign in|cookies|authentication/.test(t)) return 'El video es privado o pide iniciar sesión, we.';
  if (esAudio && /requested format is not available|format is not available|no video formats/.test(t)) return 'Esa plataforma no ofrece audio solo para ese link, we. Prueba con !mp4 o con otro link.';
  if (/ffmpeg.*(not found|not installed)|ffprobe.*(not found|not installed)/.test(t)) return 'Falta ffmpeg en este equipo para sacar el audio, we. Avísale al dueño del bot.';
  if (/unavailable|has been removed|does not exist|http error 404|unsupported url|no video/.test(t)) return 'El video no está disponible o ya lo borraron, we.';
  if (/timed out|timeout|getaddrinfo|network is unreachable|connection (reset|refused)|unable to download webpage|temporary failure/.test(t)) return 'No pude conectarme a la plataforma (red o bloqueo). Intenta otra vez en un rato.';
  return 'La plataforma no me dejó bajar ese video, we.';
}

function archivosDescargados(dir) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && !EXT_INCOMPLETAS.has(path.extname(e.name).toLowerCase()))
    .map((e) => path.join(dir, e.name));
}

// Borra lo que haya dejado un intento fallido antes de reintentar
// en la misma carpeta: sin esto, un combinado residual de la
// extracción (audio.mp4) podía ganarle al audio ya extraído
// (audio.m4a) al elegir "el archivo más grande" y !play terminaba
// mandando video.
function limpiarIntento(dir) {
  for (const ruta of archivosDescargados(dir)) {
    try { fs.rmSync(ruta, { force: true }); } catch { /* mejor esfuerzo */ }
  }
}

// Elige el archivo final. En video, el más grande. En audio se
// prefiere extensión inequívoca de audio (m4a/mp3/opus...) sobre
// contenedores ambiguos (webm/mp4, que WhatsApp marca como video
// si el mimetype sale de la extensión); y en modo extracción solo
// vale el .m4a que produce ffmpeg: si solo quedó el combinado,
// devuelve null para fallar claro en vez de mandar el video.
function elegirArchivo(archivos, { esAudio, modo }) {
  const ext = (ruta) => path.extname(ruta).slice(1).toLowerCase();
  const porTamano = (a, b) => fs.statSync(b).size - fs.statSync(a).size;
  if (!esAudio) return [...archivos].sort(porTamano)[0] || null;
  if (modo === 'extraer' || modo === 'extraer-ligero') {
    return archivos.filter((r) => ext(r) === 'm4a').sort(porTamano)[0] || null;
  }
  const prioridad = { m4a: 0, mp3: 1, opus: 2, ogg: 3, aac: 4, wav: 5, flac: 6, webm: 7, mp4: 8, m4v: 9 };
  return [...archivos].sort((a, b) => {
    const pa = prioridad[ext(a)] ?? 10;
    const pb = prioridad[ext(b)] ?? 10;
    return pa - pb || porTamano(a, b);
  })[0] || null;
}

// Resuelve links cortos (pin.it) siguiendo redirecciones, para
// que yt-dlp reciba el link directo del pin. Si falla, devuelve
// el link tal cual. `fetchImpl` es solo para pruebas.
async function resolverEnlaceCorto(url, fetchImpl) {
  const host = hostDe(url);
  if (!host || !(host === 'pin.it' || host.endsWith('.pin.it'))) return url;
  try {
    const res = await fetchConTimeout(fetchImpl || fetch, url, { redirect: 'follow' });
    try { if (res && res.body && res.body.cancel) await res.body.cancel(); } catch { /* sin cuerpo */ }
    // El destino también tiene que ser Pinterest: si la redirección
    // termina en otro host (localhost, red interna, lo que sea), no
    // se le pasa a yt-dlp y se deja el link corto original.
    if (res && typeof res.url === 'string' && res.url) {
      const destino = detectarPlataforma(res.url);
      if (destino && destino.id === 'pinterest') return res.url;
    }
  } catch { /* mejor esfuerzo */ }
  return url;
}

// Baja la imagen de un pin de Pinterest (pins sin video: yt-dlp
// no encuentra formatos). Usa el propio yt-dlp con --get-thumbnail,
// que devuelve la imagen original (i.pinimg.com), y la baja con
// fetch. No necesita navegador ni login. Devuelve { ruta, tamanoMB,
// extension, mimetype }. `opciones.fetch` es solo para pruebas.
async function descargarImagenPin(urlPin, dirTmp, maxMB, opciones = {}) {
  const ejecutar = opciones.ejecutor || correrYtDlp;
  const timeoutMs = num(opciones.timeoutMs, num(config.DESCARGA_TIMEOUT_MS, 180000));
  const salida = await ejecutar(
    ['--ignore-config', '--no-warnings', ...argsJsRuntime(), '--get-thumbnail', '--', urlPin], timeoutMs);
  const texto = `${(salida && salida.stdout) || ''}\n${(salida && salida.stderr) || ''}`;
  const linea = texto.split(/\r?\n/).map((l) => l.trim()).reverse()
    .find((l) => /^https?:\/\/\S+\.(jpg|jpeg|png|webp|gif)(\?\S*)?$/i.test(l));
  if (!linea) throw new Error('sin miniatura');
  const ext = (new URL(linea).pathname.split('.').pop() || 'jpg').toLowerCase();
  // La URL de la miniatura sale de yt-dlp, pero igual se valida el
  // host (pinimg.com) y el tamaño sin cargar todo a memoria.
  const buf = await bajarImagenSegura(opciones.fetch || fetch, linea, {
    hosts: ['pinimg.com'], maxBytes: maxMB * 1024 * 1024,
  });
  const tamanoMB = buf.length / (1024 * 1024);
  if (tamanoMB > maxMB) throw new Error(`La imagen pesa ${tamanoMB.toFixed(1)} MB y el máximo es ${maxMB} MB, we.`);
  if (buf.length === 0) throw new Error('La imagen salió vacía, we.');
  const ruta = path.join(dirTmp, `imagen.${ext}`);
  fs.writeFileSync(ruta, buf);
  return { ruta, tamanoMB, extension: ext, mimetype: mimePorExtension(ruta) };
}

// ---- Duración antes de bajar (búsqueda y links largos) ----
// ytsearch1 agarraba ciegamente el primer resultado: si era un
// mix/live de horas, ni el audio ligero (64 kbps) cabía en el
// límite y !play respondía "ni el audio más ligero cabe" aunque
// el segundo resultado fuera la rola normal de 3 minutos. Ahora
// la búsqueda pide metadatos de varios resultados (ytsearch5,
// --flat-playlist --dump-single-json: no baja nada) y elige el
// de más vistas con duración razonable. En links directos se pregunta
// la duración antes de bajar (--skip-download --print duration)
// y si ni en lo más ligero cabe, se avisa sin gastar la descarga
// completa. Si la sonda de metadatos falla (bloqueo anti-bot,
// red), se sigue como antes: el error real sale en la descarga.
const RESULTADOS_BUSQUEDA = 5;

// Duración máxima razonable para ELEGIR un resultado de búsqueda.
// Audio: lo que cabe en maxMB a ~128 kbps (el selector normal va
// a <=160/128; a 64 kbps del reintento ligero cabe el doble, pero
// elegir un mix de 2 horas para bajarlo a 64 kbps no es lo que
// pide quien busca una rola). 60 MB -> ~64 min. Video: 30 min,
// más que eso a 480p/720p casi nunca cabe en el límite.
function duracionMaximaBusquedaSeg(esAudio, maxMB) {
  if (!esAudio) return 30 * 60;
  return Math.floor((maxMB * 1024 * 8) / 128);
}

// Duración a partir de la cual un link DIRECTO seguro no cabe ni
// en lo más ligero: audio a 64 kbps (60 MB -> ~128 min), video
// una hora (a 480p eso ya pasa de sobra el límite típico). El
// link directo lo eligió el usuario: solo se bloquea lo obvio,
// lo demás lo decide --max-filesize como antes.
function duracionMaximaDirectaSeg(esAudio, maxMB) {
  if (!esAudio) return 60 * 60;
  return Math.floor((maxMB * 1024 * 8) / 64);
}

// Elige entre los primeros resultados el de MÁS VISTAS que
// cumpla la duración razonable (Alan: que no baje "lo que le
// salga de los huevos", sino el que tiene más vistas). La
// duración manda sobre las vistas, en dos pisos como antes:
// primero las rolas normales (<=20 min, o menos si el límite de
// MB no deja ni eso: piso = min(20 min, máximo que cabe)) y solo
// si no hay, los
// que apenas caben en el límite; dentro del piso gana el de
// más view_count, y sin view_count (la sonda a veces no lo
// trae) se cae al comportamiento anterior: el primero del piso.
// Lives (is_live) y mixes larguísimos se saltan aunque tengan
// millones de vistas. Devuelve { url, duracionSeg, vistas } o
// null si ninguno sirve; si ningún resultado trae duración, se
// elige igual por vistas entre los que no son live, y sin
// vistas el primero (sin datos no se inventa un rechazo).
function elegirResultadoBusqueda(entradas, maxDurSeg) {
  if (!Array.isArray(entradas) || !entradas.length) return null;
  const candidatos = [];
  let hayDuracionConocida = false;
  for (const e of entradas) {
    if (!e || typeof e !== 'object') continue;
    const id = typeof e.id === 'string' && /^[A-Za-z0-9_-]{6,20}$/.test(e.id) ? e.id : null;
    const url = id ? `https://www.youtube.com/watch?v=${id}`
      : (typeof e.url === 'string' && detectarPlataforma(e.url) ? normalizarUrl(e.url) : null);
    if (!url || e.is_live) continue;
    const dur = Number(e.duration);
    // view_count null/ausente/'' es "sin dato", NO cero vistas:
    // Number(null) es 0 y un sin-dato no debe empatar/ganar como
    // 0 contra un resultado con vistas reales (ni siquiera 0).
    const vistasCrudas = (e.view_count === null || e.view_count === undefined
      || e.view_count === '' || typeof e.view_count === 'boolean')
      ? NaN : Number(e.view_count);
    const vistas = Number.isFinite(vistasCrudas) && vistasCrudas >= 0 ? vistasCrudas : null;
    if (Number.isFinite(dur) && dur > 0) {
      hayDuracionConocida = true;
      if (dur > maxDurSeg) continue; // larguísimo: ni con más vistas
      candidatos.push({ url, duracionSeg: dur, vistas });
    } else if (!hayDuracionConocida) {
      // Sin duración conocida todavía: candidato de respaldo,
      // solo vale si al final ningún resultado trajo duración.
      candidatos.push({ url, duracionSeg: null, vistas });
    }
  }
  if (!candidatos.length) return null;
  const conDuracion = candidatos.filter((c) => c.duracionSeg !== null);
  if (hayDuracionConocida && !conDuracion.length) return null; // todos larguísimos
  const pool = conDuracion.length ? conDuracion : candidatos;
  const cortos = pool.filter((c) => c.duracionSeg !== null
    && c.duracionSeg <= Math.min(20 * 60, maxDurSeg));
  const piso = cortos.length ? cortos : pool;
  // Más vistas gana; empate o sin vistas, el primero del piso
  // (orden de relevancia de YouTube, como antes).
  let elegido = piso[0];
  for (const c of piso.slice(1)) {
    if (c.vistas !== null && (elegido.vistas === null || c.vistas > elegido.vistas)) {
      elegido = c;
    }
  }
  return elegido;
}

// Cookies desde variable secreta (COOKIES_YOUTUBE): en hosts con
// disco efímero (Render) un cookies.txt puesto a mano se borra en
// cada redespliegue, así que el bot lo materializa desde la
// variable al necesitarlo. Acepta texto Netscape crudo, con \n y
// \t escapados, o base64 de una línea (lo más fácil de pegar en
// un dashboard). Nunca se loguea el contenido: si no valida, se
// avisa genérico y se sigue sin cookies (o con el archivo que ya
// hubiera). Cuenta secundaria desechable siempre, nunca la
// principal: YouTube puede marcarla.
const COOKIES_MAX_BYTES = 256 * 1024;
let cookiesVariableCache = null; // { valor, ruta, ok }
let cookiesVariableAvisado = false;

function decodificarCookiesVariable(valor) {
  if (typeof valor !== 'string') return null;
  const texto = valor.trim();
  if (!texto || texto.length > COOKIES_MAX_BYTES * 2) return null;
  let crudo = null;
  if (texto.includes('\t') || texto.startsWith('#') || texto.includes('\\n')) {
    crudo = texto.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\\t/g, '\t');
  } else if (/^[A-Za-z0-9+/=_-]+$/.test(texto)) {
    try { crudo = Buffer.from(texto, 'base64').toString('utf8'); } catch { return null; }
  }
  if (!crudo || crudo.includes('\0') || Buffer.byteLength(crudo) > COOKIES_MAX_BYTES) return null;
  // Tiene que parecer Netscape de verdad: al menos una línea de
  // cookie (7 campos separados por tab) de youtube/google.
  const valida = crudo.split(/\r?\n/).some((linea) => {
    if (!linea || linea.startsWith('#')) return false;
    const campos = linea.split('\t');
    return campos.length >= 7 && /(^|\.)(youtube|google)\.com$/i.test(campos[0].trim());
  });
  return valida ? (crudo.endsWith('\n') ? crudo : `${crudo}\n`) : null;
}

function prepararCookiesDesdeVariable(valor, rutaDestino) {
  const crudo = decodificarCookiesVariable(valor);
  if (!crudo) return null;
  try {
    fs.mkdirSync(path.dirname(rutaDestino), { recursive: true });
    const tmp = `${rutaDestino}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, crudo, { mode: 0o600 });
    fs.renameSync(tmp, rutaDestino);
    try { fs.chmodSync(rutaDestino, 0o600); } catch { /* Windows no aplica */ }
    return rutaDestino;
  } catch {
    return null;
  }
}

function argsCookies() {
  const cookies = path.resolve(RAIZ, config.COOKIES_FILE || 'cookies.txt');
  const valor = config.COOKIES_YOUTUBE || '';
  if (valor) {
    if (!cookiesVariableCache || cookiesVariableCache.valor !== valor || cookiesVariableCache.ruta !== cookies) {
      const ok = prepararCookiesDesdeVariable(valor, cookies) !== null;
      cookiesVariableCache = { valor, ruta: cookies, ok };
      if (!ok && !cookiesVariableAvisado) {
        cookiesVariableAvisado = true;
        console.warn('[DL] COOKIES_YOUTUBE no parece un cookies.txt válido; sigo sin esas cookies.');
      }
    }
    if (cookiesVariableCache.ok) return ['--cookies', cookies];
  }
  return fs.existsSync(cookies) ? ['--cookies', cookies] : [];
}

// Sonda de búsqueda: metadatos de los primeros resultados sin
// bajar nada. Devuelve las entradas o null si no se pudo saber.
async function sondarBusqueda(ejecutar, consulta, timeoutMs) {
  const salida = await ejecutar([
    '--ignore-config', '--no-warnings', '--flat-playlist',
    '--dump-single-json', ...argsJsRuntime(), ...argsCookies(), '--',
    `ytsearch${RESULTADOS_BUSQUEDA}:${consulta}`,
  ], Math.min(timeoutMs, 60000));
  const datos = JSON.parse(String((salida && salida.stdout) || ''));
  return Array.isArray(datos.entries) ? datos.entries : null;
}

// Sonda de link directo: duración en segundos o null si la
// plataforma no la dice / la sonda falla.
async function sondarDuracion(ejecutar, url, timeoutMs) {
  const salida = await ejecutar([
    '--ignore-config', '--no-playlist', '--playlist-items', '1',
    '--no-warnings', '--skip-download', '--print', 'duration',
    ...argsJsRuntime(), ...argsCookies(), '--', url,
  ], Math.min(timeoutMs, 60000));
  const dur = Number(String((salida && salida.stdout) || '').trim().split(/\s+/)[0]);
  return Number.isFinite(dur) && dur > 0 ? dur : null;
}

/**
 * Descarga un video (o solo el audio con `opciones.audio`, para
 * !play: baja el mejor stream de audio tal cual, sin convertir,
 * y con límite AUDIO_MAX_MB).
 * `url` puede ser un link de TikTok/YouTube/Instagram/Facebook/
 * Pinterest, o un texto libre para buscar en YouTube (ej. "doors
 * soundtrack": se revisan los primeros resultados y se baja el
 * de más vistas con duración razonable, no un mix de horas). Los pins
 * de Pinterest sin video se bajan como imagen (foto del pin).
 * Devuelve { ruta, plataforma, tamanoMB, extension, mimetype,
 * consulta, esImagen } (consulta solo en modo búsqueda, esImagen
 * solo en pins de imagen). La ruta es temporal:
 * quien la recibe debe borrarla con borrarDescarga() después de
 * mandarla (index.js ya lo hace). Lanza Error si el link no es
 * soportado, si hay demasiadas descargas a la vez, si yt-dlp
 * falla o si el archivo pesa más que el máximo. `opciones.ejecutor`
 * es solo para pruebas.
 */
async function descargarVideo(url, opciones = {}) {
  const texto = typeof url === 'string' ? url.trim() : '';
  const esBusq = esBusqueda(texto);
  const esAudio = opciones.audio === true;
  const que = esAudio ? 'audio' : 'video';
  let plataforma;
  let urlYtDlp;
  let consulta = null;
  if (esBusq) {
    if (texto.length > 200) throw new Error('La búsqueda es muy larga, we. Acórtala tantito.');
    plataforma = PLATAFORMAS[0]; // la búsqueda es en YouTube
    urlYtDlp = `ytsearch1:${texto}`; // respaldo si la sonda falla
    consulta = texto;
  } else {
    const urlNormal = normalizarUrl(url);
    plataforma = urlNormal && detectarPlataforma(urlNormal);
    if (!plataforma) throw new Error('Ese link no es de TikTok, YouTube, Instagram, Facebook o Pinterest.');
    urlYtDlp = urlNormal;
    // pin.it es el acortador de Pinterest: hay que resolverlo al
    // link directo del pin antes de pasarlo a yt-dlp.
    if (plataforma.id === 'pinterest') urlYtDlp = await resolverEnlaceCorto(urlNormal, opciones.fetch);
  }
  if (!hayCupoDescarga()) throw new Error('Ya estoy bajando otros videos, we. Espérame tantito y vuelve a intentar.');
  const maxMB = num(opciones.maxMB, num(esAudio ? config.AUDIO_MAX_MB : config.DESCARGA_MAX_MB, esAudio ? 70 : 100));
  const timeoutMs = num(opciones.timeoutMs, num(config.DESCARGA_TIMEOUT_MS, 180000));
  const alto = num(config.DESCARGA_MAX_ALTURA, 720);
  const ejecutar = opciones.ejecutor || correrYtDlp;
  limpiarDescargasViejas();
  descargasActivas++;
  let dirTmp = null;
  try {
    // Duración antes de bajar: en búsqueda se elige el de más
    // vistas entre los primeros con duración razonable (no el
    // mix de horas que salga primero); en link directo se avisa claro si ni en lo
    // más ligero cabe, sin gastar la descarga completa. Si la
    // sonda falla, se sigue como antes y el error real (anti-bot,
    // red) sale traducido en la descarga.
    if (esBusq) {
      let entradas = null;
      try { entradas = await sondarBusqueda(ejecutar, consulta, timeoutMs); } catch (err) { console.warn(`[DL] Sonda de búsqueda falló (${(err && err.code) || 'sin código'}); sigo con ytsearch1.`); }
      if (entradas !== null) {
        if (!entradas.length) throw new Error('No encontré nada con esa búsqueda, we. Prueba con otras palabras.');
        const elegido = elegirResultadoBusqueda(entradas, duracionMaximaBusquedaSeg(esAudio, maxMB));
        if (!elegido) {
          const maxMin = Math.round(duracionMaximaBusquedaSeg(esAudio, maxMB) / 60);
          throw new Error(`Los primeros resultados de esa búsqueda son muy largos para bajarlos como ${que} (máximo ~${maxMin} min), we. Prueba con el link directo o afina la búsqueda.`);
        }
        urlYtDlp = elegido.url;
      }
    } else if (plataforma.id !== 'pinterest') {
      let duracionSeg = null;
      try { duracionSeg = await sondarDuracion(ejecutar, urlYtDlp, timeoutMs); } catch (err) { console.warn(`[DL] Sonda de duración falló (${(err && err.code) || 'sin código'}); intento bajar igual.`); }
      if (duracionSeg !== null && duracionSeg > duracionMaximaDirectaSeg(esAudio, maxMB)) {
        const min = Math.round(duracionSeg / 60);
        throw new Error(esAudio
          ? `Ese audio dura ~${min} min y ni el más ligero cabe en ${maxMB} MB, we. Prueba con !mp4 o con otro link.`
          : `Ese video dura ~${min} min y pesa más del máximo permitido (${maxMB} MB), we.`);
      }
    }
    // Carpeta temporal única por descarga (se borra junto al archivo).
    // Va dentro del try: si falla, el finally igual baja el contador.
    dirTmp = fs.mkdtempSync(path.join(os.tmpdir(), PREFIJO_TMP));
    // Pins de Pinterest sin video: yt-dlp falla o no deja archivos;
    // se intenta bajar la imagen del pin. Devuelve el resultado o
    // null si no se pudo (para caer al error normal). No aplica en
    // modo audio (!play): una imagen no es audio.
    const intentarImagenPin = async () => {
      if (esAudio || plataforma.id !== 'pinterest') return null;
      try {
        const img = await descargarImagenPin(urlYtDlp, dirTmp, maxMB, opciones);
        return { ruta: img.ruta, plataforma, tamanoMB: img.tamanoMB, extension: img.extension, mimetype: img.mimetype, consulta, esImagen: true };
      } catch { return null; }
    };
    // extraerAudio: segundo intento de !play cuando la plataforma
    // NO tiene stream solo-audio (TikTok/Instagram/Facebook/
    // Pinterest solo ofrecen video+audio combinados, así que
    // bestaudio no matchea nada y yt-dlp truena con "Requested
    // format is not available": !play nunca bajaba de ahí). Se
    // baja el combinado y yt-dlp/ffmpeg extrae el audio a m4a.
    const construirArgs = (modo) => {
      const extraerAudio = modo === 'extraer' || modo === 'extraer-ligero';
      const ligero = modo === 'ligero' || modo === 'extraer-ligero';
      const args = [
        '--ignore-config', '--no-playlist', '--playlist-items', '1', '--no-warnings',
        '--socket-timeout', '20', '--retries', '3', '--extractor-retries', '2',
        // Corta la descarga si pasa del máximo (antes se bajaba todo y
        // recién después se revisaba el tamaño).
        '--max-filesize', `${maxMB}M`,
        // !play descarga PURO AUDIO: el selector solo-audio lleva
        // tope de bitrate (m4a <=160 para que suene directo en
        // WhatsApp, cualquier otro <=128) y como último recurso
        // worstaudio, el solo-audio más ligero que exista. Nunca
        // cae a bestaudio a secas (160-256 kbps: en mixes largos
        // pega al límite de tamaño innecesariamente) ni a un
        // stream con video si hay solo-audio. 'ligero' baja el
        // tope a 64 kbps tras chocar con --max-filesize.
        // La extracción (sin stream solo-audio en la plataforma)
        // es el ÚLTIMO recurso y baja el combinado MÁS LIGERO
        // (worst <=360p, no el mejor hasta 720p): el video solo
        // se usa para sacarle el audio con ffmpeg y bajarlo
        // pesado solo sirve para pegar al límite.
        '-f', extraerAudio && ligero ? 'worst[vcodec!=none][acodec!=none]/worst'
          : extraerAudio ? 'worst[height<=360][vcodec!=none][acodec!=none]/worst[vcodec!=none][acodec!=none]/worst'
            : esAudio && ligero ? 'bestaudio[ext=m4a][abr<=64]/bestaudio[abr<=64]/worstaudio'
              : esAudio ? 'bestaudio[ext=m4a][abr<=160]/bestaudio[abr<=128]/worstaudio'
                : `best[ext=mp4][height<=${alto}]/best[height<=${alto}]/best`,
        '-o', path.join(dirTmp, esAudio ? 'audio.%(ext)s' : 'video.%(ext)s'),
      ];
      if (extraerAudio) {
        // binFfmpeg de stickers.js: misma resolución de ruta
        // (raíz del bot, bin/ o PATH). require tardío para no
        // acoplar módulos al cargar.
        // Salida m4a con bitrate acotado (128k, 64k en ligero):
        // el audio extraído tampoco debe pegar al límite.
        args.push('-x', '--audio-format', 'm4a',
          '--audio-quality', ligero ? '64K' : '128K',
          '--ffmpeg-location', require('./stickers').binFfmpeg());
      }
      args.push(...argsJsRuntime());
      // Cookies opcionales para TikTok/IG/FB que piden login.
      args.push(...argsCookies());
      // '--' evita que un link raro se interprete como opción de yt-dlp.
      args.push('--', urlYtDlp);
      return args;
    };
    // Orden de intentos de !play (puro audio primero, combinado
    // solo como último recurso):
    //   normal (solo-audio <=160/128) --sin formato--> extraer
    //   (combinado más ligero + ffmpeg) ; cualquiera de los dos
    //   --choca con --max-filesize--> su versión ligera (64 kbps
    //   o combinado worst absoluto). Si ni ligero cabe, error
    //   claro sugiriendo !mp4 en vez de seguir bajando video.
    const errorAudioNoCabe = () => new Error(
      `Ni el audio más ligero cabe en ${maxMB} MB, we. Es muy largo: prueba con !mp4 o con otro link.`);
    const esPesado = (texto) => /max-filesize|larger than/i.test(texto || '');
    let salida;
    let modo = 'normal';
    let primerIntento = true;
    for (;;) {
      if (!primerIntento) limpiarIntento(dirTmp);
      primerIntento = false;
      try { salida = await ejecutar(construirArgs(modo), timeoutMs); break; }
      catch (err) {
        const crudo = textoErrorYtDlp(err);
        const sinFormato = /requested format is not available|format is not available|no video formats/i.test(crudo);
        const muyPesado = esPesado(crudo);
        if (esAudio && !(err && (err.killed || err.signal)) && modo === 'normal' && sinFormato) {
          modo = 'extraer'; continue;
        }
        if (esAudio && !(err && (err.killed || err.signal)) && muyPesado
          && (modo === 'normal' || modo === 'extraer')) {
          modo = modo === 'normal' ? 'ligero' : 'extraer-ligero'; continue;
        }
        if (esAudio && muyPesado) throw errorAudioNoCabe();
        const img = await intentarImagenPin();
        if (img) return img;
        throw new Error(traducirError(err, { timeoutMs, maxMB, esAudio }));
      }
    }
    // --max-filesize también puede salir con código 0 y sin
    // archivo: mismo reintento ligero antes de rendirse.
    if (esAudio && !archivosDescargados(dirTmp).length
      && (modo === 'normal' || modo === 'extraer')
      && /max-filesize|larger than/i.test(`${(salida && salida.stdout) || ''}\n${(salida && salida.stderr) || ''}`)) {
      try {
        limpiarIntento(dirTmp);
        modo = modo === 'normal' ? 'ligero' : 'extraer-ligero';
        salida = await ejecutar(construirArgs(modo), timeoutMs);
      } catch (err) {
        const crudo = textoErrorYtDlp(err);
        if (esPesado(crudo)) throw errorAudioNoCabe();
        throw new Error(traducirError(err, { timeoutMs, maxMB, esAudio }));
      }
    }
    const archivos = archivosDescargados(dirTmp);
    if (!archivos.length) {
      const img = await intentarImagenPin();
      if (img) return img;
      // --max-filesize puede terminar con código 0 y sin archivo:
      // no es "link privado", es que el video pesa más del máximo.
      const salidaTexto = `${(salida && salida.stdout) || ''}\n${(salida && salida.stderr) || ''}`.toLowerCase();
      if (salidaTexto.includes('max-filesize')) {
        if (esAudio) throw errorAudioNoCabe();
        throw new Error(`El ${que} pesa más del máximo permitido (${maxMB} MB), we.`);
      }
      if (consulta) throw new Error('No encontré nada con esa búsqueda, we. Prueba con otras palabras.');
      throw new Error(`No se pudo bajar el ${que}, we. El link a lo mejor es privado o la plataforma lo bloqueó.`);
    }
    // En audio no se elige "el más grande" a secas: un combinado
    // residual pesaría más que el audio extraído y !play mandaría
    // video. elegirArchivo prefiere audio inequívoco y en modo
    // extracción exige el .m4a de ffmpeg.
    let ruta = elegirArchivo(archivos, { esAudio, modo });
    if (!ruta) {
      throw new Error('No pude extraer el audio de ese link, we. Prueba con !mp4 o con otro link.');
    }
    // Un stream solo-audio puede venir en contenedor .mp4/.m4v:
    // con esa extensión WhatsApp lo marca como video aunque el
    // contenido sea puro audio. Se renombra a .m4a (mismo
    // contenedor) para que nombre y mimetype digan audio.
    if (esAudio && ['mp4', 'm4v'].includes(path.extname(ruta).slice(1).toLowerCase())) {
      const rutaM4a = ruta.replace(/\.[^.]+$/, '.m4a');
      if (!fs.existsSync(rutaM4a)) {
        fs.renameSync(ruta, rutaM4a);
        ruta = rutaM4a;
      }
    }
    const bytes = fs.statSync(ruta).size;
    if (bytes === 0) throw new Error('La descarga salió vacía, we. Intenta otra vez.');
    const tamanoMB = bytes / (1024 * 1024);
    if (tamanoMB > maxMB) {
      if (esAudio) throw errorAudioNoCabe();
      throw new Error(`El ${que} pesa ${tamanoMB.toFixed(1)} MB y el máximo es ${maxMB} MB, we.`);
    }
    return {
      ruta, plataforma, tamanoMB,
      extension: (path.extname(ruta).slice(1) || (esAudio ? 'm4a' : 'mp4')).toLowerCase(),
      mimetype: esAudio ? mimeAudioPorExtension(ruta) : mimePorExtension(ruta),
      consulta,
    };
  } catch (err) {
    // Limpieza: no dejar basura si falló a la mitad.
    if (dirTmp) { try { fs.rmSync(dirTmp, { recursive: true, force: true }); } catch { /* mejor esfuerzo */ } }
    throw err;
  } finally {
    descargasActivas--;
  }
}

// Atajo para !play: igual que descargarVideo pero solo el audio,
// con límite AUDIO_MAX_MB.
async function descargarAudio(url, opciones = {}) {
  return descargarVideo(url, { ...opciones, audio: true });
}

const igualRuta = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

// Borra el archivo descargado y su carpeta temporal. Solo toca
// carpetas pochetinxd-dl-* que cuelgan DIRECTO de os.tmpdir(),
// por seguridad (un startsWith suelto dejaba pasar /tmpX/...).
function borrarDescarga(ruta) {
  try {
    if (!ruta || typeof ruta !== 'string') return;
    const tmp = path.resolve(os.tmpdir());
    const dir = path.resolve(path.dirname(ruta));
    if (!igualRuta(path.dirname(dir), tmp)) return;
    if (!path.basename(dir).startsWith(PREFIJO_TMP)) return;
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (err) { console.warn('[DL] no pude borrar el temporal:', err.message); }
}

// Barre carpetas huérfanas (proceso muerto, error antes del finally).
// Solo borra las más viejas que maxEdadMs; al arrancar se llama
// con 0 porque ahí no hay descargas activas.
function limpiarDescargasViejas(maxEdadMs = 30 * 60 * 1000) {
  try {
    const tmp = os.tmpdir();
    const limite = Date.now() - maxEdadMs;
    for (const e of fs.readdirSync(tmp, { withFileTypes: true })) {
      if (!e.isDirectory() || !e.name.startsWith(PREFIJO_TMP)) continue;
      const dir = path.join(tmp, e.name);
      try { if (fs.statSync(dir).mtimeMs <= limite) fs.rmSync(dir, { recursive: true, force: true }); } catch { /* sigue */ }
    }
  } catch { /* mejor esfuerzo */ }
}

module.exports = {
  PLATAFORMAS, normalizarUrl, detectarPlataforma, esUrlVideo, esBusqueda, mimePorExtension, mimeAudioPorExtension,
  hayCupoDescarga, binYtDlp, versionYtDlp, correrYtDlp, envYtDlp, descargarVideo, descargarAudio, descargarImagenPin, resolverEnlaceCorto,
  duracionMaximaBusquedaSeg, duracionMaximaDirectaSeg, elegirResultadoBusqueda, textoErrorYtDlp, argsJsRuntime,
  decodificarCookiesVariable, prepararCookiesDesdeVariable, argsCookies,
  borrarDescarga, limpiarDescargasViejas,
  HOSTS_IMAGEN, hostPermitido, fetchConTimeout, leerBufferConLimite, leerJsonConLimite, bajarImagenSegura,
};
