// ============================================
// src/health.js — Health check HTTP (Render/UptimeRobot)
//
// Responde "ok" en cualquier ruta. Se levanta ANTES que todo
// lo demás en index.js: en Render el despliegue se marca
// fallido si no detecta puerto abierto pronto ("Port scan
// timeout"), así que el health no puede esperar a que Baileys
// conecte ni a que carguen los módulos pesados. Si el puerto
// no se puede abrir, se avisa en el log pero NO se tumba el
// proceso: el bot puede seguir funcionando sin health.
// ============================================
const http = require('node:http');

function crearServidorHealth(puerto, log = console.log) {
  const servidor = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
  });
  servidor.on('error', (err) => {
    // Sin handler, un EADDRINUSE tumba el proceso entero.
    console.error(`⚠️ Health check no pudo abrir el puerto ${puerto}: ${err.message}. El bot sigue sin health.`);
  });
  // 0.0.0.0 explícito: Render escanea el puerto en IPv4 y un
  // bind solo-IPv6 se ve como "no open ports detected".
  servidor.listen(puerto, '0.0.0.0', () => {
    log(`   Health check: http://0.0.0.0:${puerto}/ (ok en cualquier ruta)`);
  });
  return servidor;
}

module.exports = { crearServidorHealth };
