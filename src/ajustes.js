// ============================================
// src/ajustes.js — Ajustes por grupo, cambiables por comandos
//
// Cada grupo puede afinar su antispam y el cooldown de
// !tag/!tagall con !ajuste, sin tocar el .env ni reiniciar:
//   !ajustes                  -> ver valores efectivos
//   !ajuste msgmin 20         -> cambiar uno
//   !ajuste reset [clave]     -> volver al default
//
// Solo se guardan los overrides de cada grupo en
// data/ajustes.json (patrón de store.js); lo que no se tocó
// sale de config.js. Todo local, sin APIs externas.
//
// Ojo con dos cosas:
// - El interruptor general del dueño (ANTISPAM_ENABLED en el
//   .env) manda sobre todo: si está apagado, el antispam está
//   apagado en TODOS los grupos aunque un grupo lo prenda con
//   !ajuste antispam on. El ajuste por grupo solo puede
//   apagarlo en su grupo, nunca prenderlo contra el general.
// - msgmin/msg10min: en grupos el default global ya era más
//   estricto (GROUP_STRICT_MULTIPLIER, x0.7). Ese default
//   estricto es el que se muestra en !ajustes, para que el
//   número que ves sea el que de verdad se aplica. Lo que un
//   admin ponga con !ajuste vale tal cual, sin multiplicador.
// ============================================

const config = require('../config');
const { load, save } = require('./store');

const ARCHIVO = 'ajustes.json';

// Definición de claves ajustables. `defecto` es una función
// porque sale de config.js (que puede venir del .env).
// tipo: 'bool' (on/off) o 'numero' (entero dentro de rango).
const CLAVES = {
  antispam: {
    tipo: 'bool',
    defecto: () => !!config.ANTISPAM_ENABLED,
    descripcion: 'antispam en este grupo (on/off)',
  },
  msgmin: {
    tipo: 'numero', min: 3, max: 120,
    // Default de grupo: el global con el multiplicador estricto,
    // igual que lo calculaba antispam.js (mínimo 3).
    defecto: () => Math.max(3, Math.floor(config.MAX_MSG_PER_MIN * (config.GROUP_STRICT_MULTIPLIER || 1))),
    descripcion: 'máx. mensajes por minuto por usuario',
  },
  msg10min: {
    tipo: 'numero', min: 10, max: 1000,
    defecto: () => Math.max(10, Math.floor(config.MAX_MSG_PER_10MIN * (config.GROUP_STRICT_MULTIPLIER || 1))),
    descripcion: 'máx. mensajes por 10 minutos por usuario',
  },
  reenviados: {
    tipo: 'numero', min: 0, max: 500,
    defecto: () => config.MAX_FORWARDED_PER_HOUR,
    descripcion: 'máx. reenviados por hora por usuario',
  },
  links: {
    tipo: 'numero', min: 0, max: 20,
    defecto: () => config.MAX_LINKS_PER_MSG,
    descripcion: 'máx. links por mensaje',
  },
  mute: {
    tipo: 'numero', min: 10, max: 86400,
    defecto: () => config.MUTE_SECONDS,
    descripcion: 'segundos de mute al pasarse del límite',
  },
  tagcooldown: {
    tipo: 'numero', min: 0, max: 3600,
    defecto: () => Math.round((config.TAGALL_COOLDOWN_MS || 60000) / 1000),
    descripcion: 'segundos entre !tag / !tagall en el grupo',
  },
};

const CLAVES_VALIDAS = Object.keys(CLAVES);

function estado() {
  const e = load(ARCHIVO, { groups: {} });
  if (!e.groups || typeof e.groups !== 'object' || Array.isArray(e.groups)) e.groups = {};
  return e;
}

function guardar(e) {
  save(ARCHIVO, e);
}

// ¿El valor guardado sirve? Un ajustes.json editado a mano o
// restaurado de un respaldo viejo puede traer basura: lo que
// no sea del tipo/rango correcto se ignora y vale el default,
// en vez de romper el antispam con un NaN.
function valorSano(clave, valor) {
  const def = CLAVES[clave];
  if (!def) return false;
  if (def.tipo === 'bool') return typeof valor === 'boolean';
  return Number.isInteger(valor) && valor >= def.min && valor <= def.max;
}

// Overrides crudos de un grupo (solo claves válidas y sanas).
function overridesDe(gid) {
  const g = estado().groups[gid];
  const salida = {};
  if (!g || typeof g !== 'object') return salida;
  for (const clave of CLAVES_VALIDAS) {
    if (Object.prototype.hasOwnProperty.call(g, clave) && valorSano(clave, g[clave])) {
      salida[clave] = g[clave];
    }
  }
  return salida;
}

// Valores del grupo: override si lo hay, si no el default.
// `antispam` aquí es lo que pidió el grupo; el efectivo real
// también depende del interruptor general (ver abajo).
function obtenerAjustes(gid) {
  const overrides = overridesDe(gid);
  const valores = {};
  for (const clave of CLAVES_VALIDAS) {
    valores[clave] = Object.prototype.hasOwnProperty.call(overrides, clave)
      ? overrides[clave]
      : CLAVES[clave].defecto();
  }
  return { valores, overrides };
}

// Lo que de verdad se aplica en el grupo, listo para pasarle
// a antispam.js / group.js. El antispam efectivo es
// general Y grupo: el dueño apagando el general apaga todo.
function ajustesEfectivos(gid) {
  const { valores } = obtenerAjustes(gid);
  return {
    ...valores,
    antispam: !!config.ANTISPAM_ENABLED && valores.antispam !== false,
  };
}

