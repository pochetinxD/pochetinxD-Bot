// tests/ajustes.test.js — !tag por prefijo y ajustes por grupo
// (solo node:test, sin WhatsApp: socket y metadatos falsos).
// Los ajustes se guardan en data/ajustes.json: si ya existía un
// archivo real se respalda y se restaura al terminar, para que
// correr los tests nunca borre los ajustes de Alan.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ajustes = require('../src/ajustes');
const grupo = require('../src/group');
const antispam = require('../src/antispam');
const respaldo = require('../src/respaldo');
const store = require('../src/store');
const config = require('../config');
const { procesarComando } = require('../src/commands');

// GIDs propios de este archivo: los demás tests corren en otros
// procesos sobre el mismo data/ y no deben pisarse.
const GID = '7777777777-3333333333@g.us';
const GID2 = '6666666666-4444444444@g.us';
const BOT = '5219999999999@s.whatsapp.net';
const ADMIN = '5211111111111@s.whatsapp.net';

const rutaAjustes = path.join(store.DATA_DIR, 'ajustes.json');
let respaldoArchivo = null;

before(() => {
  if (fs.existsSync(rutaAjustes)) respaldoArchivo = fs.readFileSync(rutaAjustes, 'utf8');
  store.clearCache();
  try { fs.unlinkSync(rutaAjustes); } catch { /* no existía */ }
});

after(() => {
  store.clearCache();
  if (respaldoArchivo != null) fs.writeFileSync(rutaAjustes, respaldoArchivo, 'utf8');
  else try { fs.unlinkSync(rutaAjustes); } catch { /* no existía */ }
});

beforeEach(() => {
  ajustes.resetAjuste(GID);
  ajustes.resetAjuste(GID2);
  grupo.resetCooldownTag();
  antispam.resetStats();
});

function metaGrupo() {
  return {
    id: GID,
    subject: 'Grupo de prueba',
    participants: [
      { id: BOT, admin: 'admin' }, // +52, pero es el bot: nunca se menciona
      { id: ADMIN, admin: 'admin' }, // +52
      { id: '5255555555555@s.whatsapp.net', admin: null }, // +52
      { id: '14155550123@s.whatsapp.net', admin: null }, // +1
      { id: '555000111@lid', phoneNumber: '34600111222@s.whatsapp.net', admin: null }, // +34 vía phoneNumber
      { id: '999888777@lid', admin: null }, // @lid sin teléfono: se salta
    ],
  };
}

function ctxAdmin(extra = {}) {
  return {
    jid: GID, sender: ADMIN, esDueno: false, isGroup: true, isAdmin: true, isBotAdmin: true,
    sock: { user: { id: BOT }, sendMessage: async () => {} },
    metaGrupo: metaGrupo(), msg: {}, ...extra,
  };
}

