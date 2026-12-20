// Respaldo y restauración de datos (hosts sin disco persistente).
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, it, after, mock } = require('node:test');

process.env.OWNER_NUMBER = '5216560000000';
const config = require('../config');
const respaldo = require('../src/respaldo');
const { procesarComando } = require('../src/commands');

after(() => respaldo.detenerRespaldoAuto());

function dirTemp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'respaldo-test-'));
}

function escribir(dir, nombre, contenido) {
  fs.writeFileSync(path.join(dir, nombre), typeof contenido === 'string' ? contenido : JSON.stringify(contenido));
}

describe('respaldo: crearRespaldo', () => {
  it('junta solo los archivos permitidos y salta lo demás', () => {
    const dir = dirTemp();
    escribir(dir, 'economy.json', { '5216561111111': { coins: 100 } });
    escribir(dir, 'level.json', { '5216561111111': { level: 2, xp: 50 } });
    escribir(dir, 'waifus.json', [{ nombre: 'Noe' }]); // catálogo: no entra
    escribir(dir, 'gacha.json', '{esto no es json'); // corrupto: se salta
    escribir(dir, 'afk.json', [1, 2]); // array: no es objeto plano, se salta
    // warns.json y antilink.json no existen: se saltan sin romper nada
    const b = respaldo.crearRespaldo(dir);
    assert.equal(b.app, 'pochetinxd-bot');
    assert.equal(b.version, 1);
    assert.deepEqual(Object.keys(b.archivos).sort(), ['economy.json', 'level.json']);
    assert.equal(b.archivos['economy.json']['5216561111111'].coins, 100);
  });

  it('con el directorio vacío devuelve un respaldo vacío, no un error', () => {
    const b = respaldo.crearRespaldo(dirTemp());
    assert.deepEqual(b.archivos, {});
  });
});

describe('respaldo: validarRespaldo', () => {
  const bueno = () => ({
    app: 'pochetinxd-bot',
    version: 1,
    fecha: new Date().toISOString(),
    archivos: { 'economy.json': { a: { coins: 1 } }, 'warns.json': {} },
  });

  it('acepta un respaldo bueno', () => {
    assert.equal(respaldo.validarRespaldo(bueno()).ok, true);
  });

  it('rechaza lo que no es un objeto, versión vieja y respaldo vacío', () => {
    assert.equal(respaldo.validarRespaldo(null).ok, false);
    assert.equal(respaldo.validarRespaldo([]).ok, false);
    assert.equal(respaldo.validarRespaldo('hola').ok, false);
    assert.equal(respaldo.validarRespaldo({ ...bueno(), version: 99 }).ok, false);
    assert.equal(respaldo.validarRespaldo({ ...bueno(), archivos: {} }).ok, false);
    assert.equal(respaldo.validarRespaldo({ version: 1 }).ok, false);
  });

  it('rechaza archivos fuera de la lista (catálogo, rutas, auth)', () => {
    for (const nombre of ['waifus.json', '../auth_info/creds.json', 'creds.json', 'economy.json.bak', '__proto__.json']) {
      const b = bueno();
      b.archivos[nombre] = {};
      assert.equal(respaldo.validarRespaldo(b).ok, false, nombre);
    }
  });

  it('rechaza valores que no son objetos planos', () => {
    const b1 = bueno();
    b1.archivos['economy.json'] = [1, 2];
    assert.equal(respaldo.validarRespaldo(b1).ok, false);
    const b2 = bueno();
    b2.archivos['economy.json'] = 'texto';
    assert.equal(respaldo.validarRespaldo(b2).ok, false);
  });

  it('rechaza claves __proto__/constructor/prototype en cualquier nivel', () => {
    const b = JSON.parse('{"app":"pochetinxd-bot","version":1,"archivos":{"economy.json":{"__proto__":{"x":1}}}}');
    assert.equal(respaldo.validarRespaldo(b).ok, false);
    assert.equal({}.x, undefined); // el parseo no contaminó nada
  });

  it('falla cerrado: lo anidado más allá de 10 niveles se rechaza aunque no traiga claves malas', () => {
    let json = '{"economy.json":';
    for (let i = 0; i < 12; i++) json += '{"n":';
    json += '{"__proto__":{"x":1}}';
    for (let i = 0; i < 12; i++) json += '}';
    json += '}';
    const b = { app: 'pochetinxd-bot', version: 1, archivos: JSON.parse(json) };
    assert.equal(respaldo.validarRespaldo(b).ok, false);
    assert.equal({}.x, undefined);
  });
});

