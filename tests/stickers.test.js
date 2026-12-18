// Stickers !s/!sa (sin ffmpeg real: convertirSticker se prueba
// con un ejecutor falso que escribe la salida; la conversión de
// verdad se probó aparte con ffmpeg y la prueba en vivo es en
// la PC de Alan mandando !s/!sa en un grupo).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const s = require('../src/stickers');
const { procesarComando, menuTexto } = require('../src/commands');

const RAIZ = path.resolve(__dirname, '..');
const JID = '5215500000000@s.whatsapp.net';
const silenciar = (t) => t.mock.method(console, 'error', () => {});
const ok = (stdout = '', stderr = '') => ({ stdout, stderr });

// Ejecutor falso: escribe `bytes` en la ruta de salida (último
// argumento, como hace ffmpeg) y anota las llamadas.
function ejecutorFalso(bytes = 2048, llamadas = []) {
  return async (args) => {
    llamadas.push(args);
    fs.writeFileSync(args[args.length - 1], Buffer.alloc(bytes, 1));
    return ok();
  };
}
const dirDe = (ruta) => path.dirname(ruta);
function limpiar(ruta) {
  try { fs.rmSync(dirDe(ruta), { recursive: true, force: true }); } catch { /* ya no está */ }
}

test('binFfmpeg: ruta relativa se resuelve contra la raíz del bot', () => {
  const antes = config.FFMPEG_BIN;
  config.FFMPEG_BIN = 'herramientas/ffmpeg-xyz.exe';
  try { assert.equal(s.binFfmpeg(), path.resolve(RAIZ, 'herramientas/ffmpeg-xyz.exe')); }
  finally { config.FFMPEG_BIN = antes; }
});

test('binFfmpeg: sin variable, encuentra el binario en bin/ (build de Render)', () => {
  const antes = config.FFMPEG_BIN;
  const dirBin = path.join(RAIZ, 'bin');
  const falso = path.join(dirBin, 'ffmpeg-prueba-xyz');
  fs.mkdirSync(dirBin, { recursive: true });
  fs.writeFileSync(falso, 'falso');
  try {
    config.FFMPEG_BIN = 'ffmpeg-prueba-xyz';
    assert.equal(s.binFfmpeg(), falso);
    config.FFMPEG_BIN = './otra-carpeta/ffmpeg-prueba-xyz';
    assert.equal(s.binFfmpeg(), falso);
  } finally {
    config.FFMPEG_BIN = antes;
    fs.rmSync(falso, { force: true });
  }
});

test('binFfmpeg: nombre suelto sin archivo en la raíz cae al PATH', () => {
  const antes = config.FFMPEG_BIN;
  config.FFMPEG_BIN = 'ffmpeg-que-no-existe-xyz';
  try { assert.equal(s.binFfmpeg(), 'ffmpeg-que-no-existe-xyz'); }
  finally { config.FFMPEG_BIN = antes; }
});

test('versionFfmpeg: primera línea de -version, null si no responde', async () => {
  const v = await s.versionFfmpeg(1000, async () => ok('ffmpeg version 8.1.2 Copyright (c) 2000-2026\nbuilt with gcc'));
  assert.match(v, /^ffmpeg version 8\.1\.2/);
  const nula = await s.versionFfmpeg(1000, async () => { throw Object.assign(new Error('spawn ffmpeg ENOENT'), { code: 'ENOENT' }); });
  assert.equal(nula, null);
});

test('mediaDeMensaje: foto propia (caption !s) y video citado', () => {
  const propia = s.mediaDeMensaje(
    { key: { remoteJid: JID, id: 'A1' }, message: { imageMessage: { caption: '!s', mimetype: 'image/jpeg', fileLength: 1234 } } },
    JID,
  );
  assert.equal(propia.tipo, 'imagen');
  assert.equal(propia.citado, false);

  const citado = s.mediaDeMensaje(
    {
      key: { remoteJid: '120363@g.us', id: 'B2' },
      message: {
        extendedTextMessage: {
          text: '!sa',
          contextInfo: {
            stanzaId: 'C3',
            participant: '5215511111111@s.whatsapp.net',
            quotedMessage: { videoMessage: { mimetype: 'video/mp4', fileLength: 9999, seconds: 8 } },
          },
        },
      },
    },
    '120363@g.us',
  );
  assert.equal(citado.tipo, 'video');
  assert.equal(citado.citado, true);
  // La llave reconstruida es la que downloadMediaMessage necesita.
  assert.deepEqual(citado.mensaje.key, {
    remoteJid: '120363@g.us', id: 'C3', participant: '5215511111111@s.whatsapp.net',
  });
  assert.ok(citado.mensaje.message.videoMessage);
});