describe('ajustes por grupo: defaults, overrides y reset', () => {
  it('sin overrides, los valores salen de config.js (msgmin/msg10min con el default estricto de grupo)', () => {
    const { valores, overrides } = ajustes.obtenerAjustes(GID);
    assert.deepEqual(overrides, {});
    assert.equal(valores.antispam, !!config.ANTISPAM_ENABLED);
    assert.equal(valores.msgmin, Math.max(3, Math.floor(config.MAX_MSG_PER_MIN * config.GROUP_STRICT_MULTIPLIER)));
    assert.equal(valores.msg10min, Math.max(10, Math.floor(config.MAX_MSG_PER_10MIN * config.GROUP_STRICT_MULTIPLIER)));
    assert.equal(valores.reenviados, config.MAX_FORWARDED_PER_HOUR);
    assert.equal(valores.links, config.MAX_LINKS_PER_MSG);
    assert.equal(valores.mute, config.MUTE_SECONDS);
    assert.equal(valores.tagcooldown, 60);
  });

  it('poner un ajuste guarda solo el override de ese grupo', () => {
    const r = ajustes.ponerAjuste(GID, 'msgmin', '20');
    assert.equal(r.ok, true);
    assert.equal(r.valor, 20);
    const a = ajustes.obtenerAjustes(GID);
    assert.equal(a.valores.msgmin, 20);
    assert.deepEqual(a.overrides, { msgmin: 20 });
    // El otro grupo no se entera.
    assert.deepEqual(ajustes.obtenerAjustes(GID2).overrides, {});
  });

  it('reset parcial regresa una clave y reset total limpia el grupo', () => {
    ajustes.ponerAjuste(GID, 'msgmin', '20');
    ajustes.ponerAjuste(GID, 'links', '5');
    const r1 = ajustes.resetAjuste(GID, 'msgmin');
    assert.equal(r1.ok, true);
    assert.equal(r1.habia, true);
    assert.deepEqual(ajustes.obtenerAjustes(GID).overrides, { links: 5 });
    const r2 = ajustes.resetAjuste(GID);
    assert.equal(r2.ok, true);
    assert.equal(r2.habia, true);
    assert.deepEqual(ajustes.obtenerAjustes(GID).overrides, {});
    // Resetear de nuevo ya no había nada.
    assert.equal(ajustes.resetAjuste(GID).habia, false);
  });

  it('clave desconocida o valor fuera de rango no guarda nada', () => {
    for (const [clave, valor] of [
      ['noexiste', '5'],
      ['msgmin', '2'], // mínimo 3
      ['msgmin', '121'], // máximo 120
      ['msgmin', 'abc'],
      ['msgmin', '3.5'],
      ['links', '-1'],
      ['tagcooldown', '3601'],
      ['antispam', 'quizá'],
    ]) {
      const r = ajustes.ponerAjuste(GID, clave, valor);
      assert.equal(r.ok, false, `${clave}=${valor} debería rechazarse`);
      assert.ok(r.error, 'debería explicar el error');
    }
    assert.deepEqual(ajustes.obtenerAjustes(GID).overrides, {}, 'nada debió guardarse');
    assert.equal(ajustes.resetAjuste(GID, 'noexiste').ok, false);
  });

  it('los rangos exactos de cada clave se aceptan en los bordes', () => {
    const bordes = [
      ['msgmin', 3], ['msgmin', 120],
      ['msg10min', 10], ['msg10min', 1000],
      ['reenviados', 0], ['reenviados', 500],
      ['links', 0], ['links', 20],
      ['mute', 10], ['mute', 86400],
      ['tagcooldown', 0], ['tagcooldown', 3600],
    ];
    for (const [clave, valor] of bordes) {
      assert.equal(ajustes.ponerAjuste(GID, clave, String(valor)).ok, true, `${clave}=${valor}`);
      assert.equal(ajustes.obtenerAjustes(GID).valores[clave], valor);
    }
    assert.equal(ajustes.ponerAjuste(GID, 'antispam', 'off').valor, false);
    assert.equal(ajustes.ponerAjuste(GID, 'antispam', 'on').valor, true);
  });

  it('un ajustes.json con basura se ignora y vale el default', () => {
    store.save('ajustes.json', { groups: { [GID]: { msgmin: 'muchos', links: 999, mute: 30, inventada: 1 } } });
    const { valores, overrides } = ajustes.obtenerAjustes(GID);
    assert.equal(valores.msgmin, ajustes.CLAVES.msgmin.defecto());
    assert.equal(valores.links, config.MAX_LINKS_PER_MSG);
    assert.equal(valores.mute, 30, 'el valor sano sí se respeta');
    assert.deepEqual(overrides, { mute: 30 });
  });

  it('textoAjustes marca overrides con ✏️ y defaults con (default)', () => {
    ajustes.ponerAjuste(GID, 'msgmin', '20');
    const texto = ajustes.textoAjustes(GID);
    assert.match(texto, /msgmin: \*20\* ✏️/);
    assert.match(texto, /links: \*\d+\* \(default\)/);
    assert.match(texto, /!ajuste <clave> <valor>/);
    const compacto = ajustes.textoAjustes(GID, { compacto: true });
    assert.match(compacto, /msgmin: 20 ✏️/);
    assert.ok(!compacto.includes('Cambiar:'), 'el compacto no trae el uso completo');
  });
});