describe('respaldo: restaurarRespaldo', () => {
  it('restaura con guardar() y no toca el disco si el respaldo es malo', () => {
    const llamadas = [];
    const guardar = (nombre, datos) => llamadas.push([nombre, datos]);
    const b = {
      app: 'pochetinxd-bot',
      version: 1,
      archivos: { 'economy.json': { a: { coins: 5 } }, 'level.json': { a: { level: 1 } } },
    };
    const r = respaldo.restaurarRespaldo(b, guardar);
    assert.equal(r.ok, true);
    assert.deepEqual(r.archivos, ['economy.json', 'level.json']);
    assert.equal(llamadas.length, 2);
    assert.equal(llamadas[0][1].a.coins, 5);

    const malo = { app: 'pochetinxd-bot', version: 1, archivos: { 'waifus.json': {} } };
    const r2 = respaldo.restaurarRespaldo(malo, guardar);
    assert.equal(r2.ok, false);
    assert.equal(llamadas.length, 2); // no se guardó nada del malo
  });

  it('si un archivo falla a la mitad, reporta el error y lo que sí se restauró', () => {
    const guardar = (nombre) => {
      if (nombre === 'level.json') throw new Error('disco lleno');
    };
    const b = {
      app: 'pochetinxd-bot',
      version: 1,
      archivos: { 'economy.json': { a: { coins: 5 } }, 'level.json': { a: { level: 1 } } },
    };
    const r = respaldo.restaurarRespaldo(b, guardar);
    assert.equal(r.ok, false);
    assert.match(r.error, /level\.json/);
    assert.deepEqual(r.restaurados, ['economy.json']);
  });

  it('tras restaurar, store.load devuelve los datos nuevos (la caché no se queda vieja)', () => {
    // No se usa restaurarRespaldo aquí porque solo acepta los 8
    // nombres reales y no se va a pisar data real en una prueba:
    // se prueba el mecanismo en el que se apoya (store.save
    // actualiza caché y disco a la vez).
    const store = require('../src/store');
    const nombre = '__test_respaldo_cache.json';
    const ruta = path.join(store.DATA_DIR, nombre);
    try {
      store.save(nombre, { v: 1 });
      assert.deepEqual(store.load(nombre, {}), { v: 1 });
      store.save(nombre, { v: 2 });
      assert.deepEqual(store.load(nombre, {}), { v: 2 });
    } finally {
      try { fs.unlinkSync(ruta); } catch { /* ya no estaba */ }
      store.clearCache();
    }
  });
});

describe('respaldo: nombre y envío', () => {
  it('nombreRespaldo tiene formato fecha-hora', () => {
    assert.match(respaldo.nombreRespaldo(new Date('2026-12-04T20:48:00')), /^respaldo-pochetinxd-20261204-2048\.json$/);
  });

  it('jidDueno es el número del dueño en @s.whatsapp.net', () => {
    assert.equal(respaldo.jidDueno(), '5216560000000@s.whatsapp.net');
    const antes = config.OWNER_NUMBER;
    config.OWNER_NUMBER = '';
    assert.equal(respaldo.jidDueno(), null);
    config.OWNER_NUMBER = antes;
  });

  it('enviarRespaldo manda el documento al dueño y borra el temporal', async () => {
    const dir = dirTemp();
    escribir(dir, 'economy.json', { a: { coins: 7 } });
    const enviados = [];
    const sockFalso = { sendMessage: async (jid, msg) => { enviados.push([jid, msg]); } };
    const r = await respaldo.enviarRespaldo(sockFalso, 'manual', dir);
    assert.equal(r.ok, true);
    assert.equal(r.archivos, 1);
    assert.equal(enviados.length, 1);
    assert.equal(enviados[0][0], '5216560000000@s.whatsapp.net');
    assert.equal(enviados[0][1].mimetype, 'application/json');
    assert.match(enviados[0][1].fileName, /^respaldo-pochetinxd-.*\.json$/);
    assert.ok(Buffer.isBuffer(enviados[0][1].document));
    const bundle = JSON.parse(enviados[0][1].document.toString('utf8'));
    assert.equal(bundle.archivos['economy.json'].a.coins, 7);
    assert.equal(fs.existsSync(path.join(os.tmpdir(), enviados[0][1].fileName)), false);
  });

  it('enviarRespaldo falla limpio sin OWNER_NUMBER', async () => {
    const antes = config.OWNER_NUMBER;
    config.OWNER_NUMBER = '';
    const sockFalso = { sendMessage: async () => { throw new Error('no debería llamarse'); } };
    const r = await respaldo.enviarRespaldo(sockFalso, 'manual', dirTemp());
    assert.equal(r.ok, false);
    config.OWNER_NUMBER = antes;
  });
});

