# Heroes API

Backend autoritativo de **Hero Card Game**. Corre en **Cloudflare Workers** (Hono), guarda el estado en **Neon Postgres** con Drizzle ORM y se conecta mediante **Hyperdrive**.

## Qué resuelve

- Cuentas beta temporales con usuario y contraseña; sin correo obligatorio.
- Purga automática de cuentas con 7 días sin actividad.
- Verificación/reset por correo implementados pero ocultos en la app hasta configurar Resend.
- Colección, mazos, tokens, tutorial y récord en la nube.
- **Sobres autoritativos**: el servidor sortea, cobra, acredita duplicados y registra cada apertura.
- **Recompensas de partida** con marcador validado e idempotencia por `clientMatchId`.
- **Ledger de tokens** append-only para auditar cada movimiento.
- Migración de cuentas locales de AsyncStorage.
- Rate limiting en Postgres para login, registro, compras y partidas.

## Arquitectura

```
Expo (móvil/web) ──HTTPS──▶ Cloudflare Worker (Hono)
                                │
                                ├─ Hyperdrive (pooling)
                                │
                                └─▶ Neon Postgres
                                      ├─ users / sessions
                                      ├─ heroes / user_heroes
                                      ├─ decks / deck_cards
                                      ├─ pack_openings
                                      ├─ matches
                                      ├─ token_ledger
                                      └─ rate_limits
```

## Requisitos

- Node.js 22.20+.
- Neon CLI autenticado (`neon login`) y el proyecto vinculado con `neon.ts`.
- Cuenta de Cloudflare para desplegar el Worker.
- Hyperdrive está incluido en los planes Free y Paid de Workers.
- bcrypt se calcula en Postgres, así que el plan gratuito de Workers es suficiente (10 ms de CPU por petición).

## Desarrollo local

### 1. Traer el entorno de Neon

En la raíz del repo:

```bash
neon login
neon deploy
```

`neon deploy` aplica `neon.ts` y escribe `.env.local` con:

- `DATABASE_URL` (pooled, para la app)
- `DATABASE_URL_UNPOOLED` (directa, para migraciones)
- variables de rama

Los scripts del servidor leen `.env.local` automáticamente. **No copies secretos a `server/.env`.**

### 2. Migrar y sembrar

```bash
npm --prefix server install
npm run db:migrate
npm run db:seed
```

- Las migraciones usan `DATABASE_URL_UNPOOLED` (conexión directa), como recomienda Neon.
- `db:seed` descarga el catálogo público, lo normaliza y hace upsert en `heroes`. La selección curada de 40 héroes tiene prioridad.
- La migración `0001_enable_pgcrypto.sql` habilita bcrypt en Postgres.

### 3. Worker local

```bash
npm run server:dev
```

El script lee `.env.local` y configura `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` automáticamente. El Worker queda en `http://localhost:8787`.

Prueba:

```bash
curl http://localhost:8787/health
```

En otra terminal, la app:

```bash
npm run web
```

`EXPO_PUBLIC_API_URL` en `.env.local` debe apuntar a `http://localhost:8787`.

### 4. Verificación

```bash
npm run test:economy   # sorteo, plan inicial y reembolsos
npm run test:smoke     # registro, compras, mazos, partidas e idempotencia
npm run db:stats       # totales reales en Neon
```

## Producción en Cloudflare

```bash
npx wrangler login

npx wrangler hyperdrive create heroes-db \
  --connection-string="postgresql://usuario:clave@ep-xxxx.region.aws.neon.tech/neondb?sslmode=require"
```

Usa la conexión **directa** (sin `-pooler`); Hyperdrive hace el pooling. Copia el `id` en `server/wrangler.jsonc`:

```jsonc
"hyperdrive": [
  { "binding": "HYPERDRIVE", "id": "TU_HYPERDRIVE_ID" }
]
```

Antes de desplegar, cambia `ALLOWED_ORIGINS` en `wrangler.jsonc` por el dominio de Pages (o déjalo en `*` solo para pruebas).

```bash
npm run server:deploy
```

## Contrato de la API

Base: `https://<worker>.workers.dev/v1`

Éxito:

```json
{ "ok": true, "data": { } }
```

Error:

```json
{ "ok": false, "error": { "code": "validation_error", "message": "…", "details": { } } }
```

