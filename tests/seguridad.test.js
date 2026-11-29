// Entradas hostiles: JIDs de menciones armados a mano (cliente modificado)
// y mensajes envueltos de grupos con mensajes temporales.
const assert = require('node:assert');
const { describe, it } = require('node:test');

const grupo = require('../src/group');
const afk = require('../src/afk');
const economia = require('../src/economy');
const { extraerTexto, desenvolverMensaje } = require('../src/antispam');

const msgConMencion = (jid) => ({
  message: { extendedTextMessage: { text: 'hola', contextInfo: { mentionedJid: [jid] } } },
});

describe('seguridad: objetivos de comandos', () => {
  it('objetivo() descarta menciones que no son números', () => {
    assert.equal(grupo.objetivo(msgConMencion('__proto__@s.whatsapp.net')), null);
    assert.equal(grupo.objetivo(msgConMencion('constructor@s.whatsapp.net')), null);
  });

  it('objetivo() acepta un JID normal, también con @lid', () => {
    assert.equal(grupo.objetivo(msgConMencion('5216561234567@s.whatsapp.net')), '5216561234567@s.whatsapp.net');
    assert.equal(grupo.objetivo(msgConMencion('123456789012345@lid')), '123456789012345@lid');
  });

  it('objetivo() descarta participant citado con basura', () => {
    const msg = { message: { extendedTextMessage: { contextInfo: { participant: 'toString@s.whatsapp.net' } } } };
    assert.equal(grupo.objetivo(msg), null);
  });
});

describe('seguridad: contaminación de prototipo', () => {
  it('givecoins a "__proto__" no toca Object.prototype', () => {
    const r = economia.givecoins('5216561111111', '__proto__', '10');
    assert.match(String(r), /A quién le doy/);
    assert.equal(({}).coins, undefined);
    assert.equal(({}).inventario, undefined);
  });

  it('@constructor / @__proto__ no cuentan como usuarios AFK', () => {
    assert.deepEqual(afk.revisarMenciones(['constructor@s.whatsapp.net', '__proto__@s.whatsapp.net']), []);
    assert.equal(afk.estaAfk('constructor'), false);
  });
});

describe('seguridad: mensajes temporales', () => {
  it('extraerTexto lee el texto dentro de ephemeralMessage y viewOnce', () => {
    const temporal = { message: { ephemeralMessage: { message: { extendedTextMessage: { text: '!menu' } } } } };
    assert.equal(extraerTexto(temporal), '!menu');
    const unaVez = { message: { viewOnceMessage: { message: { imageMessage: { caption: '!ping' } } } } };
    assert.equal(extraerTexto(unaVez), '!ping');
  });

  it('lee el caption de documentos y no truena sin mensaje', () => {
    assert.equal(extraerTexto({ message: { documentMessage: { caption: '!dl x' } } }), '!dl x');
    assert.equal(extraerTexto({}), '');
    assert.deepEqual(desenvolverMensaje(null), {});
  });
});
