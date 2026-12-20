// ============================================
// src/respaldo.js — Respaldo y restauración de datos
//
// Para qué: en hosts sin disco persistente (ej. Render gratis)
// cada reinicio borra data/. El bot se manda solo un archivo
// de respaldo a su propio chat (el del dueño) y con !restaurar
// los datos vuelven.
//
// Qué se respalda: SOLO los datos de data/ (monedas, niveles,
// gacha, AFK, avisos, antilink, bienvenida, muteados, ajustes
// por grupo y bot prendido/apagado por chat). NUNCA auth_info/ (la sesión de
// WhatsApp): ese archivo es la llave de la cuenta, si se filtra
// te roban el WhatsApp. Si el host borra el disco, la sesión se
// pierde igual y toca volver a vincular con código; el respaldo
// salva los datos, no la sesión.
//
// Sin dependencias nuevas, sin APIs externas: un solo JSON.
// ============================================

const fs = require('fs');
const os = require('os');
const path = require('path');

const config = require('../config');
const store = require('./store');

// Solo estos archivos entran al respaldo. waifus.json es el
// catálogo del repo (no son datos del usuario) y cualquier otro
// nombre se rechaza al restaurar.
const ARCHIVOS_RESPALDO = [
  'afk.json',
  'bot.json',
  'ajustes.json',
  'antilink.json',
  'bienvenida.json',
  'economy.json',
  'gacha.json',
  'level.json',
  'muteados.json',
  'warns.json',
];
const VERSION_RESPALDO = 1;
const MAX_RESPALDO_BYTES = 5 * 1024 * 1024; // 5 MB, los datos son KBs

