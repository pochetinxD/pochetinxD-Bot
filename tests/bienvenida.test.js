// tests/bienvenida.test.js — Bienvenida y despedida de grupo (solo node:test)
// Se guarda en data/bienvenida.json: se borra al terminar si la
// prueba lo creó (mismo patrón que tests/group.test.js).
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const bienvenida = require('../src/bienvenida');
const store = require('../src/store');

const GID = '9999999999-1111111111@g.us';
const GID2 = '8888888888-2222222222@g.us';

after(() => {
  store.clearCache();
  try { fs.unlinkSync(path.join(store.DATA_DIR, 'bienvenida.json')); } catch { /* no existía */ }
});

describe('bienvenida: config por grupo', () => {
  it('por defecto todo está apagado y sin texto propio', () => {
    const cfg = bienvenida.obtenerConfig(GID);
    assert.equal(cfg.welcome.on, false);
    assert.equal(cfg.welcome.text, '');
    assert.equal(cfg.bye.on, false);
    assert.equal(cfg.bye.text, '');
  });

  it('ponerBienvenida/ponerDespedida se guardan por grupo, sin pisarse', () => {
    bienvenida.ponerBienvenida(GID, true);
    bienvenida.ponerDespedida(GID2, true);
    assert.equal(bienvenida.obtenerConfig(GID).welcome.on, true);
    assert.equal(bienvenida.obtenerConfig(GID).bye.on, false);
    assert.equal(bienvenida.obtenerConfig(GID2).welcome.on, false);
    assert.equal(bienvenida.obtenerConfig(GID2).bye.on, true);
    bienvenida.ponerBienvenida(GID, false);
    assert.equal(bienvenida.obtenerConfig(GID).welcome.on, false);
  });

  it('el texto propio se guarda y se recorta a 500 caracteres', () => {
    const largo = 'x'.repeat(600);
    const guardado = bienvenida.ponerTextoBienvenida(GID, largo);
    assert.equal(guardado.length, 500);
    assert.equal(bienvenida.obtenerConfig(GID).welcome.text.length, 500);
  });
});

describe('bienvenida: textos con marcadores', () => {
  it('sin texto propio, usa el de siempre con @usuario y @grupo', () => {
    const texto = bienvenida.textoBienvenida('5213333333333', 'Grupo de prueba', GID2);
    assert.ok(texto.includes('5213333333333'), 'debería traer el número');
    assert.ok(texto.includes('Grupo de prueba'), 'debería traer el nombre del grupo');
    assert.ok(!texto.includes('@usuario'), 'no debe quedar el marcador sin rellenar');
    assert.ok(!texto.includes('@grupo'), 'no debe quedar el marcador sin rellenar');
  });

  it('con texto propio, lo usa y rellena los marcadores', () => {
    bienvenida.ponerTextoBienvenida(GID, '¡Órale @usuario! Llegaste a @grupo, pasa.');
    const texto = bienvenida.textoBienvenida('5213333333333', 'Grupo de prueba', GID);
    assert.equal(texto, '¡Órale 5213333333333! Llegaste a Grupo de prueba, pasa.');
  });

  it('la despedida igual: texto propio o el de siempre', () => {
    const defecto = bienvenida.textoDespedida('5213333333333', 'Grupo de prueba', GID2);
    assert.ok(defecto.includes('5213333333333'));
    assert.ok(defecto.includes('Grupo de prueba'));
    bienvenida.ponerTextoDespedida(GID, '@usuario se fue de @grupo, ni modo.');
    assert.equal(
      bienvenida.textoDespedida('5213333333333', 'Grupo de prueba', GID),
      '5213333333333 se fue de Grupo de prueba, ni modo.',
    );
  });

  it('sin gid, textoBienvenida usa el de siempre', () => {
    const texto = bienvenida.textoBienvenida('5213333333333', 'Grupo de prueba');
    assert.equal(texto, bienvenida.TEXTO_BIENVENIDA
      .replaceAll('@usuario', '5213333333333')
      .replaceAll('@grupo', 'Grupo de prueba'));
  });
});

describe('bienvenida: verConfig', () => {
  it('muestra bienvenida, despedida y antilink con su estado', () => {
    bienvenida.ponerBienvenida(GID, true);
    const cfg = bienvenida.verConfig(GID, true);
    assert.match(cfg, /Bienvenida: activada/);
    assert.match(cfg, /Despedida: desactivada/);
    assert.match(cfg, /Antilink: activado/);
    assert.match(cfg, /Texto:/);
    const cfg2 = bienvenida.verConfig(GID, false);
    assert.match(cfg2, /Antilink: desactivado/);
  });
});
