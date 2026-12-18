// ============================================
// src/group.js — Comandos de grupo (Baileys, sin APIs externas)
//
// Acciones de admin, avisos y antilink. Todo con la API de
// Baileys y JSON local (data/warns.json, data/antilink.json).
//
// Ojo: !tagall y !tag mencionan en masa, así que son solo para
// admins y comparten un cooldown por grupo (ajustable con
// !ajuste tagcooldown, default 60s), no se toca el antispam
// general. !tag menciona solo a los que empiezan con cierto
// prefijo numérico (ej. +52, o lista +52,+1) con un texto.
//
// Estabilidad (auditoría 2026-11-26):
// - Nadie puede expulsar por accidente al dueño, al bot, al
//   creador del grupo (superadmin) ni —salvo el dueño— a un
//   admin. Los avisos a un admin nunca terminan en expulsión.
// - Cada acción admin valida permisos ANTES de llamar a Baileys
//   y revisa que el objetivo siga en el grupo.
// - infoGrupo / mencionarATodos ya no tiran excepciones sin
//   atrapar: devuelven un mensaje amable y el bot sigue vivo.
// - El cooldown de !tag/!tagall se poda: el Map ya no crece sin fin.
// ============================================

const { load, save } = require('./store');
const { obtenerMetaGrupo, mismaIdentidad, buscarParticipante, numeroTelefonoDe } = require('./groupmeta');
const ajustes = require('./ajustes');
const config = require('../config');

const ARCHIVO_AVISOS = 'warns.json';
const ARCHIVO_ANTILINK = 'antilink.json';

// Cooldown de !tag/!tagall por grupo (solo en memoria, compartido:
// usar uno bloquea el otro). La duración sale de los ajustes del
// grupo (!ajuste tagcooldown, default 60s).
const ultimoTag = new Map();

function numeroDe(jid) {
  return (jid || '').split('@')[0].split(':')[0];
}

// Saca el objetivo de un comando: mensaje citado, mención o número escrito.
// Ejemplo: !kick respondiendo un mensaje, !kick @usuario, !kick 5215512345678
// Un JID válido tiene número solo de dígitos antes del @. Lo demás
// ("__proto__", "constructor"...) puede venir de un cliente modificado
// y contaminaría los objetos de data/*.json, así que se descarta.
function jidSeguro(jid) {
  if (typeof jid !== 'string') return null;
  const num = jid.split('@')[0].split(':')[0];
  return /^\d{5,20}$/.test(num) ? jid : null;
}

function objetivo(msg, args = []) {
  const ctx = msg?.message?.extendedTextMessage?.contextInfo;
  const citado = jidSeguro(ctx?.participant);
  if (citado) return citado;
  const mencionado = jidSeguro(ctx?.mentionedJid?.[0]);
  if (mencionado) return mencionado;
  const num = (args[0] || '').replace(/\D/g, '');
  if (num.length >= 7) return `${num}@s.whatsapp.net`;
  return null;
}

function tieneLink(texto) {
  return /https?:\/\/[^\s]+|www\.[^\s]+/i.test(texto || '');
}

// ---- Roles dentro del grupo (usa la caché de groupmeta.js) ----

// Devuelve 'superadmin' | 'admin' | null para un JID.
// metaGrupo viene de index.js; si no viene, se pide a Baileys (con caché).
async function rolEnGrupo(ctx, jid) {
  try {
    let meta = ctx.metaGrupo;
    if (!meta && ctx.sock) meta = await obtenerMetaGrupo(ctx.sock, ctx.jid);
    if (!meta) return null;
    // buscarParticipante compara por id, lid, jid o phoneNumber:
    // el rol se reconoce aunque el grupo use @lid.
    const part = buscarParticipante(meta.participants, jid);
    return part?.admin || null;
  } catch {
    return null;
  }
}

// ¿El objetivo está en el grupo? null = no se pudo comprobar.
async function estaEnGrupo(ctx, jid) {
  try {
    let meta = ctx.metaGrupo;
    if (!meta && ctx.sock) meta = await obtenerMetaGrupo(ctx.sock, ctx.jid);
    if (!meta) return null;
    return (meta.participants || []).some(p => mismaIdentidad(p, jid));
  } catch {
    return null;
  }
}