describe('ajustes: comandos !ajustes / !ajuste', () => {
  it('!ajustes muestra los valores y !ajuste cambia y resetea', async () => {
    assert.match(await procesarComando('!ajustes', ctxAdmin()), /Ajustes de este grupo/);
    assert.match(await procesarComando('!ajuste msgmin 20', ctxAdmin()), /msgmin = 20/);
    assert.equal(ajustes.obtenerAjustes(GID).valores.msgmin, 20);
    assert.match(await procesarComando('!ajuste antispam off', ctxAdmin()), /antispam = off/);
    assert.match(await procesarComando('!ajuste reset msgmin', ctxAdmin()), /volvió a su default/);
    assert.match(await procesarComando('!ajuste reset', ctxAdmin()), /reseteados/);
    assert.deepEqual(ajustes.obtenerAjustes(GID).overrides, {});
  });

  it('!ajuste con clave mala, sin valor o fuera de rango explica y no guarda', async () => {
    assert.match(await procesarComando('!ajuste', ctxAdmin()), /Uso: !ajuste/);
    assert.match(await procesarComando('!ajuste noexiste 5', ctxAdmin()), /no existe/);
    assert.match(await procesarComando('!ajuste msgmin', ctxAdmin()), /Te faltó el valor/);
    assert.match(await procesarComando('!ajuste msgmin 999', ctxAdmin()), /va de 3 a 120/);
    assert.deepEqual(ajustes.obtenerAjustes(GID).overrides, {});
  });

  it('ver y cambiar ajustes es solo-admins, igual que !viewconf', async () => {
    assert.match(await procesarComando('!ajustes', ctxAdmin({ isAdmin: false })), /solo lo hacen los admins/);
    assert.match(await procesarComando('!ajuste msgmin 20', ctxAdmin({ isAdmin: false })), /solo lo hacen los admins/);
    assert.match(await procesarComando('!ajustes', ctxAdmin({ isGroup: false })), /solo funciona en grupos/);
    assert.deepEqual(ajustes.obtenerAjustes(GID).overrides, {});
  });

  it('!viewconf incluye los ajustes y el menú trae !tag/!ajustes/!ajuste', async () => {
    const r = await procesarComando('!viewconf', ctxAdmin());
    assert.match(r, /Bienvenida:/);
    assert.match(r, /Ajustes del grupo/);
    assert.match(r, /tagcooldown:/);
    const menu = await procesarComando('!menu', {});
    for (const cmd of ['!tag +52', '!ajustes', '!ajuste']) {
      assert.ok(menu.text.includes(cmd), `el menú debería incluir ${cmd}`);
    }
  });
});

describe('!tag por prefijo: parseo y matching', () => {
  it('extraerTag entiende prefijo simple, lista y lista con espacio', () => {
    assert.deepEqual(grupo.extraerTag(['+52', 'hola', 'a', 'todos']), { prefijos: ['52'], texto: 'hola a todos' });
    assert.deepEqual(grupo.extraerTag(['+52,+1', 'hola']), { prefijos: ['52', '1'], texto: 'hola' });
    assert.deepEqual(grupo.extraerTag(['+52,', '+1', 'hola']), { prefijos: ['52', '1'], texto: 'hola' });
    assert.deepEqual(grupo.extraerTag(['52', 'sin', 'más']), { prefijos: ['52'], texto: 'sin más' });
    // El texto puede empezar con número: no se lo come como prefijo.
    assert.deepEqual(grupo.extraerTag(['+52', '123', 'vamos']), { prefijos: ['52'], texto: '123 vamos' });
    // Prefijos repetidos se deduplican.
    assert.deepEqual(grupo.extraerTag(['+52,+52', 'hola']).prefijos, ['52']);
  });

  it('extraerTag rechaza uso incorrecto', () => {
    assert.ok(grupo.extraerTag([]).error, 'sin nada');
    assert.ok(grupo.extraerTag(['hola']).error, 'sin prefijo');
    assert.ok(grupo.extraerTag(['+52']).error, 'sin texto');
    assert.ok(grupo.extraerTag(['+1234567', 'hola']).error, 'prefijo de 7 dígitos');
    assert.ok(grupo.extraerTag(['+52,abc', 'hola']).error, 'lista con basura');
  });

  it('filtrarPorPrefijo excluye al bot y cuenta los @lid sin número', () => {
    const { mencionados, saltadosSinNumero } = grupo.filtrarPorPrefijo(
      metaGrupo().participants, ['52'], BOT,
    );
    assert.deepEqual(mencionados.map(m => m.numero), ['5211111111111', '5255555555555']);
    assert.equal(saltadosSinNumero, 1);
    // +34 cae por phoneNumber aunque su id sea @lid.
    const es = grupo.filtrarPorPrefijo(metaGrupo().participants, ['34'], BOT);
    assert.deepEqual(es.mencionados, [{ id: '555000111@lid', numero: '34600111222' }]);
  });

  it('!tag +52 menciona solo a los +52, con texto, conteo y saltados', async () => {
    const r = await procesarComando('!tag +52 reunión a las 5', ctxAdmin());
    assert.ok(r.text.includes('reunión a las 5'));
    assert.ok(r.text.includes('@5211111111111'));
    assert.ok(r.text.includes('@5255555555555'));
    assert.ok(!r.text.includes('@14155550123'), 'el +1 no va');
    assert.ok(!r.text.includes('@5219999999999'), 'el bot no va');
    assert.match(r.text, /2 mencionado\(s\) de \+52/);
    assert.match(r.text, /1 sin número conocido se saltaron/);
    assert.deepEqual(r.mentions.sort(), ['5211111111111@s.whatsapp.net', '5255555555555@s.whatsapp.net']);
  });

  it('!tag con lista +52,+1 menciona ambas regiones', async () => {
    const r = await procesarComando('!tag +52,+1 hola a todos', ctxAdmin());
    assert.equal(r.mentions.length, 3);
    assert.ok(r.mentions.includes('14155550123@s.whatsapp.net'));
    assert.match(r.text, /3 mencionado\(s\) de \+52, \+1/);
  });

  it('si nadie coincide, avisa claro, no manda mención vacía ni gasta cooldown', async () => {
    const r = await procesarComando('!tag +99 ¿alguien?', ctxAdmin());
    assert.match(r, /Nadie en el grupo empieza con \+99/);
    assert.match(r, /1 sin número conocido se saltaron/);
    // El cooldown no se gastó: un tag bueno entra de inmediato.
    const r2 = await procesarComando('!tag +52 ahora sí', ctxAdmin());
    assert.equal(r2.mentions.length, 2);
  });

  it('!tag sin prefijo o sin texto responde el uso; sin admin se rechaza', async () => {
    assert.match(await procesarComando('!tag', ctxAdmin()), /Uso: !tag \+52/);
    assert.match(await procesarComando('!tag hola', ctxAdmin()), /Uso: !tag \+52/);
    assert.match(await procesarComando('!tag +52', ctxAdmin()), /Te faltó el texto/);
    assert.match(await procesarComando('!tag +52 hola', ctxAdmin({ isAdmin: false })), /solo lo hacen los admins/);
    assert.match(await procesarComando('!tag +52 hola', ctxAdmin({ isGroup: false })), /solo funciona en grupos/);
  });
});