function esObjetoPlano(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// Contaminación de prototipo: un respaldo armado a mano no puede
// colar claves __proto__/constructor/prototype en ningún nivel.
// Falla cerrado: si algo está anidado más allá del límite, se
// rechaza en vez de dejarlo pasar sin revisar (revisión de Claude).
function tieneClavePeligrosa(v, profundidad = 0) {
  if (profundidad > 10) return true;
  if (!esObjetoPlano(v) && !Array.isArray(v)) return false;
  for (const k of Object.keys(v)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') return true;
    if (tieneClavePeligrosa(v[k], profundidad + 1)) return true;
  }
  return false;
}

function nombreRespaldo(fecha = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `respaldo-pochetinxd-${fecha.getFullYear()}${p(fecha.getMonth() + 1)}${p(fecha.getDate())}-${p(fecha.getHours())}${p(fecha.getMinutes())}.json`;
}

// Arma el respaldo desde data/. Antes vuelca lo pendiente (XP con
// saveSoon) para que el archivo lleve lo último. Archivos que no
// existen o están corruptos se saltan, no rompen el respaldo.
function crearRespaldo(dirDatos = store.DATA_DIR) {
  store.flushAll();
  const archivos = {};
  for (const nombre of ARCHIVOS_RESPALDO) {
    const ruta = path.join(dirDatos, nombre);
    if (!fs.existsSync(ruta)) continue;
    try {
      const datos = JSON.parse(fs.readFileSync(ruta, 'utf8'));
      if (!esObjetoPlano(datos)) continue;
      archivos[nombre] = datos;
    } catch {
      console.warn(`[RESPALDO] ${nombre} está corrupto o no se pudo leer, lo salto.`);
    }
  }
  return {
    app: 'pochetinxd-bot',
    version: VERSION_RESPALDO,
    fecha: new Date().toISOString(),
    archivos,
  };
}

// Valida un respaldo antes de tocar el disco. Devuelve
// { ok: true, archivos } o { ok: false, error }.
function validarRespaldo(obj) {
  if (!esObjetoPlano(obj)) return { ok: false, error: 'el archivo no es un respaldo válido.' };
  if (obj.version !== VERSION_RESPALDO) return { ok: false, error: `versión de respaldo no soportada (${obj.version}).` };
  if (!esObjetoPlano(obj.archivos)) return { ok: false, error: 'el respaldo no trae archivos.' };
  const nombres = Object.keys(obj.archivos);
  if (!nombres.length) return { ok: false, error: 'el respaldo viene vacío.' };
  for (const nombre of nombres) {
    if (!ARCHIVOS_RESPALDO.includes(nombre)) return { ok: false, error: `archivo no permitido: ${nombre}.` };
    if (!esObjetoPlano(obj.archivos[nombre])) return { ok: false, error: `contenido inválido en ${nombre}.` };
  }
  if (tieneClavePeligrosa(obj.archivos)) return { ok: false, error: 'el respaldo trae claves no permitidas.' };
  return { ok: true, archivos: obj.archivos };
}

// Restaura un respaldo ya validado. Usa store.save() para que la
// caché en memoria y el disco queden iguales (escribir el archivo
// a mano dejaría datos viejos en memoria). `guardar` es inyectable
// para las pruebas. Si un archivo falla a la mitad, se devuelve
// el error CON la lista de lo que sí se restauró, para que el
// dueño sepa el estado parcial (revisión de Claude).
function restaurarRespaldo(obj, guardar = store.save) {
  const v = validarRespaldo(obj);
  if (!v.ok) return v;
  store.flushAll();
  const restaurados = [];
  for (const [nombre, datos] of Object.entries(v.archivos)) {
    try {
      guardar(nombre, datos);
      restaurados.push(nombre);
    } catch (err) {
      return { ok: false, error: `falló ${nombre}: ${err.message}`, restaurados };
    }
  }
  return { ok: true, archivos: restaurados };
}

// Copia los datos actuales a <archivo>.previo.bak (una sola copia
// por archivo, se sobreescribe en cada restauración). Se llama
// ANTES de restaurar: si el respaldo trae datos viejos o la
// restauración falla a la mitad, lo anterior sigue en data/ para
// recuperarlo a mano. *.bak está en .gitignore, no se sube al repo.
// Devuelve los nombres copiados.
function copiaPreviaDatos(dirDatos = store.DATA_DIR) {
  store.flushAll();
  const copiados = [];
  for (const nombre of ARCHIVOS_RESPALDO) {
    const origen = path.join(dirDatos, nombre);
    if (!fs.existsSync(origen)) continue;
    try {
      fs.copyFileSync(origen, `${origen}.previo.bak`);
      copiados.push(nombre);
    } catch (err) {
      console.warn(`[RESPALDO] no pude copiar ${nombre} antes de restaurar: ${err.message}`);
    }
  }
  return copiados;
}

function escribirRespaldoTemporal(bundle) {
  const ruta = path.join(os.tmpdir(), nombreRespaldo());
  fs.writeFileSync(ruta, JSON.stringify(bundle, null, 2), 'utf8');
  return ruta;
}

// JID del dueño (el bot corre en su propio número, así que mandar
// al dueño es mandarse a sí mismo). Null si no hay número válido.
function jidDueno() {
  const n = String(config.OWNER_NUMBER || '').replace(/\D/g, '');
  if (n.length < 7) return null;
  return `${n}@s.whatsapp.net`;
}

// Destino del respaldo: primero el JID de la propia cuenta del
// socket (funciona aunque el número venga con LID o formato raro),
// si no, el OWNER_NUMBER configurado (revisión de Claude).
function jidDestinoRespaldo(sock) {
  const propio = sock?.user?.id ? String(sock.user.id).replace(/:\d+@/, '@') : '';
  if (propio && propio.includes('@')) return propio;
  return jidDueno();
}

// Manda el respaldo como documento al chat del dueño y borra el
// temporal (se puede regenerar cuando sea). Si no hay datos que
// respaldar, NO manda nada: un archivo vacío enterraría el último
// respaldo bueno del chat (revisión de Claude). Devuelve
// { ok: true, archivos, nombre } o { ok: false, error }.
async function enviarRespaldo(sock, motivo = 'manual', dirDatos = store.DATA_DIR) {
  const jid = jidDestinoRespaldo(sock);
  if (!jid) return { ok: false, error: 'no hay OWNER_NUMBER configurado.' };
  if (!sock || typeof sock.sendMessage !== 'function') return { ok: false, error: 'sin conexión a WhatsApp.' };
  const bundle = crearRespaldo(dirDatos);
  const cantidad = Object.keys(bundle.archivos).length;
  if (cantidad === 0) return { ok: false, error: 'no hay datos que respaldar.' };
  const rutaTmp = escribirRespaldoTemporal(bundle);
  try {
    const buf = fs.readFileSync(rutaTmp);
    await sock.sendMessage(jid, {
      document: buf,
      fileName: path.basename(rutaTmp),
      mimetype: 'application/json',
      caption: `💾 Respaldo del bot (${cantidad} archivo(s), ${bundle.fecha.slice(0, 10)}). Para restaurarlo, mándame este archivo con !restaurar de caption.`,
    });
    return { ok: true, archivos: cantidad, nombre: path.basename(rutaTmp) };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    try { fs.unlinkSync(rutaTmp); } catch { /* temporal, mejor esfuerzo */ }
  }
}

// Respaldo automático: un primer envío a los 10 min de conectar
// (por si el host reinicia seguido, que siempre haya uno reciente)
// y luego uno cada RESPALDO_CADA_HORAS. Solo se programa una vez
// por proceso aunque la conexión se caiga y vuelva. El timer no
// mantiene vivo el proceso (unref): el socket es lo que lo mantiene.
//
// Ojo (revisión de Claude): en cada reconexión Baileys crea un
// socket NUEVO, así que el socket vivo se guarda en una variable
// de módulo y se actualiza en cada llamada; si `disparar` cerrara
// sobre el socket viejo, los envíos usarían un socket muerto.
// `temporizadorRespaldo` guarda primero el timeout del primer
// envío y luego el intervalo: en Node clearTimeout y clearInterval
// son intercambiables, así que detenerRespaldoAuto() limpia bien
// cualquiera de los dos.
let temporizadorRespaldo = null;
let sockActual = null;

function programarRespaldoAuto(sock, cfg = config) {
  sockActual = sock; // se actualiza siempre, aunque ya haya timer
  if (temporizadorRespaldo) return temporizadorRespaldo;
  if (!cfg.RESPALDO_AUTO) return null;
  // Tope de 7 días: setInterval con más de ~24.8 días (2^31 ms)
  // se dispara de inmediato en bucle (revisión de Claude).
  const cadaHoras = Math.max(1, Math.min(24 * 7, Number(cfg.RESPALDO_CADA_HORAS) || 24));
  const disparar = () => {
    enviarRespaldo(sockActual, 'auto').catch((err) => {
      console.error('[RESPALDO] no pude mandar el respaldo automático:', err.message);
    });
  };
  const primer = setTimeout(() => {
    disparar();
    temporizadorRespaldo = setInterval(disparar, cadaHoras * 3600 * 1000);
    if (temporizadorRespaldo.unref) temporizadorRespaldo.unref();
  }, 10 * 60 * 1000);
  if (primer.unref) primer.unref();
  temporizadorRespaldo = primer;
  return temporizadorRespaldo;
}

function detenerRespaldoAuto() {
  if (temporizadorRespaldo) {
    clearTimeout(temporizadorRespaldo);
    clearInterval(temporizadorRespaldo);
    temporizadorRespaldo = null;
  }
  sockActual = null;
}

module.exports = {
  ARCHIVOS_RESPALDO,
  VERSION_RESPALDO,
  MAX_RESPALDO_BYTES,
  nombreRespaldo,
  crearRespaldo,
  validarRespaldo,
  restaurarRespaldo,
  copiaPreviaDatos,
  escribirRespaldoTemporal,
  jidDueno,
  jidDestinoRespaldo,
  enviarRespaldo,
  programarRespaldoAuto,
  detenerRespaldoAuto,
};
