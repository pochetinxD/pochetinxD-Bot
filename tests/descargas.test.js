// Descargas de video (sin red: descargarVideo() se prueba con un
// ejecutor falso, no con yt-dlp real; la prueba en vivo es en la
// PC o en el servidor).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const config = require('../config');
const d = require('../src/descargas');

const URL_OK = 'https://www.tiktok.com/@alguien/video/123';
const RAIZ = path.resolve(__dirname, '..');
const dirDe = (args) => path.dirname(args[args.indexOf('-o') + 1]);
function crear(args, nombre = 'video.mp4', bytes = 2048) {
  const dir = dirDe(args);
  fs.writeFileSync(path.join(dir, nombre), Buffer.alloc(bytes, 1));
  return dir;
}
const ok = (stdout = '', stderr = '') => ({ stdout, stderr });
const silenciar = (t) => t.mock.method(console, 'error', () => {});
// Antes de bajar, el bot sonda metadatos (duración del link o
// resultados de búsqueda): los mocks que cuentan intentos de
// descarga deben ignorar esa llamada.
const esSonda = (args) => args.includes('--dump-single-json') || args.includes('--print');
const sondaDuracionOk = (seg = 180) => ok(`${seg}\n`);
const sondaBusqueda = (entradas) => ok(JSON.stringify({ entries: entradas }));

test('normalizarUrl: agrega esquema, limpia <> y rechaza basura', () => {
  assert.equal(d.normalizarUrl('tiktok.com/@a/video/1'), 'https://tiktok.com/@a/video/1');
  assert.equal(d.normalizarUrl('<https://youtu.be/abc>'), 'https://youtu.be/abc');
  assert.equal(d.normalizarUrl('https://youtu.be/a b'), null);
  assert.equal(d.normalizarUrl('x'.repeat(3000)), null);
  assert.equal(d.normalizarUrl(undefined), null);
});

test('detectarPlataforma: dominios válidos, lookalikes y esquemas raros', () => {
  assert.equal(d.detectarPlataforma('https://m.facebook.com/x').id, 'facebook');
  assert.equal(d.detectarPlataforma('https://fb.watch/abc').id, 'facebook');
  assert.equal(d.detectarPlataforma('vm.tiktok.com/ZM1').id, 'tiktok');
  assert.equal(d.detectarPlataforma('https://youtube.com./watch?v=1').id, 'youtube');
  assert.equal(d.detectarPlataforma('https://evilyoutube.com/x'), null);
  assert.equal(d.detectarPlataforma('https://youtube.com.evil.com/x'), null);
  assert.equal(d.detectarPlataforma('https://user:pass@youtube.com/x'), null);
  assert.equal(d.detectarPlataforma('file:///etc/passwd'), null);
  assert.equal(d.detectarPlataforma('javascript:alert(1)'), null);
});

test('detectarPlataforma: Pinterest por TLD de país y pin.it', () => {
  assert.equal(d.detectarPlataforma('https://www.pinterest.com/pin/123/').id, 'pinterest');
  assert.equal(d.detectarPlataforma('https://es.pinterest.com/pin/123/').id, 'pinterest');
  assert.equal(d.detectarPlataforma('https://www.pinterest.com.mx/pin/123/').id, 'pinterest');
  assert.equal(d.detectarPlataforma('https://co.pinterest.com/pin/123/').id, 'pinterest');
  assert.equal(d.detectarPlataforma('https://pin.it/abc123').id, 'pinterest');
  assert.equal(d.detectarPlataforma('https://evilpinterest.com/pin/123/'), null);
  assert.equal(d.detectarPlataforma('https://pinterest.com.evil.com/pin/123/'), null);
});

test('esBusqueda: texto libre sí, links no', () => {
  assert.equal(d.esBusqueda('doors soundtrack'), true);
  assert.equal(d.esBusqueda('doors'), true);
  assert.equal(d.esBusqueda('the doors live 1970'), true);
  assert.equal(d.esBusqueda('https://example.com/x'), false);
  assert.equal(d.esBusqueda('https://www.youtube.com/watch?v=x'), false);
  assert.equal(d.esBusqueda('tiktok.com/@a/video/1'), false);
  assert.equal(d.esBusqueda('www.youtube.com/watch?v=x'), false);
  assert.equal(d.esBusqueda('youtube.com'), false);
  assert.equal(d.esBusqueda('https://pin.it/abc123'), false);
  assert.equal(d.esBusqueda(''), false);
  assert.equal(d.esBusqueda(null), false);
});

test('mimePorExtension usa la extensión real', () => {
  assert.equal(d.mimePorExtension('/a/video.mp4'), 'video/mp4');
  assert.equal(d.mimePorExtension('/a/video.WEBM'), 'video/webm');
  assert.equal(d.mimePorExtension('/a/video.xyz'), 'application/octet-stream');
});

test('binYtDlp: ruta relativa se resuelve contra la raíz del bot', () => {
  const antes = config.YT_DLP_BIN;
  config.YT_DLP_BIN = 'herramientas/yt-dlp-xyz.exe';
  try { assert.equal(d.binYtDlp(), path.resolve(RAIZ, 'herramientas/yt-dlp-xyz.exe')); }
  finally { config.YT_DLP_BIN = antes; }
});

test('binYtDlp: sin variable, encuentra el binario en bin/ (build de Render)', () => {
  const antes = config.YT_DLP_BIN;
  const dirBin = path.join(RAIZ, 'bin');
  const falso = path.join(dirBin, 'yt-dlp-prueba-xyz');
  fs.mkdirSync(dirBin, { recursive: true });
  fs.writeFileSync(falso, 'falso');
  try {
    config.YT_DLP_BIN = 'yt-dlp-prueba-xyz';
    assert.equal(d.binYtDlp(), falso);
    // Ruta configurada que no existe: cae al de bin/ igual.
    config.YT_DLP_BIN = './otra-carpeta/yt-dlp-prueba-xyz';
    assert.equal(d.binYtDlp(), falso);
  } finally {
    config.YT_DLP_BIN = antes;
    fs.rmSync(falso, { force: true });
  }
});

test('descargarVideo ok: args seguros y resultado completo', async () => {
  let argsVistos;
  const r = await d.descargarVideo(URL_OK, {
    ejecutor: async (args) => { argsVistos = args; crear(args); return ok(); },
  });
  try {
    assert.equal(r.extension, 'mp4');
    assert.equal(r.mimetype, 'video/mp4');
    assert.equal(r.plataforma.id, 'tiktok');
    assert.ok(argsVistos.includes('--playlist-items'));
    assert.ok(argsVistos.includes('--ignore-config'));
    assert.ok(argsVistos.includes('--socket-timeout'));
    assert.equal(argsVistos[argsVistos.length - 2], '--');
    assert.equal(argsVistos[argsVistos.length - 1], URL_OK);
  } finally { d.borrarDescarga(r.ruta); }
  assert.equal(fs.existsSync(path.dirname(r.ruta)), false);
});

