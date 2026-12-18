// Imágenes clasificadas del sitio (sin red real: se prueba con
// un fetch falso).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const c = require('../src/clasificados');
const { clearCache, DATA_DIR } = require('../src/store');
const { borrarDescarga } = require('../src/descargas');

const ARCHIVO_LOCAL = path.join(DATA_DIR, 'waifus-clasificados.json');
// Los tests usan el archivo real del bot: si ya hay clasificados
// sincronizados del sitio, se respaldan y se restauran al final,
// para que `npm test` no borre el trabajo del usuario.
const RESPALDO_TEST = `${ARCHIVO_LOCAL}.bak-test`;
if (fs.existsSync(ARCHIVO_LOCAL) && !fs.existsSync(RESPALDO_TEST)) {
  fs.copyFileSync(ARCHIVO_LOCAL, RESPALDO_TEST);
}
const { after } = require('node:test');
after(() => {
  try { fs.unlinkSync(ARCHIVO_LOCAL); } catch { /* ya no estaba */ }
  if (fs.existsSync(RESPALDO_TEST)) fs.renameSync(RESPALDO_TEST, ARCHIVO_LOCAL);
  clearCache();
});
const REGISTRO_OK = { genero: 'mujer', imagen_url: 'https://nekos.best/api/v2/waifu/abc123.png', artista: 'Alguien', artista_url: 'https://ejemplo.com/a', fuente_url: 'https://ejemplo.com/f', clasificado_en: '2026-12-06T00:00:00.000Z' };

function limpiar() {
  try { fs.unlinkSync(ARCHIVO_LOCAL); } catch { /* no existía */ }
  clearCache();
}

// El mismo stub sirve para el JSON y para la imagen: el JSON se
// pide a una URL .json, la imagen a una URL de imagen.
function fetchFalso(payload) {
  return async (url) => {
    if (String(url).endsWith('.json')) return { ok: true, status: 200, json: async () => payload };
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(2048).fill(0xCC).buffer };
  };
}

test('validarRegistro: limpia y rechaza basura', () => {
  assert.equal(c.validarRegistro({ ...REGISTRO_OK, genero: ' MUJER ' }).genero, 'mujer');
  assert.equal(c.validarRegistro({ ...REGISTRO_OK, genero: 'alien' }), null);
  assert.equal(c.validarRegistro({ ...REGISTRO_OK, imagen_url: 'ftp://x/y.png' }), null);
  assert.equal(c.validarRegistro({ ...REGISTRO_OK, imagen_url: 'https://x/y.txt' }), null);
  assert.equal(c.validarRegistro(null), null);
  assert.equal(c.validarRegistro({ genero: 'hombre' }), null);
});

test('descargarClasificados: guarda los válidos y filtra los malos', async () => {
  const payload = { total: 3, registros: [REGISTRO_OK, { genero: 'alien', imagen_url: 'https://x/y.png' }, { genero: 'hombre', imagen_url: 'https://nekos.best/api/v2/waifu/def456.jpg', artista: 'Otro' }] };
  try {
    const n = await c.descargarClasificados({ fetch: fetchFalso(payload) });
    assert.equal(n, 2);
    const cargados = c.cargarClasificados();
    assert.equal(cargados.length, 2);
    assert.equal(cargados[0].genero, 'mujer');
    assert.equal(cargados[1].genero, 'hombre');
  } finally { limpiar(); }
});

test('descargarClasificados: 404 y JSON con mala forma', async () => {
  await assert.rejects(
    c.descargarClasificados({ fetch: async () => ({ ok: false, status: 404 }) }),
    /no pude bajar/,
  );
  await assert.rejects(
    c.descargarClasificados({ fetch: fetchFalso({ total: 0 }) }),
    /forma esperada/,
  );
  await assert.rejects(
    c.descargarClasificados({ fetch: async () => { throw new Error('red caída'); } }),
    /no pude bajar/,
  );
});

test('imagenClasificadaAlAzar: baja una del pool con su género', async () => {
  const payload = { total: 1, registros: [REGISTRO_OK] };
  try {
    await c.descargarClasificados({ fetch: fetchFalso(payload) });
    const r = await c.imagenClasificadaAlAzar({ fetch: fetchFalso(payload) });
    try {
      assert.equal(r.genero, 'mujer');
      assert.equal(r.artista, 'Alguien');
      assert.equal(r.extension, 'png');
      assert.ok(fs.existsSync(r.ruta), 'la imagen debe existir en el temporal');
    } finally { borrarDescarga(r.ruta); }
  } finally { limpiar(); }
});

test('imagenClasificadaAlAzar: sin pool no hay imagen', async () => {
  limpiar();
  await assert.rejects(c.imagenClasificadaAlAzar({ fetch: fetchFalso({}) }), /todavía no hay/);
});

test('validarRegistro: rechaza imágenes que no son de nekos.best', () => {
  assert.ok(c.validarRegistro(REGISTRO_OK));
  assert.equal(c.validarRegistro({ ...REGISTRO_OK, imagen_url: 'http://localhost:8080/a.png' }), null);
  assert.equal(c.validarRegistro({ ...REGISTRO_OK, imagen_url: 'http://169.254.169.254/a.png' }), null);
  assert.equal(c.validarRegistro({ ...REGISTRO_OK, imagen_url: 'https://nekos.best.evil.com/a.png' }), null);
});
