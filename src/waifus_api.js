// ============================================
// src/waifus_api.js — Imagen de waifu para el gacha (!rollwaifu)
//
// Usa nekos.best (gratis, sin llave, solo SFW): pide una imagen
// al azar y la baja al temporal. La imagen es una ilustración al
// azar, NO es la foto del personaje inventado que te tocó (la API
// no tiene imágenes de los personajes del catálogo local).
// Si la API falla, el roll sigue funcionando solo con texto.
// ============================================
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const config = require('../config');
const { mimePorExtension, hostPermitido, fetchConTimeout, leerJsonConLimite, bajarImagenSegura } = require('./descargas');

const PREFIJO_TMP = 'pochetinxd-dl-';
const URL_DEFAULT = 'https://nekos.best/api/v2/waifu';

const num = (v, def) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : def;
};

// Devuelve { ruta, tamanoMB, extension, mimetype, artista, fuente }.
// La ruta es temporal: quien la recibe debe borrarla con
// borrarDescarga() después de mandarla. `opciones.fetch` es solo
// para pruebas.
async function obtenerImagenWaifu(opciones = {}) {
  if (config.WAIFU_API_ENABLED === false) throw new Error('las imágenes de waifu están apagadas');
  const fetchImpl = opciones.fetch || fetch;
  const maxMB = num(opciones.maxMB, num(config.DESCARGA_MAX_MB, 100));
  const urlApi = config.WAIFU_API_URL || URL_DEFAULT;
  let json;
  try {
    const res = await fetchConTimeout(fetchImpl, urlApi);
    if (!res || !res.ok) throw new Error('nekos.best no respondió');
    json = await leerJsonConLimite(res, 1024 * 1024);
  } catch (err) {
    if (err && err.message === 'nekos.best no respondió') throw err;
    throw new Error('no pude conectarme a nekos.best');
  }
  const primero = json && Array.isArray(json.results) && json.results[0];
  const urlImagen = primero && primero.url;
  if (typeof urlImagen !== 'string' || !/^https?:\/\/\S+\.(jpg|jpeg|png|webp|gif)(\?\S*)?$/i.test(urlImagen)) {
    throw new Error('nekos.best me respondió raro');
  }
  // La URL de la imagen viene en la respuesta de la API: se exige
  // que sea de nekos.best (ni redirecciones a otro host) y se baja
  // con límite de tamaño sin cargar todo a memoria.
  if (!hostPermitido(urlImagen, ['nekos.best'])) throw new Error('nekos.best me respondió raro');
  const buf = await bajarImagenSegura(fetchImpl, urlImagen, {
    hosts: ['nekos.best'], maxBytes: maxMB * 1024 * 1024,
  });
  const tamanoMB = buf.length / (1024 * 1024);
  if (tamanoMB > maxMB) throw new Error('la imagen pesa más del máximo');
  if (buf.length === 0) throw new Error('la imagen salió vacía');
  const ext = ((new URL(urlImagen).pathname.split('.').pop() || 'jpg').toLowerCase()).replace(/[^a-z0-9]/g, '') || 'jpg';
  const dirTmp = fs.mkdtempSync(path.join(os.tmpdir(), PREFIJO_TMP));
  const ruta = path.join(dirTmp, `waifu.${ext}`);
  fs.writeFileSync(ruta, buf);
  return {
    ruta, tamanoMB, extension: ext, mimetype: mimePorExtension(ruta),
    artista: (primero && primero.artist_name) || null,
    fuente: (primero && primero.source_url) || null,
  };
}

module.exports = { obtenerImagenWaifu };