// Protegidos contra expulsión y mute: el bot, el dueño y el creador del grupo.
// Devuelve un texto con el motivo, o null si no está protegido.
// `accion` es 'kick' | 'mute' | 'demote' | 'warn'.
async function protegido(ctx, objetivoJid, accion) {
  // mismaIdentidad: el bot / dueño se reconoce aunque venga en @lid.
  if (ctx.sock?.user?.id && mismaIdentidad(objetivoJid, ctx.sock.user.id)) return 'al bot no, we';
  if (mismaIdentidad(objetivoJid, config.OWNER_NUMBER)) return 'al dueño no se le toca, we';
  const rol = await rolEnGrupo(ctx, objetivoJid);
  if (rol === 'superadmin') return 'es el creador del grupo, no se le toca';
  if ((accion === 'kick' || accion === 'mute') && rol === 'admin' && !ctx.esDueno) {
    return accion === 'mute'
      ? 'es admin del grupo: solo el dueño puede mutear a un admin'
      : 'es admin del grupo: solo el dueño puede expulsar a un admin';
  }
  if (accion === 'demote' && rol !== 'admin' && rol !== 'superadmin') {
    return 'ni es admin, we';
  }
  return null;
}

// ---- Antilink (por grupo) ----

function esAntilinkActivo(jidGrupo) {
  return !!load(ARCHIVO_ANTILINK, { groups: {} }).groups[jidGrupo];
}

function cambiarAntilink(jidGrupo, activo) {
  const e = load(ARCHIVO_ANTILINK, { groups: {} });
  e.groups[jidGrupo] = !!activo;
  save(ARCHIVO_ANTILINK, e);
  return !!activo;
}

// ---- Avisos (warns) ----

function estadoAvisos() {
  return load(ARCHIVO_AVISOS, { groups: {} });
}

function guardarAvisos(e) {
  save(ARCHIVO_AVISOS, e);
}

// Suma un aviso. Al llegar al límite, intenta expulsar (si el bot es admin).
// A un admin / creador / dueño / bot NUNCA se le expulsa por avisos:
// se registra el aviso y se avisa, pero no hay expulsión.
async function advertir(ctx, objetivoJid, motivo) {
  const num = numeroDe(objetivoJid);
  if (ctx.sock?.user?.id && mismaIdentidad(objetivoJid, ctx.sock.user.id)) return 'Al bot no se le pone aviso, we.';
  if (mismaIdentidad(objetivoJid, config.OWNER_NUMBER)) return 'Al dueño no se le pone aviso, we.';
  const rol = await rolEnGrupo(ctx, objetivoJid);
  if (rol === 'superadmin') return 'Es el creador del grupo, no se le pone aviso.';
  const esAdminProtegido = rol === 'admin';

  const e = estadoAvisos();
  const gid = ctx.jid;
  e.groups[gid] = e.groups[gid] || {};
  const reg = e.groups[gid][num] || { count: 0, razones: [] };
  reg.count += 1;
  reg.razones.push(motivo);
  e.groups[gid][num] = reg;
  guardarAvisos(e);

  if (reg.count >= config.WARN_LIMIT) {
    if (esAdminProtegido) {
      return { text: `⚠️ @${num} llegó a ${config.WARN_LIMIT} avisos, pero es admin y no lo expulso.`, mentions: [objetivoJid] };
    }
    if (ctx.isBotAdmin) {
      try {
        await ctx.sock.groupParticipantsUpdate(gid, [objetivoJid], 'remove');
      } catch {
        return `Llegó a ${config.WARN_LIMIT} avisos, pero no pude expulsarlo (¿me quitaron admin?).`;
      }
      delete e.groups[gid][num];
      guardarAvisos(e);
      return { text: `⛔ @${num} llegó a ${config.WARN_LIMIT} avisos y fue expulsado.`, mentions: [objetivoJid] };
    }
    return { text: `⚠️ @${num} llegó a ${config.WARN_LIMIT} avisos, pero no soy admin y no lo puedo expulsar.`, mentions: [objetivoJid] };
  }
  return { text: `⚠️ Aviso ${reg.count}/${config.WARN_LIMIT} para @${num}: ${motivo}`, mentions: [objetivoJid] };
}