describe('respaldo: programarRespaldoAuto', () => {
  it('no programa nada con RESPALDO_AUTO=false', () => {
    assert.equal(respaldo.programarRespaldoAuto({}, { RESPALDO_AUTO: false }), null);
  });

  it('programa una sola vez aunque se llame dos veces', () => {
    const t1 = respaldo.programarRespaldoAuto({}, { RESPALDO_AUTO: true, RESPALDO_CADA_HORAS: 24 });
    assert.ok(t1);
    const t2 = respaldo.programarRespaldoAuto({}, { RESPALDO_AUTO: true, RESPALDO_CADA_HORAS: 24 });
    assert.equal(t2, t1);
    respaldo.detenerRespaldoAuto();
    const t3 = respaldo.programarRespaldoAuto({}, { RESPALDO_AUTO: true, RESPALDO_CADA_HORAS: 24 });
    assert.ok(t3);
    assert.notEqual(t3, t1);
    respaldo.detenerRespaldoAuto();
  });
});

describe('respaldo: no mandar respaldo vacío', () => {
  it('enviarRespaldo no manda nada si no hay datos', async () => {
    let llamados = 0;
    const sockFalso = { sendMessage: async () => { llamados++; } };
    const r = await respaldo.enviarRespaldo(sockFalso, 'manual', dirTemp());
    assert.equal(r.ok, false);
    assert.match(r.error, /no hay datos/);
    assert.equal(llamados, 0);
  });
});

describe('respaldo: destino del envío', () => {
  it('jidDestinoRespaldo prefiere el JID de la propia cuenta del socket', () => {
    assert.equal(
      respaldo.jidDestinoRespaldo({ user: { id: '5216560000000:12@s.whatsapp.net' } }),
      '5216560000000@s.whatsapp.net',
    );
    assert.equal(
      respaldo.jidDestinoRespaldo({ user: { id: '123456789012345@lid' } }),
      '123456789012345@lid',
    );
    assert.equal(respaldo.jidDestinoRespaldo({}), '5216560000000@s.whatsapp.net');
    assert.equal(respaldo.jidDestinoRespaldo(null), '5216560000000@s.whatsapp.net');
  });

  it('enviarRespaldo manda al JID del socket, no al OWNER_NUMBER', async () => {
    const dir = dirTemp();
    escribir(dir, 'economy.json', { a: { coins: 1 } });
    const enviados = [];
    const sockFalso = {
      user: { id: '5216560000000:7@s.whatsapp.net' },
      sendMessage: async (jid, msg) => { enviados.push([jid, msg]); },
    };
    const r = await respaldo.enviarRespaldo(sockFalso, 'manual', dir);
    assert.equal(r.ok, true);
    assert.equal(enviados[0][0], '5216560000000@s.whatsapp.net');
  });
});

describe('respaldo: auto-respaldo tras reconexión', () => {
  it('usa el socket nuevo, no el viejo que se murió', async () => {
    // El envío lee data/ real, así que se pone un archivo temporal
    // y se borra al final (mismo patrón que tests/store.test.js).
    const store = require('../src/store');
    const ruta = path.join(store.DATA_DIR, 'economy.json');
    const env1 = [];
    const env2 = [];
    const sock1 = { sendMessage: async () => { env1.push(1); } };
    const sock2 = { sendMessage: async () => { env2.push(1); } };
    mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    try {
      fs.writeFileSync(ruta, JSON.stringify({ a: { coins: 1 } }));
      respaldo.programarRespaldoAuto(sock1, { RESPALDO_AUTO: true, RESPALDO_CADA_HORAS: 24 });
      // Reconexión: Baileys crea un socket nuevo y vuelve a llamar.
      respaldo.programarRespaldoAuto(sock2, { RESPALDO_AUTO: true, RESPALDO_CADA_HORAS: 24 });
      mock.timers.tick(10 * 60 * 1000); // primer envío
      await new Promise((r) => setImmediate(r)); // vaciar microtareas
      assert.equal(env1.length, 0);
      assert.equal(env2.length, 1);
    } finally {
      respaldo.detenerRespaldoAuto();
      try { fs.unlinkSync(ruta); } catch { /* ya no estaba */ }
      store.clearCache();
      mock.timers.reset(); // devuelve los timers reales
    }
  });
});

