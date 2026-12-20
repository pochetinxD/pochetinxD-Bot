// ============================================
// index.js — Bot de WhatsApp con Baileys + antispam
//
// Uso:
//   npm install
//   npm start
//   Escanea el QR con WhatsApp > Dispositivos vinculados,
//   o pon USE_PAIRING_CODE=true en .env y usa el código de 8
//   caracteres que imprime la terminal (sin QR).
//
// NO uses tu número principal si te da miedo el ban.
// Baileys es NO oficial: el antispam ayuda, pero no te hace inmune.
// ============================================

require('dotenv').config();

// Baileys 7 es ESM-only: ya no se puede cargar con require().
// Se importa con await import() dentro de conectar() (que ya es
// async) y el resto del proyecto sigue en CommonJS igual.
const pino = require('pino');
const qrcode = require('qrcode-terminal');
const fs = require('node:fs');
const path = require('node:path');

const config = require('./config');
// Health check PRIMERO, antes de cargar el resto de módulos:
// Render marca el despliegue fallido si no detecta el puerto
// abierto pronto, y el health no debe esperar a Baileys ni a
// los módulos pesados. HEALTH_PORT, o el PORT que inyecta
// Render; si no hay puerto configurado, no se levanta nada.
if (config.HEALTH_PORT) {
  require('./src/health').crearServidorHealth(config.HEALTH_PORT);
}
const { revisarMensaje, extraerTexto, delayHumano, desenvolverMensaje } = require('./src/antispam');
const { procesarComando } = require('./src/commands');
// Módulos locales: XP, AFK y antilink (todo en data/, sin APIs).
const nivelMod = require('./src/level');
const afkMod = require('./src/afk');
const { esAntilinkActivo, tieneLink } = require('./src/group');
const bienvenida = require('./src/bienvenida');
const botestado = require('./src/botestado');
const muteados = require('./src/muteados');
const ajustesMod = require('./src/ajustes');
const { obtenerMetaGrupo, mismaIdentidad, buscarParticipante, numeroTelefonoDe, remitenteDe, esDuenoDe, esAdminDe } = require('./src/groupmeta');
const { flushAll } = require('./src/store');
const { borrarDescarga, mimePorExtension, binYtDlp, versionYtDlp, limpiarDescargasViejas } = require('./src/descargas');
const { binFfmpeg, versionFfmpeg } = require('./src/stickers');
const { descargarClasificados } = require('./src/clasificados');
const {
  pairingHabilitado, telefonoPairing, pedirCodigo,
  esErrorRateLimit, esperaSinSesionMs, formatearEspera, crearFrenoPairing,
} = require('./src/pairing');
const { programarRespaldoAuto } = require('./src/respaldo');

const logger = pino({ level: process.env.LOG_LEVEL || 'silent' }); // LOG_LEVEL=warn en .env para diagnosticar

// ---- Reconexión progresiva (exponential backoff) ----
// Estado compartido: cuántos reintentos llevamos seguidos y si
// ya hay un reintento programado. Sin esto, un cierre podía
// programar varios conectar() a la vez (conexiones duplicadas)
// y reintentar para siempre sin tope.
let intentosRecon = 0;
let temporizadorRecon = null;
let sockActual = null;
// Freno anti-rate-limit de vinculación (ver src/pairing.js): anota
// el castigo de WhatsApp en data/ para que un relanzamiento del
// proceso en la misma instancia no vuelva a pedir código de inmediato.
const frenoPairing = crearFrenoPairing({ config });
// true mientras no haya sesión vinculada y el login sea por código:
// en ese estado cada reconexión pide otro código, así que se espera
// largo y NUNCA se sale del proceso (salir solo hace que el host lo
// relance pidiendo otro código y perpetuando el rate-overlimit).
let esperandoVinculacion = false;

function retrasoRecon(intento) {
  const base = config.RECONNECT_BASE_MS || config.RECONNECT_DELAY_MS || 5000;
  const max = config.RECONNECT_MAX_MS || 300000;
  return Math.min(max, base * Math.pow(2, intento));
}