// Valida un valor escrito en el comando. Devuelve
// { ok: true, valor } o { ok: false, error } sin guardar nada.
function validarValor(clave, crudo) {
  const def = CLAVES[clave];
  if (!def) {
    return { ok: false, error: `Esa clave no existe, we. Válidas: ${CLAVES_VALIDAS.join(', ')}.` };
  }
  const texto = String(crudo ?? '').trim().toLowerCase();
  if (def.tipo === 'bool') {
    if (['on', 'encender', 'activar', 'true'].includes(texto)) return { ok: true, valor: true };
    if (['off', 'apagar', 'desactivar', 'false'].includes(texto)) return { ok: true, valor: false };
    return { ok: false, error: `${clave} solo acepta on u off, we. Ej: ${config.PREFIX}ajuste ${clave} off` };
  }
  if (!/^\d+$/.test(texto)) {
    return { ok: false, error: `${clave} necesita un número entero entre ${def.min} y ${def.max}, we. Ej: ${config.PREFIX}ajuste ${clave} ${def.defecto()}` };
  }
  const valor = parseInt(texto, 10);
  if (valor < def.min || valor > def.max) {
    return { ok: false, error: `${clave} va de ${def.min} a ${def.max}, we. Ese ${valor} no entra y no guardé nada.` };
  }
  return { ok: true, valor };
}

// Cambia un ajuste del grupo. Devuelve { ok, clave, valor,
// anterior } o { ok: false, error } (sin guardar nada).
function ponerAjuste(gid, claveCruda, valorCrudo) {
  const clave = String(claveCruda || '').trim().toLowerCase();
  const v = validarValor(clave, valorCrudo);
  if (!v.ok) return v;
  const anterior = obtenerAjustes(gid).valores[clave];
  const e = estado();
  e.groups[gid] = e.groups[gid] && typeof e.groups[gid] === 'object' ? e.groups[gid] : {};
  e.groups[gid][clave] = v.valor;
  guardar(e);
  return { ok: true, clave, valor: v.valor, anterior };
}

// Regresa una clave al default, o todo el grupo si no se pasa
// clave. Devuelve { ok, clave|null, habia } o { ok: false, error }.
function resetAjuste(gid, claveCruda) {
  const e = estado();
  if (claveCruda == null || String(claveCruda).trim() === '') {
    const habia = Object.keys(overridesDe(gid)).length > 0;
    if (e.groups[gid]) {
      delete e.groups[gid];
      guardar(e);
    }
    return { ok: true, clave: null, habia };
  }
  const clave = String(claveCruda).trim().toLowerCase();
  if (!CLAVES[clave]) {
    return { ok: false, error: `Esa clave no existe, we. Válidas: ${CLAVES_VALIDAS.join(', ')}.` };
  }
  const habia = Object.prototype.hasOwnProperty.call(overridesDe(gid), clave);
  if (e.groups[gid] && typeof e.groups[gid] === 'object') {
    delete e.groups[gid][clave];
    // Sin overrides, el grupo ni se guarda: ajustes.json solo
    // trae grupos que de verdad cambiaron algo.
    if (!Object.keys(e.groups[gid]).length) delete e.groups[gid];
    guardar(e);
  }
  return { ok: true, clave, habia, valor: CLAVES[clave].defecto() };
}

function formatearValor(clave, valor) {
  if (CLAVES[clave].tipo === 'bool') return valor ? 'on ✅' : 'off ❌';
  return String(valor);
}

// Texto para !ajustes (detalle) y para !viewconf (compacto).
// Marca ✏️ lo que el grupo cambió y (default) lo que no.
function textoAjustes(gid, { compacto = false } = {}) {
  const { valores, overrides } = obtenerAjustes(gid);
  const lineas = compacto
    ? ['⚙️ *Ajustes del grupo* (detalle con !ajustes)']
    : ['⚙️ *Ajustes de este grupo*', ''];
  for (const clave of CLAVES_VALIDAS) {
    const def = CLAVES[clave];
    const esOverride = Object.prototype.hasOwnProperty.call(overrides, clave);
    const marca = esOverride ? ' ✏️' : ' (default)';
    if (compacto) {
      lineas.push(`• ${clave}: ${formatearValor(clave, valores[clave])}${marca}`);
    } else {
      const rango = def.tipo === 'bool' ? 'on/off' : `${def.min}-${def.max}`;
      lineas.push(`• ${clave}: *${formatearValor(clave, valores[clave])}*${marca} — ${def.descripcion} (${rango})`);
    }
  }
  if (!config.ANTISPAM_ENABLED) {
    lineas.push('', '⚠️ Ojo: el antispam está apagado en general por el dueño, así que en este grupo tampoco jala aunque diga on.');
  }
  if (!compacto) {
    lineas.push(
      '',
      '✏️ = lo cambió un admin de este grupo. (default) = valor global.',
      'En grupo el default de msgmin/msg10min ya es más estricto (×0.7); lo que pongas con !ajuste vale tal cual.',
      '',
      `Cambiar: ${config.PREFIX}ajuste <clave> <valor> · Ej: ${config.PREFIX}ajuste msgmin 20 · ${config.PREFIX}ajuste antispam off`,
      `Volver al default: ${config.PREFIX}ajuste reset [clave]`,
    );
  }
  return lineas.join('\n');
}

module.exports = {
  ARCHIVO,
  CLAVES,
  CLAVES_VALIDAS,
  obtenerAjustes,
  ajustesEfectivos,
  validarValor,
  ponerAjuste,
  resetAjuste,
  textoAjustes,
  formatearValor,
};