describe('respaldo: comando !restaurar', () => {
  const ctxBase = (esDueno, sock) => ({
    esDueno,
    sender: esDueno ? '5216560000000@s.whatsapp.net' : '5216569999999@s.whatsapp.net',
    jid: '5216560000000@s.whatsapp.net',
    sock,
    msg: { key: {}, message: { documentMessage: { fileLength: 200 } } },
  });

  it('un tercero no puede restaurar: se rechaza sin bajar el archivo', async () => {
    let descargas = 0;
    const sock = {
      downloadMediaMessage: async () => { descargas++; return Buffer.from('{}'); },
    };
    const r = await procesarComando('!restaurar', ctxBase(false, sock));
    assert.match(r, /solo para el dueño/);
    assert.equal(descargas, 0);
  });

  it('rechaza el archivo si pesa más de 5 MB aunque declare poco', async () => {
    const sock = {
      downloadMediaMessage: async () => Buffer.alloc(6 * 1024 * 1024),
    };
    const r = await procesarComando('!restaurar', ctxBase(true, sock));
    assert.match(r, /pesa demasiado/);
  });

  it('!respaldo de un tercero se rechaza sin mandar nada', async () => {
    let enviados = 0;
    const sock = { sendMessage: async () => { enviados++; } };
    const r = await procesarComando('!respaldo', ctxBase(false, sock));
    assert.match(r, /solo para el dueño/);
    assert.equal(enviados, 0);
  });
});

describe('respaldo: !restaurar pide buffer y deja copia previa', () => {
  const ctxBase = (sock) => ({
    esDueno: true,
    sender: '5216560000000@s.whatsapp.net',
    jid: '5216560000000@s.whatsapp.net',
    sock,
    msg: { key: {}, message: { documentMessage: { fileLength: 200 } } },
  });

  it('pide el archivo como buffer (sin eso Baileys 7 devuelve un stream)', async () => {
    let tipoPedido;
    // Simula la API real: sin 'buffer' devuelve un stream sin .length.
    const sock = {
      downloadMediaMessage: async (_msg, tipo) => {
        tipoPedido = tipo;
        return tipo === 'buffer' ? Buffer.from('esto no es json') : { pipe() {} };
      },
    };
    const r = await procesarComando('!restaurar', ctxBase(sock));
    assert.equal(tipoPedido, 'buffer');
    assert.match(r, /no es JSON/);
  });

  it('copiaPreviaDatos guarda <archivo>.previo.bak solo de lo que existe', () => {
    const dir = dirTemp();
    escribir(dir, 'economy.json', { a: { coins: 1 } });
    escribir(dir, 'waifus.json', [{ nombre: 'Noe' }]); // catálogo: no se copia
    const copiados = respaldo.copiaPreviaDatos(dir);
    assert.deepEqual(copiados, ['economy.json']);
    assert.equal(
      fs.readFileSync(path.join(dir, 'economy.json.previo.bak'), 'utf8'),
      JSON.stringify({ a: { coins: 1 } }),
    );
    assert.equal(fs.existsSync(path.join(dir, 'level.json.previo.bak')), false);
  });
});

describe('respaldo: viejo sin bot.json y envío con bot apagado', () => {
  it('un respaldo viejo sin bot.json restaura bien y no toca el estado del bot', () => {
    const guardados = [];
    const viejo = {
      app: 'pochetinxd-bot', version: 1,
      archivos: { 'economy.json': { a: { coins: 3 } }, 'level.json': { a: { level: 1 } } },
    };
    const r = respaldo.restaurarRespaldo(viejo, (n, datos) => guardados.push(n));
    assert.equal(r.ok, true);
    assert.deepEqual(guardados, ['economy.json', 'level.json']); // bot.json ni se menciona
  });

  it('enviarRespaldo no depende del estado !bot on/off', async () => {
    const dir = dirTemp();
    escribir(dir, 'bot.json', { chats: { '777@g.us': { on: false } } });
    escribir(dir, 'economy.json', { a: { coins: 1 } });
    const enviados = [];
    const sockFalso = { sendMessage: async (jid, msg) => { enviados.push([jid, msg]); } };
    const r = await respaldo.enviarRespaldo(sockFalso, 'auto', dir);
    assert.equal(r.ok, true);
    assert.equal(enviados.length, 1);
    const bundle = JSON.parse(enviados[0][1].document.toString('utf8'));
    assert.equal(bundle.archivos['bot.json'].chats['777@g.us'].on, false);
  });
});