// Programa UN reintento (si no hay ya uno) o se rinde al llegar
// al tope. Devuelve true si programó un reintento.
function agendarReconexion(motivo) {
  if (temporizadorRecon) return true; // ya hay uno en camino, no duplicar
  if (esperandoVinculacion) {
    // Sin sesión vinculada: quedarse esperando dentro del proceso.
    // La espera es la mayor entre el backoff largo sin sesión y lo
    // que falte del castigo por rate-overlimit, para no pedir otro
    // código antes de tiempo. Sin tope de intentos y sin exit: el
    // ciclo salida-relanzamiento era justo lo que quemaba códigos.
    const espera = Math.max(
      esperaSinSesionMs(intentosRecon, config),
      frenoPairing.esperaRestanteMs(),
    );
    intentosRecon += 1;
    console.log(`⏳ Sin sesión vinculada (${motivo}): espero ${formatearEspera(espera)} antes de volver a pedir código (intento ${intentosRecon}). No reinicies el servicio, eso solo quema otro código.`);
    temporizadorRecon = setTimeout(() => {
      temporizadorRecon = null;
      conectar().catch((err) => {
        console.error('💥 Falló la reconexión:', err.message);
        agendarReconexion('error al reconectar');
      });
    }, espera);
    // Sin unref a propósito: este temporizador es lo que mantiene
    // vivo el proceso mientras espera (en Render además está el
    // health check, pero en local sin puerto no habría nada más).
    return true;
  }
  if (intentosRecon >= (config.RECONNECT_MAX_ATTEMPTS || 10)) {
    console.log(`🛑 Ya intenté reconectar ${intentosRecon} veces (${motivo}). Me rindo: salgo con error para que iniciar.bat o pm2 me relance.`);
    try { flushAll(); } catch { /* mejor esfuerzo */ }
    // Salir con código 1 (no 0): así el .bat / pm2 sabe que se cayó
    // y lo vuelve a arrancar. Sin esto, el proceso se quedaba vivo
    // sin hacer nada y nadie lo relanzaba.
    setTimeout(() => process.exit(1), 1000);
    return false;
  }
  const espera = retrasoRecon(intentosRecon);
  intentosRecon += 1;
  console.log(`🔄 Reintentando en ${Math.round(espera / 1000)}s (intento ${intentosRecon}/${config.RECONNECT_MAX_ATTEMPTS || 10}, ${motivo})...`);
  temporizadorRecon = setTimeout(() => {
    temporizadorRecon = null;
    conectar().catch((err) => {
      console.error('💥 Falló la reconexión:', err.message);
      agendarReconexion('error al reconectar');
    });
  }, espera);
  if (temporizadorRecon.unref) temporizadorRecon.unref();
  return true;
}

// Foto del menú: se resuelve respecto a la carpeta del bot (no del
// directorio desde donde lo lances) y se lee una sola vez.
const cacheImagenes = new Map();
function leerImagen(ruta) {
  const abs = path.isAbsolute(ruta) ? ruta : path.join(__dirname, ruta);
  if (!cacheImagenes.has(abs)) cacheImagenes.set(abs, fs.readFileSync(abs));
  return cacheImagenes.get(abs);
}

