// ============================================
// src/clasificados.js — Imágenes de waifu clasificadas (!rollwaifu)
//
// Alan clasifica imágenes de nekos.best en el sitio "Clasificar
// Waifus" (Mujer / Hombre / Desconocido) y los datos se guardan
// ahí. El bot descarga ese JSON al iniciar desde el repo público
// (data/waifus-clasificados.json en GitHub, sincronizado desde el
// sitio) y lo usa como la primera opción de imagen para el roll:
// si hay clasificados, la imagen sale de ahí (con su género
// clasificado); si no, se pide una en vivo a nekos.best.
//
// El archivo es contenido público del bot (URLs de imágenes +
// género), como waifus.json: SÍ se sube al repo (ver .gitignore).
// ============================================
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const config = require('../config');
const { load, save } = require('./store');
const { mimePorExtension, hostPermitido, fetchConTimeout, leerJsonConLimite, bajarImagenSegura } = require('./descargas');

const ARCHIVO = 'waifus-clasificados.json';
const PREFIJO_TMP = 'pochetinxd-dl-';
const GENEROS = new Set(['mujer', 'hombre', 'desconocido']);
const URL_DEFAULT = 'https://raw.githubusercontent.com/pochetinxD/pochetinxD-Bot/main/data/waifus-clasificados.json';

const num = (v, def) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : def;
};

// Valida un registro del sitio. Devuelve el registro limpio o null.
function validarRegistro(r) {
  if (!r || typeof r !== 'object') return null;
  const genero = typeof r.genero === 'string' ? r.genero.trim().toLowerCase() : '';
  const url = typeof r.imagen_url === 'string' ? r.imagen_url.trim() : '';
  if (!GENEROS.has(genero)) return null;
  if (!/^https?:\/\/\S+\.(jpg|jpeg|png|webp|gif)(\?\S*)?$/i.test(url)) return null;
  // Solo imágenes de nekos.best (de ahí salen las clasificadas):
  // un JSON alterado no puede apuntar a localhost ni a otro host.
  if (!hostPermitido(url, ['nekos.best'])) return null;
  return {
    genero,
    imagen_url: url,
    artista: typeof r.artista === 'string' ? r.artista : null,
    artista_url: typeof r.artista_url === 'string' ? r.artista_url : null,
    fuente_url: typeof r.fuente_url === 'string' ? r.fuente_url : null,
    clasificado_en: typeof r.clasificado_en === 'string' ? r.clasificado_en : null,
  };
}

// Descarga el JSON de clasificados (del repo) y lo guarda local.
// Devuelve cuántos registros válidos quedaron. Lanza Error si no
// se pudo descargar o el JSON no tiene la forma esperada.
// `opciones.fetch` es solo para pruebas.
async function descargarClasificados(opciones = {}) {
  const fetchImpl = opciones.fetch || fetch;
  const url = config.CLASIFICADOS_URL || URL_DEFAULT;
  let json;
  try {
    const res = await fetchConTimeout(fetchImpl, url);
    if (!res || !res.ok) throw new Error(`el servidor respondió ${res ? res.status : 'nada'}`);
    // El JSON de clasificados son KBs: 2 MB de tope sobra.
    json = await leerJsonConLimite(res, 2 * 1024 * 1024);
  } catch (err) {
    throw new Error(`no pude bajar los clasificados: ${err.message}`);
  }
  const registros = json && Array.isArray(json.registros) ? json.registros : null;
  if (!registros) throw new Error('el JSON de clasificados no tiene la forma esperada');
  const limpios = registros.map(validarRegistro).filter(Boolean);
  save(ARCHIVO, { total: limpios.length, registros: limpios });
  return limpios.length;
}

// Lee los clasificados guardados localmente (array, vacío si no hay).
function cargarClasificados() {
  const datos = load(ARCHIVO, { total: 0, registros: [] });
  if (!datos || !Array.isArray(datos.registros)) return [];
  return datos.registros.map(validarRegistro).filter(Boolean);
}

// Baja la imagen de un clasificado al azar al temporal. Devuelve
// { ruta, tamanoMB, extension, mimetype, genero, artista, fuente }.
// Lanza Error si no hay clasificados o no se pudo bajar la imagen.
// `opciones.fetch` es solo para pruebas.
async function imagenClasificadaAlAzar(opciones = {}) {
  const registros = cargarClasificados();
  if (!registros.length) throw new Error('todavía no hay imágenes clasificadas');
  const r = registros[Math.floor(Math.random() * registros.length)];
  const fetchImpl = opciones.fetch || fetch;
  const maxMB = num(opciones.maxMB, num(config.DESCARGA_MAX_MB, 100));
  const buf = await bajarImagenSegura(fetchImpl, r.imagen_url, {
    hosts: ['nekos.best'], maxBytes: maxMB * 1024 * 1024,
  }).catch(() => { throw new Error('no se pudo bajar la imagen clasificada'); });
  const tamanoMB = buf.length / (1024 * 1024);
  if (tamanoMB > maxMB) throw new Error('la imagen pesa más del máximo');
  if (buf.length === 0) throw new Error('la imagen salió vacía');
  const ext = ((new URL(r.imagen_url).pathname.split('.').pop() || 'jpg').toLowerCase()).replace(/[^a-z0-9]/g, '') || 'jpg';
  const dirTmp = fs.mkdtempSync(path.join(os.tmpdir(), PREFIJO_TMP));
  const ruta = path.join(dirTmp, `waifu.${ext}`);
  fs.writeFileSync(ruta, buf);
  return {
    ruta, tamanoMB, extension: ext, mimetype: mimePorExtension(ruta),
    genero: r.genero, artista: r.artista, fuente: r.fuente_url,
  };
}

module.exports = { descargarClasificados, cargarClasificados, imagenClasificadaAlAzar, validarRegistro };
