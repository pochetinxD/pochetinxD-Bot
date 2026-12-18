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
