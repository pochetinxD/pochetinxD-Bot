// ============================================
// src/commands.js — Comandos del bot
//
// Todos pasan por el antispam ANTES de llegar aquí (index.js).
// Los comandos de grupo necesitan el socket de Baileys (ctx.sock)
// y los de admin revisan ctx.isAdmin / ctx.isBotAdmin.
//
// La mayoría es local, sin APIs; las excepciones son por decisión
// de Alan: !pin busca fotos en Pinterest y !rollwaifu trae una
// imagen de nekos.best (gratis, sin llave).
//
// procesarComando es async y devuelve:
//   null              -> no era un comando
//   string            -> texto de respuesta
//   { text, mentions } -> respuesta con menciones (@)
//   { image, text }    -> foto con caption (el menú)
//   { video, text }    -> video con caption (descargas, <=16 MB)
//   { document, text } -> archivo con caption (descargas, >16 MB)
//   { audio, text }    -> audio + título aparte (descargas !play)
//   { sticker, sound } -> sticker, con sonido si sound trae ruta
//                         (!s/!sa; sin caption, index.js lo manda
//                         y borra los temporales)
// ============================================

const config = require('../config');
const { getStats, resetStats } = require('./antispam');
const descargas = require('./descargas');
const { detectarPlataforma, normalizarUrl, hayCupoDescarga, esBusqueda, borrarDescarga } = descargas;
const pinterest = require('./pinterest');
const waifusApi = require('./waifus_api');
const clasificados = require('./clasificados');
const economia = require('./economy');
const gacha = require('./gacha');
const nivel = require('./level');
const afk = require('./afk');
const grupo = require('./group');
const ajustes = require('./ajustes');
const bienvenida = require('./bienvenida');
const botestado = require('./botestado');
const muteados = require('./muteados');
const { mismaIdentidad } = require('./groupmeta');
const respaldo = require('./respaldo');
const stickers = require('./stickers');

const PREFIX = config.PREFIX;

function numeroDe(jid) {
  return (jid || '').split('@')[0].split(':')[0];
}

// Enmascara el número del dueño: !info lo puede correr cualquiera
// en un grupo, no tiene por qué ver el número completo.
function mascaraNumero(numero) {
  const n = String(numero || '');
  if (n.length <= 4) return '****';
  return `${n.slice(0, 4)}****${n.slice(-2)}`;
}

function menuTexto() {
  return [
    `*${config.BOT_NAME}* — Menú`,
    '',
    '💰 *Economía*',
    `${PREFIX}balance — tus monedas`,
    `${PREFIX}daily — monedas diarias (1 vez al día)`,
    `${PREFIX}work — trabajar (cada 10 min)`,
    `${PREFIX}coinflip cara|cruz <apuesta> — volado`,
    `${PREFIX}slot <apuesta> — tragamonedas`,
    `${PREFIX}givecoins @usuario <cantidad> — regalar monedas`,
    `${PREFIX}shop — tienda (sin dinero real)`,
    `${PREFIX}buy <id> — comprar`,
    `${PREFIX}inventory — lo que tienes`,
    `${PREFIX}top — top 5 de monedas`,
    '',
    '🎲 *Gacha (local, solo texto)*',
    `${PREFIX}rollwaifu — tira un personaje al azar`,
    `${PREFIX}claim (!c) — reclamar tu último roll`,
    `${PREFIX}harem — tus personajes`,
    `${PREFIX}charinfo <nombre> — info de un personaje`,
    '',
    '👤 *Perfil*',
    `${PREFIX}profile — tu nivel, XP y monedas`,
    `${PREFIX}level — tu nivel y XP`,
    `${PREFIX}afk <motivo> — marcarte ausente`,
    '',
    '👥 *Grupo (solo admins)*',
    `${PREFIX}kick — expulsar (responde, menciona o pon número)`,
    `${PREFIX}promote / ${PREFIX}demote — dar/quitar admin`,
    `${PREFIX}tagall — mencionar a todos (cooldown ajustable, default 60s)`,
    `${PREFIX}tag +52 <texto> — mencionar solo a los de ese prefijo (lista: +52,+1)`,
    `${PREFIX}ajustes — ver los ajustes del grupo (antispam, tag...)`,
    `${PREFIX}ajuste <clave> <valor> — cambiar un ajuste (reset = volver al default)`,
    `${PREFIX}groupinfo — info del grupo`,
    `${PREFIX}warn — avisar (3 avisos = expulsión)`,
    `${PREFIX}warns — ver avisos`,
    `${PREFIX}delwarn — quitar un aviso`,
    `${PREFIX}open / ${PREFIX}close — abrir/cerrar el grupo`,
    `${PREFIX}link — link de invitación`,
    `${PREFIX}antilink on/off — borrar links de no-admins`,
    `${PREFIX}del — borrar el mensaje citado (responde el mensaje)`,
    `${PREFIX}mute @usuario [10m|1h] — mutear (default 60 min, máx 24h)`,
    `${PREFIX}unmute @usuario — quitar el mute`,
    `${PREFIX}mutelist — quién está muteado`,
    `${PREFIX}welcome on/off — saludar al que entra`,
    `${PREFIX}bye on/off — despedir al que sale`,
    `${PREFIX}setwelcome / ${PREFIX}setbye <texto> — cambiar los textos (@usuario, @grupo)`,
    `${PREFIX}viewconf — ver bienvenida, despedida, antilink y ajustes`,
    `${PREFIX}bot on/off — prender/apagar el bot en este grupo (solo admins)`,
    '',
    '🤖 *Bot*',
    `${PREFIX}ping — pong, para probar que ando vivo`,
    `${PREFIX}mp4 <link o búsqueda> — bajar video de TikTok/YouTube/IG/FB/Pinterest o buscar en YouTube`,
    `${PREFIX}dl / ${PREFIX}descargar <link o búsqueda> — lo mismo que ${PREFIX}mp4 (video)`,
    `${PREFIX}pin <búsqueda> — buscar en Pinterest y bajar las primeras 7 fotos (videos solo con link, con !dl)`,
    `${PREFIX}play <link o búsqueda> — bajar solo el audio, sin video`,
    `${PREFIX}s — foto o video a sticker (responde la media o mándala con ${PREFIX}s de caption)`,
    `${PREFIX}sa — video a sticker con su audio original 🔊`,
    `${PREFIX}help / ${PREFIX}menu — este menú`,
    `${PREFIX}canal — link del canal de WhatsApp`,
    `${PREFIX}info — info del bot y del antispam`,
    `${PREFIX}status — estado del bot`,
    `${PREFIX}antispam — estado del antispam (solo dueño)`,
    `${PREFIX}respaldo — mandar respaldo de datos a tu chat (solo dueño)`,
    `${PREFIX}restaurar — restaurar datos desde el archivo (solo dueño)`,
    '',
    `📢 *Canal: ${config.CHANNEL_NAME}*`,
    config.CHANNEL_URL,
    '',
    'Si mandas en ráfaga, repites lo mismo o reenvías de todo,',
    'el antispam te va a mutear tantito. Es por tu bien, we.',
  ].join('\n');
}

