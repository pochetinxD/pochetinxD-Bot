// ============================================
// src/muteados.js — Mute de grupo por tiempo
//
// Un admin mutea a alguien (!mute) y el bot borra sus mensajes
// en silencio hasta que se le pase el tiempo (default 60 min,
// máx 24h). Todo local en data/muteados.json, sin APIs.
//
// Los expirados se podan al consultar: el archivo no crece
// con mutes viejos que ya no valen.
// ============================================

const { load, save } = require('./store');

const ARCHIVO = 'muteados.json';
const MUTE_DEFAULT_MS = 60 * 60 * 1000; // 60 min
const MUTE_MAX_MS = 24 * 60 * 60 * 1000; // 24h

function estado() {
  return load(ARCHIVO, { groups: {} });
}

function guardar(e) {
  save(ARCHIVO, e);
}

function numeroLimpio(numero) {
  return String(numero || '').replace(/\D/g, '');
}

// '10m' -> 10 min, '1h' -> 1 hora, '30' -> 30 min (sin unidad
// son minutos). Sin nada, el default (60 min). Devuelve
// { ms, capado } o null si no se entiende. '0' o negativos no
// valen; más de 24h se deja en 24h y se avisa con `capado`.
function parseDuracion(texto) {
  if (texto == null || String(texto).trim() === '') return { ms: MUTE_DEFAULT_MS, capado: false };
  const m = String(texto).trim().toLowerCase().match(/^(\d+)\s*(m|min|mins|h|hora|horas)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  const ms = (m[2] || 'm').startsWith('h') ? n * 60 * 60 * 1000 : n * 60 * 1000;
  if (ms > MUTE_MAX_MS) return { ms: MUTE_MAX_MS, capado: true };
  return { ms, capado: false };
}

// Borra los mutes vencidos de un grupo. Devuelve true si podó algo.
function podar(gid) {
  const e = estado();
  const g = e.groups[gid];
  if (!g) return false;
  const ahora = Date.now();
  let podo = false;
  for (const [num, hasta] of Object.entries(g)) {
    if (!Number.isFinite(hasta) || hasta <= ahora) {
      delete g[num];
      podo = true;
    }
  }
  if (podo) guardar(e);
  return podo;
}

function mutear(gid, numero, duracionMs) {
  const num = numeroLimpio(numero);
  if (!num) return null;
  if (!Number.isFinite(duracionMs) || duracionMs <= 0) return null;
  const e = estado();
  e.groups[gid] = e.groups[gid] || {};
  const hastaMs = Date.now() + duracionMs;
  e.groups[gid][num] = hastaMs;
  guardar(e);
  return { numero: num, hastaMs, ms: duracionMs };
}

function desmutear(gid, numero) {
  const num = numeroLimpio(numero);
  const e = estado();
  const g = e.groups[gid];
  if (!g || g[num] == null) return false;
  delete g[num];
  guardar(e);
  return true;
}

// ¿Está muteado? Devuelve el timestamp hasta el que lo está, o null.
// Los vencidos se podan al consultar.
function estaMuteado(gid, numero) {
  podar(gid);
  const hasta = estado().groups[gid]?.[numeroLimpio(numero)];
  return Number.isFinite(hasta) && hasta > Date.now() ? hasta : null;
}

function listaMuteados(gid) {
  podar(gid);
  const g = estado().groups[gid] || {};
  const ahora = Date.now();
  return Object.entries(g)
    .map(([numero, hastaMs]) => ({ numero, hastaMs, quedaMs: hastaMs - ahora }))
    .filter((m) => m.quedaMs > 0)
    .sort((a, b) => a.quedaMs - b.quedaMs);
}

// Lo que le queda, en palabras cortas: '45m', '1h 30m', '24h'.
function formatearQueda(ms) {
  const totalMin = Math.max(1, Math.ceil(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const min = totalMin % 60;
  if (h <= 0) return `${min}m`;
  if (min === 0) return `${h}h`;
  return `${h}h ${min}m`;
}

module.exports = {
  ARCHIVO, MUTE_DEFAULT_MS, MUTE_MAX_MS,
  parseDuracion, mutear, desmutear, estaMuteado, listaMuteados, formatearQueda, podar,
};
