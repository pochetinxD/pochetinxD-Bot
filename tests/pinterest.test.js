// Búsqueda de fotos en Pinterest (sin red real: buscarPinterest()
// se prueba con un fetch falso).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const p = require('../src/pinterest');
const { borrarDescarga } = require('../src/descargas');

const PIN_FOTO = { id: '1', images: { '736x': { url: 'https://i.pinimg.com/736x/aa/bb/cc/aabbcc.jpg' }, orig: { url: 'https://i.pinimg.com/originals/aa/bb/cc/aabbcc.png' } } };
const PIN_VIDEO = { id: '2', videos: { video_list: { V_720P: { url: 'https://v1.pinimg.com/videos/x.mp4' } } }, images: { orig: { url: 'https://i.pinimg.com/originals/dd/ee/ff/ddeeff.jpg' } } };
const PIN_SIN_FOTO = { id: '3', images: {} };

test('urlFotoPin: solo fotos, 736x antes que orig', () => {
  assert.equal(p.urlFotoPin(PIN_FOTO), 'https://i.pinimg.com/736x/aa/bb/cc/aabbcc.jpg');
  assert.equal(p.urlFotoPin(PIN_VIDEO), null);
  assert.equal(p.urlFotoPin(PIN_SIN_FOTO), null);
  assert.equal(p.urlFotoPin(null), null);
  assert.equal(p.urlFotoPin({ id: '4', images: { orig: { url: 'https://i.pinimg.com/originals/11/22/33/112233.jpg' } } }), 'https://i.pinimg.com/originals/11/22/33/112233.jpg');
});

function fetchFalso(respuestaApi) {
  return async (url) => {
    if (String(url).includes('BaseSearchResource')) {
      return { ok: true, json: async () => respuestaApi };
    }
    return { ok: true, arrayBuffer: async () => new Uint8Array(2048).fill(0xAA).buffer };
  };
}

const apiOk = { resource_response: { data: { results: [PIN_FOTO, PIN_VIDEO, PIN_SIN_FOTO, { id: '5', images: { orig: { url: 'https://i.pinimg.com/originals/44/55/66/445566.webp' } } }] } } };

test('buscarPinterest: salta videos y pins sin foto, baja las demás', async () => {
  const fotos = await p.buscarPinterest('gatos', 7, { fetch: fetchFalso(apiOk) });
  try {
    assert.equal(fotos.length, 2);
    assert.equal(fotos[0].extension, 'jpg');
    assert.equal(fotos[0].mimetype, 'image/jpeg');
    assert.equal(fotos[1].extension, 'webp');
    assert.ok(fs.existsSync(fotos[0].ruta));
    assert.ok(fs.existsSync(fotos[1].ruta));
  } finally { for (const f of fotos) borrarDescarga(f.ruta); }
});

test('buscarPinterest: respeta la cantidad pedida', async () => {
  const muchos = { resource_response: { data: { results: Array.from({ length: 10 }, (_, i) => ({ id: String(i), images: { orig: { url: `https://i.pinimg.com/originals/aa/bb/cc/${i}.jpg` } } })) } } };
  const fotos = await p.buscarPinterest('gatos', 3, { fetch: fetchFalso(muchos) });
  try { assert.equal(fotos.length, 3); }
  finally { for (const f of fotos) borrarDescarga(f.ruta); }
});

test('buscarPinterest: API sin resultados útiles', async () => {
  await assert.rejects(
    p.buscarPinterest('zzzznada', 7, { fetch: fetchFalso({ resource_response: { data: { results: [PIN_VIDEO, PIN_SIN_FOTO] } } }) }),
    /No encontré nada/,
  );
});

test('buscarPinterest: Pinterest no deja buscar', async () => {
  await assert.rejects(
    p.buscarPinterest('gatos', 7, { fetch: async () => ({ ok: false, status: 403 }) }),
    /no me dejó buscar/,
  );
});

test('buscarPinterest: sin red', async () => {
  await assert.rejects(
    p.buscarPinterest('gatos', 7, { fetch: async () => { throw new Error('red caída'); } }),
    /No pude conectarme/,
  );
});

test('buscarPinterest: consulta vacía', async () => {
  await assert.rejects(p.buscarPinterest('   ', 7, { fetch: fetchFalso(apiOk) }), /Pásame qué buscar/);
});

test('urlFotoPin: rechaza fotos que no son de pinimg.com', () => {
  assert.equal(p.urlFotoPin({ images: { orig: { url: 'http://localhost:8080/a.jpg' } } }), null);
  assert.equal(p.urlFotoPin({ images: { orig: { url: 'https://pinimg.com.evil.com/a.jpg' } } }), null);
});
