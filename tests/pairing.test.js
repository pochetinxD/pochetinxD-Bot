// Pruebas del login con código de emparejamiento (sin QR).
// Solo Node built-in, sin frameworks. No conecta a WhatsApp real:
// pedirCodigo se prueba con un sock falso.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizarTelefono,
  telefonoPairing,
  pairingHabilitado,
  formatearCodigo,
  pedirCodigo,
  esErrorRateLimit,
  esperaRateLimitMs,
  esperaSinSesionMs,
  formatearEspera,
  crearFrenoPairing,
} = require('../src/pairing');

test('normalizarTelefono quita +, espacios y guiones', () => {
  assert.equal(normalizarTelefono('+52 656 000-0000'), '526560000000');
  assert.equal(normalizarTelefono('(656) 000 0000'), '6560000000');
  assert.equal(normalizarTelefono(null), '');
});

test('telefonoPairing usa PAIRING_PHONE y cae a OWNER_NUMBER', () => {
  assert.equal(telefonoPairing({ PAIRING_PHONE: '5215512345678', OWNER_NUMBER: '5216560000000' }), '5215512345678');
  assert.equal(telefonoPairing({ PAIRING_PHONE: '', OWNER_NUMBER: '+5216560000000' }), '5216560000000');
  assert.equal(telefonoPairing({ PAIRING_PHONE: '', OWNER_NUMBER: '5210000000000' }), '5210000000000');
});

test('telefonoPairing rechaza números inválidos', () => {
  assert.equal(telefonoPairing({ OWNER_NUMBER: '' }), null);
  assert.equal(telefonoPairing({ OWNER_NUMBER: '123' }), null);
  assert.equal(telefonoPairing({ OWNER_NUMBER: 'abc' }), null);
  assert.equal(telefonoPairing({}), null);
});

test('pairingHabilitado solo prende con USE_PAIRING_CODE', () => {
  assert.equal(pairingHabilitado({ USE_PAIRING_CODE: true }), true);
  assert.equal(pairingHabilitado({ USE_PAIRING_CODE: false }), false);
  assert.equal(pairingHabilitado({}), false);
  assert.equal(pairingHabilitado(null), false);
});

test('config trae el código prendido por default (sin .env que lo apague)', () => {
  // En un proceso hijo con las variables limpias: el default es true.
  const { execFileSync } = require('node:child_process');
  const path = require('node:path');
  const env = { ...process.env };
  delete env.USE_PAIRING_CODE;
  delete env.PAIRING_CODE;
  const out = execFileSync('node', ['-e', "console.log(require('./config').USE_PAIRING_CODE)"], {
    cwd: path.join(__dirname, '..'),
    env,
    encoding: 'utf8',
  });
  assert.equal(out.trim(), 'true');
});

test('formatearCodigo agrupa de 4 en 4', () => {
  assert.equal(formatearCodigo('abcd1234'), 'ABCD-1234');
  assert.equal(formatearCodigo('ab12'), 'AB12');
  assert.equal(formatearCodigo(''), '');
});

test('pedirCodigo llama a Baileys con el número normalizado y formatea', async () => {
  let pedido = null;
  const sockFalso = {
    requestPairingCode: async (numero) => { pedido = numero; return 'abcd1234'; },
  };
  assert.equal(await pedirCodigo(sockFalso, '+52 656 000 0000'), 'ABCD-1234');
  assert.equal(pedido, '526560000000');
});

test('pedirCodigo falla claro si el sock no trae el método o el número es inválido', async () => {
  await assert.rejects(() => pedirCodigo({}, '526560000000'), /requestPairingCode/);
  await assert.rejects(() => pedirCodigo({ requestPairingCode: async () => 'x' }, 'abc'), /inválido/);
});

// ---- Freno anti-rate-limit de vinculación ----

test('esErrorRateLimit reconoce el límite de WhatsApp y no otros errores', () => {
  assert.equal(esErrorRateLimit(new Error('rate-overlimit')), true);
  assert.equal(esErrorRateLimit(new Error('Rate Overlimit, try again later')), true);
  const con429 = new Error('boom');
  con429.output = { statusCode: 429 };
  assert.equal(esErrorRateLimit(con429), true);
  assert.equal(esErrorRateLimit(new Error('Connection Closed')), false);
  const con408 = new Error('timeout');
  con408.output = { statusCode: 408 };
  assert.equal(esErrorRateLimit(con408), false);
  assert.equal(esErrorRateLimit(null), false);
});

test('esperaRateLimitMs: 30 min duplicando hasta 4 h por default', () => {
  const min = 60 * 1000;
  assert.equal(esperaRateLimitMs(1, {}), 30 * min);
  assert.equal(esperaRateLimitMs(2, {}), 60 * min);
  assert.equal(esperaRateLimitMs(3, {}), 120 * min);
  assert.equal(esperaRateLimitMs(4, {}), 240 * min);
  assert.equal(esperaRateLimitMs(9, {}), 240 * min);
  assert.equal(esperaRateLimitMs(0, {}), 30 * min);
});