test('descargarVideo acepta link sin esquema y manda la URL normalizada', async () => {
  let ultimo;
  const r = await d.descargarVideo('tiktok.com/@a/video/1', {
    ejecutor: async (args) => { ultimo = args[args.length - 1]; crear(args); return ok(); },
  });
  d.borrarDescarga(r.ruta);
  assert.equal(ultimo, 'https://tiktok.com/@a/video/1');
});

test('mimeAudioPorExtension: m4a, mp3, webm, opus', () => {
  assert.equal(d.mimeAudioPorExtension('/tmp/x.m4a'), 'audio/mp4');
  assert.equal(d.mimeAudioPorExtension('/tmp/x.mp4'), 'audio/mp4', 'en !play un .mp4 es contenedor de audio, no video');
  assert.equal(d.mimeAudioPorExtension('/tmp/x.mp3'), 'audio/mpeg');
  assert.equal(d.mimeAudioPorExtension('/tmp/x.webm'), 'audio/webm');
  assert.equal(d.mimeAudioPorExtension('/tmp/x.opus'), 'audio/ogg');
  assert.equal(d.mimeAudioPorExtension('/tmp/x.loquesea'), 'audio/mp4');
});

test('descargarAudio: formato bestaudio y límite 70 MB', async () => {
  let argsVistos;
  const r = await d.descargarAudio('https://www.youtube.com/watch?v=x', {
    ejecutor: async (args) => { argsVistos = args; crear(args); return ok(); },
  });
  try {
    const iFormato = argsVistos.indexOf('-f');
    // Puro audio con tope de bitrate y worstaudio como último
    // recurso: nunca bestaudio a secas (pesado) ni stream con video.
    assert.equal(argsVistos[iFormato + 1], 'bestaudio[ext=m4a][abr<=160]/bestaudio[abr<=128]/worstaudio');
    const iMax = argsVistos.indexOf('--max-filesize');
    assert.equal(argsVistos[iMax + 1], '70M');
    const iOut = argsVistos.indexOf('-o');
    assert.ok(argsVistos[iOut + 1].includes('audio.%(ext)s'), 'la plantilla de salida debe ser de audio');
    // El ejecutor falso deja video.mp4 (contenedor .mp4): en modo
    // audio se renombra a .m4a para que WhatsApp no lo marque
    // como video por la extensión.
    assert.equal(r.extension, 'm4a');
    assert.equal(path.basename(r.ruta), 'video.m4a');
    assert.equal(r.mimetype, 'audio/mp4');
  } finally { d.borrarDescarga(r.ruta); }
});

test('descargarAudio con búsqueda: sonda resultados y baja el elegido como audio', async () => {
  const llamadas = [];
  const r = await d.descargarAudio('doors soundtrack', {
    ejecutor: async (args) => {
      llamadas.push(args);
      if (esSonda(args)) return sondaBusqueda([{ id: 'abc123XYZ_-', duration: 214 }]);
      crear(args, 'audio.m4a');
      return ok();
    },
  });
  try {
    assert.equal(llamadas[0][llamadas[0].length - 1], 'ytsearch5:doors soundtrack');
    assert.ok(llamadas[0].includes('--flat-playlist'));
    const descarga = llamadas[1];
    assert.equal(descarga[descarga.length - 1], 'https://www.youtube.com/watch?v=abc123XYZ_-');
    const iFormato = descarga.indexOf('-f');
    assert.ok(descarga[iFormato + 1].startsWith('bestaudio'), 'selector puro-audio intacto');
    assert.equal(r.consulta, 'doors soundtrack');
    assert.equal(r.mimetype, 'audio/mp4');
  } finally { d.borrarDescarga(r.ruta); }
});

test('descargarAudio búsqueda: salta el mix de horas y elige la rola corta', async () => {
  // Caso UROBOROS: el primer resultado es un mix/live larguísimo
  // que ni a 64 kbps cabe en 60 MB; el segundo es la rola normal.
  let urlDescarga;
  const r = await d.descargarAudio('UROBOROS', {
    maxMB: 60,
    ejecutor: async (args) => {
      if (esSonda(args)) {
        return sondaBusqueda([
          { id: 'mixlargo123', duration: 3 * 3600 },
          { id: 'live1234567', duration: null, is_live: true },
          { id: 'rolacorta12', duration: 187 },
        ]);
      }
      urlDescarga = args[args.length - 1];
      crear(args, 'audio.m4a');
      return ok();
    },
  });
  try {
    assert.equal(urlDescarga, 'https://www.youtube.com/watch?v=rolacorta12');
    assert.equal(r.extension, 'm4a');
  } finally { d.borrarDescarga(r.ruta); }
});

test('descargarAudio búsqueda: todos los resultados larguísimos, error claro sin bajar', async () => {
  let descargas = 0;
  await assert.rejects(
    d.descargarAudio('mix eterno', {
      maxMB: 60,
      ejecutor: async (args) => {
        if (esSonda(args)) {
          return sondaBusqueda([
            { id: 'mixlargo123', duration: 5 * 3600 },
            { id: 'otromix1234', duration: 2 * 3600 },
          ]);
        }
        descargas++;
        return ok();
      },
    }),
    /muy largos para bajarlos como audio \(máximo ~64 min\)/,
  );
  assert.equal(descargas, 0, 'no debió intentar bajar nada');
});

test('descargarVideo búsqueda: salta el resultado de horas y baja el corto', async () => {
  let urlDescarga;
  const r = await d.descargarVideo('doors soundtrack', {
    ejecutor: async (args) => {
      if (esSonda(args)) {
        return sondaBusqueda([
          { id: 'mixlargo123', duration: 4 * 3600 },
          { id: 'videocorto1', duration: 600 },
        ]);
      }
      urlDescarga = args[args.length - 1];
      crear(args);
      return ok();
    },
  });
  try {
    assert.equal(urlDescarga, 'https://www.youtube.com/watch?v=videocorto1');
    assert.equal(r.extension, 'mp4');
    assert.equal(r.mimetype, 'video/mp4');
  } finally { d.borrarDescarga(r.ruta); }
});

