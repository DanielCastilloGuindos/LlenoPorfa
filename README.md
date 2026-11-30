# llenoPorfa

Aplicación para consultar y comparar precios de carburantes en España usando el feed oficial de MITECO. El repositorio contiene el cliente web/PWA, la API, el panel de gestión y el servicio de registro.

## Requisitos

- [Bun](https://bun.sh/)
- Una base de datos Turso/libSQL para producción
- Una cuenta de Vercel para el despliegue y los cron jobs

## Desarrollo local

```bash
cp .env.example .env
bun install
bun run dev:all
```

La API local usa SQLite (`data/llenoporfa.db`) si no se configuran `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN`. Para activar el programador local de sincronizaciones:

```dotenv
ENABLE_CRON_SYNC=true
```

El programador local sincroniza gasolina cada cuatro horas y los catálogos alternativos una vez al día. En Vercel se utilizan los cron jobs definidos en `vercel.json`.

## Variables de entorno en Vercel

En **Vercel → Project → Settings → Environment Variables**, configura al menos estas variables para el entorno **Production**:

```dotenv
TURSO_DATABASE_URL=libsql://tu-base.turso.io
TURSO_AUTH_TOKEN=tu-token-de-turso
CRON_SECRET=un-secreto-largo-y-aleatorio
```

Puedes generar un secreto con:

```bash
openssl rand -hex 32
```

`CRON_SECRET` es obligatorio en Vercel. Vercel envía automáticamente el valor mediante la cabecera:

```text
Authorization: Bearer <CRON_SECRET>
```

La API rechaza las sincronizaciones con `503` si el secreto no está configurado y con `401` si la cabecera no coincide. No guardes el valor real en Git ni lo incluyas en una URL. El archivo `.env.example` solo contiene el nombre de la variable, sin secretos.

`OILPRICEAPI_KEY` es opcional; la API utiliza fuentes alternativas para el precio del crudo si no está presente.

## Cron jobs de producción

Los horarios de `vercel.json` usan UTC:

| Sincronización | Frecuencia |
| --- | --- |
| Gasolineras MITECO | Cada 4 horas |
| Electrolineras | Diariamente a las 06:15 |
| Hidrogeneras | Diariamente a las 06:30 |
| Precio del crudo | Diariamente a las 22:30 |

La sincronización de gasolina actualiza las estaciones recibidas, sus precios del día y desactiva las estaciones que ya no aparecen en el catálogo actual de MITECO. Si el feed devuelve un catálogo vacío, conserva los datos existentes para evitar una limpieza accidental.

## Despliegue

El proyecto está preparado para el despliegue de Vercel:

```bash
bun install
bun run build:vercel
vercel --prod
```

Si el proyecto está conectado a GitHub, también puedes publicar mediante un push a la rama configurada. Antes de desplegar, confirma que `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` y `CRON_SECRET` están configurados en Vercel.

## Comprobación después del despliegue

Sustituye `https://tu-dominio.vercel.app` por el dominio real:

```bash
# Salud de la API
curl https://tu-dominio.vercel.app/api/health

# Estado de los catálogos; este endpoint es público y no modifica datos
curl https://tu-dominio.vercel.app/api/sync/status

# Sincronización manual protegida de gasolina
curl -H "Authorization: Bearer $CRON_SECRET" \
  "https://tu-dominio.vercel.app/api/sync?target=gas"
```

Después de una sincronización correcta, `lastSync.gas` en `/api/sync/status` debe cambiar y las estaciones devueltas por `/api/stations` deben incluir `updated_at`. La interfaz muestra la hora de la última actualización oficial y vuelve a consultar los datos al recuperar el foco o cada 15 minutos.

## Validaciones

```bash
bun test apps/api
bun run build:common
bun --filter @llenoporfa/api typecheck
bun run build:all
```

Los datos de MITECO son oficiales, pero no constituyen telemetría en tiempo real del surtidor: la aplicación solo puede mostrar el último precio comunicado por cada estación.
