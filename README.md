# llenoPorfa

Aplicación para consultar y comparar precios de carburantes en España. El proyecto combina el feed oficial de MITECO con fuentes de infraestructura eléctrica, hidrógeno y mercado del crudo.

Incluye:

- Cliente web/PWA construido con Astro y Vue.
- API en Bun/TypeScript con Clean Architecture.
- Persistencia local SQLite o Turso/libSQL en producción.
- Panel de gestión con métricas de uso.
- Endpoint de registro de telemetría en Rust para Vercel.
- Integración opcional con Capacitor para Android e iOS.

## Funcionalidades

- Búsqueda de estaciones por ubicación, radio, marca, combustible y horario.
- Ordenación por precio, distancia o criterio Smart.
- Ficha de estación con precios, horario, mapa, navegación y fecha de sincronización.
- Soporte de gasolineras, electrolineras e hidrogeneras.
- Favoritos, modo sin conexión, historial de repostajes y mantenimiento del vehículo.
- Radar de ahorro y notificaciones en dispositivos compatibles.
- Barómetro del crudo y desglose aproximado del precio del combustible.
- Panel de métricas de uso para el equipo de gestión.

## Estructura del repositorio

| Ruta | Responsabilidad |
| --- | --- |
| `apps/client` | Web, PWA y cliente Capacitor. |
| `apps/api` | API HTTP, casos de uso, sincronizaciones y acceso a datos. |
| `apps/common` | Entidades, DTOs y utilidades compartidas. |
| `apps/manager` | Panel web de gestión y métricas. |
| `apps/register` | Functions Rust de telemetría para Vercel. |
| `apps/api/src/infrastructure/database/schema.sql` | Esquema SQLite/Turso/libSQL. |
| `apps/client/CAPACITOR.md` | Guía específica de Android e iOS. |

El repositorio usa workspaces de Bun (`apps/*`) y un workspace de Cargo para las functions Rust.

## Fuentes de datos y sincronización

| Datos | Fuente | Frecuencia en producción |
| --- | --- | --- |
| Gasolineras y precios | MITECO | Cada 4 horas |
| Electrolineras | DGT DATEX II | Diariamente a las 06:15 UTC |
| Hidrogeneras | OpenStreetMap mediante Overpass | Diariamente a las 06:30 UTC |
| Brent, WTI y EUR/USD | OilPriceAPI si hay clave; Yahoo Finance como alternativa | Diariamente a las 22:30 UTC |

La sincronización de gasolina actualiza las estaciones recibidas, guarda el precio diario y desactiva las estaciones que ya no aparecen en MITECO. Si el feed devuelve un catálogo vacío, conserva los datos existentes para evitar una limpieza accidental.

`last_synced_at` indica cuándo llenoPorfa recibió y guardó los datos de una estación. No es la hora en la que la estación cambió el precio ni telemetría en tiempo real del surtidor. La interfaz muestra esta marca como «Sincronizado por llenoPorfa».

Las fuentes alternativas tienen mecanismos de recuperación para fallos externos. Algunos datos de respaldo, como precios de hidrógeno o ciertos hubs eléctricos, son estimaciones o catálogos de contingencia y deben tratarse como tales.

## Requisitos

