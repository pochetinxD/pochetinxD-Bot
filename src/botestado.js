// ============================================
// src/botestado.js — Bot prendido/apagado por chat (!bot on/off)
//
// Cada grupo (y cada chat privado) puede apagar el bot con
// !bot off: en ese chat se ignora todo excepto !bot on, para
// poder prenderlo de vuelta. Por defecto el bot está PRENDIDO
// en todos lados: solo se guardan los chats que alguien apagó
// o prendió explícitamente, en data/bot.json (mismo patrón
// store.js que bienvenida/ajustes, y entra en !respaldo).
//
// Quién puede cambiarlo lo revisa commands.js: admins del
// grupo o el dueño; en privado, solo el dueño.
// ============================================

const { load, save } = require('./store');

const ARCHIVO = 'bot.json';

function estado() {
  // Fail-open: si bot.json está corrupto/ilegible, store.load
  // devuelve el default ({} -> todo prendido) y aparta el archivo
  // roto; una forma rara tampoco apaga nada (solo false explícito).
  const e = load(ARCHIVO, { chats: {} });
  if (!e.chats || typeof e.chats !== 'object' || Array.isArray(e.chats)) e.chats = {};
  return e;
}

// Clave canónica de un chat para data/bot.json. Un privado puede
// llegar como @lid o como @s.whatsapp.net según el mensaje: sin
// canonizar, apagarlo en una forma lo dejaba prendido en la otra
// (estado partido). La canónica es el teléfono; el @lid queda
// como alias espejo: al conocer el puente se sincronizan ambas
// claves, para que un mensaje futuro que traiga solo el @lid (sin
// puente) vea el mismo estado. Acepta un
// jid suelto, la clave del mensaje (remoteJid + remoteJidAlt) o
// una lista de alias. Grupos (@g.us) y broadcast van tal cual.
function sinDispositivo(jid) {
  return typeof jid === 'string' ? jid.replace(/:\d+@/, '@') : '';
}

function aliasDeChat(valor) {
  const crudos = [];
  if (typeof valor === 'string') crudos.push(valor);
  else if (Array.isArray(valor)) crudos.push(...valor);
  else if (valor && typeof valor === 'object') {
    crudos.push(valor.remoteJid, valor.remoteJidAlt, valor.jid, valor.id);
  }
  const alias = [];
  for (const c of crudos) {
    const limpio = sinDispositivo(c);
    if (limpio && limpio.includes('@') && !alias.includes(limpio)) alias.push(limpio);
  }
  return alias;
}

function claveChatDe(valor) {
  const alias = aliasDeChat(valor);
  return alias.find((a) => a.endsWith('@s.whatsapp.net'))
    || alias.find((a) => a.endsWith('@g.us'))
    || alias[0] || '';
}

// ¿El bot está prendido en este chat? Sin jid o sin registro,
// sí: el default es prendido y un valor raro en el archivo
// nunca apaga el bot por accidente (solo un false explícito).
function estaPrendido(chat) {
  const alias = aliasDeChat(chat);
  if (!alias.length) return true;
  const e = estado();
  const chats = e.chats;
  // La canónica (teléfono/grupo) manda; si solo hay registro bajo
  // el alias @lid (se apagó antes de conocer el puente), vale ese.
  const clave = claveChatDe(chat);
  let prendido = null;
  if (Object.hasOwn(chats, clave)) prendido = chats[clave]?.on !== false;
  else {
    for (const a of alias) {
      if (Object.hasOwn(chats, a)) { prendido = chats[a]?.on !== false; break; }
    }
  }
  if (prendido === null) return true;
  // Puente conocido en este mensaje: espejar el estado a todos los
  // alias, para que el próximo mensaje con solo @lid (o solo
  // teléfono) no vea el estado partido.
  if (alias.length > 1 && alias.some((a) => chats[a]?.on !== prendido)) {
    for (const a of alias) chats[a] = { on: prendido };
    save(ARCHIVO, e);
  }
  return prendido;
}

// Prende/apaga el bot en un chat y lo guarda de inmediato
// (es un interruptor, no XP: no se puede perder al reiniciar).
function ponerBot(chat, activo) {
  const clave = claveChatDe(chat);
  if (!clave) return estaPrendido(chat);
  const e = estado();
  // Canónica y alias espejo con el mismo valor: así el estado se
  // ve igual llegue el privado como @lid o como teléfono.
  for (const a of aliasDeChat(chat)) e.chats[a] = { on: !!activo };
  save(ARCHIVO, e);
  return !!activo;
}

// ¿Este mensaje se corta en silencio total (sin antispam, XP,
// AFK ni comandos) por bot apagado? Solo pasa !bot on; quién lo
// puede prender lo revisan index.js/commands.js, y un no
// autorizado también se ignora en silencio (solo log).
function silencioTotal(chat, texto, prefijo) {
  return !estaPrendido(chat) && !esComandoBotOn(texto, prefijo);
}

// ¿Este texto es el comando para prender el bot? Es el ÚNICO
// que pasa cuando el bot está apagado en un chat, así que la
// detección vive aquí y la comparten index.js (que corta el
// mensaje antes de antispam/XP/bienvenida) y commands.js.
function esComandoBotOn(texto, prefijo) {
  if (typeof texto !== 'string' || !prefijo) return false;
  const t = texto.trim();
  if (!t.startsWith(prefijo)) return false;
  const partes = t.slice(prefijo.length).trim().split(/\s+/);
  return (partes[0] || '').toLowerCase() === 'bot'
    && ['on', 'encender'].includes((partes[1] || '').toLowerCase());
}

module.exports = { ARCHIVO, estaPrendido, ponerBot, esComandoBotOn, claveChatDe, aliasDeChat, silencioTotal };
