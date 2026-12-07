// tests/muteados.test.js — Mute de grupo por tiempo (solo node:test)
// Se guarda en data/muteados.json: se borra al terminar si la
// prueba lo creó (mismo patrón que tests/group.test.js).
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const muteados = require('../src/muteados');
const store = require('../src/store');

const GID = '9999999999-1111111111@g.us';
const NUM = '5213333333333';
const NUM2 = '5214444444444';

after(() => {
  store.clearCache();
  try { fs.unlinkSync(path.join(store.DATA_DIR, 'muteados.json')); } catch { /* no existía */ }
});

describe('muteados: parseDuracion', () => {
  it('10m son 10 minutos, 1h es una hora, 30 sin unidad son 30 minutos', () => {
    assert.equal(muteados.parseDuracion('10m').ms, 10 * 60 * 1000);
    assert.equal(muteados.parseDuracion('1h').ms, 60 * 60 * 1000);
    assert.equal(muteados.parseDuracion('30').ms, 30 * 60 * 1000);
    assert.equal(muteados.parseDuracion('2h').ms, 2 * 60 * 60 * 1000);
    assert.equal(muteados.parseDuracion('90m').ms, 90 * 60 * 1000);
    assert.equal(muteados.parseDuracion('1H').ms, 60 * 60 * 1000);
    assert.equal(muteados.parseDuracion(' 15m ').ms, 15 * 60 * 1000);
  });

  it('sin duración es el default de 60 minutos', () => {
    assert.equal(muteados.parseDuracion().ms, muteados.MUTE_DEFAULT_MS);
    assert.equal(muteados.parseDuracion('').ms, muteados.MUTE_DEFAULT_MS);
    assert.equal(muteados.parseDuracion(undefined).ms, muteados.MUTE_DEFAULT_MS);
  });

  it('más de 24h se deja en 24h y se avisa con capado', () => {
    const d = muteados.parseDuracion('25h');
    assert.equal(d.ms, muteados.MUTE_MAX_MS);
    assert.equal(d.capado, true);
    assert.equal(muteados.parseDuracion('1h').capado, false);
  });

  it('lo que no se entiende es null: texto, 0, negativos, unidades raras', () => {
    for (const malo of ['abc', '0', '0m', '-5m', '1d', '10x', '1.5h', 'hola mundo']) {
      assert.equal(muteados.parseDuracion(malo), null, malo);
    }
  });
});

describe('muteados: mutear / estaMuteado / desmutear', () => {
  it('mutear guarda hasta cuándo y estaMuteado lo devuelve', () => {
    const antes = Date.now();
    const r = muteados.mutear(GID, NUM, 10 * 60 * 1000);
    assert.equal(r.numero, NUM);
    assert.ok(r.hastaMs >= antes + 10 * 60 * 1000 - 1000);
    const hasta = muteados.estaMuteado(GID, NUM);
    assert.ok(hasta && hasta > Date.now());
  });

  it('desmutear quita el mute y devuelve false si ni estaba', () => {
    assert.equal(muteados.desmutear(GID, NUM), true);
    assert.equal(muteados.estaMuteado(GID, NUM), null);
    assert.equal(muteados.desmutear(GID, NUM), false);
  });

  it('mutear con duración inválida o sin número no guarda nada', () => {
    assert.equal(muteados.mutear(GID, NUM, 0), null);
    assert.equal(muteados.mutear(GID, '', 60000), null);
    assert.equal(muteados.estaMuteado(GID, NUM), null);
  });
});

describe('muteados: lista y poda de expirados', () => {
  it('listaMuteados trae a los muteados con lo que les queda, ordenados', () => {
    muteados.mutear(GID, NUM, 60 * 60 * 1000);
    muteados.mutear(GID, NUM2, 10 * 60 * 1000);
    const lista = muteados.listaMuteados(GID);
    assert.equal(lista.length, 2);
    assert.equal(lista[0].numero, NUM2, 'el que menos le queda va primero');
    assert.ok(lista[0].quedaMs > 0 && lista[0].quedaMs <= 10 * 60 * 1000);
    assert.ok(lista[1].quedaMs > lista[0].quedaMs);
  });

  it('los expirados se podan al consultar y ya no salen', () => {
    const e = store.load('muteados.json', { groups: {} });
    e.groups[GID] = e.groups[GID] || {};
    e.groups[GID][NUM] = Date.now() - 1000; // vencido
    store.save('muteados.json', e);
    assert.equal(muteados.estaMuteado(GID, NUM), null);
    const lista = muteados.listaMuteados(GID);
    assert.ok(!lista.some((m) => m.numero === NUM), 'el vencido no debe salir');
    // Y se borró del archivo, no solo de la lista.
    assert.equal(store.load('muteados.json', { groups: {} }).groups[GID][NUM], undefined);
  });
});

describe('muteados: formatearQueda', () => {
  it('45m, 1h 30m y 24h en palabras cortas', () => {
    assert.equal(muteados.formatearQueda(45 * 60 * 1000), '45m');
    assert.equal(muteados.formatearQueda(90 * 60 * 1000), '1h 30m');
    assert.equal(muteados.formatearQueda(60 * 60 * 1000), '1h');
    assert.equal(muteados.formatearQueda(24 * 60 * 60 * 1000), '24h');
  });
});
