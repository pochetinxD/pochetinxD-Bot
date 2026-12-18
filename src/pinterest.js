// ============================================
// src/pinterest.js — Búsqueda de fotos en Pinterest (!pin)
//
// Usa la API de búsqueda de Pinterest (BaseSearchResource) con
// fetch: sin navegador, sin login, sin yt-dlp. La API devuelve
// los pins con sus imágenes (i.pinimg.com) y si tienen video.
// !pin baja solo fotos (los videos solo se bajan con link, con
// !dl). Se pide más de lo necesario (page_size 20) y se toman los
// primeros 7 pins de solo imagen con foto usable.
// ============================================
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const config = require('../config');
const { mimePorExtension, borrarDescarga, hostPermitido, fetchConTimeout, leerJsonConLimite, bajarImagenSegura } = require('./descargas');

const API_URL = 'https://www.pinterest.com/resource/BaseSearchResource/get/';
// OJO: este prefijo debe ser el mismo que PREFIJO_TMP de
// descargas.js ('pochetinxd-dl-'): borrarDescarga() y
// limpiarDescargasViejas() solo limpian carpetas con ese prefijo.
const PREFIJO_TMP = 'pochetinxd-dl-';
const MAX_CONSULTA = 200;
const PAGE_SIZE = 20;

// Los mismos headers que usa yt-dlp: sin ellos Pinterest responde
// 403 a IPs de servidor. Verificado en vivo 2026-12-06.
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'X-Pinterest-PWS-Handler': 'www/search.js',
  'X-Requested-With': 'XMLHttpRequest',
  'Accept': 'application/json, text/javascript, */*; q=0.01',
};

const num = (v, def) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : def;
};

// De un pin de la API, saca la URL de la foto (736x: buen tamaño
// para WhatsApp y liviana; orig solo si no hay 736x). Devuelve
// null si no es un pin de solo imagen con foto usable.
function urlFotoPin(pin) {
  if (!pin || typeof pin !== 'object') return null;
  if (pin.videos) return null; // video: solo con link (!dl), no en !pin
  const imgs = pin.images;
  if (!imgs || typeof imgs !== 'object') return null;
  const url = (imgs['736x'] && imgs['736x'].url) || (imgs.orig && imgs.orig.url) || null;
  if (typeof url !== 'string' || !/^https?:\/\/\S+\.(jpg|jpeg|png|webp|gif)(\?\S*)?$/i.test(url)) return null;
  // Las fotos de Pinterest viven en pinimg.com; otra cosa no se baja.
  if (!hostPermitido(url, ['pinimg.com'])) return null;
  return url;
}

// Baja una imagen por fetch al temporal. Devuelve
// { ruta, tamanoMB, extension, mimetype }.
async function bajarFoto(url, dirTmp, indice, maxMB, fetchImpl) {
  const buf = await bajarImagenSegura(fetchImpl, url, {
    hosts: ['pinimg.com'], maxBytes: maxMB * 1024 * 1024,
  }).catch(() => { throw new Error('no se pudo bajar la foto'); });
  const tamanoMB = buf.length / (1024 * 1024);
  if (tamanoMB > maxMB) throw new Error('la foto pesa más del máximo');
  if (buf.length === 0) throw new Error('la foto salió vacía');
  const ext = ((new URL(url).pathname.split('.').pop() || 'jpg').toLowerCase()).replace(/[^a-z0-9]/g, '') || 'jpg';
  const ruta = path.join(dirTmp, `foto-${indice}.${ext}`);
  fs.writeFileSync(ruta, buf);
  return { ruta, tamanoMB, extension: ext, mimetype: mimePorExtension(ruta) };
}

// Busca en Pinterest y baja las primeras `cantidad` fotos.
// Devuelve un array de { ruta, tamanoMB, extension, mimetype }.
// Las rutas son temporales: quien las recibe debe borrarlas con
// borrarDescarga() después de mandarlas. `opciones.fetch` es solo
// para pruebas.
async function buscarPinterest(consulta, cantidad = 7, opciones = {}) {
  const q = String(consulta || '').trim().slice(0, MAX_CONSULTA);
  if (!q) throw new Error('Pásame qué buscar en Pinterest, we. Ej: !pin gatos');
  const fetchImpl = opciones.fetch || fetch;
  const maxMB = num(opciones.maxMB, num(config.DESCARGA_MAX_MB, 100));
  const data = encodeURIComponent(JSON.stringify({
    options: { query: q, scope: 'pins', page_size: PAGE_SIZE },
  }));
  let json;
  try {
    const res = await fetchConTimeout(fetchImpl, `${API_URL}?data=${data}`, { headers: HEADERS });
    if (!res || !res.ok) throw new Error('Pinterest no me dejó buscar, we. Prueba más tarde.');
    json = await leerJsonConLimite(res, 5 * 1024 * 1024);
  } catch (err) {
    if (err && err.message && err.message.startsWith('Pinterest no me dejó')) throw err;
    throw new Error('No pude conectarme a Pinterest, we. Prueba más tarde.');
  }
  const resultados = json && json.resource_response && json.resource_response.data
    && json.resource_response.data.results;
  if (!Array.isArray(resultados)) throw new Error('Pinterest me respondió raro, we. Prueba más tarde.');
  const urls = [];
  for (const pin of resultados) {
    const url = urlFotoPin(pin);
    if (url && !urls.includes(url)) urls.push(url);
    if (urls.length >= cantidad) break;
  }
  if (!urls.length) throw new Error('No encontré nada en Pinterest con eso, we. Prueba con otras palabras.');
  const dirTmp = fs.mkdtempSync(path.join(os.tmpdir(), PREFIJO_TMP));
  const fotos = [];
  try {
    for (let i = 0; i < urls.length; i++) {
      try {
        fotos.push(await bajarFoto(urls[i], dirTmp, i + 1, maxMB, fetchImpl));
      } catch { /* una foto fallida no tumba las demás */ }
    }
  } catch (err) {
    for (const f of fotos) borrarDescarga(f.ruta);
    throw err;
  }
  if (!fotos.length) {
    try { fs.rmdirSync(dirTmp); } catch { /* mejor esfuerzo */ }
    throw new Error('No pude bajar las fotos de Pinterest, we. Prueba más tarde.');
  }
  return fotos;
}

module.exports = { buscarPinterest, urlFotoPin };