test('esperaRateLimitMs respeta la config y valores inválidos caen al default', () => {
  const cfg = { PAIRING_RATE_LIMIT_BASE_MS: 1000, PAIRING_RATE_LIMIT_MAX_MS: 5000 };
  assert.equal(esperaRateLimitMs(1, cfg), 1000);
  assert.equal(esperaRateLimitMs(3, cfg), 4000);
  assert.equal(esperaRateLimitMs(4, cfg), 5000);
  assert.equal(esperaRateLimitMs(1, { PAIRING_RATE_LIMIT_BASE_MS: 'basura' }), 30 * 60 * 1000);
  // Tope menor que la base: manda la base, nunca espera menos.
  assert.equal(esperaRateLimitMs(1, { PAIRING_RATE_LIMIT_BASE_MS: 9000, PAIRING_RATE_LIMIT_MAX_MS: 1000 }), 9000);
});

test('esperaSinSesionMs: 5 min duplicando hasta 1 h por default', () => {
  const min = 60 * 1000;
  assert.equal(esperaSinSesionMs(0, {}), 5 * min);
  assert.equal(esperaSinSesionMs(1, {}), 10 * min);
  assert.equal(esperaSinSesionMs(2, {}), 20 * min);
  assert.equal(esperaSinSesionMs(3, {}), 40 * min);
  assert.equal(esperaSinSesionMs(4, {}), 60 * min);
  assert.equal(esperaSinSesionMs(20, {}), 60 * min);
  const cfg = { PAIRING_RETRY_BASE_MS: 2000, PAIRING_RETRY_MAX_MS: 9000 };
  assert.equal(esperaSinSesionMs(2, cfg), 8000);
  assert.equal(esperaSinSesionMs(3, cfg), 9000);
});

test('formatearEspera da minutos y horas legibles', () => {
  assert.equal(formatearEspera(30 * 60 * 1000), '30 min');
  assert.equal(formatearEspera(60 * 60 * 1000), '1 h');
  assert.equal(formatearEspera(90 * 60 * 1000), '1 h 30 min');
  assert.equal(formatearEspera(1000), '1 min');
});

test('freno: tras rate-overlimit no deja pedir hasta que pasa la espera', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'freno-pairing-'));
  try {
    const archivo = path.join(dir, 'pairing-rate-limit.json');
    const freno = crearFrenoPairing({ archivo, config: {} });
    const ahora = 1_000_000_000;
    assert.equal(freno.esperaRestanteMs(ahora), 0);
    const espera = freno.registrarRateLimit(ahora);
    assert.equal(espera, 30 * 60 * 1000);
    assert.equal(freno.esperaRestanteMs(ahora), 30 * 60 * 1000);
    assert.equal(freno.esperaRestanteMs(ahora + 10 * 60 * 1000), 20 * 60 * 1000);
    assert.equal(freno.esperaRestanteMs(ahora + 31 * 60 * 1000), 0);
    // Segundo castigo seguido: la espera se duplica.
    assert.equal(freno.registrarRateLimit(ahora + 31 * 60 * 1000), 60 * 60 * 1000);
    assert.equal(freno.veces(), 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('freno: el castigo sobrevive a un relanzamiento (nuevo freno, mismo archivo)', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'freno-pairing-'));
  try {
    const archivo = path.join(dir, 'pairing-rate-limit.json');
    const ahora = 2_000_000_000;
    crearFrenoPairing({ archivo, config: {} }).registrarRateLimit(ahora);
    // Proceso relanzado en la misma instancia: lee el mismo archivo.
    const relanzado = crearFrenoPairing({ archivo, config: {} });
    assert.equal(relanzado.veces(), 1);
    assert.equal(relanzado.esperaRestanteMs(ahora + 5 * 60 * 1000), 25 * 60 * 1000);
    // Vinculación lograda: limpiar borra el castigo también en disco.
    relanzado.limpiar();
    const limpio = crearFrenoPairing({ archivo, config: {} });
    assert.equal(limpio.veces(), 0);
    assert.equal(limpio.esperaRestanteMs(ahora), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('freno: archivo corrupto o ruta imposible no tumban, sigue en memoria', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'freno-pairing-'));
  try {
    const archivo = path.join(dir, 'pairing-rate-limit.json');
    fs.writeFileSync(archivo, 'esto no es json{{{');
    const freno = crearFrenoPairing({ archivo, config: {} });
    assert.equal(freno.esperaRestanteMs(), 0);
    assert.equal(freno.registrarRateLimit(5000), 30 * 60 * 1000);
    // Ruta cuyo padre es un archivo: guardar falla, memoria sigue.
    const imposible = crearFrenoPairing({ archivo: path.join(archivo, 'x.json'), config: {} });
    assert.equal(imposible.registrarRateLimit(5000), 30 * 60 * 1000);
    assert.equal(imposible.esperaRestanteMs(5000), 30 * 60 * 1000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