function verAvisos(jidGrupo) {
  const lista = estadoAvisos().groups[jidGrupo] || {};
  const entradas = Object.entries(lista);
  if (!entradas.length) return 'Nadie tiene avisos en este grupo. Todo tranqui.';
  const lineas = entradas
    .sort((a, b) => b[1].count - a[1].count)
    .map(([num, r]) => `• @${num}: ${r.count} aviso(s) — último: ${r.razones[r.razones.length - 1] || 'sin motivo'}`);
  return ['⚠️ *Avisos del grupo*', '', ...lineas].join('\n');
}

function quitarAviso(jidGrupo, objetivoJid) {
  const e = estadoAvisos();
  const num = numeroDe(objetivoJid);
  const reg = e.groups[jidGrupo] && e.groups[jidGrupo][num];
  if (!reg) return 'Ese usuario no tiene avisos, we.';
  reg.count -= 1;
  reg.razones.pop();
  if (reg.count <= 0) delete e.groups[jidGrupo][num];
  guardarAvisos(e);
  return { text: `Le quité un aviso a @${num}. Le quedan ${Math.max(0, reg.count)}.`, mentions: [objetivoJid] };
}

// ---- Acciones de admin ----

async function expulsar(ctx, objetivoJid) {
  const num = numeroDe(objetivoJid);
  if (mismaIdentidad(objetivoJid, ctx.sender)) return 'No te puedes expulsar a ti mismo, we.';
  const motivoProtegido = await protegido(ctx, objetivoJid, 'kick');
  if (motivoProtegido) return `No puedo expulsarlo: ${motivoProtegido}.`;
  const enGrupo = await estaEnGrupo(ctx, objetivoJid);
  if (enGrupo === false) return 'Esa persona ya no está en el grupo, we.';
  try {
    await ctx.sock.groupParticipantsUpdate(ctx.jid, [objetivoJid], 'remove');
    return { text: `👢 Expulsé a @${num} del grupo.`, mentions: [objetivoJid] };
  } catch {
    return 'No pude expulsarlo. Revisa que yo sea admin y que esa persona siga en el grupo.';
  }
}

async function promover(ctx, objetivoJid) {
  const num = numeroDe(objetivoJid);
  const rol = await rolEnGrupo(ctx, objetivoJid);
  if (rol === 'admin' || rol === 'superadmin') return `@${num} ya es admin, we.`;
  try {
    await ctx.sock.groupParticipantsUpdate(ctx.jid, [objetivoJid], 'promote');
    return { text: `⬆️ @${num} ahora es admin del grupo.`, mentions: [objetivoJid] };
  } catch {
    return 'No pude promoverlo. Revisa que yo sea admin.';
  }
}

async function degradar(ctx, objetivoJid) {
  const num = numeroDe(objetivoJid);
  if (ctx.sock?.user?.id && mismaIdentidad(objetivoJid, ctx.sock.user.id)) return 'No me puedo quitar admin a mí mismo, we.';
  if (mismaIdentidad(objetivoJid, config.OWNER_NUMBER)) return 'Al dueño no se le quita nada, we.';
  const rol = await rolEnGrupo(ctx, objetivoJid);
  if (rol === 'superadmin') return 'Es el creador del grupo, no se le quita nada.';
  if (rol !== 'admin') return 'Esa persona ni es admin, we.';
  try {
    await ctx.sock.groupParticipantsUpdate(ctx.jid, [objetivoJid], 'demote');
    return { text: `⬇️ @${num} ya no es admin.`, mentions: [objetivoJid] };
  } catch {
    return 'No pude degradarlo. Revisa que yo sea admin.';
  }
}

// ---- !tagall / !tag (menciones en masa, cooldown compartido) ----

// Segundos de cooldown del grupo según sus ajustes.
function cooldownTagSegundos(gid) {
  const seg = ajustes.ajustesEfectivos(gid).tagcooldown;
  return Number.isFinite(seg) && seg >= 0 ? seg : 60;
}

// Cuánto falta para poder volver a mencionar en masa (ms, 0 = ya).
// De paso poda el Map: entradas más viejas que el cooldown máximo
// (3600s) y tope de 100 grupos, para que no crezca sin fin.
function esperaTagMs(gid, ahora = Date.now()) {
  for (const [g, at] of ultimoTag) {
    if (ahora - at > 3600 * 1000) ultimoTag.delete(g);
  }
  if (ultimoTag.size > 100) {
    const masViejo = [...ultimoTag.entries()].sort((a, b) => a[1] - b[1])[0];
    if (masViejo) ultimoTag.delete(masViejo[0]);
  }
  const ultimo = ultimoTag.get(gid) || 0;
  return Math.max(0, ultimo + cooldownTagSegundos(gid) * 1000 - ahora);
}