describe('cooldown compartido !tag / !tagall', () => {
  it('usar !tag bloquea !tagall y viceversa, con cuánto falta', async () => {
    const r = await procesarComando('!tag +52 hola', ctxAdmin());
    assert.equal(r.mentions.length, 2);
    assert.match(await procesarComando('!tagall', ctxAdmin()), /Espera \d+s para otro tag/);
    assert.match(await procesarComando('!tag +52 otra vez', ctxAdmin()), /Espera \d+s/);

    grupo.resetCooldownTag();
    const r2 = await procesarComando('!tagall', ctxAdmin());
    assert.ok(r2.mentions.length >= 2);
    assert.match(await procesarComando('!tag +52 hola', ctxAdmin()), /Espera \d+s/);
  });

  it('tagcooldown ajustable: 0 apaga el cooldown y un valor alto se respeta', async () => {
    ajustes.ponerAjuste(GID, 'tagcooldown', '0');
    assert.equal((await procesarComando('!tag +52 uno', ctxAdmin())).mentions.length, 2);
    assert.ok((await procesarComando('!tagall', ctxAdmin())).mentions.length >= 2, 'sin cooldown, tagall entra luego luego');

    grupo.resetCooldownTag();
    ajustes.ponerAjuste(GID, 'tagcooldown', '3600');
    await procesarComando('!tag +52 uno', ctxAdmin());
    const espera = grupo.esperaTagMs(GID);
    assert.ok(espera > 3500 * 1000, `debería faltar casi 1h, faltan ${espera}ms`);
    assert.match(await procesarComando('!tagall', ctxAdmin()), /Espera 3\d{3}s/);
  });
});