test('link directo de audio larguísimo: avisa por duración sin bajar', async () => {
  let descargas = 0;
  await assert.rejects(
    d.descargarAudio('https://www.youtube.com/watch?v=mixlargo123', {
      maxMB: 60,
      ejecutor: async (args) => {
        if (esSonda(args)) return sondaDuracionOk(3 * 3600);
        descargas++;
        return ok();
      },
    }),
    /dura ~180 min y ni el más ligero cabe en 60 MB/,
  );
  assert.equal(descargas, 0, 'no gastó la descarga completa');
});

test('link directo normal: sonda de duración corta y descarga igual que antes', async () => {
  const llamadas = [];
  const r = await d.descargarAudio('https://www.youtube.com/watch?v=rolacorta12', {
    ejecutor: async (args) => {
      llamadas.push(args);
      if (esSonda(args)) return sondaDuracionOk(187);
      crear(args, 'audio.m4a');
      return ok();
    },
  });
  try {
    assert.equal(llamadas.length, 2);
    assert.ok(llamadas[0].includes('--skip-download'));
    assert.equal(llamadas[1][llamadas[1].length - 1], 'https://www.youtube.com/watch?v=rolacorta12');
    assert.equal(r.mimetype, 'audio/mp4');
  } finally { d.borrarDescarga(r.ruta); }
});

test('sonda de duración que falla: se intenta bajar igual (error real en la descarga)', async () => {
  const r = await d.descargarVideo(URL_OK, {
    ejecutor: async (args) => {
      if (esSonda(args)) throw new Error('sonda caída');
      crear(args);
      return ok();
    },
  });
  d.borrarDescarga(r.ruta);
  assert.equal(r.extension, 'mp4');
});

test('elegirResultadoBusqueda: sin duraciones conocidas cae al primero; ids raros no pasan', () => {
  assert.equal(d.elegirResultadoBusqueda([{ id: 'abc123XYZ_-', duration: null }], 3600).url,
    'https://www.youtube.com/watch?v=abc123XYZ_-');
  assert.equal(d.elegirResultadoBusqueda([{ id: 'x"; rm -rf', duration: 10 }], 3600), null);
  assert.equal(d.elegirResultadoBusqueda([], 3600), null);
  assert.equal(d.duracionMaximaBusquedaSeg(true, 60), 3840);
  assert.equal(d.duracionMaximaDirectaSeg(true, 60), 7680);
});

test('descargarAudio sin stream solo-audio (TikTok): extrae audio del combinado', async (t) => {
  silenciar(t);
  const llamadas = [];
  const r = await d.descargarAudio(URL_OK, {
    ejecutor: async (args) => {
      if (esSonda(args)) return sondaDuracionOk();
      llamadas.push(args);
      if (llamadas.length === 1) {
        const err = new Error('Command failed');
        err.stderr = 'ERROR: [TikTok] 123: Requested format is not available. Use --list-formats for a list of available formats';
        throw err;
      }
      crear(args, 'audio.m4a');
      return ok();
    },
  });
  try {
    assert.equal(llamadas.length, 2, 'debe reintentar extrayendo audio');
    // Combinado solo como último recurso y el MÁS LIGERO (worst
    // <=360p), no el mejor hasta 720p: bajar video pesado solo
    // sirve para pegar al límite de tamaño.
    assert.equal(llamadas[1][llamadas[1].indexOf('-f') + 1],
      'worst[height<=360][vcodec!=none][acodec!=none]/worst[vcodec!=none][acodec!=none]/worst');
    assert.ok(llamadas[1].includes('-x'));
    assert.equal(llamadas[1][llamadas[1].indexOf('--audio-format') + 1], 'm4a');
    assert.equal(llamadas[1][llamadas[1].indexOf('--audio-quality') + 1], '128K');
    assert.ok(llamadas[1].includes('--ffmpeg-location'));
    assert.equal(r.extension, 'm4a');
    assert.equal(r.mimetype, 'audio/mp4');
  } finally { d.borrarDescarga(r.ruta); }
});

test('descargarAudio extracción: el combinado residual no le gana al m4a extraído', async (t) => {
  silenciar(t);
  let llamada = 0;
  const r = await d.descargarAudio(URL_OK, {
    ejecutor: async (args) => {
      llamada++;
      if (llamada === 1) {
        const err = new Error('Command failed');
        err.stderr = 'ERROR: Requested format is not available';
        throw err;
      }
      // yt-dlp/ffmpeg deja el combinado grande y el audio extraído.
      crear(args, 'audio.mp4', 8192);
      crear(args, 'audio.m4a', 1024);
      return ok();
    },
  });
  try {
    assert.equal(path.basename(r.ruta), 'audio.m4a', 'debe mandar el audio extraído, no el video combinado');
    assert.equal(r.extension, 'm4a');
    assert.equal(r.mimetype, 'audio/mp4');
  } finally { d.borrarDescarga(r.ruta); }
});

test('descargarAudio extracción sin m4a: falla claro en vez de mandar el video', async (t) => {
  silenciar(t);
  let llamada = 0;
  let dir;
  await assert.rejects(
    d.descargarAudio(URL_OK, {
      ejecutor: async (args) => {
        if (esSonda(args)) return sondaDuracionOk();
        llamada++;
        dir = dirDe(args);
        if (llamada === 1) {
          const err = new Error('Command failed');
          err.stderr = 'ERROR: Requested format is not available';
          throw err;
        }
        crear(args, 'audio.mp4', 8192); // solo quedó el combinado
        return ok();
      },
    }),
    /No pude extraer el audio/,
  );
  assert.equal(fs.existsSync(dir), false, 'el temporal con el video se borra');
});

test('descargarAudio reintento ligero: limpia el archivo del intento fallido', async (t) => {
  silenciar(t);
  let llamada = 0;
  const r = await d.descargarAudio('https://www.youtube.com/watch?v=x', {
    ejecutor: async (args) => {
      llamada++;
      if (llamada === 1) {
        crear(args, 'audio.m4a', 8192); // residuo del intento que chocó
        const err = new Error('Command failed');
        err.stderr = 'ERROR: File is larger than max-filesize (70.0 MiB).';
        throw err;
      }
      crear(args, 'audio.webm', 1024);
      return ok();
    },
  });
  try {
    assert.equal(path.basename(r.ruta), 'audio.webm', 'no debe quedarse con el residuo del primer intento');
    assert.equal(r.mimetype, 'audio/webm');
  } finally { d.borrarDescarga(r.ruta); }
});