test('mediaDeMensaje: citado envuelto (temporal/ver una vez) y documento foto', () => {
  const envuelto = s.mediaDeMensaje(
    {
      message: {
        extendedTextMessage: {
          text: '!s',
          contextInfo: {
            stanzaId: 'D4',
            quotedMessage: { viewOnceMessage: { message: { imageMessage: { mimetype: 'image/png' } } } },
          },
        },
      },
    },
    JID,
  );
  assert.equal(envuelto.tipo, 'imagen');

  const doc = s.mediaDeMensaje(
    { message: { documentMessage: { caption: '!s', mimetype: 'image/png', fileLength: 10 } } },
    JID,
  );
  assert.equal(doc.tipo, 'imagen');
});

test('mediaDeMensaje: sin media convertible devuelve null', () => {
  assert.equal(s.mediaDeMensaje({ message: { conversation: '!s' } }, JID), null);
  assert.equal(s.mediaDeMensaje({ message: {} }, JID), null);
  assert.equal(s.mediaDeMensaje(null, JID), null);
  assert.equal(s.mediaDeMensaje(
    { message: { extendedTextMessage: { text: '!s', contextInfo: { stanzaId: 'E5', quotedMessage: { conversation: 'hola' } } } } },
    JID,
  ), null);
});

test('validarMedia: !sa exige video, sticker/audio se rechazan claro', () => {
  assert.match(s.validarMedia({ tipo: 'imagen', datos: {} }, { conSonido: true }), /solo sale de un video/);
  assert.equal(s.validarMedia({ tipo: 'imagen', datos: {} }, { conSonido: false }), null);
  assert.equal(s.validarMedia({ tipo: 'video', datos: {} }, { conSonido: true }), null);
  assert.match(s.validarMedia({ tipo: 'sticker', datos: {} }, {}), /ya es un sticker/);
  assert.match(s.validarMedia({ tipo: 'audio', datos: {} }, { conSonido: true }), /video que suene/);
  assert.match(s.validarMedia({ tipo: 'audio', datos: {} }, {}), /foto o un video/);
});

test('validarMedia: tamaño declarado arriba del tope se rechaza', () => {
  const grande = { tipo: 'video', datos: { fileLength: 30 * 1024 * 1024 } };
  assert.match(s.validarMedia(grande, { maxMB: 25 }), /máximo para sticker \(25 MB\)/);
  assert.equal(s.validarMedia(grande, { maxMB: 50 }), null);
  // Sin fileLength no se inventa un rechazo: el tamaño real se
  // revisa ya descargado, en convertirSticker.
  assert.equal(s.validarMedia({ tipo: 'video', datos: {} }, { maxMB: 25 }), null);
});

test('extensionDe sale del mimetype, con default por tipo', () => {
  assert.equal(s.extensionDe('image/jpeg', 'imagen'), 'jpg');
  assert.equal(s.extensionDe('image/png', 'imagen'), 'png');
  assert.equal(s.extensionDe('video/mp4', 'video'), 'mp4');
  assert.equal(s.extensionDe('video/3gpp', 'video'), '3gp');
  assert.equal(s.extensionDe('video/mp4; codecs="avc1"', 'video'), 'mp4');
  assert.equal(s.extensionDe('', 'video'), 'mp4');
  assert.equal(s.extensionDe(undefined, 'imagen'), 'jpg');
});

test('args de ffmpeg: 512x512 con transparencia, recorte y opus mono', () => {
  const foto = s.argsFotoSticker('in.jpg', 'out.webp', 80);
  assert.ok(foto.includes('libwebp'));
  assert.ok(foto.some((a) => a.includes('scale=512:512') && a.includes('pad=512:512') && a.includes('format=rgba')));
  assert.equal(foto[foto.length - 1], 'out.webp');

  const video = s.argsVideoSticker('in.mp4', 'out.webp', { segundos: 10, fps: 15, calidad: 70 });
  assert.deepEqual(video.slice(video.indexOf('-t'), video.indexOf('-t') + 2), ['-t', '10']);
  assert.ok(video.includes('-an'));
  assert.ok(video.some((a) => a.startsWith('fps=15,')));
  assert.deepEqual(video.slice(video.indexOf('-loop'), video.indexOf('-loop') + 2), ['-loop', '0']);

  const audio = s.argsAudioSticker('in.mp4', 'out.ogg', { segundos: 10 });
  assert.deepEqual(audio.slice(audio.indexOf('-map'), audio.indexOf('-map') + 2), ['-map', '0:a:0']);
  assert.ok(audio.includes('libopus'));
  assert.deepEqual(audio.slice(audio.indexOf('-ac'), audio.indexOf('-ac') + 2), ['-ac', '1']);
  assert.deepEqual(audio.slice(audio.indexOf('-ar'), audio.indexOf('-ar') + 2), ['-ar', '48000']);
  assert.equal(audio[audio.length - 1], 'out.ogg');
});

