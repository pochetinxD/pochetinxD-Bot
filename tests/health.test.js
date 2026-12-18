// tests/health.test.js — el health check debe abrir el puerto
// de inmediato (Render marca fallido el despliegue si no detecta
// puerto abierto) y responder "ok" sin depender de WhatsApp.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { crearServidorHealth } = require('../src/health');

test('health responde ok en /health y en cualquier ruta', async () => {
  const servidor = crearServidorHealth(0, () => {});
  await new Promise((resolve) => servidor.once('listening', resolve));
  try {
    const { port, address } = servidor.address();
    assert.equal(address, '0.0.0.0');
    for (const ruta of ['/health', '/', '/lo-que-sea']) {
      const res = await fetch(`http://127.0.0.1:${port}${ruta}`);
      assert.equal(res.status, 200);
      assert.equal(await res.text(), 'ok');
    }
  } finally {
    servidor.close();
  }
});

test('health con puerto ocupado avisa pero no tumba el proceso', async () => {
  const primero = crearServidorHealth(0, () => {});
  await new Promise((resolve) => primero.once('listening', resolve));
  const { port } = primero.address();
  try {
    // Segundo servidor en el mismo puerto: error EADDRINUSE
    // capturado por el handler, sin excepción sin manejar.
    const segundo = crearServidorHealth(port, () => {});
    await new Promise((resolve) => segundo.once('error', resolve));
    segundo.close();
  } finally {
    primero.close();
  }
});
