# Dashboard ThermaGuard-IoT

Dashboard web de **solo lectura** para el contenedor de vacunas (2 a 8 °C, 5 nodos ESP8266). Lee la API de `api/` con GET; nunca usa la `X-API-Key` ni llama endpoints POST.

React + Vite (JavaScript), Recharts, Tailwind CSS (v4), íconos lucide-react y tipografía Inter (incluida en el sitio, sin Google Fonts). Interfaz en español; todas las horas se muestran en la **hora de Monterrey** (la API las entrega en UTC con `Z`).

## Pantallas

| Ruta | Qué muestra | Endpoints |
|---|---|---|
| `/` Resumen | veredicto; temperatura de la caja (del nodo 1 o 2 que esté despierto), nodos reportando (meta 4 de 4: el de temperatura dormido no cuenta), lecturas fuera de 2–8 °C y alarmas de 24 h; carrusel de gráficas y tabla Estado por nodo con la lectura de cada sensor. Se refresca cada 15 s (con pausa) | `/api/resumen`, `/api/nodos/estado`, `/api/nodos/ultima`, `/api/estados?nodo_id=5`, `/api/series` |
| `/grafica` | carrusel de tres gráficas (Anterior / Siguiente, 1 de 3): temperatura de la caja (una sola línea con los nodos 1 y 2), impacto y orientación (nodo 4, límite de 45°) y apertura (nodo 3). Cada una con 1 h, 6 h, 24 h (por minuto) o 7 días (por hora) y "Ver como tabla" | `/api/series` |
| `/nodo/:id` | últimos valores y una gráfica por variable (luz y apertura como Abierta/Cerrada) | `/api/nodos/ultima`, `/api/nodos/estado`, `/api/mediciones` |
| `/alarmas` | tabla de alarmas con filtros por tipo, nodo y periodo; cada 15 s (con pausa) | `/api/alarmas` |
| `/bitacora` | historial de estados; los `actuando:<tipo>` del nodo 5 salen como "Actuador activado por <tipo>" | `/api/estados` |
| `/configuracion` | dirección de la API (se guarda en el navegador) y estado de la conexión | `/api/health` |

El indicador del encabezado consulta `/api/health` cada 30 s: **Conectado**, **Sin base de datos** o **Sin conexión**. Si una llamada falla por CORS o porque cambió la URL del túnel, la pantalla dice que revises la dirección de la API.

## Nombres de los sensores y modo dormir

Los nombres de cada nodo viven en `src/utils/nodos.js` (`SENSORES`) y se usan en lugar del `nombre` de la API: 1 Temperatura 1, 2 Temperatura 2, 3 Apertura, 4 Impacto, 5 Actuadores. El menú lateral se llama **Sensores**.

Los nodos 1 y 2 trabajan por turnos. Uno de ellos sale como **Modo dormir** (no como "Fuera de línea") si:

- su último mensaje es el estado `dormido` (lo publica `dormirAvisando()` de la biblioteca antes del deep sleep), o
- no está en línea, su compañero sí, y no se cayó con el Last Will (`desconexion_anormal` sigue siendo "Fuera de línea").

## Dirección de la API

La API se expone con un túnel rápido de Cloudflare cuya URL cambia en cada reinicio. Por eso la dirección se pega en **Configuración** y queda guardada en el navegador (`localStorage`); no hace falta volver a publicar.

Valor por defecto: `VITE_API_URL` (si se definió al construir) o `http://127.0.0.1:8000`.

## Estructura

```
dashboard/
├── src/
│   ├── api/          direccion.js (dirección y localStorage), cliente.js (solo GET)
│   ├── contexto/     ApiContexto.jsx (dirección, /api/health, tema)
│   ├── hooks/        usePeticion (carga y refresco), usePreferencia, useTema
│   ├── utils/        tiempo.js (Monterrey, rangos), nodos.js (estados y textos), series.js
│   ├── componentes/  encabezado, avisos, tarjetas, gráficas
│   └── paginas/      Resumen, Grafica, DetalleNodo, Alarmas, Bitacora, Configuracion
├── dev/              scripts SOLO para desarrollo local (no se publican)
├── vercel.json       todas las rutas cargan index.html
└── vite.config.js    puerto 5173 en localhost (el que acepta CORS por defecto)
```

## Comandos

```bash
cd dashboard
npm install
npm run dev      # http://localhost:5173
npm test         # Vitest
npm run build    # dist/
bash dev/revisar_secretos.sh   # después del build: sin llaves, contraseñas ni prefijo real
```

Abre **`http://localhost:5173`**, no `http://127.0.0.1:5173`: para CORS son orígenes distintos, y la API por defecto solo acepta `http://localhost:5173` y `http://localhost:3000`.

## Desarrollo en tu Mac (API local con datos de ejemplo)

Todo es local: MySQL en `127.0.0.1:3306` y la base de desarrollo **`cadenafrio_dev`** (distinta de `cadenafrio_test`, que usa la prueba `-m mysql` de la API). Los scripts **abortan** si el host no es `localhost`/`127.0.0.1` o si la base no es `cadenafrio_dev`. Nunca tocan el servidor del Tec ni la base `iot`. Ninguno imprime contraseñas.

