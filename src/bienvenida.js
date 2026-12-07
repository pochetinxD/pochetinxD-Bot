// ============================================
// src/bienvenida.js — Bienvenida y despedida de grupo
//
// Cuando alguien entra o sale de un grupo, el bot lo saluda
// o lo despide, si el admin lo prendió con !welcome / !bye.
// Todo local en data/bienvenida.json, sin APIs externas.
//
// El texto se cambia con !setwelcome / !setbye y admite dos
// marcadores: @usuario (el número del que entra/sale) y
// @grupo (el nombre del grupo).
// ============================================

const { load, save } = require('./store');

const ARCHIVO = 'bienvenida.json';
const MAX_TEXTO = 500; // el texto propio no puede ser un testamento

const TEXTO_BIENVENIDA = '👋 ¡Órale @usuario! Bienvenido a @grupo, we. Pásale, siéntete en casa.';
const TEXTO_DESPEDIDA = '👋 @usuario se salió de @grupo. Ni modo, we, que le vaya bien.';

function estado() {
  return load(ARCHIVO, { groups: {} });
}

function guardar(e) {
  save(ARCHIVO, e);
}

// Config del grupo, creándola si no existe (todo apagado).
function grupoDe(e, gid) {
  e.groups[gid] = e.groups[gid] || { welcome: { on: false, text: '' }, bye: { on: false, text: '' } };
  return e.groups[gid];
}

// Config de un grupo (copia plana, con defaults si no existe).
function obtenerConfig(gid) {
  const g = estado().groups[gid];
  return {
    welcome: { on: !!g?.welcome?.on, text: g?.welcome?.text || '' },
    bye: { on: !!g?.bye?.on, text: g?.bye?.text || '' },
  };
}

function ponerBienvenida(gid, activo) {
  const e = estado();
  grupoDe(e, gid).welcome.on = !!activo;
  guardar(e);
  return !!activo;
}

function ponerDespedida(gid, activo) {
  const e = estado();
  grupoDe(e, gid).bye.on = !!activo;
  guardar(e);
  return !!activo;
}

function ponerTextoBienvenida(gid, texto) {
  const e = estado();
  const g = grupoDe(e, gid);
  g.welcome.text = String(texto || '').slice(0, MAX_TEXTO);
  guardar(e);
  return g.welcome.text;
}

function ponerTextoDespedida(gid, texto) {
  const e = estado();
  const g = grupoDe(e, gid);
  g.bye.text = String(texto || '').slice(0, MAX_TEXTO);
  guardar(e);
  return g.bye.text;
}

function rellenar(texto, numero, nombreGrupo) {
  return String(texto || '')
    .replaceAll('@usuario', numero)
    .replaceAll('@grupo', nombreGrupo);
}

// Texto final para mandar: el propio del grupo si lo tiene, si no
// el de siempre. `gid` es opcional: sin él, sale el de siempre.
function textoBienvenida(numero, nombreGrupo, gid) {
  const cfg = gid ? obtenerConfig(gid) : null;
  return rellenar(cfg?.welcome?.text || TEXTO_BIENVENIDA, numero, nombreGrupo);
}

function textoDespedida(numero, nombreGrupo, gid) {
  const cfg = gid ? obtenerConfig(gid) : null;
  return rellenar(cfg?.bye?.text || TEXTO_DESPEDIDA, numero, nombreGrupo);
}

// Resumen para !viewconf: bienvenida, despedida y antilink.
function verConfig(gid, antilinkActivo) {
  const cfg = obtenerConfig(gid);
  return [
    '⚙️ *Config del grupo*',
    '',
    `👋 Bienvenida: ${cfg.welcome.on ? 'activada ✅' : 'desactivada ❌'}`,
    `   Texto: ${cfg.welcome.text || `${TEXTO_BIENVENIDA} (por defecto)`}`,
    `👋 Despedida: ${cfg.bye.on ? 'activada ✅' : 'desactivada ❌'}`,
    `   Texto: ${cfg.bye.text || `${TEXTO_DESPEDIDA} (por defecto)`}`,
    `🔗 Antilink: ${antilinkActivo ? 'activado ✅' : 'desactivado ❌'}`,
  ].join('\n');
}

module.exports = {
  ARCHIVO, MAX_TEXTO, TEXTO_BIENVENIDA, TEXTO_DESPEDIDA,
  obtenerConfig, ponerBienvenida, ponerDespedida,
  ponerTextoBienvenida, ponerTextoDespedida,
  textoBienvenida, textoDespedida, verConfig,
};