async function conectar() {
  let state;
  let version;
  let saveCreds;
  let makeWASocket;
  let DisconnectReason;
  try {
    // Baileys 7 es ESM-only (ver nota arriba): import dinámico.
    // DisconnectReason solo se usa en el handler de abajo, dentro
    // de esta función, así que su alcance local alcanza.
    const baileys = await import('@whiskeysockets/baileys');
    makeWASocket = baileys.default;
    DisconnectReason = baileys.DisconnectReason;
    ({ state, saveCreds } = await baileys.useMultiFileAuthState(config.AUTH_DIR));
    ({ version } = await baileys.fetchLatestBaileysVersion());
  } catch (err) {
    // Sin red o sin sesión legible: no crashear, reintentar con backoff.
    console.error('💥 No pude preparar la conexión:', err.message);
    agendarReconexion('error de inicio');
    return null;
  }

  // El número del dueño nunca se imprime completo en los logs.
  const duenoLog = (() => {
    const n = String(config.OWNER_NUMBER || '');
    return n.length > 4 ? `${n.slice(0, 4)}****${n.slice(-2)}` : '****';
  })();
  console.log(`\n🤖 ${config.BOT_NAME} — iniciando...`);
  console.log(`   Baileys v${version.join('.')} | Prefijo: ${config.PREFIX}`);
  console.log(`   Dueño: ${duenoLog} (cámbialo en config.js / .env si no es ese)`);
  console.log(`   Login: ${pairingHabilitado(config) ? 'código de emparejamiento' : 'QR'}`);
  console.log(`   Antispam: ${config.MAX_MSG_PER_MIN}/min, ${config.MAX_FORWARDED_PER_HOUR} reenviados/hora\n`);

  // Cierra el socket anterior (si quedó vivo) para no tener dos
  // conexiones peleando por la misma sesión.
  if (sockActual) {
    try { sockActual.ev.removeAllListeners(); sockActual.end(undefined); } catch { /* mejor esfuerzo */ }
  }

  const sock = makeWASocket({
    version,
    auth: state,
    logger,
    // No mandes "en línea" todo el rato ni leas todo al instante:
    // eso también es señal de bot.
    markOnlineOnConnect: false,
    // No sincronizar historial completo al conectar.
    syncFullHistory: false,
  });
  sockActual = sock;

  sock.ev.on('creds.update', saveCreds);

  // ---- Login con código (sin QR) ----
  // El código se pide UNA vez por socket, cuando llega el primer
  // evento `qr` (el servidor ya aceptó la conexión). Pedirlo justo
  // después de makeWASocket falla con "Connection Closed" porque el
  // websocket todavía no abre.
  let codigoPedido = false;
  const usarPairing = pairingHabilitado(config) && !state.creds.registered;
  // Estado global para agendarReconexion: sin sesión + login por
  // código = esperas largas y nada de salir del proceso.
  esperandoVinculacion = usarPairing;
  // Cierra este socket para esperar el castigo dentro del proceso:
  // el cierre cae en el handler de abajo y agenda la reconexión
  // larga. El error lleva statusCode 429 para que el log se entienda.
  const cerrarParaEsperar = () => {
    const err = new Error('espera por rate-overlimit de vinculación');
    err.output = { statusCode: 429 };
    try { sock.end(err); } catch { /* mejor esfuerzo */ }
  };

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      if (usarPairing && !codigoPedido) {
        codigoPedido = true;
        const telefono = telefonoPairing(config);
        const frenoMs = frenoPairing.esperaRestanteMs();
        if (!telefono) {
          console.log('⚠️ USE_PAIRING_CODE=true pero no hay número válido (PAIRING_PHONE u OWNER_NUMBER). Uso QR.');
          qrcode.generate(qr, { small: true });
        } else if (frenoMs > 0) {
          // Castigo por rate-overlimit todavía activo (p. ej. el
          // proceso se relanzó en la misma instancia): no pedir
          // código ni imprimir QR en bucle. Se cierra el socket y
          // la reconexión espera lo que falte del castigo.
          console.log(`⏳ WhatsApp nos tiene en rate-overlimit: faltan ${formatearEspera(frenoMs)} para poder pedir otro código. Espero sin pedir nada; no reinicies el servicio.`);
          cerrarParaEsperar();
        } else {
          pedirCodigo(sock, telefono).then((codigo) => {
            const telLog = `${telefono.slice(0, 4)}****${telefono.slice(-2)}`;
            console.log(`\n🔢 Código de emparejamiento para ${telLog}: ${codigo}`);
            console.log('   WhatsApp > Dispositivos vinculados > Vincular un dispositivo > Vincular con número de teléfono');
            console.log('   Tienes ~1 minuto. NO cierres el bot hasta que diga "Conectado".\n');
          }).catch((err) => {
            if (esErrorRateLimit(err)) {
              // Pedir más códigos dentro del castigo lo perpetúa:
              // se anota la espera larga, sin QR de respaldo (en
              // logs de host sale deformado y no se escanea) y se
              // cierra el socket para esperar dentro del proceso.
              const espera = frenoPairing.registrarRateLimit();
              console.error(`⚠️ WhatsApp marcó rate-overlimit al pedir el código. Espero ${formatearEspera(espera)} antes de volver a pedirlo; no reinicies el servicio, eso quema otro código y alarga el límite.`);
              cerrarParaEsperar();
              return;
            }
            console.error('⚠️ No pude pedir el código:', err.message, '— uso QR.');
            qrcode.generate(qr, { small: true });
          });
        }
      } else if (!usarPairing) {
        console.log('📱 Escanea este QR con WhatsApp > Dispositivos vinculados:');
        qrcode.generate(qr, { small: true });
      }
      // Con pairing activo, los QR siguientes se ignoran a propósito.
    }

    if (connection === 'open') {
      // Conexión buena: el contador de reintentos vuelve a cero,
      // ya hay sesión y el castigo por rate-overlimit se limpia.
      intentosRecon = 0;
      esperandoVinculacion = false;
      frenoPairing.limpiar();
      if (temporizadorRecon) { clearTimeout(temporizadorRecon); temporizadorRecon = null; }
      console.log('✅ Conectado a WhatsApp. El bot ya está vivo.');
      // Respaldo automático de datos a su propio chat (para hosts
      // sin disco persistente). Solo se programa una vez por proceso.
      programarRespaldoAuto(sock, config);
    }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      console.log(`❌ Conexión cerrada (código ${code}).`);
      // Si el emparejamiento ya terminó (registered=true) aunque la
      // conexión aún no abra, ya no estamos esperando vinculación:
      // el 515 de reinicio post-vinculación reconecta corto, como
      // siempre. Solo lo no vinculado espera largo.
      const yaRegistrado = !!(state.creds.registered
        || (sock.authState && sock.authState.creds && sock.authState.creds.registered));
      esperandoVinculacion = usarPairing && !yaRegistrado;

      // Cierres que EXIGEN volver a autenticar: no reintentar,
      // reintentar solo pelearía con la sesión o entraría en bucle.
      if (code === DisconnectReason.loggedOut) {
        console.log('🔑 Sesión cerrada. Borra la carpeta ./auth_info y vuelve a conectar (QR o código, según USE_PAIRING_CODE).');
        // Sin sesión vinculada no se sale del proceso: salir haría
        // que el host relance pidiendo otro código. Se espera largo
        // y se reintenta (en host efímero auth_info se borra solo
        // en el siguiente despliegue).
        if (esperandoVinculacion) agendarReconexion('loggedOut sin sesión');
        return;
      }
      if (code === DisconnectReason.badSession) {
        console.log('🔑 Sesión inválida (badSession). Borra ./auth_info y conecta de nuevo (QR o código).');
        if (esperandoVinculacion) agendarReconexion('badSession sin sesión');
        return;
      }
      if (code === DisconnectReason.connectionReplaced) {
        console.log('🔑 Otra sesión tomó tu lugar (abriste WhatsApp en otro lado). No reconecto para no pelear con ella.');
        return;
      }
      // restartRequired (515): el servidor pide reiniciar, reintento corto.
      if (code === DisconnectReason.restartRequired) {
        console.log('🔄 El servidor pidió reiniciar la conexión.');
        agendarReconexion('restartRequired');
        return;
      }
      // El resto (428, 515 genérico, 408 timeout, pérdida de red):
      // temporales, reintentar con backoff.
      agendarReconexion(`código ${code}`);
    }
  });

  // ---- Mensajes entrantes ----
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
      try {
        // Ignorar mensajes de estado / broadcast.
        if (msg.key.remoteJid === 'status@broadcast') continue;
        if (!msg.message) continue;
        // Mensajes temporales / ver una vez: se desenvuelven una sola vez aquí
        // para que texto, menciones y citas funcionen igual en todos los módulos.
        msg.message = desenvolverMensaje(msg.message);

        const jid = msg.key.remoteJid;
        const isGroup = jid.endsWith('@g.us');
        if (isGroup && config.IGNORE_GROUPS) continue;

        // El que manda puede venir en @lid: Baileys 7 trae la otra
        // identidad en msg.key.participantAlt (grupos) /
        // remoteJidAlt (privado). remitenteDe prefiere el número
        // de teléfono; si no viene, el ID tal cual.
        const sender = remitenteDe(msg.key) || jid;
        const numeroSender = sender.split('@')[0].split(':')[0];
        // Clave canónica del chat para !bot on/off: un privado en
        // @lid y el mismo en @s.whatsapp.net son UN chat (el puente
        // viene en remoteJidAlt), no dos estados partidos.
        const claveChat = botestado.claveChatDe(msg.key) || jid;
        // Dueño ANTES de pedir metadatos (salida de emergencia de
        // !bot on: si groupMetadata falla, el dueño no queda
        // bloqueado): fromMe (la propia cuenta del bot) o su
        // teléfono en la clave. Si solo trae @lid, el participante
        // del grupo lo puentea más abajo, tras los metadatos.
        let esDueno = esDuenoDe(msg.key, null, config.OWNER_NUMBER);

        // Texto una sola vez (antes se extraía dos veces por mensaje).
        const textoCrudo = extraerTexto(msg);
        const esComando = textoCrudo.startsWith(config.PREFIX);

        // Mensajes propios: el bot corre en el número del dueño,
        // así que los comandos del dueño llegan como fromMe y antes
        // se ignoraban todos. Ahora pasan solo si son del dueño Y
        // son comandos: las respuestas del propio bot también son
        // fromMe, pero no traen prefijo, así que no se contestan
        // a sí mismas ni le farmean XP al dueño.
        if (msg.key.fromMe && (!esDueno || !esComando)) continue;

        // Bot apagado en este chat (!bot off): silencio total.
        // No antispam, no XP, no AFK, no comandos: lo único que
        // pasa es !bot on para prenderlo de vuelta (commands.js
        // revisa que lo pida un admin o el dueño; en privado,
        // solo el dueño).
        const botApagado = !botestado.estaPrendido(claveChat);
        if (botestado.silencioTotal(claveChat, textoCrudo, config.PREFIX)) continue;
        // Con el bot apagado solo puede llegar !bot on: no pasa por
        // antispam/mute/antilink/XP/AFK (silencio total, ni farmea
        // nivel), y si no es admin/dueño commands.js lo ignora en
        // silencio. El dueño ni necesita metadatos para prenderlo.
        const esBotOnApagado = botApagado && botestado.esComandoBotOn(textoCrudo, config.PREFIX);

        // ¿Hace falta saber quién es admin? Solo si es un comando,
        // si el antilink está activo en este grupo, o si el modo
        // GROUP_ONLY_ADMINS está prendido. Antes se pedía
        // groupMetadata() en CADA mensaje de grupo: ahora se pide
        // solo cuando hace falta y con caché de 45s (groupmeta.js).
        let antilinkActivo = isGroup && !esDueno && !esBotOnApagado && esAntilinkActivo(jid);
        const necesitaMeta = isGroup && !(esBotOnApagado && esDueno)
          && (esComando || antilinkActivo || config.GROUP_ONLY_ADMINS);
        let isAdmin = false;
        let isBotAdmin = false;
        let metaGrupo = null;
        if (necesitaMeta) {
          try {
            metaGrupo = await obtenerMetaGrupo(sock, jid);
            // Admin/dueño por cualquier identidad del participante
            // (id @lid o teléfono, lid, jid, phoneNumber): se
            // reconocen aunque el grupo use @lid y el mensaje traiga
            // la otra forma; el dueño @lid no-admin también.
            isAdmin = esAdminDe(metaGrupo.participants, msg.key)
              || esAdminDe(metaGrupo.participants, sender);
            isBotAdmin = esAdminDe(metaGrupo.participants, sock.user?.id);
            if (!esDueno) esDueno = esDuenoDe(msg.key, metaGrupo.participants, config.OWNER_NUMBER);
            if (esDueno) antilinkActivo = false;
          } catch { /* si falla, se trata como no-admin */ }
        }

        // 0) BLOCKLIST siempre vale, aunque ANTISPAM_ENABLED=false
        // (antes solo se revisaba dentro del antispam).
        if (!esDueno && config.BLOCKLIST.some((n) => mismaIdentidad(sender, n))) continue;

        // 1) ANTISPAM PRIMERO — si no pasa, no se procesa.
        // Con ANTISPAM_ENABLED=false se salta la revisión completa:
        // el interruptor general del dueño manda sobre todo, ningún
        // grupo lo puede prender por su cuenta. Con el general
        // prendido, cada grupo usa sus ajustes (!ajuste): límites
        // propios y hasta apagar su antispam (la blocklist de
        // arriba vale igual). En privado van los defaults globales.
        if (config.ANTISPAM_ENABLED && !esBotOnApagado) {
          const ajustesGrupo = isGroup ? ajustesMod.ajustesEfectivos(jid) : null;
          const revision = revisarMensaje(msg, { isGroup, isAdmin, ajustes: ajustesGrupo });
          if (!revision.allowed) {
            if (revision.action === 'warn' && revision.warnText) {
              // Advertir con delay humano, sin spamear advertencias.
              await delayHumano();
              await sock.sendMessage(jid, { text: revision.warnText }, { quoted: msg });
            }
            // action 'mute' o 'ignore': silencio total, ni leemos el mensaje.
            continue;
          }
        }

        // 1a) MUTEADOS (solo grupos): si el remitente está muteado en
        // este grupo, su mensaje se borra en silencio y no se procesa
        // nada más: ni XP, ni comandos, ni respuesta. Los admins y el
        // dueño nunca pasan por aquí (a un admin solo lo mutea el
        // dueño, y aun así sus mensajes no se borran: el mute es
        // para los demás). El rol solo se consulta cuando hay un
        // mute activo, para no pedir groupMetadata en cada mensaje.
        if (isGroup && !esDueno && !esBotOnApagado) {
          const hastaMute = muteados.estaMuteado(jid, numeroSender);
          if (hastaMute) {
            let adminAhora = isAdmin;
            if (!necesitaMeta) {
              try {
                const metaMute = await obtenerMetaGrupo(sock, jid);
                const partMute = buscarParticipante(metaMute.participants, sender);
                adminAhora = partMute?.admin === 'admin' || partMute?.admin === 'superadmin';
              } catch { adminAhora = false; }
            }
            if (!adminAhora) {
              try { await sock.sendMessage(jid, { delete: msg.key }); } catch { /* mejor esfuerzo */ }
              continue;
            }
          }
        }

        // 1b) ANTILINK (solo grupos): si está activado y un no-admin manda
        // un link, se borra el mensaje y se le avisa. No se procesa nada más.
        // Los admins pueden mandar links, y solo se actúa si el bot es admin
        // (sin admin no puede borrar: antes avisaba igual sin borrar nada).
        if (antilinkActivo && !isAdmin && isBotAdmin && tieneLink(textoCrudo)) {
          try { await sock.sendMessage(jid, { delete: msg.key }); } catch { /* mejor esfuerzo */ }
          await delayHumano();
          await sock.sendMessage(jid, { text: '⚠️ En este grupo el antilink está activado, we. Nada de links.' }, { quoted: msg });
          continue;
        }

        // 1c) XP por mensaje (sube de nivel aunque no sea comando).
        // En chat apagado no suma: el !bot on no farmea nivel.
        const xp = esBotOnApagado ? { subio: false } : nivelMod.agregarXp(numeroSender);
        const extras = [];
        // Aviso de subida de nivel solo en grupos: en privado no
        // se mandan mensajes de niveles (el XP se suma igual y
        // !level sigue respondiendo si lo piden).
        const avisoNivel = nivelMod.avisoSubidaNivel(xp, jid);
        if (avisoNivel) extras.push(avisoNivel);

        // 1d) AFK: si el que escribe estaba AFK, ya volvió.
        // Y si mencionó a alguien AFK, se le avisa en la respuesta.
        // En chat apagado tampoco: silencio total.
        if (!esBotOnApagado && afkMod.quitarAfk(numeroSender)) {
          extras.push('👋 Ya volviste, ya no estás AFK.');
        }
        const mencionados = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
        const afkMencionados = esBotOnApagado ? [] : afkMod.revisarMenciones(mencionados);
        if (afkMencionados.length) {
          extras.push(afkMencionados.map(a => `😴 @${a.numero} está AFK: ${a.motivo}`).join('\n'));
        }

        // 2) Solo comandos con prefijo. Lo demás se ignora a propósito:
        //    responder a TODO es lo que te marca como bot.
        const respuesta = await procesarComando(textoCrudo, {
          esDueno, isGroup, isAdmin, isBotAdmin, sender, jid, claveChat, sock, msg, metaGrupo,
        });

        // Si no era comando, solo mandamos los avisos (nivel / AFK), si hay.
        if (!respuesta) {
          if (!extras.length) continue;
          if (config.SHOW_TYPING) await sock.sendPresenceUpdate('composing', jid);
          await delayHumano();
          await sock.sendMessage(jid, { text: extras.join('\n\n') }, { quoted: msg });
          if (config.SHOW_TYPING) await sock.sendPresenceUpdate('paused', jid);
          continue;
        }

        // 3) Delay humano + "escribiendo..." antes de responder.
        if (config.SHOW_TYPING) {
          await sock.sendPresenceUpdate('composing', jid);
        }
        await delayHumano();

        const textoRespuesta = typeof respuesta === 'string' ? respuesta : respuesta.text;
        const menciones = typeof respuesta === 'string' ? undefined : respuesta.mentions;
        const imagen = typeof respuesta === 'object' && respuesta.image ? respuesta.image : null;
        const video = typeof respuesta === 'object' && respuesta.video ? respuesta.video : null;
        const documento = typeof respuesta === 'object' && respuesta.document ? respuesta.document : null;
        const audio = typeof respuesta === 'object' && respuesta.audio ? respuesta.audio : null;
        const audioMimetype = typeof respuesta === 'object' && respuesta.mimetype ? respuesta.mimetype : 'audio/mp4';
        const sticker = typeof respuesta === 'object' && respuesta.sticker ? respuesta.sticker : null;
        const sonidoSticker = typeof respuesta === 'object' && respuesta.sound ? respuesta.sound : null;
        // El sticker no lleva caption (textoRespuesta viene vacío):
        // los avisos extra (nivel/AFK) van como texto aparte.
        const textoFinal = extras.length
          ? (textoRespuesta ? `${textoRespuesta}\n\n${extras.join('\n')}` : extras.join('\n'))
          : textoRespuesta;
        // Si la respuesta trae imagen (el menú), se manda la foto
        // con el texto de caption. Si la foto no existe, cae a texto.
        // Las imágenes temporales (pins de Pinterest) se borran
        // después de mandarlas, como los videos.
        const imagenTemporal = typeof respuesta === 'object' && respuesta.temporal === true;
        let archivoEnviado = false;
        if (imagen) {
          try {
            const buf = leerImagen(imagen);
            await sock.sendMessage(
              jid,
              { image: buf, caption: textoFinal, ...(menciones ? { mentions: menciones } : {}) },
              { quoted: msg },
            );
            archivoEnviado = true;
          } catch { /* sin foto, se manda solo el texto */ }
          finally { if (imagenTemporal) borrarDescarga(imagen); }
        }
        // Video o documento (descargas con !dl): Baileys lee el
        // archivo en streaming desde disco con { url: ruta }, sin
        // cargarlo todo en RAM (antes eran hasta 100 MB en memoria
        // y Baileys hacía otra copia al cifrar). Se borra después
        // de mandarlo, para no llenar el disco.
        // Como video solo entran mp4 de ~16 MB; más grande o en
        // otro formato va como documento con su mimetype real.
        const archivoVideo = video || documento;
        if (archivoVideo) {
          try {
            const nombre = path.basename(archivoVideo);
            const media = { url: archivoVideo }; // Baileys lo lee en streaming desde disco
            const extra = menciones ? { mentions: menciones } : {};
            if (video) {
              await sock.sendMessage(
                jid,
                { video: media, caption: textoFinal, mimetype: 'video/mp4', ...extra },
                { quoted: msg },
              );
            } else {
              await sock.sendMessage(
                jid,
                { document: media, caption: textoFinal, fileName: nombre, mimetype: (typeof respuesta === 'object' && respuesta.mimetype) || mimePorExtension(archivoVideo), ...extra },
                { quoted: msg },
              );
            }
            archivoEnviado = true;
          } catch (err) {
            console.error('[ERROR] mandando video descargado:', err.message);
            try { await sock.sendMessage(jid, { text: 'Bajé el video pero no pude mandarlo, we. Intenta de nuevo.' }, { quoted: msg }); } catch { /* mejor esfuerzo */ }
          } finally {
            borrarDescarga(archivoVideo);
          }
        }
        // Audio (descargas con !play): m4a se manda como audio para
        // que suene en el chat. Baileys no admite caption en audios,
        // así que el título va como texto aparte. Se borra igual
        // que los videos después de mandarlo.
        if (audio) {
          try {
            const extra = menciones ? { mentions: menciones } : {};
            await sock.sendMessage(
              jid,
              { audio: { url: audio }, mimetype: audioMimetype, ...extra },
              { quoted: msg },
            );
            archivoEnviado = true;
            try { await sock.sendMessage(jid, { text: textoFinal }, { quoted: msg }); } catch { /* mejor esfuerzo */ }
          } catch (err) {
            console.error('[ERROR] mandando audio descargado:', err.message);
            try { await sock.sendMessage(jid, { text: 'Bajé el audio pero no pude mandarlo, we. Intenta de nuevo.' }, { quoted: msg }); } catch { /* mejor esfuerzo */ }
          } finally {
            borrarDescarga(audio);
          }
        }
        // Sticker (!s/!sa): WebP temporal y, si trae sonido, el
        // Ogg Opus va en `sound` (stickers con audio de WhatsApp;
        // Baileys 7.2.3 lo manda nativo). Sin caption: los avisos
        // extra van como texto aparte, igual que el título de !play.
        // borrarDescarga borra la carpeta temporal completa, con
        // el sticker y el sonido adentro.
        if (sticker) {
          try {
            await sock.sendMessage(
              jid,
              {
                sticker: { url: sticker },
                ...(sonidoSticker ? { sound: { url: sonidoSticker } } : {}),
                ...(typeof respuesta === 'object' && respuesta.isAnimated ? { isAnimated: true } : {}),
              },
              { quoted: msg },
            );
            archivoEnviado = true;
            if (textoFinal) {
              try { await sock.sendMessage(jid, { text: textoFinal }, { quoted: msg }); } catch { /* mejor esfuerzo */ }
            }
          } catch (err) {
            console.error('[ERROR] mandando sticker:', err.message);
            try { await sock.sendMessage(jid, { text: 'Hice el sticker pero no pude mandarlo, we. Intenta de nuevo.' }, { quoted: msg }); } catch { /* mejor esfuerzo */ }
            archivoEnviado = true; // ya se avisó; no mandar el texto vacío
          } finally {
            borrarDescarga(sticker);
          }
        }
        if (!archivoEnviado) {
          await sock.sendMessage(
            jid,
            menciones ? { text: textoFinal, mentions: menciones } : { text: textoFinal },
            { quoted: msg },
          );
        }
        if (config.SHOW_TYPING) {
          await sock.sendPresenceUpdate('paused', jid);
        }
      } catch (err) {
        console.error('[ERROR] procesando mensaje:', err.message);
      }
    }
  });

  // ---- Entradas y salidas del grupo ----
  // Bienvenida/despedida, si el admin las prendió con !welcome /
  // !bye. Best-effort: cualquier falla se traga, el bot no se
  // puede caer por saludar. Al propio bot no se le saluda cuando
  // lo agregan a un grupo.
  sock.ev.on('group-participants.update', async ({ id, participants, action }) => {
    try {
      if (!id || !id.endsWith('@g.us')) return;
      // Bot apagado en el grupo: tampoco saluda ni despide.
      if (!botestado.estaPrendido(id)) return;
      for (const participante of participants || []) {
        // Baileys 7 manda los participantes como objetos Contact
        // ({ id, lid?, phoneNumber? }); en la 6 eran strings JID.
        // mismaIdentidad/numeroTelefonoDe ya aceptan el objeto,
        // pero mentions y el split necesitan el JID en string.
        const participanteJid = typeof participante === 'string'
          ? participante
          : (participante.id || participante.phoneNumber || participante.lid || '');
        if (!participanteJid) continue;
        if (sock.user?.id && mismaIdentidad(participante, sock.user.id)) continue;
        const cfg = bienvenida.obtenerConfig(id);
        if (action === 'add' && cfg.welcome.on) {
          const meta = await obtenerMetaGrupo(sock, id).catch(() => null);
          const numero = numeroTelefonoDe(participante, meta?.participants)
            || participanteJid.split('@')[0].split(':')[0];
          const texto = bienvenida.textoBienvenida(numero, meta?.subject || 'el grupo', id);
          await sock.sendMessage(id, { text: texto, mentions: [participanteJid] });
        } else if ((action === 'remove' || action === 'leave') && cfg.bye.on) {
          const meta = await obtenerMetaGrupo(sock, id).catch(() => null);
          const numero = numeroTelefonoDe(participante, meta?.participants)
            || participanteJid.split('@')[0].split(':')[0];
          const texto = bienvenida.textoDespedida(numero, meta?.subject || 'el grupo', id);
          await sock.sendMessage(id, { text: texto, mentions: [participanteJid] });
        }
      }
    } catch { /* saludar nunca debe tumbar el bot */ }
  });

  return sock;
}

