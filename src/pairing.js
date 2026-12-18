// ============================================
// src/pairing.js — Login con código de emparejamiento (sin QR)
//
// No todo el mundo puede escanear un QR cuando el bot sale a la luz,
// así que con USE_PAIRING_CODE=true Baileys da un código de 8
// caracteres que se mete en:
//   WhatsApp > Dispositivos vinculados > Vincular un dispositivo
//   > Vincular con número de teléfono
//
// La sesión queda guardada en auth_info/ igual que con el QR, así
// que el código solo se pide la primera vez. Sin APIs externas,
// solo Baileys (sock.requestPairingCode).
// ============================================

// Quita +, espacios, guiones y paréntesis. Ej: "+52 656 000 0000" -> "526560000000"
function normalizarTelefono(numero) {
  if (numero == null) return '';
  return String(numero).replace(/[+\s\-().]/g, '');
}

// Número al que va el código: PAIRING_PHONE, o OWNER_NUMBER si está vacío.
// Devuelve null si no hay un número válido (7 a 15 dígitos).
function telefonoPairing(config) {
  const crudo = (config && config.PAIRING_PHONE) || (config && config.OWNER_NUMBER) || '';
  const numero = normalizarTelefono(crudo);
  if (!/^\d{7,15}$/.test(numero)) return null;
  return numero;
}

function pairingHabilitado(config) {
  return !!(config && config.USE_PAIRING_CODE);
}

// "abcd1234" -> "ABCD-1234", para leerlo fácil en la terminal.
function formatearCodigo(codigo) {
  const limpio = String(codigo || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (limpio.length <= 4) return limpio;
  return `${limpio.slice(0, 4)}-${limpio.slice(4)}`;
}

// ---- Freno anti-rate-limit de vinculación ----
// WhatsApp limita cuántos códigos de emparejamiento se pueden pedir
// en poco rato: si se piden de más responde "rate-overlimit" y cada
// pedido nuevo dentro del castigo lo perpetúa. Sin sesión vinculada
// el socket se cierra solo (408 timeout) y cada reconexión pedía
// otro código, así que el bot se quemaba los códigos solo toda la
// noche. Este freno espacia los pedidos: tras un rate-overlimit se
// espera largo (30 min, duplicando hasta 4 h) y sin sesión las
// reconexiones también esperan largo (5 min duplicando hasta 1 h)
// en vez del backoff corto normal. El estado del rate-limit se
// guarda en un archivo para que un relanzamiento del proceso en la
// misma instancia (Render/pm2/iniciar.bat) no lo reinicie a cero;
// un redespliegue en disco efímero sí lo borra, y ahí el primer
// código del despliegue nuevo es el intento planeado.
const fs = require('node:fs');
const path = require('node:path');

const RATE_LIMIT_BASE_MS = 30 * 60 * 1000;
const RATE_LIMIT_MAX_MS = 4 * 60 * 60 * 1000;
const SIN_SESION_BASE_MS = 5 * 60 * 1000;
const SIN_SESION_MAX_MS = 60 * 60 * 1000;

function msValido(valor, defecto) {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? n : defecto;
}

// ¿El error de pedir el código es el límite de WhatsApp?
// Baileys lo trae como mensaje "rate-overlimit" (a veces con el
// statusCode 429 en err.output). Otros errores no activan el freno.
function esErrorRateLimit(err) {
  if (!err) return false;
  const texto = `${err.message || ''} ${err.data || ''}`.toLowerCase();
  if (/rate[-_\s]?overlimit|rate[-_\s]?limit|too many requests/.test(texto)) return true;
  const codigo = err.output && err.output.statusCode;
  return codigo === 429;
}

// Espera tras el rate-overlimit número `veces` (1 = el primero):
// base duplicando hasta el tope. Configurable por .env.
function esperaRateLimitMs(veces, config) {
  const base = msValido(config && config.PAIRING_RATE_LIMIT_BASE_MS, RATE_LIMIT_BASE_MS);
  const max = Math.max(base, msValido(config && config.PAIRING_RATE_LIMIT_MAX_MS, RATE_LIMIT_MAX_MS));
  const n = Math.max(1, Math.floor(Number(veces) || 1));
  return Math.min(max, base * Math.pow(2, n - 1));
}

// Espera entre reconexiones sin sesión vinculada (intento 0-based):
// cada reconexión pide otro código, así que se espacia largo.
function esperaSinSesionMs(intento, config) {
  const base = msValido(config && config.PAIRING_RETRY_BASE_MS, SIN_SESION_BASE_MS);
  const max = Math.max(base, msValido(config && config.PAIRING_RETRY_MAX_MS, SIN_SESION_MAX_MS));
  const n = Math.max(0, Math.floor(Number(intento) || 0));
  return Math.min(max, base * Math.pow(2, n));
}

// "1800000" -> "30 min", "5400000" -> "1 h 30 min", para los logs.
function formatearEspera(ms) {
  const totalMin = Math.max(1, Math.round(Number(ms) / 60000));
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

// Freno con memoria en archivo: { veces, noPedirHasta }.
// Si el archivo no se puede leer/escribir, sigue en memoria:
// el freno nunca debe tumbar al bot.
function crearFrenoPairing(opciones = {}) {
  const config = opciones.config || {};
  const archivo = opciones.archivo
    || config.PAIRING_RATE_LIMIT_FILE
    || path.join(__dirname, '..', 'data', 'pairing-rate-limit.json');
  let estado = { veces: 0, noPedirHasta: 0 };
  try {
    const leido = JSON.parse(fs.readFileSync(archivo, 'utf8'));
    if (leido && Number.isFinite(leido.noPedirHasta)) {
      estado = {
        veces: Math.max(0, Math.floor(Number(leido.veces) || 0)),
        noPedirHasta: leido.noPedirHasta,
      };
    }
  } catch { /* sin archivo o ilegible: se empieza de cero */ }

  function guardar() {
    try {
      fs.mkdirSync(path.dirname(archivo), { recursive: true });
      const tmp = `${archivo}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(estado));
      fs.renameSync(tmp, archivo);
    } catch { /* mejor esfuerzo: queda en memoria */ }
  }

  return {
    // Ms que faltan para poder pedir otro código (0 = ya se puede).
    esperaRestanteMs(ahora = Date.now()) {
      return Math.max(0, estado.noPedirHasta - ahora);
    },
    // WhatsApp marcó rate-overlimit: anota el castigo y devuelve
    // cuánto se va a esperar antes del siguiente pedido.
    registrarRateLimit(ahora = Date.now()) {
      estado.veces += 1;
      const espera = esperaRateLimitMs(estado.veces, config);
      estado.noPedirHasta = ahora + espera;
      guardar();
      return espera;
    },
    // Vinculación lograda: el castigo ya no aplica.
    limpiar() {
      if (!estado.veces && !estado.noPedirHasta) return;
      estado = { veces: 0, noPedirHasta: 0 };
      guardar();
    },
    veces() {
      return estado.veces;
    },
  };
}

// Pide el código a Baileys. Lanza error si el sock no trae el método
// o el número no es válido; el que llama decide si cae al QR.
async function pedirCodigo(sock, telefono) {
  if (!sock || typeof sock.requestPairingCode !== 'function') {
    throw new Error('Esta versión de Baileys no tiene requestPairingCode');
  }
  const numero = normalizarTelefono(telefono);
  if (!/^\d{7,15}$/.test(numero)) {
    throw new Error('Número inválido para el código de emparejamiento');
  }
  const codigo = await sock.requestPairingCode(numero);
  return formatearCodigo(codigo);
}

module.exports = {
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
};
