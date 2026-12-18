# Bot en Render (gratis, sin tarjeta)

Render free es el host de pobretón oficial: no pide tarjeta, pero tiene letra
chica. Esta guía deja el bot corriendo ahí y te dice la verdad de los límites
antes de que te enamores.

## La verdad primero (léelo, wey)

- **512 MB de RAM y CPU compartida.** El bot de texto jala; `!dl` y `!s/!sa`
  van más lentos que en tu PC y por eso el `render.yaml` los deja de uno en uno.
- **Se duerme tras 15 minutos sin tráfico entrante.** Sin el pinger de abajo,
  el bot "desaparece" y tarda ~1 minuto en despertar cuando algo lo toca.
- **750 horas gratis al mes por workspace.** Un mes tiene ~730 horas, así que
  UN servicio prendido 24/7 con pinger apenas cabe. Si creas otro servicio
  free, se reparten las horas y al acabarse Render suspende todo hasta el
  mes siguiente.
- **Disco efímero: TODO se borra** al dormirse, reiniciar o redesplegar.
  Eso incluye `auth_info/` (la sesión de WhatsApp) y `data/` (economía,
  niveles, warns, ajustes). No hay disco persistente en free.
  - Datos: se salvan con el respaldo automático (el bot se manda el archivo
    a tu chat cada 6 horas en esta config) y se regresan con `!restaurar`
    respondiendo a ese archivo.
  - Sesión: NO se salva. Cada vez que el disco se borre toca **re-vincular
    con código** desde los logs. Es el precio del free.
- **~5 GB/mes de ancho de banda** en el plan Hobby. Texto casi no gasta,
  pero `!dl` sí: un video de 50 MB es el 1% del mes. Por eso el
  `render.yaml` baja los topes (50 MB video, 480p, 25 MB audio). Si se
  acaba el ancho de banda y no hay tarjeta, Render suspende el servicio
  hasta el mes siguiente. No te va a cobrar nada: sin tarjeta no hay cobro,
  nomás suspensión.
- **500 minutos de build al mes.** Cada despliegue baja dependencias +
  yt-dlp + ffmpeg. No redespliegues veinte veces al día.
- **IP de datacenter.** WhatsApp mira feo las sesiones desde servidores.
  El antispam ayuda, pero el riesgo de baneo es mayor que en tu PC. No
  metas el bot a 30 grupos el primer día; pruébalo en pocos.

## Paso 1: cuenta en Render (sin tarjeta)

1. Entra a https://render.com y crea cuenta **con GitHub** (Sign up with
   GitHub). Así Render puede leer tu repo sin tokens raros.
2. No metas tarjeta. Si en algún paso te la pide para el plan free, te
   saliste del camino: el servicio de este repo es `plan: free`.

## Paso 2: crear el servicio desde el repo

El repo ya trae `render.yaml` (Blueprint) y `scripts/instalar-render.sh`,
así que no configuras casi nada a mano:

1. En el dashboard: **New > Blueprint**.
2. Conecta/elige el repo `pochetinxD/pochetinxD-Bot`, rama `main`.
3. Render lee el `render.yaml` y te muestra el servicio `pochetinxd-bot`
   (web, free, Node). Te va a pedir los valores marcados `sync: false`:
   - `OWNER_NUMBER`: tu número con código de país, sin `+` ni espacios.
   - `PAIRING_PHONE`: el número al que va el código de vinculación.
     Si es el mismo, déjalo vacío.
4. **Apply / Create.** Empieza el primer build: `npm ci` + bajar yt-dlp y
   ffmpeg a `./bin`. Tarda unos minutos; el log dice en qué va. Si una
   descarga truena, el build falla con mensaje claro a propósito.
   Ojo: yt-dlp va como zipapp de Python si el build trae python3
   (el binario standalone respondía en el build pero no ya corriendo
   en Render); el log del build dice qué camino tomó.

> ¿Manual en vez de Blueprint? New > Web Service > el repo, runtime Node,
> plan Free, build command `bash scripts/instalar-render.sh`, start command
> `node index.js`, health check path `/health`, y las variables del
> `render.yaml` copiadas en Environment. El Blueprint hace lo mismo solo.

## Paso 3: primera vinculación (código en los logs)