test('convertirSticker foto: una llamada, WebP temporal y entrada borrada', async () => {
  const llamadas = [];
  const r = await s.convertirSticker(
    { buffer: Buffer.alloc(5000, 2), tipo: 'imagen', mimetype: 'image/jpeg' },
    { ejecutor: ejecutorFalso(3000, llamadas) },
  );
  try {
    assert.equal(llamadas.length, 1);
    assert.equal(r.animado, false);
    assert.equal(r.rutaSonido, null);
    assert.ok(r.ruta.endsWith('sticker.webp'));
    assert.ok(fs.existsSync(r.ruta));
    // La foto original no se queda en el temporal.
    assert.deepEqual(fs.readdirSync(dirDe(r.ruta)), ['sticker.webp']);
  } finally { limpiar(r.ruta); }
});

test('convertirSticker video con sonido: sticker animado + Ogg Opus', async () => {
  const llamadas = [];
  const r = await s.convertirSticker(
    { buffer: Buffer.alloc(9000, 3), tipo: 'video', mimetype: 'video/mp4', conSonido: true },
    { ejecutor: ejecutorFalso(4000, llamadas) },
  );
  try {
    assert.equal(llamadas.length, 2);
    assert.equal(r.animado, true);
    assert.ok(r.rutaSonido.endsWith('sonido.ogg'));
    assert.ok(fs.existsSync(r.ruta) && fs.existsSync(r.rutaSonido));
    assert.ok(llamadas[1].includes('libopus'));
  } finally { limpiar(r.ruta); }
});

test('convertirSticker: si se pasa de 1 MB reintenta con menor calidad', async () => {
  const llamadas = [];
  let n = 0;
  const ejecutor = async (args) => {
    llamadas.push(args);
    n++;
    // Primer intento pesado, segundo ya cabe.
    fs.writeFileSync(args[args.length - 1], Buffer.alloc(n === 1 ? s.MAX_STICKER_BYTES + 1 : 5000, 1));
    return ok();
  };
  const r = await s.convertirSticker(
    { buffer: Buffer.alloc(5000, 2), tipo: 'imagen', mimetype: 'image/png' },
    { ejecutor },
  );
  try {
    assert.equal(llamadas.length, 2);
    const q = (args) => Number(args[args.indexOf('-q:v') + 1]);
    assert.ok(q(llamadas[1]) < q(llamadas[0]));
  } finally { limpiar(r.ruta); }
});

test('convertirSticker: ni con menor calidad cabe -> error y limpieza', async (t) => {
  silenciar(t);
  const llamadas = [];
  await assert.rejects(
    s.convertirSticker(
      { buffer: Buffer.alloc(5000, 2), tipo: 'video', mimetype: 'video/mp4' },
      { ejecutor: ejecutorFalso(s.MAX_STICKER_BYTES + 1, llamadas) },
    ),
    /Ni bajándole la calidad cupo en 1 MB/,
  );
  assert.equal(llamadas.length, 3);
  // La carpeta temporal se borró aunque falló.
  assert.equal(fs.existsSync(dirDe(llamadas[0][llamadas[0].length - 1])), false);
});

test('convertirSticker: video sin audio -> error específico y limpieza', async (t) => {
  silenciar(t);
  let n = 0;
  let dirTmp = null;
  const ejecutor = async (args) => {
    n++;
    dirTmp = dirDe(args[args.length - 1]);
    if (n === 1) { // el sticker sí sale
      fs.writeFileSync(args[args.length - 1], Buffer.alloc(4000, 1));
      return ok();
    }
    // El audio no: ffmpeg no encuentra stream que mapear.
    throw Object.assign(new Error('ffmpeg exited with code 1'), {
      stderr: "Stream map '0:a:0' matches no streams.\nTo ignore this, add a trailing '?' to the map.",
    });
  };
  await assert.rejects(
    s.convertirSticker(
      { buffer: Buffer.alloc(9000, 3), tipo: 'video', mimetype: 'video/mp4', conSonido: true },
      { ejecutor },
    ),
    /no tiene pista de audio/,
  );
  assert.equal(fs.existsSync(dirTmp), false);
});