describe('antispam con ajustes por grupo', () => {
  function mensaje(sender, texto, { reenviado = false } = {}) {
    return {
      key: { remoteJid: GID, participant: `${sender}@s.whatsapp.net` },
      message: { extendedTextMessage: { text: texto, contextInfo: reenviado ? { isForwarded: true } : {} } },
    };
  }

  it('msgmin del grupo manda sobre el global: límite alto deja pasar la ráfaga', () => {
    ajustes.ponerAjuste(GID, 'msgmin', '20');
    const ef = ajustes.ajustesEfectivos(GID);
    let ultimo;
    // 10 mensajes en un minuto: con el default de grupo (5) ya
    // estaría muteado; con msgmin 20 pasa.
    for (let i = 0; i < 10; i++) {
      ultimo = antispam.revisarMensaje(mensaje('5213333333333', `mensaje ${i}`), { isGroup: true, ajustes: ef });
    }
    assert.equal(ultimo.allowed, true);
  });

  it('msgmin bajo del grupo mutea antes, con el mute ajustado', () => {
    ajustes.ponerAjuste(GID, 'msgmin', '3');
    ajustes.ponerAjuste(GID, 'mute', '300');
    const ef = ajustes.ajustesEfectivos(GID);
    let ultimo;
    for (let i = 0; i < 4; i++) {
      ultimo = antispam.revisarMensaje(mensaje('5214444444444', `mensaje ${i}`), { isGroup: true, ajustes: ef });
    }
    assert.equal(ultimo.allowed, false);
    assert.equal(ultimo.reason, 'rate-limit-min');
    assert.match(ultimo.warnText, /300s/, 'el mute es el del grupo, no el global');
  });

  it('links y reenviados del grupo se respetan', () => {
    ajustes.ponerAjuste(GID, 'links', '0');
    let ef = ajustes.ajustesEfectivos(GID);
    const r1 = antispam.revisarMensaje(
      mensaje('5215555555555', 'mira https://example.com'), { isGroup: true, ajustes: ef },
    );
    assert.equal(r1.allowed, false);
    assert.equal(r1.reason, 'demasiados-links');

    ajustes.ponerAjuste(GID, 'links', '5');
    ef = ajustes.ajustesEfectivos(GID);
    const r2 = antispam.revisarMensaje(
      mensaje('5216666666666', 'a https://a.com b https://b.com c https://c.com'),
      { isGroup: true, ajustes: ef },
    );
    assert.equal(r2.allowed, true, '3 links con límite 5 pasa (global era 2)');

    ajustes.ponerAjuste(GID, 'reenviados', '0');
    ef = ajustes.ajustesEfectivos(GID);
    const r3 = antispam.revisarMensaje(
      mensaje('5217777777777', 'reenvío', { reenviado: true }), { isGroup: true, ajustes: ef },
    );
    assert.equal(r3.allowed, false);
    assert.equal(r3.reason, 'reenviado-hora');
  });

  it('antispam off en el grupo deja pasar la ráfaga, pero la blocklist sigue valiendo', () => {
    ajustes.ponerAjuste(GID, 'antispam', 'off');
    const ef = ajustes.ajustesEfectivos(GID);
    assert.equal(ef.antispam, false);
    let ultimo;
    for (let i = 0; i < 15; i++) {
      ultimo = antispam.revisarMensaje(mensaje('5218888888888', `mensaje ${i}`), { isGroup: true, ajustes: ef });
    }
    assert.equal(ultimo.allowed, true, 'con el antispam del grupo apagado no hay mute por ráfaga');

    const bloqueado = '5210000000000';
    config.BLOCKLIST.push(bloqueado);
    try {
      const r = antispam.revisarMensaje(mensaje(bloqueado, 'hola'), { isGroup: true, ajustes: ef });
      assert.equal(r.allowed, false, 'la blocklist vale aunque el grupo apague su antispam');
      assert.equal(r.reason, 'blocklist');
    } finally {
      config.BLOCKLIST.splice(config.BLOCKLIST.indexOf(bloqueado), 1);
    }
  });

  it('el interruptor general del dueño apaga todo, aunque el grupo prenda su antispam', () => {
    ajustes.ponerAjuste(GID, 'antispam', 'on');
    const original = config.ANTISPAM_ENABLED;
    config.ANTISPAM_ENABLED = false;
    try {
      assert.equal(ajustes.ajustesEfectivos(GID).antispam, false, 'general off = todo off');
      assert.match(ajustes.textoAjustes(GID), /apagado en general/);
    } finally {
      config.ANTISPAM_ENABLED = original;
    }
    // Con el general prendido, el on del grupo sí vale.
    if (original) assert.equal(ajustes.ajustesEfectivos(GID).antispam, true);
  });

  it('sin ajustes (privado) los límites globales no cambian', () => {
    let ultimo;
    for (let i = 0; i < config.MAX_MSG_PER_MIN + 1; i++) {
      ultimo = antispam.revisarMensaje(mensaje('5212222222222', `mensaje ${i}`), {});
    }
    assert.equal(ultimo.allowed, false);
    assert.equal(ultimo.reason, 'rate-limit-min');
  });
});

describe('respaldo incluye los ajustes', () => {
  it('ajustes.json está en la allowlist y entra al respaldo', () => {
    assert.ok(respaldo.ARCHIVOS_RESPALDO.includes('ajustes.json'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pochetinxd-respaldo-'));
    try {
      fs.writeFileSync(path.join(dir, 'ajustes.json'), JSON.stringify({ groups: { [GID]: { msgmin: 20 } } }));
      const b = respaldo.crearRespaldo(dir);
      assert.deepEqual(b.archivos['ajustes.json'], { groups: { [GID]: { msgmin: 20 } } });
      const v = respaldo.validarRespaldo(b);
      assert.equal(v.ok, true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