| Método | Ruta | Auth | Descripción |
| --- | --- | --- | --- |
| GET | `/health` | No | Estado del Worker y de la BD |
| GET | `/v1/catalog` | No | Catálogo completo (cacheable) |
| GET | `/v1/heroes/:id` | No | Ficha de un héroe |
| GET | `/v1/shop/offers` | No | Sobres y precios |
| POST | `/v1/auth/register` | No | Crear cuenta (usuario, contraseña y email) |
| POST | `/v1/auth/login` | No | Iniciar sesión por usuario o email |
| POST | `/v1/auth/google` | No | Acceso con ID token de Google |
| POST | `/v1/auth/discord` | No | Acceso con código OAuth2 de Discord |
| POST | `/v1/auth/email/verify` | Bearer | Verificar el correo con un código |
| POST | `/v1/auth/email/resend` | Bearer | Reenviar el código de verificación |
| POST | `/v1/auth/password/forgot` | No | Pedir código de recuperación |
| POST | `/v1/auth/password/reset` | No | Cambiar contraseña con el código |
| POST | `/v1/auth/logout` | Bearer | Cerrar la sesión actual |
| POST | `/v1/auth/logout-all` | Bearer | Cerrar todas las sesiones |
| POST | `/v1/auth/import-local` | No | Migrar una cuenta local |
| GET | `/v1/me` | Bearer | Snapshot completo de la cuenta |
| GET | `/v1/me/collection` | Bearer | Colección y mazo |
| PUT | `/v1/me/deck` | Bearer | Guardar mazo |
| POST | `/v1/me/email` | Bearer | Pedir cambio de correo |
| POST | `/v1/me/email/verify` | Bearer | Confirmar el nuevo correo |
| GET | `/v1/me/matches` | Bearer | Historial de partidas |
| GET | `/v1/me/ledger` | Bearer | Historial de tokens |
| POST | `/v1/shop/purchase` | Bearer | Comprar y abrir sobres |
| POST | `/v1/matches` | Bearer | Registrar resultado de partida |

### Autenticación

```http
Authorization: Bearer <token>
```

Token aleatorio de 32 bytes; en la base solo se guarda su SHA-256. Sesiones de 30 días (`SESSION_TTL_DAYS`).

### Registro y login

```json
POST /v1/auth/register
{
  "username": "mi_usuario",
  "password": "secreto123"
}
```

`email` es opcional. La app beta actual no lo envía: crea cuentas temporales sin correo.

Devuelve `{ user, token, expiresAt, emailDelivery }`. El usuario incluye email, estado de verificación, tokens, tutorial, récord, colección y mazo.

El login acepta usuario o correo:

```json
POST /v1/auth/login
{ "identifier": "mi_usuario", "password": "secreto123" }
```

### Acceso con Google (web)

```json
POST /v1/auth/google
{ "idToken": "eyJhbGciOiJSUzI1NiIs..." }
```

El Worker valida la firma con el JWKS de Google, además de `iss`, `aud`, `exp` y `email_verified`. Si el `sub` ya existe, inicia sesión; si el correo coincide con una cuenta existente, la vincula; si no, crea una cuenta con email verificado (y por tanto permanente) y username autogenerado.

Configuración:

- `GOOGLE_CLIENT_ID` en `wrangler.jsonc` con el Client ID **Web**.
- `EXPO_PUBLIC_GOOGLE_CLIENT_ID` en `.env.local` con el mismo valor.
- Orígenes autorizados en Google Cloud: `https://hero-card-game.pages.dev` y `http://localhost:8081`.
- El botón solo aparece en web y si `EXPO_PUBLIC_GOOGLE_CLIENT_ID` no está vacío.

### Acceso con Discord (web)

```json
POST /v1/auth/discord
{
  "code": "código de Discord",
  "redirectUri": "https://hero-card-game.pages.dev/auth/discord"
}
```

El Worker intercambia el código usando `DISCORD_CLIENT_ID` + `DISCORD_CLIENT_SECRET`, consulta `/users/@me` y exige `verified: true`. Si el `discord_id` ya existe, inicia sesión; si el correo coincide con otra cuenta, la vincula; si no, crea una cuenta con email verificado. La `redirectUri` debe estar en la lista permitida (`PUBLIC_APP_URL/auth/discord` o `http://localhost:8081/auth/discord`).