test('convertirSticker: sin ffmpeg el error dice qué falta', async (t) => {
  silenciar(t);
  const ejecutor = async () => { throw Object.assign(new Error('spawn ffmpeg ENOENT'), { code: 'ENOENT' }); };
  await assert.rejects(
    s.convertirSticker(
      { buffer: Buffer.alloc(5000, 2), tipo: 'imagen', mimetype: 'image/jpeg' },
      { ejecutor },
    ),
    /Falta ffmpeg/,
  );
});

test('convertirSticker: timeout se traduce claro', async (t) => {
  silenciar(t);
  const ejecutor = async () => { throw Object.assign(new Error('killed'), { killed: true, signal: 'SIGKILL' }); };
  await assert.rejects(
    s.convertirSticker(
      { buffer: Buffer.alloc(5000, 2), tipo: 'video', mimetype: 'video/mp4' },
      { ejecutor, timeoutMs: 60000 },
    ),
    /tardó más de 60 s/,
  );
});

test('convertirSticker: validaciones sin tocar ffmpeg', async () => {
  const llamadas = [];
  const ejecutor = ejecutorFalso(1000, llamadas);
  await assert.rejects(
    s.convertirSticker({ buffer: Buffer.alloc(0), tipo: 'imagen' }, { ejecutor }),
    /llegó vacío/,
  );
  await assert.rejects(
    s.convertirSticker({ buffer: Buffer.alloc(26 * 1024 * 1024, 1), tipo: 'video', mimetype: 'video/mp4' }, { ejecutor, maxMB: 25 }),
    /máximo para sticker es 25 MB/,
  );
  await assert.rejects(
    s.convertirSticker({ buffer: Buffer.alloc(100, 1), tipo: 'audio' }, { ejecutor }),
    /foto o un video/,
  );
  await assert.rejects(
    s.convertirSticker({ buffer: Buffer.alloc(100, 1), tipo: 'imagen', conSonido: true }, { ejecutor }),
    /solo sale de un video/,
  );
  assert.equal(llamadas.length, 0);
});

test('traducirError: media ilegible y genérico', (t) => {
  silenciar(t);
  assert.match(
    s.traducirError(Object.assign(new Error('x'), { stderr: 'Invalid data found when processing input' }), {}),
    /no se pudo leer/,
  );
  assert.match(
    s.traducirError(Object.assign(new Error('x'), { stderr: 'algo raro' }), {}),
    /No pude convertir/,
  );
});

test('comandos !s/!sa: uso sin media y !sa en foto se rechaza', async () => {
  assert.match(await procesarComando('!s', {}), /Responde una foto o video con !s/);
  assert.match(await procesarComando('!sa', {}), /Responde un video con !sa/);
  const fotoCitada = {
    msg: {
      message: {
        extendedTextMessage: {
          text: '!sa',
          contextInfo: {
            stanzaId: 'F6',
            quotedMessage: { imageMessage: { mimetype: 'image/jpeg', fileLength: 100 } },
          },
        },
      },
    },
    jid: JID,
    sock: { downloadMediaMessage: async () => { throw new Error('no debió bajar nada'); } },
  };
  assert.match(await procesarComando('!sa', fotoCitada), /solo sale de un video/);
});

test('el menú anuncia !s y !sa', () => {
  const menu = menuTexto();
  assert.match(menu, /!s — foto o video a sticker/);
  assert.match(menu, /!sa — video a sticker con su audio original/);
});

test('convertirSticker: un stream (no Buffer) se rechaza como vacío', async () => {
  // Baileys sin 'buffer' devuelve un stream: sin .length útil.
  await assert.rejects(
    s.convertirSticker({ buffer: { pipe() {} }, tipo: 'imagen' }, { ejecutor: ejecutorFalso() }),
    /llegó vacío/,
  );
});

test('comando !s: pide la media como buffer (así lo exige Baileys 7)', async (t) => {
  silenciar(t);
  let tipoPedido;
  const ctx = {
    msg: {
      message: {
        extendedTextMessage: {
          text: '!s',
          contextInfo: {
            stanzaId: 'F7',
            quotedMessage: { imageMessage: { mimetype: 'image/jpeg', fileLength: 100 } },
          },
        },
      },
    },
    jid: JID,
    sock: {
      sendMessage: async () => {},
      downloadMediaMessage: async (_msg, tipo) => {
        tipoPedido = tipo;
        throw new Error('corte de prueba');
      },
    },
  };
  await procesarComando('!s', ctx);
  assert.equal(tipoPedido, 'buffer');
});