function marcarTag(gid, ahora = Date.now()) {
  ultimoTag.set(gid, ahora);
}

// Para pruebas: olvidar los cooldowns sin reiniciar el proceso.
function resetCooldownTag() {
  ultimoTag.clear();
}

async function mencionarATodos(ctx) {
  const espera = esperaTagMs(ctx.jid);
  if (espera > 0) return `⏳ Espera ${Math.ceil(espera / 1000)}s para otro tag, we.`;
  try {
    let meta = ctx.metaGrupo;
    if (!meta) meta = await obtenerMetaGrupo(ctx.sock, ctx.jid);
    // Al bot no se le menciona: se reconoce por cualquier identidad (@lid o teléfono).
    const miembros = meta.participants.filter(p => !mismaIdentidad(p, ctx.sock.user?.id));
    marcarTag(ctx.jid);
    const texto = ['📣 *Atención a todos*', '', ...miembros.map(p => `@${numeroDe(p.id)}`)].join('\n');
    return { text: texto, mentions: miembros.map(p => p.id) };
  } catch {
    return 'No pude sacar la lista del grupo. Inténtalo de nuevo en un rato.';
  }
}

// Un prefijo válido: + opcional y de 1 a 6 dígitos. Es literal:
// +1 = zona EE.UU./Canadá, +97 = bloque 970-977, +52155 afina más.
const RE_PREFIJO = /^\+?\d{1,6}$/;
const MAX_PREFIJOS_TAG = 10;
const MAX_TEXTO_TAG = 1000;

// Saca prefijos y texto de los args de !tag:
//   !tag +52 <texto>        -> prefijos ['52']
//   !tag +52,+1 <texto>     -> prefijos ['52', '1']
//   !tag +52, +1 <texto>    -> igual (coma y espacio)
// Devuelve { prefijos, texto } o { error } con el mensaje de uso.
function extraerTag(args = []) {
  const uso = `Uso: ${config.PREFIX}tag +52 <texto> — menciona solo a los que empiezan con ese prefijo. Lista: ${config.PREFIX}tag +52,+1 <texto>.`;
  if (!args.length) return { error: uso };
  const prefijos = [];
  let i = 0;
  // Tokens de prefijo: el primero siempre, y los siguientes solo
  // si el anterior terminó en coma (así el texto puede empezar
  // con un número sin que se lo coma como prefijo).
  while (i < args.length) {
    const token = args[i];
    const terminaEnComa = token.endsWith(',');
    const partes = token.split(',').filter(Boolean);
    if (!partes.length || !partes.every(p => RE_PREFIJO.test(p))) break;
    for (const p of partes) {
      const limpio = p.replace('+', '');
      if (!prefijos.includes(limpio)) prefijos.push(limpio);
    }
    i++;
    if (!terminaEnComa) break;
  }
  if (!prefijos.length) return { error: uso };
  if (prefijos.length > MAX_PREFIJOS_TAG) {
    return { error: `Máximo ${MAX_PREFIJOS_TAG} prefijos por tag, we. No te pases.` };
  }
  const texto = args.slice(i).join(' ').trim();
  if (!texto) return { error: `Te faltó el texto, we. ${uso}` };
  if (texto.length > MAX_TEXTO_TAG) {
    return { error: `Ese texto está muy largo para un tag, we (máx ${MAX_TEXTO_TAG} caracteres).` };
  }
  return { prefijos, texto };
}

// Filtra participantes por prefijo de teléfono. Al bot se le
// excluye; quien solo se conoce por @lid (sin teléfono) se
// salta y se cuenta aparte, porque no hay forma de saber su
// región y eso no se inventa.
function filtrarPorPrefijo(participantes, prefijos, botId) {
  const mencionados = [];
  let saltadosSinNumero = 0;
  for (const p of participantes || []) {
    if (botId && mismaIdentidad(p, botId)) continue;
    const numero = numeroTelefonoDe(p, participantes);
    if (!numero) {
      saltadosSinNumero++;
      continue;
    }
    if (prefijos.some(pre => numero.startsWith(pre))) {
      mencionados.push({ id: p.id, numero });
    }
  }
  return { mencionados, saltadosSinNumero };
}

