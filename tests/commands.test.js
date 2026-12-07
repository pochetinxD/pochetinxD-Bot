// tests/commands.test.js — Los nombres de los comandos no cambian.
// Solo comandos puros (sin disco ni WhatsApp): !ping, !menu, !info,
// !antispam de no-dueño y comando desconocido.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { procesarComando } = require('../src/commands');
const config = require('../config');

describe('comandos (nombres y respuestas básicas)', () => {
  it('!ping responde pong', async () => {
    assert.equal(await procesarComando('!ping', {}), 'pong 🏓');
  });

  it('!menu lista los comandos de grupo, economía y gacha, con foto y canal', async () => {
    const menu = await procesarComando('!menu', {});
    assert.equal(menu.image, config.MENU_IMAGE, 'el menú debe traer la foto del logo');
    const texto = menu.text;
    for (const cmd of ['!kick', '!balance', '!rollwaifu', '!profile', '!tagall', '!antispam', '!canal', '!play']) {
      assert.ok(texto.includes(cmd), `el menú debería incluir ${cmd}`);
    }
    assert.ok(texto.includes(config.CHANNEL_URL), 'el menú debe traer el link del canal');
    assert.ok(texto.includes('Pinterest'), 'el menú debe mencionar Pinterest en !dl');
    assert.ok(texto.includes('!pin'), 'el menú debe incluir !pin');
  });

  it('!canal devuelve el link del canal', async () => {
    const r = await procesarComando('!canal', {});
    assert.ok(r.includes(config.CHANNEL_URL), 'debería traer el link del canal');
    assert.ok(r.includes(config.CHANNEL_NAME), 'debería traer el nombre del canal');
  });

  it('!play sin nada pide el link o la rola', async () => {
    const r = await procesarComando('!play', {});
    assert.ok(r.includes('Pásame el link o la rola'), 'debería pedir el link o la rola');
  });

  it('!play con link de otra página lo rechaza sin descargar', async () => {
    const r = await procesarComando('!play https://example.com/audio.mp3', {});
    assert.ok(r.includes('no es de TikTok, YouTube, Instagram, Facebook o Pinterest'), 'debería rechazar la plataforma');
  });

  it('!dl sin link pide el link o la búsqueda', async () => {
    const r = await procesarComando('!dl', {});
    assert.ok(r.includes('Pásame el link o lo que quieres buscar'), 'debería pedir el link o la búsqueda');
  });

  it('!dl con link de otra página lo rechaza sin descargar', async () => {
    const r = await procesarComando('!dl https://example.com/video.mp4', {});
    assert.ok(r.includes('no es de TikTok, YouTube, Instagram, Facebook o Pinterest'), 'debería rechazar la plataforma');
  });

  it('!info no muestra el número completo del dueño', async () => {
    const info = await procesarComando('!info', {});
    assert.ok(!info.includes(config.OWNER_NUMBER), 'el número del dueño no debe salir completo');
    assert.ok(info.includes('****'), 'debería salir enmascarado');
  });

  it('!antispam es solo para el dueño', async () => {
    const r = await procesarComando('!antispam', { esDueno: false });
    assert.match(r, /solo para el dueño/);
  });

  it('!pin sin búsqueda pide qué buscar', async () => {
    const r = await procesarComando('!pin', {});
    assert.ok(r.includes('Pásame qué buscar en Pinterest'), 'debería pedir la búsqueda');
  });

  it('!pin manda las 7 fotos por el sock y borra los temporales', async (t) => {
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const pinterest = require('../src/pinterest');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pochetinxd-dl-'));
    const fotos = [1, 2].map((i) => {
      const ruta = path.join(dir, `foto-${i}.jpg`);
      fs.writeFileSync(ruta, Buffer.alloc(512, i));
      return { ruta, tamanoMB: 0.001, extension: 'jpg', mimetype: 'image/jpeg' };
    });
    t.mock.method(pinterest, 'buscarPinterest', async () => fotos);
    const enviados = [];
    const sockFalso = { sendMessage: async (jid, contenido) => { enviados.push({ jid, contenido }); } };
    const r = await procesarComando('!pin gatos', { sock: sockFalso, jid: '123@s.whatsapp.net', msg: {} });
    assert.equal(enviados.length, 2, 'debería mandar las 2 fotos');
    assert.equal(enviados[0].contenido.caption, '📌 1/2');
    assert.equal(enviados[1].contenido.caption, '📌 2/2');
    assert.ok(r.includes('2 foto(s)'), 'debería resumir cuántas mandó');
    assert.equal(fs.existsSync(dir), false, 'los temporales deben borrarse');
  });

  it('!pin con error de búsqueda devuelve el mensaje sin romperse', async (t) => {
    const pinterest = require('../src/pinterest');
    t.mock.method(pinterest, 'buscarPinterest', async () => { throw new Error('No encontré nada en Pinterest con eso, we.'); });
    const r = await procesarComando('!pin zzzznada', {});
    assert.ok(r.includes('No encontré nada'), 'debería devolver el error de la búsqueda');
  });

  it('!rollwaifu con imagen la pega al roll', async (t) => {
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const gacha = require('../src/gacha');
    const waifusApi = require('../src/waifus_api');
    const clasificados = require('../src/clasificados');
    const { borrarDescarga } = require('../src/descargas');
    t.mock.method(gacha, 'roll', () => '🎲 *Roll*\n\n*Alguien* — Serie\nRareza: común ⭐');
    // Sin clasificados: el roll debe caer a nekos.best, no a la red
    // real (el pool local puede tener datos y sería inestable).
    t.mock.method(clasificados, 'imagenClasificadaAlAzar', async () => { throw new Error('sin clasificados'); });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pochetinxd-dl-'));
    const ruta = path.join(dir, 'waifu.png');
    fs.writeFileSync(ruta, Buffer.alloc(512, 7));
    t.mock.method(waifusApi, 'obtenerImagenWaifu', async () => ({ ruta, tamanoMB: 0.001, extension: 'png', mimetype: 'image/png', artista: 'Alguien', fuente: null }));
    const r = await procesarComando('!rollwaifu', {});
    try {
      assert.equal(r.image, ruta, 'debería traer la imagen');
      assert.equal(r.temporal, true, 'la imagen es temporal y se borra tras mandarla');
      assert.ok(r.text.includes('Roll'), 'el texto del roll debe ir de caption');
      assert.ok(r.text.includes('Ilustración'), 'debe aclarar que la imagen es al azar');
    } finally { borrarDescarga(ruta); }
  });

  it('!rollwaifu prefiere una imagen clasificada del sitio', async (t) => {
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const gacha = require('../src/gacha');
    const waifusApi = require('../src/waifus_api');
    const clasificados = require('../src/clasificados');
    const { borrarDescarga } = require('../src/descargas');
    t.mock.method(gacha, 'roll', () => '🎲 *Roll*\n\n*Alguien* — Serie\nRareza: común ⭐');
    let intentoNekos = false;
    t.mock.method(waifusApi, 'obtenerImagenWaifu', async () => { intentoNekos = true; throw new Error('no debería llamarse'); });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pochetinxd-dl-'));
    const ruta = path.join(dir, 'waifu.png');
    fs.writeFileSync(ruta, Buffer.alloc(512, 9));
    t.mock.method(clasificados, 'imagenClasificadaAlAzar', async () => ({ ruta, tamanoMB: 0.001, extension: 'png', mimetype: 'image/png', genero: 'mujer', artista: 'Alguien', fuente: null }));
    const r = await procesarComando('!rollwaifu', {});
    try {
      assert.equal(r.image, ruta, 'debería traer la imagen clasificada');
      assert.ok(r.text.includes('clasificada'), 'debe decir que es clasificada');
      assert.ok(r.text.includes('mujer'), 'debe decir el género clasificado');
      assert.equal(intentoNekos, false, 'no debería pedirle nada a nekos.best');
    } finally { borrarDescarga(ruta); }
  });

  it('!rollwaifu sin imagen (API caída) sale solo con texto', async (t) => {
    const gacha = require('../src/gacha');
    const waifusApi = require('../src/waifus_api');
    const clasificados = require('../src/clasificados');
    t.mock.method(gacha, 'roll', () => '🎲 *Roll*\n\n*Alguien* — Serie\nRareza: común ⭐');
    // Sin clasificados y sin nekos.best: solo texto, sin tocar la red.
    t.mock.method(clasificados, 'imagenClasificadaAlAzar', async () => { throw new Error('sin clasificados'); });
    t.mock.method(waifusApi, 'obtenerImagenWaifu', async () => { throw new Error('nekos.best no respondió'); });
    const r = await procesarComando('!rollwaifu', {});
    assert.equal(typeof r, 'string', 'sin imagen el roll es solo texto');
    assert.ok(r.includes('Roll'), 'el texto del roll debe salir igual');
  });

  it('!c es atajo de !claim', async (t) => {
    const gacha = require('../src/gacha');
    t.mock.method(gacha, 'claim', () => '💍 ¡Alguien ahora es tuya!');
    const r = await procesarComando('!c', {});
    assert.equal(r, '💍 ¡Alguien ahora es tuya!');
  });

  it('un comando desconocido sugiere el menú y no rompe nada', async () => {
    const r = await procesarComando('!noexiste123', {});
    assert.match(r, /menu/);
  });

  it('un texto sin prefijo no es un comando', async () => {
    assert.equal(await procesarComando('hola, qué onda', {}), null);
  });
});