Configuración:

- Crear una aplicación en https://discord.com/developers/applications.
- OAuth2 → Redirects: añadir `https://hero-card-game.pages.dev/auth/discord` y `http://localhost:8081/auth/discord`.
- Copiar Client ID y Client Secret.
- `DISCORD_CLIENT_ID` en `wrangler.jsonc` y `EXPO_PUBLIC_DISCORD_CLIENT_ID` en `.env.local`.
- `wrangler secret put DISCORD_CLIENT_SECRET`.
- El botón solo aparece en web si el Client ID público no está vacío.

### Cuentas beta y purga

Cada request autenticado actualiza `users.last_seen_at` como máximo una vez por hora. El cron diario elimina las cuentas con más de **7 días sin actividad** y sin **correo verificado**; el `ON DELETE CASCADE` borra sesiones, colección, mazos, partidas y ledger. Una cuenta con `email_verified_at` nunca entra en la purga. La app avisa de esta política en el login y en el inicio.

### Verificación de correo

Este flujo está **oculto en la app** mientras no haya proveedor configurado. Si un cliente registra un email, el servidor envía o guarda un código de 6 dígitos (15 minutos) y se puede verificar/reenviar:

```json
POST /v1/auth/email/verify   // Authorization: Bearer <token>
{ "code": "123456" }

POST /v1/auth/email/resend   // Authorization: Bearer <token>
```

Los códigos se guardan como HMAC-SHA256 con `AUTH_CODE_PEPPER`, son de un solo uso y admiten 5 intentos.

### Recuperación y cambio de correo

```json
POST /v1/auth/password/forgot
{ "email": "mi@correo.com" }

POST /v1/auth/password/reset
{ "email": "mi@correo.com", "code": "123456", "password": "nuevaClave" }

POST /v1/me/email          // Authorization: Bearer <token>
{ "email": "nuevo@correo.com" }

POST /v1/me/email/verify   // Authorization: Bearer <token>
{ "code": "123456" }
```

`password/reset` revoca todas las sesiones. `forgot` responde siempre `{ "sent": true }` para no revelar si el correo existe.

### Envío de correo

El servidor usa el patrón **outbox**: siempre guarda el correo renderizado en `email_outbox` antes de intentar enviarlo.