function infoTexto() {
  return [
    `*${config.BOT_NAME}*`,
    '',
    `Bot propio con Baileys + antispam.`,
    `Prefijo: ${PREFIX}`,
    `Dueño: ${mascaraNumero(config.OWNER_NUMBER)}`,
    '',
    'Módulos locales (sin APIs externas):',
    '• Economía: monedas, daily, trabajo, apuestas, tienda',
    '• Gacha: 12 personajes inventados, solo texto',
    '• Niveles: XP por mensaje, AFK',
    '• Grupo: kick, warns, tagall, tag por prefijo, ajustes por grupo, antilink, abrir/cerrar, del, mute, bienvenida/despedida',
    '',
    'Límites antispam (globales; en cada grupo se ajustan con !ajuste):',
    `• ${config.MAX_MSG_PER_MIN} msg/min, ${config.MAX_MSG_PER_10MIN} msg/10min`,
    `• Máx ${config.MAX_FORWARDED_PER_HOUR} reenviados/hora`,
    `• Máx ${config.MAX_LINKS_PER_MSG} links por mensaje`,
    `• Mute temporal: ${config.MUTE_SECONDS}s`,
    '',
    'No oficial, úsalo con cuidado. No es magia antiban.',
  ].join('\n');
}

function statusTexto() {
  const s = getStats();
  const mins = Math.floor(process.uptime() / 60);
  const uptime = mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
  return [
    `*${config.BOT_NAME}* — Estado`,
    '',
    `En línea desde hace: ${uptime}`,
    `Prefijo: ${PREFIX}`,
    `Mensajes revisados: ${s.totalRevisados}`,
    `Bloqueados: ${s.bloqueados} | Advertencias: ${s.advertencias} | Muteados: ${s.muteados}`,
    '',
    'Todo local: economía, gacha, niveles y avisos se guardan en data/. Sin APIs externas.',
  ].join('\n');
}

// Revisa que el comando sea en grupo y lo pida un admin (o el dueño).
// Devuelve un texto de error o null si todo bien.
function soloAdmin(ctx) {
  if (!ctx.isGroup) return 'Ese comando solo funciona en grupos, we.';
  if (!ctx.isAdmin && !ctx.esDueno) return 'Eso solo lo hacen los admins del grupo, we.';
  if (!ctx.sock) return 'Sin conexión a WhatsApp, no puedo hacer eso ahorita.';
  return null;
}

function necesitaBotAdmin(ctx) {
  if (!ctx.isBotAdmin) return 'No soy admin del grupo, no puedo hacer eso. Hazme admin primero.';
  return null;
}

// El mensaje citado de una respuesta: viene en el contextInfo del
// texto, o del caption si se respondió una foto, video, documento
// o audio. Sin citado no hay nada que borrar ni a quién apuntar.
function mensajeCitado(msg) {
  const m = msg?.message || {};
  const contextos = [
    m.extendedTextMessage?.contextInfo,
    m.imageMessage?.contextInfo,
    m.videoMessage?.contextInfo,
    m.documentMessage?.contextInfo,
    m.audioMessage?.contextInfo,
  ];
  for (const ctx of contextos) {
    if (ctx?.quotedMessage && ctx?.stanzaId) return ctx;
  }
  return null;
}

function perfilTexto(numero) {
  const n = nivel.datos(numero);
  const coins = economia.saldo(numero);
  const harem = gacha.cantidadHarem(numero);
  const estadoAfk = afk.estaAfk(numero) ? '😴 AFK' : '🟢 activo';
  return [
    `👤 *Perfil de @${numero}*`,
    '',
    `Nivel: ${n.level} (${n.xp} XP, ${n.msgs} mensajes)`,
    `Monedas: ${coins}`,
    `Harem: ${harem} personaje(s)`,
    `Estado: ${estadoAfk}`,
    '',
    `Ve tu progreso con ${PREFIX}level y tus monedas con ${PREFIX}balance.`,
  ].join('\n');
}