test('descargarAudio que choca con max-filesize: reintenta ligero (abr<=64)', async (t) => {
  silenciar(t);
  const llamadas = [];
  const r = await d.descargarAudio('https://www.youtube.com/watch?v=x', {
    ejecutor: async (args) => {
      if (esSonda(args)) return sondaDuracionOk();
      llamadas.push(args);
      if (llamadas.length === 1) {
        const err = new Error('Command failed');
        err.stderr = 'ERROR: File is larger than max-filesize (70.0 MiB).';
        throw err;
      }
      crear(args, 'audio.m4a');
      return ok();
    },
  });
  try {
    assert.equal(llamadas.length, 2);
    assert.equal(llamadas[1][llamadas[1].indexOf('-f') + 1], 'bestaudio[ext=m4a][abr<=64]/bestaudio[abr<=64]/worstaudio');
    assert.equal(r.extension, 'm4a');
  } finally { d.borrarDescarga(r.ruta); }
});

test('descargarAudio extracción que choca con max-filesize: combinado worst absoluto y 64K', async (t) => {
  silenciar(t);
  const llamadas = [];
  const r = await d.descargarAudio(URL_OK, {
    ejecutor: async (args) => {
      if (esSonda(args)) return sondaDuracionOk();
      llamadas.push(args);
      if (llamadas.length === 1) {
        const err = new Error('Command failed');
        err.stderr = 'ERROR: Requested format is not available';
        throw err;
      }
      if (llamadas.length === 2) {
        const err = new Error('Command failed');
        err.stderr = 'ERROR: File is larger than max-filesize (70.0 MiB).';
        throw err;
      }
      crear(args, 'audio.m4a');
      return ok();
    },
  });
  try {
    assert.equal(llamadas.length, 3);
    assert.equal(llamadas[2][llamadas[2].indexOf('-f') + 1], 'worst[vcodec!=none][acodec!=none]/worst');
    assert.equal(llamadas[2][llamadas[2].indexOf('--audio-quality') + 1], '64K');
    assert.equal(r.mimetype, 'audio/mp4');
  } finally { d.borrarDescarga(r.ruta); }
});

test('descargarAudio extracción ni ligera cabe: error claro sugiriendo !mp4', async (t) => {
  silenciar(t);
  let llamada = 0;
  await assert.rejects(
    d.descargarAudio(URL_OK, {
      ejecutor: async () => {
        llamada++;
        const err = new Error('Command failed');
        err.stderr = llamada === 1
          ? 'ERROR: Requested format is not available'
          : 'ERROR: File is larger than max-filesize (70.0 MiB).';
        throw err;
      },
    }),
    /Ni el audio más ligero cabe en 70 MB.*!mp4/,
  );
  assert.equal(llamada, 3, 'normal -> extraer ligero -> extraer worst, y ahí se rinde');
});

test('audio que pasa del máximo: error claro de audio con 70 MB', async () => {
  await assert.rejects(
    d.descargarAudio('https://www.youtube.com/watch?v=x', {
      ejecutor: async (args) => { dirDe(args); return { codigo: 0, stdout: '', stderr: 'ERROR: File is larger than max-filesize (70.0 MiB).' }; },
    }),
    /Ni el audio más ligero cabe en 70 MB.*!mp4/,
  );
});

test('audio sin resultados: error claro sin bajar nada', async () => {
  let descargas = 0;
  await assert.rejects(
    d.descargarAudio('zzzqqq sin resultados', {
      ejecutor: async (args) => {
        if (esSonda(args)) return sondaBusqueda([]);
        descargas++;
        return ok();
      },
    }),
    /No encontré nada/,
  );
  assert.equal(descargas, 0);
});

test('descargarVideo con búsqueda: sonda ytsearch5 y baja el resultado elegido', async () => {
  const llamadas = [];
  const r = await d.descargarVideo('doors soundtrack', {
    ejecutor: async (args) => {
      llamadas.push(args);
      if (esSonda(args)) return sondaBusqueda([{ id: 'abc123XYZ_-', duration: 214 }]);
      crear(args);
      return ok();
    },
  });
  try {
    assert.equal(llamadas[0][llamadas[0].length - 1], 'ytsearch5:doors soundtrack');
    assert.equal(llamadas[1][llamadas[1].length - 1], 'https://www.youtube.com/watch?v=abc123XYZ_-');
    assert.equal(r.plataforma.id, 'youtube');
    assert.equal(r.consulta, 'doors soundtrack');
    assert.equal(r.extension, 'mp4');
  } finally { d.borrarDescarga(r.ruta); }
});

test('descargarVideo con búsqueda de una palabra también busca', async () => {
  let sonda;
  const r = await d.descargarVideo('doors', {
    ejecutor: async (args) => {
      if (esSonda(args)) { sonda = args[args.length - 1]; return sondaBusqueda([{ id: 'abc123XYZ_-', duration: 214 }]); }
      crear(args);
      return ok();
    },
  });
  d.borrarDescarga(r.ruta);
  assert.equal(sonda, 'ytsearch5:doors');
});

test('resolverEnlaceCorto: pin.it se resuelve, otros links no se tocan', async () => {
  const fetchFalso = async () => ({ url: 'https://www.pinterest.com/pin/664281013778109217/' });
  assert.equal(await d.resolverEnlaceCorto('https://pin.it/abc123', fetchFalso), 'https://www.pinterest.com/pin/664281013778109217/');
  let llamado = false;
  assert.equal(await d.resolverEnlaceCorto('https://www.tiktok.com/@a/video/1', async () => { llamado = true; return {}; }), 'https://www.tiktok.com/@a/video/1');
  assert.equal(llamado, false);
  assert.equal(await d.resolverEnlaceCorto('https://pin.it/abc123', async () => { throw new Error('red'); }), 'https://pin.it/abc123');
});

test('descargarVideo Pinterest: pin de video baja como mp4', async () => {
  let ultimo;
  const r = await d.descargarVideo('https://www.pinterest.com/pin/664281013778109217/', {
    ejecutor: async (args) => { ultimo = args[args.length - 1]; crear(args); return ok(); },
  });
  try {
    assert.equal(ultimo, 'https://www.pinterest.com/pin/664281013778109217/');
    assert.equal(r.plataforma.id, 'pinterest');
    assert.equal(r.extension, 'mp4');
    assert.ok(!r.esImagen);
  } finally { d.borrarDescarga(r.ruta); }
});