1. Cuando el despliegue termine, el servicio arranca y queda una URL tipo
   `https://pochetinxd-bot.onrender.com`. Ábrela: debe decir `ok`. Eso es
   el health check, no una página del bot.
2. Ve a **Logs** en el dashboard. Como no hay sesión guardada, el bot pide
   código de emparejamiento y lo imprime:
   `🔢 Código de emparejamiento para ...: XXXX-XXXX`
3. En tu WhatsApp: **Dispositivos vinculados > Vincular un dispositivo >
   Vincular con número de teléfono**, mete el código. Tienes ~1 minuto;
   si se te pasa, reinicia el servicio (Manual Deploy > Restart service o
   el botón de reinicio) y sale código nuevo en los logs.
4. Cuando el log diga `✅ Conectado a WhatsApp`, ya está vivo. Mándale
   `!ping` desde otro número para confirmar.
5. En los logs también debe decir `[DL] yt-dlp ... listo` y
   `[STICKER] ffmpeg ... listo`. Si alguno dice ⚠️, ese comando no va a
   jalar y el log del build dice por qué.

Ojo: el código sale en los logs de TU cuenta de Render. No compartas
capturas de logs con el código visible, quien lo tenga puede vincular.

## Paso 4: el pinger (que no se duerma)

Sin tráfico entrante por 15 minutos, Render duerme el servicio y al
dormirse **borra el disco** (sesión incluida). El pinger es un servicio
externo que le pega a tu URL cada 5-10 minutos para que nunca llegue a
los 15. Opciones gratis:

- **UptimeRobot** (https://uptimerobot.com): cuenta gratis, monitor tipo
  HTTP(s), URL `https://pochetinxd-bot.onrender.com/health`, intervalo
  5 minutos. De paso te avisa si el bot se cae.
- **cron-job.org** (https://cron-job.org): cronjob cada 5-10 minutos
  contra la misma URL. Más simple, sin alertas bonitas.
- **El ping desde Muse**: si Muse queda encargado de pegarle a la URL
  en un horario, no necesitas otra cuenta; pero depende de que ese
  horario siga activo. UptimeRobot/cron-job.org son independientes.

El pinger gasta horas de las 750 (el servicio está despierto 24/7), pero
para eso son: un solo servicio cabe en el mes. Lo que el pinger NO evita:
Render puede reiniciar el servicio cuando quiera (mantenimiento), y cada
reinicio borra el disco igual. Re-vincular de vez en cuando es parte del
trato.

## Actualizar el bot

Cada push a `main` redespliega solo (autoDeployTrigger: commit). Suena
bonito hasta que recuerdas: **redesplegar borra sesión y datos**. Después
de cada actualización toca:

1. Esperar el build.
2. Sacar el código nuevo de los Logs y re-vincular.
3. `!restaurar` respondiendo al último archivo de respaldo en tu chat.

Si actualizas seguido y eso te harta, apaga el auto-deploy en
**Settings > Build & Deploy > Auto-Deploy: Off** y despliega a mano
(Manual Deploy) cuando tú decidas, sabiendo que toca re-vincular.

## Cuando algo truene

- **La URL no dice `ok` / tarda un minuto:** estaba dormido (pinger caído)
  o el despliegue falló. Revisa Logs y el último deploy.
- **El bot no responde en WhatsApp pero la URL dice ok:** casi seguro se
  borró la sesión (reinicio/redespliegue) y está esperando código en los
  Logs. Re-vincula.
- **`!dl` o `!s` dicen que falta el binario:** el build no bajó yt-dlp o
  ffmpeg. El log del build trae el error; redespliega.
- **Servicio suspendido:** se acabaron las 750 horas o los 5 GB del mes.
  Sin tarjeta no hay cobro, pero toca esperar al mes siguiente.
- **Datos regresaron a cero:** restaura con `!restaurar` desde el último
  respaldo automático en tu chat.

## Resumen honesto

Render free sirve para tener el bot fuera de tu PC sin pagar, a cambio de
re-vincular la sesión cada que el disco se borre y cuidar el ancho de
banda con `!dl`. Si un día hay tarjeta o servidor de verdad (Oracle),
docs/ORACLE.md es el camino sin estos recortes.