// Devuelve el texto de respuesta (o { text, mentions }), o null si no es un comando.
async function procesarComando(texto, ctx = {}) {
  const { esDueno = false } = ctx;
  if (!texto.startsWith(PREFIX)) return null;

  const partes = texto.slice(PREFIX.length).trim().split(/\s+/);
  const cmd = (partes[0] || '').toLowerCase();
  const args = partes.slice(1);
  const numero = numeroDe(ctx.sender);

  // Bot apagado en este chat (!bot off): se ignora TODO comando
  // excepto !bot on, que es la única forma de prenderlo de
  // vuelta (admins del grupo o el dueño; en privado, el dueño).
  // index.js corta antes además el resto (antispam, XP,
  // bienvenida), esto es la segunda barrera.
  // Clave canónica del chat (@lid/@s.whatsapp.net = mismo privado).
  const claveChat = ctx.claveChat || ctx.jid;
  if (claveChat && !botestado.estaPrendido(claveChat)
    && !botestado.esComandoBotOn(texto, PREFIX)) {
    return null;
  }

  switch (cmd) {
    // ---- Bot / principal ----
    case 'ping':
      return 'pong 🏓';

    // ---- Prender/apagar el bot en este chat ----
    // En grupo lo cambian los admins o el dueño; en privado
    // solo el dueño (es su número). Apagado, el único comando
    // que pasa es !bot on (ver el corte arriba e index.js).
    case 'bot': {
      const sub = (args[0] || '').toLowerCase();
      const donde = ctx.isGroup ? 'este grupo' : 'este chat';
      const prendidoAhora = botestado.estaPrendido(claveChat);
      if (!sub) {
        const prendido = prendidoAhora;
        return `🤖 Bot en ${donde}: ${prendido ? 'prendido ✅' : 'apagado ❌'}. Usa ${PREFIX}bot on/off para cambiarlo${ctx.isGroup ? ' (solo admins)' : ' (solo el dueño)'}.`;
      }
      if (!['on', 'off', 'encender', 'apagar'].includes(sub)) {
        return `Uso: ${PREFIX}bot on para prenderlo o ${PREFIX}bot off para apagarlo en ${donde}, we. Sin argumento te digo el estado.`;
      }
      const autorizado = ctx.isGroup ? (ctx.isAdmin || esDueno) : esDueno;
      if (!autorizado) {
        // Silencio total: con el bot apagado, un no autorizado que
        // manda !bot on se ignora sin respuesta (solo log). El
        // rechazo con mensaje solo sale si el bot está prendido.
        if (!prendidoAhora) {
          console.log(`[BOT] !bot on de no autorizado ignorado en silencio en ${donde}.`);
          return null;
        }
        return ctx.isGroup
          ? 'Eso solo lo hacen los admins del grupo, we.'
          : 'En privado eso solo lo hace el dueño, we.';
      }
      if (!claveChat) return 'Sin conexión a WhatsApp, no puedo hacer eso ahorita.';
      const prender = sub === 'on' || sub === 'encender';
      const yaEstaba = prendidoAhora === prender;
      botestado.ponerBot(claveChat, prender);
      if (prender) {
        return yaEstaba
          ? `🤖 El bot ya estaba prendido en ${donde}, we.`
          : `🤖 Bot prendido en ${donde}. Ya respondo comandos otra vez.`;
      }
      return yaEstaba
        ? `🤖 El bot ya estaba apagado en ${donde}, we.`
        : `🤖 Bot apagado en ${donde}. Ignoraré todo hasta que un ${ctx.isGroup ? 'admin' : 'dueño'} mande ${PREFIX}bot on.`;
    }

    case 'help':
    case 'menu':
    case 'ayuda':
      // El menú se manda con la foto del logo (index.js la lee
      // de config.MENU_IMAGE). Si la foto no existe, cae a texto.
      return { image: config.MENU_IMAGE, text: menuTexto() };

    case 'canal':
      return `📢 *Canal: ${config.CHANNEL_NAME}*\n${config.CHANNEL_URL}`;

    case 'mp4':
    case 'dl':
    case 'descargar': {
      if (!config.DESCARGAS_ENABLED) return 'Las descargas están apagadas por el momento, we.';
      // Acepta link o texto libre: con texto busca en YouTube y
      // baja el resultado con más vistas entre los primeros con
      // duración razonable (ver sondarBusqueda en descargas.js).
      const entrada = args.join(' ').trim();
      if (!entrada) return `Pásame el link o lo que quieres buscar, we. Ejemplos: ${PREFIX}${cmd} https://www.tiktok.com/@alguien/video/123 o ${PREFIX}${cmd} doors soundtrack`;
      const busq = esBusqueda(entrada);
      const url = busq ? entrada : normalizarUrl(entrada);
      const plataforma = busq ? { id: 'youtube', nombre: 'YouTube' } : (url && detectarPlataforma(url));
      if (!plataforma) return 'Ese link no es de TikTok, YouTube, Instagram, Facebook o Pinterest, we.';
      // El aviso sale solo si hay cupo: si no, el usuario vería
      // "Bajando..." y luego el rechazo.
      if (!hayCupoDescarga()) return 'Ya estoy bajando otros videos, we. Espérame tantito y vuelve a intentar.';
      // Avisar que ya se está buscando/bajando: puede tardar hasta
      // ~1 min y el usuario si no ve nada piensa que el bot se murió.
      if (ctx.sock && ctx.jid) {
        const aviso = busq ? `🔍 Buscando "${entrada}" en YouTube...` : (plataforma.id === 'pinterest' ? '📌 Bajando de Pinterest...' : `⏳ Bajando el video de ${plataforma.nombre}...`);
        try { await ctx.sock.sendMessage(ctx.jid, { text: aviso }, { quoted: ctx.msg }); } catch { /* mejor esfuerzo */ }
      }
      let video;
      try {
        video = await descargas.descargarVideo(busq ? entrada : url);
      } catch (err) {
        return `No se pudo bajar, we. ${err.message}`;
      }
      // Pins de Pinterest sin video llegan como imagen (foto del
      // pin): index.js la manda y borra el temporal (temporal: true).
      if (video.esImagen) {
        return { image: video.ruta, temporal: true, text: `📌 Imagen de Pinterest (${video.tamanoMB.toFixed(1)} MB)` };
      }
      const titulo = video.consulta
        ? `📹 "${video.consulta}" de YouTube (${video.tamanoMB.toFixed(1)} MB)`
        : `📹 Video de ${plataforma.nombre} (${video.tamanoMB.toFixed(1)} MB)`;
      // Como video directo solo entran mp4 de ~16 MB; más grande
      // o en otro formato va como documento (index.js lo manda
      // y borra el temporal).
      const limiteVideo = Number(config.VIDEO_MAX_MB_COMO_VIDEO) || 16;
      if (video.extension === 'mp4' && video.tamanoMB <= limiteVideo) {
        return { video: video.ruta, text: titulo };
      }
      const motivo = video.extension !== 'mp4'
        ? `Viene en formato .${video.extension}, así que va como archivo.`
        : `Pesa más de ${limiteVideo} MB, así que va como archivo.`;
      return { document: video.ruta, mimetype: video.mimetype, text: `${titulo}\n${motivo}` };
    }
    case 'play': {
      if (!config.DESCARGAS_ENABLED) return 'Las descargas están apagadas por el momento, we.';
      // Igual que !mp4/!dl (link o búsqueda en YouTube), pero solo el
      // audio, nunca video: el mejor stream tal cual, sin convertir, con
      // límite AUDIO_MAX_MB.
      const entrada = args.join(' ').trim();
      if (!entrada) return `Pásame el link o la rola que quieres, we. Ejemplos: ${PREFIX}play https://www.youtube.com/watch?v=... o ${PREFIX}play doors soundtrack`;
      const busq = esBusqueda(entrada);
      const url = busq ? entrada : normalizarUrl(entrada);
      const plataforma = busq ? { id: 'youtube', nombre: 'YouTube' } : (url && detectarPlataforma(url));
      if (!plataforma) return 'Ese link no es de TikTok, YouTube, Instagram, Facebook o Pinterest, we.';
      if (!hayCupoDescarga()) return 'Ya estoy bajando otros audios o videos, we. Espérame tantito y vuelve a intentar.';
      if (ctx.sock && ctx.jid) {
        const aviso = busq ? `🎵 Buscando "${entrada}" en YouTube...` : `🎵 Bajando el audio de ${plataforma.nombre}...`;
        try { await ctx.sock.sendMessage(ctx.jid, { text: aviso }, { quoted: ctx.msg }); } catch { /* mejor esfuerzo */ }
      }
      let audio;
      try {
        audio = await descargas.descargarAudio(busq ? entrada : url);
      } catch (err) {
        return `No se pudo bajar, we. ${err.message}`;
      }
      const titulo = audio.consulta
        ? `🎵 "${audio.consulta}" de YouTube (${audio.tamanoMB.toFixed(1)} MB)`
        : `🎵 Audio de ${plataforma.nombre} (${audio.tamanoMB.toFixed(1)} MB)`;
      // m4a se manda como audio (suena en el chat) si cabe en
      // los ~16 MB que WhatsApp acepta como audio directo; un
      // mix más pesado u otro formato va como documento
      // (index.js lo manda y borra el temporal).
      const limiteAudio = Number(config.AUDIO_MAX_MB_COMO_AUDIO) || 16;
      if (audio.extension === 'm4a' && audio.tamanoMB <= limiteAudio) {
        return { audio: audio.ruta, mimetype: audio.mimetype, text: titulo };
      }
      const motivoAudio = audio.extension !== 'm4a'
        ? `Viene en formato .${audio.extension}, así que va como archivo.`
        : `Pesa más de ${limiteAudio} MB, así que va como archivo para que WhatsApp sí lo deje pasar.`;
      // El mimetype de AUDIO viaja explícito también como
      // documento: si index.js lo dedujera de la extensión, un
      // .webm/.mp4 saldría como video/* y WhatsApp lo marcaría
      // como video aunque el contenido sea puro audio.
      return { document: audio.ruta, mimetype: audio.mimetype, text: `${titulo}\n${motivoAudio}` };
    }

    // ---- Stickers (!s y !sa, con ffmpeg) ----
    // !s: foto o video -> sticker (animado si es video).
    // !sa: video -> sticker con su audio original (stickers con
    // sonido de WhatsApp; Baileys lo manda con `sound`).
    // La media puede venir citada (responder con !s) o en el
    // propio mensaje (foto/video con !s de caption). El sticker
    // no lleva caption: index.js lo manda y borra los temporales.
    case 's':
    case 'sticker':
    case 'sa': {
      const conSonido = cmd === 'sa';
      const uso = conSonido
        ? `Responde un video con ${PREFIX}sa, o manda el video con ${PREFIX}sa de caption, we. El sticker sale con el audio original del video.`
        : `Responde una foto o video con ${PREFIX}s, o manda la foto/video con ${PREFIX}s de caption, we.`;
      const media = stickers.mediaDeMensaje(ctx.msg, ctx.jid);
      if (!media) return uso;
      const errMedia = stickers.validarMedia(media, { conSonido });
      if (errMedia) return errMedia;
      if (!ctx.sock) return 'Sin conexión a WhatsApp, no puedo hacer eso ahorita.';
      // El aviso sale solo si hay cupo, igual que en !dl.
      if (!stickers.hayCupoSticker()) return 'Ya estoy haciendo otros stickers, we. Espérame tantito y vuelve a intentar.';
      if (ctx.jid) {
        try {
          await ctx.sock.sendMessage(ctx.jid, { text: conSonido ? '🔊 Haciendo tu sticker con sonido...' : '🎨 Haciendo tu sticker...' }, { quoted: ctx.msg });
        } catch { /* mejor esfuerzo */ }
      }
      let buffer;
      try {
        // Ojo: sin el 'buffer', Baileys 7 devuelve un stream (no un
        // Buffer) y convertirSticker lo rechazaba como vacío.
        buffer = await ctx.sock.downloadMediaMessage(media.mensaje, 'buffer', {});
      } catch (err) {
        console.error('[STICKER] no pude bajar la media:', err.message);
        return 'No pude bajar esa foto o video, we. Mándala de nuevo y reintenta.';
      }
      let sticker;
      try {
        sticker = await stickers.convertirSticker({
          buffer,
          tipo: media.tipo,
          mimetype: media.datos?.mimetype,
          conSonido,
        });
      } catch (err) {
        return err.message;
      }
      return {
        sticker: sticker.ruta,
        sound: sticker.rutaSonido,
        isAnimated: sticker.animado,
        temporal: true,
        text: '',
      };
    }

    // ---- Pinterest por búsqueda ----
    // !pin busca fotos en Pinterest y manda las primeras 7. Solo
    // fotos: los videos solo se bajan con link (!dl <link del pin>).
    // Las fotos se mandan directo por el sock (son varias, no
    // caben en una sola respuesta) y se borra cada temporal
    // después de mandarla; index.js manda el texto de resumen.
    case 'pin': {
      const consulta = args.join(' ').trim().slice(0, 200);
      if (!consulta) return `Pásame qué buscar en Pinterest, we. Ej: ${PREFIX}pin gatos`;
      let fotos;
      try {
        fotos = await pinterest.buscarPinterest(consulta, 7);
      } catch (err) {
        return err.message;
      }
      if (!fotos.length) return 'No encontré nada en Pinterest con eso, we.';
      const resumen = `📌 ${fotos.length} foto(s) de "${consulta}" en Pinterest`;
      if (!ctx.sock || !ctx.jid) {
        for (const f of fotos) borrarDescarga(f.ruta);
        return resumen;
      }
      let enviadas = 0;
      for (let i = 0; i < fotos.length; i++) {
        try {
          await ctx.sock.sendMessage(ctx.jid, { image: { url: fotos[i].ruta }, caption: `📌 ${i + 1}/${fotos.length}` }, { quoted: ctx.msg });
          enviadas++;
        } catch { /* una foto fallida no tumba las demás */ }
        finally { borrarDescarga(fotos[i].ruta); }
      }
      if (!enviadas) return 'No pude mandar las fotos, we. Prueba más tarde.';
      return resumen;
    }

    case 'info':
      return infoTexto();

    case 'status':
      return statusTexto();

    case 'antispam': {
      if (!esDueno) return 'Ese comando es solo para el dueño, we.';
      if (args[0] === 'reset') {
        resetStats();
        return 'Stats del antispam reseteadas.';
      }
      const s = getStats();
      const motivos = Object.entries(s.porMotivo)
        .map(([k, v]) => `• ${k}: ${v}`)
        .join('\n') || '• (sin bloqueos aún)';
      return [
        '*Antispam — Estado*',
        '',
        `Revisados: ${s.totalRevisados}`,
        `Bloqueados: ${s.bloqueados}`,
        `Advertencias: ${s.advertencias}`,
        `Muteados: ${s.muteados}`,
        `Reenviados bloqueados: ${s.reenviadosBloqueados}`,
        `Usuarios activos en memoria: ${s.usuariosActivos}`,
        '',
        'Por motivo:',
        motivos,
        '',
        `Límites globales: ${s.limites.maxMin}/min, ${s.limites.max10Min}/10min, ${s.limites.maxReenviadosHora} reenvíos/hora`,
        'En cada grupo los admins pueden afinarlos con !ajuste (el apagado general manda sobre todo).',
        '',
        `Usa ${PREFIX}antispam reset para limpiar stats.`,
      ].join('\n');
    }

    // ---- Respaldo (solo dueño) ----
    // El bot vive en hosts que borran el disco (Render gratis):
    // !respaldo manda los datos a su propio chat y !restaurar los
    // devuelve. La sesión (auth_info/) NO se respalda nunca.
    case 'respaldo': {
      if (!esDueno) return 'Ese comando es solo para el dueño, we.';
      if (!ctx.sock) return 'Sin conexión a WhatsApp, no puedo hacer eso ahorita.';
      const r = await respaldo.enviarRespaldo(ctx.sock, 'manual');
      if (!r.ok) return `No pude mandar el respaldo, we. ${r.error}`;
      return `💾 Respaldo enviado a tu chat (${r.nombre}, ${r.archivos} archivo(s)). Guárdalo: si el host borra los datos, se restauran con ${PREFIX}restaurar.`;
    }

    case 'restaurar': {
      if (!esDueno) return 'Ese comando es solo para el dueño, we.';
      if (!ctx.sock) return 'Sin conexión a WhatsApp, no puedo hacer eso ahorita.';
      const doc = ctx.msg?.message?.documentMessage;
      if (!doc) return `Para restaurar, mándame el archivo de respaldo con ${PREFIX}restaurar de caption, we.`;
      const tamano = Number(doc.fileLength || 0);
      if (tamano > respaldo.MAX_RESPALDO_BYTES) return 'Ese archivo pesa demasiado para ser un respaldo, we.';
      let buf;
      try {
        buf = await ctx.sock.downloadMediaMessage(ctx.msg, 'buffer', {}); // sin 'buffer' Baileys devuelve un stream
      } catch (err) {
        return `No pude bajar el archivo, we (${err.message}). Mándalo de nuevo.`;
      }
      if (!Buffer.isBuffer(buf) || !buf.length) return 'El archivo llegó vacío, we. Mándalo de nuevo.';
      // fileLength lo declara quien manda el mensaje (se puede mentir):
      // se revisa también el tamaño real ya descargado.
      if (buf.length > respaldo.MAX_RESPALDO_BYTES) return 'Ese archivo pesa demasiado para ser un respaldo, we.';
      let obj;
      try {
        obj = JSON.parse(buf.toString('utf8'));
      } catch {
        return 'Ese archivo no es un respaldo válido (no es JSON), we.';
      }
      // Validar TODO antes de tocar datos, y guardar copia de lo
      // actual (*.previo.bak en data/): si el respaldo trae datos
      // viejos o algo falla a la mitad, lo anterior no se pierde.
      const v = respaldo.validarRespaldo(obj);
      if (!v.ok) return `No se pudo restaurar, we. ${v.error}`;
      respaldo.copiaPreviaDatos();
      const r = respaldo.restaurarRespaldo(obj);
      if (!r.ok) {
        const parcial = r.restaurados && r.restaurados.length
          ? ` Ya se habían restaurado: ${r.restaurados.join(', ')} (lo anterior quedó como *.previo.bak en data/).`
          : '';
        return `No se pudo restaurar, we. ${r.error}${parcial}`;
      }
      return `✅ Restaurados ${r.archivos.length} archivo(s): ${r.archivos.join(', ')}. Los datos ya están de vuelta. Lo anterior quedó como *.previo.bak en data/ por si acaso.`;
    }

    // ---- Economía ----
    case 'balance':
    case 'bal':
    case 'cartera':
      return economia.textoSaldo(numero);

    case 'daily':
    case 'diario':
      return economia.daily(numero);

    case 'work':
    case 'trabajar':
      return economia.work(numero);

    case 'coinflip':
    case 'moneda':
      return economia.coinflip(numero, args[0], args[1]);

    case 'slot':
    case 'tragamonedas':
      return economia.slot(numero, args[0]);

    case 'givecoins':
    case 'dar': {
      const objetivoJid = grupo.objetivo(ctx.msg, args.slice(0, -1));
      if (!objetivoJid) return '¿A quién le doy? Menciona a alguien o responde su mensaje. Ejemplo: `!givecoins @usuario 100`.';
      return economia.givecoins(numero, numeroDe(objetivoJid), args[args.length - 1]);
    }

    case 'shop':
    case 'tienda':
      return economia.tiendaTexto();

    case 'buy':
    case 'comprar':
      return economia.comprar(numero, args[0]);

    case 'inventory':
    case 'inventario':
    case 'inv':
      return economia.inventarioTexto(numero);

    case 'top':
    case 'topcoins':
      return economia.topTexto();

    // ---- Gacha ----
    // El roll es texto del catálogo local; la imagen se busca en
    // este orden: (1) una imagen clasificada en el sitio (con su
    // género clasificado), (2) una al azar de nekos.best en vivo,
    // (3) solo texto si todo falla. La imagen es ilustración al
    // azar, NO es la foto del personaje que te tocó.
    case 'rollwaifu':
    case 'roll': {
      const texto = gacha.roll(numero);
      if (typeof texto !== 'string' || texto.startsWith('⏳')) return texto;
      try {
        const img = await clasificados.imagenClasificadaAlAzar();
        return { image: img.ruta, temporal: true, text: `${texto}\n🖼️ Ilustración clasificada en el sitio — género: ${img.genero}${img.artista ? `, por ${img.artista}` : ''}` };
      } catch { /* sin clasificados, cae a nekos.best */ }
      try {
        const img = await waifusApi.obtenerImagenWaifu();
        return { image: img.ruta, temporal: true, text: `${texto}\n🖼️ Ilustración al azar (nekos.best)${img.artista ? ` por ${img.artista}` : ''}` };
      } catch { return texto; }
    }

    case 'claim':
    case 'reclamar':
    case 'c':
      return gacha.claim(numero);

    case 'harem':
      return gacha.haremTexto(numero);

    case 'charinfo':
    case 'personaje':
      return gacha.charinfo(args.join(' '));

    // ---- Perfil / nivel / AFK ----
    case 'profile':
    case 'perfil':
      return perfilTexto(numero);

    case 'level':
    case 'nivel':
      return nivel.textoNivel(numero);

    case 'afk': {
      if ((args[0] || '').toLowerCase() === 'off') {
        return afk.quitarAfk(numero)
          ? 'Ya no estás AFK, we. Bienvenido de vuelta.'
          : 'Ni estabas AFK, we.';
      }
      const motivo = args.join(' ') || 'sin motivo';
      afk.ponerAfk(numero, motivo);
      return `😴 Ya estás AFK: ${motivo}.\nCuando mandes cualquier mensaje te quito el AFK solo.`;
    }

    // ---- Grupo (solo admins) ----
    case 'kick':
    case 'expulsar': {
      const err = soloAdmin(ctx); if (err) return err;
      const errBot = necesitaBotAdmin(ctx); if (errBot) return errBot;
      const objetivoJid = grupo.objetivo(ctx.msg, args);
      if (!objetivoJid) return '¿A quién expulso? Responde su mensaje, menciónalo o pon su número.';
      return grupo.expulsar(ctx, objetivoJid);
    }

    case 'promote':
    case 'promover': {
      const err = soloAdmin(ctx); if (err) return err;
      const errBot = necesitaBotAdmin(ctx); if (errBot) return errBot;
      const objetivoJid = grupo.objetivo(ctx.msg, args);
      if (!objetivoJid) return '¿A quién promuevo? Responde su mensaje, menciónalo o pon su número.';
      return grupo.promover(ctx, objetivoJid);
    }

    case 'demote':
    case 'degradar': {
      const err = soloAdmin(ctx); if (err) return err;
      const errBot = necesitaBotAdmin(ctx); if (errBot) return errBot;
      const objetivoJid = grupo.objetivo(ctx.msg, args);
      if (!objetivoJid) return '¿A quién degrado? Responde su mensaje, menciónalo o pon su número.';
      return grupo.degradar(ctx, objetivoJid);
    }

    case 'tagall': {
      const err = soloAdmin(ctx); if (err) return err;
      return grupo.mencionarATodos(ctx);
    }

    // !tag +52 <texto> / !tag +52,+1 <texto>: menciona solo a
    // los que empiezan con esos prefijos. Comparte cooldown con
    // !tagall (ajustable por grupo con !ajuste tagcooldown).
    case 'tag': {
      const err = soloAdmin(ctx); if (err) return err;
      return grupo.mencionarPorPrefijo(ctx, args);
    }

    // ---- Ajustes por grupo (!ajustes / !ajuste) ----
    // Ver y cambiar es solo-admins, igual que !viewconf: los
    // límites del grupo no son asunto de todo el grupo.
    case 'ajustes': {
      const err = soloAdmin(ctx); if (err) return err;
      return ajustes.textoAjustes(ctx.jid);
    }

    case 'ajuste': {
      const err = soloAdmin(ctx); if (err) return err;
      const sub = (args[0] || '').toLowerCase();
      if (!sub) {
        return `Uso: ${PREFIX}ajuste <clave> <valor>, we. Claves: ${ajustes.CLAVES_VALIDAS.join(', ')}. Ve los valores con ${PREFIX}ajustes y vuelve al default con ${PREFIX}ajuste reset [clave].`;
      }
      if (sub === 'reset') {
        const r = ajustes.resetAjuste(ctx.jid, args[1]);
        if (!r.ok) return r.error;
        if (!r.clave) {
          return r.habia
            ? '⚙️ Ajustes del grupo reseteados: todo volvió a los defaults globales.'
            : 'Este grupo ya estaba en los defaults, we. No había nada que resetear.';
        }
        return r.habia
          ? `⚙️ ${r.clave} volvió a su default: ${ajustes.formatearValor(r.clave, r.valor)}.`
          : `${r.clave} ya estaba en su default (${ajustes.formatearValor(r.clave, r.valor)}), we.`;
      }
      if (args[1] == null) {
        const def = ajustes.CLAVES[sub];
        if (!def) return `Esa clave no existe, we. Válidas: ${ajustes.CLAVES_VALIDAS.join(', ')}.`;
        const rango = def.tipo === 'bool' ? 'on/off' : `de ${def.min} a ${def.max}`;
        return `Te faltó el valor, we. ${sub} acepta ${rango}. Ej: ${PREFIX}ajuste ${sub} ${def.tipo === 'bool' ? 'off' : def.defecto()}`;
      }
      const r = ajustes.ponerAjuste(ctx.jid, sub, args[1]);
      if (!r.ok) return r.error;
      return `⚙️ Ajuste guardado: ${r.clave} = ${ajustes.formatearValor(r.clave, r.valor)} (antes ${ajustes.formatearValor(r.clave, r.anterior)}). Ya jala en este grupo.`;
    }

    case 'groupinfo':
    case 'infogrupo': {
      if (!ctx.isGroup) return 'Eso solo funciona en grupos, we.';
      if (!ctx.sock) return 'Sin conexión a WhatsApp, no puedo hacer eso ahorita.';
      return grupo.infoGrupo(ctx);
    }

    case 'warn':
    case 'avisar': {
      const err = soloAdmin(ctx); if (err) return err;
      const objetivoJid = grupo.objetivo(ctx.msg, args);
      if (!objetivoJid) return '¿A quién le pongo aviso? Responde su mensaje, menciónalo o pon su número.';
      const numObj = numeroDe(objetivoJid);
      let motivo = args.join(' ').replace(new RegExp(`@?${numObj.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), '').trim();
      if (!motivo) motivo = 'sin motivo';
      return grupo.advertir(ctx, objetivoJid, motivo);
    }

    case 'warns':
    case 'avisos': {
      if (!ctx.isGroup) return 'Eso solo funciona en grupos, we.';
      return grupo.verAvisos(ctx.jid);
    }

    case 'delwarn':
    case 'quitaraviso': {
      const err = soloAdmin(ctx); if (err) return err;
      const objetivoJid = grupo.objetivo(ctx.msg, args);
      if (!objetivoJid) return '¿A quién le quito el aviso? Responde su mensaje, menciónalo o pon su número.';
      return grupo.quitarAviso(ctx.jid, objetivoJid);
    }

    case 'open':
    case 'abrir': {
      const err = soloAdmin(ctx); if (err) return err;
      const errBot = necesitaBotAdmin(ctx); if (errBot) return errBot;
      return grupo.abrirGrupo(ctx);
    }

    case 'close':
    case 'cerrar': {
      const err = soloAdmin(ctx); if (err) return err;
      const errBot = necesitaBotAdmin(ctx); if (errBot) return errBot;
      return grupo.cerrarGrupo(ctx);
    }

    case 'link':
    case 'invitacion':
    case 'invitación': {
      const err = soloAdmin(ctx); if (err) return err;
      const errBot = necesitaBotAdmin(ctx); if (errBot) return errBot;
      return grupo.enlaceGrupo(ctx);
    }

    case 'antilink': {
      const err = soloAdmin(ctx); if (err) return err;
      const sub = (args[0] || '').toLowerCase();
      if (sub === 'on' || sub === 'encender') {
        grupo.cambiarAntilink(ctx.jid, true);
        return '🔗 Antilink activado: borraré los links de no-admins en este grupo.';
      }
      if (sub === 'off' || sub === 'apagar') {
        grupo.cambiarAntilink(ctx.jid, false);
        return '🔗 Antilink desactivado.';
      }
      const activo = grupo.esAntilinkActivo(ctx.jid);
      return `Antilink: ${activo ? 'activado ✅' : 'desactivado ❌'}. Usa ${PREFIX}antilink on/off.`;
    }

    case 'del':
    case 'delete': {
      const err = soloAdmin(ctx); if (err) return err;
      const errBot = necesitaBotAdmin(ctx); if (errBot) return errBot;
      const citado = mensajeCitado(ctx.msg);
      if (!citado) return `Responde el mensaje que quieres borrar, we. Ej: responde un mensaje con ${PREFIX}del`;
      // La llave del mensaje citado: su stanzaId y quién lo mandó
      // (participant). Sin participant es mensaje propio del bot.
      const clave = { remoteJid: ctx.jid, id: citado.stanzaId };
      if (citado.participant) clave.participant = citado.participant;
      try {
        await ctx.sock.sendMessage(ctx.jid, { delete: clave });
        return '🗑️ Borrado.';
      } catch {
        return 'No pude borrarlo. Revisa que yo sea admin y que el mensaje no sea muy viejo.';
      }
    }

    // ---- Bienvenida / despedida (solo admins) ----
    case 'welcome':
    case 'bienvenida': {
      const err = soloAdmin(ctx); if (err) return err;
      const sub = (args[0] || '').toLowerCase();
      if (sub === 'on' || sub === 'encender') {
        bienvenida.ponerBienvenida(ctx.jid, true);
        return '👋 Bienvenida activada: saludaré al que entre al grupo.';
      }
      if (sub === 'off' || sub === 'apagar') {
        bienvenida.ponerBienvenida(ctx.jid, false);
        return '👋 Bienvenida desactivada.';
      }
      const cfg = bienvenida.obtenerConfig(ctx.jid);
      return `Bienvenida: ${cfg.welcome.on ? 'activada ✅' : 'desactivada ❌'}. Usa ${PREFIX}welcome on/off.`;
    }

    case 'bye':
    case 'despedida': {
      const err = soloAdmin(ctx); if (err) return err;
      const sub = (args[0] || '').toLowerCase();
      if (sub === 'on' || sub === 'encender') {
        bienvenida.ponerDespedida(ctx.jid, true);
        return '👋 Despedida activada: despediré al que se salga del grupo.';
      }
      if (sub === 'off' || sub === 'apagar') {
        bienvenida.ponerDespedida(ctx.jid, false);
        return '👋 Despedida desactivada.';
      }
      const cfg = bienvenida.obtenerConfig(ctx.jid);
      return `Despedida: ${cfg.bye.on ? 'activada ✅' : 'desactivada ❌'}. Usa ${PREFIX}bye on/off.`;
    }

    case 'setwelcome': {
      const err = soloAdmin(ctx); if (err) return err;
      const texto = args.join(' ').trim();
      if (!texto) return `Pásame el texto, we. Puedes usar @usuario (el número) y @grupo (el nombre del grupo). Ej: ${PREFIX}setwelcome ¡Órale @usuario! Bienvenido a @grupo`;
      bienvenida.ponerTextoBienvenida(ctx.jid, texto);
      return `👋 Texto de bienvenida guardado:\n${texto}`;
    }

    case 'setbye': {
      const err = soloAdmin(ctx); if (err) return err;
      const texto = args.join(' ').trim();
      if (!texto) return `Pásame el texto, we. Puedes usar @usuario (el número) y @grupo (el nombre del grupo). Ej: ${PREFIX}setbye @usuario se fue de @grupo, ni modo`;
      bienvenida.ponerTextoDespedida(ctx.jid, texto);
      return `👋 Texto de despedida guardado:\n${texto}`;
    }

    case 'viewconf':
    case 'verconf': {
      const err = soloAdmin(ctx); if (err) return err;
      // Bienvenida/despedida/antilink + ajustes en compacto
      // (el detalle con rangos y uso sale en !ajustes).
      const estadoBot = `🤖 Bot en este grupo: ${botestado.estaPrendido(ctx.claveChat || ctx.jid) ? 'prendido ✅' : 'apagado ❌'} (${PREFIX}bot on/off)`;
      return `${estadoBot}\n\n${bienvenida.verConfig(ctx.jid, grupo.esAntilinkActivo(ctx.jid))}\n\n${ajustes.textoAjustes(ctx.jid, { compacto: true })}`;
    }

    // ---- Mute por tiempo (solo admins) ----
    case 'mute':
    case 'mutear': {
      const err = soloAdmin(ctx); if (err) return err;
      const errBot = necesitaBotAdmin(ctx); if (errBot) return errBot;
      const objetivoJid = grupo.objetivo(ctx.msg, args);
      if (!objetivoJid) return '¿A quién muteo? Responde su mensaje, menciónalo o pon su número. Puedes poner duración: 10m, 1h o 30 (minutos).';
      // La duración es el primer arg si el objetivo vino por cita o
      // mención, o el segundo si vino como número escrito.
      const ctxInfo = ctx.msg?.message?.extendedTextMessage?.contextInfo;
      const durTexto = (ctxInfo?.participant || ctxInfo?.mentionedJid?.[0]) ? args[0] : args[1];
      const dur = muteados.parseDuracion(durTexto);
      if (!dur) return 'Esa duración no se entiende, we. Usa algo como 10m, 1h o 30 (minutos). Máx 24h.';
      if (mismaIdentidad(objetivoJid, ctx.sender)) return 'No te mutes a ti mismo, we.';
      // Mismo criterio que !kick: al bot, al dueño y al creador
      // nunca; a un admin solo lo mutea el dueño.
      const motivoProtegido = await grupo.protegido(ctx, objetivoJid, 'mute');
      if (motivoProtegido) return `No puedo mutearlo: ${motivoProtegido}.`;
      const enGrupo = await grupo.estaEnGrupo(ctx, objetivoJid);
      if (enGrupo === false) return 'Esa persona ya no está en el grupo, we.';
      const num = numeroDe(objetivoJid);
      muteados.mutear(ctx.jid, num, dur.ms);
      return { text: `🔇 @${num} muteado por ${muteados.formatearQueda(dur.ms)}${dur.capado ? ' (lo dejé en 24h, que es el máximo)' : ''}. Sus mensajes se van a borrar hasta que se le pase.`, mentions: [objetivoJid] };
    }

    case 'unmute':
    case 'desmutear': {
      const err = soloAdmin(ctx); if (err) return err;
      const objetivoJid = grupo.objetivo(ctx.msg, args);
      if (!objetivoJid) return '¿A quién desmuteo? Responde su mensaje, menciónalo o pon su número.';
      const num = numeroDe(objetivoJid);
      if (!muteados.desmutear(ctx.jid, num)) return `@${num} ni estaba muteado, we.`;
      return { text: `🔊 @${num} ya puede hablar de nuevo.`, mentions: [objetivoJid] };
    }

    case 'mutelist':
    case 'muteados': {
      if (!ctx.isGroup) return 'Eso solo funciona en grupos, we.';
      const lista = muteados.listaMuteados(ctx.jid);
      if (!lista.length) return 'Nadie está muteado en este grupo. Todo tranqui.';
      const lineas = lista.map((m) => `• @${m.numero}: le quedan ${muteados.formatearQueda(m.quedaMs)}`);
      return { text: ['🔇 *Muteados en este grupo*', '', ...lineas].join('\n'), mentions: lista.map((m) => `${m.numero}@s.whatsapp.net`) };
    }

    default:
      return `No conozco ese comando, we. Escribe ${PREFIX}menu para ver los que sí tengo.`;
  }
}

module.exports = { procesarComando, menuTexto, infoTexto, statusTexto, PREFIX };