test('descargarVideo Pinterest imagen: pin sin video baja la foto', async () => {
  const ejecutor = async (args) => {
    if (args.includes('--get-thumbnail')) {
      return ok('https://i.pinimg.com/originals/51/22/2f/51222f3f14989389747aacf6db955563.jpg\n');
    }
    const err = new Error('falló');
    err.stderr = 'ERROR: No video formats found!';
    throw err;
  };
  const fetchFalso = async () => ({ ok: true, arrayBuffer: async () => new Uint8Array(2048).fill(0xFF).buffer });
  const r = await d.descargarVideo('https://www.pinterest.com/pin/123/', { ejecutor, fetch: fetchFalso });
  try {
    assert.equal(r.esImagen, true);
    assert.equal(r.extension, 'jpg');
    assert.equal(r.mimetype, 'image/jpeg');
    assert.equal(r.plataforma.id, 'pinterest');
    assert.ok(fs.existsSync(r.ruta), 'la imagen debe existir en el temporal');
  } finally { d.borrarDescarga(r.ruta); }
});

test('pin de imagen sin miniatura: cae al error normal de video', async (t) => {
  silenciar(t);
  const ejecutor = async (args) => {
    if (args.includes('--get-thumbnail')) return ok('');
    const err = new Error('falló');
    err.stderr = 'ERROR: No video formats found!';
    throw err;
  };
  await assert.rejects(
    d.descargarVideo('https://www.pinterest.com/pin/123/', { ejecutor }),
    /no está disponible o ya lo borraron/,
  );
});

test('TikTok sin archivos no usa el fallback de imagen de Pinterest', async (t) => {
  silenciar(t);
  await assert.rejects(
    d.descargarVideo('https://www.tiktok.com/@a/video/1', { ejecutor: async () => ok() }),
    /No se pudo bajar el video/,
  );
});

test('búsqueda muy larga se rechaza sin ejecutar nada', async () => {
  let llamado = false;
  await assert.rejects(
    d.descargarVideo('x'.repeat(201), { ejecutor: async () => { llamado = true; return ok(); } }),
    /muy larga/,
  );
  assert.equal(llamado, false);
});

test('búsqueda sin resultados: error claro sin bajar nada', async () => {
  let descargas = 0;
  await assert.rejects(
    d.descargarVideo('zzzqqq sin resultados', {
      ejecutor: async (args) => {
        if (esSonda(args)) return sondaBusqueda([]);
        descargas++;
        return ok();
      },
    }),
    /No encontré nada/,
  );
  assert.equal(descargas, 0);
});

test('link inválido: no ejecuta nada', async () => {
  let llamado = false;
  await assert.rejects(
    d.descargarVideo('https://evil.com/x', { ejecutor: async () => { llamado = true; return ok(); } }),
    /no es de TikTok/,
  );
  assert.equal(llamado, false);
});

test('ENOENT: mensaje claro, sin rutas, limpia el temporal y libera el cupo', async (t) => {
  silenciar(t);
  let dir;
  const err = Object.assign(new Error('spawn yt-dlp ENOENT'), { code: 'ENOENT' });
  await assert.rejects(
    d.descargarVideo(URL_OK, { ejecutor: async (args) => { dir = dirDe(args); throw err; } }),
    (e) => /no está instalado/.test(e.message) && !/ENOENT|\.exe|C:\\/.test(e.message),
  );
  assert.equal(fs.existsSync(dir), false);
  assert.equal(d.hayCupoDescarga(), true);
});

test('timeout: mensaje de tiempo agotado', async (t) => {
  silenciar(t);
  const err = Object.assign(new Error('Command failed'), { killed: true, signal: 'SIGKILL' });
  await assert.rejects(
    d.descargarVideo(URL_OK, { timeoutMs: 5000, ejecutor: async () => { throw err; } }),
    /más de 5 s/,
  );
});

test('bloqueo anti-bot de YouTube se explica y no se filtra el stderr crudo', async (t) => {
  silenciar(t);
  const err = Object.assign(new Error('x'), {
    stderr: "ERROR: [youtube] abc: Sign in to confirm you're not a bot. Use --cookies C:\\Users\\Alan\\cookies.txt",
  });
  await assert.rejects(
    d.descargarVideo('https://youtu.be/abc', { ejecutor: async () => { throw err; } }),
    (e) => /no soy bot/.test(e.message) && !/Alan|C:\\/.test(e.message),
  );
});

test('429 y 403 tienen mensaje propio', async (t) => {
  silenciar(t);
  await assert.rejects(
    d.descargarVideo(URL_OK, { ejecutor: async () => { throw Object.assign(new Error('x'), { stderr: 'HTTP Error 429: Too Many Requests' }); } }),
    /limitando/,
  );
  await assert.rejects(
    d.descargarVideo(URL_OK, { ejecutor: async () => { throw Object.assign(new Error('x'), { stderr: 'HTTP Error 403: Forbidden' }); } }),
    /403/,
  );
});

test('error desconocido: mensaje genérico sin detalle crudo', async (t) => {
  silenciar(t);
  await assert.rejects(
    d.descargarVideo(URL_OK, { ejecutor: async () => { throw Object.assign(new Error('boom /home/ubuntu/secret'), { stderr: 'algo raro' }); } }),
    (e) => /no me dejó/.test(e.message) && !/secret|ubuntu/.test(e.message),
  );
});

test('max-filesize con código 0 y sin archivo: avisa del peso, no "privado"', async () => {
  await assert.rejects(
    d.descargarVideo(URL_OK, {
      maxMB: 50,
      ejecutor: async () => ok('[download] File is larger than max-filesize (60000000 bytes > 52428800 bytes). Aborting.'),
    }),
    /más del máximo permitido \(50 MB\)/,
  );
});

test('sin archivos: error genérico y temporal borrado', async () => {
  let dir;
  await assert.rejects(
    d.descargarVideo(URL_OK, { ejecutor: async (args) => { dir = dirDe(args); return ok(); } }),
    /No se pudo bajar/,
  );
  assert.equal(fs.existsSync(dir), false);
});

test('solo quedó un .part: se trata como descarga fallida', async () => {
  let dir;
  await assert.rejects(
    d.descargarVideo(URL_OK, { ejecutor: async (args) => { dir = crear(args, 'video.mp4.part'); return ok(); } }),
    /No se pudo bajar/,
  );
  assert.equal(fs.existsSync(dir), false);
});

test('archivo vacío: error y limpieza', async () => {
  let dir;
  await assert.rejects(
    d.descargarVideo(URL_OK, { ejecutor: async (args) => { dir = crear(args, 'video.mp4', 0); return ok(); } }),
    /vacía/,
  );
  assert.equal(fs.existsSync(dir), false);
});

test('archivo mayor al máximo: error y limpieza', async () => {
  let dir;
  await assert.rejects(
    d.descargarVideo(URL_OK, { maxMB: 0.001, ejecutor: async (args) => { dir = crear(args, 'video.mp4', 4096); return ok(); } }),
    /pesa/,
  );
  assert.equal(fs.existsSync(dir), false);
});

