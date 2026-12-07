// Imagen de waifu (sin red real: obtenerImagenWaifu() se prueba
// con un fetch falso).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const config = require('../config');
const w = require('../src/waifus_api');
const { borrarDescarga } = require('../src/descargas');

const API_OK = { results: [{ url: 'https://nekos.best/api/v2/waifu/abc123.png', artist_name: 'Alguien', source_url: 'https://ejemplo.com/1', artist_href: 'https://ejemplo.com/a' }] };

function fetchFalso(api) {
  return async (url) => {
    // OJO: la URL de la imagen también contiene "nekos.best/api",
    // así que se distingue por la URL exacta de la API.
    if (url === 'https://nekos.best/api/v2/waifu') return { ok: true, json: async () => api };
    return { ok: true, arrayBuffer: async () => new Uint8Array(4096).fill(0xBB).buffer };
  };
}

test('obtenerImagenWaifu: baja la imagen con artista y fuente', async () => {
  const r = await w.obtenerImagenWaifu({ fetch: fetchFalso(API_OK) });
  try {
    assert.equal(r.extension, 'png');
    assert.equal(r.mimetype, 'image/png');
    assert.equal(r.artista, 'Alguien');
    assert.equal(r.fuente, 'https://ejemplo.com/1');
    assert.ok(fs.existsSync(r.ruta), 'la imagen debe existir en el temporal');
  } finally { borrarDescarga(r.ruta); }
});

test('obtenerImagenWaifu: API sin resultados', async () => {
  await assert.rejects(
    w.obtenerImagenWaifu({ fetch: fetchFalso({ results: [] }) }),
    /respondió raro/,
  );
});

test('obtenerImagenWaifu: API no responde', async () => {
  await assert.rejects(
    w.obtenerImagenWaifu({ fetch: async () => ({ ok: false, status: 500 }) }),
    /no respondió/,
  );
});

test('obtenerImagenWaifu: apagada por config', async () => {
  const antes = config.WAIFU_API_ENABLED;
  config.WAIFU_API_ENABLED = false;
  try {
    await assert.rejects(w.obtenerImagenWaifu({ fetch: fetchFalso(API_OK) }), /apagadas/);
  } finally { config.WAIFU_API_ENABLED = antes; }
});