1. **Credenciales** (las pones tú; git ignora el archivo):

   ```bash
   cp dashboard/dev/.env.dev.example dashboard/dev/.env.dev
   # edita dashboard/dev/.env.dev: admin local (root), contraseña de mcu_dev y DEV_API_KEY
   ```

2. **Base de datos**. Crea `cadenafrio_dev` con `sql/01_esquema.sql` y `sql/02_seed.sql`, y el usuario `mcu_dev` con solo SELECT e INSERT (igual que `mcu` en el servidor):

   ```bash
   bash dashboard/dev/preparar_base_dev.sh --verificar   # solo lectura: versión y si ya existe la base
   bash dashboard/dev/preparar_base_dev.sh               # dry-run: muestra los pasos
   bash dashboard/dev/preparar_base_dev.sh --apply       # los hace
   ```

3. **API local** (en su propia terminal). La conecta a `cadenafrio_dev` como `mcu_dev`, con `ENVIO_ID=ENV-PRUEBAS` y `CORS_ORIGINS=http://localhost:5173`. Usa variables de entorno; no crea `api/.env`.

   ```bash
   bash dashboard/dev/levantar_api_dev.sh
   ```

4. **Datos de ejemplo** por la API local. Manda los bloques de `pruebas/` (válido, reenvío, conflicto e inválido) y 7 días de telemetría de los nodos 1 a 4 con lecturas fuera de rango, aperturas, impactos, alarmas de los 6 tipos, estados `actuando:<tipo>` y, al final, el nodo 4 desconectado con su `sin_comunicacion`:

   ```bash
   python3 dashboard/dev/sembrar_dev.py                  # dry-run: dice qué mandaría
   python3 dashboard/dev/sembrar_dev.py --apply          # lo manda
   python3 dashboard/dev/sembrar_dev.py --apply --vivo   # y sigue mandando cada 15 s (Ctrl+C)
   python3 dashboard/dev/sembrar_dev.py --apply --solo-vivo   # base ya sembrada: solo lo de cada 15 s
   ```

   Se puede repetir: los mismos minutos salen como `repetidas`. Sin `--vivo`, los nodos pasan a "fuera de línea" a los 2 minutos (es la regla de `en_linea`). Como todo se recibe en el momento de sembrar, las cuentas de "24 h" del Resumen (que usan `ts_recepcion`) incluyen los 7 días sembrados.

   No se usa `pruebas/publicar_prueba.py`: publica en el broker público con el `TOPIC_PREFIX` real, y si el suscriptor del Tec está encendido esos mensajes acabarían en la base del Tec.

5. **Dashboard**: `cd dashboard && npm install && npm run dev` y abrir `http://localhost:5173`.

## Publicar en Vercel

El repo es `diegocoa2007tec/cadena_frio_iot` y el dashboard vive en la carpeta `dashboard/`.

1. Entra a <https://vercel.com> con la cuenta de GitHub **diegocoa2007tec** (Continue with GitHub).
2. **Add New… → Project** → importa `diegocoa2007tec/cadena_frio_iot`. Si no aparece, dale a Vercel acceso al repo en *Adjust GitHub App Permissions*.
3. En la configuración del proyecto:
   - **Project Name**: p. ej. `thermaguard-dashboard`. De aquí sale el dominio `https://thermaguard-dashboard.vercel.app`.
   - **Root Directory**: `dashboard` (botón *Edit*).
   - **Framework Preset**: Vite. Build `npm run build`, Output `dist`, Install `npm install` (los que pone solo).
   - **Environment Variables**: opcional `VITE_API_URL`. Como la URL del túnel cambia, lo normal es dejarla vacía y pegar la dirección en Configuración.
4. **Deploy**. Cada `git push` a `main` vuelve a publicar.
5. **CORS en el servidor**: agrega el dominio de producción, exacto y sin `/` final, a `CORS_ORIGINS` en `api/.env` del servidor del Tec y reinicia la API:

   ```
   CORS_ORIGINS=http://localhost:5173,http://localhost:3000,https://thermaguard-dashboard.vercel.app
   ```

   Las URLs de preview de Vercel (`…-git-…vercel.app`) **no** van a poder leer la API, porque CORS no acepta comodines. Usa el dominio de producción.
6. Abre el dominio, ve a **Configuración** y pega la URL `https://…trycloudflare.com` que imprimió `cloudflared`. Tiene que ser `https`: una página https no puede llamar a `http://`.

`vercel.json` hace que cualquier ruta (`/alarmas`, `/nodo/3`…) cargue `index.html`, así que recargar la página o abrir un enlace directo funciona.

## Revisión de secretos

`bash dashboard/dev/revisar_secretos.sh` busca en `src/`, la configuración y `dist/`:

- `X-API-Key` y `API_KEY`.
- Contraseñas o tokens asignados.
- Métodos que escriben (POST/PUT/PATCH/DELETE) en `src/`.
- Prefijos `thermaguard-<clave>`.
- Que `dev/.env.dev` esté ignorado por git.

Para buscar además el `TOPIC_PREFIX` real sin escribirlo en ningún archivo, pásalo por la variable `TOPIC_PREFIX_REAL`: `TOPIC_PREFIX_REAL='…' bash dashboard/dev/revisar_secretos.sh`. Solo imprime cuántas veces aparece.

Los scripts de `dev/` sí nombran el header `X-API-Key`, porque siembran la API local, pero nunca traen una llave.