test('webm se reporta con su extensión y mimetype reales', async () => {
  const r = await d.descargarVideo(URL_OK, { ejecutor: async (args) => { crear(args, 'video.webm'); return ok(); } });
  d.borrarDescarga(r.ruta);
  assert.equal(r.extension, 'webm');
  assert.equal(r.mimetype, 'video/webm');
});

test('máximo de simultáneas: rechaza la excedente y libera el cupo', async () => {
  const antes = config.DESCARGA_MAX_SIMULTANEAS;
  config.DESCARGA_MAX_SIMULTANEAS = 1;
  let soltar;
  const espera = new Promise((r) => { soltar = r; });
  try {
    const primera = d.descargarVideo(URL_OK, { ejecutor: async (args) => { await espera; crear(args); return ok(); } });
    assert.equal(d.hayCupoDescarga(), false);
    await assert.rejects(d.descargarVideo(URL_OK, { ejecutor: async () => ok() }), /Ya estoy bajando/);
    soltar();
    const r = await primera;
    d.borrarDescarga(r.ruta);
    assert.equal(d.hayCupoDescarga(), true);
  } finally { config.DESCARGA_MAX_SIMULTANEAS = antes; soltar(); }
});

test('borrarDescarga: solo borra carpetas del bot directo bajo tmpdir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pochetinxd-dl-'));
  const f = path.join(dir, 'video.mp4');
  fs.writeFileSync(f, 'x');
  d.borrarDescarga(f);
  assert.equal(fs.existsSync(dir), false);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'otro-'));
  const anidada = path.join(base, 'pochetinxd-dl-x');
  fs.mkdirSync(anidada);
  const g = path.join(anidada, 'video.mp4');
  fs.writeFileSync(g, 'x');
  d.borrarDescarga(g); // padre != tmpdir: no se toca
  assert.equal(fs.existsSync(g), true);
  const sinPrefijo = path.join(base, 'video.mp4');
  fs.writeFileSync(sinPrefijo, 'x');
  d.borrarDescarga(sinPrefijo);
  assert.equal(fs.existsSync(sinPrefijo), true);
  d.borrarDescarga(undefined); // no lanza
  d.borrarDescarga(42);
  fs.rmSync(base, { recursive: true, force: true });
});

test('limpiarDescargasViejas borra las huérfanas y respeta las recientes', () => {
  const viejo = fs.mkdtempSync(path.join(os.tmpdir(), 'pochetinxd-dl-'));
  const nuevo = fs.mkdtempSync(path.join(os.tmpdir(), 'pochetinxd-dl-'));
  const hace = new Date(Date.now() - 2 * 3600 * 1000);
  fs.utimesSync(viejo, hace, hace);
  d.limpiarDescargasViejas(30 * 60 * 1000);
  assert.equal(fs.existsSync(viejo), false);
  assert.equal(fs.existsSync(nuevo), true);
  fs.rmSync(nuevo, { recursive: true, force: true });
});

test('hostPermitido: solo nekos.best y pinimg.com (y subdominios)', () => {
  assert.equal(d.hostPermitido('https://i.pinimg.com/originals/a.jpg'), true);
  assert.equal(d.hostPermitido('https://nekos.best/api/v2/neko/a.png'), true);
  assert.equal(d.hostPermitido('http://localhost:8080/a.jpg'), false);
  assert.equal(d.hostPermitido('http://169.254.169.254/latest/meta-data/a.jpg'), false);
  assert.equal(d.hostPermitido('https://pinimg.com.evil.com/a.jpg'), false);
  assert.equal(d.hostPermitido('https://evilpinimg.com/a.jpg'), false);
  assert.equal(d.hostPermitido('https://i.pinimg.com/a.jpg', ['nekos.best']), false);
});

test('resolverEnlaceCorto: si la redirección termina fuera de Pinterest, se queda el link original', async () => {
  const fetchRaro = async () => ({ url: 'http://localhost:9999/secreto' });
  assert.equal(await d.resolverEnlaceCorto('https://pin.it/abc123', fetchRaro), 'https://pin.it/abc123');
  const fetchOtro = async () => ({ url: 'https://www.youtube.com/watch?v=x' });
  assert.equal(await d.resolverEnlaceCorto('https://pin.it/abc123', fetchOtro), 'https://pin.it/abc123');
});

test('leerBufferConLimite: rechaza por content-length y corta el stream al pasarse', async () => {
  const conCabecera = {
    headers: { get: () => String(10 * 1024 * 1024) },
    arrayBuffer: async () => new ArrayBuffer(1),
  };
  await assert.rejects(() => d.leerBufferConLimite(conCabecera, 1024), /pesa más del máximo/);
  // Stream que manda más de lo permitido: se corta sin leerlo todo.
  let cancelado = false;
  const trozos = [new Uint8Array(600), new Uint8Array(600), new Uint8Array(600)];
  const conStream = {
    headers: { get: () => null },
    body: {
      getReader: () => ({
        read: async () => (trozos.length ? { done: false, value: trozos.shift() } : { done: true }),
        cancel: async () => { cancelado = true; },
      }),
    },
  };
  await assert.rejects(() => d.leerBufferConLimite(conStream, 1024), /pesa más del máximo/);
  assert.equal(cancelado, true);
  assert.equal(trozos.length, 1, 'no debió seguir leyendo tras pasarse');
  const chico = { arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
  assert.equal((await d.leerBufferConLimite(chico, 1024)).length, 3);
});

test('bajarImagenSegura: host no permitido y redirección a otro host se rechazan', async () => {
  let pedidos = 0;
  const fetchContador = async () => { pedidos++; return { ok: true, arrayBuffer: async () => new ArrayBuffer(1) }; };
  await assert.rejects(
    () => d.bajarImagenSegura(fetchContador, 'http://localhost:8080/a.jpg', { maxBytes: 1024 }),
    /host no permitido/,
  );
  assert.equal(pedidos, 0, 'ni siquiera debió pedir la URL');
  // La URL inicial es buena pero redirige a la red interna.
  const fetchRedirige = async () => ({
    ok: true,
    url: 'http://169.254.169.254/a.jpg',
    arrayBuffer: async () => new ArrayBuffer(1),
  });
  await assert.rejects(
    () => d.bajarImagenSegura(fetchRedirige, 'https://i.pinimg.com/a.jpg', { maxBytes: 1024 }),
    /host no permitido/,
  );
});

// yt-dlp_linux (PyInstaller) se extrae a TMPDIR al correr; en el
// runtime de Render /tmp puede ser noexec y muere. El bot le pasa
// un TMPDIR dentro del proyecto salvo que ya haya uno puesto.
function binarioFalso(contenido) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytdlp-falso-'));
  const ruta = path.join(dir, 'yt-dlp');
  fs.writeFileSync(ruta, contenido, { mode: 0o755 });
  return { dir, ruta };
}

