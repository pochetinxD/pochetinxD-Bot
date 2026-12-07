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
// ============================================

const config = require('../config');
const { getStats, resetStats } = require('./antispam');
const { detectarPlataforma, descargarVideo, descargarAudio, normalizarUrl, hayCupoDescarga, esBusqueda, borrarDescarga } = require('./descargas');
const pinterest = require('./pinterest');
const waifusApi = require('./waifus_api');
const clasificados = require('./clasificados');
const economia = require('./economy');
const gacha = require('./gacha');
const nivel = require('./level');
const afk = require('./afk');
const grupo = require('./group');
const respaldo = require('./respaldo');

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
    `${PREFIX}tagall — mencionar a todos (cooldown 60s)`,
    `${PREFIX}groupinfo — info del grupo`,
    `${PREFIX}warn — avisar (3 avisos = expulsión)`,
    `${PREFIX}warns — ver avisos`,
    `${PREFIX}delwarn — quitar un aviso`,
    `${PREFIX}open / ${PREFIX}close — abrir/cerrar el grupo`,
    `${PREFIX}link — link de invitación`,
    `${PREFIX}antilink on/off — borrar links de no-admins`,
    '',
    '🤖 *Bot*',
    `${PREFIX}ping — pong, para probar que ando vivo`,
    `${PREFIX}dl <link o búsqueda> — bajar video de TikTok/YouTube/IG/FB/Pinterest o buscar en YouTube`,
    `${PREFIX}pin <búsqueda> — buscar en Pinterest y bajar las primeras 7 fotos (videos solo con link, con !dl)`,
    `${PREFIX}play <link o búsqueda> — bajar solo el audio (máx. 70 MB)`,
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
    '• Grupo: kick, warns, tagall, antilink, abrir/cerrar',
    '',
    'Límites antispam:',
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

  switch (cmd) {
    // ---- Bot / principal ----
    case 'ping':
      return 'pong 🏓';

    case 'help':
    case 'menu':
    case 'ayuda':
      // El menú se manda con la foto del logo (index.js la lee
      // de config.MENU_IMAGE). Si la foto no existe, cae a texto.
      return { image: config.MENU_IMAGE, text: menuTexto() };

    case 'canal':
      return `📢 *Canal: ${config.CHANNEL_NAME}*\n${config.CHANNEL_URL}`;

    case 'dl':
    case 'descargar': {
      if (!config.DESCARGAS_ENABLED) return 'Las descargas están apagadas por el momento, we.';
      // Acepta link o texto libre: con texto busca en YouTube y
      // baja el primer resultado (ytsearch1:).
      const entrada = args.join(' ').trim();
      if (!entrada) return `Pásame el link o lo que quieres buscar, we. Ejemplos: ${PREFIX}dl https://www.tiktok.com/@alguien/video/123 o ${PREFIX}dl doors soundtrack`;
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
        video = await descargarVideo(busq ? entrada : url);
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
      return { document: video.ruta, text: `${titulo}\n${motivo}` };
    }
    case 'play': {
      if (!config.DESCARGAS_ENABLED) return 'Las descargas están apagadas por el momento, we.';
      // Igual que !dl (link o búsqueda en YouTube), pero solo el
      // audio: el mejor stream tal cual, sin convertir (no hay
      // ffmpeg), con límite AUDIO_MAX_MB (70 MB por default).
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
        audio = await descargarAudio(busq ? entrada : url);
      } catch (err) {
        return `No se pudo bajar, we. ${err.message}`;
      }
      const titulo = audio.consulta
        ? `🎵 "${audio.consulta}" de YouTube (${audio.tamanoMB.toFixed(1)} MB)`
        : `🎵 Audio de ${plataforma.nombre} (${audio.tamanoMB.toFixed(1)} MB)`;
      // m4a se manda como audio (suena en el chat); otro formato
      // va como documento (index.js lo manda y borra el temporal).
      if (audio.extension === 'm4a') {
        return { audio: audio.ruta, mimetype: audio.mimetype, text: titulo };
      }
      return { document: audio.ruta, text: `${titulo}\nViene en formato .${audio.extension}, así que va como archivo.` };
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
        `Límites: ${s.limites.maxMin}/min, ${s.limites.max10Min}/10min, ${s.limites.maxReenviadosHora} reenvíos/hora`,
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
        buf = await ctx.sock.downloadMediaMessage(ctx.msg);
      } catch (err) {
        return `No pude bajar el archivo, we (${err.message}). Mándalo de nuevo.`;
      }
      if (!buf || !buf.length) return 'El archivo llegó vacío, we. Mándalo de nuevo.';
      // fileLength lo declara quien manda el mensaje (se puede mentir):
      // se revisa también el tamaño real ya descargado.
      if (buf.length > respaldo.MAX_RESPALDO_BYTES) return 'Ese archivo pesa demasiado para ser un respaldo, we.';
      let obj;
      try {
        obj = JSON.parse(buf.toString('utf8'));
      } catch {
        return 'Ese archivo no es un respaldo válido (no es JSON), we.';
      }
      const r = respaldo.restaurarRespaldo(obj);
      if (!r.ok) return `No se pudo restaurar, we. ${r.error}`;
      return `✅ Restaurados ${r.archivos.length} archivo(s): ${r.archivos.join(', ')}. Los datos ya están de vuelta.`;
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

    default:
      return `No conozco ese comando, we. Escribe ${PREFIX}menu para ver los que sí tengo.`;
  }
}

module.exports = { procesarComando, menuTexto, infoTexto, statusTexto, PREFIX };
