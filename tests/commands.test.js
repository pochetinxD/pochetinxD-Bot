// tests/commands.test.js — Los nombres de los comandos no cambian.
// Solo comandos puros (sin disco ni WhatsApp): !ping, !menu, !info,
// !antispam de no-dueño y comando desconocido.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { procesarComando } = require('../src/commands');
const config = require('../config');
const bienvenida = require('../src/bienvenida');
const muteados = require('../src/muteados');
const store = require('../src/store');

describe('comandos (nombres y respuestas básicas)', () => {
  it('!ping responde pong', async () => {
    assert.equal(await procesarComando('!ping', {}), 'pong 🏓');
  });

  it('!menu lista los comandos de grupo, economía y gacha, con foto y canal', async () => {
    const menu = await procesarComando('!menu', {});
    assert.equal(menu.image, config.MENU_IMAGE, 'el menú debe traer la foto del logo');
    const texto = menu.text;
    for (const cmd of ['!kick', '!balance', '!rollwaifu', '!profile', '!tagall', '!antispam', '!canal', '!mp4', '!dl', '!play']) {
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

  it('!mp4 sin link pide el link o la búsqueda con ejemplos de !mp4', async () => {
    const r = await procesarComando('!mp4', {});
    assert.ok(r.includes('Pásame el link o lo que quieres buscar'), 'debería pedir el link o la búsqueda');
    assert.ok(r.includes('!mp4 https://'), 'el ejemplo debería usar !mp4');
  });

  it('!mp4 con link de otra página lo rechaza sin descargar', async () => {
    const r = await procesarComando('!mp4 https://example.com/video.mp4', {});
    assert.ok(r.includes('no es de TikTok, YouTube, Instagram, Facebook o Pinterest'), 'debería rechazar la plataforma');
  });

  it('!mp4 baja video igual que !dl (descargarVideo, no audio)', async (t) => {
    const descargas = require('../src/descargas');
    let entradaVideo = null;
    let llamoAudio = false;
    t.mock.method(descargas, 'descargarVideo', async (entrada) => {
      entradaVideo = entrada;
      return { ruta: '/tmp/video.mp4', tamanoMB: 3.2, extension: 'mp4', mimetype: 'video/mp4', consulta: entrada };
    });
    t.mock.method(descargas, 'descargarAudio', async () => { llamoAudio = true; throw new Error('no debería bajar audio'); });
    const r = await procesarComando('!mp4 doors soundtrack', {});
    assert.equal(entradaVideo, 'doors soundtrack');
    assert.equal(llamoAudio, false, '!mp4 no debe llamar descargarAudio');
    assert.equal(r.video, '/tmp/video.mp4');
    assert.ok(r.text.includes('Video') || r.text.includes('YouTube'));
  });

  it('!play baja solo audio y nunca devuelve video', async (t) => {
    const descargas = require('../src/descargas');
    let entradaAudio = null;
    let llamoVideo = false;
    t.mock.method(descargas, 'descargarAudio', async (entrada) => {
      entradaAudio = entrada;
      return { ruta: '/tmp/audio.m4a', tamanoMB: 2.1, extension: 'm4a', mimetype: 'audio/mp4', consulta: entrada };
    });
    t.mock.method(descargas, 'descargarVideo', async () => { llamoVideo = true; throw new Error('no debería bajar video'); });
    const r = await procesarComando('!play doors soundtrack', {});
    assert.equal(entradaAudio, 'doors soundtrack');
    assert.equal(llamoVideo, false, '!play no debe llamar descargarVideo');
    assert.equal(r.audio, '/tmp/audio.m4a');
    assert.equal(r.video, undefined, '!play no debe devolver video');
    assert.equal(r.document, undefined, 'm4a de !play va como audio, no documento');
  });

  it('!play con audio pesado lo manda como documento, no como audio', async (t) => {
    const descargas = require('../src/descargas');
    t.mock.method(descargas, 'descargarAudio', async (entrada) => (
      { ruta: '/tmp/mix.m4a', tamanoMB: 40, extension: 'm4a', mimetype: 'audio/mp4', consulta: entrada }
    ));
    const r = await procesarComando('!play mix larguísimo', {});
    assert.equal(r.audio, undefined, 'audio >16 MB no debe ir como audio directo');
    assert.equal(r.document, '/tmp/mix.m4a');
    assert.equal(r.mimetype, 'audio/mp4', 'el documento debe llevar mimetype de audio explícito');
    assert.equal(r.video, undefined);
    assert.ok(r.text.includes('como archivo'), 'debería explicar que va como archivo');
  });

  it('!play con audio .webm va como documento con mimetype de audio, nunca video', async (t) => {
    const descargas = require('../src/descargas');
    t.mock.method(descargas, 'descargarAudio', async (entrada) => (
      { ruta: '/tmp/audio.webm', tamanoMB: 2.1, extension: 'webm', mimetype: 'audio/webm', consulta: entrada }
    ));
    const r = await procesarComando('!play doors soundtrack', {});
    assert.equal(r.video, undefined, '!play no debe devolver video');
    assert.equal(r.audio, undefined, 'webm no va como audio directo');
    assert.equal(r.document, '/tmp/audio.webm');
    assert.equal(r.mimetype, 'audio/webm', 'sin esto index.js deduciría video/webm de la extensión');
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

// ---- Grupo v1.1.2: !del, bienvenida/despedida y !mute ----
// Los comandos de bienvenida y mute escriben en data/:
// se borran los archivos al terminar (mismo patrón que
// tests/group.test.js).
describe('comandos de grupo v1.1.2 (!del, bienvenida, mute)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { after } = require('node:test');

  const GID = '9999999999-1111111111@g.us';
  const BOT = '5219999999999@s.whatsapp.net';
  const ADMIN = '5212222222222@s.whatsapp.net';
  const NORMAL = '5213333333333@s.whatsapp.net';

  function metaGrupo() {
    return {
      id: GID,
      subject: 'Grupo de prueba',
      creation: 1700000000,
      desc: 'prueba',
      participants: [
        { id: BOT, admin: 'admin' },
        { id: ADMIN, admin: 'admin' },
        { id: '5212222222223@s.whatsapp.net', admin: 'admin' },
        { id: NORMAL, admin: null },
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

  function ctxCitado(participante, sock) {
    return ctxAdmin({
      sock: sock || { user: { id: BOT }, sendMessage: async () => {} },
      msg: { message: { extendedTextMessage: { contextInfo: { participant: participante, quotedMessage: { conversation: 'hola' }, stanzaId: 'MSG123' } } } },
    });
  }

  after(() => {
    store.clearCache();
    for (const nombre of ['bienvenida.json', 'muteados.json', 'bot.json']) {
      try { fs.unlinkSync(path.join(store.DATA_DIR, nombre)); } catch { /* no existía */ }
    }
  });

  it('el menú incluye los comandos nuevos de grupo', async () => {
    const menu = await procesarComando('!menu', {});
    for (const cmd of ['!del', '!mute', '!unmute', '!mutelist', '!welcome', '!bye', '!setwelcome', '!setbye', '!viewconf']) {
      assert.ok(menu.text.includes(cmd), `el menú debería incluir ${cmd}`);
    }
  });

  it('!del sin citado responde cómo se usa y no borra nada', async () => {
    const enviados = [];
    const sock = { user: { id: BOT }, sendMessage: async (jid, c) => { enviados.push(c); } };
    const r = await procesarComando('!del', ctxAdmin({ sock }));
    assert.match(r, /Responde el mensaje/);
    assert.equal(enviados.length, 0, 'sin citado no se debe llamar a Baileys');
  });

  it('!del con citado borra ese mensaje con su stanzaId', async () => {
    const enviados = [];
    const sock = { user: { id: BOT }, sendMessage: async (jid, c) => { enviados.push({ jid, c }); } };
    const r = await procesarComando('!del', ctxCitado(NORMAL, sock));
    assert.equal(r, '🗑️ Borrado.');
    assert.equal(enviados.length, 1);
    assert.equal(enviados[0].c.delete.id, 'MSG123');
    assert.equal(enviados[0].c.delete.participant, NORMAL);
    assert.equal(enviados[0].c.delete.remoteJid, GID);
  });

  it('!del fuera de grupo se rechaza', async () => {
    const r = await procesarComando('!del', { isGroup: false, isAdmin: true, isBotAdmin: true, sock: {}, msg: {} });
    assert.match(r, /solo funciona en grupos/);
  });

  it('!del sin ser admin se rechaza', async () => {
    const r = await procesarComando('!del', ctxAdmin({ isAdmin: false }));
    assert.match(r, /solo lo hacen los admins/);
  });

  it('!welcome on/off solo lo hacen los admins y guarda el estado', async () => {
    const rNoAdmin = await procesarComando('!welcome on', ctxAdmin({ isAdmin: false }));
    assert.match(rNoAdmin, /solo lo hacen los admins/);
    assert.match(await procesarComando('!welcome on', ctxAdmin()), /activada/);
    assert.equal(bienvenida.obtenerConfig(GID).welcome.on, true);
    assert.match(await procesarComando('!welcome off', ctxAdmin()), /desactivada/);
    assert.equal(bienvenida.obtenerConfig(GID).welcome.on, false);
    // Sin on/off, dice el estado actual.
    assert.match(await procesarComando('!welcome', ctxAdmin()), /desactivada/);
  });

  it('!bye on/off y !setbye guardan la despedida', async () => {
    assert.match(await procesarComando('!bye on', ctxAdmin()), /activada/);
    assert.equal(bienvenida.obtenerConfig(GID).bye.on, true);
    assert.match(await procesarComando('!setbye @usuario se fue de @grupo', ctxAdmin()), /guardado/);
    assert.equal(
      bienvenida.textoDespedida('5213333333333', 'Grupo de prueba', GID),
      '5213333333333 se fue de Grupo de prueba',
    );
  });

  it('!setwelcome sin texto pide el texto y no guarda nada', async () => {
    const r = await procesarComando('!setwelcome', ctxAdmin());
    assert.match(r, /Pásame el texto/);
  });

  it('!viewconf muestra bienvenida, despedida y antilink', async () => {
    const r = await procesarComando('!viewconf', ctxAdmin());
    assert.match(r, /Bienvenida:/);
    assert.match(r, /Despedida:/);
    assert.match(r, /Antilink:/);
  });

  it('!mute con duración inválida se rechaza sin mutear', async () => {
    const r = await procesarComando('!mute abc', ctxCitado(NORMAL));
    assert.match(r, /no se entiende/);
    assert.equal(muteados.estaMuteado(GID, '5213333333333'), null);
  });

  it('!mute sin duración mutea 60 min y !mutelist lo muestra', async () => {
    const r = await procesarComando('!mute', ctxCitado(NORMAL));
    assert.match(r.text, /muteado por 1h/);
    const hasta = muteados.estaMuteado(GID, '5213333333333');
    assert.ok(hasta && hasta - Date.now() > 59 * 60 * 1000);
    const lista = await procesarComando('!mutelist', ctxAdmin());
    assert.match(lista.text, /5213333333333/);
    assert.match(lista.text, /1h/);
  });

  it('!mute 10m mutea 10 minutos', async () => {
    const r = await procesarComando('!mute 10m', ctxCitado(NORMAL));
    assert.match(r.text, /muteado por 10m/);
    const hasta = muteados.estaMuteado(GID, '5213333333333');
    assert.ok(hasta - Date.now() > 9 * 60 * 1000 && hasta - Date.now() <= 10 * 60 * 1000);
  });

  it('!mute al bot está protegido y no lo mutea', async () => {
    const r = await procesarComando('!mute', ctxCitado(BOT));
    assert.match(r, /No puedo mutearlo: al bot/);
    assert.equal(muteados.estaMuteado(GID, '5219999999999'), null);
  });

  it('!mute a un admin solo lo puede hacer el dueño', async () => {
    // El que mutea es OTRO admin (no el dueño ni él mismo).
    const ctx = ctxCitado(ADMIN);
    ctx.sender = '5212222222223@s.whatsapp.net';
    const r = await procesarComando('!mute', ctx);
    assert.match(r, /solo el dueño puede mutear a un admin/);
    assert.equal(muteados.estaMuteado(GID, '5212222222222'), null);
  });

  it('!unmute quita el mute y avisa si ni estaba', async () => {
    const r = await procesarComando('!unmute', ctxCitado(NORMAL));
    assert.match(r.text, /ya puede hablar/);
    assert.equal(muteados.estaMuteado(GID, '5213333333333'), null);
    const r2 = await procesarComando('!unmute', ctxCitado(NORMAL));
    assert.match(r2, /ni estaba muteado/);
  });

  it('!mutelist vacío dice que nadie está muteado', async () => {
    const r = await procesarComando('!mutelist', ctxAdmin());
    assert.match(r, /Nadie está muteado/);
  });
});


// !bot on/off por chat + aviso de nivel solo en grupos.
describe('!bot on/off y niveles en privado', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { after } = require('node:test');
  const botestado = require('../src/botestado');
  const nivel = require('../src/level');
  const respaldo = require('../src/respaldo');

  const GID_BOT = '7777777777-3333333333@g.us';
  const PRIVADO = '5214444444444@s.whatsapp.net';
  const ADMIN = '5212222222222@s.whatsapp.net';
  const NORMAL = '5213333333333@s.whatsapp.net';

  const ctxGrupo = (extra = {}) => ({
    jid: GID_BOT, sender: ADMIN, esDueno: false, isGroup: true,
    isAdmin: true, isBotAdmin: true, sock: {}, msg: {}, ...extra,
  });
  const ctxPrivado = (extra = {}) => ({
    jid: PRIVADO, sender: PRIVADO, esDueno: false, isGroup: false,
    isAdmin: false, isBotAdmin: false, sock: {}, msg: {}, ...extra,
  });

  after(() => {
    store.clearCache();
    try { fs.unlinkSync(path.join(store.DATA_DIR, 'bot.json')); } catch { /* no existía */ }
  });

  it('el menú incluye !bot on/off y bot.json entra en el respaldo', async () => {
    const menu = await procesarComando('!menu', {});
    assert.ok(menu.text.includes('!bot on/off'), 'el menú debería incluir !bot on/off');
    assert.ok(respaldo.ARCHIVOS_RESPALDO.includes('bot.json'));
  });

  it('por defecto prendido; !bot sin argumento dice el estado', async () => {
    assert.equal(botestado.estaPrendido(GID_BOT), true);
    assert.match(await procesarComando('!bot', ctxGrupo()), /prendido/);
    assert.equal(await procesarComando('!ping', ctxGrupo()), 'pong 🏓');
  });

  it('en grupo solo admins o el dueño apagan; apagado ignora todo menos !bot on', async () => {
    const rNoAdmin = await procesarComando('!bot off', ctxGrupo({ sender: NORMAL, isAdmin: false }));
    assert.match(rNoAdmin, /solo lo hacen los admins/);
    assert.equal(botestado.estaPrendido(GID_BOT), true);

    assert.match(await procesarComando('!bot off', ctxGrupo()), /apagado/);
    assert.equal(botestado.estaPrendido(GID_BOT), false);
    // Apagado: ni ping, ni menú, ni !bot de estado.
    assert.equal(await procesarComando('!ping', ctxGrupo()), null);
    assert.equal(await procesarComando('!menu', ctxGrupo()), null);
    assert.equal(await procesarComando('!bot', ctxGrupo()), null);
    // Un no-admin no lo puede prender, y en silencio total: ni
    // respuesta de rechazo (solo log); el rechazo con mensaje
    // solo sale con el bot prendido (arriba, !bot off de no-admin).
    assert.equal(
      await procesarComando('!bot on', ctxGrupo({ sender: NORMAL, isAdmin: false })),
      null,
    );
    assert.equal(botestado.estaPrendido(GID_BOT), false);
    // ...pero el dueño sí, aunque no sea admin del grupo.
    assert.match(
      await procesarComando('!bot on', ctxGrupo({ esDueno: true, isAdmin: false })),
      /prendido/,
    );
    assert.equal(await procesarComando('!ping', ctxGrupo()), 'pong 🏓');
    // Prenderlo ya prendido avisa y no rompe nada.
    assert.match(await procesarComando('!bot on', ctxGrupo()), /ya estaba prendido/);
  });

  it('en privado solo el dueño cambia el estado', async () => {
    assert.match(await procesarComando('!bot off', ctxPrivado()), /solo lo hace el dueño/);
    assert.equal(botestado.estaPrendido(PRIVADO), true);

    assert.match(await procesarComando('!bot off', ctxPrivado({ esDueno: true })), /apagado/);
    assert.equal(await procesarComando('!ping', ctxPrivado()), null);
    // No-dueño con !bot on en privado apagado: silencio, sin rechazo.
    assert.equal(await procesarComando('!bot on', ctxPrivado()), null);
    assert.match(await procesarComando('!bot on', ctxPrivado({ esDueno: true })), /prendido/);
    assert.equal(await procesarComando('!ping', ctxPrivado()), 'pong 🏓');
  });

  it('!bot con argumento raro explica el uso; esComandoBotOn detecta el único que pasa', async () => {
    assert.match(await procesarComando('!bot xyz', ctxGrupo()), /Uso:/);
    assert.equal(botestado.esComandoBotOn('!bot on', '!'), true);
    assert.equal(botestado.esComandoBotOn('!bot encender', '!'), true);
    assert.equal(botestado.esComandoBotOn('!bot off', '!'), false);
    assert.equal(botestado.esComandoBotOn('!ping', '!'), false);
    assert.equal(botestado.esComandoBotOn('bot on', '!'), false);
  });

  it('privado @lid y @s.whatsapp.net son el mismo chat (clave canónica)', async () => {
    const LID = '123456789012345@lid';
    const TEL = '5215555555555@s.whatsapp.net';
    // Apagado llegando como @lid (con puente al teléfono)...
    const claveLid = { remoteJid: LID, remoteJidAlt: TEL };
    assert.equal(botestado.claveChatDe(claveLid), TEL);
    botestado.ponerBot(claveLid, false);
    // ...se ve apagado llegando como teléfono, y viceversa.
    assert.equal(botestado.estaPrendido(TEL), false);
    assert.equal(botestado.estaPrendido({ remoteJid: TEL, remoteJidAlt: LID }), false);
    assert.equal(botestado.estaPrendido(LID), false);
    // Prender por teléfono espeja al alias: un solo estado.
    botestado.ponerBot(TEL, true);
    assert.equal(botestado.estaPrendido(claveLid), true);
    // Sin puente no se inventa: @lid solo es su propia clave.
    assert.equal(botestado.claveChatDe({ remoteJid: LID }), LID);
    // Grupo y dispositivo: grupo tal cual, :dispositivo se quita.
    assert.equal(botestado.claveChatDe({ remoteJid: GID_BOT }), GID_BOT);
    assert.equal(botestado.claveChatDe('5215555555555:12@s.whatsapp.net'), TEL);
  });

  it('dueño no-admin llegando como @lid prende el grupo apagado', async () => {
    const { esDuenoDe, esAdminDe } = require('../src/groupmeta');
    const DUENO = '5216560000000';
    const LID_DUENO = '999888777666555@lid';
    // Participante puente: id @lid, phoneNumber del dueño, NO admin.
    const participantes = [
      { id: LID_DUENO, lid: LID_DUENO, phoneNumber: `${DUENO}@s.whatsapp.net`, admin: null },
      { id: ADMIN, lid: '111222333444555@lid', phoneNumber: ADMIN, admin: 'admin' },
    ];
    const clave = { remoteJid: GID_BOT, participant: LID_DUENO };
    assert.equal(esDuenoDe(clave, null, DUENO), false); // sin puente no se inventa
    assert.equal(esDuenoDe(clave, participantes, DUENO), true);
    assert.equal(esAdminDe(participantes, clave), false);
    // Admin reconocido por id @lid y por phoneNumber/teléfono.
    assert.equal(esAdminDe(participantes, '111222333444555@lid'), true);
    assert.equal(esAdminDe(participantes, ADMIN), true);
    // fromMe es dueño sin metadatos (salida de emergencia).
    assert.equal(esDuenoDe({ fromMe: true, remoteJid: GID_BOT }, null, DUENO), true);

    assert.match(await procesarComando('!bot off', ctxGrupo()), /apagado/);
    const r = await procesarComando('!BOT  ON', ctxGrupo({
      sender: LID_DUENO, isAdmin: false, esDueno: esDuenoDe(clave, participantes, DUENO),
    }));
    assert.match(r, /prendido/);
    assert.equal(botestado.estaPrendido(GID_BOT), true);
  });

  it('variantes de !bot on y caption; silencio total corta antes del XP', async () => {
    const { extraerTexto } = require('../src/antispam');
    for (const t of ['!bot on', '!BOT ON', '!bot  on', '!bot encender', '  !bot on  ']) {
      assert.equal(botestado.esComandoBotOn(t, '!'), true, t);
    }
    assert.equal(botestado.esComandoBotOn('!bot apagar', '!'), false);
    // Caption de foto/video también trae el comando.
    assert.equal(extraerTexto({ message: { imageMessage: { caption: '!bot on' } } }), '!bot on');
    assert.equal(extraerTexto({ message: { videoMessage: { caption: '!bot on' } } }), '!bot on');
    // En chat apagado todo menos !bot on se corta en silencio
    // (index.js corta ahí: ni antispam ni XP ni AFK).
    botestado.ponerBot(GID_BOT, false);
    assert.equal(botestado.silencioTotal(GID_BOT, 'hola', '!'), true);
    assert.equal(botestado.silencioTotal(GID_BOT, '!ping', '!'), true);
    assert.equal(botestado.silencioTotal(GID_BOT, '!bot on', '!'), false);
    botestado.ponerBot(GID_BOT, true);
    assert.equal(botestado.silencioTotal(GID_BOT, 'hola', '!'), false);
  });

  it('bot.json corrupto o con forma rara = fail-open prendido', () => {
    const ruta = path.join(store.DATA_DIR, 'bot.json');
    fs.writeFileSync(ruta, '{esto no es json');
    store.clearCache();
    assert.equal(botestado.estaPrendido(GID_BOT), true);
    // El corrupto se apartó, no se sobrescribió en silencio.
    const apartados = fs.readdirSync(store.DATA_DIR).filter((n) => n.startsWith('bot.json.corrupt-'));
    assert.ok(apartados.length >= 1);
    for (const n of apartados) fs.unlinkSync(path.join(store.DATA_DIR, n));
    fs.writeFileSync(ruta, JSON.stringify({ chats: { [GID_BOT]: { on: 'no' } } }));
    store.clearCache();
    assert.equal(botestado.estaPrendido(GID_BOT), true); // solo false explícito apaga
    fs.writeFileSync(ruta, JSON.stringify({ chats: 'basura' }));
    store.clearCache();
    assert.equal(botestado.estaPrendido(GID_BOT), true);
    botestado.ponerBot(GID_BOT, true);
  });

  it('aviso de subida de nivel solo en grupos; !level en privado sigue respondiendo', async () => {
    assert.equal(nivel.avisoSubidaNivel({ subio: true, nivel: 3 }, false), null);
    assert.match(nivel.avisoSubidaNivel({ subio: true, nivel: 3 }, true), /nivel 3/);
    // Por jid: solo @g.us avisa; privado y status@broadcast no.
    assert.match(nivel.avisoSubidaNivel({ subio: true, nivel: 3 }, GID_BOT), /nivel 3/);
    assert.equal(nivel.avisoSubidaNivel({ subio: true, nivel: 3 }, PRIVADO), null);
    assert.equal(nivel.avisoSubidaNivel({ subio: true, nivel: 3 }, '123456789012345@lid'), null);
    assert.equal(nivel.avisoSubidaNivel({ subio: true, nivel: 3 }, 'status@broadcast'), null);
    assert.equal(nivel.avisoSubidaNivel({ subio: false, nivel: 3 }, true), null);
    const r = await procesarComando('!level', ctxPrivado());
    assert.match(r, /Nivel \d+/);
  });
});