- Si `RESEND_API_KEY` y `EMAIL_FROM` están configurados, envía por [Resend](https://resend.com) y marca el registro como `sent`.
- Si faltan, el correo queda como `stored`. En desarrollo puedes leer el último código con `npm run email:last -- correo@ejemplo.com`.
- Para configurar el secreto HMAC de los códigos: `npm run email:secrets` (genera `AUTH_CODE_PEPPER` en local y en el Worker).

Sin proveedor configurado la lógica funciona, pero **los usuarios no reciben el correo real**.

Para probar la entrega real con tu propio buzón:

```powershell
$env:TEST_EMAIL="tu@correo.com"
npm run test:email
```

El script crea una cuenta temporal, envía verificación, reset y cambio de email, comprueba los códigos y borra la cuenta al terminar.

### Compra de sobres

```json
POST /v1/shop/purchase
{ "offerId": "pack5", "idempotencyKey": "purchase_1732300000_abc123" }
```

- `offerId`: `pack1` (10), `pack3` (20), `pack5` (40), `pack10` (70).
- Repetir `idempotencyKey` devuelve el mismo resultado sin cobrar ni sortear otra vez.
- Todo ocurre en una transacción con bloqueo de la fila del usuario.
- El set inicial (1 SSR + 9 SR + 20 comunes) se genera en la primera compra de una cuenta nueva.

### Registrar partida

```json
POST /v1/matches
{
  "mode": "classic",
  "result": "win",
  "combatsWon": 10,
  "combatsLost": 4,
  "clientMatchId": "match_1732300000_abc123"
}
```

- `mode`: `classic` (objetivo 10) o `quick` (objetivo 3).
- Una victoria exige `combatsWon === objetivo`.
- Recompensa: `combatsWon × 5` tokens.
- `clientMatchId` es idempotente.

### Migrar cuenta local

```json
POST /v1/auth/import-local
{
  "username": "coleccion",
  "password": "coleccion123",
  "local": {
    "passwordSalt": "…",
    "passwordHash": "…",
    "tokens": 1000,
    "ownsAllCards": true,
    "ownedHeroIds": [70, 644],
    "deckIds": [70],
    "tutorial": { "singleBought": true, "fiveBought": true },
    "record": { "wins": 3, "losses": 1, "draws": 0, "matches": 4 }
  }
}
```

El servidor verifica el hash FNV-1a local y crea la cuenta con bcrypt. Solo acepta héroes que existan en el catálogo.

## Seguridad

- bcrypt (coste 10–14, por defecto 12) calculado en Postgres.
- Sesiones opacas con hash SHA-256 y expiración.
- Rate limiting: registro 5/h por IP, login 20/min por IP y 10/15 min por usuario, partidas 120/h por usuario.
- Validación con Zod.
- CORS configurable con `ALLOWED_ORIGINS`.
- Compras y partidas con idempotencia, transacciones y ledger append-only.
- Nunca se guarda la contraseña en claro ni se devuelve el hash.

## Variables

| Variable | Dónde | Descripción |
| --- | --- | --- |
| `DATABASE_URL` | `.env.local` (Neon) | Pooled; la usa la app en producción vía Hyperdrive |
| `DATABASE_URL_UNPOOLED` | `.env.local` (Neon) | Directa; migraciones, seed y stats |
| `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` | `server:dev` | La inyecta el script desde `.env.local` |
| `ALLOWED_ORIGINS` | `wrangler.jsonc` | Orígenes permitidos, separados por coma o `*` |
| `AUTH_BCRYPT_COST` | `wrangler.jsonc` | Coste bcrypt (10–14, por defecto 12) |
| `SESSION_TTL_DAYS` | `wrangler.jsonc` | Duración de la sesión en días |
| `AUTH_CODE_PEPPER` | secreto del Worker + `.dev.vars` | HMAC de los códigos de correo |
| `RESEND_API_KEY` | secreto del Worker | API key de Resend (opcional) |
| `EMAIL_FROM` | secreto/var del Worker | Remitente verificado, ej. `Heroes <no-reply@tudominio.com>` |
| `EMAIL_REPLY_TO` | secreto/var del Worker | Responder a (opcional) |
| `PUBLIC_APP_URL` | `wrangler.jsonc` | URL usada en los correos |
| `GOOGLE_CLIENT_ID` | `wrangler.jsonc` | Client ID web de Google (público) |
| `DISCORD_CLIENT_ID` | `wrangler.jsonc` | Client ID de la app de Discord |
| `DISCORD_CLIENT_SECRET` | secreto del Worker | Client Secret de Discord |

## Scripts

```bash
npm run dev           # worker local (inyecta Hyperdrive local)
npm run deploy        # wrangler deploy
npm run typecheck     # tsc --noEmit
npm run db:generate   # genera migración desde el schema
npm run db:migrate    # aplica migraciones
npm run db:seed       # sincroniza el catálogo
npm run db:stats      # totales reales en Neon
npm run db:role       # crea/rota hyperdrive_user y actualiza Hyperdrive
npm run email:secrets # configura AUTH_CODE_PEPPER
npm run email:last    # lee el último código del outbox (desarrollo)
npm run test:economy  # invariantes del sorteo
npm run test:smoke    # prueba end-to-end contra el Worker local
npm run test:email    # registro, verificación, reset y cambio de email
npm run test:beta     # comprueba la cuenta beta sin correo
npm run test:google   # comprueba que el endpoint de Google está cableado
npm run test:discord  # comprueba que el endpoint de Discord está cableado
npm run test:purge    # comprueba la purga de cuentas beta inactivas
npm run test:prod     # login/logout contra producción
npm run db:studio     # Drizzle Studio
```

## Siguientes pasos

1. ~~Configurar Hyperdrive y desplegar el Worker.~~ Hecho: `heroes-api.heroes-server.workers.dev`.
2. ~~Desplegar la web en Cloudflare Pages.~~ Hecho: `hero-card-game.pages.dev`.
3. Configurar Resend (`RESEND_API_KEY` + `EMAIL_FROM`) para entrega real de correos.
4. Validación de partidas por replay determinista (el motor ya acepta RNG inyectado).
5. Dominio propio opcional para la web y la API.