test('correrYtDlp: sin TMPDIR en el entorno, le pasa uno dentro del proyecto', { skip: process.platform === 'win32' }, async () => {
  const { dir, ruta } = binarioFalso('#!/bin/sh\necho "TMPDIR=$TMPDIR"\n');
  const antesBin = config.YT_DLP_BIN;
  const antesTmp = process.env.TMPDIR;
  config.YT_DLP_BIN = ruta;
  delete process.env.TMPDIR;
  try {
    const { stdout } = await d.correrYtDlp(['--version'], 5000);
    assert.equal(stdout.trim(), `TMPDIR=${path.join(RAIZ, 'tmp-yt-dlp')}`);
    assert.ok(fs.statSync(path.join(RAIZ, 'tmp-yt-dlp')).isDirectory(), 'la carpeta temporal se crea sola');
  } finally {
    config.YT_DLP_BIN = antesBin;
    if (antesTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = antesTmp;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('correrYtDlp: respeta un TMPDIR ya puesto por el usuario', { skip: process.platform === 'win32' }, async () => {
  const { dir, ruta } = binarioFalso('#!/bin/sh\necho "TMPDIR=$TMPDIR"\n');
  const antesBin = config.YT_DLP_BIN;
  const antesTmp = process.env.TMPDIR;
  config.YT_DLP_BIN = ruta;
  process.env.TMPDIR = '/tmp/temporal-del-usuario';
  try {
    const { stdout } = await d.correrYtDlp(['--version'], 5000);
    assert.equal(stdout.trim(), 'TMPDIR=/tmp/temporal-del-usuario');
  } finally {
    config.YT_DLP_BIN = antesBin;
    if (antesTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = antesTmp;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('versionYtDlp: si yt-dlp falla, el log trae ruta, código y stderr', { skip: process.platform === 'win32' }, async (t) => {
  const { dir, ruta } = binarioFalso('#!/bin/sh\necho "no puedo extraerme en /tmp" >&2\nexit 3\n');
  const antesBin = config.YT_DLP_BIN;
  config.YT_DLP_BIN = ruta;
  const errores = [];
  t.mock.method(console, 'error', (...args) => errores.push(args.join(' ')));
  try {
    assert.equal(await d.versionYtDlp(5000), null);
    assert.equal(errores.length, 1);
    assert.match(errores[0], /yt-dlp no respondió/);
    assert.ok(errores[0].includes(ruta), 'el log dice la ruta buscada');
    assert.match(errores[0], /no puedo extraerme en \/tmp/, 'el log trae el stderr real');
  } finally {
    config.YT_DLP_BIN = antesBin;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('versionYtDlp: si lo mata el timeout, el log lo dice (no un falso "no existe")', { skip: process.platform === 'win32' }, async (t) => {
  const { dir, ruta } = binarioFalso('#!/bin/sh\nsleep 5\necho 2026.01.01\n');
  const antesBin = config.YT_DLP_BIN;
  config.YT_DLP_BIN = ruta;
  const errores = [];
  t.mock.method(console, 'error', (...args) => errores.push(args.join(' ')));
  try {
    assert.equal(await d.versionYtDlp(200), null);
    assert.equal(errores.length, 1);
    assert.match(errores[0], /no terminó en/, 'el log aclara que fue timeout/señal, no que falte el binario');
    assert.match(errores[0], /SIGKILL/);
  } finally {
    config.YT_DLP_BIN = antesBin;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Cookies desde variable secreta (Render, disco efímero): el bot
// materializa cookies.txt desde COOKIES_YOUTUBE sin loguearlo.
const COOKIES_FALSAS = '# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t1893456000\tSID\tvalor-falso-de-prueba\n';

test('cookies variable: acepta Netscape crudo, escapado y base64', () => {
  assert.equal(d.decodificarCookiesVariable(COOKIES_FALSAS), COOKIES_FALSAS);
  const escapado = COOKIES_FALSAS.replace(/\t/g, '\\t').replace(/\n/g, '\\n');
  assert.equal(d.decodificarCookiesVariable(escapado), COOKIES_FALSAS);
  const b64 = Buffer.from(COOKIES_FALSAS).toString('base64');
  assert.equal(d.decodificarCookiesVariable(b64), COOKIES_FALSAS);
});

test('cookies variable: rechaza basura, otro dominio y vacío', () => {
  assert.equal(d.decodificarCookiesVariable(''), null);
  assert.equal(d.decodificarCookiesVariable('no-es-base64!!'), null);
  assert.equal(d.decodificarCookiesVariable('.ejemplo.com\tTRUE\t/\tTRUE\t1893456000\tSID\tx\n'), null);
  assert.equal(d.decodificarCookiesVariable(Buffer.from('hola').toString('base64')), null);
});

test('cookies variable: escribe el archivo y argsCookies lo usa sin filtrar el valor', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cookies-bot-'));
  const ruta = path.join(dir, 'cookies.txt');
  const antesFile = config.COOKIES_FILE;
  const antesVar = config.COOKIES_YOUTUBE;
  const avisos = [];
  t.mock.method(console, 'warn', (...a) => avisos.push(a.join(' ')));
  config.COOKIES_FILE = ruta;
  config.COOKIES_YOUTUBE = Buffer.from(COOKIES_FALSAS).toString('base64');
  try {
    assert.deepEqual(d.argsCookies(), ['--cookies', ruta]);
    assert.equal(fs.readFileSync(ruta, 'utf8'), COOKIES_FALSAS);
    assert.ok(!avisos.join(' ').includes('valor-falso-de-prueba'));
    // Variable inválida: no truena y no filtra nada en el aviso.
    config.COOKIES_YOUTUBE = 'basura-invalida!!';
    fs.rmSync(ruta, { force: true });
    assert.deepEqual(d.argsCookies(), []);
    assert.ok(!avisos.join(' ').includes('basura-invalida'));
  } finally {
    config.COOKIES_FILE = antesFile;
    config.COOKIES_YOUTUBE = antesVar;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('regresión Claude: anti-bot no se clasifica como pesado por el --max-filesize del comando', async (t) => {
  silenciar(t);
  let descargas = 0;
  await assert.rejects(
    d.descargarAudio('https://www.youtube.com/watch?v=abc123XYZ_-', {
      ejecutor: async (args) => {
        if (esSonda(args)) return sondaDuracionOk();
        descargas++;
        // Así llega el error real de execFile: message trae la
        // línea del comando CON --max-filesize; stderr trae la causa.
        const err = new Error('Command failed: /usr/local/bin/yt-dlp --ignore-config --max-filesize 60M -f bestaudio -- https://www.youtube.com/watch?v=abc123XYZ_-');
        err.stderr = 'ERROR: [youtube] abc123XYZ_-: Sign in to confirm you’re not a bot.';
        throw err;
      },
    }),
    /comprobar que no soy bot/,
  );
  assert.equal(descargas, 1, 'sin reintento ligero: no era problema de tamaño');
  const err = new Error('Command failed: yt-dlp --max-filesize 60M');
  err.stderr = 'ERROR: Sign in to confirm you’re not a bot.';
  assert.ok(!/max-filesize/.test(d.textoErrorYtDlp(err)));
});

test('elegirResultadoBusqueda: prefiere rola <=20 min sobre mix que apenas cabe', () => {
  const elegido = d.elegirResultadoBusqueda([
    { id: 'mixlargo123', duration: 3600 },
    { id: 'rolacorta12', duration: 187 },
  ], 3840);
  assert.equal(elegido.url, 'https://www.youtube.com/watch?v=rolacorta12');
  const soloMix = d.elegirResultadoBusqueda([{ id: 'mixlargo123', duration: 3600 }], 3840);
  assert.equal(soloMix.url, 'https://www.youtube.com/watch?v=mixlargo123');
});

test('argsJsRuntime: con Node >=22 habilita node explícito para yt-dlp', () => {
  const mayor = Number(process.versions.node.split('.')[0]);
  if (mayor >= 22) {
    assert.deepEqual(d.argsJsRuntime(), ['--js-runtimes', `node:${process.execPath}`]);
  } else {
    assert.deepEqual(d.argsJsRuntime(), []);
  }
});

test('elegirResultadoBusqueda: entre los primeros gana el de más vistas', () => {
  const elegido = d.elegirResultadoBusqueda([
    { id: 'pocovisto12', duration: 187, view_count: 1000 },
    { id: 'muyvisto123', duration: 200, view_count: 5000000 },
    { id: 'mediovisto1', duration: 190, view_count: 50000 },
  ], 3840);
  assert.equal(elegido.url, 'https://www.youtube.com/watch?v=muyvisto123');
  assert.equal(elegido.vistas, 5000000);
});

test('elegirResultadoBusqueda: las vistas no le ganan a la duración', () => {
  // Mix de 60 min con millones de vistas vs rola corta: gana la
  // corta (piso <=20 min), y un larguísimo ni entra aunque sea
  // el más visto de todos.
  const elegido = d.elegirResultadoBusqueda([
    { id: 'mixlargo123', duration: 3600, view_count: 99999999 },
    { id: 'rolacorta12', duration: 187, view_count: 10 },
  ], 3840);
  assert.equal(elegido.url, 'https://www.youtube.com/watch?v=rolacorta12');
  assert.equal(d.elegirResultadoBusqueda([
    { id: 'mixlargo123', duration: 7200, view_count: 99999999 },
  ], 3840), null);
  // Sin rola corta, entre los que apenas caben gana el más visto.
  const soloMixes = d.elegirResultadoBusqueda([
    { id: 'mixlargo123', duration: 3600, view_count: 100 },
    { id: 'mixlargo456', duration: 3500, view_count: 200 },
  ], 3840);
  assert.equal(soloMixes.url, 'https://www.youtube.com/watch?v=mixlargo456');
});

test('elegirResultadoBusqueda: sin view_count cae al primero del piso, como antes', () => {
  const elegido = d.elegirResultadoBusqueda([
    { id: 'primero1234', duration: 187 },
    { id: 'segundo1234', duration: 200 },
  ], 3840);
  assert.equal(elegido.url, 'https://www.youtube.com/watch?v=primero1234');
  // Empate de vistas: el primero (orden de relevancia).
  const empate = d.elegirResultadoBusqueda([
    { id: 'primero1234', duration: 187, view_count: 500 },
    { id: 'segundo1234', duration: 200, view_count: 500 },
  ], 3840);
  assert.equal(empate.url, 'https://www.youtube.com/watch?v=primero1234');
  // Sin duraciones pero con vistas: el más visto que no sea live.
  const sinDuracion = d.elegirResultadoBusqueda([
    { id: 'pocovisto12', duration: null, view_count: 5 },
    { id: 'envivo12345', duration: null, view_count: 999999, is_live: true },
    { id: 'muyvisto123', duration: null, view_count: 5000 },
  ], 3840);
  assert.equal(sinDuracion.url, 'https://www.youtube.com/watch?v=muyvisto123');
});

test('elegirResultadoBusqueda: view_count null no gana como 0 contra vistas reales', () => {
  // Sin dato primero, 0 vistas reales después: gana el de dato real.
  const mixto = d.elegirResultadoBusqueda([
    { id: 'sindato1234', duration: 187, view_count: null },
    { id: 'cerovistas1', duration: 190, view_count: 0 },
  ], 3840);
  assert.equal(mixto.url, 'https://www.youtube.com/watch?v=cerovistas1');
  // Sin dato contra vistas reales: gana el de vistas, venga donde venga.
  const mixto2 = d.elegirResultadoBusqueda([
    { id: 'sindato1234', duration: 187 },
    { id: 'convisitas1', duration: 190, view_count: 10 },
    { id: 'sindato5678', duration: 180, view_count: '' },
  ], 3840);
  assert.equal(mixto2.url, 'https://www.youtube.com/watch?v=convisitas1');
  // Ninguno trae vistas: primero del piso, como antes.
  const ninguno = d.elegirResultadoBusqueda([
    { id: 'primero1234', duration: 187, view_count: null },
    { id: 'segundo1234', duration: 190 },
  ], 3840);
  assert.equal(ninguno.url, 'https://www.youtube.com/watch?v=primero1234');
  assert.equal(ninguno.vistas, null);
});

test('elegirResultadoBusqueda: piso corto = min(20 min, máximo que cabe según MB)', () => {
  // AUDIO_MAX_MB chico (10 MB -> ~10.6 min a 128 kbps): una de
  // 15 min ni entra aunque sea la más vista; gana la que cabe.
  const maxSeg = d.duracionMaximaBusquedaSeg(true, 10);
  assert.equal(maxSeg, 640);
  const elegido = d.elegirResultadoBusqueda([
    { id: 'quincemin12', duration: 900, view_count: 9999999 },
    { id: 'nuevemin123', duration: 540, view_count: 10 },
  ], maxSeg);
  assert.equal(elegido.url, 'https://www.youtube.com/watch?v=nuevemin123');
});