- [Bun](https://bun.sh/)
- Rust/Cargo si se van a comprobar o compilar las functions Rust.
- Turso/libSQL para una base de datos persistente en producción.
- Cuenta de Vercel para desplegar la aplicación y ejecutar los cron jobs.
- Android Studio y/o Xcode para empaquetar la aplicación nativa; consulta [`apps/client/CAPACITOR.md`](apps/client/CAPACITOR.md).

## Desarrollo local

Instala las dependencias y crea la configuración local:

```bash
cp .env.example .env
bun install
```

Arranca el cliente y la API:

```bash
bun run dev:all
```

Por defecto:

- Cliente: `http://localhost:3000`
- API: `http://localhost:3002`
- El proxy de Astro redirige `/api/*` del cliente a `http://127.0.0.1:3002`.
- El API usa SQLite en `data/llenoporfa.db` cuando no se configura Turso.

Comandos alternativos:

```bash
bun run dev:api       # Solo API
bun run dev           # Solo cliente
bun run dev:manager   # Panel de gestión en el puerto 3001
bun run dev:full      # Cliente, API y panel
```

El panel de gestión consume `/api/register/stats` en el mismo origen. Para probarlo localmente de extremo a extremo hace falta configurar un proxy equivalente o ejecutarlo contra un despliegue que exponga esa ruta.

Para activar las sincronizaciones periódicas dentro del proceso local:

```dotenv
ENABLE_CRON_SYNC=true
```

La API también realiza una sincronización inicial en segundo plano si la base de datos está vacía.

## Variables de entorno

El archivo [`.env.example`](.env.example) contiene la configuración principal de la API. Nunca guardes valores reales en Git.

| Variable | Entorno | Descripción |
| --- | --- | --- |
| `PORT` | Local | Puerto de la API; por defecto `3002`. |
| `SQLITE_PATH` | Local | Ruta opcional de la base SQLite; por defecto `data/llenoporfa.db`. |
| `TURSO_DATABASE_URL` | Producción | URL de la base Turso/libSQL. En Vercel es obligatoria. |
| `TURSO_AUTH_TOKEN` | Producción | Token de acceso a Turso/libSQL. |
| `CRON_SECRET` | Producción | Protege las sincronizaciones invocadas por Vercel Cron. |
| `MANAGER_SECRET` | Producción | Secreto Bearer para las métricas de `/api/register/stats`; debe definirse en producción. |
| `CORS_ALLOWED_ORIGINS` | Producción/opcional | Lista separada por comas de orígenes autorizados para telemetría y manager. |
| `ENABLE_CRON_SYNC` | Local | Activa el scheduler interno cuando vale `true` o `1`. |
| `OILPRICEAPI_KEY` | Opcional | Activa la fuente OilPriceAPI antes de usar Yahoo Finance. |
| `PUBLIC_API_URL` | Cliente nativo | Base de API opcional para Capacitor; en web se usan rutas relativas. |

En Vercel configura como mínimo:

```dotenv
TURSO_DATABASE_URL=libsql://tu-base.turso.io
TURSO_AUTH_TOKEN=tu-token-de-turso
CRON_SECRET=un-secreto-largo-y-aleatorio
MANAGER_SECRET=otro-secreto-largo-y-aleatorio
```

Puedes generar secretos con:

```bash
openssl rand -hex 32
```

`CRON_SECRET` se recibe mediante `Authorization: Bearer <CRON_SECRET>`. La API rechaza las sincronizaciones en Vercel con `503` si no está configurado y con `401` si la cabecera no coincide. Las métricas validan `Authorization: Bearer <MANAGER_SECRET>`; en producción configura siempre el secreto para no depender del valor de desarrollo incluido como fallback.

## API principal

Todas las respuestas son JSON. En desarrollo las rutas se sirven desde `localhost:3002`; en Vercel se publican bajo el dominio del proyecto.

| Método | Ruta | Uso |
| --- | --- | --- |
| `GET` | `/api/health` | Comprobación básica de disponibilidad del proceso API. |
| `GET` | `/api/filters` | Catálogo de combustibles, marcas, radios y ordenaciones. |
| `GET` | `/api/stations` | Lista filtrada de estaciones. Admite `lat`, `lng`, `radius`, `fuel`, `type`, `brand`, `open24h` y `sort`. |
| `GET` | `/api/stations/:id/history` | Historial diario de precios de una estación. Admite `days`. |
| `GET` | `/api/market` | Estado del mercado, tendencia, desglose y evolución del crudo. Admite `range`. |
| `GET` | `/api/market/crude-history` | Historial de crudo. Admite `days`. |
| `GET` | `/api/sync/status` | Número de estaciones activas y última sincronización por catálogo. |
| `POST` | `/api/sync?target=gas` | Sincronización protegida en Vercel. `target`: `gas`, `electric`, `hydrogen`, `crude` o `all`. |
| `POST` | `/api/register/event` | Recepción de eventos de telemetría. |
| `GET` | `/api/register/stats` | Métricas del panel de gestión; requiere `MANAGER_SECRET`. |

Ejemplos:

```bash
# Estado de la API
curl http://localhost:3002/api/health

# Estaciones cercanas ordenadas por precio
curl 'http://localhost:3002/api/stations?lat=40.4168&lng=-3.7038&radius=10&fuel=g95_e5&sort=price'

# Estado de las sincronizaciones
curl http://localhost:3002/api/sync/status
```

En el servidor local las sincronizaciones están expuestas como `POST /api/sync/gas`, `POST /api/sync/electric`, `POST /api/sync/hydrogen`, `POST /api/sync/crude` y `POST /api/sync/all`. En Vercel se utiliza el handler `/api/sync` con el parámetro `target` y la cabecera de autorización.

## Despliegue en Vercel

El proyecto está preparado para desplegar cliente, API, panel y functions Rust desde el mismo repositorio:

```bash
bun install
bun run build:vercel
vercel --prod
```

La configuración de [`vercel.json`](vercel.json) define:

- Build del cliente y del panel como sitios estáticos.
- Functions Node para la API principal.
- Functions Rust para telemetría.
- Cron jobs diarios de sincronización; la gasolina, que se actualiza cada cuatro horas,
  se ejecuta desde GitHub Actions para no superar el límite del plan Hobby.
- Rutas `/api/*`, `/manager/*` y recursos de la PWA.

Al iniciar la API se crea el esquema base y se aplican las migraciones SQL pendientes registradas en `schema_migrations`. No es necesario ejecutar manualmente la migración de una base existente.

Antes de desplegar confirma que Turso y los secretos están configurados en el entorno **Production** de Vercel.

## Comprobación después del despliegue

Sustituye `https://tu-dominio.vercel.app` por el dominio real:

```bash
# Salud de la API
curl https://tu-dominio.vercel.app/api/health

# Estado de los catálogos; no modifica datos
curl https://tu-dominio.vercel.app/api/sync/status

# Sincronización manual protegida de gasolina
curl -H "Authorization: Bearer $CRON_SECRET" \
  "https://tu-dominio.vercel.app/api/sync?target=gas"
```

Después de una sincronización correcta, `lastSync.gas` en `/api/sync/status` y la marca `updated_at` de `/api/stations` deben reflejar la nueva carga. La interfaz vuelve a consultar estaciones al recuperar el foco y cada 15 minutos.

### Sincronización de gasolina con GitHub Actions

Vercel Hobby no permite expresiones que se ejecuten más de una vez al día, por lo que
la sincronización de gasolina se programa en el workflow
[`.github/workflows/sync-gas.yml`](.github/workflows/sync-gas.yml) cada cuatro horas.
El workflow llama al mismo endpoint protegido de Vercel y conserva el resto de cron
diarios en `vercel.json`.

#### Configuración paso a paso

1. En Vercel, abre **Project Settings → Environment Variables** y crea
   `CRON_SECRET` para el entorno **Production**. Usa un valor largo y aleatorio y
   vuelve a desplegar si la variable se añade después del último despliegue.
2. En GitHub, abre **Settings → Secrets and variables → Actions → Secrets**,
   selecciona **New repository secret** y crea `CRON_SECRET` con exactamente el
   mismo valor que en Vercel. No lo guardes en `vars`, en el repositorio ni en el
   README.
3. Si la API no está disponible en `https://lleno-porfa.vercel.app`, abre
   **Settings → Secrets and variables → Actions → Variables**, selecciona
   **New repository variable** y crea `LLENOPORFA_API_URL` con la URL absoluta de
   la API, por ejemplo `https://mio.dominio.com`.
4. Comprueba que GitHub Actions está habilitado y que el workflow está en la rama
   por defecto. El archivo es
   [`.github/workflows/sync-gas.yml`](.github/workflows/sync-gas.yml).
5. Para probarlo sin esperar al próximo horario, abre **Actions → Sync gas prices →
   Run workflow → Run workflow**. Revisa el log del paso **Trigger gas
   synchronization** y después consulta `/api/sync/status`.

El workflow programado se ejecuta cada cuatro horas, en el minuto 17 (`17 */4 * * *`),
y las expresiones `schedule` de GitHub Actions usan UTC. GitHub puede iniciar un
workflow programado con cierto retraso durante periodos de alta carga.

## Aplicación nativa

El cliente puede empaquetarse con Capacitor para Android e iOS. La guía completa de permisos, sincronización y generación de APK/AAB está en [`apps/client/CAPACITOR.md`](apps/client/CAPACITOR.md).

Los comandos más habituales son:

```bash
cd apps/client
bun run cap:sync
bun run cap:android
```

En plataforma nativa, el cliente usa `https://lleno-porfa.vercel.app` por defecto o la URL definida en `PUBLIC_API_URL`.

## Validaciones

```bash
# Tests de API
bun test apps/api

# Tipos y build del paquete común
bun run build:common

# Typecheck de la API
bun --filter @llenoporfa/api typecheck

# Builds individuales
bun --filter @llenoporfa/client build
bun --filter @llenoporfa/manager build

# Build que usa Vercel
bun run build:all
bun run build:vercel

# Workspace Rust
cargo check --workspace
```

## Integración continua

El workflow [`CI`](.github/workflows/ci.yml) se ejecuta en cada `push` a `main` y en cada pull request. Comprueba tests de API, typecheck, builds de las aplicaciones web y el workspace Rust. El workflow valida cambios, pero no despliega ni publica secretos.

## Limitaciones conocidas

- MITECO publica precios comunicados por las estaciones; no es telemetría en tiempo real.
- `last_synced_at` representa la última sincronización de llenoPorfa, no una modificación individual del precio en la estación.
- Las estaciones no incluyen actualmente fotografías ni logotipos en las fuentes integradas.
- Las fuentes de electrolineras e hidrógeno pueden usar datos de respaldo o valores estimados cuando el proveedor externo no responde.
- La aplicación conserva una copia local de estaciones para funcionar sin conexión, por lo que puede mostrar datos antiguos si no hay red.