// Apagado limpio: volcar al disco lo que el store tenía pendiente
// (XP diferido) antes de salir. Sin esto, el último minuto de XP
// se podía perder al hacer Ctrl+C.
function apagarLimpio(senal) {
  try { flushAll(); } catch { /* mejor esfuerzo */ }
  try { if (sockActual && typeof sockActual.end === 'function') sockActual.end(); } catch { /* mejor esfuerzo */ }
  console.log(`\n👋 Apagando (${senal}). Datos guardados.`);
  process.exit(0);
}

// Arranque: solo cuando se corre con `node index.js`.
// Al hacer require('./index') desde pruebas no se conecta nada.
if (require.main === module) {
  process.on('SIGINT', () => apagarLimpio('SIGINT'));
  process.on('SIGTERM', () => apagarLimpio('SIGTERM'));
  // Limpieza de temporales de descargas huérfanos y chequeo de yt-dlp.
  limpiarDescargasViejas(0); // al inicio no hay descargas activas
  versionYtDlp().then((v) => console.log(v
    ? `[DL] yt-dlp ${v} listo`
    : `[DL] ⚠️ yt-dlp no responde (busqué en: ${binYtDlp()}): revisa YT_DLP_BIN, el build que lo baja a bin/ o pon yt-dlp(.exe) en la carpeta del bot`));
  versionFfmpeg().then((v) => console.log(v
    ? `[STICKER] ${v.split(' Copyright')[0]} listo`
    : `[STICKER] ⚠️ ffmpeg no responde (busqué en: ${binFfmpeg()}): revisa FFMPEG_BIN, el build que lo baja a bin/ o pon ffmpeg(.exe) en la carpeta del bot (sin él, !s/!sa no jalan)`));
  // Imágenes de waifu clasificadas en el sitio: se bajan al iniciar
  // (del repo, donde se sincronizan). Si falla no pasa nada: el bot
  // arranca igual y el roll usa nekos.best en vivo.
  descargarClasificados()
    .then((n) => console.log(`[Waifus] ${n} imagen(es) clasificada(s) lista(s)`))
    .catch((err) => console.log(`[Waifus] sin clasificados por ahora (${err.message})`));
  conectar().catch((err) => {
    console.error('💥 No se pudo iniciar el bot:', err.message);
    agendarReconexion('error de inicio');
  });
}

module.exports = { conectar, agendarReconexion, retrasoRecon, obtenerMetaGrupo };