async function mencionarPorPrefijo(ctx, args = []) {
  const { prefijos, texto, error } = extraerTag(args);
  if (error) return error;
  const espera = esperaTagMs(ctx.jid);
  if (espera > 0) return `⏳ Espera ${Math.ceil(espera / 1000)}s para otro tag, we.`;
  let meta;
  try {
    meta = ctx.metaGrupo;
    if (!meta) meta = await obtenerMetaGrupo(ctx.sock, ctx.jid);
  } catch {
    return 'No pude sacar la lista del grupo. Inténtalo de nuevo en un rato.';
  }
  const { mencionados, saltadosSinNumero } = filtrarPorPrefijo(
    meta.participants, prefijos, ctx.sock.user?.id,
  );
  const listaPrefijos = prefijos.map(p => `+${p}`).join(', ');
  if (!mencionados.length) {
    // Sin mención vacía y sin gastar el cooldown: no se mencionó a nadie.
    const notaSaltados = saltadosSinNumero
      ? ` (${saltadosSinNumero} sin número conocido se saltaron)`
      : '';
    return `Nadie en el grupo empieza con ${listaPrefijos}, we${notaSaltados}. No mandé nada.`;
  }
  marcarTag(ctx.jid);
  // Menciones como en mencionarATodos: @<id> en el texto y el id
  // en mentions (la pareja que WhatsApp reconoce, también en
  // grupos @lid). El filtro sí fue por número de teléfono.
  const lineas = [
    `📣 ${texto}`,
    '',
    ...mencionados.map(m => `@${numeroDe(m.id)}`),
    '',
    `— ${mencionados.length} mencionado(s) de ${listaPrefijos}${saltadosSinNumero ? ` · ${saltadosSinNumero} sin número conocido se saltaron` : ''}`,
  ];
  return { text: lineas.join('\n'), mentions: mencionados.map(m => m.id) };
}

async function infoGrupo(ctx) {
  try {
    let meta = ctx.metaGrupo;
    if (!meta) meta = await obtenerMetaGrupo(ctx.sock, ctx.jid);
    const admins = meta.participants.filter(p => p.admin).length;
    const fecha = meta.creation
      ? new Date(meta.creation * 1000).toLocaleDateString('es-MX')
      : 'desconocida';
    const desc = (meta.desc || 'sin descripción').slice(0, 200);
    return [
      `👥 *${meta.subject || 'Grupo'}*`,
      '',
      `Miembros: ${meta.participants.length} (${admins} admins)`,
      `Creado: ${fecha}`,
      `ID: ${meta.id}`,
      '',
      `Descripción: ${desc}`,
    ].join('\n');
  } catch {
    return 'No pude sacar la info del grupo. Inténtalo de nuevo en un rato.';
  }
}

async function abrirGrupo(ctx) {
  try {
    await ctx.sock.groupSettingUpdate(ctx.jid, 'not_announcement');
    return '🔓 Grupo abierto: ya todos pueden escribir.';
  } catch {
    return 'No pude abrir el grupo. ¿Soy admin?';
  }
}

async function cerrarGrupo(ctx) {
  try {
    await ctx.sock.groupSettingUpdate(ctx.jid, 'announcement');
    return '🔒 Grupo cerrado: solo los admins pueden escribir.';
  } catch {
    return 'No pude cerrar el grupo. ¿Soy admin?';
  }
}

async function enlaceGrupo(ctx) {
  try {
    const code = await ctx.sock.groupInviteCode(ctx.jid);
    return `🔗 Link del grupo:\nhttps://chat.whatsapp.com/${code}`;
  } catch {
    return 'No pude sacar el link. ¿Soy admin?';
  }
}

module.exports = {
  numeroDe, objetivo, tieneLink,
  esAntilinkActivo, cambiarAntilink,
  advertir, verAvisos, quitarAviso,
  expulsar, promover, degradar,
  mencionarATodos, mencionarPorPrefijo, extraerTag, filtrarPorPrefijo,
  esperaTagMs, resetCooldownTag,
  infoGrupo, abrirGrupo, cerrarGrupo, enlaceGrupo,
  rolEnGrupo, estaEnGrupo, protegido,
};
